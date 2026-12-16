import type { Database } from 'better-sqlite3';
import type { TaskStatus } from '../events/mapping.js';
import { displayStatus } from './display.js';

// 같은 저장소·브랜치에서 서로 다른 세션이 동시에 작업 중인 업무. 조회할 때마다 계산한다.
export function conflictingTaskIds(db: Database, now: Date, staleHours: number): Set<number> {
  const rows = db
    .prepare(
      `select t.id, t.status, t.last_event_at, t.remote, t.branch, t.session_id, s.state
       from tasks t left join agent_sessions s on s.id = t.session_id
       where t.archived = 0 and t.remote is not null and t.branch is not null and t.status in ('running', 'waiting', 'approval')`,
    )
    .all() as { id: number; status: TaskStatus; last_event_at: string; remote: string; branch: string; session_id: number | null; state: 'open' | 'ended' | null }[];
  const groups = new Map<string, { id: number; session: string }[]>();
  for (const r of rows) {
    const d = displayStatus({ status: r.status, lastEventAt: r.last_event_at }, r.state, now, staleHours);
    if (d !== 'running' && d !== 'waiting' && d !== 'approval') continue;
    const key = `${r.remote}\u0000${r.branch}`;
    const list = groups.get(key) ?? [];
    list.push({ id: r.id, session: r.session_id === null ? `task:${r.id}` : `s:${r.session_id}` });
    groups.set(key, list);
  }
  const out = new Set<number>();
  for (const list of groups.values()) {
    if (new Set(list.map((x) => x.session)).size >= 2) for (const x of list) out.add(x.id);
  }
  return out;
}

// 새로 충돌한 업무만 돌려주고 표시해 둔다(5단계 알림용). 풀린 업무는 표시를 지운다.
export function takeNewConflicts(db: Database, now: Date, staleHours: number): number[] {
  return db.transaction(() => {
    const current = conflictingTaskIds(db, now, staleHours);
    const marked = (db.prepare('select id from tasks where conflict_notified_at is not null').all() as { id: number }[]).map((r) => r.id);
    const clear = db.prepare('update tasks set conflict_notified_at = null where id = ?');
    for (const id of marked) if (!current.has(id)) clear.run(id);
    const markedSet = new Set(marked);
    const fresh = [...current].filter((id) => !markedSet.has(id)).sort((a, b) => a - b);
    const mark = db.prepare('update tasks set conflict_notified_at = ? where id = ?');
    for (const id of fresh) mark.run(now.toISOString(), id);
    return fresh;
  })();
}
