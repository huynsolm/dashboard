import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { get, put } from '../src/api';
import { navigate } from '../src/router';
import { rowsToTsv } from '../src/work/sheet';
import { aiLine } from '../src/work/aiLine';
import type { ReportRow, TodayData, WorkItem } from '../src/work/types';

let liveLoad: (() => void) | null = null;
vi.mock('../src/useLive', () => ({
  useLive: (load: () => void) => {
    liveLoad = load;
    return { live: true };
  },
}));

const item = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 1,
  workType: '팝업 교체',
  summary: '12월 팝업',
  service: '서비스1',
  category: '운영 관리',
  workClass: '운영',
  startDate: null,
  dueDate: null,
  planned: false,
  url: null,
  note: '',
  projectId: null,
  tags: ['고객A'],
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
  ...over,
});
const ROWS: ReportRow[] = [
  { service: '서비스1', category: '운영 관리', workClass: '운영', workType: '팝업 교체', detail: '[진행 중] 고객A - 팝업 교체\n- PC', startDate: null, dueDate: null, progress: 50, doneDate: null, hours: 1.5, note: '비고', source: { workItemIds: [1], entryIds: [10] } },
];
let today: TodayData;
const calls: string[] = [];
let reportGate: Promise<void> | null = null;
let todayGate: Promise<void> | null = null;
let aiMore: (() => Promise<unknown>) | null = null;
let aiCursor: string | null = null;
let aiLinked: number[] = [];

vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...real,
    get: vi.fn(async (path: string) => {
      calls.push(path);
      if (path.startsWith('/api/today')) {
        if (todayGate) await todayGate;
        const d = new URL(path, 'http://x').searchParams.get('date') ?? '2026-12-18';
        return { ...today, date: d };
      }
      if (path.startsWith('/api/ai-activity') && path.includes('cursor=') && aiMore) return aiMore();
      if (path.startsWith('/api/ai-activity')) {
        return { tasks: [{ id: 7, tool: 'codex', toolName: 'Codex', projectName: '서비스1 사이트', status: 'done', title: null, lastAt: '2026-12-18T01:00:00.000Z', workItemIds: aiLinked }], next: aiCursor };
      }
      if (path.startsWith('/api/reports/daily')) {
        if (reportGate) await reportGate;
        const d = new URL(path, 'http://x').searchParams.get('start');
        return { kind: 'daily', start: d, end: d, saved: false, savedAt: null, options: {}, rows: ROWS, memo: '', weekendExcluded: null };
      }
      if (path === '/api/work-presets') return [];
      if (path.startsWith('/api/work-items')) return { items: [], next: null };
      throw new Error('unexpected ' + path);
    }),
    post: vi.fn(async () => ({ id: 99 })),
    put: vi.fn(async () => ({})),
    patch: vi.fn(async () => ({})),
    del: vi.fn(async () => undefined),
  };
});

import { Today } from '../src/pages/Today';

const writeText = vi.fn(async () => {});
beforeEach(() => {
  calls.length = 0;
  reportGate = null;
  todayGate = null;
  aiMore = null;
  aiCursor = null;
  aiLinked = [];
  vi.mocked(put).mockClear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  today = {
    date: '2026-12-18',
    targetHours: 8,
    totalHours: 6.5,
    overDay: false,
    entries: [
      { entry: { id: 10, workItemId: 1, date: '2026-12-18', hours: 1.5, detail: '- PC', status: 'doing', progress: 50, createdAt: 'x' }, item: item() },
      { entry: { id: 11, workItemId: 2, date: '2026-12-18', hours: 5, detail: '', status: 'done', progress: 100, createdAt: 'x' }, item: item({ id: 2, workType: '배너 수정', tags: [] }) },
    ],
    pending: [{ item: item({ id: 5, workType: '다국어 추가', dueDate: '2026-12-16', tags: ['고객D'] }), state: { status: 'doing', progress: 20, doneDate: null }, late: true }],
    pendingNext: null,
  };
  navigate('/today?date=2026-12-18', { force: true });
});
afterEach(() => cleanup());

test('the AI line falls back to the tool name', () => {
  expect(aiLine({ toolName: 'Codex', title: null, projectName: null })).toBe('AI: Codex');
  expect(aiLine({ toolName: 'Codex', title: null, projectName: '서비스1 사이트' })).toBe('AI: Codex - 서비스1 사이트');
  expect(aiLine({ toolName: 'Codex', title: '계획서', projectName: '서비스1 사이트' })).toBe('AI: Codex - 계획서');
});

