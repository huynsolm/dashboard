import { join } from 'node:path';
import cron from 'node-cron';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/db.js';
import { migrate } from './db/migrate.js';
import { sqliteBackup } from './backup/sqliteBackup.js';

const config = loadConfig(process.env);
const db = openDb(join(config.dataDir, 'biny.db'));
migrate(db);
const app = buildApp({ db, config });

// 매일 03:00 KST 백업, 14일 보관
const backupJob = cron.schedule(
  '0 3 * * *',
  () => {
    sqliteBackup(db, config.backupDir, new Date()).catch((e: unknown) => console.error('백업 실패', e));
  },
  { timezone: 'Asia/Seoul' },
);

const shutdown = async () => {
  backupJob.stop();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ host: '0.0.0.0', port: config.port });
console.log(`BINY AI Command Center: ${config.port}번 포트에서 실행 중`);
