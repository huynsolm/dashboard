import { expect, test } from 'vitest';
import { importSizeProblem } from '../src/backupLimit';

const MB = 1024 * 1024;

test('한도 이하면 문제 없음', () => {
  expect(importSizeProblem(10 * MB, 10 * MB)).toBeNull();
  expect(importSizeProblem(1, 10 * MB)).toBeNull();
});

test('한도를 넘으면 크기와 SQLite 복원 안내를 돌려준다', () => {
  const m = importSizeProblem(10 * MB + 1, 10 * MB);
  expect(m).toContain('10MB');
  expect(m).toContain('10.0MB');
  expect(m).toMatch(/SQLite 백업/);
});

test('한도를 모르면(상태를 아직 못 받음) 막지 않는다', () => {
  expect(importSizeProblem(50 * MB, undefined)).toBeNull();
});
