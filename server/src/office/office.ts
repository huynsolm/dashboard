import type { Database } from 'better-sqlite3';
import { kstDate, kstDayRange } from '../time.js';
import { rank, todayTodos } from '../tasks/board.js';
import { conflictingTaskIds } from '../tasks/conflicts.js';
import type { DisplayStatus } from '../tasks/display.js';
import { staleHours, TASK_SELECT, toTaskView, type TaskRow, type TaskView } from '../tasks/repo.js';

export type OfficeTask = TaskView & { startedAt: string; projectName: string | null };
export type Seat = { sessionId: number | null; seatNo: number; task: OfficeTask | null; justDone: boolean };
export type Connection = 'live' | 'idle' | 'offline' | 'manual';
export type OfficeTool = {
  slug: string;
  name: string;
  kind: 'coding' | 'chat' | 'server' | 'api';
  autoCollect: boolean;
  connection: Connection;
  lastActivityAt: string | null;
  seats: Seat[];
};
export type Office = {
  generatedAt: string;
  counts: { running: number; waiting: number; error: number; attention: number; idle: number; offline: number };
  summary: { doneToday: number; running: number; attention: number; todayTodos: number };
  tools: OfficeTool[];
  waitingForMe: OfficeTask[];
};

const JUST_DONE_MS = 10 * 60_000;
const MANUAL_WINDOW_MS = 24 * 3600_000;
const ACTIVE = new Set(['running', 'waiting', 'approval']);
const ATTENTION = new Set<DisplayStatus>(['stale', 'unconfirmed']);

function waitKey(t: OfficeTask): number {
  const s = t.displayStatus;
  if (s === 'approval' || s === 'error') return 0;
  if (s === 'waiting') return 1;
  if (s === 'stale' || s === 'unconfirmed') return 2;
  return 3;
}

// 읽기 전용. 화면의 층·자리·대기 목록을 한 번에 만든다. DB를 바꾸지 않는다.
export function getOffice(db: Database, now: Date): Office {
  const hours = staleHours(db);
  const conflicts = conflictingTaskIds(db, now, hours);
  const projectNames = new Map((db.prepare('select id, name from projects').all() as { id: number; name: string }[]).map((p) => [p.id, p.name]));
  const view = (r: TaskRow): OfficeTask => ({
    ...toTaskView(db, r, now, hours, conflicts),
    startedAt: r.started_at,
    projectName: r.project_id === null ? null : (projectNames.get(r.project_id) ?? null),
  });
  const justDone = (r: TaskRow | undefined) =>
    !!r && !r.archived && r.status === 'done' && r.completed_at !== null && now.getTime() - Date.parse(r.completed_at) <= JUST_DONE_MS;

  const latestOfSession = db.prepare(`${TASK_SELECT} where t.session_id = ? order by t.id desc limit 1`);
  const sessionsOf = db.prepare('select id, state, last_event_at from agent_sessions where tool = ?');
  const manualTask = db.prepare(`${TASK_SELECT} where t.tool = ? and t.archived = 0 and t.last_event_at >= ? order by t.last_event_at desc, t.id desc limit 1`);
  const lastActivity = db.prepare(
    'select max(at) at from (select max(last_event_at) at from agent_sessions where tool = ? union all select max(last_event_at) at from tasks where tool = ?)',
  );

  const toolRows = db.prepare('select slug, name, kind, auto_collect from tools order by rowid').all() as {
    slug: string;
    name: string;
    kind: OfficeTool['kind'];
    auto_collect: number;
  }[];

  const tools: OfficeTool[] = toolRows.map((tl) => {
    const lastActivityAt = (lastActivity.get(tl.slug, tl.slug) as { at: string | null }).at;
    if (!tl.auto_collect) {
      const r = manualTask.get(tl.slug, new Date(now.getTime() - MANUAL_WINDOW_MS).toISOString()) as TaskRow | undefined;
      return {
        slug: tl.slug,
        name: tl.name,
        kind: tl.kind,
        autoCollect: false,
        connection: 'manual',
        lastActivityAt,
        seats: [{ sessionId: null, seatNo: 1, task: r ? view(r) : null, justDone: justDone(r) }],
      };
    }
    const sessions = sessionsOf.all(tl.slug) as { id: number; state: 'open' | 'ended'; last_event_at: string }[];
    const seated: { sessionId: number; task: OfficeTask | null; justDone: boolean; at: string }[] = [];
    for (const s of sessions) {
      const r = latestOfSession.get(s.id) as TaskRow | undefined;
      const live = r && !r.archived ? r : undefined;
      if (s.state !== 'open' && !(live && ACTIVE.has(live.status))) continue;
      const task = live ? view(live) : null;
      seated.push({ sessionId: s.id, task, justDone: justDone(live), at: task?.lastEventAt ?? s.last_event_at });
    }
    seated.sort((a, b) => (a.task ? rank(a.task.displayStatus) : 4) - (b.task ? rank(b.task.displayStatus) : 4) || b.at.localeCompare(a.at));
    const seats: Seat[] = seated.length
      ? seated.map((s, i) => ({ sessionId: s.sessionId, seatNo: i + 1, task: s.task, justDone: s.justDone }))
      : [{ sessionId: null, seatNo: 1, task: null, justDone: false }];
    const connection: Connection = seated.length ? 'live' : lastActivityAt ? 'idle' : 'offline';
    return { slug: tl.slug, name: tl.name, kind: tl.kind, autoCollect: true, connection, lastActivityAt, seats };
  });

  const counts = { running: 0, waiting: 0, error: 0, attention: 0, idle: 0, offline: 0 };
  for (const t of tools)
    for (const s of t.seats) {
      const d = t.autoCollect ? s.task?.displayStatus : undefined; // 수동 도구는 늘 휴식
      if (d === 'running') counts.running++;
      else if (d === 'approval' || d === 'waiting') counts.waiting++;
      else if (d === 'error') counts.error++;
      else if (d && ATTENTION.has(d)) counts.attention++;
      else if (t.connection === 'offline') counts.offline++;
      else counts.idle++;
    }

  const open = (db.prepare(`${TASK_SELECT} where t.archived = 0 and t.status in ('running', 'waiting', 'approval', 'error')`).all() as TaskRow[]).map(view);
  const waitingForMe = open
    .filter((t) => t.conflict || waitKey(t) < 3)
    .sort((a, b) => waitKey(a) - waitKey(b) || b.lastEventAt.localeCompare(a.lastEventAt));

  const { startUtc, endUtc } = kstDayRange(kstDate(now));
  const doneToday = (
    db.prepare("select count(*) n from tasks where status = 'done' and completed_at >= ? and completed_at < ?").get(startUtc, endUtc) as { n: number }
  ).n;

  return {
    generatedAt: now.toISOString(),
    counts,
    summary: {
      doneToday,
      running: open.filter((t) => t.displayStatus === 'running').length,
      attention: open.filter((t) => ATTENTION.has(t.displayStatus)).length,
      todayTodos: todayTodos(db, now).length,
    },
    tools,
    waitingForMe,
  };
}
