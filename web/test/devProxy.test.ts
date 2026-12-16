// @vitest-environment node
// 실제 Vite 개발 서버의 프록시를 거쳐 API 서버에 로그인·변경 요청을 보낸다(CSRF 검사가 개발 환경을 막지 않는지).
import { test, expect, afterAll } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { generate } from 'otplib';
import { buildApp } from '../../server/src/app';
import { openDb } from '../../server/src/db/db';
import { migrate } from '../../server/src/db/migrate';
import { loadConfig } from '../../server/src/config';
import { hashPassword } from '../../server/src/auth/password';
import { setupTotp } from '../../server/src/auth/totp';

let vite: ViteDevServer | undefined;
let api: ReturnType<typeof buildApp> | undefined;
afterAll(async () => {
  await vite?.close();
  await api?.close();
});

test('Vite 개발 프록시를 거친 로그인과 변경 요청이 통과하고, 다른 사이트 요청은 막힌다', async () => {
  const db = openDb(':memory:');
  migrate(db);
  db.prepare('insert into users(id, password_hash) values(1, ?)').run(await hashPassword('dev-password-1234'));
  const { secret } = setupTotp(db);
  api = buildApp({ db, config: { ...loadConfig({}), cookieSecure: false, webDir: '/nonexistent' } });
  const apiUrl = await api.listen({ host: '127.0.0.1', port: 0 });

  process.env.API_TARGET = apiUrl;
  vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  await vite.listen();
  const addr = vite.httpServer!.address() as { port: number };
  const origin = `http://127.0.0.1:${addr.port}`;

  const code = await generate({ secret });
  const login = await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ password: 'dev-password-1234', code }),
  });
  expect(login.status).toBe(204);
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  expect(cookie).toMatch(/^biny_sid=/);

  const save = await fetch(`${origin}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie, origin, 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ staleHours: 4 }),
  });
  expect(save.status).toBe(200);

  const evil = await fetch(`${origin}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie, origin: 'https://evil.biny.cloud' },
    body: JSON.stringify({ staleHours: 5 }),
  });
  expect(evil.status).toBe(403);
}, 30_000);
