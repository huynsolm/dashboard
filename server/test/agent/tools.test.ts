import { test, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapEvent } from '../../src/events/mapping.js';

const require = createRequire(import.meta.url);
const agent = require('../../../web/public/agent/aidash-report.cjs');
const { TOOLS } = agent as { TOOLS: any[] };
const tool = (slug: string) => TOOLS.find((t) => t.slug === slug);
const names = (slug: string) => tool(slug).events.map((e: any) => e.name);

test('tool slugs', () => {
  expect(TOOLS.map((t) => t.slug)).toEqual(['claude-code', 'codex', 'antigravity']);
});

test('event lists per tool', () => {
  expect(names('claude-code')).toEqual(['SessionStart', 'UserPromptSubmit', 'Notification', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd']);
  expect(names('codex')).toEqual(['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Stop', 'SessionEnd']);
  expect(names('antigravity')).toEqual(['SessionStart', 'PreInvocation', 'Stop']);
});

test('matchers and timeouts', () => {
  expect(tool('claude-code').events.find((e: any) => e.name === 'Notification').matcher).toBe('permission_prompt');
  expect(tool('codex').events.find((e: any) => e.name === 'PermissionRequest')).not.toHaveProperty('matcher');
  for (const t of TOOLS)
    for (const e of t.events) expect(e.timeout).toBe(t.slug === 'codex' && e.name === 'SessionEnd' ? 3 : 5);
});

test('every registered event is in the server mapping', () => {
  for (const t of TOOLS) for (const e of t.events) expect(mapEvent(t.slug, e.name, {})).not.toBe('other');
  expect(mapEvent('claude-code', 'Interrupt', {})).toBe('canceled');
});

test('configPath', () => {
  expect(tool('claude-code').configPath('C:/Users/a', {})).toBe('C:/Users/a/.claude/settings.json');
  expect(tool('codex').configPath('C:/Users/a', {})).toBe('C:/Users/a/.codex/hooks.json');
  expect(tool('antigravity').configPath('C:/Users/a', {})).toBe('C:/Users/a/.gemini/config/hooks.json');
  expect(tool('codex').configPath('C:/Users/a', { CODEX_HOME: 'D:/cx' })).toBe('D:/cx/hooks.json');
  expect(tool('claude-code').configPath('C:/Users/a', { CLAUDE_CONFIG_DIR: 'D:/cl' })).toBe('D:/cl/settings.json');
});

test('detect', () => {
  const home = mkdtempSync(join(tmpdir(), 'biny-home-'));
  for (const t of TOOLS) expect(t.detect(home, {})).toBe(false);
  mkdirSync(join(home, '.gemini', 'antigravity-ide'), { recursive: true });
  expect(tool('antigravity').detect(home, {})).toBe(true);
  mkdirSync(join(home, '.claude'));
  expect(tool('claude-code').detect(home, {})).toBe(true);
  expect(tool('codex').detect(home, {})).toBe(false);
  const cx = mkdtempSync(join(tmpdir(), 'biny-cx-'));
  expect(tool('codex').detect(home, { CODEX_HOME: cx })).toBe(true);
  mkdirSync(join(home, '.codex'));
  expect(tool('codex').detect(home, {})).toBe(true);
});
