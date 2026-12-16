import { chmodSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { setSetting } from '../settings.js';
import { kstStamp, parseKstStamp } from '../time.js';

const DAY = 86_400_000;
// 정기 백업(biny-)과 복원 전 백업(pre-import-) 모두 보관 기간이 지나면 지운다
const BACKUP_FILE = /^(?:biny|pre-import)-(\d{8}-\d{4}(?:\d{2})?)(?:-\d+)?\.db$/;

function freeName(dir: string, base: string): string {
  let name = `${base}.db`;
  for (let n = 2; existsSync(join(dir, name)); n++) name = `${base}-${n}.db`;
  return name;
}

export async function sqliteBackup(db: Database, dir: string, now: Date, keepDays = 14, prefix = 'biny'): Promise<string> {
  const record = prefix === 'biny';
  try {
    // 백업에는 로그인 정보가 들어 있으므로 주인만 읽게 한다
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const name = freeName(dir, `${prefix}-${kstStamp(now)}`);
    const file = join(dir, name);
    await db.backup(file);
    chmodSync(file, 0o600);
    for (const f of readdirSync(dir)) {
      const m = BACKUP_FILE.exec(f);
      const at = m ? parseKstStamp(m[1]) : null;
      if (at !== null && now.getTime() - at > keepDays * DAY) unlinkSync(join(dir, f));
    }
    if (record) setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: true, file: name }));
    return file;
  } catch (e) {
    if (record) setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }));
    throw e;
  }
}
