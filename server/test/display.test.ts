import { test, expect } from 'vitest';
import { displayStatus } from '../src/tasks/display.js';

test('stale and unconfirmed', () => {
  const t = { status: 'running' as const, lastEventAt: '2026-12-16T00:00:00Z' };
  expect(displayStatus(t, 'open', new Date('2026-12-16T02:59:00Z'), 3)).toBe('running');
  expect(displayStatus(t, 'open', new Date('2026-12-16T03:01:00Z'), 3)).toBe('stale');
  expect(displayStatus({ ...t, status: 'waiting' }, 'ended', new Date('2026-12-16T00:10:00Z'), 3)).toBe('unconfirmed');
  expect(displayStatus({ ...t, status: 'done' }, 'ended', new Date('2026-12-17T00:00:00Z'), 3)).toBe('done');
  expect(displayStatus({ ...t, status: 'error' }, 'open', new Date('2026-12-17T00:00:00Z'), 3)).toBe('error');
  expect(displayStatus({ ...t, status: 'approval' }, null, new Date('2026-12-16T00:30:00Z'), 3)).toBe('approval');
});
