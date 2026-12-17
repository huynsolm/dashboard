# 2단계 Windows 자동 수집 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 집·회사 Windows PC의 Claude Code·Codex·Antigravity hook이 작은 Node.js 보고 프로그램을 불러, 업무가 대시보드와 AI 오피스에 자동으로 뜨게 한다.

**Architecture:**
- PC 쪽 파일 하나: `aidash-report.cjs`(의존성 없는 Node 단일 파일). 하는 일은 세 가지다.
  - hook 입력을 대기열 폴더에 이벤트 파일로 쓰고 즉시 끝난다.
  - 분리된 전송 프로세스가 대기열을 서버로 보낸다.
  - 도구별 hook 설정을 병합하고 제거한다.
- PowerShell 설치·제거 스크립트는 다운로드, 토큰 숨김 입력, 권한 설정만 하고 나머지는 위 파일에 맡긴다.
- 서버에는 토큰 확인(`/api/agent/ping`), 기기별 최근 이벤트, 정적 파일 제공, 설정 화면 안내만 더한다. DB 마이그레이션은 없다.

**Tech Stack:** 기존 그대로(Fastify 5, better-sqlite3, zod, Vitest / React 19, Vite). 보고 프로그램은 Node 18+ 표준 모듈만(`fs`, `path`, `child_process`, `crypto`, `os`, 전역 `fetch`). 설치 스크립트는 Windows PowerShell 5.1.

**Spec:** `docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md`

## Global Constraints

- 보고 프로그램은 의존성 없는 단일 파일 `web/public/agent/aidash-report.cjs`, Node 18 이상.
- hook으로 불리면 **항상** stdout에 `{}`, 종료 코드 0. stdin은 최대 1초, 64KB.
- hook 명령 형식: `node "<설치폴더, / 구분>/aidash-report.cjs" --biny-ai <도구> <이벤트>`. 표식은 `--biny-ai`.
- 설치 폴더 `%LOCALAPPDATA%\BinyAI\`. 대기열은 `queue\<시각ms 13자리>-<UUID>.json`, 최대 500개.
- 서버로 보내는 필드는 `EventSchema`(`eventId, tool, event, sessionId, remote, branch, at, title, terminationReason`)뿐. 작업 폴더(`cwd`)는 보내지 않는다.
- 제목은 `config.sendTitle`이 켜졌을 때만, 프롬프트 첫 줄 80자.
- Antigravity `PreInvocation`은 `invocationNum === 0`일 때만 보낸다.
- 전송 응답: 200·202 → 지움, 400 → 지우고 기록, 401 → 멈춤, 429·5xx·네트워크 오류 → 멈추고 남김. 요청 제한 10초, git 명령 각 2초.
- 설치 한 줄에는 토큰이 없다: `irm https://ai.biny.cloud/agent/install.ps1 | iex`, 제거: `irm https://ai.biny.cloud/agent/uninstall.ps1 | iex`.
- 모든 화면 문구와 스크립트 안내는 한국어. 공개 저장소에 비밀값·IP 없음.
- DB 마이그레이션 없음. 1단계 인증·CSRF·분당 120건 제한 유지.

## Review Focus

1. **stdin이 닫히지 않는 도구:** 1초 뒤 `{}`로 끝나야 한다. 테스트: Task 2 `stdin이 열린 채여도 1.5초 안에 {}로 끝난다`.
2. **hook 두 개가 거의 동시에 불림**(예: Stop과 Notification): 이벤트가 하나도 사라지면 안 된다. 테스트: Task 3 `전송 중에 새로 들어온 이벤트 파일은 지우지 않는다`.
3. **BOM이 붙었거나 깨진 설정 파일:** BOM은 벗기고 읽는다. 그래도 JSON이 아니면 그 도구는 건너뛰고 파일을 건드리지 않는다. 테스트: Task 4 `BOM은 읽고, 깨진 JSON은 건드리지 않는다`.
4. **한글이나 공백이 든 Windows 사용자 이름**(`C:/Users/홍 길동`): 명령 문자열이 그대로 보존되고, 다시 설치해도 중복되지 않는다. 테스트: Task 4 `한글·공백 경로도 한 번만 들어간다`.
5. **폐기된 토큰:** 401이면 전송을 멈추고 대기열을 남긴다. 다음 호출 때 다시 시도할 뿐 폭주하지 않는다. 테스트: Task 3 `401이면 멈추고 남기며 로그에 토큰 문제를 적는다`.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `web/public/agent/aidash-report.cjs` | hook 입력 처리, 대기열, 전송, 설정 병합·제거, 명령 줄 진입점. `require`로 불리면 함수만 내보내고, 직접 실행되면 `main(process.argv)` |
| `web/public/agent/install.ps1`, `uninstall.ps1` | PC 설치·제거(얇은 PowerShell) |
| `server/test/agent/*.test.ts` | 보고 프로그램 테스트(`createRequire`로 불러옴, 자식 프로세스 실행 테스트 포함) |
| `server/src/agent/routes.ts` | `GET /api/agent/ping` |
| `server/src/devices/routes.ts`, `repo.ts` | `GET /api/devices/:id/events` |
| `web/src/pages/Settings.tsx` | 설치·제거 한 줄, 최근 이벤트 |
| `docs/integrations.md` | 도구별 hook 설정 형식 확인 결과 |
| `docs/stage2-field-check.md` | 사용자 현장 확인 절차 |

