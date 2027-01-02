import { test, expect, vi, afterEach } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { g, git, tempDir } from './helpers';
import {
  runner, makeDeps, reuseDeps, pushToOrigin, REQ, RUN_IDS, remoteHead, lsResults, runJson, runRecord, pending, recordGitCalls, pushCalls,
  assertNothingPublished, type TestDeps,
} from './runner-helpers';

vi.setConfig({ testTimeout: 90_000 });
const [RUN_ID, RUN_ID_2, RUN_ID_3] = RUN_IDS;
const FOLDER = (d: TestDeps) => `20270101-031502-${d.r.c2.slice(0, 7)}-x`;
const pendingDir = (d: TestDeps, id = RUN_ID) => join(d.dataRoot, 'review-pending', id);
const runRecordPath = (d: TestDeps, id = RUN_ID) => join(d.dataRoot, 'review-runs', `${id}.json`);
const runFolders = (d: TestDeps, id = RUN_ID) => lsResults(d).filter((f) => f.endsWith('/run.json'))
  .filter((f) => JSON.parse(g(['show', `refs/heads/review-results:${f}`], d.r.results)).runId === id);

afterEach(() => { git.setGitObserver(null); git.setGitResultOverride(null); });

async function cancelledRun() {
  const d = makeDeps({ confirm: async () => 'no' });
  expect(await runner.main([REQ], d)).toBe(4);
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
  return d;
}

test('-Rerun uses the previous commit and hash even after the branch moved', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  expect(await runner.main([REQ], d)).toBe(1);
  pushToOrigin(d.r, { 'docs/new.md': 'newer\n' });
  const d2 = reuseDeps(d);
  expect(await runner.main(['-Rerun', RUN_ID, '-Only', 'gemini'], d2)).toBe(0);
  expect(runJson(d2, RUN_ID_2)).toMatchObject({ commit: runJson(d).commit, rerunOf: RUN_ID, agents: { codex: { state: 'not_requested' }, gemini: { state: 'ok' } } });
  expect(d2.lines.join('\n')).toContain('이전 커밋 기준으로 다시 검수합니다');
  expect(d2.spawned('codex')).toBe(0); expect(d2.spawned('codex', 'help')).toBe(0);
  expect(d2.spawned('gemini')).toBe(1);
});
test('-Rerun on the same tip does not print the older-commit notice', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  await runner.main([REQ], d);
  const d2 = reuseDeps(d);
  expect(await runner.main(['-Rerun', RUN_ID, '-Only', 'gemini'], d2)).toBe(0);
  expect(d2.lines.join('\n')).not.toContain('이전 커밋 기준으로 다시 검수합니다');
});
test.each(['missing_record', 'bad_record', 'unreachable_commit', 'hash_changed'])('-Rerun stops with 5 on %s', async (c) => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  await runner.main([REQ], d);
  const rec = runRecordPath(d);
  if (c === 'missing_record') rmSync(rec);
  if (c === 'bad_record') writeFileSync(rec, '{"runJson":{}}');
  if (c === 'hash_changed') { const j = JSON.parse(readFileSync(rec, 'utf8')); j.runJson.requestSha256 = 'f'.repeat(64); writeFileSync(rec, JSON.stringify(j)); }
  if (c === 'unreachable_commit') {
    g(['checkout', '-q', d.r.branch], d.r.seed); g(['reset', '-q', '--hard', d.r.c1], d.r.seed);
    writeFileSync(join(d.r.seed, 'docs/other.md'), 'rewritten\n'); g(['add', '-A'], d.r.seed); g(['commit', '-q', '-m', 'rewrite'], d.r.seed);
    g(['push', '-q', '--force', 'origin', d.r.branch], d.r.seed);
  }
  const d2 = reuseDeps(d);
  expect(await runner.main(['-Rerun', RUN_ID, '-Only', 'gemini'], d2)).toBe(5);
  expect(d2.spawned('codex') + d2.spawned('gemini')).toBe(0);
  if (c === 'unreachable_commit') expect(d2.lines.join('\n')).toContain('새로 실행해 주세요');
});

