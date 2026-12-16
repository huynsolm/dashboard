import type { TaskStatus } from '../events/mapping.js';

export type DisplayStatus = TaskStatus | 'stale' | 'unconfirmed';
const ACTIVE = new Set<TaskStatus>(['running', 'waiting', 'approval']);

// running·waiting·approval만 무소식/완료 확인 필요가 될 수 있다
export function displayStatus(
  task: { status: TaskStatus; lastEventAt: string },
  sessionState: 'open' | 'ended' | null,
  now: Date,
  staleHours: number,
): DisplayStatus {
  if (!ACTIVE.has(task.status)) return task.status;
  if (sessionState === 'ended') return 'unconfirmed';
  if (now.getTime() - Date.parse(task.lastEventAt) > staleHours * 3600_000) return 'stale';
  return task.status;
}

export function staleHoursOf(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 3;
}
