# PC 검수 실행기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PC에서 `review.ps1 <요청문>` 한 줄을 실행하면 Codex CLI와 Gemini CLI가 검수합니다. 결과는 공개 금지 값 검사를 거쳐 `review-results` 브랜치에 올라가고, Claude가 그 브랜치에서 결과를 읽습니다. 사람이 붙여넣을 필요가 없어집니다.

**Architecture:**
- `scripts/review/` 아래 CommonJS 모듈 6개와 얇은 PowerShell 입구 하나로 만듭니다.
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
| `scripts/review/runner.cjs` | `main(argv, deps)`: 일반 실행, `-Rerun`, `-Publish`, `-Check`, `-SelfTest`. 확인, 보관, 실행 기록, 종료 절차, 예전 폴더 정리, 종료 코드 |
| `scripts/review/review.ps1` | Node 확인, 인자 전달, 종료 코드 반환 |
| `scripts/review/review.config.example.json`, `scripts/review/README.md` | 예시 설정, 사용법, Claude 쪽 절차 |
| `server/test/review/helpers.ts` | 모듈 불러오기, 임시 폴더, 임시 git 저장소(원격 bare 포함), 가짜 CLI 만들기 |
| `server/test/review/fixtures/fake-agent.cjs` | 가짜 CLI. `FAKE_MODE` 환경변수로 동작을 바꿉니다 |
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
  - `normalizeRequestPath(p: string) -> string | null`: 앞의 `./`·`.\`를 떼고 `\`를 `/`로 바꾼 뒤, 정규식에 맞으면 그 값을, 아니면 `null`을 돌려줍니다.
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
  - `cleanupEligible(entry: { name, isSymlink, lock: { runId, pid, startedAt }|null }, nowMs, currentRunId, maxAgeMs, isPidAlive: (pid) => boolean) -> boolean`: 설계 5.3-8의 조건을 모두 만족해야 `true`입니다.
    - Ruling: PID가 살아 있으면 시작 시각을 확인하지 않고 항상 `false`로 둡니다. Windows에서 시작 시각을 싸게 알 수 없고, 설계가 "판단할 수 없으면 건너뜁니다"라고 했기 때문입니다.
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
    'docs/sub/review-request-x.md', 'docs/review-request-x.txt', 'docs/other.md', 'docs/review-request-..md'])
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
  expect(JSON.parse(text).answerSha256).not.toHaveProperty('run.json');
  expect(lib.buildRunJson(sampleRunInfo())).toBe(text);
});
test('validateConfig', () => {
  expect(lib.validateConfig({ forbiddenTerms: ['고객A'] })).toMatchObject({ ok: true, config: { workBranch: 'claude/bold-mccarthy-pqbsjw', timeoutMinutes: 30, confirmBeforePublish: true } });
  for (const bad of [null, {}, { forbiddenTerms: [] }, { forbiddenTerms: ['고객A', '  '] }, { forbiddenTerms: ['고객A'], timeoutMinutes: 'x' }])
    expect(lib.validateConfig(bad).ok).toBe(false);
});
test('cleanupEligible', () => {
  const now = Date.parse('2027-01-03T00:00:00Z'); const day = 24 * 3600e3;
  const id = '0b7c9f1e-2a3d-4c5b-9e8f-112233445566';
  const lock = { runId: id, pid: 4242, startedAt: '2027-01-01T00:00:00Z' };
  const dead = () => false, alive = () => true;
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock }, now, 'other', day, dead)).toBe(true);
  expect(lib.cleanupEligible({ name: id, isSymlink: true, lock }, now, 'other', day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: 'not-uuid', isSymlink: false, lock }, now, 'other', day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock: null }, now, 'other', day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock: { ...lock, runId: 'x' } }, now, 'other', day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock: { ...lock, startedAt: '2027-01-02T12:00:00Z' } }, now, 'other', day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock }, now, id, day, dead)).toBe(false);
  expect(lib.cleanupEligible({ name: id, isSymlink: false, lock }, now, 'other', day, alive)).toBe(false);
});
```

`sampleRunInfo()`는 테스트 파일 안에 두는 작은 함수입니다. 모든 필드를 채운 `RunInfo` 하나를 돌려줍니다.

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
  - `makeRepos()` 추가: 작업 저장소, 그 origin인 bare 저장소, 결과를 받을 bare 저장소를 임시 폴더에 만듭니다.
- Test: `server/test/review/git.test.ts`

