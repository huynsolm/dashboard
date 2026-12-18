import { z } from 'zod';
import type { Database } from 'better-sqlite3';
import { KstDaySchema, addDays, weekRange, weekdayOf } from './dates.js';
import { stateAt, type EntryLite, type EntryStatus } from './state.js';
import { liteEntriesOf, tagsOf, itemRows, type ItemRow } from './repo.js';

// 설계 10.1
export const REPORT_LIMITS = { rows: 200, detail: 20_000, text: 500, memo: 5_000, bodyBytes: 1024 * 1024 } as const;

export type ReportRow = {
  service: string;
  category: string;
  workClass: string;
  workType: string;
  detail: string;
  startDate: string | null;
  dueDate: string | null;
  progress: number | null;
  doneDate: string | null;
  hours: number | null;
  note: string;
  source: { workItemIds: number[]; entryIds: number[] };
};
export type WeeklyOptions = { detail: 'full' | 'brief'; weekend: boolean };
export type ReportOptions = Record<string, never> | WeeklyOptions;
export type ReportKind = 'daily' | 'weekly';

const oneDecimal = (h: number) => Math.abs(h * 10 - Math.round(h * 10)) < 1e-9;
const t = z.string().max(REPORT_LIMITS.text);
const rowSchema = (maxHours: number) =>
  z.object({
    service: t,
    category: t,
    workClass: t,
    workType: t,
    detail: z.string().max(REPORT_LIMITS.detail),
    startDate: KstDaySchema.nullable(),
    dueDate: KstDaySchema.nullable(),
    progress: z.number().int().min(0).max(100).nullable(),
    doneDate: KstDaySchema.nullable(),
    hours: z.number().min(0).max(maxHours).refine(oneDecimal, '시간은 소수 첫째 자리까지').nullable(),
    note: t,
    source: z.object({ workItemIds: z.array(z.number().int().positive()).max(1000), entryIds: z.array(z.number().int().positive()).max(5000) }),
  });
export const ReportRowSchema = rowSchema(168);

export function reportRowsSchema(kind: ReportKind) {
  return z.array(rowSchema(kind === 'daily' ? 24 : 168)).max(REPORT_LIMITS.rows);
}

export function optionsSchema(kind: ReportKind) {
  return kind === 'daily' ? z.object({}).strict() : z.object({ detail: z.enum(['full', 'brief']), weekend: z.boolean() }).strict();
}

export function reportEnd(kind: ReportKind, start: string, options: ReportOptions): string {
  return kind === 'daily' ? start : addDays(start, (options as WeeklyOptions).weekend ? 6 : 4);
}

export function headLine(done: boolean, tags: string[], workType: string, summary: string): string {
  let s = done ? '[작업 완료] ' : '[진행 중] ';
  if (tags.length) s += `${tags.join(', ')} - `;
  s += workType;
  if (summary) s += ` : ${summary}`;
  return s;
}

const round1 = (h: number) => Math.round(h * 10) / 10;

// ---- 정렬(설계 7절 머리): 프리셋 sort 순, 없는 값은 그 뒤 가나다순 ----
type GroupKey = { service: string; category: string; workClass: string };
function keyComparer(db: Database): (a: GroupKey, b: GroupKey) => number {
  const rows = db.prepare('select kind, label, sort from work_presets').all() as { kind: string; label: string; sort: number }[];
  const rank = new Map(rows.map((r) => [`${r.kind}\u0000${r.label}`, r.sort]));
  const one = (kind: string, a: string, b: string) => {
    const ra = rank.get(`${kind}\u0000${a}`);
    const rb = rank.get(`${kind}\u0000${b}`);
    if (ra !== undefined && rb !== undefined) return ra - rb || a.localeCompare(b, 'ko');
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.localeCompare(b, 'ko');
  };
  return (a, b) => one('service', a.service, b.service) || one('category', a.category, b.category) || one('work_class', a.workClass, b.workClass);
}

type EntryRow = { id: number; work_item_id: number; date: string; hours: number; detail: string; status: EntryStatus; progress: number };

function loadItems(db: Database, ids: number[], upTo: string) {
  const items = new Map(itemRows(db, ids).map((r) => [r.id, r]));
  return { items, tags: tagsOf(db, ids), history: liteEntriesOf(db, ids, upTo) };
}

