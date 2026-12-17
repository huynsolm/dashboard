# 2단계 "Windows 자동 수집" 설계·계획 검수 요청 (Codex · Antigravity)

1.5단계(AI 오피스)는 검수 6차를 마치고 서버에 배포했습니다. 이번에는 **2단계를 구현하기 전에** 설계서와 실행 계획서를 봐 주세요. 아직 코드는 없습니다.

## 대상

- 저장소: https://github.com/huynsolm/dashboard (공개)
- 브랜치: `claude/bold-mccarthy-pqbsjw`, 범위 `git log 6c971ce..c261391` (문서 커밋 2개)
- 읽을 문서
  1. 설계서: `docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md`
  2. 실행 계획서(작업 8개): `docs/superpowers/plans/2026-12-17-stage2-windows-collector.md`
  3. 참고: 상위 설계 `docs/superpowers/specs/2026-12-16-ai-dashboard-design.md` 10~11절, 도구 조사 `docs/integrations.md`, 기존 이벤트 수신 코드 `server/src/events/`(`schema.ts`, `mapping.ts`, `routes.ts`)

## 한 줄 요약

집·회사 Windows PC(둘 다 Node.js 있음)에서 Claude Code·Codex·Antigravity의 hook이 의존성 없는 Node 단일 파일 `aidash-report.cjs`를 부릅니다.

- hook으로 불리면 이벤트를 PC의 대기열 폴더에 파일 하나로 쓰고, 전송 프로세스를 분리 실행한 뒤 바로 `{}`를 돌려주고 끝납니다.
- 전송 프로세스는 기존 `POST /api/events`(기기 토큰)로 보내고, 실패하면 같은 ID로 다음에 다시 보냅니다.
- 설치는 설정 화면의 한 줄 `irm https://ai.biny.cloud/agent/install.ps1 | iex`로 합니다. 토큰은 설치 중 숨김 입력으로 받고, 각 도구 설정에 추가될 항목을 미리 보여 준 뒤 `y`를 받아야 씁니다.
- 서버에는 토큰 확인 `GET /api/agent/ping`, 기기별 최근 이벤트 `GET /api/devices/:id/events`, 정적 파일 `/agent/*`, 설정 화면 안내만 더합니다. DB 마이그레이션은 없습니다.

## 꼭 봐 주셨으면 하는 것

1. **도구별 hook 설정 형식:** 설계서 5.2절의 설정 파일 위치와 이벤트 이름이 현재 버전과 맞는지.
   - Claude Code `%USERPROFILE%\.claude\settings.json`: `SessionStart`, `UserPromptSubmit`, `Notification`(권한 요청 matcher), `Stop`, `StopFailure`, `SessionEnd`
   - Codex `%USERPROFILE%\.codex\hooks.json`(`CODEX_HOME` 우선): `SessionStart`, `UserPromptSubmit`, `PermissionRequest`, `Stop`, `SessionEnd`. 처음 한 번 `/hooks`에서 신뢰 승인이 필요하다고 봤습니다.
   - Antigravity `%USERPROFILE%\.gemini\config\hooks.json`: `PreInvocation`(`invocationNum === 0`만), `Stop`(`terminationReason`)
   - 틀린 곳이 있으면 공식 문서 주소와 함께 알려 주세요. 계획서 Task 1에서도 다시 확인합니다.
