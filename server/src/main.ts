import { join } from 'node:path';
import { openDb } from './db/db.js';
import { migrate } from './db/migrate.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const db = openDb(join(config.dataDir, 'biny.db'));
migrate(db);
const app = buildApp({ db, config });
await app.listen({ host: '0.0.0.0', port: config.port });
