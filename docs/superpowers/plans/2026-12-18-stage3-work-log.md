# 3단계 오늘 / 보고서 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 대시보드에 업무와 날짜별 기록을 한 번 적으면, 팀 시트의 일일·주간 양식 그대로 1클릭 복사(TSV)되는 "오늘"·"보고서" 메뉴를 더한다.

**Architecture:**
- 서버: 마이그레이션 006(표 6개), `server/src/work/` 아래 날짜 도구 → 상태 계산(순수 함수) → 저장소 → 보고서 줄 만들기 → 라우트. 업무 상태·진척도·완료일은 저장하지 않고 날짜별 기록에서 계산한다.
- 웹: `web/src/work/` 아래 시트 형식 변환(순수 함수, TSV·Markdown·수식 방지), "오늘"·업무 상세·보고서 화면.
- 백업: 내보내기 `version: 2`, 예전 `version: 1` 복원 호환, 새 표 검사.

**Tech Stack:** 기존 그대로(Node 22, TypeScript, Fastify 5, better-sqlite3, zod 4, Vitest(TZ=UTC) / React 19, Vite 8, Testing Library). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-18-stage3-work-log-design.md` (1·2·3차 검수 반영, f5fedec). 실행자는 계획서와 설계서를 함께 읽는다. 절 번호(예: 설계 5.4)는 설계서를 가리킨다.

## Global Constraints

- 공개 저장소: 코드·테스트·문서·커밋 메시지에 회사명, 고객명, 실명, 시트 링크를 쓰지 않는다. 예시는 `고객A`, `서비스1`, `운영 관리`, `운영`, `팝업 교체`처럼 가짜·일반 값만.
- 날짜는 KST `YYYY-MM-DD` 문자열. 없는 날짜는 400. 시각 범위는 `kstDayRange`(그날 0시 이상, 다음 날 0시 미만). 주는 월~금, "토·일 포함"이면 월~일.
- 메모리 한도 256MiB, 백업 불러오기 한도 8MiB(`IMPORT_BODY_LIMIT`)를 바꾸지 않는다.
- 기존 표(`todos`, `tasks` 등) 구조와 기존 메뉴 순서·첫 화면(오피스)을 바꾸지 않는다.
- 한도(설계 10.1): 보고서 200줄, `detail` 20,000자, 그 밖의 글자 칸 500자, 메모 5,000자, 보고서 저장 요청 UTF-8 JSON 1MiB. 초안은 잘라내지 않는다.
- 시간: 기록·일일 줄 0~24, 주간 줄 0~168, 소수 첫째 자리. 진척도: `done`=100, `doing`=0~99.
- 표시 형식: 날짜 `M/D`(앞의 0 없음), 진척도 `100%`, 시간 `1.5`/정수는 `1`, 빈 값은 빈 칸.
- 상세 줄 머리: `[작업 완료]` 또는 `[진행 중]` + ` 태그1, 태그2 - ` + 작업 종류 + ` : 한 줄 설명`. 태그 없으면 `태그 - ` 생략, 설명 없으면 ` : 설명` 생략.
- 테스트: 빈 테스트 본문·주석만 있는 테스트 금지(계획서의 `/* … */`는 그 자리에 쓸 단언을 적은 것이다). 새 API마다 로그인 없이 401, 변경 요청(`POST/PUT/PATCH/DELETE`)은 틀린 Origin에 403을 확인한다.
- 같은 규칙은 한곳에: 업무·기록·보고서 값 검사는 `server/src/work/rows.ts`의 스키마 하나를 API 입력과 백업 복원이 함께 쓴다. `activity_date`는 `refreshActivity`만 계산한다(기록 쓰기·지우기·업무 저장·백업 복원 모두).
- 커밋 꼬리말:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_012FXz7ym4UkRtYUNUuo9HAn
  ```

## Review Focus

1. 같은 업무에 한 날짜 기록을 고친 뒤 화면을 다시 열기 — 다른 날짜 기록과 지난날 보고서 초안의 상태가 그대로여야 한다(Task 2 `stateAt` 표 테스트, Task 4 지난날 초안 테스트).
2. 보고서 표에서 사용자가 날짜를 지우거나 시간을 빈 칸으로 만든 줄 — 복사가 멈추지 않고 빈 칸으로 나가야 한다(Task 6 `rowsToTsv` 빈 값 테스트).
3. 업무 하나에 태그가 없고 설명도 없는 경우 — 줄 머리가 `[진행 중] 팝업 교체`처럼 군더더기 없이 나와야 한다(Task 4 `headLine` 테스트).
4. 업무를 지운 뒤 그 업무가 들어 있던 저장 보고서 열기 — 그대로 열리고 복사돼야 한다(Task 4 삭제 후 저장본 테스트).
5. 보고서 화면에서 고친 내용이 있는 채 다른 메뉴를 누르거나 브라우저 뒤로 가기 — 확인 없이 사라지지 않아야 하고, 취소하면 주소와 내용이 그대로여야 한다(Task 8 이동 확인 테스트).

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `server/src/db/migrations/006_work_log.sql` | 새 표 6개, 인덱스 |
| `server/src/work/dates.ts` | KST 날짜 검증 스키마, 날짜 더하기, 요일, 주 범위 |
| `server/src/work/state.ts` | 날짜별 기록 → 기준일 상태(순수 함수) |
| `server/src/work/rows.ts` | 표별 값 검사 스키마(API 입력과 백업 복원이 함께 씀) |
| `server/src/work/repo.ts` | 업무·기록·태그·프리셋·AI 연결 저장과 조회 |
| `server/src/work/report.ts` | 일일·주간 보고서 줄 만들기, 줄 스키마와 한도 |
| `server/src/work/routes.ts` | `/api/today`, `/api/work-*`, `/api/ai-activity`, `/api/reports/*` |
| `server/src/backup/{exportJson,importJson,routes}.ts` | version 2, 호환, 검사, 내보내기 크기 기록 |
| `web/src/work/sheet.ts` | 표시 형식, 수식 방지, TSV, Markdown |
| `web/src/work/types.ts` | 웹 쪽 응답 타입 |
| `web/src/pages/Today.tsx`, `WorkForm.tsx`, `WorkDetail.tsx`, `Reports.tsx` | 화면 |
| `web/src/router.ts` | 경로+검색 문자열 감지, 이동 막기(`setLeaveGuard`) |
| `web/src/App.tsx`, `web/src/api.ts` | 메뉴·경로, `put` |

---

### Task 1: 마이그레이션 006과 날짜 도구

**Files:**
- Create: `server/src/db/migrations/006_work_log.sql`, `server/src/work/dates.ts`
- Test: `server/test/work-dates.test.ts`, `server/test/db.test.ts`(기존 파일에 추가)

**Interfaces:**
- Produces:
  - `KstDaySchema: z.ZodType<string>` — `YYYY-MM-DD`이고 실제 있는 날짜
  - `addDays(date: string, n: number): string`
  - `weekdayOf(date: string): number` — 월=1 … 일=7
  - `weekRange(monday: string, weekend: boolean): { start: string; end: string }` — 월이 아니면 throw
  - `kstToday(now: Date): string` (= `kstDate(now)`)
  - 표: `work_items`, `work_item_tags`, `work_entries`, `work_item_tasks`, `work_presets`, `reports`

- [ ] **Step 1: 실패하는 테스트**