---

### Task 1: hook 설정 형식 확인과 도구 정의

**Files:**
- Modify: `docs/integrations.md` (새 절 "2단계: hook 설정 형식")
- Create: `web/public/agent/aidash-report.cjs` (도구 정의 `TOOLS`만)
- Test: `server/test/agent/tools.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ToolDef = {
    slug: 'claude-code' | 'codex' | 'antigravity';
    configPath(home: string, env: Record<string, string | undefined>): string;  // 설정 파일 절대 경로
    events: { name: string; matcher?: string }[];                              // 등록할 이벤트
    shape: 'claude' | 'codex' | 'antigravity';                                 // 설정 JSON 구조 종류
  };
  TOOLS: ToolDef[]   // module.exports.TOOLS
  ```

- [ ] **Step 1: 공식 문서로 세 도구의 hook 설정 JSON 구조를 확인한다.** WebSearch(standard)로 각 공식 문서(`docs/integrations.md`의 출처)를 찾는다. 컨테이너 네트워크에서 문서 사이트가 막혀 있으면 검색 결과 요약을 쓴다. 확인할 것은 다섯 가지다.
  - 이벤트 키 이름
  - matcher 위치
  - command 항목 필드(`type`, `command`, `timeout`)
  - Claude Code `Notification`에서 권한 요청만 고르는 matcher 값
  - Codex의 `CODEX_HOME` 기본 경로
  결과를 `docs/integrations.md`에 도구별 예시 JSON으로 적는다. 확인하지 못한 항목은 "현장 확인 필요"로 표시한다.
- [ ] **Step 2: 실패하는 테스트를 쓴다** `tools.test.ts`.
  - `TOOLS.map(t => t.slug)`는 `['claude-code','codex','antigravity']`와 같다.
  - Claude Code 이벤트 이름 목록은 `['SessionStart','UserPromptSubmit','Notification','Stop','StopFailure','SessionEnd']`다.
  - Codex 이벤트 이름 목록은 `['SessionStart','UserPromptSubmit','PermissionRequest','Stop','SessionEnd']`다.
  - Antigravity 이벤트 이름 목록은 `['PreInvocation','Stop']`이다.
  - 모든 이벤트가 `server/src/events/mapping.ts`의 `mapEvent(slug, name, {})`에서 `'other'`가 아니다(대응표와 일치).
  - `configPath`:
    - `configPath('C:/Users/a', {})`는 Claude Code `C:/Users/a/.claude/settings.json`, Codex `C:/Users/a/.codex/hooks.json`, Antigravity `C:/Users/a/.gemini/config/hooks.json`을 준다.
    - Codex에 `{CODEX_HOME:'D:/cx'}`를 주면 `D:/cx/hooks.json`을 준다.
