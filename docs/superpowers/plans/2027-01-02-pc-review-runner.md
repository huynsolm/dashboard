# PC 검수 실행기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PC에서 `review.ps1 <요청문>` 한 줄을 실행하면 Codex CLI와 Gemini CLI가 검수합니다. 결과는 공개 금지 값 검사를 거쳐 `review-results` 브랜치에 올라가고, Claude가 그 브랜치에서 결과를 읽습니다. 사람이 붙여넣을 필요가 없어집니다.

**Architecture:**
- `scripts/review/` 아래 CommonJS 모듈 5개, 자체 시험용 가짜 CLI 하나, 얇은 PowerShell 입구 하나로 만듭니다. 작업은 10개입니다.
  - 판단만 하는 순수 함수: `lib.cjs`, `scan.cjs`
  - 외부 프로세스를 다루는 모듈: `git.cjs`, `agents.cjs`
  - 흐름: `runner.cjs`
- 테스트가 가짜 CLI, 가짜 확인 함수, 임시 경로를 끼워 넣을 수 있도록, 흐름은 `main(argv, deps)` 하나에 모읍니다.
- 서버, 웹, PC 보고 프로그램(`web/public/agent/*`)은 바꾸지 않습니다.

**Tech Stack:**
- Node 22 내장 모듈만 씁니다. 새 의존성은 없습니다: `child_process`, `fs`, `path`, `os`, `crypto`, `net`, `readline`.
- 테스트는 기존 서버 Vitest(TZ=UTC)에 `server/test/review/*.test.ts`로 붙입니다. `.cjs`는 `createRequire`로 불러옵니다. 기존 `server/test/agent/helpers.ts`와 같은 방식입니다.
- CI는 `.github/workflows/agent-windows.yml`에서 Windows, PowerShell 5.1과 7로 돌립니다.

**Spec:** `docs/superpowers/specs/2027-01-01-pc-review-runner-design.md` (3차 최종 확인 반영, 79350b6). 절 번호(예: 설계 5.3-7)는 설계서를 가리킵니다. "5.3-7"은 5.3절 7단계라는 뜻입니다.

## Global Constraints

- **공개 저장소:** 코드, 테스트, 예시 설정, 문서, 커밋 메시지에 실명, 회사명, 서버 IP·내부 주소, 실제 토큰을 쓰지 않습니다.
  - 테스트에 쓰는 금지 값은 모두 합성합니다. 예: IP는 문서용이 아닌 `10.20.30.40`, 토큰은 `biny_` 뒤에 `A`를 24개 붙인 것.
- **바꾸지 않는 것:** `server/src/**`, `web/**`, 기존 테스트의 단언
  - 워크플로는 `agent-windows.yml`에 단계와 경로를 **더하기만** 합니다.
- **실행 인자:** 외부 명령은 모두 인자 배열로 실행합니다.
  - `shell: true` 금지
  - 문자열을 이어 붙여 명령을 만들지 않음
  - `--dangerously-bypass-approvals-and-sandbox` 문자열은 코드 어디에도 없어야 함
