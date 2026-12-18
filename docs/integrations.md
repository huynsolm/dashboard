# AI별 연동 가능 범위 (0단계 확인 결과)

- 확인일: 2026-12-16, 각 도구의 공식 문서 기준
- 서버 조사(2026-12-16)로 확인: Hermes는 `/root/.hermes`(root 프로세스, `hermes` 명령은 PATH에 없음), OpenClaw는 직접 설치 2026.11.5(게이트웨이 127.0.0.1:18789, 예약 작업 SQLite 저장) + Hostinger Docker 컨테이너. 자세한 내용은 `docs/server-survey.md`.
- 이 문서는 연동 방법만 정리한다. 0단계에서는 어떤 도구의 설정도 바꾸지 않는다.

## 요약

| AI | 어디서 | 세션 시작 | 작업 실행 | 응답 종료 | 승인 대기 | 세션 종료 | 연동 방법 | 단계 |
|---|---|:---:|:---:|:---:|:---:|:---:|---|---|
| Claude Code | Windows | ✅ | ✅ | ✅ | ✅ | ✅ | hook → 보고 스크립트 | 2 |
| Codex CLI | Windows | ✅ | ✅ | ✅ | ✅ | △ | hook → 보고 스크립트 | 2 |
| Antigravity | Windows | ✅ | ✅ | ✅ | — | △ | hook → 보고 스크립트 | 2 |
| Gemini 웹 앱 (사용 중) · ChatGPT | 웹/앱 | — | — | — | — | — | 수동 등록 | 1 |
| (참고) Gemini CLI | Windows | ✅ | ✅ | ✅ | — | ✅ | hook → 보고 스크립트 | 쓰게 되면 2단계 방식으로 추가 |
| Hermes | 서버 | ✅ | ✅ | ✅ | — | ✅ | 1차: 예약 작업·결과 읽기 / 2차: 플러그인 hook | 3 |
| OpenClaw | 서버 | △ | ✅ | ✅ | — | △ | 1차: 상태 CLI·예약 작업 읽기 / 2차: 예약 작업 웹훅 | 3 |
| 클라우드 세션 (Claude Code·Codex) | 클라우드 | — | — | — | — | — | GitHub 브랜치·PR 수집 | 3 |

✅ 공식 이벤트 있음 · △ 이벤트가 없어서 다른 신호로 판단(무소식 시간, 다음 세션 시작 등) · — 수집 불가

## 도구별 내용

### Claude Code (Windows)
- 설정: `~/.claude/settings.json`의 `hooks`. 형식은 command 또는 http.
- 이벤트: `SessionStart`(세션 시작), `UserPromptSubmit`(작업 실행), `Notification`(승인 요청, 권한 알림 matcher), `Stop`(응답 종료), `StopFailure`(오류), `SessionEnd`(세션 종료).
- stdin 필드: `session_id`, `cwd`, `hook_event_name` 등.
- 이어서 하기: `claude --resume <session_id>`.
- 출처: https://code.claude.com/docs/en/hooks

### Codex CLI (Windows)
- 설정: `$CODEX_HOME/hooks.json` 또는 `config.toml`의 `[hooks]`. 처음 쓰기 전에 CLI의 `/hooks`에서 **신뢰(trust)** 승인이 필요하다(설치 안내에 포함).
- 이벤트: `SessionStart`(matcher `startup|resume`로 새 세션과 재개 구분), `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`(승인 대기), `PostToolUse`, `Stop`, `SubagentStart`, `SubagentStop`. 문서 예시에 `SessionEnd`도 있으나 버전에 따라 다를 수 있어 2단계에서 설치 버전으로 확인.
- stdin 필드: `session_id`, `cwd`, `hook_event_name`.
- 이어서 하기: `codex resume <id>` 형식은 **미확인**. 2단계에서 설치 버전으로 확인하고, 확인 전에는 명령 복사 버튼을 보이지 않는다.
- 출처: https://developers.openai.com/codex/hooks

