# 2단계 설계: Windows 자동 수집 (Claude Code · Codex · Antigravity)

- 작성일: 2026-12-17
- 상위 설계: `docs/superpowers/specs/2026-12-16-ai-dashboard-design.md` 10.1~10.4, 11절
- 연동 조사: `docs/integrations.md`
- 승인: 사용자가 2026-12-17 대화에서 아래 설계 방향을 승인함("둘 다 Node.js 깔려 있어, 그 설계로 진행해줘")
- 개정: 2026-12-17 Codex·Antigravity 설계 검수 1차(S2-xx)·2차(R2-xx) 반영. 대응표는 `docs/review-response-stage2-plan.md`

## 1. 목적

집 PC와 회사 PC(둘 다 Windows, Node.js 설치됨)에서 Claude Code, Codex, Antigravity로 일하면, 따로 등록하지 않아도 대시보드와 AI 오피스에 업무가 자동으로 뜨게 한다. AI 오피스의 빈 의자("미연결")를 실제 작업으로 채우는 것이 이 단계의 목적이다.

## 2. 목표 · 비목표 · 실패 조건

**목표**
- 설정 화면에서 기기를 등록하면 설치 명령 한 줄이 나오고, PC의 PowerShell에 붙여 넣으면 설치가 끝난다.
- 세 도구의 hook이 작은 보고 프로그램을 부르고, 보고 프로그램이 이벤트를 서버로 보낸다.
- 서버가 꺼져 있거나 네트워크가 끊겨도 전송 실패 이벤트를 PC에 최대 500건 보관하고 같은 ID로 다시 보낸다. 한도를 넘으면 가장 오래된 것부터 버리고, 버린 건수와 시각을 `agent.log`에 남긴다.
- 설정의 기기 목록에서 마지막 수신 시각과 최근 이벤트 5건을 보고 연결 여부를 바로 확인한다.
- Claude Code는 `claude --resume` 복사, Codex는 현장에서 확인된 재개 명령만 복사 버튼을 보인다.
- 제거 스크립트를 실행하면 각 도구의 hook 설정이 설치 전과 같아진다.

**비목표 (이번 단계에서 하지 않음)**
- 서버 에이전트(Hermes·OpenClaw)와 GitHub 수집: 3단계.
- Gemini CLI 연동(사용자는 Gemini 웹 앱을 씀). 대응표는 이미 있으므로 쓰게 되면 같은 방식으로 추가한다.
- 회사 네트워크의 HTTP 프록시 지원. 현장 확인에서 필요하다고 나오면 별도로 다룬다.
- 1.5단계에서 미룬 항목(업무 UUID, 링크·태그 일괄 조회, 첫 진입 중복 조회).
- **프롬프트 첫 줄을 제목으로 보내기.** 보고 프로그램은 제목을 보내지 않는다. 서버의 기기·프로젝트 설정은 PC가 보낸 뒤에야 확인되므로, 회사 업무 내용이 서버에 도착하는 것 자체를 막으려면 PC에서 보내지 않는 것이 가장 확실하다(검수 S2-01). 제목은 지금처럼 화면에서 직접 고친다.
- 스크립트 코드 서명. 개인용 도구라 인증서 비용·관리가 맞지 않는다. 대신 GitHub에 올린 해시로 확인하는 설치 방법을 함께 둔다(5.5).
- 토큰 DPAPI 암호화. 같은 PC의 다른 사용자는 폴더 권한으로 막는다(6절). 필요해지면 따로 다룬다.
- macOS·Linux PC.

**실패 조건 (동작해도 실패로 본다)**
- AI 도구가 hook 때문에 눈에 띄게 느려지거나 멈춘다. Antigravity는 hook이 끝날 때까지 기다리므로 특히 중요하다.
- 프롬프트 전문, 코드, 도구 입출력, 로컬 폴더 경로, 토큰이 서버로 간다.
- 설치가 기존 hook 설정을 덮어쓰거나, 제거가 사용자가 직접 넣은 hook을 지운다.
- 기기 토큰이 PowerShell 기록, 화면 캡처되는 명령 줄, 공개 저장소에 남는다.

## 3. 제약

- 1단계 보안 규칙을 그대로 따른다. 이벤트 수신은 기기 토큰(서버에는 SHA-256 해시)으로만, 본문 32KB, 기기당 분당 120건.
- 서버 DB 마이그레이션은 하나만 더한다: `agent_events.device_id`(이벤트를 실제로 보낸 기기, 사용자 동작 이벤트는 `null`). 같은 세션 ID를 두 PC에서 이어 쓰면 세션의 기기만으로는 구분할 수 없어서다(검수 S2-05). 열 추가만 하므로 기존 데이터는 바뀌지 않는다.
- 보고 프로그램은 의존성 없는 Node.js 단일 파일(Node 18 이상)이다. 설치 스크립트는 Windows PowerShell 5.1에서도 돌아야 한다.
- 공개 저장소에는 비밀값, IP, 실제 사이트 목록을 넣지 않는다.
- 이 개발 환경(리눅스 컨테이너)에서는 Windows와 실제 AI 도구를 실행할 수 없다. Windows 동작은 사용자의 현장 확인으로 검증한다(8절).

