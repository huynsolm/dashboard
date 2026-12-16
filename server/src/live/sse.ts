import type { FastifyInstance } from 'fastify';
import type { Bus } from './bus.js';
import { routeOf } from '../auth/routes.js';

const PING_MS = 25_000;
// 변경 알림이 필요 없는 요청(로그인·열람 기록 등)
const QUIET = new Set(['/api/login', '/api/logout', '/api/link-opens', '/api/links/parse']);

export function registerLive(app: FastifyInstance, bus: Bus): void {
  // 데이터를 바꾸는 요청이 성공하면 화면에 알린다
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const route = routeOf(req);
    if (!route || !route.startsWith('/api/') || QUIET.has(route) || reply.statusCode >= 400) return;
    bus.emit('board');
  });

  const open = new Set<() => void>();
  app.addHook('onClose', async () => {
    for (const end of [...open]) end();
    bus.close();
  });

  app.get('/api/stream', (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no', // nginx 버퍼링 끔
    });
    res.write(': connected\n\n');
    const off = bus.on(() => res.write('event: board\ndata: {}\n\n'));
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    const end = () => {
      off();
      clearInterval(ping);
      open.delete(end);
      if (!res.writableEnded) res.end();
    };
    open.add(end);
    req.raw.on('close', end);
  });
}
