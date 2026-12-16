import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export function registerWeb(app: FastifyInstance, webDir: string): void {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    reply.header('content-security-policy', CSP);
    return payload;
  });

  const hasWeb = existsSync(webDir);
  // wildcard: 다시 빌드해 파일 이름이 바뀌어도 재시작 없이 제공
  if (hasWeb) app.register(fastifyStatic, { root: webDir, wildcard: true, index: false });

  if (hasWeb) app.get('/', (_req, reply) => reply.header('cache-control', 'no-cache').sendFile('index.html'));

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0];
    // /api, 파일(확장자 있음), GET이 아닌 요청은 화면으로 돌리지 않는다
    if (path.startsWith('/api/') || /\.[A-Za-z0-9]+$/.test(path) || req.method !== 'GET' || !hasWeb) return reply.code(404).send({ error: '찾을 수 없습니다' });
    // 화면 주소(/tasks/3 등)는 index.html로
    return reply.header('cache-control', 'no-cache').sendFile('index.html');
  });
}