- **출력 파일:** 결과 Markdown과 JSON은 BOM 없는 UTF-8과 LF로 씁니다. `review.ps1`만 UTF-8 BOM으로 저장합니다.
- **이 계획에서 쓰는 값 (설계 그대로)**

  | 항목 | 값 |
  |---|---|
  | 기본 작업 브랜치 | `claude/bold-mccarthy-pqbsjw` |
  | 결과 브랜치 | `review-results` |
  | 요청문 경로 정규식 | `^docs/review-request-[A-Za-z0-9._-]+\.md$` |
  | 결과 폴더 | `reviews/<UTC YYYYMMDD-HHMMSS>-<커밋 7자리>-<요청문 이름에서 review-request- 와 .md 를 뺀 것>`, 중복 시 `-2`, `-3` |
  | 제한 시간 | AI 한쪽 30분, 복제 5분, 사전 시험 실행 2분, 종료 대기 10초 |
  | push 재시도 | non-fast-forward일 때 최대 3번 |
  | 고정 작성자 | `BINY Review Runner` / `review-runner@users.noreply.invalid` |
  | 커밋 메시지 | `review: <폴더 이름>` |
  | 임시 루트 | `%TEMP%\biny-review\<실행 ID>\` (테스트에서는 주입) |
  | PC 보관 루트 | `%LOCALAPPDATA%\BinyAI\` 아래 `review.config.json`, `review-runs\`, `review-pending\` |
  | 보관 기간 | 임시 폴더 24시간, `review-runs`·`review-pending` 30일 |
  | Gemini `-p` 문장 | `Follow the instructions given on standard input.` |
  | 지운 환경변수 | `OPENAI_API_KEY`, `CODEX_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES` |
  | AI 상태 | `ok`, `not_requested`, `cli_missing`, `cli_unsupported`, `auth_unverified`, `auth_expired`, `quota`, `timeout`, `invalid_output`, `failed` |
  | 인증 이유 코드 | `status_unreadable`, `unsupported_method`, `conflict`, `config_unparsable`, `other_provider` |
  | 게시 상태 | `published`, `not_published`, `unknown`, `blocked`, `cancelled`, `push_denied`, `pending` |
  | 종료 코드 | 0 성공, 1 AI 일부·전부 실패, 2 금지 값, 3 push 실패, 4 확인 거절, 5 실행 전 중단, 6 정리 실패, 130 사용자 중단 |

- **화면 문구(설계 그대로):**
  - 완료: `완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.`
  - 예전 형식: `이 요청문에는 실행기용 판정 줄이 없습니다`
  - 재실행: `이전 커밋 기준으로 다시 검수합니다`
  - 정리 실패 예시: `검수 결과 게시 완료` / `정리 실패로 임시 사본 1개가 남았습니다` / `다시 게시할 필요는 없습니다`

## Review Focus

테스트가 다루지 않는 것 가운데, 실제 사용에서 문제가 되기 쉬운 것입니다. 각 줄에 해당하는 테스트를 담당 작업에 넣었습니다.

1. **한글이나 공백이 든 Windows 사용자 이름:** 경로 바꾸기가 `C:\Users\홍 길동\…` 꼴도 `<사용자폴더>`로 바꾸고, 바꾼 뒤 남은 것이 없어야 합니다. → 작업 2 `replaces user folder with spaces and Hangul`
2. **Gemini 표준 출력 앞에 붙은 안내 줄:** JSON 앞에 "Loaded cached credentials." 같은 줄이 붙은 경우입니다. 설계대로 `invalid_output`으로 판정하고, 이유 코드 `json_prefix`를 로컬 로그에 남겨 현장 확인에서 바로 보이게 합니다. → 작업 4 `gemini stdout with leading notice is invalid_output with json_prefix`
3. **아주 긴 답(2MB):** 금지 값 검사가 잘리지 않고, 2초 안에 끝나며, 파일 끝에 있는 금지 값도 찾아야 합니다. → 작업 2 `scans a 2MB answer to the end within 2s`
4. **같은 초에 끝난 두 실행, 그리고 `-10` 이상의 접미사:** 이름이 겹치지 않고 숫자 순서로 다음 번호를 고릅니다. 예: `-9` 다음은 `-10`. → 작업 1 `nextFreeName picks -10 after -9`
5. **한글 지시문의 표준 입력 왕복:** 가짜 CLI가 받은 바이트의 SHA-256이 지시문 UTF-8 바이트와 같아야 합니다. Windows CI에서도 같아야 합니다. → 작업 4 `stdin receives exact UTF-8 bytes of the Korean prompt`

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `scripts/review/lib.cjs` | 인자 해석, 경로 정규화, 트리 항목 판정, 판정값 추출·답 판정, 폴더 이름, 게시 파일 목록, `run.json` 생성, 설정 검증, 정리 대상 판정 |
| `scripts/review/scan.cjs` | 사용자 폴더 경로 바꾸기, 공개 금지 값 검사(설계 5.5 표) |
| `scripts/review/git.cjs` | git 실행 환경 두 가지, 기준 커밋 확정, 요청문 읽기, 검수용 사본, 게시 준비·커밋·검증·push·게시 여부 확인 |
| `scripts/review/agents.cjs` | CLI 실행 파일 찾기, 인증 판정, AI별 실행 인자, 자식 환경, 실행(제한 시간·트리 종료), 결과 판정 |
| `scripts/review/runner.cjs` | `main(argv, deps)`: 일반 실행, `-Rerun`, `-Publish`, `-Check`, `-SelfTest`. 확인, 보관, 실행 기록, 종료 절차, 예전 폴더 정리, 종료 코드. Task 5–9가 나눠 만듭니다 |
| `scripts/review/selftest-agent.cjs` | `-SelfTest`용 축소판 가짜 CLI. 실행기와 함께 배포합니다 |
| `scripts/review/review.ps1` | Node 확인, 인자 전달, 종료 코드 반환 |
| `scripts/review/review.config.example.json`, `scripts/review/README.md` | 예시 설정, 사용법, Claude 쪽 절차 |
| `server/test/review/helpers.ts` | 모듈 불러오기, 임시 폴더, 임시 git 저장소(원격 bare 포함), 가짜 CLI 만들기 |
| `server/test/review/fixtures/fake-agent.cjs` | 가짜 CLI. `FAKE_MODE` 환경변수로 동작을 바꿉니다 |
| `server/test/review/runner-helpers.ts` | 흐름 시험 공통 도우미(`makeDeps` 등) |
| `server/test/review/*.test.ts` | 작업별 테스트 |
| `.github/workflows/agent-windows.yml` | 경로 조건, Windows Vitest, PowerShell 5.1 구문 검사, 5.1·7 `-SelfTest` |
| `docs/review-runner-field-check.md` | 설계 7절 현장 확인 목록 |

---

### Task 1: 순수 판단 함수 (`lib.cjs`)

**Files:**
- Create: `scripts/review/lib.cjs`
- Create: `server/test/review/helpers.ts`
- Test: `server/test/review/lib.test.ts`

**Interfaces:**
- Produces (모두 `module.exports`):
  - `parseArgs(argv: string[]) -> { mode: 'run'|'rerun'|'publish'|'check'|'selftest', request?: string, only?: 'codex'|'gemini', runId?: string } | { error: string }`
    - PowerShell 입구가 넘기는 형태(`-Only`, `-Rerun`, `-Publish`, `-Check`, `-SelfTest`)를 받습니다. 대소문자는 구분하지 않습니다.
    - 허용 조합은 설계 5.3-1 그대로입니다. `-Rerun`에는 `-Only`가 필수이고 요청문은 받지 않습니다. `-SelfTest`와 `-Check`은 다른 인자와 함께 쓸 수 없습니다.
  - `isUuid(s: string) -> boolean`
  - `normalizeRequestPath(p: string) -> string | null`: 앞의 `./`·`.\`를 떼고 `\`를 `/`로 바꾼 뒤, 정규식에 맞으면 그 값을, 아니면 `null`을 돌려줍니다. 정규식 외에 두 가지를 더 봅니다. `review-request-`와 `.md` 사이 이름에 `..`(연속된 점)이 있으면 거부하고, 영문이나 숫자가 하나도 없어도 거부합니다.
  - `checkTreeEntry(lsTreeLine: string) -> { ok: true, blob: string } | { ok: false, reason: 'not_blob'|'bad_mode'|'missing' }`: 모드 `100644`·`100755`만 허용합니다.
  - `extractAllowedVerdicts(requestText: string) -> string[] | null`: `## 답변 형식` 절의 첫 코드 블록에서 `- 판정: a / b / c` 줄을 찾습니다. 없으면 `null`입니다.
  - `judgeAnswer(answer: string, allowed: string[]) -> { ok: true, verdict: string } | { ok: false, reason: 'empty'|'no_verdict'|'multiple_verdicts'|'not_allowed' }`: 설계 5.3-5의 정규화와 정확히 같은지 비교합니다.
  - `folderBaseName(finishedAt: Date, commit: string, requestPath: string) -> string`: `reviews/` 접두사는 붙이지 않습니다.
  - `nextFreeName(base: string, existing: string[]) -> string`: 접미사는 숫자로 비교합니다.
  - `publishFileList(states: { codex: AiState, gemini: AiState }) -> string[]`: `ok`인 AI의 `.md`와 `run.json`을 정렬해 돌려줍니다. `ok`가 없으면 `[]`입니다.
  - `buildRunJson(input: RunInfo) -> string`: 키 순서를 고정하고, 2칸 들여쓰기에 끝 줄바꿈을 붙입니다. 자기 해시는 넣지 않습니다.
    ```
    RunInfo = { runId, rerunOf: string|null, commit, workBranch, requestPath,
      requestSha256, startedAt, finishedAt, runnerVersion,
      agents: { codex: AgentRecord, gemini: AgentRecord },
      files: string[], answerSha256: { 'codex.md'?: string, 'gemini.md'?: string } }
    AgentRecord = { state, reason: string|null, seconds: number|null, cliVersion: string|null, model: string|null }
    ```
  - `sha256(buf: Buffer|string) -> string`
  - `validateConfig(obj: unknown) -> { ok: true, config: Config } | { ok: false, reason: string }`
    ```
    Config = { workBranch: string (기본 'claude/bold-mccarthy-pqbsjw'), timeoutMinutes: number (기본 30),
      forbiddenTerms: string[] (필수, 비어 있으면 안 됨, 항목마다 trim 뒤 비어 있으면 안 됨),
      forbiddenHosts: string[], forbiddenLinkHosts: string[], allowedValues: string[],
      publicHosts: string[], confirmBeforePublish: boolean (기본 true), useIgnoreUserConfig: boolean (기본 false) }
    ```
  - `cleanupEligible(kind: 'temp'|'preview'|'pending'|'record', entry: { name, isSymlink, isDir, mtimeMs, lock: { runId, pid, startedAt }|null }, nowMs, currentRunId, isPidAlive: (pid) => boolean) -> boolean`: 종류별로 판정합니다. 어느 종류든 링크이면 `false`이고, `currentRunId`에 해당하는 항목이면 `false`입니다.

    | kind | 이름 | 형태 | 조건 |
    |---|---|---|---|
    | `temp` | `<UUID>` | 폴더 | `run.lock`이 있음, 그 안의 `runId`가 폴더 이름과 같음, `startedAt`에서 24시간 지남, PID가 살아 있지 않음 |
    | `preview` | `<UUID>-preview` | 폴더 | `mtimeMs`에서 24시간 지남 |
    | `pending` | `<UUID>` | 폴더 | `mtimeMs`에서 30일 지남 |
    | `record` | `<UUID>.json` | 파일 | `mtimeMs`에서 30일 지남 |

    - Ruling: PID가 살아 있으면 시작 시각을 확인하지 않고 항상 `false`로 둡니다. Windows에서 시작 시각을 싸게 알 수 없고, 설계가 "판단할 수 없으면 건너뜁니다"라고 했기 때문입니다.
  - `buildRunRecord(runJsonText: string, extra: { allSha256: Record<string,string>, exit: { code: number, original: number }, publish: { state: string, folder: string|null } }) -> string`: 로컬 실행 기록(`review-runs/<id>.json`)입니다. `{ runJson: <run.json 객체>, allSha256, exit, publish }` 형태입니다. `-Rerun`과 `-Publish`는 이 형태만 읽습니다.
  - `parseRunRecord(text: string) -> RunRecord | null`: 형태가 틀리면 `null`입니다.
    - 실행 기록은 두 부분으로 나뉩니다. `runJson`과 `allSha256`은 **처음 쓸 때 정해지고 다시 바뀌지 않습니다**. `exit`와 `publish`만 나중에 갱신합니다.
  - `displayRemote(url: string) -> string`: 게시 대상을 화면과 미리보기에 보여 줄 때 씁니다. 실제 통신에는 원래 주소를 씁니다.
    - `https://`·`ssh://` URL: 사용자 정보, 비밀번호, 쿼리, 조각을 뺍니다. 호스트가 `github.com`이면 `<owner>/<repo>`만 남깁니다.
    - `git@host:owner/repo.git` 형태: `<owner>/<repo>`만 남깁니다.
    - 로컬 경로(절대 경로, `file://`): `<로컬 저장소>`로 바꿉니다.
  - 상수 `EXIT = { OK:0, AI_FAILED:1, BLOCKED:2, PUSH_FAILED:3, CANCELLED:4, ABORTED:5, CLEANUP_FAILED:6, INTERRUPTED:130 }`, `RESULTS_BRANCH = 'review-results'`, `RUNNER_VERSION = '1.0.0'`
- `server/test/review/helpers.ts`가 내보내는 것(뒤 작업에서 씁니다):
  - `lib`, `scan`, `git`, `agents`, `runner`: `createRequire`로 불러온 모듈입니다. 아직 없는 모듈은 해당 작업에서 더합니다.
  - `tempDir(prefix?: string): string`
  - `ROOT: string`: 저장소 루트(`resolve(__dirname, '../../..')`)
  - `sh(cmd: string, args: string[], cwd: string, env?: Record<string,string>, allowFail = false): string`: `spawnSync`를 씁니다. `allowFail`이 아니면 종료 코드가 0이 아닐 때 throw합니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`lib.test.ts`)

```ts
test('normalizeRequestPath', () => {
  expect(lib.normalizeRequestPath('.\\docs\\review-request-x.md')).toBe('docs/review-request-x.md');
  expect(lib.normalizeRequestPath('./docs/review-request-a.b_c-1.md')).toBe('docs/review-request-a.b_c-1.md');
  for (const bad of ['../docs/review-request-x.md', 'C:\\docs\\review-request-x.md', '/docs/review-request-x.md',
    'docs/sub/review-request-x.md', 'docs/review-request-x.txt', 'docs/other.md', 'docs/review-request-..md',
    'docs/review-request-a..b.md', 'docs/review-request-._-.md'])
    expect(lib.normalizeRequestPath(bad)).toBeNull();
});
test('parseArgs combinations', () => {
  expect(lib.parseArgs(['docs/review-request-x.md'])).toEqual({ mode: 'run', request: 'docs/review-request-x.md' });
  expect(lib.parseArgs(['docs/review-request-x.md', '-only', 'gemini'])).toMatchObject({ mode: 'run', only: 'gemini' });
  const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  expect(lib.parseArgs(['-Rerun', id, '-Only', 'codex'])).toEqual({ mode: 'rerun', runId: id, only: 'codex' });
  expect(lib.parseArgs(['-Publish', id])).toEqual({ mode: 'publish', runId: id });
  for (const bad of [['-Rerun', id], ['-Rerun', id, '-Only', 'codex', 'docs/review-request-x.md'], ['-Publish', 'not-a-uuid'],
    ['-SelfTest', '-Check'], ['-Check', 'docs/review-request-x.md'], ['-Only', 'claude', 'docs/review-request-x.md'], []])
    expect(lib.parseArgs(bad)).toHaveProperty('error');
});
test('checkTreeEntry modes', () => {
  expect(lib.checkTreeEntry('100644 blob abc123\tdocs/review-request-x.md')).toEqual({ ok: true, blob: 'abc123' });
  expect(lib.checkTreeEntry('100755 blob abc123\tdocs/review-request-x.md').ok).toBe(true);
  expect(lib.checkTreeEntry('120000 blob abc123\tdocs/review-request-x.md')).toEqual({ ok: false, reason: 'bad_mode' });
  expect(lib.checkTreeEntry('160000 commit abc123\tdocs/review-request-x.md')).toEqual({ ok: false, reason: 'not_blob' });
  expect(lib.checkTreeEntry('')).toEqual({ ok: false, reason: 'missing' });
});
test('extractAllowedVerdicts and judgeAnswer', () => {
  const req = '# t\n\n## 답변 형식\n\n```\n[x]\n- 판정: 그대로 계획 작성 / 고친 뒤 계획 작성 / 다시 설계\n- 지적: ...\n```\n';
  const allowed = lib.extractAllowedVerdicts(req);
  expect(allowed).toEqual(['그대로 계획 작성', '고친 뒤 계획 작성', '다시 설계']);
  expect(lib.extractAllowedVerdicts('## 답변 형식\n\n- 지적 번호별로 해결 / 미해결\n')).toBeNull();
  expect(lib.judgeAnswer('- **판정: 고친 뒤 계획 작성**\n- D-01 ...', allowed!)).toEqual({ ok: true, verdict: '고친 뒤 계획 작성' });
  expect(lib.judgeAnswer('판정:   그대로 계획 작성  ', allowed!)).toMatchObject({ ok: true });
  expect(lib.judgeAnswer('   \n', allowed!)).toEqual({ ok: false, reason: 'empty' });
  expect(lib.judgeAnswer('계획만 적음', allowed!)).toEqual({ ok: false, reason: 'no_verdict' });
  expect(lib.judgeAnswer('- 판정: 그대로 계획 작성 / 고친 뒤 계획 작성 / 다시 설계', allowed!)).toEqual({ ok: false, reason: 'not_allowed' });
  expect(lib.judgeAnswer('- 판정: 다시 설계\n- 판정: 그대로 계획 작성', allowed!)).toEqual({ ok: false, reason: 'multiple_verdicts' });
  expect(lib.judgeAnswer('- 판정: 병합 진행', allowed!)).toEqual({ ok: false, reason: 'not_allowed' });
});
test('folder names', () => {
  const at = new Date('2027-01-01T03:15:02Z');
  expect(lib.folderBaseName(at, '11711ad0123456789abcdef0123456789abcdef0', 'docs/review-request-office-seat-cleanup-plan.md'))
    .toBe('20270101-031502-11711ad-office-seat-cleanup-plan');
  expect(lib.nextFreeName('b', [])).toBe('b');
  expect(lib.nextFreeName('b', ['b', 'b-2'])).toBe('b-3');
});
test('nextFreeName picks -10 after -9', () => {
  expect(lib.nextFreeName('b', ['b', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `b-${n}`)])).toBe('b-10');
  expect(lib.nextFreeName('b', ['b', 'b-10', 'b-2'])).toBe('b-11');
});
test('publishFileList for six state combinations', () => {
  const f = (codex: string, gemini: string) => lib.publishFileList({ codex, gemini });
  expect(f('ok', 'ok')).toEqual(['codex.md', 'gemini.md', 'run.json']);
  expect(f('ok', 'failed')).toEqual(['codex.md', 'run.json']);
  expect(f('timeout', 'ok')).toEqual(['gemini.md', 'run.json']);
  expect(f('ok', 'not_requested')).toEqual(['codex.md', 'run.json']);
  expect(f('not_requested', 'ok')).toEqual(['gemini.md', 'run.json']);
  expect(f('failed', 'auth_unverified')).toEqual([]);
});
test('buildRunJson is stable, LF-terminated and has no self hash', () => {
  const text = lib.buildRunJson(sampleRunInfo());
  expect(text.endsWith('\n')).toBe(true);
  expect(text).not.toContain('\r');
  const data = JSON.parse(text);
  expect(Object.hasOwn(data.answerSha256, 'run.json')).toBe(false);
  expect(Object.keys(data.answerSha256).sort()).toEqual(['codex.md', 'gemini.md']);
  expect(lib.buildRunJson(sampleRunInfo())).toBe(text);
});
test('validateConfig', () => {
  expect(lib.validateConfig({ forbiddenTerms: ['고객A'] })).toMatchObject({ ok: true, config: { workBranch: 'claude/bold-mccarthy-pqbsjw', timeoutMinutes: 30, confirmBeforePublish: true } });
  for (const bad of [null, {}, { forbiddenTerms: [] }, { forbiddenTerms: ['고객A', '  '] }, { forbiddenTerms: ['고객A'], timeoutMinutes: 'x' }])
    expect(lib.validateConfig(bad).ok).toBe(false);
});
test('cleanupEligible temp', () => {
  const now = Date.parse('2027-01-03T00:00:00Z');
  const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  const lock = { runId: id, pid: 4242, startedAt: '2027-01-01T00:00:00Z' };
  const e = (o = {}) => ({ name: id, isSymlink: false, isDir: true, mtimeMs: 0, lock, ...o });
  const dead = () => false, alive = () => true;
  expect(lib.cleanupEligible('temp', e(), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('temp', e({ isSymlink: true }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ name: 'not-uuid' }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: null }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: { ...lock, runId: 'x' } }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e({ lock: { ...lock, startedAt: '2027-01-02T12:00:00Z' } }), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e(), now, id, dead)).toBe(false);
  expect(lib.cleanupEligible('temp', e(), now, 'other', alive)).toBe(false);
});
test('cleanupEligible preview, pending, record use their own names and ages', () => {
  const now = Date.parse('2027-02-10T00:00:00Z'); const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  const day = 24 * 3600e3; const dead = () => false;
  const e = (name: string, ageDays: number, isDir = true) => ({ name, isSymlink: false, isDir, mtimeMs: now - ageDays * day, lock: null });
  expect(lib.cleanupEligible('preview', e(`${id}-preview`, 2), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('preview', e(`${id}-preview`, 0.5), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('preview', e(id, 2), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('pending', e(id, 31), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('pending', e(id, 29), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('record', e(`${id}.json`, 31, false), now, 'other', dead)).toBe(true);
  expect(lib.cleanupEligible('record', e(`${id}.json`, 31, true), now, 'other', dead)).toBe(false);
  expect(lib.cleanupEligible('record', e('notes.json', 31, false), now, 'other', dead)).toBe(false);
});
test('displayRemote hides credentials and local paths', () => {
  expect(lib.displayRemote('https://user:tok@github.com/owner-a/repo-a.git?x=1')).toBe('owner-a/repo-a');
  expect(lib.displayRemote('git@github.com:owner-a/repo-a.git')).toBe('owner-a/repo-a');
  expect(lib.displayRemote('https://user:pw@git.example.com/a/b.git')).toBe('https://git.example.com/a/b.git');
  expect(lib.displayRemote('C:\\Users\\kim\\tmp\\results.git')).toBe('<로컬 저장소>');
  expect(lib.displayRemote('/tmp/x/results.git')).toBe('<로컬 저장소>');
  expect(lib.displayRemote('file:///tmp/x/results.git')).toBe('<로컬 저장소>');
});
test('run record round trip and rejection', () => {
  const t = lib.buildRunRecord(lib.buildRunJson(sampleRunInfo()), { allSha256: { 'run.json': 'a' }, exit: { code: 0, original: 0 }, publish: { state: 'published', folder: 'reviews/x' } });
  expect(lib.parseRunRecord(t)).toMatchObject({ runJson: { runId: sampleRunInfo().runId }, exit: { code: 0 } });
  expect(lib.parseRunRecord('{"runJson":{}}')).toBeNull();
  expect(lib.parseRunRecord('not json')).toBeNull();
});
```

`sampleRunInfo()`는 테스트 파일 안에 두는 작은 함수입니다. 모든 필드를 채운 `RunInfo` 하나를 돌려줍니다. 두 AI 모두 `ok`이고, `answerSha256`에 `codex.md`와 `gemini.md`가 있습니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/lib.test.ts`
  - Expected: FAIL. `Cannot find module '../../../scripts/review/lib.cjs'`

- [ ] **Step 3: `helpers.ts`와 `lib.cjs` 구현** (위 Interfaces의 시그니처대로)

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/lib.test.ts`
  - Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/lib.cjs server/test/review/helpers.ts server/test/review/lib.test.ts
git commit -m "검수 실행기: 판단 함수(lib.cjs)"
```

---

### Task 2: 공개 금지 값 검사 (`scan.cjs`)

**Files:**
- Create: `scripts/review/scan.cjs`
- Modify: `server/test/review/helpers.ts` (`scan` 불러오기 추가)
- Test: `server/test/review/scan.test.ts`

**Interfaces:**
- Produces:
  - `replaceUserFolders(text: string, homedir: string) -> string`: 설계 5.5 "사용자 폴더" 줄에 나온 모든 형태를 `<사용자폴더>`로 바꿉니다.
    - 대소문자를 구분하지 않고, 모든 드라이브 문자가 대상입니다.
    - `homedir` 자체와 그 `/` 형태, `\\` 형태도 바꿉니다.
  - `scanText(text: string, opts: ScanOptions) -> Finding[]`
    ```
    ScanOptions = { forbiddenTerms, forbiddenHosts, forbiddenLinkHosts, allowedValues, publicHosts, homedir }
    Finding = { line: number (1부터), kind: 'ipv4'|'ipv6'|'host'|'url_credentials'|'term'|'email'|'share_link'|'token'|'telegram'|'jwt'|'auth_header'|'private_key'|'user_folder' }
    ```
    - 값 자체는 돌려주지 않습니다.
    - 한 줄에 여러 건이 있으면 모두 돌려줍니다.
    - 규칙은 설계 5.5 표 그대로입니다.
      - 후보를 먼저 뽑고 판정합니다. IPv6는 `net.isIP(x) === 6`일 때만 걸립니다.
      - `allowedValues`는 정확히 일치하는 값만 뺍니다.
      - 허용 호스트: `localhost`, `127.0.0.1`, `0.0.0.0`, 문서용 IPv4 대역, `example.com`, `example.org`, `*.invalid`, `github.com`, 그리고 `publicHosts`
  - `scanFiles(files: { name: string, text: string }[], opts) -> { name: string, line: number, kind: string }[]`: 폴더 이름과 커밋 메시지도 `{ name: '<folder>', text }`로 넘겨 같은 함수로 검사합니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`scan.test.ts`)
  - 표의 각 종류에 "걸림"과 "안 걸림" 예시를 하나 이상 둡니다.
  - 기본 옵션: `O = { forbiddenTerms: ['고객A'], forbiddenHosts: ['internal.corp-a.example'], forbiddenLinkHosts: ['wiki.corp-a.example'], allowedValues: [], publicHosts: ['dash.public.example'], homedir: 'C:\\Users\\tester' }`
  - 단언은 `kinds(text) = scanText(text, O).map(f => f.kind)`로 씁니다.

```ts
const A24 = 'A'.repeat(24);
test.each([
  ['ipv4', 'server at 10.20.30.40'], ['ipv4', 'bind 10.20.30.40:3080'],
  ['ipv6', 'addr 2600:1f18::42'], ['ipv6', 'url http://[2600:1f18::42]:8080/'],
  ['host', 'see internal.corp-a.example'], ['host', 'see API.Internal.corp-a.example:8443'], ['host', 'open https://other-unknown.example.net/x'],
  ['url_credentials', 'https://user:pw@github.com/x'],
  ['term', '담당은 고객a 입니다'], ['email', 'mail someone@corp-a.example'],
  ['share_link', 'https://docs.google.com/spreadsheets/d/xyz'], ['share_link', 'https://wiki.corp-a.example/page'],
  ['token', `biny_${A24}`], ['token', `github_pat_${A24}`], ['token', `sk-${A24}`], ['token', `xoxb-${A24}`],
  ['telegram', `123456789:${'a'.repeat(34)}-`],
  ['jwt', `eyJ${'a'.repeat(10)}.${'b'.repeat(10)}.${'c'.repeat(10)}`],
  ['auth_header', 'Authorization: Bearer abc'], ['auth_header', `biny_sid=${A24}`],
  ['private_key', '-----BEGIN OPENSSH PRIVATE KEY-----'], ['private_key', '-----BEGIN PRIVATE KEY-----'], ['private_key', '-----BEGIN ENCRYPTED PRIVATE KEY-----'],
  ['user_folder', 'D:\\Users\\kim\\x'], ['user_folder', '/mnt/c/Users/kim/x'],
])('blocks %s: %s', (kind, text) => expect(kinds(text)).toContain(kind));

test.each([
  'listen 127.0.0.1:3080', 'bind 0.0.0.0', 'doc 192.0.2.10 and 203.0.113.5:80', 'version 1.2.3',
  'server/src/app.ts:80', 'runner.cjs:123', 'at 12:34:56', 'D-01:123', 'commit 11711ad0123456789abcdef',
  '::1 loopback', 'doc 2001:db8::1', 'mail a@example.com b@x.invalid', 'http://localhost:3000/x', 'https://dash.public.example/office',
  '`biny_`로 시작하는 토큰', 'biny_sid=abc', 'Authorization: Bearer <토큰>', 'Bearer …', 'path <사용자폴더>\\x',
])('allows: %s', (text) => expect(kinds(text)).toEqual([]));

test.each([
  ['token', `ghp_${A24}`], ['token', `gho_${A24}`], ['token', `ghu_${A24}`], ['token', `ghs_${A24}`], ['token', `ghr_${A24}`],
  ['token', `AIza${A24}`], ['token', `xoxp-${A24}`], ['token', `xoxa-${A24}`],
  ['user_folder', 'E:/Users/kim/x'], ['user_folder', '"D:\\\\Users\\\\kim\\\\x"'],
  ['auth_header', 'Authorization: Bearer <토큰> 그리고 Authorization: Bearer realvalue123'],
])('blocks more %s: %s', (kind, text) => expect(kinds(text)).toContain(kind));
test.each([
  `123456789:${'a'.repeat(34)}`,                       // 35자 미만
  `x123456789:${'a'.repeat(35)}`,                      // 앞 경계가 허용 문자
  `eyJ${'a'.repeat(9)}.${'b'.repeat(10)}.${'c'.repeat(10)}`, // 첫 구간 10자 미만
  'http://[::1]:3000/x', 'http://[2001:db8::1]/x',
  `sk-${'A'.repeat(15)}`,
])('does not block: %s', (text) => expect(kinds(text)).toEqual([]));
test('allowedValues is exact match only', () => {
  expect(scan.scanText('x 10.9.9.99', { ...O, allowedValues: ['10.9.9.9'] }).map((f) => f.kind)).toEqual(['ipv4']);
});
test('scanFiles checks author and committer lines like any file', () => {
  expect(scan.scanFiles([{ name: '<author>', text: 'Leaky Name <leak@corp-a.example>' }], O)).toEqual([{ name: '<author>', line: 1, kind: 'email' }]);
});
test('allowed value next to forbidden value on same line still blocks', () => {
  expect(scan.scanText('ok 203.0.113.5 bad 10.20.30.40', O).map((f) => f.kind)).toEqual(['ipv4']);
  expect(scan.scanText('ok 10.9.9.9 bad 10.20.30.40', { ...O, allowedValues: ['10.9.9.9'] }).map((f) => f.kind)).toEqual(['ipv4']);
});
test('token description and real token on same line', () => {
  expect(kinds(`\`biny_\`로 시작하는 값 예: biny_${A24}`)).toEqual(['token']);
});
test('multiple kinds in one file keep line numbers', () => {
  const r = scan.scanFiles([{ name: 'codex.md', text: `a\n10.20.30.40\n고객A sk-${A24}` }], O);
  expect(r).toEqual([{ name: 'codex.md', line: 2, kind: 'ipv4' }, { name: 'codex.md', line: 3, kind: 'term' }, { name: 'codex.md', line: 3, kind: 'token' }]);
});
test('replaceUserFolders handles four forms and homedir', () => {
  const t = 'C:\\Users\\kim\\a | c:/users/kim/b | "C:\\\\Users\\\\kim\\\\c" | /c/Users/kim/d';
  const out = scan.replaceUserFolders(t, 'C:\\Users\\kim');
  expect(out).toBe('<사용자폴더>\\a | <사용자폴더>/b | "<사용자폴더>\\\\c" | <사용자폴더>/d');
  expect(kinds(out)).toEqual([]);
});
test('replaces user folder with spaces and Hangul', () => {
  const out = scan.replaceUserFolders('열기 C:\\Users\\홍 길동\\repo\\x.md', 'C:\\Users\\홍 길동');
  expect(out).toBe('열기 <사용자폴더>\\repo\\x.md');
  expect(scan.scanText(out, { ...O, homedir: 'C:\\Users\\홍 길동' })).toEqual([]);
});
test('scans a 2MB answer to the end within 2s', () => {
  const big = 'x '.repeat(1_000_000) + '\n10.20.30.40';
  const t0 = Date.now();
  const r = scan.scanText(big, O);
  expect(Date.now() - t0).toBeLessThan(2000);
  expect(r).toEqual([{ line: 2, kind: 'ipv4' }]);
});
```

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/scan.test.ts`
  - Expected: FAIL. 모듈이 없습니다.

- [ ] **Step 3: `scan.cjs` 구현**
  - 줄마다 검사합니다.
  - 정규식은 후보 추출에만 쓰고, 판정(허용 대역, `net.isIP`, 경계 문자, 자리표시 `<…>`·`…`·`xxx`)은 함수로 합니다.
  - 주소 판정은 함수 하나(`isAllowedHost(host)`)로 합니다. 맨 IP 후보와 URL의 호스트(대괄호 IPv6 포함) 모두 이 함수를 씁니다. 허용 IPv6는 `::1`과 `2001:db8::/32`입니다.
  - 허용 IPv4 대역 판정은 옥텟 비교로 합니다.

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/scan.test.ts`
  - Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/scan.cjs server/test/review/helpers.ts server/test/review/scan.test.ts
git commit -m "검수 실행기: 공개 금지 값 검사(scan.cjs)"
```

---

### Task 3: git 작업 (`git.cjs`)

**Files:**
- Create: `scripts/review/git.cjs`
- Modify: `server/test/review/helpers.ts`
  - `git` 불러오기 추가
  - `makeRepos()` 추가. 임시 폴더에 아래를 만듭니다.
    - `origin`(bare 저장소): 작업 브랜치 `W`에 커밋 `c1`, `c2`가 있습니다. `docs/review-request-x.md`가 있습니다.
    - `work`(작업 저장소): `W`가 `c1`에 머물러 있습니다. 원격보다 뒤처진 상태입니다.
    - `results`(bare 저장소): 결과 게시 대상입니다.
    - `fakeHome`: 가짜 전역 git 설정이 들어 있습니다. `commit.gpgsign=true`이고, `core.hooksPath`가 가리키는 폴더의 `pre-commit`·`pre-push`는 종료 코드 1로 끝납니다.
    - 반환값은 `{ root, origin, work, results, branch: 'W', c1, c2, fakeHome }`입니다.
  - `makeCtx(r, extraEnv?) -> GitContext` 추가: `HOME`·`USERPROFILE`을 `r.fakeHome`으로 바꾼 환경으로 만듭니다. 실제 사용자 설정은 건드리지 않습니다.
- Test: `server/test/review/git.test.ts`

**Interfaces:**
- Consumes: `lib.checkTreeEntry`, `lib.sha256`, `lib.nextFreeName`, `lib.RESULTS_BRANCH`, `lib.parseRunRecord`, `scan.scanFiles`
- Produces:
  - `GitContext`: 모든 git 함수가 첫 인자로 받습니다.
    ```
    GitContext = { baseEnv: NodeJS.ProcessEnv, emptyConfigPath: string, emptyHooksDir: string, signal: AbortSignal }
    ```
    - `emptyConfigPath`, `emptyHooksDir`는 호출하는 쪽(runner)이 실행 임시 폴더 안에 만듭니다.
  - `runGit(ctx, mode: 'local'|'remote', args: string[], opts: { cwd: string, timeoutMs?: number, binary?: boolean }) -> Promise<{ code: number, stdout: Buffer|string, stderr: string, aborted: boolean }>`
    - 비동기 `spawn(..., { shell: false, windowsHide: true, detached: process.platform !== 'win32' })`입니다. `detached`가 없으면 Linux에서 프로세스 그룹 종료(`kill(-pid)`)가 실패합니다. 모든 git 호출이 이 함수를 거칩니다.
    - `mode: 'local'`이면 `localEnv(ctx)`와 `LOCAL_FLAGS`, `'remote'`이면 `remoteEnv(ctx)`와 `REMOTE_FLAGS`를 씁니다. 플래그는 `git` 바로 뒤, 하위 명령 앞에 붙입니다.
    - `binary: true`이면 stdout을 `Buffer`로 돌려줍니다. 그 밖에는 UTF-8 문자열입니다.
    - `ctx.signal`이 중단되면 자식을 끝내고(`agents.killTree`와 같은 규칙, 이 파일 안의 `killTree` 복사본) 끝난 것을 확인한 뒤 `aborted: true`로 돌려줍니다. 이미 중단된 신호로 부르면 실행하지 않고 바로 `aborted: true`입니다.
    - 단, `opts.finishOnAbort: true`이면 중단 신호가 와도 자식을 끝내지 않고 `opts.abortGraceMs`(기본 60초)까지 끝나기를 기다립니다. 그 안에 끝나지 않으면 그때 끝냅니다. push만 이 옵션을 씁니다.
    - `setGitObserver(fn: (args: string[], cwd: string, mode) => void | Promise<void> | null)`: 테스트가 호출을 기록합니다. **자식을 띄우기 직전**에 부르고, Promise를 돌려주면 끝날 때까지 기다린 뒤 띄웁니다. 시험이 명령 실행 전에 상태를 바꿀 수 있게 하려는 것입니다.
  - `localEnv(ctx) -> NodeJS.ProcessEnv`, `remoteEnv(ctx) -> NodeJS.ProcessEnv`: 둘 다 새 객체입니다. `ctx.baseEnv`는 바꾸지 않습니다.
    - 공통: Global Constraints 표의 `GIT_*` 변수를 지웁니다. 키 비교는 대소문자를 구분하지 않습니다(Windows 환경변수).
    - `localEnv`만: `GIT_CONFIG_GLOBAL=<emptyConfigPath>`, `GIT_CONFIG_NOSYSTEM=1`, 작성자·커미터 네 변수 고정
  - `LOCAL_FLAGS(ctx) = ['-c', 'core.hooksPath=<emptyHooksDir>', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false']`
  - `REMOTE_FLAGS(ctx) = ['-c', 'core.hooksPath=<emptyHooksDir>']`
  - `checkBranchName(ctx, name) -> Promise<boolean>`: `git check-ref-format --branch <name>`
  - `resolveBaseCommit(ctx, repo, branch) -> Promise<string>`: remote 모드로 `fetch origin +refs/heads/<b>:refs/remotes/origin/<b>`를 실행한 뒤 40자 해시를 돌려줍니다.
  - `isReachable(ctx, repo, branch, commit) -> Promise<boolean>`: 위 fetch 뒤 `merge-base --is-ancestor <commit> refs/remotes/origin/<b>`. `-Rerun`이 씁니다.
  - `readRequest(ctx, repo, commit, path) -> Promise<{ ok: true, bytes: Buffer } | { ok: false, reason: 'missing'|'bad_mode'|'not_blob' }>`: `ls-tree`로 모드를 확인하고 `cat-file blob`을 `binary: true`로 읽습니다.
  - `makeReviewCopy(ctx, repo, branch, commit, dest, requestPath, requestBytes) -> Promise<void>`
    - 설계 5.3-3의 1~6을 실행합니다. 모든 명령이 **local 모드**입니다. 로컬 저장소에서 가져오므로 인증이 필요 없고, 사본에도 `core.autocrlf=false`가 적용됩니다.
    - `git init` 직후 `git -C <dest> config core.autocrlf false`로 사본 설정에도 남깁니다.
    - 실패하면 `Error('copy_failed: <단계>')`를 던집니다. 단계 이름은 `init`, `fetch`, `checkout`, `fetch_head`, `head_mismatch`, `alternates`, `request_bytes`입니다.
  - `remoteUrl(ctx, repo) -> Promise<string>`: `git remote get-url origin`
  - `publish(ctx, p: PublishInput) -> Promise<PublishResult>`
    ```
    PublishInput = { url, workDir, files: { name, bytes }[], folderBase, commitMessageFor: (folder) => string,
      expectedSha256: Record<string,string>, scanOpts, runId,
      onFolderChanged?: (oldName, newName) => Promise<boolean> }
    PublishResult = { state: 'published'|'not_published'|'unknown'|'push_denied',
      reason: 'ok'|'already'|'blocked'|'cancelled'|'integrity'|'author'|'retries_exhausted'|'push_error'|'denied'|'aborted',
      attemptedPush: boolean, folder: string|null, findings?: Finding[] }
    ```
    - 설계 5.3-7 전체를 맡습니다. 순서:
      1. 준비: `ls-remote`로 결과 브랜치를 확인합니다. 있으면 정상 clone, 없으면 `init` 뒤 `checkout --orphan review-results`
      2. 폴더 이름 정하기(`lib.nextFreeName`, 기존 `reviews/` 아래 이름 기준)
      3. 파일 쓰기와 `git add`
      4. 폴더 이름과 커밋 메시지를 `scan.scanFiles`로 검사합니다. 걸리면 `{ state: 'not_published', reason: 'blocked', findings }`
      5. 커밋 전 확인: `diff --cached --name-status`가 전부 `A`이고 목록이 같아야 합니다. 아니면 `integrity`
      6. 커밋(local 모드)
      7. 커밋 후 확인
         - 작성자·커미터·메시지가 다르면 `author`
         - `show --name-status`가 다르거나 blob(`binary: true`)의 SHA-256이 `expectedSha256`과 다르면 `integrity`
         - blob을 다시 검사해 걸리면 `blocked`
         - 작성자 줄 `<이름> <이메일>`도 `scanFiles`에 넣습니다.
      8. **같은 실행 ID 확인:** 매번(처음과 모든 재시도) 준비한 결과 브랜치 안에서 `run.json`의 `runId`가 같은 폴더를 찾습니다(`checkPublished`와 같은 판정 함수 `findRun(treeDir, runId, expectedSha256)`).
         - 같은 내용이 있으면 새 커밋을 만들지 않고 `{ state: 'published', reason: 'already', attemptedPush: false, folder: <그 폴더> }`입니다.
         - 다른 내용이 있으면 `{ state: 'not_published', reason: 'integrity' }`입니다.
         - 이 확인은 2보다 먼저 합니다.
      9. push(remote 모드, `finishOnAbort: true`): `git push --no-verify <url> HEAD:refs/heads/review-results`
    - 4, 5, 7에서 멈추면 `attemptedPush: false`입니다.
    - non-fast-forward이면 게시 사본을 지우고 1부터 다시 합니다. 처음 시도 뒤 최대 3번 더 합니다.
      - 폴더 이름만 숫자 접미사로 바뀌었으면 `onFolderChanged`를 부르지 않습니다.
      - 그 밖의 변경이면 `onFolderChanged`를 부르고, `false`를 받으면 `{ state: 'not_published', reason: 'cancelled' }`입니다.
      - 다 쓰면 `retries_exhausted`입니다.
    - stderr에 `Authentication failed`, `Permission denied`, `403`, `denied`가 있으면 `push_denied`/`denied`입니다.
    - 그 밖의 push 오류는 `checkPublished`로 원격을 확인합니다. 결과는 아래처럼 바꿉니다.

      | `checkPublished` | `state` | `reason` |
      |---|---|---|
      | `published` | `published` | `push_error` (응답만 끊겼고 실제로는 게시됨) |
      | `not_published` | `not_published` | `push_error` |
      | `unknown` | `unknown` | `push_error` |
      | `content_mismatch` | `not_published` | `integrity` |
    - `ctx.signal`이 중단되면 새 단계나 재시도를 시작하지 않습니다.
      - push 전이면 `not_published`/`aborted`입니다.
      - push가 이미 시작됐으면 push가 끝나기를 기다립니다(`finishOnAbort`).
        - push가 스스로 끝났으면 그 결과(성공이면 `published`)에 reason `aborted`를 붙입니다.
        - 기다리다 강제로 끝냈으면 `checkPublished`를 2초 간격으로 최대 3번 부릅니다. 원격 서버가 늦게 반영할 수 있기 때문입니다. `published`가 나오면 `published`이고, 끝까지 `not_published`여도 강제 종료 뒤이므로 `unknown`으로 둡니다. 위 표의 `content_mismatch` 규칙은 같습니다.
        - 이때 `checkPublished`는 새 `AbortController`로 만든 ctx를 씁니다.
      - 게시 결과를 기록하는 것은 호출한 쪽(runner) 한 곳뿐입니다. `publish`는 결과를 돌려주기만 합니다.
  - `checkPublished(ctx, url, runId, expectedSha256, workDir) -> Promise<'published'|'not_published'|'unknown'|'content_mismatch'>`
    1. remote 모드로 결과 브랜치를 얕게 fetch합니다(`fetch --depth 1 <url> refs/heads/review-results`).
    2. 브랜치가 없으면 `not_published`, 닿지 못하면 `unknown`입니다.
    3. `ls-tree -r --name-only FETCH_HEAD -- reviews`에서 `*/run.json`만 고릅니다. 각 파일을 `cat-file`로 읽어 JSON의 `runId`가 **정확히 같은** 것을 찾습니다. 본문 검색(`git grep`)은 쓰지 않습니다. `rerunOf`나 본문에 적힌 ID는 보지 않습니다.
    4. 없으면 `not_published`입니다. 하나 있으면 그 폴더의 파일 목록과 각 SHA-256이 `expectedSha256`과 같을 때 `published`, 다르면 `content_mismatch`입니다.
    5. 같은 `runId`가 여러 폴더에 있으면, 모두 같은 내용일 때만 `published`이고 하나라도 다르면 `content_mismatch`입니다.
  - `checkPushable(ctx, url, workDir) -> Promise<{ ok: boolean, reason: 'ok'|'denied'|'unreachable'|'other' }>`: `-Check`용입니다. 원격을 바꾸지 않습니다.
    - 결과 브랜치가 있으면 얕게 clone합니다. 없으면 orphan을 만듭니다.
    - 그 위에 빈 시험 커밋 하나(local 모드, 고정 작성자)를 만들고 `push --dry-run --no-verify <url> HEAD:refs/heads/review-results`를 실행합니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`git.test.ts`, 실제 git과 임시 저장소 사용)

```ts
test('copy checks out the remote commit even when the local branch lags (design 5.3-2,3)', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  const base = await git.resolveBaseCommit(ctx, r.work, r.branch);
  expect(base).toBe(r.c2);
  expect(sh('git', ['rev-parse', `refs/heads/${r.branch}`], r.work).trim()).toBe(r.c1);
  const req = await git.readRequest(ctx, r.work, base, 'docs/review-request-x.md');
  expect(Buffer.isBuffer((req as any).bytes)).toBe(true);
  const dest = join(tempDir(), 'codex');
  await git.makeReviewCopy(ctx, r.work, r.branch, base, dest, 'docs/review-request-x.md', (req as any).bytes);
  expect(sh('git', ['rev-parse', 'HEAD'], dest).trim()).toBe(r.c2);
  expect(existsSync(join(dest, '.git/objects/info/alternates'))).toBe(false);
  expect(existsSync(join(dest, '.git/FETCH_HEAD'))).toBe(false);
  expect(sh('git', ['remote'], dest).trim()).toBe('');
  expect(sh('git', ['config', 'core.autocrlf'], dest).trim()).toBe('false');
});
test('request bytes with CRLF and non-UTF-8 bytes round-trip exactly even with global autocrlf=true', async () => {
  // fakeHome global config has core.autocrlf=true; no .gitattributes in the repo
  // origin commit adds docs/review-request-crlf.md with bytes [..."a\r\nb\n", 0xff, 0xfe] (committed via hash-object -w + update-index --cacheinfo so the blob keeps CRLF)
  expect(Buffer.compare(readFileSync(join(dest, 'docs/review-request-crlf.md')), original)).toBe(0);
});
test('original repo branches, stash, config and worktree are unchanged', async () => {
  const r = makeRepos(); const ctx = makeCtx(r);
  writeFileSync(join(r.work, 'scratch.txt'), 'x');
  sh('git', ['stash', 'push', '-u', '-m', 's1'], r.work);
  expect(sh('git', ['stash', 'list'], r.work)).toContain('s1');
  writeFileSync(join(r.work, 'dirty.txt'), 'y');
  const snap = () => ({
    heads: sh('git', ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'], r.work),
    stash: sh('git', ['stash', 'list'], r.work),
    config: sh('git', ['config', '--local', '--list'], r.work),
    status: sh('git', ['status', '--porcelain'], r.work),
  });
  const before = snap();
  /* resolveBaseCommit + readRequest + makeReviewCopy twice */
  expect(snap()).toEqual(before);
});
test('checkBranchName rejects bad names', async () => {
  expect(await git.checkBranchName(ctx, 'claude/bold-mccarthy-pqbsjw')).toBe(true);
  for (const bad of ['a..b', '-x', 'a b', 'a~1']) expect(await git.checkBranchName(ctx, bad)).toBe(false);
});
test('isReachable is false for a commit only present locally', async () => {
  // make local-only commit in r.work (not pushed); isReachable(ctx, r.work, 'W', thatCommit) === false; isReachable(..., r.c1) === true
});
test.skipIf(process.platform === 'win32')('readRequest rejects a symlinked request', async () => {
  // commit docs/review-request-l.md as symlink in origin
  expect(res).toEqual({ ok: false, reason: 'bad_mode' });
});
test('readRequest rejects a symlinked request via ls-tree mode on every OS', async () => {
  // origin: git update-index --add --cacheinfo 120000,<blob>,docs/review-request-l.md then commit (works without symlink support)
  expect(res).toEqual({ ok: false, reason: 'bad_mode' });
});
test('publish creates orphan branch with fixed author despite hostile env and global config', async () => {
  const r = makeRepos();
  const ctx = makeCtx(r, { GIT_AUTHOR_NAME: 'Leaky Name', GIT_COMMITTER_EMAIL: 'leak@corp-a.example', Git_Dir: 'x' });
  const res = await git.publish(ctx, input(r));
  expect(res).toMatchObject({ state: 'published', reason: 'ok', attemptedPush: true, folder: 'reviews/' + BASE });
  const log = sh('git', ['--git-dir', r.results, 'log', '-1', '--format=%an|%ae|%cn|%ce|%s', 'review-results'], r.root);
  expect(log.trim()).toBe(`BINY Review Runner|review-runner@users.noreply.invalid|BINY Review Runner|review-runner@users.noreply.invalid|review: reviews/${BASE}`);
  expect(sh('git', ['--git-dir', r.results, 'rev-list', '--count', 'review-results'], r.root).trim()).toBe('1');
});
test('publish keeps existing results and only adds', async () => {
  // pre-seed 3 folders in r.results; record `ls-tree -r review-results` before
  // after publish: every old line still present byte-for-byte, exactly 3 new lines all under the new folder
});
test('publish retries on non-fast-forward and renames with suffix without re-confirm', async () => {
  // observer: before the first 'push', a second clone pushes a folder with the same name
  expect(res).toMatchObject({ state: 'published', folder: `reviews/${BASE}-2` }); expect(spy).not.toHaveBeenCalled();
  expect(pushCalls).toBe(2); expect(lsRemoteCalls).toBe(2);
});
test('publish gives up after 1+3 non-fast-forward attempts', async () => {
  // observer: before every 'push', a second clone pushes another commit
  expect(res).toMatchObject({ state: 'not_published', reason: 'retries_exhausted' }); expect(pushCalls).toBe(4);
});
test('a working-file change after add does not reach the commit', async () => {
  // observer: on 'commit' (before it runs), overwrite codex.md in the publish clone WITHOUT re-adding
  expect(res).toMatchObject({ state: 'published' });
  expect(remoteBlob(r, 'codex.md')).toEqual(originalCodexBytes);
});
test('publish stops before push when the staged blob differs from the hash', async () => {
  // observer: on 'commit' (before it runs), overwrite codex.md in the publish clone and run `git add codex.md` there
  expect(res).toMatchObject({ state: 'not_published', reason: 'integrity', attemptedPush: false });
  expect(pushCalls).toBe(0); expect(remoteHead(r)).toBe(null);
});
test('publish blocks a forbidden folder name and pushes nothing', async () => {
  const res = await git.publish(ctx, { ...input(r), folderBase: 'x-10.20.30.40' });
  expect(res).toMatchObject({ state: 'not_published', reason: 'blocked', attemptedPush: false }); expect(remoteHead(r)).toBe(null);
});
test('push uses explicit url and refspec with --no-verify and the hooks flag', async () => {
  const push = calls.find((c) => c.args.includes('push'))!;
  expect(push.mode).toBe('remote');
  expect(push.args).toEqual(expect.arrayContaining(['-c', `core.hooksPath=${ctx.emptyHooksDir}`, 'push', '--no-verify', r.results, 'HEAD:refs/heads/review-results']));
});
test('push_denied when the server rejects with a permission message', async () => {
  // installHook(r.results, 'pre-receive', 'touch "$MARK"; echo "Permission denied" >&2; exit 1')
  const head = remoteHead(r);
  expect(await git.publish(ctx, input(r))).toMatchObject({ state: 'push_denied', reason: 'denied', attemptedPush: true });
  expect(existsSync(MARK)).toBe(true); expect(remoteHead(r)).toBe(head);
});
test('checkPublished matches runId exactly and checks content', async () => {
  // publish RUN_ID; then publish OTHER_ID whose run.json has rerunOf: GHOST_ID and whose codex.md mentions GHOST_ID
  // GHOST_ID is never a runId anywhere
  expect(await git.checkPublished(ctx, r.results, RUN_ID, HASHES, tempDir())).toBe('published');
  expect(await git.checkPublished(ctx, r.results, GHOST_ID, {}, tempDir())).toBe('not_published');
  expect(await git.checkPublished(ctx, r.results, THIRD_ID, {}, tempDir())).toBe('not_published');
  expect(await git.checkPublished(ctx, r.results, RUN_ID, { ...HASHES, 'codex.md': 'bad' }, tempDir())).toBe('content_mismatch');
  expect(await git.checkPublished(ctx, join(r.root, 'missing.git'), RUN_ID, HASHES, tempDir())).toBe('unknown');
});
test('checkPublished is not_published when the results branch does not exist', async () => { /* fresh bare */ });
test('checkPublished: same runId in two folders with different content is content_mismatch', async () => {
  // second clone copies RUN_ID's folder to another name and edits codex.md there
  expect(await git.checkPublished(ctx, r.results, RUN_ID, HASHES, tempDir())).toBe('content_mismatch');
});
test('publish does not add the same run twice when another process published it during a retry', async () => {
  // observer: before the first 'push', a second process publishes the same RUN_ID with the same files
  expect(res).toMatchObject({ state: 'published', reason: 'already', attemptedPush: true });
  expect(runFoldersFor(r, RUN_ID)).toHaveLength(1);
});
test('push error with the commit actually on the remote is published/push_error', async () => {
  // post-receive hook accepts then the observer makes runGit report failure (inject code 128 for 'push') — via setGitResultOverride test hook
  expect(res).toMatchObject({ state: 'published', reason: 'push_error' });
});
test('abort before push returns aborted and pushes nothing', async () => {
  // observer aborts the controller right after 'commit'
  expect(res).toMatchObject({ state: 'not_published', reason: 'aborted', attemptedPush: false }); expect(remoteHead(r)).toBe(null);
});
test('abort during push lets the push finish and reports published', async () => {
  // pre-receive hook: touch "$STARTED"; sleep 2; exit 0. Test aborts after waitFor(STARTED)
  expect(res).toMatchObject({ state: 'published', reason: 'aborted' }); expect(remoteHead(r)).not.toBe(null);
});
test('abort during a push that outlives the grace period ends as unknown or published', async () => {
  // abortGraceMs 500 via ctx override; hook sleeps 5s then accepts; waitFor(STARTED) then abort
  expect(res.reason).toBe('aborted'); expect(['published', 'unknown']).toContain(res.state);
});
test('checkPushable passes with and without an existing results branch and changes nothing', async () => {
  expect(await git.checkPushable(ctx, r.results, tempDir())).toEqual({ ok: true, reason: 'ok' });
  expect(remoteHead(r)).toBe(null);
  await git.publish(ctx, input(r)); const head = remoteHead(r);
  expect(await git.checkPushable(ctx, r.results, tempDir())).toEqual({ ok: true, reason: 'ok' });
  expect(remoteHead(r)).toBe(head);
});
test('localEnv and remoteEnv strip GIT_* case-insensitively and never mutate baseEnv', () => {
  const base = { PATH: 'p', Git_Dir: 'x', GIT_INDEX_FILE: 'y', HOME: 'h' };
  expect(Object.keys(git.remoteEnv({ ...ctx, baseEnv: base })).sort()).toEqual(['HOME', 'PATH']);
  expect(git.localEnv({ ...ctx, baseEnv: base })).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'BINY Review Runner' });
  expect(base.Git_Dir).toBe('x');
});
```

  - 주석으로만 적은 준비 코드는 실행자가 씁니다. 단언은 적힌 그대로 둡니다.
  - `input(r)`, `BASE`, `HASHES`, `RUN_ID`, `OTHER_ID`, `THIRD_ID`, `remoteHead(r)`(결과 브랜치 해시 또는 `null`), `calls`/`pushCalls`/`lsRemoteCalls`(observer 기록)는 테스트 파일 안의 작은 도우미입니다.
  - 권한 거부는 파일 권한이 아니라 서버 쪽 훅으로 만듭니다. 관리자 권한이나 운영체제와 관계없이 같게 동작합니다.
  - `installHook(bareDir, name, body)`(helpers): `<bare>/hooks/<name>`에 `#!/bin/sh\n` + body + `\n`을 **BOM 없이 LF로** 쓰고 `chmod 0o755`를 합니다. 훅은 실행됐다는 표시 파일(`MARK`, `STARTED`)을 남기고, 시험은 고정 시간 대신 그 파일을 기다립니다.
  - `setGitResultOverride(fn | null)`: 시험 전용입니다. 지정한 명령의 결과 코드를 바꿉니다. 실행기 코드에서는 부르지 않습니다.
  - 프로세스와 git을 쓰는 시험은 파일 맨 위에서 `vi.setConfig({ testTimeout: 60_000 })`로 제한 시간을 늘립니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/git.test.ts`
  - Expected: FAIL. 모듈이 없습니다.

- [ ] **Step 3: `git.cjs` 구현** (Interfaces의 시그니처대로)

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/git.test.ts`
  - Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/git.cjs server/test/review/helpers.ts server/test/review/git.test.ts
