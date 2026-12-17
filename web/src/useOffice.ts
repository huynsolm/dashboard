import { useCallback, useEffect, useState } from 'react';
import { get } from './api';
import { useLive } from './useLive';
import type { Office } from './types';

// 오피스 데이터. demo이면 서버를 부르지 않는다(미리보기 시나리오는 Task 4에서 연결).
export function useOffice(opts: { demo: boolean }): { office: Office | null; error: string; live: boolean; reload: () => void } {
  const { demo } = opts;
  const [office, setOffice] = useState<Office | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (demo) return;
    try {
      setOffice(await get<Office>('/api/office'));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다');
    }
  }, [demo]);

  useEffect(() => {
    if (demo) setOffice(null);
    else load();
  }, [demo, load]);

  const { live } = useLive(load, !demo);
  return { office, error, live: demo ? false : live, reload: load };
}
