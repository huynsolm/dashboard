import { test, expect } from 'vitest';
import { mapEvent } from '../src/events/mapping.js';
import { resumeCommandFor } from '../src/tasks/resume.js';

test('mapping', () => {
  expect(mapEvent('antigravity', 'Stop', { terminationReason: 'ERROR' })).toBe('error');
  expect(mapEvent('antigravity', 'Stop', { terminationReason: 'USER_CANCELED' })).toBe('canceled');
  expect(mapEvent('antigravity', 'Stop', { terminationReason: 'NO_TOOL_CALL' })).toBe('waiting');
  expect(mapEvent('antigravity', 'PreInvocation', {})).toBe('work_start');
  expect(mapEvent('codex', 'PermissionRequest', {})).toBe('approval');
  expect(mapEvent('gemini', 'AfterAgent', {})).toBe('waiting');
  expect(mapEvent('claude-code', 'PostToolUse', {})).toBe('other');
  expect(mapEvent('claude-code', 'StopFailure', {})).toBe('error');
  expect(mapEvent('claude-code', 'Interrupt', {})).toBe('canceled');
  expect(mapEvent('hermes', 'work.completed', {})).toBe('work_done');
  expect(mapEvent('openclaw', 'work.failed', {})).toBe('error');
  expect(mapEvent('perplexity', 'Stop', {})).toBe('other');
  expect(mapEvent('claude-code', 'toString', {})).toBe('other');
});

test('resume command only for safe ids', () => {
  expect(resumeCommandFor('claude-code', 'abc-123')).toBe('claude --resume abc-123');
  expect(resumeCommandFor('claude-code', 'x; rm -rf ~')).toBeNull();
  expect(resumeCommandFor('claude-code', '$(whoami)')).toBeNull();
  expect(resumeCommandFor('codex', 'abc')).toBeNull();
});
