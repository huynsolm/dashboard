import { test, expect, vi } from 'vitest';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { scan } from './helpers';
import { runner, makeDeps, reuseDeps, REQ, RUN_IDS, runRecord, pending, remoteHead, runJson } from './runner-helpers';

vi.setConfig({ testTimeout: 90_000 });
const OPTS = { forbiddenTerms: ['__none__'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: 'C:\\Users\\runner' };

test('spaced or Hangul user folder outside the runner home is replaced whole', () => {
  for (const [input, rest] of [
    ['C:\\Users\\홍 길동\\repo\\x.md', '\\repo\\x.md'],
    ['C:/Users/Kim Min/x', '/x'],
    ['경로 C:\\Users\\홍 길동', ''],
  ]) {
    const out = scan.replaceUserFolders(input, 'C:\\Users\\runner');
    expect(out).not.toContain('길동');
    expect(out).not.toContain('Min');
    expect(out.endsWith(`<사용자폴더>${rest}`)).toBe(true);
  }
  expect(scan.scanText('C:\\Users\\홍 길동\\repo', OPTS).map((f: { kind: string }) => f.kind)).toContain('user_folder');
});

test('share-link scan stays linear on a long dotted run', () => {
  const t0 = Date.now();
  scan.scanText('a.'.repeat(1e6), OPTS);
  expect(Date.now() - t0).toBeLessThan(2000);
  expect(scan.scanText('see x.docs.google.com/d/1', OPTS).map((f: { kind: string }) => f.kind)).toContain('share_link');
});

test('a Notepad launch failure cancels instead of prompting or crashing', async () => {
  const lines: string[] = [];
  const spawn = () => { const c = new EventEmitter() as EventEmitter & { unref: () => void }; c.unref = () => {}; setImmediate(() => c.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))); return c; };
  const res = await runner.defaultConfirm({ runId: RUN_IDS[0], folder: 'reviews/x', displayTarget: 't', previewPath: 'p' },
    { platform: 'win32', spawn, write: (s: string) => lines.push(s), interactive: true, input: new PassThrough() });
  expect(res).toBe('no');
  expect(lines.join('')).toContain('메모장');
});

test('-Publish still records success when the kept folder cannot be removed', async () => {
  const d = makeDeps({ confirm: async () => 'no' });
  expect(await runner.main([REQ], d)).toBe(4);
  const d2 = reuseDeps(d, { confirm: async () => 'yes',
    removeDir: (p: string) => { if (p.includes('review-pending')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); rmSync(p, { recursive: true, force: true }); } });
  expect(await runner.main(['-Publish', RUN_IDS[0]], d2)).toBe(0);
  expect(runJson(d)).not.toBeNull();
  expect(runRecord(d).publish.state).toBe('published');
  expect(d2.lines.join('\n')).toContain('보관 폴더를 지우지 못했습니다');
});

test('an unexpected error in the run flow ends with code 5, keeps the answers and cleans the temp copy', async () => {
  const d = makeDeps({ confirm: async () => { throw new Error('boom'); } });
  const before = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(5);
  expect(remoteHead(d)).toBe(before);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(runRecord(d).exit.code).toBe(5);
  expect(readdirSync(d.tempRoot).filter((n) => !n.endsWith('-preview') && existsSync(join(d.tempRoot, n, 'run.lock')))).toEqual([]);
  expect(d.lines.join('\n')).toContain('예상하지 못한 오류');
  expect(d.lines.join('\n')).not.toContain('boom');
});

import { PassThrough } from 'node:stream';
import { writeFileSync, statSync, readFileSync } from 'node:fs';
const until = async (f: () => boolean, ms = 30_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 50)); } };

test('an answer edited to blank during confirmation is re-judged and not published', async () => {
  let round = 0;
  const d = makeDeps({ confirm: async () => {
    round++;
    if (round === 1) writeFileSync(join(d.tempRoot, RUN_IDS[0], 'publish-files', 'codex.md'), ' ');
    return 'yes';
  } });
  const before = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(5);
  expect(remoteHead(d)).toBe(before);
  expect(d.lines.join('\n')).toContain('판정 형식');
});

