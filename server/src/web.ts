import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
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

export function registerWeb(app: FastifyInstance, dir: string): void {
  // 상대 경로(WEB_DIR=./web/dist)도 받는다. @fastify/static은 절대 경로만 받고, 캐시 규칙도 절대 경로로 비교한다
  const webDir = resolve(dir);
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    reply.header('content-security-policy', CSP);
    return payload;
  });

  const hasWeb = existsSync(webDir);
  // wildcard: 다시 빌드해 파일 이름이 바뀌어도 재시작 없이 제공
  // 캐시: 빌드 해시가 붙은 /assets는 1년 immutable, 저장소에 둔 글꼴(/fonts)은 7일, 나머지는 매번 확인
  const assetsDir = resolve(webDir, 'assets') + sep;
  const fontsDir = resolve(webDir, 'fonts') + sep;
  if (hasWeb)
    app.register(fastifyStatic, {
      root: webDir,
      wildcard: true,
      index: false,
      setHeaders: (res, path) => {
        // Windows PowerShell 5.1의 `irm | iex`는 charset이 없으면 UTF-8로 읽지 않는다(한글·BOM이 깨짐)
        if (path.endsWith('.ps1')) res.header('content-type', 'text/plain; charset=utf-8');
        if (path.startsWith(assetsDir)) res.header('cache-control', 'public, max-age=31536000, immutable');
        else if (path.startsWith(fontsDir)) res.header('cache-control', 'public, max-age=604800');
      },
    });

  if (hasWeb) app.get('/', (_req, reply) => reply.header('cache-control', 'no-cache').sendFile('index.html', { cacheControl: false }));

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0];
    // /api, 파일(확장자 있음), GET이 아닌 요청은 화면으로 돌리지 않는다
    if (path.startsWith('/api/') || /\.[A-Za-z0-9]+$/.test(path) || req.method !== 'GET' || !hasWeb) return reply.code(404).send({ error: '찾을 수 없습니다' });
    // 화면 주소(/tasks/3 등)는 index.html로
    return reply.header('cache-control', 'no-cache').sendFile('index.html', { cacheControl: false });
  });
}
