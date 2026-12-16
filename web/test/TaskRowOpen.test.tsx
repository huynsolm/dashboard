import { test, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const recordOpen = vi.fn();
vi.mock('../src/api', () => ({ recordOpen: (...a: unknown[]) => recordOpen(...a) }));

import { TaskRow } from '../src/components/TaskRow';
import { task } from './fixtures';

afterEach(cleanup);

test('업무 제목(대표 링크)을 눌러도 최근 열어본 링크에 기록된다', () => {
  const pr = { id: 5, kind: 'task' as const, type: 'pr' as const, label: 'PR #1', url: 'https://github.com/a/b/pull/1' };
  render(<TaskRow task={task({ primaryUrl: pr.url, links: [pr] })} />);
  fireEvent.click(screen.getByRole('link', { name: '계획서 작성' }));
  expect(recordOpen).toHaveBeenCalledWith('task', 5);
});
