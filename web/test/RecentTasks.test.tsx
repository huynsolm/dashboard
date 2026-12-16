import { test, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RecentTasks } from '../src/components/RecentTasks';
import { LinkButtons } from '../src/components/LinkButtons';
import { task } from './fixtures';

afterEach(cleanup);

function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

test('recent row shows copy button only with resume command', async () => {
  const writeText = mockClipboard();
  render(<RecentTasks tasks={[task({ id: 1, resumeCommand: 'claude --resume abc' }), task({ id: 2, title: '두 번째', resumeCommand: null })]} />);
  const buttons = screen.getAllByRole('button', { name: '명령 복사' });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);
  expect(writeText).toHaveBeenCalledWith('claude --resume abc');
  expect(await screen.findByText('복사됨')).toBeTruthy();
});

test('recent section is hidden when empty', () => {
  const { container } = render(<RecentTasks tasks={[]} />);
  expect(container.textContent).toContain('진행 중인 작업이 없습니다');
});

test('links open in new tab, are copyable, and record opens', () => {
  const writeText = mockClipboard();
  const beacon = vi.fn().mockReturnValue(true);
  Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
  render(<LinkButtons links={[{ id: 5, kind: 'project', type: 'prod', label: '운영', url: 'https://biny.cloud' }]} />);
  const a = screen.getByRole('link', { name: '운영' });
  expect(a.getAttribute('target')).toBe('_blank');
  expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  fireEvent.click(a);
  expect(beacon).toHaveBeenCalledTimes(1);
  expect(beacon.mock.calls[0][0]).toBe('/api/link-opens');
  fireEvent.click(screen.getByRole('button', { name: '운영 주소 복사' }));
  expect(writeText).toHaveBeenCalledWith('https://biny.cloud');
});
