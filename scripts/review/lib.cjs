'use strict';
// 판단만 하는 순수 함수 모음. 외부 프로세스와 파일 시스템을 쓰지 않는다.
const crypto = require('crypto');

const EXIT = { OK: 0, AI_FAILED: 1, BLOCKED: 2, PUSH_FAILED: 3, CANCELLED: 4, ABORTED: 5, CLEANUP_FAILED: 6, INTERRUPTED: 130 };
const RESULTS_BRANCH = 'review-results';
const RUNNER_VERSION = '1.0.0';
const DEFAULT_WORK_BRANCH = 'claude/bold-mccarthy-pqbsjw';
const REQUEST_RE = /^docs\/review-request-([A-Za-z0-9._-]+)\.md$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENTS = ['codex', 'gemini'];
const HOUR = 3600e3;
const DAY = 24 * HOUR;

function isUuid(s) {
  return typeof s === 'string' && UUID_RE.test(s);
}

function normalizeRequestPath(p) {
  if (typeof p !== 'string') return null;
  let s = p.replace(/^\.[\\/]/, '').replace(/\\/g, '/');
  const m = REQUEST_RE.exec(s);
  if (!m) return null;
  const name = m[1];
  if (name.includes('..') || !/[A-Za-z0-9]/.test(name)) return null;
  return s;
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  const valued = { '-only': 'only', '-rerun': 'rerun', '-publish': 'publish' };
  const bare = { '-check': 'check', '-selftest': 'selftest' };
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const k = a.toLowerCase();
    if (valued[k]) {
      if (flags[valued[k]] !== undefined || i + 1 >= argv.length) return { error: `${a} 값이 없거나 두 번 쓰였습니다` };
      flags[valued[k]] = String(argv[++i]);
    } else if (bare[k]) {
      if (flags[bare[k]]) return { error: `${a}가 두 번 쓰였습니다` };
      flags[bare[k]] = true;
    } else if (a.startsWith('-')) {
      return { error: `알 수 없는 옵션: ${a}` };
    } else {
      positional.push(a);
    }
  }
  const used = Object.keys(flags);
  if (flags.only !== undefined && !AGENTS.includes(flags.only.toLowerCase())) return { error: '-Only는 codex 또는 gemini만 받습니다' };
  const only = flags.only !== undefined ? flags.only.toLowerCase() : undefined;

  if (flags.selftest || flags.check) {
    if (used.length !== 1 || positional.length) return { error: `${flags.selftest ? '-SelfTest' : '-Check'}는 다른 인자와 함께 쓸 수 없습니다` };
    return { mode: flags.selftest ? 'selftest' : 'check' };
  }
  if (flags.rerun !== undefined) {
    if (flags.publish !== undefined || positional.length) return { error: '-Rerun에는 요청문을 주지 않습니다' };
    if (!only) return { error: '-Rerun에는 -Only가 필요합니다' };
    if (!isUuid(flags.rerun)) return { error: '실행 ID는 UUID 형식이어야 합니다' };
    return { mode: 'rerun', runId: flags.rerun, only };
  }
  if (flags.publish !== undefined) {
    if (used.length !== 1 || positional.length) return { error: '-Publish는 실행 ID만 받습니다' };
    if (!isUuid(flags.publish)) return { error: '실행 ID는 UUID 형식이어야 합니다' };
    return { mode: 'publish', runId: flags.publish };
  }
  if (positional.length !== 1) return { error: '요청문 경로 하나가 필요합니다' };
  const request = normalizeRequestPath(positional[0]);
  if (!request) return { error: '요청문 경로는 docs/review-request-<이름>.md 형식이어야 합니다' };
  return only ? { mode: 'run', request, only } : { mode: 'run', request };
}

function checkTreeEntry(line) {
  const m = /^(\d{6}) (\w+) ([0-9a-f]+)\t/.exec(line || '');
  if (!m) return { ok: false, reason: 'missing' };
  if (m[2] !== 'blob') return { ok: false, reason: 'not_blob' };
  if (m[1] !== '100644' && m[1] !== '100755') return { ok: false, reason: 'bad_mode' };
  return { ok: true, blob: m[3] };
}

