import { test, expect, vi, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, lib, sh, g, tempDir, makeRepos, makeCtx, installHook, shPath, waitFor, type Repos } from './helpers';

vi.setConfig({ testTimeout: 60_000 });

const RUN_ID = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
const OTHER_ID = '1c8d0a2f-3b4e-4d6c-8f90-223344556677';
const THIRD_ID = '2d9e1b30-4c5f-4e7d-9a01-334455667788';
const GHOST_ID = '3eaf2c41-5d60-4f8e-8b12-445566778899';
const BASE = '20270101-031502-11711ad-x';
const SCAN_OPTS = { forbiddenTerms: ['고객A'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: 'C:\\Users\\tester' };

type Obs = { args: string[]; cwd: string; mode: string };
let calls: Obs[] = [];
afterEach(() => { git.setGitObserver(null); git.setGitResultOverride(null); calls = []; });
const observe = (fn?: (c: Obs) => void | Promise<void>) => git.setGitObserver(async (args: string[], cwd: string, mode: string) => {
  const c = { args, cwd, mode }; calls.push(c); if (fn) await fn(c);
});
const sub = (c: Obs) => c.args.find((a) => !a.startsWith('-') && !a.includes('=')) ?? '';
const count = (name: string) => calls.filter((c) => sub(c) === name).length;

function filesFor(runId: string, rerunOf: string | null = null, codexText = '# codex\n- 판정: 그대로\n') {
  const codex = Buffer.from(codexText);
  const gemini = Buffer.from('# gemini\n- 판정: 고친 뒤\n');
  const runJson = Buffer.from(JSON.stringify({ runId, rerunOf, files: ['codex.md', 'gemini.md', 'run.json'] }, null, 2) + '\n');
  const files = [{ name: 'codex.md', bytes: codex }, { name: 'gemini.md', bytes: gemini }, { name: 'run.json', bytes: runJson }];
  const hashes: Record<string, string> = {};
  for (const f of files) hashes[f.name] = lib.sha256(f.bytes);
  return { files, hashes };
}
const HASHES = filesFor(RUN_ID).hashes;
function input(r: Repos, runId = RUN_ID, extra: Partial<ReturnType<typeof filesFor>> = {}) {
  const f = { ...filesFor(runId), ...extra };
  return { url: r.results, workDir: tempDir(), files: f.files, folderBase: BASE, commitMessageFor: (folder: string) => `review: ${folder}`,
    expectedSha256: f.hashes, scanOpts: SCAN_OPTS, runId };
}
const remoteHead = (r: Repos) => sh('git', ['--git-dir', r.results, 'rev-parse', '--verify', '-q', 'refs/heads/review-results'], r.root, undefined, true).trim() || null;
const lsTree = (r: Repos) => sh('git', ['--git-dir', r.results, 'ls-tree', '-r', 'review-results'], r.root).split('\n').filter(Boolean);
const remoteBlob = (r: Repos, path: string) => {
  const p = lsTree(r).map((l) => l.split('\t')[1]).find((x) => x.endsWith('/' + path))!;
  return Buffer.from(sh('git', ['--git-dir', r.results, 'show', `review-results:${p}`], r.root));
};
function runFoldersFor(r: Repos, runId: string) {
  return lsTree(r).map((l) => l.split('\t')[1]).filter((p) => p.endsWith('/run.json'))
    .filter((p) => JSON.parse(sh('git', ['--git-dir', r.results, 'show', `review-results:${p}`], r.root)).runId === runId);
}
// 다른 PC가 결과 브랜치에 먼저 올리는 상황을 흉내 낸다(준비용 git, observer를 거치지 않음).
function pushFromElsewhere(r: Repos, folder: string, files: Record<string, Buffer | string>) {
  const d = join(tempDir(), 'other');
  const has = remoteHead(r) !== null;
  if (has) g(['clone', '-q', '--branch', 'review-results', r.results, d], r.root);
  else { g(['init', '-q', d], r.root); g(['checkout', '-q', '--orphan', 'review-results'], d); }
  mkdirSync(join(d, 'reviews', folder), { recursive: true });
  for (const [n, b] of Object.entries(files)) writeFileSync(join(d, 'reviews', folder, n), b);
  g(['add', '.'], d); g(['commit', '-q', '-m', `other ${folder}`], d);
  g(['push', '-q', r.results, 'HEAD:refs/heads/review-results'], d);
}
const bytesOf = (runId: string) => Object.fromEntries(filesFor(runId).files.map((f) => [f.name, f.bytes]));

async function copyAndRead(r: Repos, path: string) {
  const ctx = makeCtx(r);
  const base = await git.resolveBaseCommit(ctx, r.work, r.branch);
  return { ctx, base, res: await git.readRequest(ctx, r.work, base, path) };
}

test('copy checks out the remote commit even when the local branch lags (design 5.3-2,3)', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const base = await git.resolveBaseCommit(ctx, r.work, r.branch);
  expect(base).toBe(r.c2);
  expect(sh('git', ['rev-parse', `refs/heads/${r.branch}`], r.work).trim()).toBe(r.c1);
  const req = await git.readRequest(ctx, r.work, base, 'docs/review-request-x.md');
  expect(Buffer.isBuffer((req as any).bytes)).toBe(true);
  const dest = join(tempDir(), 'codex');
  await git.makeReviewCopy(ctx, r.work, r.branch, base, dest, 'docs/review-request-x.md', (req as any).bytes);
  expect(sh('git', ['rev-parse', 'HEAD'], dest).trim()).toBe(r.c2);
  expect(existsSync(join(dest, '.git/objects/info/alternates'))).toBe(false);
  expect(existsSync(join(dest, '.git/FETCH_HEAD'))).toBe(false);
  expect(sh('git', ['remote'], dest).trim()).toBe('');
  expect(sh('git', ['config', 'core.autocrlf'], dest).trim()).toBe('false');
});

