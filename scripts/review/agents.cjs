'use strict';
// AI CLI: 실행 파일 찾기, 도움말·인증 확인, 실행(제한 시간·트리 종료), 결과 판정.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const lib = require('./lib.cjs');

const PKG = {
  codex: { name: '@openai/codex', bin: 'codex' },
  gemini: { name: '@google/gemini-cli', bin: 'gemini' },
};
const GEMINI_PROMPT = 'Follow the instructions given on standard input.';
const STRIP_ENV = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_GENAI_USE_VERTEXAI', 'GOOGLE_CLOUD_PROJECT', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'];
const GEMINI_CONFLICT_KEYS = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_USE_VERTEXAI', 'GOOGLE_CLOUD_PROJECT', 'GOOGLE_APPLICATION_CREDENTIALS'];
const KILL_WAIT_MS = 10e3;

const envGet = (env, key) => {
  const k = Object.keys(env || {}).find((x) => x.toUpperCase() === key);
  return k === undefined ? undefined : env[k];
};
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// ---- 실행 파일 찾기 ----
function searchPath(name, env, platform) {
  const dirs = String(envGet(env, 'PATH') || '').split(platform === 'win32' ? ';' : ':').map((d) => d.replace(/^"|"$/g, '')).filter(Boolean);
  const exts = platform === 'win32'
    ? String(envGet(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => e.trim().toLowerCase()).filter(Boolean)
    : [''];
  for (const d of dirs) for (const e of exts) {
    const p = path.join(d, name + e);
    if (isFile(p)) return p;
  }
  return null;
}

function binFromPackage(pkgDir, binName) {
  try {
    const pj = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const rel = typeof pj.bin === 'string' ? pj.bin : pj.bin && pj.bin[binName];
    if (typeof rel !== 'string') return null;
    const js = path.join(pkgDir, ...rel.split('/'));
    return isFile(js) ? js : null;
  } catch { return null; }
}

function jsFromCmd(cmdPath) {
  let text;
  try { text = fs.readFileSync(cmdPath, 'utf8'); } catch { return null; }
  const m = /"%(?:~?dp0)%?[\\/]?([^"%]+\.[cm]?js)"/i.exec(text);
  if (!m) return null;
  const js = path.join(path.dirname(cmdPath), ...m[1].split(/[\\/]/));
  return isFile(js) ? js : null;
}

