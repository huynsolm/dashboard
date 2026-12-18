import { test, expect } from 'vitest';
import { authedApp, mkTask } from './helpers.js';
import { dailyRows, weeklyRows, headLine, reportRowsSchema, optionsSchema, reportEnd, type ReportRow } from '../src/work/report.js';

const NOW = new Date('2026-12-18T03:00:00Z');
function app(now: Date = NOW) {
  return authedApp({ now: () => now });
}
type A = ReturnType<typeof app>;
const base = { workType: '팝업 교체', service: '서비스1', category: '운영 관리', workClass: '운영' };

async function create(a: A, body: Record<string, unknown> = {}): Promise<number> {
  const r = await a.call('POST', '/api/work-items', { ...base, ...body });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id;
}
async function put(a: A, id: number, date: string, body: Record<string, unknown>) {
  const r = await a.call('PUT', `/api/work-items/${id}/entries/${date}`, body);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
function row(over: Partial<ReportRow> = {}): ReportRow {
  return {
    service: '서비스1',
    category: '',
    workClass: '',
    workType: '팝업 교체',
    detail: '',
    startDate: null,
    dueDate: null,
    progress: null,
    doneDate: null,
    hours: null,
    note: '',
    source: { workItemIds: [], entryIds: [] },
    ...over,
  };
}

test('headLine omits empty tags and summary', () => {
  expect(headLine(false, [], '팝업 교체', '')).toBe('[진행 중] 팝업 교체');
  expect(headLine(true, ['고객A', '고객B'], '팝업 교체', '12월 팝업')).toBe('[작업 완료] 고객A, 고객B - 팝업 교체 : 12월 팝업');
});

test('daily row per entry with entry status, done date and detail under the head line', async () => {
  const a = app();
  const id = await create(a, { tags: ['고객A'], summary: '12월 팝업', startDate: '2026-12-14', dueDate: '2026-12-18', note: '비고1' });
  const e = await put(a, id, '2026-12-18', { status: 'done', hours: 1.5, detail: '- PC\n- 모바일' });
  expect(dailyRows(a.db, '2026-12-18')).toEqual([
    {
      service: '서비스1',
      category: '운영 관리',
      workClass: '운영',
      workType: '팝업 교체',
      detail: '[작업 완료] 고객A - 팝업 교체 : 12월 팝업\n- PC\n- 모바일',
      startDate: '2026-12-14',
      dueDate: '2026-12-18',
      progress: 100,
      doneDate: '2026-12-18',
      hours: 1.5,
      note: '비고1',
      source: { workItemIds: [id], entryIds: [e.id] },
    },
  ]);
});

test('daily done date is the first done after the last doing, even on a later done entry', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-15', { status: 'done' });
  await put(a, id, '2026-12-16', { status: 'done', hours: 1 });
  expect(dailyRows(a.db, '2026-12-16')[0]).toMatchObject({ progress: 100, doneDate: '2026-12-15' });
});

test('past daily draft keeps that day status after the item is reopened later', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-15', { status: 'done' });
  await put(a, id, '2026-12-17', { status: 'doing', progress: 80 });
  const r = dailyRows(a.db, '2026-12-15')[0];
  expect(r.detail.startsWith('[작업 완료]')).toBe(true);
  expect(r.doneDate).toBe('2026-12-15');
  expect(dailyRows(a.db, '2026-12-17')[0]).toMatchObject({ progress: 80, doneDate: null });
});

test('weekly groups by service, category and work class with min/max/sum rules', async () => {
  const a = app();
  const x = await create(a, { workType: '팝업 교체', startDate: '2026-12-14' });
  const y = await create(a, { workType: '배너 수정', dueDate: '2026-12-19' });
  const z = await create(a, { workType: '팝업 교체' });
  for (const d of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']) await put(a, x, d, { status: 'doing', progress: 50, hours: 8 });
  await put(a, y, '2026-12-15', { status: 'doing', progress: 30, hours: 1 });
  await put(a, z, '2026-12-16', { status: 'done', hours: 0.5 });
  const { rows } = weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ workType: '팝업 교체 / 배너 수정', startDate: '2026-12-14', dueDate: '2026-12-19', doneDate: null, hours: 41.5 });
  expect(rows[0].progress).toBe(30); // min(50, 30, 100)
  expect(rows[0].source.workItemIds).toEqual([x, y, z]);
});

