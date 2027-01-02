'use strict';
// git 작업: 실행 환경 두 가지, 기준 커밋, 요청문 읽기, 검수용 사본, 게시, 게시 여부 확인.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const lib = require('./lib.cjs');
const scan = require('./scan.cjs');

const AUTHOR_NAME = 'BINY Review Runner';
const AUTHOR_EMAIL = 'review-runner@users.noreply.invalid';
const STRIP_GIT = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'];
const LOCAL_SET = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: AUTHOR_NAME, GIT_AUTHOR_EMAIL: AUTHOR_EMAIL,
  GIT_COMMITTER_NAME: AUTHOR_NAME, GIT_COMMITTER_EMAIL: AUTHOR_EMAIL,
};
const T = { short: 120e3, clone: 300e3, push: 300e3 };
const RESULTS_REF = `refs/heads/${lib.RESULTS_BRANCH}`;

let observer = null;
let resultOverride = null;
function setGitObserver(fn) { observer = fn || null; }
// 시험 전용: 명령 결과를 바꾼다. 실행기 코드에서는 부르지 않는다.
function setGitResultOverride(fn) { resultOverride = fn || null; }

function withoutKeys(base, pred) {
  const out = {};
  for (const [k, v] of Object.entries(base || {})) if (v !== undefined && !pred(k.toUpperCase())) out[k] = v;
  return out;
}
function remoteEnv(ctx) {
  return withoutKeys(ctx.baseEnv, (k) => STRIP_GIT.includes(k));
}
function localEnv(ctx) {
  // 설정 주입 변수(GIT_CONFIG_COUNT/KEY_n/VALUE_n/PARAMETERS)와 우리가 정할 변수도 대소문자 무관하게 지운다.
  const env = withoutKeys(ctx.baseEnv, (k) => STRIP_GIT.includes(k) || k in LOCAL_SET || k === 'GIT_CONFIG_GLOBAL'
    || k === 'GIT_CONFIG_PARAMETERS' || k === 'GIT_CONFIG_COUNT' || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(k));
  return { ...env, GIT_CONFIG_GLOBAL: ctx.emptyConfigPath, ...LOCAL_SET };
}
const LOCAL_FLAGS = (ctx) => ['-c', `core.hooksPath=${ctx.emptyHooksDir}`, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
const REMOTE_FLAGS = (ctx) => ['-c', `core.hooksPath=${ctx.emptyHooksDir}`];
const defaultCwd = (ctx) => path.dirname(ctx.emptyHooksDir);

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* 이미 끝남 */ } }
  }
}

