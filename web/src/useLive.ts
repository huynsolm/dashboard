import { useEffect, useRef, useState } from 'react';

// /api/stream의 board 이벤트마다 load를 부른다. 끊기면 5초 뒤 재연결, 그동안 30초마다 폴링.
export function useLive(load: () => void, enabled = true): { live: boolean } {
  const [live, setLive] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) {
      setLive(false);
      return;
    }
    const run = () => loadRef.current();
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
        run();
      });
      es.addEventListener('board', run);
      es.addEventListener('error', () => {
        setLive(false);
        es?.close();
        if (closed) return;
        if (!poll) poll = setInterval(run, 30_000);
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
  }, [enabled]);

  return { live };
}