test('weekly done date only when every item is done by the base day, and then the latest one', async () => {
  const a = app();
  const x = await create(a);
  const y = await create(a);
  await put(a, x, '2026-12-15', { status: 'done' });
  await put(a, y, '2026-12-17', { status: 'done' });
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false }).rows[0]).toMatchObject({ progress: 100, doneDate: '2026-12-17' });
});

test('weekly full mode appends the week details by date; brief keeps head lines only', async () => {
  const a = app();
  const x = await create(a, { tags: ['고객A'], summary: '12월' });
  await put(a, x, '2026-12-14', { status: 'doing', progress: 10, detail: '- PC' });
  await put(a, x, '2026-12-15', { status: 'doing', progress: 20, detail: '' });
  await put(a, x, '2026-12-16', { status: 'doing', progress: 30, detail: '- PC' });
  await put(a, x, '2026-12-17', { status: 'doing', progress: 40, detail: '- 모바일' });
  await put(a, x, '2026-12-11', { status: 'doing', progress: 5, detail: '지난주' });
  const full = weeklyRows(a.db, '2026-12-14', { detail: 'full', weekend: false }).rows[0];
  expect(full.detail).toBe('[진행 중] 고객A - 팝업 교체 : 12월\n- PC\n- 모바일');
  const brief = weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false }).rows[0];
  expect(brief.detail).toBe('[진행 중] 고객A - 팝업 교체 : 12월');
});

test('weekly weekend off excludes Sat/Sun and reports them; weekend on includes them with Sunday as the base day', async () => {
  const a = app();
  const x = await create(a);
  await put(a, x, '2026-12-18', { status: 'done', hours: 1 });
  await put(a, x, '2026-12-19', { status: 'doing', progress: 90, hours: 2 });
  const off = weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false });
  expect(off.rows[0]).toMatchObject({ hours: 1, progress: 100, doneDate: '2026-12-18' });
  expect(off.rows[0].detail.startsWith('[작업 완료]')).toBe(true);
  expect(off.weekendExcluded).toEqual({ count: 1, hours: 2 });
  const on = weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: true });
  expect(on.rows[0]).toMatchObject({ hours: 3, progress: 90, doneDate: null });
  expect(on.rows[0].detail.startsWith('[진행 중]')).toBe(true);
  expect(on.weekendExcluded).toBeNull();
});

test('weekly accepts 40 and 48 hours and rejects 169', () => {
  expect(reportRowsSchema('weekly').safeParse([row({ hours: 40 }), row({ hours: 48 })]).success).toBe(true);
  expect(reportRowsSchema('weekly').safeParse([row({ hours: 169 })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ hours: 25 })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ hours: 1.25 })]).success).toBe(false);
});

test('report row limits', () => {
  expect(reportRowsSchema('daily').safeParse(Array.from({ length: 201 }, () => row())).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ detail: 'x'.repeat(20001) })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ note: 'x'.repeat(501) })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ startDate: '2026-02-30' })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ progress: 101 })]).success).toBe(false);
  expect(reportRowsSchema('daily').safeParse([row({ detail: 'x'.repeat(20000), progress: 0, hours: 0 })]).success).toBe(true);
});

test('options must match the kind', () => {
  expect(optionsSchema('daily').safeParse({}).success).toBe(true);
  expect(optionsSchema('daily').safeParse({ detail: 'full' }).success).toBe(false);
  expect(optionsSchema('weekly').safeParse({ detail: 'brief', weekend: true }).success).toBe(true);
  expect(optionsSchema('weekly').safeParse({ detail: 'brief' }).success).toBe(false);
  expect(reportEnd('daily', '2026-12-18', {})).toBe('2026-12-18');
  expect(reportEnd('weekly', '2026-12-28', { detail: 'full', weekend: false })).toBe('2027-01-01');
  expect(reportEnd('weekly', '2026-12-28', { detail: 'full', weekend: true })).toBe('2027-01-03');
});

test('weekly notes join non-empty notes once per value', async () => {
  const a = app();
  for (const note of ['a', '', 'b', 'a']) {
    const id = await create(a, { note });
    await put(a, id, '2026-12-14', { status: 'doing' });
  }
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false }).rows[0].note).toBe('a\nb');
});

