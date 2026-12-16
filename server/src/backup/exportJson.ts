import type { Database } from 'better-sqlite3';

// 부모 → 자식 순서. 복원은 이 순서로 넣고 반대 순서로 비운다.
// 4~6단계에서 추가되는 테이블은 그 단계에서 이 목록에 추가한다.
export const IMPORT_ORDER = [
  'tools',
  'projects',
  'project_remotes',
  'project_links',
  'todos',
  'devices',
  'agent_sessions',
  'tasks',
  'agent_events',
  'task_links',
  'task_tags',
  'link_opens',
  'settings',
] as const;
export type TableName = (typeof IMPORT_ORDER)[number];

export type BackupFile = { version: 1; exportedAt: string; data: Record<TableName, Record<string, unknown>[]> };

// 서버 내부 상태라 백업 파일로 옮기지 않는 설정 키. 불러오기 때는 서버의 현재 값을 그대로 둔다.
// (totp.last_step은 예전 위치. 지금은 users.totp_last_step)
export const INTERNAL_SETTINGS = new Set(['backup.last', 'totp.last_step']);

// users, login_sessions, login_attempts, devices.token_hash, 내부 설정은 내보내지 않는다
export function exportJson(db: Database, now: Date): BackupFile {
  const data = {} as BackupFile['data'];
  for (const t of IMPORT_ORDER) {
    const sql = t === 'devices' ? 'select id, name, allow_prompt_title, last_seen_at from devices order by id' : `select * from ${t} order by rowid`;
    let rows = db.prepare(sql).all() as Record<string, unknown>[];
    if (t === 'settings') rows = rows.filter((r) => !INTERNAL_SETTINGS.has(String(r.key)));
    data[t] = rows;
  }
  return { version: 1, exportedAt: now.toISOString(), data };
}