test('request bytes with CRLF and non-UTF-8 bytes round-trip exactly even with global autocrlf=true', async () => {
  const r = makeRepos();
  const original = Buffer.concat([Buffer.from('# t\r\n## 답변 형식\r\na\r\nb\n'), Buffer.from([0xff, 0xfe])]);
  const tmp = join(tempDir(), 'blob'); writeFileSync(tmp, original);
  const blob = g(['hash-object', '-w', '--no-filters', tmp], r.seed).trim();
  g(['update-index', '--add', '--cacheinfo', `100644,${blob},docs/review-request-crlf.md`], r.seed);
  g(['commit', '-q', '-m', 'crlf'], r.seed); g(['push', '-q', 'origin', 'W'], r.seed);
  const { ctx, base, res } = await copyAndRead(r, 'docs/review-request-crlf.md');
  expect(Buffer.compare((res as any).bytes, original)).toBe(0);
  const dest = join(tempDir(), 'gemini');
  await git.makeReviewCopy(ctx, r.work, r.branch, base, dest, 'docs/review-request-crlf.md', (res as any).bytes);
  expect(Buffer.compare(readFileSync(join(dest, 'docs/review-request-crlf.md')), original)).toBe(0);
});

test('makeReviewCopy fails with request_bytes when bytes differ', async () => {
  const r = makeRepos(); const { ctx, base } = await copyAndRead(r, 'docs/review-request-x.md');
  await expect(git.makeReviewCopy(ctx, r.work, r.branch, base, join(tempDir(), 'c'), 'docs/review-request-x.md', Buffer.from('other')))
    .rejects.toThrow('copy_failed: request_bytes');
});

test('original repo branches, stash, config and worktree are unchanged', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  writeFileSync(join(r.work, 'scratch.txt'), 'x');
  sh('git', ['stash', 'push', '-u', '-m', 's1'], r.work);
  expect(sh('git', ['stash', 'list'], r.work)).toContain('s1');
  writeFileSync(join(r.work, 'dirty.txt'), 'y');
  const snap = () => ({
    heads: sh('git', ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'], r.work),
    stash: sh('git', ['stash', 'list'], r.work),
    config: sh('git', ['config', '--local', '--list'], r.work),
    status: sh('git', ['status', '--porcelain'], r.work),
  });
  const before = snap();
  const base = await git.resolveBaseCommit(ctx, r.work, r.branch);
  const req = await git.readRequest(ctx, r.work, base, 'docs/review-request-x.md');
  await git.makeReviewCopy(ctx, r.work, r.branch, base, join(tempDir(), 'codex'), 'docs/review-request-x.md', (req as any).bytes);
  await git.makeReviewCopy(ctx, r.work, r.branch, base, join(tempDir(), 'gemini'), 'docs/review-request-x.md', (req as any).bytes);
  expect(snap()).toEqual(before);
});

test('checkBranchName rejects bad names', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  expect(await git.checkBranchName(ctx, 'claude/bold-mccarthy-pqbsjw')).toBe(true);
  for (const bad of ['a..b', '-x', 'a b', 'a~1']) expect(await git.checkBranchName(ctx, bad)).toBe(false);
});

