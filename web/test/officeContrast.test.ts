import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// office.css의 --o-* 색을 읽어, 상태 글자가 놓이는 배경마다 WCAG AA(4.5:1)를 넘는지 본다.
const css = readFileSync(resolve(__dirname, '../src/office/office.css'), 'utf8');

function vars(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--o-([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: number[], b: number[], p: number) => a.map((v, i) => v * p + b[i] * (1 - p));
function lum(c: number[]) {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const night = vars('.office');
const day = { ...night, ...vars('.office.day') };

describe.each([
  ['밤', night],
  ['낮', day],
])('%s 테마 상태 글자 대비', (_name, t) => {
  const backs: Record<string, number[]> = {
    패널: rgb(t.panel),
    칩: rgb(t['panel-2']),
    카드: mix(rgb(t.panel), rgb(t.floor), 0.88),
  };
  it.each(['glow', 'ok', 'warn', 'danger', 'attn'])('%s 색은 모든 배경에서 4.5:1 이상', (key) => {
    const fg = rgb(t[key]);
    for (const [where, bg] of Object.entries(backs)) expect(ratio(fg, bg), `${key} on ${where}`).toBeGreaterThanOrEqual(4.5);
    // 눌린 칩: 상태 색 14%를 섞은 배경
    expect(ratio(fg, mix(fg, rgb(t['panel-2']), 0.14)), `${key} on pressed chip`).toBeGreaterThanOrEqual(4.5);
  });
});
