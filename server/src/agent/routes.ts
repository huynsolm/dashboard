import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { HttpError } from '../http.js';
import { deviceByToken } from '../devices/repo.js';
import type { DeviceLimiter } from '../events/rateLimit.js';

// PC 설치 스크립트가 기기 토큰을 확인하는 곳. 로그인 쿠키는 쓰지 않는다.
// 마지막 수신 시각은 실제 이벤트만 반영하므로 여기서는 갱신하지 않는다.
export function registerAgentRoutes(app: FastifyInstance, db: Database, now: () => Date, limiter: DeviceLimiter): void {
  app.get('/api/agent/ping', async (req) => {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    const device = m ? deviceByToken(db, m[1]) : null;
    if (!device) throw new HttpError(401, '기기 토큰이 올바르지 않습니다');
    if (!limiter.allow(device.id, now().getTime())) throw new HttpError(429, '요청이 너무 많습니다');
    return { device: { id: device.id, name: device.name } };
  });
}
