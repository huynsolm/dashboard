import { test, expect, describe } from 'vitest';
import { readdirSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { agent, CONFIG, tempDir, appDirWithConfig, run } from './helpers.js';

const { buildEvent, markStarted, enqueue, readStdin } = agent;
const NOW = new Date('2026-12-17T03:00:00.123Z');
const UUID = '11111111-2222-4333-8444-555555555555';
const uuid = () => UUID;
const seq = () => 42n;
const build = (tool: string, event: string, input: unknown, stateDir = tempDir(), now = NOW) =>
  buildEvent(tool, event, input, CONFIG, now, uuid, seq, stateDir);

describe('buildEvent', () => {
  test('Claude Code prompt event keeps cwd locally and never carries a title', () => {
    const item = build('claude-code', 'UserPromptSubmit', { session_id: 's1', cwd: 'C:/w', prompt: '첫 줄\n둘째' });
    expect(item).toEqual({
      eventId: UUID,
      tool: 'claude-code',
      event: 'UserPromptSubmit',
      sessionId: 's1',
      at: NOW.toISOString(),
      seq: '00000000000000000042',
      target: { server: CONFIG.server, deviceId: CONFIG.deviceId },
      cwd: 'C:/w',
    });
    expect(item).not.toHaveProperty('title');
  });

  test('Antigravity subagent is ignored', () => {
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c2', rootConversationId: 'c1', invocationNum: 0 })).toBeNull();
  });

  test('Antigravity work start is sent once until Stop', () => {
    const st = tempDir();
    const first = build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 0, workspacePaths: ['C:/p'] }, st);
    expect(first).toMatchObject({ sessionId: 'c1', cwd: 'C:/p', event: 'PreInvocation' });
    markStarted(st, 'c1', NOW);
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 1 }, st)).toBeNull();
    expect(build('antigravity', 'Stop', { conversationId: 'c1', terminationReason: 'ERROR' }, st)).toMatchObject({ terminationReason: 'ERROR' });
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 2 }, st)).not.toBeNull();
  });

  test('Antigravity resumes after ending without Stop', () => {
    const st = tempDir();
    markStarted(st, 'c1', NOW);
    expect(build('antigravity', 'SessionStart', { conversationId: 'c1' }, st)).not.toBeNull();
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 3 }, st)).not.toBeNull();
    markStarted(st, 'c1', NOW);
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 0 }, st)).not.toBeNull();
    const later = new Date(NOW.getTime() + (3 * 60 + 1) * 60_000);
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 5 }, st, later)).not.toBeNull();
    expect(build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 5 }, st)).toBeNull();
  });

  test('buildEvent does not create the started mark itself', () => {
    const st = tempDir();
    build('antigravity', 'PreInvocation', { conversationId: 'c1', invocationNum: 0 }, st);
    expect(readdirSync(st)).toEqual([]);
  });

  test('inputs without a session id are dropped', () => {
    expect(build('claude-code', 'Stop', { cwd: 'C:/w' })).toBeNull();
    expect(build('claude-code', 'Stop', 'text')).toBeNull();
    expect(build('claude-code', 'Stop', null)).toBeNull();
    expect(build('claude-code', 'Stop', { session_id: '' })).toBeNull();
  });

  test('Antigravity Stop reason and unknown events', () => {
    expect(build('antigravity', 'Stop', { conversationId: 'c1', terminationReason: 'USER_CANCELED' })).toMatchObject({ terminationReason: 'USER_CANCELED' });
    expect(build('claude-code', 'PostToolUse', { session_id: 's1' })).toBeNull();
    expect(build('gemini', 'Stop', { session_id: 's1' })).toBeNull();
  });
});

describe('readStdin', () => {
  test('reads a large normal Stop payload with Korean and emoji', async () => {
    const s = new PassThrough();
    const body = JSON.stringify({ session_id: 's1', last_assistant_message: '응답😀'.repeat(20000) });
    expect(Buffer.byteLength(body)).toBeGreaterThan(120 * 1024);
    const p = readStdin(s);
    s.end(body);
    expect(await p).toEqual({ text: body });
  });

  test('more than 1 MiB is refused', async () => {
    const s = new PassThrough();
    const p = readStdin(s);
    s.write('x'.repeat(1024 * 1024 + 10));
    expect(await p).toEqual({ text: null, reason: 'too-large' });
  });

  test('an open stream times out after 500ms, keeping complete JSON', async () => {
    const s = new PassThrough();
    const t = Date.now();
    const p = readStdin(s);
    s.write('{"session_id":"s1"}');
    expect(await p).toEqual({ text: '{"session_id":"s1"}', reason: 'timeout' });
    expect(Date.now() - t).toBeLessThan(800);
    const s2 = new PassThrough();
    const p2 = readStdin(s2);
    s2.write('{"session_');
    expect(await p2).toEqual({ text: null, reason: 'timeout' });
  });
});

