import { test, expect } from 'vitest';
import { EVENT_KIND_LABEL, fullTime, LINK_TYPE_LABEL, progressLabel, SOURCE_LABEL, STATUS_LABEL, relTime } from '../src/labels';

test('every display status has a Korean label', () => {
  for (const s of ['running', 'waiting', 'approval', 'error', 'canceled', 'done', 'stale', 'unconfirmed'] as const) expect(STATUS_LABEL[s]).toBeTruthy();
  expect(STATUS_LABEL.unconfirmed).toBe('완료 확인 필요');
  expect(STATUS_LABEL.waiting).toBe('응답 대기');
});

test('link types and sources', () => {
  expect(Object.keys(LINK_TYPE_LABEL)).toHaveLength(10);
  expect(LINK_TYPE_LABEL.dev).toBe('개발·미리보기');
  expect(SOURCE_LABEL.github).toBe('자동(GitHub)');
  expect(SOURCE_LABEL.server).toBe('자동(서버)');
  expect(EVENT_KIND_LABEL.work_start).toBe('작업 시작');
});

test('progress label', () => {
  expect(progressLabel({ done: 3, total: 5 })).toBe('진행률 3/5');
  expect(progressLabel(null)).toBeNull();
});

test('relative time in Korean', () => {
  const now = new Date('2026-12-16T03:00:00Z');
  expect(relTime('2026-12-16T02:59:40Z', now)).toBe('방금');
  expect(relTime('2026-12-16T02:58:00Z', now)).toBe('2분 전');
  expect(relTime('2026-12-16T01:00:00Z', now)).toBe('2시간 전');
  expect(relTime('2026-12-15T01:00:00Z', now)).toBe('어제');
  expect(relTime('2026-12-10T01:00:00Z', now)).toBe('12/10');
});

test('full time is KST month/day hour:minute', () => {
  expect(fullTime('2026-12-16T15:05:00Z')).toBe('12/17 00:05');
});
