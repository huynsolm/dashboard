import Database from 'better-sqlite3';
import { loadConfig } from '../src/config.js';
import type { AppDeps } from '../src/app.js';

export function testDeps(over: Partial<AppDeps> = {}): AppDeps {
  const db = new Database(':memory:');
  const config = { ...loadConfig({}), cookieSecure: false };
  return { db, config, ...over };
}
