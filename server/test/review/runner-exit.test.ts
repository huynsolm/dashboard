import { test, expect, vi, afterEach } from 'vitest';
import { existsSync, mkdirSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agents, git, installHook, lib, tempDir, waitFor, isAlive } from './helpers';
import {
  runner, makeDeps, REQ, RUN_IDS, remoteHead, runRecord, pending, recordGitCalls, assertNothingPublished,
} from './runner-helpers';

vi.setConfig({ testTimeout: 120_000 });
const RUN_ID = RUN_IDS[0];
afterEach(() => { git.setGitObserver(null); git.setGitResultOverride(null); });

test.each([
  [{ aiExit: 1, publishExit: 2, interrupted: false, cleanupFailed: false }, { code: 2, original: 2 }],
  [{ aiExit: 1, publishExit: 3, interrupted: false, cleanupFailed: false }, { code: 3, original: 3 }],
  [{ aiExit: 1, publishExit: 4, interrupted: false, cleanupFailed: false }, { code: 4, original: 4 }],
  [{ aiExit: 0, publishExit: 0, interrupted: false, cleanupFailed: true }, { code: 6, original: 0 }],
  [{ aiExit: null, publishExit: null, interrupted: true, cleanupFailed: true }, { code: 6, original: 130 }],
  [{ aiExit: null, publishExit: null, interrupted: true, cleanupFailed: false }, { code: 130, original: 130 }],
  [{ aiExit: 1, publishExit: 0, interrupted: false, cleanupFailed: false }, { code: 1, original: 1 }],
  [{ aiExit: 0, publishExit: 0, interrupted: false, cleanupFailed: false }, { code: 0, original: 0 }],
  [{ aiExit: 1, publishExit: 5, interrupted: false, cleanupFailed: false }, { code: 5, original: 5 }],
  [{ aiExit: 0, publishExit: 2, interrupted: true, cleanupFailed: false }, { code: 130, original: 130 }],
])('decideExit %j', (input, expected) => expect(runner.decideExit(input)).toEqual(expected));

