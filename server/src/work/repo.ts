import type { Database } from 'better-sqlite3';
import { HttpError } from '../http.js';
import { kstDayRange } from '../time.js';
import { stateAt, reopenProgress, type EntryLite, type EntryStatus, type WorkState, type WorkStatus } from './state.js';

export type WorkItem = {
  id: number;
  workType: string;
  summary: string;
  service: string;
  category: string;
  workClass: string;
  startDate: string | null;
  dueDate: string | null;
  planned: boolean;
  url: string | null;
  note: string;
  projectId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};
export type WorkEntry = { id: number; workItemId: number; date: string; hours: number; detail: string; status: EntryStatus; progress: number; createdAt: string };

export type ItemRow = {
  id: number;
  work_type: string;
  summary: string;
  service: string;
  category: string;
  work_class: string;
  start_date: string | null;
  due_date: string | null;
  planned: number;
  url: string | null;
  note: string;
  project_id: number | null;
  activity_date: string;
  created_at: string;
  updated_at: string;
};
type EntryRow = { id: number; work_item_id: number; date: string; hours: number; detail: string; status: EntryStatus; progress: number; created_at: string };

export function toItem(r: ItemRow, tags: string[]): WorkItem {
  return {
    id: r.id,
    workType: r.work_type,
    summary: r.summary,
    service: r.service,
    category: r.category,
    workClass: r.work_class,
    startDate: r.start_date,
    dueDate: r.due_date,
    planned: !!r.planned,
    url: r.url,
    note: r.note,
    projectId: r.project_id,
    tags,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toEntry(r: EntryRow): WorkEntry {
  return { id: r.id, workItemId: r.work_item_id, date: r.date, hours: r.hours, detail: r.detail, status: r.status, progress: r.progress, createdAt: r.created_at };
}

const lite = (e: { date: string; status: EntryStatus; progress: number }): EntryLite => ({ date: e.date, status: e.status, progress: e.progress });

/** 여러 업무의 태그. 입력 순서(position)대로 */
export function tagsOf(db: Database, ids: number[]): Map<number, string[]> {
  const out = new Map<number, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return out;
  const rows = db
    .prepare(`select work_item_id id, tag from work_item_tags where work_item_id in (select value from json_each(?)) order by work_item_id, position`)
    .all(JSON.stringify(ids)) as { id: number; tag: string }[];
  for (const r of rows) out.get(r.id)?.push(r.tag);
  return out;
}

/** 여러 업무의 기록(상태 계산용, detail 없음). 날짜 오름차순 */
export function liteEntriesOf(db: Database, ids: number[], upTo?: string): Map<number, EntryLite[]> {
  const out = new Map<number, EntryLite[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return out;
  const rows = db
    .prepare(
      `select work_item_id id, date, status, progress from work_entries
       where work_item_id in (select value from json_each(?)) and (? is null or date <= ?) order by work_item_id, date`,
    )
    .all(JSON.stringify(ids), upTo ?? null, upTo ?? null) as { id: number; date: string; status: EntryStatus; progress: number }[];
  for (const r of rows) out.get(r.id)?.push(lite(r));
  return out;
}

export function itemRows(db: Database, ids: number[]): ItemRow[] {
  if (ids.length === 0) return [];
  return db.prepare('select * from work_items where id in (select value from json_each(?))').all(JSON.stringify(ids)) as ItemRow[];
}

export function getWorkItem(db: Database, id: number): WorkItem | null {
  const r = db.prepare('select * from work_items where id = ?').get(id) as ItemRow | undefined;
  return r ? toItem(r, tagsOf(db, [id]).get(id) ?? []) : null;
}

export function entriesOf(db: Database, itemId: number): WorkEntry[] {
  return (db.prepare('select * from work_entries where work_item_id = ? order by date').all(itemId) as EntryRow[]).map(toEntry);
}

/** activity_date 다시 계산. 마지막 기록일, 없으면 등록일(KST). id가 없으면 전부. */
export function refreshActivity(db: Database, itemId?: number): void {
  const sql = `update work_items set activity_date = coalesce((select max(date) from work_entries e where e.work_item_id = work_items.id), date(created_at, '+9 hours'))`;
  if (itemId === undefined) db.prepare(sql).run();
  else db.prepare(`${sql} where id = ?`).run(itemId);
}

export function saveTags(db: Database, itemId: number, tags: string[]): void {
  db.prepare('delete from work_item_tags where work_item_id = ?').run(itemId);
  const ins = db.prepare('insert into work_item_tags(work_item_id, tag, position) values(?, ?, ?)');
  cleanTags(tags).forEach((t, i) => ins.run(itemId, t, i));
}

export function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.trim()).filter((t) => t !== ''))];
}

/** 비어 있지 않은 값을 프리셋에 더한다. 이미 있으면(숨긴 것 포함) 그대로 둔다. */
export function addPresets(db: Database, values: { kind: 'service' | 'category' | 'work_class' | 'work_type'; label: string }[]): void {
  const ins = db.prepare(
    `insert into work_presets(kind, label, sort) values(?, ?, coalesce((select max(sort) + 1 from work_presets where kind = ?), 0))
     on conflict(kind, label) do nothing`,
  );
  for (const v of values) {
    const label = v.label.trim();
    if (label) ins.run(v.kind, label, v.kind);
  }
}

