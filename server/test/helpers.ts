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
