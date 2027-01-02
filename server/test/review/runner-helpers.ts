import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { ROOT, tempDir, makeRepos, installRunnableCli, runnable, g, git, agents, isAlive, type Repos } from './helpers';

const require = createRequire(import.meta.url);
export const runner = require(join(ROOT, 'scripts/review/runner.cjs'));

export const REQ = 'docs/review-request-x.md';
export const RUN_IDS = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
export const NOW = new Date('2027-01-01T03:15:02Z');

type Kind = 'codex' | 'gemini';
export type DepsOptions = {
  fake?: Partial<Record<Kind, string>>;
  env?: Record<string, string>;
  config?: Record<string, unknown> | null;
  request?: string;
  originFiles?: Record<string, string>;
  geminiSettings?: object;
  stopAfter?: 'judge';
  r?: Repos;
  [k: string]: unknown;
};

// 원격 작업 브랜치에 파일을 더하는 커밋을 올린다.
export function pushToOrigin(r: Repos, files: Record<string, string>): string {
  g(['checkout', '-q', r.branch], r.seed);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(r.seed, name, '..'), { recursive: true });
    writeFileSync(join(r.seed, name), text);
  }
  g(['add', '-A'], r.seed);
  g(['commit', '-q', '-m', 'update'], r.seed);
  g(['push', '-q', 'origin', r.branch], r.seed);
  return g(['rev-parse', 'HEAD'], r.seed).trim();
}

export function makeDeps(o: DepsOptions = {}) {
  const r = o.r ?? makeRepos();
  const base = tempDir();
  const tempRoot = join(base, 'temp');
  const dataRoot = join(base, 'data');
  const homedir = join(base, 'userhome');
  mkdirSync(tempRoot, { recursive: true });
  mkdirSync(dataRoot, { recursive: true });
  mkdirSync(join(homedir, '.gemini'), { recursive: true });
  writeFileSync(join(homedir, '.gemini', 'settings.json'), JSON.stringify(o.geminiSettings ?? { security: { auth: { selectedType: 'oauth-personal' } } }));
  const config = o.config === undefined ? { workBranch: r.branch, forbiddenTerms: ['고객A'] } : o.config;
  if (config !== null) writeFileSync(join(dataRoot, 'review.config.json'), JSON.stringify(config));
  const files = { ...(o.originFiles ?? {}) };
  if (o.request !== undefined) files[REQ] = o.request;
  if (Object.keys(files).length) pushToOrigin(r, files);

  const bin = join(base, 'bin');
  const entries = { codex: installRunnableCli(bin, 'codex'), gemini: installRunnableCli(bin, 'gemini') };
  const fakeLog = join(base, 'fake.log');
  writeFileSync(fakeLog, '');
  const barrier = join(base, 'barrier');
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(env)) if (/^GIT_/i.test(k) || /^FAKE_/i.test(k)) delete env[k];
  Object.assign(env, { HOME: r.fakeHome, USERPROFILE: r.fakeHome, XDG_CONFIG_HOME: join(r.fakeHome, '.config'), FAKE_LOG: fakeLog, FAKE_BARRIER: barrier }, o.env ?? {});

  let signalHandler: (() => void) | null = null;
  const ids = [...RUN_IDS];
  const lines: string[] = [];
  const deps = {
    env, platform: process.platform, homedir, tempRoot, dataRoot, repo: r.work,
    now: () => NOW,
    uuid: () => ids.shift() ?? RUN_IDS[0],
    resolveCli: (kind: Kind, e: Record<string, string>) => {
      void e;
      return { ok: true, ...runnable(entries[kind]) };
    },
    runAgent: (kind: Kind, p: { env: Record<string, string> }) => {
      const mode = o.fake?.[kind] ?? 'ok';
      return agents.runAgent(kind, { ...p, env: { ...p.env, FAKE_MODE: mode } });
    },
    runCli: agents.runCli,
    confirm: async () => 'yes',
    removeDir: (p: string) => require('node:fs').rmSync(p, { recursive: true, force: true }),
    out: (line: string) => { lines.push(line); },
    onSignal: (h: () => void) => { signalHandler = h; },
    isPidAlive: (pid: number) => isAlive(pid),
    publishUrl: r.results,
    stopAfter: o.stopAfter,
    // 시험 도우미
    lines, fakeLog, r, base,
    spawned(kind: Kind, phase = 'review') {
      return readFileSync(fakeLog, 'utf8').split('\n').filter((l) => l === `${kind} ${phase}`).length;
    },
    fireSignal() { if (signalHandler) signalHandler(); },
  };
  for (const [k, v] of Object.entries(o)) if (!(k in { fake: 1, env: 1, config: 1, request: 1, originFiles: 1, geminiSettings: 1, stopAfter: 1, r: 1 })) (deps as Record<string, unknown>)[k] = v;
  return deps;
}
export type TestDeps = ReturnType<typeof makeDeps>;

