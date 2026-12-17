import { test, expect } from 'vitest';
import { characterSheet, furnitureSheet, SPRITE_SIZE } from '../src/office/sprites';
import type { Pose } from '../src/office/model';

const SLUGS = ['claude-code', 'codex', 'antigravity', 'gemini', 'chatgpt', 'hermes', 'openclaw', 'biny', 'my-api'];
const POSES: Pose[] = ['type', 'raise', 'look', 'alert', 'doze', 'done', 'sleep', 'empty'];

test('모든 도구 × 모든 포즈가 SVG 시트를 만든다', () => {
  expect(SPRITE_SIZE).toBe(32);
  for (const s of SLUGS)
    for (const p of POSES) {
      const r = characterSheet(s, p);
      expect(r.url.startsWith('data:image/svg+xml')).toBe(true);
      expect(r.frames).toBeGreaterThanOrEqual(1);
      expect(decodeURIComponent(r.url)).toContain('crispEdges');
    }
});

test('움직이는 포즈는 2프레임 이상이다', () => {
  for (const p of POSES.filter((x) => x !== 'empty')) expect(characterSheet('codex', p).frames).toBeGreaterThanOrEqual(2);
});

test('다른 도구의 같은 포즈는 그림이 다르다', () => {
  const urls = SLUGS.map((s) => characterSheet(s, 'type').url);
  expect(new Set(urls).size).toBe(SLUGS.length);
});

test('같은 입력은 같은 결과', () => {
  expect(characterSheet('codex', 'raise')).toBe(characterSheet('codex', 'raise'));
  expect(characterSheet('unknown-x', 'type').url).toBe(characterSheet('unknown-x', 'type').url);
});

test('가구 시트', () => {
  for (const f of ['desk', 'monitor', 'plant', 'coffee', 'shelf', 'window'] as const) expect(furnitureSheet(f).url.startsWith('data:image/svg+xml')).toBe(true);
  expect(furnitureSheet('monitor', true).url).not.toBe(furnitureSheet('monitor', false).url);
});

test('같은 색이 이어지면 rect 하나로 합친다', () => {
  const svg = decodeURIComponent(furnitureSheet('desk').url);
  // 책상 윗판 한 줄(16칸)이 rect 하나
  expect(svg).toMatch(/<rect x="0" y="\d+" width="16" height="1"/);
});
