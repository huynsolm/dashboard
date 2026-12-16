import type { FastifyInstance, FastifyRequest } from 'fastify';
import { routeOf } from './routes.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// 기기 토큰(Bearer)으로만 받는 API는 쿠키를 쓰지 않으므로 검사하지 않는다
const TOKEN_ONLY = new Set(['/api/events']);

function originOf(value: string): string | null {
  try {
    const o = new URL(value).origin; // 스킴·호스트·포트
    return o === 'null' ? null : o.toLowerCase();
  } catch {
    return null;
  }
}

/** 이 요청이 다른 사이트(같은 biny.cloud의 다른 서브도메인 포함)에서 왔는가 */
function fromOtherSite(req: FastifyRequest, publicUrl: string): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site === 'same-site' || site === 'cross-site') return true;
  const origin = req.headers.origin;
  if (!origin) return false; // 브라우저 밖(명령줄 등) 요청. CSRF는 브라우저에서만 일어난다
  const o = originOf(origin);
  const allowed = new Set<string>();
  // 이 서버 자신의 출처. 스킴은 nginx가 보낸 X-Forwarded-Proto(trustProxy)를 따른다
  const own = req.host ? originOf(`${req.protocol}://${req.host}`) : null;
  if (own) allowed.add(own);
  const pub = publicUrl ? originOf(publicUrl) : null;
  if (pub) allowed.add(pub);
  return !o || !allowed.has(o);
}

// SameSite=Lax 쿠키는 *.biny.cloud 형제 사이트에서도 따라온다. 데이터를 바꾸는 요청은 출처를 확인한다.
export function registerCsrfGuard(app: FastifyInstance, publicUrl: string): void {
  app.addHook('onRequest', async (req, reply) => {
    if (SAFE_METHODS.has(req.method)) return;
    const route = routeOf(req);
    if (route && TOKEN_ONLY.has(route)) return;
    if (fromOtherSite(req, publicUrl)) return reply.code(403).send({ error: '다른 사이트에서 보낸 요청은 받지 않습니다' });
  });
}
