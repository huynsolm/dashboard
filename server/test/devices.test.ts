import { test, expect } from 'vitest';
import { createDevice, deviceByToken } from '../src/devices/repo.js';
import { sha256hex } from '../src/crypto.js';
import { authedApp, memDb } from './helpers.js';

test('token format and hash storage', () => {
  const db = memDb();
  const { id, token } = createDevice(db, '집 PC', false);
  expect(token).toMatch(/^biny_[A-Za-z0-9_-]{43}$/);
  const row = db.prepare('select token_hash from devices').get() as { token_hash: string };
  expect(row.token_hash).toBe(sha256hex(token));
  expect(deviceByToken(db, token)).toEqual({ id, name: '집 PC', allowPromptTitle: false });
  expect(deviceByToken(db, 'biny_wrong')).toBeNull();
});

test('revoked device token is rejected', async () => {
  const { call, db } = authedApp();
  const { id, token } = (await call('POST', '/api/devices', { name: '회사 PC' })).json();
  expect(deviceByToken(db, token)?.id).toBe(id);
  expect((await call('DELETE', `/api/devices/${id}`)).statusCode).toBe(204);
  expect(deviceByToken(db, token)).toBeNull();
  const list = (await call('GET', '/api/devices')).json();
  expect(list[0]).toMatchObject({ id, revoked: true });
});

test('list never exposes hashes', async () => {
  const { call } = authedApp();
  const created = await call('POST', '/api/devices', { name: '집 PC', allowPromptTitle: true });
  expect(created.statusCode).toBe(201);
  const { token } = created.json();
  const res = await call('GET', '/api/devices');
  expect(res.body).not.toMatch(/token_hash|tokenHash/);
  expect(res.body).not.toContain(token);
  expect(res.json()[0]).toMatchObject({ name: '집 PC', allowPromptTitle: true, lastSeenAt: null, revoked: false });
});

test('patch allowPromptTitle', async () => {
  const { call } = authedApp();
  const { id } = (await call('POST', '/api/devices', { name: 'a' })).json();
  const res = await call('PATCH', `/api/devices/${id}`, { allowPromptTitle: true });
  expect(res.json()).toMatchObject({ id, allowPromptTitle: true });
  expect((await call('PATCH', '/api/devices/99', { allowPromptTitle: true })).statusCode).toBe(404);
});
