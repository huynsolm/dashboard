import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError, get, put } from '../src/api';
import { navigate, onInternalClick } from '../src/router';
import { notesToTsv, rowsToTsv } from '../src/work/sheet';
import type { ReportData, ReportRow } from '../src/work/types';

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  service: '서비스1',
  category: '운영 관리',
  workClass: '운영',
  workType: '팝업 교체',
  detail: '[진행 중] 팝업 교체',
  startDate: '2026-12-14',
  dueDate: null,
  progress: 50,
  doneDate: null,
  hours: 1.5,
  note: '',
  source: { workItemIds: [1], entryIds: [1] },
  ...over,
});

let responses: Record<string, ReportData | Error> = {};
const calls: string[] = [];
// 응답을 붙잡아 두는 문: hold()로 걸고, 돌려받은 함수로 푼다
let gate: Promise<void> | null = null;
let putGate: Promise<void> | null = null; // 저장만 붙잡는 문
function hold(): () => void {
  let open = () => {};
  gate = new Promise<void>((r) => (open = r));
  return () => {
    gate = null;
    open();
  };
}
const report = (over: Partial<ReportData> = {}): ReportData => ({
  kind: 'daily',
  start: '2026-12-18',
  end: '2026-12-18',
  saved: false,
  savedAt: null,
  options: {},
  rows: [row({ note: '비고1' }), row({ workType: '배너 수정', note: '' })],
  memo: '',
  weekendExcluded: null,
  ...over,
});

vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...real,
    get: vi.fn(async (path: string) => {
      calls.push(path);
      if (gate && !path.startsWith('/api/ai-activity')) await gate;
      if (path.startsWith('/api/ai-activity'))
        return { tasks: [{ id: 7, tool: 'codex', toolName: 'Codex', projectName: '프로젝트1', status: 'done', title: '배너 정리', lastAt: '2026-12-18T01:00:00.000Z', workItemIds: [] }], next: null };
      const key = Object.keys(responses).find((k) => path.startsWith(k));
      const r = key ? responses[key] : report();
      if (r instanceof Error) throw r;
      return r;
    }),
    put: vi.fn(async () => {
      if (gate) await gate;
      if (putGate) await putGate;
      return { savedAt: '2026-12-18T08:40:00.000Z' };
    }),
  };
});

import { Reports } from '../src/pages/Reports';

const writeText = vi.fn(async (_text: string) => {});
beforeEach(() => {
  gate = null;
  putGate = null;
  responses = {};
  calls.length = 0;
  vi.mocked(put).mockClear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  navigate('/reports?kind=daily&date=2026-12-18', { force: true });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const at = () => location.pathname + location.search;
const firstWorkType = () => screen.getAllByLabelText('주요 업무')[0] as HTMLInputElement;
async function edit() {
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  fireEvent.change(firstWorkType(), { target: { value: '고친 값' } });
  expect(screen.getByText(/고친 내용 있음/)).toBeTruthy();
}
function click(href: string) {
  const a = document.createElement('a');
  a.setAttribute('href', href);
  const e = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, currentTarget: a, preventDefault: () => {} };
  onInternalClick(e as unknown as React.MouseEvent<HTMLAnchorElement>);
}

test('opens the saved report when there is one and shows its saved time', async () => {
  responses['/api/reports/daily'] = report({ saved: true, savedAt: '2026-12-18T08:40:00.000Z' });
  render(<Reports />);
  expect(await screen.findByText(/12\/18 17:40 저장됨/)).toBeTruthy();
  expect(calls[0]).toBe('/api/reports/daily?start=2026-12-18');
});

test('editing a cell marks unsaved; regenerate asks first and only replaces the screen', async () => {
  await edit();
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByText('다시 만들기'));
  expect(ask).toHaveBeenCalledTimes(1);
  expect(firstWorkType().value).toBe('고친 값');
  ask.mockReturnValue(true);
  calls.length = 0;
  fireEvent.click(screen.getByText('다시 만들기'));
  await waitFor(() => expect(firstWorkType().value).toBe('팝업 교체'));
  expect(calls[0]).toContain('draft=1');
  expect(vi.mocked(put)).not.toHaveBeenCalled();
});

