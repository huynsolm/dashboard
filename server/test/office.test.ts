import { test, expect } from 'vitest';
import { getOffice } from '../src/office/office.js';
import { getBoard } from '../src/tasks/board.js';
import { buildApp } from '../src/app.js';
import { authedApp, memDb, mkProject, mkTask, testDeps } from './helpers.js';

const NOW = new Date('2026-12-16T03:00:00.000Z'); // KST 12:00
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const tool = (o: ReturnType<typeof getOffice>, slug: string) => o.tools.find((t) => t.slug === slug)!;

test('세션이 없으면 자동 수집 도구는 기본 자리 하나이고 미연결이다', () => {
  const o = getOffice(memDb(), NOW);
  const cc = tool(o, 'claude-code');
  expect(cc.seats).toEqual([{ sessionId: null, seatNo: 1, task: null, justDone: false }]);
  expect(cc.connection).toBe('offline');
  expect(o.counts.offline).toBe(5);
  expect(o.tools.map((t) => t.slug)).toEqual(['claude-code', 'codex', 'antigravity', 'gemini', 'chatgpt', 'hermes', 'openclaw']);
});

test('수동 도구는 manual이고 24시간 안의 수동 업무만 보여 준다', () => {
  const db = memDb();
  mkTask(db, { tool: 'gemini', session: null, status: 'waiting', lastEventAt: ago(25 * 60), title: 'old' });
  expect(tool(getOffice(db, NOW), 'gemini').seats[0].task).toBeNull();
  const { taskId } = mkTask(db, { tool: 'gemini', session: null, status: 'waiting', lastEventAt: ago(60), title: 'new' });
  const g = tool(getOffice(db, NOW), 'gemini');
  expect(g.connection).toBe('manual');
  expect(g.seats).toHaveLength(1);
  expect(g.seats[0].task?.id).toBe(taskId);
});

test('열린 세션마다 자리가 생기고 급한 순서로 앉는다', () => {
  const db = memDb();
  mkTask(db, { status: 'running', lastEventAt: ago(10) });
  mkTask(db, { status: 'approval', lastEventAt: ago(1) });
  mkTask(db, { status: 'waiting', lastEventAt: ago(5) });
  const cc = tool(getOffice(db, NOW), 'claude-code');
  expect(cc.seats.map((s) => [s.seatNo, s.task?.displayStatus])).toEqual([
    [1, 'approval'],
    [2, 'running'],
    [3, 'waiting'],
  ]);
  expect(cc.connection).toBe('live');
  expect(cc.lastActivityAt).toBe(ago(1));
});

test('자리는 접지 않고 전부 내려 준다', () => {
  const db = memDb();
  for (let i = 0; i < 7; i++) mkTask(db, { lastEventAt: ago(i + 1) });
  expect(tool(getOffice(db, NOW), 'claude-code').seats).toHaveLength(7);
});

test('끝난 세션의 미완료 업무는 확인 필요로 자리를 지킨다', () => {
  const db = memDb();
  const { taskId } = mkTask(db, { sessionState: 'ended', status: 'running', lastEventAt: ago(5) });
  let cc = tool(getOffice(db, NOW), 'claude-code');
  expect(cc.seats).toHaveLength(1);
  expect(cc.seats[0].task?.displayStatus).toBe('unconfirmed');
  db.prepare("update tasks set status = 'done', completed_at = ? where id = ?").run(ago(1), taskId);
  cc = tool(getOffice(db, NOW), 'claude-code');
  expect(cc.seats).toEqual([{ sessionId: null, seatNo: 1, task: null, justDone: false }]);
  expect(cc.connection).toBe('idle');
});

test('보관한 최신 업무는 자리에 나오지 않는다', () => {
  const db = memDb();
  const { sessionId } = mkTask(db, { status: 'running', lastEventAt: ago(5) });
  mkTask(db, { session: sessionId, status: 'running', archived: 1, lastEventAt: ago(2) });
  const cc = tool(getOffice(db, NOW), 'claude-code');
  expect(cc.seats).toHaveLength(1);
  expect(cc.seats[0].sessionId).toBe(sessionId);
  expect(cc.seats[0].task).toBeNull();
});

