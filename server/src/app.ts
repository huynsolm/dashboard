import Fastify, { type FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';

export type AppDeps = { db: Database; config: Config; now?: () => Date };

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: 'loopback, linklocal, uniquelocal' });
  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
