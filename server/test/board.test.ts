import { test, expect } from 'vitest';
import { randomUUID as uuid } from 'node:crypto';
import { getBoard } from '../src/tasks/board.js';
import { createDevice } from '../src/devices/repo.js';
import { authedApp, memDb, mkProject, mkTask } from './helpers.js';

const NOW = new Date('2026-12-16T01:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

test('board sorts approval first and hides archived', () => {
  const db = memDb();
  const p = mkProject(db, { name: 'p' });
  const run = mkTask(db, { projectId: p, status: 'running', lastEventAt: ago(1) }).taskId;
  const appr = mkTask(db, { projectId: p, status: 'approval', lastEventAt: ago(30) }).taskId;
  const wait = mkTask(db, { projectId: p, status: 'waiting', lastEventAt: ago(2) }).taskId;
  mkTask(db, { projectId: p, status: 'running', archived: 1, lastEventAt: ago(1) });
  const board = getBoard(db, NOW);
  expect(board.projects[0].tasks.map((t) => t.id)).toEqual([appr, run, wait]);
  expect(board.counts).toEqual({ approval: 1, error: 0, conflict: 0 });
});

test('old done tasks hidden from cards unless all', () => {
  const db = memDb();
  const p = mkProject(db);
  mkTask(db, { projectId: p, status: 'done', lastEventAt: '2026-12-01T00:00:00Z', completedAt: '2026-12-01T00:00:00Z' });
  const recentDone = mkTask(db, { projectId: p, status: 'done', lastEventAt: ago(60), completedAt: ago(60) }).taskId;
  expect(getBoard(db, NOW).projects[0].tasks.map((t) => t.id)).toEqual([recentDone]);
  expect(getBoard(db, NOW, { all: true }).projects[0].tasks).toHaveLength(2);
});

test('recent shows at most 5 active tasks across projects', () => {
  const db = memDb();
  const p = mkProject(db, { name: 'a' });
  const q = mkProject(db, { name: 'b' });
  for (let i = 0; i < 6; i++) mkTask(db, { projectId: i % 2 ? p : q, status: 'running', lastEventAt: ago(i + 1) });
  mkTask(db, { projectId: q, status: 'done', lastEventAt: ago(0), completedAt: ago(0) });
  const appr = mkTask(db, { projectId: p, status: 'approval', lastEventAt: ago(100) }).taskId;
  const recent = getBoard(db, NOW).recent;
  expect(recent).toHaveLength(5);
  expect(recent[0].id).toBe(appr);
  expect(recent.every((t) => t.displayStatus !== 'done')).toBe(true);
});

test('task view fields: title fallback, resume, device, primary url', () => {
  const db = memDb();
  const { id: deviceId } = createDevice(db, '집 PC', false);
  const { taskId, sessionId } = mkTask(db, { branch: 'feat/x' });
  db.prepare('update agent_sessions set device_id = ? where id = ?').run(deviceId, sessionId);
  const ins = db.prepare("insert into task_links(task_id, type, label, url, created_at) values(?, ?, ?, ?, 'x')");
  ins.run(taskId, 'repo', 'repo', 'https://github.com/a/b');
  ins.run(taskId, 'pr', 'PR #1', 'https://github.com/a/b/pull/1');
  ins.run(taskId, 'prod', '운영', 'https://biny.cloud');
  const t = getBoard(db, NOW).unassigned[0];
  expect(t).toMatchObject({
    id: taskId,
    title: '작업 (feat/x)',
    toolName: 'Claude Code',
    deviceName: '집 PC',
    primaryUrl: 'https://github.com/a/b/pull/1',
    displayStatus: 'running',
  });
  expect(t.resumeCommand).toMatch(/^claude --resume /);
  expect(mkTask(db, { branch: null }) && getBoard(db, NOW).unassigned.some((x) => x.title === '작업 (브랜치 없음)')).toBe(true);
});

test('unconfirmed when session ended without completion', () => {
  const db = memDb();
  mkTask(db, { sessionState: 'ended', status: 'waiting', lastEventAt: ago(5) });
  expect(getBoard(db, NOW).unassigned[0].displayStatus).toBe('unconfirmed');
});

test('today lists due and overdue todos in KST', () => {
  const db = memDb();
  const p = mkProject(db, { name: '홈' });
  const ins = db.prepare("insert into todos(project_id, title, status, due_date, created_at) values(?, ?, ?, ?, 'x')");
  ins.run(p, 'today', 'todo', '2026-12-17');
  ins.run(p, 'late', 'doing', '2026-12-16');
  ins.run(p, 'future', 'todo', '2026-12-18');
  ins.run(p, 'done', 'done', '2026-12-16');
  ins.run(p, 'nodue', 'todo', null);
  const today = getBoard(db, new Date('2026-12-16T15:30:00Z')).today.todos; // KST 12/17 00:30
  expect(today.map((t) => [t.title, t.overdue, t.projectName])).toEqual([
    ['late', true, '홈'],
    ['today', false, '홈'],
  ]);
});

test('pinned project comes first, then most urgent', () => {
  const db = memDb();
  const a = mkProject(db, { name: 'a' });
  const b = mkProject(db, { name: 'b' });
  const c = mkProject(db, { name: 'c', pinned: 1 });
  mkTask(db, { projectId: b, status: 'error' });
  mkTask(db, { projectId: a, status: 'waiting' });
  expect(getBoard(db, NOW).projects.map((p) => p.id)).toEqual([c, b, a]);
});

test('conflict flag and count on board', () => {
  const db = memDb();
  mkTask(db, { remote: 'github.com/a/b', branch: 'f', lastEventAt: ago(1) });
  mkTask(db, { tool: 'codex', remote: 'github.com/a/b', branch: 'f', lastEventAt: ago(1) });
  const board = getBoard(db, NOW);
  expect(board.counts.conflict).toBe(2);
  expect(board.unassigned.every((t) => t.conflict)).toBe(true);
});

test('recent links are unique and newest first', async () => {
  const { call, db } = authedApp({ now: () => NOW });
  const pid = (await call('POST', '/api/projects', { name: 'p', links: [{ type: 'prod', label: '운영', url: 'https://biny.cloud' }] })).json().id;
  const linkId = (db.prepare('select id from project_links').get() as { id: number }).id;
  const { taskId } = mkTask(db, { projectId: pid });
  await call('POST', `/api/tasks/${taskId}/links`, { type: 'pr', label: 'PR', url: 'https://github.com/a/b/pull/1' });
  const taskLinkId = (db.prepare('select id from task_links').get() as { id: number }).id;
  const open = (kind: string, id: number, at: string) => db.prepare('insert into link_opens(link_kind, link_id, opened_at) values(?, ?, ?)').run(kind, id, at);
  open('project', linkId, ago(30));
  open('project', linkId, ago(20));
  open('task', taskLinkId, ago(10));
  open('project', linkId, ago(5));
  open('task', 999, ago(1)); // 지워진 링크
  const links = getBoard(db, NOW).recentLinks;
  expect(links.map((l) => [l.kind, l.url])).toEqual([
    ['project', 'https://biny.cloud'],
    ['task', 'https://github.com/a/b/pull/1'],
  ]);
  expect((await call('POST', '/api/link-opens', { kind: 'task', id: taskLinkId })).statusCode).toBe(204);
  expect((await call('POST', '/api/link-opens', { kind: 'task', id: 12345 })).statusCode).toBe(404);
});

test('bulk add skips existing urls', async () => {
  const { call, db } = authedApp();
  const { taskId } = mkTask(db);
  const links = [
    { type: 'pr', label: 'PR', url: 'https://github.com/a/b/pull/1' },
    { type: 'dev', label: 'dev', url: 'https://x.vercel.app' },
    { type: 'doc', label: 'doc', url: 'https://notion.so/a' },
  ];
  expect((await call('POST', `/api/tasks/${taskId}/links`, links)).json()).toEqual({ added: 3, skipped: 0 });
  expect((await call('POST', `/api/tasks/${taskId}/links`, links)).json()).toEqual({ added: 0, skipped: 3 });
  const id = (db.prepare('select id from task_links limit 1').get() as { id: number }).id;
  expect((await call('DELETE', `/api/task-links/${id}`)).statusCode).toBe(204);
  expect((await call('POST', `/api/tasks/${taskId}/links`, [{ type: 'doc', label: 'x', url: 'javascript:1' }])).statusCode).toBe(400);
});

test('links parse preview', async () => {
  const { call } = authedApp();
  const res = await call('POST', '/api/links/parse', { text: 'https://github.com/a/b/pull/9\nhttps://figma.com/file/1' });
  expect(res.json().map((l: { type: string }) => l.type)).toEqual(['pr', 'design']);
});

test('title change is kept in history', async () => {
  const { call, db } = authedApp({ now: () => NOW });
  const { taskId } = mkTask(db, { title: '처음' });
  const res = await call('PATCH', `/api/tasks/${taskId}`, { title: '바꾼 제목', notes: '메모', tags: ['ui', 'ui', '긴급'] });
  expect(res.statusCode).toBe(200);
  const detail = (await call('GET', `/api/tasks/${taskId}`)).json();
  expect(detail).toMatchObject({ title: '바꾼 제목', notes: '메모', tags: ['ui', '긴급'] });
  const ev = detail.events.find((e: { kind: string }) => e.kind === 'title_changed');
  expect(ev.detail).toEqual({ from: '처음', to: '바꾼 제목' });
  expect((await call('PATCH', `/api/tasks/${taskId}`, { tags: Array(11).fill('a').map((a, i) => a + i) })).statusCode).toBe(400);
});

test('done by user and archive keep events', async () => {
  const { call, db } = authedApp({ now: () => NOW });
  const { taskId } = mkTask(db);
  expect((await call('POST', `/api/tasks/${taskId}/done`)).statusCode).toBe(200);
  expect(db.prepare('select status, completed_by, completed_at from tasks where id = ?').get(taskId)).toEqual({
    status: 'done',
    completed_by: 'user',
    completed_at: NOW.toISOString(),
  });
  expect((await call('POST', `/api/tasks/${taskId}/archive`)).statusCode).toBe(200);
  const kinds = (db.prepare('select kind, event_uid from agent_events where task_id = ?').all(taskId) as { kind: string; event_uid: string }[]);
  expect(kinds.map((k) => k.kind)).toEqual(['user_done', 'user_archive']);
  expect(kinds.every((k) => k.event_uid.startsWith('user:'))).toBe(true);
  expect(getBoard(db, NOW).unassigned).toHaveLength(0);
  expect((await call('POST', `/api/tasks/${taskId}/unarchive`)).statusCode).toBe(200);
  expect(getBoard(db, NOW).unassigned).toHaveLength(1);
});

test('delete task removes links but keeps events', async () => {
  const { call, db } = authedApp({ now: () => NOW });
  const { taskId } = mkTask(db);
  await call('POST', `/api/tasks/${taskId}/links`, { type: 'doc', label: 'd', url: 'https://a.b' });
  await call('POST', `/api/tasks/${taskId}/done`);
  expect((await call('DELETE', `/api/tasks/${taskId}`)).statusCode).toBe(204);
  expect(db.prepare('select count(*) c from task_links').get()).toEqual({ c: 0 });
  expect(db.prepare('select count(*) c, max(task_id) t from agent_events').get()).toEqual({ c: 1, t: null });
});

test('assign project does not fail on remote owned by another project', async () => {
  const { call, db } = authedApp();
  const owner = mkProject(db, { remote: 'github.com/a/b' });
  const target = mkProject(db);
  const { taskId, sessionId } = mkTask(db, { remote: 'github.com/a/b' });
  const sibling = mkTask(db, { session: sessionId, remote: 'github.com/a/b' }).taskId;
  const res = await call('POST', `/api/tasks/${taskId}/project`, { projectId: target });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ remoteLinked: false });
  expect(db.prepare('select project_id p from tasks where id in (?, ?)').all(taskId, sibling)).toEqual([{ p: target }, { p: target }]);
  expect(db.prepare('select project_id p from project_remotes').all()).toEqual([{ p: owner }]);
});

