#!/usr/bin/env node
'use strict';
// BINY AI Command Center 보고 프로그램 (Windows hook용, 의존성 없음, Node 18+)
// 설계: docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

// 경로는 / 로 잇는다(Windows에서도 동작하고 hook 명령과 같은 모양).
function joinPath(...parts) {
  return parts
    .map((p, i) => {
      let s = String(p).replace(/\\/g, '/');
      if (i > 0) s = s.replace(/^\/+/, '');
      return i < parts.length - 1 ? s.replace(/\/+$/, '') : s;
    })
    .join('/');
}
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const ev = (name, extra) => ({ name, timeout: 5, ...extra });

const TOOLS = [
  {
    slug: 'claude-code',
    name: 'Claude Code',
    shape: 'claude',
    configDir: (home, env) => env.CLAUDE_CONFIG_DIR || joinPath(home, '.claude'),
    configPath(home, env) {
      return joinPath(this.configDir(home, env), 'settings.json');
    },
    detect(home, env) {
      return isDir(this.configDir(home, env));
    },
    events: [
      ev('SessionStart'),
      ev('UserPromptSubmit'),
      ev('Notification', { matcher: 'permission_prompt' }),
      ev('Stop'),
      ev('StopFailure'),
      ev('Interrupt'),
      ev('SessionEnd'),
    ],
  },
  {
    slug: 'codex',
    name: 'Codex',
    shape: 'codex',
    configDir: (home, env) => env.CODEX_HOME || joinPath(home, '.codex'),
    configPath(home, env) {
      return joinPath(this.configDir(home, env), 'hooks.json');
    },
    detect(home, env) {
      return isDir(this.configDir(home, env));
    },
    events: [ev('SessionStart'), ev('UserPromptSubmit'), ev('PermissionRequest'), ev('Stop'), ev('SessionEnd', { timeout: 3 })],
  },
  {
    slug: 'antigravity',
    name: 'Antigravity',
    shape: 'antigravity',
    configPath: (home) => joinPath(home, '.gemini', 'config', 'hooks.json'),
    // ~/.gemini/config 는 hook을 처음 넣기 전에는 없을 수 있다
    detect: (home) => ['antigravity', 'antigravity-cli', 'antigravity-ide', 'config'].some((d) => isDir(joinPath(home, '.gemini', d))),
    events: [ev('SessionStart'), ev('PreInvocation'), ev('Stop')],
  },
];

// ---------- 공통 ----------

const LOG_MAX = 256 * 1024;
const LOG_KEEP = 128 * 1024;
const STDIN_MAX = 1024 * 1024;
const STDIN_WAIT_MS = 500;
const MARK_STALE_MS = 3 * 60 * 60 * 1000; // 서버의 "확인 필요" 기준과 같음

function appDir(env) {
  if (env.BINY_AI_DIR) return env.BINY_AI_DIR;
  if (env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'BinyAI');
  return path.join(os.homedir(), '.biny-ai');
}

// 오류만 남긴다. 토큰·입력 원문은 넘기지 않는다.
function log(dir, msg) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'agent.log');
    fs.appendFileSync(file, `${new Date().toISOString()} ${msg}\n`);
    if (fs.statSync(file).size > LOG_MAX) {
      const buf = fs.readFileSync(file);
      fs.writeFileSync(file, buf.subarray(buf.length - LOG_KEEP));
    }
  } catch {
    // 기록 실패도 hook을 막지 않는다
  }
}

function readConfig(dir) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (typeof c.server !== 'string' || typeof c.token !== 'string' || typeof c.deviceId !== 'number') throw new Error('config.json 형식이 올바르지 않음');
  return c;
}

// 임시 이름으로 쓰고 바꿔 끼운다(읽는 쪽이 반쯤 쓴 파일을 보지 않게).
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// ---------- hook 입력 → 대기열 ----------

