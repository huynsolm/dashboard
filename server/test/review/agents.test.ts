import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { agents, lib, tempDir, ROOT, writeCmdFixture, installRunnableCli, runnable, isAlive, waitFor } from './helpers';

vi.setConfig({ testTimeout: 60_000 });

const A = ['그대로', '고친 뒤', '다시'];
const realRunCli = agents.runCli;
let READY = ''; let PIDFILE = ''; let started: number[] = [];
const bins: Record<string, string> = {};
const runnableFor = (kind: 'codex' | 'gemini') => {
  if (!bins[kind]) bins[kind] = installRunnableCli(join(tempDir(), 'bin'), kind);
  return runnable(bins[kind]);
};
const readPid = () => Number(readFileSync(PIDFILE, 'utf8'));

beforeEach(() => { const d = tempDir(); READY = join(d, 'ready'); PIDFILE = join(d, 'pid'); started = []; });
afterEach(async () => {
  for (const pid of started) if (isAlive(pid)) await agents.killTree(pid);
  if (existsSync(PIDFILE)) { const p = readPid(); if (isAlive(p)) await agents.killTree(p); }
});

function fakeParams(kind: 'codex' | 'gemini', mode: string, o: { timeoutMs?: number, signal?: AbortSignal, env?: Record<string, string> } = {}) {
  const dir = tempDir();
  const outFile = join(dir, 'out.md');
  return {
    cli: runnableFor(kind), args: agents.buildArgs(kind, { copyDir: dir, outFile, ignoreUserConfig: false }), cwd: dir,
    env: { ...process.env, FAKE_MODE: mode, FAKE_READY: READY, FAKE_PIDFILE: PIDFILE, ...(o.env ?? {}) },
    prompt: 'p', timeoutMs: o.timeoutMs ?? 20_000, outFile: kind === 'codex' ? outFile : undefined, signal: o.signal ?? new AbortController().signal,
  };
}
function startFake(kind: 'codex' | 'gemini', mode: string, o: { timeoutMs?: number, signal?: AbortSignal, prompt?: string } = {}) {
  const p = { ...fakeParams(kind, mode, o), prompt: o.prompt ?? 'p' };
  const h = agents.runAgent(kind, p);
  if (h.pid) started.push(h.pid);
  return { ...h, params: p };
}
const runFake = (kind: 'codex' | 'gemini', mode: string, prompt: string, o: { timeoutMs?: number } = {}) => startFake(kind, mode, { ...o, prompt }).promise;
async function judgeFake(kind: 'codex' | 'gemini', mode: string) {
  const h = startFake(kind, mode);
  const raw = await h.promise;
  const out = h.params.outFile && existsSync(h.params.outFile) ? readFileSync(h.params.outFile, 'utf8') : null;
  return agents.judgeRun(kind, raw, out, A);
}
const allReviewSources = () => readdirSync(join(ROOT, 'scripts/review')).map((f) => readFileSync(join(ROOT, 'scripts/review', f), 'utf8')).join('\n');