git commit -m "검수 실행기: 검수용 사본과 게시(git.cjs)"
```

---

### Task 4: AI 실행 (`agents.cjs`)

**Files:**
- Create: `scripts/review/agents.cjs`
- Create: `server/test/review/fixtures/fake-agent.cjs`
- Modify: `server/test/review/helpers.ts`
  - `agents` 불러오기 추가
  - `writeCmdFixture(dir, kind) -> void`: 운영체제와 관계없이 npm 래퍼 모양을 만듭니다. 정적 탐색 시험용입니다.
    - `<dir>/codex.cmd`: 내용은 npm이 만드는 형태로, `"%dp0%\node_modules\@openai\codex\bin\codex.js"`를 가리킵니다.
    - `<dir>/node_modules/@openai/codex/package.json`: `{ "name": "@openai/codex", "bin": { "codex": "bin/codex.js" } }`
    - `bin/codex.js`
    - Gemini는 `@google/gemini-cli`와 `bundle/gemini.js`입니다.
    - 플랫폼 패키지(네이티브 실행 파일)는 흉내 내지 않습니다. 있는지는 정적 탐색으로 보지 않고 `--version` 실행으로 판단합니다(아래 `probeCli`).
  - `installRunnableCli(dir, kind) -> void`: 실제 실행 시험용입니다. 진입 JS가 `fake-agent.cjs`를 부릅니다. win32에서는 위 `.cmd` 형태를 만들고, 그 밖에서는 실행 권한이 있는 셸 래퍼를 만듭니다. 시험은 `resolveCli`가 아니라 진입 JS를 `node`로 직접 실행하므로 운영체제마다 같은 코드 경로를 탑니다.
- Test: `server/test/review/agents.test.ts`

**Interfaces:**
- Consumes: `lib.judgeAnswer`, `lib.sha256`
- Produces:
  - `resolveCli(kind: 'codex'|'gemini', env, platform = process.platform) -> { ok: true, command: string, prefixArgs: string[] } | { ok: false, state: 'cli_missing'|'cli_unsupported', reason: 'not_on_path'|'no_entry'|'no_platform_package'|'unknown_kind' }`
    - PATH 검색을 합니다. `platform === 'win32'`이면 `PATHEXT`(없으면 `.COM;.EXE;.BAT;.CMD`)를 쓰고, `PATH`·`PATHEXT` 키는 대소문자를 구분하지 않고 찾습니다.
    - `.exe`이면 `{ command: <exe>, prefixArgs: [] }`입니다.
    - `.cmd`이면 설계 5.3-4의 순서대로 진입 JS를 찾아 `{ command: process.execPath, prefixArgs: [<js>] }`입니다.
      1. `.cmd` 폴더의 `node_modules/<pkg>/package.json` `bin`
      2. `.cmd` 안의 `%dp0%\…\*.js`
      3. `npm root -g`. npm도 이 함수와 같은 규칙으로 찾아 실행합니다. `npm.cmd`이면 npm의 진입 JS(`npm-cli.js`)를 `node`로 실행합니다.
    - 패키지 이름: codex → `@openai/codex`, gemini → `@google/gemini-cli`
    - 네이티브 실행 파일은 여기서 찾지 않습니다. npm이 플랫폼 패키지를 어디에 설치했는지(중첩, 상위로 끌어올림, x64·ARM64)는 Codex의 진입 JS가 직접 해석하므로, 그 결과를 `probeCli`로 봅니다.
  - `probeCli(kind, cli, runCli, env) -> Promise<{ ok: true, version: string } | { ok: false, state: 'cli_missing'|'cli_unsupported', reason: 'no_platform_package'|'version_failed' }>`: 진입 JS로 `--version`을 실행합니다(10초).
    - 종료 코드 0이면 첫 줄을 버전으로 돌려줍니다.
    - 0이 아니고, codex이며, 출력에 `/optional dependenc|platform|Cannot find module|not (found|installed)/i`가 있으면 `cli_missing`/`no_platform_package`입니다. 화면 안내는 "Codex 다시 설치"입니다.
    - 그 밖은 `cli_unsupported`/`version_failed`입니다.
    - 실제 오류 문구는 현장 확인(7절 1번)에서 기록해 정규식을 맞춥니다.
  - `HELP_COMMANDS = { codex: { global: ['--help'], exec: ['exec', '--help'] }, gemini: { global: ['--help'] } }`
  - `helpSupports(kind, texts: { global: string, exec?: string }, ignoreUserConfig: boolean) -> { ok: boolean, missing: string[] }`
    - codex
      - `global`에 있어야 하는 것: `--ask-for-approval`(그리고 값 `never`)
      - `exec`에 있어야 하는 것: `--sandbox`(그리고 값 `read-only`), `--cd`, `--output-last-message`, `--skip-git-repo-check`, `--ephemeral`, 그리고 `ignoreUserConfig`이면 `--ignore-user-config`
    - gemini의 `global`: `--approval-mode`(값 `plan`), `--output-format`(값 `json`)
    - 값 확인은 도움말에 그 단어가 있는지로 합니다.
  - `buildArgs(kind, p: { copyDir, outFile, ignoreUserConfig: boolean }) -> string[]`
    - codex: `['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', copyDir, '--skip-git-repo-check', '--ephemeral', '--output-last-message', outFile, ...(ignoreUserConfig ? ['--ignore-user-config'] : []), '-']`
    - gemini: `['--approval-mode', 'plan', '--output-format', 'json', '-p', 'Follow the instructions given on standard input.']`
  - `childEnv(base) -> NodeJS.ProcessEnv`: 새 객체에서 Global Constraints 표의 변수를 지웁니다. 키 비교는 대소문자를 구분하지 않습니다.
  - `LoginStatus = { code: number|null, stdout: string, stderr: string }`: `codex login status`의 결과입니다.
  - `checkAuth(kind, ctx: { env, homedir, cwd, ignoreUserConfig, loginStatus?: LoginStatus }) -> { ok: true } | { ok: false, reason: AuthReason }`: 설계 5.6-6을 따릅니다. `ctx.env`는 **자식에게 실제로 넘길 환경**(`childEnv` 결과)이고, `cwd`는 **실제 작업 폴더**(검수용 사본, `-Check`에서는 빈 임시 폴더)입니다.
    - codex
      1. `loginStatus.code !== 0`이면 `status_unreadable`입니다.
      2. stdout과 stderr를 합쳐 봅니다.
         - `/not logged in|logged out|no credentials|expired/i`가 있으면 `status_unreadable`입니다.
         - `/API key/i`가 있으면 `unsupported_method`입니다.
         - `/^Logged in using ChatGPT\b/m`가 있으면 통과입니다.
         - 그 밖은 모두 `status_unreadable`입니다.
      3. 설정 폴더는 `env.CODEX_HOME`이 있으면 그것, 없으면 `~/.codex`입니다.
      4. `ignoreUserConfig`가 아니면 그 폴더의 `config.toml`을 봅니다.
         - 파일이 없으면(`ENOENT`) 기본 공급자이므로 통과입니다. 그 밖의 읽기 오류는 `config_unparsable`입니다.
         - 주석(`#` 뒤)과 빈 줄은 뺍니다. 첫 `[`절 앞의 `model_provider`가 있고, 그 값이 `openai`가 아니면 `other_provider`입니다.
    - gemini
      1. `~/.gemini/settings.json`의 `selectedAuthType` 또는 `security.auth.selectedType`을 봅니다.
         - `oauth-personal`이면 통과입니다.
         - 다른 값이면 `unsupported_method`, 둘 다 없으면 `status_unreadable`, JSON 오류면 `config_unparsable`입니다.
         - 두 키가 모두 있는데 서로 다르면 `conflict`입니다.
      2. 아래 위치에서 주석이 아니고 값이 비어 있지 않은 `GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_CLOUD_PROJECT|GOOGLE_APPLICATION_CREDENTIALS`가 있으면 `conflict`입니다.
         - `cwd`부터 위로 올라가며 만나는 모든 `.env`와 `.gemini/.env`
         - `~/.gemini/.env`
         - `~/.env`
      3. `env` 안에 위 변수가 대소문자와 관계없이 남아 있으면 `conflict`입니다. `childEnv`가 지우므로 정상이면 일어나지 않습니다. 이중 확인입니다.
  - `killTree(pid, platform = process.platform) -> Promise<boolean>`
    - win32: `taskkill /PID <pid> /T /F`
    - 그 밖: `process.kill(-pid, 'SIGKILL')`
    - 명령이 실패해도 throw하지 않고 `false`를 돌려줍니다.
  - `runAgent(kind, p: { cli, args, cwd, env, prompt: string, timeoutMs, outFile?, signal: AbortSignal }) -> { promise: Promise<RawRun>, kill: () => Promise<boolean> }`
    ```
    RawRun = { code: number|null, timedOut: boolean, aborted: boolean, killConfirmed: boolean|null, stdout: string, stderr: string, seconds: number }
    ```
    - `spawn(cli.command, [...cli.prefixArgs, ...args], { cwd, env, shell: false, windowsHide: true, detached: platform !== 'win32' })`로 실행합니다.
    - `stdin.end(prompt, 'utf8')`로 입력을 닫습니다.
    - 시간 초과, `signal`, `kill()`은 모두 `killTree(pid)`를 쓰고, 종료와 스트림 닫힘을 최대 10초 기다립니다. `kill()`은 둘 다 확인되면 `true`입니다.
    - `killConfirmed`: 스스로 끝났으면 `null`, 시간 초과나 중단으로 끝냈으면 그 종료 확인 결과(`true`/`false`)입니다. 정리 단계는 이 값을 봅니다(Task 9).
    - 이미 끝난 핸들에 `kill()`을 부르면 아무것도 하지 않고, 그 핸들의 `killConfirmed`가 `false`이면 `false`, 아니면 `true`를 돌려줍니다.
    - codex는 시작 전에 `outFile`이 없어야 합니다. 있으면 `fs.rmSync(outFile)`(재귀 없이)로 지웁니다. 지우지 못하면 `Error('stale_output')`을 던집니다.
  - `judgeRun(kind, raw: RawRun, outFileText: string|null, allowed: string[]) -> { state: AiState, reason: string|null, answer?: string, model?: string|null }`
    - `timedOut`이면 `timeout`입니다.
    - 종료 코드가 0이 아니면 `failed`입니다. stderr 또는 stdout에 `/login|auth|credential/i`가 있으면 `auth_expired`, `/quota|rate limit|429/i`가 있으면 `quota`입니다.
    - codex: `outFileText`가 없거나 공백뿐이면 `invalid_output`(reason `empty`)입니다.
    - gemini
      - stdout을 trim한 것이 `{`로 시작하지 않으면 `invalid_output`(reason `json_prefix`)입니다.
      - 파싱 실패는 `json_parse`입니다.
      - `error`가 있으면 `failed`(reason `cli_error`)입니다.
      - `response`가 문자열이 아니거나 공백뿐이면 `empty`입니다.
      - 모델 이름은 `stats.models`의 키가 하나이면 씁니다.
    - 마지막으로 `lib.judgeAnswer`를 부릅니다. 실패하면 `invalid_output`이고, reason은 judgeAnswer의 reason입니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`agents.test.ts`)
  - `fake-agent.cjs`는 `FAKE_MODE`에 따라 동작합니다.
    - `FAKE_LOG`(있으면)에 호출 종류를 한 줄씩 붙입니다: `<kind> help`, `<kind> exec-help`, `<kind> version`, `<kind> login-status`, `<kind> review`. 인자를 먼저 보고 종류를 정한 뒤 기록합니다. 본 검수(`review`)는 도움말·버전·로그인 확인이 아닌 호출입니다.
    - `ok`: 허용 판정 답을 냅니다. codex는 `--output-last-message` 파일에, gemini는 stdout JSON에 씁니다.
    - `leak`: `ok`와 같지만 답에 `10.20.30.40`을 넣습니다.
    - `empty`
    - `badjson`
    - `notice`: stdout에 `Loaded cached credentials.\n` 뒤에 JSON을 씁니다.
    - `fail`: 종료 코드 1
    - `hang`: 끝나지 않습니다. 시작하면 `FAKE_READY` 파일을 만듭니다.
    - `child-hang`: 자식 node를 띄우고 둘 다 멈춥니다. 자식이 시작된 뒤에 자식 PID를 `FAKE_PIDFILE`에 쓰고 `FAKE_READY`를 만듭니다.
    - `parent-exit`: 자식 node를 `{ detached: true, stdio: 'ignore' }`로 띄우고 `unref()`합니다. 자식 PID를 `FAKE_PIDFILE`에 **동기로** 쓴 뒤, 부모는 ok처럼 답하고 종료 코드 0으로 끝납니다. 자식은 멈춰 있습니다. 자식이 부모의 출력 파이프를 물려받지 않으므로 부모 종료 뒤 `close`가 옵니다.
    - `wait-stdin`: stdin이 끝날 때까지 기다린 뒤 ok처럼 답합니다.
    - `echo-stdin-hash`: 받은 stdin 바이트의 SHA-256을 답에 넣습니다.
    - `barrier`: `FAKE_BARRIER`(시험마다 새로 만든 절대 경로 폴더, 두 AI가 같은 값)에 `<kind>` 파일을 만들고, 두 파일(`codex`, `gemini`)이 모두 생길 때까지 최대 10초 기다립니다. 다 생기면 ok, 아니면 종료 코드 3입니다.
    - 인자에 `--help`가 있으면 `FAKE_HELP`(없으면 실제 CLI처럼 필요한 옵션이 모두 든 기본 도움말)를 출력하고 끝납니다. codex는 `exec --help`와 `--help`에 서로 다른 기본 도움말을 냅니다.
    - 인자에 `--version`이 있으면 `fake-<kind> 0.0.0`을 출력합니다.
    - 인자가 `login status`이면 `FAKE_LOGIN`(기본 `Logged in using ChatGPT`)을 출력하고 `FAKE_LOGIN_CODE`(기본 0)로 끝납니다.
    - `FAKE_NO_PLATFORM=1`이면 `--version`에서 `Missing optional dependency @openai/codex-win32-x64`를 stderr에 쓰고 종료 코드 1로 끝납니다.

