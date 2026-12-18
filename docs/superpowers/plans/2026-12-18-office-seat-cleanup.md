# 사무실 자리 정리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱을 끈 뒤 사무실 카드가 마지막 상태에 멈춰 남는 문제를 줄인다. 오래된 응답 대기는 자동으로 내리고, 사용자가 상세 패널에서 자리를 비울 수 있게 한다.

**Architecture:**
- 서버
  - 마이그레이션 007에서 `agent_sessions`에 `cleared_at`, `activity_rev` 열을 더한다.
  - 신호 수신(`ingestEvent`)이 변경 번호를 올리고, 활동 신호를 받으면 숨김을 푼다.
  - 새 모듈 `server/src/office/visibility.ts`가 숨길 업무 판정과 대표 업무 규칙(`canClearFrom`)을 한곳에서 정한다. `getOffice`와 새 비우기 요청이 이 모듈을 같이 쓴다.
- 웹
  - 응답 타입을 넓힌다.
  - 상세 패널에 비우기 버튼(`ClearSeat`)을 둔다. 409 뒤 처리를 하고, 업무 없는 자리도 패널이 열리게 한다.
  - 설정 화면에 입력 하나를 더한다.
- PC 보고 프로그램은 바꾸지 않는다.

**Tech Stack:** 기존 그대로다. 새 의존성은 없다.
- 서버: Node 22, TypeScript, Fastify 5, better-sqlite3, zod 4, Vitest(TZ=UTC)
- 웹: React 19, Vite, Testing Library

**Spec:** `docs/superpowers/specs/2026-12-18-office-seat-cleanup-design.md` (최종 확인 반영, e1dd1d4). 절 번호(예: 설계 5.2)는 설계서를 가리킨다.

## Global Constraints

- **공개 저장소:** 코드·테스트·문서·커밋 메시지에 실명, 회사명, 서버 주소를 쓰지 않는다.
- **DB 변경:** 열 추가만 한다(`ALTER TABLE … ADD COLUMN`). 기존 표·인덱스·CHECK는 바꾸지 않는다. `agent_events`에 새 행 종류를 넣지 않는다.
- **사무실 조회(`getOffice`):** DB를 바꾸지 않는 읽기로 둔다. 세션별 최신 업무는 한 번만 구해 재사용한다(설계 7절).
- **업무 상태:** `tasks.status`, `archived`, `agent_sessions.state`는 이 기능 어디서도 바꾸지 않는다.
- **바꾸지 않는 것:** 홈 보드(`getBoard`), 업무 목록, 충돌 알림(`takeNewConflicts`)의 동작.
- **이 계획에서 쓰는 값**

  | 항목 | 값 |
  |---|---|
  | 설정 키 | `waiting_idle_minutes` (기본 30, 5~1440 정수) |
  | 복원 세대 키 | `office.restore_generation` (내부 설정, 기본 빈 문자열) |
  | 활동 신호 | `session_start`, `work_start`, `waiting`, `approval`, `error`, `work_done` |
  | 409 이유 | `restored`, `changed`, `busy` |

- **화면 문구(설계 5.4 그대로)**
  - 확인 창: "사무실에서 이 자리를 숨길까요? 업무 기록과 보드 상태는 그대로입니다. AI가 다시 일하면 자리가 돌아옵니다."
  - 확인 창 덧붙임: "이 AI 세션의 다른 업무 N건도 사무실에서 함께 숨겨집니다."
  - 성공: "자리를 비웠습니다"
  - `changed`: "확인하는 동안 AI 상태가 바뀌었습니다. 다시 확인해 주세요."
  - `busy` 와 `canClear` 거짓: "이 AI는 지금 다른 업무를 하고 있어 비울 수 없습니다."
  - `restored`: "데이터를 복원했습니다. 패널을 닫고 다시 열어 주세요."
  - 다시 찾지 못함: "이 업무는 사무실에서 사라졌습니다."
  - 버튼: "확인함"(화면 상태 `error`·`unconfirmed`·`stale`), 그 밖은 "자리 비우기"
