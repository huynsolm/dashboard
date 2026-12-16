import { test, expect } from 'vitest';
import { generate } from 'otplib';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { setupTotp } from '../src/auth/totp.js';
import { testDeps } from './helpers.js';

const DAY = 86_400_000;

async function appWithUser(pw: string) {
  const clock = { t: new Date('2026-12-16T03:00:00Z') };
  const deps = testDeps({ now: () => clock.t });
  deps.db.prepare('insert into users(id, password_hash) values(1, ?)').run(await hashPassword(pw));
  const { recoveryCodes } = setupTotp(deps.db);
  const secret = (deps.db.prepare('select totp_secret s from users').get() as { s: string }).s;
  const app = buildApp(deps);
  const totp = () => generate({ secret, epoch: Math.floor(clock.t.getTime() / 1000) });
  return { app, deps, clock, totp, recoveryCodes };
}

function login(app: ReturnType<typeof buildApp>, password: string, code: string, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: '/api/login', payload: { password, code }, headers });
}

function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : String(raw);
  return first.split(';')[0];
}

test('login requires password and totp', async () => {
  const { app, totp } = await appWithUser('pw-1234');
  expect((await login(app, 'pw-1234', '000000')).statusCode).toBe(401);
  expect((await login(app, 'wrong', await totp())).statusCode).toBe(401);
  const ok = await login(app, 'pw-1234', await totp());
  expect(ok.statusCode).toBe(204);
  expect(ok.headers['set-cookie']).toMatch(/biny_sid=.*HttpOnly/);
  expect(ok.headers['set-cookie']).toMatch(/SameSite=Lax/);
  const me = await app.inject({ url: '/api/me', headers: { cookie: cookieOf(ok) } });
  expect(me.statusCode).toBe(200);
  expect(me.json()).toEqual({ ok: true });
});

test('protected route needs session', async () => {
  const { app } = await appWithUser('pw');
  const res = await app.inject({ url: '/api/me' });
  expect(res.statusCode).toBe(401);
  expect(res.json()).toEqual({ error: '로그인이 필요합니다' });
  expect((await app.inject({ url: '/api/me', headers: { cookie: 'biny_sid=forged' } })).statusCode).toBe(401);
  expect((await app.inject({ url: '/api/health' })).statusCode).toBe(200);
});

test('recovery code works once', async () => {
  const { app, recoveryCodes } = await appWithUser('pw');
  expect(recoveryCodes).toHaveLength(8);
  expect(recoveryCodes[0]).toMatch(/^[A-Z2-9]{10}$/);
  expect((await login(app, 'pw', recoveryCodes[0])).statusCode).toBe(204);
  expect((await login(app, 'pw', recoveryCodes[0])).statusCode).toBe(401);
  expect((await login(app, 'pw', recoveryCodes[1])).statusCode).toBe(204);
});

test('5 failures in 15 minutes returns 429', async () => {
  const { app, clock, totp } = await appWithUser('pw');
  for (let i = 0; i < 5; i++) expect((await login(app, 'bad', '000000')).statusCode).toBe(401);
  expect((await login(app, 'pw', await totp())).statusCode).toBe(429);
  clock.t = new Date(clock.t.getTime() + 16 * 60_000);
  expect((await login(app, 'pw', await totp())).statusCode).toBe(204);
});

test('session expires after 14 days', async () => {
  const { app, clock, totp } = await appWithUser('pw');
  const cookie = cookieOf(await login(app, 'pw', await totp()));
  clock.t = new Date(clock.t.getTime() + 14 * DAY - 1000);
  expect((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode).toBe(200);
  clock.t = new Date(clock.t.getTime() + 2000);
  expect((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
});

test('logout ends the session', async () => {
  const { app, totp } = await appWithUser('pw');
  const cookie = cookieOf(await login(app, 'pw', await totp()));
  expect((await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } })).statusCode).toBe(204);
  expect((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
});

test('password change needs current password and logs out others', async () => {
  const { app, totp, clock } = await appWithUser('old-password-1');
  const a = cookieOf(await login(app, 'old-password-1', await totp()));
  clock.t = new Date(clock.t.getTime() + 60_000);
  const b = cookieOf(await login(app, 'old-password-1', await totp()));
  const change = (cookie: string, current: string, next: string) =>
    app.inject({ method: 'POST', url: '/api/account/password', headers: { cookie }, payload: { current, next } });
  expect((await change(a, 'wrong', 'new-password-123')).statusCode).toBe(401);
  expect((await change(a, 'old-password-1', 'short')).statusCode).toBe(400);
  expect((await change(a, 'old-password-1', 'new-password-123')).statusCode).toBe(204);
  expect((await app.inject({ url: '/api/me', headers: { cookie: a } })).statusCode).toBe(200);
  expect((await app.inject({ url: '/api/me', headers: { cookie: b } })).statusCode).toBe(401);
  expect((await login(app, 'old-password-1', await totp())).statusCode).toBe(401);
  clock.t = new Date(clock.t.getTime() + 30_000); // 이미 쓴 코드는 다시 못 쓰므로 다음 구간의 코드로
  expect((await login(app, 'new-password-123', await totp())).statusCode).toBe(204);
});

test('client ip comes from X-Forwarded-For behind docker bridge', async () => {
  const { app, totp } = await appWithUser('pw');
  const via = (ip: string) => ({ 'x-forwarded-for': ip });
  for (let i = 0; i < 5; i++) {
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'bad', code: '000000' }, headers: via('1.2.3.4'), remoteAddress: '172.18.0.1' });
    expect(res.statusCode).toBe(401);
  }
  const blocked = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw', code: await totp() }, headers: via('1.2.3.4'), remoteAddress: '172.18.0.1' });
  expect(blocked.statusCode).toBe(429);
  const other = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw', code: await totp() }, headers: via('5.6.7.8'), remoteAddress: '172.18.0.1' });
  expect(other.statusCode).toBe(204);
});

