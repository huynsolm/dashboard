import { test, expect, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { g } from './helpers';
import { runner, makeDeps, REQ, RUN_IDS } from './runner-helpers';

vi.setConfig({ testTimeout: 60_000 });

test('both agents run concurrently (barrier) and are judged ok', async () => {
  const d = makeDeps({ fake: { codex: 'barrier', gemini: 'barrier' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(0);
  expect(d.spawned('codex')).toBe(1); expect(d.spawned('gemini')).toBe(1);
});
test('one side fails: state recorded, exit 1', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.lines.join('\n')).toMatch(/gemini.*failed/);
});
test('-Only codex: gemini not_requested, never started, exit 0', async () => {
  const d = makeDeps({ stopAfter: 'judge' });
  expect(await runner.main([REQ, '-Only', 'codex'], d)).toBe(0); expect(d.spawned('gemini')).toBe(0);
  expect(d.spawned('gemini', 'help')).toBe(0);
  expect(d.lines.join('\n')).toMatch(/gemini: not_requested/);
});
test('old-format request is rejected before any agent runs, exit 5', async () => {
  const d = makeDeps({ request: '## 답변 형식\n\n- 해결 / 미해결\n' });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(d.lines.join('\n')).toContain('이 요청문에는 실행기용 판정 줄이 없습니다');
  expect(d.spawned('codex') + d.spawned('gemini')).toBe(0);
});
test('auth_unverified agent never starts and shows the reason code', async () => {
  const d = makeDeps({ geminiSettings: { selectedAuthType: 'gemini-api-key' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1);
  expect(d.spawned('gemini')).toBe(0); expect(d.lines.join('\n')).toMatch(/gemini.*auth_unverified.*unsupported_method/);
});
test('login status runs without API keys in its environment', async () => {
  const d = makeDeps({ env: { OPENAI_API_KEY: 'sk-test', Gemini_Api_Key: 'x' }, stopAfter: 'judge' });
  let loginEnv: Record<string, string> | null = null;
  const real = d.runCli;
  d.runCli = (cli: unknown, args: string[], env: Record<string, string>, t: number) => {
    if (args[0] === 'login') loginEnv = env;
    return real(cli, args, env, t);
  };
  expect(await runner.main([REQ], d)).toBe(0);
  expect(loginEnv).not.toBeNull();
  expect(Object.keys(loginEnv!).some((k) => ['OPENAI_API_KEY', 'GEMINI_API_KEY'].includes(k.toUpperCase()))).toBe(false);
});
test('missing Codex platform package → cli_missing, review never starts', async () => {
  const d = makeDeps({ env: { FAKE_NO_PLATFORM: '1' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.spawned('codex')).toBe(0);
  expect(d.lines.join('\n')).toContain('Codex 다시 설치');
  expect(d.lines.join('\n')).toMatch(/codex: cli_missing \(no_platform_package\)/);
});
test('codex login status failure blocks codex only', async () => {
  const d = makeDeps({ env: { FAKE_LOGIN: 'Not logged in', FAKE_LOGIN_CODE: '1' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.spawned('codex')).toBe(0); expect(d.spawned('gemini')).toBe(1);
  expect(d.spawned('codex', 'login-status')).toBe(1);
  expect(d.lines.join('\n')).toMatch(/codex: auth_unverified \(status_unreadable\)/);
});
test('a .env with an API key inside the review copy blocks gemini', async () => {
  const d = makeDeps({ originFiles: { '.env': 'GOOGLE_API_KEY=abc\n' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1);
  expect(d.spawned('gemini')).toBe(0); expect(d.spawned('codex')).toBe(1);
  expect(d.lines.join('\n')).toMatch(/gemini: auth_unverified \(conflict\)/);
});
test('missing help flag → cli_unsupported, agent never starts', async () => {
  const d = makeDeps({ env: { FAKE_HELP: '--output-format json' }, stopAfter: 'judge' });
  expect(await runner.main([REQ, '-Only', 'gemini'], d)).toBe(1); expect(d.spawned('gemini')).toBe(0);
  expect(d.lines.join('\n')).toMatch(/gemini: cli_unsupported/);
});
test.each([
  ['missing', { workBranch: 'W' }],
  ['blank item', { workBranch: 'W', forbiddenTerms: ['  '] }],
  ['no config file', null],
])('forbiddenTerms %s aborts with exit 5 and starts nothing', async (_n, config) => {
  const d = makeDeps({ config });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(readFileSync(d.fakeLog, 'utf8')).toBe('');
});
test('bad workBranch name aborts with exit 5', async () => {
  const d = makeDeps({ config: { workBranch: 'a..b', forbiddenTerms: ['고객A'] } });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(readFileSync(d.fakeLog, 'utf8')).toBe('');
});
test('bad arguments abort with exit 5', async () => {
  const d = makeDeps();
  expect(await runner.main(['docs/other.md'], d)).toBe(5);
  expect(await runner.main([REQ, '-Only', 'claude'], d)).toBe(5);
});
test('prompt is the fixed text with full commit and request path', () => {
  const p = runner.buildPrompt('a'.repeat(40), REQ);
  expect(p.split('\n')[0]).toBe(`이 폴더는 저장소 huynsolm/dashboard의 커밋 ${'a'.repeat(40)}입니다.`);
  expect(p).toContain(`${REQ}를 읽고`);
  expect(p).toContain('읽기만 하세요');
});
test('copies are removed and the user repo is unchanged after a run', async () => {
  const d = makeDeps({ stopAfter: 'judge' });
  const snap = () => ({
    status: g(['status', '--porcelain', '--ignored'], d.r.work),
    head: g(['rev-parse', 'HEAD'], d.r.work),
    branches: g(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/tags'], d.r.work),
    config: readFileSync(join(d.r.work, '.git', 'config'), 'utf8'),
    stash: g(['stash', 'list'], d.r.work),
  });
  const before = snap();
  expect(await runner.main([REQ], d)).toBe(0);
  expect(snap()).toEqual(before);
  expect(existsSync(join(d.tempRoot, RUN_IDS[0]))).toBe(false);
  expect(readdirSync(d.tempRoot)).toEqual([]);
});
