import { join } from 'node:path';
import Database from 'better-sqlite3';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const db = new Database(join(config.dataDir, 'biny.db'));
const app = buildApp({ db, config });
await app.listen({ host: '0.0.0.0', port: config.port });