test('untrusted remote cannot spoof X-Forwarded-For', async () => {
  const { app, totp } = await appWithUser('pw');
  for (let i = 0; i < 5; i++) {
    await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'bad', code: '000000' }, headers: { 'x-forwarded-for': `9.9.9.${i}` }, remoteAddress: '8.8.8.8' });
  }
  const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw', code: await totp() }, headers: { 'x-forwarded-for': '9.9.9.99' }, remoteAddress: '8.8.8.8' });
  expect(res.statusCode).toBe(429);
});

test('퍼센트 인코딩한 주소로 보호 API를 우회할 수 없다', async () => {
  const app = buildApp(testDeps());
  for (const [method, url] of [
    ['GET', '/%61pi/me'],
    ['GET', '/api/%6de'],
    ['GET', '/%61pi/backup/export'],
    ['POST', '/%61pi/devices'],
    ['GET', '/%61pi/stream'],
  ] as const) {
    const r = await app.inject({ method, url, ...(method === 'POST' ? { payload: { name: 'x' } } : {}) });
    expect(r.statusCode, `${method} ${url}`).not.toBe(200);
    expect(r.statusCode, `${method} ${url}`).not.toBe(201);
  }
});

test('공개 API는 인코딩 여부와 관계없이 열려 있고 나머지 /api는 모두 로그인 필요', async () => {
  const app = buildApp(testDeps());
  expect((await app.inject({ method: 'GET', url: '/%61pi/health' })).statusCode).toBe(200);
  for (const url of ['/api/me', '/api/board', '/api/projects', '/api/devices', '/api/settings', '/api/system', '/api/backup/status', '/api/tools']) {
    expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
  }
});

test('한 번 쓴 인증 코드는 60초 안이라도 다시 쓸 수 없다', async () => {
  const { app, clock, totp } = await appWithUser('pw');
  const code = await totp();
  expect((await login(app, 'pw', code)).statusCode).toBe(204);
  expect((await login(app, 'pw', code)).statusCode).toBe(401); // 같은 코드 재사용
  clock.t = new Date(clock.t.getTime() + 10_000);
  expect((await login(app, 'pw', code)).statusCode).toBe(401); // 아직 같은 30초 구간
  clock.t = new Date(clock.t.getTime() + 30_000);
  expect((await login(app, 'pw', await totp())).statusCode).toBe(204); // 다음 구간의 새 코드
});

test('같은 코드로 동시에 로그인하면 하나만 통과한다', async () => {
  const { app, totp } = await appWithUser('pw');
  const code = await totp();
  const rs = await Promise.all([1, 2, 3, 4].map(() => login(app, 'pw', code)));
  expect(rs.map((r) => r.statusCode).sort()).toEqual([204, 401, 401, 401]);
});

test('2단계 인증 사용 기록은 JSON 백업에 들어가지 않고, 불러와도 바뀌지 않는다', async () => {
  const { exportJson } = await import('../src/backup/exportJson.js');
  const { importJson } = await import('../src/backup/importJson.js');
  const { app, deps, clock, totp } = await appWithUser('pw');
  expect((await login(app, 'pw', await totp())).statusCode).toBe(204);
  const file = JSON.parse(JSON.stringify(exportJson(deps.db, clock.t)));
  expect(JSON.stringify(file)).not.toMatch(/totp/i);
  // 예전 백업에 들어 있던 값(미래 구간)이 와도 무시한다
  file.data.settings.push({ key: 'totp.last_step', value: '99999999999' });
  await importJson(deps.db, file, deps.config.backupDir, clock.t);
  clock.t = new Date(clock.t.getTime() + 30_000);
  expect((await login(app, 'pw', await totp())).statusCode).toBe(204);
});