test('api 종류 도구도 들어간다', () => {
  const db = memDb();
  db.prepare("insert into tools(slug, name, kind, auto_collect) values('my-api', 'My API', 'api', 1)").run();
  expect(tool(getOffice(db, NOW), 'my-api').kind).toBe('api');
});

test('방금 완료는 10분 경계', () => {
  const db = memDb();
  mkTask(db, { status: 'done', completedAt: ago(9), lastEventAt: ago(9) });
  mkTask(db, { status: 'done', completedAt: ago(11), lastEventAt: ago(11) });
  const seats = tool(getOffice(db, NOW), 'claude-code').seats;
  expect(seats.map((s) => s.justDone)).toEqual([true, false]);
});

test('충돌 업무는 running이어도 기다리는 업무에 들어간다', () => {
  const db = memDb();
  const a = mkTask(db, { status: 'running', remote: 'r', branch: 'b', lastEventAt: ago(1) });
  const b = mkTask(db, { tool: 'codex', status: 'running', remote: 'r', branch: 'b', lastEventAt: ago(2) });
  const ap = mkTask(db, { status: 'approval', lastEventAt: ago(30) });
  const ids = getOffice(db, NOW).waitingForMe.map((t) => t.id);
  expect(ids).toEqual([ap.taskId, a.taskId, b.taskId]);
});

test('기다리는 업무 순서', () => {
  const db = memDb();
  mkTask(db, { status: 'running', sessionState: 'ended', lastEventAt: ago(1) });
  mkTask(db, { status: 'running', lastEventAt: ago(4 * 60) });
  mkTask(db, { status: 'waiting', lastEventAt: ago(2) });
  mkTask(db, { status: 'error', lastEventAt: ago(3) });
  mkTask(db, { status: 'approval', lastEventAt: ago(4) });
  mkTask(db, { status: 'running', lastEventAt: ago(1) });
  const w = getOffice(db, NOW).waitingForMe.map((t) => t.displayStatus);
  expect(w).toEqual(['error', 'approval', 'waiting', 'unconfirmed', 'stale']);
});

test('요약: 오늘 완료는 KST 기준', () => {
  const db = memDb();
  mkTask(db, { status: 'done', completedAt: '2026-12-15T15:30:00.000Z', lastEventAt: '2026-12-15T15:30:00.000Z' });
  mkTask(db, { status: 'done', completedAt: '2026-12-15T14:30:00.000Z', lastEventAt: '2026-12-15T14:30:00.000Z' });
  mkTask(db, { status: 'running', lastEventAt: ago(1) });
  mkTask(db, { status: 'running', lastEventAt: ago(5 * 60) });
  const s = getOffice(db, NOW).summary;
  expect(s.doneToday).toBe(1);
  expect(s.running).toBe(1);
  expect(s.attention).toBe(1);
});

test('요약: 오늘 마감 할 일 수', () => {
  const db = memDb();
  const p = mkProject(db);
  const ins = db.prepare("insert into todos(project_id, title, status, due_date, created_at) values(?, ?, ?, ?, 'x')");
  ins.run(p, 'a', 'todo', '2026-12-16');
  ins.run(p, 'b', 'todo', '2026-12-10');
  ins.run(p, 'c', 'todo', '2026-12-20');
  ins.run(p, 'd', 'done', '2026-12-16');
  expect(getOffice(db, NOW).summary.todayTodos).toBe(getBoard(db, NOW).today.todos.length);
  expect(getOffice(db, NOW).summary.todayTodos).toBe(2);
});

