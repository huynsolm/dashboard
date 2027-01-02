import { test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, lib, scan } from './helpers';

test('review.ps1 is UTF-8 with BOM and forwards args and exit code', () => {
  const b = readFileSync(resolve(ROOT, 'scripts/review/review.ps1'));
  expect([...b.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const t = b.toString('utf8');
  expect(t).toContain('runner.cjs'); expect(t).toMatch(/@args/); expect(t).toMatch(/exit \$LASTEXITCODE/); expect(t).toContain('Node 22 이상이 필요합니다');
  expect(t).not.toMatch(/^\s*param\s*\(/m);
  expect(t).toContain('[Console]::OutputEncoding');
});
test('example config validates and contains no real values', () => {
  const cfg = JSON.parse(readFileSync(resolve(ROOT, 'scripts/review/review.config.example.json'), 'utf8'));
  expect(lib.validateConfig(cfg).ok).toBe(true);
  expect(cfg).toMatchObject({ forbiddenTerms: ['고객A', '회사A'], forbiddenHosts: ['internal.example.invalid'], publicHosts: [] });
  expect(scan.scanText(JSON.stringify(cfg, null, 1), { forbiddenTerms: ['__none__'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: '/nonexistent' })).toEqual([]);
});
test('README documents every mode and the Claude-side rules', () => {
  const t = readFileSync(resolve(ROOT, 'scripts/review/README.md'), 'utf8');
  for (const s of ['-Check', '-SelfTest', '-Only', '-Rerun', '-Publish', 'review-results', '믿을 수 없는 검토 자료', '%LOCALAPPDATA%\\BinyAI\\review.config.json', '- 판정:', 'unknown'])
    expect(t).toContain(s);
  for (const code of ['| 0 |', '| 1 |', '| 2 |', '| 3 |', '| 4 |', '| 5 |', '| 6 |', '| 130 |']) expect(t).toContain(code);
});
test('field check list covers design section 7 and the sharing caution', () => {
  const t = readFileSync(resolve(ROOT, 'docs/review-runner-field-check.md'), 'utf8');
  expect((t.match(/^- \[ \]/gm) ?? []).length).toBeGreaterThanOrEqual(7);
  expect(t).toContain('설정 파일 내용, 토큰, 사용자 이름이 든 경로를 빼 주세요');
});
test('windows workflow runs review tests, parses review.ps1 and self-tests on 5.1 and 7', () => {
  const y = readFileSync(resolve(ROOT, '.github/workflows/agent-windows.yml'), 'utf8');
  for (const s of ["'scripts/review/**'", "'server/test/review/**'", 'npx vitest run test/agent test/review', 'scripts/review/review.ps1', 'shell: pwsh', 'shell: powershell', '-SelfTest'])
    expect(y).toContain(s);
  expect(y).toContain("'web/public/agent/install.ps1', 'web/public/agent/uninstall.ps1'");
});
test('no source file under scripts/review mentions the bypass flag or shell: true', () => {
  const dir = resolve(ROOT, 'scripts/review');
  const all = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  expect(all).not.toMatch(/dangerously-bypass/);
  expect(all).not.toMatch(/shell:\s*true/);
});
test('published-output writers use no BOM (only review.ps1 has one)', () => {
  const dir = resolve(ROOT, 'scripts/review');
  for (const f of readdirSync(dir).filter((n) => n !== 'review.ps1')) {
    expect([...readFileSync(join(dir, f)).subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  }
});