### Antigravity (Windows)
- 설정: 전역 `~/.gemini/config/hooks.json` 또는 프로젝트 `.agents/hooks.json`.
- 이벤트: `PreInvocation`·`PostInvocation`(모델 호출마다, 한 턴에도 여러 번), `Stop`(루프 종료, `terminationReason`으로 정상·오류·사용자 중단 구분).
- stdin 필드: `conversationId`, `workspacePaths`, `invocationNum`.
- 주의: hook은 동기 실행이라 도구를 멈추게 할 수 있고, stdout을 JSON으로 읽는다. hook 프로세스의 현재 폴더는 프로젝트가 아니다. Windows 1.107.0에서 hook이 실행되지 않는 버그 보고가 있으니 최신 버전이 필요하다.
- 세션 종료 이벤트가 없다 → 무소식 3시간이면 "확인 필요".
- 출처: https://antigravity.google/docs/hooks.md, https://discuss.ai.google.dev/t/stop-and-posttooluse-hooks-in-agents-hooks-json-never-fire-antigravity-ide-1-107-0-windows/178288

### Gemini CLI (참고: 사용자는 현재 Gemini 웹 앱을 사용 — 2026-12-16 확인)
- 설정: `~/.gemini/settings.json`의 `hooks`.
- 이벤트: `SessionStart`(matcher `startup`·`resume`·`clear`), `BeforeAgent`/`AfterAgent`(작업 실행·응답 종료), `BeforeTool`/`AfterTool`, `SessionEnd`.
- 주의: 동기 실행, stdout에는 JSON만.
- Gemini를 웹으로만 쓴다면 수동 등록.
- 출처: https://geminicli.com/docs/hooks/reference/

### ChatGPT, Gemini 웹
- 공개된 hook·웹훅이 없다. 대화 URL을 붙여 넣는 수동 작업 등록과 비용 관리만 한다.
- Codex 클라우드 작업은 GitHub 브랜치·PR로 수집한다.

### Hermes (서버)
- 예약 작업: 정의 `~/.hermes/cron/jobs.json`, 실행 결과 `~/.hermes/cron/output/{job_id}/`. 예약 작업은 게이트웨이 프로세스가 돌 때만 실행된다.
- hook 두 종류:
  - 플러그인 hook(Python `register_hook`): `on_session_start`, `on_session_end`, `pre_tool_call`, `post_tool_call` 등. 승인 관련 hook은 관찰만 가능.
  - 게이트웨이 이벤트 hook(`HOOK.yaml` + `handler.py`): `session:start` 등.
- 서버 확인: `jobs.json`에 작업 5개, 필드 `last_run_at`·`last_status`·`last_error`·`failure_streak`·`next_run_at`·`enabled`·`state`·`paused_at` 등이 있다.
- **1차 연동(3단계, Hermes 설정 무변경)**: 서버에 둔 읽기 전용 수집기가 `jobs.json`의 **상태 필드만**(작업 지시문 `prompt`·`script` 등은 읽지 않음) 1분마다 읽고, `output/` 폴더는 파일 이름·시각만 본다. `last_error`는 200자로 자르고 민감 값을 가린다. 예약 작업 목록, 마지막 실행 시각, 결과 파일 위치, 성공·실패를 대시보드로 보낸다. 대화 내용은 읽지 않는다.
- **2차 연동(선택, 사용자 승인 후)**: 작은 플러그인으로 세션 시작·종료와 도구 호출 결과를 대시보드로 보낸다. Hermes 설정을 바꾸는 일이라 백업과 승인을 먼저 받는다.
- 출처: https://hermes-agent.nousresearch.com/docs/user-guide/features/cron, https://hermes-agent.nousresearch.com/docs/user-guide/features/hooks, https://hermes-agent.nousresearch.com/docs/developer-guide/observer-hooks

