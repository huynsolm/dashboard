import { test, expect } from 'vitest';
import { randomUUID as uuid } from 'node:crypto';
import { authedApp } from './helpers.js';
import { createDevice } from '../src/devices/repo.js';

const T0 = new Date('2026-12-16T01:00:00Z');

function setup(opts: { allowTitle?: boolean } = {}) {
  const clock = { t: T0 };
  const ctx = authedApp({ now: () => clock.t });
  const { token, id: deviceId } = createDevice(ctx.db, '집 PC', opts.allowTitle ?? false);
  const post = (body: Record<string, unknown>, tok: string | null = token) =>
    ctx.app.inject({ method: 'POST', url: '/api/events', payload: body, headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  const ev = (event: string, extra: Record<string, unknown> = {}) =>
    post({ eventId: uuid(), tool: 'claude-code', event, sessionId: 's1', ...extra });
  const tick = (ms = 1000) => (clock.t = new Date(clock.t.getTime() + ms));
  const count = (table: string) => (ctx.db.prepare(`select count(*) c from ${table}`).get() as { c: number }).c;
  const tasks = () => ctx.db.prepare('select * from tasks order by id').all() as Record<string, unknown>[];
  const session = () => ctx.db.prepare('select * from agent_sessions').get() as Record<string, unknown>;
  return { ...ctx, clock, token, deviceId, post, ev, tick, count, tasks, session };
}

test('duplicate event id is recorded once', async () => {
  const { post, token, count } = setup();
  const body = { eventId: uuid(), tool: 'claude-code', event: 'UserPromptSubmit', sessionId: 's1' };
  const first = await post(body, token);
  expect(first.statusCode).toBe(202);
  expect(first.json().duplicate).toBe(false);
  const again = await post(body, token);
  expect(again.statusCode).toBe(202);
  expect(again.json()).toMatchObject({ duplicate: true });
  expect(count('agent_events')).toBe(1);
  expect(count('tasks')).toBe(1);
});

test('session start does not create a task', async () => {
  const { ev, count, session } = setup();
  const res = await ev('SessionStart');
  expect(res.json()).toMatchObject({ duplicate: false, taskId: null });
  expect(count('agent_sessions')).toBe(1);
  expect(count('tasks')).toBe(0);
  expect(session()).toMatchObject({ state: 'open', resume_command: 'claude --resume s1' });
});

test('response end is not completion', async () => {
  const { ev, tick, tasks } = setup();
  await ev('UserPromptSubmit');
  tick();
  await ev('Stop');
  expect(tasks()[0]).toMatchObject({ status: 'waiting', completed_at: null, completed_by: null, source: 'hook' });
});

test('session end keeps task status', async () => {
  const { ev, tick, tasks, session } = setup();
  await ev('UserPromptSubmit');
  tick();
  await ev('Stop');
  tick();
  await ev('SessionEnd');
  expect(session()).toMatchObject({ state: 'ended' });
  expect(session().ended_at).toBe(new Date(T0.getTime() + 2000).toISOString());
  expect(tasks()[0]).toMatchObject({ status: 'waiting' });
});

test('prompts in one session continue the same task', async () => {
  const { ev, tick, count } = setup();
  for (let i = 0; i < 3; i++) {
    await ev('UserPromptSubmit');
    tick();
    await ev('Stop');
    tick();
  }
  expect(count('tasks')).toBe(1);
});

test('new task after user marks done', async () => {
  const { ev, tick, tasks, db } = setup();
  await ev('UserPromptSubmit');
  db.prepare("update tasks set status = 'done', completed_by = 'user'").run();
  tick();
  await ev('UserPromptSubmit');
  const all = tasks();
  expect(all).toHaveLength(2);
  expect(all[0].session_id).toBe(all[1].session_id);
  expect(all[1]).toMatchObject({ status: 'running' });
});

test('new task when branch changes to a feature branch', async () => {
  const { ev, tick, tasks } = setup();
  await ev('UserPromptSubmit', { branch: 'main' });
  tick();
  await ev('UserPromptSubmit', { branch: 'feat/a' });
  tick();
  expect(tasks()).toHaveLength(1);
  expect(tasks()[0].branch).toBe('feat/a');
  await ev('UserPromptSubmit', { branch: 'feat/b' });
  tick();
  await ev('UserPromptSubmit', { branch: 'main' });
  const all = tasks();
  expect(all.map((t) => t.branch)).toEqual(['feat/a', 'feat/b']);
});

test('force_new_task splits next work', async () => {
  const { ev, tick, tasks, db, session } = setup();
  await ev('UserPromptSubmit');
  db.prepare('update agent_sessions set force_new_task = 1').run();
  tick();
  await ev('UserPromptSubmit');
  expect(tasks()).toHaveLength(2);
  expect(session().force_new_task).toBe(0);
  tick();
  await ev('UserPromptSubmit');
  expect(tasks()).toHaveLength(2);
});

test('server agent run completes', async () => {
  const { post, tick, tasks } = setup();
  await post({ eventId: uuid(), tool: 'hermes', event: 'work.started', sessionId: 'job-1' });
  tick();
  await post({ eventId: uuid(), tool: 'hermes', event: 'work.completed', sessionId: 'job-1' });
  expect(tasks()[0]).toMatchObject({
    tool: 'hermes',
    source: 'server',
    status: 'done',
    completed_by: 'agent',
    completed_at: new Date(T0.getTime() + 1000).toISOString(),
  });
});

test('strips unknown fields', async () => {
  const { post, db } = setup({ allowTitle: true });
  await post({ eventId: uuid(), tool: 'claude-code', event: 'UserPromptSubmit', sessionId: 's1', prompt: '비밀 프롬프트', tool_input: { cmd: 'cat .env' } });
  const dump =
    JSON.stringify(db.prepare('select * from tasks').all()) +
    JSON.stringify(db.prepare('select * from agent_events').all()) +
    JSON.stringify(db.prepare('select * from agent_sessions').all());
  expect(dump).not.toContain('비밀 프롬프트');
  expect(dump).not.toContain('.env');
});

test('title stored only when device and project allow', async () => {
  for (const [dev, proj] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const { post, db } = setup({ allowTitle: dev === 1 });
    db.prepare("insert into projects(id, name, allow_prompt_title, created_at) values(1, 'p', ?, 'x')").run(proj);
    db.prepare("insert into project_remotes(project_id, remote) values(1, 'github.com/a/b')").run();
    await post({ eventId: uuid(), tool: 'claude-code', event: 'UserPromptSubmit', sessionId: 's1', remote: 'https://github.com/a/b', title: '로그인 고치기' });
    const t = db.prepare('select title from tasks').get() as { title: string | null };
    expect([dev, proj, t.title]).toEqual([dev, proj, dev && proj ? '로그인 고치기' : null]);
  }
});

test('title truncated to first line 80 chars and kept once set', async () => {
  const { post, db, tick } = setup({ allowTitle: true });
  db.prepare("insert into projects(id, name, allow_prompt_title, created_at) values(1, 'p', 1, 'x')").run();
  db.prepare("insert into project_remotes(project_id, remote) values(1, 'github.com/a/b')").run();
  const base = { tool: 'claude-code', event: 'UserPromptSubmit', sessionId: 's1', remote: 'git@github.com:a/b.git' };
  await post({ ...base, eventId: uuid(), title: '가'.repeat(100) + '\n둘째 줄' });
  tick();
  await post({ ...base, eventId: uuid(), title: '다른 제목' });
  expect((db.prepare('select title from tasks').get() as { title: string }).title).toBe('가'.repeat(80));
});

test('ignores out-of-order status', async () => {
  const { post, tasks, count } = setup();
  const base = { tool: 'claude-code', sessionId: 's1' };
  await post({ ...base, eventId: uuid(), event: 'UserPromptSubmit', at: '2026-12-16T00:55:00Z' });
  await post({ ...base, eventId: uuid(), event: 'Stop', at: '2026-12-16T00:59:00Z' });
  const late = await post({ ...base, eventId: uuid(), event: 'UserPromptSubmit', at: '2026-12-16T00:57:00Z' });
  expect(late.json().taskId).toBe(tasks()[0].id);
  expect(tasks()[0]).toMatchObject({ status: 'waiting', last_event_at: '2026-12-16T00:59:00.000Z' });
  expect(count('agent_events')).toBe(3);
  expect(count('tasks')).toBe(1);
});

test('clamps future timestamps', async () => {
  const { ev, tasks, session } = setup();
  await ev('UserPromptSubmit', { at: new Date(T0.getTime() + 2 * 3600_000).toISOString() });
  expect(tasks()[0].last_event_at).toBe(T0.toISOString());
  expect(session().last_event_at).toBe(T0.toISOString());
});

test('remote links task to project', async () => {
  const { ev, db, tasks, session } = setup();
  db.prepare("insert into projects(id, name, created_at) values(7, 'p', 'x')").run();
  db.prepare("insert into project_remotes(project_id, remote) values(7, 'github.com/a/b')").run();
  await ev('UserPromptSubmit', { remote: 'git@github.com:a/b.git', branch: 'main' });
  expect(tasks()[0]).toMatchObject({ project_id: 7, remote: 'github.com/a/b', branch: 'main' });
  expect(session().remote).toBe('github.com/a/b');
});

test('device last seen is updated', async () => {
  const { ev, db, deviceId } = setup();
  await ev('SessionStart');
  expect(db.prepare('select last_seen_at from devices where id = ?').get(deviceId)).toEqual({ last_seen_at: T0.toISOString() });
});

test('missing eventId → 400, revoked token → 401, manual-only tool → 400', async () => {
  const { post, call, deviceId, token } = setup();
  expect((await post({ tool: 'claude-code', event: 'Stop', sessionId: 's1' })).statusCode).toBe(400);
  expect((await post({ eventId: 'not-a-uuid', tool: 'claude-code', event: 'Stop', sessionId: 's1' })).statusCode).toBe(400);
  const manual = await post({ eventId: uuid(), tool: 'gemini', event: 'Stop', sessionId: 's1' });
  expect(manual.statusCode).toBe(400);
  expect(manual.json()).toEqual({ error: '자동 수집 대상이 아닌 도구입니다' });
  expect((await post({ eventId: uuid(), tool: 'claude-code', event: 'Stop', sessionId: 's1' }, null)).statusCode).toBe(401);
  expect((await post({ eventId: uuid(), tool: 'claude-code', event: 'Stop', sessionId: 's1' }, 'biny_fake')).statusCode).toBe(401);
  await call('DELETE', `/api/devices/${deviceId}`);
  expect((await post({ eventId: uuid(), tool: 'claude-code', event: 'Stop', sessionId: 's1' }, token)).statusCode).toBe(401);
});

test('session cookie is not accepted on /api/events', async () => {
  const { app, cookie } = setup();
  const res = await app.inject({ method: 'POST', url: '/api/events', headers: { cookie }, payload: { eventId: uuid(), tool: 'claude-code', event: 'Stop', sessionId: 's1' } });
  expect(res.statusCode).toBe(401);
});

test('body over 32KB → 413', async () => {
  const { post } = setup();
  const res = await post({ eventId: uuid(), tool: 'claude-code', event: 'Stop', sessionId: 's1', x: 'x'.repeat(40_000) });
  expect(res.statusCode).toBe(413);
});

test('121st event in a minute → 429', async () => {
  const { ev, tick } = setup();
  for (let i = 0; i < 120; i++) expect((await ev('PostToolUse')).statusCode).toBe(202);
  expect((await ev('PostToolUse')).statusCode).toBe(429);
  tick(61_000);
  expect((await ev('PostToolUse')).statusCode).toBe(202);
});

test('최신 업무가 완료되면 다음 작업은 과거 미완료 업무를 되살리지 않고 새 업무가 된다', async () => {
  const { ev, tick, tasks, call, session } = setup();
  await ev('UserPromptSubmit'); // 업무 1
  tick();
  await ev('Stop'); // 업무 1 대기
  tick();
  expect((await call('POST', `/api/sessions/${session().id}/new-task`)).statusCode).toBe(204);
  await ev('UserPromptSubmit'); // 업무 2
  tick();
  const t2 = tasks()[1].id as number;
  expect((await call('POST', `/api/tasks/${t2}/done`)).statusCode).toBe(200);
  tick();
  await ev('UserPromptSubmit'); // 업무 3이어야 한다
  const all = tasks();
  expect(all).toHaveLength(3);
  expect(all[0]).toMatchObject({ status: 'waiting' });
  expect(all[1]).toMatchObject({ status: 'done' });
  expect(all[2]).toMatchObject({ status: 'running' });
  tick();
  await ev('Stop'); // 대기 표시도 업무 3에만
  expect(tasks()[0]).toMatchObject({ status: 'waiting', last_event_at: all[0].last_event_at });
  expect(tasks()[2]).toMatchObject({ status: 'waiting' });
});

test('같은 세션에서 다른 저장소로 옮겨 가면 새 업무가 된다', async () => {
  const { ev, tick, tasks } = setup();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/a.git', branch: 'main' });
  tick();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/b.git', branch: 'main' });
  const all = tasks();
  expect(all).toHaveLength(2);
  expect(all[0]).toMatchObject({ remote: 'github.com/me/a' });
  expect(all[1]).toMatchObject({ remote: 'github.com/me/b', status: 'running' });
});

test('턴 도중 기능 브랜치를 만들면 응답 종료 때 업무 브랜치에 반영된다', async () => {
  const { ev, tick, tasks } = setup();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/a.git', branch: 'main' });
  tick();
  await ev('Stop', { branch: 'feat/login' });
  expect(tasks()).toHaveLength(1);
  expect(tasks()[0]).toMatchObject({ branch: 'feat/login', status: 'waiting' });
  tick();
  await ev('Stop', { branch: 'main' }); // 기능 브랜치에서 기본 브랜치로 돌아가도 업무 브랜치는 유지
  expect(tasks()[0]).toMatchObject({ branch: 'feat/login' });
});

test('끝난 세션에 SessionStart 없이 작업이 오면 세션을 다시 연다', async () => {
  const { ev, tick, session, tasks } = setup();
  await ev('UserPromptSubmit');
  tick();
  await ev('SessionEnd');
  expect(session()).toMatchObject({ state: 'ended' });
  tick();
  await ev('UserPromptSubmit');
  expect(session()).toMatchObject({ state: 'open', ended_at: null });
  expect(tasks().at(-1)).toMatchObject({ status: 'running' });
});

test('저장소를 바꿨는데 브랜치 정보가 없으면 이전 저장소의 브랜치를 쓰지 않는다', async () => {
  const { ev, tick, tasks, session } = setup();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/a.git', branch: 'feat/a' });
  tick();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/b.git' }); // 브랜치 없음
  expect(session()).toMatchObject({ remote: 'github.com/me/b', branch: null });
  tick();
  await ev('Stop', { remote: 'https://github.com/me/b.git', branch: 'feat/b' });
  tick();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/b.git', branch: 'feat/b' });
  const all = tasks();
  expect(all).toHaveLength(2);
  expect(all[0]).toMatchObject({ remote: 'github.com/me/a', branch: 'feat/a' });
  expect(all[1]).toMatchObject({ remote: 'github.com/me/b', branch: 'feat/b', status: 'running' });
});

test('같은 저장소에서는 브랜치 정보가 없어도 이전 브랜치를 그대로 쓴다', async () => {
  const { ev, tick, tasks } = setup();
  await ev('UserPromptSubmit', { remote: 'https://github.com/me/a.git', branch: 'feat/a' });
  tick();
  await ev('Stop', { remote: 'https://github.com/me/a.git' });
  tick();
  await ev('UserPromptSubmit', {});
  expect(tasks()).toHaveLength(1);
  expect(tasks()[0]).toMatchObject({ branch: 'feat/a', status: 'running' });
});

test('same timestamp is not treated as late', async () => {
  const { ev, tasks } = setup();
  const at = T0.toISOString();
  await ev('UserPromptSubmit', { at });
  await ev('Stop', { at });
  expect(tasks()[0].status).toBe('waiting');
});
