import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { office, otask, otool, seat } from './fixtures';
import type { Office as OfficeData, TaskDetail } from '../src/types';

let data: OfficeData;
let detail: TaskDetail | Error;
const calls: string[] = [];
vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ApiError: real.ApiError,
    get: vi.fn(async (url: string) => {
      calls.push(url);
      if (url === '/api/office') return data;
      if (detail instanceof Error) throw detail;
      return detail;
    }),
    post: vi.fn(),
    recordOpen: vi.fn(),
  };
});
import { ApiError } from '../src/api';
import { Office } from '../src/pages/Office';

class FakeES {
  addEventListener() {}
  close() {}
}

const t1 = otask({ id: 7, title: '로그인 고치기', projectName: '가람', deviceName: '회사 PC', branch: 'fix/login' });
const t2 = otask({ id: 8, title: '배너 문구', projectName: '하늘', displayStatus: 'approval' });

function mkDetail(): TaskDetail {
  return {
    ...t1,
    status: 'running',
    notes: '메모 내용',
    completedBy: null,
    remote: 'github.com/x/y',
    events: Array.from({ length: 12 }, (_, i) => ({ id: 100 - i, event: 'e', kind: 'work_start', at: new Date(Date.now() - i * 60_000).toISOString(), detail: null })),
    session: null,
  };
}

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  data = office({
    tools: [otool({ seats: [seat({ task: t1 }), seat({ seatNo: 2, task: t2 })] })],
    summary: { doneToday: 18, running: 5, attention: 3, todayTodos: 0 },
  });
  detail = mkDetail();
  vi.stubGlobal('EventSource', FakeES);
  vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('캐릭터를 누르면 상세 패널이 열리고 기기·브랜치·최근 기록이 보인다', async () => {
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Claude Code, 작업 중, 로그인 고치기/ }));
  const panel = await screen.findByRole('dialog', { name: '로그인 고치기' });
  await within(panel).findByText('메모 내용');
  expect(panel.textContent).toContain('회사 PC');
  expect(panel.textContent).toContain('fix/login');
  expect(panel.textContent).toContain('가람');
  expect(within(panel).getAllByRole('listitem')).toHaveLength(10);
  expect(within(panel).getByRole('link', { name: '상세 페이지' }).getAttribute('href')).toBe('/tasks/7');
  expect(calls).toContain('/api/tasks/7');
});

test('Esc로 닫힌다', async () => {
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Claude Code, 작업 중/ }));
  await screen.findByRole('dialog');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('닫기 버튼과 바깥 클릭으로 닫힌다', async () => {
  const { container } = render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Claude Code, 작업 중/ }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '닫기' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Claude Code, 작업 중/ }));
  await screen.findByRole('dialog');
  fireEvent.mouseDown(container.querySelector('.panel-backdrop')!);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('상세 패널: 업무가 사라지면 안내', async () => {
  detail = new ApiError(404, 'not found');
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Claude Code, 작업 중/ }));
  expect(await screen.findByText('이 업무는 더 이상 없습니다')).toBeTruthy();
});

test('미리보기에서는 상세를 서버에서 받지 않는다', async () => {
  history.replaceState(null, '', '/?demo=1');
  render(<Office night={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Codex, 작업 중/ }));
  await screen.findByRole('dialog');
  expect(calls.filter((c) => c.startsWith('/api/tasks'))).toHaveLength(0);
});

test('세션 패널은 프로젝트별로 묶고 접힘을 기억한다', async () => {
  const first = render(<Office night={false} />);
  const panel = await screen.findByRole('complementary', { name: '실시간 세션' });
  expect(within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['가람', '하늘']);
  expect(panel.textContent).toContain('오늘 완료18');
  fireEvent.click(within(panel).getByRole('button', { name: '세션 패널 접기' }));
  expect(localStorage.getItem('officeSessionPanel')).toBe('closed');
  first.unmount();
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(screen.getByRole('button', { name: '세션 패널 펴기' })).toBeTruthy();
  expect(screen.queryByRole('heading', { level: 3, name: '가람' })).toBeNull();
});

