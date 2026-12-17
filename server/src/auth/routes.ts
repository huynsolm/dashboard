import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { hashPassword, verifyPassword } from './password.js';
import { checkSecondFactor } from './totp.js';
import { createSession, deleteOtherSessions, deleteSession, getSession, SESSION_MS } from './loginSessions.js';
import { isLoginBlocked, recordLoginFailure } from './rateLimit.js';

export const COOKIE = 'biny_sid';
const PUBLIC_PATHS = new Set(['/api/health', '/api/login', '/api/events', '/api/agent/ping']);

const LoginBody = z.object({ password: z.string().min(1).max(200), code: z.string().min(1).max(20) });
const PasswordBody = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) });

/** 요청이 매칭된 라우트 패턴(예: /api/tasks/:id). 없는 주소면 undefined */
export function routeOf(req: FastifyRequest): string | undefined {
  return req.routeOptions.url;
}

function decodedPath(req: FastifyRequest): string {
  const raw = req.url.split('?')[0];
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function sessionId(req: FastifyRequest): string | undefined {
  return req.cookies[COOKIE];
}

export function registerAuth(app: FastifyInstance, deps: AppDeps, now: () => Date): void {
  const { db, config } = deps;

  app.addHook('onRequest', async (req, reply) => {
    // 원본 주소 문자열(req.url)이 아니라 라우터가 실제로 찾은 라우트로 판단한다.
    // req.url로 판단하면 /%61pi/me처럼 인코딩한 주소가 검사를 건너뛴다.
    const route = routeOf(req);
    const isApi = route?.startsWith('/api/') || decodedPath(req).startsWith('/api/');
    if (!isApi || (route && PUBLIC_PATHS.has(route))) return;
    const sid = sessionId(req);
    if (!sid || !getSession(db, sid, now())) {
      return reply.code(401).send({ error: '로그인이 필요합니다' });
    }
  });

  app.post('/api/login', async (req, reply) => {
    const t = now();
    if (isLoginBlocked(db, req.ip, t)) {
      return reply.code(429).send({ error: '로그인 시도가 너무 많습니다. 15분 뒤에 다시 시도하세요.' });
    }
    const body = LoginBody.safeParse(req.body);
    const user = db.prepare('select password_hash from users where id = 1').get() as { password_hash: string } | undefined;
    const ok =
      body.success &&
      !!user &&
      (await verifyPassword(user.password_hash, body.data.password)) &&
      (await checkSecondFactor(db, body.data.code, t));
    if (!ok) {
      recordLoginFailure(db, req.ip, t);
      return reply.code(401).send({ error: '비밀번호 또는 인증 코드가 맞지 않습니다' });
    }
    const sid = createSession(db, t);
    reply.setCookie(COOKIE, sid, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: SESSION_MS / 1000,
    });
    return reply.code(204).send();
  });

  app.post('/api/logout', async (req, reply) => {
    const sid = sessionId(req);
    if (sid) deleteSession(db, sid);
    reply.clearCookie(COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/me', async () => ({ ok: true }));

  app.post('/api/account/password', async (req, reply) => {
    const body = PasswordBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: '입력값이 올바르지 않습니다' });
    const user = db.prepare('select password_hash from users where id = 1').get() as { password_hash: string };
    if (!(await verifyPassword(user.password_hash, body.data.current))) {
      return reply.code(401).send({ error: '현재 비밀번호가 맞지 않습니다' });
    }
    if (body.data.next.length < 12) return reply.code(400).send({ error: '새 비밀번호는 12자 이상이어야 합니다' });
    db.prepare('update users set password_hash = ? where id = 1').run(await hashPassword(body.data.next));
    deleteOtherSessions(db, sessionId(req)!);
    return reply.code(204).send();
  });
}
