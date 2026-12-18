import { test, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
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
  expect(once.c).toBe(readdirSync(join(__dirname, '../src/db/migrations')).filter((f) => f.endsWith('.sql')).length);
  expect(once.c).toBe(6);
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

test('005 adds the event device to an existing 004 database', () => {
  const db = openDb(':memory:');
  const dir = join(__dirname, '../src/db/migrations');
  db.exec('create table schema_migrations(version integer primary key, applied_at text not null)');
  for (const f of ['001_init.sql', '002_link_opens_cleanup.sql', '003_link_url_change.sql', '004_totp_last_step.sql']) {
    db.exec(readFileSync(join(dir, f), 'utf8'));
    db.prepare("insert into schema_migrations(version, applied_at) values(?, 'x')").run(parseInt(f, 10));
  }
  db.prepare("insert into agent_events(event_uid, event, kind, at, received_at) values('e1', 'Stop', 'waiting', 'x', 'x')").run();
  migrate(db);
  expect(db.prepare('select device_id from agent_events').get()).toEqual({ device_id: null });
  expect(db.pragma('foreign_key_check')).toEqual([]);
  const n = (db.prepare('select count(*) c from schema_migrations').get() as { c: number }).c;
  migrate(db);
  expect((db.prepare('select count(*) c from schema_migrations').get() as { c: number }).c).toBe(n);
});

test('migration 006 creates work tables with entry uniqueness and checks', () => {
  const db = memDb();
  db.prepare("insert into work_items(work_type, service, activity_date, created_at, updated_at) values('팝업 교체','서비스1','2026-12-18','x','x')").run();
  const ins = db.prepare("insert into work_entries(work_item_id, date, hours, status, progress, created_at, updated_at) values(1, ?, ?, ?, ?, 'x', 'x')");
  ins.run('2026-12-18', 1.5, 'doing', 50);
  expect(() => ins.run('2026-12-18', 1, 'doing', 10)).toThrow(/UNIQUE/);
  expect(() => ins.run('2026-12-19', 1, 'done', 90)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-20', 1, 'doing', 100)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-21', 25, 'doing', 10)).toThrow(/CHECK/);
  expect(() => ins.run('2026-02-30', 1, 'doing', 10)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-22', 1.25, 'doing', 10)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-23', 1, 'doing', 1.5)).toThrow(/CHECK/);
  ins.run('2026-12-24', 1.1, 'doing', 10);
});

test('migration 006 rejects bad item dates, flags, preset labels and report periods', () => {
  const db = memDb();
  const item = db.prepare("insert into work_items(work_type, service, start_date, due_date, planned, activity_date, created_at, updated_at) values('a','b',?,?,?,'2026-12-18','x','x')");
  expect(() => item.run('2026-12-18', '2026-12-17', 0)).toThrow(/CHECK/);
  expect(() => item.run(null, null, 2)).toThrow(/CHECK/);
  item.run('2026-12-18', '2026-12-18', 1);
  const preset = db.prepare('insert into work_presets(kind, label) values(?, ?)');
  expect(() => preset.run('service', 'x'.repeat(51))).toThrow(/CHECK/);
  preset.run('work_type', 'x'.repeat(100));
  const rep = db.prepare("insert into reports(kind, period_start, period_end, options_json, rows_json, saved_at) values(?, ?, ?, '{}', '[]', 'x')");
  expect(() => rep.run('weekly', '2026-12-15', '2026-12-19')).toThrow(/CHECK/);
  expect(() => rep.run('weekly', '2026-12-14', '2026-12-19')).toThrow(/CHECK/);
  expect(() => rep.run('daily', '2026-12-14', '2026-12-15')).toThrow(/CHECK/);
  rep.run('weekly', '2026-12-28', '2027-01-03');
  rep.run('daily', '2026-12-14', '2026-12-14');
});