function readStdin(stream, maxBytes = STDIN_MAX, waitMs = STDIN_WAIT_MS) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onEnd);
      if (typeof stream.pause === 'function') stream.pause();
      resolve(result);
    };
    const text = () => Buffer.concat(chunks).toString('utf8');
    const onData = (c) => {
      size += c.length;
      if (size > maxBytes) return finish({ text: null, reason: 'too-large' });
      chunks.push(c);
    };
    const onEnd = () => finish({ text: text() });
    const timer = setTimeout(() => {
      const t = text();
      let ok = false;
      try {
        JSON.parse(t);
        ok = true;
      } catch {
        ok = false;
      }
      finish({ text: ok ? t : null, reason: 'timeout' });
    }, waitMs);
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onEnd);
  });
}

const markPath = (stateDir, conversationId) =>
  path.join(stateDir, `ag-${crypto.createHash('sha256').update(conversationId).digest('hex').slice(0, 16)}.json`);

function readMark(stateDir, conversationId, now) {
  try {
    const m = JSON.parse(fs.readFileSync(markPath(stateDir, conversationId), 'utf8'));
    return now.getTime() - Date.parse(m.createdAt) < MARK_STALE_MS;
  } catch {
    return false;
  }
}

function clearMark(stateDir, conversationId) {
  try {
    fs.unlinkSync(markPath(stateDir, conversationId));
  } catch {
    // 없으면 그만
  }
}

// 대기열 쓰기가 성공한 뒤에만 부른다.
function markStarted(stateDir, conversationId, now) {
  fs.mkdirSync(stateDir, { recursive: true });
  writeAtomic(markPath(stateDir, conversationId), JSON.stringify({ createdAt: now.toISOString() }));
}

const str = (v) => (typeof v === 'string' && v ? v : undefined);

function buildEvent(tool, event, input, config, now, uuid, seq, stateDir) {
  const def = TOOLS.find((t) => t.slug === tool);
  if (!def || !def.events.some((e) => e.name === event)) return null;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const sessionId = str(input.session_id) || str(input.conversationId);
  if (!sessionId) return null;
  const cwd = str(input.cwd) || (Array.isArray(input.workspacePaths) ? str(input.workspacePaths[0]) : undefined);

  if (tool === 'antigravity') {
    const root = str(input.rootConversationId);
    if (root && root !== sessionId) return null; // 하위 에이전트
    if (event === 'PreInvocation' && input.invocationNum !== 0 && readMark(stateDir, sessionId, now)) return null;
    if (event === 'SessionStart' || event === 'Stop') clearMark(stateDir, sessionId);
  }

  const item = {
    eventId: uuid(),
    tool,
    event,
    sessionId,
    at: now.toISOString(),
    seq: String(seq()).padStart(20, '0'),
    target: { server: config.server, deviceId: config.deviceId },
  };
  if (cwd) item.cwd = cwd;
  const reason = str(input.terminationReason);
  if (tool === 'antigravity' && event === 'Stop' && reason) item.terminationReason = reason.slice(0, 40);
  return item;
}

function enqueue(dir, item) {
  const q = path.join(dir, 'queue');
  fs.mkdirSync(q, { recursive: true });
  const ms = String(Date.parse(item.at)).padStart(13, '0');
  const file = path.join(q, `${ms}-${item.seq}-${item.eventId}.json`);
  writeAtomic(file, JSON.stringify(item));
  return file;
}

function spawnFlush(dir) {
  try {
    const child = spawn(process.execPath, [__filename, '--flush'], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', (e) => log(dir, `전송 프로세스 실행 실패: ${e.message}`));
    child.unref();
  } catch (e) {
    log(dir, `전송 프로세스 실행 실패: ${e.message}`);
  }
}

async function runHook(dir, tool, event) {
  let config;
  try {
    config = readConfig(dir);
  } catch (e) {
    log(dir, `config.json을 읽을 수 없음: ${e.message}`);
    return;
  }
  const { text, reason } = await readStdin(process.stdin);
  if (text === null) {
    log(dir, `${tool} ${event}: 입력을 버림(${reason})`);
    return;
  }
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    log(dir, `${tool} ${event}: 입력이 JSON이 아님(${Buffer.byteLength(text)}바이트)`);
    return;
  }
  const now = new Date();
  const stateDir = path.join(dir, 'state');
  const item = buildEvent(tool, event, input, config, now, crypto.randomUUID, process.hrtime.bigint, stateDir);
  if (!item) return;
  enqueue(dir, item);
  if (tool === 'antigravity' && event === 'PreInvocation') markStarted(stateDir, item.sessionId, now);
  spawnFlush(dir);
}

