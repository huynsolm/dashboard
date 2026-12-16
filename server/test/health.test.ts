import { test, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { testDeps } from './helpers.js';

test('GET /api/health returns ok', async () => {
  const app = buildApp(testDeps());
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ ok: true });
});
