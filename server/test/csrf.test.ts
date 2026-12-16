import { test, expect } from 'vitest';
import { authedApp, mkTask } from './helpers.js';

function post(a: ReturnType<typeof authedApp>, url: string, headers: Record<string, string>) {
  return a.app.inject({ method: 'POST', url, headers: { cookie: a.cookie, 'content-type': 'text/plain', ...headers }, payload: '' });
}

test('다른 사이트(형제 서브도메인 포함)에서 보낸 변경 요청은 막는다', async () => {
  const a = authedApp();
  const id = mkTask(a.db, { status: 'running' }).taskId;
  expect((await post(a, `/api/tasks/${id}/done`, { origin: 'https://evil.biny.cloud' })).statusCode).toBe(403);
  expect((await post(a, `/api/tasks/${id}/done`, { 'sec-fetch-site': 'same-site' })).statusCode).toBe(403);
  expect((await post(a, `/api/tasks/${id}/done`, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
  expect((await post(a, '/api/logout', { origin: 'https://evil.biny.cloud' })).statusCode).toBe(403);
  expect((a.db.prepare('select status from tasks where id = ?').get(id) as { status: string }).status).toBe('running');
});

test('같은 출처에서 보낸 요청과 Origin이 없는 요청은 통과한다', async () => {
  const a = authedApp();
  const id = mkTask(a.db, { status: 'running' }).taskId;
  expect((await post(a, `/api/tasks/${id}/archive`, { origin: 'http://localhost', 'sec-fetch-site': 'same-origin' })).statusCode).toBe(200);
  expect((await post(a, `/api/tasks/${id}/unarchive`, {})).statusCode).toBe(200);
});

test('기기 토큰으로 보내는 /api/events는 Origin 검사를 하지 않는다', async () => {
  const a = authedApp();
  const r = await a.app.inject({ method: 'POST', url: '/api/events', headers: { origin: 'https://evil.example', authorization: 'Bearer nope' }, payload: {} });
  expect(r.statusCode).toBe(401);
});