- **새 요청:** 로그인 없이 401, 틀린 Origin 403을 확인한다.
- **테스트:** 빈 테스트 본문은 금지다. 계획서의 `/* … */`는 그 자리에 쓸 단언을 적은 것이다.
- **커밋 꼬리말:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_012FXz7ym4UkRtYUNUuo9HAn
  ```

## Review Focus

1. **PC 시계가 서버보다 앞서거나 뒤처진 신호:** `ingestEvent`는 미래 시각을 지금 시각으로 바꾼다. 오래된 응답 대기 판정이 음수 경과로 깨지지 않아야 한다. Task 3에 "미래 시각 업무는 내려가지 않는다" 시험을 둔다.
2. **수동 업무(세션 없음)를 "나를 기다리는 업무"에서 연 경우:** 버튼이 없어야 한다. `canClear`는 세션이 없으면 거짓이다. Task 3·5에 시험을 둔다.
3. **같은 세션에 업무가 아주 많은 경우(수백 건):** `alsoHides`와 `canClear` 계산이 업무마다 DB를 다시 읽지 않아야 한다. Task 3에서 쿼리 횟수 대신 "세션별 최신 업무 맵을 한 번 만든다"를 구조로 지키고, 기존 `work-perf` 수준을 깨지 않는지 전체 시험으로 본다.
4. **비우기 직후 오는 SSE 갱신과 성공 처리의 경합:** 성공 뒤 패널이 닫히고 다시 열리지 않아야 한다. Task 5에 시험을 둔다.
5. **이전 이미지 DB에서 `activity_rev`가 0인 세션:** 마이그레이션 직후 모든 세션이 0이다. 패널은 0을 그대로 고정하고, 다음 신호 뒤 409 `changed`가 나야 한다. Task 4에 시험을 둔다.

---

### Task 1: 마이그레이션 007과 신호 수신

**Files:**
- Create: `server/src/db/migrations/007_office_seat.sql`
- Modify: `server/src/events/mapping.ts`, `server/src/events/ingest.ts`
- Test: `server/test/db.test.ts`, `server/test/ingest.test.ts`

**Interfaces:**
- Produces:
  - `agent_sessions.cleared_at TEXT` (기본 null)
  - `agent_sessions.activity_rev INTEGER NOT NULL DEFAULT 0`
  - `export const ACTIVITY_KINDS: ReadonlySet<EventKind>` (`mapping.ts`)

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `db.test.ts`에 `migration 007 adds cleared_at and activity_rev to agent_sessions`를 둔다.
    - `pragma table_info(agent_sessions)`에 두 열이 있다.
    - `activity_rev`의 `dflt_value`는 `'0'`, `notnull`은 1이다.
    - 기존 세션 insert(열 이름 명시)가 그대로 동작하고, 그 행의 `activity_rev`는 0, `cleared_at`은 null이다.
  - `ingest.test.ts`에 기존 `setup()`으로 아래 시험을 둔다.
    - `in-order events bump activity_rev, late and duplicate ones do not`
      1. SessionStart → rev 1
      2. 같은 시각 UserPromptSubmit → rev 2
      3. 과거 `at`의 Stop → rev 2 그대로
      4. 같은 `eventId`를 다시 보냄 → rev 2 그대로
      5. SessionEnd → rev 3
    - `activity events clear cleared_at; session_end, canceled, other and late events do not`
      - 각 경우를 `cleared_at`을 미리 `'2026-12-16T00:00:00.000Z'`로 넣고 확인한다.
      - 풀림: SessionStart, UserPromptSubmit, Stop, Notification, StopFailure
      - 그대로: SessionEnd, Interrupt(`canceled`), 표에 없는 `PreToolUse`(`other`), 세션 `last_event_at`보다 이른 `at`의 UserPromptSubmit
    - `server agent work.completed clears cleared_at`
      - `tool: 'hermes'`, `work.started` 다음 `cleared_at`을 넣고 `work.completed`를 보낸다.
      - `cleared_at`은 null이다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server test -- db ingest`
  - Expected: 새 시험이 열 없음(`no such column`) 또는 기대값 불일치로 FAIL.

