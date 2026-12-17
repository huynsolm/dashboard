import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { LinkType } from '../links.js';
import type { TaskStatus } from '../events/mapping.js';
import { getSetting } from '../settings.js';
import { displayStatus, staleHoursOf, type DisplayStatus } from './display.js';

export type LinkView = { id: number; kind: 'project' | 'task'; type: LinkType; label: string; url: string };
export type TaskView = {
  id: number;
  sessionId: number | null;
  projectId: number | null;
  tool: string;
  toolName: string;
  title: string;
  displayStatus: DisplayStatus;
  source: 'hook' | 'github' | 'server' | 'manual';
  deviceName: string | null;
  branch: string | null;
  links: LinkView[];
  primaryUrl: string | null;
  resumeCommand: string | null;
  tags: string[];
  conflict: boolean;
  archived: boolean;
  lastEventAt: string;
  completedAt: string | null;
};

export type TaskRow = {
  id: number;
  session_id: number | null;
  tool: string;
  tool_name: string;
  project_id: number | null;
  remote: string | null;
  branch: string | null;
  title: string | null;
  status: TaskStatus;
  source: TaskView['source'];
  notes: string;
  archived: number;
  started_at: string;
  last_event_at: string;
  completed_at: string | null;
  completed_by: string | null;
  session_state: 'open' | 'ended' | null;
  resume_command: string | null;
  device_name: string | null;
};

export const TASK_SELECT = `
  select t.*, tl.name tool_name, s.state session_state, s.resume_command, d.name device_name
  from tasks t
  join tools tl on tl.slug = t.tool
  left join agent_sessions s on s.id = t.session_id
  -- 업무마다 가장 늦게 일어난(at) 이벤트를 보낸 기기, 없으면(이전 데이터) 세션의 기기.
  -- 늦게 도착한 옛 이벤트는 기기를 바꾸지 않는다. 색인 agent_events_task_at.
  left join devices d on d.id = coalesce(
    (select e.device_id from agent_events e where e.task_id = t.id and e.device_id is not null order by e.at desc, e.id desc limit 1),
    s.device_id)`;

const PRIMARY_ORDER: LinkType[] = ['pr', 'dev', 'prod', 'file', 'session', 'doc', 'design', 'repo', 'server', 'other'];

export function staleHours(db: Database): number {
  return staleHoursOf(getSetting(db, 'stale_hours', '3'));
}

export function taskLinks(db: Database, taskId: number): LinkView[] {
  return (db.prepare('select id, type, label, url from task_links where task_id = ? order by id').all(taskId) as Omit<LinkView, 'kind'>[]).map((l) => ({
    ...l,
    kind: 'task' as const,
  }));
}

export function taskTags(db: Database, taskId: number): string[] {
  return (db.prepare('select tag from task_tags where task_id = ? order by rowid').all(taskId) as { tag: string }[]).map((r) => r.tag);
}

export function toTaskView(db: Database, r: TaskRow, now: Date, hours: number, conflicts: Set<number>): TaskView {
  const links = taskLinks(db, r.id);
  const primary = PRIMARY_ORDER.map((type) => links.find((l) => l.type === type)).find(Boolean);
  return {
    id: r.id,
    sessionId: r.session_id,
    projectId: r.project_id,
    tool: r.tool,
    toolName: r.tool_name,
    title: r.title ?? `작업 (${r.branch ?? '브랜치 없음'})`,
    displayStatus: displayStatus({ status: r.status, lastEventAt: r.last_event_at }, r.session_state, now, hours),
    source: r.source,
    deviceName: r.device_name,
    branch: r.branch,
    links,
    primaryUrl: primary?.url ?? null,
    resumeCommand: r.resume_command,
    tags: taskTags(db, r.id),
    conflict: conflicts.has(r.id),
    archived: !!r.archived,
    lastEventAt: r.last_event_at,
    completedAt: r.completed_at,
  };
}

export function getTaskRow(db: Database, id: number): TaskRow | undefined {
  return db.prepare(`${TASK_SELECT} where t.id = ?`).get(id) as TaskRow | undefined;
}

// 사용자 동작 이벤트. event_uid는 서버가 user:<uuid>로 만든다.
export function recordUserEvent(
  db: Database,
  kind: 'title_changed' | 'user_done' | 'user_archive' | 'user_new_task',
  o: { sessionId: number | null; taskId: number | null; now: Date; detail?: unknown },
): void {
  const at = o.now.toISOString();
  db.prepare('insert into agent_events(event_uid, session_id, task_id, event, kind, at, received_at, detail) values(?, ?, ?, ?, ?, ?, ?, ?)').run(
    `user:${randomUUID()}`,
    o.sessionId,
    o.taskId,
    `user.${kind}`,
    kind,
    at,
    at,
    o.detail === undefined ? null : JSON.stringify(o.detail),
  );
}
