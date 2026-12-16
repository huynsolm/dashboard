import type { Database } from 'better-sqlite3';

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

export function isLoginBlocked(db: Database, ip: string, now: Date): boolean {
  const since = new Date(now.getTime() - WINDOW_MS).toISOString();
  const { c } = db.prepare('select count(*) c from login_attempts where ip = ? and at > ?').get(ip, since) as { c: number };
  return c >= MAX_FAILURES;
}

export function recordLoginFailure(db: Database, ip: string, now: Date): void {
  db.prepare('delete from login_attempts where at <= ?').run(new Date(now.getTime() - WINDOW_MS).toISOString());
  db.prepare('insert into login_attempts(ip, at) values(?, ?)').run(ip, now.toISOString());
}
