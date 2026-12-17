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
// 테스트가 파일 오류(EBUSY 등)를 넣을 수 있게 fs 함수 일부를 deps.fs로 바꿀 수 있다
const op = (deps, name) => (deps && deps.fs && deps.fs[name]) || fs[name];
const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
const GUARD_STALE_MS = 10 * 1000;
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

// 수정 시각이 60초 넘게 그대로이고, 주인이 죽었거나 내용을 읽을 수 없는 잠금
function abandoned(lock, deps) {
  if (!isStale(lock, deps)) return false;
  let pid = null;
  try {
    pid = JSON.parse(fs.readFileSync(lock, 'utf8')).pid;
  } catch (e) {
    if (e.code === 'ENOENT') throw e;
    pid = null; // 비었거나 깨짐: 오래됐으므로 버려진 것
  }
  return !(typeof pid === 'number' && deps.pidAlive(pid));
}

// 회수용 배타 잠금. 10초 넘게 남아 있고 주인이 죽었거나 내용을 못 읽으면, 회수 중에 죽은 것으로 보고
// 치운 뒤 바로 다시 시도한다(검수 J-01).
// 치울 권리는 그 죽은 잠금(내용·수정 시각)마다 표식 파일을 wx로 먼저 만든 한 프로세스에만 있다.
// 죽은 주인은 풀 수 없으므로, 표식을 가진 프로세스가 내용을 다시 확인하고 지우는 사이에 그 파일이
// 다른 것으로 바뀌지 않는다. 남이 새로 건 잠금은 옮기지도 지우지도 않는다(검수 K-01).
// 표식에는 주인을 적는다. 지우는 데 실패하면 내 표식을 치우고, 표식 주인이 죽었으면(10초 넘었고
// 프로세스가 없음. 주인을 읽을 수 없으면 10분) 다음 단계 표식(-1, -2 …)을 wx로 먼저 만든 한 프로세스가 넘겨받는다(검수 L-01·M-01).
const MARKER_MAX_AGE_MS = 10 * 60 * 1000;
const MARKER_STEPS = 5;

// 이 죽은 배타 잠금을 치울 표식을 잡는다. 잡은 표식 경로, 또는 null(다른 프로세스가 처리 중).
function takeMarker(base, mine, deps) {
  for (let step = 0; step < MARKER_STEPS; step++) {
    const marker = `${base}-${step}`;
    try {
      fs.writeFileSync(marker, mine, { flag: 'wx' });
      return marker;
    } catch (e) {
      if (e.code !== 'EEXIST') return null;
    }
    let age;
    let text;
    try {
      age = deps.now() - fs.statSync(marker).mtimeMs;
      text = fs.readFileSync(marker, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null; // 주인이 막 끝냈다: 이번에는 물러난다
      return null;
    }
    if (age <= GUARD_STALE_MS) return null;
    let pid = null;
    try {
      pid = JSON.parse(text).pid;
    } catch {
      pid = null;
    }
    // 주인이 살아 있으면 시간과 관계없이 넘겨받지 않는다(멈췄다 재개한 주인이 남의 것을 지우지 않게, 검수 M-01).
    // 주인을 읽을 수 없는 표식만 10분 뒤 넘겨받는다.
    if (typeof pid === 'number') {
      if (deps.pidAlive(pid)) return null;
    } else if (age <= MARKER_MAX_AGE_MS) return null;
    // 주인이 죽은 표식: 다음 단계로 넘겨받기를 시도한다(지우지 않으므로 다른 넘겨받기와 겹치지 않음)
  }
  return null;
}

function takeGuard(guard, mine, owner, deps) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.writeFileSync(guard, mine, { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return false;
    }
    let seen;
    let mtime;
    try {
      mtime = fs.statSync(guard).mtimeMs;
      if (deps.now() - mtime <= GUARD_STALE_MS) return false;
      seen = fs.readFileSync(guard, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      return false;
    }
    hook(deps, 'afterGuardSeen');
    let pid = null;
    try {
      pid = JSON.parse(seen).pid;
    } catch {
      pid = null;
    }
    if (typeof pid === 'number' && deps.pidAlive(pid)) return false;
    const base = `${guard}.clear-${sha256(Buffer.from(`${mtime}\n${seen}`)).slice(0, 16)}`;
    const marker = takeMarker(base, mine, deps);
    if (!marker) return false; // 다른 프로세스가 이 잠금을 치우는 중이거나 이미 치웠다
    hook(deps, 'afterMarker');
    let cur;
    try {
      cur = fs.readFileSync(guard, 'utf8');
    } catch (e) {
      unlinkQuiet(marker);
      if (e.code === 'ENOENT') continue;
      return false;
    }
    if (cur !== seen) {
      unlinkQuiet(marker); // 이미 다른 것으로 바뀜: 건드리지 않는다
      return false;
    }
    try {
      op(deps, 'unlinkSync')(guard);
    } catch (e) {
      if (e.code !== 'ENOENT') {
        unlinkQuiet(marker); // 지우지 못함: 내 표식을 치워 다음 프로세스가 다시 시도하게 한다
        return false;
      }
    }
    // 그 죽은 잠금은 다시 나타나지 않으므로 표식을 치워도 다른 프로세스가 남의 잠금을 지우지 않는다
    unlinkQuiet(marker);
  }
  return false;
}

// 오래된 표식 파일 정리(배타 잠금을 쥐고 있을 때만)
function cleanMarkers(dir, deps) {
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.startsWith('flush.lock.reclaim.clear-')) continue;
      const file = path.join(dir, f);
      if (deps.now() - fs.statSync(file).mtimeMs > MARKER_MAX_AGE_MS) unlinkQuiet(file);
    }
  } catch {
    // 정리는 다음 기회에
  }
}

