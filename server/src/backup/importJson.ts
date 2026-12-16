import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { HttpError } from '../http.js';
import { seedTools } from '../tools/seed.js';
import { IMPORT_ORDER, type TableName } from './exportJson.js';
import { sqliteBackup } from './sqliteBackup.js';

const Cell = z.union([z.string(), z.number(), z.null()]);
const Row = z.record(z.string(), Cell);
const BackupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  data: z.object(Object.fromEntries(IMPORT_ORDER.map((t) => [t, z.array(Row)])) as Record<TableName, z.ZodArray<typeof Row>>),
});

export async function importJson(db: Database, file: unknown, backupDir: string, now: Date): Promise<{ preImportBackup: string; devicesRevoked: number }> {
  const parsed = BackupSchema.safeParse(file);
  if (!parsed.success) throw new HttpError(400, '백업 파일 형식이 올바르지 않습니다');
  const { data } = parsed.data;

  // 바꾸기 전 현재 DB를 통째로 남긴다
  const preImportBackup = await sqliteBackup(db, backupDir, now, 14, 'pre-import');

  const columnsOf = (t: TableName) => new Set((db.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  try {
    db.transaction(() => {
      for (const t of [...IMPORT_ORDER].reverse()) db.prepare(`delete from ${t}`).run();
      for (const t of IMPORT_ORDER) {
        const allowed = columnsOf(t);
        for (const raw of data[t]) {
          const row: Record<string, unknown> = { ...raw };
          if (t === 'devices') {
            // 보안: 복원된 기기 토큰은 모두 폐기. 기기는 다시 등록해야 한다.
            row.token_hash = `revoked:${row.id}`;
            row.revoked_at = now.toISOString();
          }
          const cols = Object.keys(row).filter((c) => allowed.has(c));
          if (!cols.length) throw new Error(`빈 행: ${t}`);
          db.prepare(`insert into ${t}(${cols.join(', ')}) values(${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c]));
        }
      }
      const fk = db.pragma('foreign_key_check') as unknown[];
      if (fk.length) throw new Error('참조 관계가 맞지 않습니다');
      seedTools(db);
    })();
  } catch (e) {
    throw new HttpError(400, `백업 파일을 불러오지 못했습니다: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
  }
  return { preImportBackup, devicesRevoked: data.devices.length };
}
