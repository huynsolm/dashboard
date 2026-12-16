import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from './api';
import { tabTitle } from './labels';
import type { Board } from './types';

// /api/stream의 board 이벤트마다 다시 불러온다. 끊기면 5초 뒤 재연결, 그동안 30초마다 폴링.
export function useBoard(all: boolean) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const allRef = useRef(all);
  allRef.current = all;

  const load = useCallback(async () => {
    try {
      const b = await get<Board>(`/api/board${allRef.current ? '?all=1' : ''}`);
      setBoard(b);
      setError('');
      document.title = tabTitle(b.counts);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, all]);

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let closed = false;
    const connect = () => {
      es = new EventSource('/api/stream');
      es.addEventListener('open', () => {
        setLive(true);
        clearInterval(poll);
        poll = undefined;
        load();
      });
      es.addEventListener('board', () => load());
      es.addEventListener('error', () => {
        setLive(false);
        es?.close();
        if (closed) return;
        if (!poll) poll = setInterval(load, 30_000);
        retry = setTimeout(connect, 5_000);
      });
    };
    connect();
    return () => {
      closed = true;
      es?.close();
      clearTimeout(retry);
      clearInterval(poll);
    };
  }, [load]);

  return { board, error, live, reload: load };
}
