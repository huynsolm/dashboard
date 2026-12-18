import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { post } from '../src/api';
import type { Preset } from '../src/work/types';

const PRESETS: Preset[] = [
  { id: 1, kind: 'work_type', label: '팝업 교체', sort: 0, archived: false, defaults: { service: '서비스1', category: '운영 관리', workClass: null } },
  { id: 2, kind: 'service', label: '서비스1', sort: 0, archived: false, defaults: { service: null, category: null, workClass: null } },
];
vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...real,
    get: vi.fn(async (path: string) => {
      if (path === '/api/work-presets') return PRESETS;
      if (path.startsWith('/api/work-defaults')) return { service: '서비스2', category: '분류2', workClass: '구분2' };
      throw new Error('unexpected ' + path);
    }),
    post: vi.fn(async () => ({ id: 42 })),
    patch: vi.fn(async () => ({})),
  };
});

import { WorkForm } from '../src/pages/WorkForm';

beforeEach(() => vi.mocked(post).mockClear());
afterEach(() => cleanup());

const val = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('work form fills defaults from work type preset, then first tag, but never overwrites a field the user changed', async () => {
  render(<WorkForm date="2026-12-18" onSaved={() => {}} onCancel={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('작업 종류')).toBeTruthy());
  type('분류', '내가 고름');
  type('작업 종류', '팝업 교체');
  await waitFor(() => expect(val('서비스 구분')).toBe('서비스1'));
  expect(val('분류')).toBe('내가 고름');
  type('고객 태그', '고객A');
  fireEvent.blur(screen.getByLabelText('고객 태그'));
  await waitFor(() => expect(val('업무구분')).toBe('구분2'));
  expect(val('서비스 구분')).toBe('서비스1'); // 프리셋이 먼저 채운 값은 태그 기본값보다 앞선다
  expect(val('분류')).toBe('내가 고름');
});

test('done status fixes progress at 100 and disables the input', async () => {
  render(<WorkForm date="2026-12-18" onSaved={() => {}} onCancel={() => {}} />);
  fireEvent.change(await screen.findByLabelText('상태'), { target: { value: 'done' } });
  const p = screen.getByLabelText('진척도') as HTMLInputElement;
  expect(p.value).toBe('100');
  expect(p.disabled).toBe(true);
});

test('start date defaults to the viewed date and the entry is sent only when filled', async () => {
  const saved = vi.fn();
  render(<WorkForm date="2026-12-14" onSaved={saved} onCancel={() => {}} />);
  type('작업 종류', '배너 수정');
  type('서비스 구분', '서비스1');
  expect(val('착수일')).toBe('2026-12-14');
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(42, false));
  const body = vi.mocked(post).mock.calls[0][1] as Record<string, unknown>;
  expect(body).toMatchObject({ workType: '배너 수정', service: '서비스1', startDate: '2026-12-14' });
  expect(body.entry).toBeUndefined();
});

test('save and next keeps service, category, class and tags', async () => {
  const saved = vi.fn();
  render(<WorkForm date="2026-12-18" onSaved={saved} onCancel={() => {}} />);
  type('작업 종류', '배너 수정');
  type('서비스 구분', '서비스3');
  type('분류', '분류3');
  type('업무구분', '구분3');
  type('고객 태그', '고객A, 고객B');
  type('한 줄 설명', '설명');
  type('시간', '1.5');
  type('내용', '- PC');
  fireEvent.click(screen.getByText('저장 후 다음 등록'));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(42, true));
  const body = vi.mocked(post).mock.calls[0][1] as Record<string, unknown>;
  expect(body).toMatchObject({ tags: ['고객A', '고객B'], entry: { date: '2026-12-18', hours: 1.5, detail: '- PC', status: 'doing', progress: 0 } });
  expect(val('서비스 구분')).toBe('서비스3');
  expect(val('분류')).toBe('분류3');
  expect(val('업무구분')).toBe('구분3');
  expect(val('고객 태그')).toBe('고객A, 고객B');
  expect(val('작업 종류')).toBe('');
  expect(val('한 줄 설명')).toBe('');
  expect(val('시간')).toBe('');
});

test('progress alone is enough to send the first entry (0 hours)', async () => {
  const saved = vi.fn();
  render(<WorkForm date="2026-12-14" onSaved={saved} onCancel={() => {}} />);
  type('작업 종류', '배너 수정');
  type('서비스 구분', '서비스1');
  type('진척도', '60');
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  const body = vi.mocked(post).mock.calls[0][1] as Record<string, unknown>;
  expect(body.entry).toEqual({ date: '2026-12-14', hours: 0, detail: '', status: 'doing', progress: 60 });
});
