import { test, expect } from 'vitest';
import { tabTitle } from '../src/labels';

test('tab title shows approval count', () => {
  expect(tabTitle({ approval: 2, error: 0, conflict: 0 })).toBe('(2) 승인 대기 · BINY AI');
  expect(tabTitle({ approval: 0, error: 1, conflict: 0 })).toBe('BINY AI Command Center');
});