- [ ] **Step 3: 구현**
  - `007_office_seat.sql`은 `ALTER TABLE` 두 줄만 둔다.
  - `mapping.ts`에 `ACTIVITY_KINDS`를 둔다. 값은 Global Constraints의 활동 신호 6개다. 주석: "비운 자리를 다시 보이게 하는 신호. 새 종류를 더하면 여기 넣을지 정한다."
  - `ingest.ts`, `outOfOrder`가 아닌 처리 경로(4번 `else` 안, `switch` 앞)에 두 줄을 넣는다.
    - `update agent_sessions set activity_rev = activity_rev + 1 where id = ?`
    - `ACTIVITY_KINDS.has(kind)`이면 `update agent_sessions set cleared_at = null where id = ?`
    - 새 세션을 만든 첫 신호도 이 경로를 지나므로 rev가 1이 된다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server test -- db ingest`
  - Expected: PASS

- [ ] **Step 5: 커밋**
  - `git commit -m "feat(server): session activity_rev and cleared_at, set by event ingest"`

### Task 2: 설정 `waiting_idle_minutes`와 백업 처리

**Files:**
- Modify: `server/src/settingsRoutes.ts`, `server/src/backup/exportJson.ts`, `server/src/backup/importJson.ts`
- Create: `server/src/office/visibility.ts` (이 Task에서는 설정·복원 세대 함수만)
- Test: `server/test/settings.test.ts` (새 파일), `server/test/backup.test.ts`

**Interfaces:**
- Produces (`visibility.ts`):
  - `export const WAITING_IDLE_KEY = 'waiting_idle_minutes'`
  - `export function waitingIdleMinutesOf(raw: string): number`
    - `/^\d+$/`이고 5~1440이면 그 수, 아니면 30.
  - `export function waitingIdleMinutes(db: Database): number`
  - `export const RESTORE_GEN_KEY = 'office.restore_generation'`
  - `export function restoreGen(db: Database): string`
    - 값이 없으면 `''`.
  - `export function bumpRestoreGen(db: Database): void`
    - `randomUUID()`로 바꾼다.
- `GET/PATCH /api/settings` 응답에 `waitingIdleMinutes: number`를 더한다.

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `settings.test.ts`, `authedApp`으로:
    - `waitingIdleMinutes defaults to 30 and accepts 5..1440 integers`
      - GET → 30
      - PATCH 10 → 응답 10
      - PATCH 4, 1441, 2.5 → 각각 400이고 값은 10 그대로
    - `corrupt waiting_idle_minutes reads as 30`
      - DB에 `'abc'`, `'4'`, `'2.5'`를 직접 넣으면 GET → 30
    - `PATCH /api/settings without login is 401, foreign Origin is 403`
      - 이미 다른 시험에 있으면 생략하고, 그 시험 이름을 이 Task 보고에 적는다.
  - `backup.test.ts`:
    - `import resets cleared_at to null and activity_rev to 0`
      - 내보낸 파일의 세션 행에 `cleared_at: '2026-12-16T00:00:00.000Z'`, `activity_rev: 9`를 넣어 가져온다.
      - 결과는 null, 0이다.
    - `import rejects waiting_idle_minutes outside 5..1440`
      - `'4'`이면 400, 메시지에 `waiting_idle_minutes`가 들어간다.
    - `restore generation is not exported, ignores the file value, and changes on every import`
      - 내보내기 `settings`에 이 키가 없다.
      - 파일에 `{ key: 'office.restore_generation', value: 'x' }`를 넣어 가져오면 `restoreGen(db)`가 `'x'`도, 가져오기 전 값도 아니다.
      - 두 번 가져오면 값이 서로 다르다.
    - `backup without the new columns still imports`
      - 세션 행에서 `cleared_at`, `activity_rev`를 지운 파일을 가져온다.
      - 성공하고, 두 값은 null, 0이다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server test -- settings backup`
  - Expected: FAIL

