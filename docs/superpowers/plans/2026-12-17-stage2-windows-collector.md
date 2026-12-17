# 2단계 Windows 자동 수집 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 집·회사 Windows PC의 Claude Code·Codex·Antigravity hook이 작은 Node.js 보고 프로그램을 불러, 업무가 대시보드와 AI 오피스에 자동으로 뜨게 한다.

**Architecture:**
- PC 쪽 파일 하나: `aidash-report.cjs`(의존성 없는 Node 단일 파일). 하는 일은 세 가지다.
  - hook 입력을 대기열 폴더에 이벤트 파일로 쓰고 즉시 끝난다.
  - 분리된 전송 프로세스가 대기열을 서버로 보낸다.
  - 도구별 hook 설정을 병합하고 제거한다.
- PowerShell 설치·제거 스크립트는 다운로드, 토큰 숨김 입력, 권한 설정만 하고 나머지는 위 파일에 맡긴다.
- 서버에는 토큰 확인(`/api/agent/ping`), 이벤트를 보낸 기기 기록(마이그레이션 1개), 기기별 최근 이벤트, 정적 파일 제공, 설정 화면 안내를 더한다.

**Tech Stack:** 기존 그대로(Fastify 5, better-sqlite3, zod, Vitest / React 19, Vite). 보고 프로그램은 Node 18+ 표준 모듈만(`fs`, `path`, `child_process`, `crypto`, `os`, 전역 `fetch`). 설치 스크립트는 Windows PowerShell 5.1.

**Spec:** `docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md` (검수 1·2차 반영 개정판). 검수 대응표: `docs/review-response-stage2-plan.md`

## Global Constraints

- 보고 프로그램은 의존성 없는 단일 파일 `web/public/agent/aidash-report.cjs`, Node 18 이상.
- hook으로 불리면 **항상** stdout에 `{}`, 종료 코드 0. stdin은 EOF까지, 최대 500ms·1MiB(EOF면 타이머 즉시 해제). 넘치거나 JSON이 아니면 원문 없이 크기·원인만 기록하고 보내지 않는다.
- hook 명령 형식: `node "<설치폴더, / 구분>/aidash-report.cjs" --biny-ai <도구> <이벤트>`. 표식은 `--biny-ai`. 항목마다 `timeout` 5초, Codex `SessionEnd`만 3초.
- 설치 폴더 `%LOCALAPPDATA%\BinyAI\`. 대기열은 `queue\<시각ms 13자리>-<단조 ns 20자리>-<UUID>.json`, 최대 500개. 넘쳐서 버린 건수와 시각은 `agent.log`에 남긴다.
- 서버로 보내는 필드는 `EventSchema`(`eventId, tool, event, sessionId, remote, branch, at, terminationReason`)뿐. **`title`은 보내지 않는다.** 작업 폴더(`cwd`)는 보내지 않고, git 정보를 채우면 대기열 파일에서도 지운다.
- `remote`는 PC에서 서버와 같은 규칙으로 `호스트/소유자/저장소`로 정규화한 값만. 정규화 결과가 없으면(로컬·UNC·`file://`·해석 불가) 생략. `branch`가 `HEAD`면 생략.
- 전송 응답: 200·202 → 지움, 400 → 지우고 기록, 401 → 멈춤, 429·5xx·네트워크 오류 → 멈추고 남김. 요청 제한 10초, git 명령 각 2초.
- 설치 한 줄에는 토큰이 없다: `irm https://ai.biny.cloud/agent/install.ps1 | iex`, 제거: `irm https://ai.biny.cloud/agent/uninstall.ps1 | iex`. 서버 주소는 `https://`만(예외 `http://localhost`, `http://127.0.0.1`).
- 모든 화면 문구와 스크립트 안내는 한국어. 공개 저장소에 비밀값·IP 없음.
- DB 마이그레이션은 `005_event_device.sql` 하나뿐(`agent_events.device_id`). 1단계 인증·CSRF·분당 120건 제한 유지.

## Review Focus

1. **전송 중에 마지막 `Stop`이 들어옴**(다른 전송 프로세스는 잠금 때문에 바로 끝남): 다음 hook이 없어도 도착해야 한다. 테스트: Task 3 `전송 중에 들어온 Stop도 다음 hook 없이 보낸다`.
2. **잠금 경쟁**(전송이 60초 넘게 걸림, 프로세스가 죽음, 잠금 파일이 비었거나 깨짐, 두 프로세스가 동시에 회수): 중복 실행이 없고, 남의 잠금을 지우지 않고, 죽은 잠금은 회수한다. 테스트: Task 3 `잠금` 묶음.
3. **BOM이 붙었거나 깨졌거나 구조가 틀린 설정 파일:** BOM은 벗기고 읽는다. JSON이 아니거나 `hooks`가 객체가 아니면 그 도구는 건너뛰고 파일을 건드리지 않는다. 테스트: Task 4 `BOM은 읽고, 깨진 JSON은 건드리지 않는다`.
4. **한글이나 공백이 든 Windows 사용자 이름**(`C:/Users/홍 길동`): 명령 문자열이 그대로 보존되고, 다시 설치해도 중복되지 않는다. 테스트: Task 4 `한글·공백 경로도 한 번만 들어간다`, Windows CI.
5. **git 원격 주소가 로컬 경로이거나 토큰을 품음:** 서버로 경로나 인증 정보가 가지 않는다. 테스트: Task 3 `원격 주소는 정규화한 값만 보낸다`.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `web/public/agent/aidash-report.cjs` | hook 입력 처리, 대기열, 전송, 설정 병합·제거, 명령 줄 진입점. `require`로 불리면 함수만 내보내고, 직접 실행되면 `main(process.argv)` |
| `web/public/agent/install.ps1`, `uninstall.ps1` | PC 설치·제거(얇은 PowerShell) |
| `docs/agent-checksums.md` | 세 에이전트 파일의 sha256(GitHub에서 확인하는 용도) |
| `server/test/agent/*.test.ts` | 보고 프로그램 테스트(`createRequire`로 불러옴, 자식 프로세스 실행 테스트 포함) |
| `.github/workflows/agent-windows.yml` | `windows-latest`에서 보고 프로그램 테스트와 PowerShell 5.1 구문 검사 |
| `server/src/db/migrations/005_event_device.sql` | `agent_events.device_id` |
| `server/src/agent/routes.ts` | `GET /api/agent/ping` |
| `server/src/devices/routes.ts`, `repo.ts` | `GET /api/devices/:id/events` |
| `web/src/pages/Settings.tsx` | 설치·제거 안내, 최근 이벤트 |
| `docs/integrations.md` | 도구별 hook 설정 형식 확인 결과 |
| `docs/stage2-field-check.md` | 사용자 현장 확인 절차 |