function defaultNpmRoot(env, platform) {
  const npm = searchPath('npm', env, platform);
  if (!npm) return null;
  let cmd = npm;
  let args = ['root', '-g'];
  if (platform === 'win32') {
    if (/\.(cmd|bat)$/i.test(npm)) {
      const js = path.join(path.dirname(npm), 'node_modules', 'npm', 'bin', 'npm-cli.js');
      if (!isFile(js)) return null;
      cmd = process.execPath; args = [js, ...args];
    } else if (!/\.exe$/i.test(npm)) return null;
  }
  const r = spawnSync(cmd, args, { env, shell: false, windowsHide: true, encoding: 'utf8', timeout: 30e3 });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

function resolveCli(kind, env, platform = process.platform, opts = {}) {
  const pkg = PKG[kind];
  if (!pkg) return { ok: false, state: 'cli_unsupported', reason: 'unknown_kind' };
  const found = searchPath(kind, env, platform);
  if (!found) return { ok: false, state: 'cli_missing', reason: 'not_on_path' };
  if (platform !== 'win32' || /\.exe$/i.test(found)) return { ok: true, command: found, prefixArgs: [] };
  if (!/\.(cmd|bat)$/i.test(found)) return { ok: false, state: 'cli_unsupported', reason: 'no_entry' };
  const pkgParts = pkg.name.split('/');
  let js = binFromPackage(path.join(path.dirname(found), 'node_modules', ...pkgParts), pkg.bin) || jsFromCmd(found);
  if (!js) {
    const root = (opts.npmRoot || defaultNpmRoot)(env, platform);
    if (root) js = binFromPackage(path.join(root, ...pkgParts), pkg.bin);
  }
  if (!js) return { ok: false, state: 'cli_unsupported', reason: 'no_entry' };
  return { ok: true, command: process.execPath, prefixArgs: [js] };
}

// ---- 도움말, 인자, 환경 ----
const HELP_COMMANDS = { codex: { global: ['--help'], exec: ['exec', '--help'] }, gemini: { global: ['--help'] } };

function hasOpt(text, opt) { return new RegExp(`(?<![\\w-])${opt.replace(/[-]/g, '\\-')}(?![\\w-])`).test(text || ''); }
function hasWord(text, w) { return new RegExp(`(?<![\\w-])${w.replace(/[-]/g, '\\-')}(?![\\w-])`).test(text || ''); }

function helpSupports(kind, texts, ignoreUserConfig) {
  const need = kind === 'codex'
    ? [['global', '--ask-for-approval', 'never'], ['exec', '--sandbox', 'read-only'], ['exec', '--cd'], ['exec', '--output-last-message'],
      ['exec', '--skip-git-repo-check'], ['exec', '--ephemeral'], ...(ignoreUserConfig ? [['exec', '--ignore-user-config']] : [])]
    : [['global', '--approval-mode', 'plan'], ['global', '--output-format', 'json']];
  const missing = [];
  for (const [where, opt, value] of need) {
    const t = texts[where] || '';
    if (!hasOpt(t, opt)) missing.push(opt);
    else if (value && !hasWord(t, value)) missing.push(`${opt} ${value}`);
  }
  return { ok: missing.length === 0, missing };
}

function buildArgs(kind, p) {
  if (kind === 'codex') {
    return ['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', p.copyDir, '--skip-git-repo-check', '--ephemeral',
      '--output-last-message', p.outFile, ...(p.ignoreUserConfig ? ['--ignore-user-config'] : []), '-'];
  }
  return ['--approval-mode', 'plan', '--output-format', 'json', '-p', GEMINI_PROMPT];
}

function childEnv(base) {
  const out = {};
  for (const [k, v] of Object.entries(base || {})) if (v !== undefined && !STRIP_ENV.includes(k.toUpperCase())) out[k] = v;
  return out;
}

// ---- 인증 판정 (설계 5.6-6) ----
function readOptional(p) {
  try { return { text: fs.readFileSync(p, 'utf8') }; } catch (e) { return e && e.code === 'ENOENT' ? { missing: true } : { error: true }; }
}

function codexAuth(c) {
  const ls = c.loginStatus;
  if (!ls || ls.code !== 0) return { ok: false, reason: 'status_unreadable' };
  const text = `${ls.stdout || ''}\n${ls.stderr || ''}`;
  if (/not logged in|logged out|no credentials|expired/i.test(text)) return { ok: false, reason: 'status_unreadable' };
  if (/API key/i.test(text)) return { ok: false, reason: 'unsupported_method' };
  if (!/^Logged in using ChatGPT\b/m.test(text)) return { ok: false, reason: 'status_unreadable' };
  if (c.ignoreUserConfig) return { ok: true };
  const home = envGet(c.env, 'CODEX_HOME') || path.join(c.homedir, '.codex');
  const f = readOptional(path.join(home, 'config.toml'));
  if (f.missing) return { ok: true };
  if (f.error) return { ok: false, reason: 'config_unparsable' };
  const t = parseTomlLite(f.text);
  if (!t) return { ok: false, reason: 'config_unparsable' };
  const top = t.get(JSON.stringify([])) || {};
  // 실제로 적용되는 공급자: 선택한 프로필의 값이 있으면 그것, 없으면 최상위 값
  let provider = top.model_provider;
  if (top.profile !== undefined) {
    const prof = t.get(JSON.stringify(['profiles', top.profile]));
    if (prof && prof.model_provider !== undefined) provider = prof.model_provider;
  }
  if (provider !== undefined && provider !== 'openai') return { ok: false, reason: 'other_provider' };
  return { ok: true };
}

// 인증 판정에 필요한 만큼만 읽는 TOML. 표 경로와 점 표기 키를 읽고, model_provider·profile이
// 읽을 수 없는 형태(인라인 표, 여러 줄 문자열 값 등)로 나오면 null을 돌려 실패 쪽으로 막는다.
const TOML_WATCH = /(?:^|[^A-Za-z0-9_-])(?:model_provider|profile)(?:$|[^A-Za-z0-9_-])/;
function splitTomlKey(s) {
  const parts = [];
  const src = s.trim();
  let i = 0;
  while (i < src.length) {
    while (src[i] === ' ' || src[i] === '\t') i++;
    let seg;
    if (src[i] === '"' || src[i] === "'") {
      const q = src[i];
      const j = src.indexOf(q, i + 1);
      if (j < 0) return null;
      seg = src.slice(i + 1, j);
      if (q === '"' && seg.includes('\\')) return null;
      i = j + 1;
    } else {
      const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i));
      if (!m) return null;
      seg = m[0];
      i += seg.length;
    }
    parts.push(seg);
    while (src[i] === ' ' || src[i] === '\t') i++;
    if (i >= src.length) break;
    if (src[i] !== '.') return null;
    i++;
  }
  return parts.length ? parts : null;
}
// 따옴표 밖의 괄호 깊이 변화. 따옴표 밖의 #부터는 주석이다.
function bracketDelta(v) {
  let d = 0;
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const ch = v[i];
    if (q) { if (ch === '\\' && q === '"') i++; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch;
    else if (ch === '#') break;
    else if (ch === '[' || ch === '{') d++;
    else if (ch === ']' || ch === '}') d--;
  }
  return d;
}
const TRIPLE = /^("""|''')/;
function parseTomlLite(text) {
  const out = new Map([[JSON.stringify([]), {}]]);
  let cur = [];
  let multi = null;
  let depth = 0;
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (multi) { if (line.split(multi).length > 1) multi = null; continue; }
    if (depth > 0) { if (TOML_WATCH.test(line)) return null; depth += bracketDelta(line); continue; }
    if (!line || line.startsWith('#')) continue;
    const arr = /^\[\[(.+)\]\](?:\s*#.*)?$/.exec(line);
    const h = arr ? null : /^\[([^\[\]].*?)\](?:\s*#.*)?$/.exec(line);
    if (arr || h) {
      const segs = splitTomlKey((arr || h)[1]);
      if (!segs) return null;
      // 배열 표 안의 값은 인증 판정과 관계없다. 다른 표와 섞이지 않게 따로 둔다.
      cur = arr ? ['\u0000array', ...segs] : segs;
      if (!out.has(JSON.stringify(cur))) out.set(JSON.stringify(cur), {});
      continue;
    }
    const eq = /^((?:[A-Za-z0-9_-]+|"[^"]*"|'[^']*')(?:\s*\.\s*(?:[A-Za-z0-9_-]+|"[^"]*"|'[^']*'))*)\s*=\s*(.*)$/.exec(line);
    if (!eq) { if (TOML_WATCH.test(line)) return null; continue; }
    const keys = splitTomlKey(eq[1]);
    if (!keys) return null;
    const value = eq[2];
    const last = keys[keys.length - 1];
    const watched = last === 'model_provider' || last === 'profile';
    if (TRIPLE.test(value)) {
      if (watched) return null;
      const q = value.slice(0, 3);
      if (value.slice(3).split(q).length < 2) multi = q;
      continue;
    }
    if (watched) {
      const v = /^"([^"\\]*)"\s*(?:#.*)?$|^'([^']*)'\s*(?:#.*)?$/.exec(value);
      if (!v) return null;
      const table = JSON.stringify([...cur, ...keys.slice(0, -1)]);
      if (!out.has(table)) out.set(table, {});
      out.get(table)[last] = v[1] ?? v[2];
      continue;
    }
    if (TOML_WATCH.test(value.replace(/"[^"\\]*"|'[^']*'/g, '""'))) return null;
    depth = Math.max(0, bracketDelta(value));
  }
  return multi || depth > 0 ? null : out;
}

function dotenvHasKey(text) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || !GEMINI_CONFLICT_KEYS.includes(m[1].toUpperCase())) continue;
    const v = m[2].replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '').trim();
    if (v) return true;
  }
  return false;
}

// Gemini 설정 파일 하나에서 인증 방식을 읽는다. 없으면 {}, 읽지 못하면 {error}.
function geminiAuthType(p) {
  const f = readOptional(p);
  if (f.missing) return { missing: true };
  if (f.error) return { error: 'config_unparsable' };
  let s;
  try { s = JSON.parse(f.text); } catch { return { error: 'config_unparsable' }; }
  const top = s && typeof s.selectedAuthType === 'string' ? s.selectedAuthType : undefined;
  const nested = s && s.security && s.security.auth && typeof s.security.auth.selectedType === 'string' ? s.security.auth.selectedType : undefined;
  if (top && nested && top !== nested) return { error: 'conflict' };
  return { type: top || nested };
}

function geminiSystemSettingsPath(env, platform = process.platform) {
  const o = envGet(env, 'GEMINI_CLI_SYSTEM_SETTINGS_PATH');
  if (o) return o;
  if (platform === 'win32') return 'C:\\ProgramData\\gemini-cli\\settings.json';
  if (platform === 'darwin') return '/Library/Application Support/GeminiCli/settings.json';
  return '/etc/gemini-cli/settings.json';
}

function geminiAuth(c) {
  // 우선순위: 시스템 설정 > 작업 폴더 설정 > 사용자 설정. 어느 하나라도 읽지 못하면 막는다.
  const user = geminiAuthType(path.join(c.homedir, '.gemini', 'settings.json'));
  const workspace = geminiAuthType(path.join(c.cwd, '.gemini', 'settings.json'));
  const system = geminiAuthType(geminiSystemSettingsPath(c.env, c.platform));
  for (const r of [system, workspace, user]) if (r.error) return { ok: false, reason: r.error };
  if (user.missing && workspace.missing && system.missing) return { ok: false, reason: 'status_unreadable' };
  const type = system.type || workspace.type || user.type;
  if (!type) return { ok: false, reason: 'status_unreadable' };
  if (type !== 'oauth-personal') return { ok: false, reason: 'unsupported_method' };
  const files = [];
  for (let d = path.resolve(c.cwd); ; d = path.dirname(d)) {
    files.push(path.join(d, '.env'), path.join(d, '.gemini', '.env'));
    if (path.dirname(d) === d) break;
  }
  files.push(path.join(c.homedir, '.gemini', '.env'), path.join(c.homedir, '.env'));
  for (const p of files) {
    const r = readOptional(p);
    if (r.error) return { ok: false, reason: 'config_unparsable' };
    if (r.text !== undefined && dotenvHasKey(r.text)) return { ok: false, reason: 'conflict' };
  }
  if (GEMINI_CONFLICT_KEYS.some((k) => envGet(c.env, k) !== undefined)) return { ok: false, reason: 'conflict' };
  return { ok: true };
}

function checkAuth(kind, c) {
  return kind === 'codex' ? codexAuth(c) : geminiAuth(c);
}

// ---- 실행 ----
function killTree(pid, platform = process.platform) {
  return new Promise((resolve) => {
    if (!pid) return resolve(false);
    if (platform === 'win32') {
      const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      return resolve(r.status === 0);
    }
    try { process.kill(-pid, 'SIGKILL'); return resolve(true); } catch { /* 그룹이 아님 */ }
    try { process.kill(pid, 'SIGKILL'); return resolve(true); } catch { return resolve(false); }
  });
}

function spawnCli(cli, args, o) {
  return spawn(cli.command, [...cli.prefixArgs, ...args], {
    cwd: o.cwd, env: o.env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
}

function runAgent(kind, p) {
  if (kind === 'codex' && p.outFile) {
    if (fs.existsSync(p.outFile)) {
      try { fs.rmSync(p.outFile); } catch { throw new Error('stale_output'); }
      if (fs.existsSync(p.outFile)) throw new Error('stale_output');
    }
  }
  const t0 = Date.now();
  let child;
  let spawnError = null;
  try { child = spawnCli(p.cli, p.args, { cwd: p.cwd, env: p.env, stdin: true }); } catch (e) { spawnError = e; }
  let closed = false;
  let killConfirmed = null;
  let killing = null;
  let timedOut = false;
  let aborted = false;
  let closedResolve;
  const closedP = new Promise((r) => { closedResolve = r; });
  const out = [];
  const err = [];
  const doKill = () => {
    if (killing) return killing;
    killing = (async () => {
      if (closed) return true;
      const treeOk = await (p.killTree || killTree)(child && child.pid);
      let waitTimer;
      const closedOk = await Promise.race([closedP.then(() => true), new Promise((r) => { waitTimer = setTimeout(() => r(false), KILL_WAIT_MS); })]);
      clearTimeout(waitTimer);
      // 트리 종료 명령이 실패했으면 자식이 닫혔어도 손자가 남았을 수 있다.
      killConfirmed = closedOk && treeOk;
      return killConfirmed;
    })();
    return killing;
  };
  const promise = new Promise((resolve) => {
    const finish = (code) => {
      clearTimeout(timer);
      if (p.signal) p.signal.removeEventListener('abort', onAbort);
      resolve({
        code, timedOut, aborted, killConfirmed: killing ? killConfirmed : null,
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), seconds: Math.round((Date.now() - t0) / 100) / 10,
      });
    };
    const onAbort = () => { aborted = true; doKill().then((ok) => { if (!ok) finish(null); }); };
    const timer = setTimeout(() => { timedOut = true; doKill().then((ok) => { if (!ok) finish(null); }); }, p.timeoutMs);
    if (spawnError || !child) { err.push(Buffer.from(String(spawnError && spawnError.message))); closed = true; closedResolve(); finish(null); return; }
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.stdin.on('error', () => { /* 자식이 입력을 읽기 전에 끝나도 괜찮다 */ });
    child.on('error', (e) => { err.push(Buffer.from(String(e && e.message))); });
    child.on('close', (code) => {
      closed = true; closedResolve();
      // 종료를 확인하는 중이면 그 결과를 기다려 killConfirmed를 채운다.
      if (killing) killing.then(() => finish(code)); else finish(code);
    });
    if (p.signal) {
      if (p.signal.aborted) onAbort(); else p.signal.addEventListener('abort', onAbort, { once: true });
    }
    child.stdin.end(p.prompt, 'utf8');
  });
  const kill = async () => {
    if (closed && !killing) return true;
    if (closed && killing) { await killing; return killConfirmed !== false; }
    return doKill();
  };
  return { promise, kill, pid: child ? child.pid : 0 };
}

function runCli(cli, args, env, timeoutMs = 10e3, signal) {
  return new Promise((resolve) => {
    // 이미 중단됐으면 새 프로세스를 띄우지 않는다.
    if (signal && signal.aborted) { resolve({ code: null, stdout: '', stderr: '', aborted: true }); return; }
    let child;
    try { child = spawnCli(cli, args, { env, cwd: undefined, stdin: false }); } catch (e) { resolve({ code: null, stdout: '', stderr: String(e && e.message) }); return; }
    const out = [];
    const err = [];
    let done = false;
    let giveUp = null;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(giveUp);
      if (signal) signal.removeEventListener('abort', stop);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };
    // 끝내기로 했으면 트리를 죽이고, 파이프가 닫히지 않아도 정해진 시간 뒤에는 기다리지 않는다.
    let stopping = false;
    const stop = () => {
      if (stopping || done) return;
      stopping = true;
      clearTimeout(timer);
      killTree(child.pid);
      giveUp = setTimeout(() => finish(null), KILL_WAIT_MS);
    };
    const timer = setTimeout(stop, timeoutMs);
    if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); }
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => err.push(Buffer.from(String(e && e.message))));
    child.on('close', (code) => finish(code));
  });
}

async function probeCli(kind, cli, runCliFn, env) {
  const r = await runCliFn(cli, ['--version'], env, 10e3);
  if (r.code === 0) {
    const first = (r.stdout.split(/\r?\n/).find((l) => l.trim()) || '').trim();
    // 버전 번호만 남긴다. 제품명이나 다른 문구는 화면에 내지 않는다.
    const m = /(?<![0-9A-Za-z.])\d+(?:\.\d+)+(?:-[0-9A-Za-z.]+)?(?![0-9A-Za-z])/.exec(first);
    return { ok: true, version: m ? m[0] : 'unknown' };
  }
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  if (kind === 'codex' && /optional dependenc|platform|Cannot find module|not (found|installed)/i.test(text)) {
    return { ok: false, state: 'cli_missing', reason: 'no_platform_package' };
  }
  return { ok: false, state: 'cli_unsupported', reason: 'version_failed' };
}

// ---- 결과 판정 ----
function judgeRun(kind, raw, outFileText, allowed) {
  if (raw.timedOut) return { state: 'timeout', reason: null };
  if (raw.code !== 0) {
    const text = `${raw.stderr || ''}\n${raw.stdout || ''}`;
    if (/login|auth|credential/i.test(text)) return { state: 'auth_expired', reason: null };
    if (/quota|rate limit|429/i.test(text)) return { state: 'quota', reason: null };
    return { state: 'failed', reason: null };
  }
  let answer;
  let model = null;
  if (kind === 'codex') {
    if (outFileText === null || outFileText === undefined || !outFileText.trim()) return { state: 'invalid_output', reason: 'empty' };
    answer = outFileText;
  } else {
    const s = String(raw.stdout || '').trim();
    if (!s.startsWith('{')) return { state: 'invalid_output', reason: 'json_prefix' };
    let j;
    try { j = JSON.parse(s); } catch { return { state: 'invalid_output', reason: 'json_parse' }; }
    if (j && j.error) return { state: 'failed', reason: 'cli_error' };
    if (!j || typeof j.response !== 'string' || !j.response.trim()) return { state: 'invalid_output', reason: 'empty' };
    answer = j.response;
    const models = j.stats && j.stats.models && typeof j.stats.models === 'object' ? Object.keys(j.stats.models) : [];
    if (models.length === 1) model = models[0];
  }
  const v = lib.judgeAnswer(answer, allowed);
  if (!v.ok) return { state: 'invalid_output', reason: v.reason };
  return { state: 'ok', reason: null, answer, model };
}

module.exports = {
  PKG, GEMINI_PROMPT, HELP_COMMANDS, resolveCli, probeCli, helpSupports, buildArgs, childEnv, checkAuth, killTree,
  runAgent, runCli, judgeRun,
};
