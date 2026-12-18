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

test('install.ps1 writes the token into a fresh file whose own ACL is checked', () => {
  const s = text('install.ps1');
  for (const needle of ['ReparsePoint', '[IO.File]::Move(', 'Test-OnlyMe $configTemp', 'Test-OnlyMe $configPath', 'Remove-Item -LiteralPath $configPath'])
    expect(s, needle).toContain(needle);
  // 임시 파일은 실패해도 지운다
  expect(s).toMatch(/finally \{[\s\S]*Test-Path -LiteralPath \$temp[\s\S]*Test-Path -LiteralPath \$configTemp/);
});

test('external commands go through Invoke-Native so stderr does not become a Stop error', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) {
    const s = text(f);
    expect(s, f).toContain('function Invoke-Native');
    for (const line of s.split('\n')) {
      if (/^\s*#/.test(line) || line.includes('Write-Host') || line.includes('Invoke-Native')) continue;
      expect(line, `${f}: ${line.trim()}`).not.toMatch(/(^|[;{(]\s*|=\s*)(& node|node -v|icacls |git --version|cmd \/c)/);
    }
  }
});

test('uninstall.ps1 keeps the program and record when hooks remain', () => {
  const s = text('uninstall.ps1');
  const verify = s.indexOf('--verify-uninstall');
  const removal = s.indexOf("'aidash-report.cjs', 'install-state.json'");
  expect(verify).toBeGreaterThan(0);
  expect(s.slice(verify, removal)).toContain('$LASTEXITCODE -ne 0');
});

test('install.ps1 keeps the old config.json until the new one is in place and checked', () => {
  const s = text('install.ps1');
  const keep = s.indexOf('[IO.File]::Move($configPath, $configOld)');
  const place = s.indexOf('[IO.File]::Move($configTemp, $configPath)');
  expect(keep).toBeGreaterThan(0);
  expect(place).toBeGreaterThan(keep);
  // 실패하면 이전 설정을 되돌린다
  expect(s).toMatch(/finally \{[\s\S]*\$configOld[\s\S]*\[IO\.File\]::Move\(\$configOld, \$configPath\)/);
  expect(s).not.toContain('Remove-Item -LiteralPath $configPath -Force }\n  [IO.File]::Move($configTemp');
});

test('uninstall.ps1 stops when the program is missing but an install record remains', () => {
  const s = text('uninstall.ps1');
  const missing = s.indexOf('} else {', s.indexOf('if (Test-Path -LiteralPath $report)'));
  const removal = s.indexOf("'aidash-report.cjs', 'install-state.json'");
  const branch = s.slice(missing, removal);
  expect(branch).toContain('install-state.json');
  expect(branch).toContain('return');
});

test('install.ps1 restores the old config.json unless the new one was verified', () => {
  const s = text('install.ps1');
  const check = s.indexOf('if (-not (Test-OnlyMe $configPath))');
  const verified = s.indexOf('$configVerified = $true');
  expect(check).toBeGreaterThan(0);
  expect(verified).toBeGreaterThan(check);
  const fin = s.slice(s.lastIndexOf('} finally {'));
  expect(fin).toContain('-not $configVerified');
  expect(fin).toContain('[IO.File]::Move($configOld, $configPath)');
});

// Select-Object -First가 외부 명령을 끝나기 전에 끊으면 $LASTEXITCODE가 갱신되지 않아(Invoke-Native가 1로 시작)
// cmd /c node -v처럼 늦게 끝나는 명령이 실패로 보인다. 출력을 다 받은 뒤 첫 줄을 고른다.
test('install.ps1 never cuts a native command short before reading its exit code', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) expect(text(f), f).not.toMatch(/Invoke-Native\s*\{[^}]*\}\s*\|\s*Select-Object\s+-First/);
});