```ts
test('resolveCli finds npm wrapper entry relative to the .cmd folder, with spaces and Hangul', () => {
  const bin = join(tempDir(), '전역 bin'); writeCmdFixture(bin, 'codex');
  const r = agents.resolveCli('codex', { Path: bin, PathExt: '.COM;.EXE;.CMD' }, 'win32');
  expect(r).toMatchObject({ ok: true, command: process.execPath });
  expect(r.prefixArgs[0]).toBe(join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
});
test('probeCli reports a missing Codex platform package from --version', async () => {
  const cli = runnable('codex');
  expect(await agents.probeCli('codex', cli, realRunCli, { ...process.env, FAKE_NO_PLATFORM: '1' })).toMatchObject({ ok: false, state: 'cli_missing', reason: 'no_platform_package' });
  expect(await agents.probeCli('codex', cli, realRunCli, process.env)).toEqual({ ok: true, version: 'fake-codex 0.0.0' });
});
test('resolveCli reports cli_missing when not on PATH', () => {
  expect(agents.resolveCli('gemini', { PATH: tempDir() }, 'win32')).toMatchObject({ ok: false, state: 'cli_missing', reason: 'not_on_path' });
});
test('buildArgs matches design and no source mentions the bypass flag', () => {
  const a = agents.buildArgs('codex', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false });
  expect(a).toEqual(['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', 'D', '--skip-git-repo-check', '--ephemeral', '--output-last-message', 'O', '-']);
  expect(agents.buildArgs('gemini', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false }))
    .toEqual(['--approval-mode', 'plan', '--output-format', 'json', '-p', 'Follow the instructions given on standard input.']);
  expect(allReviewSources()).not.toMatch(/dangerously-bypass/);
});
test('helpSupports reads codex global and exec help separately', () => {
  const global = '--ask-for-approval <never|on-request>'; const exec = '--sandbox <read-only> --cd --output-last-message --skip-git-repo-check --ephemeral';
  expect(agents.helpSupports('codex', { global, exec }, false)).toEqual({ ok: true, missing: [] });
  expect(agents.helpSupports('codex', { global: exec, exec: global }, false).ok).toBe(false);
  expect(agents.helpSupports('codex', { global, exec }, true)).toEqual({ ok: false, missing: ['--ignore-user-config'] });
  expect(agents.helpSupports('gemini', { global: '--output-format json' }, false)).toEqual({ ok: false, missing: ['--approval-mode'] });
});
test('childEnv strips api keys and GIT_* case-insensitively without mutating input', () => {
  const base = { PATH: 'p', OPENAI_API_KEY: 'x', gemini_api_key: 'x', Git_Dir: 'x', GOOGLE_CLOUD_PROJECT: 'x' };
  expect(agents.childEnv(base)).toEqual({ PATH: 'p' }); expect(base.OPENAI_API_KEY).toBe('x');
});
const OK = { code: 0, stdout: 'Logged in using ChatGPT\n', stderr: '' };
test.each([
  ['codex', OK, {}, { ok: true }],
  ['codex', { ...OK, code: 1 }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', { code: 0, stdout: 'Not logged in. Run codex login to use ChatGPT\n', stderr: '' }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', { code: 0, stdout: 'Logged in using an API key\n', stderr: '' }, {}, { ok: false, reason: 'unsupported_method' }],
  ['codex', { code: 0, stdout: '', stderr: '' }, {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', OK, { codexToml: 'model_provider = "azure"\n' }, { ok: false, reason: 'other_provider' }],
  ['codex', OK, { codexToml: '# model_provider = "azure"\nmodel = "x"\n' }, { ok: true }],
  ['codex', OK, { codexToml: '[profiles.x]\nmodel_provider = "azure"\n' }, { ok: true }],
  ['codex', OK, { codexHomeToml: 'model_provider = "azure"\n' }, { ok: false, reason: 'other_provider' }],  // CODEX_HOME 폴더
  ['codex', OK, { codexToml: 'model_provider = "azure"\n', ignoreUserConfig: true }, { ok: true }],
  ['gemini', null, { settings: { security: { auth: { selectedType: 'oauth-personal' } } } }, { ok: true }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' } }, { ok: true }],
  ['gemini', null, { settings: { selectedAuthType: 'gemini-api-key' } }, { ok: false, reason: 'unsupported_method' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal', security: { auth: { selectedType: 'vertex-ai' } } } }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settingsRaw: '{bad' }, { ok: false, reason: 'config_unparsable' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, homeDotenv: 'GEMINI_API_KEY=abc\n' }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, cwdDotenv: 'GOOGLE_API_KEY=abc\n' }, { ok: false, reason: 'conflict' }],
  ['gemini', null, { settings: { selectedAuthType: 'oauth-personal' }, homeDotenv: '# GEMINI_API_KEY=abc\nGEMINI_API_KEY=\n' }, { ok: true }],
  ['gemini', null, {}, { ok: false, reason: 'status_unreadable' }],
])('checkAuth %s %j %j', (kind, loginStatus, files, expected) => { /* write files under temp HOME / cwd; call checkAuth */ });
test('codex config.toml missing is fine (ENOENT)', () => {
  expect(agents.checkAuth('codex', { env: {}, homedir: tempDir(), cwd: tempDir(), ignoreUserConfig: false, loginStatus: OK })).toEqual({ ok: true });
});
test('stdin receives exact UTF-8 bytes of the Korean prompt', async () => {
  const prompt = '이 폴더는 저장소입니다.\n- 읽기만 하세요. 판정은 형식대로.\n'.repeat(50);
  const raw = await runFake('gemini', 'echo-stdin-hash', prompt);
  expect(JSON.parse(raw.stdout).response).toContain(lib.sha256(Buffer.from(prompt, 'utf8')));
});
test('wait-stdin finishes because stdin is closed', async () => { expect((await runFake('codex', 'wait-stdin', 'p')).code).toBe(0); });
test('timed-out run reports killConfirmed', async () => {
  const raw = await runFake('codex', 'hang', 'p', { timeoutMs: 1500 }); expect(raw.killConfirmed).toBe(true);
  const ok = await runFake('codex', 'ok', 'p'); expect(ok.killConfirmed).toBeNull();
});
test('timeout kills the whole tree once the child is ready', async () => {
  const h = startFake('codex', 'child-hang', { timeoutMs: 60_000 }); await waitFor(READY);
  const killed = await h.kill();
  expect(killed).toBe(true); expect(isAlive(readPid())).toBe(false);
});
test('timeout fires and marks timedOut', async () => {
  const raw = await runFake('codex', 'hang', 'p', { timeoutMs: 1500 }); expect(raw.timedOut).toBe(true);
});
test('probe: wrapper exiting first does not hang the runner', async () => {
  let orphan = 0;
  try {
    const raw = await runFake('codex', 'parent-exit', 'p', { timeoutMs: 30_000 });
    expect(raw.code).toBe(0); expect(raw.timedOut).toBe(false);
    orphan = readPid();
    console.info(`[probe] orphan after wrapper exit: ${isAlive(orphan) ? 'alive' : 'gone'} (${process.platform})`);
  } finally { if (orphan && isAlive(orphan)) await agents.killTree(orphan); }
});
test('abort signal kills the tree and marks aborted', async () => { /* 'hang' + controller.abort() after READY → aborted true, not alive */ });
test('codex output file must be fresh', async () => {
  const out = join(tempDir(), 'out.md'); mkdirSync(out); writeFileSync(join(out, 'x'), 'x');   // a non-empty directory: rmSync without recursive fails on every OS
  expect(() => agents.runAgent('codex', { ...fakeParams('ok'), outFile: out })).toThrow('stale_output');
});
test.each([
  ['codex', 'ok', 'ok', null], ['codex', 'empty', 'invalid_output', 'empty'], ['codex', 'fail', 'failed', null],
  ['gemini', 'ok', 'ok', null], ['gemini', 'badjson', 'invalid_output', 'json_parse'], ['gemini', 'empty', 'invalid_output', 'empty'],
])('judgeRun %s %s', async (kind, mode, state, reason) => { /* run fake, then judgeRun with allowed verdicts */ });
test('gemini stdout with leading notice is invalid_output with json_prefix', async () => {
  expect(await judgeFake('gemini', 'notice')).toMatchObject({ state: 'invalid_output', reason: 'json_prefix' });
});
test('timeout and auth/quota texts map to states', () => {
  const raw = { code: 1, timedOut: false, aborted: false, stdout: '', seconds: 1 };
  expect(agents.judgeRun('codex', { ...raw, code: null, timedOut: true, stderr: '' }, null, A).state).toBe('timeout');
  expect(agents.judgeRun('codex', { ...raw, stderr: 'Please login again' }, null, A).state).toBe('auth_expired');
  expect(agents.judgeRun('gemini', { ...raw, stderr: 'Quota exceeded (429)' }, null, A).state).toBe('quota');
});
test('killTree returns false instead of throwing for a dead pid', async () => { expect(await agents.killTree(999999)).toBe(false); });
```

  - `runFake`, `startFake`, `judgeFake`, `fakeParams`, `waitFor`, `READY`, `readPid`, `isAlive`, `allReviewSources`, `A`는 테스트 파일 안의 작은 도우미입니다. `allReviewSources`는 `scripts/review/` 안 모든 파일의 글을 이어 붙입니다.
  - 실행 시험은 `installRunnableCli`로 만든 진입 JS를 `{ command: process.execPath, prefixArgs: [js] }`로 넘깁니다.
  - `parent-exit` 시험은 자식이 남는 것을 "정상"으로 단언하지 않습니다. 실행기가 멈추지 않는지만 단언하고, 자식이 남았는지는 `[probe]` 줄로 CI 기록에 남깁니다. 시험은 `finally`에서 남은 자식을 반드시 끝냅니다.
  - Ruling: 실제 Codex·Gemini가 이렇게 자식을 남기는지는 현장 확인 6번(Ctrl+C 뒤 작업 관리자)에서 봅니다. 남으면 설계 5.3-8에 따라 Job Object를 도입하는 작업을 따로 만듭니다. 그 전까지 이 한계는 README의 "한계"에 적습니다.
  - 모든 실행 시험은 `afterEach`에서 그 시험이 띄운 PID를 `killTree`로 정리합니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/agents.test.ts`
  - Expected: FAIL. 모듈이 없습니다.

- [ ] **Step 3: `fake-agent.cjs`와 `agents.cjs` 구현** (Interfaces대로)

- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/agents.test.ts`
  - Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/agents.cjs server/test/review/fixtures/fake-agent.cjs server/test/review/helpers.ts server/test/review/agents.test.ts
