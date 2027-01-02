import { test, expect, vi, afterEach } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { git, tempDir } from './helpers';
import { runner, makeDeps, reuseDeps, REQ, RUN_IDS, remoteHead, type TestDeps } from './runner-helpers';

vi.setConfig({ testTimeout: 120_000 });
afterEach(() => { git.setGitObserver(null); git.setGitResultOverride(null); });

const selfTestRoot = (d: TestDeps) => {
  const line = d.lines.find((l) => l.startsWith('자체 시험 폴더: '));
  // 화면에는 사용자 폴더를 가린 경로가 나온다. 폴더 이름만 꺼내 임시 루트에 붙인다.
  const shown = line!.slice('자체 시험 폴더: '.length);
  return join(d.tempRoot, shown.split(/[\\/]/).pop()!);
};

test('-Check reports each item and never touches the results branch', async () => {
  const d = makeDeps(); const head = remoteHead(d);
  expect(await runner.main(['-Check'], d)).toBe(0);
  expect(remoteHead(d)).toBe(head);
  const text = d.lines.join('\n');
  for (const item of ['git', 'node', '설정', '원격 읽기', 'push 사전 검사', 'codex', 'gemini', '인증', '시험 실행']) expect(text).toContain(item);
  expect(text).not.toMatch(/실패:/);
  expect(text).not.toContain(d.r.results);
  expect(d.spawned('codex')).toBe(1); expect(d.spawned('gemini')).toBe(1);
  expect(existsSync(join(d.tempRoot, RUN_IDS[0]))).toBe(false);
});
test('-Check passes when the results branch already exists', async () => {
  const d = makeDeps(); expect(await runner.main([REQ], d)).toBe(0); const head = remoteHead(d);
  expect(await runner.main(['-Check'], reuseDeps(d))).toBe(0); expect(remoteHead(d)).toBe(head);
});
test('-Check skips the trial run for a CLI whose auth fails and exits 5', async () => {
  const d = makeDeps({ geminiSettings: { selectedAuthType: 'gemini-api-key' } });
  expect(await runner.main(['-Check'], d)).toBe(5); expect(d.spawned('gemini')).toBe(0);
  expect(d.lines.join('\n')).toMatch(/실패: .*gemini.*unsupported_method/);
});
test('-Check reports an unreachable remote', async () => {
  const d = makeDeps({ publishUrl: join(tempDir(), 'missing.git') });
  expect(await runner.main(['-Check'], d)).toBe(5);
  expect(d.lines.join('\n')).toMatch(/실패: 원격 읽기/);
});
test('-SelfTest returns 0 and every git call stays inside its own temp root', async () => {
  const calls: { args: string[], cwd: string }[] = [];
  git.setGitObserver((args: string[], cwd: string) => { calls.push({ args, cwd }); });
  const d = makeDeps();
  const geminiBefore = statSync(join(d.homedir, '.gemini/settings.json')).mtimeMs;
  expect(await runner.main(['-SelfTest'], d)).toBe(0);
  const root = selfTestRoot(d);
  const inside = (p: string) => { const rel = relative(root, p); return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)); };
  expect(calls.length).toBeGreaterThan(10);
  for (const c of calls) { expect(inside(c.cwd)).toBe(true); for (const a of c.args) expect(a).not.toContain(d.r.root); }
  expect(existsSync(join(d.dataRoot, 'review-runs'))).toBe(false);
  expect(statSync(join(d.homedir, '.gemini/settings.json')).mtimeMs).toBe(geminiBefore);
  for (const n of ['정상', '금지 값', '거절', '입력 종료']) expect(d.lines).toContain(`통과: ${n}`);
  expect(existsSync(root)).toBe(false);
});
test('-SelfTest passes with an empty user home and no user git identity', async () => {
  const h = tempDir();
  const d = makeDeps({ homedir: h, env: { HOME: h, USERPROFILE: h, XDG_CONFIG_HOME: join(h, '.config') } });
  expect(await runner.main(['-SelfTest'], d)).toBe(0);
});
test('-SelfTest never reads the user config', async () => {
  const d = makeDeps({ config: 'not json' as unknown as Record<string, unknown> });
  expect(await runner.main(['-SelfTest'], d)).toBe(0);
});
test('-SelfTest fails with 1 when a case does not match', async () => {
  const BROKEN = [{ name: '금지 값', mode: 'leak', confirm: 'yes', expectExit: 0, expectPublished: true }];
  const d = makeDeps({ selfTestCases: BROKEN });
  expect(await runner.main(['-SelfTest'], d)).toBe(1);
  expect(d.lines.join('\n')).toMatch(/실패: 금지 값/);
});
test('SELFTEST_CASES are the four designed cases', () => {
  expect(runner.SELFTEST_CASES).toEqual([
    { name: '정상', mode: 'ok', confirm: 'yes', expectExit: 0, expectPublished: true },
    { name: '금지 값', mode: 'leak', confirm: 'yes', expectExit: 2, expectPublished: false },
    { name: '거절', mode: 'ok', confirm: 'no', expectExit: 4, expectPublished: false },
    { name: '입력 종료', mode: 'ok', confirm: 'eof', expectExit: 4, expectPublished: false },
  ]);
});