## 4. 방식 검토

| 방식 | 내용 | 장점 | 단점 | 결정 |
|---|---|---|---|---|
| A. Node.js 보고 프로그램 + 얇은 PowerShell 설치 | hook이 `node aidash-report.cjs`를 부름. 설정 병합·제거 로직도 Node 파일 안에 두고, PowerShell은 다운로드·토큰 입력·권한 설정만 | 실행이 빠름(약 0.05초), 병합 로직을 리눅스에서 테스트 가능, 두 PC 모두 Node 있음 | Node가 PATH에 있어야 함 | **채택** |
| B. PowerShell 보고 프로그램 | hook이 `powershell -File report.ps1`을 부름 | Node 불필요 | 매 호출 0.3~0.5초, Antigravity가 그만큼 멈춤, 테스트가 어려움 | 탈락(실패 조건 1) |
| C. PC에 상주 프로그램(서비스) | 상주 프로세스가 hook 신호를 받아 전송 | 전송 재시도가 깔끔 | 설치·관리 부담, 꺼져 있으면 유실, 범위 과다 | 탈락 |

사용자는 Node.js가 두 PC에 모두 있다고 확인했고 A를 승인했다.

## 5. 설계

### 5.1 PC에 설치되는 것

설치 폴더: `%LOCALAPPDATA%\BinyAI\`
- `aidash-report.cjs`: 보고 프로그램 겸 설정 병합 도구
- `config.json`: `{ server, token, deviceId }`. `deviceId`는 설치 때 `ping` 응답에서 받는다. 폴더 권한은 현재 사용자 SID만(상속 끊음), 권한 확인이 끝난 뒤에만 쓴다.
- `queue\`: 보내지 못한 이벤트를 **이벤트 하나에 파일 하나**로 둔다(`<시각ms 13자리>-<단조 시계 ns 20자리>-<UUID>.json`, 최대 500개, 넘으면 가장 오래된 것부터 버림). 한 파일에 모아 두면 전송 프로세스가 파일을 다시 쓰는 동안 hook이 추가한 이벤트가 사라질 수 있어서다. 같은 밀리초의 이벤트는 단조 시계로 **대기열에 들어온 순서**가 정해진다. hook 프로세스마다 시작 시간이 달라 실제 발생 순서까지 보장하지는 않으며, 세 도구의 hook 입력에는 발생 시각·순번이 없다. 거의 동시에 온 같은 세션 이벤트는 서버가 받은 순서대로 처리한다(같은 시각이면 늦은 이벤트로 보지 않음, 검수 S2-14·R2-06). 각 파일에는 보낼 곳(`server`, `deviceId`)을 함께 적는다.
- `queue-orphaned\`: 설정의 서버나 기기가 바뀌어 원래 대상으로 보낼 수 없는 이벤트를 옮겨 두는 곳. 새 대상으로는 보내지 않는다(검수 S2-13).
- `state\`: Antigravity 대화별 "작업 시작을 이미 보냄" 표시(5.3). 안에 만든 시각을 적는다. 3시간(서버의 "확인 필요" 기준) 지난 표시는 없는 것으로 보고, 하루 지난 것은 전송 프로세스가 지운다.
- `install-state.json`: 도구별로 **처음 설치할 때의** 설정 파일 절대 경로, 그때 파일이 있었는지, 첫 백업 파일 이름, 우리가 넣은 항목 목록. 다시 설치해도 처음 기록은 덮어쓰지 않는다(검수 S2-10).
- `backup\`: 도구별 설정 원본 백업(`<도구>-<시각>.json`)
- `agent.log`: 오류만 기록, 256KB를 넘으면 앞부분을 버림. 토큰·프롬프트는 기록하지 않음.

### 5.2 hook 명령

```
node "C:/Users/<사용자>/AppData/Local/BinyAI/aidash-report.cjs" --biny-ai <도구> <이벤트>
```

- `--biny-ai`는 우리가 넣은 항목을 알아보는 표식이다. 제거는 표식이 있고 **명령 전체가 우리가 만드는 형식과 정확히 같은 항목**만 지운다. 표식은 있지만 사용자가 고친 항목은 지우지 않고 안내한다(검수 S2-10).
- 각 항목에 `timeout`을 적는다: 기본 5초, Codex `SessionEnd`는 3초(Codex 최대값). Claude Code `SessionEnd`는 도구가 1.5초 예산을 따로 둔다. 보고 프로그램은 정상이면 0.1초 안팎에 끝난다.
- 이벤트 이름은 stdin에 의존하지 않고 인수로 넘긴다(도구마다 stdin 필드가 다름).
- `node`는 PATH에서 찾는다. 공식 문서상 Claude Code는 Windows에서 Git Bash(없으면 PowerShell)로, Antigravity는 cmd로 hook을 실행한다. `node "경로" 인수`는 세 셸에서 모두 동작하지만, 실행 파일 경로를 따옴표로 감싸면 PowerShell에서는 `&` 없이 실행되지 않는다. 상위 설계 10.1은 `node.exe` 절대 경로를 적기로 했지만, 도구마다 hook을 실행하는 셸(Git Bash, cmd, PowerShell)이 달라 따옴표 친 실행 파일 경로가 PowerShell에서 동작하지 않는다. `node`를 PATH에서 부르는 형태는 세 셸 모두에서 같다. 설치 스크립트가 PowerShell과 `cmd /c node -v` 양쪽에서 `node`가 찾아지는지 확인하고, 다르면(nvm 등이 PowerShell 프로필에만 PATH를 넣은 경우) 안내한다. 도구 재시작·재부팅 뒤 동작은 현장 확인에 넣는다(검수 S2-09). **(설계 변경, 이유 기록)**
- 경로는 `/`를 쓴다(세 셸 모두 동작, 이스케이프 문제 없음).

도구별로 등록하는 이벤트(대응표 `server/src/events/mapping.ts`와 같음):

| 도구 | 설정 파일 | 등록 이벤트 |
|---|---|---|
| Claude Code | `%USERPROFILE%\.claude\settings.json` (`CLAUDE_CONFIG_DIR`가 있으면 그 아래 `settings.json`) | `SessionStart`, `UserPromptSubmit`, `Notification`(matcher `permission_prompt`), `Stop`, `StopFailure`, `Interrupt`, `SessionEnd` |
| Codex | `%USERPROFILE%\.codex\hooks.json` (`CODEX_HOME`이 있으면 그 아래) | `SessionStart`, `UserPromptSubmit`, `PermissionRequest`(matcher 없음), `Stop`, `SessionEnd` |
| Antigravity | `%USERPROFILE%\.gemini\config\hooks.json` | `SessionStart`, `PreInvocation`, `Stop` |

- 설정 구조: Claude Code·Codex는 `{"hooks": {"<이벤트>": [{"matcher"?, "hooks": [{"type":"command","command","timeout"}]}]}}`. Antigravity는 최상위가 **이름 붙은 hook 묶음**이고(`{"biny-ai": {"SessionStart": [...], "PreInvocation": [...], "Stop": [...]}}`), matcher가 없는 이벤트는 `{"type":"command","command","timeout"}` 배열을 바로 둔다(Antigravity 검수 S2-01, 공식 문서). 구현 첫 작업에서 다시 확인해 `docs/integrations.md`에 적는다.
- 설치 대상 판정: Claude Code는 `.claude` 폴더, Codex는 `.codex`(또는 `CODEX_HOME`) 폴더가 있어야 한다. Antigravity는 `~/.gemini/config/` 폴더가 hook을 처음 넣기 전에는 없으므로, `~/.gemini/antigravity`, `~/.gemini/antigravity-cli`, `~/.gemini/antigravity-ide`, `~/.gemini/config` 중 하나가 있으면 대상으로 보고 `config` 폴더를 만든다.
- `Interrupt`(사용자가 턴을 중단)는 Claude Code 공식 문서에 있어 `canceled`로 대응한다. 중단 뒤 `Stop`이 오지 않으면 업무가 "작업 중"에 멈추기 때문이다. Codex의 `Interrupt`는 공개 소스에는 있지만 사용자 PC 버전이 지원하는지 모르므로, 현장 확인 뒤 추가한다. 모르는 이벤트를 강제로 넣지 않는다.
- Codex는 같은 층에 `hooks.json`과 `config.toml`의 `[hooks]`가 함께 있으면 둘 다 읽고 경고한다. 설치는 `hooks.json`만 쓰고, `config.toml`에 `[hooks]`가 있으면 미리보기에서 알린다.
- Codex `PermissionRequest` hook은 승인 흐름에 끼어드는 이벤트다. 우리는 `{}`만 출력해 결정을 내리지 않는다. 승인 창이 그대로 뜨는지 현장 확인한다.

### 5.3 보고 프로그램 동작 (hook으로 불릴 때)

1. stdin을 EOF까지 읽는다. 상한은 1MiB, 기다림은 최대 500ms다(EOF가 오면 타이머를 바로 지운다). Codex `SessionEnd`의 기본 제한이 1초라 그 안에 끝나야 한다. 상한을 넘거나 JSON이 아니면 원문은 기록하지 않고 크기와 원인만 `agent.log`에 남긴 뒤 보내지 않는다. Claude Code·Codex의 `Stop`에는 마지막 AI 응답 전문이 들어 있을 수 있어 64KB로는 부족하다(검수 S2-08). 서버로 보내는 본문은 아래 필드뿐이라 32KB 제한과는 상관없다.
2. 필드를 고른다.
   - 세션 ID: `session_id` 또는 `conversationId`. 없으면 기록만 하고 보내지 않는다.
   - 작업 폴더: `cwd` 또는 `workspacePaths[0]`. **PC 안에서 git을 읽는 데만 쓰고 서버로 보내지 않는다.** git 정보를 채우면 대기열 파일에서 지운다.
   - Antigravity: `rootConversationId`가 있고 `conversationId`와 다르면(하위 에이전트) 무시한다. `PreInvocation`은 모델 호출마다 오므로, 대화별 표시 파일(`state\`)로 "작업 시작을 이미 보냄"을 기억해 `Stop`이 오기 전까지 한 번만 보낸다. `invocationNum`이 대화 전체 번호인지 턴마다 0부터인지와 상관없이 두 번째 프롬프트도 작업 시작으로 잡힌다(검수 S2-07 질문). `Stop`은 표시를 지우고 `terminationReason`을 함께 보낸다.
   - `Stop` 없이 끝난 경우(강제 종료·재부팅, 검수 R2-05): `SessionStart`는 그 대화의 표시를 지운다. `invocationNum === 0`이면 표시가 있어도 보낸다. 3시간 지난 표시는 무시한다. 표시는 대기열 파일을 쓴 **뒤에** 만들어, 대기열 쓰기가 실패하면 표시가 남지 않는다.
   - 제목은 보내지 않는다(2절 비목표).
3. 이벤트에 UUID, 현재 시각, 단조 시계 값, 보낼 곳(`server`, `deviceId`)을 붙여 `queue\`에 새 파일로 쓴다(임시 이름으로 쓰고 이름 바꾸기).
4. 전송 프로세스를 분리 실행한다(`detached`, 창 숨김, 입출력 무시, `unref`). 실행 실패(`error` 이벤트)도 잡아서 기록만 한다. 즉시 stdout에 `{}`를 쓰고 종료 코드 0으로 끝난다.
5. 어떤 오류가 나도 `{}`와 종료 코드 0으로 끝난다. 오류는 `agent.log`에만 남긴다.

### 5.4 전송 프로세스 (`--flush`)

- **잠금(검수 S2-03·R2-02):**
  - 만들기: 내용(`{pid, owner, createdAt}`)을 임시 파일에 다 쓴 뒤 `fs.linkSync(임시, flush.lock)`으로 건다. 이미 있으면 실패하므로 만들기가 원자적이고, 잠금 파일이 빈 채로 보이는 순간이 없다.
  - 갱신: 파일 하나를 처리할 때마다 `fs.utimesSync`로 **수정 시각만** 바꾼다. 내용은 다시 쓰지 않는다(한 파일 처리 최대 14초 < 60초).
  - 판단 기준은 수정 시각이다. 60초 안에 바뀐 잠금은 내용이 비었든 깨졌든 건드리지 않는다(만드는 중일 수 있음). 60초 넘게 안 바뀌었고, 내용의 PID가 살아 있지 않거나 내용을 읽을 수 없으면 버려진 잠금이다.
  - 회수: `fs.renameSync(flush.lock, flush.lock.stale-<내 UUID>)`. 동시에 회수해도 이름 바꾸기는 한 프로세스만 성공한다. 옮긴 파일을 다시 읽어 수정 시각이 여전히 60초를 넘었는지 확인하고, 아니면(그 사이 다른 프로세스가 새로 건 잠금을 옮긴 경우) 원래 이름으로 되돌려 걸고 물러난다. 확인되면 지우고 새 잠금을 건다.
  - 소유 확인: 파일을 보내기 전마다 잠금 내용의 `owner`가 나인지 확인한다. 아니면 잠금을 잃은 것이므로 즉시 멈춘다. 이 사이에 같은 이벤트가 두 번 가도 서버가 `eventId`로 무시하고, 이미 지워진 파일 삭제(`ENOENT`)는 무시한다.
  - 풀기: 내 `owner`일 때만 지운다.
- **한도 정리:** 매 바퀴 git을 채우기 **전에** 500개 한도를 먼저 적용한다(곧 버릴 파일에 git을 돌리지 않음, Antigravity 검수 R2-01).
- **git 정보(검수 S2-04·S2-14·R2-07):** 대기열을 앞에서부터 **20개씩** 묶어, 그 묶음의 git 정보를 채운 뒤 바로 보낸다. 같은 실행 안에서는 작업 폴더별 결과를 기억해, 같은 폴더면 git을 다시 부르지 않는다. git 명령이 실패하거나 2초를 넘기면 그 폴더는 `remote`·`branch` 없이 보내고(이벤트 자체는 보냄) 다시 시도하지 않는다. 대개 hook 직후에 돌기 때문에 발생 시점과 거의 같은 브랜치를 읽는다. 한 번 채운 값은 다시 바꾸지 않고, 그 파일만 임시 파일로 써서 교체하며 `cwd`를 지운다.
  - 원격: `git -C <폴더> remote get-url origin`(2초). PC에서 서버와 **같은 정규화**(`호스트/소유자/저장소`)를 거쳐 그 결과만 보낸다. `http`·`https`·`ssh`·`git` 주소와 `host:owner/repo` 형식만 받고, 사용자 이름·비밀번호·쿼리·조각은 버린다. `file://`, `C:\...`, `\\서버\공유` 같은 로컬·UNC 경로와 해석할 수 없는 주소는 보내지 않는다.
  - 브랜치: `git -C <폴더> rev-parse --abbrev-ref HEAD`(2초). 결과가 `HEAD`(detached)이면 보내지 않는다.
