import { test, expect } from 'vitest';
import { kstDate, kstDayRange } from '../src/time.js';

test('kstDate crosses midnight at 15:00 UTC', () => {
  expect(kstDate('2026-12-16T14:59:59Z')).toBe('2026-12-16');
  expect(kstDate('2026-12-16T15:00:00Z')).toBe('2026-12-17');
});

test('kstDayRange', () => {
  expect(kstDayRange('2026-12-17')).toEqual({ startUtc: '2026-12-16T15:00:00.000Z', endUtc: '2026-12-17T15:00:00.000Z' });
});

test('kstDate ignores process TZ', () => {
  expect(process.env.TZ).toBe('UTC');
  expect(kstDate('2026-12-31T23:30:00+09:00')).toBe('2026-12-31');
  expect(kstDate(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01-01');
});
