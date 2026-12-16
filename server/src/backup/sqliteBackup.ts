import { closeSync, mkdirSync, openSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { setSetting } from '../settings.js';
import { kstStamp, parseKstStamp } from '../time.js';

const DAY = 86_400_000;
// 정기 백업(biny-)과 복원 전 백업(pre-import-) 모두 보관 기간이 지나면 지운다
const BACKUP_FILE = /^(?:biny|pre-import)-(\d{8}-\d{4}(?:\d{2})?)(?:-\d+)?\.db$/;

// 이름을 디스크에서 바로 차지한다(wx: 이미 있으면 실패). 동시에 백업해도 같은 이름을 고르지 않는다.
function reserveFile(dir: string, base: string): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.db` : `${base}-${n}.db`;
    try {
      closeSync(openSync(join(dir, name), 'wx', 0o600));
      return name;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
}

export async function sqliteBackup(db: Database, dir: string, now: Date, keepDays = 14, prefix = 'biny'): Promise<string> {
  const record = prefix === 'biny';
  try {
    // 백업에는 로그인 정보가 들어 있으므로 주인만 읽게 한다
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const name = reserveFile(dir, `${prefix}-${kstStamp(now)}`);
    const file = join(dir, name);
    try {
      await db.backup(file); // 0600으로 만들어 둔 빈 파일에 쓴다
    } catch (e) {
      unlinkSync(file);
      throw e;
    }
    for (const f of readdirSync(dir)) {
      const m = BACKUP_FILE.exec(f);
      const at = m ? parseKstStamp(m[1]) : null;
      if (at !== null && now.getTime() - at > keepDays * DAY) {
        try {
          unlinkSync(join(dir, f));
        } catch (e) {
          // 다른 프로세스(정기 백업과 backup-now 등)가 먼저 지웠으면 괜찮다
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        }
      }
    }
    if (record) setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: true, file: name }));
    return file;
  } catch (e) {
    if (record) setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }));
    throw e;
  }
}