- [ ] **Step 3: 구현**
  - `settingsRoutes.ts`
    - `PatchSettings`에 `waitingIdleMinutes: z.number().int().min(5).max(1440).optional()`
    - `read`에 `waitingIdleMinutes: waitingIdleMinutes(db)`
  - `exportJson.ts`: `INTERNAL_SETTINGS`에 `RESTORE_GEN_KEY`를 더한다. 내보내지 않고, 가져올 때도 서버 값을 지운 뒤 다시 정한다.
  - `importJson.ts`
    - `sanitizeRow`
      - `agent_sessions`이면 `row.cleared_at = null; row.activity_rev = 0`
      - `settings`이고 키가 `WAITING_IDLE_KEY`이면, 값이 문자열이 아니거나 `waitingIdleMinutesOf`로 읽히지 않으면 던진다. 메시지: `settings.waiting_idle_minutes: 5~1440 사이 정수가 아닙니다`
      - 읽히는지 판정은 같은 정규식·범위 검사를 쓰는 작은 `parseWaitingIdle(raw: unknown): number | null`로 한다. `waitingIdleMinutesOf`도 이것을 쓴다.
    - 가져오기 트랜잭션 안, `seedTools(db)` 다음에 `bumpRestoreGen(db)`
  - 지금 `INTERNAL_SETTINGS`는 가져오기에서 "서버 값 유지"라 지우지 않는다. 마지막에 `bumpRestoreGen`이 덮어쓰므로 결과는 늘 새 값이다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server test -- settings backup`
  - Expected: PASS

- [ ] **Step 5: 커밋**
  - `feat(server): waiting idle minutes setting and restore generation`

### Task 3: 사무실 조회의 숨김·대표 업무 규칙

**Files:**
- Modify: `server/src/office/visibility.ts`, `server/src/office/office.ts`, `server/src/tasks/conflicts.ts`
- Test: `server/test/office.test.ts`, `server/test/conflicts.test.ts`, `server/test/visibility.test.ts` (새 파일)

**Interfaces:**
- Consumes:
  - Task 1의 두 열
  - Task 2의 `waitingIdleMinutes`, `restoreGen`
- Produces (`visibility.ts`):
  - `export type LatestTask = { id: number; status: TaskStatus; archived: number; lastEventAt: string } | null`
  - `export function isIdleWaiting(t: { status: TaskStatus; lastEventAt: string }, sessionState: 'open' | 'ended' | null, now: Date, minutes: number): boolean`
    - 셋 다 참이면 참: `status === 'waiting'`, `sessionState === 'open'`, `now - Date.parse(lastEventAt) >= minutes * 60_000`.
    - 경과가 음수면 거짓.
  - `export function canClearGiven(latest: LatestTask, sessionState: 'open' | 'ended' | null, taskId: number | null, now: Date, minutes: number): boolean`
    - 설계 5.2의 세 조건이다.
    - (1) `latest`가 null이거나 `taskId === latest.id`
    - (2) `latest.archived`이거나 상태가 `done`·`canceled`
    - (3) `isIdleWaiting(latest…)`
  - `export function latestTaskOf(db: Database, sessionId: number): LatestTask`
    - `select id, status, archived, last_event_at from tasks where session_id = ? order by id desc limit 1`
  - `export function canClearFrom(db: Database, sessionId: number, taskId: number | null, now: Date): boolean`
- Produces (`conflicts.ts`): `conflictingTaskIds(db, now, staleHours, exclude?: ReadonlySet<number>)`
  - 그룹을 만들기 전에 `exclude`에 든 업무를 건너뛴다.
- Produces (서버 응답 타입, `office.ts`)
  - `OfficeTask`에 더함
    - `sessionRev: number | null`
    - `canClear: boolean`
    - `alsoHides: number`
  - `Seat`에 더함
    - `sessionRev: number | null`
    - `sessionLastEventAt: string | null`
    - `sessionDeviceName: string | null`
    - `canClear: boolean`
    - `alsoHides: number`
  - `Office`에 더함: `restoreGen: string`
  - 세션 없는 기본 자리와 수동 자리: `sessionRev: null, sessionLastEventAt: null, sessionDeviceName: null, canClear: false, alsoHides: 0`
  - `alsoHides`의 정의: 그 세션의, 숨김 전 기준 `waitingForMe`에 들어갈 업무 중 이 항목의 업무를 뺀 수. 업무 없는 자리는 전체 수다.

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `visibility.test.ts`(순수 함수):
    - `isIdleWaiting: 29 minutes false, 30 true, 181 and 24h true, ended session false, approval false, future lastEventAt false`
    - `canClearGiven covers the three allow rules and blocks running, approval, fresh waiting, error, unconfirmed latest`
      - 설계서 6절의 표를 그대로 쓴다.
      - 막힘: L이 `running`, `approval`, 최근 `waiting`, `error`, 세션이 끝난 `running`이고, 그때 `taskId`는 L이 아니다.
      - 허용: L이 오래된 `waiting`, `done`, `canceled`, 보관됨, null인 경우와 `taskId === L.id`.
  - `office.test.ts`(`mkTask`와 `NOW`, `ago` 그대로):
    - `idle waiting task leaves the seat and the waiting list after 30 minutes and stays hidden after 3 hours`
      - 29분: 자리 있음.
      - 31분, 181분, 24시간: 기본 빈자리만 있고, `waitingForMe`에 없음.
      - DB `status`는 `waiting` 그대로.
    - `idle waiting is per task: an older approval task in the same session stays in the waiting list`
      - 같은 세션에 A(`approval`)와 B(`waiting` 31분, 최신)를 둔다.
      - 자리 없음. `waitingForMe` id는 [A].
    - `ended session waiting stays as unconfirmed after 31 minutes`
    - `approval and running stay seated after 31 minutes`
    - `waiting_idle_minutes setting is applied` (10으로 두면 11분에 내려감)
    - `cleared session is hidden from seats and the waiting list, task and session state unchanged`
      - 세션에 `cleared_at`을 넣는다.
      - 자리 없음, `waitingForMe`에 없음. `tasks.status`, `archived`, `agent_sessions.state`는 그대로.
    - `office conflict marks ignore hidden tasks but the board still shows the conflict`
      - 같은 `remote`·`branch`에서 세션 A는 오래된 `waiting`, 세션 B는 `running`.
      - 사무실의 B `conflict` false.
      - `getBoard`의 B `conflict` true.
    - `seat carries sessionRev, sessionLastEventAt, sessionDeviceName, canClear and alsoHides`
      - 기기가 있는 세션(`devices` 행과 `agent_sessions.device_id`를 직접 넣음)의 업무 없는 열린 세션: `task: null`, `sessionDeviceName`이 기기 이름, `canClear: true`.
    - `waiting list item for an older task gets canClear false while the latest task is running`
      - A `error`, 최신 B `running`. A 항목 `canClear` false.
      - B가 `done`이면 A 항목 `canClear` true이고 `alsoHides` 0.
    - `alsoHides counts other waiting-list tasks of the session`
      - A `approval`, B `error`, 최신 C `done`.
      - B 항목 `alsoHides` 1. 자리(C) `alsoHides` 2.
    - `manual task in the waiting list has canClear false and sessionRev null`
    - `office carries restoreGen`
      - 기본 `''`. `bumpRestoreGen` 뒤에는 다른 값.
  - `conflicts.test.ts`:
    - `exclude skips tasks before grouping`
      - 두 세션 충돌에서 한쪽을 `exclude`에 넣으면 빈 집합이다.
  - 기존 `office.test.ts`의 `toEqual([{ sessionId: null, seatNo: 1, task: null, justDone: false }])` 단언들은 새 필드를 담도록 고친다.
    - 시험 파일 안 `EMPTY_SEAT` 상수 하나로 모은다.
    - 단언의 뜻(기본 빈자리)은 바꾸지 않는다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server test -- visibility office conflicts`
  - Expected: FAIL