git commit -m "검수 실행기: CLI 찾기, 인증 판정, 실행과 판정(agents.cjs)"
```

---

### Task 5–9 공통: 흐름 (`runner.cjs`)

Task 5부터 9까지가 `runner.cjs` 하나를 나눠 만듭니다. 각 작업은 자기 테스트 파일을 따로 갖습니다. 아래는 다섯 작업이 함께 쓰는 정의입니다.

**`Deps` (최종 형태. 각 필드를 처음 쓰는 작업을 괄호에 적었습니다. Task 5가 모든 필드를 기본값과 함께 선언합니다)**
```
Deps = { env, platform, homedir, tempRoot (기본 %TEMP%\biny-review), dataRoot (기본 %LOCALAPPDATA%\BinyAI),
  repo (기본: runner.cjs 기준 저장소 루트), now: () => Date, uuid: () => string,
  resolveCli: (kind, env) => ResolveResult,                                   (5)
  runAgent: typeof agents.runAgent,                                            (5)  시험이 kill() 실패 등을 끼워 넣습니다
  runCli: (cli, args, env, timeoutMs) => Promise<{ code, stdout, stderr }>,    (5)  --help, --version, login status
  confirm: (p: { previewPath, runId, folder, displayTarget }) => Promise<'yes'|'no'|'eof'>,   (6)
  removeDir: (p: string) => void,                                              (6)  기본 fs.rmSync(p, { recursive: true, force: true })
  out: (line: string) => void, onSignal: (handler: () => void) => void,        (5)
  isPidAlive: (pid: number) => boolean,                                        (9)
  publishUrl?: string }                                                        (6)
TestOverrides = { stopAfter?: 'judge' (5), selfTestCases?: SelfTestCase[] (8) }
```
- `main(argv, deps?: Partial<Deps & TestOverrides>)`입니다. `TestOverrides`는 인자나 설정 파일로 고를 수 없습니다. `review.ps1`에서 오는 실행은 `deps` 없이 `main(argv)`만 부릅니다.
- `publishUrl`을 주면 `git.remoteUrl` 대신 그것을 게시 대상으로 씁니다. `-SelfTest`와 시험만 씁니다.
- 게시 대상은 화면, 미리보기, 실행 기록 어디에도 원래 주소를 쓰지 않고 `lib.displayRemote`의 결과(`displayTarget`)만 씁니다.
- `runCli`에 넘기는 환경은 본 실행과 같은 `agents.childEnv(deps.env)`입니다. 로그인 확인도 API 키가 지워진 환경에서 합니다.

**흐름 사이에 주고받는 값**
```
AgentResult = { state: AiState, reason: string|null, answer: string|null, model: string|null,
  seconds: number|null, cliVersion: string|null, raw: RawRun|null }
RunState = { runId, rerunOf: string|null, startedAt: string, finishedAt: string|null, workBranch, config,
  commit, requestPath, requestSha256, allowed: string[],
  agents: { codex: AgentResult, gemini: AgentResult },
  tempDir, ctx: GitContext, controller: AbortController, handles: RunHandle[] }