/** 일일: 그날 기록 한 줄 = 보고서 한 줄(설계 7.1) */
export function dailyRows(db: Database, date: string): ReportRow[] {
  const entries = db.prepare('select * from work_entries where date = ? order by created_at, id').all(date) as EntryRow[];
  const ids = [...new Set(entries.map((e) => e.work_item_id))];
  const { items, tags, history } = loadItems(db, ids, date);
  const cmp = keyComparer(db);
  const rows = entries.map((e, order) => {
    const it = items.get(e.work_item_id) as ItemRow;
    const done = e.status === 'done';
    const head = headLine(done, tags.get(it.id) ?? [], it.work_type, it.summary);
    const row: ReportRow = {
      service: it.service,
      category: it.category,
      workClass: it.work_class,
      workType: it.work_type,
      detail: e.detail ? `${head}\n${e.detail}` : head,
      startDate: it.start_date,
      dueDate: it.due_date,
      progress: e.progress,
      doneDate: done ? stateAt(history.get(it.id) ?? [], !!it.planned, date).doneDate : null,
      hours: e.hours,
      note: it.note,
      source: { workItemIds: [it.id], entryIds: [e.id] },
    };
    return { row, order };
  });
  rows.sort((a, b) => cmp(a.row, b.row) || a.order - b.order);
  return rows.map((r) => r.row);
}

/** 주간: (서비스, 분류, 업무구분) 묶음 하나 = 한 줄(설계 7.2) */
export function weeklyRows(db: Database, monday: string, opts: WeeklyOptions): { rows: ReportRow[]; weekendExcluded: { count: number; hours: number } | null } {
  const { start, end } = weekRange(monday, opts.weekend);
  const entries = db.prepare('select * from work_entries where date between ? and ? order by date, id').all(start, end) as EntryRow[];
  const ids = [...new Set(entries.map((e) => e.work_item_id))];
  const { items, tags, history } = loadItems(db, ids, end);
  const weekOf = new Map<number, EntryRow[]>();
  for (const e of entries) {
    const list = weekOf.get(e.work_item_id) ?? [];
    list.push(e);
    weekOf.set(e.work_item_id, list);
  }
  // 묶음 안 업무 순서: 그 주 첫 기록일 → id
  const ordered = ids
    .map((id) => ({ id, first: (weekOf.get(id) as EntryRow[])[0].date }))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.id - b.id))
    .map((x) => items.get(x.id) as ItemRow);

  const groups = new Map<string, ItemRow[]>();
  for (const it of ordered) {
    const k = JSON.stringify([it.service, it.category, it.work_class]);
    const g = groups.get(k) ?? [];
    g.push(it);
    groups.set(k, g);
  }

  const rows: ReportRow[] = [];
  for (const g of groups.values()) {
    const first = g[0];
    const workTypes: string[] = [];
    const notes: string[] = [];
    const details: string[] = [];
    const states = g.map((it) => stateAt(history.get(it.id) ?? ([] as EntryLite[]), !!it.planned, end));
    let hours = 0;
    const entryIds: number[] = [];
    g.forEach((it, i) => {
      if (!workTypes.includes(it.work_type)) workTypes.push(it.work_type);
      if (it.note && !notes.includes(it.note)) notes.push(it.note);
      const week = weekOf.get(it.id) as EntryRow[];
      const block = [headLine(states[i].status === 'done', tags.get(it.id) ?? [], it.work_type, it.summary)];
      let prev: string | null = null;
      for (const e of week) {
        hours += e.hours;
        entryIds.push(e.id);
        if (opts.detail !== 'full' || !e.detail || e.detail === prev) continue;
        block.push(e.detail);
        prev = e.detail;
      }
      details.push(block.join('\n'));
    });
    const starts = g.map((it) => it.start_date).filter((d): d is string => !!d);
    const dues = g.map((it) => it.due_date).filter((d): d is string => !!d);
    const allDone = states.every((s) => s.status === 'done');
    rows.push({
      service: first.service,
      category: first.category,
      workClass: first.work_class,
      workType: workTypes.join(' / '),
      detail: details.join('\n'),
      startDate: starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null,
      dueDate: dues.length ? dues.reduce((a, b) => (a > b ? a : b)) : null,
      progress: Math.min(...states.map((s) => s.progress)),
      doneDate: allDone ? states.map((s) => s.doneDate as string).reduce((a, b) => (a > b ? a : b)) : null,
      hours: round1(hours),
      note: notes.join('\n'),
      source: { workItemIds: g.map((it) => it.id), entryIds },
    });
  }
  const cmp = keyComparer(db);
  rows.sort(cmp);
  return { rows, weekendExcluded: opts.weekend ? null : weekendOf(db, monday) };
}

/** 그 주 토·일 기록(주간에서 뺀 것). 없으면 null */
export function weekendOf(db: Database, monday: string): { count: number; hours: number } | null {
  const r = db.prepare('select count(*) c, coalesce(sum(hours), 0) h from work_entries where date between ? and ?').get(addDays(monday, 5), addDays(monday, 6)) as { c: number; h: number };
  return r.c ? { count: r.c, hours: round1(r.h) } : null;
}

export function isMonday(date: string): boolean {
  return weekdayOf(date) === 1;
}
