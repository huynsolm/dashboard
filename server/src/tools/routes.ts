import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { HttpUrlSchema } from '../links.js';
import { HttpError, parse } from '../http.js';
import { getTool, listTools } from './repo.js';

const CreateTool = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,30}$/),
  name: z.string().trim().min(1).max(40),
  kind: z.enum(['coding', 'chat', 'server', 'api']),
  role: z.string().max(80).optional(),
  launchUrl: HttpUrlSchema.nullable().optional(),
  billingUrl: HttpUrlSchema.nullable().optional(),
});
const PatchTool = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  role: z.string().max(80).optional(),
  launchUrl: HttpUrlSchema.nullable().optional(),
  billingUrl: HttpUrlSchema.nullable().optional(),
});

export function registerToolRoutes(app: FastifyInstance, db: Database): void {
  app.get('/api/tools', async () => listTools(db));

  app.post('/api/tools', async (req, reply) => {
    const b = parse(CreateTool, req.body);
    if (getTool(db, b.slug)) throw new HttpError(409, '이미 있는 도구입니다');
    // 사용자가 추가한 도구는 이벤트 대응표가 없으므로 수동 등록 전용(auto_collect = 0 고정)
    db.prepare('insert into tools(slug, name, kind, auto_collect, role, launch_url, billing_url) values(?, ?, ?, 0, ?, ?, ?)').run(
      b.slug,
      b.name,
      b.kind,
      b.role ?? '',
      b.launchUrl ?? null,
      b.billingUrl ?? null,
    );
    return reply.code(201).send(getTool(db, b.slug));
  });

  app.patch('/api/tools/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const b = parse(PatchTool, req.body);
    const cur = getTool(db, slug);
    if (!cur) throw new HttpError(404, '도구를 찾을 수 없습니다');
    db.prepare('update tools set name = ?, role = ?, launch_url = ?, billing_url = ? where slug = ?').run(
      b.name ?? cur.name,
      b.role ?? cur.role,
      b.launchUrl !== undefined ? b.launchUrl : cur.launchUrl,
      b.billingUrl !== undefined ? b.billingUrl : cur.billingUrl,
      slug,
    );
    return getTool(db, slug);
  });
}