// ---------- 전송 ----------

const QUEUE_MAX = 500;
const BATCH = 20;
const MAX_ROUNDS = 10;
const LOCK_STALE_MS = 60 * 1000;
const STATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SENT_FIELDS = ['eventId', 'tool', 'event', 'sessionId', 'at', 'remote', 'branch', 'terminationReason'];

// 서버 server/src/projects/remote.ts 와 같은 규칙(테스트가 결과를 비교한다).
function normalizeRemote(url) {
  const s = String(url).trim();
  if (!s || /\s/.test(s)) return null;
  let host;
  let p;
  const scp = /^(?:[^@/]+@)?([A-Za-z0-9.-]+):(?!\/\/)([^\s]+)$/.exec(s);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    if (!['http:', 'https:', 'ssh:', 'git:'].includes(u.protocol)) return null;
    host = u.hostname;
    p = u.pathname;
  } else if (scp && !/^\d+$/.test(scp[2].split('/')[0])) {
    host = scp[1];
    p = scp[2];
  } else if (/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}\//.test(s)) {
    const i = s.indexOf('/');
    host = s.slice(0, i);
    p = s.slice(i);
  } else {
    return null;
  }
  const parts = p
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);
  if (!host.includes('.') || parts.length < 2) return null;
  if (parts.some((x) => !/^[A-Za-z0-9._-]+$/.test(x))) return null;
  return `${host}/${parts.join('/')}`.toLowerCase();
}

const lockPath = (dir) => path.join(dir, 'flush.lock');
const hook = (deps, name) => deps.hooks && typeof deps.hooks[name] === 'function' && deps.hooks[name]();
const setMtime = (file, ms) => fs.utimesSync(file, ms / 1000, ms / 1000);

function lockOwner(dir) {
  try {
    return JSON.parse(fs.readFileSync(lockPath(dir), 'utf8')).owner || null;
  } catch {
    return null;
  }
}

function isStale(file, deps) {
  return deps.now() - fs.statSync(file).mtimeMs > LOCK_STALE_MS;
}