2. **AI 도구가 멈추지 않는지:** Windows에서 `child_process.spawn(..., { detached: true, stdio: 'ignore', windowsHide: true }).unref()`로 분리한 자식이 hook을 붙잡지 않는지. stdin 1초·64KB 제한이 충분한지. 특히 Antigravity는 hook이 끝날 때까지 기다립니다.
3. **설치 방식의 보안:** `irm | iex`, 설치 스크립트 안에 적은 `aidash-report.cjs`의 sha256(같은 서버에서 받으므로 변조 방지보다는 깨진 다운로드 방지 정도), 토큰 숨김 입력(`Read-Host -AsSecureString`), `config.json`에 토큰 평문 저장 + `icacls`로 현재 사용자 전용. 더 나은 방법이 있거나 빠진 위험이 있는지.
4. **설정 병합·제거:** 기존 사용자 hook을 덮어쓰거나 지우지 않는지. 표식 `--biny-ai`로 우리 항목만 찾는 방식, BOM 처리, 깨진 JSON이면 그 도구를 건너뛰는 것, 설치 전에 파일이 없었으면 제거 시 파일을 지우는 것.
5. **이벤트 유실·중복:** 대기열을 이벤트마다 파일 하나로 두는 것, 잠금 파일 60초, 시작할 때 읽은 파일만 처리, 500개 한도, 응답 코드별 처리(200·202 지움 / 400 지우고 기록 / 401 멈춤 / 429·5xx·네트워크 멈추고 남김). 서버는 `eventId` 중복을 이미 무시합니다.
6. **개인정보:** 작업 폴더(`cwd`)는 PC에서 git 정보를 읽는 데만 쓰고 보내지 않는 것, git 원격 주소의 `user:pass@` 제거, 제목은 PC 설정과 서버 설정이 둘 다 켜졌을 때만. 그 밖에 서버로 새는 값이 있는지.
7. **설계 변경 하나:** 상위 설계는 hook 명령에 `node.exe` 절대 경로를 쓰기로 했지만, 도구마다 hook을 실행하는 셸(Git Bash, cmd, PowerShell)이 달라 `node`를 PATH에서 부르기로 바꿨습니다. 이게 맞는지, 다른 문제(회사 PC의 nvm, PATH 차이)가 있는지.
8. **서버 쪽:** `/api/agent/ping`이 기기 토큰만 받고 로그인 쿠키·CSRF를 쓰지 않는 것, 이벤트와 같은 기기별 분당 120건 한도를 함께 쓰는 것, `/api/devices/:id/events`가 로그인 필요인 것.
9. **계획서:** 작업 순서와 나눔, 각 작업의 테스트가 설계서를 덮는지, 계획서의 Review Focus 5개 말고 실제로 터질 만한 입력이 더 있는지.
10. **범위:** 빠졌거나 과한 것. 비목표(Hermes·OpenClaw·GitHub는 3단계, Gemini CLI, 회사 프록시, macOS·Linux)에 동의하는지.

## 제가 정한 것

| 결정 | 이유 | 틀렸을 때 비용 |
|---|---|---|
| Node 보고 프로그램 + 얇은 PowerShell 설치 | 실행이 빠르고(약 0.05초) 병합 로직을 리눅스에서 테스트 가능 | Node가 PATH에 없으면 hook이 조용히 실패 |
| 토큰은 설치 한 줄에 넣지 않고 숨김 입력 | PowerShell 기록·화면에 남지 않게 | 설치 때 토큰을 한 번 붙여 넣어야 함 |
| 설정 적용 전 미리보기 + `y` | Codex·Antigravity 형식이 버전마다 다를 수 있음 | 설치 단계가 하나 늘어남 |
| 대기열은 이벤트마다 파일 하나 | 동시에 불린 hook의 이벤트가 사라지지 않게 | 파일 개수가 많아짐(500개 한도) |
| 예약 작업·상주 프로그램 없음 | 다음 hook 호출이 남은 것을 보냄 | 마지막 이벤트가 다음 작업 때까지 늦게 도착할 수 있음 |
| 제목 전송 기본 "아니오" | 프롬프트 내용이 서버로 가지 않게 | 오피스에 제목 대신 폴더·브랜치 이름만 보임 |
| 제거해도 `backup\`·`agent.log`는 남김 | 원본 설정을 사용자가 직접 되돌릴 수 있게 | PC에 작은 파일이 남음 |
| Codex 재개 명령은 현장 확인 뒤 추가 | `codex resume` 형식을 이 환경에서 확인할 수 없음 | 그 전까지 Codex는 재개 복사 버튼이 없음 |

## 이 환경의 한계

개발 환경이 리눅스 컨테이너라 Windows, PowerShell, 실제 AI 도구를 실행할 수 없습니다. 병합·대기열·전송 로직은 Node로 리눅스에서 테스트하고, Windows 동작은 사용자가 집·회사 PC에서 확인합니다(설계서 8절, 계획서 Task 8의 `docs/stage2-field-check.md`). PowerShell 문법은 `pwsh`가 있으면 검사합니다.

## 답변 형식

```
판정: 구현 진행 / 고친 뒤 진행 / 다시 설계
지적:
- [번호] 심각도(높음/중간/낮음) — 문서:절 또는 줄 — 무엇이 문제인지 — 어떻게 바꾸면 좋은지
```

번호는 `S2-01`부터 써 주세요. 공식 문서를 근거로 든 지적은 주소를 함께 적어 주세요.