test('자리 기준 상태 수', () => {
  const db = memDb();
  mkTask(db, { status: 'running', lastEventAt: ago(1) });
  mkTask(db, { tool: 'codex', status: 'approval', lastEventAt: ago(1) });
  mkTask(db, { tool: 'hermes', status: 'error', lastEventAt: ago(1) });
  const c = getOffice(db, NOW).counts;
  expect(c).toEqual({ running: 1, waiting: 1, error: 1, attention: 0, idle: 2, offline: 2 });
});

test('GET /api/office는 로그인이 필요하다', async () => {
  const anon = buildApp(testDeps());
  expect((await anon.inject({ method: 'GET', url: '/api/office' })).statusCode).toBe(401);
  const { call } = authedApp({ now: () => NOW });
  const res = await call('GET', '/api/office');
  expect(res.statusCode).toBe(200);
  expect(res.json().tools).toHaveLength(7);
});

test('수동 도구 자리는 업무 상태와 상관없이 휴식으로 센다', () => {
  const db = memDb();
  mkTask(db, { tool: 'gemini', session: null, status: 'waiting', lastEventAt: ago(10) });
  const c = getOffice(db, NOW).counts;
  expect(c.waiting).toBe(0);
  expect(c.idle).toBe(2);
});

test('오류로 끝난 세션의 업무도 자리를 지키고 개수와 맞는다', () => {
  const db = memDb();
  mkTask(db, { sessionState: 'ended', status: 'error', lastEventAt: ago(2) });
  const o = getOffice(db, NOW);
  const cc = tool(o, 'claude-code');
  expect(cc.seats[0].task?.displayStatus).toBe('error');
  expect(cc.connection).toBe('live');
  expect(o.counts.error).toBe(1);
  expect(o.waitingForMe.map((t) => t.displayStatus)).toEqual(['error']);
});

test('요약의 진행 중·확인 필요는 자동 수집 도구만 센다', () => {
  const db = memDb();
  mkTask(db, { tool: 'chatgpt', session: null, status: 'running', lastEventAt: ago(5) });
  mkTask(db, { tool: 'gemini', session: null, status: 'running', lastEventAt: ago(5 * 60) });
  mkTask(db, { status: 'running', lastEventAt: ago(1) });
  const o = getOffice(db, NOW);
  expect(o.summary.running).toBe(o.counts.running);
  expect(o.summary.running).toBe(1);
  expect(o.summary.attention).toBe(0);
});

test('끝나고 완료된 과거 세션이 많아도 빠르다', () => {
  const db = memDb();
  const insS = db.prepare("insert into agent_sessions(tool, external_id, state, started_at, last_event_at) values('codex', ?, 'ended', ?, ?)");
  const insT = db.prepare("insert into tasks(session_id, tool, title, status, source, started_at, last_event_at, completed_at) values(?, 'codex', 'old', 'done', 'hook', ?, ?, ?)");
  const old = ago(10_000);
  db.transaction(() => {
    for (let i = 0; i < 5000; i++) insT.run(insS.run(`old-${i}`, old, old).lastInsertRowid, old, old, old);
  })();
  mkTask(db, { tool: 'codex', status: 'running', lastEventAt: ago(1) });
  getOffice(db, NOW);
  const t0 = performance.now();
  const o = getOffice(db, NOW);
  const ms = performance.now() - t0;
  expect(tool(o, 'codex').seats).toHaveLength(1);
  expect(ms).toBeLessThan(40);
});

test('자동 수집 도구에 직접 등록한 업무는 AI 활동 요약에 들어가지 않는다', () => {
  const db = memDb();
  mkTask(db, { tool: 'codex', session: null, status: 'running', lastEventAt: ago(5) });
  mkTask(db, { tool: 'claude-code', session: null, status: 'running', lastEventAt: ago(5 * 60) });
  const o = getOffice(db, NOW);
  expect(o.counts.running).toBe(0);
  expect(o.summary.running).toBe(0);
  expect(o.summary.attention).toBe(0);
  expect(o.summary.attention).toBe(o.counts.attention);
});
