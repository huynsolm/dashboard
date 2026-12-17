import type { Database } from 'better-sqlite3';
import { randomToken, sha256hex } from '../crypto.js';

export type Device = { id: number; name: string; allowPromptTitle: boolean };
export type DeviceInfo = Device & { lastSeenAt: string | null; revoked: boolean };

export function createDevice(db: Database, name: string, allowPromptTitle: boolean): { id: number; token: string } {
  const token = `biny_${randomToken(32)}`;
  const info = db.prepare('insert into devices(name, token_hash, allow_prompt_title) values(?, ?, ?)').run(name, sha256hex(token), allowPromptTitle ? 1 : 0);
  return { id: Number(info.lastInsertRowid), token };
}

export function deviceByToken(db: Database, token: string): Device | null {
  const r = db
    .prepare('select id, name, allow_prompt_title from devices where token_hash = ? and revoked_at is null')
    .get(sha256hex(token)) as { id: number; name: string; allow_prompt_title: number } | undefined;
  return r ? { id: r.id, name: r.name, allowPromptTitle: !!r.allow_prompt_title } : null;
}

export function touchDevice(db: Database, id: number, now: Date): void {
  db.prepare('update devices set last_seen_at = ? where id = ?').run(now.toISOString(), id);
}

type Row = { id: number; name: string; allow_prompt_title: number; last_seen_at: string | null; revoked_at: string | null };
const toInfo = (r: Row): DeviceInfo => ({
  id: r.id,
  name: r.name,
  allowPromptTitle: !!r.allow_prompt_title,
  lastSeenAt: r.last_seen_at,
  revoked: r.revoked_at !== null,
});

export function listDevices(db: Database): DeviceInfo[] {
  return (db.prepare('select id, name, allow_prompt_title, last_seen_at, revoked_at from devices order by id').all() as Row[]).map(toInfo);
}

export function getDevice(db: Database, id: number): DeviceInfo | null {
  const r = db.prepare('select id, name, allow_prompt_title, last_seen_at, revoked_at from devices where id = ?').get(id) as Row | undefined;
  return r ? toInfo(r) : null;
}

export type DeviceEvent = { tool: string; toolName: string; event: string; kind: string; at: string; receivedAt: string };

// 그 기기가 실제로 보낸 이벤트만(사용자 동작 이벤트는 기기가 없다), 받은 순서 최신부터
export function recentDeviceEvents(db: Database, deviceId: number, limit: number): DeviceEvent[] {
  return db
    .prepare(
      `select s.tool, tl.name toolName, e.event, e.kind, e.at, e.received_at receivedAt
       from agent_events e
       join agent_sessions s on s.id = e.session_id
       join tools tl on tl.slug = s.tool
       where e.device_id = ?
       order by e.received_at desc, e.id desc
       limit ?`,
    )
    .all(deviceId, limit) as DeviceEvent[];
}
