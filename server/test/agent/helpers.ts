import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
export const SCRIPT = resolve(__dirname, '../../../web/public/agent/aidash-report.cjs');
export const agent = require(SCRIPT);

export const CONFIG = { server: 'http://127.0.0.1:9', token: 'tok-test', deviceId: 7 };

export function tempDir(prefix = 'biny-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function appDirWithConfig(config: object | null = CONFIG): string {
  const dir = tempDir('biny-app-');
  mkdirSync(dir, { recursive: true });
  if (config) writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
  return dir;
}

export type RunResult = { stdout: string; code: number | null; ms: number };

// 보고 프로그램을 자식 프로세스로 실행한다. stdin=null이면 닫지 않는다.
export function run(args: string[], dir: string, stdin: string | Buffer | null, extraEnv: Record<string, string> = {}): Promise<RunResult> {
  return new Promise((done) => {
    const start = Date.now();
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, BINY_AI_DIR: dir, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stdin.on('error', () => {});
    if (stdin !== null) child.stdin.end(stdin);
    child.on('close', (code) => {
      child.stdin.destroy();
      done({ stdout, code, ms: Date.now() - start });
    });
  });
}
