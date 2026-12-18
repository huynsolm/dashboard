import { beforeAll, expect, test } from 'vitest';
import type { Database } from 'better-sqlite3';
import { authedApp } from './helpers.js';
import { refreshActivity } from '../src/work/repo.js';

// 설계 10.2: 업무 5,000건, 기록 30,000줄, 태그 10,000개에서 각 요청이 200ms 안(5번 잰 최댓값).
// 실패하면 측정값 5개와 그 요청이 쓴 SQL의 EXPLAIN QUERY PLAN을 보여 준다.

const D = '2026-12-18'; // 측정일(금)
const MON = '2026-12-14';
const ITEMS = 5000;
const PER_ITEM = 6;
const HOT = 60; // 그 주에 기록이 몰린 업무
const TODAY_N = 12; // 측정일 기록 수
const OLD_TAG = '오래된태그'; // 가장 오래된 업무에만 붙은 태그
const OLD_N = 20;
const LIMIT_MS = 200;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const SERVICES = ['서비스1', '서비스2', '서비스3', '서비스4', '서비스5'];
const CATS = ['운영 관리', '개발', '기획', '디자인'];
const CLASSES = ['운영', '개선', '신규'];

function seed(db: Database): void {
  const item = db.prepare(
    `insert into work_items(id, work_type, summary, service, category, work_class, start_date, due_date, planned, url, note, project_id, activity_date, created_at, updated_at)
     values(?, ?, ?, ?, ?, ?, ?, null, 0, null, ?, null, '2025-01-01', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z')`,
  );
  const tag = db.prepare('insert into work_item_tags(work_item_id, tag, position) values(?, ?, ?)');
  const entry = db.prepare(
    `insert into work_entries(work_item_id, date, hours, detail, status, progress, created_at, updated_at) values(?, ?, ?, ?, ?, ?, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z')`,
  );
  db.transaction(() => {
    for (let i = 1; i <= ITEMS; i++) {
      const old = i > ITEMS - OLD_N;
      item.run(i, `작업${i % 40}`, `설명 ${i}`, SERVICES[i % 5], CATS[i % 4], CLASSES[i % 3], '2025-01-01', i % 7 === 0 ? '비고' : '');
      tag.run(i, i % 10 === 0 ? '고객A' : `고객${i % 97}`, 0);
      tag.run(i, old ? OLD_TAG : `묶음${i % 13}`, 1);
      // 날짜: 뜨거운 업무는 그 주(월~목, 앞 12건은 금요일도), 나머지는 i가 클수록 오래된 날짜
      const dates: string[] = [];
      if (i <= HOT) {
        for (let k = 0; k < 4; k++) dates.push(addDays(MON, k));
        if (i <= TODAY_N) dates.push(D);
      }
      const base = addDays(MON, -1 - Math.floor((i / ITEMS) * 700));
      for (let k = 0; dates.length < PER_ITEM; k++) dates.unshift(addDays(base, -k * 2));
      dates.sort();
      const lastDone = old || (i > HOT && i % 3 === 0);
      dates.forEach((date, k) => {
        const last = k === dates.length - 1;
        const done = last && lastDone;
        entry.run(i, date, 1 + (k % 3) * 0.5, `- 진행 ${k}\n- 확인`, done ? 'done' : 'doing', done ? 100 : k * 10);
      });
    }
  })();
  refreshActivity(db);
}

type A = ReturnType<typeof authedApp>;
let a: A;
const sqls: { sql: string; args: unknown[] }[] = [];
let recording = false;

