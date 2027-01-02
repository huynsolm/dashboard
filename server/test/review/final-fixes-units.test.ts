import { test, expect, vi } from 'vitest';
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { agents, lib, scan, git, tempDir, makeRepos, makeCtx, installRunnableCli, runnable, writeCmdFixture } from './helpers';

vi.setConfig({ testTimeout: 60_000 });
const O = { forbiddenTerms: ['__none__'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: '/nonexistent' };
const kinds = (t: string) => scan.scanText(t, O).map((f: { kind: string }) => f.kind);
const X = 'Zk9'.repeat(8);

test.each([
  ['auth_header', `"Authorization": "Basic ${X}"`],
  ['auth_header', `{'authorization':'Token ${X}'}`],
  ['telegram', `https://api.telegram.org/bot123456789:${'a'.repeat(35)}/sendMessage`],
  ['jwt', `eyJ${'a'.repeat(7)}.${'b'.repeat(10)}.${'c'.repeat(10)}`],
  ['share_link', 'https://myteam.notion.site'],
  ['share_link', 'https://docs.google.com?usp=sharing'],
  ['share_link', '링크: drive.google.com#x'],
])('final: blocks %s: %s', (kind, text) => expect(kinds(text)).toContain(kind));
test('final: JWT with a first segment under 10 chars still passes', () => {
  expect(kinds(`eyJ${'a'.repeat(6)}.${'b'.repeat(10)}.${'c'.repeat(10)}`)).toEqual([]);
});

test.each(['forbiddenHosts', 'forbiddenLinkHosts', 'allowedValues', 'publicHosts'])('validateConfig rejects a blank item in %s', (k) => {
  expect(lib.validateConfig({ forbiddenTerms: ['고객A'], [k]: ['  '] })).toEqual({ ok: false, reason: `${k}_blank_item` });
});

const GOOD = {
  runId: '0b7c9f1e-2a3d-4c5b-9e8f-112233445566', commit: 'a'.repeat(40), requestPath: 'docs/review-request-x.md', requestSha256: 'b'.repeat(64),
  finishedAt: '2027-01-01T03:15:02.000Z', agents: { codex: { state: 'ok' }, gemini: { state: 'failed' } }, files: ['codex.md', 'run.json'],
};
const rec = (runJson: object) => JSON.stringify({ runJson, allSha256: { 'codex.md': 'c'.repeat(64), 'run.json': 'd'.repeat(64) }, exit: { code: 1, original: 1 }, publish: { state: 'cancelled' } });
test('parseRunRecord accepts a well-formed record', () => expect(lib.parseRunRecord(rec(GOOD))).not.toBeNull());
test.each([
  ['finishedAt missing', { finishedAt: undefined }], ['finishedAt invalid', { finishedAt: 'x' }],
  ['short commit', { commit: 'abc' }], ['bad request path', { requestPath: '../x.md' }], ['bad sha', { requestSha256: 'zz' }],
  ['unknown state', { agents: { codex: { state: 'great' }, gemini: { state: 'ok' } } }],
  ['files disagree with states', { files: ['codex.md', 'gemini.md', 'run.json'] }],
])('parseRunRecord rejects %s', (_n, patch) => expect(lib.parseRunRecord(rec({ ...GOOD, ...patch }))).toBeNull());

test('displayRemote never shows a non-GitHub host', () => {
  expect(lib.displayRemote('https://git.internal.example:8443/team/repo.git')).toBe('<원격 저장소>');
  expect(lib.displayRemote('ssh://git@10.1.2.3:2222/team/repo.git')).toBe('<원격 저장소>');
  expect(lib.displayRemote('https://github.com/o/r.git')).toBe('o/r');
});

const OK = { code: 0, stdout: 'Logged in using ChatGPT\n', stderr: '' };
test.each([
  ['profile = "test"\n\n[profiles.test]\nmodel_provider = "other"\n', { ok: false, reason: 'other_provider' }],
  ["profile = 'test'\n[profiles.other]\nmodel_provider = \"other\"\n[profiles.test]\nmodel = \"m\"\n", { ok: true }],
  ['profile = "test"\n[profiles."test"]\nmodel_provider = "openai"\n', { ok: true }],
  ['profile = [1\n', { ok: false, reason: 'config_unparsable' }],
])('checkAuth follows the active Codex profile: %j', (toml, expected) => {
  const home = tempDir(); mkdirSync(join(home, '.codex')); writeFileSync(join(home, '.codex/config.toml'), toml);
  expect(agents.checkAuth('codex', { env: {}, homedir: home, cwd: home, ignoreUserConfig: false, loginStatus: OK })).toEqual(expected);
});

test('runAgent reports an unconfirmed kill when the tree kill fails', async () => {
  const dir = tempDir();
  const cli = runnable(installRunnableCli(join(dir, 'bin'), 'gemini'));
  const h = agents.runAgent('gemini', {
    cli, args: [], cwd: dir, env: { ...process.env, FAKE_MODE: 'hang' }, prompt: 'p', timeoutMs: 300, signal: new AbortController().signal,
    killTree: async (pid: number) => { try { process.kill(-pid, 'SIGKILL'); } catch { process.kill(pid, 'SIGKILL'); } return false; },
  });
  const raw = await h.promise;
  expect(raw.timedOut).toBe(true);
  expect(raw.killConfirmed).toBe(false);
});

test('runCli stops on abort and returns within a bounded time', async () => {
  const dir = tempDir();
  const cli = runnable(installRunnableCli(join(dir, 'bin'), 'gemini'));
  const ac = new AbortController();
  const t0 = Date.now();
  const p = agents.runCli(cli, ['-p', 'x'], { ...process.env, FAKE_MODE: 'hang' }, 60_000, ac.signal);
  setTimeout(() => ac.abort(), 200);
  const r = await p;
  expect(r.code).not.toBe(0);
  expect(Date.now() - t0).toBeLessThan(15_000);
});

test('resolveCli reads a .cmd whose %~dp0 has no backslash after it', () => {
  const bin = join(tempDir(), 'bin');
  writeCmdFixture(bin, 'codex');
  const cmd = join(bin, 'codex.cmd');
  writeFileSync(cmd, readFileSync(cmd, 'utf8').replace(/"%~?dp0%?\\/gi, '"%~dp0'));
  // package.json bin 경로를 지워 .cmd 안의 경로를 쓰게 한다
  const pj = join(bin, 'node_modules', '@openai', 'codex', 'package.json');
  try { writeFileSync(pj, '{}'); } catch { /* 고정물 구조가 다르면 아래 단언이 알려 준다 */ }
  const r = agents.resolveCli('codex', { Path: bin, PathExt: '.CMD' }, 'win32', { npmRoot: () => null });
  expect(r.ok).toBe(true);
});

test('probeCli keeps only a plain version line', async () => {
  const fake = async () => ({ code: 0, stdout: 'codex-cli 1.2.3 C:\\Users\\홍 길동\\x\n', stderr: '' });
  const r = await agents.probeCli('gemini', { command: 'x', prefixArgs: [] }, fake, {});
  expect(r.ok).toBe(true);
  expect(r.version).not.toContain('Users');
});

test('the review copy keeps no trace of the source repository path', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const base = await git.resolveBaseCommit(ctx, r.work, r.branch);
  const req = await git.readRequest(ctx, r.work, base, 'docs/review-request-x.md');
  const dest = join(tempDir(), 'codex');
  await git.makeReviewCopy(ctx, r.work, r.branch, base, dest, 'docs/review-request-x.md', (req as { bytes: Buffer }).bytes);
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const hits = walk(join(dest, '.git')).filter((f) => !f.includes(`${join('.git', 'objects')}`) && readFileSync(f).includes(Buffer.from(r.work)));
  expect(hits).toEqual([]);
});
