import { z } from 'zod';
import { kstDate } from '../time.js';

// KST 날짜 문자열 `YYYY-MM-DD`(실제 있는 날짜만)
export const KstDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), '날짜가 올바르지 않습니다');

const DAY_MS = 86_400_000;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** 월=1 … 일=7 */
export function weekdayOf(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function weekRange(monday: string, weekend: boolean): { start: string; end: string } {
  if (weekdayOf(monday) !== 1) throw new Error(`not a Monday: ${monday}`);
  return { start: monday, end: addDays(monday, weekend ? 6 : 4) };
}

export function kstToday(now: Date): string {
  return kstDate(now);
}
