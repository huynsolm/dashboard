import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from './api';
import { tabTitle } from './labels';
import { useLive } from './useLive';
import type { Board } from './types';

// 보드 데이터. 실시간 갱신은 useLive가 맡는다.
export function useBoard(all: boolean) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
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

  const { live } = useLive(load);

  return { board, error, live, reload: load };
}