---

### Task 1: hook 설정 형식 확인과 도구 정의

**Files:**
- Modify: `docs/integrations.md` (새 절 "2단계: hook 설정 형식"), `server/src/events/mapping.ts`(Claude Code `Interrupt` → `canceled`), `server/test/mapping.test.ts`
- Create: `web/public/agent/aidash-report.cjs` (도구 정의 `TOOLS`만)
- Test: `server/test/agent/tools.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ToolDef = {
    slug: 'claude-code' | 'codex' | 'antigravity';
    configPath(home: string, env: Record<string, string | undefined>): string;  // 설정 파일 절대 경로
    detect(home: string, env): boolean;                                        // 설치 대상인지
    events: { name: string; matcher?: string; timeout: number }[];             // 등록할 이벤트
    shape: 'claude' | 'codex' | 'antigravity';                                 // 설정 JSON 구조 종류
  };
  TOOLS: ToolDef[]   // module.exports.TOOLS
  ```

- [ ] **Step 1: 공식 문서로 세 도구의 hook 설정 JSON 구조를 확인한다.** WebSearch와 공식 GitHub 소스(Codex `openai/codex`의 `codex-rs/hooks`)를 쓴다. 문서 사이트가 막혀 있으면 검색 결과와 검수자 확인(`docs/review-response-stage2-plan.md`)을 근거로 적는다. 결과를 `docs/integrations.md`에 도구별 예시 JSON으로 적고, 확인하지 못한 항목은 "현장 확인 필요"로 표시한다. 이미 확인된 값:
  - Claude Code: `Notification` matcher `permission_prompt`, `timeout`(초), `Interrupt`·`StopFailure`·`SessionEnd` 있음, `CLAUDE_CONFIG_DIR`가 설정 폴더를 바꿈, Windows는 Git Bash(없으면 PowerShell).
  - Codex: `SessionEnd` 기본 1초·최대 3초, `Stop` 입력에 `last_assistant_message`, `hooks.json`과 `config.toml [hooks]` 병행 시 경고.
  - Antigravity: 최상위 이름 묶음, matcher 없는 이벤트는 핸들러 배열 직접, `SessionStart` 있음.
- [ ] **Step 2: 실패하는 테스트를 쓴다** `tools.test.ts`, `mapping.test.ts`.
  - `TOOLS.map(t => t.slug)`는 `['claude-code','codex','antigravity']`와 같다.
  - 이벤트 이름 목록:
    - Claude Code `['SessionStart','UserPromptSubmit','Notification','Stop','StopFailure','Interrupt','SessionEnd']`
    - Codex `['SessionStart','UserPromptSubmit','PermissionRequest','Stop','SessionEnd']`
    - Antigravity `['SessionStart','PreInvocation','Stop']`
  - Claude Code `Notification`의 matcher는 `'permission_prompt'`, Codex `PermissionRequest`에는 matcher가 없다.
  - `timeout`은 Codex `SessionEnd`만 3, 나머지는 모두 5다.
  - 모든 이벤트가 `mapEvent(slug, name, {})`에서 `'other'`가 아니다. `mapEvent('claude-code','Interrupt',{})`는 `'canceled'`다.
  - `configPath`:
    - `configPath('C:/Users/a', {})`는 Claude Code `C:/Users/a/.claude/settings.json`, Codex `C:/Users/a/.codex/hooks.json`, Antigravity `C:/Users/a/.gemini/config/hooks.json`을 준다.
    - Codex에 `{CODEX_HOME:'D:/cx'}`면 `D:/cx/hooks.json`, Claude Code에 `{CLAUDE_CONFIG_DIR:'D:/cl'}`면 `D:/cl/settings.json`.
  - `detect`(임시 홈):
    - 빈 홈에서는 세 도구 모두 `false`.
    - `.gemini/antigravity-ide/`만 있어도 Antigravity는 `true`(`.gemini/config/`가 없어도).
    - `.claude/`가 있으면 Claude Code `true`, `.codex/` 또는 `CODEX_HOME` 폴더가 있으면 Codex `true`.
