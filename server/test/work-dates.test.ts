import { test, expect } from 'vitest';
import { KstDaySchema, addDays, weekdayOf, weekRange, kstToday } from '../src/work/dates.js';

test('KstDaySchema accepts real dates and rejects impossible ones', () => {
  expect(KstDaySchema.safeParse('2026-12-31').success).toBe(true);
  expect(KstDaySchema.safeParse('2026-02-30').success).toBe(false);
  expect(KstDaySchema.safeParse('2026-1-5').success).toBe(false);
});
test('addDays crosses month and year', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
});
test('weekdayOf and weekRange', () => {
  expect(weekdayOf('2026-12-14')).toBe(1);
  expect(weekdayOf('2026-12-20')).toBe(7);
  expect(weekRange('2026-12-28', false)).toEqual({ start: '2026-12-28', end: '2027-01-01' });
  expect(weekRange('2026-12-28', true)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  expect(() => weekRange('2026-12-29', false)).toThrow();
});
test('kstToday follows the KST day boundary', () => {
  expect(kstToday(new Date('2026-12-18T14:59:59Z'))).toBe('2026-12-18');
  expect(kstToday(new Date('2026-12-18T15:00:00Z'))).toBe('2026-12-19');
});
