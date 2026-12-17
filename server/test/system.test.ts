import { test, expect } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { systemStatus } from '../src/system.js';
import { authedApp, tmpDir } from './helpers.js';
import { loadConfig } from '../src/config.js';

test('system status reads meminfo and disk', async () => {
  const dir = tmpDir();
  const meminfo = join(dir, 'meminfo');
  writeFileSync(meminfo, 'MemTotal:        8000000 kB\nMemFree:          100000 kB\nMemAvailable:    2000000 kB\n');
  const s = await systemStatus({ dataDir: dir, meminfoPath: meminfo });
  expect(s.memUsedPct).toBe(75);
  expect(s.diskUsedPct).toBeGreaterThanOrEqual(0);
  expect(s.diskUsedPct).toBeLessThanOrEqual(100);
  expect(s.uptimeSec).toBeGreaterThanOrEqual(0);
  expect(s.appMemMb).toBeGreaterThan(0);
});

test('system status returns null for what it cannot read', async () => {
  const s = await systemStatus({ dataDir: '/no/such/dir', meminfoPath: '/no/such/meminfo' });
  expect(s.memUsedPct).toBeNull();
  expect(s.diskUsedPct).toBeNull();
});

test('GET /api/system works without /proc/meminfo', async () => {
  const { call } = authedApp({ config: { ...loadConfig({}), cookieSecure: false, dataDir: '/no/such/dir', meminfoPath: '/no/such/meminfo' } });
  const res = await call('GET', '/api/system');
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ memUsedPct: null, diskUsedPct: null });
});

test('settings api', async () => {
  const { call } = authedApp();
  expect((await call('GET', '/api/settings')).json()).toEqual({ staleHours: 3, hostingerUrl: 'https://hpanel.hostinger.com' });
  expect((await call('PATCH', '/api/settings', { staleHours: 5 })).json()).toMatchObject({ staleHours: 5 });
  expect((await call('PATCH', '/api/settings', { staleHours: 0 })).statusCode).toBe(400);
  expect((await call('PATCH', '/api/settings', { hostingerUrl: 'javascript:1' })).statusCode).toBe(400);
});

test('serves the web app and falls back to index.html, api 404 stays json', async () => {
  const web = tmpDir();
  mkdirSync(join(web, 'assets'));
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>BINY</title>');
  writeFileSync(join(web, 'assets', 'app.js'), 'console.log(1)');
  const { app, call } = authedApp({ config: { ...loadConfig({}), cookieSecure: false, webDir: web } });
  const root = await app.inject({ url: '/' });
  expect(root.statusCode).toBe(200);
  expect(root.body).toContain('BINY');
  const page = await app.inject({ url: '/tasks/3' });
  expect(page.statusCode).toBe(200);
  expect(page.body).toContain('BINY');
  expect(page.headers['x-content-type-options']).toBe('nosniff');
  expect(page.headers['content-security-policy']).toContain("default-src 'self'");
  expect((await app.inject({ url: '/assets/app.js' })).body).toBe('console.log(1)');
  const missing = await app.inject({ url: '/assets/old-hash.js' });
  expect(missing.statusCode).toBe(404);
  expect(missing.headers['content-type']).not.toMatch(/html/);
  const api = await app.inject({ url: '/api/nope' });
  expect(api.statusCode).toBe(401); // 로그인 없이 /api는 401
  const apiAuthed = await call('GET', '/api/nope');
  expect(apiAuthed.statusCode).toBe(404);
  expect(apiAuthed.json()).toEqual({ error: '찾을 수 없습니다' });
  expect((await app.inject({ method: 'POST', url: '/somewhere' })).statusCode).toBe(404);
});

test('해시된 /assets는 1년 immutable, /fonts는 7일 캐시, 화면 주소는 no-cache', async () => {
  const web = tmpDir();
  mkdirSync(join(web, 'assets'));
  mkdirSync(join(web, 'fonts', 'pixel'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>BINY</title>');
  writeFileSync(join(web, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(join(web, 'fonts', 'pixel', 'pixel.css'), '@font-face{}');
  writeFileSync(join(web, 'favicon.svg'), '<svg/>');
  const { app } = authedApp({ config: { ...loadConfig({}), cookieSecure: false, webDir: web } });
  expect((await app.inject({ url: '/assets/index-abc123.js' })).headers['cache-control']).toBe('public, max-age=31536000, immutable');
  expect((await app.inject({ url: '/fonts/pixel/pixel.css' })).headers['cache-control']).toBe('public, max-age=604800');
  expect((await app.inject({ url: '/favicon.svg' })).headers['cache-control']).toBe('public, max-age=0');
  expect((await app.inject({ url: '/' })).headers['cache-control']).toBe('no-cache');
  expect((await app.inject({ url: '/board' })).headers['cache-control']).toBe('no-cache');
});

test('WEB_DIR가 상대 경로여도 /assets·/fonts 캐시 규칙이 맞는다', async () => {
  const web = tmpDir();
  mkdirSync(join(web, 'assets'));
  mkdirSync(join(web, 'fonts'));
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  writeFileSync(join(web, 'assets', 'a-1.js'), '1');
  writeFileSync(join(web, 'fonts', 'f.css'), '@font-face{}');
  const rel = relative(process.cwd(), web);
  const { app } = authedApp({ config: { ...loadConfig({}), cookieSecure: false, webDir: rel } });
  expect((await app.inject({ url: '/assets/a-1.js' })).headers['cache-control']).toBe('public, max-age=31536000, immutable');
  expect((await app.inject({ url: '/fonts/f.css' })).headers['cache-control']).toBe('public, max-age=604800');
});