- [ ] **Step 3: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/tools.test.ts`. 기대: 파일이나 `TOOLS`가 없어서 FAIL.
- [ ] **Step 4: `TOOLS`를 구현한다.** Step 1 결과를 반영한다. 파일 끝은 `if (require.main === module) main(process.argv)` 형태다(`main`은 Task 2에서 채운다).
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
  type Config = { server: string; token: string; sendTitle: boolean };
  type QueueItem = { eventId: string; tool: string; event: string; sessionId: string; at: string;
                     cwd?: string; title?: string; terminationReason?: string; remote?: string; branch?: string };
  buildEvent(tool: string, event: string, input: unknown, config: Config, now: Date, uuid: () => string): QueueItem | null
  enqueue(dir: string, item: QueueItem): string          // 쓴 파일 경로. queue/<at ms 13자리>-<eventId>.json, 임시 이름 → rename
  appDir(env): string                                     // %LOCALAPPDATA%/BinyAI, 테스트는 BINY_AI_DIR로 바꿈
  main(argv: string[]): Promise<void>                     // '--biny-ai <tool> <event>' 경로: stdin → buildEvent → enqueue → spawnFlush → '{}' 출력
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `hook.test.ts`.
  - **`buildEvent`:**
    - Claude Code `UserPromptSubmit`, 입력 `{session_id:'s1', cwd:'C:/w', prompt:'첫 줄\n둘째'}`, `sendTitle:false`
      → `{tool:'claude-code', event:'UserPromptSubmit', sessionId:'s1', cwd:'C:/w'}`이고 `title` 없음. `eventId`는 주입한 uuid, `at`은 now ISO.
    - 같은 입력에 `sendTitle:true` → `title:'첫 줄'`. 81자 프롬프트는 80자로 자른다.
    - Antigravity `PreInvocation`, `{conversationId:'c1', workspacePaths:['C:/p'], invocationNum:0}` → `sessionId:'c1'`, `cwd:'C:/p'`.
    - Antigravity `PreInvocation`에 `invocationNum:2` → `null`.
    - Antigravity `Stop`, `{conversationId:'c1', terminationReason:'ERROR'}` → `terminationReason:'ERROR'`.
    - 세션 ID가 없는 입력, 문자열 입력, `null` → `null`.
  - **`enqueue`:**
    - 파일 이름이 `/^\d{13}-[0-9a-f-]{36}\.json$/`이다.
    - 내용을 다시 읽으면 같은 객체다.
    - 디렉터리 안에 `.tmp` 파일이 남지 않는다.
  - **자식 프로세스 실행** (`node aidash-report.cjs --biny-ai claude-code Stop`, env `BINY_AI_DIR=<임시폴더>`, config 파일 미리 작성, 서버 주소는 닫힌 포트):
    - stdin에 `{"session_id":"s1","cwd":"/tmp"}`를 쓰고 닫으면 stdout이 정확히 `{}`, 종료 코드 0, `queue/` 파일 1개.
    - config가 없으면 `{}`, 종료 코드 0, `agent.log`에 기록이 남고 대기열 파일은 0개.
    - `stdin이 열린 채여도 1.5초 안에 {}로 끝난다`(Review Focus 1): stdin을 닫지 않아도 1500ms 안에 끝나고 stdout은 `{}`.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/hook.test.ts`. 기대: 함수가 없어서 FAIL.