describe('enqueue', () => {
  test('one file per event, sorted by time then sequence', () => {
    const dir = tempDir();
    const a = build('claude-code', 'Stop', { session_id: 's1' });
    const pa = enqueue(dir, { ...a, seq: '00000000000000000001' });
    const pb = enqueue(dir, { ...a, eventId: '99999999-2222-4333-8444-555555555555', seq: '00000000000000000002' });
    const files = readdirSync(join(dir, 'queue'));
    expect(files).toHaveLength(2);
    for (const f of files) expect(f).toMatch(/^\d{13}-\d{20}-[0-9a-f-]{36}\.json$/);
    expect([...files].sort()).toEqual([pa, pb].map((p: string) => p.split(/[\\/]/).pop()));
    expect(JSON.parse(readFileSync(pa, 'utf8'))).toEqual({ ...a, seq: '00000000000000000001' });
    expect(files.some((f) => f.endsWith('.tmp'))).toBe(false);
  });
});

describe('as a hook process', () => {
  test('writes one queue file and prints {} quickly', async () => {
    const dir = appDirWithConfig();
    const r = await run(['--biny-ai', 'claude-code', 'Stop'], dir, '{"session_id":"s1","cwd":"/tmp"}');
    expect(r).toMatchObject({ stdout: '{}', code: 0 });
    expect(r.ms).toBeLessThan(1000);
    expect(readdirSync(join(dir, 'queue'))).toHaveLength(1);
  });

  test('missing config still prints {} and logs', async () => {
    const dir = appDirWithConfig(null);
    const r = await run(['--biny-ai', 'claude-code', 'Stop'], dir, '{"session_id":"s1"}');
    expect(r).toMatchObject({ stdout: '{}', code: 0 });
    expect(existsSync(join(dir, 'queue')) ? readdirSync(join(dir, 'queue')) : []).toHaveLength(0);
    expect(readFileSync(join(dir, 'agent.log'), 'utf8')).toMatch(/config/);
  });

  test('open stdin still ends within a second', async () => {
    const dir = appDirWithConfig();
    const r = await run(['--biny-ai', 'claude-code', 'Stop'], dir, null);
    expect(r).toMatchObject({ stdout: '{}', code: 0 });
    expect(r.ms).toBeLessThan(1000);
  });

  test('too large input is logged by size only', async () => {
    const dir = appDirWithConfig();
    const secret = 'SECRET-PROMPT-TEXT';
    const big = JSON.stringify({ session_id: 's1', prompt: secret + 'x'.repeat(1.2 * 1024 * 1024) });
    const r = await run(['--biny-ai', 'claude-code', 'Stop'], dir, big);
    expect(r).toMatchObject({ stdout: '{}', code: 0 });
    expect(existsSync(join(dir, 'queue')) ? readdirSync(join(dir, 'queue')) : []).toHaveLength(0);
    const log = readFileSync(join(dir, 'agent.log'), 'utf8');
    expect(log).toMatch(/too-large/);
    expect(log).not.toContain(secret);
  });

  test('Antigravity mark is made only after the queue file is written', async () => {
    const dir = appDirWithConfig();
    // queue 경로를 파일로 막아 enqueue를 실패시킨다
    const bad = appDirWithConfig();
    writeFileSync(join(bad, 'queue'), 'not a directory');
    const r = await run(['--biny-ai', 'antigravity', 'PreInvocation'], bad, '{"conversationId":"c1","invocationNum":0}');
    expect(r).toMatchObject({ stdout: '{}', code: 0 });
    expect(existsSync(join(bad, 'state')) ? readdirSync(join(bad, 'state')) : []).toHaveLength(0);
    const ok = await run(['--biny-ai', 'antigravity', 'PreInvocation'], dir, '{"conversationId":"c1","invocationNum":0}');
    expect(ok.stdout).toBe('{}');
    expect(readdirSync(join(dir, 'state'))).toHaveLength(1);
  });

  test('20 concurrent hooks lose nothing', async () => {
    const dir = appDirWithConfig();
    await Promise.all(Array.from({ length: 20 }, (_, i) => run(['--biny-ai', 'codex', 'Stop'], dir, JSON.stringify({ session_id: `s${i}` }))));
    expect(readdirSync(join(dir, 'queue')).filter((f) => f.endsWith('.json'))).toHaveLength(20);
  });
});
