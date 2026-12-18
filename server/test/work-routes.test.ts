import { test, expect } from 'vitest';
import { authedApp, mkTask, mkProject } from './helpers.js';
import { buildApp } from '../src/app.js';

const NOW = new Date('2026-12-18T03:00:00Z'); // KST 12:00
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
  return a.call('PUT', `/api/work-items/${id}/entries/${date}`, body);
}

test('create item with first entry, then today shows it with total', async () => {
  const a = app();
  await create(a, { tags: ['고객A'], entry: { date: '2026-12-18', hours: 1.5, detail: '- 12월 팝업', status: 'doing', progress: 50 } });
  const t = (await a.call('GET', '/api/today?date=2026-12-18')).json();
  expect(t.totalHours).toBe(1.5);
  expect(t.targetHours).toBe(8);
  expect(t.overDay).toBe(false);
  expect(t.entries).toHaveLength(1);
  expect(t.entries[0].item.tags).toEqual(['고객A']);
  expect(t.entries[0].entry).toMatchObject({ date: '2026-12-18', hours: 1.5, detail: '- 12월 팝업', status: 'doing', progress: 50 });
});

test('category and workClass are optional, service is required', async () => {
  const a = app();
  expect((await a.call('POST', '/api/work-items', { workType: '팝업 교체' })).statusCode).toBe(400);
  const id = await create(a, { category: undefined, workClass: undefined });
  const d = (await a.call('GET', `/api/work-items/${id}`)).json();
  expect(d.item.category).toBe('');
  expect(d.item.workClass).toBe('');
});

test('done forces progress 100 and doing rejects 100', async () => {
  const a = app();
  const id = await create(a);
  const r = await put(a, id, '2026-12-18', { status: 'done', progress: 50 });
  expect(r.statusCode).toBe(200);
  expect(r.json().progress).toBe(100);
  expect((await put(a, id, '2026-12-17', { status: 'doing', progress: 100 })).statusCode).toBe(400);
});

test('completing keeps existing hours and detail and reopening keeps them too', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-18', { status: 'doing', progress: 60, hours: 2, detail: 'a' });
  const done = (await put(a, id, '2026-12-18', { status: 'done' })).json();
  expect(done).toMatchObject({ hours: 2, detail: 'a', progress: 100, status: 'done' });
  const re = (await put(a, id, '2026-12-18', { status: 'doing' })).json();
  expect(re).toMatchObject({ hours: 2, detail: 'a', status: 'doing' });
});

test('reopening uses the last doing of an earlier day, not the overwritten same-day value', async () => {
  const a = app();
  const one = await create(a);
  await put(a, one, '2026-12-17', { status: 'doing', progress: 60 });
  await put(a, one, '2026-12-18', { status: 'done' });
  expect((await put(a, one, '2026-12-18', { status: 'doing' })).json().progress).toBe(60);

  const two = await create(a);
  await put(a, two, '2026-12-18', { status: 'doing', progress: 60 });
  await put(a, two, '2026-12-18', { status: 'done' });
  expect((await put(a, two, '2026-12-18', { status: 'doing' })).json().progress).toBe(0);
  expect((await put(a, two, '2026-12-18', { status: 'doing', progress: 30 })).json().progress).toBe(30);
});

test('a new doing entry without progress continues the state of that day', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-16', { status: 'doing', progress: 40 });
  expect((await put(a, id, '2026-12-18', { status: 'doing' })).json().progress).toBe(40);
});

test('hours over 24 on one entry is 400; day total over 24 is allowed and flagged', async () => {
  const a = app();
  const x = await create(a);
  const y = await create(a);
  expect((await put(a, x, '2026-12-18', { status: 'doing', hours: 24.5 })).statusCode).toBe(400);
  expect((await put(a, x, '2026-12-18', { status: 'doing', hours: 1.25 })).statusCode).toBe(400);
  await put(a, x, '2026-12-18', { status: 'doing', hours: 20 });
  await put(a, y, '2026-12-18', { status: 'doing', hours: 5 });
  const t = (await a.call('GET', '/api/today?date=2026-12-18')).json();
  expect(t.totalHours).toBe(25);
  expect(t.overDay).toBe(true);
});

