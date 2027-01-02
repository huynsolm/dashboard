import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
export const ROOT = resolve(__dirname, '../../..');
const mod = (name: string) => require(join(ROOT, 'scripts/review', name));

export const lib = mod('lib.cjs');
export const scan = mod('scan.cjs');

export function tempDir(prefix = 'biny-review-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function sh(cmd: string, args: string[], cwd: string, env?: Record<string, string>, allowFail = false): string {
  const r = spawnSync(cmd, args, { cwd, env: env ? { ...process.env, ...env } : process.env, encoding: 'utf8', shell: false, windowsHide: true });
  if (!allowFail && r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status}): ${r.stderr}`);
  return r.stdout ?? '';
}
