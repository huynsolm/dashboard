import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { setSetting } from '../settings.js';
import { kstStamp, parseKstStamp } from '../time.js';

const DAY = 86_400_000;

export async function sqliteBackup(db: Database, dir: string, now: Date, keepDays = 14, prefix = 'biny'): Promise<string> {
  const name = `${prefix}-${kstStamp(now)}.db`;
  const record = prefix === 'biny';
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, name);
    await db.backup(file);
    if (record) {
      for (const f of readdirSync(dir)) {
        const m = /^biny-(\d{8}-\d{4})\.db$/.exec(f);
        const at = m ? parseKstStamp(m[1]) : null;
        if (at !== null && now.getTime() - at > keepDays * DAY) unlinkSync(join(dir, f));
      }
      setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: true, file: name }));
    }
    return file;
  } catch (e) {
    if (record) setSetting(db, 'backup.last', JSON.stringify({ at: now.toISOString(), ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }));
    throw e;
  }
}
