import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from 'better-sqlite3';
import { HttpUrlSchema } from '../links.js';
import { HttpError, idParam, parse } from '../http.js';
import { getSetting, setSetting } from '../settings.js';
import { kstDate } from '../time.js';
import { KstDaySchema } from './dates.js';
import { stateAt } from './state.js';
import { ENTRY_STATUS, HOURS, LIMITS, PRESET_KIND, PROGRESS, presetLabelMax } from './rows.js';
import {
  addPresets,
  aiActivity,
  dayEntries,
  deleteEntry,
  entriesOf,
  getWorkItem,
  linkedTasks,
  pending,
  saveTags,
  search,
  writeEntry,
} from './repo.js';

const TARGET_KEY = 'work.daily_target_hours';

const text = (max: number) => z.string().max(max);
const Tags = z.array(z.string().trim().min(1).max(LIMITS.tag)).max(LIMITS.tags);

const ItemFields = z.object({
  workType: z.string().trim().min(1).max(LIMITS.workType),
  summary: text(LIMITS.summary),
  service: z.string().trim().min(1).max(LIMITS.service),
  category: z.string().trim().max(LIMITS.category),
  workClass: z.string().trim().max(LIMITS.category),
  startDate: KstDaySchema.nullable(),
  dueDate: KstDaySchema.nullable(),
  planned: z.boolean(),
  url: HttpUrlSchema.nullable(),
  note: text(LIMITS.note),
  projectId: z.number().int().positive().nullable(),
  tags: Tags,
});
const EntryBody = z.object({
  hours: HOURS.optional(),
  detail: text(LIMITS.entryDetail).optional(),
  status: ENTRY_STATUS,
  progress: PROGRESS.optional(),
});
const CreateItem = ItemFields.partial()
  .required({ workType: true, service: true })
  .extend({ entry: EntryBody.extend({ date: KstDaySchema }).optional() });
const PatchItem = ItemFields.partial();

const DateQuery = z.object({ date: KstDaySchema.optional() });
const Cursor2 = z
  .string()
  .regex(/^[^|]{1,40}\|\d{1,12}$/)
  .transform((s) => {
    const [a, b] = s.split('|');
    return { a: a as string, id: Number(b) };
  });

const PresetCreate = z.object({
  kind: PRESET_KIND,
  label: z.string().trim().min(1).max(LIMITS.workType),
  sort: z.number().int().optional(),
  defaults: z
    .object({
      service: z.string().trim().max(LIMITS.service).nullable(),
      category: z.string().trim().max(LIMITS.category).nullable(),
      workClass: z.string().trim().max(LIMITS.category).nullable(),
    })
    .partial()
    .optional(),
});
const PresetPatch = PresetCreate.omit({ kind: true }).partial().extend({ archived: z.boolean().optional() });

type PresetRow = {
  id: number;
  kind: string;
  label: string;
  sort: number;
  archived: number;
  default_service: string | null;
  default_category: string | null;
  default_work_class: string | null;
};
const toPreset = (r: PresetRow) => ({
  id: r.id,
  kind: r.kind,
  label: r.label,
  sort: r.sort,
  archived: !!r.archived,
  defaults: { service: r.default_service, category: r.default_category, workClass: r.default_work_class },
});

const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v === null || v.trim() === '' ? null : v.trim());

function itemExists(db: Database, id: number): void {
  if (!db.prepare('select 1 from work_items where id = ?').get(id)) throw new HttpError(404, '업무를 찾을 수 없습니다');
}

function checkDates(start: string | null | undefined, due: string | null | undefined) {
  if (start && due && due < start) throw new HttpError(400, '목표일은 착수일보다 앞설 수 없습니다');
}

