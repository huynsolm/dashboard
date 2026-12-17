# 2단계 설계: Windows 자동 수집 (Claude Code · Codex · Antigravity)

- 작성일: 2026-12-17
- 상위 설계: `docs/superpowers/specs/2026-12-16-ai-dashboard-design.md` 10.1~10.4, 11절
- 연동 조사: `docs/integrations.md`
- 승인: 사용자가 2026-12-17 대화에서 아래 설계 방향을 승인함("둘 다 Node.js 깔려 있어, 그 설계로 진행해줘")

## 1. 목적

집 PC와 회사 PC(둘 다 Windows, Node.js 설치됨)에서 Claude Code, Codex, Antigravity로 일하면, 따로 등록하지 않아도 대시보드와 AI 오피스에 업무가 자동으로 뜨게 한다. AI 오피스의 빈 의자("미연결")를 실제 작업으로 채우는 것이 이 단계의 목적이다.

## 2. 목표 · 비목표 · 실패 조건

**목표**
- 설정 화면에서 기기를 등록하면 설치 명령 한 줄이 나오고, PC의 PowerShell에 붙여 넣으면 설치가 끝난다.
- 세 도구의 hook이 작은 보고 프로그램을 부르고, 보고 프로그램이 이벤트를 서버로 보낸다.
- 서버가 꺼져 있거나 네트워크가 끊겨도 이벤트를 잃지 않는다(PC에 모았다가 같은 ID로 다시 보냄).
- 설정의 기기 목록에서 마지막 수신 시각과 최근 이벤트 5건을 보고 연결 여부를 바로 확인한다.
- Claude Code는 `claude --resume` 복사, Codex는 현장에서 확인된 재개 명령만 복사 버튼을 보인다.
- 제거 스크립트를 실행하면 각 도구의 hook 설정이 설치 전과 같아진다.

**비목표 (이번 단계에서 하지 않음)**
- 서버 에이전트(Hermes·OpenClaw)와 GitHub 수집: 3단계.
- Gemini CLI 연동(사용자는 Gemini 웹 앱을 씀). 대응표는 이미 있으므로 쓰게 되면 같은 방식으로 추가한다.
- 회사 네트워크의 HTTP 프록시 지원. 현장 확인에서 필요하다고 나오면 별도로 다룬다.
- 1.5단계에서 미룬 항목(업무 UUID, 링크·태그 일괄 조회, 첫 진입 중복 조회).
- macOS·Linux PC.

**실패 조건 (동작해도 실패로 본다)**
- AI 도구가 hook 때문에 눈에 띄게 느려지거나 멈춘다. Antigravity는 hook이 끝날 때까지 기다리므로 특히 중요하다.
- 프롬프트 전문, 코드, 도구 입출력, 로컬 폴더 경로, 토큰이 서버로 간다.
- 설치가 기존 hook 설정을 덮어쓰거나, 제거가 사용자가 직접 넣은 hook을 지운다.
- 기기 토큰이 PowerShell 기록, 화면 캡처되는 명령 줄, 공개 저장소에 남는다.

## 3. 제약

