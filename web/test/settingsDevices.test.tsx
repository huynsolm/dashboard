import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { fullTime } from '../src/labels';

const DEVICES = [
  { id: 1, name: '집 PC', allowPromptTitle: false, lastSeenAt: null, revoked: false },
  { id: 2, name: '옛 PC', allowPromptTitle: false, lastSeenAt: null, revoked: true },
];
const EVENT = { tool: 'claude-code', toolName: 'Claude Code', event: 'Stop', kind: 'waiting', at: '2026-12-17T03:00:00.000Z', receivedAt: '2026-12-17T03:00:01.000Z' };
let events: unknown[] = [EVENT];

vi.mock('../src/api', async () => {
  const real = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...real,
    get: vi.fn(async (path: string) => {
      if (path === '/api/devices') return DEVICES;
      if (path.startsWith('/api/devices/')) return events;
      if (path === '/api/settings') return { staleHours: 3, hostingerUrl: 'https://example.invalid' };
      if (path === '/api/backup/status') return { last: null, files: [] };
      throw new Error('unexpected ' + path);
    }),
    post: vi.fn(async () => ({ id: 3, token: 'tok-new-device' })),
    patch: vi.fn(),
    del: vi.fn(),
  };
});

import { Settings } from '../src/pages/Settings';

beforeEach(() => {
  events = [EVENT];
});
afterEach(() => cleanup());

const deviceRow = async (name: string) => (await screen.findByText(name)).closest('li') as HTMLElement;

test('after adding a device the token, install commands and copy buttons are shown', async () => {
  render(<Settings />);
  fireEvent.change(await screen.findByLabelText('기기 이름'), { target: { value: '회사 PC' } });
  fireEvent.click(screen.getByText('토큰 발급'));
  expect(await screen.findByText('tok-new-device')).toBeTruthy();
  expect(screen.getByText('설치 중에 이 토큰을 붙여 넣으세요. 이 화면을 닫으면 다시 볼 수 없습니다.')).toBeTruthy();
  expect(screen.getByText('이 PC의 PowerShell에 붙여 넣으세요')).toBeTruthy();
  expect(screen.getByText('irm http://localhost:3000/agent/install.ps1 | iex')).toBeTruthy();
  expect(screen.getByText('먼저 확인하고 설치하려면 (회사 PC 권장)')).toBeTruthy();
  expect(screen.getByText('irm http://localhost:3000/agent/install.ps1 -OutFile $env:TEMP\\biny-install.ps1; Get-FileHash $env:TEMP\\biny-install.ps1')).toBeTruthy();
  // 설치와 제거 두 곳 모두 GitHub main의 해시 문서를 가리킨다
  const links = screen.getAllByText('docs/agent-checksums.md') as HTMLAnchorElement[];
  expect(links).toHaveLength(2);
  for (const l of links) expect(l.href).toBe('https://github.com/huynsolm/dashboard/blob/main/docs/agent-checksums.md');
  expect(screen.getAllByText('해시가 다르면 설치하지 말고 잠시 뒤 다시 확인하세요')).toHaveLength(2);
  expect(screen.getByRole('button', { name: '토큰 복사' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '설치 명령 복사' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '확인 후 설치 명령 복사' })).toBeTruthy();
});

test('uninstall commands are always shown, including the verified form', async () => {
  render(<Settings />);
  expect(await screen.findByText('제거: irm http://localhost:3000/agent/uninstall.ps1 | iex')).toBeTruthy();
  expect(screen.getByText('irm http://localhost:3000/agent/uninstall.ps1 -OutFile $env:TEMP\\biny-uninstall.ps1; Get-FileHash $env:TEMP\\biny-uninstall.ps1')).toBeTruthy();
});

test('recent events show tool, event, kind and received time', async () => {
  const { get } = await import('../src/api');
  render(<Settings />);
  fireEvent.click(within(await deviceRow('집 PC')).getByText('최근 이벤트'));
  expect(await screen.findByText(`Claude Code · Stop · 응답 끝 · 입력 대기 · ${fullTime(EVENT.receivedAt)}`)).toBeTruthy();
  expect(get).toHaveBeenCalledWith('/api/devices/1/events?limit=5');
});

test('an empty list says no events yet', async () => {
  events = [];
  render(<Settings />);
  fireEvent.click(within(await deviceRow('집 PC')).getByText('최근 이벤트'));
  expect(await screen.findByText('아직 받은 이벤트가 없습니다')).toBeTruthy();
});

test('a revoked device has no recent events button', async () => {
  render(<Settings />);
  expect(within(await deviceRow('옛 PC')).queryByText('최근 이벤트')).toBeNull();
});