test('isReachable is false for a commit only present locally', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  writeFileSync(join(r.work, 'local.txt'), 'l'); g(['add', '.'], r.work); g(['commit', '-q', '-m', 'local only'], r.work);
  const local = g(['rev-parse', 'HEAD'], r.work).trim();
  expect(await git.isReachable(ctx, r.work, 'W', local)).toBe(false);
  expect(await git.isReachable(ctx, r.work, 'W', r.c1)).toBe(true);
});

test.skipIf(process.platform === 'win32')('readRequest rejects a symlinked request', async () => {
  const r = makeRepos();
  symlinkSync('review-request-x.md', join(r.seed, 'docs/review-request-l.md'));
  g(['add', '.'], r.seed); g(['commit', '-q', '-m', 'link'], r.seed); g(['push', '-q', 'origin', 'W'], r.seed);
  const { res } = await copyAndRead(r, 'docs/review-request-l.md');
  expect(res).toEqual({ ok: false, reason: 'bad_mode' });
});

test('readRequest rejects a symlinked request via ls-tree mode on every OS', async () => {
  const r = makeRepos();
  const tmp = join(tempDir(), 't'); writeFileSync(tmp, 'review-request-x.md');
  const blob = g(['hash-object', '-w', '--no-filters', tmp], r.seed).trim();
  g(['update-index', '--add', '--cacheinfo', `120000,${blob},docs/review-request-l.md`], r.seed);
  g(['commit', '-q', '-m', 'link'], r.seed); g(['push', '-q', 'origin', 'W'], r.seed);
  const { res } = await copyAndRead(r, 'docs/review-request-l.md');
  expect(res).toEqual({ ok: false, reason: 'bad_mode' });
  const missing = await copyAndRead(r, 'docs/review-request-none.md');
  expect(missing.res).toEqual({ ok: false, reason: 'missing' });
});

test('publish creates orphan branch with fixed author despite hostile env and global config', async () => {
  const r = makeRepos();
  const ctx = makeCtx(r, { GIT_AUTHOR_NAME: 'Leaky Name', GIT_COMMITTER_EMAIL: 'leak@corp-a.example', Git_Dir: 'x' });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'published', reason: 'ok', attemptedPush: true, folder: 'reviews/' + BASE });
  const log = sh('git', ['--git-dir', r.results, 'log', '-1', '--format=%an|%ae|%cn|%ce|%s', 'review-results'], r.root);
  expect(log.trim()).toBe(`BINY Review Runner|review-runner@users.noreply.invalid|BINY Review Runner|review-runner@users.noreply.invalid|review: reviews/${BASE}`);
  expect(sh('git', ['--git-dir', r.results, 'rev-list', '--count', 'review-results'], r.root).trim()).toBe('1');
  expect(remoteBlob(r, 'codex.md')).toEqual(filesFor(RUN_ID).files[0].bytes);
});

test('publish keeps existing results and only adds', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  for (const n of ['a', 'b', 'c']) pushFromElsewhere(r, n, { 'codex.md': `old ${n}\r\n` });
  const before = lsTree(r);
  expect(before).toHaveLength(3);
  await git.publish(ctx, input(r));
  const after = lsTree(r);
  for (const l of before) expect(after).toContain(l);
  const added = after.filter((l) => !before.includes(l));
  expect(added).toHaveLength(3);
  for (const l of added) expect(l.split('\t')[1].startsWith(`reviews/${BASE}/`)).toBe(true);
});

test('publish retries on non-fast-forward and renames with suffix without re-confirm', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  let first = true;
  observe((c) => { if (sub(c) === 'push' && first) { first = false; pushFromElsewhere(r, BASE, { 'note.md': 'other pc\n' }); } });
  const spy = vi.fn(async () => true);
  const res = await git.publish(ctx, { ...input(r), onFolderChanged: spy });
  expect(res).toMatchObject({ state: 'published', folder: `reviews/${BASE}-2` }); expect(spy).not.toHaveBeenCalled();
  expect(count('push')).toBe(2); expect(count('ls-remote')).toBe(2);
});

test('publish gives up after 1+3 non-fast-forward attempts', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  let n = 0;
  observe((c) => { if (sub(c) === 'push') pushFromElsewhere(r, `other-${n++}`, { 'note.md': 'x\n' }); });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'not_published', reason: 'retries_exhausted' }); expect(count('push')).toBe(4);
});

