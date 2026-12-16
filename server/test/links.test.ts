import { test, expect } from 'vitest';
import { guessLink, parseLinks } from '../src/links.js';

test.each([
  ['https://github.com/huynsolm/dashboard/pull/3', 'pr', 'PR #3'],
  ['https://github.com/huynsolm/dashboard', 'repo', 'huynsolm/dashboard'],
  ['https://www.figma.com/file/abc/Main', 'design', 'Figma'],
  ['https://docs.google.com/document/d/x', 'doc', undefined],
  ['https://www.notion.so/page-1', 'doc', undefined],
  ['https://claude.ai/chat/123', 'session', undefined],
  ['https://chatgpt.com/c/1', 'session', undefined],
  ['https://biny-web.vercel.app', 'dev', undefined],
  ['http://localhost:5173/x', 'dev', undefined],
  ['https://hpanel.hostinger.com/vps', 'server', undefined],
  ['https://example.com/a', 'other', 'example.com/a'],
])('guessLink(%s)', (url, type, label) => {
  const g = guessLink(url)!;
  expect(g.type).toBe(type);
  expect(g.url).toBe(url);
  if (label) expect(g.label).toBe(label);
  expect(g.label.length).toBeLessThanOrEqual(60);
});

test('guessLink rejects non-http', () => {
  expect(guessLink('javascript:alert(1)')).toBeNull();
  expect(guessLink('file:///etc/passwd')).toBeNull();
  expect(guessLink('hello')).toBeNull();
});

test('guessLink label is host plus first 30 chars of path', () => {
  const g = guessLink('https://example.com/' + 'a'.repeat(50))!;
  expect(g.label).toBe('example.com/' + 'a'.repeat(29));
});

test('parseLinks splits lines and dedupes', () => {
  const out = parseLinks('https://a.com/1\nhttps://b.com/2  https://a.com/1\n그냥 글자');
  expect(out.map((l) => l.url)).toEqual(['https://a.com/1', 'https://b.com/2']);
  const many = Array.from({ length: 30 }, (_, i) => `https://x.com/${i}`).join('\n');
  expect(parseLinks(many)).toHaveLength(20);
});