test('resolveCli finds npm wrapper entry relative to the .cmd folder, with spaces and Hangul', () => {
  const bin = join(tempDir(), '전역 bin'); writeCmdFixture(bin, 'codex');
  const r = agents.resolveCli('codex', { Path: bin, PathExt: '.COM;.EXE;.CMD' }, 'win32');
  expect(r).toMatchObject({ ok: true, command: process.execPath });
  expect(r.prefixArgs[0]).toBe(join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
});
test('resolveCli falls back to the js path written inside the .cmd', () => {
  const bin = join(tempDir(), 'b'); const entry = writeCmdFixture(bin, 'gemini');
  writeFileSync(join(bin, 'node_modules/@google/gemini-cli/package.json'), '{"name":"@google/gemini-cli"}');
  const r = agents.resolveCli('gemini', { PATH: bin }, 'win32');
  expect(r).toMatchObject({ ok: true, command: process.execPath, prefixArgs: [entry] });
});
test('resolveCli returns a native .exe as is', () => {
  const bin = tempDir(); writeFileSync(join(bin, 'codex.exe'), '');
  expect(agents.resolveCli('codex', { PATH: bin }, 'win32')).toEqual({ ok: true, command: join(bin, 'codex.exe'), prefixArgs: [] });
});
test('resolveCli reports no_entry for a .cmd without a resolvable entry', () => {
  const bin = tempDir(); writeFileSync(join(bin, 'codex.cmd'), '@echo off\r\n');
  expect(agents.resolveCli('codex', { PATH: bin, npm_config_prefix: '' }, 'win32', { npmRoot: () => null })).toMatchObject({ ok: false, state: 'cli_unsupported', reason: 'no_entry' });
});
test('resolveCli rejects an unknown kind', () => {
  expect(agents.resolveCli('claude', { PATH: tempDir() }, 'win32')).toMatchObject({ ok: false, reason: 'unknown_kind' });
});
test('probeCli reports a missing Codex platform package from --version', async () => {
  const cli = runnableFor('codex');
  expect(await agents.probeCli('codex', cli, realRunCli, { ...process.env, FAKE_NO_PLATFORM: '1' })).toMatchObject({ ok: false, state: 'cli_missing', reason: 'no_platform_package' });
  expect(await agents.probeCli('codex', cli, realRunCli, process.env)).toEqual({ ok: true, version: 'fake-codex 0.0.0' });
});
test('resolveCli reports cli_missing when not on PATH', () => {
  expect(agents.resolveCli('gemini', { PATH: tempDir() }, 'win32')).toMatchObject({ ok: false, state: 'cli_missing', reason: 'not_on_path' });
});
test('buildArgs matches design and no source mentions the bypass flag', () => {
  const a = agents.buildArgs('codex', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false });
  expect(a).toEqual(['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', 'D', '--skip-git-repo-check', '--ephemeral', '--output-last-message', 'O', '-']);
  expect(agents.buildArgs('codex', { copyDir: 'D', outFile: 'O', ignoreUserConfig: true }).slice(-2)).toEqual(['--ignore-user-config', '-']);
  expect(agents.buildArgs('gemini', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false }))
    .toEqual(['--approval-mode', 'plan', '--output-format', 'json', '-p', 'Follow the instructions given on standard input.']);
  expect(allReviewSources()).not.toMatch(/dangerously-bypass/);
});
test('helpSupports reads codex global and exec help separately', () => {
  const global = '--ask-for-approval <never|on-request>'; const exec = '--sandbox <read-only> --cd --output-last-message --skip-git-repo-check --ephemeral';
  expect(agents.helpSupports('codex', { global, exec }, false)).toEqual({ ok: true, missing: [] });
  expect(agents.helpSupports('codex', { global: exec, exec: global }, false).ok).toBe(false);
  expect(agents.helpSupports('codex', { global, exec }, true)).toEqual({ ok: false, missing: ['--ignore-user-config'] });
  expect(agents.helpSupports('gemini', { global: '--output-format json' }, false)).toEqual({ ok: false, missing: ['--approval-mode'] });
  expect(agents.helpSupports('codex', { global: '--ask-for-approval <on-request>', exec }, false).missing).toEqual(['--ask-for-approval never']);
});
test('childEnv strips api keys and GIT_* case-insensitively without mutating input', () => {
  const base = { PATH: 'p', OPENAI_API_KEY: 'x', gemini_api_key: 'x', Git_Dir: 'x', GOOGLE_CLOUD_PROJECT: 'x' };
  expect(agents.childEnv(base)).toEqual({ PATH: 'p' }); expect(base.OPENAI_API_KEY).toBe('x');
});