test('groups order by preset sort then Korean name; rows inside by first entry date then id', async () => {
  const a = app();
  await a.call('POST', '/api/work-presets', { kind: 'service', label: '하나', sort: 0 });
  await a.call('POST', '/api/work-presets', { kind: 'service', label: '가나', sort: 5 });
  // 프리셋에 없는 값('다', '나')은 그 뒤 가나다순 — 자동 추가를 막으려고 직접 넣는다
  const ins = a.db.prepare("insert into work_items(work_type, service, activity_date, created_at, updated_at) values(?, ?, '2026-12-18', ?, ?)");
  const mk = (t: string, s: string) => Number(ins.run(t, s, NOW.toISOString(), NOW.toISOString()).lastInsertRowid);
  const d = mk('d', '다');
  const n = mk('n', '나');
  const g = mk('g', '가나');
  const h1 = mk('h1', '하나');
  const h2 = mk('h2', '하나');
  await put(a, d, '2026-12-14', { status: 'doing' });
  await put(a, n, '2026-12-14', { status: 'doing' });
  await put(a, g, '2026-12-14', { status: 'doing' });
  await put(a, h2, '2026-12-14', { status: 'doing' });
  await put(a, h1, '2026-12-15', { status: 'doing' });
  const w = weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false }).rows;
  expect(w.map((r) => r.service)).toEqual(['하나', '가나', '나', '다']);
  expect(w[0].source.workItemIds).toEqual([h2, h1]);
  expect(dailyRows(a.db, '2026-12-14').map((r) => r.service)).toEqual(['하나', '가나', '나', '다']);
});

test('items created after the date do not appear in that day or week report', async () => {
  const a = app();
  await create(a);
  expect(dailyRows(a.db, '2026-12-14')).toHaveLength(0);
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'full', weekend: false }).rows).toHaveLength(0);
});

test('an item created on Friday with a backfilled Monday entry appears in the Monday report', async () => {
  const a = app(); // 12-18 금요일
  const id = await create(a);
  await put(a, id, '2026-12-14', { status: 'doing', progress: 10, hours: 2 });
  expect(dailyRows(a.db, '2026-12-14')).toHaveLength(1);
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'full', weekend: false }).rows).toHaveLength(1);
});

test('done date and state use all entries up to the base day; hours and details use the week only', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-11', { status: 'done', hours: 5, detail: '지난주' });
  await put(a, id, '2026-12-14', { status: 'done', hours: 1, detail: '마무리' });
  const r = weeklyRows(a.db, '2026-12-14', { detail: 'full', weekend: false }).rows[0];
  expect(r).toMatchObject({ doneDate: '2026-12-11', hours: 1, progress: 100 });
  expect(r.detail).toBe('[작업 완료] 팝업 교체\n마무리');
});

test('two tags and two linked AI tasks do not double the hours', async () => {
  const a = app();
  const id = await create(a, { tags: ['고객A', '고객B'] });
  await put(a, id, '2026-12-14', { status: 'doing', hours: 3 });
  for (let i = 0; i < 2; i++) await a.call('PUT', `/api/work-items/${id}/tasks/${mkTask(a.db, {}).taskId}`);
  expect(dailyRows(a.db, '2026-12-14')[0].hours).toBe(3);
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'full', weekend: false }).rows[0].hours).toBe(3);
});

test('weekly hours are rounded to one decimal', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-14', { status: 'doing', hours: 0.1 });
  await put(a, id, '2026-12-15', { status: 'doing', hours: 0.2 });
  expect(weeklyRows(a.db, '2026-12-14', { detail: 'brief', weekend: false }).rows[0].hours).toBe(0.3);
});

test('weekly crossing the year end', async () => {
  const a = app(new Date('2027-01-02T03:00:00Z'));
  const id = await create(a);
  await put(a, id, '2026-12-31', { status: 'doing', hours: 1 });
  await put(a, id, '2027-01-01', { status: 'done', hours: 2 });
  const r = (await a.call('GET', '/api/reports/weekly?start=2026-12-28')).json();
  expect(r.end).toBe('2027-01-01');
  expect(r.rows[0]).toMatchObject({ hours: 3, doneDate: '2027-01-01' });
});

// ---- API ----

