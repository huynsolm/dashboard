import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { office, otool } from './fixtures';
import type { Board } from '../src/types';

const board: Board = {
  today: { todos: [{ id: 1, projectId: 1, title: '오늘 할 일 하나', status: 'todo', startDate: null, dueDate: '2026-12-16', completedAt: null, url: null, createdAt: 'x', projectName: '가람', overdue: false }] },
  recentLinks: [],
  recent: [],
  projects: [{ id: 1, name: '가람 프로젝트', status: 'active', pinned: false, links: [], todos: [], progress: null, tasks: [] }],
  unassigned: [],
  counts: { approval: 0, error: 0, conflict: 0 },
};

vi.mock('../src/api', () => ({
  get: vi.fn(async (url: string) => {
    if (url === '/api/me') return {};
    if (url.startsWith('/api/board')) return board;
    if (url === '/api/office') return office({ tools: [otool()] });
    throw new Error(url);
  }),
  post: vi.fn(),
  recordOpen: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
}));
import { App } from '../src/App';

class FakeES {
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('EventSource', FakeES);
  vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const menu = () => within(document.querySelector('nav.menu') as HTMLElement);

test('토글을 누를 때만 저장한다', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(localStorage.getItem('officeView')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '보드' }));
  expect(location.pathname).toBe('/board');
  expect(localStorage.getItem('officeView')).toBe('board');
  await screen.findByText('가람 프로젝트');
  fireEvent.click(menu().getByRole('link', { name: /오피스/ }));
  expect(location.pathname).toBe('/');
  expect(localStorage.getItem('officeView')).toBe('board');
  await screen.findByRole('heading', { name: '4F 개발팀' });
  // 보드 화면의 [오피스] 토글은 저장한다
  fireEvent.click(screen.getByRole('button', { name: '보드' }));
  fireEvent.click(await screen.findByRole('button', { name: '오피스' }));
  expect(localStorage.getItem('officeView')).toBe('office');
  expect(location.pathname).toBe('/');
});

test('첫 진입 때만 복원한다', async () => {
  localStorage.setItem('officeView', 'board');
  render(<App />);
  await screen.findByText('가람 프로젝트');
  expect(location.pathname).toBe('/board');
  fireEvent.click(menu().getByRole('link', { name: /오피스/ }));
  expect(location.pathname).toBe('/');
  expect(await screen.findByRole('heading', { name: '4F 개발팀' })).toBeTruthy();
});

test('보드 화면에서 할 일·프로젝트 카드가 그대로 보인다', async () => {
  history.replaceState(null, '', '/board');
  render(<App />);
  expect(await screen.findByText('가람 프로젝트')).toBeTruthy();
  expect(screen.getByText('오늘 할 일 하나')).toBeTruthy();
  expect(menu().getByRole('link', { name: /오피스/ }).className).toContain('active');
});

test('logout asks the leave guard first and does nothing when refused', async () => {
  const { post } = await import('../src/api');
  const { setLeaveGuard } = await import('../src/router');
  render(<App />);
  const out = await screen.findByText('로그아웃');
  const ask = vi.fn(() => false);
  setLeaveGuard(ask);
  fireEvent.click(out);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(vi.mocked(post)).not.toHaveBeenCalledWith('/api/logout');
  ask.mockReturnValue(true);
  fireEvent.click(out);
  expect(vi.mocked(post)).toHaveBeenCalledWith('/api/logout');
  setLeaveGuard(null);
});
