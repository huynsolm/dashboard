import { test, expect, afterEach } from 'vitest';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID as uuid } from 'node:crypto';
import { authedApp } from './helpers.js';
import { createDevice } from '../src/devices/repo.js';
import { createBus } from '../src/live/bus.js';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

function openStream(port: number, cookie?: string): Promise<{ status: number; type?: string; chunks: string[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/api/stream', headers: cookie ? { cookie } : {} }, (res) => {
      const chunks: string[] = [];
      res.setEncoding('utf8');
      res.on('data', (c: string) => chunks.push(c));
      res.on('error', () => {});
      resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'], chunks, close: () => req.destroy() });
    });
    req.on('error', reject);
    req.end();
  });
}

test('bus coalesces bursts within 500ms', async () => {
  const bus = createBus(50);
  let n = 0;
  const off = bus.on(() => n++);
  bus.emit('board');
  bus.emit('board');
  bus.emit('board');
  await new Promise((r) => setTimeout(r, 80));
  expect(n).toBe(1);
  off();
  bus.emit('board');
  await new Promise((r) => setTimeout(r, 80));
  expect(n).toBe(1);
});

test('stream sends one board event for a burst of ingests', async () => {
  const { app, db, cookie } = authedApp();
  const { token } = createDevice(db, 'pc', false);
  await app.listen({ port: 0, host: '127.0.0.1' });
  cleanups.push(() => app.close());
  const port = (app.server.address() as AddressInfo).port;
  const stream = await openStream(port, cookie);
  cleanups.push(stream.close);
  expect(stream.status).toBe(200);
  expect(stream.type).toMatch(/text\/event-stream/);
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`http://127.0.0.1:${port}/api/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: uuid(), tool: 'claude-code', event: 'UserPromptSubmit', sessionId: 's1' }),
    });
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 700));
  const all = stream.chunks.join('');
  expect(all.match(/event: board\ndata: \{\}\n\n/g)).toHaveLength(1);
});

test('task changes also notify the stream', async () => {
  const { app, cookie } = authedApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  cleanups.push(() => app.close());
  const port = (app.server.address() as AddressInfo).port;
  const stream = await openStream(port, cookie);
  cleanups.push(stream.close);
  await fetch(`http://127.0.0.1:${port}/api/projects`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'p' }) });
  await new Promise((r) => setTimeout(r, 700));
  expect(stream.chunks.join('')).toContain('event: board');
});

test('stream without cookie → 401', async () => {
  const { app } = authedApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  cleanups.push(() => app.close());
  const port = (app.server.address() as AddressInfo).port;
  const stream = await openStream(port);
  cleanups.push(stream.close);
  expect(stream.status).toBe(401);
});