- [ ] **Step 3: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/tools.test.ts test/mapping.test.ts`. 기대: `TOOLS`가 없고 `Interrupt`가 `'other'`라서 FAIL.
- [ ] **Step 4: `TOOLS`와 대응표를 구현한다.** 파일 끝은 `if (require.main === module) main(process.argv)` 형태다(`main`은 Task 2에서 채운다).
- [ ] **Step 5: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 6: 커밋한다.** `Agent: hook config formats and tool definitions`

### Task 2: hook 입력 → 대기열 파일 (즉시 종료)

**Files:**
- Modify: `web/public/agent/aidash-report.cjs`
- Test: `server/test/agent/hook.test.ts`

**Interfaces:**
- Consumes: `TOOLS`
- Produces:
  ```ts
  type Config = { server: string; token: string; deviceId: number };
  type QueueItem = { eventId: string; tool: string; event: string; sessionId: string; at: string; seq: string;
                     target: { server: string; deviceId: number };
                     cwd?: string; terminationReason?: string; remote?: string; branch?: string; gitDone?: true };
  buildEvent(tool: string, event: string, input: unknown, config: Config, now: Date, uuid: () => string, seq: () => bigint, stateDir: string): QueueItem | null
  enqueue(dir: string, item: QueueItem): string   // queue/<at ms 13자리>-<seq 20자리>-<eventId>.json, 임시 이름 → rename
  readStdin(stream, maxBytes = 1048576, waitMs = 500): Promise<{ text: string | null; reason?: 'too-large' | 'timeout' }>
  appDir(env): string                              // %LOCALAPPDATA%/BinyAI, 테스트는 BINY_AI_DIR로 바꿈
  main(argv: string[]): Promise<void>              // '--biny-ai <tool> <event>': stdin → buildEvent → enqueue → spawnFlush → '{}'
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `hook.test.ts`.
  - **`buildEvent`:**
    - Claude Code `UserPromptSubmit`, 입력 `{session_id:'s1', cwd:'C:/w', prompt:'첫 줄\n둘째'}` → `{tool:'claude-code', event:'UserPromptSubmit', sessionId:'s1', cwd:'C:/w', target:{server, deviceId}}`. `eventId`는 주입한 uuid, `at`은 now ISO, `seq`는 주입한 값의 20자리 0 채움. **`title` 키가 없다.**
    - Antigravity 하위 에이전트 `{conversationId:'c2', rootConversationId:'c1'}` → `null`.
    - **Antigravity 작업 시작은 Stop 전까지 한 번:** 같은 `stateDir`로 `PreInvocation`(`conversationId:'c1'`, `invocationNum:0`) → 이벤트, 다시 `PreInvocation`(`invocationNum:1`) → `null`, `Stop`(`terminationReason:'ERROR'`) → `terminationReason:'ERROR'`인 이벤트, 그다음 `PreInvocation`(`invocationNum:2`) → 다시 이벤트.
    - **Stop 없이 끝난 뒤 재개:** 표시가 남은 상태에서 `SessionStart`(`c1`) → 이벤트이고 표시가 지워져, 다음 `PreInvocation`(`invocationNum:3`) → 이벤트. 표시가 남은 상태의 `PreInvocation`(`invocationNum:0`) → 이벤트. 표시의 만든 시각이 3시간 1분 전이면 `PreInvocation`(`invocationNum:5`) → 이벤트.
    - `buildEvent`는 표시를 만들지 않는다(대기열 쓰기 뒤 `main`이 `markStarted`로 만든다). `enqueue`가 실패하는 자식 프로세스 실행에서는 `state/`가 비어 있다.
    - Antigravity `PreInvocation`에 `workspacePaths:['C:/p']` → `cwd:'C:/p'`.
    - 세션 ID가 없는 입력, 문자열 입력, `null` → `null`.
  - **`readStdin`:**
    - 120KB짜리 정상 `Stop` JSON(한글·이모지 포함)은 그대로 읽힌다.
    - 1MiB를 넘으면 `{text:null, reason:'too-large'}`.
    - 닫히지 않는 스트림은 500ms 뒤 `reason:'timeout'`이고, 이미 받은 내용이 JSON이면 그 텍스트를 준다.
  - **`enqueue`:**
    - 파일 이름이 `/^\d{13}-\d{20}-[0-9a-f-]{36}\.json$/`이다.
    - 같은 밀리초에 seq 1·2로 넣은 두 파일은 이름순으로 1이 먼저다(대기열에 들어온 순서. 실제 발생 순서 보장은 하지 않음).
    - 내용을 다시 읽으면 같은 객체이고, `.tmp` 파일이 남지 않는다.
  - **자식 프로세스 실행** (`node aidash-report.cjs --biny-ai claude-code Stop`, env `BINY_AI_DIR=<임시폴더>`, config 파일 미리 작성, 서버 주소는 닫힌 포트):
    - stdin에 `{"session_id":"s1","cwd":"/tmp"}`를 쓰고 닫으면 300ms 안에 끝나고, stdout이 정확히 `{}`, 종료 코드 0, `queue/` 파일 1개.
    - config가 없으면 `{}`, 종료 코드 0, `agent.log`에 기록이 남고 대기열 파일은 0개.
    - stdin을 닫지 않아도 1000ms 안에 끝나고 stdout은 `{}`.
    - 1.2MiB 입력이면 `{}`, 대기열 0개, `agent.log`에 `too-large`가 있고 입력 내용은 없다.
    - 동시에 20개를 실행하면 대기열 파일이 20개다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/hook.test.ts`. 기대: 함수가 없어서 FAIL.
- [ ] **Step 3: 구현한다.**
  - `seq` 기본값은 `process.hrtime.bigint()`(Windows·Linux 모두 시스템 전체 단조 시계).
  - Antigravity 표시 파일은 `state/ag-<sha256(conversationId) 앞 16자>`, 내용 `{createdAt}`. `PreInvocation`은 표시가 없거나, 3시간 지났거나, `invocationNum === 0`이면 보냄, 아니면 `null`. `SessionStart`·`Stop`은 표시를 지우고 보냄. 표시 만들기는 `markStarted(stateDir, conversationId, now)`로 `enqueue` 성공 뒤에 한다.
  - `spawnFlush`는 `spawn(process.execPath, [__filename, '--flush'], { detached: true, stdio: 'ignore', windowsHide: true })`에 `on('error', 기록)`을 달고 `.unref()`.
  - 모든 예외는 `log(dir, msg)`로 기록하고 삼킨다. `log`는 256KB를 넘으면 뒤쪽 128KB만 남긴다. 입력 원문과 토큰은 기록하지 않는다.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: hook input to queue file, always exits with {}`

### Task 3: 전송 프로세스

**Files:**
- Modify: `web/public/agent/aidash-report.cjs`
- Test: `server/test/agent/flush.test.ts`

