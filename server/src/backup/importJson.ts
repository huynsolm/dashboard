import { rmSync } from 'node:fs';
import type { Database, Statement } from 'better-sqlite3';
import { z } from 'zod';
import { HttpError } from '../http.js';
import { HttpUrlSchema } from '../links.js';
import { normalizeRemote } from '../projects/remote.js';
import { resumeCommandFor } from '../tasks/resume.js';
import { seedTools } from '../tools/seed.js';
import { IMPORT_ORDER, INTERNAL_SETTINGS, WORK_TABLES, type TableName } from './exportJson.js';
import { KstDaySchema } from '../work/dates.js';
import { LIMITS, TARGET_KEY, WorkRowSchemas, parseTargetHours, type WorkTable } from '../work/rows.js';
import { isMonday, optionsSchema, reportEnd, reportRowsSchema, REPORT_LIMITS, type ReportOptions } from '../work/report.js';
import { refreshActivity } from '../work/repo.js';
import { sqliteBackup } from './sqliteBackup.js';

// 겉 구조만 zod로 본다. 행은 z.unknown()이라 복사되지 않고(받은 객체 그대로) 아래 checkRow에서 하나씩 검사한다.
// 행까지 zod로 검사하면 20MB 파일의 모든 행이 한 벌 더 만들어져 메모리가 그만큼 늘어난다.
const BackupSchema = z.object({
  version: z.literal(2),
  exportedAt: z.string().optional(),
  data: z.object(Object.fromEntries(IMPORT_ORDER.map((t) => [t, z.array(z.unknown())])) as Record<TableName, z.ZodArray<z.ZodUnknown>>),
});

/** 행은 객체, 칸 값은 문자열·유한한 숫자·null만 받는다. */
function checkRow(t: TableName, row: unknown): asserts row is Record<string, unknown> {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) throw new Error(`${t}: 행 형식이 올바르지 않습니다`);
  for (const [k, v] of Object.entries(row)) {
    // 1e400 같은 표준 JSON 숫자도 JS에서는 Infinity가 된다. 유한한 숫자만 받는다.
    if (v !== null && typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) throw new Error(`${t}.${k}: 값 형식이 올바르지 않습니다`);
  }
}

// 주소 칸: 화면이 <a href>로 쓰므로 http(s)만 받는다
const URL_COLUMNS: Partial<Record<TableName, { col: string; nullable: boolean }[]>> = {
  work_items: [{ col: 'url', nullable: true }],
  project_links: [{ col: 'url', nullable: false }],
  task_links: [{ col: 'url', nullable: false }],
  todos: [{ col: 'url', nullable: true }],
  tools: [
    { col: 'launch_url', nullable: true },
    { col: 'billing_url', nullable: true },
  ],
};
// 저장소 주소 칸: 등록 API와 같은 방식으로 다시 정리한다(인증 정보 제거)
const REMOTE_COLUMNS: Partial<Record<TableName, { col: string; nullable: boolean }>> = {
  project_remotes: { col: 'remote', nullable: false },
  agent_sessions: { col: 'remote', nullable: true },
  tasks: { col: 'remote', nullable: true },
};
const URL_SETTINGS = new Set(['hostinger_url']);

/** 등록 API와 같은 규칙으로 행을 검사·정리한다. 틀린 값이 있으면 던져서 전체 불러오기를 취소한다. */
function sanitizeRow(t: TableName, row: Record<string, unknown>): void {
  for (const { col, nullable } of URL_COLUMNS[t] ?? []) {
    const v = row[col];
    if ((v === null || v === undefined) && nullable) continue;
    if (!HttpUrlSchema.safeParse(v).success) throw new Error(`${t}.${col}: http(s) 주소가 아닙니다`);
  }
  const rc = REMOTE_COLUMNS[t];
  if (rc) {
    const v = row[rc.col];
    if ((v === null || v === undefined) && rc.nullable) {
      // 그대로 둔다
    } else {
      const n = typeof v === 'string' ? normalizeRemote(v) : null;
      if (!n) throw new Error(`${t}.${rc.col}: 저장소 주소를 알아볼 수 없습니다`);
      row[rc.col] = n;
    }
  }
  if (t === 'settings' && typeof row.key === 'string' && URL_SETTINGS.has(row.key) && !HttpUrlSchema.safeParse(row.value).success) {
    throw new Error(`settings.${row.key}: http(s) 주소가 아닙니다`);
  }
  if (t === 'settings' && row.key === TARGET_KEY && parseTargetHours(row.value) === null) {
    throw new Error(`settings.${TARGET_KEY}: 1~24 사이 숫자가 아닙니다`);
  }
  if (t in WorkRowSchemas && !WorkRowSchemas[t as WorkTable].safeParse(row).success) throw new Error(`${t}: 값이 올바르지 않습니다(id ${String(row.id ?? row.work_item_id)})`);
  if (t === 'reports') checkReport(row);
  if (t === 'agent_sessions') {
    // 사용자가 터미널에 붙여 넣는 명령이므로 파일 값을 믿지 않고 서버에서 다시 만든다
    row.resume_command = typeof row.tool === 'string' && typeof row.external_id === 'string' ? resumeCommandFor(row.tool, row.external_id) : null;
  }
}