test('detail line breaks are normalized', async () => {
  const a = app();
  const id = await create(a);
  expect((await put(a, id, '2026-12-18', { status: 'doing', detail: 'a\r\nb\rc' })).json().detail).toBe('a\nb\nc');
});

test('pending shows only items that existed on the date', async () => {
  const a = app();
  await create(a); // 12-18 등록, 착수일 없음
  const b = await create(a, { startDate: '2026-12-14' });
  const c = await create(a); // 등록은 12-18이지만 12-13 기록을 보충
  await put(a, c, '2026-12-13', { status: 'doing', progress: 10 });
  const t = (await a.call('GET', '/api/today?date=2026-12-14')).json();
  expect(t.pending.map((p: { item: { id: number } }) => p.item.id).sort()).toEqual([b, c].sort());
});

test('pending skips done items and items with an entry that day and marks late items', async () => {
  const a = app();
  const done = await create(a);
  await put(a, done, '2026-12-17', { status: 'done' });
  const today = await create(a);
  await put(a, today, '2026-12-18', { status: 'doing', progress: 10 });
  const late = await create(a, { startDate: '2026-12-10', dueDate: '2026-12-16' });
  const ok = await create(a, { dueDate: '2026-12-20' });
  const planned = await create(a, { planned: true });
  const t = (await a.call('GET', '/api/today?date=2026-12-18')).json();
  const ids = t.pending.map((p: { item: { id: number } }) => p.item.id);
  expect(ids).toEqual([late, ok, planned]); // 목표일 이른 순, 없으면 뒤
  expect(t.pending[0].late).toBe(true);
  expect(t.pending[1].late).toBe(false);
  expect(t.pending[2].state.status).toBe('planned');
});

test('pending pages by 100', async () => {
  const a = app();
  const ins = a.db.prepare("insert into work_items(work_type, service, activity_date, created_at, updated_at) values('a', 'b', '2026-12-18', ?, ?)");
  for (let i = 0; i < 101; i++) ins.run(NOW.toISOString(), NOW.toISOString());
  const p1 = (await a.call('GET', '/api/today?date=2026-12-18')).json();
  expect(p1.pending).toHaveLength(100);
  expect(p1.pendingNext).not.toBeNull();
  const p2 = (await a.call('GET', `/api/today?date=2026-12-18&pendingCursor=${encodeURIComponent(p1.pendingNext)}`)).json();
  expect(p2.pending).toHaveLength(1);
  expect(p2.pendingNext).toBeNull();
});

test('search orders by latest entry date and filters by tag, status and text', async () => {
  const a = app();
  const x = await create(a, { tags: ['고객A'], summary: '배너' });
  const y = await create(a, { tags: ['고객B'] });
  const z = await create(a, { tags: ['고객A'], planned: true });
  await put(a, x, '2026-12-10', { status: 'done', detail: '메인 페이지' });
  await put(a, y, '2026-12-12', { status: 'doing', progress: 20 });
  const ids = async (q: string) => (await a.call('GET', `/api/work-items${q}`)).json().items.map((r: { item: { id: number } }) => r.item.id);
  expect(await ids('')).toEqual([z, y, x]); // z: 등록일 12-18, y: 12-12, x: 12-10
  expect(await ids(`?tag=${encodeURIComponent('고객A')}`)).toEqual([z, x]);
  expect(await ids('?status=done')).toEqual([x]);
  expect(await ids('?status=planned')).toEqual([z]);
  expect(await ids('?status=doing')).toEqual([y]);
  expect(await ids(`?q=${encodeURIComponent('메인')}`)).toEqual([x]);
  expect(await ids(`?q=${encodeURIComponent('배너')}`)).toEqual([x]);
  expect(await ids('?from=2026-12-11&to=2026-12-13')).toEqual([y]);
});

