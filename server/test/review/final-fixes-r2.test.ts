// 2차 검수(S-01..S-10) 반영 시험. 먼저 실패하는 것을 보고 고친다.
import { test, expect, vi, afterEach } from 'vitest';
import fs, { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { agents, lib, scan, git, tempDir, installRunnableCli, runnable } from './helpers';
import { runner, makeDeps, REQ, RUN_IDS, pending, remoteHead } from './runner-helpers';

vi.setConfig({ testTimeout: 90_000 });
afterEach(() => vi.restoreAllMocks());

const OK = { code: 0, stdout: 'Logged in using ChatGPT\n', stderr: '' };
const codexAuth = (toml: string) => {
  const home = tempDir(); mkdirSync(join(home, '.codex')); writeFileSync(join(home, '.codex/config.toml'), toml);
  return agents.checkAuth('codex', { env: {}, homedir: home, cwd: home, ignoreUserConfig: false, loginStatus: OK });
};

// S-01
test.each([
  ['dotted key at top', 'profile = "test"\nprofiles.test.model_provider = "azure"\n'],
  ['dotted key under [profiles]', 'profile = "test"\n[profiles]\ntest.model_provider = "azure"\n'],
  ['quoted key', '"model_provider" = "azure"\n'],
  ['inline table', 'profile = "test"\nprofiles = { test = { model_provider = "azure" } }\n'],
  ['profile name with a dot', 'profile = "a.b"\n[profiles."a.b"]\nmodel_provider = "azure"\n'],
  ['BOM before the key', '\uFEFFmodel_provider = "azure"\n'],
])('S-01: Codex config with another provider written as %s does not pass', (_n, toml) => {
  expect(codexAuth(toml).ok).toBe(false);
});
test.each([
  ['array of tables', '[[mcp_servers]]\nname = "x"\n'],
  ['multi-line array', 'trusted = [\n  "a",\n  ["b"],\n]\nmodel = "m"\n'],
  ['multi-line string mentioning the key', 'instructions = """\nmodel_provider = "azure"\n"""\n'],
  ['inactive profile with dotted key', 'profile = "main"\nprofiles.other.model_provider = "azure"\n'],
])('S-01: valid Codex config written as %s still passes', (_n, toml) => {
  expect(codexAuth(toml)).toEqual({ ok: true });
});

// S-03
test.each([
  ['경로 "C:\\Users\\홍 길동" 참고', '길동'],
  ["('C:\\Users\\Kim Min')", 'Min'],
  ['`C:\\Users\\Lee Ann` 참고', 'Ann'],
  ['[C:\\Users\\Park Jo] x', 'Jo'],
  ['{"p": "C:\\\\Users\\\\Choi Su"}', 'Su'],
])('S-03: a spaced user folder closed by a quote or bracket is replaced whole: %s', (input, rest) => {
  const out = scan.replaceUserFolders(input, 'C:\\Users\\runner');
  expect(out).toContain('<사용자폴더>');
  expect(out).not.toContain(rest);
});
test('S-03: text after a backtick-closed path is not swallowed', () => {
  expect(scan.replaceUserFolders('`C:\\Users\\Lee Ann` 참고 문장', 'C:\\Users\\runner')).toBe('`<사용자폴더>` 참고 문장');
});

// S-02
test('S-02: an unexpected error while publishing keeps the answers for -Publish', async () => {
  const d = makeDeps({ requirePublishUrl: 'not-the-url' });
  const before = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(3);
  expect(remoteHead(d)).toBe(before);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(d.lines.join('\n')).toContain(`-Publish ${RUN_IDS[0]}`);
});
test('S-02: when the answers cannot be kept, no -Publish command is suggested', async () => {
  const d = makeDeps({ requirePublishUrl: 'not-the-url' });
  const real = fs.renameSync;
  vi.spyOn(fs, 'renameSync').mockImplementation((a: fs.PathLike, b: fs.PathLike) => {
    if (String(b).includes('review-pending')) throw Object.assign(new Error('x'), { code: 'EIO' });
    return real(a, b);
  });
  expect(await runner.main([REQ], d)).toBe(3);
  const text = d.lines.join('\n');
  expect(text).not.toContain('-Publish');
  expect(text).toContain('보관하지 못했');
});

// S-04
test('S-04: -Check with a bad workBranch sends no trial request and no login check', async () => {
  const d = makeDeps({ config: { workBranch: 'a..b', forbiddenTerms: ['고객A'] } });
  expect(await runner.main(['-Check'], d)).toBe(5);
  expect(d.spawned('codex')).toBe(0); expect(d.spawned('gemini')).toBe(0);
  expect(d.spawned('codex', 'login-status')).toBe(0);
});
test('S-04: -Check with a broken config file runs no login check', async () => {
  const d = makeDeps({ config: { forbiddenTerms: [] } });
  expect(await runner.main(['-Check'], d)).toBe(5);
  expect(d.spawned('codex', 'login-status')).toBe(0);
});

// S-05
test('S-05: keepPending retries a locked rename and leaves no side folder', () => {
  const d = { dataRoot: tempDir() };
  const root = join(d.dataRoot, 'review-pending');
  mkdirSync(join(root, RUN_IDS[0]), { recursive: true }); writeFileSync(join(root, RUN_IDS[0], 'codex.md'), 'old');
  const real = fs.renameSync; let fails = 2;
  vi.spyOn(fs, 'renameSync').mockImplementation((a: fs.PathLike, b: fs.PathLike) => {
    if (fails > 0) { fails--; throw Object.assign(new Error('x'), { code: 'EPERM' }); }
    return real(a, b);
  });
  runner.keepPending(d, RUN_IDS[0], [{ name: 'codex.md', bytes: Buffer.from('new') }]);
  expect(readFileSync(join(root, RUN_IDS[0], 'codex.md'), 'utf8')).toBe('new');
  expect(readdirSync(root)).toEqual([RUN_IDS[0]]);
});
test('S-05: when the final rename keeps failing, the previous kept folder is restored', () => {
  const d = { dataRoot: tempDir() };
  const root = join(d.dataRoot, 'review-pending');
  mkdirSync(join(root, RUN_IDS[0]), { recursive: true }); writeFileSync(join(root, RUN_IDS[0], 'codex.md'), 'old');
  const real = fs.renameSync;
  vi.spyOn(fs, 'renameSync').mockImplementation((a: fs.PathLike, b: fs.PathLike) => {
    if (String(a).endsWith('.new')) throw Object.assign(new Error('x'), { code: 'EBUSY' });
    return real(a, b);
  });
  expect(() => runner.keepPending(d, RUN_IDS[0], [{ name: 'codex.md', bytes: Buffer.from('new') }])).toThrow();
  expect(readFileSync(join(root, RUN_IDS[0], 'codex.md'), 'utf8')).toBe('old');
});
test('S-05: old side folders in review-pending are cleaned after a day', () => {
  const day = 24 * 3600e3;
  expect(lib.cleanupEligible('pending', { name: `.${RUN_IDS[0]}.new`, isDir: true, isSymlink: false, mtimeMs: Date.now() - 2 * day }, Date.now(), null, () => false)).toBe(true);
  expect(lib.cleanupEligible('pending', { name: `.${RUN_IDS[0]}.old`, isDir: true, isSymlink: false, mtimeMs: Date.now() - 1000 }, Date.now(), null, () => false)).toBe(false);
});

// S-06
test('S-06: an unexpected error while preparing cleans the temp copy and exits 5', async () => {
  const d = makeDeps({ resolveCli: () => { throw new Error('boom'); } });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(readdirSync(d.tempRoot).filter((n) => existsSync(join(d.tempRoot, n, 'run.lock')))).toEqual([]);
  expect(d.lines.join('\n')).not.toContain('boom');
});
test('S-06: Ctrl+C while preparing plus a cleanup failure exits 6, not 130', async () => {
  const d = makeDeps({
    removeDir: (p: string) => { if (p.startsWith(d.tempRoot)) throw Object.assign(new Error('x'), { code: 'EBUSY' }); rmSync(p, { recursive: true, force: true }); },
  });
  const realResolve = d.resolveCli;
  (d as Record<string, unknown>).resolveCli = (k: 'codex' | 'gemini', e: Record<string, string>) => { d.fireSignal(); return realResolve(k, e); };
  expect(await runner.main([REQ], d)).toBe(6);
});

// S-07
test('S-07: a review copy error shows no raw message', async () => {
  vi.spyOn(git, 'makeReviewCopy').mockRejectedValue(new Error('EACCES: permission denied, open PRIVATE_LABEL'));
  const d = makeDeps();
  expect(await runner.main([REQ], d)).toBe(5);
  expect(d.lines.join('\n')).not.toContain('PRIVATE_LABEL');
});
test('S-07: probeCli keeps only the version number', async () => {
  const fake = async () => ({ code: 0, stdout: 'PRIVATE_LABEL 1.2.3\n', stderr: '' });
  expect((await agents.probeCli('gemini', { command: 'x', prefixArgs: [] }, fake, {})).version).toBe('1.2.3');
});

// S-08
test('S-08: Ctrl+C while Notepad is still starting ends the prompt', async () => {
  const ac = new AbortController();
  const spawn = () => { const c = new EventEmitter() as EventEmitter & { unref: () => void }; c.unref = () => {}; setTimeout(() => c.emit('spawn'), 200); return c; };
  const p = runner.defaultConfirm({ runId: RUN_IDS[0], folder: 'f', displayTarget: 't', previewPath: 'p', signal: ac.signal },
    { platform: 'win32', spawn, write: () => {}, interactive: true, input: new PassThrough() });
  setTimeout(() => ac.abort(), 20);
  const r = await Promise.race([p, new Promise((res) => setTimeout(() => res('hung'), 3000))]);
  expect(r).toBe('eof');
});
test('S-08: a Ctrl+C read by the prompt itself is passed on as an interrupt', async () => {
  let interrupted = 0;
  const fakeRl = new EventEmitter() as EventEmitter & { close: () => void };
  fakeRl.close = () => {};
  const p = runner.defaultConfirm({ runId: RUN_IDS[0], folder: 'f', displayTarget: 't', previewPath: 'p' },
    { platform: 'linux', write: () => {}, interactive: true, input: new PassThrough(), createInterface: () => fakeRl, emitInterrupt: () => { interrupted++; } });
  setTimeout(() => fakeRl.emit('SIGINT'), 20);
  expect(await p).toBe('eof');
  expect(interrupted).toBe(1);
});

// S-09
test('S-09: runCli with an already-aborted signal starts no process', async () => {
  const dir = tempDir();
  const log = join(dir, 'log'); writeFileSync(log, '');
  const cli = runnable(installRunnableCli(join(dir, 'bin'), 'gemini'));
  const ac = new AbortController(); ac.abort();
  const r = await agents.runCli(cli, ['--version'], { ...process.env, FAKE_LOG: log }, 10_000, ac.signal);
  expect(r.code).toBeNull();
  await new Promise((res) => setTimeout(res, 300));
  expect(readFileSync(log, 'utf8')).toBe('');
});

// Gemini: 작업 폴더·시스템 설정이 인증 방식을 바꾸면 통과시키지 않는다(Codex 2차 5절).
test.each([
  ['workspace', (home: string, cwd: string) => { mkdirSync(join(cwd, '.gemini'), { recursive: true }); writeFileSync(join(cwd, '.gemini/settings.json'), JSON.stringify({ security: { auth: { selectedType: 'gemini-api-key' } } })); return {}; }, 'unsupported_method'],
  ['system', (home: string) => { const p = join(home, 'system-settings.json'); writeFileSync(p, JSON.stringify({ selectedAuthType: 'vertex-ai' })); return { GEMINI_CLI_SYSTEM_SETTINGS_PATH: p }; }, 'unsupported_method'],
  ['broken system', (home: string) => { const p = join(home, 'system-settings.json'); writeFileSync(p, '{'); return { GEMINI_CLI_SYSTEM_SETTINGS_PATH: p }; }, 'config_unparsable'],
])('Gemini %s settings that change the login method do not pass', (_n, setup, reason) => {
  const home = tempDir(); const cwd = tempDir();
  mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini/settings.json'), JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } }));
  const env = setup(home, cwd);
  expect(agents.checkAuth('gemini', { env, homedir: home, cwd, ignoreUserConfig: false })).toEqual({ ok: false, reason });
});
test('Gemini user login still passes with no workspace or system settings', () => {
  const home = tempDir(); const cwd = tempDir();
  mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini/settings.json'), JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } }));
  expect(agents.checkAuth('gemini', { env: { GEMINI_CLI_SYSTEM_SETTINGS_PATH: join(home, 'none.json') }, homedir: home, cwd, ignoreUserConfig: false })).toEqual({ ok: true });
});
void utimesSync;
