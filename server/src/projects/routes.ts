import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from 'better-sqlite3';
import { HttpUrlSchema, LinkInputSchema } from '../links.js';
import { HttpError, idParam, parse } from '../http.js';
import { normalizeRemote } from './remote.js';
import { getProject, getTodo, listProjects, todosOf } from './repo.js';

const ProjectLinkInput = LinkInputSchema.extend({ id: z.number().int().positive().optional(), pinned: z.boolean().optional() });

const ProjectFields = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500),
  status: z.enum(['active', 'paused', 'done']),
  allowPromptTitle: z.boolean(),
  pinned: z.boolean(),
  remotes: z.array(z.string().max(300)).max(20),
  links: z.array(ProjectLinkInput).max(50),
});
const CreateProject = ProjectFields.partial().required({ name: true });
const PatchProject = ProjectFields.partial();

const KstDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), '날짜가 올바르지 않습니다');
const TodoFields = z.object({
  title: z.string().trim().min(1).max(200),
  status: z.enum(['todo', 'doing', 'done']),
  startDate: KstDay.nullable(),
  dueDate: KstDay.nullable(),
  url: HttpUrlSchema.nullable(),
});
const CreateTodo = TodoFields.partial().required({ title: true });
const PatchTodo = TodoFields.partial();

function checkDates(start: string | null | undefined, due: string | null | undefined) {
  if (start && due && due < start) throw new HttpError(400, '마감일은 시작일보다 빠를 수 없습니다');
}

function saveRemotes(db: Database, projectId: number, remotes: string[]) {
  const normalized = [...new Set(remotes.map((r) => {
    const n = normalizeRemote(r);
    if (!n) throw new HttpError(400, `저장소 주소를 알아볼 수 없습니다: ${r.slice(0, 80)}`);
    return n;
  }))];
  for (const r of normalized) {
    const owner = db.prepare('select project_id from project_remotes where remote = ?').get(r) as { project_id: number } | undefined;
    if (owner && owner.project_id !== projectId) throw new HttpError(409, '다른 프로젝트에 연결된 저장소입니다');
  }
  db.prepare('delete from project_remotes where project_id = ?').run(projectId);
  const ins = db.prepare('insert into project_remotes(project_id, remote) values(?, ?)');
  for (const r of normalized) ins.run(projectId, r);
}

// id가 있는 링크는 그 자리에서 고치고, 없는 링크는 새로 넣고, 빠진 링크는 지운다.
// id를 유지해야 '최근 열어본 링크' 기록이 끊기지 않는다.
function saveLinks(db: Database, projectId: number, links: z.infer<typeof ProjectLinkInput>[]) {
  const owned = new Set((db.prepare('select id from project_links where project_id = ?').all(projectId) as { id: number }[]).map((r) => r.id));
  const keep = new Set(links.map((l) => l.id).filter((id): id is number => id !== undefined && owned.has(id)));
  const del = db.prepare('delete from project_links where id = ?');
  for (const id of owned) if (!keep.has(id)) del.run(id);
  const upd = db.prepare('update project_links set type = ?, label = ?, url = ?, pinned = ?, sort = ? where id = ?');
  const ins = db.prepare('insert into project_links(project_id, type, label, url, pinned, sort) values(?, ?, ?, ?, ?, ?)');
  const used = new Set<number>();
  links.forEach((l, i) => {
    const pinned = l.pinned ? 1 : 0;
    if (l.id !== undefined && keep.has(l.id) && !used.has(l.id)) {
      used.add(l.id);
      upd.run(l.type, l.label, l.url, pinned, i, l.id);
    } else {
      ins.run(projectId, l.type, l.label, l.url, pinned, i);
    }
  });
}

