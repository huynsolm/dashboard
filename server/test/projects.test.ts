import { test, expect } from 'vitest';
import { authedApp } from './helpers.js';
import { projectProgress, findProjectByRemote } from '../src/projects/repo.js';

const NOW = new Date('2026-12-16T03:00:00Z');

async function makeProject(call: ReturnType<typeof authedApp>['call'], body: Record<string, unknown>) {
  const res = await call('POST', '/api/projects', body);
  expect(res.statusCode).toBe(201);
  return res.json().id as number;
}

test('projects need login', async () => {
  const { app } = authedApp();
  expect((await app.inject({ url: '/api/projects' })).statusCode).toBe(401);
});

test('create stores normalized remotes and finds project by remote', async () => {
  const { call, db } = authedApp();
  const id = await makeProject(call, { name: '대시보드', remotes: ['git@github.com:Huynsolm/Dashboard.git'] });
  expect(findProjectByRemote(db, 'github.com/huynsolm/dashboard')).toBe(id);
  expect(findProjectByRemote(db, 'github.com/x/y')).toBeNull();
  const raw = JSON.stringify(db.prepare('select * from project_remotes').all());
  expect(raw).not.toContain('git@');
});

test('remote url with token is stored without the token', async () => {
  const { call, db } = authedApp();
  await makeProject(call, { name: 'p', remotes: ['https://ghp_abc123@github.com/a/b'] });
  expect(JSON.stringify(db.prepare('select * from project_remotes').all())).not.toContain('ghp_');
});

test('remote already used by another project → 409', async () => {
  const { call } = authedApp();
  await makeProject(call, { name: 'a', remotes: ['https://github.com/a/b'] });
  const res = await call('POST', '/api/projects', { name: 'b', remotes: ['git@github.com:a/b.git'] });
  expect(res.statusCode).toBe(409);
  expect(res.json()).toEqual({ error: '다른 프로젝트에 연결된 저장소입니다' });
});

test('unrecognized remote → 400', async () => {
  const { call } = authedApp();
  expect((await call('POST', '/api/projects', { name: 'a', remotes: ['nope'] })).statusCode).toBe(400);
});

test('links and todos returned with project', async () => {
  const { call } = authedApp({ now: () => NOW });
  const id = await makeProject(call, {
    name: 'p',
    links: [
      { type: 'prod', label: '운영', url: 'https://biny.cloud', pinned: true },
      { type: 'repo', label: 'GitHub', url: 'https://github.com/a/b' },
    ],
  });
  expect((await call('POST', `/api/projects/${id}/todos`, { title: '배포', startDate: '2026-12-16', dueDate: '2026-12-20' })).statusCode).toBe(201);
  const p = (await call('GET', `/api/projects/${id}`)).json();
  expect(p.links.map((l: { type: string; sort: number; pinned: boolean }) => [l.type, l.sort, l.pinned])).toEqual([
    ['prod', 0, true],
    ['repo', 1, false],
  ]);
  expect(p.todos[0]).toMatchObject({ title: '배포', status: 'todo', startDate: '2026-12-16', dueDate: '2026-12-20', completedAt: null });
  expect(p.remotes).toEqual([]);
  expect(p.progress).toEqual({ done: 0, total: 1 });
});

test('bad link type or javascript url → 400', async () => {
  const { call } = authedApp();
  expect((await call('POST', '/api/projects', { name: 'p', links: [{ type: 'video', label: 'x', url: 'https://a.b' }] })).statusCode).toBe(400);
  expect((await call('POST', '/api/projects', { name: 'p', links: [{ type: 'doc', label: 'x', url: 'javascript:alert(1)' }] })).statusCode).toBe(400);
});

test('patch replaces links and keeps other fields', async () => {
  const { call } = authedApp();
  const id = await makeProject(call, { name: 'p', description: 'd', links: [{ type: 'doc', label: 'a', url: 'https://a.b' }] });
  expect((await call('PATCH', `/api/projects/${id}`, { pinned: true, status: 'paused', links: [] })).statusCode).toBe(200);
  const p = (await call('GET', `/api/projects/${id}`)).json();
  expect(p).toMatchObject({ name: 'p', description: 'd', pinned: true, status: 'paused', links: [] });
  expect((await call('PATCH', `/api/projects/${id}`, { status: 'gone' })).statusCode).toBe(400);
  expect((await call('PATCH', `/api/projects/999`, { name: 'x' })).statusCode).toBe(404);
});

test('delete project removes it', async () => {
  const { call } = authedApp();
  const id = await makeProject(call, { name: 'p' });
  expect((await call('DELETE', `/api/projects/${id}`)).statusCode).toBe(204);
  expect((await call('GET', `/api/projects/${id}`)).statusCode).toBe(404);
});

test('todo due before start → 400', async () => {
  const { call } = authedApp();
  const id = await makeProject(call, { name: 'p' });
  expect((await call('POST', `/api/projects/${id}/todos`, { title: 't', startDate: '2026-12-20', dueDate: '2026-12-19' })).statusCode).toBe(400);
  expect((await call('POST', `/api/projects/${id}/todos`, { title: 't', dueDate: '2026-13-01' })).statusCode).toBe(400);
});

