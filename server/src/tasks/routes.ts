import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { LinkInputSchema, parseLinks, type LinkInput } from '../links.js';
import { HttpError, idParam, parse } from '../http.js';
import { getBoard } from './board.js';
import { conflictingTaskIds } from './conflicts.js';
import { getTaskRow, recordUserEvent, staleHours, toTaskView } from './repo.js';

const PatchTask = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(5000).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});
const LinksBody = z.union([LinkInputSchema, z.array(LinkInputSchema).max(20)]);
const ManualTask = z.object({
  tool: z.string().min(1).max(30),
  projectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(120),
  status: z.enum(['running', 'waiting', 'approval', 'error', 'canceled', 'done']).optional(),
  links: z.array(LinkInputSchema).max(20).optional(),
  notes: z.string().max(5000).optional(),
});

export type OnChange = () => void;

function addLinks(db: Database, taskId: number, links: LinkInput[], now: Date): { added: number; skipped: number } {
  const ins = db.prepare('insert or ignore into task_links(task_id, type, label, url, created_at) values(?, ?, ?, ?, ?)');
  let added = 0;
  for (const l of links) added += ins.run(taskId, l.type, l.label, l.url, now.toISOString()).changes;
  return { added, skipped: links.length - added };
}

export function registerTaskRoutes(app: FastifyInstance, db: Database, now: () => Date, onChange: OnChange = () => {}): void {
  const mustTask = (params: unknown) => {
    const id = idParam(params);
    const row = getTaskRow(db, id);
    if (!row) throw new HttpError(404, '업무를 찾을 수 없습니다');
    return row;
  };

  app.get('/api/board', async (req) => getBoard(db, now(), { all: (req.query as { all?: string }).all === '1' }));

  app.get('/api/tasks/:id', async (req) => {
    const row = mustTask(req.params);
    const t = now();
    const hours = staleHours(db);
    const view = toTaskView(db, row, t, hours, conflictingTaskIds(db, t, hours));
    const events = (
      db.prepare('select id, event, kind, at, detail from agent_events where task_id = ? order by at desc, id desc limit 200').all(row.id) as {
        id: number;
        event: string;
        kind: string;
        at: string;
        detail: string | null;
      }[]
    ).map((e) => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null }));
    const session = row.session_id
      ? (db.prepare('select id, tool, external_id externalId, state, resume_command resumeCommand, started_at startedAt, ended_at endedAt from agent_sessions where id = ?').get(row.session_id) as object)
      : null;
    return {
      ...view,
      status: row.status,
      notes: row.notes,
      startedAt: row.started_at,
      completedBy: row.completed_by,
      remote: row.remote,
      events,
      session,
    };
  });

  app.patch('/api/tasks/:id', async (req) => {
    const row = mustTask(req.params);
    const b = parse(PatchTask, req.body);
    db.transaction(() => {
      if (b.title !== undefined && b.title !== row.title) {
        db.prepare('update tasks set title = ? where id = ?').run(b.title, row.id);
        recordUserEvent(db, 'title_changed', { sessionId: row.session_id, taskId: row.id, now: now(), detail: { from: row.title, to: b.title } });
      }
      if (b.notes !== undefined) db.prepare('update tasks set notes = ? where id = ?').run(b.notes, row.id);
      if (b.tags !== undefined) {
        db.prepare('delete from task_tags where task_id = ?').run(row.id);
        const ins = db.prepare('insert or ignore into task_tags(task_id, tag) values(?, ?)');
        for (const tag of b.tags) ins.run(row.id, tag);
      }
    })();
    onChange();
    return { ok: true };
  });

  app.post('/api/links/parse', async (req) => parseLinks(parse(z.object({ text: z.string().max(20_000) }), req.body).text));

  app.post('/api/tasks/:id/links', async (req) => {
    const row = mustTask(req.params);
    const body = parse(LinksBody, req.body);
    const r = addLinks(db, row.id, Array.isArray(body) ? body : [body], now());
    onChange();
    return r;
  });

  app.delete('/api/task-links/:id', async (req, reply) => {
    const info = db.prepare('delete from task_links where id = ?').run(idParam(req.params));
    if (!info.changes) throw new HttpError(404, '링크를 찾을 수 없습니다');
    onChange();
    return reply.code(204).send();
  });

  app.post('/api/link-opens', async (req, reply) => {
    const b = parse(z.object({ kind: z.enum(['project', 'task']), id: z.number().int().positive() }), req.body);
    const exists = db.prepare(`select 1 from ${b.kind === 'project' ? 'project_links' : 'task_links'} where id = ?`).get(b.id);
    if (!exists) throw new HttpError(404, '링크를 찾을 수 없습니다');
    db.prepare('insert into link_opens(link_kind, link_id, opened_at) values(?, ?, ?)').run(b.kind, b.id, now().toISOString());
    return reply.code(204).send();
  });

  app.post('/api/tasks/:id/done', async (req) => {
    const row = mustTask(req.params);
    const t = now();
    db.transaction(() => {
      db.prepare("update tasks set status = 'done', completed_at = ?, completed_by = 'user' where id = ?").run(t.toISOString(), row.id);
      recordUserEvent(db, 'user_done', { sessionId: row.session_id, taskId: row.id, now: t });
    })();
    onChange();
    return { ok: true };
  });

  app.post('/api/tasks/:id/archive', async (req) => {
    const row = mustTask(req.params);
    db.transaction(() => {
      db.prepare('update tasks set archived = 1 where id = ?').run(row.id);
      recordUserEvent(db, 'user_archive', { sessionId: row.session_id, taskId: row.id, now: now() });
    })();
    onChange();
    return { ok: true };
  });

  app.post('/api/tasks/:id/unarchive', async (req) => {
    const row = mustTask(req.params);
    db.prepare('update tasks set archived = 0 where id = ?').run(row.id);
    onChange();
    return { ok: true };
  });

  app.post('/api/sessions/:id/new-task', async (req, reply) => {
    const id = idParam(req.params);
    db.transaction(() => {
      const info = db.prepare('update agent_sessions set force_new_task = 1 where id = ?').run(id);
      if (!info.changes) throw new HttpError(404, '세션을 찾을 수 없습니다');
      recordUserEvent(db, 'user_new_task', { sessionId: id, taskId: null, now: now() });
    })();
    return reply.code(204).send();
  });

  app.post('/api/tasks/:id/project', async (req) => {
    const row = mustTask(req.params);
    const { projectId } = parse(z.object({ projectId: z.number().int().positive().nullable() }), req.body);
    if (projectId !== null && !db.prepare('select 1 from projects where id = ?').get(projectId)) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    const remoteLinked = db.transaction(() => {
      if (row.session_id !== null) db.prepare('update tasks set project_id = ? where session_id = ?').run(projectId, row.session_id);
      else db.prepare('update tasks set project_id = ? where id = ?').run(projectId, row.id);
      if (projectId === null || !row.remote) return false;
      // 어느 프로젝트에도 없는 저장소일 때만 연결한다. 다른 프로젝트 소속이면 그대로 둔다.
      db.prepare('insert or ignore into project_remotes(project_id, remote) values(?, ?)').run(projectId, row.remote);
      const owner = db.prepare('select project_id from project_remotes where remote = ?').get(row.remote) as { project_id: number };
      return owner.project_id === projectId;
    })();
    onChange();
    return { remoteLinked };
  });

  app.post('/api/tasks', async (req, reply) => {
    const b = parse(ManualTask, req.body);
    if (!db.prepare('select 1 from tools where slug = ?').get(b.tool)) throw new HttpError(400, '등록되지 않은 도구입니다');
    if (b.projectId && !db.prepare('select 1 from projects where id = ?').get(b.projectId)) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    const t = now();
    const at = t.toISOString();
    const status = b.status ?? 'running';
    const id = db.transaction(() => {
      const info = db
        .prepare(
          "insert into tasks(session_id, tool, project_id, title, status, source, notes, started_at, last_event_at, completed_at, completed_by) values(null, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?)",
        )
        .run(b.tool, b.projectId ?? null, b.title, status, b.notes ?? '', at, at, status === 'done' ? at : null, status === 'done' ? 'user' : null);
      const taskId = Number(info.lastInsertRowid);
      if (b.links) addLinks(db, taskId, b.links, t);
      return taskId;
    })();
    onChange();
    return reply.code(201).send({ id });
  });

  app.delete('/api/tasks/:id', async (req, reply) => {
    const row = mustTask(req.params);
    db.prepare('delete from tasks where id = ?').run(row.id);
    onChange();
    return reply.code(204).send();
  });
}