- [ ] **Step 3: 구현**
  - `getOffice` 순서
    1. `minutes = waitingIdleMinutes(db)`
    2. 후보 세션 행(지금 SQL에 열 추가: `s.cleared_at`, `s.activity_rev`, `s.device_id`, 기기 이름 조인)
    3. 보관 안 된 활성 업무 행(지금 `open` 쿼리)을 먼저 읽는다.
    4. 숨길 업무 집합 `hidden`을 만든다.
       - 세션 `cleared_at`이 있는 업무
       - `isIdleWaiting`인 업무
       - 세션 상태는 업무 행의 `session_state`를 쓴다.
    5. `conflictingTaskIds(db, now, hours, hidden)`
    6. 세션별 최신 업무 맵을 한 번 만든다. 자리 후보 세션과 `waitingForMe` 업무의 세션 id를 모은다.
    7. 자리
       - `cleared_at`이 있는 세션은 건너뛴다.
       - 최신 업무가 `hidden`이면 건너뛴다.
    8. `waitingForMe`: `hidden`을 뺀 뒤 기존 판정을 한다.
    9. `alsoHides`: 숨김 전 기준으로 세션별 `waitingForMe` 업무 id 목록을 만들고 센다.
       - 숨김 전 기준이어야 하는 이유: 비우기를 누르는 순간 그 세션은 아직 비워지지 않았다.
       - 이미 비운 세션은 자리와 목록에 없으므로 값이 쓰이지 않는다.
  - `canClear`는 `canClearGiven(latestMap.get(sid), sessionState, taskId, now, minutes)`이다. `sessionId`가 null이면 false.
  - `restoreGen: restoreGen(db)`를 응답 맨 위에 둔다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server test`
  - Expected: 전체 PASS (`work-perf` 포함)

- [ ] **Step 5: 커밋**
  - `feat(server): office hides idle waiting tasks and cleared sessions`

### Task 4: `POST /api/sessions/:id/clear`

**Files:**
- Modify: `server/src/office/routes.ts`
- Test: `server/test/seat-clear.test.ts` (새 파일)

**Interfaces:**
- Consumes: Task 3의 `canClearFrom`, Task 2의 `restoreGen`
- Produces
  - 요청 본문: `{ taskId: number | null, seenRev: number, seenGen: string }`
    - zod 스키마: `taskId: z.number().int().positive().nullable()`, `seenRev: z.number().int().min(0)`, `seenGen: z.string().max(100)`
  - 응답
    - 200 `{ ok: true }`
    - 409 `{ error: <Global Constraints 문구>, reason: 'restored' | 'changed' | 'busy' }`
    - 404, 400은 기존 `{ error }` 형식

- [ ] **Step 1: 실패하는 시험 쓰기** (`authedApp`, `mkTask`로 상태를 만든다)
  - `clear sets cleared_at and changes nothing else`
    - 200. `cleared_at`이 서버 시각이고, 업무·세션 상태와 보관 여부, `activity_rev`는 그대로다.
  - `clear with an old seenRev is 409 changed and changes nothing`
  - `same-time new task on another branch still bumps rev and blocks a stale clear`
    - `/api/events`로 같은 `at`의 UserPromptSubmit을 다른 `branch`로 보낸다.
    - 그 전에 읽은 rev로 요청하면 409 `changed`.
  - `rev 0 right after migration is accepted until the next event, then 409 changed` (Review Focus 5)
  - `clear from an older task while the latest is running is 409 busy`
  - `clear from an older task while the latest is done is allowed`
  - `clear after a JSON import with the old generation is 409 restored`
    - `activity_rev`가 0으로 같아도 막힌다.
  - `taskId from another session is 400`, `unknown session is 404`, `bad body is 400`
  - `without login 401, foreign Origin 403`

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server test -- seat-clear`
  - Expected: FAIL (404 route not found)