/** 보고서 저장본: 기간·옵션·줄 모양을 저장 API와 같은 규칙으로 본다 */
function checkReport(row: Record<string, unknown>): void {
  const kind = row.kind;
  if (kind !== 'daily' && kind !== 'weekly') throw new Error('reports.kind가 올바르지 않습니다');
  const start = row.period_start;
  if (!KstDaySchema.safeParse(start).success || (kind === 'weekly' && !isMonday(start as string))) throw new Error('reports.period_start가 올바르지 않습니다');
  if (typeof row.memo !== 'string' || row.memo.length > REPORT_LIMITS.memo) throw new Error('reports.memo가 너무 깁니다');
  if (typeof row.saved_at !== 'string' || !z.iso.datetime().safeParse(row.saved_at).success) throw new Error('reports.saved_at가 올바르지 않습니다');
  let options: unknown;
  let rows: unknown;
  try {
    options = JSON.parse(String(row.options_json));
    rows = JSON.parse(String(row.rows_json));
  } catch {
    throw new Error('reports: 저장된 내용이 JSON이 아닙니다');
  }
  if (!optionsSchema(kind).safeParse(options).success) throw new Error('reports.options_json이 올바르지 않습니다');
  if (!reportRowsSchema(kind).safeParse(rows).success) throw new Error('reports.rows_json이 올바르지 않습니다');
  if (row.period_end !== reportEnd(kind, start as string, options as ReportOptions)) throw new Error('보고서 기간과 옵션이 일치하지 않습니다');
}