beforeAll(() => {
  a = authedApp({ now: () => new Date('2026-12-18T03:00:00Z') });
  seed(a.db);
  // 요청이 쓴 SQL을 모아 실패 메시지에 실행 계획을 붙인다
  const prepare = a.db.prepare.bind(a.db);
  (a.db as unknown as { prepare: typeof prepare }).prepare = ((sql: string) => {
    const st = prepare(sql);
    if (!/^\s*select/i.test(sql)) return st;
    for (const m of ['all', 'get', 'iterate'] as const) {
      const orig = (st[m] as (...x: unknown[]) => unknown).bind(st);
      (st as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => {
        if (recording) sqls.push({ sql, args });
        return orig(...args);
      };
    }
    return st;
  }) as typeof prepare;
}, 60_000);

function plans(): string {
  const seen = new Set<string>();
  return sqls
    .filter((s) => !seen.has(s.sql) && seen.add(s.sql))
    .map((s) => {
      const plan = a.db.prepare(`explain query plan ${s.sql}`).all(...(s.args as [])) as { detail: string }[];
      return `${s.sql.replace(/\s+/g, ' ').slice(0, 300)}\n  ${plan.map((p) => p.detail).join('\n  ')}`;
    })
    .join('\n');
}

async function measure(run: () => Promise<{ statusCode: number; body: string }>, check: (body: unknown) => void): Promise<void> {
  const first = await run(); // 데우기
  expect(first.statusCode, first.body.slice(0, 300)).toBe(200);
  check(JSON.parse(first.body));
  const ms: number[] = [];
  sqls.length = 0;
  for (let k = 0; k < 5; k++) {
    recording = k === 4;
    const t = performance.now();
    const r = await run();
    ms.push(performance.now() - t);
    expect(r.statusCode).toBe(200);
  }
  recording = false;
  const sorted = [...ms].sort((x, y) => x - y);
  const line = `runs ${ms.map((x) => x.toFixed(1)).join(', ')} ms · median ${sorted[2].toFixed(1)} · max ${sorted[4].toFixed(1)}`;
  console.log(line);
  if (sorted[4] >= LIMIT_MS) throw new Error(`${line}\n${plans()}`);
}

const get = (url: string) => () => a.call('GET', url);
type Search = { items: unknown[]; next: string | null };

test('seed has the planned size', () => {
  const n = (t: string) => (a.db.prepare(`select count(*) n from ${t}`).get() as { n: number }).n;
  expect([n('work_items'), n('work_entries'), n('work_item_tags')]).toEqual([5000, 30000, 10000]);
});

test(`GET /api/today stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/today?date=${D}`), (b) => {
    const t = b as { entries: unknown[]; pending: unknown[] };
    expect(t.entries).toHaveLength(TODAY_N);
    expect(t.pending).toHaveLength(100);
  });
});

test(`daily draft stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/reports/daily?start=${D}&draft=1`), (b) => expect((b as { rows: unknown[] }).rows).toHaveLength(TODAY_N));
});

test(`weekly full draft stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/reports/weekly?start=${MON}&detail=full&weekend=false&draft=1`), (b) => {
    const rows = (b as { rows: { hours: number }[] }).rows;
    expect(rows.length).toBeGreaterThan(0);
    // 시간은 정렬된 기록 순번 k로 1 + (k % 3) * 0.5. 앞 12건: 주 5일(k=1..5) 8H, 나머지 48건: 주 4일(k=2..5) 6.5H
    const want = TODAY_N * 8 + (HOT - TODAY_N) * 6.5;
    expect(Math.round(rows.reduce((s, r) => s + r.hours, 0) * 10) / 10).toBe(want);
  });
});

let page1Next = '';
test(`work-items first page stays under ${LIMIT_MS}ms and has no full sort`, async () => {
  await measure(get('/api/work-items'), (b) => {
    const s = b as Search;
    expect(s.items).toHaveLength(50);
    expect(s.next).toBeTruthy();
    page1Next = s.next as string;
  });
  expect(plans()).not.toMatch(/USE TEMP B-TREE FOR ORDER BY/);
});

test(`work-items cursor page 2 stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/work-items?cursor=${encodeURIComponent(page1Next)}`), (b) => expect((b as Search).items).toHaveLength(50));
});

test(`work-items status=doing&tag=고객A stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/work-items?status=doing&tag=${encodeURIComponent('고객A')}`), (b) => expect((b as Search).items).toHaveLength(50));
});

test(`work-items status=done with a tag only on the oldest items stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/work-items?status=done&tag=${encodeURIComponent(OLD_TAG)}`), (b) => expect((b as Search).items).toHaveLength(OLD_N));
});

test(`work-items with a missing tag stays under ${LIMIT_MS}ms`, async () => {
  await measure(get(`/api/work-items?tag=${encodeURIComponent('없는태그')}`), (b) => expect((b as Search).items).toHaveLength(0));
});

test(`saving a 200-row weekly report stays under ${LIMIT_MS}ms`, async () => {
  const row = (k: number) => ({
    service: '서비스1',
    category: '운영 관리',
    workClass: '운영',
    workType: `팝업 교체 ${k}`,
    detail: '[진행 중] 고객A - 팝업 교체 : 12월 팝업\n' + '- 확인 내용\n'.repeat(40),
    startDate: MON,
    dueDate: D,
    progress: 50,
    doneDate: null,
    hours: 40,
    note: '비고',
    source: { workItemIds: [k + 1], entryIds: [k + 1] },
  });
  const body = { options: { detail: 'full', weekend: false }, rows: Array.from({ length: 200 }, (_, k) => row(k)), memo: '메모' };
  await measure(() => a.call('PUT', `/api/reports/weekly?start=${MON}`, body), (b) => expect((b as { savedAt: string }).savedAt).toBeTruthy());
});
