export type Config = {
  port: number;
  dataDir: string;
  backupDir: string;
  cookieSecure: boolean;
  publicUrl: string;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: Number(env.PORT ?? 3080),
    dataDir: env.DATA_DIR ?? '/data',
    backupDir: env.BACKUP_DIR ?? '/backups',
    cookieSecure: (env.COOKIE_SECURE ?? 'true') !== 'false',
    publicUrl: env.PUBLIC_URL ?? 'https://ai.biny.cloud',
  };
}