test('SIGINT during agents: tree killed, copies removed, exit 130, not_published, second SIGINT ignored', async () => {
  const READY = join(tempDir(), 'ready');
  const d = makeDeps({ fake: { codex: 'hang', gemini: 'hang' }, env: { FAKE_READY: READY } }); const head = remoteHead(d);
  recordGitCalls();
  const p = runner.main([REQ], d); await waitFor(READY); d.fireSignal(); d.fireSignal();
  expect(await p).toBe(130); assertNothingPublished(d, head);
  expect(d.lines.filter((l) => l.includes('정리 중입니다')).length).toBe(1);
  expect(readdirSync(d.tempRoot).filter(lib.isUuid)).toEqual([]);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'not_published' }, exit: { code: 130, original: 130 } });
  expect(pending(d)).toBeNull();
});
test('SIGINT during push: the push finishes and the run reports published with 130', async () => {
  const STARTED = join(tempDir(), 'started');
  const d = makeDeps(); const head = remoteHead(d);
  installHook(d.r.results, 'pre-receive', `cat >/dev/null; touch "${STARTED}"; sleep 2; exit 0`);
  const p = runner.main([REQ], d);
  await waitFor(STARTED); d.fireSignal();
  expect(await p).toBe(130);
  expect(runRecord(d).publish.state).toBe('published'); expect(remoteHead(d)).not.toBe(head);
  expect(pending(d)).toBeNull();
});
test('SIGINT during git clone stops the clone and starts no later step', async () => {
  const d = makeDeps(); const head = remoteHead(d);
  const pushes: string[][] = [];
  let fired = false;
  git.setGitObserver((args: string[], cwd: string) => {
    if (args.includes('push')) pushes.push(args);
    if (!fired && args.includes('fetch') && cwd && cwd.startsWith(join(d.tempRoot, RUN_ID))) { fired = true; d.fireSignal(); }
  });
  expect(await runner.main([REQ], d)).toBe(130);
  expect(fired).toBe(true);
  expect(d.spawned('codex') + d.spawned('gemini')).toBe(0); expect(pushes).toEqual([]);
  expect(remoteHead(d)).toBe(head);
  expect(readdirSync(d.tempRoot).filter(lib.isUuid)).toEqual([]);
});
test('cleanup failure after a successful publish: exit 6, original 1, publish still reported', async () => {
  const d = makeDeps({ fake: { gemini: 'hang' }, config: { workBranch: 'W', forbiddenTerms: ['고객A'], timeoutMinutes: 0.02 } });
  const geminiKillSpy = vi.fn(async () => false);
  const realRunAgent = d.runAgent;
  const pids: number[] = [];
  d.runAgent = (kind: 'codex' | 'gemini', p: any) => {
    const h = realRunAgent(kind, p);
    if (kind !== 'gemini') return h;
    pids.push(h.pid);
    return { ...h, promise: h.promise.then((raw: any) => ({ ...raw, killConfirmed: false })), kill: geminiKillSpy };
  };
  try {
    const code = await runner.main([REQ], d);
    expect(geminiKillSpy).toHaveBeenCalled();
    expect(code).toBe(6);
    const out = d.lines.join('\n');
    expect(out).toContain('검수 결과 게시 완료'); expect(out).toContain('다시 게시할 필요는 없습니다'); expect(out).toMatch(/정리 실패로 임시 사본 \d+개가 남았습니다/);
    expect(runRecord(d).exit).toEqual({ code: 6, original: 1 }); expect(runRecord(d).publish.state).toBe('published');
    expect(existsSync(join(d.tempRoot, RUN_ID))).toBe(true);
  } finally { for (const pid of pids) if (isAlive(pid)) await agents.killTree(pid); }
});
test('old folders are cleaned only when eligible, by kind', async () => {
  const LIVE = 424242;
  const d = makeDeps({ stopAfter: 'judge', isPidAlive: (pid: number) => pid === LIVE });
  const old = new Date(Date.now() - 31 * 24 * 3600e3);
  const young = new Date(Date.now() - 29 * 24 * 3600e3);
  const U = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
  const lockDir = (name: string, pid: number, startedAt: Date) => {
    mkdirSync(join(d.tempRoot, name));
    writeFileSync(join(d.tempRoot, name, 'run.lock'), JSON.stringify({ runId: name, pid, startedAt: startedAt.toISOString() }));
  };
  lockDir(U(1), 999999, old);                     // 멈춘 실행: 지움
  lockDir(U(2), LIVE, old);                       // PID가 살아 있음: 둠
  lockDir(U(3), 999999, new Date());              // 새 실행: 둠
  const outside = tempDir(); writeFileSync(join(outside, 'keep.txt'), 'x');
  symlinkSync(outside, join(d.tempRoot, U(4)), process.platform === 'win32' ? 'junction' : 'dir');   // 링크: 둠
  mkdirSync(join(d.tempRoot, `${U(5)}-preview`)); utimesSync(join(d.tempRoot, `${U(5)}-preview`), old, old);   // 오래된 미리보기: 지움
  mkdirSync(join(d.tempRoot, 'notes'));                                                                           // 다른 이름: 둠
  const pend = join(d.dataRoot, 'review-pending'); const runs = join(d.dataRoot, 'review-runs');
  mkdirSync(join(pend, U(6)), { recursive: true }); utimesSync(join(pend, U(6)), old, old);        // 31일: 지움
  mkdirSync(join(pend, U(7)), { recursive: true }); utimesSync(join(pend, U(7)), young, young);    // 29일: 둠
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, `${U(8)}.json`), '{}'); utimesSync(join(runs, `${U(8)}.json`), old, old);   // 31일: 지움
  writeFileSync(join(runs, 'other.json'), '{}'); utimesSync(join(runs, 'other.json'), old, old);       // UUID 아님: 둠
  expect(await runner.main([REQ], d)).toBe(0);
  const left = readdirSync(d.tempRoot).sort();
  expect(left).toEqual([U(2), U(3), U(4), 'notes'].sort());
  expect(existsSync(join(outside, 'keep.txt'))).toBe(true);
  expect(readdirSync(pend)).toEqual([U(7)]);
  expect(readdirSync(runs).sort()).toEqual(['other.json']);
});
test('-Check does not clean old folders', async () => {
  const d = makeDeps();
  const name = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
  mkdirSync(join(d.tempRoot, name));
  writeFileSync(join(d.tempRoot, name, 'run.lock'), JSON.stringify({ runId: name, pid: 999999, startedAt: new Date(0).toISOString() }));
  await runner.main(['-Check'], d);
  expect(existsSync(join(d.tempRoot, name))).toBe(true);
});