test('-Publish republishes a cancelled run and removes pending', async () => {
  const d = await cancelledRun();
  const d2 = reuseDeps(d, { confirm: async () => 'yes' });
  expect(await runner.main(['-Publish', RUN_ID], d2)).toBe(0);
  expect(pending(d)).toBeNull(); expect(lsResults(d)).toContain(`reviews/${FOLDER(d)}/run.json`);
  expect(runRecord(d)).toMatchObject({ publish: { state: 'published', folder: `reviews/${FOLDER(d)}` }, exit: { code: 0 } });
  expect(d2.lines.at(-1)).toBe('완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.');
  expect(readdirSync(d.tempRoot)).toEqual([]);
});
test.each([
  ['not a uuid', 'bad-id'], ['pending is a link', 'link'], ['extra file', 'extra'], ['nested dir', 'subdir'],
  ['run.json not json', 'badjson'], ['runId differs', 'runid'], ['record missing', 'norecord'],
  ['answer edited', 'edited'], ['answer and run.json edited together', 'edited-both'],
])('-Publish refuses %s with 5, leaves pending, pushes nothing', async (_n, c) => {
  const d = await cancelledRun();
  const pd = pendingDir(d);
  if (c === 'link') { const real = join(tempDir(), 'real'); cpSync(pd, real, { recursive: true }); rmSync(pd, { recursive: true }); symlinkSync(real, pd, process.platform === 'win32' ? 'junction' : 'dir'); }
  if (c === 'extra') writeFileSync(join(pd, 'extra.txt'), 'x');
  if (c === 'subdir') mkdirSync(join(pd, 'sub'));
  if (c === 'badjson') writeFileSync(join(pd, 'run.json'), '{bad');
  if (c === 'runid') { const j = JSON.parse(readFileSync(join(pd, 'run.json'), 'utf8')); j.runId = RUN_ID_3; writeFileSync(join(pd, 'run.json'), JSON.stringify(j)); }
  if (c === 'norecord') rmSync(runRecordPath(d));
  if (c === 'edited' || c === 'edited-both') appendFileSync(join(pd, 'codex.md'), '\nedited\n');
  if (c === 'edited-both') {
    const j = JSON.parse(readFileSync(join(pd, 'run.json'), 'utf8'));
    j.answerSha256['codex.md'] = require('node:crypto').createHash('sha256').update(readFileSync(join(pd, 'codex.md'))).digest('hex');
    writeFileSync(join(pd, 'run.json'), `${JSON.stringify(j, null, 2)}\n`);
  }
  const head = remoteHead(d); recordGitCalls();
  const d2 = reuseDeps(d, { confirm: async () => 'yes' });
  expect(await runner.main(['-Publish', c === 'bad-id' ? 'bad-id' : RUN_ID], d2)).toBe(5);
  assertNothingPublished(d, head);
  expect(existsSync(pd)).toBe(true);
});
test('-Publish rescans with the current config: a term added since blocks with 2', async () => {
  const d = await cancelledRun();
  writeFileSync(join(d.dataRoot, 'review.config.json'), JSON.stringify({ workBranch: 'W', forbiddenTerms: ['고객A', 'fake'] }));
  const head = remoteHead(d); recordGitCalls();
  expect(await runner.main(['-Publish', RUN_ID], reuseDeps(d, { confirm: async () => 'yes' }))).toBe(2);
  assertNothingPublished(d, head); expect(pending(d)).not.toBeNull();
});
test('-Publish asks again and a refusal keeps pending with 4', async () => {
  const d = await cancelledRun();
  const recBefore = readFileSync(runRecordPath(d), 'utf8');
  let asked = 0;
  const head = remoteHead(d); recordGitCalls();
  expect(await runner.main(['-Publish', RUN_ID], reuseDeps(d, { confirm: async () => { asked++; return 'no'; } }))).toBe(4);
  expect(asked).toBe(1); assertNothingPublished(d, head);
  expect(pending(d)).not.toBeNull(); expect(readFileSync(runRecordPath(d), 'utf8')).toBe(recBefore);
});
test('-Publish: a file changed during confirm stops with 5 and keeps pending and the record unchanged', async () => {
  const d = await cancelledRun();
  const recBefore = readFileSync(runRecordPath(d), 'utf8');
  const head = remoteHead(d); recordGitCalls();
  const d2 = reuseDeps(d, {
    confirm: async () => {
      const id = readdirSync(d.tempRoot).find((n) => existsSync(join(d.tempRoot, n, 'publish-files')))!;
      appendFileSync(join(d.tempRoot, id, 'publish-files', 'codex.md'), '\nchanged\n');
      return 'yes';
    },
  });
  expect(await runner.main(['-Publish', RUN_ID], d2)).toBe(5);
  assertNothingPublished(d, head);
  expect(pending(d)).not.toBeNull(); expect(readFileSync(runRecordPath(d), 'utf8')).toBe(recBefore);
});
test('two concurrent -Publish of the same run publish it once', async () => {
  const d = await cancelledRun();
  const dA = reuseDeps(d, { ids: [RUN_ID_2], confirm: async () => 'yes' });
  const dB = reuseDeps(d, { ids: [RUN_ID_3], confirm: async () => 'yes' });
  const [a, b] = await Promise.all([runner.main(['-Publish', RUN_ID], dA), runner.main(['-Publish', RUN_ID], dB)]);
  expect([a, b].sort()).toEqual([0, 0]); expect(runFolders(d)).toHaveLength(1);
});
async function publishedThenRestored() {
  const d = makeDeps();
  expect(await runner.main([REQ], d)).toBe(0);
  const F = FOLDER(d);
  mkdirSync(pendingDir(d), { recursive: true });
  for (const f of ['codex.md', 'gemini.md', 'run.json']) writeFileSync(join(pendingDir(d), f), g(['show', `refs/heads/review-results:reviews/${F}/${f}`], d.r.results));
  return d;
}
test('-Publish finds the same run already remote with same content: deletes pending, no push', async () => {
  const d = await publishedThenRestored();
  recordGitCalls();
  expect(await runner.main(['-Publish', RUN_ID], reuseDeps(d))).toBe(0);
  expect(pushCalls.filter((a) => !a.includes('--dry-run'))).toEqual([]); expect(pending(d)).toBeNull();
});
test('-Publish with same run id remote but different content: 5, keeps pending', async () => {
  const d = await publishedThenRestored();
  const other = join(tempDir(), 'other');
  g(['clone', '-q', '--branch', 'review-results', d.r.results, other], d.r.root);
  appendFileSync(join(other, 'reviews', FOLDER(d), 'codex.md'), '\nremote edit\n');
  g(['commit', '-q', '-am', 'edit'], other); g(['push', '-q', 'origin', 'review-results'], other);
  const head = remoteHead(d); recordGitCalls();
  expect(await runner.main(['-Publish', RUN_ID], reuseDeps(d))).toBe(5);
  assertNothingPublished(d, head); expect(pending(d)).not.toBeNull();
});
test('-Publish with the remote unreachable: 3, keeps pending', async () => {
  const d = await cancelledRun();
  const d2 = reuseDeps(d, { confirm: async () => 'yes', publishUrl: join(d.r.root, 'missing.git') });
  expect(await runner.main(['-Publish', RUN_ID], d2)).toBe(3);
  expect(pending(d)).not.toBeNull();
});
