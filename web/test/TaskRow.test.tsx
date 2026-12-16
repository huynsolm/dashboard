import { test, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TaskRow } from '../src/components/TaskRow';
import { task } from './fixtures';

afterEach(cleanup);

test('TaskRow opens primary url in a new tab', () => {
  render(<TaskRow task={task({ primaryUrl: 'https://github.com/a/b/pull/1' })} />);
  const a = screen.getByRole('link', { name: '계획서 작성' });
  expect(a.getAttribute('href')).toBe('https://github.com/a/b/pull/1');
  expect(a.getAttribute('target')).toBe('_blank');
  expect(a.getAttribute('rel')).toContain('noopener');
});

test('TaskRow without primary url links to detail', () => {
  render(<TaskRow task={task({ id: 7 })} />);
  expect(screen.getByRole('link', { name: '계획서 작성' }).getAttribute('href')).toBe('/tasks/7');
});

test('TaskRow shows conflict, source and link buttons', () => {
  render(
    <TaskRow
      task={task({
        conflict: true,
        source: 'github',
        links: [
          { id: 1, kind: 'task', type: 'pr', label: 'PR #3', url: 'https://github.com/a/b/pull/3' },
          { id: 2, kind: 'task', type: 'dev', label: '미리보기', url: 'https://x.vercel.app' },
          { id: 3, kind: 'task', type: 'doc', label: '설계서', url: 'https://notion.so/a' },
        ],
      })}
    />,
  );
  expect(screen.getByText(/충돌 주의/)).toBeTruthy();
  expect(screen.getByText(/자동\(GitHub\)/)).toBeTruthy();
  expect(screen.getAllByRole('link', { name: /PR #3|미리보기|설계서/ })).toHaveLength(3);
  expect(screen.getByText('실행 중')).toBeTruthy();
});