test('search pages by 50 with a cursor', async () => {
  const a = app();
  const ins = a.db.prepare("insert into work_items(work_type, service, activity_date, created_at, updated_at) values('a', 'b', '2026-12-18', ?, ?)");
  for (let i = 0; i < 51; i++) ins.run(NOW.toISOString(), NOW.toISOString());
  const p1 = (await a.call('GET', '/api/work-items')).json();
  expect(p1.items).toHaveLength(50);
  const p2 = (await a.call('GET', `/api/work-items?cursor=${encodeURIComponent(p1.next)}`)).json();
  expect(p2.items).toHaveLength(1);
  expect(p2.next).toBeNull();
  expect(p2.items[0].item.id).toBe(1);
});

test('search plans use work_items_activity without a temp sort', async () => {
  const { searchSql } = await import('../src/work/repo.js');
  const a = app();
  const cases = [{}, { tag: 'x' }, { status: 'doing' as const }, { tag: 'x', status: 'done' as const }, { cursor: { activity: '2026-12-18', id: 10 } }];
  for (const c of cases) {
    const { sql, params } = searchSql({ ...c, limit: 51 });
    const plan = (a.db.prepare(`explain query plan ${sql}`).all(params) as { detail: string }[]).map((r) => r.detail).join('\n');
    expect(plan, JSON.stringify(c)).toContain('work_items_activity');
    expect(plan, JSON.stringify(c)).not.toContain('USE TEMP B-TREE');
  }
});

test('presets are auto-added for non-empty values and archived ones stay archived', async () => {
  const a = app();
  const p = await a.call('POST', '/api/work-presets', { kind: 'service', label: '서비스9' });
  expect(p.statusCode).toBe(201);
  await a.call('PATCH', `/api/work-presets/${p.json().id}`, { archived: true });
  await create(a, { service: ' 서비스9 ', category: '', workClass: '  ' });
  const list = (await a.call('GET', '/api/work-presets')).json() as { kind: string; label: string; archived: boolean }[];
  expect(list.filter((x) => x.kind === 'service')).toEqual([expect.objectContaining({ label: '서비스9', archived: true })]);
  expect(list.find((x) => x.kind === 'work_type')?.label).toBe('팝업 교체');
  expect(list.filter((x) => x.kind === 'category' || x.kind === 'work_class')).toEqual([]);
  expect((await a.call('POST', '/api/work-presets', { kind: 'service', label: '서비스9' })).statusCode).toBe(409);
  expect((await a.call('POST', '/api/work-presets', { kind: 'service', label: 'x'.repeat(51) })).statusCode).toBe(400);
});

test('work type presets keep defaults', async () => {
  const a = app();
  const p = await a.call('POST', '/api/work-presets', { kind: 'work_type', label: '팝업 교체', defaults: { service: '서비스1', category: '운영 관리', workClass: null } });
  const list = (await a.call('GET', '/api/work-presets')).json();
  expect(list.find((x: { id: number }) => x.id === p.json().id).defaults).toEqual({ service: '서비스1', category: '운영 관리', workClass: null });
});

test('defaults by tag come from the latest saved item with that first tag', async () => {
  const a = app();
  await create(a, { tags: ['고객A'], service: '서비스1' });
  await create(a, { tags: ['고객A', '고객B'], service: '서비스2', category: '분류2', workClass: '구분2' });
  await create(a, { tags: ['고객B', '고객A'], service: '서비스3' });
  expect((await a.call('GET', `/api/work-defaults?tag=${encodeURIComponent('고객A')}`)).json()).toEqual({ service: '서비스2', category: '분류2', workClass: '구분2' });
  expect((await a.call('GET', `/api/work-defaults?tag=${encodeURIComponent('고객Z')}`)).json()).toBeNull();
});

test('duplicate copies fields and tags but not dates, entries, note or task links', async () => {
  const a = app();
  const id = await create(a, { tags: ['고객A'], summary: '설명', url: 'https://example.com/a', note: '비고', startDate: '2026-12-14', dueDate: '2026-12-19' });
  await put(a, id, '2026-12-18', { status: 'doing', progress: 50 });
  const { taskId } = mkTask(a.db, {});
  await a.call('PUT', `/api/work-items/${id}/tasks/${taskId}`);
  const r = await a.call('POST', `/api/work-items/${id}/duplicate`);
  expect(r.statusCode).toBe(201);
  const d = (await a.call('GET', `/api/work-items/${r.json().id}`)).json();
  expect(d.item).toMatchObject({ workType: '팝업 교체', summary: '설명', service: '서비스1', category: '운영 관리', workClass: '운영', tags: ['고객A'], url: 'https://example.com/a', note: '', startDate: null, dueDate: null, planned: true });
  expect(d.entries).toEqual([]);
  expect(d.tasks).toEqual([]);
  expect(d.state.status).toBe('planned');
});