test('saving sends options, rows and memo and shows the saved state', async () => {
  await edit();
  fireEvent.change(screen.getByLabelText('메모'), { target: { value: '메모1' } });
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(screen.getByText(/저장됨/)).toBeTruthy());
  const [url, body] = vi.mocked(put).mock.calls[0] as [string, { options: unknown; rows: ReportRow[]; memo: string }];
  expect(url).toBe('/api/reports/daily?start=2026-12-18');
  expect(body.options).toEqual({});
  expect(body.memo).toBe('메모1');
  expect(body.rows[0].workType).toBe('고친 값');
  expect(screen.queryByText(/고친 내용 있음/)).toBeNull();
});

test('changing weekly options on a saved report loads a draft and becomes unsaved', async () => {
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly?start=2026-12-14&detail=full&weekend=false'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', saved: true, savedAt: '2026-12-18T08:40:00.000Z', options: { detail: 'full', weekend: false } });
  responses['/api/reports/weekly?start=2026-12-14&detail=brief'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: { detail: 'brief', weekend: false }, rows: [row({ workType: '간단히' })] });
  render(<Reports />);
  await screen.findByText(/저장됨/);
  fireEvent.click(screen.getByLabelText('간단히'));
  await waitFor(() => expect(firstWorkType().value).toBe('간단히'));
  expect(calls.at(-1)).toBe('/api/reports/weekly?start=2026-12-14&detail=brief&weekend=false&draft=1');
  expect(screen.getByText(/저장 안 됨/)).toBeTruthy();
});

test('leaving to another menu with unsaved edits asks for confirmation', async () => {
  await edit();
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  click('/today');
  expect(ask).toHaveBeenCalledTimes(1);
  expect(at()).toBe('/reports?kind=daily&date=2026-12-18');
  expect(firstWorkType().value).toBe('고친 값');
  expect(scroll).not.toHaveBeenCalled();
});

test('browser back with unsaved edits asks once and cancel keeps the screen', async () => {
  navigate('/reports?kind=daily&date=2026-12-17', { force: true });
  navigate('/reports?kind=daily&date=2026-12-18', { force: true });
  await edit();
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  history.back();
  await new Promise((r) => setTimeout(r, 40));
  expect(ask).toHaveBeenCalledTimes(1);
  expect(at()).toBe('/reports?kind=daily&date=2026-12-18');
  expect(firstWorkType().value).toBe('고친 값');
});

test('changing the period after confirming asks only once', async () => {
  await edit();
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
  calls.length = 0;
  fireEvent.click(screen.getByLabelText('다음 기간'));
  await waitFor(() => expect(calls).toContain('/api/reports/daily?start=2026-12-19'));
  expect(ask).toHaveBeenCalledTimes(1);
  expect(at()).toBe('/reports?kind=daily&date=2026-12-19');
});

test('a corrupted saved report shows the error and offers a draft without saving', async () => {
  responses['/api/reports/daily?start=2026-12-18&draft=1'] = report();
  responses['/api/reports/daily?start=2026-12-18'] = new ApiError(400, '저장된 보고서를 읽을 수 없습니다');
  render(<Reports />);
  expect(await screen.findByText('저장된 보고서를 읽을 수 없습니다')).toBeTruthy();
  fireEvent.click(screen.getByText('다시 만들기'));
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  expect(calls.at(-1)).toBe('/api/reports/daily?start=2026-12-18&draft=1');
  expect(vi.mocked(put)).not.toHaveBeenCalled();
});

test('weekend notice shows excluded count and hours', async () => {
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: { detail: 'full', weekend: false }, weekendExcluded: { count: 2, hours: 3 } });
  render(<Reports />);
  expect(await screen.findByText('주말 기록 2건(3H)은 주간 집계에서 빠져 있습니다.')).toBeTruthy();
});

