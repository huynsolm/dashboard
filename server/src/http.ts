import type { FastifyInstance } from 'fastify';
import { ZodError, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value); // ZodError → 400 (아래 오류 처리기)
}

export function idParam(params: unknown): number {
  const id = Number((params as { id?: string }).id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, '찾을 수 없습니다');
  return id;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof ZodError) return reply.code(400).send({ error: '입력값이 올바르지 않습니다' });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      const msg = status === 413 ? '요청이 너무 큽니다' : status === 429 ? '요청이 너무 많습니다' : '요청이 올바르지 않습니다';
      return reply.code(status).send({ error: msg });
    }
    reply.log.error(err);
    return reply.code(500).send({ error: '서버 오류가 발생했습니다' });
  });
}
