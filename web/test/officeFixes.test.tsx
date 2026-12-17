import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { office, otask, otool, seat } from './fixtures';
import type { Office as OfficeData, TaskDetail } from '../src/types';

// 서버 응답을 테스트가 직접 풀어 준다
type Pending = { url: string; resolve: (v: unknown) => void; reject: (e: unknown) => void };
let pending: Pending[] = [];
let auto: ((url: string) => unknown) | null = null;
vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ApiError: real.ApiError,
    get: vi.fn(
      (url: string) =>
        new Promise((resolve, reject) => {
          if (auto) {
            try {
              resolve(auto(url));
            } catch (e) {
              reject(e);
            }
          } else pending.push({ url, resolve, reject });
        }),
    ),
    post: vi.fn(),
    recordOpen: vi.fn(),
  };
});
import { ApiError } from '../src/api';
import { useOffice } from '../src/useOffice';
import { Office } from '../src/pages/Office';

class FakeES {
  static all: FakeES[] = [];
  listeners: Record<string, (() => void)[]> = {};
  constructor() {
    FakeES.all.push(this);
  }
  addEventListener(t: string, fn: () => void) {
    (this.listeners[t] ??= []).push(fn);
  }
  emit(t: string) {
    for (const f of this.listeners[t] ?? []) f();
  }
  close() {}
}

const real = (title: string): OfficeData => office({ tools: [otool({ seats: [seat({ task: otask({ id: 901, title }) })] })] });