test('deleting the latest entry falls back to the previous one', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-16', { status: 'doing', progress: 30 });
  await put(a, id, '2026-12-18', { status: 'done' });
  expect((await a.call('GET', `/api/work-items/${id}`)).json().state.status).toBe('done');
  expect((await a.call('DELETE', `/api/work-items/${id}/entries/2026-12-18`)).statusCode).toBe(204);
  const d = (await a.call('GET', `/api/work-items/${id}`)).json();
  expect(d.state).toEqual({ status: 'doing', progress: 30, doneDate: null });
  expect(a.db.prepare('select activity_date a from work_items where id = ?').get(id)).toEqual({ a: '2026-12-16' });
});

test('item detail state follows asOf', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-15', { status: 'done' });
  await put(a, id, '2026-12-17', { status: 'doing', progress: 80 });
  const past = (await a.call('GET', `/api/work-items/${id}?asOf=2026-12-16`)).json();
  expect(past.state.status).toBe('done');
  expect(past.asOf).toBe('2026-12-16');
  expect((await a.call('GET', `/api/work-items/${id}`)).json().state.status).toBe('doing');
});

test('item detail, update and delete', async () => {
  const a = app();
  const pid = mkProject(a.db, { name: '프로젝트1' });
  const id = await create(a, { tags: ['고객A'], projectId: pid });
  await put(a, id, '2026-12-18', { status: 'doing', progress: 10 });
  const { taskId } = mkTask(a.db, { projectId: pid, title: '작업 제목' });
  await a.call('PUT', `/api/work-items/${id}/tasks/${taskId}`);
  const d = (await a.call('GET', `/api/work-items/${id}`)).json();
  expect(d.item.tags).toEqual(['고객A']);
  expect(d.entries).toHaveLength(1);
  expect(d.tasks).toEqual([expect.objectContaining({ id: taskId, toolName: 'Claude Code', projectName: '프로젝트1', title: '작업 제목' })]);
  const before = d.item.updatedAt;
  const a2 = authedApp({ db: a.db, now: () => new Date('2026-12-18T04:00:00Z') });
  expect((await a2.call('PATCH', `/api/work-items/${id}`, { summary: '바뀜', tags: ['고객B', '고객A'] })).statusCode).toBe(200);
  const d2 = (await a2.call('GET', `/api/work-items/${id}`)).json();
  expect(d2.item.summary).toBe('바뀜');
  expect(d2.item.tags).toEqual(['고객B', '고객A']);
  expect(d2.item.updatedAt).not.toBe(before);
  expect((await a.call('PATCH', `/api/work-items/${id}`, { dueDate: '2026-12-01', startDate: '2026-12-10' })).statusCode).toBe(400);
  expect((await a.call('DELETE', `/api/work-items/${id}`)).statusCode).toBe(204);
  expect((await a.call('GET', `/api/work-items/${id}`)).statusCode).toBe(404);
  expect(a.db.prepare('select count(*) c from work_entries').get()).toEqual({ c: 0 });
  expect(a.db.prepare('select count(*) c from work_item_tags').get()).toEqual({ c: 0 });
  expect(a.db.prepare('select count(*) c from work_item_tasks').get()).toEqual({ c: 0 });
  expect(a.db.prepare('select count(*) c from tasks where id = ?').get(taskId)).toEqual({ c: 1 });
});

test('invalid dates are 400', async () => {
  const a = app();
  const id = await create(a);
  expect((await a.call('GET', '/api/today?date=2026-02-30')).statusCode).toBe(400);
  expect((await put(a, id, '2026-13-01', { status: 'doing' })).statusCode).toBe(400);
  expect((await a.call('POST', '/api/work-items', { ...base, startDate: '2026-02-30' })).statusCode).toBe(400);
});

