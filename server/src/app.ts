import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';
import { registerAuth } from './auth/routes.js';
import { registerCsrfGuard } from './auth/csrf.js';
import { registerErrorHandler } from './http.js';
import { registerProjectRoutes } from './projects/routes.js';
import { registerToolRoutes } from './tools/routes.js';
import { registerDeviceRoutes } from './devices/routes.js';
import { registerEventRoutes, PER_MINUTE } from './events/routes.js';
import { deviceLimiter } from './events/rateLimit.js';
import { registerAgentRoutes } from './agent/routes.js';
import { registerTaskRoutes } from './tasks/routes.js';
import { registerOfficeRoutes } from './office/routes.js';
import { createBus, type Bus } from './live/bus.js';
import { registerLive } from './live/sse.js';
import { registerBackupRoutes } from './backup/routes.js';
import { registerSettingsRoutes } from './settingsRoutes.js';
import { registerWeb } from './web.js';
import { registerWorkRoutes } from './work/routes.js';

export type AppDeps = { db: Database; config: Config; now?: () => Date; bus?: Bus };

export function buildApp(deps: AppDeps): FastifyInstance {
  const now = deps.now ?? (() => new Date());
  const bus = deps.bus ?? createBus();
  const app = Fastify({ logger: false, trustProxy: 'loopback, linklocal, uniquelocal' });
  registerErrorHandler(app);
  app.register(cookie);
  registerWeb(app, deps.config.webDir);
  app.get('/api/health', async () => ({ ok: true }));
  app.after(() => {
    registerCsrfGuard(app, deps.config.publicUrl);
    registerAuth(app, deps, now);
    registerLive(app, bus);
    registerProjectRoutes(app, deps.db, now);
    registerToolRoutes(app, deps.db);
    registerDeviceRoutes(app, deps.db, now);
    const limiter = deviceLimiter(PER_MINUTE); // 이벤트와 ping이 같은 기기별 한도를 쓴다
    registerEventRoutes(app, deps.db, now, {}, limiter);
    registerAgentRoutes(app, deps.db, now, limiter);
    registerTaskRoutes(app, deps.db, now);
    registerOfficeRoutes(app, deps.db, now);
    registerBackupRoutes(app, deps.db, deps.config.backupDir, now);
    registerSettingsRoutes(app, deps.db, deps.config);
    registerWorkRoutes(app, deps.db, now);
  });
  return app;
}
