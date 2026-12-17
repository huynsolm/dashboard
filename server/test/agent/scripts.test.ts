import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const AGENT = resolve(ROOT, 'web/public/agent');
const FILES = ['aidash-report.cjs', 'install.ps1', 'uninstall.ps1'];
const bytes = (name: string) => readFileSync(resolve(AGENT, name));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const text = (name: string) => bytes(name).toString('utf8');

test('install.ps1 pins the current aidash-report.cjs hash', () => {
  const m = /^\$ReportSha256 = '([0-9a-f]{64})'$/m.exec(text('install.ps1'));
  expect(m, 'install.ps1에 $ReportSha256 줄이 없습니다').not.toBeNull();
  expect(m![1], 'aidash-report.cjs를 바꿨으면 install.ps1의 $ReportSha256을 갱신하세요').toBe(sha(bytes('aidash-report.cjs')));
});

test('docs/agent-checksums.md matches the agent files', () => {
  const doc = readFileSync(resolve(ROOT, 'docs/agent-checksums.md'), 'utf8');
  for (const f of FILES) {
    const m = new RegExp('`([0-9a-f]{64})`\\s+' + f.replace('.', '\\.')).exec(doc);
    expect(m?.[1], 'docs/agent-checksums.md를 갱신하세요').toBe(sha(bytes(f)));
  }
});

test('the scripts take no token on the command line', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) expect(text(f)).not.toMatch(/\bparam\s*\(/i);
  expect(text('install.ps1')).toContain('Read-Host');
  expect(text('install.ps1')).toContain('-AsSecureString');
});

test('install.ps1 has every required check', () => {
  const s = text('install.ps1');
  for (const needle of [
    'node -v',
    'cmd /c node -v',
    '$LASTEXITCODE',
    '/api/agent/ping',
    '-MaximumRedirection 0',
    'https://',
    'localhost',
    'Get-FileHash',
    'WindowsIdentity]::GetCurrent().User',
    'icacls',
    'Get-Acl',
    'Translate([Security.Principal.SecurityIdentifier])',
    'S-1-5-18',
    'S-1-5-32-544',
    'UTF8Encoding($false)',
    '--install-hooks --dry-run',
    '/hooks',
    '--flush',
  ])
    expect(s, needle).toContain(needle);
});

test('uninstall.ps1 removes hooks before files', () => {
  const s = text('uninstall.ps1');
  for (const needle of ['Test-Path', '--uninstall-hooks', '--verify-uninstall']) expect(s, needle).toContain(needle);
});

test('both scripts start with a UTF-8 BOM for Windows PowerShell 5.1', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) expect([...bytes(f).subarray(0, 3)], f).toEqual([0xef, 0xbb, 0xbf]);
});
