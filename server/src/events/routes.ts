import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { HttpError, parse } from '../http.js';
import { deviceByToken } from '../devices/repo.js';
import { EventSchema } from './schema.js';
import { ingestEvent, type IngestHooks } from './ingest.js';

const PER_MINUTE = 120;

export function registerEventRoutes(app: FastifyInstance, db: Database, now: () => Date, hooks: IngestHooks = {}): void {
  const recent = new Map<number, number[]>(); // 기기별 최근 1분 요청 시각

  app.post('/api/events', { bodyLimit: 32 * 1024 }, async (req, reply) => {
    const auth = req.headers.authorization ?? '';
    const m = /^Bearer\s+(\S+)$/i.exec(auth);
    const device = m ? deviceByToken(db, m[1]) : null;
    if (!device) throw new HttpError(401, '기기 토큰이 올바르지 않습니다');

    const t = now().getTime();
    const list = (recent.get(device.id) ?? []).filter((x) => x > t - 60_000);
    if (list.length >= PER_MINUTE) {
      recent.set(device.id, list);
      throw new HttpError(429, '요청이 너무 많습니다');
    }
    list.push(t);
    recent.set(device.id, list);

    const input = parse(EventSchema, req.body);
    const tool = db.prepare('select auto_collect from tools where slug = ?').get(input.tool) as { auto_collect: number } | undefined;
    if (!tool?.auto_collect) throw new HttpError(400, '자동 수집 대상이 아닌 도구입니다');

    const result = ingestEvent(db, device, input, now(), hooks);
    return reply.code(202).send(result);
  });
}