test('over-limit cells are marked, save is disabled, copy still copies all rows', async () => {
  const big = row({ detail: 'x'.repeat(20001) });
  responses['/api/reports/daily'] = report({ rows: [big, row()] });
  render(<Reports />);
  const detail = (await screen.findAllByLabelText('상세 진행 내용'))[0];
  expect(detail.className).toContain('over');
  expect((screen.getByText('저장') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('시트용 복사'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(rowsToTsv([big, row()])));
});

test('date, progress and hours cells are edited with date and number inputs', async () => {
  render(<Reports />);
  const start = (await screen.findAllByLabelText('착수일'))[0] as HTMLInputElement;
  expect(start.type).toBe('date');
  expect((screen.getAllByLabelText('진척도')[0] as HTMLInputElement).type).toBe('number');
  expect((screen.getAllByLabelText('시간')[0] as HTMLInputElement).type).toBe('number');
  fireEvent.change(screen.getAllByLabelText('시간')[0], { target: { value: '' } });
  fireEvent.change(start, { target: { value: '' } });
  fireEvent.click(screen.getByText('시트용 복사'));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  const first = String(writeText.mock.calls[0][0]).split('\n')[0].split('\t');
  expect(first).toHaveLength(10);
  expect(first[5]).toBe('');
  expect(first[9]).toBe('');
});

test('note copy follows the current row order after moving rows', async () => {
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  fireEvent.click(screen.getAllByLabelText('아래로')[0]);
  fireEvent.click(screen.getByText('비고 복사'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(notesToTsv([row({ workType: '배너 수정' }), row({ note: '비고1' })])));
});

test('rows can be added and deleted', async () => {
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  fireEvent.click(screen.getByText('+ 줄 추가'));
  expect(screen.getAllByLabelText('주요 업무')).toHaveLength(3);
  fireEvent.click(screen.getAllByLabelText('줄 삭제')[0]);
  expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2);
});

test('paste hint names column D for daily and C for weekly', async () => {
  render(<Reports />);
  expect(await screen.findByText(/일일 D열/)).toBeTruthy();
  expect(screen.queryByText(/C열/)).toBeNull();
  cleanup();
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: { detail: 'full', weekend: false } });
  render(<Reports />);
  expect(await screen.findByText(/주간 C열/)).toBeTruthy();
});

test('a weekly week that is not a Monday falls back to that week Monday', async () => {
  navigate('/reports?kind=weekly&week=2026-12-16', { force: true });
  render(<Reports />);
  await waitFor(() => expect(calls[0]).toBe('/api/reports/weekly?start=2026-12-14&detail=full&weekend=false'));
  expect(get).toHaveBeenCalled();
});

test('AI work picker appends an AI line to the chosen row detail (daily only)', async () => {
  await edit();
  fireEvent.click(screen.getByText('AI 작업 불러오기'));
  const pick = await screen.findByLabelText('줄 고르기');
  fireEvent.change(pick, { target: { value: screen.getAllByRole('option')[1].getAttribute('value') } });
  fireEvent.click(screen.getByText('보태기'));
  const details = screen.getAllByLabelText('상세 진행 내용') as HTMLTextAreaElement[];
  expect(details[1].value).toBe('[진행 중] 팝업 교체\nAI: Codex - 배너 정리');
  expect(details[0].value).toBe('[진행 중] 팝업 교체');
});

const detailBox = (i = 0) => screen.getAllByLabelText('상세 진행 내용')[i] as HTMLTextAreaElement;

test('while saving, editing is locked and the saved state matches what was sent', async () => {
  await edit();
  const release = hold();
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(detailBox().matches(':disabled')).toBe(true));
  expect(firstWorkType().matches(':disabled')).toBe(true);
  expect(screen.getByLabelText('메모').matches(':disabled')).toBe(true);
  release();
  await waitFor(() => expect(screen.getByText(/저장됨/)).toBeTruthy());
  expect(detailBox().matches(':disabled')).toBe(false);
  expect(vi.mocked(put).mock.calls[0][1]).toMatchObject({ rows: [{ workType: '고친 값' }, {}] });
});

test('a save answer that arrives after moving to another period does not touch the new screen', async () => {
  await edit();
  const release = hold();
  fireEvent.click(screen.getByText('저장'));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByLabelText('다음 기간'));
  release();
  await waitFor(() => expect(calls).toContain('/api/reports/daily?start=2026-12-19'));
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  expect(screen.queryByText(/12\/18 17:40 저장됨/)).toBeNull();
});