export type EntryInput = { hours?: number; detail?: string; status: EntryStatus; progress?: number };

export function normalizeDetail(s: string): string {
  return s.replace(/\r\n?/g, '\n');
}

/** 그날 기록 쓰기(있으면 고침). 설계 5.4. */
export function writeEntry(db: Database, itemId: number, date: string, input: EntryInput, now: Date): WorkEntry {
  return db.transaction(() => {
    const item = db.prepare('select planned from work_items where id = ?').get(itemId) as { planned: number } | undefined;
    if (!item) throw new HttpError(404, '업무를 찾을 수 없습니다');
    const all = liteEntriesOf(db, [itemId]).get(itemId) ?? [];
    const cur = db.prepare('select * from work_entries where work_item_id = ? and date = ?').get(itemId, date) as EntryRow | undefined;
    let progress: number;
    if (input.status === 'done') progress = 100;
    else if (input.progress !== undefined) {
      if (input.progress > 99) throw new HttpError(400, '진행 중 진척도는 0~99입니다');
      progress = input.progress;
    } else if (cur && cur.status === 'doing') progress = cur.progress;
    else if (cur) progress = reopenProgress(all, date);
    else {
      const s = stateAt(all, !!item.planned, date);
      progress = s.status === 'done' ? reopenProgress(all, date) : s.progress;
    }
    const hours = input.hours ?? cur?.hours ?? 0;
    const detail = input.detail !== undefined ? normalizeDetail(input.detail) : (cur?.detail ?? '');
    const stamp = now.toISOString();
    if (cur) {
      db.prepare('update work_entries set hours = ?, detail = ?, status = ?, progress = ?, updated_at = ? where id = ?').run(hours, detail, input.status, progress, stamp, cur.id);
    } else {
      db.prepare('insert into work_entries(work_item_id, date, hours, detail, status, progress, created_at, updated_at) values(?, ?, ?, ?, ?, ?, ?, ?)').run(
        itemId,
        date,
        hours,
        detail,
        input.status,
        progress,
        stamp,
        stamp,
      );
    }
    refreshActivity(db, itemId);
    return toEntry(db.prepare('select * from work_entries where work_item_id = ? and date = ?').get(itemId, date) as EntryRow);
  })();
}

export function deleteEntry(db: Database, itemId: number, date: string): void {
  db.transaction(() => {
    const r = db.prepare('delete from work_entries where work_item_id = ? and date = ?').run(itemId, date);
    if (r.changes === 0) throw new HttpError(404, '기록을 찾을 수 없습니다');
    refreshActivity(db, itemId);
  })();
}

// ---- 조회 ----

/** 기준일 d의 상태를 내는 SQL 조각(상관 서브쿼리, UNIQUE(work_item_id, date) 인덱스) */
const latestStatus = (upTo: string | null) =>
  `(select e.status from work_entries e where e.work_item_id = i.id${upTo ? ` and e.date <= ${upTo}` : ''} order by e.date desc limit 1)`;
const statusExpr = (upTo: string | null) =>
  `coalesce(${latestStatus(upTo)}, case when i.planned = 1 then 'planned' else 'doing' end)`;

/** 날짜 d에 있던 업무(설계 5.4 마지막 항목) */
const existedSql = (d: string) =>
  `(exists(select 1 from work_entries e where e.work_item_id = i.id and e.date <= ${d})
    or i.start_date <= ${d} or (i.start_date is null and date(i.created_at, '+9 hours') <= ${d}))`;

export type SearchQuery = {
  q?: string;
  tag?: string;
  status?: WorkStatus;
  from?: string;
  to?: string;
  cursor?: { activity: string; id: number };
  limit: number;
};

export function searchSql(o: SearchQuery): { sql: string; params: Record<string, unknown> } {
  const where: string[] = [];
  const params: Record<string, unknown> = { limit: o.limit };
  if (o.q) {
    params.q = o.q.toLowerCase();
    where.push(
      `(instr(lower(i.work_type), @q) > 0 or instr(lower(i.summary), @q) > 0
        or exists(select 1 from work_entries e where e.work_item_id = i.id and instr(lower(e.detail), @q) > 0))`,
    );
  }
  if (o.tag) {
    params.tag = o.tag;
    where.push('exists(select 1 from work_item_tags t where t.work_item_id = i.id and t.tag = @tag)');
  }
  if (o.status) {
    params.status = o.status;
    where.push(`${statusExpr(null)} = @status`);
  }
  if (o.from || o.to) {
    params.from = o.from ?? '0000-01-01';
    params.to = o.to ?? '9999-12-31';
    where.push('exists(select 1 from work_entries e where e.work_item_id = i.id and e.date between @from and @to)');
  }
  if (o.cursor) {
    params.ca = o.cursor.activity;
    params.cid = o.cursor.id;
    where.push('(i.activity_date < @ca or (i.activity_date = @ca and i.id < @cid))');
  }
  const sql = `select i.* from work_items i indexed by work_items_activity
    ${where.length ? `where ${where.join(' and ')}` : ''}
    order by i.activity_date desc, i.id desc limit @limit`;
  return { sql, params };
}