- 1단계 보안 규칙을 그대로 따른다. 이벤트 수신은 기기 토큰(서버에는 SHA-256 해시)으로만, 본문 32KB, 기기당 분당 120건.
- 서버 DB 마이그레이션은 없다. `agent_events`와 `agent_sessions.device_id`로 기기별 최근 이벤트를 조회할 수 있다.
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
- `config.json`: `{ server, token, sendTitle }`. 폴더 권한은 현재 사용자만(상속 끊음).
- `queue\`: 보내지 못한 이벤트를 **이벤트 하나에 파일 하나**로 둔다(`<시각ms>-<UUID>.json`, 최대 500개, 넘으면 가장 오래된 것부터 버림). 한 파일에 모아 두면 전송 프로세스가 파일을 다시 쓰는 동안 hook이 추가한 이벤트가 사라질 수 있어서다.
- `install-state.json`: 도구별로 설치 전에 설정 파일이 있었는지, 백업 파일 이름
- `backup\`: 도구별 설정 원본 백업(`<도구>-<시각>.json`)
- `agent.log`: 오류만 기록, 256KB를 넘으면 앞부분을 버림. 토큰·프롬프트는 기록하지 않음.

### 5.2 hook 명령

```
node "C:/Users/<사용자>/AppData/Local/BinyAI/aidash-report.cjs" --biny-ai <도구> <이벤트>
```

- `--biny-ai`는 우리가 넣은 항목을 알아보는 표식이다. 제거는 이 표식이 있는 항목만 지운다.
- 이벤트 이름은 stdin에 의존하지 않고 인수로 넘긴다(도구마다 stdin 필드가 다름).
- `node`는 PATH에서 찾는다. 상위 설계 10.1은 `node.exe` 절대 경로를 적기로 했지만, 도구마다 hook을 실행하는 셸(Git Bash, cmd, PowerShell)이 달라 따옴표 친 실행 파일 경로가 PowerShell에서 동작하지 않는다. `node`를 PATH에서 부르는 형태는 세 셸 모두에서 같다. 설치 스크립트가 `node`가 PATH에서 찾아지는지 확인한다. **(설계 변경, 이유 기록)**
- 경로는 `/`를 쓴다(세 셸 모두 동작, 이스케이프 문제 없음).

도구별로 등록하는 이벤트(대응표 `server/src/events/mapping.ts`와 같음):

| 도구 | 설정 파일 | 등록 이벤트 |
|---|---|---|
| Claude Code | `%USERPROFILE%\.claude\settings.json` | `SessionStart`, `UserPromptSubmit`, `Notification`(matcher: 권한 요청만), `Stop`, `StopFailure`, `SessionEnd` |
| Codex | `%USERPROFILE%\.codex\hooks.json` (`CODEX_HOME`이 있으면 그 아래) | `SessionStart`, `UserPromptSubmit`, `PermissionRequest`, `Stop`, `SessionEnd`(있으면) |
| Antigravity | `%USERPROFILE%\.gemini\config\hooks.json` | `PreInvocation`, `Stop` |

각 도구의 설정 파일 형식(JSON 구조)은 구현 첫 작업에서 공식 문서로 다시 확인해 `docs/integrations.md`에 적는다. 설정 폴더가 없는 도구(설치 안 된 도구)는 건너뛴다.

### 5.3 보고 프로그램 동작 (hook으로 불릴 때)

1. stdin을 끝까지 읽는다(최대 1초, 64KB). JSON이 아니면 빈 객체로 본다.
2. 필드를 고른다.
   - 세션 ID: `session_id` 또는 `conversationId`. 없으면 기록만 하고 보내지 않는다.
   - 작업 폴더: `cwd` 또는 `workspacePaths[0]`. **PC 안에서 git을 읽는 데만 쓰고 서버로 보내지 않는다.**
   - Antigravity `PreInvocation`은 `invocationNum === 0`일 때만 보낸다. `Stop`은 `terminationReason`을 함께 보낸다.
   - 제목: `config.sendTitle`이 켜져 있고 작업 시작 이벤트일 때만, 프롬프트 첫 줄 80자. 서버는 기기 설정과 프로젝트 설정이 둘 다 켜져 있을 때만 저장한다(기존 규칙).
3. 이벤트에 UUID와 현재 시각을 붙여 `queue\`에 새 파일로 쓴다(임시 이름으로 쓰고 이름 바꾸기).
4. 전송 프로세스를 분리 실행한다(`detached`, 창 숨김, 입출력 무시)하고 즉시 stdout에 `{}`를 쓰고 종료 코드 0으로 끝난다.
5. 어떤 오류가 나도 `{}`와 종료 코드 0으로 끝난다. 오류는 `agent.log`에만 남긴다.

### 5.4 전송 프로세스 (`--flush`)

- 잠금 파일(`flush.lock`, 60초 지나면 버려진 것으로 봄)로 한 번에 하나만 돈다.
- 대기열 파일을 이름순(시각순)으로 처리한다.
  - git 정보가 아직 없으면 `git -C <폴더> remote get-url origin`, `git -C <폴더> rev-parse --abbrev-ref HEAD`(각 2초 제한). 원격 주소에서 `user:pass@` 같은 인증 정보를 지운다.
  - `POST <server>/api/events`, `Authorization: Bearer <token>`, 10초 제한. 보내는 필드는 서버 `EventSchema`의 것만(작업 폴더 제외).
  - 응답 202·200: 그 파일을 지움. 400: 지우고 기록(다시 보내도 같음). 401: 멈추고 "토큰이 폐기되었거나 올바르지 않음"을 기록. 429·5xx·네트워크 오류: 멈추고 다음 호출 때 같은 ID로 다시 보냄.
- git 정보를 채우면 그 파일만 임시 파일에 쓰고 이름을 바꿔 교체한다. 다른 이벤트 파일은 건드리지 않는다.
- 따로 예약 작업을 만들지 않는다. 다음 hook 호출이 남은 것을 다시 보낸다.

### 5.5 설치 (`install.ps1`)

설정 화면에 나오는 한 줄(토큰은 들어 있지 않음):

```powershell
irm https://ai.biny.cloud/agent/install.ps1 | iex
```

순서:
1. `node -v`가 18 이상인지, `git`이 있는지 확인. 없으면 안내하고 끝낸다.
2. 서버 주소(기본 `https://ai.biny.cloud`)를 확인하고, 기기 토큰을 **숨김 입력**(`Read-Host -AsSecureString`)으로 받는다. 토큰은 명령 줄이나 PowerShell 기록에 남지 않는다.
3. `GET /api/agent/ping`으로 토큰을 확인한다. 실패하면 끝낸다.
4. `aidash-report.cjs`를 내려받고, 설치 스크립트에 적힌 sha256과 비교한다. 다르면 끝낸다.
5. 설치 폴더를 만들고 현재 사용자만 읽게 권한을 정한다. `config.json`을 쓴다.
6. "프롬프트 첫 줄을 제목으로 보낼까요? (기본: 아니오)"를 묻는다.
7. `node aidash-report.cjs --install-hooks --dry-run`으로 도구별로 추가될 항목을 보여 주고, 사용자가 `y`를 입력하면 `--install-hooks`로 적용한다. 적용 전에 원본을 백업한다.
8. 끝에 안내: Codex는 처음 한 번 `/hooks`에서 신뢰 승인 필요, 각 도구를 다시 시작해야 hook이 적용됨, 확인 방법(설정 화면의 최근 이벤트).

