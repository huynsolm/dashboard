import { test, expect, afterEach, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { demoOffice } from '../src/office/demo';
import { seatLook } from '../src/office/model';
import { useOffice } from '../src/useOffice';

const NOW = new Date('2026-12-16T03:00:00.000Z');
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('0~7 step 안에 모든 포즈가 한 번 이상 나온다', () => {
  const poses = new Set<string>();
  for (let s = 0; s < 8; s++) for (const t of demoOffice(s, NOW).tools) for (const seat of t.seats) poses.add(seatLook(t, seat).pose);
  for (const p of ['type', 'raise', 'look', 'alert', 'doze', 'done', 'sleep', 'empty']) expect(poses).toContain(p);
});

test('도구 7개와 Claude Code 자리 6개', () => {
  const o = demoOffice(0, NOW);
  expect(o.tools.map((t) => [t.slug, t.kind, t.autoCollect])).toEqual([
    ['claude-code', 'coding', true],
    ['codex', 'coding', true],
    ['antigravity', 'coding', true],
    ['gemini', 'chat', false],
    ['chatgpt', 'chat', false],
    ['hermes', 'server', true],
    ['openclaw', 'server', true],
  ]);
  expect(o.tools[0].seats).toHaveLength(6);
});

test('충돌 한 쌍이 있다', () => {
  const o = demoOffice(0, NOW);
  const conflicted = o.tools.flatMap((t) => t.seats.filter((s) => s.task?.conflict).map((s) => s.task!.tool));
  expect(conflicted.length).toBe(2);
  expect(new Set(conflicted).size).toBe(2);
});

test('수동 도구는 manual이다', () => {
  for (const t of demoOffice(0, NOW).tools.filter((x) => !x.autoCollect)) expect(t.connection).toBe('manual');
});

test('모든 URL 호스트는 example.com이고 프로젝트는 demo-*', () => {
  for (let s = 0; s < 8; s++) {
    const json = JSON.stringify(demoOffice(s, NOW));
    for (const m of json.matchAll(/https?:\/\/([^/"]+)/g)) expect(m[1]).toBe('example.com');
    for (const m of json.matchAll(/"projectName":"([^"]+)"/g)) expect(m[1]).toMatch(/^demo-/);
  }
});

test('같은 step은 같은 결과', () => {
  expect(JSON.stringify(demoOffice(3, NOW))).toBe(JSON.stringify(demoOffice(3, NOW)));
  expect(JSON.stringify(demoOffice(3, NOW))).not.toBe(JSON.stringify(demoOffice(4, NOW)));
});

test('useOffice 미리보기는 서버를 부르지 않고 4초마다 다음 장면으로 간다', () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const fetchSpy = vi.fn();
  const esSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('EventSource', esSpy);
  const { result } = renderHook(() => useOffice({ demo: true }));
  const first = JSON.stringify(result.current.office!.tools);
  expect(result.current.live).toBe(false);
  act(() => vi.advanceTimersByTime(4_000));
  expect(JSON.stringify(result.current.office!.tools)).not.toBe(first);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(esSpy).not.toHaveBeenCalled();
});
