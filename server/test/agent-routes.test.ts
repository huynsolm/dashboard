import { test, expect, describe } from 'vitest';
import { randomUUID as uuid } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { createDevice } from '../src/devices/repo.js';
import { recordUserEvent, getTaskRow, TASK_SELECT } from '../src/tasks/repo.js';
import { authedApp, testDeps, tmpDir } from './helpers.js';

const T0 = new Date('2026-12-16T01:00:00Z');

function setup() {
  const clock = { t: T0 };
  const ctx = authedApp({ now: () => clock.t });
  const a = createDevice(ctx.db, '집 PC', false);
  const b = createDevice(ctx.db, '회사 PC', false);
  const post = (token: string, body: Record<string, unknown>) =>
    ctx.app.inject({ method: 'POST', url: '/api/events', payload: { eventId: uuid(), tool: 'codex', sessionId: 'session-123', ...body }, headers: { authorization: `Bearer ${token}` } });
  const ping = (headers: Record<string, string>) => ctx.app.inject({ method: 'GET', url: '/api/agent/ping', headers });
  const tick = (ms = 1000) => (clock.t = new Date(clock.t.getTime() + ms));
  return { ...ctx, a, b, post, ping, tick, clock };
}

describe('device of each event', () => {
  test('two devices sharing a session id stay apart', async () => {
    const { a, b, post, call, db, tick } = setup();
    await post(a.token, { event: 'UserPromptSubmit' });
    tick();
    await post(a.token, { event: 'Stop' });
    tick();
    await post(b.token, { event: 'UserPromptSubmit' });
    expect((await call('GET', `/api/devices/${a.id}/events`)).json()).toHaveLength(2);
    expect((await call('GET', `/api/devices/${b.id}/events`)).json()).toHaveLength(1);
    expect((db.prepare('select device_id from agent_sessions').get() as { device_id: number }).device_id).toBe(b.id);
    // A의 늦게 도착한 옛 이벤트는 세션 기기를 바꾸지 않는다
    await post(a.token, { event: 'Stop', at: new Date(T0.getTime() - 60_000).toISOString() });
    expect((db.prepare('select device_id from agent_sessions').get() as { device_id: number }).device_id).toBe(b.id);
  });

  test('user actions are not device events', async () => {
    const { a, post, call, db } = setup();
    await post(a.token, { event: 'UserPromptSubmit' });
    recordUserEvent(db, 'title_changed', { sessionId: 1, taskId: 1, now: T0 });
    expect((await call('GET', `/api/devices/${a.id}/events`)).json()).toHaveLength(1);
  });

  test('newest received first, with names and both times', async () => {
    const { a, post, call, tick } = setup();
    await post(a.token, { event: 'UserPromptSubmit' });
    tick();
    await post(a.token, { event: 'Stop', at: new Date(T0.getTime() - 3_600_000).toISOString() });
    const list = (await call('GET', `/api/devices/${a.id}/events`)).json();
    expect(list[0]).toEqual({ tool: 'codex', toolName: 'Codex', event: 'Stop', kind: 'waiting', at: new Date(T0.getTime() - 3_600_000).toISOString(), receivedAt: new Date(T0.getTime() + 1000).toISOString() });
    expect(list[1].event).toBe('UserPromptSubmit');
  });

  test('limit defaults to 5 and is bounded', async () => {
    const { a, post, call, tick } = setup();
    for (let i = 0; i < 7; i++) {
      await post(a.token, { event: 'Stop' });
      tick();
    }
    expect((await call('GET', `/api/devices/${a.id}/events`)).json()).toHaveLength(5);
    expect((await call('GET', `/api/devices/${a.id}/events?limit=7`)).json()).toHaveLength(7);
    expect((await call('GET', `/api/devices/${a.id}/events?limit=50`)).statusCode).toBe(400);
    expect((await call('GET', `/api/devices/${a.id}/events?limit=0`)).statusCode).toBe(400);
    expect((await call('GET', '/api/devices/999/events')).statusCode).toBe(404);
  });

  test('each task shows the device that last worked on it', async () => {
    const { a, b, post, db, tick } = setup();
    await post(a.token, { event: 'UserPromptSubmit' });
    tick();
    await post(a.token, { event: 'Stop' });
    db.prepare("update tasks set status = 'done' where id = 1").run();
    tick();
    await post(b.token, { event: 'UserPromptSubmit' });
    expect(getTaskRow(db, 1)?.device_name).toBe('집 PC');
    expect(getTaskRow(db, 2)?.device_name).toBe('회사 PC');
  });

  test('a late event from an old device does not take the task back', async () => {
    const { a, b, post, db } = setup();
    const at = (s: number) => new Date(T0.getTime() - 60_000 + s * 1000).toISOString(); // 미래 시각은 서버가 받은 시각으로 바꾸므로 과거로
    await post(a.token, { event: 'UserPromptSubmit', at: at(1) });
    await post(b.token, { event: 'UserPromptSubmit', at: at(3) });
    await post(a.token, { event: 'Stop', at: at(2) }); // 오프라인이던 A가 뒤늦게 보냄
    expect(getTaskRow(db, 1)?.device_name).toBe('회사 PC');
    expect((db.prepare('select device_id from agent_sessions').get() as { device_id: number }).device_id).toBe(b.id);
  });

  test('the task device lookup uses an index without a temporary sort', () => {
    const { db } = setup();
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${TASK_SELECT} where t.archived = 0`).all() as { detail: string }[]).map((r) => r.detail);
    expect(plan.some((d) => d.includes('agent_events_task_at'))).toBe(true);
    expect(plan.some((d) => d.includes('TEMP B-TREE'))).toBe(false);
  });

  test('older tasks without device events fall back to the session device', () => {
    const { a, db } = setup();
    db.prepare("insert into agent_sessions(tool, external_id, device_id, started_at, last_event_at) values('codex', 'old', ?, 'x', 'x')").run(a.id);
    db.prepare("insert into tasks(session_id, tool, status, source, started_at, last_event_at) values(1, 'codex', 'running', 'hook', 'x', 'x')").run();
    expect(getTaskRow(db, 1)?.device_name).toBe('집 PC');
  });
});

describe('ping', () => {
  test('valid, missing and revoked tokens', async () => {
    const { a, ping, call, app } = setup();
    const ok = await ping({ authorization: `Bearer ${a.token}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ device: { id: a.id, name: '집 PC' } });
    expect((await ping({})).statusCode).toBe(401);
    await call('DELETE', `/api/devices/${a.id}`);
    expect((await ping({ authorization: `Bearer ${a.token}` })).statusCode).toBe(401);
    void app;
  });

  test('cookie alone is not enough, and only ping is public', async () => {
    const { a, ping, cookie, app } = setup();
    expect((await ping({ cookie })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/agent/other' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `/api/devices/${a.id}/events` })).statusCode).toBe(401);
  });

  test('does not touch last seen', async () => {
    const { a, ping, db } = setup();
    await ping({ authorization: `Bearer ${a.token}` });
    expect((db.prepare('select last_seen_at from devices where id = ?').get(a.id) as { last_seen_at: string | null }).last_seen_at).toBeNull();
  });

  test('121st request is limited', async () => {
    const { a, ping } = setup();
    for (let i = 0; i < 120; i++) expect((await ping({ authorization: `Bearer ${a.token}` })).statusCode).toBe(200);
    expect((await ping({ authorization: `Bearer ${a.token}` })).statusCode).toBe(429);
  });

  test('events and ping share one budget', async () => {
    const { a, ping, post } = setup();
    for (let i = 0; i < 120; i++) expect((await post(a.token, { event: 'Stop' })).statusCode).toBe(202);
    expect((await ping({ authorization: `Bearer ${a.token}` })).statusCode).toBe(429);
  });
});

test('agent files are served without long caching', async () => {
  const web = tmpDir();
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  mkdirSync(join(web, 'agent'));
  writeFileSync(join(web, 'agent', 'aidash-report.cjs'), '// x');
  const deps = testDeps();
  const app = buildApp({ ...deps, config: { ...deps.config, webDir: web } });
  const res = await app.inject({ method: 'GET', url: '/agent/aidash-report.cjs' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('public, max-age=0');
});

// Windows PowerShell 5.1의 `irm | iex`는 charset이 없으면 본문을 UTF-8로 읽지 않아 한글과 BOM이 깨진다
test('PowerShell agent scripts are served as UTF-8 text', async () => {
  const web = tmpDir();
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  mkdirSync(join(web, 'agent'));
  writeFileSync(join(web, 'agent', 'install.ps1'), '\ufeff# 설치');
  const deps = testDeps();
  const app = buildApp({ ...deps, config: { ...deps.config, webDir: web } });
  const res = await app.inject({ method: 'GET', url: '/agent/install.ps1' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
  expect([...res.rawPayload.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
});
