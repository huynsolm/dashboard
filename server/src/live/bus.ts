// 화면 갱신 알림. 짧은 시간에 몰린 변경은 한 번으로 합친다.
export type Bus = { emit(e: 'board'): void; on(fn: () => void): () => void; close(): void };

export function createBus(coalesceMs = 500): Bus {
  const listeners = new Set<() => void>();
  let timer: NodeJS.Timeout | null = null;
  return {
    emit() {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        for (const fn of [...listeners]) fn();
      }, coalesceMs);
      timer.unref();
    },
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    close() {
      if (timer) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}