`server/test/work-dates.test.ts`:
```ts
test('KstDaySchema accepts real dates and rejects impossible ones', () => {
  expect(KstDaySchema.safeParse('2026-12-31').success).toBe(true);
  expect(KstDaySchema.safeParse('2026-02-30').success).toBe(false);
  expect(KstDaySchema.safeParse('2026-1-5').success).toBe(false);
});
test('addDays crosses month and year', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
});
test('weekdayOf and weekRange', () => {
  expect(weekdayOf('2026-12-14')).toBe(1);
  expect(weekdayOf('2026-12-20')).toBe(7);
  expect(weekRange('2026-12-28', false)).toEqual({ start: '2026-12-28', end: '2027-01-01' });
  expect(weekRange('2026-12-28', true)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  expect(() => weekRange('2026-12-29', false)).toThrow();
});
```
`server/test/db.test.ts`에 추가:
```ts
test('migration 006 creates work tables with entry uniqueness and checks', () => {
  const db = memDb();
  db.prepare("insert into work_items(work_type, service, activity_date, created_at, updated_at) values('팝업 교체','서비스1','2026-12-18','x','x')").run();
  const ins = db.prepare("insert into work_entries(work_item_id, date, hours, status, progress, created_at, updated_at) values(1, ?, ?, ?, ?, 'x', 'x')");
  ins.run('2026-12-18', 1.5, 'doing', 50);
  expect(() => ins.run('2026-12-18', 1, 'doing', 10)).toThrow(/UNIQUE/);
  expect(() => ins.run('2026-12-19', 1, 'done', 90)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-20', 1, 'doing', 100)).toThrow(/CHECK/);
  expect(() => ins.run('2026-12-21', 25, 'doing', 10)).toThrow(/CHECK/);
  expect(() => ins.run('2026-02-30', 1, 'doing', 10)).toThrow(/CHECK/);   // 없는 날짜
  expect(() => ins.run('2026-12-22', 1.25, 'doing', 10)).toThrow(/CHECK/); // 소수 둘째 자리
  expect(() => ins.run('2026-12-23', 1, 'doing', 1.5)).toThrow(/CHECK/);   // 정수 아님
  ins.run('2026-12-24', 1.1, 'doing', 10);                                  // 1.1*10 부동소수 오차 허용
});
test('migration 006 rejects bad item dates, flags, preset labels and report periods', () => {
  // due_date < start_date, planned 2, service preset label 51자, weekly period_start 화요일, weekly period_end +5일, daily end ≠ start → 모두 /CHECK/
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm -w server test -- work-dates db`
Expected: FAIL (`dates.js` 없음, `no such table: work_items`)

- [ ] **Step 3: 마이그레이션 작성** `server/src/db/migrations/006_work_log.sql`

```sql
CREATE TABLE work_presets (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('service','category','work_class','work_type')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND (CASE kind WHEN 'work_type' THEN 100 ELSE 50 END)),
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  default_service TEXT, default_category TEXT, default_work_class TEXT,
  UNIQUE (kind, label)
);
CREATE TABLE work_items (
  id INTEGER PRIMARY KEY,
  work_type TEXT NOT NULL CHECK (length(work_type) BETWEEN 1 AND 100),
  summary TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL CHECK (length(service) BETWEEN 1 AND 50),
  category TEXT NOT NULL DEFAULT '',
  work_class TEXT NOT NULL DEFAULT '',
  start_date TEXT CHECK (start_date IS NULL OR date(start_date) IS start_date),
  due_date TEXT CHECK (due_date IS NULL OR date(due_date) IS due_date),
  planned INTEGER NOT NULL DEFAULT 0 CHECK (planned IN (0,1)),
  url TEXT, note TEXT NOT NULL DEFAULT '',
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  activity_date TEXT NOT NULL CHECK (date(activity_date) IS activity_date), -- 가장 늦은 기록일, 없으면 등록일(KST). 찾기 정렬용
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date)
);
CREATE TABLE work_item_tags (
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL CHECK (length(tag) BETWEEN 1 AND 50),
  position INTEGER NOT NULL,
  PRIMARY KEY (work_item_id, tag)
);
CREATE TABLE work_entries (
  id INTEGER PRIMARY KEY,
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (date(date) IS date),
  hours REAL NOT NULL CHECK (hours >= 0 AND hours <= 24 AND abs(hours * 10 - round(hours * 10)) < 1e-9),
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('doing','done')),
  progress INTEGER NOT NULL CHECK (typeof(progress) = 'integer' AND ((status = 'done' AND progress = 100) OR (status = 'doing' AND progress BETWEEN 0 AND 99))),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (work_item_id, date)
);
CREATE TABLE work_item_tasks (
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (work_item_id, task_id)
);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('daily','weekly')),
  period_start TEXT NOT NULL CHECK (date(period_start) IS period_start),
  period_end TEXT NOT NULL CHECK (date(period_end) IS period_end),
  options_json TEXT NOT NULL, rows_json TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 5000),
  saved_at TEXT NOT NULL,
  UNIQUE (kind, period_start),
  CHECK ((kind = 'daily' AND period_end = period_start)
      OR (kind = 'weekly' AND strftime('%w', period_start) = '1' AND period_end IN (date(period_start, '+4 days'), date(period_start, '+6 days'))))
);
CREATE INDEX work_entries_date ON work_entries(date);
CREATE INDEX work_item_tags_tag ON work_item_tags(tag);
CREATE INDEX work_items_activity ON work_items(activity_date DESC, id DESC);
```

- [ ] **Step 4: `server/src/work/dates.ts` 구현** — 날짜 계산은 `Date.UTC`로 하고 결과를 `toISOString().slice(0,10)`. `KstDaySchema`는 `projects/routes.ts`의 `KstDay`와 같은 규칙(그 파일은 고치지 않는다).

- [ ] **Step 5: 통과 확인**

Run: `npm -w server test -- work-dates db`
Expected: PASS

- [ ] **Step 6: 커밋** — `feat(work): migration 006 and KST date helpers`

---

### Task 2: 상태 계산(설계 5.4)

**Files:**
- Create: `server/src/work/state.ts`
- Test: `server/test/work-state.test.ts`

**Interfaces:**
- Consumes: 없음(순수 함수)
- Produces:
  ```ts
  export type EntryStatus = 'doing' | 'done';
  export type EntryLite = { date: string; status: EntryStatus; progress: number };
  export type WorkStatus = 'planned' | 'doing' | 'done';
  export type WorkState = { status: WorkStatus; progress: number; doneDate: string | null };
  /** entries는 날짜 순서와 무관. asOf가 있으면 그 날짜 이하 기록만 본다. */
  export function stateAt(entries: EntryLite[], planned: boolean, asOf?: string): WorkState;
  /** 다시 열기 기본 진척도: date보다 앞선 날짜의 마지막 doing 기록 progress, 없으면 0.
   *  그날 자신의 기록과 그 뒤 날짜의 기록은 보지 않는다(같은 날은 한 줄이라 done으로 덮인 뒤에는 근거가 없다). */
  export function reopenProgress(entries: EntryLite[], date: string): number;
  ```

- [ ] **Step 1: 실패하는 테스트** — 표 하나로 설계 5.4의 모든 경우:

```ts
const e = (date: string, status: EntryStatus, progress: number) => ({ date, status, progress });
test.each([
  ['no entries, planned', [], true, undefined, { status: 'planned', progress: 0, doneDate: null }],
  ['no entries, not planned', [], false, undefined, { status: 'doing', progress: 0, doneDate: null }],
  ['latest doing wins over older edits', [e('2026-12-14', 'doing', 40), e('2026-12-15', 'doing', 70)], false, undefined, { status: 'doing', progress: 70, doneDate: null }],
  ['done after doing', [e('2026-12-14', 'doing', 30), e('2026-12-15', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['earlier entry added after done keeps done', [e('2026-12-13', 'doing', 10), e('2026-12-15', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['more done entries do not push done date', [e('2026-12-15', 'done', 100), e('2026-12-16', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['done with no doing uses first done', [e('2026-12-15', 'done', 100)], true, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['reopened later', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], false, undefined, { status: 'doing', progress: 80, doneDate: null }],
  ['re-done after reopen', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80), e('2026-12-18', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-18' }],
  ['asOf sees the past', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], false, '2026-12-16', { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['asOf before any entry falls back', [e('2026-12-15', 'doing', 20)], true, '2026-12-14', { status: 'planned', progress: 0, doneDate: null }],
])('%s', (_n, entries, planned, asOf, want) => expect(stateAt(entries as EntryLite[], planned, asOf)).toEqual(want));

test('reopenProgress uses the last doing before the date', () => {
  expect(reopenProgress([e('2026-12-14', 'doing', 60), e('2026-12-15', 'done', 100)], '2026-12-15')).toBe(60);
  expect(reopenProgress([e('2026-12-15', 'done', 100)], '2026-12-15')).toBe(0);
  expect(reopenProgress([e('2026-12-14', 'doing', 40), e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], '2026-12-15')).toBe(40); // 뒤 날짜 제외
});
```