**Interfaces:**
- Consumes: `QueueItem`, `Config`, `enqueue`; 서버 `normalizeRemote`(`server/src/projects/remote.ts`, 테스트에서 같은 결과인지 비교만)
- Produces:
  ```ts
  type FlushDeps = { fetch: typeof fetch; git(cwd: string, args: string[]): string | null; now(): number;
                     pidAlive(pid: number): boolean; ownerId(): string };
  flush(dir: string, config: Config, deps: FlushDeps): Promise<{ sent: number; dropped: number; orphaned: number; stoppedBy: null | 401 | 'retry' | 'locked' }>
  normalizeRemote(url: string): string | null       // 서버와 같은 규칙. 'https://u:t@github.com/A/b.git?x=1' → 'github.com/a/b'
  acquireLock(dir, deps): string | null              // 소유자 ID 또는 null
  releaseLock(dir, owner: string): void              // 내 잠금일 때만 지움
  // FlushDeps에 spawnFollowUp(): void 추가 — 오류 없이 끝났는데 파일이 남으면 한 번 부름
  // FlushDeps.now()는 잠금 수정 시각 비교에도 쓴다(테스트는 utimesSync로 잠금 시각을 조절)
  status(dir): { queued: number; orphaned: number }  // '--status' 출력용
  // '--flush' 진입점은 실제 fetch와 execFileSync('git', ['-C', cwd, ...], {timeout:2000})로 flush를 부른다
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `flush.test.ts`. 가짜 `fetch`로 요청을 기록하고 상태 코드를 정해 준다.
  - **보내는 내용:**
    - 대기열 2개 → 202,202면 `sent:2`, 폴더가 빈다. 요청은 파일 이름순으로 간다.
    - 헤더는 `authorization: Bearer <token>`, `content-type: application/json`. URL은 `<server>/api/events`.
    - 본문 키는 `['eventId','tool','event','sessionId','at','remote','branch','terminationReason']`의 부분집합이다. `cwd`, `seq`, `target`, `title`은 없다.
  - **git 정보:**
    - 20개씩 묶어 채우고 보낸다: 대기열 25개면 가짜 fetch가 첫 요청을 받을 때 앞 20개는 `gitDone:true`이고 `cwd`가 없으며, 뒤 5개는 아직 `cwd`가 있다.
    - 같은 작업 폴더의 파일 25개면 git은 폴더당 명령 두 번만 불린다.
    - git이 throw하거나 `null`을 주는 폴더의 이벤트도 `remote`·`branch` 없이 보내지고(`sent`에 포함), 다른 폴더 이벤트 전송을 막지 않는다.
    - 채운 값은 다시 계산하지 않는다: 첫 flush가 429로 멈춘 뒤 git이 다른 브랜치를 주어도, 두 번째 flush의 본문은 처음 브랜치다.
    - `rev-parse --abbrev-ref HEAD`가 `HEAD`를 주면 `branch`가 없다. git이 `null`을 주면 두 필드가 없다.
  - `원격 주소는 정규화한 값만 보낸다`(Review Focus 5): 아래 입력마다 `normalizeRemote` 결과가 서버 `normalizeRemote`와 같고, 본문 `remote`는 그 값(또는 없음)이다.
    - `https://u:t@github.com/A/b.git` → `github.com/a/b`
    - `https://git.example.com/a/b.git?token=x#f` → `git.example.com/a/b`
    - `ssh://user@internal.example.com/team/repo` → `internal.example.com/team/repo`
    - `git@github.com:a/b.git` → `github.com/a/b`
    - `file:///C:/Users/n/p`, `C:\company\repo`, `\\fileserver\team\repo`, `/home/u/repo.git` → 없음
  - **응답 코드별 처리:**
    - 400 → 그 파일은 지워지고 `dropped:1`, 다음 파일은 계속 보낸다.
    - `401이면 멈추고 남기며 로그에 토큰 문제를 적는다`: 첫 요청이 401 → `stoppedBy:401`, 파일 2개 그대로, `agent.log`에 `토큰`이 들어 있다.
    - 429 / 503 / fetch가 throw → `stoppedBy:'retry'`, 남은 파일 그대로. 다음 flush에서 **같은 eventId**로 다시 간다.
  - **대기열 관리:**
    - 501개를 넣고 flush → 가장 오래된 1개는 보내지 않고 지운다(`dropped`에 포함). `agent.log`에 버린 건수가 있다. 버린 파일에는 git이 불리지 않는다.
    - 보낼 곳(`target.deviceId` 또는 `target.server`)이 지금 config와 다른 파일은 보내지 않고 `queue-orphaned/`로 옮긴다(`orphaned:1`).
    - `전송 중에 들어온 Stop도 다음 hook 없이 보낸다`(Review Focus 1): 가짜 fetch가 첫 요청을 받을 때 `enqueue`로 새 파일을 만든다. flush가 끝나면 요청은 2건이고 폴더가 빈다.
    - 오류로 멈춘 뒤에는 다시 돌지 않는다: 계속 503이면 요청은 1건뿐이고 `spawnFollowUp`도 불리지 않는다.
    - **10바퀴 뒤 남은 파일:** 가짜 fetch가 매 요청마다 새 파일을 하나 넣으면, flush는 10바퀴 뒤 끝나고 `spawnFollowUp`이 정확히 한 번 불리며 잠금 파일은 없다.
    - **잠금을 푸는 사이 들어온 파일:** 잠금을 푼 직후(가짜 `releaseLock` 훅)에 파일을 넣으면 `spawnFollowUp`이 한 번 불린다.
  - **잠금**(Review Focus 2):
    - 다른 소유자의 잠금이 10초 전에 갱신됐으면 `stoppedBy:'locked'`, 요청 0건.
    - 0바이트 잠금, 잘린 JSON 잠금: 수정 시각이 10초 전이면 건드리지 않고 `locked`, 61초 전이면 회수해서 보낸다.
    - 동시 회수: 61초 지난 죽은 잠금에 `acquireLock` 두 번을 차례로 부르되 첫 번째가 이름 바꾸기를 마친 직후 두 번째를 끼워 넣으면(가짜 훅), 소유자는 하나뿐이고 남은 잠금은 그 소유자의 것이다.
    - 잠금을 잃으면 멈춤: 전송 도중 잠금 내용을 다른 소유자로 바꾸면 flush는 다음 파일을 보내지 않고 멈추며, 남의 잠금을 지우지 않는다.
    - 90초 걸리는 전송(가짜 `now`를 파일마다 30초씩 올림) 중에도 잠금 갱신 시각이 매 파일 바뀌어, 그 사이 다른 `acquireLock`은 `null`이다.
    - 갱신이 61초 넘게 없고 `pidAlive`가 `false`면 회수해서 보낸다. `pidAlive`가 `true`면 회수하지 않는다.
    - `releaseLock(dir, '남의 ID')`는 잠금을 지우지 않는다. 정상 종료 뒤에는 잠금 파일이 없다.
  - **`status`:** 대기열 3개, 보관 1개면 `{queued:3, orphaned:1}`.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/flush.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - 잠금은 임시 파일에 `{pid, owner, createdAt}`을 다 쓴 뒤 `fs.linkSync`로 건다. 갱신은 `fs.utimesSync`(수정 시각만). 회수는 `renameSync` → 다시 읽어 확인 → 지우기(아니면 되돌리기). 보내기 전마다 `owner` 확인.
  - 한 바퀴 = 목록 읽기(정렬) → 500개 한도 적용 → 20개씩 git 채우기·보내기. 바퀴가 끝나면 다시 읽어 새 파일이 있으면 이어 간다. 최대 10바퀴. 오류로 멈추면 끝. 끝낼 때 잠금을 풀고 다시 읽어, 오류 없이 끝났는데 파일이 남으면 `spawnFollowUp()`. 실제 진입점의 `spawnFollowUp`은 Task 2의 `spawnFlush`와 같다.
  - git을 채운 항목은 그 파일만 임시 이름에 쓰고 이름을 바꿔 교체한다. 성공한 파일은 `unlink`로 지운다.
  - `state/`의 하루 지난 표시 파일을 지운다.
  - fetch에는 `AbortSignal.timeout(10000)`과 `redirect: 'error'`를 쓴다.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: flush queue with lock heartbeat, rescan, remote normalization`

### Task 4: hook 설정 병합·제거

**Files:**
- Modify: `web/public/agent/aidash-report.cjs`
- Test: `server/test/agent/hooks-config.test.ts`

**Interfaces:**
- Consumes: `TOOLS`, `ToolDef.shape`, `ToolDef.detect`
- Produces:
  ```ts
  hookCommand(scriptPath: string, tool: string, event: string): string   // node "<scriptPath, \ → />" --biny-ai <tool> <event>
  isOurs(command: string, tool: string, event: string): 'exact' | 'modified' | false
  type ToolPlan = { tool: string; path: string; status: 'skip-missing' | 'skip-invalid' | 'unchanged' | 'change'; before: string | null; after: string | null;
                    sha256: string | null; notes: string[] };   // notes: 사용자가 고친 우리 항목, config.toml [hooks] 등
  planInstall(home: string, env, scriptPath: string): ToolPlan[]
  applyInstall(plans: ToolPlan[], appDir: string, now: Date): void        // pending-install.json 해시와 다르면 throw. 백업, 임시 파일→rename, install-state.json(처음 기록 유지)
  planUninstall(appDir: string): ToolPlan[]                               // install-state.json의 경로 사용
  applyUninstall(plans: ToolPlan[]): void
  verifyUninstall(appDir: string): { tool: string; sameAsBackup: boolean; remaining: number }[]
  // 명령 줄: --install-hooks [--dry-run] [--only <slug,...>], --uninstall-hooks [--dry-run], --verify-uninstall. 출력은 한국어, 설정 내용 대신 추가·삭제할 명령만
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `hooks-config.test.ts`. 임시 홈 폴더를 쓴다.
  - **설치(Claude Code·Codex 구조):**
    - 빈 `.claude/`에 설치하면 `settings.json`의 7개 이벤트마다 `{matcher?, hooks:[{type:'command', command, timeout}]}` 하나씩. 명령에는 `--biny-ai claude-code <이벤트>`가 있다. `Notification`의 matcher는 `permission_prompt`.
    - 기존 hook이 있으면 원래 항목은 그대로 앞에 남고, 우리 항목만 뒤에 붙는다. 다른 최상위 키(`model` 등)도 그대로다.
    - `.codex/config.toml`에 `[hooks]`가 있으면 Codex 계획의 `notes`에 그 안내가 들어간다.
  - **설치(Antigravity 구조):** `.gemini/antigravity/`만 있는 홈에 설치하면 `.gemini/config/hooks.json`이 생기고 내용은 `{"biny-ai": {"SessionStart":[{type:'command',command,timeout:5}], "PreInvocation":[...], "Stop":[...]}}`다. 다른 이름의 묶음은 그대로 남는다.
  - **다시 설치해도 중복되지 않는다:**
    - 다시 설치하면 상태가 `unchanged`이고 파일 내용이 같다.
    - `scriptPath`가 바뀐 채로 다시 설치하면 우리 항목의 명령만 새 경로로 바뀌고, 개수는 그대로다.
    - `install-state.json`의 처음 기록(`existed:false`, 첫 백업)은 다시 설치해도 바뀌지 않는다.
  - **제거하면 원래대로:**
    - 설치 후 제거하면 `JSON.parse` 결과가 설치 전 원본과 깊게 같다(`toEqual`).
    - 파일 없음 → 설치 → 재설치 → 제거 하면 파일이 지워진다.
    - 원래 있던 `hooks: {}`와 빈 이벤트 배열은 제거 뒤에도 남는다.
    - 사용자가 설치 뒤에 직접 넣은 hook은 남는다.
    - 사용자가 고친 우리 항목(`isOurs`가 `'modified'`, 예: 명령 뒤에 ` && echo x`를 붙임)은 지우지 않고 계획 `notes`에 적는다.
    - 설치 뒤 `CODEX_HOME`이 바뀌어도 제거는 `install-state.json`에 적힌 원래 경로에서 지운다.
    - `verifyUninstall`은 제거 뒤 `{sameAsBackup:true, remaining:0}`, 우리 항목이 남아 있으면 `remaining`이 그 개수다.
  - `BOM은 읽고, 깨진 JSON은 건드리지 않는다`(Review Focus 3):
    - `\uFEFF{"hooks":{}}`는 정상 처리하고, 쓸 때 BOM은 넣지 않는다.
    - `{"hooks":` 같은 깨진 파일, `{"hooks":[]}`나 `{"hooks":{"Stop":{}}}`처럼 구조가 틀린 파일은 `skip-invalid`이고 내용이 1바이트도 바뀌지 않는다.
  - `한글·공백 경로도 한 번만 들어간다`(Review Focus 4): `scriptPath='C:\\Users\\홍 길동\\AppData\\Local\\BinyAI\\aidash-report.cjs'`이다.
    - 명령은 `node "C:/Users/홍 길동/AppData/Local/BinyAI/aidash-report.cjs" --biny-ai codex Stop`이다.
    - 두 번 설치해도 각 이벤트에 한 번씩만 들어간다.
  - **미리보기 뒤 변경:** dry-run 뒤 설정 파일을 바꾸고 `--install-hooks`를 실행하면 아무것도 쓰지 않고 종료 코드 1, 출력에 `다시 실행`이 있다.
  - 백업: `applyInstall` 뒤에 `backup/`에 원본과 같은 내용의 파일이 있다.
  - dry-run(자식 프로세스 `--install-hooks --dry-run`)은 설정 파일을 바꾸지 않고, 출력에 도구 이름과 `추가`가 있으며 기존 설정의 다른 값(예: `"model"` 값)은 출력에 없다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/hooks-config.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - `isOurs`: 명령이 `hookCommand(<아무 경로>, tool, event)` 형식과 정확히 맞으면 `'exact'`, 표식만 있으면 `'modified'`.
  - 도구별 JSON 구조 차이는 `shape`마다 읽기·쓰기 함수 한 쌍으로 처리한다.
  - 쓸 때는 `JSON.stringify(obj, null, 2) + '\n'`, 임시 파일 → `rename`.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: merge and remove hook entries with exact ownership, backup and dry-run`

### Task 5: 서버: 이벤트를 보낸 기기, 토큰 확인, 기기별 최근 이벤트, 에이전트 파일 제공

**Files:**
- Create: `server/src/agent/routes.ts`, `server/src/db/migrations/005_event_device.sql`, `server/src/events/rateLimit.ts`
- Modify: `server/src/app.ts`, `server/src/auth/routes.ts`(`PUBLIC_PATHS`), `server/src/events/ingest.ts`, `server/src/events/routes.ts`, `server/src/devices/routes.ts`, `server/src/devices/repo.ts`, `server/src/tasks/repo.ts`(`TASK_SELECT`의 기기 이름)
- Test: `server/test/agent-routes.test.ts`, `server/test/ingest.test.ts`, `server/test/db.test.ts`, `server/test/backup.test.ts`

**Interfaces:**
- Consumes: `deviceByToken(db, token)`(기존)
- Produces:
  - 마이그레이션: `alter table agent_events add column device_id integer references devices(id) on delete set null;` + `create index agent_events_device on agent_events(device_id, received_at);`
  - `ingestEvent`가 `agent_events.device_id`에 보낸 기기를 적는다. 늦게 도착하지 않은 이벤트면 `agent_sessions.device_id`도 그 기기로 갱신한다.
  - `TASK_SELECT`의 `device_name`: `left join devices d on d.id = coalesce((select e.device_id from agent_events e where e.task_id = t.id and e.device_id is not null order by e.id desc limit 1), s.device_id)`. 업무마다 마지막으로 이벤트를 보낸 기기, 없으면 세션의 기기.
  - `GET /api/agent/ping`(Bearer 기기 토큰) → `200 { device: { id: number; name: string } }`, 토큰이 없거나 폐기됐으면 `401`, 이벤트와 같은 기기별 분당 120건 제한(넘으면 `429`). `touchDevice`를 부르지 않는다.
  - `recentDeviceEvents(db, deviceId: number, limit: number): { tool: string; toolName: string; event: string; kind: string; at: string; receivedAt: string }[]`. `where e.device_id = ?`, `order by e.received_at desc, e.id desc`.
  - `GET /api/devices/:id/events?limit=5`(로그인 필요) → 위 배열. `limit`은 1~20, 기본 5. 기기가 없으면 404.
- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - **기기 구분:** 기기 A가 `codex`·`session-123`으로 이벤트 2건, 기기 B가 같은 세션 ID로 1건을 보낸다. A의 최근 이벤트는 2건, B는 1건이다. 세션의 `device_id`는 B다. B 이벤트가 더 오래된 `at`으로 늦게 오면 세션의 `device_id`는 A로 남는다.
  - **사용자 동작 제외:** 같은 세션에 `recordUserEvent`로 `title_changed`를 넣어도 A의 최근 이벤트에 나오지 않는다.
  - **정렬:** `at`은 오래됐지만 나중에 받은 이벤트가 맨 앞이다. 응답에 `receivedAt`과 `toolName:'Codex'`가 있다.
  - A 이벤트 7건이면 기본 조회는 5건이다. `limit=50`이면 400.
  - **ping:** 올바른 토큰은 200 `{device:{id, name:'집 PC'}}`, 토큰이 없으면 401, 폐기된 토큰은 401, 121번째 요청은 429. 이벤트 120건 뒤의 ping은 429다. ping 뒤에 기기의 `last_seen_at`은 그대로다.
  - **인증:** 로그인 쿠키 없이 기기 토큰만 있는 ping은 200. 로그인 쿠키만 있고 기기 토큰이 없는 ping은 401. `/api/devices/1/events`는 쿠키 없이 401. `/api/agent/other`는 쿠키 없이 401(공개 경로가 ping 하나뿐).
  - **정적 파일:** `webDir/agent/aidash-report.cjs`를 만들어 두면 `/agent/aidash-report.cjs`가 200이고 `cache-control`이 `public, max-age=0`이다.
  - **업무별 기기 표시:** 기기 A로 업무 1을 끝내고(`UserPromptSubmit` → `Stop` → 화면에서 완료), 같은 세션 ID로 기기 B가 업무 2를 시작하면 업무 1의 `device_name`은 A, 업무 2는 B다. 오피스 자리의 기기는 B다.
  - **마이그레이션:** `db.test.ts`의 마이그레이션 개수 기대값을 `migrations` 폴더의 `.sql` 파일 수로 바꾼다(지금 5). 001~004만 적용한 DB에 이벤트를 넣고 `migrate`하면 005가 적용되고 기존 이벤트의 `device_id`는 `null`, `foreign_key_check`는 비어 있다. 다시 `migrate`해도 개수가 같다.
  - **백업:** 005 이전 형식(이벤트에 `device_id` 없음)의 JSON 백업을 새 DB에 복원하면 성공하고 이벤트의 `device_id`는 `null`이다.
  - **같은 시각:** 같은 세션에 `at`이 같은 `UserPromptSubmit`과 `Stop`을 그 순서로 받으면 업무는 `waiting`이다(같은 시각은 늦은 이벤트로 보지 않음).
  - 나머지 기존 테스트는 그대로 통과한다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent-routes.test.ts test/ingest.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - 기기별 분당 제한 Map은 `server/src/events/rateLimit.ts`의 `deviceLimiter(perMinute)`로 꺼낸다. 이벤트 라우트와 ping 라우트가 같은 인스턴스를 쓴다(`app.ts`에서 만들어 넘김).
  - `PUBLIC_PATHS`에 `'/api/agent/ping'` 하나만 더한다.
- [ ] **Step 4: 실행해 통과를 확인한다.** `cd server && npx vitest run`. 기대: 전부 PASS.
- [ ] **Step 5: 커밋한다.** `Server: event device, agent ping, recent events per device`

### Task 6: PowerShell 설치·제거 스크립트와 Windows CI

**Files:**
- Create: `web/public/agent/install.ps1`, `web/public/agent/uninstall.ps1`, `docs/agent-checksums.md`, `.github/workflows/agent-windows.yml`, `.gitattributes`(`web/public/agent/* -text`)
- Modify: `.github/workflows/image.yml`(스모크: 컨테이너가 내주는 `/agent/*` 세 파일의 sha256이 `docs/agent-checksums.md`와 같은지)
- Test: `server/test/agent/scripts.test.ts`

**Interfaces:**
- Consumes: `aidash-report.cjs` 명령 줄(`--install-hooks [--dry-run]`, `--uninstall-hooks`, `--verify-uninstall`, `--status`), `GET /api/agent/ping`
- Produces: `install.ps1` 첫 부분에 `$ReportSha256 = '<64자리 소문자 hex>'` 한 줄. `docs/agent-checksums.md`에 세 파일의 `` `<sha256>`  <파일 이름> `` 줄.

- [ ] **Step 1: 실패하는 테스트를 쓴다** `scripts.test.ts`.
  - `install.ps1`의 `$ReportSha256` 값이 `aidash-report.cjs`의 sha256과 같다. 어긋나면 메시지 `aidash-report.cjs를 바꿨으면 install.ps1의 $ReportSha256을 갱신하세요`.
  - `docs/agent-checksums.md`의 세 해시가 실제 파일과 같다. 어긋나면 메시지 `docs/agent-checksums.md를 갱신하세요`.
  - 두 스크립트에 토큰을 명령 줄 인수로 받는 `param(` 블록이 없다(토큰은 `Read-Host -AsSecureString`으로만 받음).
  - `install.ps1`에 다음이 모두 들어 있다:
    - `node -v`와 `cmd /c node -v`
    - `$LASTEXITCODE`
    - `/api/agent/ping`, `-MaximumRedirection 0`
    - `https://` 검사와 `localhost` 예외
    - `Get-FileHash`
    - `WindowsIdentity]::GetCurrent().User`, `icacls`, `Get-Acl`, `Translate([Security.Principal.SecurityIdentifier])`, `S-1-5-18`, `S-1-5-32-544`
    - `UTF8Encoding($false)`
    - `--install-hooks --dry-run`
    - `/hooks`(Codex 신뢰 안내), `--flush`(수동 전송 안내)
  - `uninstall.ps1`에 `Test-Path`, `--uninstall-hooks`, `--verify-uninstall`이 들어 있다.
  - 파일이 UTF-8 BOM으로 시작한다. Windows PowerShell 5.1이 한글을 바르게 읽으려면 필요하다.
- [ ] **Step 2: 실행해 실패를 확인한다.** 기대: FAIL.
- [ ] **Step 3: 스크립트를 쓴다.** 설계 5.5·5.6의 순서를 그대로 따른다. 결정 사항:
  - `$ErrorActionPreference='Stop'`, 외부 명령마다 `$LASTEXITCODE` 확인.
  - 서버 주소 기본값은 `https://ai.biny.cloud`(Enter로 그대로).
  - 숨김 입력은 `[Runtime.InteropServices.Marshal]::PtrToStringBSTR`로 평문으로 바꾼 뒤 BSTR을 지운다(`ZeroFreeBSTR`).
  - 권한: `icacls $dir /inheritance:r /grant:r "*${sid}:(OI)(CI)F"` 후 `Get-Acl`의 각 규칙을 `IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value`로 바꿔 현재 사용자 SID, `S-1-5-18`, `S-1-5-32-544` 외 항목이 없는지 확인. 아니면 토큰을 쓰지 않고 끝낸다.
  - `config.json`은 `[IO.File]::WriteAllText($p, $json, [Text.UTF8Encoding]::new($false))`.
  - 이전 `config.json`의 `deviceId`와 새 ping의 기기 ID가 다르면 남은 대기열을 `queue-orphaned`로 옮긴다고 알린다.
  - dry-run 출력을 보여 준 뒤 도구마다 `<도구 이름>에 적용할까요? (y/N)`를 묻고, `y`인 도구만 `--install-hooks --only <slug,...>`로 적용한다(Task 4 명령 줄에 `--only` 추가).
  - 제거 스크립트는 `aidash-report.cjs`가 있을 때만 hook 제거와 `--verify-uninstall`을 돌리고, `config.json`, `queue`, `queue-orphaned`, `state`, `aidash-report.cjs`, `install-state.json`, `pending-install.json`을 지운다. `backup` 폴더 위치는 출력한다. 마지막에 "설정 화면에서 이 기기 토큰을 폐기하세요"를 안내한다.
- [ ] **Step 4: Windows CI를 만든다.** `agent-windows.yml`: `windows-latest`, Node 22, `npm ci`, `cd server && npx vitest run test/agent`, 그리고 Windows PowerShell 5.1 구문 검사(`powershell -NoProfile -Command "[System.Management.Automation.Language.Parser]::ParseFile(...)"`로 두 스크립트의 오류가 0개). 실행 조건은 `web/public/agent/**`, `server/test/agent/**`, 이 파일이 바뀐 push와 pull request.
- [ ] **Step 5: 테스트를 실행한다.** 기대: PASS. push 뒤 `gh api`로 `agent-windows` 실행 결과가 success인지 확인한다. 실패하면 고친다.
- [ ] **Step 6: 커밋한다.** `Agent: PowerShell install and uninstall scripts, checksums, Windows CI`

### Task 7: 설정 화면: 설치 안내와 최근 이벤트

**Files:**
- Modify: `web/src/pages/Settings.tsx`, `web/src/types.ts`
- Test: `web/test/settingsDevices.test.tsx`

**Interfaces:**
- Consumes: `POST /api/devices`(응답의 토큰 원문, 기존), `GET /api/devices/:id/events`, `EVENT_KIND_LABEL`(`web/src/labels.ts`)
- Produces: 화면 문구(정확히):
  - 설치 제목 `이 PC의 PowerShell에 붙여 넣으세요`
  - 명령 `irm <origin>/agent/install.ps1 | iex`(`location.origin`)
  - 확인 후 설치 안내 `먼저 확인하고 설치하려면 (회사 PC 권장)` + 명령 `irm <origin>/agent/install.ps1 -OutFile $env:TEMP\biny-install.ps1; Get-FileHash $env:TEMP\biny-install.ps1` + `해시가 GitHub 저장소의 docs/agent-checksums.md와 같으면 실행하세요`(링크는 `https://github.com/huynsolm/dashboard/blob/main/docs/agent-checksums.md`, 그 아래 `해시가 다르면 설치하지 말고 잠시 뒤 다시 확인하세요`). 제거도 같은 형식의 확인 명령을 함께 보인다
  - 토큰 안내 `설치 중에 이 토큰을 붙여 넣으세요. 이 화면을 닫으면 다시 볼 수 없습니다.`
  - 기기 줄 버튼 `최근 이벤트`, 빈 목록 `아직 받은 이벤트가 없습니다`, 제거 안내 `제거: irm <origin>/agent/uninstall.ps1 | iex`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `api` 모듈을 mock하고 `location.origin`은 `http://localhost:3000`으로 둔다.
  - 기기를 만든 뒤에는 토큰 원문, `irm http://localhost:3000/agent/install.ps1 | iex`, 확인 후 설치 명령, 각 명령의 복사 버튼(`CopyButton`)이 보인다.
  - 기기 줄의 `최근 이벤트`를 누르면 `/api/devices/1/events?limit=5`를 부르고, 받은 이벤트를 `Claude Code · Stop · 응답 끝 · 입력 대기 · <받은 시각>` 형식으로 보인다(`toolName`과 `EVENT_KIND_LABEL`).
  - 빈 응답이면 `아직 받은 이벤트가 없습니다`.
  - 폐기된 기기에는 `최근 이벤트` 버튼이 없다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd web && npx vitest run test/settingsDevices.test.tsx`. 기대: FAIL.
- [ ] **Step 3: 구현한다.** 기존 설정 화면 스타일(`card`, `btn small`)을 따른다.
- [ ] **Step 4: 실행해 통과를 확인한다.** `cd web && npx vitest run && npx tsc --noEmit -p .`. 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Settings: install instructions, token notice, recent events per device`

### Task 8: 마무리: 현장 확인 안내, 결정 기록, 배포 준비

**Files:**
- Create: `docs/stage2-field-check.md`
- Modify: `docs/stage1-implementation-notes.md`("Stage 2" 결정 목록), `docs/integrations.md`(현장 확인 결과를 적을 자리)

- [ ] **Step 1: `docs/stage2-field-check.md`를 쓴다.** 설계 8절의 7단계를 그대로 담는다. 각 단계에 기대 결과와 사용자가 돌려줄 결과를 적는다.
  - 돌려줄 결과(설정 파일 내용·토큰·내부 주소는 보내지 않는다고 명시):
    - 미리보기에 나온 도구별 상태(추가 / 변경 없음 / 건너뜀)
    - 설정의 최근 이벤트가 뜬 도구
    - 두 번째 프롬프트·중단·승인 창 확인 결과
    - 재시작·재부팅 뒤 동작
    - `codex --version`, `codex resume --help` 첫 10줄
    - 체감 속도
    - 제거 후 `--verify-uninstall` 출력(도구별 같음/다름, 남은 항목 수)
  - 문제가 생겼을 때 볼 곳: `%LOCALAPPDATA%\BinyAI\agent.log`(토큰·입력 원문은 기록되지 않음), `--status`, `--flush`.
- [ ] **Step 2: 결정 기록을 추가한다.** 원장의 Ruling을 정리하고, 설계와 다르게 정한 점만 적는다.
- [ ] **Step 3: 전체를 확인한다.** `npm test && npm run build`. 기대: 모두 통과. `web/dist/agent/`에 세 파일이 있다.
- [ ] **Step 4: 커밋하고 push한다.** 커밋 메시지 `Stage 2 notes and field check guide`. `agent-windows` CI가 success인지 확인한다. `main` 병합, 이미지 빌드, Hermes 업데이트는 사용자 승인 뒤에 한다. 이번 배포는 마이그레이션이 있으므로 Hermes 안내서에 DB 백업 확인을 넣는다.

## 이 계획 밖의 후속 작업

- Codex 재개 명령: 현장 확인 6단계의 `codex resume --help` 결과로 형식이 확인되면 `resumeCommandFor`에 추가한다. 테스트는 `codex` + 안전한 ID → 명령 문자열, 위험한 ID → `null`.
- Codex `Interrupt`: 현장 확인에서 `codex --version`이 지원 버전이면 `TOOLS`와 대응표에 `canceled`로 추가한다.
- 현장 확인에서 Codex·Antigravity 설정 형식이 다르게 나오면 Task 4의 `shape`만 고친다.
- 제목 전송: 필요해지면 PC에서 보내기 전에 서버 허용 여부를 확인하는 방식으로 따로 설계한다.
