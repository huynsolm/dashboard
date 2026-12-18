// 업무 상태는 저장하지 않고 날짜별 기록에서 계산한다(설계 5.4).
export type EntryStatus = 'doing' | 'done';
export type EntryLite = { date: string; status: EntryStatus; progress: number };
export type WorkStatus = 'planned' | 'doing' | 'done';
export type WorkState = { status: WorkStatus; progress: number; doneDate: string | null };

/** entries는 날짜 순서와 무관. asOf가 있으면 그 날짜 이하 기록만 본다. */
export function stateAt(entries: EntryLite[], planned: boolean, asOf?: string): WorkState {
  const list = entries.filter((x) => asOf === undefined || x.date <= asOf).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const last = list[list.length - 1];
  if (!last) return { status: planned ? 'planned' : 'doing', progress: 0, doneDate: null };
  if (last.status === 'doing') return { status: 'doing', progress: last.progress, doneDate: null };
  // 마지막 doing 바로 뒤의 첫 done. doing이 없으면 첫 기록(=첫 done).
  let i = list.length - 1;
  while (i > 0 && list[i - 1].status === 'done') i--;
  return { status: 'done', progress: 100, doneDate: list[i].date };
}

/** 다시 열기 기본 진척도: date보다 앞선 날짜의 마지막 doing 기록 progress, 없으면 0 */
export function reopenProgress(entries: EntryLite[], date: string): number {
  let best: EntryLite | null = null;
  for (const x of entries) if (x.status === 'doing' && x.date < date && (!best || x.date > best.date)) best = x;
  return best ? best.progress : 0;
}