- [ ] **Step 2: 실패 확인** — Run: `npm -w server test -- work-state` / Expected: FAIL (모듈 없음)
- [ ] **Step 3: 구현** — 날짜로 정렬(같은 날짜는 없음), `asOf` 이하만 남긴 뒤: 마지막이 `doing`이면 진행 중; `done`이면 뒤에서부터 거슬러 올라가 마지막 `doing` 바로 뒤의 첫 `done` 날짜(없으면 첫 기록 날짜)를 완료일로.
- [ ] **Step 4: 통과 확인** — Run: `npm -w server test -- work-state` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat(work): derive work state from dated entries`

---

### Task 3: 업무 저장소와 라우트(업무·기록·태그·프리셋·AI 연결·오늘·찾기·설정)

**Files:**
- Create: `server/src/work/rows.ts`, `server/src/work/repo.ts`, `server/src/work/routes.ts`
- Modify: `server/src/app.ts`(`registerWorkRoutes(app, deps.db, now)` 추가)
- Test: `server/test/work-routes.test.ts`

**Interfaces:**
- Consumes: Task 1 `KstDaySchema`, `kstToday`; Task 2 `stateAt`, `reopenProgress`, `EntryLite`
- Produces (`rows.ts`, Task 5가 백업 복원에 그대로 쓴다):
  ```ts
  // DB 한 줄(snake_case) 검사. 실제 날짜, 길이, hours 0~24·소수 한 자리, progress 정수·상태별 범위, url http(s), due ≥ start
  export const WorkRowSchemas: {
    work_presets: z.ZodType; work_items: z.ZodType; work_item_tags: z.ZodType;
    work_entries: z.ZodType; work_item_tasks: z.ZodType;
  };
  export const HOURS = z.number().min(0).max(24).refine((h) => Math.abs(h * 10 - Math.round(h * 10)) < 1e-9);
  ```
  API 입력 스키마(camelCase)는 같은 상수(`HOURS`, 길이, `KstDaySchema`)로 만든다.
- Produces (repo):
  ```ts
  export type WorkItem = { id: number; workType: string; summary: string; service: string; category: string; workClass: string;
    startDate: string | null; dueDate: string | null; planned: boolean; url: string | null; note: string; projectId: number | null;
    tags: string[]; createdAt: string; updatedAt: string };
  export type WorkEntry = { id: number; workItemId: number; date: string; hours: number; detail: string; status: EntryStatus; progress: number };
  export function getWorkItem(db: Database, id: number): WorkItem | null;
  export function entriesOf(db: Database, itemId: number): WorkEntry[];           // 날짜 오름차순
  export function existedOn(item: Pick<WorkItem,'startDate'|'createdAt'>, entries: EntryLite[], date: string): boolean; // 설계 5.4 마지막 항목
  export function writeEntry(db: Database, itemId: number, date: string, input: { hours?: number; detail?: string; status: EntryStatus; progress?: number }, now: Date): WorkEntry;
  export function deleteEntry(db: Database, itemId: number, date: string, now: Date): void;
  export function refreshActivity(db: Database, itemId?: number): void;           // activity_date 다시 계산, id 없으면 전부
  ```
- Produces (HTTP, 모두 로그인 필요, 응답 필드는 camelCase):
  - `GET /api/today?date=&pendingCursor=` → `{ date, targetHours, totalHours, overDay: boolean, entries: TodayEntry[], pending: PendingItem[], pendingNext: string | null }` (`overDay` = `totalHours > 24`)
    - `TodayEntry = { entry: WorkEntry; item: WorkItem }`, 기록 만든 순서
    - `PendingItem = { item: WorkItem; state: WorkState; late: boolean }`, 목표일 이른 순(없으면 뒤) → `id`, 100건씩, 커서는 마지막 줄의 `"<due 또는 9999-12-31>|<id>"`
  - `GET /api/work-items?q=&tag=&status=&from=&to=&cursor=` → `{ items: { item: WorkItem; state: WorkState }[]; next: string | null }`, `activity_date DESC, id DESC`, 50건, 커서 `"<activity_date>|<id>"`
  - `GET /api/work-items/:id?asOf=` → `{ item, asOf, state, entries: WorkEntry[], tasks: { id, tool, toolName, projectName: string | null, title: string | null, status }[] }` — `state`는 `asOf`(없으면 오늘 KST) 기준, `entries`는 전부(화면이 `asOf` 뒤 기록을 흐리게 표시)
  - `POST /api/work-items` 본문 `{ ...업무 칸, tags?: string[], entry?: { date, hours, detail, status, progress } }` → 201 `{ id }`
  - `PATCH /api/work-items/:id`, `DELETE /api/work-items/:id`(204), `POST /api/work-items/:id/duplicate` → 201 `{ id }`
  - `PUT /api/work-items/:id/entries/:date` 본문 `{ hours?, detail?, status, progress? }` → `WorkEntry`; `DELETE …/entries/:date` → 204
  - `PUT|DELETE /api/work-items/:id/tasks/:taskId` → 204
  - `GET /api/work-presets` → `{ id, kind, label, sort, archived, defaults }[]`; `POST`; `PATCH /api/work-presets/:id`
  - `GET /api/work-defaults?tag=` → `{ service, category, workClass } | null`
  - `GET /api/work-settings` → `{ dailyTargetHours }`; `PATCH /api/work-settings` (1~24)
  - `GET /api/ai-activity?date=&cursor=` → `{ tasks: { id, tool, toolName, projectName, status, title }[]; next }`, 그날 이벤트 있는 작업, 그날 마지막 이벤트 시각 내림차순 50건

- [ ] **Step 1: 실패하는 테스트** (`authedApp`, `now`를 고정한 테스트 앱). 테스트 이름과 단언:

```ts
test('create item with first entry, then today shows it with total', async () => {
  // POST {workType:'팝업 교체', service:'서비스1', category:'운영 관리', workClass:'운영', tags:['고객A'], entry:{date:'2026-12-18', hours:1.5, detail:'- 12월 팝업', status:'doing', progress:50}}
  // GET /api/today?date=2026-12-18 → totalHours 1.5, entries[0].item.tags ['고객A'], targetHours 8
});
test('category and workClass are optional, service is required', async () => { /* 400 without service, 201 with category '' */ });
test('done forces progress 100 and doing rejects 100', async () => { /* PUT status done progress 50 → stored 100; doing 100 → 400 */ });
test('completing keeps existing hours and detail and reopening keeps them too', async () => {
  // entry 12-18 doing 60, hours 2, detail 'a' → PUT done → hours 2, detail 'a', progress 100
  // PUT doing (no progress) → hours 2, detail 'a' (진척도 값은 아래 reopening 테스트에서)
});
test('hours over 24 on one entry is 400; day total over 24 is allowed and flagged', async () => { /* today.totalHours 25, overDay true */ });
test('pending shows only items that existed on the date', async () => {
  // now=2026-12-18: item A created 12-18 without start date; item B start 2026-12-14 → GET today?date=2026-12-14 → pending ids [B]
});
test('pending marks late items and pages by 100', async () => { /* 101 items → pending.length 100, pendingNext !== null, second page 1 */ });
test('search orders by latest entry date and filters by tag, status and text', async () => {});
test('search plans use work_items_activity without a temp sort', () => {
  // 기본 목록, tag 필터, status 필터, tag+status, 커서 둘째 쪽 — 각각 EXPLAIN QUERY PLAN에 'work_items_activity' 있고 'USE TEMP B-TREE' 없음
});
test('presets are auto-added for non-empty values and archived ones stay archived', async () => {});
test('defaults by tag come from the latest saved item with that first tag', async () => {});
test('duplicate copies fields and tags but not dates, entries, note or task links', async () => {});
test('deleting the latest entry falls back to the previous one', async () => {});
test('invalid dates are 400', async () => { /* GET /api/today?date=2026-02-30 → 400; PUT entries/2026-13-01 → 400 */ });
test('reopening uses the last doing of an earlier day, not the overwritten same-day value', async () => {
  // ① 12-17 doing 60, 12-18 done → PUT 12-18 {status:'doing'} → progress 60
  // ② 12-18만: doing 60 → done → PUT {status:'doing'} → progress 0; PUT {status:'doing', progress:30} → 30
});
test('item detail state follows asOf', async () => {
  // 12-15 done, 12-17 doing 80 → GET /api/work-items/1?asOf=2026-12-16 → state.status 'done'; asOf 없음(now 12-18) → 'doing'
});
test('item detail, update and delete', async () => {
  // GET → tags·entries·tasks; PATCH summary → GET 반영, updatedAt 바뀜; DELETE → 204, 기록·태그·연결도 사라지고 tasks 행은 남음
});
test('every work API needs login and mutations check Origin', async () => {
  // 로그인 쿠키 없이 GET /api/today, /api/work-items, /api/work-presets, /api/work-settings, /api/ai-activity → 401
  // 틀린 Origin으로 POST /api/work-items, PUT …/entries/:date → 403
});
test('ai-activity lists tasks with events inside the KST day', async () => {
  // events at 2026-12-17T15:00:00Z (12-18 00:00 KST) and 2026-12-18T14:59:59Z (23:59:59 KST) → included for 2026-12-18
  // event at 2026-12-18T15:00:00Z → not included for 12-18, included for 12-19
  // KST 00:01, 08:59, 23:30, 23:59 of 12-18 → all included; now at KST 00:00 of 12-19 → today = 2026-12-19
});
test('linking ai tasks does not change hours or counts', async () => {});
test('tags longer than 50 chars or more than 10 tags are 400; url must be http(s)', async () => {});
```

- [ ] **Step 2: 실패 확인** — Run: `npm -w server test -- work-routes` / Expected: FAIL (404)

- [ ] **Step 3: `repo.ts` 구현**
  - 기록 쓰기·지우기와 업무 저장은 각각 `db.transaction`으로, 끝에 `refreshActivity`.
  - `activity_date` = 기록 최대 날짜, 없으면 `kstDate(created_at)`.
  - 진척도: `done` → 100. `doing`이고 `progress`가 없으면: 그날 기록이 `doing`이면 그 값; 그날 기록이 `done`이거나, 그날 기록이 없고 `stateAt(…, date)`가 완료면 `reopenProgress(entries, date)`; 그 밖에는 `stateAt(…, date).progress`.
  - 프리셋 자동 추가: `trim()` 후 비어 있지 않은 값만, `insert … on conflict(kind,label) do nothing`.
  - 태그: 입력 순서대로 `position`, 공백 정리, 중복 제거.
  - 업무 저장 시 `KstDaySchema`·`HttpUrlSchema`(`links.ts`)·`due_date ≥ start_date` 검사.

- [ ] **Step 4: `routes.ts` 구현** — zod 스키마는 `rows.ts` 상수로. 조회 전략(오늘·찾기 공통):
  - 기준일 상태는 SQL 상관 서브쿼리로 거른다: `(select status from work_entries e where e.work_item_id = i.id and e.date <= :d order by e.date desc limit 1)` — `UNIQUE(work_item_id, date)` 인덱스를 탄다. 기록이 없으면 `planned`로 예정/진행 중.
  - "있던 업무": `exists(select 1 from work_entries where work_item_id = i.id and date <= :d) or i.start_date <= :d or (i.start_date is null and date(i.created_at, '+9 hours') <= :d)`.
  - 태그 필터는 조인이 아니라 `exists(select 1 from work_item_tags t where t.work_item_id = i.id and t.tag = :tag)`(조인은 임시 정렬이 생긴다).
  - 페이지(100건/50건)를 고른 뒤 그 업무들의 `tags`·기록만 `work_item_id in (…)`로 읽어 `stateAt`으로 상태·완료일을 채운다. `detail`이 필요 없는 목록에서는 `detail`을 읽지 않는다.

- [ ] **Step 5: 통과 확인** — Run: `npm -w server test` / Expected: 기존 + 새 테스트 모두 PASS
- [ ] **Step 6: 커밋** — `feat(work): work items, dated entries, today and search API`

---

### Task 4: 보고서 줄 만들기와 보고서 API(설계 7.1, 7.2, 7.4, 5.7)

**Files:**
- Create: `server/src/work/report.ts`
- Modify: `server/src/work/routes.ts`
- Test: `server/test/work-report.test.ts`

**Interfaces:**
- Consumes: Task 2 `stateAt`; Task 3 `getWorkItem`, `entriesOf`, 표
- Produces:
  ```ts
  export const REPORT_LIMITS = { rows: 200, detail: 20_000, text: 500, memo: 5_000, bodyBytes: 1024 * 1024 } as const;
  export type ReportRow = { service: string; category: string; workClass: string; workType: string; detail: string;
    startDate: string | null; dueDate: string | null; progress: number | null; doneDate: string | null; hours: number | null;
    note: string; source: { workItemIds: number[]; entryIds: number[] } };
  export type ReportOptions = Record<string, never> | { detail: 'full' | 'brief'; weekend: boolean };
  export const ReportRowSchema: z.ZodType<ReportRow>;          // kind별 hours 상한은 아래 함수로
  export function reportRowsSchema(kind: 'daily' | 'weekly'): z.ZodType<ReportRow[]>; // ≤200줄, hours ≤24 또는 ≤168
  export function optionsSchema(kind: 'daily' | 'weekly'): z.ZodType<ReportOptions>;   // 일일 {} strict, 주간 strict
  export function headLine(done: boolean, tags: string[], workType: string, summary: string): string;
  export function reportEnd(kind: 'daily' | 'weekly', start: string, options: ReportOptions): string;
  export function dailyRows(db: Database, date: string): ReportRow[];
  export function weeklyRows(db: Database, monday: string, opts: { detail: 'full' | 'brief'; weekend: boolean }): { rows: ReportRow[]; weekendExcluded: { count: number; hours: number } | null };
  ```
- Produces (HTTP):
  - `GET /api/reports/:kind?start=&detail=&weekend=&draft=1` → `{ kind, start, end, saved: boolean, savedAt: string | null, options, rows: ReportRow[], memo: string, weekendExcluded }`
  - `PUT /api/reports/:kind?start=` 본문 `{ options, rows, memo }`, `bodyLimit` 1MiB → `{ savedAt }`
  - 주간 `start`가 월요일이 아니면 400. 정렬 공통 규칙(설계 7절 머리)의 프리셋 순서: `work_presets.sort` → 없으면 가나다(`localeCompare('ko')`).

- [ ] **Step 1: 실패하는 테스트**

```ts
test('headLine omits empty tags and summary', () => {
  expect(headLine(false, [], '팝업 교체', '')).toBe('[진행 중] 팝업 교체');
  expect(headLine(true, ['고객A', '고객B'], '팝업 교체', '12월 팝업')).toBe('[작업 완료] 고객A, 고객B - 팝업 교체 : 12월 팝업');
});
test('daily row per entry with entry status, done date and detail under the head line', () => {
  // item start 12-14 due 12-18, entry 12-18 done hours 1.5 detail '- PC\n- 모바일', note '비고1'
  // → cells: service..., detail '[작업 완료] 고객A - 팝업 교체 : 12월 팝업\n- PC\n- 모바일', progress 100, doneDate '2026-12-18', hours 1.5, note '비고1'
});
test('past daily draft keeps that day status after the item is reopened later', () => {
  // 12-15 done, 12-17 doing → dailyRows(12-15)[0].detail starts '[작업 완료]', doneDate '2026-12-15'
});
test('weekly groups by service, category and work class with min/max/sum rules', () => {
  // two items in one group: start 12-14/null, due null/12-19, hours 8×5 days → hours 40, startDate '2026-12-14', dueDate '2026-12-19'
  // workType joined ' / ' without duplicates in first-seen order; progress = min; doneDate only when all done by Friday
});
test('weekly full mode appends the week details by date; brief keeps head lines only', () => {});
test('weekly weekend off excludes Sat/Sun and reports them; weekend on includes them with Sunday as the base day', () => {
  // Fri done, Sat reopened → weekend off: '[작업 완료]', weekendExcluded {count 1, hours 2}; on: '[진행 중]', hours include Sat
});
test('weekly accepts 40 and 48 hours and rejects 169', () => {
  // reportRowsSchema('weekly') parses hours 48; rejects 169; reportRowsSchema('daily') rejects 25
});
test('weekly notes join non-empty notes once per value', () => {});
test('groups order by preset sort then Korean name; rows inside by first entry date then id', () => {});
test('saved report is returned as is after items change or are deleted; draft=1 rebuilds', async () => {});
test('saving over limits is 400 and nothing is cut', async () => {
  // 201 rows → 400; detail 20001 chars → 400; body > 1MiB → 413
});
test('weekly start that is not Monday is 400; options must match the kind', async () => {});
test('items created after the date do not appear in that day or week report', () => {
  // now 12-18 등록, 기록 없음, 착수일 없음 → dailyRows(12-14) 길이 0
});
test('an item created on Friday with a backfilled Monday entry appears in the Monday report', () => {
  // created_at 금요일, entry 월요일 → dailyRows(월요일) 1줄, weeklyRows(그 주) 1줄
});
test('done date and state use all entries up to the base day; hours and details use the week only', () => {
  // 지난주 금 done, 이번 주 월 done 추가 → weekly doneDate = 지난주 금; hours는 이번 주 기록만
});
test('two tags and two linked AI tasks do not double the hours', () => {
  // 태그 2, work_item_tasks 2, 기록 3h → daily hours 3, weekly hours 3
});
test('saved weekly with weekend off reports weekend entries from the current data', async () => {
  // 저장(weekend false) 뒤 토요일 기록 2h 추가 → GET saved: rows 그대로, weekendExcluded {count 1, hours 2}
});
test('a corrupted saved report is 400 and is not overwritten', async () => {
  // rows_json을 'x'로 직접 바꿈 → GET 400 '저장된 보고서를 읽을 수 없습니다'; DB의 rows_json은 여전히 'x'; GET draft=1 → 200
});
```

- [ ] **Step 2: 실패 확인** — Run: `npm -w server test -- work-report` / Expected: FAIL
- [ ] **Step 3: `report.ts` 구현** — 주간 진척도·완료일은 업무마다 `stateAt(entries, planned, E)`. 시간 합은 `work_entries`만 읽어 업무별로 더한 뒤 묶음 합(태그·연결 조인 금지), `Math.round(x * 10) / 10`. 상세히: 업무마다 줄 머리 + 그 주 기록 `detail`을 날짜순으로, 빈 값 건너뛰고 바로 앞과 같은 줄은 한 번.
- [ ] **Step 4: 라우트 추가**
  - 저장본이 있고 `draft`가 없으면 저장된 `rows`·`options`를 그대로 돌려준다. 이때 질의의 `detail`·`weekend`는 무시하고 응답 `options`가 저장 당시 값이다. 화면에서 옵션을 바꾸면 `draft=1`로 새 초안을 받는다.
  - 저장본 `weekendExcluded`: 주간이고 `options.weekend === false`면 **지금 DB 기준**으로 계산해 돌려준다(안내 문구는 "현재 기록 기준"). 그 밖에는 `null`.
  - 읽을 때도 `JSON.parse` + `reportRowsSchema`·`optionsSchema`로 검사해, 틀리면 400 `저장된 보고서를 읽을 수 없습니다`. 손상된 저장본을 자동으로 덮어쓰지 않는다. 덮어쓰기는 사용자가 저장할 때만.
  - `PUT`의 `period_end`는 서버가 정한다: `reportEnd(kind, start, options)`(`report.ts`에 export, Task 5 복원 검사도 같은 함수를 쓴다) — `daily` → `start`, `weekly` → `addDays(start, options.weekend ? 6 : 4)`. 같은 `(kind, start)`는 덮어쓴다.
- [ ] **Step 5: 통과 확인** — Run: `npm -w server test` / Expected: PASS
- [ ] **Step 6: 커밋** — `feat(work): daily and weekly report rows and snapshots`

---

### Task 5: 백업 version 2(설계 9절)

**Files:**
- Modify: `server/src/backup/exportJson.ts`, `server/src/backup/importJson.ts`, `server/src/backup/routes.ts`, `web/src/pages/Settings.tsx`
- Test: `server/test/backup.test.ts`(추가), `web/test/settingsBackup.test.tsx`(새)

**Interfaces:**
- Consumes: Task 4 `reportRowsSchema`, `optionsSchema`
- Produces:
  - `IMPORT_ORDER`: 기존 목록의 `'tasks'` 바로 뒤에 `'work_presets', 'work_items', 'work_item_tags', 'work_entries', 'work_item_tasks', 'reports'`
  - `export const WORK_TABLES: readonly TableName[]` (위 6개)
  - `BackupFile = { version: 2; … }`
  - `/api/backup/status`에 `lastExportBytes: number | null` 추가(설정 `backup.last_export_bytes`, `INTERNAL_SETTINGS`에 추가)

- [ ] **Step 1: 실패하는 테스트** (`backup.test.ts`)

```ts
test('version 2 round trip keeps work tables', async () => { /* filledDb + work rows → export → import → same counts and rows; file.version 2 */ });
test('version 1 backup restores and empties work tables', async () => { /* export, set version 1, delete 6 keys → import ok, work counts 0 */ });
test('version 1 backup with any work table key is rejected', async () => { /* version 1 + data.work_items [] → 400 */ });
test('version 2 backup missing a work table is rejected', async () => {});
test('work_items.url must be http(s) on import', async () => { /* 'javascript:alert(1)' → 400 */ });
test.each([
  ['work_entries.date 2026-02-30'], ['work_entries.hours 1.234'], ['work_entries.progress 1.5'], ['work_entries done progress 90'],
  ['work_items due_date before start_date'], ['work_items.start_date 2026-13-01'], ['reports weekly period_start on Tuesday'],
  ['reports memo 5001 chars'], ['work_item_tags 11 tags on one item'],
  ['reports weekly weekend true but period_end Friday'], ['reports weekly weekend false but period_end Sunday'],
])('bad work data in a backup is 400 and the DB stays as it was: %s', async () => {
  // 백업 JSON 해당 값만 바꿔 import → 400; 기존 행 수·내용 그대로
});
test('activity_date is recomputed on import', async () => {
  // 백업의 work_items.activity_date를 '2000-01-01'로 바꿔 import → 마지막 기록일로 다시 계산됨
});
test('a fixed version 1 file from stage 2 restores', async () => {
  // server/test/fixtures/backup-v1.json(2단계 형식, 13개 표, 가짜 값) → 200, restoredVersion 1, 업무 표 6개 0건
});
test('reports rows_json and options_json are validated on import', async () => {
  // rows_json 'not json' → 400; daily options '{"detail":"full"}' → 400; weekly hours 169 → 400
});
test('export records its byte size for the status endpoint', async () => {
  // GET /api/backup/export → GET /api/backup/status → lastExportBytes === Buffer.byteLength(body)
});
```
`web/test/settingsBackup.test.tsx`:
```ts
test('a last export bigger than the import limit shows the SQLite restore notice', async () => {
  // status { last: null, files: [], importLimitBytes: 8388608, lastExportBytes: 9000000 } → text '웹에서 다시 불러올 수 없습니다'
});
```

그리고 `web/test/settingsBackup.test.tsx`에:
```ts
test('importing a version 1 file asks first and cancel sends nothing', async () => {
  // 파일 {version:1,…} 선택 → confirm 문구 '예전 백업' 포함; confirm false → post 호출 0번
});
test('status is reloaded after a backup download so the size notice updates', async () => {
  // '백업 받기' 클릭 → 잠시 뒤(가짜 타이머) GET /api/backup/status 다시 호출; window focus 때도 다시 호출
});
```
기존 `server/test/backup.test.ts`의 `expect(file.version).toBe(1)`은 `2`로 바꾼다.

- [ ] **Step 2: 실패 확인** — Run: `npm -w server test -- backup && npm -w web test -- settingsBackup` / Expected: FAIL
- [ ] **Step 3: 구현**
  - 복원 순서(모두 `BackupSchema` 전에, 받은 원래 키로):
    1. 최상위 값이 배열·null이 아닌 객체인지.
    2. `version`이 숫자 `1` 또는 `2`인지. 원래 값을 `restoredVersion`에 둔다.
    3. `data`가 배열·null이 아닌 객체인지.
    4. `version === 1`: 기존 13개 표 키 필수, `WORK_TABLES` 키가 하나라도 있으면 거부, 그 뒤 새 표 6개를 빈 배열로 채우고 내부 검사용 `version`을 2로 바꾼다. `version === 2`: 19개 표 키 모두 필수.
    5. 정규화된 구조를 `BackupSchema`(version 2) + 공통 검사(`checkRow` + 아래)로 본다 → 기존처럼 지우고 넣기 → 같은 트랜잭션 안에서 `refreshActivity(db)`(전부) → `foreign_key_check`. 어느 단계든 실패하면 되돌려 기존 DB를 그대로 둔다(SQL CHECK 실패도 기존 `applyRows`처럼 400).
    6. 응답에 `restoredVersion`.
  - 공통 검사: 업무 표 5개는 `WorkRowSchemas`(Task 3)로, 업무당 태그 10개 이하. `URL_COLUMNS.work_items = [{ col: 'url', nullable: true }]`.
  - `reports`: 메모 5,000자, `JSON.parse` 후 `reportRowsSchema(kind)`·`optionsSchema(kind)`, 그리고 `period_end === reportEnd(kind, period_start, options)`(틀리면 400 `보고서 기간과 옵션이 일치하지 않습니다`). 주간 시작 월요일은 `KstDaySchema` + `weekdayOf === 1`.
  - 내보내기: `JSON.stringify` 결과를 직접 보내고(`content-type: application/json`), 바이트 수를 `backup.last_export_bytes`에 저장.
  - Settings 백업 칸: `lastExportBytes > importLimitBytes`이면 "마지막 백업 파일(X MB)은 웹에서 다시 불러올 수 없습니다. 서버 DB 백업으로 복구하세요" 표시. 다운로드 링크는 그대로 두고, 누른 뒤 2초 후와 창이 다시 포커스될 때 상태를 다시 읽는다.
  - 예전 백업 확인(설계 9절): 화면이 불러오기 **전** 파일을 읽어 `version === 1`이면 "예전 백업이라 업무 기록·보고서가 모두 비워집니다" 확인 창을 띄우고, 취소하면 요청을 보내지 않는다.
  - 테스트용 `server/test/fixtures/backup-v1.json`은 지금(2단계) 코드로 `memDb` + 가짜 값에서 내보낸 파일을 그대로 저장한다(Step 1 전에 만든다).
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat(backup): version 2 with work tables and old backup support`