beforeEach(() => {
  pending = [];
  auto = null;
  FakeES.all = [];
  localStorage.clear();
  vi.stubGlobal('EventSource', FakeES);
  vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

test('미리보기로 바꾼 뒤 늦게 온 실제 응답은 버린다', async () => {
  const { result, rerender } = renderHook(({ demo }) => useOffice({ demo }), { initialProps: { demo: false } });
  expect(pending.map((p) => p.url)).toEqual(['/api/office']);
  rerender({ demo: true });
  const demoTools = result.current.office!.tools.length;
  await act(async () => pending[0].resolve(real('NEW-REAL')));
  expect(result.current.office!.tools.length).toBe(demoTools);
  expect(JSON.stringify(result.current.office)).not.toContain('NEW-REAL');
});

test('먼저 보낸 요청이 늦게 오면 나중 응답을 덮지 않는다', async () => {
  const { result } = renderHook(() => useOffice({ demo: false }));
  act(() => FakeES.all[0].emit('board'));
  expect(pending).toHaveLength(2);
  await act(async () => pending[1].resolve(real('NEW')));
  await act(async () => pending[0].resolve(real('OLD')));
  expect(result.current.office!.tools[0].seats[0].task!.title).toBe('NEW');
});

test('실시간 연결 중에도 60초마다 다시 확인하고, 숨은 탭에서는 쉬었다가 돌아오면 바로 받는다', async () => {
  vi.useFakeTimers();
  auto = () => real('x');
  renderHook(() => useOffice({ demo: false }));
  const { get } = await import('../src/api');
  const calls = () => (get as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === '/api/office').length;
  const base = calls();
  await act(async () => vi.advanceTimersByTime(60_000));
  expect(calls()).toBe(base + 1);
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => vi.advanceTimersByTime(180_000));
  expect(calls()).toBe(base + 1);
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(calls()).toBe(base + 2);
});

test('미리보기에서는 정기 확인도 하지 않는다', async () => {
  vi.useFakeTimers();
  renderHook(() => useOffice({ demo: true }));
  await act(async () => vi.advanceTimersByTime(180_000));
  expect(pending).toHaveLength(0);
});

test('미리보기 상세를 연 채 미리보기를 끄면 패널이 닫히고 가짜 번호를 서버에 묻지 않는다', async () => {
  auto = (url) => {
    if (url === '/api/office') return office({ tools: [otool()] });
    throw new Error(url);
  };
  history.replaceState(null, '', '/?demo=1');
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Codex, 작업 중/ }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('switch', { name: '미리보기' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  const { get } = await import('../src/api');
  expect((get as unknown as { mock: { calls: unknown[][] } }).mock.calls.some((c) => String(c[0]).startsWith('/api/tasks/'))).toBe(false);
});

// 서버는 같은 업무에 같은 도구·시작 시각을 돌려준다
function detailOf(t: ReturnType<typeof otask>): TaskDetail {
  return { ...t, status: 'running', notes: `${t.title} 메모`, completedBy: null, remote: null, events: [], session: null };
}

test('다른 업무를 고르면 이전 업무 내용이 남지 않는다', async () => {
  const a = otask({ id: 1, title: 'A 업무', projectName: '가람' });
  const b = otask({ id: 2, title: 'B 업무', projectName: '가람' });
  auto = (url) => (url === '/api/office' ? office({ tools: [otool({ seats: [seat({ task: a }), seat({ seatNo: 2, task: b })] })] }) : undefined);
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  auto = null;
  fireEvent.click(screen.getByRole('button', { name: /^Claude Code, 작업 중, A 업무/ }));
  await act(async () => pending.find((p) => p.url === '/api/tasks/1')!.resolve(detailOf(a)));
  expect(await screen.findByText('A 업무 메모')).toBeTruthy();
  const panel = screen.getByRole('complementary', { name: '실시간 세션' });
  fireEvent.click(within(panel).getByRole('button', { name: /Claude Code #2/ }));
  expect(screen.getByRole('dialog', { name: 'B 업무' })).toBeTruthy();
  expect(screen.queryByText('A 업무 메모')).toBeNull();
});

test('404를 본 상세 패널은 닫기 전까지 다시 묻지 않는다', async () => {
  const t = otask({ id: 5, title: '지운 업무' });
  auto = (url) => {
    if (url === '/api/office') return office({ tools: [otool({ seats: [seat({ task: t })] })] });
    throw new ApiError(404, 'not found');
  };
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Claude Code, 작업 중, 지운 업무/ }));
  expect(await screen.findByText('이 업무는 더 이상 없습니다')).toBeTruthy();
  const { get } = await import('../src/api');
  const asked = () => (get as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === '/api/tasks/5').length;
  const before = asked();
  await act(async () => FakeES.all[0].emit('board'));
  await act(async () => FakeES.all[0].emit('board'));
  expect(asked()).toBe(before);
  expect(screen.getByText('이 업무는 더 이상 없습니다')).toBeTruthy();
});

test('밤낮은 앱 테마를 바로 따른다', async () => {
  auto = () => office({ tools: [otool()] });
  const { container, rerender } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(container.querySelector('.office')!.classList.contains('day')).toBe(true);
  rerender(<Office night />);
  expect(container.querySelector('.office')!.classList.contains('night')).toBe(true);
});

test('세션 패널의 수동 도구 줄은 상태 대신 수동 표시', async () => {
  auto = () =>
    office({
      tools: [otool({ slug: 'gemini', name: 'Gemini', kind: 'chat', autoCollect: false, connection: 'manual', seats: [seat({ sessionId: null, task: otask({ projectName: '가람', displayStatus: 'running' }) })] })],
    });
  render(<Office night={false} />);
  const panel = await screen.findByRole('complementary', { name: '실시간 세션' });
  const row = within(panel).getByRole('button', { name: /Gemini/ });
  expect(row.textContent).toContain('수동');
  expect(row.textContent).not.toContain('●');
});

test('쉬는 자리에는 마지막 활동 시각을 보여 준다', async () => {
  auto = () => office({ tools: [otool({ connection: 'idle', lastActivityAt: new Date(Date.now() - 3 * 3600_000 - 60_000).toISOString(), seats: [seat({ sessionId: null })] })] });
  render(<Office night={false} />);
  const state = await screen.findByText((_t, el) => !!el?.classList.contains('state') && el.textContent === '쉬는 중 · 마지막 활동 3시간 전');
  // 좁은 화면에서 둘째 줄로 내릴 수 있게 시각 부분을 따로 감싼다
  expect(state.querySelector('.ago')?.textContent).toBe('마지막 활동 3시간 전');
});

function reuseScenario(newTool: 'same' | 'other') {
  const t = otask({ id: 3, title: 'manual', tool: 'gemini', toolName: 'Gemini', startedAt: '2026-12-16T00:00:00.000Z' });
  const gem = (task: ReturnType<typeof otask> | null) =>
    otool({ slug: 'gemini', name: 'Gemini', kind: 'chat', autoCollect: false, connection: 'manual', seats: [seat({ sessionId: null, task })] });
  const gpt = (task: ReturnType<typeof otask> | null) =>
    otool({ slug: 'chatgpt', name: 'ChatGPT', kind: 'chat', autoCollect: false, connection: 'manual', seats: [seat({ sessionId: null, task })] });
  let data = office({ tools: [gem(t), gpt(null)] });
  let tasksGone = false;
  auto = (url) => {
    if (url === '/api/office') return data;
    if (tasksGone) throw new ApiError(404, 'not found');
    return { ...t, status: 'running', notes: '', completedBy: null, remote: null, events: [], session: null };
  };
  return {
    remove() {
      tasksGone = true;
      data = office({ tools: [gem(null), gpt(null)] });
    },
    recreate() {
      const fresh = otask({ id: 3, title: `new-${newTool}`, startedAt: '2026-12-16T02:00:00.000Z' });
      data =
        newTool === 'same'
          ? office({ tools: [gem({ ...fresh, tool: 'gemini', toolName: 'Gemini' }), gpt(null)] })
          : office({ tools: [gem(null), gpt({ ...fresh, tool: 'chatgpt', toolName: 'ChatGPT' })] });
      tasksGone = false;
    },
  };
}

test.each(['same', 'other'] as const)('404 뒤 %s 도구가 같은 업무 번호를 받아도 패널은 그대로', async (which) => {
  const s = reuseScenario(which);
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Gemini, 수동 기록, manual/ }));
  await screen.findByRole('dialog', { name: 'manual' });
  s.remove();
  await act(async () => FakeES.all[0].emit('board'));
  await act(async () => FakeES.all[0].emit('board'));
  expect(await screen.findByText('이 업무는 더 이상 없습니다')).toBeTruthy();
  const { get } = await import('../src/api');
  const asked = () => (get as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === '/api/tasks/3').length;
  const before = asked();
  s.recreate();
  await act(async () => FakeES.all[0].emit('board'));
  await act(async () => FakeES.all[0].emit('board'));
  expect(screen.getByRole('dialog', { name: 'manual' })).toBeTruthy();
  expect(screen.getByText('이 업무는 더 이상 없습니다')).toBeTruthy();
  expect(asked()).toBe(before);
});