export type ItemWithState = { item: WorkItem; state: WorkState };

/** 업무 줄들에 태그·상태를 채운다(그 업무들의 기록만 읽음) */
export function withState(db: Database, rows: ItemRow[], asOf?: string): ItemWithState[] {
  const ids = rows.map((r) => r.id);
  const tags = tagsOf(db, ids);
  const entries = liteEntriesOf(db, ids, asOf);
  return rows.map((r) => ({ item: toItem(r, tags.get(r.id) ?? []), state: stateAt(entries.get(r.id) ?? [], !!r.planned, asOf) }));
}

export function search(db: Database, o: Omit<SearchQuery, 'limit'>): { items: ItemWithState[]; next: string | null } {
  const PAGE = 50;
  const { sql, params } = searchSql({ ...o, limit: PAGE + 1 });
  const rows = db.prepare(sql).all(params) as ItemRow[];
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return { items: withState(db, page), next: rows.length > PAGE && last ? `${last.activity_date}|${last.id}` : null };
}

export type PendingItem = ItemWithState & { late: boolean };

export function pending(db: Database, date: string, cursor: { due: string; id: number } | null): { pending: PendingItem[]; next: string | null } {
  const PAGE = 100;
  const rows = db
    .prepare(
      `select i.* from work_items i
       where ${existedSql('@d')}
         and not exists(select 1 from work_entries e where e.work_item_id = i.id and e.date = @d)
         and ${statusExpr('@d')} <> 'done'
         and (coalesce(i.due_date, '9999-12-31') > @cd or (coalesce(i.due_date, '9999-12-31') = @cd and i.id > @cid))
       order by coalesce(i.due_date, '9999-12-31'), i.id limit @limit`,
    )
    .all({ d: date, cd: cursor?.due ?? '', cid: cursor?.id ?? 0, limit: PAGE + 1 }) as ItemRow[];
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    pending: withState(db, page, date).map((x) => ({ ...x, late: !!x.item.dueDate && x.item.dueDate < date })),
    next: rows.length > PAGE && last ? `${last.due_date ?? '9999-12-31'}|${last.id}` : null,
  };
}

export function dayEntries(db: Database, date: string): { entry: WorkEntry; item: WorkItem }[] {
  const entries = (db.prepare('select * from work_entries where date = ? order by created_at, id').all(date) as EntryRow[]).map(toEntry);
  const ids = [...new Set(entries.map((e) => e.workItemId))];
  const items = new Map(itemRows(db, ids).map((r) => [r.id, r]));
  const tags = tagsOf(db, ids);
  return entries.map((e) => ({ entry: e, item: toItem(items.get(e.workItemId) as ItemRow, tags.get(e.workItemId) ?? []) }));
}

export type AiTask = { id: number; tool: string; toolName: string; projectName: string | null; status: string; title: string | null; lastAt: string; workItemIds: number[] };

export function aiActivity(db: Database, date: string, cursor: { at: string; id: number } | null): { tasks: AiTask[]; next: string | null } {
  const PAGE = 50;
  const { startUtc, endUtc } = kstDayRange(date);
  const rows = db
    .prepare(
      `select t.id, t.tool, tl.name toolName, p.name projectName, t.status, t.title, max(e.at) lastAt
       from agent_events e join tasks t on t.id = e.task_id join tools tl on tl.slug = t.tool left join projects p on p.id = t.project_id
       where e.at >= @s and e.at < @e
       group by t.id
       having @ca is null or max(e.at) < @ca or (max(e.at) = @ca and t.id < @cid)
       order by lastAt desc, t.id desc limit @limit`,
    )
    .all({ s: startUtc, e: endUtc, ca: cursor?.at ?? null, cid: cursor?.id ?? 0, limit: PAGE + 1 }) as Omit<AiTask, 'workItemIds'>[];
  const page = rows.slice(0, PAGE);
  const links = db.prepare('select work_item_id id from work_item_tasks where task_id = ? order by work_item_id');
  const last = page[page.length - 1];
  return {
    tasks: page.map((t) => ({ ...t, workItemIds: (links.all(t.id) as { id: number }[]).map((x) => x.id) })),
    next: rows.length > PAGE && last ? `${last.lastAt}|${last.id}` : null,
  };
}

export function linkedTasks(db: Database, itemId: number): { id: number; tool: string; toolName: string; projectName: string | null; title: string | null; status: string }[] {
  return db
    .prepare(
      `select t.id, t.tool, tl.name toolName, p.name projectName, t.title, t.status
       from work_item_tasks w join tasks t on t.id = w.task_id join tools tl on tl.slug = t.tool left join projects p on p.id = t.project_id
       where w.work_item_id = ? order by t.last_event_at desc, t.id desc`,
    )
    .all(itemId) as { id: number; tool: string; toolName: string; projectName: string | null; title: string | null; status: string }[];
}