const OK = { code: 0, stdout: 'Logged in using ChatGPT\n', stderr: '' };
type Files = { codexToml?: string, codexHomeToml?: string, ignoreUserConfig?: boolean, settings?: object, settingsRaw?: string, homeDotenv?: string, cwdDotenv?: string };
test.each([
  ['codex', OK, {}, { ok: true }],
  ['codex', { ...OK, code: 1 }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', { code: 0, stdout: 'Not logged in. Run codex login to use ChatGPT\n', stderr: '' }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', { code: 0, stdout: 'Logged in using an API key\n', stderr: '' }, {}, { ok: false, reason: 'unsupported_method' }],
  ['codex', { code: 0, stdout: '', stderr: '' }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', OK, { codexToml: 'model_provider = "azure"\n' }, { ok: false, reason: 'other_provider' }],
  ['codex', OK, { codexToml: '# model_provider = "azure"\nmodel = "x"\n' }, { ok: true }],
  ['codex', OK, { codexToml: '[profiles.x]\nmodel_provider = "azure"\n' }, { ok: true }],
  ['codex', OK, { codexHomeToml: 'model_provider = "azure"\n' }, { ok: false, reason: 'other_provider' }],  // CODEX_HOME 폴더
  ['codex', OK, { codexToml: 'model_provider = "azure"\n', ignoreUserConfig: true }, { ok: true }],
  ['gemini', null, { settings: { security: { auth: { selectedType: 'oauth-personal' } } } }, { ok: true }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' } }, { ok: true }],
  ['gemini', null, { settings: { selectedAuthType: 'gemini-api-key' } }, { ok: false, reason: 'unsupported_method' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal', security: { auth: { selectedType: 'vertex-ai' } } } }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settingsRaw: '{bad' }, { ok: false, reason: 'config_unparsable' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, homeDotenv: 'GEMINI_API_KEY=abc\n' }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, cwdDotenv: 'GOOGLE_API_KEY=abc\n' }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, homeDotenv: '# GEMINI_API_KEY=abc\nGEMINI_API_KEY=\n' }, { ok: true }],
  ['gemini', null, {}, { ok: false, reason: 'status_unreadable' }],
])('checkAuth %s %j %j', (kind, loginStatus, files: Files, expected) => {
  const home = tempDir(); const cwd = join(tempDir(), 'a', 'gemini'); mkdirSync(cwd, { recursive: true });
  const env: Record<string, string> = {};
  if (files.codexToml) { mkdirSync(join(home, '.codex')); writeFileSync(join(home, '.codex/config.toml'), files.codexToml); }
  if (files.codexHomeToml) { const ch = tempDir(); writeFileSync(join(ch, 'config.toml'), files.codexHomeToml); env.CODEX_HOME = ch; }
  if (files.settings || files.settingsRaw) { mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini/settings.json'), files.settingsRaw ?? JSON.stringify(files.settings)); }
  if (files.homeDotenv) writeFileSync(join(home, '.env'), files.homeDotenv);
  if (files.cwdDotenv) writeFileSync(join(cwd, '..', '.env'), files.cwdDotenv);
  expect(agents.checkAuth(kind, { env, homedir: home, cwd, ignoreUserConfig: !!files.ignoreUserConfig, loginStatus: loginStatus ?? undefined })).toEqual(expected);
});
test('gemini: a key left in the child env is a conflict', () => {
  const home = tempDir(); mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini/settings.json'), '{"selectedAuthType":"oauth-personal"}');
  expect(agents.checkAuth('gemini', { env: { gemini_api_key: 'x' }, homedir: home, cwd: tempDir(), ignoreUserConfig: false })).toEqual({ ok: false, reason: 'conflict' });
});
test('codex config.toml missing is fine (ENOENT)', () => {
  expect(agents.checkAuth('codex', { env: {}, homedir: tempDir(), cwd: tempDir(), ignoreUserConfig: false, loginStatus: OK })).toEqual({ ok: true });
});
test('stdin receives exact UTF-8 bytes of the Korean prompt', async () => {
  const prompt = '이 폴더는 저장소입니다.\n- 읽기만 하세요. 판정은 형식대로.\n'.repeat(50);
  const raw = await runFake('gemini', 'echo-stdin-hash', prompt);
  expect(JSON.parse(raw.stdout).response).toContain(lib.sha256(Buffer.from(prompt, 'utf8')));
});
test('wait-stdin finishes because stdin is closed', async () => { expect((await runFake('codex', 'wait-stdin', 'p')).code).toBe(0); });
test('timed-out run reports killConfirmed', async () => {
  const raw = await runFake('codex', 'hang', 'p', { timeoutMs: 1500 }); expect(raw.killConfirmed).toBe(true);
  const ok = await runFake('codex', 'ok', 'p'); expect(ok.killConfirmed).toBeNull();
});
test('timeout kills the whole tree once the child is ready', async () => {
  const h = startFake('codex', 'child-hang', { timeoutMs: 60_000 }); await waitFor(READY);
  const killed = await h.kill();
  expect(killed).toBe(true); expect(isAlive(readPid())).toBe(false);
  expect((await h.promise).killConfirmed).toBe(true);
});
test('timeout fires and marks timedOut', async () => {
  const raw = await runFake('codex', 'hang', 'p', { timeoutMs: 1500 }); expect(raw.timedOut).toBe(true);
});
test('probe: wrapper exiting first does not hang the runner', async () => {
  let orphan = 0;
  try {
    const raw = await runFake('codex', 'parent-exit', 'p', { timeoutMs: 30_000 });
    expect(raw.code).toBe(0); expect(raw.timedOut).toBe(false);
    orphan = readPid();
    console.info(`[probe] orphan after wrapper exit: ${isAlive(orphan) ? 'alive' : 'gone'} (${process.platform})`);
  } finally { if (orphan && isAlive(orphan)) await agents.killTree(orphan); }
});
test('abort signal kills the tree and marks aborted', async () => {
  const ac = new AbortController();
  const h = startFake('codex', 'hang', { signal: ac.signal }); await waitFor(READY);
  ac.abort();
  const raw = await h.promise;
  expect(raw).toMatchObject({ aborted: true, timedOut: false, killConfirmed: true }); expect(isAlive(h.pid)).toBe(false);
  expect(await h.kill()).toBe(true);
});
test('codex output file must be fresh', async () => {
  const out = join(tempDir(), 'out.md'); mkdirSync(out); writeFileSync(join(out, 'x'), 'x');   // a non-empty directory: rmSync without recursive fails on every OS
  expect(() => agents.runAgent('codex', { ...fakeParams('codex', 'ok'), outFile: out })).toThrow('stale_output');
});
test('codex stale output file is removed before the run', async () => {
  const p = fakeParams('codex', 'fail'); writeFileSync(p.outFile!, 'old answer');
  await agents.runAgent('codex', p).promise;
  expect(existsSync(p.outFile!)).toBe(false);
});
test.each([
  ['codex', 'ok', 'ok', null], ['codex', 'empty', 'invalid_output', 'empty'], ['codex', 'fail', 'failed', null],
  ['gemini', 'ok', 'ok', null], ['gemini', 'badjson', 'invalid_output', 'json_parse'], ['gemini', 'empty', 'invalid_output', 'empty'],
])('judgeRun %s %s', async (kind, mode, state, reason) => {
  const r = await judgeFake(kind as 'codex' | 'gemini', mode);
  expect(r).toMatchObject({ state, reason });
  if (state === 'ok') expect(r.answer).toContain('판정: 그대로');
});
test('gemini model name comes from stats.models', async () => {
  expect(await judgeFake('gemini', 'ok')).toMatchObject({ state: 'ok', model: 'fake-model' });
});
test('gemini stdout with leading notice is invalid_output with json_prefix', async () => {
  expect(await judgeFake('gemini', 'notice')).toMatchObject({ state: 'invalid_output', reason: 'json_prefix' });
});
test('timeout and auth/quota texts map to states', () => {
  const raw = { code: 1, timedOut: false, aborted: false, stdout: '', seconds: 1 };
  expect(agents.judgeRun('codex', { ...raw, code: null, timedOut: true, stderr: '' }, null, A).state).toBe('timeout');
  expect(agents.judgeRun('codex', { ...raw, stderr: 'Please login again' }, null, A).state).toBe('auth_expired');
  expect(agents.judgeRun('gemini', { ...raw, stderr: 'Quota exceeded (429)' }, null, A).state).toBe('quota');
  expect(agents.judgeRun('gemini', { ...raw, code: 0, stdout: '{"error":{"message":"x"}}', stderr: '' }, null, A)).toMatchObject({ state: 'failed', reason: 'cli_error' });
  expect(agents.judgeRun('codex', { ...raw, code: 0, stderr: '' }, '- 판정: 병합', A)).toMatchObject({ state: 'invalid_output', reason: 'not_allowed' });
});
test('killTree returns false instead of throwing for a dead pid', async () => { expect(await agents.killTree(999999)).toBe(false); });
