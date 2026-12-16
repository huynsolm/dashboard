import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';
import { registerAuth } from './auth/routes.js';
import { registerErrorHandler } from './http.js';
import { registerProjectRoutes } from './projects/routes.js';
import { registerToolRoutes } from './tools/routes.js';
import { registerDeviceRoutes } from './devices/routes.js';
import { registerEventRoutes } from './events/routes.js';
import { registerTaskRoutes } from './tasks/routes.js';

export type AppDeps = { db: Database; config: Config; now?: () => Date };

export function buildApp(deps: AppDeps): FastifyInstance {
  const now = deps.now ?? (() => new Date());
  const app = Fastify({ logger: false, trustProxy: 'loopback, linklocal, uniquelocal' });
  registerErrorHandler(app);
  app.register(cookie);
  app.get('/api/health', async () => ({ ok: true }));
  app.after(() => {
    registerAuth(app, deps, now);
    registerProjectRoutes(app, deps.db, now);
    registerToolRoutes(app, deps.db);
    registerDeviceRoutes(app, deps.db, now);
    registerEventRoutes(app, deps.db, now);
    registerTaskRoutes(app, deps.db, now);
  });
  return app;
}