**Interfaces:**
- Consumes: `lib.checkTreeEntry`, `lib.sha256`, `lib.nextFreeName`, `lib.RESULTS_BRANCH`, `scan.scanFiles`
- Produces:
  - `runGit(args: string[], opts: { cwd: string, env: NodeJS.ProcessEnv, timeoutMs?: number }) -> Promise<{ code: number, stdout: string, stderr: string }>`
    - 비동기 `spawn`을 쓰고 `shell: false`입니다.
    - 모든 git 호출이 이 함수를 거칩니다. 테스트가 인자를 기록할 수 있게 `setGitObserver(fn | null)`도 내보냅니다.
  - `localEnv(base: NodeJS.ProcessEnv, emptyConfigPath: string) -> NodeJS.ProcessEnv`
    - 새 객체를 돌려줍니다.
    - `GIT_CONFIG_GLOBAL=<빈 파일>`, `GIT_CONFIG_NOSYSTEM=1`로 둡니다.
    - 작성자·커미터 네 변수는 고정값으로 둡니다.
    - 지울 `GIT_*` 변수는 Global Constraints 표에 있습니다.
  - `remoteEnv(base: NodeJS.ProcessEnv) -> NodeJS.ProcessEnv`: 새 객체를 돌려줍니다. 사용자 설정은 유지하고, 지울 `GIT_*`만 지웁니다.
  - `LOCAL_FLAGS(emptyHooksDir) = ['-c', 'core.hooksPath=<dir>', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false']`
  - `REMOTE_FLAGS(emptyHooksDir) = ['-c', 'core.hooksPath=<dir>']`
  - `resolveBaseCommit(repo: string, branch: string, env) -> Promise<string>`: 40자 해시를 돌려줍니다.
    - refspec: `+refs/heads/<b>:refs/remotes/origin/<b>`
  - `readRequest(repo: string, commit: string, path: string, env) -> Promise<{ ok: true, bytes: Buffer } | { ok: false, reason }>`: `ls-tree`로 모드를 확인한 뒤 `cat-file blob`으로 읽습니다.
  - `makeReviewCopy(repo, branch, commit, dest, requestPath, requestBytes, env) -> Promise<void>`
    - 설계 5.3-3의 1~6을 실행합니다.
    - 실패하면 `Error('copy_failed: <단계>')`를 던집니다.
  - `remoteUrl(repo, env) -> Promise<string>`: `git remote get-url origin`
  - `publish(p: PublishInput) -> Promise<{ state: 'published'|'push_denied'|'unknown'|'not_published', folder?: string, reason?: string }>`
    ```
    PublishInput = { url, workDir, files: { name, bytes }[], folderBase, commitMessageFor(folder) , expectedSha256: Record<name,string>,
      scanOpts, emptyConfigPath, emptyHooksDir, env, runId, onFolderChanged?(oldName, newName) -> Promise<boolean> }
    ```
    - 설계 5.3-7 전체를 맡습니다.
      - 준비: 원격에 결과 브랜치가 있으면 정상 clone, 없으면 orphan
      - 폴더 이름 정하기
      - 파일 쓰기와 `git add`
      - 커밋 전 확인: `diff --cached --name-status`가 전부 `A`이고 목록이 같아야 함
      - 커밋
      - 커밋 후 확인: 작성자·메시지, `show --name-status`, blob 재검사와 SHA-256
      - push: `git push --no-verify <url> HEAD:refs/heads/review-results`
    - non-fast-forward이면 최대 3번 다시 준비부터 합니다.
      - 폴더 이름만 숫자 접미사로 바뀌었으면 `onFolderChanged`를 부르지 않습니다.
      - 그 밖의 변경이면 `onFolderChanged`를 부르고, `false`를 받으면 `not_published`로 끝냅니다.
    - 인증·권한 거부(stderr에 `Authentication failed`, `Permission denied`, `403`, `denied`)는 `push_denied`입니다.
    - 그 밖의 push 오류는 `checkPublished` 결과를 돌려줍니다.
  - `checkPublished(url, runId, env, workDir) -> Promise<'published'|'not_published'|'unknown'>`
    - 원격 결과 브랜치를 얕게 fetch해서 `git grep -l <runId> FETCH_HEAD -- reviews`를 실행합니다.
    - 원격에 닿지 못하면 `unknown`입니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`git.test.ts`, 실제 git과 임시 저장소 사용)

