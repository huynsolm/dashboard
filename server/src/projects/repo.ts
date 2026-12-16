import type { Database } from 'better-sqlite3';
import type { LinkType } from '../links.js';

export type ProjectLink = { id: number; type: LinkType; label: string; url: string; pinned: boolean; sort: number };
export type Todo = {
  id: number;
  projectId: number;
  title: string;
  status: 'todo' | 'doing' | 'done';
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  url: string | null;
  createdAt: string;
};
export type Project = {
  id: number;
  name: string;
  description: string;
  status: 'active' | 'paused' | 'done';
  allowPromptTitle: boolean;
  pinned: boolean;
  createdAt: string;
  remotes: string[];
  links: ProjectLink[];
  progress: { done: number; total: number } | null;
};

export function findProjectByRemote(db: Database, remote: string): number | null {
  const row = db.prepare('select project_id from project_remotes where remote = ?').get(remote) as { project_id: number } | undefined;
  return row ? row.project_id : null;
}

export function projectProgress(db: Database, projectId: number): { done: number; total: number } | null {
  const r = db
    .prepare("select count(*) total, coalesce(sum(status = 'done'), 0) done from todos where project_id = ?")
    .get(projectId) as { total: number; done: number };
  return r.total === 0 ? null : { done: r.done, total: r.total };
}

type ProjectRow = {
  id: number;
  name: string;
  description: string;
  status: Project['status'];
  allow_prompt_title: number;
  pinned: number;
  created_at: string;
};

export function linksOf(db: Database, projectId: number): ProjectLink[] {
  return (
    db.prepare('select id, type, label, url, pinned, sort from project_links where project_id = ? order by sort, id').all(projectId) as (Omit<
      ProjectLink,
      'pinned'
    > & { pinned: number })[]
  ).map((l) => ({ ...l, pinned: !!l.pinned }));
}

function toProject(db: Database, r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    status: r.status,
    allowPromptTitle: !!r.allow_prompt_title,
    pinned: !!r.pinned,
    createdAt: r.created_at,
    remotes: (db.prepare('select remote from project_remotes where project_id = ? order by remote').all(r.id) as { remote: string }[]).map((x) => x.remote),
    links: linksOf(db, r.id),
    progress: projectProgress(db, r.id),
  };
}

export function listProjects(db: Database): Project[] {
  const rows = db.prepare('select * from projects order by pinned desc, name collate nocase').all() as ProjectRow[];
  return rows.map((r) => toProject(db, r));
}

export function getProject(db: Database, id: number): Project | null {
  const r = db.prepare('select * from projects where id = ?').get(id) as ProjectRow | undefined;
  return r ? toProject(db, r) : null;
}

type TodoRow = {
  id: number;
  project_id: number;
  title: string;
  status: Todo['status'];
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  url: string | null;
  created_at: string;
};

export function toTodo(r: TodoRow): Todo {
  return {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    status: r.status,
    startDate: r.start_date,
    dueDate: r.due_date,
    completedAt: r.completed_at,
    url: r.url,
    createdAt: r.created_at,
  };
}

export function todosOf(db: Database, projectId: number): Todo[] {
  return (
    db
      .prepare("select * from todos where project_id = ? order by status = 'done', due_date is null, due_date, id")
      .all(projectId) as TodoRow[]
  ).map(toTodo);
}

export function getTodo(db: Database, id: number): Todo | null {
  const r = db.prepare('select * from todos where id = ?').get(id) as TodoRow | undefined;
  return r ? toTodo(r) : null;
}