RunHandle = { kind, kill: () => Promise<boolean>, done: Promise<RawRun> }
PublishContext = { runId, files: { name, bytes }[], allSha256: Record<string,string>, folderBase, url, displayTarget, scanOpts, ctx, tempDir }
```
- `Prepared`는 `PublishContext`를 만들기 위한 중간 값입니다(Task 6).
- `-Publish`는 실행 기록에서 `PublishContext`를 복원합니다. `run.json`을 새로 만들지 않고, 보관된 바이트를 그대로 씁니다(Task 7).
- 기본 `confirm`
  - 미리보기 파일을 메모장으로 엽니다(`spawn('notepad.exe', [p], { detached: true, stdio: 'ignore' }).unref()`, win32만).
  - 실행 ID, 폴더 이름, 게시 대상(`displayTarget`)을 콘솔에 찍은 뒤 `readline`으로 한 줄을 읽습니다.
  - `process.stdin.isTTY`가 아니면 바로 `'eof'`입니다. 정확히 `y`일 때만 `'yes'`입니다.
- 기본 `onSignal`은 `process.on('SIGINT')`입니다.
- `main(argv: string[], deps?: Partial<Deps>) -> Promise<number>`: 종료 코드를 돌려줍니다. 파일 끝에서 `if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c))`로 실행합니다.

**공통 시험 도우미 (`server/test/review/runner-helpers.ts`, Task 5에서 만듭니다)**
- `makeDeps(o?) -> TestDeps`
  ```
  TestDeps = Deps & TestOverrides & { lines: string[], fakeLog: string, r: Repos,
    spawned(kind, phase = 'review'): number, fireSignal(): void }
  ```
  - 임시 `tempRoot`와 `dataRoot`(유효한 설정 포함)를 만듭니다.
  - `makeRepos()` 저장소를 쓰고, `repo`는 `r.work`, 게시 대상은 `r.results`입니다(`publishUrl`).
  - `resolveCli`는 `installRunnableCli`의 가짜를 가리킵니다. `FAKE_MODE`는 `o.fake?.codex`·`o.fake?.gemini`(기본 `ok`)입니다.
  - 가짜 gemini `settings.json`이 든 `homedir`, 기록형 `out`, 고정 `now`·`uuid`, `confirm` 기본 `yes`
  - `FAKE_LOG`의 줄을 셉니다. `spawned('codex')`는 본 검수(`review`)만, `spawned('codex', 'login-status')`처럼 단계를 주면 그 단계만 셉니다.
  - `FAKE_BARRIER`는 시험마다 새 임시 폴더의 절대 경로입니다.
  - `fireSignal()`은 `onSignal`로 받은 처리기를 부릅니다.
- `remoteHead(d)`, `lsResults(d)`, `runJson(d, id?)`, `runRecord(d, id?)`, `pending(d, id?)`: 결과 bare 저장소와 `dataRoot`를 읽습니다.
- `assertNothingPublished(d, headBefore)`: 결과 브랜치 해시가 그대로이고, git observer 기록에 `push`가 없음을 단언합니다.
- 실제 네트워크는 쓰지 않습니다.

**종료 코드 결정 (Task 9에서 완성, 앞 작업은 해당 경로만)**
- 우선순위: `6 > 130 > 2 > 3 > 4 > 5 > 1 > 0`
- `git.publish` 결과와 종료 코드

  | PublishResult | 게시 상태 | 종료 코드 | 보관 |
  |---|---|---|---|
  | `published`/`ok`·`already`·`push_error` | `published` | 0 또는 1 | 없음 |
  | `not_published`/`blocked` | `blocked` | 2 | `pending` |
  | `not_published`/`cancelled` | `cancelled` | 4 | `pending` |
  | `not_published`/`integrity`·`author` | `not_published` | 5 | 일반 실행은 없음. `-Publish`는 기존 보관 폴더를 그대로 둠 |
  | `not_published`/`retries_exhausted`·`push_error` | `not_published` | 3 | `pending` |
  | `unknown`/`push_error` | `unknown` | 3 | `pending`. 자동 재게시하지 않고 "결과 브랜치를 확인한 뒤 `-Publish`"를 안내 |
  | `push_denied` | `push_denied` | 3 | `pending` |
  | `published`/`aborted` | `published` | 130 | 없음 |
  | `not_published`/`aborted` | `not_published` | 130 | `pending` |
  | `unknown`/`aborted` | `unknown` | 130 | `pending`. 위와 같은 안내 |

  - Ruling: 무결성·작성자 검증 실패는 보관하지 않습니다. 준비된 파일을 믿을 수 없기 때문입니다. 코드 5로 끝내고, `-Publish`로 다시 올릴 수 없게 합니다.
  - Ruling: 금지 값으로 막힌 결과(`blocked`, 코드 2)는 `pending`에 보관합니다. 설계 5.7은 "게시 안 함"만 정했고, 오탐이면 사용자가 `allowedValues`를 고친 뒤 `-Publish`로 다시 검사해 올릴 수 있게 하려는 것입니다. 보관본은 PC 안에만 있고 30일 뒤 지워집니다.

---

### Task 5: 일반 실행과 AI 결과 판정

**Files:**
- Create: `scripts/review/runner.cjs`
- Create: `server/test/review/runner-helpers.ts`
- Test: `server/test/review/runner-run.test.ts`

**Interfaces:**
- Consumes: Task 1–4의 export
- Produces: `main`, `Deps`, 그리고 내부 함수
  - `prepareRun(deps, args) -> Promise<RunState | { exit: number }>`: 1–9단계
  - `RunState`, `AgentResult`, `RunHandle`: "Task 5–9 공통"의 정의 그대로입니다.

**이 작업의 순서 (설계 5.3 1–5단계, 게시 직전까지)**
1. 인자 확인(`lib.parseArgs`). 오류면 5입니다.
2. 설정(`dataRoot/review.config.json`, `lib.validateConfig`, `git.checkBranchName`). 오류면 5입니다.
3. 실행 ID, `tempDir = tempRoot/<id>`, `run.lock`(`{ runId, pid, startedAt }`), `GitContext`(빈 설정 파일, 빈 훅 폴더, `AbortController`)
4. 기준 커밋과 요청문: `git.resolveBaseCommit`, `git.readRequest`, `lib.extractAllowedVerdicts`. 판정 줄이 없으면 정해진 문구와 5입니다.
5. 요청한 AI마다 아래를 합니다. 하나라도 실패한 AI는 그 상태로 기록하고 실행하지 않습니다.
   1. `resolveCli`
   2. `runCli`로 `HELP_COMMANDS`의 도움말을 받아 `helpSupports`를 봅니다. 실패하면 `cli_unsupported`입니다.
   3. `agents.probeCli`(버전, Codex 플랫폼 패키지)
   4. codex는 `runCli(cli, ['login', 'status'])`를 실행합니다.
   - 모든 `runCli` 호출의 환경은 `agents.childEnv(deps.env)`입니다.
6. 사본 만들기(`git.makeReviewCopy`). AI마다 하나입니다.
7. **사본을 만든 뒤** 인증을 확인합니다(`agents.checkAuth`). `env: childEnv(deps.env)`, `cwd`는 그 AI의 사본입니다. 실패한 AI는 `auth_unverified`이고, 이유 코드를 `reason`에 적습니다.
8. 실행할 수 있는 AI를 동시에 시작합니다(`deps.runAgent`). 핸들은 `handles`에 넣습니다.
9. 판정(`agents.judgeRun`)

- 이 작업의 `main`은 9 뒤에 아래만 합니다. 게시는 Task 6에서 붙입니다.
  - 요약을 출력합니다.
  - 종료 코드를 정합니다. 요청한 AI가 모두 `ok`이면 0, 아니면 1입니다.
  - 사본을 지웁니다.
- 이 작업의 시험은 `deps.stopAfter: 'judge'`로 게시 전에 멈춥니다. 이 필드는 Task 6 뒤에도 남겨 둡니다(시험 전용, 기본 없음).

- [ ] **Step 1: 실패하는 테스트 작성** (`runner-run.test.ts`)

```ts
test('both agents run concurrently (barrier) and are judged ok', async () => {
  const d = makeDeps({ fake: { codex: 'barrier', gemini: 'barrier' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(0);
  expect(d.spawned('codex')).toBe(1); expect(d.spawned('gemini')).toBe(1);
});
test('one side fails: state recorded, exit 1', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.lines.join('\n')).toMatch(/gemini.*failed/);
});
test('-Only codex: gemini not_requested, never started, exit 0', async () => {
  const d = makeDeps({ stopAfter: 'judge' });
  expect(await runner.main([REQ, '-Only', 'codex'], d)).toBe(0); expect(d.spawned('gemini')).toBe(0);
});
test('old-format request is rejected before any agent runs, exit 5', async () => {
  const d = makeDeps({ request: '## 답변 형식\n\n- 해결 / 미해결\n' });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(d.lines.join('\n')).toContain('이 요청문에는 실행기용 판정 줄이 없습니다');
  expect(d.spawned('codex') + d.spawned('gemini')).toBe(0);
});
test('auth_unverified agent never starts and shows the reason code', async () => {
  const d = makeDeps({ geminiSettings: { selectedAuthType: 'gemini-api-key' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1);
  expect(d.spawned('gemini')).toBe(0); expect(d.lines.join('\n')).toMatch(/gemini.*auth_unverified.*unsupported_method/);
});
test('login status runs without API keys in its environment', async () => {
  // deps.env has OPENAI_API_KEY; runCli spy records env for ['login','status']
  expect(Object.keys(loginEnv).some((k) => k.toUpperCase() === 'OPENAI_API_KEY')).toBe(false);
});
test('missing Codex platform package → cli_missing, review never starts', async () => {
  const d = makeDeps({ env: { FAKE_NO_PLATFORM: '1' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.spawned('codex')).toBe(0);
  expect(d.lines.join('\n')).toContain('Codex 다시 설치');
});
test('codex login status failure blocks codex only', async () => {
  const d = makeDeps({ env: { FAKE_LOGIN: 'Not logged in', FAKE_LOGIN_CODE: '1' }, stopAfter: 'judge' });
  expect(await runner.main([REQ], d)).toBe(1); expect(d.spawned('codex')).toBe(0); expect(d.spawned('gemini')).toBe(1);
  expect(d.spawned('codex', 'login-status')).toBe(1);
});
test('a .env with an API key inside the review copy blocks gemini', async () => {
  // origin commit adds .env with GOOGLE_API_KEY=abc at repo root → copy contains it → checkAuth(cwd=copy) conflict
  expect(d.spawned('gemini')).toBe(0);
});
test('missing help flag → cli_unsupported, agent never starts', async () => {
  const d = makeDeps({ env: { FAKE_HELP: '--output-format json' }, stopAfter: 'judge' });
  expect(await runner.main([REQ, '-Only', 'gemini'], d)).toBe(1); expect(d.spawned('gemini')).toBe(0);
});
test('missing or empty forbiddenTerms aborts with exit 5 and starts nothing', async () => { /* config without forbiddenTerms, and with ['  '] */ });
test('bad workBranch name aborts with exit 5', async () => { /* config workBranch 'a..b' */ });
test('copies are removed and the user repo is unchanged after a run', async () => {
  // snapshot like Task 3 before/after; tempRoot has no <id> dir afterwards
});
```

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner-run.test.ts`
  - Expected: FAIL. 모듈이 없습니다.
- [ ] **Step 3: `runner.cjs`와 `runner-helpers.ts` 구현** (위 순서대로)
- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/runner-run.test.ts`
  - Expected: PASS
- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs server/test/review/runner-helpers.ts server/test/review/runner-run.test.ts
git commit -m "검수 실행기: 일반 실행과 AI 판정(runner.cjs)"
```

---

### Task 6: 게시 준비, 검사, 확인, 게시

**Files:**
- Modify: `scripts/review/runner.cjs`
- Test: `server/test/review/runner-publish.test.ts`

**Interfaces:**
- Consumes: Task 5의 `RunState`, `git.publish`, `git.remoteUrl`, `scan.*`, `lib.publishFileList`, `lib.buildRunJson`, `lib.buildRunRecord`
- Produces (내부)
  - `preparePublish(deps, state) -> Promise<Prepared>`: 설계 5.3-6의 1–4단계
    ```
    Prepared = { files: { name, bytes }[], allSha256, folderBase, findings }
    ```
  - `toPublishContext(state, prepared) -> PublishContext`
  - `confirmPrepared(deps, pc: PublishContext, mode: 'run'|'republish') -> Promise<{ ok: true, pc: PublishContext } | { ok: false, exit: 2|4|5 }>`: 검사와 확인을 맡습니다. 게시는 하지 않습니다.
  - `publishPrepared(deps, pc: PublishContext) -> Promise<{ publish: PublishResult, exit: number }>`: `git.publish`와 공통 표 처리를 맡습니다.
  - 일반 실행은 `confirmPrepared(…, 'run')` 뒤 바로 `publishPrepared`를 부릅니다. `-Publish`는 그 사이에 원격 확인을 넣습니다(Task 7).
  - `keepPending(deps, runId, files)`: 허용 파일만 `dataRoot/review-pending/<id>/`에 씁니다.

**순서 (설계 5.3-6, 5.3-7)**
1. 게시 파일 만들기
   1. 사용자 폴더를 바꿉니다.
   2. 답 해시를 만들고, 그것으로 `run.json`을 만든 뒤, 전체 해시를 만듭니다.
   3. 실행 기록 `review-runs/<id>.json`(`lib.buildRunRecord`)을 먼저 씁니다. 게시 결과는 끝에서 다시 씁니다.
2. 검사: `scan.scanFiles`(파일들, `<folder>` 예정 이름, `<message>` 커밋 메시지). 걸리면 파일 이름·줄·종류만 출력하고 `pending`에 보관한 뒤 종료 코드 2입니다.
3. 확인(`config.confirmBeforePublish`가 `true`일 때)
   - 미리보기 `tempRoot/<id>-preview/preview.txt`를 씁니다. 맨 위에 실행 ID, 폴더 이름, 게시 대상(`displayTarget`)을 적고, 파일마다 `===== <name> =====` 경계를 넣습니다.
   - `deps.confirm({ previewPath, runId, folder, displayTarget })`을 부릅니다.
   - `'yes'`가 아니면 `pending`에 보관하고 종료 코드 4입니다.
   - 확인 뒤 게시 파일(메모리의 바이트가 아니라, 확인 중 바뀔 수 있는 `tempDir/publish-files/`의 파일)을 다시 읽어 SHA-256을 봅니다. 다르면 모드에 따라 다릅니다.
     - `run`: 다시 읽은 내용으로 1-2(해시, `run.json`), 2(검사), 3(확인)을 다시 합니다. 이때 실행 기록의 `runJson`과 `allSha256`은 아직 게시 전이므로 새 값으로 바꿔 씁니다. 이 반복은 최대 3번이고, 넘으면 종료 코드 5입니다.
     - `republish`: 다시 만들지 않고 종료 코드 5로 멈춥니다. 보관 폴더와 실행 기록은 그대로 둡니다.
   - Ruling: 일반 실행에서 실행 기록을 바꿔 쓰는 것은 아직 한 번도 게시되지 않았고, 바뀐 내용도 처음부터 다시 검사·확인을 받기 때문입니다. 한 번이라도 보관된 뒤(`-Publish`)에는 기록을 바꾸지 않습니다.
4. 게시(`git.publish`). `onFolderChanged`는 `deps.confirm`을 다시 부릅니다. 결과는 공통 표대로 처리합니다.
5. 완료 문구: 게시되면 실제 폴더 이름과 `완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.`를 출력합니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`runner-publish.test.ts`)

```ts
test('happy path publishes both answers and prints the done line', async () => {
  const d = makeDeps();
  expect(await runner.main([REQ], d)).toBe(0);
  expect(lsResults(d)).toEqual([`reviews/${FOLDER}/codex.md`, `reviews/${FOLDER}/gemini.md`, `reviews/${FOLDER}/run.json`]);
  expect(d.lines.at(-1)).toBe('완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.');
  expect(runRecord(d)).toMatchObject({ publish: { state: 'published', folder: `reviews/${FOLDER}` }, exit: { code: 0 } });
});
test('one side fails: publish the other only, exit 1', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  expect(await runner.main([REQ], d)).toBe(1);
  expect(lsResults(d)).toEqual([`reviews/${FOLDER}/codex.md`, `reviews/${FOLDER}/run.json`]);
  expect(runJson(d).agents.gemini.state).toBe('failed');
});
test('both fail: nothing published, exit 1', async () => {
  const d = makeDeps({ fake: { codex: 'fail', gemini: 'empty' } }); const head = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(1); assertNothingPublished(d, head); expect(pending(d)).toBeNull();
});
test('forbidden value: exit 2, nothing pushed, value never printed, kept in pending', async () => {
  const d = makeDeps({ fake: { codex: 'leak' } }); const head = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(2);
  assertNothingPublished(d, head);
  expect(d.lines.join('\n')).toMatch(/codex\.md.*\d+.*ipv4/); expect(d.lines.join('\n')).not.toContain('10.20.30.40');
  expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']);
});
test('confirm receives runId, folder and a display target without the raw url', async () => {
  const seen: any[] = [];
  const d = makeDeps({ confirm: async (p: any) => (seen.push({ ...p, text: readFileSync(p.previewPath, 'utf8') }), 'yes') });
  await runner.main([REQ], d);
  expect(seen[0]).toMatchObject({ runId: RUN_ID, folder: `reviews/${FOLDER}`, displayTarget: '<로컬 저장소>' });
  expect(seen[0].text).toMatch(/===== codex\.md =====[\s\S]*===== gemini\.md =====[\s\S]*===== run\.json =====/);
  expect(seen[0].text).not.toContain(d.r.results); expect(d.lines.join('\n')).not.toContain(d.r.results);
  expect(readFileSync(runRecordPath(d), 'utf8')).not.toContain(d.r.results);
  expect(existsSync(seen[0].previewPath)).toBe(false);
});
test('confirm no / eof → exit 4, nothing pushed, files kept in pending', async () => {
  for (const ans of ['no', 'eof'] as const) { const d = makeDeps({ confirm: async () => ans }); const head = remoteHead(d);
    expect(await runner.main([REQ], d)).toBe(4); assertNothingPublished(d, head);
    expect(pending(d)).toEqual(['codex.md', 'gemini.md', 'run.json']); }
});
test('a harmless change during confirm asks again before publishing', async () => {
  let n = 0; const d = makeDeps({ confirm: async () => { if (n++ === 0) appendToPublishFile(d, 'codex.md', '\n추가 줄\n'); return 'yes'; } });
  expect(await runner.main([REQ], d)).toBe(0); expect(n).toBe(2);
  expect(remoteFile(d, 'codex.md')).toContain('추가 줄');
});
test('files changed on every confirm stop with 5 after 3 rounds', async () => { /* confirm always appends → exit 5, nothing pushed */ });
test('files changed during confirm are rescanned and blocked', async () => {
  const d = makeDeps({ confirm: async ({ previewPath }: any) => { appendToPublishFile(d, 'codex.md', '\n10.20.30.40\n'); return 'yes'; } });
  const head = remoteHead(d);
  expect(await runner.main([REQ], d)).toBe(2); assertNothingPublished(d, head);
});
test('confirmBeforePublish false publishes without calling confirm', async () => { /* config flag; confirm spy never called; exit 0 */ });
test('push_denied keeps pending and exits 3', async () => { /* installHook(results, 'pre-receive', deny) */ });
test('push error but actually published counts as published', async () => { /* setGitResultOverride for 'push' after the hook accepted → exit 0, no pending */ });
test('unknown after push error keeps pending, exits 3 and tells the user to check before -Publish', async () => { /* override push failure + unreachable checkPublished */ });
test('integrity failure exits 5 and keeps nothing in pending', async () => {
  // observer changes a file in the publish clone after 'add'
  expect(code).toBe(5); expect(pending(d)).toBeNull(); expect(runRecord(d).publish.state).toBe('not_published');
});
test('the preview folder survives being locked but does not raise exit 6', async () => {
  // deps.removeDir stub throws only for the "-preview" path
  expect(code).toBe(0); expect(d.lines.join('\n')).toMatch(/미리보기/);
});
```

  - `appendToPublishFile`, `remoteFile`, `runRecordPath`, `FOLDER`, `RUN_ID`, `REQ`는 시험 도우미입니다.
  - 미리보기 내용은 `confirm` 안에서 읽어 둡니다. 실행이 끝나면 미리보기 폴더는 지워지기 때문입니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner-publish.test.ts`
  - Expected: FAIL. 게시 단계가 없어서 결과 브랜치가 비어 있습니다.
- [ ] **Step 3: 구현** (위 순서대로)
- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/runner-run.test.ts test/review/runner-publish.test.ts`
  - Expected: PASS
- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs scripts/review/lib.cjs server/test/review/runner-publish.test.ts server/test/review/runner-helpers.ts
git commit -m "검수 실행기: 게시 준비, 검사, 확인, 게시"
```

---

### Task 7: 다시 실행 `-Rerun`과 다시 게시 `-Publish`

**Files:**
- Modify: `scripts/review/runner.cjs`
- Test: `server/test/review/runner-rerun-publish.test.ts`

**Interfaces:**
- Consumes: `lib.parseRunRecord`, `git.isReachable`, `git.checkPublished`, Task 6의 `confirmPrepared`(`'republish'` 모드), `publishPrepared`, `keepPending`
- Produces: 없음(모드 두 개)

**`-Rerun` (설계 5.3.1)**
1. `review-runs/<id>.json`을 `parseRunRecord`로 읽습니다. 없거나 `null`이면 5입니다.
2. `git.isReachable`로 기록의 커밋을 확인합니다. `false`이면 "새로 실행해 주세요"를 안내하고 5입니다.
3. 그 커밋에서 요청문을 읽어 해시를 비교합니다. 다르면 5입니다.
4. 작업 브랜치 끝이 그 커밋과 다르면 `이전 커밋 기준으로 다시 검수합니다`를 출력합니다.
5. 요청한 CLI만 Task 5의 5–9단계를 거칩니다. 사본은 기록의 커밋으로 만듭니다.
6. 새 실행 ID를 쓰고 `run.json`에 `rerunOf`를 적습니다. 그 뒤는 Task 6과 같습니다.

**`-Publish` (설계 5.3.2, 9단계)**

| 단계 | 실패하면 |
|---|---|
| 1. UUID 확인 | 5 |
| 2. `review-pending/<id>`가 `review-pending`의 바로 아래에 있고 폴더이며 링크가 아님(`lstat`) | 5 |
| 3. 안의 항목이 모두 일반 파일이고 이름이 `codex.md`·`gemini.md`·`run.json` 가운데 하나임 | 5 |
| 4. `run.json`이 JSON이고 `runId`가 `<id>`와 같음 | 5 |
| 5. `review-runs/<id>.json`이 있고, `runJson`의 `commit`·`requestSha256`·`agents`의 상태·`files`가 보관본 `run.json`과 같으며, 보관 파일 전체의 SHA-256이 `allSha256`과 같음 | 5 |
| 6. 실행 기록과 보관 파일로 `PublishContext`를 복원하고, `confirmPrepared(…, 'republish')`로 현재 설정 검사와 확인을 함. 확인 중 파일이 바뀌면 5 | 2 / 4 / 5 |
| 7. `git.checkPublished`: `published`이면 게시하지 않고 보관 폴더를 지운 뒤 0, `content_mismatch`이면 알리고 5, `unknown`이면 3, `not_published`이면 다음 단계 | |
| 8. `publishPrepared`. `git.publish`는 새 게시 사본에서 하고, 재시도마다 같은 실행 ID를 다시 확인함 | 공통 표 |
| 9. 성공하면 보관 폴더를 지움 | |

- 실패하거나 취소되어 멈추면 보관 폴더와 실행 기록을 그대로 둡니다. 예외는 두 가지뿐입니다.
  - 7단계에서 같은 실행 ID와 같은 내용이 이미 게시된 것이 확인된 경우: 보관 폴더를 지우고 0으로 끝냅니다.
  - 8단계 결과가 `published`(`already` 포함)인 경우: 보관 폴더를 지웁니다.
- 8단계에서 무결성·작성자 검증이 실패해도(코드 5) 보관 폴더는 지우지 않습니다.
- 실행 기록은 `exit`와 `publish`만 갱신합니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`runner-rerun-publish.test.ts`)

```ts
test('-Rerun uses the previous commit and hash even after the branch moved', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } }); await runner.main([REQ], d);
  pushNewCommit(d);
  const d2 = makeDeps({ reuse: d, uuid: RUN_ID_2 });
  expect(await runner.main(['-Rerun', RUN_ID, '-Only', 'gemini'], d2)).toBe(0);
  expect(runJson(d2, RUN_ID_2)).toMatchObject({ commit: runJson(d).commit, rerunOf: RUN_ID });
  expect(d2.lines.join('\n')).toContain('이전 커밋 기준으로 다시 검수합니다');
  expect(d2.spawned('codex')).toBe(0);
});
test.each(['missing_record', 'bad_record', 'unreachable_commit', 'hash_changed'])('-Rerun stops with 5 on %s', async (c) => {
  // unreachable_commit: rewrite origin branch (force) so the old commit is no longer an ancestor
  // hash_changed: edit the stored record's requestSha256
  expect(code).toBe(5); expect(d2.spawned('codex') + d2.spawned('gemini')).toBe(0);
});
test('-Publish republishes a cancelled run and removes pending', async () => {
  const d = makeDeps({ confirm: async () => 'no' }); await runner.main([REQ], d);
  expect(await runner.main(['-Publish', RUN_ID], { ...d, confirm: async () => 'yes' })).toBe(0);
  expect(pending(d)).toBeNull(); expect(lsResults(d)).toContain(`reviews/${FOLDER}/run.json`);
});
test.each([
  ['not a uuid', 'bad-id'],
  ['pending is a link', 'link'],                 // win32: fs.symlinkSync(absTarget, link, 'junction'); others: 'dir' symlink
  ['extra file', 'extra'],
  ['nested dir', 'subdir'],
  ['run.json not json', 'badjson'],
  ['runId differs', 'runid'],
  ['record missing', 'norecord'],
  ['answer edited', 'edited'],
  ['answer and run.json edited together', 'edited-both'],
])('-Publish refuses %s with 5, leaves pending, pushes nothing', async (_n, c) => {
  expect(code).toBe(5); assertNothingPublished(d, head); if (c !== 'bad-id') expect(pending(d)).not.toBeNull();
});
test('-Publish rescans with the current config: a term added since blocks with 2', async () => {
  // after cancel, add a word present in codex.md to forbiddenTerms
  expect(code).toBe(2); assertNothingPublished(d, head); expect(pending(d)).not.toBeNull();
});
test('-Publish asks again and a refusal keeps pending with 4', async () => { /* confirm 'no' on republish */ });
test('-Publish: a file changed during confirm stops with 5 and keeps pending and the record unchanged', async () => {
  // record bytes before; confirm appends to the pending codex.md copy in the publish dir
  expect(code).toBe(5); assertNothingPublished(d, head);
  expect(readFileSync(runRecordPath(d), 'utf8')).toMatch(sameRunJsonAndHashesAs(before));
});
test('two concurrent -Publish of the same run publish it once', async () => {
  const [a, b] = await Promise.all([runner.main(['-Publish', RUN_ID], dA), runner.main(['-Publish', RUN_ID], dB)]);
  expect([a, b].sort()).toEqual([0, 0]); expect(runFoldersFor(d.r, RUN_ID)).toHaveLength(1);
});
test('-Publish finds the same run already remote with same content: deletes pending, no push', async () => {
  // publish once, then copy files back to pending as if push had been thought failed
  expect(code).toBe(0); expect(pushCount(d)).toBe(0); expect(pending(d)).toBeNull();
});
test('-Publish with same run id remote but different content: 5, keeps pending', async () => { /* edit remote codex.md via a second clone */ });
test('-Publish with the remote unreachable: 3, keeps pending', async () => { /* publishUrl → missing bare */ });
```

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner-rerun-publish.test.ts`
  - Expected: FAIL. 두 모드가 없습니다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/runner-rerun-publish.test.ts`
  - Expected: PASS
- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs server/test/review/runner-rerun-publish.test.ts server/test/review/runner-helpers.ts
git commit -m "검수 실행기: 다시 실행과 다시 게시"
```

