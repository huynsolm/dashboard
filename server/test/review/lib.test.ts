import { test, expect } from 'vitest';
import { lib } from './helpers';

function sampleRunInfo() {
  const rec = (state: string) => ({ state, reason: null, seconds: 12, cliVersion: '1.0.0', model: null });
  return {
    runId: '0b7c9f1e-2a3d-4c5b-9e8f-112233445566', rerunOf: null,
    commit: '11711ad0123456789abcdef0123456789abcdef0', workBranch: 'claude/bold-mccarthy-pqbsjw',
    requestPath: 'docs/review-request-x.md', requestSha256: 'a'.repeat(64),
    startedAt: '2027-01-01T03:00:00.000Z', finishedAt: '2027-01-01T03:15:02.000Z', runnerVersion: '1.0.0',
    agents: { codex: rec('ok'), gemini: rec('ok') },
    files: ['codex.md', 'gemini.md', 'run.json'],
    answerSha256: { 'gemini.md': 'c'.repeat(64), 'codex.md': 'b'.repeat(64) },
  };
}

test('normalizeRequestPath', () => {
  expect(lib.normalizeRequestPath('.\\docs\\review-request-x.md')).toBe('docs/review-request-x.md');
  expect(lib.normalizeRequestPath('./docs/review-request-a.b_c-1.md')).toBe('docs/review-request-a.b_c-1.md');
  for (const bad of ['../docs/review-request-x.md', 'C:\\docs\\review-request-x.md', '/docs/review-request-x.md',
    'docs/sub/review-request-x.md', 'docs/review-request-x.txt', 'docs/other.md', 'docs/review-request-..md',
    'docs/review-request-a..b.md', 'docs/review-request-._-.md'])
    expect(lib.normalizeRequestPath(bad)).toBeNull();
});
test('parseArgs combinations', () => {
  expect(lib.parseArgs(['docs/review-request-x.md'])).toEqual({ mode: 'run', request: 'docs/review-request-x.md' });
  expect(lib.parseArgs(['docs/review-request-x.md', '-only', 'gemini'])).toMatchObject({ mode: 'run', only: 'gemini' });
  const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  expect(lib.parseArgs(['-Rerun', id, '-Only', 'codex'])).toEqual({ mode: 'rerun', runId: id, only: 'codex' });
  expect(lib.parseArgs(['-Publish', id])).toEqual({ mode: 'publish', runId: id });
  for (const bad of [['-Rerun', id], ['-Rerun', id, '-Only', 'codex', 'docs/review-request-x.md'], ['-Publish', 'not-a-uuid'],
    ['-SelfTest', '-Check'], ['-Check', 'docs/review-request-x.md'], ['-Only', 'claude', 'docs/review-request-x.md'], []])
    expect(lib.parseArgs(bad)).toHaveProperty('error');
});
test('checkTreeEntry modes', () => {
  expect(lib.checkTreeEntry('100644 blob abc123\tdocs/review-request-x.md')).toEqual({ ok: true, blob: 'abc123' });
  expect(lib.checkTreeEntry('100755 blob abc123\tdocs/review-request-x.md').ok).toBe(true);
  expect(lib.checkTreeEntry('120000 blob abc123\tdocs/review-request-x.md')).toEqual({ ok: false, reason: 'bad_mode' });
  expect(lib.checkTreeEntry('160000 commit abc123\tdocs/review-request-x.md')).toEqual({ ok: false, reason: 'not_blob' });
  expect(lib.checkTreeEntry('')).toEqual({ ok: false, reason: 'missing' });
});
test('extractAllowedVerdicts and judgeAnswer', () => {
  const req = '# t\n\n## 답변 형식\n\n```\n[x]\n- 판정: 그대로 계획 작성 / 고친 뒤 계획 작성 / 다시 설계\n- 지적: ...\n```\n';
  const allowed = lib.extractAllowedVerdicts(req);
  expect(allowed).toEqual(['그대로 계획 작성', '고친 뒤 계획 작성', '다시 설계']);
  expect(lib.extractAllowedVerdicts('## 답변 형식\n\n- 지적 번호별로 해결 / 미해결\n')).toBeNull();
  expect(lib.judgeAnswer('- **판정: 고친 뒤 계획 작성**\n- D-01 ...', allowed!)).toEqual({ ok: true, verdict: '고친 뒤 계획 작성' });
  expect(lib.judgeAnswer('판정:   그대로 계획 작성  ', allowed!)).toMatchObject({ ok: true });
  expect(lib.judgeAnswer('   \n', allowed!)).toEqual({ ok: false, reason: 'empty' });
  expect(lib.judgeAnswer('계획만 적음', allowed!)).toEqual({ ok: false, reason: 'no_verdict' });
  expect(lib.judgeAnswer('- 판정: 그대로 계획 작성 / 고친 뒤 계획 작성 / 다시 설계', allowed!)).toEqual({ ok: false, reason: 'not_allowed' });
  expect(lib.judgeAnswer('- 판정: 다시 설계\n- 판정: 그대로 계획 작성', allowed!)).toEqual({ ok: false, reason: 'multiple_verdicts' });
  expect(lib.judgeAnswer('- 판정: 병합 진행', allowed!)).toEqual({ ok: false, reason: 'not_allowed' });
});
test('folder names', () => {
  const at = new Date('2027-01-01T03:15:02Z');
  expect(lib.folderBaseName(at, '11711ad0123456789abcdef0123456789abcdef0', 'docs/review-request-office-seat-cleanup-plan.md'))
    .toBe('20270101-031502-11711ad-office-seat-cleanup-plan');
  expect(lib.nextFreeName('b', [])).toBe('b');
  expect(lib.nextFreeName('b', ['b', 'b-2'])).toBe('b-3');
});
test('nextFreeName picks -10 after -9', () => {
  expect(lib.nextFreeName('b', ['b', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `b-${n}`)])).toBe('b-10');
  expect(lib.nextFreeName('b', ['b', 'b-10', 'b-2'])).toBe('b-11');
});
test('publishFileList for six state combinations', () => {
  const f = (codex: string, gemini: string) => lib.publishFileList({ codex, gemini });
  expect(f('ok', 'ok')).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(f('ok', 'failed')).toEqual(['codex.md', 'run.json']);
  expect(f('timeout', 'ok')).toEqual(['gemini.md', 'run.json']);
  expect(f('ok', 'not_requested')).toEqual(['codex.md', 'run.json']);
  expect(f('not_requested', 'ok')).toEqual(['gemini.md', 'run.json']);
  expect(f('failed', 'auth_unverified')).toEqual([]);
});
test('buildRunJson is stable, LF-terminated and has no self hash', () => {
  const text = lib.buildRunJson(sampleRunInfo());
  expect(text.endsWith('\n')).toBe(true);
  expect(text).not.toContain('\r');
  const data = JSON.parse(text);
  expect(Object.hasOwn(data.answerSha256, 'run.json')).toBe(false);
  expect(Object.keys(data.answerSha256).sort()).toEqual(['codex.md', 'gemini.md']);
  expect(lib.buildRunJson(sampleRunInfo())).toBe(text);
});
test('validateConfig', () => {
  expect(lib.validateConfig({ forbiddenTerms: ['고객A'] })).toMatchObject({ ok: true, config: { workBranch: 'claude/bold-mccarthy-pqbsjw', timeoutMinutes: 30, confirmBeforePublish: true } });
  for (const bad of [null, {}, { forbiddenTerms: [] }, { forbiddenTerms: ['고객A', '  '] }, { forbiddenTerms: ['고객A'], timeoutMinutes: 'x' }])
    expect(lib.validateConfig(bad).ok).toBe(false);
});
test('cleanupEligible temp', () => {
  const now = Date.parse('2027-01-03T00:00:00Z');
  const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  const lock = { runId: id, pid: 4242, startedAt: '2027-01-01T00:00:00Z' };
  const e = (o = {}) => ({ name: id, isSymlink: false, isDir: true, mtimeMs: 0, lock, ...o });
  const dead = () => false, alive = () => true;
  expect(lib.cleanupEligible('temp', e(), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('temp', e({ isSymlink: true }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ name: 'not-uuid' }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: null }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: { ...lock, runId: 'x' } }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: { ...lock, startedAt: '2027-01-02T12:00:00Z' } }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e(), now, id, dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e(), now, 'other', alive)).toBe(false);
});
test('cleanupEligible preview, pending, record use their own names and ages', () => {
  const now = Date.parse('2027-02-10T00:00:00Z'); const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  const day = 24 * 3600e3; const dead = () => false;
  const e = (name: string, ageDays: number, isDir = true) => ({ name, isSymlink: false, isDir, mtimeMs: now - ageDays * day, lock: null });
  expect(lib.cleanupEligible('preview', e(`${id}-preview`, 2), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('preview', e(`${id}-preview`, 0.5), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('preview', e(id, 2), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('pending', e(id, 31), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('pending', e(id, 29), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('record', e(`${id}.json`, 31, false), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('record', e(`${id}.json`, 31, true), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('record', e('notes.json', 31, false), now, 'other', dead)).toBe(false);
});
test('displayRemote hides credentials and local paths', () => {
  expect(lib.displayRemote('https://user:tok@github.com/owner-a/repo-a.git?x=1')).toBe('owner-a/repo-a');
  expect(lib.displayRemote('git@github.com:owner-a/repo-a.git')).toBe('owner-a/repo-a');
  expect(lib.displayRemote('https://user:pw@git.example.com/a/b.git')).toBe('https://git.example.com/a/b.git');
  expect(lib.displayRemote('C:\\Users\\kim\\tmp\\results.git')).toBe('<로컬 저장소>');
  expect(lib.displayRemote('/tmp/x/results.git')).toBe('<로컬 저장소>');
  expect(lib.displayRemote('file:///tmp/x/results.git')).toBe('<로컬 저장소>');
});
test('run record round trip and rejection', () => {
  const t = lib.buildRunRecord(lib.buildRunJson(sampleRunInfo()), { allSha256: { 'run.json': 'a' }, exit: { code: 0, original: 0 }, publish: { state: 'published', folder: 'reviews/x' } });
  expect(lib.parseRunRecord(t)).toMatchObject({ runJson: { runId: sampleRunInfo().runId }, exit: { code: 0 } });
  expect(lib.parseRunRecord('{"runJson":{}}')).toBeNull();
  expect(lib.parseRunRecord('not json')).toBeNull();
});
