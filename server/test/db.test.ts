import { test, expect } from 'vitest';
import { join } from 'node:path';
import { openDb } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';
import { getSetting, setSetting } from '../src/settings.js';
import { LinkInputSchema } from '../src/links.js';
import { memDb, tmpDir } from './helpers.js';

test('openDb enables WAL and busy timeout', () => {
  const db = openDb(join(tmpDir(), 'a.db'));
  expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
  expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
});

test('migrate is idempotent', () => {
  const db = openDb(':memory:');
  migrate(db);
  const once = db.prepare('select count(*) c from schema_migrations').get() as { c: number };
  migrate(db);
  expect(db.prepare('select count(*) c from schema_migrations').get()).toEqual(once);
  expect(once.c).toBe(2); // 001, 002
});

test('migrate creates the session/task/event split with unique event uid', () => {
  const db = memDb();
  const names = (db.prepare("select name from sqlite_master where type='table'").all() as { name: string }[]).map((r) => r.name);
  for (const t of ['agent_sessions', 'tasks', 'agent_events', 'task_links', 'link_opens', 'project_links', 'todos', 'commands']) {
    expect(names).toContain(t);
  }
  db.prepare("insert into tools(slug,name,kind) values('claude','Claude','coding')").run();
  const ins = db.prepare("insert into agent_events(event_uid,event,kind,at,received_at) values('u1','x','other','t','t')");
  ins.run();
  expect(() => ins.run()).toThrow(/UNIQUE/);
});

test('settings fallback and overwrite', () => {
  const db = memDb();
  expect(getSetting(db, 'stale_hours', '3')).toBe('3');
  setSetting(db, 'stale_hours', '5');
  expect(getSetting(db, 'stale_hours', '3')).toBe('5');
});

test('LinkInputSchema rejects unknown type and non-http url', () => {
  expect(LinkInputSchema.safeParse({ type: 'pr', label: 'PR #3', url: 'https://github.com/a/b/pull/3' }).success).toBe(true);
  expect(LinkInputSchema.safeParse({ type: 'video', label: 'x', url: 'https://a.b' }).success).toBe(false);
  expect(LinkInputSchema.safeParse({ type: 'doc', label: 'x', url: 'javascript:alert(1)' }).success).toBe(false);
  expect(LinkInputSchema.safeParse({ type: 'doc', label: '', url: 'https://a.b' }).success).toBe(false);
});