test('a working-file change after add does not reach the commit', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  observe((c) => { if (sub(c) === 'commit') writeFileSync(join(c.cwd, 'reviews', BASE, 'codex.md'), 'tampered\n'); });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'published' });
  expect(remoteBlob(r, 'codex.md')).toEqual(filesFor(RUN_ID).files[0].bytes);
});

test('publish stops before push when the staged blob differs from the hash', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  observe((c) => {
    if (sub(c) !== 'commit') return;
    writeFileSync(join(c.cwd, 'reviews', BASE, 'codex.md'), 'tampered\n');
    g(['add', `reviews/${BASE}/codex.md`], c.cwd);
  });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'not_published', reason: 'integrity', attemptedPush: false });
  expect(count('push')).toBe(0); expect(remoteHead(r)).toBe(null);
});

test('publish blocks a forbidden folder name and pushes nothing', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const res = await git.publish(ctx, { ...input(r), folderBase: 'x-10.20.30.40' });
  expect(res).toMatchObject({ state: 'not_published', reason: 'blocked', attemptedPush: false }); expect(remoteHead(r)).toBe(null);
  expect(res.findings).toEqual([expect.objectContaining({ kind: 'ipv4' }), expect.objectContaining({ kind: 'ipv4' })]);
});

test('publish blocks a forbidden value found in a committed blob', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const f = filesFor(RUN_ID, null, '# codex\n고객A\n');
  const res = await git.publish(ctx, { ...input(r), files: f.files, expectedSha256: f.hashes });
  expect(res).toMatchObject({ state: 'not_published', reason: 'blocked', attemptedPush: false }); expect(remoteHead(r)).toBe(null);
});

test('push uses explicit url and refspec with --no-verify and the hooks flag', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  observe();
  await git.publish(ctx, input(r));
  const push = calls.find((c) => c.args.includes('push'))!;
  expect(push.mode).toBe('remote');
  expect(push.args).toEqual(expect.arrayContaining(['-c', `core.hooksPath=${ctx.emptyHooksDir}`, 'push', '--no-verify', r.results, 'HEAD:refs/heads/review-results']));
  expect(calls.find((c) => c.args.includes('commit'))!.mode).toBe('local');
});

test('push_denied when the server rejects with a permission message', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const MARK = join(r.root, 'denied.mark');
  installHook(r.results, 'pre-receive', `touch "${shPath(MARK)}"; echo "Permission denied" >&2; exit 1`);
  const head = remoteHead(r);
  expect(await git.publish(ctx, input(r))).toMatchObject({ state: 'push_denied', reason: 'denied', attemptedPush: true });
  expect(existsSync(MARK)).toBe(true); expect(remoteHead(r)).toBe(head);
});

test('checkPublished matches runId exactly and checks content', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  await git.publish(ctx, input(r));
  const other = filesFor(OTHER_ID, GHOST_ID, `# codex\n이전 실행 ${GHOST_ID} 참고\n- 판정: 그대로\n`);
  expect((await git.publish(ctx, { ...input(r, OTHER_ID), files: other.files, expectedSha256: other.hashes })).state).toBe('published');
  expect(await git.checkPublished(ctx, r.results, RUN_ID, HASHES, tempDir())).toBe('published');
  expect(await git.checkPublished(ctx, r.results, GHOST_ID, {}, tempDir())).toBe('not_published');
  expect(await git.checkPublished(ctx, r.results, THIRD_ID, {}, tempDir())).toBe('not_published');
  expect(await git.checkPublished(ctx, r.results, RUN_ID, { ...HASHES, 'codex.md': 'bad' }, tempDir())).toBe('content_mismatch');
  expect(await git.checkPublished(ctx, join(r.root, 'missing.git'), RUN_ID, HASHES, tempDir())).toBe('unknown');
});

test('checkPublished is not_published when the results branch does not exist', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  expect(await git.checkPublished(ctx, r.results, RUN_ID, HASHES, tempDir())).toBe('not_published');
});

test('checkPublished: same runId in two folders with different content is content_mismatch', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  await git.publish(ctx, input(r));
  pushFromElsewhere(r, 'copy', { ...bytesOf(RUN_ID), 'codex.md': 'edited\n' });
  expect(await git.checkPublished(ctx, r.results, RUN_ID, HASHES, tempDir())).toBe('content_mismatch');
});

test('publish does not add the same run twice when another process published it during a retry', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  let first = true;
  observe((c) => { if (sub(c) === 'push' && first) { first = false; pushFromElsewhere(r, `${BASE}-elsewhere`, bytesOf(RUN_ID)); } });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'published', reason: 'already', attemptedPush: true });
  expect(runFoldersFor(r, RUN_ID)).toHaveLength(1);
});