### OpenClaw (서버)
- 게이트웨이: 기본 포트 18789. 예약 작업은 게이트웨이 안에서 돈다. 작업 정의는 `~/.openclaw/cron/jobs.json`.
- 상태 CLI(읽기 전용): `openclaw status`, `openclaw gateway status`, `openclaw cron status`, `openclaw cron list`, `openclaw cron runs --id <jobId>`.
- hook: 내부 hook(`HOOK.md`, 이벤트 `command:new`·`command:reset`·`command:stop`·`agent:bootstrap`, 버전에 따라 `session:*`·`gateway:startup`)은 기본 꺼짐. 들어오는 웹훅 `/hooks`도 기본 꺼짐. 예약 작업이 끝날 때 밖으로 보내는 자동화 웹훅이 있고, `cron.webhookToken`으로 인증한다.
- 서버 확인: 2026.11.5. 예약 작업은 파일이 아니라 SQLite(`/root/.openclaw/state/openclaw.sqlite`)에 저장된다. `openclaw status`는 20초 안에 끝나지 않았고 `gateway status`·`cron status`·`cron list`는 정상 응답했다.
- **1차 연동(3단계, OpenClaw 설정 무변경)**: 수집기가 예약 작업 저장소를 **읽기 전용 모드**로 열어 1분마다 실행 결과를 읽는다(테이블 구조는 3단계에서 확인). CLI는 `openclaw cron list`만 15분마다. 대상은 직접 설치본(Hostinger Docker 컨테이너는 사용 여부 확인 후).
- **2차 연동(선택, 사용자 승인 후)**: 예약 작업 웹훅의 받는 주소를 대시보드로 지정한다. 기존 웹훅이 있으면 덮어쓰지 않는다.
- 출처: https://docs.openclaw.ai/cron-jobs, https://docs.openclaw.ai/automation/hooks, https://docs.openclaw.ai/automation/cron-jobs/webhooks

## 대응표 수정 사항 (계획서 Task 7에 반영)

- Codex `PermissionRequest`를 승인 대기로 추가. `SessionEnd`는 있으면 사용.
- Gemini CLI 대응 추가: `SessionStart`→세션 시작, `BeforeAgent`→작업 실행, `AfterAgent`→응답 종료, `SessionEnd`→세션 종료.
- Codex 재개 명령은 2단계에서 확인될 때까지 만들지 않는다(`resumeCommandFor`에서 codex는 null).
- Hermes·OpenClaw는 3단계 수집기가 공통 이벤트(`session.started`, `work.started`, `work.waiting`, `work.failed`, `work.completed`, `session.ended`)로 바꿔서 보낸다.

## 2단계: hook 설정 형식 (2026-12-17 확인)

보고 프로그램 `web/public/agent/aidash-report.cjs`의 `TOOLS`가 이 내용을 따른다. 명령은 모두 `node "<설치폴더>/aidash-report.cjs" --biny-ai <도구> <이벤트>`이고 `timeout`은 초 단위다.