test('today shows total against target, entries, pending with late marks and AI tasks', async () => {
  render(<Today />);
  expect(await screen.findByText('6.5 / 8 H')).toBeTruthy();
  expect(screen.getByText('배너 수정')).toBeTruthy();
  expect(screen.getByText('다국어 추가')).toBeTruthy();
  expect(screen.getByText('지연')).toBeTruthy();
  expect(await screen.findByText(/Codex/)).toBeTruthy();
});

test('the day total over target is highlighted and over 24 shows a check notice', async () => {
  today = { ...today, totalHours: 25, overDay: true };
  render(<Today />);
  const total = await screen.findByText('25 / 8 H');
  expect(total.className).toContain('over');
  expect(screen.getByText(/입력을 확인하세요/)).toBeTruthy();
});

test('add record on a pending item calls PUT entries with status doing', async () => {
  render(<Today />);
  const row = (await screen.findByText('다국어 추가')).closest('li') as HTMLElement;
  fireEvent.click(within(row).getByText('기록 추가'));
  await waitFor(() => expect(vi.mocked(put)).toHaveBeenCalledWith('/api/work-items/5/entries/2026-12-18', { status: 'doing' }));
});

test('daily sheet copy writes rowsToTsv of the day report rows', async () => {
  render(<Today />);
  const btn = await screen.findByText(/일일 시트용 복사/);
  await waitFor(() => expect(btn.textContent).toContain('1줄'));
  fireEvent.click(btn);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(rowsToTsv(ROWS)));
});

test('prev and next buttons change the date in the URL and reload that day', async () => {
  render(<Today />);
  await screen.findByText('6.5 / 8 H');
  fireEvent.click(screen.getByLabelText('다음 날'));
  await waitFor(() => expect(location.search).toBe('?date=2026-12-19'));
  await waitFor(() => expect(calls).toContain('/api/today?date=2026-12-19'));
  calls.length = 0;
  history.back();
  await waitFor(() => expect(calls).toContain('/api/today?date=2026-12-18'));
});

test('a live refresh keeps an open form and a typed entry', async () => {
  render(<Today />);
  await screen.findByText('6.5 / 8 H');
  fireEvent.click(screen.getByText('+ 업무 등록'));
  const input = screen.getByLabelText('작업 종류') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '새 작업' } });
  const row = screen.getByText('배너 수정').closest('li') as HTMLElement;
  fireEvent.click(within(row).getByLabelText('기록 고치기'));
  const detail = within(row).getByLabelText('내용') as HTMLTextAreaElement;
  fireEvent.change(detail, { target: { value: '입력 중' } });
  await act(async () => {
    liveLoad?.();
  });
  expect((screen.getByLabelText('작업 종류') as HTMLInputElement).value).toBe('새 작업');
  expect((within(screen.getByText('배너 수정').closest('li') as HTMLElement).getByLabelText('내용') as HTMLTextAreaElement).value).toBe('입력 중');
});

test('AI 기록에 보태기 appends one aiLine to that day entry', async () => {
  render(<Today />);
  const ai = (await screen.findByText(/Codex/)).closest('li') as HTMLElement;
  fireEvent.change(within(ai).getByLabelText('업무 고르기'), { target: { value: '1' } });
  fireEvent.click(within(ai).getByText('기록에 보태기'));
  await waitFor(() => expect(vi.mocked(put)).toHaveBeenCalledWith('/api/work-items/1/entries/2026-12-18', { status: 'doing', detail: '- PC\nAI: Codex - 서비스1 사이트' }));
});

test('AI 업무에 연결 links the task to the chosen item', async () => {
  render(<Today />);
  const ai = (await screen.findByText(/Codex/)).closest('li') as HTMLElement;
  fireEvent.change(within(ai).getByLabelText('업무 고르기'), { target: { value: '5' } });
  fireEvent.click(within(ai).getByText('업무에 연결'));
  await waitFor(() => expect(vi.mocked(put)).toHaveBeenCalledWith('/api/work-items/5/tasks/7', {}));
});

test('the today menu stays active on a work detail page', async () => {
  const { MENU_ACTIVE } = await import('../src/App');
  expect(MENU_ACTIVE('/today', '/work/3')).toBe(true);
  expect(MENU_ACTIVE('/today', '/today')).toBe(true);
  expect(MENU_ACTIVE('/', '/work/3')).toBe(false);
  expect(MENU_ACTIVE('/reports', '/reports')).toBe(true);
});

