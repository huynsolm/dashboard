import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { get, post } from '../src/api';

let status: Record<string, unknown> = {};
vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...real,
    get: vi.fn(async (path: string) => {
      if (path === '/api/devices') return [];
      if (path === '/api/settings') return { staleHours: 3, hostingerUrl: '' };
      if (path === '/api/backup/status') return status;
      throw new Error('unexpected ' + path);
    }),
    post: vi.fn(async () => ({ devicesRevoked: 0, notice: null, preImportBackup: 'pre-import-x.db', restoredVersion: 1 })),
    patch: vi.fn(),
    del: vi.fn(),
  };
});

import { Settings } from '../src/pages/Settings';

beforeEach(() => {
  status = { last: null, files: [], importLimitBytes: 8388608, lastExportBytes: null };
  vi.mocked(get).mockClear();
  vi.mocked(post).mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const statusCalls = () => vi.mocked(get).mock.calls.filter((c) => c[0] === '/api/backup/status').length;

test('a last export bigger than the import limit shows the SQLite restore notice', async () => {
  status = { ...status, lastExportBytes: 9000000 };
  render(<Settings />);
  expect(await screen.findByText(/웹에서 다시 불러올 수 없습니다/)).toBeTruthy();
  expect(screen.getByText(/서버 DB 백업으로 복구하세요/)).toBeTruthy();
});

test('a small last export shows no notice', async () => {
  status = { ...status, lastExportBytes: 1000 };
  render(<Settings />);
  await screen.findByText('JSON 내보내기');
  expect(screen.queryByText(/웹에서 다시 불러올 수 없습니다/)).toBeNull();
});

function pick(json: unknown) {
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File([JSON.stringify(json)], 'b.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

test('importing a version 1 file asks first and cancel sends nothing', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<Settings />);
  await screen.findByText('JSON 내보내기');
  pick({ version: 1, data: {} });
  await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  expect(String(ask.mock.calls[0][0])).toContain('예전 백업');
  expect(vi.mocked(post)).not.toHaveBeenCalled();
});

test('importing a version 2 file asks the usual question only', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<Settings />);
  await screen.findByText('JSON 내보내기');
  pick({ version: 2, data: {} });
  await vi.waitFor(() => expect(vi.mocked(post)).toHaveBeenCalled());
  expect(ask).toHaveBeenCalledTimes(1);
  expect(String(ask.mock.calls[0][0])).not.toContain('예전 백업');
});

test('status is reloaded after a backup download so the size notice updates', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<Settings />);
  const link = await screen.findByText('JSON 내보내기');
  const before = statusCalls();
  fireEvent.click(link);
  await act(async () => {
    vi.advanceTimersByTime(2100);
  });
  expect(statusCalls()).toBe(before + 1);
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(statusCalls()).toBe(before + 2);
});