---

### Task 6: 시트 형식 변환(웹, 설계 7.3·7.5)

**Files:**
- Create: `web/src/work/sheet.ts`, `web/src/work/types.ts`
- Test: `web/test/sheet.test.ts`

**Interfaces:**
- Consumes: Task 4의 `ReportRow` 모양(`web/src/work/types.ts`에 같은 타입을 둔다)
- Produces:
  ```ts
  export function fmtDate(iso: string | null): string;        // '2026-12-07' → '12/7'
  export function fmtProgress(p: number | null): string;      // 100 → '100%'
  export function fmtHours(h: number | null): string;         // 1.5 → '1.5', 2 → '2'
  export function guardFormula(s: string): string;            // 설계 7.3 2~4단계
  export function tsvCell(s: string): string;                 // guardFormula + 따옴표
  export function rowsToTsv(rows: ReportRow[]): string;       // 10칸, 머리글 없음, '\n'
  export function notesToTsv(rows: ReportRow[]): string;      // 비고 한 칸, 빈 줄 유지
  export function reportMarkdown(kind: 'daily' | 'weekly', start: string, end: string, rows: ReportRow[], memo: string): string;
  export function jsonBytes(v: unknown): number;              // UTF-8 바이트
  ```

- [ ] **Step 1: 실패하는 테스트**