test('while a draft loads after an option change, save, copy and editing are locked and options switch with the rows', async () => {
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly?start=2026-12-14&detail=full&weekend=false&draft=1'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: { detail: 'full', weekend: false } });
  responses['/api/reports/weekly?start=2026-12-14&detail=full&weekend=true'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-20', options: { detail: 'full', weekend: true }, rows: [row({ workType: '주말 포함' })] });
  responses['/api/reports/weekly'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: { detail: 'full', weekend: false } });
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  const release = hold();
  fireEvent.click(screen.getByLabelText('토·일 포함'));
  await waitFor(() => expect((screen.getByText('저장') as HTMLButtonElement).disabled).toBe(true));
  expect((screen.getByText('시트용 복사') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('Markdown 내려받기') as HTMLButtonElement).disabled).toBe(true);
  expect(firstWorkType().matches(':disabled')).toBe(true);
  expect((screen.getByLabelText('토·일 포함') as HTMLInputElement).checked).toBe(false);
  release();
  await waitFor(() => expect(firstWorkType().value).toBe('주말 포함'));
  expect((screen.getByLabelText('토·일 포함') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByText('저장') as HTMLButtonElement).disabled).toBe(false);
});

test('moving to another period clears the old rows while the new one loads', async () => {
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  const release = hold();
  fireEvent.click(screen.getByLabelText('다음 기간'));
  await waitFor(() => expect(screen.queryAllByLabelText('주요 업무')).toHaveLength(0));
  expect((screen.getByText('시트용 복사') as HTMLButtonElement).disabled).toBe(true);
  release();
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
});

test('the AI line follows its chosen row when rows move, and a deleted target cannot be used', async () => {
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  fireEvent.click(screen.getByText('AI 작업 불러오기'));
  fireEvent.change(await screen.findByLabelText('줄 고르기'), { target: { value: screen.getAllByRole('option')[1].getAttribute('value') } });
  fireEvent.click(screen.getAllByLabelText('위로')[1]); // 고른 줄(배너 수정)이 맨 위로
  fireEvent.click(screen.getByText('보태기'));
  expect(detailBox(0).value).toBe('[진행 중] 팝업 교체\nAI: Codex - 배너 정리');
  expect(firstWorkType().value).toBe('배너 수정');
  fireEvent.click(screen.getAllByLabelText('줄 삭제')[0]);
  expect((screen.getByText('보태기') as HTMLButtonElement).disabled).toBe(true);
});

test('a saved weekly report says the weekend notice is from current records', async () => {
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', saved: true, savedAt: '2026-12-18T08:40:00.000Z', options: { detail: 'full', weekend: false }, weekendExcluded: { count: 2, hours: 3 } });
  render(<Reports />);
  expect(await screen.findByText('지금 업무 기록 기준으로 주말 2건(3H)이 주간 집계에서 빠져 있습니다. 저장한 보고서 내용은 바뀌지 않았습니다.')).toBeTruthy();
});

test('weekly options from an odd response stay controlled inputs', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  navigate('/reports?kind=weekly&week=2026-12-14', { force: true });
  responses['/api/reports/weekly'] = report({ kind: 'weekly', start: '2026-12-14', end: '2026-12-18', options: {} });
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  expect((screen.getByLabelText('상세히') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('토·일 포함') as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByLabelText('간단히'));
  expect(err.mock.calls.filter((c) => /uncontrolled|controlled/.test(String(c[0])))).toHaveLength(0);
});

test('a save answer that arrives after leaving and coming back to the same period does not mark the new screen saved', async () => {
  await edit();
  let open = () => {};
  putGate = new Promise<void>((r) => (open = r));
  fireEvent.click(screen.getByText('저장'));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByLabelText('다음 기간'));
  await waitFor(() => expect(calls).toContain('/api/reports/daily?start=2026-12-19'));
  fireEvent.click(screen.getByLabelText('이전 기간'));
  await waitFor(() => expect(screen.getAllByLabelText('주요 업무')).toHaveLength(2));
  expect(firstWorkType().value).toBe('팝업 교체');
  calls.length = 0;
  putGate = null;
  open();
  // 돌아온 화면은 저장 응답으로 바꾸지 않고, 저장본을 다시 받는다
  await waitFor(() => expect(calls).toContain('/api/reports/daily?start=2026-12-18'));
  expect(screen.queryByText(/12\/18 17:40 저장됨/)).toBeNull();
});