// 내가 건 배타 잠금일 때만 푼다
function releaseGuard(guard, mine) {
  try {
    if (fs.readFileSync(guard, 'utf8') === mine) fs.unlinkSync(guard);
  } catch {
    // 이미 없음
  }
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
        if (!abandoned(lock, deps)) return null;
        hook(deps, 'beforeReclaim');
        // 회수는 별도 배타 잠금 안에서만 한다. 판단과 이동 사이에 다른 프로세스가 회수해
        // 새로 건 잠금을 옮기는 일을 막는다(검수 I-02).
        const guard = `${lock}.reclaim`;
        const mine = JSON.stringify({ pid: process.pid, owner });
        if (!takeGuard(guard, mine, owner, deps)) return null;
        try {
          cleanMarkers(dir, deps);
          if (!abandoned(lock, deps)) return null; // 배타 잠금 안에서 다시 확인
          const stale = `${lock}.stale-${owner}`;
          op(deps, 'renameSync')(lock, stale);
          hook(deps, 'afterReclaimRename');
          if (isStale(stale, deps)) {
            fs.unlinkSync(stale);
          } else {
            try {
              fs.linkSync(stale, lock);
            } catch {
              // 이미 다른 잠금이 있으면 원래 주인은 소유 확인에서 멈춘다
            }
            fs.unlinkSync(stale);
            return null;
          }
        } finally {
          releaseGuard(guard, mine);
        }
      } catch (e) {
        if (BUSY.includes(e.code)) return null; // Windows에서 다른 프로세스가 잠금 파일을 잡고 있음: 경합으로 본다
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

// 보낸(또는 버릴) 대기열 파일을 지운다. 이미 없으면 성공, 지우지 못하면 false.
function removeQueued(deps, file) {
  try {
    op(deps, 'unlinkSync')(file);
    return true;
  } catch (e) {
    return e.code === 'ENOENT';
  }
}

// 원격 주소로 읽을 수 있는 형식만(scheme://... 또는 [user@]host:path). 상대 경로는 보내지 않는다(검수 I-08).
const looksLikeRemote = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(?:[^@/\s]+@)?[A-Za-z0-9.-]+:(?!\/\/)/.test(s);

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
  const remote = r && looksLikeRemote(r) ? normalizeRemote(r) : null;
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
  let rounds = 0;
  try {
    while (rounds < MAX_ROUNDS && result.stoppedBy === null) {
      let files = listQueue(dir);
      if (files.length === 0) break;
      rounds++;
      const cache = new Map(); // 바퀴마다 새로: 전송 중에 바뀐 브랜치를 다음 이벤트에 반영(검수 I-06)
      if (files.length > QUEUE_MAX) {
        const over = files.slice(0, files.length - QUEUE_MAX);
        let removed = 0;
        for (const f of over) {
          if (!removeQueued(deps, path.join(q, f))) break;
          removed++;
        }
        result.dropped += removed;
        if (removed > 0) log(dir, `대기열 한도 ${QUEUE_MAX}건을 넘어 오래된 이벤트 ${removed}건을 버림`);
        if (removed < over.length) {
          result.stoppedBy = 'retry'; // 지우지 못함: 같은 일을 되풀이하지 않게 멈춘다(검수 J-02)
          log(dir, '한도를 넘은 대기열 파일을 지우지 못해 멈춤');
          break;
        }
        files = files.slice(over.length);
      }
      for (let i = 0; i < files.length && result.stoppedBy === null; i += BATCH) {
        const batch = [];
        for (const f of files.slice(i, i + BATCH)) {
          const file = path.join(q, f);
          let text;
          try {
            text = op(deps, 'readFileSync')(file, 'utf8');
          } catch (e) {
            if (e.code === 'ENOENT') continue; // 다른 전송 프로세스가 보냈음
            result.stoppedBy = 'retry'; // 지금 읽을 수 없을 뿐: 버리지 않고 다음에 다시
            log(dir, `대기열 파일을 읽지 못해 멈춤(${e.code}). 다음 hook 때 다시 보냄`);
            break;
          }
          let item;
          try {
            item = JSON.parse(text);
          } catch {
            if (!removeQueued(deps, file)) {
              result.stoppedBy = 'retry';
              log(dir, '깨진 대기열 파일을 지우지 못해 멈춤');
              break;
            }
            result.dropped++;
            log(dir, `읽을 수 없는 대기열 파일을 버림: ${f}`);
            continue;
          }
          const t = item.target || {};
          if (t.server !== config.server || t.deviceId !== config.deviceId) {
            fs.mkdirSync(path.join(dir, 'queue-orphaned'), { recursive: true });
            try {
              op(deps, 'renameSync')(file, path.join(dir, 'queue-orphaned', f));
              result.orphaned++;
              log(dir, '보낼 곳이 지금 설정과 다른 이벤트 1건을 queue-orphaned로 옮김');
            } catch (e) {
              if (e.code !== 'ENOENT') {
                // 옮기지 못함: 되풀이하지 않게 멈추고 후속 전송도 띄우지 않는다(검수 J-02)
                result.stoppedBy = 'retry';
                log(dir, `다른 기기용 대기열 파일을 옮기지 못해 멈춤(${e.code})`);
                break;
              }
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
          if (code === 200 || code === 202 || code === 400) {
            if (code === 400) {
              result.dropped++;
              log(dir, `서버가 이벤트를 거절함(400): ${item.tool} ${item.event}`);
            } else result.sent++;
            // 지우지 못한 파일을 다시 보내며 도는 일을 막는다. 후속 전송도 띄우지 않는다(검수 I-03).
            if (!removeQueued(deps, file)) {
              result.stoppedBy = 'retry';
              log(dir, '보낸 이벤트 파일을 지우지 못해 멈춤. 다음 hook 때 다시 확인함');
              break;
            }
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

// ---------- hook 설정 병합·제거 ----------

const MARKER = ' --biny-ai ';
const AG_GROUP = 'biny-ai';
const OURS_RE = /^node "[^"]+\/aidash-report\.cjs" --biny-ai (\S+) (\S+)$/;
const toolDef = (slug) => TOOLS.find((t) => t.slug === slug);

function hookCommand(scriptPath, tool, event) {
  return `node "${String(scriptPath).replace(/\\/g, '/')}"${MARKER}${tool} ${event}`;
}

// 'exact' = 우리가 만든 모양 그대로, 'modified' = 표식은 있지만 사용자가 고침
function isOurs(command, tool, event) {
  if (typeof command !== 'string' || !command.includes(MARKER.trim())) return false;
  const m = OURS_RE.exec(command);
  if (m && m[1] === tool && (event === undefined || m[2] === event)) return 'exact';
  return 'modified';
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const clone = (v) => JSON.parse(JSON.stringify(v));

function readFileOrNull(p) {
  try {
    return fs.readFileSync(p);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
const parseJson = (buf) => JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));

// 구조가 우리가 아는 모양인지. 아니면 그 도구는 건드리지 않는다.
function validShape(shape, root) {
  if (!isObj(root)) return false;
  const handlersOk = (arr) => Array.isArray(arr) && arr.every(isObj);
  if (shape === 'antigravity') {
    const g = root[AG_GROUP];
    if (g === undefined) return true;
    // Antigravity 화면에서 묶음을 끄고 켜면 enabled 불리언이 생긴다(검수 A-I-01)
    return isObj(g) && Object.entries(g).every(([k, v]) => (k === 'enabled' ? typeof v === 'boolean' : handlersOk(v)));
  }
  if (root.hooks === undefined) return true;
  if (!isObj(root.hooks)) return false;
  return Object.values(root.hooks).every((groups) => Array.isArray(groups) && groups.every((g) => isObj(g) && handlersOk(g.hooks)));
}

// 이벤트 하나의 손잡이(handler) 목록들을 돌려준다: [{ list, group? }]
function handlerLists(shape, container, event) {
  const arr = container[event];
  if (!Array.isArray(arr)) return [];
  if (shape === 'antigravity') return [{ list: arr }];
  return arr.map((g) => ({ list: g.hooks, group: g }));
}

function mergeInstall(def, root, scriptPath) {
  const shape = def.shape;
  const changes = [];
  const notes = [];
  let container;
  if (shape === 'antigravity') container = root[AG_GROUP] = isObj(root[AG_GROUP]) ? root[AG_GROUP] : {};
  else container = root.hooks = isObj(root.hooks) ? root.hooks : {};
  for (const ev of def.events) {
    const handler = { type: 'command', command: hookCommand(scriptPath, def.slug, ev.name), timeout: ev.timeout };
    if (!Array.isArray(container[ev.name])) container[ev.name] = [];
    const arr = container[ev.name];
    let found = false;
    let moved = false;
    const emptied = new Set(); // 우리가 항목을 빼서 비게 된 묶음만 지운다(사용자의 빈 묶음은 남김)
    for (const { list, group } of handlerLists(shape, container, ev.name)) {
      for (let i = list.length - 1; i >= 0; i--) {
        const kind = isOurs(list[i].command, def.slug, ev.name);
        if (kind === 'modified') notes.push(`${ev.name}: 사용자가 고친 BINY 항목은 그대로 둡니다`);
        if (kind !== 'exact') continue;
        const wrongMatcher = !!group && ev.matcher !== undefined && group.matcher !== ev.matcher;
        if (found || (wrongMatcher && list.length > 1)) {
          // 중복이거나, 사용자 항목과 같은 묶음에 있어 matcher를 바꿀 수 없음: 빼서 따로 넣는다
          list.splice(i, 1);
          if (group) emptied.add(group);
          if (!found) moved = true;
          continue;
        }
        found = true;
        if (JSON.stringify(list[i]) !== JSON.stringify(handler) || wrongMatcher) changes.push(`${ev.name} 갱신`);
        list[i] = handler;
        if (wrongMatcher) group.matcher = ev.matcher; // 우리 항목만 있는 묶음
      }
    }
    if (shape !== 'antigravity') {
      for (let i = arr.length - 1; i >= 0; i--) if (emptied.has(arr[i]) && arr[i].hooks.length === 0) arr.splice(i, 1);
    }
    if (!found) {
      if (shape === 'antigravity') arr.push(handler);
      else arr.push(ev.matcher !== undefined ? { matcher: ev.matcher, hooks: [handler] } : { hooks: [handler] });
      changes.push(moved ? `${ev.name} 갱신` : `${ev.name} 추가`);
    }
  }
  return { changes, notes: [...new Set(notes)] };
}

// original: 설치 전 내용(백업). 원래 있던 빈 hooks·빈 배열은 남긴다.
function mergeUninstall(shape, tool, root, original) {
  const notes = [];
  const pick = (r) => (isObj(r) ? (shape === 'antigravity' ? r[AG_GROUP] : r.hooks) : undefined);
  const container = pick(root);
  const origContainer = pick(original);
  if (!isObj(container)) return { removed: 0, notes };
  let removed = 0;
  for (const event of Object.keys(container)) {
    const arr = container[event];
    if (!Array.isArray(arr)) continue;
    let touched = false;
    for (const { list, group } of handlerLists(shape, container, event)) {
      for (let i = list.length - 1; i >= 0; i--) {
        const kind = isOurs(list[i].command, tool);
        if (kind === 'modified') notes.push(`${event}: 사용자가 고친 BINY 항목은 지우지 않았습니다`);
        if (kind !== 'exact') continue;
        list.splice(i, 1);
        removed++;
        touched = true;
        if (group && list.length === 0) group.__empty = true;
      }
    }
    if (!touched) continue;
    if (shape !== 'antigravity') {
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i].__empty) arr.splice(i, 1);
    }
    if (arr.length === 0 && !(isObj(origContainer) && Array.isArray(origContainer[event]))) delete container[event];
  }
  const left = Object.keys(container).filter((k) => !(shape === 'antigravity' && k === 'enabled'));
  if (removed > 0 && origContainer === undefined && left.length === 0) {
    if (shape === 'antigravity') delete root[AG_GROUP];
    else delete root.hooks;
  }
  return { removed, notes: [...new Set(notes)] };
}

const toText = (obj) => `${JSON.stringify(obj, null, 2)}\n`;
const planKey = (tool, p) => `${tool}|${p}`;

function planInstall(home, env, scriptPath) {
  return TOOLS.map((def) => {
    const p = def.configPath(home, env);
    const plan = { tool: def.slug, name: def.name, path: p, status: 'skip-missing', before: null, after: null, sha256: null, changes: [], notes: [] };
    if (!def.detect(home, env)) return plan;
    const buf = readFileOrNull(p);
    plan.sha256 = buf ? sha256(buf) : null;
    let root = {};
    if (buf) {
      try {
        root = parseJson(buf);
      } catch {
        root = undefined;
      }
      if (!validShape(def.shape, root)) return { ...plan, status: 'skip-invalid' };
      plan.before = buf.toString('utf8');
    }
    const original = clone(root);
    const after = clone(root);
    const { changes, notes } = mergeInstall(def, after, scriptPath);
    plan.notes = notes;
    if (def.slug === 'codex') {
      const toml = readFileOrNull(joinPath(def.configDir(home, env), 'config.toml'));
      if (toml && /^\s*\[hooks[\].]/m.test(toml.toString('utf8')))
        plan.notes.push('config.toml에도 [hooks]가 있습니다. Codex가 두 곳을 모두 읽고 시작할 때 경고합니다');
    }
    if (JSON.stringify(original) === JSON.stringify(after)) return { ...plan, status: 'unchanged' };
    return { ...plan, status: 'change', after: toText(after), changes };
  });
}

function stamp(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

// 기록이 깨졌으면 "설치한 것 없음"으로 보지 않고 멈춘다. 아니면 제거가 hook을 남긴 채 파일만 지운다(검수 I-05).
function readState(appDirPath) {
  const buf = readFileOrNull(path.join(appDirPath, 'install-state.json'));
  if (buf === null) return { tools: {} };
  try {
    const st = JSON.parse(buf.toString('utf8'));
    if (isObj(st) && isObj(st.tools)) return st;
  } catch {
    // 아래에서 알림
  }
  throw new Error(`install-state.json을 읽을 수 없습니다(${path.join(appDirPath, 'install-state.json')}). 설정 파일은 그대로 두었습니다. backup 폴더의 원본을 확인하세요`);
}

function assertUnchanged(plan) {
  const buf = readFileOrNull(plan.path);
  if ((buf ? sha256(buf) : null) !== plan.sha256) throw new Error(`설정 파일이 바뀌었습니다: ${plan.path}`);
}

// 도구마다 설정을 바꾸기 전에 설치 기록부터 저장한다. 중간에 실패해도 이미 바꾼 도구는 제거할 수 있다.
function applyInstall(plans, appDirPath, now, write = writeAtomic) {
  const todo = plans.filter((p) => p.status === 'change');
  for (const plan of todo) assertUnchanged(plan);
  fs.mkdirSync(appDirPath, { recursive: true });
  const state = readState(appDirPath);
  for (const plan of todo) {
    let backup = null;
    if (plan.before !== null) {
      const bdir = path.join(appDirPath, 'backup');
      fs.mkdirSync(bdir, { recursive: true });
      let name = `${plan.tool}-${stamp(now)}.json`;
      for (let i = 2; fs.existsSync(path.join(bdir, name)); i++) name = `${plan.tool}-${stamp(now)}-${i}.json`;
      fs.writeFileSync(path.join(bdir, name), readFileOrNull(plan.path));
      backup = name;
    }
    const key = planKey(plan.tool, plan.path);
    if (!state.tools[key]) {
      state.tools[key] = { tool: plan.tool, path: plan.path, existed: plan.before !== null, backup };
      writeAtomic(path.join(appDirPath, 'install-state.json'), toText(state));
    }
    fs.mkdirSync(path.dirname(plan.path), { recursive: true });
    write(plan.path, plan.after);
  }
}

function planUninstall(appDirPath) {
  const state = readState(appDirPath);
  return Object.values(state.tools).map((rec) => {
    const def = toolDef(rec.tool);
    const plan = { tool: rec.tool, name: def ? def.name : rec.tool, path: rec.path, status: 'skip-missing', before: null, after: null, sha256: null, changes: [], notes: [] };
    const buf = readFileOrNull(rec.path);
    if (!buf || !def) return plan;
    plan.sha256 = sha256(buf);
    let root;
    try {
      root = parseJson(buf);
    } catch {
      root = undefined;
    }
    if (!validShape(def.shape, root)) return { ...plan, status: 'skip-invalid' };
    plan.before = buf.toString('utf8');
    let original = {};
    if (rec.existed) {
      try {
        original = parseJson(fs.readFileSync(path.join(appDirPath, 'backup', rec.backup)));
      } catch {
        original = undefined; // 백업이 없으면 원래 모양을 모르므로 빈 것을 남긴다
      }
    }
    const { removed, notes } = mergeUninstall(def.shape, rec.tool, root, original === undefined ? root : original);
    plan.notes = notes;
    if (removed === 0) return { ...plan, status: 'unchanged' };
    plan.changes = [`BINY 항목 ${removed}개 삭제`];
    const deleteFile = !rec.existed && Object.keys(root).length === 0;
    return { ...plan, status: 'change', after: deleteFile ? null : toText(root) };
  });
}

function applyUninstall(plans) {
  const todo = plans.filter((p) => p.status === 'change');
  for (const plan of todo) assertUnchanged(plan);
  for (const plan of todo) {
    if (plan.after === null) unlinkQuiet(plan.path);
    else writeAtomic(plan.path, plan.after);
  }
}

const countOurs = (buf) => (buf ? (buf.toString('utf8').match(/--biny-ai /g) || []).length : 0);

// extra: 기록에 없더라도 확인할 지금의 설정 경로들([{ tool, path }]). 남은 항목만 센다.
function verifyUninstall(appDirPath, extra = []) {
  const state = readState(appDirPath);
  const recorded = new Set(Object.values(state.tools).map((rec) => rec.path));
  const others = extra
    .filter((x) => !recorded.has(x.path))
    .map((x) => ({ tool: x.tool, sameAsBackup: null, remaining: countOurs(readFileOrNull(x.path)) }))
    .filter((x) => x.remaining > 0);
  return Object.values(state.tools).map((rec) => {
    const buf = readFileOrNull(rec.path);
    const remaining = countOurs(buf);
    let same;
    if (!rec.existed) same = buf === null;
    else {
      try {
        const orig = parseJson(fs.readFileSync(path.join(appDirPath, 'backup', rec.backup)));
        same = buf !== null && JSON.stringify(sortKeys(parseJson(buf))) === JSON.stringify(sortKeys(orig));
      } catch {
        same = false;
      }
    }
    return { tool: rec.tool, sameAsBackup: same, remaining };
  }).concat(others);
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObj(v)) return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, sortKeys(v[k])]),
  );
}

const STATUS_TEXT = { 'skip-missing': '건너뜀(설치되지 않음)', 'skip-invalid': '건너뜀(설정 파일 형식을 알 수 없어 건드리지 않음)', unchanged: '변경 없음' };

function printPlans(plans) {
  for (const p of plans) {
    const head = `${p.name} (${p.path})`;
    if (p.status === 'change') console.log(`${head}: ${p.changes.join(', ')}`);
    else console.log(`${head}: ${STATUS_TEXT[p.status]}`);
    for (const n of p.notes) console.log(`  - ${n}`);
  }
}

function cliInstall(dir, args) {
  const dry = args.includes('--dry-run');
  const i = args.indexOf('--only');
  const only = i >= 0 && args[i + 1] ? args[i + 1].split(',') : null;
  const pendingPath = path.join(dir, 'pending-install.json');
  let plans = planInstall(os.homedir(), process.env, path.resolve(__filename));
  if (only) plans = plans.filter((p) => only.includes(p.tool));
  if (dry) {
    // --json: 설치 스크립트가 도구마다 물어보려고 쓰는 목록. 설정 내용은 들어 있지 않다.
    if (args.includes('--json')) console.log(JSON.stringify(plans.map(({ tool, name, path: p, status, changes, notes }) => ({ tool, name, path: p, status, changes, notes }))));
    else printPlans(plans);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(pendingPath, toText(Object.fromEntries(plans.map((p) => [planKey(p.tool, p.path), p.sha256]))));
    return 0;
  }
  let pending;
  try {
    pending = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
  } catch {
    console.log('먼저 미리보기(--install-hooks --dry-run)를 실행하세요.');
    return 1;
  }
  for (const p of plans) {
    if (p.status !== 'change') continue;
    if (pending[planKey(p.tool, p.path)] !== p.sha256) {
      console.log(`${p.name} 설정 파일이 미리보기 뒤에 바뀌었습니다. 설치를 다시 실행하세요.`);
      return 1;
    }
  }
  applyInstall(plans, dir, new Date());
  unlinkQuiet(pendingPath);
  printPlans(plans);
  return 0;
}

function cliUninstall(dir, args) {
  const plans = planUninstall(dir);
  printPlans(plans);
  if (!args.includes('--dry-run')) applyUninstall(plans);
  return 0;
}

// 남은 BINY 항목이 하나라도 있으면 1(제거 스크립트가 보고 프로그램과 설치 기록을 지우지 않는다)
function cliVerify(dir) {
  const current = TOOLS.map((def) => ({ tool: def.slug, path: def.configPath(os.homedir(), process.env) }));
  const results = verifyUninstall(dir, current);
  for (const r of results) {
    const def = toolDef(r.tool);
    const name = def ? def.name : r.tool;
    if (r.sameAsBackup === null) console.log(`${name}: 설치 기록에 없는 설정 파일, 남은 BINY 항목 ${r.remaining}개`);
    else console.log(`${name}: 원본과 ${r.sameAsBackup ? '같음' : '다름'}, 남은 BINY 항목 ${r.remaining}개`);
  }
  return results.some((r) => r.remaining > 0) ? 1 : 0;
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
  const cli = { '--install-hooks': cliInstall, '--uninstall-hooks': cliUninstall, '--verify-uninstall': cliVerify };
  if (cli[args[0]]) {
    try {
      process.exitCode = cli[args[0]](dir, args.slice(1));
    } catch (e) {
      console.log(`오류: ${e.message}`);
      process.exitCode = 1;
    }
    return;
  }
  if (args[0] === '--status') {
    const st = status(dir);
    console.log(`보내지 못한 이벤트 ${st.queued}건, 보관(다른 기기·서버용) ${st.orphaned}건`);
    return;
  }
}

module.exports = { TOOLS, joinPath, appDir, log, readStdin, buildEvent, markStarted, enqueue, normalizeRemote, acquireLock, releaseLock, flush, status, hookCommand, isOurs, planInstall, applyInstall, planUninstall, applyUninstall, verifyUninstall, main };
if (require.main === module) main(process.argv);
