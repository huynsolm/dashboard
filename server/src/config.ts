export type Config = {
  port: number;
  dataDir: string;
  backupDir: string;
  cookieSecure: boolean;
  publicUrl: string;
  webDir: string;
  meminfoPath: string;
};

import { fileURLToPath } from 'node:url';

// server/src 또는 server/dist 기준으로 web/dist
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: Number(env.PORT ?? 3080),
    dataDir: env.DATA_DIR ?? '/data',
    backupDir: env.BACKUP_DIR ?? '/backups',
    cookieSecure: (env.COOKIE_SECURE ?? 'true') !== 'false',
    publicUrl: env.PUBLIC_URL ?? 'https://ai.biny.cloud',
    webDir: env.WEB_DIR ?? DEFAULT_WEB_DIR,
    meminfoPath: env.MEMINFO_PATH ?? '/proc/meminfo',
  };
}