test('숨은 탭에서는 실시간 이벤트가 와도 받지 않고, 돌아오면 바로 받는다', async () => {
  auto = () => real('x');
  renderHook(() => useOffice({ demo: false }));
  const { get } = await import('../src/api');
  const calls = () => (get as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === '/api/office').length;
  await act(async () => {});
  const base = calls();
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => FakeES.all[0].emit('board'));
  expect(calls()).toBe(base);
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(calls()).toBe(base + 1);
});

test('숨은 동안 업무가 지워지고 같은 번호로 다른 업무가 생기면, 돌아왔을 때 삭제 안내를 보인다', async () => {
  const t = otask({ id: 3, title: 'manual', tool: 'chatgpt', toolName: 'ChatGPT', startedAt: '2026-12-16T00:00:00.000Z' });
  const gpt = otool({ slug: 'chatgpt', name: 'ChatGPT', kind: 'chat', autoCollect: false, connection: 'manual', seats: [seat({ sessionId: null, task: t })] });
  let detail: TaskDetail = { ...t, status: 'running', notes: '', completedBy: null, remote: null, events: [], session: null };
  auto = (url) => (url === '/api/office' ? office({ tools: [gpt] }) : detail);
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^ChatGPT, 수동 기록, manual/ }));
  await screen.findByRole('dialog', { name: 'manual' });
  // 숨은 동안 3번이 지워지고 Gemini의 새 업무가 3번을 받았다
  detail = { ...detail, title: 'replacement', tool: 'gemini', toolName: 'Gemini', startedAt: '2026-12-16T01:00:00.000Z' };
  await act(async () => FakeES.all[0].emit('board'));
  const dialog = screen.getByRole('dialog', { name: 'manual' });
  expect(within(dialog).getByText('이 업무는 더 이상 없습니다')).toBeTruthy();
  expect(dialog.textContent).not.toContain('replacement');
});