export function registerProjectRoutes(app: FastifyInstance, db: Database, now: () => Date): void {
  app.get('/api/projects', async () => listProjects(db));

  app.get('/api/projects/:id', async (req) => {
    const p = getProject(db, idParam(req.params));
    if (!p) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    return { ...p, todos: todosOf(db, p.id) };
  });

  app.post('/api/projects', async (req, reply) => {
    const b = parse(CreateProject, req.body);
    const id = db.transaction(() => {
      const info = db
        .prepare('insert into projects(name, description, status, allow_prompt_title, pinned, created_at) values(?, ?, ?, ?, ?, ?)')
        .run(b.name, b.description ?? '', b.status ?? 'active', b.allowPromptTitle ? 1 : 0, b.pinned ? 1 : 0, now().toISOString());
      const pid = Number(info.lastInsertRowid);
      if (b.remotes) saveRemotes(db, pid, b.remotes);
      if (b.links) saveLinks(db, pid, b.links);
      return pid;
    })();
    return reply.code(201).send(getProject(db, id));
  });

  app.patch('/api/projects/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(PatchProject, req.body);
    if (!getProject(db, id)) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    db.transaction(() => {
      const cols: [string, unknown][] = [];
      if (b.name !== undefined) cols.push(['name', b.name]);
      if (b.description !== undefined) cols.push(['description', b.description]);
      if (b.status !== undefined) cols.push(['status', b.status]);
      if (b.allowPromptTitle !== undefined) cols.push(['allow_prompt_title', b.allowPromptTitle ? 1 : 0]);
      if (b.pinned !== undefined) cols.push(['pinned', b.pinned ? 1 : 0]);
      if (cols.length) {
        db.prepare(`update projects set ${cols.map(([c]) => `${c} = ?`).join(', ')} where id = ?`).run(...cols.map(([, v]) => v), id);
      }
      if (b.remotes) saveRemotes(db, id, b.remotes);
      if (b.links) saveLinks(db, id, b.links);
    })();
    return getProject(db, id);
  });

  app.delete('/api/projects/:id', async (req, reply) => {
    const info = db.prepare('delete from projects where id = ?').run(idParam(req.params));
    if (!info.changes) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    return reply.code(204).send();
  });

  app.post('/api/projects/:id/todos', async (req, reply) => {
    const projectId = idParam(req.params);
    const b = parse(CreateTodo, req.body);
    if (!getProject(db, projectId)) throw new HttpError(404, '프로젝트를 찾을 수 없습니다');
    checkDates(b.startDate, b.dueDate);
    const t = now().toISOString();
    const status = b.status ?? 'todo';
    const info = db
      .prepare('insert into todos(project_id, title, status, start_date, due_date, completed_at, url, created_at) values(?, ?, ?, ?, ?, ?, ?, ?)')
      .run(projectId, b.title, status, b.startDate ?? null, b.dueDate ?? null, status === 'done' ? t : null, b.url ?? null, t);
    return reply.code(201).send(getTodo(db, Number(info.lastInsertRowid)));
  });

  app.patch('/api/todos/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(PatchTodo, req.body);
    const cur = getTodo(db, id);
    if (!cur) throw new HttpError(404, '할 일을 찾을 수 없습니다');
    const start = b.startDate !== undefined ? b.startDate : cur.startDate;
    const due = b.dueDate !== undefined ? b.dueDate : cur.dueDate;
    checkDates(start, due);
    const status = b.status ?? cur.status;
    const completedAt = status === 'done' ? (cur.status === 'done' ? cur.completedAt : now().toISOString()) : null;
    db.prepare('update todos set title = ?, status = ?, start_date = ?, due_date = ?, url = ?, completed_at = ? where id = ?').run(
      b.title ?? cur.title,
      status,
      start,
      due,
      b.url !== undefined ? b.url : cur.url,
      completedAt,
      id,
    );
    return getTodo(db, id);
  });

  app.delete('/api/todos/:id', async (req, reply) => {
    const info = db.prepare('delete from todos where id = ?').run(idParam(req.params));
    if (!info.changes) throw new HttpError(404, '할 일을 찾을 수 없습니다');
    return reply.code(204).send();
  });
}