test('unknown items and tasks are 404', async () => {
  const a = app();
  expect((await put(a, 99, '2026-12-18', { status: 'doing' })).statusCode).toBe(404);
  const id = await create(a);
  expect((await a.call('PUT', `/api/work-items/${id}/tasks/999`)).statusCode).toBe(404);
});

test('ai-activity lists tasks with events inside the KST day', async () => {
  const a = app();
  const ev = a.db.prepare("insert into agent_events(event_uid, task_id, event, kind, at, received_at) values(?, ?, 'x', 'other', ?, ?)");
  const mk = (at: string) => {
    const { taskId } = mkTask(a.db, { lastEventAt: at });
    ev.run(`u-${taskId}`, taskId, at, at);
    return taskId;
  };
  const inside = [
    '2026-12-17T15:00:00.000Z', // 12-18 00:00 KST
    '2026-12-17T15:01:00.000Z', // 00:01
    '2026-12-17T23:59:00.000Z', // 08:59
    '2026-12-18T14:30:00.000Z', // 23:30
    '2026-12-18T14:59:59.000Z', // 23:59:59
  ].map(mk);
  const next = mk('2026-12-18T15:00:00.000Z'); // 12-19 00:00 KST
  const ids = async (d: string) => (await a.call('GET', `/api/ai-activity?date=${d}`)).json().tasks.map((t: { id: number }) => t.id);
  expect(await ids('2026-12-18')).toEqual([...inside].reverse());
  expect(await ids('2026-12-19')).toEqual([next]);
  const late = authedApp({ db: a.db, now: () => new Date('2026-12-18T15:00:00Z') });
  expect((await late.call('GET', '/api/today')).json().date).toBe('2026-12-19');
});

test('ai-activity pages by 50', async () => {
  const a = app();
  const ev = a.db.prepare("insert into agent_events(event_uid, task_id, event, kind, at, received_at) values(?, ?, 'x', 'other', ?, ?)");
  for (let i = 0; i < 51; i++) {
    const at = new Date(Date.parse('2026-12-18T00:00:00Z') + i * 1000).toISOString();
    const { taskId } = mkTask(a.db, { lastEventAt: at });
    ev.run(`p-${taskId}`, taskId, at, at);
  }
  const p1 = (await a.call('GET', '/api/ai-activity?date=2026-12-18')).json();
  expect(p1.tasks).toHaveLength(50);
  const p2 = (await a.call('GET', `/api/ai-activity?date=2026-12-18&cursor=${encodeURIComponent(p1.next)}`)).json();
  expect(p2.tasks).toHaveLength(1);
  expect(p2.next).toBeNull();
});

test('linking ai tasks does not change hours or counts', async () => {
  const a = app();
  const id = await create(a);
  await put(a, id, '2026-12-18', { status: 'doing', hours: 3 });
  for (let i = 0; i < 2; i++) {
    const { taskId } = mkTask(a.db, {});
    expect((await a.call('PUT', `/api/work-items/${id}/tasks/${taskId}`)).statusCode).toBe(204);
  }
  const t = (await a.call('GET', '/api/today?date=2026-12-18')).json();
  expect(t.totalHours).toBe(3);
  expect(t.entries).toHaveLength(1);
});