- [ ] **Step 3: 구현**
  - `registerOfficeRoutes`에 요청을 더한다. 한 `db.transaction` 안에서 설계 5.2의 1~6 순서로 처리한다.
  - 409는 `reply.code(409).send({ error, reason })`로 직접 보낸다.
  - 트랜잭션 안에서 409를 정하면 값을 돌려주고, 트랜잭션 밖에서 응답한다. 던지지 않는다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server test`
  - Expected: 전체 PASS

- [ ] **Step 5: 커밋**
  - `feat(server): clear an office seat with revision and restore checks`

### Task 5: 웹: 타입, 패널, 비우기 버튼, 설정

**Files:**
- Modify
  - `web/src/types.ts`
  - `web/src/api.ts`
  - `web/src/office/Desk.tsx`
  - `web/src/office/model.ts`
  - `web/src/office/DetailPanel.tsx`
  - `web/src/pages/Office.tsx`
  - `web/src/pages/Settings.tsx`
  - `web/src/office/demo.ts`
  - `web/test/fixtures.ts`
- Create: `web/src/office/ClearSeat.tsx`
- Test
  - `web/test/OfficePanels.test.tsx`
  - `web/test/ClearSeat.test.tsx` (새 파일)
  - `web/test/settingsStale.test.tsx` (새 파일, 기존 `settingsBackup.test.tsx`의 mock 방식을 따른다)

**Interfaces:**
- Consumes: Task 3·4의 응답 필드와 요청 형식
- Produces
  - `ApiError`에 세 번째 인자 `reason?: string`을 더한다. `api()`는 응답 JSON의 `reason`을 넘긴다.
  - `model.ts`
    - `export function findPicked(office: Office, task: OfficeTask | null, sessionId: number | null): { seat: Seat; tool: OfficeTool } | null`
    - 찾는 순서
      1. `tools[].seats`에서 같은 업무(`id`·`tool`·`startedAt`)
      2. `waitingForMe`에서 같은 업무. 이때 자리 값은 `{ sessionId: t.sessionId, seatNo: 1, task: t, justDone: false, sessionRev: t.sessionRev, sessionLastEventAt: null, sessionDeviceName: null, canClear: t.canClear, alsoHides: t.alsoHides }`이고, 도구는 기존 `detail()`과 같은 방식으로 정한다.
      3. 업무가 null이면 같은 `sessionId`의 `task: null` 자리
  - `ClearSeat` props
    - `{ seat: Seat; tool: OfficeTool; demo: boolean; restoreGen: string; found: boolean; reload: () => Promise<void>; onCleared: () => void }`

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `ClearSeat.test.tsx`
    - `post`를 mock하고, `confirm`을 `vi.spyOn(window, 'confirm')`으로 바꾼다.
    - `label is 확인함 for error, unconfirmed and stale, 자리 비우기 otherwise`
    - `no button for demo, manual tools, null sessionId; canClear false shows the busy text instead`
    - `confirm text adds the also-hides line when alsoHides >= 1`
      - `confirm` 인자에 "다른 업무 2건"이 들어간다.
    - `sends the rev and generation frozen at open even after the seat prop changes`
      - 처음 `sessionRev: 3`, `restoreGen: 'g1'`으로 렌더한다.
      - `sessionRev: 4`, `restoreGen: 'g2'`로 다시 렌더한다.
      - 누르면 `post` 본문은 `{ taskId, seenRev: 3, seenGen: 'g1' }`이다.
    - `409 changed shows the text, reloads, then adopts the new seat values`
      - `reload`가 끝난 뒤 새 props(`sessionRev: 4`, `found: true`)로 다시 렌더한다.
      - 다시 누르면 `seenRev: 4`.
    - `409 changed and the task is gone after reload: button removed and gone text shown`
      - reload 뒤 `found: false`.
    - `409 restored removes the button and shows the restored text`
    - `409 busy shows the busy text`
    - `button is disabled while the request is pending`
    - `success calls onCleared once; a later seat prop update does not reopen anything` (Review Focus 4)
      - `onCleared`가 한 번 불리고, 버튼이 다시 생기지 않는다.
    - `reload failure keeps the button disabled and does not retry`
      - `reload`가 reject하면 `post`는 한 번만 불린다.
  - `OfficePanels.test.tsx`
    - `a seat with a session but no task opens the panel with device and last signal`
    - `two task-less seats of the same tool open different panels`
    - `a panel opened from the waiting list follows the item after a reload` (`findPicked` 2단계)
  - 설정 화면
    - `waiting idle minutes input saves through PATCH /api/settings`

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w web test`
  - Expected: 새 시험 FAIL