```ts
test('copy checks out the remote commit even when the local branch lags (design 5.3-2,3)', async () => {
  const r = makeRepos();                       // work repo on branch W with commit c1, origin has c2 on W
  const base = await git.resolveBaseCommit(r.work, r.branch, git.remoteEnv(process.env));
  expect(base).toBe(r.c2);
  const req = await git.readRequest(r.work, base, 'docs/review-request-x.md', git.remoteEnv(process.env));
  const dest = join(tempDir(), 'codex');
  await git.makeReviewCopy(r.work, r.branch, base, dest, 'docs/review-request-x.md', (req as any).bytes, git.remoteEnv(process.env));
  expect(sh('git', ['rev-parse', 'HEAD'], dest).trim()).toBe(r.c2);
  expect(existsSync(join(dest, '.git/objects/info/alternates'))).toBe(false);
  expect(existsSync(join(dest, '.git/FETCH_HEAD'))).toBe(false);
  expect(sh('git', ['remote'], dest).trim()).toBe('');
});
test('original repo branches, stash, config and worktree are unchanged', async () => {
  const r = makeRepos(); sh('git', ['stash', 'push', '-u', '-m', 's1'], r.work, undefined, true);
  const snap = () => ['branch -a', 'stash list', 'config --local --list', 'status --porcelain'].map((c) => sh('git', c.split(' '), r.work));
  const before = snap();
  /* resolveBaseCommit + readRequest + makeReviewCopy twice */
  expect(snap().slice(1)).toEqual(before.slice(1));   // branch -a differs only by refs/remotes/origin/W update
});
test('readRequest rejects a symlinked request', async () => { /* commit docs/review-request-l.md as symlink */ expect(res).toEqual({ ok: false, reason: 'bad_mode' }); });
test('publish creates orphan branch with fixed author and only the run folder', async () => {
  process.env.GIT_AUTHOR_NAME = 'Leaky Name'; process.env.GIT_COMMITTER_EMAIL = 'leak@corp-a.example';
  // global config with commit.gpgsign=true and a hooks dir whose pre-commit/pre-push exit 1, pointed to by HOME
  const res = await git.publish(input(r.resultsBare));
  expect(res).toMatchObject({ state: 'published', folder: 'reviews/' + base });
  const log = sh('git', ['--git-dir', r.resultsBare, 'log', '-1', '--format=%an|%ae|%cn|%ce|%s', 'review-results'], r.root);
  expect(log.trim()).toBe(`BINY Review Runner|review-runner@users.noreply.invalid|BINY Review Runner|review-runner@users.noreply.invalid|review: reviews/${base}`);
  expect(sh('git', ['--git-dir', r.resultsBare, 'rev-list', '--count', 'review-results'], r.root).trim()).toBe('1');
});
test('publish keeps existing results and only adds', async () => { /* pre-seed 3 folders; after publish ls-tree shows 4 and old blobs unchanged */ });
test('publish retries on non-fast-forward and renames with suffix without re-confirm', async () => {
  // onFolderChanged spy; a second clone pushes the same folder name between prepare and push (hook via setGitObserver on 'push')
  expect(res.folder).toBe(`reviews/${base}-2`); expect(spy).not.toHaveBeenCalled();
});
test('publish gives up after 3 non-fast-forward retries', async () => { expect(res.state).not.toBe('published'); });
test('publish stops when committed blob differs from expected hash', async () => { /* expectedSha256 wrong */ expect(res.state).toBe('not_published'); });
test('push uses explicit url and refspec with --no-verify', async () => {
  const calls: string[][] = []; git.setGitObserver((a: string[]) => calls.push(a));
  await git.publish(input(r.resultsBare));
  expect(calls.find((a) => a.includes('push'))).toEqual(expect.arrayContaining(['push', '--no-verify', r.resultsBare, 'HEAD:refs/heads/review-results']));
});
test('push_denied on permission error, checkPublished after interruption', async () => {
  // url pointing to a non-writable bare (chmod -w on linux; skip on win32 via test.skipIf)
  expect((await git.publish(input(ro))).state).toBe('push_denied');
  expect(await git.checkPublished(r.resultsBare, RUN_ID, git.remoteEnv(process.env), tempDir())).toBe('published');
  expect(await git.checkPublished(r.resultsBare, OTHER_ID, git.remoteEnv(process.env), tempDir())).toBe('not_published');
  expect(await git.checkPublished(join(r.root, 'missing.git'), RUN_ID, git.remoteEnv(process.env), tempDir())).toBe('unknown');
});
```

  - 주석으로만 적은 준비 코드는 실행자가 씁니다. 단언은 적힌 그대로 둡니다.
  - 전역 설정을 가짜로 만들 때는 `HOME`·`USERPROFILE`을 임시 폴더로 바꾼 환경을 `remoteEnv`에 넘깁니다. 실제 사용자 설정은 건드리지 않습니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/git.test.ts`
  - Expected: FAIL. 모듈이 없습니다.

- [ ] **Step 3: `git.cjs` 구현** (Interfaces의 시그니처대로)
  - 빈 훅 폴더와 빈 설정 파일은 호출하는 쪽이 만들어 넘깁니다.
  - 원격 명령에는 `REMOTE_FLAGS`, 로컬 명령에는 `LOCAL_FLAGS`를 앞에 붙입니다.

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
  - `installFakeCli(dir: string, kind: 'codex'|'gemini', style: 'cmd'|'exe-like') -> string` 추가
    - `cmd`는 npm 래퍼를 흉내 냅니다. `<dir>/codex.cmd`와 `<dir>/node_modules/@openai/codex/package.json`(`bin: { codex: 'bin/codex.js' }`)을 만들고, `bin/codex.js`는 `fake-agent.cjs`를 부릅니다. Gemini는 `@google/gemini-cli`, `bundle/gemini.js`입니다.
    - Linux에서는 `cmd` 대신 실행 권한이 있는 셸 래퍼를 만듭니다.
- Test: `server/test/review/agents.test.ts`

**Interfaces:**
- Consumes: `lib.judgeAnswer`, `lib.sha256`
- Produces:
  - `resolveCli(kind: 'codex'|'gemini', env, platform = process.platform) -> { ok: true, command: string, prefixArgs: string[] } | { ok: false, state: 'cli_missing'|'cli_unsupported', reason: string }`
    - PATH 검색을 합니다. Windows에서는 `PATHEXT`를 씁니다.
    - `.exe`이면 `{ command: <exe>, prefixArgs: [] }`입니다.
    - `.cmd`이면 설계 5.3-4의 순서대로 진입 JS를 찾아 `{ command: process.execPath, prefixArgs: [<js>] }`입니다.
      1. `.cmd` 폴더의 `node_modules/<pkg>/package.json` `bin`
      2. `.cmd` 안의 `%dp0%\…\*.js`
      3. `npm root -g`(npm도 같은 규칙으로 실행)
    - 패키지 이름: codex → `@openai/codex`, gemini → `@google/gemini-cli`
  - `helpSupports(kind, helpText: string) -> { ok: boolean, missing: string[] }`
    - codex 필수: `--sandbox`, `--ask-for-approval`, `--cd`, `--output-last-message`, `--skip-git-repo-check`, `--ephemeral`
    - gemini 필수: `--approval-mode`, `--output-format`
  - `buildArgs(kind, p: { copyDir, outFile, ignoreUserConfig: boolean }) -> string[]`
    - codex: `['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', copyDir, '--skip-git-repo-check', '--ephemeral', '--output-last-message', outFile, ...(ignoreUserConfig ? ['--ignore-user-config'] : []), '-']`
    - gemini: `['--approval-mode', 'plan', '--output-format', 'json', '-p', 'Follow the instructions given on standard input.']`
  - `childEnv(base: NodeJS.ProcessEnv) -> NodeJS.ProcessEnv`: 새 객체에서 Global Constraints 표의 변수를 지웁니다.
  - `checkAuth(kind, ctx: { env, homedir, tempRoot, ignoreUserConfig, loginStatusText?: string }) -> { ok: true } | { ok: false, reason: AuthReason }`: 설계 5.6-6의 규칙을 따릅니다.
    - codex
      - `loginStatusText`(호출하는 쪽이 `codex login status`로 얻음)에 `/ChatGPT/i`가 있으면 ok입니다.
      - `/API key/i`이면 `unsupported_method`, 비었거나 둘 다 아니면 `status_unreadable`입니다.
      - `ignoreUserConfig`가 아니고, `~/.codex/config.toml` 맨 위(첫 `[`절 앞)의 `model_provider`가 `openai`가 아니면 `other_provider`입니다. 파일을 읽을 수 없으면 `config_unparsable`입니다.
    - gemini
      - `~/.gemini/settings.json`의 `selectedAuthType` 또는 `security.auth.selectedType`이 `oauth-personal`이면 ok입니다. 다른 값이면 `unsupported_method`, 둘 다 없으면 `status_unreadable`, JSON 오류면 `config_unparsable`입니다.
      - 두 키가 서로 다르면 `conflict`입니다.
      - `~/.gemini/.env`, `~/.env`, 그리고 `tempRoot`에서 위로 올라가며 만나는 모든 `.env`에서, 주석이 아니고 값이 비어 있지 않은 `GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_CLOUD_PROJECT|GOOGLE_APPLICATION_CREDENTIALS`가 있으면 `conflict`입니다.
  - `runAgent(kind, p: { cli, args, cwd, env, prompt: string, timeoutMs, outFile? }) -> { promise: Promise<RawRun>, kill: () => Promise<boolean> }`
    ```
    RawRun = { code: number|null, timedOut: boolean, stdout: string, stderr: string, seconds: number }
    ```
    - `spawn(cli.command, [...cli.prefixArgs, ...args], { cwd, env, shell: false, windowsHide: true, detached: platform !== 'win32' })`로 실행합니다.
    - `stdin.end(prompt, 'utf8')`로 입력을 닫습니다.
    - 시간 초과와 `kill()`은 `killTree(pid)`를 씁니다.
      - win32: `taskkill /PID <pid> /T /F`
      - 그 밖: `process.kill(-pid, 'SIGKILL')`
    - `kill()`은 종료와 스트림 닫힘을 최대 10초 기다린 뒤, 확인되면 `true`를 돌려줍니다.
    - codex는 시작 전에 `outFile`이 없어야 합니다. 있으면 지우고, 지우지 못하면 throw합니다.
  - `judgeRun(kind, raw: RawRun, outFileText: string|null, allowed: string[]) -> { state: AiState, reason: string|null, answer?: string, model?: string|null }`
    - `timedOut`이면 `timeout`, 종료 코드가 0이 아니면 `failed`입니다. stderr 또는 stdout에 `/login|auth|credential/i`가 있으면 `auth_expired`, `/quota|rate limit|429/i`가 있으면 `quota`입니다.
    - codex: `outFileText`가 없거나 공백뿐이면 `invalid_output`(reason `empty`)입니다.
    - gemini: stdout을 trim한 것이 `{`로 시작하지 않으면 `invalid_output`(reason `json_prefix`)입니다. 파싱 실패는 `json_parse`, `error`가 있으면 `failed`(reason `cli_error`), `response`가 문자열이 아니거나 공백뿐이면 `empty`입니다. 모델 이름은 `stats.models`의 키가 하나이면 씁니다.
    - 마지막으로 `lib.judgeAnswer`를 부릅니다. 실패하면 `invalid_output`이고, reason은 judgeAnswer의 reason입니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`agents.test.ts`)
  - `fake-agent.cjs`는 `FAKE_MODE`에 따라 동작합니다.
    - `ok`: 허용 판정 답을 냅니다. codex는 `--output-last-message` 파일에, gemini는 stdout JSON에 씁니다.
    - `empty`
    - `badjson`
    - `notice`: stdout에 `Loaded cached credentials.\n` 뒤에 JSON을 씁니다.
    - `fail`: 종료 코드 1
    - `hang`: 끝나지 않습니다.
    - `child-hang`: 자식 node를 띄우고 둘 다 멈춥니다. 자식 PID를 `FAKE_PIDFILE`에 씁니다.
    - `wait-stdin`: stdin이 끝날 때까지 기다린 뒤 ok처럼 답합니다.
    - `echo-stdin-hash`: 받은 stdin 바이트의 SHA-256을 답에 넣습니다.
    - `args`: 받은 인자를 JSON으로 답에 넣습니다.

```ts
test('resolveCli finds npm wrapper entry relative to the .cmd folder, with spaces and Hangul', () => {
  const bin = join(tempDir(), '전역 bin'); installFakeCli(bin, 'codex', 'cmd');
  const r = agents.resolveCli('codex', { ...process.env, PATH: bin }, 'win32');
  expect(r).toMatchObject({ ok: true, command: process.execPath });
  expect(r.prefixArgs[0]).toBe(join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
});
test('resolveCli reports cli_missing when not on PATH', () => {
  expect(agents.resolveCli('gemini', { PATH: tempDir() }, 'win32')).toMatchObject({ ok: false, state: 'cli_missing' });
});
test('buildArgs never contains the bypass flag and matches design', () => {
  const a = agents.buildArgs('codex', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false });
  expect(a).toEqual(['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--cd', 'D', '--skip-git-repo-check', '--ephemeral', '--output-last-message', 'O', '-']);
  expect(agents.buildArgs('gemini', { copyDir: 'D', outFile: 'O', ignoreUserConfig: false }))
    .toEqual(['--approval-mode', 'plan', '--output-format', 'json', '-p', 'Follow the instructions given on standard input.']);
  expect(allReviewSources()).not.toMatch(/dangerously-bypass/);
});
test('helpSupports detects a missing protection flag', () => {
  expect(agents.helpSupports('gemini', '--output-format')).toEqual({ ok: false, missing: ['--approval-mode'] });
});
test('childEnv strips api keys and GIT_* without mutating input', () => {
  const base = { PATH: 'p', OPENAI_API_KEY: 'x', GEMINI_API_KEY: 'x', GIT_DIR: 'x', GOOGLE_CLOUD_PROJECT: 'x' };
  expect(agents.childEnv(base)).toEqual({ PATH: 'p' }); expect(base.OPENAI_API_KEY).toBe('x');
});
test.each([
  ['codex', 'Logged in using ChatGPT', {}, { ok: true }],
  ['codex', 'Logged in using an API key', {}, { ok: false, reason: 'unsupported_method' }],
  ['codex', '', {}, { ok: false, reason: 'status_unreadable' }],
  ['codex', 'Logged in using ChatGPT', { codexToml: 'model_provider = "azure"\n' }, { ok: false, reason: 'other_provider' }],
  ['codex', 'Logged in using ChatGPT', { codexToml: '[profiles.x]\nmodel_provider = "azure"\n' }, { ok: true }],
  ['gemini', '', { settings: { security: { auth: { selectedType: 'oauth-personal' } } } }, { ok: true }],
  ['gemini', '', { settings: { selectedAuthType: 'oauth-personal' } }, { ok: true }],
  ['gemini', '', { settings: { selectedAuthType: 'gemini-api-key' } }, { ok: false, reason: 'unsupported_method' }],
  ['gemini', '', { settings: { selectedAuthType: 'oauth-personal', security: { auth: { selectedType: 'vertex-ai' } } } }, { ok: false, reason: 'conflict' }],
  ['gemini', '', { settingsRaw: '{bad' }, { ok: false, reason: 'config_unparsable' }],
  ['gemini', '', { settings: { selectedAuthType: 'oauth-personal' }, dotenv: 'GEMINI_API_KEY=abc\n' }, { ok: false, reason: 'conflict' }],
  ['gemini', '', { settings: { selectedAuthType: 'oauth-personal' }, dotenv: '# GEMINI_API_KEY=abc\nGEMINI_API_KEY=\n' }, { ok: true }],
  ['gemini', '', {}, { ok: false, reason: 'status_unreadable' }],
])('checkAuth %s %j', (kind, status, files, expected) => { /* write files under temp HOME; call checkAuth */ });
test('stdin receives exact UTF-8 bytes of the Korean prompt', async () => {
  const prompt = '이 폴더는 저장소입니다.\n- 읽기만 하세요. 판정은 형식대로.\n'.repeat(50);
  const raw = await runFake('gemini', 'echo-stdin-hash', prompt);
  expect(JSON.parse(raw.stdout).response).toContain(lib.sha256(Buffer.from(prompt, 'utf8')));
});
test('wait-stdin finishes because stdin is closed', async () => { expect((await runFake('codex', 'wait-stdin', 'p')).code).toBe(0); });
test('timeout kills the whole tree', async () => {
  const raw = await runFake('codex', 'child-hang', 'p', { timeoutMs: 1500 });
  expect(raw.timedOut).toBe(true); expect(isAlive(readPid())).toBe(false);
});
test('kill() resolves true after the tree is gone', async () => { /* start 'hang', await kill() === true */ });
test('codex output file must be fresh', async () => { /* pre-create outFile that cannot be removed → throws */ });
test.each([
  ['codex', 'ok', 'ok', null], ['codex', 'empty', 'invalid_output', 'empty'], ['codex', 'fail', 'failed', null],
  ['gemini', 'ok', 'ok', null], ['gemini', 'badjson', 'invalid_output', 'json_parse'], ['gemini', 'empty', 'invalid_output', 'empty'],
])('judgeRun %s %s', async (kind, mode, state, reason) => { /* run fake, then judgeRun with allowed verdicts */ });
test('gemini stdout with leading notice is invalid_output with json_prefix', async () => {
  expect(await judgeFake('gemini', 'notice')).toMatchObject({ state: 'invalid_output', reason: 'json_prefix' });
});
test('timeout and auth/quota texts map to states', () => {
  expect(agents.judgeRun('codex', { code: null, timedOut: true, stdout: '', stderr: '', seconds: 1 }, null, A).state).toBe('timeout');
  expect(agents.judgeRun('codex', { code: 1, timedOut: false, stdout: '', stderr: 'Please login again', seconds: 1 }, null, A).state).toBe('auth_expired');
  expect(agents.judgeRun('gemini', { code: 1, timedOut: false, stdout: '', stderr: 'Quota exceeded (429)', seconds: 1 }, null, A).state).toBe('quota');
});
```

  - `runFake`, `judgeFake`, `readPid`, `isAlive`, `allReviewSources`는 테스트 파일 안의 작은 도우미입니다. `allReviewSources`는 `scripts/review/` 안 모든 파일의 글을 이어 붙입니다.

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

### Task 5: 흐름 (`runner.cjs`)

**Files:**
- Create: `scripts/review/runner.cjs`
- Modify: `server/test/review/helpers.ts` (`runner` 불러오기, `makeDeps()`)
- Test: `server/test/review/runner.test.ts`

**Interfaces:**
- Consumes: Task 1–4의 모든 export
- Produces:
  - `main(argv: string[], deps?: Partial<Deps>) -> Promise<number>`: 종료 코드를 돌려줍니다. 파일 끝에서 `if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c))`로 실행합니다.
    ```
    Deps = { env, platform, homedir, tempRoot (기본 %TEMP%\biny-review), dataRoot (기본 %LOCALAPPDATA%\BinyAI),
      repo (기본: runner.cjs 기준 저장소 루트), now: () => Date, uuid: () => string,
      confirm: (previewPath, runId, folder) => Promise<'yes'|'no'|'eof'>,
      resolveCli, loginStatus: (cli) => Promise<string>, out: (line: string) => void, onSignal: (handler) => void }
    ```
    - 기본 `confirm`은 미리보기 파일을 메모장으로 엽니다(`spawn('notepad.exe', [p], { detached: true, stdio: 'ignore' }).unref()`, win32만). 그리고 `readline`으로 한 줄을 읽습니다.
      - `process.stdin.isTTY`가 아니면 바로 `'eof'`를 돌려줍니다.
      - 정확히 `y`일 때만 `'yes'`입니다.
    - 기본 `onSignal`은 `process.on('SIGINT')`입니다.
  - `SELFTEST_CASES`: `-SelfTest`가 도는 경우 목록입니다. CI와 현장 확인에서 씁니다.

**흐름에서 정한 것 (설계 5.3–5.7)**
- 일반 실행의 순서
  1. 인자 확인(`lib.parseArgs`)
  2. 설정(`dataRoot/review.config.json`, `lib.validateConfig`)
  3. 예전 폴더 정리(`tempRoot`, `dataRoot/review-runs`·`review-pending`, `lib.cleanupEligible`)
  4. 실행 ID와 `run.lock`
  5. 기준 커밋과 요청문(`git.resolveBaseCommit`, `git.readRequest`, `lib.extractAllowedVerdicts`, 판정 줄이 없으면 정해진 문구와 종료 코드 5)
  6. 요청한 AI마다 CLI 찾기, `--help`(`agents.helpSupports`), 인증(`agents.checkAuth`)
  7. 사본 만들기(`git.makeReviewCopy`)
  8. 동시 실행(`agents.runAgent`)
  9. 판정(`agents.judgeRun`)
  10. 게시 준비
      - 사용자 폴더 바꾸기
      - 파일 쓰기: 답 해시 → `run.json` → 전체 해시(메모리와 `review-runs/<id>.json`)
      - `scan.scanFiles`(파일, 폴더 이름, 커밋 메시지)
  11. 확인
      - 미리보기는 `tempRoot/<id>-preview/preview.txt`에 둡니다. 맨 위에 실행 ID와 폴더 이름, 파일마다 `===== <name> =====` 경계를 넣습니다.
      - 확인 뒤 해시가 다르면 10부터 다시 합니다.
  12. `git.publish`
      - `onFolderChanged`는 confirm을 다시 부릅니다.
      - 실패하면 `review-pending/<id>/`에 허용 파일만 보관합니다.
  13. 종료 절차
- `run.lock`은 `{ runId, pid, startedAt }` JSON입니다.
- 종료 절차는 한 번만 실행합니다(`once` 래퍼).
  1. 살아 있는 `runAgent` 핸들의 `kill()`을 부릅니다.
  2. 모두 `true`이면 사본과 게시 사본을 지웁니다.
  3. 하나라도 `false`이면 지우지 않고 종료 코드를 6으로 정합니다. 원래 결과 요약은 그대로 출력합니다.
  - 미리보기 폴더를 지우지 못하면 경고 한 줄만 냅니다. 코드 6으로 보지 않습니다.
- SIGINT 처리
  - 게시 전이면 종료 코드 130이고, 게시 상태는 `not_published`입니다.
  - push 중이면 `git.checkPublished` 결과를 보여 준 뒤 130입니다.
- 종료 코드 우선순위: 6 > 130 > 2 > 3 > 4 > 5 > 1 > 0
  - 6일 때도 원래 코드와 게시 상태를 요약에 찍고, 실행 기록(`exit.original`)에 남깁니다.
- `-Rerun`: 설계 5.3.1
  - 기록 읽기
  - 커밋이 원격에 있는지 확인(`git cat-file -e <commit>`을 fetch 뒤에 실행)
  - 요청문 해시 비교
  - 안내 문구
  - 요청한 CLI만 확인
  - `rerunOf` 기록
- `-Publish`: 설계 5.3.2의 1–9단계를 그대로 따릅니다.
- `-Check`: 설계 5.6의 1–7
  - 원격을 바꾸지 않습니다. `git ls-remote`, `git push --dry-run --no-verify <url> HEAD:refs/heads/review-results`
  - 짧은 시험 실행은 인증을 통과한 CLI에만 합니다. 빈 임시 폴더에서 `판정: OK 라고만 답하세요`를 보내고 2분 제한을 둡니다.
  - 항목마다 `통과` 또는 `실패: <이유 코드>` 한 줄을 냅니다. 모두 통과하면 0, 아니면 5입니다.
- `-SelfTest`
  - 가짜 CLI(`scripts/review/selftest-agent.cjs`)를 씁니다. 이 파일은 실행기와 함께 배포하는 `fake-agent.cjs`의 축소판으로, `ok`·`leak` 두 모드만 있습니다.
  - 게시 대상은 임시 bare 저장소이고, confirm은 시험 함수입니다. 이 시험 함수는 `publish.url`이 그 bare 저장소 경로일 때만 받습니다. 아니면 throw합니다.
  - 경우마다 기대한 종료 코드가 맞으면 0입니다.
    - 금지 값이면 2
    - 거절이면 4
    - 입력 종료면 4
    - 정상이면 0, 그리고 bare 저장소에 게시되어야 함
  - 실제 `remoteUrl`은 부르지 않습니다.

- [ ] **Step 1: 실패하는 테스트 작성** (`runner.test.ts`)
  - `makeDeps()`가 만드는 것:
    - 임시 `tempRoot`와 `dataRoot`(유효한 설정 포함)
    - `makeRepos()` 저장소
    - 가짜 CLI를 가리키는 `resolveCli`
    - `loginStatus`(항상 `Logged in using ChatGPT`)
    - 가짜 gemini `settings.json`이 든 `homedir`
    - 기록형 `out`, 고정 `now`·`uuid`
    - `confirm` 기본값 `yes`
  - 테스트에서 게시 원격은 `makeRepos().work`의 origin bare입니다. 실제 네트워크는 쓰지 않습니다.

```ts
test('happy path publishes both answers and prints the done line', async () => {
  const d = makeDeps();
  expect(await runner.main(['docs/review-request-x.md'], d)).toBe(0);
  expect(lsResults(d)).toEqual([`reviews/${FOLDER}/codex.md`, `reviews/${FOLDER}/gemini.md`, `reviews/${FOLDER}/run.json`]);
  expect(d.lines.at(-1)).toBe('완료. Claude에게 "검수 결과 확인"이라고 말해 주세요.');
  expect(readdirSync(d.tempRoot).filter((n) => !n.endsWith('-preview'))).toEqual([]);
  expect(existsSync(join(d.dataRoot, 'review-runs', `${RUN_ID}.json`))).toBe(true);
});
test('one side fails: publish the other, exit 1, run.json records state', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } });
  expect(await runner.main(['docs/review-request-x.md'], d)).toBe(1);
  expect(runJson(d).agents.gemini.state).toBe('failed'); expect(lsResults(d)).not.toContain(`reviews/${FOLDER}/gemini.md`);
});
test('both fail: nothing published, exit 1', async () => { expect(await runner.main([REQ], makeDeps({ fake: { codex: 'fail', gemini: 'empty' } }))).toBe(1); /* no review-results branch */ });
test('-Only codex success exits 0 and gemini is not_requested', async () => { /* … */ });
test('forbidden value blocks everything, exit 2, nothing pushed, result kept locally', async () => {
  const d = makeDeps({ fake: { codex: 'leak' } });          // answer contains 10.20.30.40
  expect(await runner.main([REQ], d)).toBe(2);
  expect(d.lines.join('\n')).toMatch(/codex\.md.*\d+.*ipv4/); expect(d.lines.join('\n')).not.toContain('10.20.30.40');
});
test('confirm no / eof → exit 4, files kept in review-pending', async () => {
  for (const ans of ['no', 'eof'] as const) { const d = makeDeps({ confirm: ans });
    expect(await runner.main([REQ], d)).toBe(4); expect(readdirSync(join(d.dataRoot, 'review-pending', RUN_ID)).sort()).toEqual(['codex.md', 'gemini.md', 'run.json']); }
});
test('files changed after confirm are rescanned', async () => { /* confirm mutates codex.md in the publish dir to add 10.20.30.40 → exit 2 */ });
test('old-format request is rejected before any agent runs, exit 5', async () => {
  const d = makeDeps({ request: '## 답변 형식\n\n- 해결 / 미해결\n' });
  expect(await runner.main([REQ], d)).toBe(5);
  expect(d.lines.join('\n')).toContain('이 요청문에는 실행기용 판정 줄이 없습니다'); expect(d.spawned).toEqual([]);
});
test('auth_unverified skips that agent and shows the reason code', async () => { /* gemini settings api key → gemini state auth_unverified, reason unsupported_method */ });
test('missing or empty forbiddenTerms aborts with exit 5', async () => { /* … */ });
test('SIGINT during agents: tree killed, copies removed, exit 130, not_published', async () => { /* fake 'hang', trigger onSignal handler twice */ });
test('cleanup failure yields exit 6 but still reports original publish result', async () => {
  // kill() of one agent resolves false (deps.resolveCli returns a fake whose kill cannot be confirmed)
  expect(code).toBe(6); expect(d.lines.join('\n')).toContain('검수 결과 게시 완료'); expect(d.lines.join('\n')).toContain('다시 게시할 필요는 없습니다');
  expect(runRecord(d).exit.original).toBe(0);
});
test('-Rerun uses the previous commit and hash even after the branch moved', async () => {
  const d = makeDeps({ fake: { gemini: 'fail' } }); await runner.main([REQ], d);
  pushNewCommit(d);                                           // branch tip moves
  const d2 = makeDeps({ reuse: d, uuid: RUN_ID_2 });
  expect(await runner.main(['-Rerun', RUN_ID, '-Only', 'gemini'], d2)).toBe(0);
  expect(runJson(d2, RUN_ID_2)).toMatchObject({ commit: runJson(d).commit, rerunOf: RUN_ID });
  expect(d2.lines.join('\n')).toContain('이전 커밋 기준으로 다시 검수합니다');
});
test('-Rerun stops when request hash differs or record missing', async () => { /* exit 5 */ });
test('-Publish republishes after rescanning with current config and matches the run record', async () => {
  const d = makeDeps({ confirm: 'no' }); await runner.main([REQ], d);
  expect(await runner.main(['-Publish', RUN_ID], { ...d, confirm: async () => 'yes' })).toBe(0);
  expect(existsSync(join(d.dataRoot, 'review-pending', RUN_ID))).toBe(false);
});
test('-Publish refuses extra files, changed hashes, and forbidden terms added since', async () => { /* three cases → non-zero, nothing pushed */ });
test('-Publish with same run id already remote and same content deletes pending without pushing', async () => { /* … */ });
test('-Check reports each item and never creates the remote branch', async () => {
  const d = makeDeps(); expect(await runner.main(['-Check'], d)).toBe(0);
  expect(remoteHasBranch(d, 'review-results')).toBe(false);
});
test('-SelfTest returns 0 and never calls the real remote url', async () => {
  const calls: string[][] = []; git.setGitObserver((a: string[]) => calls.push(a));
  expect(await runner.main(['-SelfTest'], makeDeps())).toBe(0);
  expect(calls.flat().join(' ')).not.toContain(REAL_ORIGIN_MARK);      // makeDeps origin path marker
});
test('old temp dirs are cleaned only when eligible', async () => { /* stale UUID dir with dead pid removed; symlink and fresh dir kept */ });
```

  - `FOLDER`, `RUN_ID`, `REQ`, `lsResults`, `runJson`, `runRecord`, `pushNewCommit`, `remoteHasBranch`는 `makeDeps`가 고정 `now`·`uuid`로 정하는 값과, 테스트 파일 안의 작은 도우미입니다.

- [ ] **Step 2: 실패 확인**
  - Run: `npm -w server exec vitest run test/review/runner.test.ts`
  - Expected: FAIL. 모듈이 없습니다.

- [ ] **Step 3: `runner.cjs`와 `selftest-agent.cjs` 구현** (위 "흐름에서 정한 것"대로)

- [ ] **Step 4: 통과 확인, 그리고 review 전체**
  - Run: `npm -w server exec vitest run test/review`
  - Expected: PASS. 파일 5개가 모두 통과해야 합니다.

- [ ] **Step 5: 커밋**

```bash
git add scripts/review/runner.cjs scripts/review/selftest-agent.cjs server/test/review/helpers.ts server/test/review/runner.test.ts
git commit -m "검수 실행기: 실행 흐름, 재실행·재게시·사전 확인·자체 시험(runner.cjs)"
```

---

### Task 6: 입구, 문서, Windows CI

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
  expect(scan.scanText(JSON.stringify(cfg, null, 1), { forbiddenTerms: ['__none__'], forbiddenHosts: [], forbiddenLinkHosts: [], allowedValues: [], publicHosts: [], homedir: '/nonexistent' })
    .filter((f: any) => f.kind !== 'host')).toEqual([]);
});
test('README documents every mode and the Claude-side rules', () => {
  const t = readFileSync(resolve(ROOT, 'scripts/review/README.md'), 'utf8');
  for (const s of ['-Check', '-SelfTest', '-Only', '-Rerun', '-Publish', 'review-results', '믿을 수 없는 검토 자료', '%LOCALAPPDATA%\\BinyAI\\review.config.json']) expect(t).toContain(s);
});
test('windows workflow runs review tests, parses review.ps1 and self-tests on 5.1 and 7', () => {
  const y = readFileSync(resolve(ROOT, '.github/workflows/agent-windows.yml'), 'utf8');
  for (const s of ["'scripts/review/**'", "'server/test/review/**'", 'npx vitest run test/agent test/review', 'scripts/review/review.ps1', 'shell: pwsh', '-SelfTest'])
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
  - `README.md`
    - 설치: Node, git 인증, 두 CLI 로그인, 설정 파일 복사
    - 명령별 사용법, 종료 코드 표, 한계(설계 3절)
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
  - Run: `git push origin claude/bold-mccarthy-pqbsjw`를 실행한 뒤 `gh api repos/huynsolm/dashboard/actions/runs?branch=claude/bold-mccarthy-pqbsjw&per_page=5`로 `agent-windows` 실행을 확인합니다.
  - Expected: `conclusion: success`
  - 실패하면 로그를 보고 원인을 고칩니다. 테스트를 건너뛰거나 지워서 통과시키지 않습니다.