test('search shows results with links that keep the viewed date', async () => {
  render(<Today />);
  await screen.findByText('6.5 / 8 H');
  fireEvent.click(screen.getByText('업무 찾기'));
  fireEvent.change(screen.getByLabelText('검색어'), { target: { value: '팝업' } });
  fireEvent.click(screen.getByText('찾기'));
  await waitFor(() => expect(calls.some((c) => c.startsWith('/api/work-items?q=%ED%8C%9D%EC%97%85'))).toBe(true));
});

test('after moving to another day, the copy buttons wait for that day report', async () => {
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  const copy = await screen.findByText(/일일 시트용 복사 \(1줄\)/);
  await waitFor(() => expect((copy as HTMLButtonElement).disabled).toBe(false));
  let open = () => {};
  reportGate = new Promise<void>((r) => (open = r));
  fireEvent.click(screen.getByLabelText('다음 날'));
  await waitFor(() => expect((screen.getByText(/일일 시트용 복사/) as HTMLButtonElement).disabled).toBe(true));
  expect((screen.getByText('비고 복사') as HTMLButtonElement).disabled).toBe(true);
  reportGate = null;
  open();
  await waitFor(() => expect((screen.getByText(/일일 시트용 복사/) as HTMLButtonElement).disabled).toBe(false));
});

test('an AI task linked to an item not on this day starts with nothing chosen', async () => {
  aiLinked = [55];
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  const sel = (await screen.findByLabelText('업무 고르기')) as HTMLSelectElement;
  expect(sel.value).toBe('');
  expect((screen.getByText('기록에 보태기') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('업무에 연결') as HTMLButtonElement).disabled).toBe(true);
});

test('a failed add of an AI line shows the error', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/api')>('../src/api');
  vi.mocked(put).mockRejectedValueOnce(new ApiError(400, '내용이 너무 깁니다'));
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  const sel = await screen.findByLabelText('업무 고르기');
  fireEvent.change(sel, { target: { value: '1' } });
  fireEvent.click(screen.getByText('기록에 보태기'));
  expect(await screen.findByText('내용이 너무 깁니다')).toBeTruthy();
});

test('an AI task linked to an item on this day is chosen even when the day list arrives after the AI list', async () => {
  aiLinked = [1];
  let open = () => {};
  todayGate = new Promise<void>((r) => (open = r));
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  const sel = (await screen.findByLabelText('업무 고르기')) as HTMLSelectElement;
  expect(sel.value).toBe('');
  todayGate = null;
  open();
  await waitFor(() => expect((screen.getByLabelText('업무 고르기') as HTMLSelectElement).value).toBe('1'));
  // 사용자가 직접 비우면 다시 고르지 않는다
  fireEvent.change(screen.getByLabelText('업무 고르기'), { target: { value: '' } });
  await act(async () => liveLoad?.());
  expect((screen.getByLabelText('업무 고르기') as HTMLSelectElement).value).toBe('');
});

test('a failed "more" from the previous day does not show its error on the new day', async () => {
  aiCursor = '2026-12-18T00:00:00.000Z|7';
  const { ApiError } = await vi.importActual<typeof import('../src/api')>('../src/api');
  let fail = (_e: unknown) => {};
  aiMore = () => new Promise((_r, rej) => (fail = rej));
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  fireEvent.click(await screen.findByText('더 보기'));
  aiCursor = null;
  fireEvent.click(screen.getByLabelText('다음 날'));
  await waitFor(() => expect(calls).toContain('/api/today?date=2026-12-19'));
  await act(async () => fail(new ApiError(500, '지난 날짜 오류')));
  expect(screen.queryByText('지난 날짜 오류')).toBeNull();
});

test('a failed day load from the previous day does not show its error on the new day', async () => {
  navigate('/today?date=2026-12-18', { force: true });
  render(<Today />);
  await screen.findByText(/일일 시트용 복사/);
  const { ApiError } = await vi.importActual<typeof import('../src/api')>('../src/api');
  let fail = (_e: unknown) => {};
  vi.mocked(get).mockImplementationOnce(() => new Promise((_r, rej) => (fail = rej)));
  await act(async () => liveLoad?.()); // 12/18 다시 받기(늦게 실패)
  fireEvent.click(screen.getByLabelText('다음 날'));
  await waitFor(() => expect(calls).toContain('/api/today?date=2026-12-19'));
  await act(async () => fail(new ApiError(500, '지난 날짜 조회 오류')));
  expect(screen.queryByText('지난 날짜 조회 오류')).toBeNull();
});