/** 업무당 태그 수 */
function checkTagCounts(tags: Record<string, unknown>[]): void {
  const n = new Map<unknown, number>();
  for (const r of tags) {
    const c = (n.get(r.work_item_id) ?? 0) + 1;
    if (c > LIMITS.tags) throw new Error('work_item_tags: 업무당 태그가 너무 많습니다');
    n.set(r.work_item_id, c);
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 버전 확인과 예전 형식 정리(BackupSchema 전에, 받은 원래 키로).
 * version 1은 기존 13개 표만 있어야 하고, 새 표를 빈 배열로 채워 version 2 모양으로 바꾼다.
 */
function normalizeVersion(file: unknown): { file: unknown; restoredVersion: 1 | 2 } {
  if (!isPlainObject(file) || (file.version !== 1 && file.version !== 2) || !isPlainObject(file.data)) {
    throw new HttpError(400, '백업 파일 형식이 올바르지 않습니다');
  }
  if (file.version === 2) return { file, restoredVersion: 2 };
  const data = file.data;
  if (WORK_TABLES.some((t) => t in data)) throw new HttpError(400, '백업 파일 형식이 올바르지 않습니다(예전 백업에 새 표가 있습니다)');
  for (const t of WORK_TABLES) data[t] = [];
  return { file: { ...file, version: 2 }, restoredVersion: 1 };
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** 한 트랜잭션으로 지우고 넣는다. 서버 내부 설정은 지우지 않는다. 실패하면 400(롤백). */
function applyRows(db: Database, rows: Record<TableName, Record<string, unknown>[]>): void {
  const internal = [...INTERNAL_SETTINGS];
  // SQL 문은 테이블·컬럼 구성마다 한 번만 준비한다. 행마다 prepare하면 네이티브 메모리가 행 수만큼 쌓인다.
  const statements = new Map<string, Statement>();
  const insertFor = (t: TableName, cols: string[]) => {
    const key = `${t}|${cols.join(',')}`;
    let st = statements.get(key);
    if (!st) {
      st = db.prepare(`insert into ${t}(${cols.join(', ')}) values(${placeholders(cols.length)})`);
      statements.set(key, st);
    }
    return st;
  };
  try {
    db.transaction(() => {
      for (const t of [...IMPORT_ORDER].reverse()) {
        if (t === 'settings') db.prepare(`delete from settings where key not in (${placeholders(internal.length)})`).run(...internal);
        else db.prepare(`delete from ${t}`).run();
      }
      for (const t of IMPORT_ORDER) {
        const allowed = new Set((db.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
        for (const row of rows[t]) {
          const cols = Object.keys(row).filter((c) => allowed.has(c)).sort(); // 칸 순서가 달라도 같은 SQL 문을 쓴다
          if (!cols.length) throw new Error(`빈 행: ${t}`);
          insertFor(t, cols).run(...cols.map((c) => row[c]));
        }
      }
      refreshActivity(db); // 파일의 activity_date는 믿지 않고 기록에서 다시 계산
      const fk = db.pragma('foreign_key_check') as unknown[];
      if (fk.length) throw new Error('참조 관계가 맞지 않습니다');
      seedTools(db);
    })();
  } catch (e) {
    throw new HttpError(400, `백업 파일을 불러오지 못했습니다: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
  }
}

let importing = false; // 한 번에 하나만(메모리와 DB 잠금)

/** HTTP 경로용: 요청 본문을 읽기 전에 자리를 잡는다. 이미 진행 중이면 false. 끝나면 반드시 release를 부른다. */
let gateHeld = false;
export const importGate = {
  acquire(): boolean {
    if (gateHeld) return false;
    gateHeld = true;
    return true;
  },
  release(): void {
    gateHeld = false;
  },
};
export const IMPORT_BUSY = '다른 백업 불러오기가 진행 중입니다. 끝난 뒤 다시 시도하세요.';

export async function importJson(db: Database, file: unknown, backupDir: string, now: Date): Promise<{ preImportBackup: string; devicesRevoked: number; restoredVersion: 1 | 2 }> {
  if (importing) throw new HttpError(409, IMPORT_BUSY);
  importing = true;
  try {
    const norm = normalizeVersion(file);
    const parsed = BackupSchema.safeParse(norm.file);
    if (!parsed.success) throw new HttpError(400, '백업 파일 형식이 올바르지 않습니다');
    const rows = parsed.data.data as Record<TableName, Record<string, unknown>[]>; // 받은 행 객체 그대로다. 제자리에서 검사·정리한다

    // 1) 모든 행의 값을 먼저 검사·정리한다. 틀린 값이 있으면 DB도 백업 폴더도 건드리지 않는다.
    try {
      for (const t of IMPORT_ORDER) {
        for (const row of rows[t]) {
          checkRow(t, row);
          if (t === 'devices') {
            // 보안: 복원된 기기 토큰은 모두 폐기. 기기는 다시 등록해야 한다.
            row.token_hash = `revoked:${row.id}`;
            row.revoked_at = now.toISOString();
          }
          sanitizeRow(t, row);
        }
      }
      checkTagCounts(rows.work_item_tags);
      rows.settings = rows.settings.filter((r) => !INTERNAL_SETTINGS.has(String(r.key)));
    } catch (e) {
      throw new HttpError(400, `백업 파일을 불러오지 못했습니다: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
    }

    // 2) 바꾸기 전 현재 DB를 통째로 남기고 한 트랜잭션으로 넣는다.
    //    DB 제약조건(중복·참조 관계)에 걸리면 롤백되어 DB가 그대로이므로, 방금 만든 복원 전 백업도 지운다.
    const preImportBackup = await sqliteBackup(db, backupDir, now, 14, 'pre-import');
    try {
      applyRows(db, rows);
    } catch (e) {
      try {
        rmSync(preImportBackup, { force: true });
      } catch {
        // 지우지 못해도 원래 오류(400)를 그대로 알린다. 남은 파일은 14일 정리에서 지워진다.
      }
      throw e;
    }
    return { preImportBackup, devicesRevoked: rows.devices.length, restoredVersion: norm.restoredVersion };
  } finally {
    importing = false;
  }
}