다시 실행하면 같은 항목을 중복으로 넣지 않는다(표식으로 판단, 명령만 새 경로로 갱신).

### 5.6 제거 (`uninstall.ps1`)

```powershell
irm https://ai.biny.cloud/agent/uninstall.ps1 | iex
```

- `node aidash-report.cjs --uninstall-hooks`: 각 설정 파일에서 표식이 있는 항목만 지운다. 이벤트 배열이 비면 그 키를 지우고, `hooks`가 비면 `hooks`를 지운다. 설치 전에 파일이 없었고 지운 뒤 빈 객체면 파일을 지운다.
- 설치 폴더의 `config.json`(토큰), `queue\`, `aidash-report.cjs`를 지운다. `backup\`과 `agent.log`는 남기고 위치를 알려 준다.
- 서버의 기기 토큰 폐기는 설정 화면에서 사용자가 한다(안내 문구 출력).

### 5.7 서버 변경

- `GET /api/agent/ping`: 기기 토큰으로 인증, `{ device: 이름 }`. 분당 제한은 이벤트와 같은 기기별 한도를 쓴다. 로그인 쿠키·CSRF는 필요 없다.
- `/agent/install.ps1`, `/agent/uninstall.ps1`, `/agent/aidash-report.cjs`를 정적 파일로 제공한다(`web/public/agent/`). 비밀값 없음. 캐시는 매번 확인(`max-age=0`).
- 설치 스크립트 안의 sha256이 `aidash-report.cjs`와 맞는지 테스트로 확인한다(어긋나면 CI가 실패).
- `GET /api/devices/:id/events?limit=5`: 그 기기에서 온 최근 이벤트(도구, 원래 이벤트 이름, 종류, 시각). 로그인 필요.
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
| 로컬 경로·프롬프트 유출 | 서버로는 `EventSchema` 필드만, 작업 폴더는 PC 안에서만 사용, 제목은 이중 동의 |
| git 원격 주소의 인증 정보 | PC에서 지우고 서버에서도 지움(기존 정규화) |
| 토큰 폐기 후 계속 전송 | 401이면 전송 중단, 기록 |
| AI 도구 멈춤 | 전송 분리, 항상 즉시 `{}` 반환, stdin 1초 제한 |

## 7. 테스트 (이 환경에서)

- 보고 프로그램: 도구별 stdin 샘플로 대기열 줄이 맞게 만들어지는지, Antigravity `invocationNum`, 세션 ID 없는 입력, 깨진 JSON, 제목 끄고 켜기.
- 전송: 가짜 서버로 202·400·401·429·네트워크 오류마다 대기열이 맞게 남는지, 같은 ID 재전송, 500건 한도, 잠금.
- 설정 병합·제거: 빈 파일, 기존 hook이 있는 파일, 다시 설치, 제거 후 원본과 같음(키 순서 무관), 설치 전 파일이 없던 경우.
- 서버: ping 인증·폐기 토큰·분당 제한, 기기별 최근 이벤트, sha256 일치, 정적 파일 제공.
- 화면: 기기 등록 후 설치·제거 한 줄과 토큰 표시, 최근 이벤트 펼치기.

## 8. 현장 확인 (사용자, 각 PC)

1. 설정에서 기기 등록 → 설치 한 줄 실행 → 미리보기 결과 확인 → 적용.
2. Codex에서 `/hooks` 신뢰 승인. 세 도구 재시작.
3. 세 도구에서 각각 짧은 작업 하나 → 설정의 최근 이벤트와 AI 오피스에 뜨는지 확인.
4. 작업 중 hook 때문에 느려지는지 체감 확인(특히 Antigravity).
5. `codex resume --help` 결과 전달(재개 명령 확정용).
6. 제거 한 줄 실행 → 각 설정 파일이 백업과 같은지 확인.

## 9. 빌더에게 맡기는 것

- 파일 안의 함수 나누기, 테스트 파일 구성.
- 설정 화면의 세부 배치(기존 설정 화면 스타일을 따름).
- `agent.log` 문구.

## 10. 열려 있는 위험

- Codex·Antigravity의 hook 설정 형식은 버전에 따라 다를 수 있다. 미리보기(dry-run) 단계에서 사용자가 보고 승인한 뒤에만 쓴다.
- Antigravity Windows 1.107.0의 hook 미실행 버그(`docs/integrations.md`). 최신 버전이 필요하다.
- 회사 PC에 프록시나 보안 프로그램이 있으면 전송이나 설치가 막힐 수 있다. 막히면 그 PC는 수동 등록으로 두고 따로 다룬다.
