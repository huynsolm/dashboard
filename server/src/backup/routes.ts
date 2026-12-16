import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { getSetting } from '../settings.js';
import { kstDate } from '../time.js';
import { exportJson } from './exportJson.js';
import { importJson } from './importJson.js';

export function registerBackupRoutes(app: FastifyInstance, db: Database, backupDir: string, now: () => Date): void {
  app.get('/api/backup/export', async (_req, reply) => {
    const t = now();
    reply.header('content-disposition', `attachment; filename="biny-backup-${kstDate(t).replaceAll('-', '')}.json"`);
    return exportJson(db, t);
  });

  app.post('/api/backup/import', { bodyLimit: 20 * 1024 * 1024 }, async (req) => {
    const r = await importJson(db, req.body, backupDir, now());
    return {
      devicesRevoked: r.devicesRevoked,
      preImportBackup: r.preImportBackup.split('/').pop(),
      notice: r.devicesRevoked > 0 ? '보안을 위해 기기 토큰이 모두 폐기되었습니다. 기기를 다시 등록하세요' : null,
    };
  });

  app.get('/api/backup/status', async () => {
    let files: { name: string; size: number }[] = [];
    try {
      files = readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .sort()
        .reverse()
        .map((name) => ({ name, size: statSync(join(backupDir, name)).size }));
    } catch {
      files = [];
    }
    return { last: JSON.parse(getSetting(db, 'backup.last', 'null')), files };
  });
}