---

### Task 8: 사전 확인 `-Check`과 자체 시험 `-SelfTest`

**Files:**
- Modify: `scripts/review/runner.cjs`
- Create: `scripts/review/selftest-agent.cjs`
- Test: `server/test/review/runner-check-selftest.test.ts`

**Interfaces:**
- Consumes: `git.checkPushable`, `agents.*`, Task 5–6의 흐름
- Produces: `SELFTEST_CASES: { name: string, mode: 'ok'|'leak', confirm: 'yes'|'no'|'eof', expectExit: number, expectPublished: boolean }[]`
  - `정상`: ok, yes, 0, true
  - `금지 값`: leak, yes, 2, false
  - `거절`: ok, no, 4, false
  - `입력 종료`: ok, eof, 4, false

**`-Check` (설계 5.6)**
- 항목마다 `통과: <항목>` 또는 `실패: <항목> <이유 코드>` 한 줄을 냅니다. 모두 통과하면 0, 아니면 5입니다.
  1. git, Node 버전
  2. 설정
  3. `git ls-remote`
  4. `git.checkPushable`
  5. CLI별 `resolveCli`, 도움말, 버전
  6. 인증: 빈 임시 폴더를 `cwd`로 씁니다.
  7. 인증이 통과한 CLI만 짧은 시험 실행을 합니다. 빈 임시 폴더에서 지시문 `판정: OK 라고만 답하세요`를 보내고, 허용값 `['OK']`, 2분 제한입니다.
- 원격 브랜치를 만들거나 바꾸지 않습니다.

**`-SelfTest` (설계 5.6)**
- 사용자 설정 파일을 읽지 않습니다. 시험용 설정(`forbiddenTerms: ['selftest-term']`)을 코드에 둡니다.
- 환경을 따로 만듭니다. `deps.env`를 복사한 뒤 `HOME`, `USERPROFILE`을 자체 시험 폴더의 `home`으로, `CODEX_HOME`을 `home/.codex`로 바꿉니다. 이 `home`에 아래를 만듭니다.
  - `.gemini/settings.json`(`{ "selectedAuthType": "oauth-personal" }`)
  - 빈 `.gitconfig`
- 실제 CLI 로그인과 사용자 git 설정에 기대지 않습니다. 가짜 CLI의 `login status`는 성공을 답합니다.
- 작업 저장소를 만들 때의 커밋은 `git.runGit(ctx, 'local', …)`으로 합니다. 고정 작성자가 쓰이므로 전역 작성자가 없는 CI에서도 됩니다.
- 예전 폴더 자동 정리를 하지 않습니다.
- 임시 폴더 안에 아래를 만듭니다.
  - 작업 저장소와 그 원격(bare). 판정 줄이 든 요청문 하나를 커밋합니다.
  - 결과 bare 저장소
- `repo`, `publishUrl`, `homedir`, `dataRoot`, `tempRoot`를 모두 그 안으로 돌린 `Deps`로 `SELFTEST_CASES`를 차례로 돌립니다.
  - `resolveCli`는 `selftest-agent.cjs`를 가리킵니다. 이 파일은 `ok`·`leak` 두 모드와 `--help`·`--version`·`login status` 응답만 있습니다.
  - `confirm`은 경우에 적힌 값을 돌려주는 함수입니다.
  - 게시 대상 검사는 `confirm`이 아니라 흐름 안에서 합니다. `-SelfTest`에서는 `git.publish`를 부르기 직전에 `url`이 시험 결과 bare 경로와 같은지 보고, 다르면 throw합니다.
- 각 경우의 종료 코드와 게시 여부가 기대와 같으면 `통과: <이름>`을 출력합니다. 모두 같으면 0, 하나라도 다르면 1입니다.
- 실제 `git.remoteUrl`, 사용자 저장소, 사용자 홈은 쓰지 않습니다.
- 다른 인자와 함께 쓸 수 없습니다. 이것은 `parseArgs`가 이미 막습니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`runner-check-selftest.test.ts`)

```ts
test('-Check reports each item and never touches the results branch', async () => {
  const d = makeDeps(); const head = remoteHead(d);
  expect(await runner.main(['-Check'], d)).toBe(0);
  expect(remoteHead(d)).toBe(head);
  for (const item of ['git', 'node', '설정', '원격 읽기', 'push 사전 검사', 'codex', 'gemini', '인증', '시험 실행']) expect(d.lines.join('\n')).toContain(item);
});
test('-Check passes when the results branch already exists', async () => {
  const d = makeDeps(); await runner.main([REQ], d); const head = remoteHead(d);
  expect(await runner.main(['-Check'], { ...d, uuid: () => RUN_ID_2 })).toBe(0); expect(remoteHead(d)).toBe(head);
});
test('-Check skips the trial run for a CLI whose auth fails and exits 5', async () => {
  const d = makeDeps({ geminiSettings: { selectedAuthType: 'gemini-api-key' } });
  expect(await runner.main(['-Check'], d)).toBe(5); expect(d.spawned('gemini')).toBe(0);
  expect(d.lines.join('\n')).toMatch(/실패: .*gemini.*unsupported_method/);
});
test('-SelfTest returns 0 and every git call stays inside its own temp root', async () => {
  const calls: { args: string[], cwd: string }[] = []; git.setGitObserver((args: string[], cwd: string) => calls.push({ args, cwd }));
  const d = makeDeps();
  expect(await runner.main(['-SelfTest'], d)).toBe(0);
  const root = selfTestRoot(d);                        // the tempRoot subfolder -SelfTest created, read from its output line
  const inside = (p: string) => { const rel = relative(root, p); return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)); };
  for (const c of calls) { expect(inside(c.cwd)).toBe(true); for (const a of c.args) expect(a).not.toContain(d.r.root); }
  expect(existsSync(join(d.dataRoot, 'review-runs'))).toBe(false);     // user dataRoot untouched
  expect(statSync(join(d.homedir, '.gemini/settings.json')).mtimeMs).toBe(homeGeminiMtimeBefore);   // user home not touched
});
test('-SelfTest passes with an empty user home and no user git identity', async () => {
  const d = makeDeps({ homedir: tempDir(), env: { HOME: tempDir(), USERPROFILE: tempDir() } });
  expect(await runner.main(['-SelfTest'], d)).toBe(0);
});
test('-SelfTest never reads the user config', async () => {
  const d = makeDeps({ config: 'not json' }); expect(await runner.main(['-SelfTest'], d)).toBe(0);
});
test('-SelfTest fails with 1 when a case does not match', async () => {
  // deps.selfTestCases override with expectExit 0 for the leak case
  expect(await runner.main(['-SelfTest'], { ...makeDeps(), selfTestCases: BROKEN })).toBe(1);
});
```

  - 마지막 시험을 위해 `Deps`에 `selfTestCases?`를 더합니다(시험 전용).

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner-check-selftest.test.ts`
  - Expected: FAIL. 두 모드가 없습니다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
  - Run: `npm -w server exec vitest run test/review/runner-check-selftest.test.ts`
  - Expected: PASS
- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs scripts/review/selftest-agent.cjs server/test/review/runner-check-selftest.test.ts server/test/review/runner-helpers.ts
git commit -m "검수 실행기: 사전 확인과 자체 시험"
```

---

### Task 9: 중단, 정리, 종료 코드

**Files:**
- Modify: `scripts/review/runner.cjs`
- Test: `server/test/review/runner-exit.test.ts`

**Interfaces:**
- Consumes: `RunState.controller`, `RunState.handles`, `lib.cleanupEligible`, `deps.isPidAlive`, `deps.removeDir`
- Produces: `decideExit(p: { aiExit: 0|1|null, publishExit: number|null, interrupted: boolean, cleanupFailed: boolean }) -> { code: number, original: number }`: 순수 함수로 내보냅니다(시험용).

**정한 것**
- **종료 절차:** `once` 래퍼로 한 번만 실행합니다. Ctrl+C, 제한 시간, 오류가 겹쳐도 한 번입니다.
  1. `controller.abort()`를 부릅니다. 이후 git과 AI는 새 작업이나 재시도를 시작하지 않습니다.
  2. **모든** 핸들의 `kill()`을 부릅니다. 이미 끝난 핸들은 자기 `killConfirmed`를 돌려줍니다(Task 4). 그래서 시간 초과로 먼저 끝났지만 종료를 확인하지 못한 AI도 정리 실패로 잡힙니다.
  3. 진행 중인 `git.publish`가 있으면 그것이 끝날 때까지 기다립니다. push가 시작됐으면 `publish`가 끝나기를 기다리는 시간은 `finishOnAbort`의 60초와 재확인 시간을 합친 것입니다. 그 결과가 게시 상태이고, 기록은 흐름 한 곳에서만 합니다. 종료 절차는 게시 결과를 따로 쓰지 않습니다.
  4. 모든 `kill()`이 `true`이면 사본과 게시 사본을 지웁니다. 하나라도 `false`이거나 지우지 못하면 지우지 않고 `cleanupFailed`로 둡니다.
  5. 요약을 출력하고, 실행 기록의 `exit`와 `publish`를 갱신합니다.
- **SIGINT:** 종료 절차를 부르고 `interrupted: true`로 둡니다. 두 번째 SIGINT는 무시하고 "정리 중입니다" 한 줄을 냅니다.
- **`decideExit`:** 우선순위는 `6 > 130 > 2 > 3 > 4 > 5 > 1 > 0`입니다. `original`은 6을 빼고 같은 규칙을 적용한 값입니다.
- **정리 실패 요약:** 코드 6이어도 원래 결과를 함께 찍습니다.
  - 게시되었으면 `검수 결과 게시 완료`와 `다시 게시할 필요는 없습니다`를 찍습니다.
  - `정리 실패로 임시 사본 <n>개가 남았습니다`와 남은 폴더 위치를 찍습니다.
  - 사용자 중단이었으면 그 사실도 찍습니다.
- **예전 폴더 정리:** 일반 실행, `-Rerun`, `-Publish`를 시작할 때 한 번 합니다(`-Check`, `-SelfTest`는 하지 않습니다). 대상과 판정:
  - `tempRoot`의 `<UUID>`: `temp`
  - `tempRoot`의 `<UUID>-preview`: `preview`
  - `review-pending`의 `<UUID>`: `pending`
  - `review-runs`의 `<UUID>.json`: `record`

- [ ] **Step 1: 실패하는 테스트 작성** (`runner-exit.test.ts`)

```ts
test.each([
  [{ aiExit: 1, publishExit: 2, interrupted: false, cleanupFailed: false }, { code: 2, original: 2 }],
  [{ aiExit: 1, publishExit: 3, interrupted: false, cleanupFailed: false }, { code: 3, original: 3 }],
  [{ aiExit: 1, publishExit: 4, interrupted: false, cleanupFailed: false }, { code: 4, original: 4 }],
  [{ aiExit: 0, publishExit: 0, interrupted: false, cleanupFailed: true }, { code: 6, original: 0 }],
  [{ aiExit: null, publishExit: null, interrupted: true, cleanupFailed: true }, { code: 6, original: 130 }],
  [{ aiExit: null, publishExit: null, interrupted: true, cleanupFailed: false }, { code: 130, original: 130 }],
  [{ aiExit: 1, publishExit: 0, interrupted: false, cleanupFailed: false }, { code: 1, original: 1 }],
  [{ aiExit: 0, publishExit: 0, interrupted: false, cleanupFailed: false }, { code: 0, original: 0 }],
])('decideExit %j', (input, expected) => expect(runner.decideExit(input)).toEqual(expected));
test('SIGINT during agents: tree killed, copies removed, exit 130, not_published, second SIGINT ignored', async () => {
  const d = makeDeps({ fake: { codex: 'hang', gemini: 'hang' } }); const head = remoteHead(d);
  const p = runner.main([REQ], d); await waitFor(READY); d.fireSignal(); d.fireSignal();
  expect(await p).toBe(130); assertNothingPublished(d, head);
  expect(d.lines.filter((l) => l.includes('정리 중입니다')).length).toBe(1);
  expect(readdirSync(d.tempRoot).filter(isUuid)).toEqual([]);
});
test('SIGINT during push: the push finishes and the run reports published with 130', async () => {
  // installHook(results, 'pre-receive', 'touch "$STARTED"; sleep 2; exit 0'); fire signal after waitFor(STARTED)
  expect(code).toBe(130); expect(runRecord(d).publish.state).toBe('published'); expect(remoteHead(d)).not.toBe(head);
  expect(pending(d)).toBeNull();
});
test('SIGINT during git clone stops the clone and starts no later step', async () => {
  // observer fires the signal at the first 'fetch' of makeReviewCopy; no agent starts; no 'push'
  expect(code).toBe(130); expect(d.spawned('codex') + d.spawned('gemini')).toBe(0);
});
test('cleanup failure after a successful publish: exit 6, original 1, publish still reported', async () => {
  // codex ok; gemini 'hang' with timeoutMs 500. deps.runAgent wraps the real one: for gemini, done resolves with
  // { ...raw, killConfirmed: false } and kill() resolves false (spy). The real process is killed by the test in finally.
  expect(geminiKillSpy).toHaveBeenCalled();
  expect(code).toBe(6);
  const out = d.lines.join('\n');
  expect(out).toContain('검수 결과 게시 완료'); expect(out).toContain('다시 게시할 필요는 없습니다'); expect(out).toMatch(/정리 실패로 임시 사본 \d+개가 남았습니다/);
  expect(runRecord(d).exit).toEqual({ code: 6, original: 1 }); expect(runRecord(d).publish.state).toBe('published');
  expect(existsSync(join(d.tempRoot, RUN_ID))).toBe(true);
});
test('old folders are cleaned only when eligible, by kind', async () => {
  // tempRoot: stale UUID dir with dead pid (removed), same with live pid (kept), link to an outside dir named as a UUID (kept, target untouched;
  //           win32: fs.symlinkSync(absTarget, link, 'junction')), fresh dir (kept),
  //           stale "<uuid>-preview" (removed), "notes" dir (kept)
  // dataRoot/review-pending: 31-day UUID dir (removed), 29-day (kept); review-runs: 31-day <uuid>.json (removed), other.json (kept)
});
```

  - `d.fireSignal()`는 `makeDeps`가 `onSignal`로 받은 처리기를 부릅니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner-exit.test.ts`
  - Expected: FAIL. `decideExit`가 없습니다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인, 그리고 review 전체**
  - Run: `npm -w server exec vitest run test/review`
  - Expected: PASS. 모든 review 시험 파일이 통과해야 합니다.
- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs server/test/review/runner-exit.test.ts server/test/review/runner-helpers.ts
git commit -m "검수 실행기: 중단, 정리, 종료 코드"
```

