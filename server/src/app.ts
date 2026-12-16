import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';
import { registerAuth } from './auth/routes.js';

export type AppDeps = { db: Database; config: Config; now?: () => Date };

export function buildApp(deps: AppDeps): FastifyInstance {
  const now = deps.now ?? (() => new Date());
  const app = Fastify({ logger: false, trustProxy: 'loopback, linklocal, uniquelocal' });
  app.register(cookie);
  app.get('/api/health', async () => ({ ok: true }));
  app.after(() => {
    registerAuth(app, deps, now);
  });
  return app;
}