test('세션 패널 줄을 누르면 같은 상세 패널', async () => {
  render(<Office night={false} />);
  const panel = await screen.findByRole('complementary', { name: '실시간 세션' });
  fireEvent.click(within(panel).getByRole('button', { name: /Claude Code #2/ }));
  expect(await screen.findByRole('dialog', { name: '배너 문구' })).toBeTruthy();
});

test('세션 목록 버튼은 아래 창으로 세션 목록을 열고 닫는다', async () => {
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  fireEvent.click(screen.getByRole('button', { name: '세션 목록' }));
  const sheet = screen.getByRole('dialog', { name: '세션 목록' });
  expect(within(sheet).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['가람', '하늘']);
  fireEvent.click(within(sheet).getByRole('button', { name: /Claude Code #2/ }));
  expect(screen.queryByRole('dialog', { name: '세션 목록' })).toBeNull();
  expect(await screen.findByRole('dialog', { name: '배너 문구' })).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '세션 목록' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: '세션 목록' })).toBeNull();
});

test('기다리는 업무 바는 접고 펼 수 있다', async () => {
  data = office({ tools: [otool({ seats: [seat({ task: t2 })] })], waitingForMe: [t2] });
  render(<Office night={false} />);
  const bar = await screen.findByRole('region', { name: '나를 기다리는 업무' });
  const toggle = within(bar).getByRole('button', { name: /나를 기다리는 업무/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(within(bar).getByText(/배너 문구/)).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(within(bar).queryByText(/배너 문구/)).toBeNull();
});

test('세션 목록 아래 창은 모달: 포커스를 옮기고 배경을 막고, 닫으면 버튼으로 돌아간다', async () => {
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  const btn = screen.getByRole('button', { name: '세션 목록' });
  expect(btn.getAttribute('aria-haspopup')).toBe('dialog');
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(btn);
  const sheet = screen.getByRole('dialog', { name: '세션 목록' });
  expect(sheet.getAttribute('aria-modal')).toBe('true');
  expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: '닫기' }));
  // 배경(건물·위쪽 막대)은 inert라 키보드로 닿지 않는다
  expect(document.querySelector('.building')!.closest('[inert]')).not.toBeNull();
  expect(sheet.closest('[inert]')).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.querySelector('[inert]')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '세션 목록' }));
});

test('실시간 세션 패널 접기 버튼은 펼침 상태를 알린다', async () => {
  localStorage.removeItem('officeSessionPanel');
  render(<Office night={false} />);
  const panel = await screen.findByRole('complementary', { name: '실시간 세션' });
  const toggle = within(panel).getAllByRole('button')[0];
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  localStorage.removeItem('officeSessionPanel');
});

test('위쪽 메뉴·아래 메뉴·기다리는 업무 바의 실제 높이를 CSS 변수로 넘긴다', async () => {
  const heights: Record<string, number> = { top: 47, menu: 64, 'waiting-bar': 380 };
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const key = Object.keys(heights).find((k) => this.classList.contains(k));
    return { height: key ? heights[key] : 0 } as DOMRect;
  });
  const observed: Element[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private cb: () => void) {}
      observe(el: Element) {
        observed.push(el);
        this.cb();
      }
      disconnect() {}
    },
  );
  document.body.insertAdjacentHTML('afterbegin', '<header class="top"><nav class="menu"></nav></header>');
  data = office({ tools: [otool({ seats: [seat({ task: t2 })] })], waitingForMe: [t2] });
  const { container } = render(<Office night={false} />);
  await screen.findByRole('region', { name: '나를 기다리는 업무' });
  const root = container.querySelector('.office') as HTMLElement;
  expect(root.style.getPropertyValue('--top-h')).toBe('47px');
  expect(root.style.getPropertyValue('--menu-h')).toBe('64px');
  expect(root.style.getPropertyValue('--wait-h')).toBe('380px');
  expect(observed.map((e) => e.className)).toEqual(expect.arrayContaining(['top', 'menu', expect.stringContaining('waiting-bar')]));
  document.querySelector('header.top')!.remove();
  rect.mockRestore();
  vi.unstubAllGlobals();
});