---

### Task 10: 입구, 문서, Windows CI

**Files:**
- Create: `scripts/review/review.ps1` (UTF-8 BOM)
- Create: `scripts/review/review.config.example.json`
- Create: `scripts/review/README.md`
- Create: `docs/review-runner-field-check.md`
- Modify: `.github/workflows/agent-windows.yml`
- Test: `server/test/review/scripts.test.ts`

**Interfaces:**
- Consumes: `runner.main` (`node runner.cjs <args>`로 실행)
- Produces:
  - `review.ps1`
    - 인자를 그대로 전달합니다(`param()` 없이 `$args`).
    - `node`가 없거나 버전이 22보다 낮으면 `Node 22 이상이 필요합니다`를 출력하고 종료 코드 5로 끝납니다.
    - `& node "$PSScriptRoot\runner.cjs" @args; exit $LASTEXITCODE`
    - `[Console]::OutputEncoding`을 UTF-8로 맞춥니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`scripts.test.ts`)

```ts
test('review.ps1 is UTF-8 with BOM and forwards args and exit code', () => {
  const b = readFileSync(resolve(ROOT, 'scripts/review/review.ps1'));
  expect([...b.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const t = b.toString('utf8');
  expect(t).toContain('runner.cjs'); expect(t).toMatch(/@args/); expect(t).toMatch(/exit \$LASTEXITCODE/); expect(t).toContain('Node 22 이상이 필요합니다');
});
test('example config validates and contains no real values', () => {
  const cfg = JSON.parse(readFileSync(resolve(ROOT, 'scripts/review/review.config.example.json'), 'utf8'));
  expect(lib.validateConfig(cfg).ok).toBe(true);
  expect(scan.scanText(JSON.stringify(cfg, null, 1), { forbiddenTerms: ['__none__'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: '/nonexistent' })).toEqual([]);
});
test('README documents every mode and the Claude-side rules', () => {
  const t = readFileSync(resolve(ROOT, 'scripts/review/README.md'), 'utf8');
  for (const s of ['-Check', '-SelfTest', '-Only', '-Rerun', '-Publish', 'review-results', '믿을 수 없는 검토 자료', '%LOCALAPPDATA%\\BinyAI\\review.config.json']) expect(t).toContain(s);
});
test('windows workflow runs review tests, parses review.ps1 and self-tests on 5.1 and 7', () => {
  const y = readFileSync(resolve(ROOT, '.github/workflows/agent-windows.yml'), 'utf8');
  for (const s of ["'scripts/review/**'", "'server/test/review/**'", 'npx vitest run test/agent test/review', 'scripts/review/review.ps1', 'shell: pwsh', 'shell: powershell', '-SelfTest'])
    expect(y).toContain(s);
});
test('no source file under scripts/review mentions the bypass flag', () => { /* same as Task 4 allReviewSources */ });
```

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/scripts.test.ts`
  - Expected: FAIL. 파일이 없습니다.

- [ ] **Step 3: 파일 작성**
  - `review.config.example.json`
    - `forbiddenTerms: ["고객A", "회사A"]`
    - `forbiddenHosts: ["internal.example.invalid"]`
    - `publicHosts: []`
    - 나머지는 기본값입니다.
    - 스캔 결과가 비어야 합니다. `*.invalid`는 허용 호스트이고 `forbiddenHosts`는 시험 옵션에서 비웠으므로 `host` 종류도 나오지 않아야 합니다.
  - `README.md`
    - 설치: Node, git 인증, 두 CLI 로그인, 설정 파일 복사
    - 명령별 사용법, 종료 코드 표, 한계(설계 3절, 그리고 래퍼가 먼저 끝나면 자식 프로세스가 남을 수 있다는 점)
    - `unknown`으로 끝났을 때는 결과 브랜치를 먼저 확인하고 `-Publish`하라는 안내
    - **Claude 쪽 절차:** 설계 5.8을 그대로 옮깁니다. 결과를 고르는 순서, 합치는 규칙, "믿을 수 없는 검토 자료" 규칙을 넣습니다.
    - 요청문에 판정 줄을 넣어야 한다는 규칙도 적습니다.
  - `docs/review-runner-field-check.md`: 설계 7절의 1–7을 체크 목록으로 옮깁니다. 공유 주의 문구도 넣습니다.
  - `agent-windows.yml`
    - 기존 `on.push.paths`·`on.pull_request.paths`에 `'scripts/review/**'`, `'server/test/review/**'`를 더합니다.
    - `Agent tests` 단계 명령을 `npx vitest run test/agent test/review`로 바꿉니다.
    - 5.1 구문 검사 목록에 `'scripts/review/review.ps1'`를 더합니다.
    - 새 단계 두 개를 더합니다.
      - `shell: powershell`로 `./scripts/review/review.ps1 -SelfTest`
      - `shell: pwsh`로 같은 명령
      - 두 단계 모두 `$LASTEXITCODE`가 0이 아니면 실패합니다.
    - 기존 단계의 내용은 바꾸지 않습니다. 단, `Agent tests` 명령은 인자만 더합니다.

- [ ] **Step 4: 통과 확인, 그리고 전체**
  - Run: `npm -w server exec vitest run test/review/scripts.test.ts && npm test && npm run build`
  - Expected: 모두 PASS, 빌드 성공. 기존 테스트 수는 그대로이고, review 테스트만 늘어야 합니다.

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/review.ps1 scripts/review/review.config.example.json scripts/review/README.md docs/review-runner-field-check.md .github/workflows/agent-windows.yml server/test/review/scripts.test.ts
git commit -m "검수 실행기: PowerShell 입구, 사용법, 현장 확인 목록, Windows CI"
```

- [ ] **Step 6: push 후 Windows CI 확인**
  - push: `git push origin claude/bold-mccarthy-pqbsjw`
  - 확인 대상: push한 전체 커밋 해시(`git rev-parse HEAD`)
  - 조회: `gh api "repos/huynsolm/dashboard/actions/runs?head_sha=<전체 해시>&per_page=20"`. 경로 전체를 따옴표로 감쌉니다.
  - 결과에서 `name`이 `agent-windows` 워크플로 이름인 실행을 고릅니다. `status: completed`가 될 때까지 몇 분 간격으로 다시 조회합니다.
  - 그 실행의 jobs(`gh api "repos/huynsolm/dashboard/actions/runs/<id>/jobs"`)에서 Vitest, 5.1 구문 검사, `powershell -SelfTest`, `pwsh -SelfTest` 단계가 각각 `success`인지 봅니다.
  - Expected: 실행 `conclusion: success`이고, 네 단계가 모두 `success`
  - 실패하면 로그를 보고 원인을 고칩니다. 테스트를 건너뛰거나 지워서 통과시키지 않습니다.

---

## 1차 검수 반영

두 검수 모두 "고친 뒤 구현"이었습니다. 번호 앞에 Codex는 `C-`, Antigravity는 `A-`를 붙였습니다.

| 지적 | 반영 |
|---|---|
| C-P-01, A-P-02 `checkPublished`의 본문 검색 오탐 | `run.json`을 읽어 `runId`를 정확히 비교하고, 파일 목록과 해시까지 봅니다. `content_mismatch`를 더했습니다(Task 3) |
| C-P-02, A-P-02 `-Publish` 9단계 시험 누락 | 단계별 실패 표와 시험 9가지를 넣었습니다. 원격 미변경과 보관 유지도 단언합니다(Task 7) |
| C-P-03, A-P-04 Codex 도움말이 둘로 나뉨 | `--help`와 `exec --help`를 따로 받고, 옵션 값까지 봅니다(Task 4) |
| C-P-04 로그인 판정이 느슨함 | 종료 코드, stdout, stderr를 받고, 부정 문구를 먼저 거릅니다. 인증이 실패한 CLI는 실행 횟수 0을 단언합니다(Task 4, 5, 8) |
| C-P-05, A-P-04 인증 검사 환경 차이 | 사본을 만든 뒤 실제 작업 폴더와 자식 환경으로 확인합니다. `CODEX_HOME`, `config.toml` 없음·주석, 대소문자를 다룹니다(Task 4, 5) |
| C-P-06, A-P-03 git 인터페이스 | `GitContext`를 모든 함수에 넘기고, 사본 만들기는 로컬 모드(`core.autocrlf=false`)로 합니다. 바이너리 읽기와 브랜치 이름 검사를 더했습니다(Task 3) |
| C-P-07, A-P-05 `publish` 반환형 | `reason`과 `attemptedPush`를 더하고, 결과별 종료 코드와 보관 규칙을 표로 정했습니다(Task 3, 5–9 공통) |
| C-P-08 중단 때 git 제외 | `AbortSignal`을 git과 AI에 함께 넘기고, push는 끝날 때까지 기다린 뒤 상태를 봅니다(Task 3, 9) |
| C-P-09, A-P-01 `-Check` dry-run 실패 | 결과 브랜치 위에 시험 커밋을 만들어 dry-run합니다. 브랜치 유무 두 경우를 시험합니다(Task 3, 8) |
| C-P-10, A-P-08 `-Rerun` 원격 도달 | `merge-base --is-ancestor`로 확인합니다(Task 3, 7) |
| C-P-11, A-P-06 Linux와 Windows 래퍼 모순 | 정적 탐색 fixture와 실행용 가짜를 나눴습니다(Task 4) |
| C-P-12 약한 git 시험 단언 | 브랜치 해시 전체 비교, stash 생성 확인, 재시도 횟수, 실제 파일 변경으로 바꿨습니다(Task 3) |
| C-P-13, A-P-06 운영체제별 불안정 | 권한 거부는 서버 쪽 훅으로, 종료 시험은 준비 파일을 기다린 뒤 하고, 래퍼 선종료 모드를 더했습니다. 심볼릭 링크는 `update-index --cacheinfo`로 모든 OS에서 만듭니다(Task 3, 4) |
| C-P-14, A-P-04 가짜 CLI 기능 부족 | 도움말·버전·로그인·`leak`·`barrier`·`parent-exit` 모드와 `runAgent` 주입을 더했습니다(Task 4, 5–9 공통) |
| C-P-15, A-P-07 금지 값 시험 누락 | 모든 접두사, Telegram·JWT 경계, 허용 IPv6 URL, 다른 드라이브, 정확 일치, 작성자 줄 시험을 더했습니다. 예시 설정 시험의 거르기를 없앴습니다(Task 2, 10) |
| C-P-16 정리 함수 범위 | 종류 네 가지로 나눠 판정합니다(Task 1, 9) |
| C-P-17 `-SelfTest` 원격 미접근 확인 | 모든 git 호출의 작업 폴더와 인자가 자체 시험 폴더 안인지 봅니다. 사용자 설정과 정리를 건너뜁니다(Task 8) |
| C-P-18 통합 시험의 차단 확인 | `assertNothingPublished`와 CLI 실행 횟수 단언을 넣고, 동시 실행은 barrier로 확인합니다(Task 5–7) |
| C-P-19 종료 코드 조합 | `decideExit` 표 시험 8가지를 넣었습니다(Task 9) |
| C-P-20, A-P-08 Task 5가 큼 | Task 5–9 다섯 개로 나눴습니다 |
| C-P-21 CI 확인 명령 | 전체 커밋 해시로 실행을 찾고, 네 단계를 각각 확인합니다(Task 10) |
| C-P-22 `..` 이름 | 연속된 점과 영문·숫자 없는 이름을 따로 거부합니다(Task 1) |
| C-P-23 `toHaveProperty`의 점 해석 | `Object.hasOwn`과 키 목록 비교로 바꿨습니다(Task 1) |
| A-P-05 정리 실패 시험 모순 | 한쪽은 성공, 다른 쪽은 `kill()` 실패인 경우로 정해 `original`을 1로 고쳤습니다(Task 9) |
| A-P-08 실행 기록 형태 | `buildRunRecord`/`parseRunRecord`로 형태를 정했습니다(Task 1) |

## 2차 검수 반영

판정은 Codex가 "고친 뒤 구현", Antigravity가 "그대로 구현"이었습니다. 번호 앞에 Codex는 `C-`, Antigravity는 `A-`를 붙였습니다.

| 지적 | 반영 |
|---|---|
| C-Q-01, A-Q-03① Codex 플랫폼 패키지 탐색 | 실행 파일을 직접 찾지 않습니다. 진입 JS로 `--version`을 실행해 판단합니다(`probeCli`, Task 4·5) |
| C-Q-02, A-Q-04① `checkPublished` 결과 변환 | 변환 표를 넣었습니다. `published`/`push_error`, 중단 조합을 종료 코드 표에 더했습니다(Task 3, 5–9 공통) |
| C-Q-03, A-Q-01 무결성 시험이 인덱스를 못 바꿈 | observer는 실행 직전에 부르고, 다시 `git add`하는 경우와 작업 파일만 바꾸는 경우를 나눠 시험합니다(Task 3) |
| C-Q-04 재게시 중 실행 기록 덮어쓰기 | `confirmPrepared`에 `run`/`republish` 모드를 두고, 재게시 중 변경은 5로 멈춥니다. 실행 기록의 처음 부분은 바꾸지 않습니다(Task 1, 6, 7) |
| C-Q-05 게시 대상 주소 노출 | `displayRemote`로 바꾼 값만 보여 주고, 원래 주소가 화면·미리보기·기록에 없는지 시험합니다(Task 1, 6) |
| C-Q-06, A-Q-02② 래퍼 선종료 시험 | 자식이 남는 것을 정상으로 단언하지 않고, 멈추지 않는지만 봅니다. 결과는 기록으로 남기고 `finally`로 정리합니다. 판단은 현장 확인으로 넘깁니다(Task 4) |
| C-Q-07 push 중단 | push는 끝날 때까지 기다리고(최대 60초), 강제로 끝냈으면 3번 재확인한 뒤 `unknown`으로 둡니다. 기록은 흐름 한 곳에서만 합니다(Task 3, 9) |
| C-Q-08 `Deps` 필드 | 최종 `Deps`와 `TestOverrides`, `TestDeps`를 공통 절에 선언했습니다 |
| C-Q-09, A-Q-02④ 실행 횟수 집계 | 가짜 CLI가 호출 종류를 기록하고, `spawned`는 본 검수만 셉니다(Task 4, 5–9 공통) |
| C-Q-10 미리보기 시험 시점 | `confirm` 안에서 읽고, 끝난 뒤 지워졌는지도 봅니다(Task 6) |
| C-Q-11 `RunState` 부족 | `AgentResult`, `RunState`, `RunHandle`, `PublishContext`를 공통 절에 정했습니다 |
| C-Q-12, A-Q-03③ 보관 폴더 규칙 충돌, 확인·게시 묶음 | 예외 두 가지를 적고, 확인(`confirmPrepared`)과 게시(`publishPrepared`)를 나눴습니다(Task 6, 7) |
| C-Q-13, A-Q-04④ 훅 조건 | `installHook`(LF, BOM 없음, 0755)과 실행 표시 파일, 고정 대기 대신 표시 기다리기를 정했습니다(Task 3) |
| C-Q-14, A-Q-04④ 시험 제한 시간 | 통합 시험 60초, barrier 10초, 시험마다 새 barrier 폴더, `afterEach` 정리(Task 3, 4) |
| C-Q-15, A-Q-04③ `-SelfTest` 환경 | 홈·`CODEX_HOME`·Gemini 설정을 자체 시험 폴더에 만들고, 로컬 모드로 커밋하며, `path.relative`로 경계를 봅니다(Task 8) |
| C-Q-16 `checkPublished` 오탐 시험 | 실행 ID로는 없고 `rerunOf`와 본문에만 있는 ID, 같은 ID의 다른 내용 폴더를 시험합니다(Task 3) |
| C-Q-17 동시 재게시 | 재시도마다 같은 실행 ID를 다시 확인합니다. 동시 `-Publish` 시험을 넣었습니다(Task 3, 7) |
| C-Q-18, A-Q-02③ 정리 실패 주입 | `RawRun.killConfirmed`를 두고, 정리 단계가 모든 핸들의 `kill()`을 부릅니다(Task 4, 9) |
| A-Q-02① `runGit`의 `detached` | 명시했습니다(Task 3) |
| A-Q-03② 로그인 확인 환경 | `runCli`도 `childEnv`를 씁니다(Task 5–9 공통, Task 5) |
| A-Q-03④ 금지 값 결과 보관 | 보관하는 이유를 Ruling으로 적었습니다. 확인 중 변경은 확인까지 다시 거치고 3번이 넘으면 멈춥니다(Task 5–9 공통, Task 6) |
| A-Q-04② CRLF 시험 | 전역 `core.autocrlf=true`, `.gitattributes` 없이 시험합니다(Task 3) |

