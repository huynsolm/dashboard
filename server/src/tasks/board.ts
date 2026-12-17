import type { Database } from 'better-sqlite3';
import { kstDate } from '../time.js';
import { linksOf, projectProgress, todosOf, type Todo } from '../projects/repo.js';
import { conflictingTaskIds } from './conflicts.js';
import type { DisplayStatus } from './display.js';
import { staleHours, TASK_SELECT, toTaskView, type LinkView, type TaskRow, type TaskView } from './repo.js';

export type TodoView = Todo & { projectName: string; overdue: boolean };
export type BoardProject = {
  id: number;
  name: string;
  status: 'active' | 'paused' | 'done';
  pinned: boolean;
  links: LinkView[];
  todos: Todo[];
  progress: { done: number; total: number } | null;
  tasks: TaskView[];
};
export type Board = {
  today: { todos: TodoView[] };
  recentLinks: LinkView[];
  recent: TaskView[];
  projects: BoardProject[];
  unassigned: TaskView[];
  counts: { approval: number; error: number; conflict: number };
};

const RECENT_STATUSES = new Set<DisplayStatus>(['approval', 'error', 'running', 'waiting', 'stale', 'unconfirmed']);
const WEEK_MS = 7 * 86_400_000;

export function rank(s: DisplayStatus): number {
  if (s === 'approval' || s === 'error') return 0;
  if (s === 'running') return 1;
  if (s === 'waiting') return 2;
  if (s === 'unconfirmed' || s === 'stale') return 3;
  return 4;
}

export const byUrgency = (a: TaskView, b: TaskView) => rank(a.displayStatus) - rank(b.displayStatus) || b.lastEventAt.localeCompare(a.lastEventAt);

function recentLinks(db: Database): LinkView[] {
  const opens = db.prepare('select link_kind, link_id from link_opens order by opened_at desc, id desc limit 200').all() as { link_kind: 'project' | 'task'; link_id: number }[];
  const pLink = db.prepare('select id, type, label, url from project_links where id = ?');
  const tLink = db.prepare('select id, type, label, url from task_links where id = ?');
  const seen = new Set<string>();
  const out: LinkView[] = [];
  for (const o of opens) {
    const l = (o.link_kind === 'project' ? pLink : tLink).get(o.link_id) as Omit<LinkView, 'kind'> | undefined;
    if (!l || seen.has(l.url)) continue;
    seen.add(l.url);
    out.push({ ...l, kind: o.link_kind });
    if (out.length >= 10) break;
  }
  return out;
}

// 오늘까지 마감인 미완료 할 일(KST). 보드와 오피스가 같이 쓴다.
export function todayTodos(db: Database, now: Date): TodoView[] {
  const today = kstDate(now);
  return (
    db
      .prepare(
        `select td.*, p.name project_name from todos td join projects p on p.id = td.project_id
         where td.status != 'done' and td.due_date is not null and td.due_date <= ? order by td.due_date, td.id`,
      )
      .all(today) as (Record<string, unknown> & { project_name: string; due_date: string })[]
  ).map((r) => ({
    id: r.id as number,
    projectId: r.project_id as number,
    title: r.title as string,
    status: r.status as Todo['status'],
    startDate: r.start_date as string | null,
    dueDate: r.due_date,
    completedAt: r.completed_at as string | null,
    url: r.url as string | null,
    createdAt: r.created_at as string,
    projectName: r.project_name,
    overdue: r.due_date < today,
  }));
}

export function getBoard(db: Database, now: Date, opts: { all?: boolean } = {}): Board {
  const hours = staleHours(db);
  const conflicts = conflictingTaskIds(db, now, hours);
  // 화면에 안 나오는 업무(보관·7일 지난 완료/중단)는 처음부터 읽지 않는다. 이력이 쌓여도 홈이 느려지지 않게.
  const cutoff = new Date(now.getTime() - WEEK_MS).toISOString();
  const where = opts.all ? '' : "where t.archived = 0 and (t.status not in ('done', 'canceled') or coalesce(t.completed_at, t.last_event_at) >= ?)";
  const stmt = db.prepare(`${TASK_SELECT} ${where} order by t.last_event_at desc`);
  const views = ((opts.all ? stmt.all() : stmt.all(cutoff)) as TaskRow[]).map((r) => ({
    view: toTaskView(db, r, now, hours, conflicts),
    row: r,
  }));

  const onCard = ({ row }: (typeof views)[number]) => {
    if (opts.all) return true;
    if (row.archived) return false;
    if (row.status === 'done' || row.status === 'canceled') {
      const end = Date.parse(row.completed_at ?? row.last_event_at);
      return now.getTime() - end <= WEEK_MS;
    }
    return true;
  };

  const active = views.filter((v) => !v.row.archived).map((v) => v.view);
  const recent = active.filter((v) => RECENT_STATUSES.has(v.displayStatus)).sort(byUrgency).slice(0, 5);

  const projectRows = db.prepare('select id, name, status, pinned from projects').all() as { id: number; name: string; status: BoardProject['status']; pinned: number }[];
  const projects = projectRows.map((p) => {
    const tasks = views.filter((v) => v.row.project_id === p.id && onCard(v)).map((v) => v.view).sort(byUrgency);
    const links = linksOf(db, p.id)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sort - b.sort)
      .map(({ id, type, label, url }) => ({ id, kind: 'project' as const, type, label, url }));
    return {
      card: { id: p.id, name: p.name, status: p.status, pinned: !!p.pinned, links, todos: todosOf(db, p.id), progress: projectProgress(db, p.id), tasks },
      best: Math.min(5, ...tasks.map((t) => rank(t.displayStatus))),
    };
  });
  projects.sort((a, b) => Number(b.card.pinned) - Number(a.card.pinned) || a.best - b.best || a.card.name.localeCompare(b.card.name, 'ko'));

  const unassigned = views.filter((v) => v.row.project_id === null && onCard(v)).map((v) => v.view).sort(byUrgency);

  const todos = todayTodos(db, now);

  return {
    today: { todos },
    recentLinks: recentLinks(db),
    recent,
    projects: projects.map((p) => p.card),
    unassigned,
    counts: {
      approval: active.filter((v) => v.displayStatus === 'approval').length,
      error: active.filter((v) => v.displayStatus === 'error').length,
      conflict: conflicts.size,
    },
  };
}