async function runGit(ctx, mode, args, opts) {
  const full = [...(mode === 'local' ? LOCAL_FLAGS(ctx) : REMOTE_FLAGS(ctx)), ...args];
  const empty = () => (opts.binary ? Buffer.alloc(0) : '');
  const abortedResult = () => ({ code: -1, stdout: empty(), stderr: '', aborted: true, timedOut: false });
  if (ctx.signal && ctx.signal.aborted) return abortedResult();
  if (observer) await observer(full, opts.cwd, mode);
  if (ctx.signal && ctx.signal.aborted) return abortedResult();
  const env = mode === 'local' ? localEnv(ctx) : remoteEnv(ctx);
  const res = await new Promise((resolve) => {
    let child;
    try {
      child = spawn(opts.gitBinary || 'git', full, {
        cwd: opts.cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({ code: -1, stdout: empty(), stderr: String(e && e.message), aborted: false, timedOut: false });
      return;
    }
    const out = [];
    const err = [];
    let killedByAbort = false;
    let timedOut = false;
    let done = false;
    const timers = [];
    const kill = () => {
      killTree(child);
      // 손자 프로세스가 파이프를 잡고 있어도 끝없이 기다리지 않는다.
      timers.push(setTimeout(() => finish(null), 10e3));
    };
    const onAbort = () => {
      const grace = opts.finishOnAbort ? (opts.abortGraceMs ?? ctx.abortGraceMs ?? 60e3) : 0;
      if (grace > 0) timers.push(setTimeout(() => { killedByAbort = true; kill(); }, grace));
      else { killedByAbort = true; kill(); }
    };
    const finish = (code) => {
      if (done) return;
      done = true;
      for (const t of timers) clearTimeout(t);
      if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
      const stdout = Buffer.concat(out);
      resolve({
        code: code === null || code === undefined ? -1 : code,
        stdout: opts.binary ? stdout : stdout.toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        aborted: killedByAbort, timedOut,
      });
    };
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { err.push(Buffer.from(String(e && e.message))); finish(-1); });
    child.on('close', (code) => finish(code));
    if (opts.timeoutMs) timers.push(setTimeout(() => { timedOut = true; kill(); }, opts.timeoutMs));
    if (ctx.signal) ctx.signal.addEventListener('abort', onAbort, { once: true });
  });
  if (resultOverride) return resultOverride(full, opts.cwd, mode, res) || res;
  return res;
}

async function checkBranchName(ctx, name) {
  if (typeof name !== 'string' || !name || name.startsWith('-')) return false;
  const r = await runGit(ctx, 'local', ['check-ref-format', '--branch', name], { cwd: defaultCwd(ctx), timeoutMs: T.short });
  return r.code === 0 && r.stdout.trim() === name;
}

async function fetchBranch(ctx, repo, branch) {
  const r = await runGit(ctx, 'remote', ['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], { cwd: repo, timeoutMs: T.clone });
  if (r.aborted) throw new Error('aborted');
  if (r.code !== 0) throw new Error('fetch_failed');
}

async function resolveBaseCommit(ctx, repo, branch) {
  await fetchBranch(ctx, repo, branch);
  const r = await runGit(ctx, 'local', ['rev-parse', '--verify', `refs/remotes/origin/${branch}^{commit}`], { cwd: repo, timeoutMs: T.short });
  const sha = r.code === 0 ? r.stdout.trim() : '';
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('rev_parse_failed');
  return sha;
}

async function isReachable(ctx, repo, branch, commit) {
  await fetchBranch(ctx, repo, branch);
  const r = await runGit(ctx, 'local', ['merge-base', '--is-ancestor', commit, `refs/remotes/origin/${branch}`], { cwd: repo, timeoutMs: T.short });
  return r.code === 0;
}

async function readRequest(ctx, repo, commit, reqPath) {
  const ls = await runGit(ctx, 'local', ['ls-tree', commit, '--', reqPath], { cwd: repo, timeoutMs: T.short });
  if (ls.code !== 0) return { ok: false, reason: 'missing' };
  const entry = lib.checkTreeEntry(ls.stdout.split('\n')[0]);
  if (!entry.ok) return entry;
  const blob = await runGit(ctx, 'local', ['cat-file', 'blob', entry.blob], { cwd: repo, timeoutMs: T.short, binary: true });
  if (blob.code !== 0) return { ok: false, reason: 'missing' };
  return { ok: true, bytes: blob.stdout };
}

async function makeReviewCopy(ctx, repo, branch, commit, dest, requestPath, requestBytes) {
  const step = async (name, args, cwd, timeoutMs = T.short) => {
    const r = await runGit(ctx, 'local', args, { cwd, timeoutMs });
    if (r.code !== 0) throw new Error(`copy_failed: ${name}`);
    return r;
  };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await step('init', ['init', '-q', dest], path.dirname(dest));
  await step('init', ['config', 'core.autocrlf', 'false'], dest);
  await step('fetch', ['fetch', '--quiet', '--no-tags', repo, `+refs/remotes/origin/${branch}:refs/heads/review-base`], dest, T.clone);
  await step('checkout', ['checkout', '--quiet', '--detach', commit], dest);
  try { fs.rmSync(path.join(dest, '.git', 'FETCH_HEAD'), { force: true }); } catch { throw new Error('copy_failed: fetch_head'); }
  // reflog에는 fetch한 원본 저장소 경로가 남는다. 사본에는 필요 없으므로 지운다.
  try { fs.rmSync(path.join(dest, '.git', 'logs'), { recursive: true, force: true }); } catch { throw new Error('copy_failed: reflog'); }
  if (fs.existsSync(path.join(dest, '.git', 'FETCH_HEAD'))) throw new Error('copy_failed: fetch_head');
  const head = await step('head_mismatch', ['rev-parse', 'HEAD'], dest);
  if (head.stdout.trim() !== commit) throw new Error('copy_failed: head_mismatch');
  if (fs.existsSync(path.join(dest, '.git', 'objects', 'info', 'alternates'))) throw new Error('copy_failed: alternates');
  let bytes;
  try { bytes = fs.readFileSync(path.join(dest, ...requestPath.split('/'))); } catch { throw new Error('copy_failed: request_bytes'); }
  if (Buffer.compare(bytes, requestBytes) !== 0) throw new Error('copy_failed: request_bytes');
}

async function remoteUrl(ctx, repo) {
  const r = await runGit(ctx, 'remote', ['remote', 'get-url', 'origin'], { cwd: repo, timeoutMs: T.short });
  if (r.code !== 0) throw new Error('no_origin');
  return r.stdout.trim();
}

// ---- 결과 브랜치 ----
const DENIED_RE = /Authentication failed|Permission denied|\b403\b|denied/i;
const NFF_RE = /non-fast-forward|\[rejected\]|fetch first|stale info/i;

function findRun(treeDir, runId, expectedSha256) {
  const reviews = path.join(treeDir, 'reviews');
  let names;
  try { names = fs.readdirSync(reviews); } catch { return { result: 'none', folder: null }; }
  const matches = [];
  for (const name of names.sort()) {
    const p = path.join(reviews, name, 'run.json');
    try {
      if (!fs.lstatSync(p).isFile()) continue;
      if (JSON.parse(fs.readFileSync(p, 'utf8')).runId === runId) matches.push(name);
    } catch { /* 읽을 수 없는 run.json은 같은 실행으로 보지 않는다 */ }
  }
  if (!matches.length) return { result: 'none', folder: null };
  const want = Object.keys(expectedSha256).sort();
  const same = matches.every((name) => {
    const dir = path.join(reviews, name);
    const have = fs.readdirSync(dir).filter((f) => fs.lstatSync(path.join(dir, f)).isFile()).sort();
    if (have.length !== want.length || have.some((f, i) => f !== want[i])) return false;
    return have.every((f) => lib.sha256(fs.readFileSync(path.join(dir, f))) === expectedSha256[f]);
  });
  return { result: same ? 'same' : 'different', folder: `reviews/${matches[0]}` };
}

async function lsRemoteResults(ctx, url, cwd) {
  const r = await runGit(ctx, 'remote', ['ls-remote', url, RESULTS_REF], { cwd, timeoutMs: T.short });
  return { ...r, exists: r.code === 0 && r.stdout.trim().length > 0 };
}

async function checkPublished(ctx, url, runId, expectedSha256, workDir) {
  fs.mkdirSync(workDir, { recursive: true });
  const ls = await lsRemoteResults(ctx, url, workDir);
  if (ls.aborted || ls.code !== 0) return 'unknown';
  if (!ls.exists) return 'not_published';
  const dir = fs.mkdtempSync(path.join(workDir, 'check-'));
  try {
    if ((await runGit(ctx, 'local', ['init', '-q', dir], { cwd: workDir, timeoutMs: T.short })).code !== 0) return 'unknown';
    const f = await runGit(ctx, 'remote', ['fetch', '--quiet', '--no-tags', '--depth', '1', url, RESULTS_REF], { cwd: dir, timeoutMs: T.clone });
    if (f.code !== 0) return 'unknown';
    if ((await runGit(ctx, 'local', ['checkout', '--quiet', '--detach', 'FETCH_HEAD'], { cwd: dir, timeoutMs: T.short })).code !== 0) return 'unknown';
    const r = findRun(dir, runId, expectedSha256);
    return r.result === 'none' ? 'not_published' : r.result === 'same' ? 'published' : 'content_mismatch';
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function prepareResultsClone(ctx, url, dir, cwd, shallow) {
  const ls = await lsRemoteResults(ctx, url, cwd);
  if (ls.aborted) return { ok: false, why: 'aborted' };
  if (ls.code !== 0) return { ok: false, why: DENIED_RE.test(ls.stderr) ? 'denied' : 'unreachable', stderr: ls.stderr };
  if (ls.exists) {
    const args = ['clone', '--quiet', '--config', 'core.autocrlf=false', '--single-branch', '--branch', lib.RESULTS_BRANCH];
    if (shallow) args.push('--depth', '1');
    const c = await runGit(ctx, 'remote', [...args, url, dir], { cwd, timeoutMs: T.clone });
    if (c.aborted) return { ok: false, why: 'aborted' };
    if (c.code !== 0) return { ok: false, why: DENIED_RE.test(c.stderr) ? 'denied' : 'unreachable', stderr: c.stderr };
  } else {
    if ((await runGit(ctx, 'local', ['init', '-q', dir], { cwd, timeoutMs: T.short })).code !== 0) return { ok: false, why: 'other' };
    if ((await runGit(ctx, 'local', ['checkout', '--quiet', '--orphan', lib.RESULTS_BRANCH], { cwd: dir, timeoutMs: T.short })).code !== 0) return { ok: false, why: 'other' };
  }
  return { ok: true };
}

const lines = (s) => String(s).split('\n').map((l) => l.trim()).filter(Boolean);

async function publishOnce(ctx, p, attempt, state) {
  const dir = path.join(p.workDir, `publish-${attempt}`);
  fs.rmSync(dir, { recursive: true, force: true });
  const L = (args, extra = {}) => runGit(ctx, 'local', args, { cwd: dir, timeoutMs: T.short, ...extra });
  const stop = (reason, extra = {}) => ({ done: true, res: { state: 'not_published', reason, attemptedPush: state.attemptedPush, folder: null, ...extra } });
  const aborted = () => (ctx.signal && ctx.signal.aborted ? stop('aborted') : null);

  // 1. 준비
  const prep = await prepareResultsClone(ctx, p.url, dir, p.workDir, false);
  if (!prep.ok) {
    if (prep.why === 'aborted') return stop('aborted');
    if (prep.why === 'denied') return { done: true, res: { state: 'push_denied', reason: 'denied', attemptedPush: state.attemptedPush, folder: null } };
    return stop('push_error');
  }
  // 8. 같은 실행 ID 확인(폴더 이름보다 먼저)
  const found = findRun(dir, p.runId, p.expectedSha256);
  if (found.result === 'same') return { done: true, res: { state: 'published', reason: 'already', attemptedPush: state.attemptedPush, folder: found.folder } };
  if (found.result === 'different') return stop('integrity');
  // 2. 폴더 이름
  let existing = [];
  try { existing = fs.readdirSync(path.join(dir, 'reviews')); } catch { /* 처음 */ }
  const name = lib.nextFreeName(p.folderBase, existing);
  const folder = `reviews/${name}`;
  if (state.lastFolder && state.lastFolder !== folder) {
    const suffixOnly = name.startsWith(p.folderBase) && /^(-[0-9]+)?$/.test(name.slice(p.folderBase.length));
    if (!suffixOnly && p.onFolderChanged && !(await p.onFolderChanged(state.lastFolder, folder))) return stop('cancelled');
  }
  state.lastFolder = folder;
  // 3. 파일 쓰기와 add
  const rel = p.files.map((f) => `${folder}/${f.name}`).sort();
  fs.mkdirSync(path.join(dir, ...folder.split('/')), { recursive: true });
  for (const f of p.files) fs.writeFileSync(path.join(dir, ...folder.split('/'), f.name), f.bytes);
  if (aborted()) return aborted();
  if ((await L(['add', '--', ...rel])).code !== 0) return aborted() || stop('integrity');
  // 4. 폴더 이름과 커밋 메시지 검사
  const message = p.commitMessageFor(folder);
  const metaFindings = scan.scanFiles([{ name: '<folder>', text: folder }, { name: '<commit-message>', text: message }], p.scanOpts);
  if (metaFindings.length) return stop('blocked', { findings: metaFindings });
  // 5. 커밋 전 확인
  const diff = await L(['diff', '--cached', '--name-status', '--no-renames']);
  if (diff.aborted) return stop('aborted');
  const staged = lines(diff.stdout).map((l) => l.split('\t'));
  if (diff.code !== 0 || staged.some(([s]) => s !== 'A') || staged.map(([, f]) => f).sort().join('\n') !== rel.join('\n')) return stop('integrity');
  // 6. 커밋
  const commit = await L(['commit', '--quiet', '--no-verify', '--no-gpg-sign', '-m', message]);
  if (commit.aborted || (ctx.signal && ctx.signal.aborted)) return stop('aborted');
  if (commit.code !== 0) return stop('integrity');
  // 7. 커밋 후 확인
  const log = await L(['log', '-1', '--format=%an%n%ae%n%cn%n%ce%n%s']);
  if (log.aborted) return stop('aborted');
  if (log.stdout.replace(/\n+$/, '') !== [AUTHOR_NAME, AUTHOR_EMAIL, AUTHOR_NAME, AUTHOR_EMAIL, message].join('\n')) return stop('author');
  const show = await L(['show', '--name-status', '--format=', '--no-renames', 'HEAD']);
  if (show.aborted) return stop('aborted');
  const shown = lines(show.stdout).map((l) => l.split('\t'));
  if (shown.some(([s]) => s !== 'A') || shown.map(([, f]) => f).sort().join('\n') !== rel.join('\n')) return stop('integrity');
  const blobs = [];
  for (const f of p.files) {
    const b = await L(['cat-file', 'blob', `HEAD:${folder}/${f.name}`], { binary: true });
    if (b.aborted) return stop('aborted');
    if (b.code !== 0 || lib.sha256(b.stdout) !== p.expectedSha256[f.name]) return stop('integrity');
    blobs.push({ name: f.name, text: b.stdout.toString('utf8') });
  }
  blobs.push({ name: '<author>', text: `${AUTHOR_NAME} <${AUTHOR_EMAIL}>` });
  const blobFindings = scan.scanFiles(blobs, p.scanOpts);
  if (blobFindings.length) return stop('blocked', { findings: blobFindings });
  if (aborted()) return aborted();
  // 9. push
  state.attemptedPush = true;
  const push = await runGit(ctx, 'remote', ['push', '--quiet', '--no-verify', p.url, `HEAD:${RESULTS_REF}`], { cwd: dir, timeoutMs: T.push, finishOnAbort: true });
  const wasAborted = ctx.signal && ctx.signal.aborted;
  if (push.code === 0 && !push.aborted) {
    return { done: true, res: { state: 'published', reason: wasAborted ? 'aborted' : 'ok', attemptedPush: true, folder } };
  }
  if (push.aborted) {
    // 기다리다 강제로 끝냈다: 원격이 늦게 반영할 수 있으므로 몇 번 다시 본다.
    const fresh = { ...ctx, signal: new AbortController().signal };
    let last = 'unknown';
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000));
      last = await checkPublished(fresh, p.url, p.runId, p.expectedSha256, p.workDir);
      if (last === 'published' || last === 'content_mismatch') break;
    }
    if (last === 'published') return { done: true, res: { state: 'published', reason: 'aborted', attemptedPush: true, folder } };
    if (last === 'content_mismatch') return { done: true, res: { state: 'not_published', reason: 'integrity', attemptedPush: true, folder: null } };
    return { done: true, res: { state: 'unknown', reason: 'aborted', attemptedPush: true, folder: null } };
  }
  if (DENIED_RE.test(push.stderr) && !NFF_RE.test(push.stderr)) return { done: true, res: { state: 'push_denied', reason: 'denied', attemptedPush: true, folder: null } };
  if (NFF_RE.test(push.stderr) && !wasAborted) return { done: false };
  const fresh = { ...ctx, signal: new AbortController().signal };
  const check = await checkPublished(fresh, p.url, p.runId, p.expectedSha256, p.workDir);
  const reason = wasAborted ? 'aborted' : 'push_error';
  if (check === 'published') return { done: true, res: { state: 'published', reason, attemptedPush: true, folder } };
  if (check === 'content_mismatch') return { done: true, res: { state: 'not_published', reason: 'integrity', attemptedPush: true, folder: null } };
  return { done: true, res: { state: check === 'unknown' ? 'unknown' : 'not_published', reason, attemptedPush: true, folder: null } };
}

async function publish(ctx, p) {
  fs.mkdirSync(p.workDir, { recursive: true });
  const state = { attemptedPush: false, lastFolder: null };
  for (let attempt = 0; attempt < 4; attempt++) {
    if (ctx.signal && ctx.signal.aborted) return { state: 'not_published', reason: 'aborted', attemptedPush: state.attemptedPush, folder: null };
    const r = await publishOnce(ctx, p, attempt, state);
    fs.rmSync(path.join(p.workDir, `publish-${attempt}`), { recursive: true, force: true });
    if (r.done) return r.res;
  }
  return { state: 'not_published', reason: 'retries_exhausted', attemptedPush: true, folder: null };
}

async function checkPushable(ctx, url, workDir) {
  fs.mkdirSync(workDir, { recursive: true });
  const dir = path.join(workDir, 'pushable');
  fs.rmSync(dir, { recursive: true, force: true });
  try {
    const prep = await prepareResultsClone(ctx, url, dir, workDir, true);
    if (!prep.ok) return { ok: false, reason: prep.why === 'denied' ? 'denied' : prep.why === 'unreachable' ? 'unreachable' : 'other' };
    const c = await runGit(ctx, 'local', ['commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'review: push check'], { cwd: dir, timeoutMs: T.short });
    if (c.code !== 0) return { ok: false, reason: 'other' };
    const push = await runGit(ctx, 'remote', ['push', '--dry-run', '--quiet', '--no-verify', url, `HEAD:${RESULTS_REF}`], { cwd: dir, timeoutMs: T.push });
    if (push.code === 0) return { ok: true, reason: 'ok' };
    return { ok: false, reason: DENIED_RE.test(push.stderr) ? 'denied' : 'other' };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = {
  AUTHOR_NAME, AUTHOR_EMAIL, runGit, setGitObserver, setGitResultOverride, localEnv, remoteEnv, LOCAL_FLAGS, REMOTE_FLAGS, killTree,
  checkBranchName, resolveBaseCommit, isReachable, readRequest, makeReviewCopy, remoteUrl, findRun, checkPublished, publish, checkPushable,
};
