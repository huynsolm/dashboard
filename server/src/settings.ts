import type { Database } from 'better-sqlite3';

export function getSetting(db: Database, key: string, fallback: string): string {
  const row = db.prepare('select value from settings where key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(db: Database, key: string, value: string): void {
  db.prepare('insert into settings(key, value) values(?, ?) on conflict(key) do update set value = excluded.value').run(key, value);
}
