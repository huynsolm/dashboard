import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useLive } from '../src/useLive';

class FakeES {
  static all: FakeES[] = [];
  listeners: Record<string, (() => void)[]> = {};
  closed = false;
  constructor(public url: string) {
    FakeES.all.push(this);
  }
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  emit(type: string) {
    for (const fn of this.listeners[type] ?? []) fn();
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeES.all = [];
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', FakeES);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Probe({ load, onLive }: { load: () => void; onLive: (v: boolean) => void }) {
  const { live } = useLive(load);
  onLive(live);
  return null;
}

test('open이면 live가 되고 불러오며, board 이벤트마다 다시 불러오고, 끊기면 5초 뒤 다시 연결한다', () => {
  const load = vi.fn();
  let live = false;
  render(<Probe load={load} onLive={(v) => (live = v)} />);
  expect(FakeES.all).toHaveLength(1);
  expect(FakeES.all[0].url).toBe('/api/stream');

  act(() => FakeES.all[0].emit('open'));
  expect(live).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);

  act(() => FakeES.all[0].emit('board'));
  expect(load).toHaveBeenCalledTimes(2);

  act(() => FakeES.all[0].emit('error'));
  expect(live).toBe(false);
  expect(FakeES.all[0].closed).toBe(true);
  act(() => vi.advanceTimersByTime(4_999));
  expect(FakeES.all).toHaveLength(1);
  act(() => vi.advanceTimersByTime(1));
  expect(FakeES.all).toHaveLength(2);
});

test('끊긴 동안에는 30초마다 폴링한다', () => {
  const load = vi.fn();
  render(<Probe load={load} onLive={() => {}} />);
  act(() => FakeES.all[0].emit('error'));
  // 재연결된 새 연결도 계속 실패한다고 본다
  act(() => vi.advanceTimersByTime(5_000));
  act(() => FakeES.all[1].emit('error'));
  act(() => vi.advanceTimersByTime(25_000));
  expect(load).toHaveBeenCalledTimes(1);
});