### Claude Code
- 파일: `%USERPROFILE%\.claude\settings.json`. `CLAUDE_CONFIG_DIR`가 있으면 그 폴더의 `settings.json`(출처: https://code.claude.com/docs/en/settings).
- 구조: `{"hooks": {"<이벤트>": [{"matcher"?: "...", "hooks": [{"type": "command", "command": "...", "timeout": 5}]}]}}`.
- 이벤트: `SessionStart`, `UserPromptSubmit`, `Notification`(matcher `permission_prompt`), `Stop`, `StopFailure`, `Interrupt`(matcher 값 `user`·`session`·`system`, 우리는 matcher 없이 모두 받음), `SessionEnd`(도구가 1.5초 예산을 둠).
- Windows 실행 셸: Git Bash, 없으면 PowerShell.
- 출처: https://code.claude.com/docs/en/hooks

### Codex
- 파일: `%USERPROFILE%\.codex\hooks.json`, `CODEX_HOME`이 있으면 그 아래. 같은 층의 `config.toml [hooks]`와 함께 있으면 둘 다 읽고 시작할 때 경고한다.
- 구조: Claude Code와 같은 `{"hooks": {"<이벤트>": [{"matcher"?, "hooks": [{"type":"command","command","timeout"}]}]}}`.
- 이벤트: `SessionStart`, `UserPromptSubmit`, `PermissionRequest`(matcher 없음 = 모든 승인), `Stop`(입력에 `last_assistant_message`), `SessionEnd`(기본 1초, 최대 3초).
- `Interrupt`는 공개 소스에 있으나 사용자 버전 확인 뒤 추가.
- 출처: `openai/codex` 저장소 `codex-rs/hooks/src/events/` (`session_end.rs`, `stop.rs`, `permission_request.rs`, `interrupt.rs`). 공식 문서 https://developers.openai.com/codex/hooks 는 이 개발 환경에서 열리지 않음.

### Antigravity
- 파일: `%USERPROFILE%\.gemini\config\hooks.json`. 이 폴더는 hook을 처음 넣기 전에는 없을 수 있어, `~/.gemini/antigravity`, `antigravity-cli`, `antigravity-ide`, `config` 중 하나가 있으면 설치 대상으로 본다.
- 구조: 최상위가 이름 붙은 묶음. matcher가 없는 이벤트는 핸들러 배열을 바로 둔다.
  ```json
  { "biny-ai": { "SessionStart": [{ "type": "command", "command": "...", "timeout": 5 }],
                 "PreInvocation": [{ "type": "command", "command": "...", "timeout": 5 }],
                 "Stop": [{ "type": "command", "command": "...", "timeout": 5 }] } }
  ```
- stdin: `conversationId`, `rootConversationId`(하위 에이전트면 다름), `workspacePaths`, `invocationNum`(제3자 보고로는 `executionNum`), `Stop`의 `terminationReason`.
- Windows 실행 셸: cmd.
- 근거: Antigravity 검수자의 공식 문서 대조(2차 검수), 검색 결과 요약. 이 개발 환경에서는 https://antigravity.google/docs/hooks/ 가 열리지 않음. **현장 확인 필요**: 미리보기 구조, 두 번째 프롬프트의 작업 시작, `terminationReason` 실제 값.

## 2단계: 현장 확인 결과

`docs/stage2-field-check.md` 절차의 결과를 PC별로 적는다(설정 파일 내용·토큰·내부 주소는 적지 않음).

| 항목 | 집 PC | 회사 PC |
|---|---|---|
| 미리보기 상태(Claude Code / Codex / Antigravity) | 셋 다 추가됨(고친 설치 스크립트 bec6473로 설치) | (미확인) |
| 최근 이벤트가 뜬 도구 | Claude Code CLI, Codex CLI. **데스크톱 앱(Claude Code·Codex)에서 한 작업은 이벤트 없음.** Antigravity IDE 2.10.0(VSCode OSS 1.107.0)은 처음엔 이벤트가 없었으나 이후 수집됨 | (미확인) |
| Antigravity 두 번째 프롬프트 "작업 시작" | (미확인) | (미확인) |
| Claude Code Esc → "중단" | (미확인) | (미확인) |
| Codex 승인 창 정상 | `/hooks`에서 SessionStart·UserPromptSubmit·PermissionRequest·Stop 모두 Installed 1·Active 1(별도 신뢰 승인 화면 없음). 이 버전 목록에 SessionEnd 없음 | (미확인) |
| 체감 속도 | (미확인) | (미확인) |
| 재시작 / 재부팅 뒤 이벤트 | (미확인) | (미확인) |
| `codex --version` | (미확인) | (미확인) |
| 제거 후 `--verify-uninstall` | (미확인) | (미확인) |

### 집 PC 현장 확인에서 알게 된 것 (2026-12-18)

- Windows PowerShell 5.1의 `irm … | iex`는 서버가 charset을 보내지 않으면 설치 스크립트를 UTF-8로 읽지 않는다(한글·BOM 깨짐). 설치 스크립트의 cmd 검사도 `Select-Object -First 1`로 출력을 끊어 종료 코드를 실패로 읽었다. 둘 다 bec6473에서 고침(서버 미배포).
- hook은 **CLI로 실행할 때만** 수집됐다. Claude Code·Codex 데스크톱 앱으로 한 작업은 이벤트가 오지 않았다. 앱으로 한 작업은 수동 작업으로 등록하거나, 수집할 작업은 CLI로 한다.
- Antigravity IDE 2.10.0(VSCode OSS 1.107.0, Windows)은 설치 직후엔 hook을 부르지 않았지만, 이후 수집됐다(사용자 확인). 설치 뒤 IDE를 완전히 다시 시작해야 하는 것으로 보인다. 1.107.0 기반에서 hook이 안 돈다는 포럼 보고는 이 PC에서는 해당하지 않았다.