export const remoteHead = (d: TestDeps) => g(['ls-remote', d.r.results, 'refs/heads/review-results'], d.r.root).split('\t')[0] || null;
export function lsResults(d: TestDeps): string[] {
  if (!remoteHead(d)) return [];
  return g(['ls-tree', '-r', '--name-only', 'refs/heads/review-results'], d.r.results).split('\n').filter(Boolean);
}
export function runJson(d: TestDeps, id = RUN_IDS[0]) {
  for (const f of lsResults(d).filter((x) => x.endsWith('/run.json'))) {
    const j = JSON.parse(g(['show', `refs/heads/review-results:${f}`], d.r.results));
    if (j.runId === id) return j;
  }
  return null;
}
export function runRecord(d: TestDeps, id = RUN_IDS[0]) {
  const p = join(d.dataRoot, 'review-runs', `${id}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}
export function pending(d: TestDeps, id = RUN_IDS[0]): string[] | null {
  const p = join(d.dataRoot, 'review-pending', id);
  return existsSync(p) ? require('node:fs').readdirSync(p).sort() : null;
}

// 결과 브랜치가 그대로이고 push를 시도하지 않았음을 확인한다. 부르기 전에 git.setGitObserver로 기록을 켠다.
export const pushCalls: string[][] = [];
export function recordGitCalls() {
  pushCalls.length = 0;
  git.setGitObserver((args: string[]) => { if (args.includes('push')) pushCalls.push(args); });
}
export function assertNothingPublished(d: TestDeps, headBefore: string | null) {
  expect(remoteHead(d)).toBe(headBefore);
  expect(pushCalls.filter((a) => !a.includes('--dry-run'))).toEqual([]);
}

// 같은 저장소·dataRoot·tempRoot를 쓰는 두 번째 실행. 화면 기록과 FAKE_LOG는 새로 만든다.
export function reuseDeps(d: TestDeps, o: { ids?: string[], fake?: Partial<Record<Kind, string>>, [k: string]: unknown } = {}) {
  const lines: string[] = [];
  const fakeLog = join(d.base, `fake-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(fakeLog, '');
  const ids = [...(o.ids ?? [RUN_IDS[1]])];
  const next = {
    ...d, lines, fakeLog, env: { ...d.env, FAKE_LOG: fakeLog },
    out: (line: string) => { lines.push(line); },
    uuid: () => ids.shift() ?? RUN_IDS[2],
    runAgent: (kind: Kind, p: { env: Record<string, string> }) => agents.runAgent(kind, { ...p, env: { ...p.env, FAKE_MODE: o.fake?.[kind] ?? 'ok' } }),
    spawned(kind: Kind, phase = 'review') {
      return readFileSync(fakeLog, 'utf8').split('\n').filter((l) => l === `${kind} ${phase}`).length;
    },
  };
  for (const [k, v] of Object.entries(o)) if (k !== 'ids' && k !== 'fake') (next as Record<string, unknown>)[k] = v;
  return next;
}