test('progress counts done todos', () => {
  const { db } = authedApp();
  db.prepare("insert into projects(id, name, created_at) values(1, 'p', 'x'), (2, 'q', 'x')").run();
  const ins = db.prepare("insert into todos(project_id, title, status, created_at) values(1, 't', ?, 'x')");
  for (const s of ['done', 'done', 'done', 'todo', 'doing']) ins.run(s);
  expect(projectProgress(db, 1)).toEqual({ done: 3, total: 5 });
  expect(projectProgress(db, 2)).toBeNull();
});

test('todo completed_at follows status', async () => {
  const { call } = authedApp({ now: () => NOW });
  const id = await makeProject(call, { name: 'p' });
  const todoId = (await call('POST', `/api/projects/${id}/todos`, { title: 't' })).json().id;
  const done = (await call('PATCH', `/api/todos/${todoId}`, { status: 'done' })).json();
  expect(done.completedAt).toBe(NOW.toISOString());
  const back = (await call('PATCH', `/api/todos/${todoId}`, { status: 'todo' })).json();
  expect(back.completedAt).toBeNull();
  expect((await call('DELETE', `/api/todos/${todoId}`)).statusCode).toBe(204);
  expect((await call('PATCH', `/api/todos/${todoId}`, { status: 'done' })).statusCode).toBe(404);
});

test('프로젝트를 저장해도 남은 링크의 ID는 그대로이고 최근 열어본 링크가 다른 링크로 바뀌지 않는다', async () => {
  const { call } = authedApp();
  const id = await makeProject(call, {
    name: 'p',
    links: [
      { type: 'prod', label: '운영', url: 'https://a.example' },
      { type: 'repo', label: '저장소', url: 'https://github.com/a/b' },
    ],
  });
  const before = (await call('GET', `/api/projects/${id}`)).json().links as { id: number; url: string }[];
  const repo = before.find((l) => l.url === 'https://github.com/a/b')!;
  expect((await call('POST', '/api/link-opens', { kind: 'project', id: repo.id })).statusCode).toBeLessThan(300);

  // 설명만 고쳐 저장(화면은 링크를 id와 함께 다시 보낸다)
  await call('PATCH', `/api/projects/${id}`, { description: 'x', links: before.map(({ id: lid, ...l }: Record<string, unknown>) => ({ id: lid, ...l })) });
  const after = (await call('GET', `/api/projects/${id}`)).json().links as { id: number; url: string }[];
  expect(after.map((l) => l.id)).toEqual(before.map((l) => l.id));

  // 열어 본 링크를 지우고 새 링크 추가: 새 링크가 최근 열어본 링크에 나타나면 안 된다
  await call('PATCH', `/api/projects/${id}`, {
    links: [
      { id: before[0].id, type: 'prod', label: '운영', url: 'https://a.example' },
      { type: 'doc', label: '새 문서', url: 'https://new.example' },
    ],
  });
  const board = (await call('GET', '/api/board')).json();
  expect(board.recentLinks.map((l: { url: string }) => l.url)).toEqual([]);
});

test('다른 프로젝트의 링크 ID를 보내면 새 링크로 만든다', async () => {
  const { call } = authedApp();
  const a = await makeProject(call, { name: 'a', links: [{ type: 'doc', label: 'a', url: 'https://a.example' }] });
  const b = await makeProject(call, { name: 'b' });
  const aLink = (await call('GET', `/api/projects/${a}`)).json().links[0];
  await call('PATCH', `/api/projects/${b}`, { links: [{ id: aLink.id, type: 'doc', label: 'b', url: 'https://b.example' }] });
  expect((await call('GET', `/api/projects/${a}`)).json().links[0]).toMatchObject({ id: aLink.id, url: 'https://a.example' });
  expect((await call('GET', `/api/projects/${b}`)).json().links[0].id).not.toBe(aLink.id);
});

test('링크 주소를 바꾸면 예전 주소의 열람 기록은 지운다(이름·순서만 바꾸면 유지)', async () => {
  const { call } = authedApp();
  const id = await makeProject(call, { name: 'p', links: [{ type: 'doc', label: 'a', url: 'https://a.example' }] });
  const l = (await call('GET', `/api/projects/${id}`)).json().links[0];
  await call('POST', '/api/link-opens', { kind: 'project', id: l.id });
  await call('PATCH', `/api/projects/${id}`, { links: [{ id: l.id, type: 'doc', label: '이름만 변경', url: 'https://a.example', pinned: true }] });
  expect((await call('GET', '/api/board')).json().recentLinks.map((x: { url: string }) => x.url)).toEqual(['https://a.example']);
  await call('PATCH', `/api/projects/${id}`, { links: [{ id: l.id, type: 'doc', label: 'b', url: 'https://b.example' }] });
  expect((await call('GET', '/api/board')).json().recentLinks).toEqual([]);
});