- **전송:** 대기열 파일을 이름순으로 보낸다. 파일의 보낼 곳이 지금 설정과 다르면 `queue-orphaned\`로 옮기고 건수를 기록한다.
  - `POST <server>/api/events`, `Authorization: Bearer <token>`, 10초 제한, 리다이렉트 거부. 보내는 필드는 서버 `EventSchema`의 것만.
  - 응답 202·200: 그 파일을 지움. 400: 지우고 기록(다시 보내도 같음). 401: 멈추고 "토큰이 폐기되었거나 올바르지 않음"을 기록. 429·5xx·네트워크 오류: 멈추고 다음 호출 때 같은 ID로 다시 보냄.
- **전송 중 들어온 이벤트(검수 S2-02·R2-03):** 한 바퀴를 마치면 대기열을 다시 읽어 새 파일이 있으면 이어서 보낸다. 오류로 멈춘 경우는 다시 돌지 않는다. 한 번 실행에서 최대 10바퀴. 끝낼 때는 잠금을 풀고 대기열을 한 번 더 읽는다.
  - 오류 없이 끝났고 파일이 남아 있으면(10바퀴에 닿았거나 잠금을 푸는 사이에 들어옴): 새 전송 프로세스를 **하나** 분리 실행하고 끝낸다. 새 프로세스가 잠금을 잡지 못하면 그쪽을 잡은 프로세스가 보낸다.
  - 401·429·5xx·네트워크 오류로 멈췄으면 바로 다시 실행하지 않는다. 다음 hook 호출이나 수동 전송 때 다시 시도한다.
  - 새 프로세스 실행이 실패하면 기록만 하고, 다음 호출 때 다시 시도한다.
- 따로 예약 작업을 만들지 않는다. 다음 hook 호출이 남은 것을 다시 보낸다. 네트워크가 돌아온 뒤 바로 보내고 싶으면 `node <설치폴더>/aidash-report.cjs --flush`로 직접 보낼 수 있고, `--status`는 대기열·보관 건수를 보여 준다.

### 5.5 설치 (`install.ps1`)

설정 화면에 나오는 방법 두 가지(둘 다 토큰은 들어 있지 않음, 관리자 권한 불필요):

```powershell
irm https://ai.biny.cloud/agent/install.ps1 | iex
```

확인 후 설치(검수 S2-06·R2-08, **회사 PC 권장**): 파일로 받아 해시를 GitHub 저장소의 `docs/agent-checksums.md` 값과 비교한 뒤 실행한다. 서버와 GitHub은 서로 다른 곳이라 서버 한 곳이 바뀌어도 알아챌 수 있다. 바로 실행하는 한 줄은 이 확인을 건너뛰므로, 6절의 "설치 스크립트 변조" 대책은 확인 후 설치를 고른 경우에만 해당한다. 제거 스크립트도 같은 방법을 둔다.
- 해시는 커밋에 묶인다: `docs/agent-checksums.md`는 파일과 같은 커밋에서 바뀌고, 서버에는 사용자 승인으로 `main`을 배포하므로 설정 화면은 `main`의 그 문서를 링크한다. 배포 직전·직후처럼 둘이 잠시 다르면 해시가 맞지 않으니 설치하지 말고 나중에 다시 하라고 안내한다(서버에 버전 표시를 새로 만들지 않음).
- 해시가 줄바꿈 때문에 달라지지 않게 `.gitattributes`에 `web/public/agent/* -text`를 둔다(Windows에서 받아도 바이트가 같음).
- 테스트가 이 문서의 해시와 저장소 파일이 같은지 확인하고, 이미지 빌드의 스모크 검사가 컨테이너가 실제로 내주는 `/agent/*` 파일의 해시도 이 문서와 같은지 확인한다.

```powershell
irm https://ai.biny.cloud/agent/install.ps1 -OutFile $env:TEMP\biny-install.ps1; Get-FileHash $env:TEMP\biny-install.ps1
```

순서:
1. `node -v`가 18 이상인지(PowerShell과 `cmd /c node -v` 둘 다), `git`이 있는지 확인. 없으면 안내하고 끝낸다. 외부 명령은 실행 직후 `$LASTEXITCODE`를 확인한다(PowerShell 5.1의 `$ErrorActionPreference='Stop'`은 외부 명령 실패를 잡지 못함).
2. 서버 주소(기본 `https://ai.biny.cloud`)를 확인한다. `https://`가 아니면 거절한다(예외: `http://localhost`, `http://127.0.0.1`). 기기 토큰을 **숨김 입력**(`Read-Host -AsSecureString`)으로 받는다. 토큰은 명령 줄이나 PowerShell 기록에 남지 않는다.
3. `GET /api/agent/ping`으로 토큰을 확인하고 기기 ID·이름을 받는다. 리다이렉트는 따라가지 않는다. 실패하면 끝낸다.
4. `aidash-report.cjs`를 내려받고, 설치 스크립트에 적힌 sha256과 비교한다. 다르면 끝낸다.
5. 설치 폴더를 만들고 현재 사용자 SID에만 권한을 준다(`icacls /inheritance:r /grant:r *<SID>:(OI)(CI)F`). `Get-Acl`로 실제 권한이 현재 사용자(와 SYSTEM·Administrators)뿐인지 확인한 **뒤에만**(권한 주체는 이름이 아니라 SID로 바꿔 비교한다. 한글 Windows에서는 `Administrators`가 다른 이름으로 보이기 때문이다. SYSTEM `S-1-5-18`, Administrators `S-1-5-32-544`, 검수 A-R2-04) `config.json`을 쓴다(UTF-8, BOM 없음). 확인에 실패하면 토큰을 쓰지 않고 끝낸다(검수 S2-07). 이전 설치의 기기 ID와 다르면 남은 대기열을 `queue-orphaned\`로 옮긴다고 알린다.
6. `node aidash-report.cjs --install-hooks --dry-run`으로 도구별로 추가될 항목을 보여 준다. 적용 여부는 **도구마다** 묻는다(예: Antigravity만 빼고 적용 가능, 검수 R2-09). 이때 각 설정 파일의 해시를 `pending-install.json`에 적는다. 사용자가 `y`를 입력하면 `--install-hooks`로 적용하는데, 그 사이에 설정 파일이 바뀌었으면 적용하지 않고 다시 실행하라고 안내한다. 적용 전에 원본을 백업하고, 쓰기는 임시 파일 → 이름 바꾸기로 한다.
7. 끝에 안내: Codex는 처음 한 번 `/hooks`에서 신뢰 승인 필요, 각 도구를 다시 시작해야 hook이 적용됨, 확인 방법(설정 화면의 최근 이벤트), 수동 전송 명령.

다시 실행하면 같은 항목을 중복으로 넣지 않는다(표식으로 판단, 명령만 새 경로로 갱신). 처음 설치 기록은 그대로 둔다.

### 5.6 제거 (`uninstall.ps1`)

```powershell
irm https://ai.biny.cloud/agent/uninstall.ps1 | iex
```

- `node aidash-report.cjs --uninstall-hooks`(파일이 없으면 건너뛰고 안내): `install-state.json`에 적힌 경로의 설정 파일에서 우리 항목만 지운다. 우리가 비게 만든 이벤트 배열과 `hooks`(Antigravity는 `biny-ai` 묶음)만 지우고, 설치 전부터 있던 빈 `hooks: {}`나 빈 배열은 그대로 둔다. 설치 전에 파일이 없었고 지운 뒤 빈 객체면 파일을 지운다.
- `--verify-uninstall`: 도구별로 "원본과 같음 / 다름", 남은 우리 항목 개수만 출력한다. 설정 내용은 출력하지 않는다(검수 S2-15).
- 설치 폴더의 `config.json`(토큰), `queue\`, `queue-orphaned\`, `state\`, `aidash-report.cjs`를 지운다. `backup\`과 `agent.log`는 남기고 위치를 알려 준다.
- 서버의 기기 토큰 폐기는 설정 화면에서 사용자가 한다(안내 문구 출력).

### 5.7 서버 변경

- `GET /api/agent/ping`: 기기 토큰으로 인증, `{ device: { id, name } }`. 분당 제한은 이벤트와 같은 기기별 한도를 쓴다. 전역 로그인 검사의 공개 경로(`server/src/auth/routes.ts`의 `PUBLIC_PATHS`)에 이 경로 하나만 더한다(검수 S2-11). GET이라 CSRF 검사 대상이 아니다. 마지막 수신 시각은 갱신하지 않는다(실제 이벤트만 반영).
- `/agent/install.ps1`, `/agent/uninstall.ps1`, `/agent/aidash-report.cjs`를 정적 파일로 제공한다(`web/public/agent/`). 비밀값 없음. 캐시는 매번 확인(`max-age=0`).
- 설치 스크립트 안의 sha256이 `aidash-report.cjs`와 맞는지 테스트로 확인한다(어긋나면 CI가 실패).
- 이벤트 수신: `agent_events.device_id`에 보낸 기기를 적고, 세션의 `device_id`도 가장 최근에 이벤트를 보낸 기기로 갱신한다(늦게 도착한 이벤트는 갱신하지 않음).
- 업무의 기기 표시(검수 R2-04): 같은 세션을 집에서 하다 회사에서 이어 가도 지난 업무의 기기가 바뀌지 않게, 업무에 붙은 이벤트 중 기기가 있는 가장 최근 이벤트의 기기를 보여 준다. 그런 이벤트가 없으면(마이그레이션 전 데이터) 세션의 기기를 보여 준다. 오피스 자리는 지금처럼 세션의 최신 기기를 쓴다. 여러 기기에서 처리한 업무는 마지막으로 작업한 기기만 보인다.
- `GET /api/devices/:id/events?limit=5`: `agent_events.device_id`가 그 기기인 이벤트만(사용자 동작 이벤트는 기기가 없어 빠짐), 받은 시각 내림차순(`received_at desc, id desc`). 도구 slug와 표시 이름, 원래 이벤트 이름, 종류, 발생 시각, 받은 시각. 로그인 필요(검수 S2-12).
- 설정 화면 "기기":
  - 기기를 만들면 토큰(한 번만 표시)과 설치 한 줄, 제거 한 줄을 보여 준다.
  - 기기마다 마지막 수신 시각(있음)과 "최근 이벤트" 펼치기(5건).
- 재개 명령: Codex는 현장 확인에서 형식이 확인되면 `resumeCommandFor('codex', id)`에 추가한다. 확인되지 않으면 지금처럼 숨긴다.
- AI 오피스는 바꾸지 않는다. 세션이 생기면 자리가 "연결됨"이 되는 기존 규칙(`connection = live`)으로 충분하다.

## 6. 보안 정리

| 위험 | 대책 |
|---|---|
| 토큰이 명령 기록에 남음 | 설치 한 줄에 토큰 없음, 숨김 입력 |
| 토큰 파일을 다른 사용자가 읽음 | 설치 폴더를 현재 사용자 전용으로 |
| 내려받은 보고 프로그램 변조 | HTTPS + 설치 스크립트에 적힌 sha256 확인 |
| 내려받은 설치 스크립트 자체 변조 | "확인 후 설치"(GitHub 해시 비교, 회사 PC 권장)를 고른 경우에만 막힘. 바로 실행하는 한 줄은 HTTPS와 리다이렉트 거부만 적용 |
| 로컬 경로·프롬프트 유출 | 서버로는 `EventSchema` 필드만, 작업 폴더는 PC 안에서만 쓰고 대기열에서도 지움, 제목은 보내지 않음 |
| git 원격 주소의 인증 정보·로컬 경로 | PC에서 `호스트/소유자/저장소`로 정규화한 값만 보냄. 로컬·UNC·해석 불가 주소는 생략 |
| 다른 기기·서버로 잘못 전송 | 대기열 파일마다 보낼 곳을 적고, 다르면 격리 |
| 권한 설정 실패 후 토큰 저장 | `$LASTEXITCODE`와 `Get-Acl` 확인 뒤에만 `config.json` 작성 |
| 토큰 폐기 후 계속 전송 | 401이면 전송 중단, 기록 |
| AI 도구 멈춤 | 전송 분리, 항상 즉시 `{}` 반환, stdin 최대 500ms, hook마다 `timeout` 지정 |

## 7. 테스트 (이 환경에서)

- 보고 프로그램: 도구별 stdin 샘플로 대기열 파일이 맞게 만들어지는지, Antigravity 작업 시작 한 번만·하위 에이전트 무시, 세션 ID 없는 입력, 깨진 JSON, 100KB 넘는 `Stop`, 1MiB 초과, stdin이 열린 채, 자식 실행 실패, 제목이 들어 있어도 보내지 않음.
- 전송: 가짜 서버로 202·400·401·429·네트워크 오류마다 대기열이 맞게 남는지, 같은 ID 재전송, 500건 한도와 버린 건수 기록, 잠금(오래 걸려도 중복 실행 없음, 남의 잠금을 지우지 않음, 죽은 잠금 회수, 0바이트·깨진 잠금, 동시 회수, 잠금을 잃으면 멈춤), 10바퀴 뒤 남은 파일은 새 프로세스로 넘김, git 실패 폴더가 다른 이벤트 전송을 막지 않음, 전송 중 들어온 `Stop`이 다음 hook 없이 도착, 동시 hook 20개, 같은 밀리초 순서, 원격 주소 정규화(쿼리 토큰·로컬 경로·UNC), detached HEAD, 보낼 곳이 바뀐 대기열 격리.
- 설정 병합·제거: 빈 파일, 기존 hook이 있는 파일, 다시 설치, 제거 후 원본과 같음(키 순서 무관), 설치 전 파일이 없던 경우, 파일 없음 → 설치 → 재설치 → 제거, 사용자가 고친 우리 항목, 설치 뒤 `CODEX_HOME` 변경, 원래 있던 `hooks: {}` 보존, 구조가 잘못된 JSON, 미리보기 뒤 파일 변경.
- 서버: ping 인증·폐기 토큰·분당 제한·로그인 쿠키만으로는 401, 같은 세션 ID를 쓰는 두 기기의 이벤트 구분, 사용자 동작 이벤트 제외, sha256 일치(설치 스크립트·`docs/agent-checksums.md`), 정적 파일 제공.
- Windows CI: GitHub Actions `windows-latest`에서 보고 프로그램 테스트(한글·공백 경로, 프로세스 분리, 설정 병합·제거)와 Windows PowerShell 5.1 구문 검사를 돌린다. 실제 AI 도구는 현장 확인으로 남는다.
- 화면: 기기 등록 후 설치·제거 한 줄과 토큰 표시, 최근 이벤트 펼치기.

## 8. 현장 확인 (사용자, 각 PC)

1. 설정에서 기기 등록 → 설치 한 줄 실행 → 미리보기 결과 확인 → 적용. Antigravity 미리보기의 JSON 구조가 공식 문서 예시와 같은지 본다.
2. Codex에서 `/hooks` 신뢰 승인. 세 도구 재시작.
3. 세 도구에서 각각 짧은 작업 하나 → 설정의 최근 이벤트와 AI 오피스에 뜨는지 확인. Antigravity는 같은 대화에서 두 번째 프롬프트도 "작업 시작"이 뜨는지, Claude Code는 Esc로 중단하면 "중단"이 뜨는지, Codex는 승인 창이 평소처럼 뜨는지 본다.
4. 작업 중 hook 때문에 느려지는지 체감 확인(특히 Antigravity).
5. 도구를 껐다 켠 뒤, 그리고 PC를 재부팅한 뒤에도 이벤트가 오는지 확인(`node`를 PATH에서 찾는지).
6. `codex --version`과 `codex resume --help` 첫 10줄 전달(Codex `Interrupt`와 재개 명령 확정용).
7. 제거 한 줄 실행 → `--verify-uninstall` 결과(도구별 같음/다름, 남은 항목 수)만 전달. 설정 파일 내용은 보내지 않는다.

## 9. 빌더에게 맡기는 것

- 파일 안의 함수 나누기, 테스트 파일 구성.
- 설정 화면의 세부 배치(기존 설정 화면 스타일을 따름).
- `agent.log` 문구.

## 10. 열려 있는 위험

- Codex·Antigravity의 hook 설정 형식은 버전에 따라 다를 수 있다. 미리보기(dry-run) 단계에서 사용자가 보고 승인한 뒤에만 쓴다. Antigravity 공식 문서와 Codex 공식 문서는 이 개발 환경에서 직접 열리지 않아, Antigravity 구조는 검수자의 문서 확인과 검색 결과를, Codex는 공식 GitHub 소스를 근거로 했다.
- Antigravity `PreInvocation` 입력의 번호 필드 이름이 문서(`invocationNum`)와 다르다는 제3자 보고(`executionNum`)가 있다. 5.3의 표시 파일 방식은 이 필드가 없어도 동작한다(0일 때 다시 보내는 보조 규칙만 쓰지 못함).
- Antigravity 설정 구조는 Antigravity 검수자가 2차 검수에서 공식 문서와 다시 대조해 일치한다고 확인했다. Codex 검수 환경과 이 개발 환경에서는 문서가 열리지 않았다. 도구별 적용 확인(5.5 6단계)과 현장 확인 1단계가 마지막 안전장치다.
- Antigravity Windows 1.107.0의 hook 미실행 버그(`docs/integrations.md`). 최신 버전이 필요하다.
- 회사 PC에 프록시나 보안 프로그램이 있으면 전송이나 설치가 막힐 수 있다. 막히면 그 PC는 수동 등록으로 두고 따로 다룬다.
