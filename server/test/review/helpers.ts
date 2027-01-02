import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
export const ROOT = resolve(__dirname, '../../..');
const mod = (name: string) => require(join(ROOT, 'scripts/review', name));

export const lib = mod('lib.cjs');
export const scan = mod('scan.cjs');
export const git = mod('git.cjs');

export function tempDir(prefix = 'biny-review-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

// 시험 준비용 git 명령이 개발자·CI의 전역 설정(서명, 작성자 없음 등)에 흔들리지 않게 한다.
const SETUP_HOME = tempDir('biny-review-setup-');
const SETUP_CONFIG = join(SETUP_HOME, 'gitconfig');
writeFileSync(SETUP_CONFIG, '[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n');
export const SETUP_ENV: Record<string, string> = {
  GIT_CONFIG_GLOBAL: SETUP_CONFIG, GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test Setup', GIT_AUTHOR_EMAIL: 'setup@example.com',
  GIT_COMMITTER_NAME: 'Test Setup', GIT_COMMITTER_EMAIL: 'setup@example.com',
};

export function sh(cmd: string, args: string[], cwd: string, env?: Record<string, string>, allowFail = false): string {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...SETUP_ENV, ...(env ?? {}) }, encoding: 'utf8', shell: false, windowsHide: true });
  if (!allowFail && r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status}): ${r.stderr}`);
  return r.stdout ?? '';
}
export const g = (args: string[], cwd: string, allowFail = false) => sh('git', args, cwd, undefined, allowFail);

export const REQUEST_TEXT = '# 검수 요청\n\n## 답변 형식\n\n```\n[x]\n- 판정: 그대로 / 고친 뒤 / 다시\n```\n';

export type Repos = { root: string; origin: string; work: string; results: string; branch: string; c1: string; c2: string; fakeHome: string; seed: string };

export function makeRepos(): Repos {
  const root = tempDir();
  const fakeHome = join(root, 'home');
  const hostileHooks = join(fakeHome, 'hooks');
  mkdirSync(hostileHooks, { recursive: true });
  for (const h of ['pre-commit', 'pre-push', 'post-checkout', 'commit-msg']) {
    writeFileSync(join(hostileHooks, h), '#!/bin/sh\nexit 1\n');
    chmodSync(join(hostileHooks, h), 0o755);
  }
  writeFileSync(join(fakeHome, '.gitconfig'),
    `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hostileHooks.replace(/\\/g, '/')}\n\tautocrlf = true\n[user]\n\tname = Leaky Name\n\temail = leak@corp-a.example\n`);
  const origin = join(root, 'origin.git');
  const results = join(root, 'results.git');
  g(['init', '-q', '--bare', origin], root);
  g(['init', '-q', '--bare', results], root);
  const seed = join(root, 'seed');
  g(['clone', '-q', origin, seed], root);
  g(['checkout', '-q', '-b', 'W'], seed);
  mkdirSync(join(seed, 'docs'));
  writeFileSync(join(seed, 'docs/review-request-x.md'), REQUEST_TEXT);
  g(['add', '.'], seed);
  g(['commit', '-q', '-m', 'c1'], seed);
  g(['push', '-q', 'origin', 'W'], seed);
  const c1 = g(['rev-parse', 'HEAD'], seed).trim();
  const work = join(root, 'work');
  g(['clone', '-q', '--branch', 'W', origin, work], root);
  writeFileSync(join(seed, 'docs/note.md'), 'second\n');
  g(['add', '.'], seed);
  g(['commit', '-q', '-m', 'c2'], seed);
  g(['push', '-q', 'origin', 'W'], seed);
  const c2 = g(['rev-parse', 'HEAD'], seed).trim();
  return { root, origin, work, results, branch: 'W', c1, c2, fakeHome, seed };
}

export function makeCtx(r: Repos, extraEnv: Record<string, string> = {}, signal?: AbortSignal) {
  const dir = mkdtempSync(join(r.root, 'ctx-'));
  const emptyConfigPath = join(dir, 'empty.gitconfig');
  const emptyHooksDir = join(dir, 'hooks-empty');
  writeFileSync(emptyConfigPath, '');
  mkdirSync(emptyHooksDir);
  const baseEnv: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(baseEnv)) if (/^GIT_/i.test(k)) delete baseEnv[k];
  Object.assign(baseEnv, { HOME: r.fakeHome, USERPROFILE: r.fakeHome, XDG_CONFIG_HOME: join(r.fakeHome, '.config') }, extraEnv);
  return { baseEnv, emptyConfigPath, emptyHooksDir, signal: signal ?? new AbortController().signal };
}

// 서버 쪽 훅: BOM 없이 LF로 쓰고 실행 권한을 준다.
export function installHook(bareDir: string, name: string, body: string): void {
  const p = join(bareDir, 'hooks', name);
  writeFileSync(p, Buffer.from(`#!/bin/sh\n${body}\n`, 'utf8'));
  chmodSync(p, 0o755);
  // 시험용 가짜 전역 설정의 core.hooksPath가 로컬 receive-pack에도 적용되므로, 저장소 설정으로 훅 폴더를 고정한다.
  g(['--git-dir', bareDir, 'config', 'core.hooksPath', join(bareDir, 'hooks')], bareDir);
}
export const shPath = (p: string) => p.replace(/\\/g, '/');

export async function waitFor(file: string, timeoutMs = 20_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!existsSync(file)) {
    if (Date.now() > end) throw new Error(`timeout waiting for ${file}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
