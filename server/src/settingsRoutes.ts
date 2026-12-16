import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { HttpUrlSchema } from './links.js';
import { parse } from './http.js';
import { getSetting, setSetting } from './settings.js';
import { staleHoursOf } from './tasks/display.js';
import { systemStatus } from './system.js';
import type { Config } from './config.js';

const PatchSettings = z.object({
  staleHours: z.number().min(0.5).max(72).optional(),
  hostingerUrl: HttpUrlSchema.optional(),
});

const read = (db: Database) => ({
  staleHours: staleHoursOf(getSetting(db, 'stale_hours', '3')),
  hostingerUrl: getSetting(db, 'hostinger_url', 'https://hpanel.hostinger.com'),
});

export function registerSettingsRoutes(app: FastifyInstance, db: Database, config: Config): void {
  app.get('/api/settings', async () => read(db));
  app.patch('/api/settings', async (req) => {
    const b = parse(PatchSettings, req.body);
    if (b.staleHours !== undefined) setSetting(db, 'stale_hours', String(b.staleHours));
    if (b.hostingerUrl !== undefined) setSetting(db, 'hostinger_url', b.hostingerUrl);
    return read(db);
  });
  app.get('/api/system', async () => systemStatus({ dataDir: config.dataDir, meminfoPath: config.meminfoPath }));
}
