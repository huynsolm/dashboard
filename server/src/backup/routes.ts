import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { getSetting, setSetting } from '../settings.js';
import { kstDate } from '../time.js';
import { exportJson } from './exportJson.js';
import { IMPORT_BUSY, importGate, importJson } from './importJson.js';

/** 백업 JSON 최대 크기. 256MB 컨테이너에서 연속으로 불러와도 여유가 남는 값으로 잰다(scripts/import-memory-check.sh). nginx client_max_body_size와 맞춘다. */
export const IMPORT_BODY_LIMIT = 8 * 1024 * 1024;
const LAST_EXPORT_BYTES = 'backup.last_export_bytes';

export function registerBackupRoutes(app: FastifyInstance, db: Database, backupDir: string, now: () => Date): void {
  app.get('/api/backup/export', async (_req, reply) => {
    const t = now();
    const body = JSON.stringify(exportJson(db, t));
    // 이 크기가 불러오기 한도를 넘으면 설정 화면이 "웹에서 다시 불러올 수 없음"을 알린다
    setSetting(db, LAST_EXPORT_BYTES, String(Buffer.byteLength(body)));
    reply.header('content-disposition', `attachment; filename="biny-backup-${kstDate(t).replaceAll('-', '')}.json"`);
    reply.type('application/json; charset=utf-8');
    return body;
  });

  // 불러오기는 한 번에 하나만. 큰 본문을 읽기(메모리에 올리기) 전에 자리를 잡고, 응답이 끝나거나 요청이 끊기면 푼다.
  // 로그인 확인(앱 전체 onRequest)이 먼저 돈다. 자리를 잡은 요청만 푼다.
  // 처리(복원)에 들어간 뒤 연결이 끊기면 처리가 끝날 때(finally) 푼다. 그래야 다음 요청이 그동안 본문을 읽지 않는다.
  const holds = new WeakSet<object>();
  const handling = new WeakSet<object>();
  const release = (req: object) => {
    if (holds.delete(req)) importGate.release();
  };
  app.post('/api/backup/import', {
    bodyLimit: IMPORT_BODY_LIMIT,
    onRequest: async (req, reply) => {
      if (!importGate.acquire()) return reply.code(409).send({ error: IMPORT_BUSY });
      holds.add(req);
    },
    onResponse: async (req) => release(req),
    onRequestAbort: async (req) => {
      if (!handling.has(req)) release(req);
    },
  }, async (req) => {
    handling.add(req);
    try {
      const r = await importJson(db, req.body, backupDir, now());
      return {
        devicesRevoked: r.devicesRevoked,
        preImportBackup: r.preImportBackup.split('/').pop(),
        restoredVersion: r.restoredVersion,
        notice: r.devicesRevoked > 0 ? '보안을 위해 기기 토큰이 모두 폐기되었습니다. 기기를 다시 등록하세요' : null,
      };
    } finally {
      release(req);
    }
  });

  app.get('/api/backup/status', async () => {
    let files: { name: string; size: number }[] = [];
    try {
      files = readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .sort()
        .reverse()
        .map((name) => ({ name, size: statSync(join(backupDir, name)).size }));
    } catch {
      files = [];
    }
    const lastExport = Number(getSetting(db, LAST_EXPORT_BYTES, ''));
    return {
      last: JSON.parse(getSetting(db, 'backup.last', 'null')),
      files,
      importLimitBytes: IMPORT_BODY_LIMIT,
      lastExportBytes: Number.isFinite(lastExport) && lastExport > 0 ? lastExport : null,
    };
  });
}