```ts
test.each([
  ['=1+1', "'=1+1"], ['@x', "'@x"], ['-3', "'-3"], ['+A1', "'+A1"], ['- 1+1', "'- 1+1"], ['+ 100', "'+ 100"],
  ['- SUM(A1)', "'- SUM(A1)"], ['  =1+1', "'  =1+1"], ['\t=1', "'=1"],
  ['- 항목', '- 항목'], ['+ 항목', '+ 항목'], ['[작업 완료] 고객A - 팝업', '[작업 완료] 고객A - 팝업'], ['', ''],
])('guardFormula(%j)', (input, want) => expect(guardFormula(input)).toBe(want));

test('tsvCell quotes tabs, newlines and quotes and normalizes CRLF', () => {
  expect(tsvCell('a\r\nb')).toBe('"a\nb"');
  expect(tsvCell('say "hi"')).toBe('"say ""hi"""');
  expect(tsvCell('a\tb')).toBe('"a\tb"');
});
test('rowsToTsv writes 10 cells per row with formats and empty cells', () => {
  // row with startDate null, progress null, hours null → 'svc\t\t\t팝업 교체\t…\t\t12/7\t\t\t' (10 cells, 9 tabs)
});
test('notesToTsv keeps empty first, middle and last notes in place', () => {
  // notes ['', 'b', ''] → '\nb\n'
});
test('fmtDate drops leading zeros and handles year end', () => {
  expect(fmtDate('2026-12-07')).toBe('12/7');
  expect(fmtDate('2027-01-02')).toBe('1/2');
});
test('reportMarkdown groups by service, category and class and omits empty parts', () => {});
test('jsonBytes counts UTF-8', () => expect(jsonBytes('가')).toBe(5)); // "가" = 3바이트 + 따옴표 2
```