function presetsFor(b: { workType?: string; service?: string; category?: string; workClass?: string }) {
  const out: { kind: 'service' | 'category' | 'work_class' | 'work_type'; label: string }[] = [];
  if (b.service !== undefined) out.push({ kind: 'service', label: b.service });
  if (b.category !== undefined) out.push({ kind: 'category', label: b.category });
  if (b.workClass !== undefined) out.push({ kind: 'work_class', label: b.workClass });
  if (b.workType !== undefined) out.push({ kind: 'work_type', label: b.workType });
  return out;
}

export function registerWorkRoutes(app: FastifyInstance, db: Database, now: () => Date): void {
  const targetHours = () => Number(getSetting(db, TARGET_KEY, '8'));

  app.get('/api/today', async (req) => {
    const q = parse(DateQuery.extend({ pendingCursor: Cursor2.optional() }), req.query);
    const date = q.date ?? kstDate(now());
    const entries = dayEntries(db, date);
    const total = Math.round(entries.reduce((s, e) => s + e.entry.hours, 0) * 10) / 10;
    const p = pending(db, date, q.pendingCursor ? { due: q.pendingCursor.a, id: q.pendingCursor.id } : null);
    return { date, targetHours: targetHours(), totalHours: total, overDay: total > 24, entries, pending: p.pending, pendingNext: p.next };
  });

  app.get('/api/work-items', async (req) => {
    const q = parse(
      z.object({
        q: z.string().trim().max(100).optional(),
        tag: z.string().trim().max(LIMITS.tag).optional(),
        status: z.enum(['planned', 'doing', 'done']).optional(),
        from: KstDaySchema.optional(),
        to: KstDaySchema.optional(),
        cursor: Cursor2.optional(),
      }),
      req.query,
    );
    return search(db, {
      q: q.q || undefined,
      tag: q.tag || undefined,
      status: q.status,
      from: q.from,
      to: q.to,
      cursor: q.cursor ? { activity: q.cursor.a, id: q.cursor.id } : undefined,
    });
  });

  app.get('/api/work-items/:id', async (req) => {
    const id = idParam(req.params);
    const { asOf } = parse(z.object({ asOf: KstDaySchema.optional() }), req.query);
    const item = getWorkItem(db, id);
    if (!item) throw new HttpError(404, '업무를 찾을 수 없습니다');
    const entries = entriesOf(db, id);
    return { item, asOf: asOf ?? null, state: stateAt(entries, item.planned, asOf), entries, tasks: linkedTasks(db, id) };
  });

  app.post('/api/work-items', async (req, reply) => {
    const b = parse(CreateItem, req.body);
    checkDates(b.startDate, b.dueDate);
    const stamp = now();
    const id = db.transaction(() => {
      const info = db
        .prepare(
          `insert into work_items(work_type, summary, service, category, work_class, start_date, due_date, planned, url, note, project_id, activity_date, created_at, updated_at)
           values(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          b.workType,
          b.summary ?? '',
          b.service,
          b.category ?? '',
          b.workClass ?? '',
          b.startDate ?? null,
          b.dueDate ?? null,
          b.planned ? 1 : 0,
          b.url ?? null,
          b.note ?? '',
          b.projectId ?? null,
          kstDate(stamp),
          stamp.toISOString(),
          stamp.toISOString(),
        );
      const newId = Number(info.lastInsertRowid);
      saveTags(db, newId, b.tags ?? []);
      addPresets(db, presetsFor(b));
      if (b.entry) {
        const { date, ...entry } = b.entry;
        writeEntry(db, newId, date, entry, stamp);
      }
      return newId;
    })();
    return reply.code(201).send({ id });
  });

  app.patch('/api/work-items/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(PatchItem, req.body);
    const cur = getWorkItem(db, id);
    if (!cur) throw new HttpError(404, '업무를 찾을 수 없습니다');
    checkDates(b.startDate !== undefined ? b.startDate : cur.startDate, b.dueDate !== undefined ? b.dueDate : cur.dueDate);
    const cols: [string, unknown][] = [];
    if (b.workType !== undefined) cols.push(['work_type', b.workType]);
    if (b.summary !== undefined) cols.push(['summary', b.summary]);
    if (b.service !== undefined) cols.push(['service', b.service]);
    if (b.category !== undefined) cols.push(['category', b.category]);
    if (b.workClass !== undefined) cols.push(['work_class', b.workClass]);
    if (b.startDate !== undefined) cols.push(['start_date', b.startDate]);
    if (b.dueDate !== undefined) cols.push(['due_date', b.dueDate]);
    if (b.planned !== undefined) cols.push(['planned', b.planned ? 1 : 0]);
    if (b.url !== undefined) cols.push(['url', b.url]);
    if (b.note !== undefined) cols.push(['note', b.note]);
    if (b.projectId !== undefined) cols.push(['project_id', b.projectId]);
    cols.push(['updated_at', now().toISOString()]);
    db.transaction(() => {
      db.prepare(`update work_items set ${cols.map(([c]) => `${c} = ?`).join(', ')} where id = ?`).run(...cols.map(([, v]) => v), id);
      if (b.tags !== undefined) saveTags(db, id, b.tags);
      addPresets(db, presetsFor(b));
    })();
    return getWorkItem(db, id);
  });

  app.delete('/api/work-items/:id', async (req, reply) => {
    const id = idParam(req.params);
    const r = db.prepare('delete from work_items where id = ?').run(id);
    if (r.changes === 0) throw new HttpError(404, '업무를 찾을 수 없습니다');
    return reply.code(204).send();
  });

  app.post('/api/work-items/:id/duplicate', async (req, reply) => {
    const id = idParam(req.params);
    const src = getWorkItem(db, id);
    if (!src) throw new HttpError(404, '업무를 찾을 수 없습니다');
    const stamp = now();
    const newId = db.transaction(() => {
      const info = db
        .prepare(
          `insert into work_items(work_type, summary, service, category, work_class, planned, url, activity_date, created_at, updated_at)
           values(?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(src.workType, src.summary, src.service, src.category, src.workClass, src.url, kstDate(stamp), stamp.toISOString(), stamp.toISOString());
      const nid = Number(info.lastInsertRowid);
      saveTags(db, nid, src.tags);
      return nid;
    })();
    return reply.code(201).send({ id: newId });
  });

  const EntryParams = z.object({ id: z.string(), date: KstDaySchema });
  app.put('/api/work-items/:id/entries/:date', async (req) => {
    const id = idParam(req.params);
    const { date } = parse(EntryParams, req.params);
    const b = parse(EntryBody, req.body);
    return writeEntry(db, id, date, b, now());
  });

  app.delete('/api/work-items/:id/entries/:date', async (req, reply) => {
    const id = idParam(req.params);
    const { date } = parse(EntryParams, req.params);
    itemExists(db, id);
    deleteEntry(db, id, date);
    return reply.code(204).send();
  });

  const taskParam = (params: unknown) => {
    const t = Number((params as { taskId?: string }).taskId);
    if (!Number.isInteger(t) || t <= 0) throw new HttpError(404, '작업을 찾을 수 없습니다');
    return t;
  };
  app.put('/api/work-items/:id/tasks/:taskId', async (req, reply) => {
    const id = idParam(req.params);
    const taskId = taskParam(req.params);
    itemExists(db, id);
    if (!db.prepare('select 1 from tasks where id = ?').get(taskId)) throw new HttpError(404, '작업을 찾을 수 없습니다');
    db.prepare('insert into work_item_tasks(work_item_id, task_id) values(?, ?) on conflict do nothing').run(id, taskId);
    return reply.code(204).send();
  });
  app.delete('/api/work-items/:id/tasks/:taskId', async (req, reply) => {
    const id = idParam(req.params);
    const taskId = taskParam(req.params);
    db.prepare('delete from work_item_tasks where work_item_id = ? and task_id = ?').run(id, taskId);
    return reply.code(204).send();
  });

  app.get('/api/work-presets', async () =>
    (db.prepare('select * from work_presets order by kind, archived, sort, label').all() as PresetRow[]).map(toPreset),
  );

  app.post('/api/work-presets', async (req, reply) => {
    const b = parse(PresetCreate, req.body);
    if (b.label.length > presetLabelMax(b.kind)) throw new HttpError(400, '이름이 너무 깁니다');
    if (db.prepare('select 1 from work_presets where kind = ? and label = ?').get(b.kind, b.label)) throw new HttpError(409, '이미 있는 항목입니다');
    const d = b.kind === 'work_type' ? (b.defaults ?? {}) : {};
    const info = db
      .prepare(
        `insert into work_presets(kind, label, sort, default_service, default_category, default_work_class)
         values(?, ?, coalesce(?, (select max(sort) + 1 from work_presets where kind = ?), 0), ?, ?, ?)`,
      )
      .run(b.kind, b.label, b.sort ?? null, b.kind, blankToNull(d.service) ?? null, blankToNull(d.category) ?? null, blankToNull(d.workClass) ?? null);
    return reply.code(201).send(toPreset(db.prepare('select * from work_presets where id = ?').get(Number(info.lastInsertRowid)) as PresetRow));
  });

  app.patch('/api/work-presets/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(PresetPatch, req.body);
    const cur = db.prepare('select * from work_presets where id = ?').get(id) as PresetRow | undefined;
    if (!cur) throw new HttpError(404, '찾을 수 없습니다');
    const cols: [string, unknown][] = [];
    if (b.label !== undefined) {
      if (b.label.length > presetLabelMax(cur.kind as 'work_type')) throw new HttpError(400, '이름이 너무 깁니다');
      const dup = db.prepare('select id from work_presets where kind = ? and label = ?').get(cur.kind, b.label) as { id: number } | undefined;
      if (dup && dup.id !== id) throw new HttpError(409, '이미 있는 항목입니다');
      cols.push(['label', b.label]);
    }
    if (b.sort !== undefined) cols.push(['sort', b.sort]);
    if (b.archived !== undefined) cols.push(['archived', b.archived ? 1 : 0]);
    if (b.defaults && cur.kind === 'work_type') {
      if (b.defaults.service !== undefined) cols.push(['default_service', blankToNull(b.defaults.service)]);
      if (b.defaults.category !== undefined) cols.push(['default_category', blankToNull(b.defaults.category)]);
      if (b.defaults.workClass !== undefined) cols.push(['default_work_class', blankToNull(b.defaults.workClass)]);
    }
    if (cols.length) db.prepare(`update work_presets set ${cols.map(([c]) => `${c} = ?`).join(', ')} where id = ?`).run(...cols.map(([, v]) => v), id);
    return toPreset(db.prepare('select * from work_presets where id = ?').get(id) as PresetRow);
  });

  app.get('/api/work-defaults', async (req) => {
    const { tag } = parse(z.object({ tag: z.string().trim().min(1).max(LIMITS.tag) }), req.query);
    const r = db
      .prepare(
        `select i.service, i.category, i.work_class workClass from work_items i
         join work_item_tags t on t.work_item_id = i.id and t.position = 0 and t.tag = ?
         order by i.updated_at desc, i.id desc limit 1`,
      )
      .get(tag) as { service: string; category: string; workClass: string } | undefined;
    return r ?? null;
  });

  app.get('/api/work-settings', async () => ({ dailyTargetHours: targetHours() }));
  app.patch('/api/work-settings', async (req) => {
    const b = parse(z.object({ dailyTargetHours: z.number().min(1).max(24) }), req.body);
    setSetting(db, TARGET_KEY, String(b.dailyTargetHours));
    return { dailyTargetHours: targetHours() };
  });

  app.get('/api/ai-activity', async (req) => {
    const q = parse(DateQuery.extend({ cursor: Cursor2.optional() }), req.query);
    const date = q.date ?? kstDate(now());
    return aiActivity(db, date, q.cursor ? { at: q.cursor.a, id: q.cursor.id } : null);
  });
}