test('tags longer than 50 chars or more than 10 tags are 400; url must be http(s)', async () => {
  const a = app();
  expect((await a.call('POST', '/api/work-items', { ...base, tags: ['x'.repeat(51)] })).statusCode).toBe(400);
  expect((await a.call('POST', '/api/work-items', { ...base, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).statusCode).toBe(400);
  expect((await a.call('POST', '/api/work-items', { ...base, url: 'javascript:alert(1)' })).statusCode).toBe(400);
});

test('work settings keep the daily target between 1 and 24', async () => {
  const a = app();
  expect((await a.call('GET', '/api/work-settings')).json()).toEqual({ dailyTargetHours: 8 });
  expect((await a.call('PATCH', '/api/work-settings', { dailyTargetHours: 7.5 })).statusCode).toBe(200);
  expect((await a.call('GET', '/api/today?date=2026-12-18')).json().targetHours).toBe(7.5);
  expect((await a.call('PATCH', '/api/work-settings', { dailyTargetHours: 25 })).statusCode).toBe(400);
});

test('every work API needs login and mutations check Origin', async () => {
  const a = app();
  const id = await create(a);
  const anon = buildApp(a.deps);
  for (const url of ['/api/today', '/api/work-items', `/api/work-items/${id}`, '/api/work-presets', '/api/work-defaults?tag=a', '/api/work-settings', '/api/ai-activity']) {
    expect((await anon.inject({ method: 'GET', url })).statusCode, url).toBe(401);
  }
  for (const url of ['/api/reports/daily?start=2026-12-18', '/api/reports/weekly?start=2026-12-14&draft=1']) {
    expect((await anon.inject({ method: 'GET', url })).statusCode, url).toBe(401);
  }
  const taskId = mkTask(a.db, {});
  const pid = (await a.call('POST', '/api/work-presets', { kind: 'service', label: '서비스9' })).json().id;
  const mutations: ['POST' | 'PATCH' | 'PUT' | 'DELETE', string, object][] = [
    ['POST', '/api/work-items', base],
    ['PATCH', `/api/work-items/${id}`, { summary: 'x' }],
    ['DELETE', `/api/work-items/${id}`, {}],
    ['POST', `/api/work-items/${id}/duplicate`, {}],
    ['PUT', `/api/work-items/${id}/entries/2026-12-18`, { status: 'doing' }],
    ['DELETE', `/api/work-items/${id}/entries/2026-12-18`, {}],
    ['PUT', `/api/work-items/${id}/tasks/${taskId}`, {}],
    ['DELETE', `/api/work-items/${id}/tasks/${taskId}`, {}],
    ['POST', '/api/work-presets', { kind: 'service', label: '서비스8' }],
    ['PATCH', `/api/work-presets/${pid}`, { archived: true }],
    ['PATCH', '/api/work-settings', { dailyTargetHours: 7 }],
    ['PUT', '/api/reports/daily?start=2026-12-18', { options: {}, rows: [], memo: '' }],
  ];
  const evil = { cookie: a.cookie, origin: 'https://evil.biny.cloud' };
  for (const [method, url, payload] of mutations) {
    expect((await anon.inject({ method, url, payload })).statusCode, `${method} ${url} anon`).toBe(401);
    expect((await a.app.inject({ method, url, headers: evil, payload })).statusCode, `${method} ${url} evil`).toBe(403);
  }
  // 막힌 요청은 아무것도 바꾸지 않았다
  expect((await a.call('GET', `/api/work-items/${id}`)).statusCode).toBe(200);
  expect((await a.call('GET', '/api/reports/daily?start=2026-12-18')).json().saved).toBe(false);
});

test('a project id that does not exist is 400, not a server error', async () => {
  const a = app();
  const r = await a.call('POST', '/api/work-items', { ...base, projectId: 99999 });
  expect(r.statusCode, r.body).toBe(400);
  expect(r.json().error).toBe('프로젝트를 찾을 수 없습니다');
  const id = await create(a);
  expect((await a.call('PATCH', `/api/work-items/${id}`, { projectId: 99999 })).statusCode).toBe(400);
  const pid = mkProject(a.db);
  expect((await a.call('PATCH', `/api/work-items/${id}`, { projectId: pid })).statusCode).toBe(200);
  expect((await a.call('PATCH', `/api/work-items/${id}`, { projectId: null })).statusCode).toBe(200);
});

test('a broken daily target setting falls back to 8 hours', async () => {
  const a = app();
  for (const v of ['not-a-number', '0', '25', '']) {
    a.db.prepare("insert into settings(key, value) values('work.daily_target_hours', ?) on conflict(key) do update set value = excluded.value").run(v);
    const t = (await a.call('GET', '/api/today?date=2026-12-18')).json();
    expect(t.targetHours, v).toBe(8);
  }
});
