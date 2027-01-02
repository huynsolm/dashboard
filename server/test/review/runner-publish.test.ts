import { test, expect, vi, afterEach } from 'vitest';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { g, git, installHook } from './helpers';
import {
  runner, makeDeps, REQ, RUN_IDS, remoteHead, lsResults, runJson, runRecord, pending, recordGitCalls, assertNothingPublished, type TestDeps,
} from './runner-helpers';

vi.setConfig({ testTimeout: 60_000 });
const RUN_ID = RUN_IDS[0];
const FOLDER = (d: TestDeps) => `20270101-031502-${d.r.c2.slice(0, 7)}-x`;
const DONE = '완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.';
const appendToPublishFile = (d: TestDeps, name: string, text: string) => appendFileSync(join(d.tempRoot, RUN_ID, 'publish-files', name), text);
const remoteFile = (d: TestDeps, name: string) => g(['show', `refs/heads/review-results:reviews/${FOLDER(d)}/${name}`], d.r.results);
const runRecordPath = (d: TestDeps) => join(d.dataRoot, 'review-runs', `${RUN_ID}.json`);

afterEach(() => { git.setGitObserver(null); git.setGitResultOverride(null); });

test('happy path publishes both answers and prints the done line', async () => {
  const d = makeDeps();
  expect(await runner.main([REQ], d)).toBe(0);
  const F = FOLDER(d);
  expect(lsResults(d)).toEqual([`reviews/${F}/codex.md`, `reviews/${F}/gemini.md`, `reviews/${F}/run.json`]);
  expect(d.lines.at(-1)).toBe(DONE);
  expect(d.lines.join('\n')).toContain(`reviews/${F}`);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'published', folder: `reviews/${F}` }, exit: { code: 0 } });
  const rj = runJson(d);
  expect(rj).toMatchObject({ runId: RUN_ID, commit: d.r.c2, requestPath: REQ, files: ['codex.md', 'gemini.md', 'run.json'] });
  expect(Object.keys(rj.answerSha256)).toEqual(['codex.md', 'gemini.md']);
  const log = g(['log', '-1', '--format=%an <%ae>|%s', 'refs/heads/review-results'], d.r.results).trim();
  expect(log).toBe(`BINY Review Runner <review-runner@users.noreply.invalid>|review: ${F}`);
  expect(existsSync(join(d.tempRoot, RUN_ID))).toBe(false);
});
test('published files are LF UTF-8 without BOM', async () => {
  const d = makeDeps();
  await runner.main([REQ], d);
  const buf = g(['show', `refs/heads/review-results:reviews/${FOLDER(d)}/run.json`], d.r.results);
  expect(buf.startsWith('\uFEFF')).toBe(false); expect(buf).not.toContain('\r');
});
test('one side fails: publish the other only, exit 1', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  expect(await runner.main([REQ], d)).toBe(1);
  const F = FOLDER(d);
  expect(lsResults(d)).toEqual([`reviews/${F}/codex.md`, `reviews/${F}/run.json`]);
  expect(runJson(d).agents.gemini.state).toBe('failed');
});
test('both fail: nothing published, exit 1', async () => {
  const d = makeDeps({ fake: { codex: 'fail', gemini: 'empty' } }); const head = remoteHead(d);
  recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(1); assertNothingPublished(d, head); expect(pending(d)).toBeNull();
  expect(runRecord(d)).toMatchObject({ runJson: { files: [] }, exit: { code: 1 } });
});
test('forbidden value: exit 2, nothing pushed, value never printed, kept in pending', async () => {
  const d = makeDeps({ fake: { codex: 'leak' } }); const head = remoteHead(d);
  recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(2);
  assertNothingPublished(d, head);
  expect(d.lines.join('\n')).toMatch(/codex\.md.*\d+.*ipv4/); expect(d.lines.join('\n')).not.toContain('10.20.30.40');
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'blocked' }, exit: { code: 2 } });
});
test('a forbidden term in the folder name blocks publishing', async () => {
  const d = makeDeps({ config: { workBranch: 'W', forbiddenTerms: ['x'] } }); const head = remoteHead(d);
  recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(2); assertNothingPublished(d, head);
  expect(d.lines.join('\n')).toMatch(/<folder>.*term/);
});
test('confirm receives runId, folder and a display target without the raw url', async () => {
  const seen: any[] = [];
  const d = makeDeps({ confirm: async (p: any) => (seen.push({ ...p, text: readFileSync(p.previewPath, 'utf8') }), 'yes') });
  await runner.main([REQ], d);
  expect(seen[0]).toMatchObject({ runId: RUN_ID, folder: `reviews/${FOLDER(d)}`, displayTarget: '<로컬 저장소>' });
  expect(seen[0].text.split('\n').slice(0, 3).join('\n')).toMatch(new RegExp(`${RUN_ID}[\\s\\S]*reviews/${FOLDER(d)}[\\s\\S]*<로컬 저장소>`));
  expect(seen[0].text).toMatch(/===== codex\.md =====[\s\S]*===== gemini\.md =====[\s\S]*===== run\.json =====/);
  expect(seen[0].text).not.toContain(d.r.results); expect(d.lines.join('\n')).not.toContain(d.r.results);
  expect(readFileSync(runRecordPath(d), 'utf8')).not.toContain(d.r.results);
  expect(existsSync(seen[0].previewPath)).toBe(false);
});
test.each(['no', 'eof'] as const)('confirm %s → exit 4, nothing pushed, files kept in pending', async (ans) => {
  const d = makeDeps({ confirm: async () => ans }); const head = remoteHead(d);
  recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(4); assertNothingPublished(d, head);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'cancelled' }, exit: { code: 4 } });
});
test('a harmless change during confirm asks again before publishing', async () => {
  let n = 0;
  const d: TestDeps = makeDeps({ confirm: async () => { if (n++ === 0) appendToPublishFile(d, 'codex.md', '\n추가 줄\n'); return 'yes'; } });
  expect(await runner.main([REQ], d)).toBe(0); expect(n).toBe(2);
  expect(remoteFile(d, 'codex.md')).toContain('추가 줄');
  const rj = JSON.parse(remoteFile(d, 'run.json'));
  expect(rj.answerSha256['codex.md']).toBe(require('node:crypto').createHash('sha256').update(remoteFile(d, 'codex.md')).digest('hex'));
  expect(runRecord(d).runJson.answerSha256['codex.md']).toBe(rj.answerSha256['codex.md']);
});
test('files changed on every confirm stop with 5 after 3 rounds', async () => {
  let n = 0;
  const d: TestDeps = makeDeps({ confirm: async () => { n++; appendToPublishFile(d, 'codex.md', `\n${n}\n`); return 'yes'; } });
  const head = remoteHead(d); recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(5); expect(n).toBe(3);
  assertNothingPublished(d, head); expect(pending(d)).toBeNull();
});
test('files changed during confirm are rescanned and blocked', async () => {
  const d: TestDeps = makeDeps({ confirm: async () => { appendToPublishFile(d, 'codex.md', '\n10.20.30.40\n'); return 'yes'; } });
  const head = remoteHead(d); recordGitCalls();
  expect(await runner.main([REQ], d)).toBe(2); assertNothingPublished(d, head);
});
test('confirmBeforePublish false publishes without calling confirm', async () => {
  let called = 0;
  const d = makeDeps({ config: { workBranch: 'W', forbiddenTerms: ['고객A'], confirmBeforePublish: false }, confirm: async () => { called++; return 'yes'; } });
  expect(await runner.main([REQ], d)).toBe(0); expect(called).toBe(0);
  expect(lsResults(d)).toHaveLength(3);
});
test('push_denied keeps pending and exits 3', async () => {
  const d = makeDeps();
  installHook(d.r.results, 'pre-receive', 'echo "Permission denied" >&2; exit 1');
  expect(await runner.main([REQ], d)).toBe(3);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'push_denied' }, exit: { code: 3 } });
});
const isRealPush = (args: string[]) => args.includes('push') && !args.includes('--dry-run');
test('push error but actually published counts as published', async () => {
  const d = makeDeps();
  git.setGitResultOverride((args: string[], _c: string, _m: string, res: any) => (isRealPush(args) ? { ...res, code: 128, stderr: 'fatal: the remote end hung up unexpectedly' } : res));
  expect(await runner.main([REQ], d)).toBe(0);
  expect(pending(d)).toBeNull();
  expect(runRecord(d)).toMatchObject({ publish: { state: 'published' } });
  expect(d.lines.at(-1)).toBe(DONE);
});
test('unknown after push error keeps pending, exits 3 and tells the user to check before -Publish', async () => {
  const d = makeDeps();
  let pushed = false;
  git.setGitResultOverride((args: string[], _c: string, _m: string, res: any) => {
    if (isRealPush(args)) { pushed = true; return { ...res, code: 128, stderr: 'fatal: the remote end hung up unexpectedly' }; }
    if (pushed && args.includes('ls-remote')) return { ...res, code: 128, stdout: '', stderr: 'fatal: unable to access' };
    return res;
  });
  expect(await runner.main([REQ], d)).toBe(3);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'unknown' } });
  expect(d.lines.join('\n')).toMatch(/결과 브랜치를 확인한 뒤.*-Publish/);
});
test('integrity failure exits 5 and keeps nothing in pending', async () => {
  const d = makeDeps();
  git.setGitResultOverride((args: string[], _c: string, _m: string, res: any) => (args.includes('cat-file') && args.some((a) => a.startsWith('HEAD:reviews/')) ? { ...res, stdout: Buffer.from('tampered') } : res));
  const head = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(5);
  expect(remoteHead(d)).toBe(head);
  expect(pending(d)).toBeNull(); expect(runRecord(d).publish.state).toBe('not_published');
});
test('the preview folder survives being locked but does not raise exit 6', async () => {
  const d = makeDeps();
  const real = d.removeDir;
  d.removeDir = (p: string) => { if (p.endsWith('-preview')) throw new Error('EBUSY'); real(p); };
  expect(await runner.main([REQ], d)).toBe(0);
  expect(d.lines.join('\n')).toMatch(/미리보기/);
});