test('saved report is returned as is after items change or are deleted; draft=1 rebuilds', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-18', { status: 'doing', progress: 10, hours: 1 });
  const draft = (await a.call('GET', '/api/reports/daily?start=2026-12-18')).json();
  expect(draft).toMatchObject({ kind: 'daily', start: '2026-12-18', end: '2026-12-18', saved: false, options: {}, memo: '' });
  const edited = [{ ...draft.rows[0], detail: '고친 내용' }];
  const s = await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: edited, memo: '메모' });
  expect(s.statusCode, s.body).toBe(200);
  await a.call('DELETE', `/api/work-items/${id}`);
  const saved = (await a.call('GET', '/api/reports/daily?start=2026-12-18')).json();
  expect(saved).toMatchObject({ saved: true, rows: edited, memo: '메모' });
  expect(saved.savedAt).toBe(NOW.toISOString());
  const re = (await a.call('GET', '/api/reports/daily?start=2026-12-18&draft=1')).json();
  expect(re.saved).toBe(false);
  expect(re.rows).toEqual([]);
});

test('saved weekly keeps its own options over the query and sets period_end on the server', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-14', { status: 'doing', hours: 1 });
  await a.call('PUT', '/api/reports/weekly?start=2026-12-14', { options: { detail: 'brief', weekend: true }, rows: [], memo: '' });
  expect(a.db.prepare('select period_end e from reports').get()).toEqual({ e: '2026-12-20' });
  const r = (await a.call('GET', '/api/reports/weekly?start=2026-12-14&detail=full&weekend=false')).json();
  expect(r).toMatchObject({ saved: true, options: { detail: 'brief', weekend: true }, end: '2026-12-20', weekendExcluded: null });
  const d = (await a.call('GET', '/api/reports/weekly?start=2026-12-14&detail=full&weekend=false&draft=1')).json();
  expect(d).toMatchObject({ saved: false, options: { detail: 'full', weekend: false }, end: '2026-12-18' });
});

test('saved weekly with weekend off reports weekend entries from the current data', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-14', { status: 'doing', hours: 1 });
  await a.call('PUT', '/api/reports/weekly?start=2026-12-14', { options: { detail: 'full', weekend: false }, rows: [], memo: '' });
  await put(a, id, '2026-12-19', { status: 'doing', hours: 2 });
  const r = (await a.call('GET', '/api/reports/weekly?start=2026-12-14')).json();
  expect(r.saved).toBe(true);
  expect(r.rows).toEqual([]);
  expect(r.weekendExcluded).toEqual({ count: 1, hours: 2 });
});

test('a corrupted saved report is 400 and is not overwritten', async () => {
  const a = app();
  await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: [], memo: '' });
  a.db.prepare("update reports set rows_json = 'x'").run();
  const r = await a.call('GET', '/api/reports/daily?start=2026-12-18');
  expect(r.statusCode).toBe(400);
  expect(r.json().error).toBe('저장된 보고서를 읽을 수 없습니다');
  expect(a.db.prepare('select rows_json r from reports').get()).toEqual({ r: 'x' });
  expect((await a.call('GET', '/api/reports/daily?start=2026-12-18&draft=1')).statusCode).toBe(200);
});

test('saving over limits is 400 and nothing is cut', async () => {
  const a = app();
  const many = Array.from({ length: 201 }, () => row());
  expect((await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: many, memo: '' })).statusCode).toBe(400);
  expect((await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: [row({ detail: 'x'.repeat(20001) })], memo: '' })).statusCode).toBe(400);
  expect((await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: [], memo: 'x'.repeat(5001) })).statusCode).toBe(400);
  const huge = Array.from({ length: 60 }, () => row({ detail: '가'.repeat(20000) })); // 약 3.6MB
  expect((await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: huge, memo: '' })).statusCode).toBe(413);
  expect(a.db.prepare('select count(*) c from reports').get()).toEqual({ c: 0 });
});

test('weekly start that is not Monday is 400; options must match the kind', async () => {
  const a = app();
  expect((await a.call('GET', '/api/reports/weekly?start=2026-12-15')).statusCode).toBe(400);
  expect((await a.call('GET', '/api/reports/daily?start=2026-02-30')).statusCode).toBe(400);
  expect((await a.call('GET', '/api/reports/monthly?start=2026-12-14')).statusCode).toBe(400);
  expect((await a.call('PUT', '/api/reports/weekly?start=2026-12-15', { options: { detail: 'full', weekend: false }, rows: [], memo: '' })).statusCode).toBe(400);
  expect((await a.call('PUT', '/api/reports/daily?start=2026-12-18', { options: { detail: 'full' }, rows: [], memo: '' })).statusCode).toBe(400);
  expect((await a.call('PUT', '/api/reports/weekly?start=2026-12-14', { options: {}, rows: [], memo: '' })).statusCode).toBe(400);
});
