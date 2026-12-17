// 기기별 최근 1분 요청 수 제한. 이벤트와 에이전트 ping이 같은 한도를 쓴다.
export type DeviceLimiter = { allow(deviceId: number, nowMs: number): boolean };

export function deviceLimiter(perMinute: number): DeviceLimiter {
  const recent = new Map<number, number[]>();
  return {
    allow(deviceId, nowMs) {
      const list = (recent.get(deviceId) ?? []).filter((x) => x > nowMs - 60_000);
      const ok = list.length < perMinute;
      if (ok) list.push(nowMs);
      recent.set(deviceId, list);
      return ok;
    },
  };
}
