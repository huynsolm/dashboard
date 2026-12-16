import type { Database } from 'better-sqlite3';
import { randomToken, sha256hex } from '../crypto.js';

export const SESSION_MS = 14 * 86_400_000;

export function createSession(db: Database, now: Date): string {
  const id = randomToken(32);
  db.prepare('delete from login_sessions where expires_at <= ?').run(now.toISOString());
  db.prepare('insert into login_sessions(id_hash, expires_at) values(?, ?)').run(sha256hex(id), new Date(now.getTime() + SESSION_MS).toISOString());
  return id;
}

export function getSession(db: Database, id: string, now: Date): boolean {
  const row = db.prepare('select expires_at from login_sessions where id_hash = ?').get(sha256hex(id)) as { expires_at: string } | undefined;
  return !!row && row.expires_at > now.toISOString();
}

export function deleteSession(db: Database, id: string): void {
  db.prepare('delete from login_sessions where id_hash = ?').run(sha256hex(id));
}

export function deleteOtherSessions(db: Database, keepId: string): void {
  db.prepare('delete from login_sessions where id_hash != ?').run(sha256hex(keepId));
}