test('assign project links a new remote', async () => {
  const { call, db } = authedApp();
  const target = mkProject(db);
  const { taskId } = mkTask(db, { remote: 'github.com/new/repo' });
  expect((await call('POST', `/api/tasks/${taskId}/project`, { projectId: target })).json()).toEqual({ remoteLinked: true });
  expect(db.prepare('select project_id p, remote from project_remotes').all()).toEqual([{ p: target, remote: 'github.com/new/repo' }]);
});

test('assign project with null remote', async () => {
  const { call, db } = authedApp();
  const target = mkProject(db);
  const { taskId } = mkTask(db, { remote: null });
  const res = await call('POST', `/api/tasks/${taskId}/project`, { projectId: target });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ remoteLinked: false });
  expect(db.prepare('select count(*) c from project_remotes').get()).toEqual({ c: 0 });
  expect((await call('POST', `/api/tasks/${taskId}/project`, { projectId: 999 })).statusCode).toBe(404);
});

test('manual task', async () => {
  const { call, db } = authedApp({ now: () => NOW });
  const p = mkProject(db);
  const res = await call('POST', '/api/tasks', { tool: 'chatgpt', projectId: p, title: '자료 조사', links: [{ type: 'session', label: '대화', url: 'https://chatgpt.com/c/1' }] });
  expect(res.statusCode).toBe(201);
  const row = db.prepare('select tool, source, session_id, status, title from tasks where id = ?').get(res.json().id);
  expect(row).toEqual({ tool: 'chatgpt', source: 'manual', session_id: null, status: 'running', title: '자료 조사' });
  expect((await call('POST', '/api/tasks', { tool: 'nope', title: 'x' })).statusCode).toBe(400);
});

test('new-task button splits the session', async () => {
  const { app, call, db } = authedApp({ now: () => NOW });
  const { token } = createDevice(db, 'pc', false);
  const post = (event: string) =>
    app.inject({ method: 'POST', url: '/api/events', headers: { authorization: `Bearer ${token}` }, payload: { eventId: uuid(), tool: 'claude-code', event, sessionId: 's9' } });
  const first = (await post('UserPromptSubmit')).json();
  expect((await call('POST', `/api/sessions/${first.sessionId}/new-task`)).statusCode).toBe(204);
  const second = (await post('UserPromptSubmit')).json();
  expect(second.taskId).not.toBe(first.taskId);
  expect(db.prepare("select count(*) c from agent_events where kind = 'user_new_task'").get()).toEqual({ c: 1 });
});

test('board endpoint', async () => {
  const { call } = authedApp();
  const res = await call('GET', '/api/board');
  expect(res.statusCode).toBe(200);
  expect(Object.keys(res.json()).sort()).toEqual(['counts', 'projects', 'recent', 'recentLinks', 'today', 'unassigned']);
});
