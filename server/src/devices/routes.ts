import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { HttpError, idParam, parse } from '../http.js';
import { createDevice, getDevice, listDevices, recentDeviceEvents } from './repo.js';

const CreateDevice = z.object({ name: z.string().trim().min(1).max(40), allowPromptTitle: z.boolean().optional() });
const EventsQuery = z.object({ limit: z.coerce.number().int().min(1).max(20).default(5) });
const PatchDevice = z.object({ name: z.string().trim().min(1).max(40).optional(), allowPromptTitle: z.boolean().optional() });

export function registerDeviceRoutes(app: FastifyInstance, db: Database, now: () => Date): void {
  app.get('/api/devices', async () => listDevices(db));

  // 토큰 원문은 이 응답에서 한 번만 보여 준다
  app.post('/api/devices', async (req, reply) => {
    const b = parse(CreateDevice, req.body);
    return reply.code(201).send(createDevice(db, b.name, b.allowPromptTitle ?? false));
  });

  app.get('/api/devices/:id/events', async (req) => {
    const id = idParam(req.params);
    const q = parse(EventsQuery, req.query);
    if (!getDevice(db, id)) throw new HttpError(404, '기기를 찾을 수 없습니다');
    return recentDeviceEvents(db, id, q.limit);
  });

  app.patch('/api/devices/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(PatchDevice, req.body);
    const cur = getDevice(db, id);
    if (!cur) throw new HttpError(404, '기기를 찾을 수 없습니다');
    db.prepare('update devices set name = ?, allow_prompt_title = ? where id = ?').run(
      b.name ?? cur.name,
      (b.allowPromptTitle ?? cur.allowPromptTitle) ? 1 : 0,
      id,
    );
    return getDevice(db, id);
  });

  app.delete('/api/devices/:id', async (req, reply) => {
    const info = db.prepare('update devices set revoked_at = coalesce(revoked_at, ?) where id = ?').run(now().toISOString(), idParam(req.params));
    if (!info.changes) throw new HttpError(404, '기기를 찾을 수 없습니다');
    return reply.code(204).send();
  });
}
