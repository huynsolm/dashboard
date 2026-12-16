import { test, expect } from 'vitest';
import { seedTools, TOOL_SLUGS } from '../src/tools/seed.js';
import { authedApp, memDb } from './helpers.js';

test('seed inserts 7 tools', () => {
  const db = memDb();
  const rows = db.prepare('select slug, kind, auto_collect from tools order by rowid').all() as { slug: string; kind: string; auto_collect: number }[];
  expect(rows.map((r) => r.slug)).toEqual([...TOOL_SLUGS]);
  const auto = Object.fromEntries(rows.map((r) => [r.slug, r.auto_collect]));
  expect(auto).toEqual({ 'claude-code': 1, codex: 1, antigravity: 1, gemini: 0, chatgpt: 0, hermes: 1, openclaw: 1 });
});

test('seed keeps edited role', () => {
  const db = memDb();
  db.prepare("update tools set role = '내 역할' where slug = 'codex'").run();
  seedTools(db);
  expect(db.prepare("select role from tools where slug = 'codex'").get()).toEqual({ role: '내 역할' });
  expect(db.prepare('select count(*) c from tools').get()).toEqual({ c: 7 });
});

test('list and edit tools', async () => {
  const { call } = authedApp();
  const list = (await call('GET', '/api/tools')).json();
  expect(list[0]).toMatchObject({ slug: 'claude-code', name: 'Claude Code', kind: 'coding', autoCollect: true, launchUrl: 'https://claude.ai/code' });
  const res = await call('PATCH', '/api/tools/gemini', { role: '조사', billingUrl: 'https://one.google.com' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ slug: 'gemini', role: '조사', billingUrl: 'https://one.google.com', autoCollect: false });
  expect((await call('PATCH', '/api/tools/nope', { role: 'x' })).statusCode).toBe(404);
  expect((await call('PATCH', '/api/tools/gemini', { launchUrl: 'javascript:x' })).statusCode).toBe(400);
});

test('user tool is manual only', async () => {
  const { call } = authedApp();
  const res = await call('POST', '/api/tools', { slug: 'perplexity', name: 'Perplexity', kind: 'chat', autoCollect: true });
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({ slug: 'perplexity', autoCollect: false });
  expect((await call('POST', '/api/tools', { slug: 'perplexity', name: 'P', kind: 'chat' })).statusCode).toBe(409);
});

test('bad slug → 400', async () => {
  const { call } = authedApp();
  for (const slug of ['A', 'Bad Slug', 'x'.repeat(31), '한글']) {
    expect((await call('POST', '/api/tools', { slug, name: 'x', kind: 'chat' })).statusCode).toBe(400);
  }
});
