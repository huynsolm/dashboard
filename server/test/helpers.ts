import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';
import { loadConfig } from '../src/config.js';
import type { AppDeps } from '../src/app.js';

export function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'biny-test-'));
}

export function memDb(): Database {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

export function testDeps(over: Partial<AppDeps> = {}): AppDeps {
  const dir = tmpDir();
  const config = { ...loadConfig({}), cookieSecure: false, dataDir: dir, backupDir: join(dir, 'backups') };
  return { db: memDb(), config, ...over };
}

import { buildApp } from '../src/app.js';
import { createSession } from '../src/auth/loginSessions.js';

// 로그인된 상태의 앱. cookie를 요청 헤더에 넣어 쓴다.
export function authedApp(over: Partial<AppDeps> = {}) {
  const deps = testDeps(over);
  const app = buildApp(deps);
  const sid = createSession(deps.db, (deps.now ?? (() => new Date()))());
  const cookie = `biny_sid=${sid}`;
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  return { app, deps, db: deps.db, cookie, call };
}

let extSeq = 0;
// 테스트용 세션·업무를 DB에 바로 넣는다
export function mkTask(
  db: Database,
  o: {
    tool?: string;
    session?: number | null;
    sessionState?: 'open' | 'ended';
    projectId?: number | null;
    remote?: string | null;
    branch?: string | null;
    title?: string | null;
    status?: string;
    lastEventAt?: string;
    archived?: number;
    completedAt?: string | null;
  } = {},
): { taskId: number; sessionId: number | null } {
  const tool = o.tool ?? 'claude-code';
  const at = o.lastEventAt ?? '2026-12-16T00:00:00.000Z';
  let sessionId = o.session === undefined ? null : o.session;
  if (o.session === undefined) {
    const info = db
      .prepare('insert into agent_sessions(tool, external_id, state, resume_command, started_at, last_event_at) values(?, ?, ?, ?, ?, ?)')
      .run(tool, `ext-${++extSeq}`, o.sessionState ?? 'open', `claude --resume ext-${extSeq}`, at, at);
    sessionId = Number(info.lastInsertRowid);
  }
  const info = db
    .prepare(
      "insert into tasks(session_id, tool, project_id, remote, branch, title, status, source, archived, started_at, last_event_at, completed_at) values(?, ?, ?, ?, ?, ?, ?, 'hook', ?, ?, ?, ?)",
    )
    .run(sessionId, tool, o.projectId ?? null, o.remote ?? null, o.branch ?? null, o.title ?? null, o.status ?? 'running', o.archived ?? 0, at, at, o.completedAt ?? null);
  return { taskId: Number(info.lastInsertRowid), sessionId };
}

export function mkProject(db: Database, o: { id?: number; name?: string; pinned?: number; remote?: string } = {}): number {
  const info = db.prepare("insert into projects(id, name, pinned, created_at) values(?, ?, ?, '2026-12-01T00:00:00Z')").run(o.id ?? null, o.name ?? 'p', o.pinned ?? 0);
  const id = Number(info.lastInsertRowid);
  if (o.remote) db.prepare('insert into project_remotes(project_id, remote) values(?, ?)').run(id, o.remote);
  return id;
}
