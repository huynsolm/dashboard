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
