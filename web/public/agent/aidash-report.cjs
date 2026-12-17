#!/usr/bin/env node
'use strict';
// BINY AI Command Center 보고 프로그램 (Windows hook용, 의존성 없음, Node 18+)
// 설계: docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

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
}

module.exports = { TOOLS, joinPath, appDir, log, readStdin, buildEvent, markStarted, enqueue, main };
if (require.main === module) main(process.argv);
