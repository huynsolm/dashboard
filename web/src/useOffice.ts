import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from './api';
import { useLive } from './useLive';
import { demoOffice } from './office/demo';
import type { Office } from './types';

const RECHECK_MS = 60_000;

// 오피스 데이터.
// - demo이면 서버를 부르지 않고 고정 시나리오를 4초마다 한 장면씩 넘긴다.
// - 응답은 요청 순번으로 확인해, 늦게 온 옛 응답이나 미리보기 전환 뒤 도착한 실제 응답을 버린다.
// - 실시간 연결이 살아 있어도 60초마다 다시 받는다(시간이 지나 바뀌는 상태: 무소식, 방금 완료, 오늘 완료).
//   숨은 탭에서는 쉬고, 다시 보이면 바로 받는다.
export function useOffice(opts: { demo: boolean }): { office: Office | null; error: string; live: boolean; reload: () => void } {
  const { demo } = opts;
  const [office, setOffice] = useState<Office | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const demoRef = useRef(demo);
  demoRef.current = demo;

  // 숨은 탭에서는 받지 않는다(실시간 이벤트·재연결 폴링 포함). 다시 보이면 바로 받는다.
  const load = useCallback(async () => {
    if (demoRef.current || document.hidden) return;
    const mine = ++seq.current;
    try {
      const o = await get<Office>('/api/office');
      if (mine !== seq.current || demoRef.current) return;
      setOffice(o);
      setError('');
    } catch (e) {
      if (mine !== seq.current || demoRef.current) return;
      setError(e instanceof Error ? e.message : '불러오지 못했습니다');
    }
  }, []);

  useEffect(() => {
    seq.current++; // 모드가 바뀌면 그 전에 보낸 요청은 모두 무효
    if (!demo) {
      setOffice(null);
      load();
      return;
    }
    let step = 0;
    setOffice(demoOffice(step, new Date()));
    setError('');
    const timer = setInterval(() => setOffice(demoOffice(++step, new Date())), 4_000);
    return () => clearInterval(timer);
  }, [demo, load]);

  useEffect(() => {
    if (demo) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      timer = document.hidden ? undefined : setInterval(load, RECHECK_MS);
    };
    const onVisible = () => {
      if (!document.hidden) load();
      start();
    };
    start();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [demo, load]);

  const { live } = useLive(load, !demo);
  return { office, error, live: demo ? false : live, reload: load };
}