test('아래 창·상세 창이 열린 동안 앱 위쪽 메뉴도 inert이고, 상세 창도 모달이다', async () => {
  document.body.insertAdjacentHTML('afterbegin', '<header class="top"><button>로그아웃</button></header>');
  const top = document.querySelector('header.top')!;
  detail = mkDetail();
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  fireEvent.click(screen.getByRole('button', { name: '세션 목록' }));
  expect(top.hasAttribute('inert')).toBe(true);
  // 아래 창에서 업무를 고르면 상세 창으로 넘어가도 배경은 계속 막힌다
  fireEvent.click(within(screen.getByRole('dialog', { name: '세션 목록' })).getAllByRole('button', { name: /^Claude Code/ })[0]);
  const panel = await screen.findByRole('dialog', { name: '로그인 고치기' });
  expect(panel.getAttribute('aria-modal')).toBe('true');
  expect(document.activeElement).toBe(within(panel).getByRole('button', { name: '닫기' }));
  expect(top.hasAttribute('inert')).toBe(true);
  expect(document.querySelector('.building')!.closest('[inert]')).not.toBeNull();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(top.hasAttribute('inert')).toBe(false);
  expect(document.querySelector('[inert]')).toBeNull();
  top.remove();
});

test('캐릭터에서 연 상세 창을 닫으면 그 캐릭터로 포커스가 돌아온다', async () => {
  detail = mkDetail();
  render(<Office night={false} />);
  const desk = (await screen.findAllByRole('button', { name: /로그인 고치기/ }))[0];
  desk.focus();
  fireEvent.click(desk);
  const panel = await screen.findByRole('dialog', { name: '로그인 고치기' });
  fireEvent.click(within(panel).getByRole('button', { name: '닫기' }));
  expect(document.activeElement).toBe(desk);
});

test('ResizeObserver가 없어도 높이를 한 번 재고, 화면 크기가 바뀌거나 누를 때 다시 잰다', async () => {
  let h = 47;
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { height: this.classList.contains('top') ? h : 0 } as DOMRect;
  });
  vi.stubGlobal('ResizeObserver', undefined);
  document.body.insertAdjacentHTML('afterbegin', '<header class="top"></header>');
  const { container } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  const root = container.querySelector('.office') as HTMLElement;
  expect(root.style.getPropertyValue('--top-h')).toBe('47px');
  h = 60;
  window.dispatchEvent(new Event('resize'));
  await new Promise((r) => setTimeout(r, 30));
  expect(root.style.getPropertyValue('--top-h')).toBe('60px');
  document.querySelector('header.top')!.remove();
  rect.mockRestore();
});

test('세션 목록에서 연 상세 창을 닫으면 "세션 목록" 버튼으로, 바깥 클릭으로 닫아도 포커스를 잃지 않는다', async () => {
  detail = mkDetail();
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  fireEvent.click(screen.getByRole('button', { name: '세션 목록' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '세션 목록' })).getAllByRole('button', { name: /^Claude Code/ })[0]);
  await screen.findByRole('dialog', { name: '로그인 고치기' });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '세션 목록' }));
  // 바깥(배경막) 누름은 기본 포커스 이동을 막는다
  const desk = screen.getAllByRole('button', { name: /로그인 고치기/ })[0];
  fireEvent.click(desk);
  await screen.findByRole('dialog', { name: '로그인 고치기' });
  const notPrevented = fireEvent.mouseDown(document.querySelector('.panel-backdrop')!);
  expect(notPrevented).toBe(false);
  expect(screen.queryByRole('dialog')).toBeNull();
});
