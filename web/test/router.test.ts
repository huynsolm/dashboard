import { test, expect, afterEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { navigate, replaceUrl, setLeaveGuard, useLocation, usePath, onInternalClick } from '../src/router';

afterEach(() => {
  setLeaveGuard(null);
  vi.restoreAllMocks();
});

const at = () => location.pathname + location.search;

test('useLocation updates when only the search string changes', () => {
  navigate('/today?date=2026-12-18');
  const { result } = renderHook(() => useLocation());
  act(() => {
    navigate('/today?date=2026-12-19');
  });
  expect(result.current.path).toBe('/today');
  expect(result.current.search.get('date')).toBe('2026-12-19');
});

test('navigate returns false and keeps the URL when the guard refuses', () => {
  navigate('/reports');
  setLeaveGuard(() => false);
  expect(navigate('/today')).toBe(false);
  expect(at()).toBe('/reports');
});

test('force skips the guard', () => {
  navigate('/reports');
  const guard = vi.fn(() => false);
  setLeaveGuard(guard);
  expect(navigate('/reports?kind=weekly', { force: true })).toBe(true);
  expect(at()).toBe('/reports?kind=weekly');
  expect(guard).not.toHaveBeenCalled();
});

test('a blocked internal click does not scroll', () => {
  navigate('/reports');
  setLeaveGuard(() => false);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const a = document.createElement('a');
  a.setAttribute('href', '/today');
  const e = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, currentTarget: a, preventDefault: () => {} };
  onInternalClick(e as unknown as React.MouseEvent<HTMLAnchorElement>);
  expect(scroll).not.toHaveBeenCalled();
  expect(at()).toBe('/reports');
});

test('back refused keeps the forward history', async () => {
  navigate('/a');
  navigate('/b');
  navigate('/c');
  history.back();
  await waitFor(() => expect(at()).toBe('/b'));
  setLeaveGuard(() => false);
  history.back(); // /a로 가려다 거부 → /b로 되돌아옴
  await waitFor(() => expect(at()).toBe('/b'));
  await new Promise((r) => setTimeout(r, 20));
  expect(at()).toBe('/b');
  setLeaveGuard(null);
  history.forward();
  await waitFor(() => expect(at()).toBe('/c'));
});

test('forward refused keeps the back history', async () => {
  navigate('/x');
  navigate('/y');
  history.back();
  await waitFor(() => expect(at()).toBe('/x'));
  setLeaveGuard(() => false);
  history.forward();
  await new Promise((r) => setTimeout(r, 30));
  expect(at()).toBe('/x');
  setLeaveGuard(null);
  history.forward();
  await waitFor(() => expect(at()).toBe('/y'));
  history.back();
  await waitFor(() => expect(at()).toBe('/x'));
});

test('a refused move asks once and does not notify subscribers', async () => {
  navigate('/p');
  navigate('/q');
  const { result } = renderHook(() => usePath());
  const renders: string[] = [];
  renders.push(result.current);
  const guard = vi.fn(() => false);
  setLeaveGuard(guard);
  history.back();
  await new Promise((r) => setTimeout(r, 40));
  expect(guard).toHaveBeenCalledTimes(1);
  expect(result.current).toBe('/q');
  expect(at()).toBe('/q');
});

test('replaceUrl keeps the entry index', async () => {
  navigate('/m');
  navigate('/n');
  replaceUrl('/n?demo=1');
  setLeaveGuard(() => false);
  history.back();
  await new Promise((r) => setTimeout(r, 30));
  expect(at()).toBe('/n?demo=1');
});
