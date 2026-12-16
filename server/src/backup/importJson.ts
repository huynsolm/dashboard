import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { HttpError } from '../http.js';
import { HttpUrlSchema } from '../links.js';
import { normalizeRemote } from '../projects/remote.js';
import { resumeCommandFor } from '../tasks/resume.js';
import { seedTools } from '../tools/seed.js';
import { openDb } from '../db/db.js';
import { migrate } from '../db/migrate.js';
import { IMPORT_ORDER, INTERNAL_SETTINGS, type TableName } from './exportJson.js';
import { sqliteBackup } from './sqliteBackup.js';

const Cell = z.union([z.string(), z.number(), z.null()]);
const Row = z.record(z.string(), Cell);
const BackupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  data: z.object(Object.fromEntries(IMPORT_ORDER.map((t) => [t, z.array(Row)])) as Record<TableName, z.ZodArray<typeof Row>>),
});

// 주소 칸: 화면이 <a href>로 쓰므로 http(s)만 받는다
const URL_COLUMNS: Partial<Record<TableName, { col: string; nullable: boolean }[]>> = {
  project_links: [{ col: 'url', nullable: false }],
  task_links: [{ col: 'url', nullable: false }],
  todos: [{ col: 'url', nullable: true }],
  tools: [
    { col: 'launch_url', nullable: true },
    { col: 'billing_url', nullable: true },
  ],
};
// 저장소 주소 칸: 등록 API와 같은 방식으로 다시 정리한다(인증 정보 제거)
const REMOTE_COLUMNS: Partial<Record<TableName, { col: string; nullable: boolean }>> = {
  project_remotes: { col: 'remote', nullable: false },
  agent_sessions: { col: 'remote', nullable: true },
  tasks: { col: 'remote', nullable: true },
};
const URL_SETTINGS = new Set(['hostinger_url']);

/** 등록 API와 같은 규칙으로 행을 검사·정리한다. 틀린 값이 있으면 던져서 전체 불러오기를 취소한다. */
function sanitizeRow(t: TableName, row: Record<string, unknown>): void {
  for (const { col, nullable } of URL_COLUMNS[t] ?? []) {
    const v = row[col];
    if ((v === null || v === undefined) && nullable) continue;
    if (!HttpUrlSchema.safeParse(v).success) throw new Error(`${t}.${col}: http(s) 주소가 아닙니다`);
  }
  const rc = REMOTE_COLUMNS[t];
  if (rc) {
    const v = row[rc.col];
    if ((v === null || v === undefined) && rc.nullable) {
      // 그대로 둔다
    } else {
      const n = typeof v === 'string' ? normalizeRemote(v) : null;
      if (!n) throw new Error(`${t}.${rc.col}: 저장소 주소를 알아볼 수 없습니다`);
      row[rc.col] = n;
    }
  }
  if (t === 'settings' && typeof row.key === 'string' && URL_SETTINGS.has(row.key) && !HttpUrlSchema.safeParse(row.value).success) {
    throw new Error(`settings.${row.key}: http(s) 주소가 아닙니다`);
  }
  if (t === 'agent_sessions') {
    // 사용자가 터미널에 붙여 넣는 명령이므로 파일 값을 믿지 않고 서버에서 다시 만든다
    row.resume_command = typeof row.tool === 'string' && typeof row.external_id === 'string' ? resumeCommandFor(row.tool, row.external_id) : null;
  }
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** 한 트랜잭션으로 지우고 넣는다. 서버 내부 설정은 지우지 않는다. 실패하면 400(롤백). */
function applyRows(db: Database, rows: Record<TableName, Record<string, unknown>[]>): void {
  const columnsOf = (t: TableName) => new Set((db.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  const internal = [...INTERNAL_SETTINGS];
  try {
    db.transaction(() => {
      for (const t of [...IMPORT_ORDER].reverse()) {
        if (t === 'settings') db.prepare(`delete from settings where key not in (${placeholders(internal.length)})`).run(...internal);
        else db.prepare(`delete from ${t}`).run();
      }
      for (const t of IMPORT_ORDER) {
        const allowed = columnsOf(t);
        for (const row of rows[t]) {
          const cols = Object.keys(row).filter((c) => allowed.has(c));
          if (!cols.length) throw new Error(`빈 행: ${t}`);
          db.prepare(`insert into ${t}(${cols.join(', ')}) values(${placeholders(cols.length)})`).run(...cols.map((c) => row[c]));
        }
      }
      const fk = db.pragma('foreign_key_check') as unknown[];
      if (fk.length) throw new Error('참조 관계가 맞지 않습니다');
      seedTools(db);
    })();
  } catch (e) {
    throw new HttpError(400, `백업 파일을 불러오지 못했습니다: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
  }
}

export async function importJson(db: Database, file: unknown, backupDir: string, now: Date): Promise<{ preImportBackup: string; devicesRevoked: number }> {
  const parsed = BackupSchema.safeParse(file);
  if (!parsed.success) throw new HttpError(400, '백업 파일 형식이 올바르지 않습니다');
  const { data } = parsed.data;

  // 1) 모든 행을 메모리에서 먼저 검사·정리한다. 틀린 파일이면 DB도 백업 폴더도 건드리지 않는다.
  const rows = {} as Record<TableName, Record<string, unknown>[]>;
  try {
    for (const t of IMPORT_ORDER) {
      const src = t === 'settings' ? data[t].filter((r) => !INTERNAL_SETTINGS.has(String(r.key))) : data[t];
      rows[t] = src.map((raw) => {
        const row: Record<string, unknown> = { ...raw };
        if (t === 'devices') {
          // 보안: 복원된 기기 토큰은 모두 폐기. 기기는 다시 등록해야 한다.
          row.token_hash = `revoked:${row.id}`;
          row.revoked_at = now.toISOString();
        }
        sanitizeRow(t, row);
        return row;
      });
    }
  } catch (e) {
    throw new HttpError(400, `백업 파일을 불러오지 못했습니다: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
  }

  // 2) 같은 스키마의 빈 메모리 DB에 먼저 넣어 본다(중복·참조 관계 등 DB 제약조건 검사). 실패하면 백업 파일도 만들지 않는다.
  const scratch = openDb(':memory:');
  try {
    migrate(scratch);
    applyRows(scratch, rows);
  } finally {
    scratch.close();
  }

  // 3) 바꾸기 전 현재 DB를 통째로 남기고 실제로 넣는다
  const preImportBackup = await sqliteBackup(db, backupDir, now, 14, 'pre-import');
  applyRows(db, rows);
  return { preImportBackup, devicesRevoked: data.devices.length };
}
