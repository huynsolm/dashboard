import { test, expect } from 'vitest';
import { scan } from './helpers';

const O = { forbiddenTerms: ['고객A'], forbiddenHosts: ['internal.corp-a.example'], forbiddenLinkHosts: ['wiki.corp-a.example'], allowedValues: [] as string[], publicHosts: ['dash.public.example'], homedir: 'C:\\Users\\tester' };
const kinds = (text: string) => scan.scanText(text, O).map((f: { kind: string }) => f.kind);

const A24 = 'A'.repeat(24);
test.each([
  ['ipv4', 'server at 10.20.30.40'], ['ipv4', 'bind 10.20.30.40:3080'],
  ['ipv6', 'addr 2600:1f18::42'], ['ipv6', 'url http://[2600:1f18::42]:8080/'],
  ['host', 'see internal.corp-a.example'], ['host', 'see API.Internal.corp-a.example:8443'], ['host', 'open https://other-unknown.example.net/x'],
  ['url_credentials', 'https://user:pw@github.com/x'],
  ['term', '담당은 고객a 입니다'], ['email', 'mail someone@corp-a.example'],
  ['share_link', 'https://docs.google.com/spreadsheets/d/xyz'], ['share_link', 'https://wiki.corp-a.example/page'],
  ['token', `biny_${A24}`], ['token', `github_pat_${A24}`], ['token', `sk-${A24}`], ['token', `xoxb-${A24}`],
  ['telegram', `123456789:${'a'.repeat(34)}-`],
  ['jwt', `eyJ${'a'.repeat(10)}.${'b'.repeat(10)}.${'c'.repeat(10)}`],
  ['auth_header', 'Authorization: Bearer abc'], ['auth_header', `biny_sid=${A24}`],
  ['private_key', '-----BEGIN OPENSSH PRIVATE KEY-----'], ['private_key', '-----BEGIN PRIVATE KEY-----'], ['private_key', '-----BEGIN ENCRYPTED PRIVATE KEY-----'],
  ['user_folder', 'D:\\Users\\kim\\x'], ['user_folder', '/mnt/c/Users/kim/x'],
])('blocks %s: %s', (kind, text) => expect(kinds(text)).toContain(kind));

test.each([
  'listen 127.0.0.1:3080', 'bind 0.0.0.0', 'doc 192.0.2.10 and 203.0.113.5:80', 'version 1.2.3',
  'server/src/app.ts:80', 'runner.cjs:123', 'at 12:34:56', 'D-01:123', 'commit 11711ad0123456789abcdef',
  '::1 loopback', 'doc 2001:db8::1', 'mail a@example.com b@x.invalid', 'http://localhost:3000/x', 'https://dash.public.example/office',
  '`biny_`로 시작하는 토큰', 'biny_sid=abc', 'Authorization: Bearer <토큰>', 'Bearer …', 'path <사용자폴더>\\x',
])('allows: %s', (text) => expect(kinds(text)).toEqual([]));

test.each([
  ['token', `ghp_${A24}`], ['token', `gho_${A24}`], ['token', `ghu_${A24}`], ['token', `ghs_${A24}`], ['token', `ghr_${A24}`],
  ['token', `AIza${A24}`], ['token', `xoxp-${A24}`], ['token', `xoxa-${A24}`],
  ['user_folder', 'E:/Users/kim/x'], ['user_folder', '"D:\\\\Users\\\\kim\\\\x"'],
  ['auth_header', 'Authorization: Bearer <토큰> 그리고 Authorization: Bearer realvalue123'],
])('blocks more %s: %s', (kind, text) => expect(kinds(text)).toContain(kind));
test.each([
  `123456789:${'a'.repeat(34)}`,                       // 35자 미만
  `x123456789:${'a'.repeat(35)}`,                      // 앞 경계가 허용 문자
  `eyJ${'a'.repeat(6)}.${'b'.repeat(10)}.${'c'.repeat(10)}`, // 첫 구간(eyJ 포함) 10자 미만
  'http://[::1]:3000/x', 'http://[2001:db8::1]/x',
  `sk-${'A'.repeat(15)}`,
])('does not block: %s', (text) => expect(kinds(text)).toEqual([]));
test('allowedValues is exact match only', () => {
  expect(scan.scanText('x 10.9.9.99', { ...O, allowedValues: ['10.9.9.9'] }).map((f) => f.kind)).toEqual(['ipv4']);
});
test('scanFiles checks author and committer lines like any file', () => {
  expect(scan.scanFiles([{ name: '<author>', text: 'Leaky Name <leak@corp-a.example>' }], O)).toEqual([{ name: '<author>', line: 1, kind: 'email' }]);
});
test('allowed value next to forbidden value on same line still blocks', () => {
  expect(scan.scanText('ok 203.0.113.5 bad 10.20.30.40', O).map((f) => f.kind)).toEqual(['ipv4']);
  expect(scan.scanText('ok 10.9.9.9 bad 10.20.30.40', { ...O, allowedValues: ['10.9.9.9'] }).map((f) => f.kind)).toEqual(['ipv4']);
});
test('token description and real token on same line', () => {
  expect(kinds(`\`biny_\`로 시작하는 값 예: biny_${A24}`)).toEqual(['token']);
});
test('multiple kinds in one file keep line numbers', () => {
  const r = scan.scanFiles([{ name: 'codex.md', text: `a\n10.20.30.40\n고객A sk-${A24}` }], O);
  expect(r).toEqual([{ name: 'codex.md', line: 2, kind: 'ipv4' }, { name: 'codex.md', line: 3, kind: 'term' }, { name: 'codex.md', line: 3, kind: 'token' }]);
});
test('replaceUserFolders handles four forms and homedir', () => {
  const t = 'C:\\Users\\kim\\a | c:/users/kim/b | "C:\\\\Users\\\\kim\\\\c" | /c/Users/kim/d';
  const out = scan.replaceUserFolders(t, 'C:\\Users\\kim');
  expect(out).toBe('<사용자폴더>\\a | <사용자폴더>/b | "<사용자폴더>\\\\c" | <사용자폴더>/d');
  expect(kinds(out)).toEqual([]);
});
test('replaces user folder with spaces and Hangul', () => {
  const out = scan.replaceUserFolders('열기 C:\\Users\\홍 길동\\repo\\x.md', 'C:\\Users\\홍 길동');
  expect(out).toBe('열기 <사용자폴더>\\repo\\x.md');
  expect(scan.scanText(out, { ...O, homedir: 'C:\\Users\\홍 길동' })).toEqual([]);
});
test('scans a 2MB answer to the end within 2s', () => {
  const big = 'x '.repeat(1_000_000) + '\n10.20.30.40';
  const t0 = Date.now();
  const r = scan.scanText(big, O);
  expect(Date.now() - t0).toBeLessThan(2000);
  expect(r).toEqual([{ line: 2, kind: 'ipv4' }]);
});