function extractAllowedVerdicts(text) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+답변 형식\s*$/.test(l));
  if (start < 0) return null;
  let inCode = false;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!inCode && /^#{1,2}\s/.test(l)) return null;
    if (/^\s*```/.test(l)) {
      if (inCode) return null; // 첫 코드 블록만 본다
      inCode = true;
      continue;
    }
    if (!inCode) continue;
    const m = /^\s*-\s*판정\s*:\s*(.+)$/.exec(l.replace(/\*\*/g, ''));
    if (m) {
      const vals = m[1].split('/').map((v) => v.trim()).filter(Boolean);
      return vals.length ? vals : null;
    }
  }
  return null;
}

function judgeAnswer(answer, allowed) {
  const text = String(answer ?? '');
  if (!text.trim()) return { ok: false, reason: 'empty' };
  const found = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = /^(?:-\s*)?판정\s*:\s*(.*)$/.exec(raw.replace(/\*\*/g, '').trim());
    if (m) found.push(m[1].trim());
  }
  if (!found.length) return { ok: false, reason: 'no_verdict' };
  if (found.length > 1) return { ok: false, reason: 'multiple_verdicts' };
  if (!allowed.includes(found[0])) return { ok: false, reason: 'not_allowed' };
  return { ok: true, verdict: found[0] };
}

function folderBaseName(finishedAt, commit, requestPath) {
  const iso = finishedAt.toISOString(); // YYYY-MM-DDTHH:MM:SS.sssZ
  const stamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
  const name = requestPath.replace(/^.*\//, '').replace(/^review-request-/, '').replace(/\.md$/, '');
  return `${stamp}-${commit.slice(0, 7)}-${name}`;
}

function nextFreeName(base, existing) {
  const set = new Set(existing);
  if (!set.has(base)) return base;
  let max = 1;
  const prefix = `${base}-`;
  for (const e of existing) {
    if (!e.startsWith(prefix)) continue;
    const rest = e.slice(prefix.length);
    if (/^[1-9][0-9]*$/.test(rest)) max = Math.max(max, Number(rest));
  }
  return `${base}-${max + 1}`;
}

function publishFileList(states) {
  const files = AGENTS.filter((k) => states[k] === 'ok').map((k) => `${k}.md`);
  return files.length ? [...files, 'run.json'].sort() : [];
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function agentRecord(a) {
  return { state: a.state, reason: a.reason ?? null, seconds: a.seconds ?? null, cliVersion: a.cliVersion ?? null, model: a.model ?? null };
}

function buildRunJson(i) {
  const answerSha256 = {};
  for (const k of Object.keys(i.answerSha256 || {}).filter((k) => k !== 'run.json').sort()) answerSha256[k] = i.answerSha256[k];
  const obj = {
    runId: i.runId, rerunOf: i.rerunOf ?? null, commit: i.commit, workBranch: i.workBranch,
    requestPath: i.requestPath, requestSha256: i.requestSha256,
    startedAt: i.startedAt, finishedAt: i.finishedAt, runnerVersion: i.runnerVersion,
    agents: { codex: agentRecord(i.agents.codex), gemini: agentRecord(i.agents.gemini) },
    files: [...i.files], answerSha256,
  };
  return `${JSON.stringify(obj, null, 2)}\n`;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStrList = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

function validateConfig(obj) {
  if (!isObj(obj)) return { ok: false, reason: 'not_object' };
  const c = {
    workBranch: DEFAULT_WORK_BRANCH, timeoutMinutes: 30, forbiddenTerms: [], forbiddenHosts: [], forbiddenLinkHosts: [],
    allowedValues: [], publicHosts: [], confirmBeforePublish: true, useIgnoreUserConfig: false,
  };
  if (!isStrList(obj.forbiddenTerms) || obj.forbiddenTerms.length === 0) return { ok: false, reason: 'forbiddenTerms_empty' };
  if (obj.forbiddenTerms.some((t) => !t.trim())) return { ok: false, reason: 'forbiddenTerms_blank_item' };
  c.forbiddenTerms = obj.forbiddenTerms.map((t) => t.trim());
  if (obj.workBranch !== undefined) {
    if (typeof obj.workBranch !== 'string' || !obj.workBranch.trim()) return { ok: false, reason: 'workBranch' };
    c.workBranch = obj.workBranch.trim();
  }
  if (obj.timeoutMinutes !== undefined) {
    if (typeof obj.timeoutMinutes !== 'number' || !Number.isFinite(obj.timeoutMinutes) || obj.timeoutMinutes <= 0) return { ok: false, reason: 'timeoutMinutes' };
    c.timeoutMinutes = obj.timeoutMinutes;
  }
  for (const k of ['forbiddenHosts', 'forbiddenLinkHosts', 'allowedValues', 'publicHosts']) {
    if (obj[k] === undefined) continue;
    if (!isStrList(obj[k])) return { ok: false, reason: k };
    if (obj[k].some((s) => !s.trim())) return { ok: false, reason: `${k}_blank_item` };
    c[k] = obj[k].map((s) => s.trim());
  }
  for (const k of ['confirmBeforePublish', 'useIgnoreUserConfig']) {
    if (obj[k] === undefined) continue;
    if (typeof obj[k] !== 'boolean') return { ok: false, reason: k };
    c[k] = obj[k];
  }
  return { ok: true, config: c };
}

function cleanupEligible(kind, entry, nowMs, currentRunId, isPidAlive) {
  if (!entry || entry.isSymlink) return false;
  const name = entry.name;
  const ageOk = (ms) => Number.isFinite(entry.mtimeMs) && nowMs - entry.mtimeMs >= ms;
  switch (kind) {
    case 'temp': {
      if (!entry.isDir || !isUuid(name) || name === currentRunId) return false;
      const lock = entry.lock;
      if (!lock || lock.runId !== name) return false;
      const started = Date.parse(lock.startedAt);
      if (!Number.isFinite(started) || nowMs - started < DAY) return false;
      if (!Number.isInteger(lock.pid) || lock.pid <= 0) return false;
      // Ruling: PID가 살아 있으면 시작 시각을 비교하지 않고 건너뛴다.
      return !isPidAlive(lock.pid);
    }
    case 'preview': {
      const m = /^(.+)-preview$/.exec(name);
      if (!entry.isDir || !m || !isUuid(m[1]) || m[1] === currentRunId) return false;
      return ageOk(DAY);
    }
    case 'pending': {
      // 보관본을 바꿔 넣다 남은 옆 폴더(.<id>.new, .<id>.old)는 하루가 지나면 지운다.
      const side = /^\.(.+)\.(?:new|old)$/.exec(name);
      if (side) return entry.isDir && isUuid(side[1]) && side[1] !== currentRunId && ageOk(DAY);
      if (!entry.isDir || !isUuid(name) || name === currentRunId) return false;
      return ageOk(30 * DAY);
    }
    case 'record': {
      const m = /^(.+)\.json$/.exec(name);
      if (entry.isDir || !m || !isUuid(m[1]) || m[1] === currentRunId) return false;
      return ageOk(30 * DAY);
    }
    default:
      return false;
  }
}

function buildRunRecord(runJsonText, extra) {
  const rec = { runJson: JSON.parse(runJsonText), allSha256: extra.allSha256, exit: extra.exit, publish: extra.publish };
  return `${JSON.stringify(rec, null, 2)}\n`;
}

const AGENT_STATES = ['ok', 'not_requested', 'cli_missing', 'cli_unsupported', 'auth_unverified', 'auth_expired', 'quota', 'timeout', 'invalid_output', 'failed'];

function parseRunRecord(text) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (!isObj(d) || !isObj(d.runJson) || !isObj(d.allSha256) || !isObj(d.exit) || !isObj(d.publish)) return null;
  const r = d.runJson;
  if (!isUuid(r.runId) || !/^[0-9a-f]{40}$/.test(String(r.commit)) || !/^[0-9a-f]{64}$/.test(String(r.requestSha256))) return null;
  if (typeof r.requestPath !== 'string' || normalizeRequestPath(r.requestPath) !== r.requestPath) return null;
  if (typeof r.finishedAt !== 'string' || !Number.isFinite(Date.parse(r.finishedAt))) return null;
  if (!isObj(r.agents) || !AGENTS.every((k) => isObj(r.agents[k]) && AGENT_STATES.includes(r.agents[k].state)) || !isStrList(r.files)) return null;
  const states = Object.fromEntries(AGENTS.map((k) => [k, r.agents[k].state]));
  if (JSON.stringify(r.files) !== JSON.stringify(publishFileList(states))) return null;
  if (!Object.values(d.allSha256).every((v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v))) return null;
  if (typeof d.exit.code !== 'number' || typeof d.exit.original !== 'number' || typeof d.publish.state !== 'string') return null;
  return d;
}

function displayRemote(url) {
  const s = String(url || '').trim();
  const LOCAL = '<로컬 저장소>';
  if (/^file:/i.test(s) || /^[A-Za-z]:[\\/]/.test(s) || s.startsWith('/') || s.startsWith('\\') || s.startsWith('.')) return LOCAL;
  const ownerRepo = (path) => {
    const parts = path.replace(/^\/+/, '').replace(/\.git$/, '').split('/').filter(Boolean);
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  };
  const scp = /^[^@\s/]+@[^:/\s]+:(.+)$/.exec(s);
  if (scp && !/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return /@github\.com:/i.test(s) && ownerRepo(scp[1]) ? ownerRepo(scp[1]) : '<원격 저장소>';
  let u;
  try { u = new URL(s); } catch { return '<원격 저장소>'; }
  if (u.hostname.toLowerCase() === 'github.com') return ownerRepo(u.pathname) || '<원격 저장소>';
  return '<원격 저장소>';
}

module.exports = {
  EXIT, RESULTS_BRANCH, RUNNER_VERSION, DEFAULT_WORK_BRANCH, AGENTS,
  parseArgs, isUuid, normalizeRequestPath, checkTreeEntry, extractAllowedVerdicts, judgeAnswer,
  folderBaseName, nextFreeName, publishFileList, buildRunJson, sha256, validateConfig, cleanupEligible,
  buildRunRecord, parseRunRecord, displayRemote,
};