- [ ] **Step 2: 실패 확인** — Run: `npm -w web test -- sheet` / Expected: FAIL
- [ ] **Step 3: 구현** — 순서는 설계 7.3 그대로(표시 형식 → 줄바꿈 정리 → 맨 앞 탭·제어문자 제거 → 수식 방지 → 따옴표). 수식 방지 판정 정규식: `/^\s*(?:[=@]|[+-](?:\S|\s+[0-9.(A-Za-z]))/`.
- [ ] **Step 4: 통과 확인** — Run: `npm -w web test -- sheet` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat(web): sheet TSV and markdown formatting`

---

### Task 7: "오늘"·업무 등록·업무 상세 화면

**Files:**
- Create: `web/src/pages/Today.tsx`, `web/src/pages/WorkForm.tsx`, `web/src/pages/WorkDetail.tsx`
- Modify: `web/src/App.tsx`(MENU에 `{ href: '/today', label: '오늘', icon: '◷' }`, `{ href: '/reports', label: '보고서', icon: '▤' }`를 `오피스` 다음에; 경로 `/today`, `/reports`, `/work/:id`; `active('/today')`는 `/work`로 시작해도 참; 54줄 `history.replaceState`를 `replaceUrl`로), `web/src/pages/Office.tsx`(94줄 `history.replaceState`를 `replaceUrl`로), `web/src/router.ts`, `web/src/api.ts`(`put`), `web/src/theme.css`(필요한 클래스만, 390px 폭에서 메뉴 5개가 한 줄 또는 깔끔한 두 줄)
- Test: `web/test/router.test.ts`(새)
- Test: `web/test/today.test.tsx`, `web/test/workForm.test.tsx`

**Interfaces:**
- Consumes: Task 3 HTTP; Task 4 `GET /api/reports/daily`(일일 시트용 복사); Task 6 `rowsToTsv`, `notesToTsv`; `CopyButton`; `useLive`(기존 `board` 알림을 그대로 쓴다 — 변경 요청마다 이미 발생)
- Produces:
  - `export function Today(): JSX.Element`, `export function WorkForm(props: { date: string; initial?: WorkItem; onSaved(id: number, again: boolean): void; onCancel(): void }): JSX.Element`, `export function WorkDetail(props: { id: number; asOf: string }): JSX.Element`(경로 `/work/:id?asOf=`), `export const put: <T>(url: string, body: unknown) => Promise<T>`
  - `export function aiLine(t: { toolName: string; title: string | null; projectName: string | null }): string` — `AI: <toolName> - <title ?? projectName>`, 둘 다 없으면 `AI: <toolName>`
  - `router.ts`:
    - `usePath(): string`는 그대로(경로만), 새 `useLocation(): { path: string; search: URLSearchParams }`는 경로와 검색 문자열이 바뀔 때 모두 다시 그린다.
    - `navigate(to: string, opts?: { force?: boolean; replace?: boolean }): boolean` — 이동 막기(Task 8 `setLeaveGuard`)가 거부하면 `false`, 이동했으면 `true`. `onInternalClick`은 `true`일 때만 `scrollTo(0, 0)`.
    - `replaceUrl(to: string): void` — 지금 기록의 순번을 유지한 채 주소만 바꾼다(가드 없음, 구독자에게 알림 없음 — 기존 `replaceState(null, …)`와 같은 동작).
    - `setLeaveGuard(fn: (() => boolean) | null): void`

- [ ] **Step 1: 실패하는 테스트** (기존 `settingsDevices.test.tsx`처럼 `vi.mock('../src/api')`)

```ts
test('today shows total against target, entries, pending with late marks and AI tasks', async () => {
  // /api/today → totalHours 6.5, targetHours 8, one pending late → text '6.5 / 8', '지연'
});
test('the day total over target is highlighted and over 24 shows a check notice', async () => {});
test('add record on a pending item calls PUT entries with status doing', async () => {});
test('daily sheet copy writes rowsToTsv of the day report rows', async () => {
  // GET /api/reports/daily?start=… → rows; click '일일 시트용 복사' → clipboard text === rowsToTsv(rows)
});
test('prev and next buttons change the date in the URL and reload that day', async () => {
  // '▶' 클릭 → location.search 'date=2026-12-19', GET /api/today?date=2026-12-19 호출; history.back() → 다시 12-18 요청
});
test('a live refresh keeps an open form and a typed entry', async () => {
  // 등록 폼에 작업 종류 입력 중 → board 알림으로 /api/today 다시 받음 → 입력값 그대로, 폼 열린 채
});
test('the AI line falls back to the tool name', () => {
  expect(aiLine({ toolName: 'Codex', title: null, projectName: null })).toBe('AI: Codex');
  expect(aiLine({ toolName: 'Codex', title: null, projectName: '서비스1 사이트' })).toBe('AI: Codex - 서비스1 사이트');
});
test('work form fills defaults from work type preset, then first tag, but never overwrites a field the user changed', async () => {});
test('done status fixes progress at 100 and disables the input', async () => {});
test('save and next keeps service, category, class and tags', async () => {});
test('AI 기록에 보태기 appends one aiLine to that day entry', async () => {
  // 기존 detail '- PC' → PUT detail '- PC\nAI: Codex - 서비스1 사이트'
});
test('the today menu stays active on a work detail page', async () => { /* path '/work/3' → '오늘' 링크 class 'active' */ });
```

`web/test/router.test.ts`:
```ts
test('useLocation updates when only the search string changes', () => {});  // navigate('/today?date=2026-12-19') → search.get('date') '2026-12-19'
test('navigate returns false and keeps the URL when the guard refuses', () => {}); // setLeaveGuard(() => false) → false, location 그대로
test('force skips the guard', () => {});                                       // navigate(x, { force: true }) → true
test('a blocked internal click does not scroll', () => {});                     // scrollTo 호출 0번
test('back refused keeps the forward history', () => {});      // 기록 A→B→C, C에서 뒤로(B), B에서 가드 거부로 뒤로 → 다시 B, 이어서 앞으로 가면 C
test('forward refused keeps the back history', () => {});      // A→B, 뒤로(A), A에서 가드 거부로 앞으로 → 다시 A, 이어서 뒤로 갈 기록 그대로
test('a refused move asks once and does not notify subscribers', () => {}); // 거부 → confirm 1번, 되돌리는 popstate에는 confirm 없음, usePath 구독자 호출 0번
test('replaceUrl keeps the entry index', () => {});            // replaceUrl 뒤 뒤로 가기 거부도 같은 자리로 돌아옴
```
(위 `{}`는 주석의 단언으로 채운다.)

- [ ] **Step 2: 실패 확인** — Run: `npm -w web test -- today workForm router` / Expected: FAIL
- [ ] **Step 3: 구현** — 화면 구성은 설계 6.2~6.5. 날짜는 `?date=`(없으면 오늘 KST), [◀][▶][오늘]. 업무 찾기는 "오늘" 화면 위쪽 펼침 영역(설계 6.5). 기존 테마 클래스(`btn`, `pad`, `row`)를 쓴다.
  - 실시간 갱신은 목록 데이터만 바꾼다. 열린 폼·입력 중인 기록은 각자의 컴포넌트 상태에 두고, 목록을 다시 받아도 `key`가 바뀌지 않게 한다(업무 id·날짜를 key로).
  - `router.ts` 구조(이동 막기는 Task 8에서 쓰지만 여기서 만든다):
    - `popstate` 리스너는 모듈에 **하나만** 둔다. `usePath`·`useLocation`은 각자 `popstate`를 듣지 않고 라우터의 구독자 `Set`에 등록한다. 그래서 가드가 먼저 판단하고, 거부하면 구독자에게 알리지 않아 화면(편집 중인 보고서)이 내려가지 않는다.
    - 모든 기록에 순번을 둔다: `history.state = { idx }`. `navigate`는 `idx + 1`로 `pushState`(replace면 같은 `idx`), 처음 열 때 `state`가 없으면 `replaceState({ idx: 0 })`.
    - `popstate`에서 `delta = 이전 idx - 새 idx`. 가드가 거부하면 `history.go(delta)`로 원래 기록에 돌아가고(앞·뒤 기록 모두 보존), 이 되돌림으로 생기는 `popstate` 한 번은 가드·구독자 없이 넘긴다. `state`가 없는 기록(밖에서 들어옴)은 가드 없이 통과.
  - 업무 상세 링크는 보고 있는 날짜를 붙인다: `/work/3?asOf=2026-12-14`.
- [ ] **Step 4: 통과 확인** — Run: `npm -w web test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat(web): today, work form and work detail pages`

---

### Task 8: 보고서 화면(설계 6.6)

**Files:**
- Create: `web/src/pages/Reports.tsx`
- Modify: `web/src/App.tsx`
- Test: `web/test/reports.test.tsx`

**Interfaces:**
- Consumes: Task 4 HTTP; Task 6 전부
- Produces:
  - `export function Reports(): JSX.Element`
  - Task 7의 `router.ts` `setLeaveGuard(fn: (() => boolean) | null): void`를 쓴다 — `fn`이 `confirm`을 띄우고 결과를 돌려준다. 화면 안에서 이미 확인한 뒤의 이동(기간 바꾸기 등)은 `navigate(to, { force: true })`로 두 번 묻지 않는다. 화면을 떠날 때 `null`로 푼다.

- [ ] **Step 1: 실패하는 테스트**

```ts
test('opens the saved report when there is one and shows its saved time', async () => {});
test('editing a cell marks unsaved; regenerate asks first and only replaces the screen', async () => {
  // confirm false → rows unchanged, no PUT; confirm true → GET …&draft=1, still no PUT
});
test('changing weekly options on a saved report loads a draft and becomes unsaved', async () => {});
test('leaving to another menu with unsaved edits asks for confirmation', async () => {
  // 셀 고침 → '오늘' 메뉴 클릭, confirm false → path '/reports' 그대로, 고친 값 그대로, scrollTo 0번
});
test('browser back with unsaved edits asks once and cancel keeps the screen', async () => {
  // 셀 고침 → history.back(), confirm false → location 그대로, 고친 값 그대로; confirm 호출 1번
});
test('changing the period after confirming asks only once', async () => {
  // 셀 고침 → 다음 주 버튼, confirm true → confirm 호출 1번, GET 새 기간
});
test('a corrupted saved report shows the error and offers a draft without saving', async () => {
  // GET → 400 '저장된 보고서를 읽을 수 없습니다' → 문구 표시, '다시 만들기' → GET draft=1, PUT 0번
});
test('weekend notice shows excluded count and hours', async () => {});
test('over-limit cells are marked, save is disabled, copy still copies all rows', async () => {
  // detail 20001 chars → save button disabled; '시트용 복사' clipboard has every row
});
test('date, progress and hours cells are edited with date and number inputs', async () => {});
test('note copy follows the current row order after moving rows', async () => {});
test('paste hint names column D for daily and C for weekly', async () => {});
```

- [ ] **Step 2: 실패 확인** — Run: `npm -w web test -- reports` / Expected: FAIL
- [ ] **Step 3: 구현** — 고친 내용 상태는 화면 상태(`dirty`). `beforeunload`와 `setLeaveGuard` 둘 다. 크기 표시는 `jsonBytes({ options, rows, memo })`. [AI 작업 불러오기]는 일일만, 고른 줄의 `detail` 끝에 한 줄(Task 7과 같은 문구 함수 재사용).
- [ ] **Step 4: 통과 확인** — Run: `npm -w web test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat(web): reports page with snapshots, copy and edit protection`

---

### Task 9: 성능·메모리 확인과 문서

**Files:**
- Create: `server/test/work-perf.test.ts`, `scripts/work-memory-check.sh`, `docs/stage3-field-check.md`
- Modify: `docs/superpowers/plans/2026-12-16-roadmap.md`(3단계 = 이 기능, 이후 번호 밀림), `docs/stage1-implementation-notes.md`(3단계 절)

**Interfaces:**
- Consumes: Task 3·4 HTTP

- [ ] **Step 1: 성능 테스트** `work-perf.test.ts` — 업무 5,000건, 기록 30,000줄(측정 날짜·주에 기록이 몰리게: 그날 10줄, 그 주 50줄 이상), 태그 10,000개를 트랜잭션으로 넣고, 한 번 데운 뒤 각 요청을 5번 재서 **최댓값**이 200ms 미만. 중간값과 최댓값을 함께 출력한다. 응답은 200이고 건수가 기대와 같아야 한다(빈 결과로 빨라지는 것 방지).

```ts
test.each([
  ['GET /api/today?date=<측정일>'],                       // entries ≥ 10, pending 100
  ['GET /api/reports/daily?start=<측정일>&draft=1'],        // rows ≥ 10
  ['GET /api/reports/weekly?start=<월>&detail=full&weekend=false&draft=1'],
  ['GET /api/work-items'],                                 // 50건, next 있음
  ['GET /api/work-items?cursor=<첫 쪽 next>'],
  ['GET /api/work-items?status=doing&tag=고객A'],
  ['GET /api/work-items?status=done&tag=<가장 오래된 업무에만 붙은 태그>'], // 맞는 업무가 끝에 몰림 → 후보 전체 검사
  ['GET /api/work-items?tag=<없는 태그>'],                                // 0건
  ['PUT /api/reports/weekly?start=<월> (200줄)'],
])('%s stays under 200ms at the largest of 5 runs', async () => {});
```
실패 메시지에는 5개 측정값과 해당 SQL의 `EXPLAIN QUERY PLAN`을 넣는다. 공유 CI에서만 실패하면 같은 조건의 전용 환경(서버와 같은 256MiB 컨테이너, Step 3)에서 다시 재고 그 결과로 판단한다.

- [ ] **Step 2: 실행** — Run: `npm -w server test -- work-perf` / Expected: PASS(넘으면 인덱스·쿼리를 고치고 Ruling을 남긴다)
- [ ] **Step 3: `scripts/work-memory-check.sh`** — `import-memory-check.sh`와 같은 조건(256MiB, 스왑 없음, 힙 160MB, UID 10001, read-only)의 컨테이너에 같은 데이터를 넣고 Step 1의 요청을 100번 반복, 서버 프로세스 최대 RSS ≤ 224MiB면 성공. 로컬 Docker가 없으면 실행은 사용자 확인 항목으로 넘긴다(문서에 명령 적기).
- [ ] **Step 4: `docs/stage3-field-check.md`** — 사용자가 할 확인(설계 10.3 첫 묶음): 실제 시트와 같은 칸 구성의 빈 시트(오른쪽 수식 칸 포함) 만들기 → 일일 D열·주간 C열 붙여넣기(10칸에 정확히) → 확인 값 목록(`- 항목`, `+ 항목`, 여러 줄, `=1+1`, `-3`, `- 1+1`, `+ 100`, `@x`, 앞 공백 `=1+1`, 따옴표·탭, 그리고 `- PC 수정`, `- 12월 팝업`처럼 영문·숫자로 시작하는 불릿 — 이 둘은 규칙상 `'`가 붙으므로 셀에 `'`가 보이는지 확인) → 비고 붙여넣기(처음·중간·마지막 빈 비고) → 결과 표. 실제 시트 이름·링크는 적지 않는다.
- [ ] **Step 5: 전체 확인** — Run: `npm test && npm run build` / Expected: 모두 PASS, 빌드 성공
- [ ] **Step 6: 커밋** — `test(work): performance check and stage 3 field check guide`

---

## 마치며

- 모든 Task 뒤 `npm test`가 녹색이어야 다음 Task로 간다.
- 끝나면 검수 요청문(`docs/review-request-stage3-impl.md`)을 만들고 Codex·Antigravity 검수를 받는다. main 병합과 배포는 각각 사용자 승인 후. 배포 지시서에는 마이그레이션 006 때문에 DB 백업 확인 단계를 넣는다(2단계 지시서와 같은 방식).