// 잠금: 내용을 다 쓴 임시 파일을 link로 건다(이미 있으면 실패 = 원자적).
// 수정 시각이 60초 넘게 그대로이고 주인이 죽었거나 내용을 못 읽으면 회수한다.
function acquireLock(dir, deps) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = lockPath(dir);
  const owner = deps.ownerId();
  const tmp = `${lock}.${owner}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, owner, createdAt: new Date(deps.now()).toISOString() }));
  setMtime(tmp, deps.now());
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.linkSync(tmp, lock);
        return owner;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      try {
        if (!isStale(lock, deps)) return null;
        let pid = null;
        try {
          pid = JSON.parse(fs.readFileSync(lock, 'utf8')).pid;
        } catch {
          pid = null; // 비었거나 깨짐: 오래됐으므로 버려진 것
        }
        if (typeof pid === 'number' && deps.pidAlive(pid)) return null;
        const stale = `${lock}.stale-${owner}`;
        fs.renameSync(lock, stale); // 동시에 회수해도 한 프로세스만 성공
        hook(deps, 'afterReclaimRename');
        if (isStale(stale, deps)) {
          fs.unlinkSync(stale);
        } else {
          // 그 사이 다른 프로세스가 새로 건 잠금을 옮겼다: 되돌리고 물러난다
          try {
            fs.linkSync(stale, lock);
          } catch {
            // 이미 다른 잠금이 있으면 원래 주인은 소유 확인에서 멈춘다
          }
          fs.unlinkSync(stale);
          return null;
        }
      } catch (e) {
        if (e.code !== 'ENOENT') throw e; // 다른 프로세스가 먼저 치움: 다시 시도
      }
    }
    return null;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // 없음
    }
  }
}

// 아직 내 잠금이면 수정 시각만 갱신하고 true
function touchLock(dir, owner, deps) {
  if (lockOwner(dir) !== owner) return false;
  try {
    setMtime(lockPath(dir), deps.now());
    return true;
  } catch {
    return false;
  }
}

function releaseLock(dir, owner) {
  if (lockOwner(dir) !== owner) return;
  try {
    fs.unlinkSync(lockPath(dir));
  } catch {
    // 이미 없음
  }
}

const listQueue = (dir) => {
  try {
    return fs
      .readdirSync(path.join(dir, 'queue'))
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
};

function status(dir) {
  let orphaned = 0;
  try {
    orphaned = fs.readdirSync(path.join(dir, 'queue-orphaned')).filter((f) => f.endsWith('.json')).length;
  } catch {
    orphaned = 0;
  }
  return { queued: listQueue(dir).length, orphaned };
}

const unlinkQuiet = (file) => {
  try {
    fs.unlinkSync(file);
  } catch {
    // 이미 없음(다른 전송 프로세스가 보냈음)
  }
};

function gitInfo(deps, cwd, cache) {
  if (cache.has(cwd)) return cache.get(cwd);
  const run = (args) => {
    try {
      const out = deps.git(cwd, args);
      return typeof out === 'string' ? out.trim() : null;
    } catch {
      return null;
    }
  };
  const info = {};
  const r = run(['remote', 'get-url', 'origin']);
  const remote = r ? normalizeRemote(r) : null;
  if (remote) info.remote = remote;
  const b = run(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (b && b !== 'HEAD') info.branch = b.slice(0, 200);
  cache.set(cwd, info);
  return info;
}

async function sendOne(config, deps, item) {
  const body = {};
  for (const k of SENT_FIELDS) if (item[k] !== undefined) body[k] = item[k];
  try {
    const res = await deps.fetch(`${config.server.replace(/\/+$/, '')}/api/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    return res.status;
  } catch {
    return 'network';
  }
}