test('Ctrl+C at the confirmation prompt ends the prompt and the run with 130', async () => {
  const input = new PassThrough();
  const ac = new AbortController();
  const p = runner.defaultConfirm({ runId: RUN_IDS[0], folder: 'f', displayTarget: 't', previewPath: 'p', signal: ac.signal },
    { platform: 'linux', input, interactive: true, write: () => {} });
  setTimeout(() => ac.abort(), 50);
  expect(await p).toBe('eof');

  const d = makeDeps({ confirm: (c: { signal: AbortSignal }) => new Promise((res) => {
    c.signal.addEventListener('abort', () => res('eof'), { once: true });
    d.fireSignal();
  }) });
  const before = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(130);
  expect(remoteHead(d)).toBe(before);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
});

test('-Publish: an answer after Ctrl+C is not taken as approval; exit 130; pending kept untouched', async () => {
  const d = makeDeps({ confirm: async () => 'no' });
  expect(await runner.main([REQ], d)).toBe(4);
  const pdir = join(d.dataRoot, 'review-pending', RUN_IDS[0]);
  const ino = statSync(pdir).ino; const bytes = readFileSync(join(pdir, 'codex.md'));
  let preview = '';
  const d2 = reuseDeps(d, { confirm: async (c: { previewPath: string }) => { preview = c.previewPath; d2.fireSignal(); return 'yes'; } });
  const before = remoteHead(d);
  expect(await runner.main(['-Publish', RUN_IDS[0]], d2)).toBe(130);
  expect(remoteHead(d)).toBe(before);
  expect(preview).not.toContain(RUN_IDS[0]);
  expect(statSync(pdir).ino).toBe(ino);
  expect(readFileSync(join(pdir, 'codex.md'))).toEqual(bytes);
});

test('-Publish refuses a record with a broken finishedAt cleanly', async () => {
  const d = makeDeps({ confirm: async () => 'no' });
  expect(await runner.main([REQ], d)).toBe(4);
  const rp = join(d.dataRoot, 'review-runs', `${RUN_IDS[0]}.json`);
  const r = JSON.parse(readFileSync(rp, 'utf8')); delete r.runJson.finishedAt; writeFileSync(rp, JSON.stringify(r));
  const d2 = reuseDeps(d, { confirm: async () => 'yes' });
  expect(await runner.main(['-Publish', RUN_IDS[0]], d2)).toBe(5);
});

test('-Check with a broken config runs no trial request and exits 5', async () => {
  const d = makeDeps({ config: { forbiddenTerms: [] } });
  expect(await runner.main(['-Check'], d)).toBe(5);
  expect(d.spawned('codex')).toBe(0); expect(d.spawned('gemini')).toBe(0);
  expect(d.lines.join('\n')).toMatch(/실패: 설정/);
});

test('-Check: Ctrl+C during the first trial stops the rest and exits 130', async () => {
  const d = makeDeps({ fake: { codex: 'hang' } });
  const p = runner.main(['-Check'], d);
  await until(() => d.spawned('codex') === 1);
  d.fireSignal();
  expect(await p).toBe(130);
  expect(d.spawned('gemini')).toBe(0);
});

test('missing Codex platform package is found even when --help also fails', async () => {
  const d = makeDeps({ env: { FAKE_NO_PLATFORM: '1', FAKE_NO_PLATFORM_HELP: '1' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1);
  expect(d.lines.join('\n')).toMatch(/codex: cli_missing \(no_platform_package\)/);
});

test('paths shown on screen hide the user folder but stay findable', () => {
  expect(runner.showPath({ homedir: 'C:\\Users\\홍 길동' }, 'C:\\Users\\홍 길동\\AppData\\Local\\Temp\\biny-review\\x')).toBe('%USERPROFILE%\\AppData\\Local\\Temp\\biny-review\\x');
  expect(runner.showPath({ homedir: 'C:\\Users\\runner' }, 'D:\\Users\\kim min\\x')).not.toContain('kim');
});