- [ ] **Step 3: 구현한다.**
  - stdin 읽기는 `setTimeout` 1000ms와 64KB 상한 중 먼저 오는 쪽에서 끝낸다.
  - `spawnFlush`는 `spawn(process.execPath, [__filename, '--flush'], { detached: true, stdio: 'ignore', windowsHide: true }).unref()`.
  - 모든 예외는 `log(dir, msg)`로 기록하고 삼킨다. `log`는 256KB를 넘으면 뒤쪽 128KB만 남긴다.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: hook input to queue file, always exits with {}`

### Task 3: 전송 프로세스

**Files:**
- Modify: `web/public/agent/aidash-report.cjs`
- Test: `server/test/agent/flush.test.ts`

**Interfaces:**
- Consumes: `QueueItem`, `Config`, `enqueue`
- Produces:
  ```ts
  type FlushDeps = { fetch: typeof fetch; git(cwd: string, args: string[]): string | null; now(): number };
  flush(dir: string, config: Config, deps: FlushDeps): Promise<{ sent: number; dropped: number; stoppedBy: null | 401 | 'retry' }>
  stripCredentials(remote: string): string   // 'https://user:tok@github.com/a/b.git' → 'https://github.com/a/b.git'
  // '--flush' 진입점은 실제 fetch와 execFileSync('git', ['-C', cwd, ...], {timeout:2000})로 flush를 부른다
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `flush.test.ts`. 가짜 `fetch`로 요청을 기록하고 상태 코드를 정해 준다.
  - **보내는 내용:**
    - 대기열 2개 → 202,202면 `sent:2`, 폴더가 빈다.
    - 요청은 파일 이름순으로 간다.
    - 헤더는 `authorization: Bearer <token>`, `content-type: application/json`.
    - URL은 `<server>/api/events`.
  - 본문 키는 `['eventId','tool','event','sessionId','at','remote','branch']`의 부분집합(+`title`, `terminationReason`)이고 `cwd`는 없다.
  - **git 정보:**
    - `git`이 `remote get-url origin`에 `https://u:t@github.com/a/b.git`, `rev-parse --abbrev-ref HEAD`에 `feat/x`를 주면 본문은 `remote:'https://github.com/a/b.git'`, `branch:'feat/x'`이다.
    - git이 `null`을 주면 두 필드가 없다.
  - **응답 코드별 처리:**
    - 400 → 그 파일은 지워지고 `dropped:1`, 다음 파일은 계속 보낸다.
    - `401이면 멈추고 남기며 로그에 토큰 문제를 적는다`(Review Focus 5): 첫 요청이 401 → `stoppedBy:401`, 파일 2개 그대로, `agent.log`에 `토큰`이 들어 있다.
    - 429 / 503 / fetch가 throw → `stoppedBy:'retry'`, 남은 파일 그대로. 다음 flush에서 **같은 eventId**로 다시 간다.
  - **대기열 관리:**
    - 501개를 넣고 flush → 가장 오래된 1개는 보내지 않고 지운다(`dropped`에 포함).
    - 잠금: `flush.lock`이 60초 안에 만들어졌으면 아무것도 보내지 않는다(`sent:0`). 61초 지난 잠금은 무시하고 보낸다. 끝나면 잠금 파일이 없다.
    - `전송 중에 새로 들어온 이벤트 파일은 지우지 않는다`(Review Focus 2): 가짜 fetch 안에서 `enqueue`로 새 파일을 만들면, flush가 끝난 뒤 그 새 파일이 남아 있다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/flush.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - 시작할 때 목록을 한 번 읽고(정렬), 그 목록에 든 파일만 처리한다. 성공한 파일은 `unlink`로 지운다. 다른 파일을 다시 쓰지 않는다.
  - git 정보를 채운 항목은 그 파일만 임시 이름에 쓰고 이름을 바꿔 교체한다.
  - fetch에는 `AbortSignal.timeout(10000)`을 쓴다.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: flush queue with retry, 401 stop, 500 cap and lock`

### Task 4: hook 설정 병합·제거

**Files:**
- Modify: `web/public/agent/aidash-report.cjs`
- Test: `server/test/agent/hooks-config.test.ts`

**Interfaces:**
- Consumes: `TOOLS`, `ToolDef.shape`
- Produces:
  ```ts
  hookCommand(scriptPath: string, tool: string, event: string): string   // node "<scriptPath, \ → />" --biny-ai <tool> <event>
  type ToolPlan = { tool: string; path: string; status: 'skip-missing' | 'skip-invalid' | 'unchanged' | 'change'; before: string | null; after: string | null };
  planInstall(home: string, env, scriptPath: string): ToolPlan[]          // 설정 폴더가 없으면 skip-missing
  applyInstall(plans: ToolPlan[], appDir: string, now: Date): void        // backup/<tool>-<YYYYMMDD-HHmmss>.json 백업 후 쓰기, install-state.json 기록({tool:{existed:boolean, backup:string|null}})
  planUninstall(home: string, env, appDir: string): ToolPlan[]
  applyUninstall(plans: ToolPlan[]): void                                 // 설치 전 파일이 없었고 결과가 {}면 파일 삭제
  // 명령 줄: --install-hooks [--dry-run], --uninstall-hooks [--dry-run]. dry-run은 도구별 상태와 추가·삭제될 명령을 한국어로 출력
  ```

- [ ] **Step 1: 실패하는 테스트를 쓴다** `hooks-config.test.ts`. 임시 홈 폴더를 쓴다.
  - **설치:**
    - 빈 `.claude/`에 설치하면 `settings.json`의 6개 이벤트마다 명령이 하나씩 들어간다. 명령에는 `--biny-ai claude-code <이벤트>`가 있다.
    - `Notification` 항목에는 Task 1에서 확인한 matcher가 있다.
    - 기존 hook이 있으면 원래 항목은 그대로 앞에 남고, 우리 항목만 뒤에 붙는다. 다른 최상위 키(`model` 등)도 그대로다.
  - **다시 설치해도 중복되지 않는다:**
    - 다시 설치하면 상태가 `unchanged`이고 파일 내용이 같다.
    - `scriptPath`가 바뀐 채로 다시 설치하면 우리 항목의 명령만 새 경로로 바뀌고, 개수는 그대로다.
  - **제거하면 원래대로:**
    - 설치 후 제거하면 `JSON.parse` 결과가 설치 전 원본과 깊게 같다(`toEqual`).
    - 원본이 없던 경우에는 파일이 지워진다.
    - 사용자가 설치 뒤에 직접 넣은 hook은 남는다.
  - `BOM은 읽고, 깨진 JSON은 건드리지 않는다`(Review Focus 3):
    - `\uFEFF{"hooks":{}}`는 정상 처리하고, 쓸 때 BOM은 넣지 않는다.
    - `{"hooks":` 같은 깨진 파일은 `skip-invalid`이고 내용이 1바이트도 바뀌지 않는다.
  - `한글·공백 경로도 한 번만 들어간다`(Review Focus 4): `scriptPath='C:\\Users\\홍 길동\\AppData\\Local\\BinyAI\\aidash-report.cjs'`이다.
    - 명령은 `node "C:/Users/홍 길동/AppData/Local/BinyAI/aidash-report.cjs" --biny-ai codex Stop`이다.
    - 두 번 설치해도 각 이벤트에 한 번씩만 들어간다.
  - 백업: `applyInstall` 뒤에 `backup/`에 원본과 같은 내용의 파일이 있고, `install-state.json`이 맞다.
  - dry-run(자식 프로세스 `--install-hooks --dry-run`)은 파일을 바꾸지 않고, 출력에 도구 이름과 `추가`가 들어 있다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent/hooks-config.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - 우리 항목은 명령 문자열에 ` --biny-ai `가 들어 있는 것으로 알아본다.
  - 도구별 JSON 구조 차이는 `shape`마다 읽기·쓰기 함수 한 쌍으로 처리한다.
  - 쓸 때는 `JSON.stringify(obj, null, 2) + '\n'`.
- [ ] **Step 4: 실행해 통과를 확인한다.** 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Agent: merge and remove hook entries with marker, backup and dry-run`

### Task 5: 서버: 토큰 확인, 기기별 최근 이벤트, 에이전트 파일 제공

**Files:**
- Create: `server/src/agent/routes.ts`
- Modify: `server/src/app.ts`, `server/src/events/routes.ts`(기기별 분당 제한을 함께 쓰도록 꺼내기), `server/src/devices/routes.ts`, `server/src/devices/repo.ts`
- Test: `server/test/agent-routes.test.ts`

**Interfaces:**
- Consumes: `deviceByToken(db, token)`(기존)
- Produces:
  - `GET /api/agent/ping`(Bearer 기기 토큰) → `200 { device: string }`, 토큰이 없거나 폐기됐으면 `401`, 이벤트와 같은 기기별 분당 120건 제한(넘으면 `429`). 로그인·CSRF 불필요.
  - `recentDeviceEvents(db, deviceId: number, limit: number): { tool: string; event: string; kind: string; at: string }[]`. `agent_events` ⨝ `agent_sessions`(device_id), `at` 내림차순.
  - `GET /api/devices/:id/events?limit=5`(로그인 필요) → 위 배열. `limit`은 1~20, 기본 5. 기기가 없으면 404.
- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - ping: 올바른 토큰은 200 `{device:'집 PC'}`, 토큰이 없으면 401, 폐기된 토큰은 401, 121번째 요청은 429.
  - 이벤트 120건과 ping은 **같은 한도**를 쓴다. 이벤트 120건 뒤의 ping은 429다.
  - 로그인 쿠키 없이 ping은 200(기기 토큰만 있으면 됨). `/api/devices/1/events`는 401.
  - 기기 A 이벤트 7건과 기기 B 이벤트 1건을 넣으면, A의 기본 조회는 5건이고 최신순이며 B 이벤트는 없다. `limit=50`이면 400.
  - 정적 파일: `webDir/agent/aidash-report.cjs`를 만들어 두면 `/agent/aidash-report.cjs`가 200이고 `cache-control`이 `public, max-age=0`이다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd server && npx vitest run test/agent-routes.test.ts`. 기대: FAIL.
- [ ] **Step 3: 구현한다.**
  - 기기별 분당 제한 Map은 `server/src/events/rateLimit.ts`의 `deviceLimiter(perMinute)`로 꺼낸다.
  - 이벤트 라우트와 ping 라우트가 같은 인스턴스를 쓴다(`app.ts`에서 만들어 넘김).
- [ ] **Step 4: 실행해 통과를 확인한다.** `cd server && npx vitest run`. 기대: 전부 PASS.
- [ ] **Step 5: 커밋한다.** `Server: agent ping, recent events per device, shared device rate limit`

### Task 6: PowerShell 설치·제거 스크립트

**Files:**
- Create: `web/public/agent/install.ps1`, `web/public/agent/uninstall.ps1`
- Test: `server/test/agent/scripts.test.ts`

**Interfaces:**
- Consumes: `aidash-report.cjs` 명령 줄(`--install-hooks [--dry-run]`, `--uninstall-hooks`), `GET /api/agent/ping`
- Produces: `install.ps1` 첫 부분에 `$ReportSha256 = '<64자리 소문자 hex>'` 한 줄

- [ ] **Step 1: 실패하는 테스트를 쓴다** `scripts.test.ts`.
  - `install.ps1`의 `$ReportSha256` 값이 `aidash-report.cjs` 파일의 sha256과 같다. 어긋나면 메시지 `aidash-report.cjs를 바꿨으면 install.ps1의 $ReportSha256을 갱신하세요`.
  - 두 스크립트에 토큰을 명령 줄 인수로 받는 `param(` 블록이 없다(토큰은 `Read-Host -AsSecureString`으로만 받음, 문자열 검사).
  - `install.ps1`에 다음이 모두 들어 있다:
    - `node -v`
    - `/api/agent/ping`
    - `Get-FileHash`
    - `icacls`
    - `--install-hooks --dry-run`
    - `/hooks`(Codex 신뢰 안내)
  - `uninstall.ps1`에 `--uninstall-hooks`가 들어 있다.
  - 파일이 UTF-8 BOM으로 시작한다. Windows PowerShell 5.1이 한글을 바르게 읽으려면 필요하다.
- [ ] **Step 2: 실행해 실패를 확인한다.** 기대: FAIL.
- [ ] **Step 3: 스크립트를 쓴다.** 설계 5.5·5.6의 순서를 그대로 따른다. 결정 사항:
  - `$ErrorActionPreference='Stop'`.
  - 서버 주소 기본값은 `https://ai.biny.cloud`(Enter로 그대로).
  - 숨김 입력은 `[Runtime.InteropServices.Marshal]::PtrToStringBSTR`로 평문으로 바꾼 뒤 BSTR을 지운다(`ZeroFreeBSTR`).
  - 권한: `icacls $dir /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F"`.
  - `config.json`은 UTF-8(BOM 없음)으로 쓴다.
  - dry-run 출력을 보여 준 뒤 `적용할까요? (y/N)`를 묻는다.
  - 제거 스크립트는 hook을 지운 뒤 `config.json`, `queue`, `aidash-report.cjs`, `install-state.json`을 지운다. `backup` 폴더 위치는 출력한다. 마지막에 "설정 화면에서 이 기기 토큰을 폐기하세요"를 안내한다.
- [ ] **Step 4: 구문 검사.**
  - `pwsh`를 쓸 수 있으면(`packages.microsoft.com`에서 설치 가능) 다음을 실행한다. 기대 출력: `ok`.
    ```bash
    pwsh -NoProfile -Command "\$null=[scriptblock]::Create((Get-Content -Raw web/public/agent/install.ps1)); \$null=[scriptblock]::Create((Get-Content -Raw web/public/agent/uninstall.ps1)); 'ok'"
    ```
  - 설치할 수 없으면 원장에 Ruling으로 남기고, 현장 확인에서 검증한다.
- [ ] **Step 5: 테스트를 실행한다.** 기대: PASS.
- [ ] **Step 6: 커밋한다.** `Agent: PowerShell install and uninstall scripts with sha256 pin`

### Task 7: 설정 화면: 설치 안내와 최근 이벤트

**Files:**
- Modify: `web/src/pages/Settings.tsx`, `web/src/types.ts`
- Test: `web/test/settingsDevices.test.tsx`

**Interfaces:**
- Consumes: `POST /api/devices`(응답의 토큰 원문, 기존), `GET /api/devices/:id/events`
- Produces: 화면 문구(정확히):
  - 설치 한 줄 제목 `이 PC의 PowerShell에 붙여 넣으세요`
  - 명령 `irm https://ai.biny.cloud/agent/install.ps1 | iex`(현재 사이트 주소 `location.origin` 사용)
  - 토큰 안내 `설치 중에 이 토큰을 붙여 넣으세요. 이 화면을 닫으면 다시 볼 수 없습니다.`
  - 기기 줄 버튼 `최근 이벤트`, 빈 목록 `아직 받은 이벤트가 없습니다`, 제거 안내 `제거: irm <origin>/agent/uninstall.ps1 | iex`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `api` 모듈을 mock하고 `location.origin`은 `http://localhost:3000`으로 둔다.
  - 기기를 만든 뒤에는 다음이 보인다.
    - 토큰 원문
    - `irm http://localhost:3000/agent/install.ps1 | iex`
    - 두 명령의 복사 버튼(`CopyButton`)
  - 기기 줄의 `최근 이벤트`를 누르면 `/api/devices/1/events?limit=5`를 부르고, 받은 이벤트를 `Claude Code · Stop · 응답 대기 · <시각>` 형식으로 보인다. 종류 표시는 기존 상태 라벨을 쓴다.
  - 빈 응답이면 `아직 받은 이벤트가 없습니다`.
  - 폐기된 기기에는 `최근 이벤트` 버튼이 없다.
- [ ] **Step 2: 실행해 실패를 확인한다.** `cd web && npx vitest run test/settingsDevices.test.tsx`. 기대: FAIL.
- [ ] **Step 3: 구현한다.** 기존 설정 화면 스타일(`card`, `btn small`)을 따른다.
- [ ] **Step 4: 실행해 통과를 확인한다.** `cd web && npx vitest run && npx tsc --noEmit -p .`. 기대: PASS.
- [ ] **Step 5: 커밋한다.** `Settings: install one-liner, token notice, recent events per device`

### Task 8: 마무리: 현장 확인 안내, 결정 기록, 배포 준비

**Files:**
- Create: `docs/stage2-field-check.md`
- Modify: `docs/stage1-implementation-notes.md`("Stage 2" 결정 목록), `docs/integrations.md`(현장 확인 결과를 적을 자리)

- [ ] **Step 1: `docs/stage2-field-check.md`를 쓴다.** 설계 8절의 6단계를 그대로 담는다. 각 단계에 기대 결과와 사용자가 돌려줄 결과를 적는다.
  - 돌려줄 결과:
    - 미리보기 출력
    - 설정의 최근 이벤트
    - `codex resume --help` 첫 10줄
    - 체감 속도
    - 제거 후 `git diff --no-index <백업> <설정 파일>` 결과
  - 문제가 생겼을 때 볼 곳: `%LOCALAPPDATA%\BinyAI\agent.log`(토큰은 기록되지 않음).
- [ ] **Step 2: 결정 기록을 추가한다.** 원장의 Ruling을 정리하고, 설계와 다르게 정한 점만 적는다.
- [ ] **Step 3: 전체를 확인한다.** `npm test && npm run build`. 기대: 모두 통과. `web/dist/agent/`에 세 파일이 있다.
- [ ] **Step 4: 커밋하고 push한다.** 커밋 메시지 `Stage 2 notes and field check guide`. `main` 병합, 이미지 빌드, Hermes 업데이트는 사용자 승인 뒤에 한다.

## 이 계획 밖의 후속 작업

- Codex 재개 명령: 현장 확인 5단계의 `codex resume --help` 결과로 형식이 확인되면, `resumeCommandFor`에 추가한다. 테스트는 `codex` + 안전한 ID → 명령 문자열, 위험한 ID → `null`.
- 현장 확인에서 Codex·Antigravity 설정 형식이 다르게 나오면 Task 4의 `shape`만 고친다.