async function flush(dir, config, deps) {
  const result = { sent: 0, dropped: 0, orphaned: 0, stoppedBy: null };
  const owner = acquireLock(dir, deps);
  if (!owner) return { ...result, stoppedBy: 'locked' };
  const q = path.join(dir, 'queue');
  const cache = new Map();
  let rounds = 0;
  try {
    while (rounds < MAX_ROUNDS && result.stoppedBy === null) {
      let files = listQueue(dir);
      if (files.length === 0) break;
      rounds++;
      if (files.length > QUEUE_MAX) {
        const over = files.slice(0, files.length - QUEUE_MAX);
        for (const f of over) unlinkQuiet(path.join(q, f));
        result.dropped += over.length;
        log(dir, `대기열 한도 ${QUEUE_MAX}건을 넘어 오래된 이벤트 ${over.length}건을 버림`);
        files = files.slice(over.length);
      }
      for (let i = 0; i < files.length && result.stoppedBy === null; i += BATCH) {
        const batch = [];
        for (const f of files.slice(i, i + BATCH)) {
          const file = path.join(q, f);
          let item;
          try {
            item = JSON.parse(fs.readFileSync(file, 'utf8'));
          } catch (e) {
            if (e.code === 'ENOENT') continue;
            unlinkQuiet(file);
            result.dropped++;
            log(dir, `읽을 수 없는 대기열 파일을 버림: ${f}`);
            continue;
          }
          const t = item.target || {};
          if (t.server !== config.server || t.deviceId !== config.deviceId) {
            fs.mkdirSync(path.join(dir, 'queue-orphaned'), { recursive: true });
            try {
              fs.renameSync(file, path.join(dir, 'queue-orphaned', f));
              result.orphaned++;
              log(dir, '보낼 곳이 지금 설정과 다른 이벤트 1건을 queue-orphaned로 옮김');
            } catch {
              // 이미 옮겨짐
            }
            continue;
          }
          if (!item.gitDone) {
            if (item.cwd) Object.assign(item, gitInfo(deps, item.cwd, cache));
            delete item.cwd;
            item.gitDone = true;
            try {
              writeAtomic(file, JSON.stringify(item));
            } catch {
              // 다른 전송 프로세스가 이미 보내고 지웠다
            }
          }
          batch.push({ file, item });
        }
        for (const { file, item } of batch) {
          if (!touchLock(dir, owner, deps)) {
            result.stoppedBy = 'lost';
            log(dir, '전송 잠금을 잃어 멈춤');
            return result;
          }
          const code = await sendOne(config, deps, item);
          if (code === 200 || code === 202) {
            unlinkQuiet(file);
            result.sent++;
          } else if (code === 400) {
            unlinkQuiet(file);
            result.dropped++;
            log(dir, `서버가 이벤트를 거절함(400): ${item.tool} ${item.event}`);
          } else if (code === 401) {
            result.stoppedBy = 401;
            log(dir, '토큰이 폐기되었거나 올바르지 않음(401). 설정 화면에서 기기를 확인하고 다시 설치하세요');
            break;
          } else {
            result.stoppedBy = 'retry';
            log(dir, `전송 실패(${code}). 다음 hook 때 다시 보냄`);
            break;
          }
        }
      }
    }
  } finally {
    if (result.stoppedBy !== 'lost') releaseLock(dir, owner);
  }
  hook(deps, 'afterRelease');
  if (result.stoppedBy === null && listQueue(dir).length > 0) deps.spawnFollowUp();
  return result;
}

function cleanState(dir) {
  const st = path.join(dir, 'state');
  try {
    for (const f of fs.readdirSync(st)) {
      const file = path.join(st, f);
      if (Date.now() - fs.statSync(file).mtimeMs > STATE_MAX_AGE_MS) unlinkQuiet(file);
    }
  } catch {
    // 폴더 없음
  }
}

function realDeps(dir) {
  return {
    fetch: (...a) => fetch(...a),
    git: (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8'),
    now: () => Date.now(),
    pidAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return e.code === 'EPERM';
      }
    },
    ownerId: () => crypto.randomUUID(),
    spawnFollowUp: () => spawnFlush(dir),
  };
}

async function runFlush(dir) {
  let config;
  try {
    config = readConfig(dir);
  } catch (e) {
    log(dir, `config.json을 읽을 수 없음: ${e.message}`);
    return;
  }
  cleanState(dir);
  await flush(dir, config, realDeps(dir));
}

function finishHook() {
  process.stdout.write('{}', () => process.exit(0));
}

async function main(argv) {
  const args = argv.slice(2);
  const dir = appDir(process.env);
  if (args[0] === '--biny-ai') {
    try {
      await runHook(dir, args[1], args[2]);
    } catch (e) {
      log(dir, `hook 처리 오류: ${e && e.message}`);
    }
    finishHook();
    return;
  }
  if (args[0] === '--flush') {
    try {
      await runFlush(dir);
    } catch (e) {
      log(dir, `전송 오류: ${e && e.message}`);
    }
    return;
  }
  if (args[0] === '--status') {
    const st = status(dir);
    console.log(`보내지 못한 이벤트 ${st.queued}건, 보관(다른 기기·서버용) ${st.orphaned}건`);
    return;
  }
}

module.exports = { TOOLS, joinPath, appDir, log, readStdin, buildEvent, markStarted, enqueue, normalizeRemote, acquireLock, releaseLock, flush, status, main };
if (require.main === module) main(process.argv);