test('publish with a different run already published under the same runId is integrity', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  pushFromElsewhere(r, 'prior', { ...bytesOf(RUN_ID), 'codex.md': 'different\n' });
  expect(await git.publish(ctx, input(r))).toMatchObject({ state: 'not_published', reason: 'integrity', attemptedPush: false });
});

test('push error with the commit actually on the remote is published/push_error', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  git.setGitResultOverride((args: string[], _cwd: string, _mode: string, res: any) => (args.includes('push') ? { ...res, code: 128, stderr: 'fatal: the remote end hung up unexpectedly' } : res));
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'published', reason: 'push_error' });
});

test('push error with nothing on the remote is not_published/push_error', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  installHook(r.results, 'pre-receive', 'exit 1');
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'not_published', reason: 'push_error', attemptedPush: true });
});

test('abort before push returns aborted and pushes nothing', async () => {
  const r = makeRepos(); const ac = new AbortController(); const ctx = makeCtx(r, {}, ac.signal);
  observe((c) => { if (sub(c) === 'commit') ac.abort(); });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'not_published', reason: 'aborted', attemptedPush: false }); expect(remoteHead(r)).toBe(null);
});

test('abort during push lets the push finish and reports published', async () => {
  const r = makeRepos(); const ac = new AbortController(); const ctx = makeCtx(r, {}, ac.signal);
  const STARTED = join(r.root, 'push.started');
  installHook(r.results, 'pre-receive', `touch "${shPath(STARTED)}"; sleep 2; exit 0`);
  const p = git.publish(ctx, input(r));
  await waitFor(STARTED); ac.abort();
  const res = await p;
  expect(res).toMatchObject({ state: 'published', reason: 'aborted' }); expect(remoteHead(r)).not.toBe(null);
});

test('abort during a push that outlives the grace period ends as unknown or published', async () => {
  const r = makeRepos(); const ac = new AbortController();
  const ctx = { ...makeCtx(r, {}, ac.signal), abortGraceMs: 500 };
  const STARTED = join(r.root, 'push.started');
  installHook(r.results, 'pre-receive', `touch "${shPath(STARTED)}"; sleep 5; exit 0`);
  const p = git.publish(ctx, input(r));
  await waitFor(STARTED); ac.abort();
  const res = await p;
  expect(res.reason).toBe('aborted'); expect(['published', 'unknown']).toContain(res.state);
});

test('checkPushable passes with and without an existing results branch and changes nothing', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  expect(await git.checkPushable(ctx, r.results, tempDir())).toEqual({ ok: true, reason: 'ok' });
  expect(remoteHead(r)).toBe(null);
  await git.publish(ctx, input(r)); const head = remoteHead(r);
  expect(await git.checkPushable(ctx, r.results, tempDir())).toEqual({ ok: true, reason: 'ok' });
  expect(remoteHead(r)).toBe(head);
  expect((await git.checkPushable(ctx, join(r.root, 'missing.git'), tempDir())).ok).toBe(false);
});

test('remoteUrl reads origin', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  expect(await git.remoteUrl(ctx, r.work)).toBe(r.origin);
});

test('localEnv and remoteEnv strip GIT_* case-insensitively and never mutate baseEnv', () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const base = { PATH: 'p', Git_Dir: 'x', GIT_INDEX_FILE: 'y', HOME: 'h' };
  expect(Object.keys(git.remoteEnv({ ...ctx, baseEnv: base })).sort()).toEqual(['HOME', 'PATH']);
  expect(git.localEnv({ ...ctx, baseEnv: base })).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'BINY Review Runner' });
  expect(base.Git_Dir).toBe('x');
  const hostile = git.localEnv({ ...ctx, baseEnv: { PATH: 'p', git_author_name: 'Leaky', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath' } });
  expect(Object.keys(hostile).filter((k) => k.toUpperCase() === 'GIT_AUTHOR_NAME')).toEqual(['GIT_AUTHOR_NAME']);
  expect(hostile).not.toHaveProperty('GIT_CONFIG_COUNT');
});

test('runGit with an already aborted signal does not run', async () => {
  const r = makeRepos(); const ac = new AbortController(); ac.abort();
  observe();
  const res = await git.runGit(makeCtx(r, {}, ac.signal), 'local', ['status'], { cwd: r.work });
  expect(res.aborted).toBe(true); expect(calls).toHaveLength(0);
  rmSync(r.root, { recursive: true, force: true });
});
