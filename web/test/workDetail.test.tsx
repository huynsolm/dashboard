import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { WorkDetailData, WorkEntry } from '../src/work/types';

let liveLoad: (() => void) | null = null;
vi.mock('../src/useLive', () => ({
  useLive: (load: () => void) => {
    liveLoad = load;
    return { live: true };
  },
}));

const entry = (over: Partial<WorkEntry> = {}): WorkEntry => ({ id: 10, workItemId: 1, date: '2026-12-18', hours: 1, detail: '- 시안', status: 'doing', progress: 40, createdAt: 'x', ...over });
const detail = (e: WorkEntry): WorkDetailData => ({
  item: { id: 1, workType: '팝업 교체', summary: '12월 팝업', service: '서비스1', category: '', workClass: '', startDate: null, dueDate: null, planned: false, url: null, note: '', projectId: null, tags: [], createdAt: 'x', updatedAt: 'x' },
  asOf: '2026-12-18',
  state: { status: e.status, progress: e.progress, doneDate: e.status === 'done' ? e.date : null },
  entries: [e],
  tasks: [],
});
let next: () => Promise<WorkDetailData>;

vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return { ...real, get: vi.fn(async () => next()), put: vi.fn(async () => ({})), post: vi.fn(), del: vi.fn() };
});

const { ApiError } = await vi.importActual<typeof import('../src/api')>('../src/api');
import { WorkDetail } from '../src/pages/WorkDetail';

beforeEach(() => {
  next = async () => detail(entry());
});
afterEach(cleanup);

test('only a 404 shows "not found"; other errors show a message and a later load recovers', async () => {
  next = async () => {
    throw new ApiError(500, '서버 오류가 발생했습니다');
  };
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  expect(await screen.findByText(/서버 오류가 발생했습니다/)).toBeTruthy();
  expect(screen.queryByText('업무를 찾을 수 없습니다.')).toBeNull();
  next = async () => detail(entry());
  await act(async () => liveLoad?.());
  expect(await screen.findByText('팝업 교체')).toBeTruthy();
  expect(screen.queryByText(/서버 오류가 발생했습니다/)).toBeNull();
});

test('a 404 shows "not found"', async () => {
  next = async () => {
    throw new ApiError(404, '업무를 찾을 수 없습니다');
  };
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  expect(await screen.findByText('업무를 찾을 수 없습니다.')).toBeTruthy();
});

test('an open entry editor keeps typed text when another tab changes the entry', async () => {
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  fireEvent.click(await screen.findByLabelText('기록 고치기'));
  const box = screen.getByLabelText('내용') as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: '입력 중' } });
  next = async () => detail(entry({ progress: 70 }));
  await act(async () => liveLoad?.());
  expect((screen.getByLabelText('내용') as HTMLTextAreaElement).value).toBe('입력 중');
});

test('reopening opens the editor with the reloaded progress', async () => {
  next = async () => detail(entry({ status: 'done', progress: 100 }));
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  fireEvent.click(await screen.findByText(/다시 열기/));
  next = async () => detail(entry({ status: 'doing', progress: 40 }));
  await waitFor(() => expect((screen.getByLabelText('진척도') as HTMLInputElement).value).toBe('40'));
});

test('done and reopen are disabled while that day editor is open, so typed text is not lost', async () => {
  next = async () => detail(entry({ status: 'done', progress: 100 }));
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  fireEvent.click(await screen.findByLabelText('기록 고치기'));
  fireEvent.change(screen.getByLabelText('내용'), { target: { value: '입력 중' } });
  const reopen = screen.getByRole('button', { name: /다시 열기/ }) as HTMLButtonElement;
  expect(reopen.disabled).toBe(true);
  fireEvent.click(reopen);
  expect((screen.getByLabelText('내용') as HTMLTextAreaElement).value).toBe('입력 중');
  expect(screen.getByText(/편집 중인 기록을 저장하거나 닫은 뒤/)).toBeTruthy();
  // 편집기를 닫으면 다시 쓸 수 있다
  fireEvent.click(screen.getByLabelText('기록 고치기'));
  expect((screen.getByRole('button', { name: /다시 열기/ }) as HTMLButtonElement).disabled).toBe(false);
});

test('reopening does not open the editor when the reload fails', async () => {
  next = async () => detail(entry({ status: 'done', progress: 100 }));
  render(<WorkDetail id={1} asOf="2026-12-18" />);
  fireEvent.click(await screen.findByText(/다시 열기/));
  next = async () => {
    throw new ApiError(500, '서버 오류가 발생했습니다');
  };
  expect(await screen.findByText(/서버 오류가 발생했습니다/)).toBeTruthy();
  expect(screen.queryByLabelText('진척도')).toBeNull();
});