- [ ] **Step 3: 구현**
  - `types.ts`, `fixtures.ts`, `demo.ts`: Task 3의 필드를 더한다. 데모 값은 `canClear: false`이고 나머지는 null·0이다.
  - `Desk.tsx`: 버튼 `disabled={!task && seat.sessionId === null}`
  - `Office.tsx`
    - `open`은 `seat.task || seat.sessionId !== null`이면 연다.
    - `current`는 `findPicked(office, picked.seat.task, picked.seat.sessionId)`
    - `found = !!current`
    - `DetailPanel` `key`에 업무가 없으면 `s${sessionId}`를 넣는다.
    - `reload`를 `useOffice`에서 받아 넘긴다.
    - `DetailPanel`에 `restoreGen`, `found`, `reload`, `onCleared`(닫기와 "자리를 비웠습니다" 안내)를 넘긴다.
    - 안내는 기존 화면의 짧은 안내 방식이 있으면 그것을 쓰고, 없으면 `WaitingBar` 위 `role="status"` 한 줄을 3초 보여 준다.
  - `DetailPanel.tsx`
    - 업무가 없으면 도구 이름, `seat.sessionDeviceName`, `seat.sessionLastEventAt`을 보여 준다.
    - 아래에 `ClearSeat`를 둔다.
  - `ClearSeat.tsx`
    - 처음 렌더할 때 `seenRev`, `seenGen`을 `useState`로 고정한다.
    - 409 `changed`·`busy` 뒤 `await reload()`가 끝나면 `waitingForRefresh` 표시를 세운다.
    - 그 뒤 받은 props에서 `found`면 새 `sessionRev`, `restoreGen`으로 바꾸고, 아니면 사라짐 문구를 띄운다.
    - `reload`가 실패하면 버튼을 막은 채 둔다.
    - 성공하면 `onCleared()`를 부르고 더는 아무것도 하지 않는다.
  - `Settings.tsx`: "무소식 판정" 칸 옆에 `<input type="number" min={5} max={1440} step={1}>`을 둔다. 문구: "응답 대기 자리 내리기 N분". 같은 저장 버튼이 `waitingIdleMinutes`도 함께 보낸다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w web test && npm run build`
  - Expected: PASS, 빌드 성공

- [ ] **Step 5: 커밋**
  - `feat(web): clear office seats from the detail panel`

### Task 6: 문서

**Files:**
- Modify: `docs/integrations.md`, `docs/superpowers/specs/2026-12-18-office-seat-cleanup-design.md` (상태 줄만)

- [ ] **Step 1:** `docs/integrations.md`의 집 PC 현장 확인 절 아래에 "앱을 끈 뒤 카드" 한 단락을 더한다.
  - 30분 자동 내리기
  - 자리 비우기
  - 신호를 다시 보내면 돌아옴
- [ ] **Step 2:** 설계서 상태 줄을 "구현 완료(커밋 <짧은 해시>), 배포 전"으로 바꾼다.
- [ ] **Step 3:** 전체 확인
  - Run: `npm test && npm run build`
  - Expected: 서버·웹 전체 PASS, 빌드 성공
- [ ] **Step 4:** 커밋 `docs: office seat cleanup notes`

## 배포

이 계획은 브랜치 작업까지다. `main` 병합과 서버 배포는 각각 사용자 승인을 받은 뒤 따로 한다. 배포 지시서에는 설계 8절의 "되돌린 뒤 재배포 시 보드와 사무실 대조" 확인을 넣는다.
