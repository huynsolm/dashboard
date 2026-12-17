# 2단계 설계·계획 검수 대응 (1·2차)

두 검수 모두 "고친 뒤 진행"이었습니다. 지적마다 저장소 코드와 공식 자료로 확인한 뒤 설계서와 계획서를 고쳤습니다. 아직 코드는 없습니다.

- 고친 문서: `docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md`, `docs/superpowers/plans/2026-12-17-stage2-windows-collector.md`
- 번호: Codex 지적은 `C-S2-xx`, Antigravity 지적은 `A-S2-xx`로 구분합니다(두 검수가 같은 번호를 썼기 때문).

## 확인한 근거

| 주장 | 확인 결과 | 근거 |
|---|---|---|
| `PUBLIC_PATHS`에 ping이 없음 | 맞음 | `server/src/auth/routes.ts:10` |
| `agent_events`에 사용자 동작 이벤트가 섞임 | 맞음(`user.*`, 세션 ID 있음) | `server/src/tasks/repo.ts:107-125` |
| 세션은 `(tool, external_id)`로만 찾음 | 맞음 | `server/src/events/ingest.ts:48`, `001_init.sql` |
| Codex `SessionEnd` 기본 1초·최대 3초 | 맞음 | `openai/codex` `codex-rs/hooks/src/events/session_end.rs:20-23` |
| Codex `Stop` 입력에 `last_assistant_message` | 맞음 | 같은 폴더 `stop.rs:36` |
| Codex `Interrupt` | 공개 소스에 있음. 사용자 버전 지원 여부는 모름 | 같은 폴더 `interrupt.rs` |
| Claude Code `Notification` matcher `permission_prompt`, `Interrupt`, `timeout`(초), `SessionEnd` 1.5초 예산 | 맞음 | https://code.claude.com/docs/en/hooks |
| Claude Code가 Windows에서 Git Bash(없으면 PowerShell)로 실행 | 맞음 | 같은 문서 |
| `CLAUDE_CONFIG_DIR`가 설정 폴더를 바꿈 | 맞음 | https://code.claude.com/docs/en/settings |
| Antigravity: matcher 없는 이벤트는 핸들러 배열 직접, `SessionStart` 있음 | 검색 결과로 확인 | https://antigravity.google/docs/hooks/ (검색 요약) |
| Antigravity 최상위가 이름 붙은 묶음 | Antigravity 검수자가 문서를 읽고 확인. 이 환경에서는 문서가 열리지 않아 직접 확인 못 함 | 현장 확인 1단계로 남김 |

Codex 문서(developers.openai.com)와 Antigravity 문서는 이 개발 환경의 네트워크에서 열리지 않았습니다.

## 지적별 대응

| 번호 | 대응 | 바뀐 곳 |
|---|---|---|
| C-S2-01 제목이 서버에 도착 | **반영(더 강하게).** 2단계에서는 PC가 제목을 아예 보내지 않습니다. 허용 목록보다 단순하고, 대기열에 남은 제목 문제도 함께 없어집니다. 제목은 화면에서 직접 고칩니다 | 설계 2절 비목표, 5.3 / 계획 Global, Task 2 |
| C-S2-02, A-S2-02 전송 중 들어온 `Stop` 방치 | **반영.** 바퀴마다 대기열을 다시 읽고, 잠금을 푼 뒤에도 한 번 더 확인합니다. 오류로 멈추면 다시 돌지 않고, 최대 10바퀴 | 설계 5.4 / 계획 Task 3, Review Focus 1 |
| C-S2-03, A-S2-02 잠금 | **반영.** `wx` 생성, PID·소유자 ID·갱신 시각, 파일마다 갱신, 60초 갱신 없음 + PID 죽음일 때만 회수, 내 잠금만 해제 | 설계 5.4 / 계획 Task 3 |
| C-S2-04, A-S2-05 git 원격 주소 | **반영.** PC에서 서버와 같은 정규화(`호스트/소유자/저장소`)를 거친 값만 보냅니다. 로컬·UNC·`file://`·해석 불가는 생략. 서버 함수와 결과가 같은지 테스트로 비교. detached HEAD(`HEAD`)는 생략 | 설계 5.4, 6 / 계획 Task 3, Review Focus 5 |
| C-S2-05 두 기기의 같은 세션 ID | **반영.** 마이그레이션 `005_event_device.sql`로 `agent_events.device_id`를 더합니다(열 추가만). 세션의 기기는 가장 최근에 보낸 기기로 갱신. "DB 마이그레이션 없음" 제약은 제가 정한 것이라 바꿨습니다 | 설계 3, 5.7 / 계획 Task 5 |
| C-S2-06 설치 스크립트 신뢰 | **일부 반영.** HTTPS만 허용(localhost 예외), 리다이렉트 거부, 관리자 권한 불필요, "확인 후 설치" 방법(파일로 받아 해시를 GitHub의 `docs/agent-checksums.md`와 비교) 추가, 테스트가 그 해시를 확인. **코드 서명은 하지 않습니다**: 개인용 도구에 인증서 비용·관리가 맞지 않고, GitHub 해시가 서버와 다른 확인 경로가 됩니다 | 설계 5.5, 6 / 계획 Task 6·7 |
| C-S2-07, A-S2-06 ACL·토큰 파일 | **반영.** SID로 `icacls`, 외부 명령마다 `$LASTEXITCODE`, `Get-Acl`로 확인한 뒤에만 `config.json` 작성, BOM 없는 UTF-8. **DPAPI는 미룸**: Node 표준 모듈로 풀 수 없어 추가 부품이 필요하고, 같은 PC 다른 사용자는 폴더 권한으로 막습니다 | 설계 5.5 / 계획 Task 6 |
| C-S2-08, A-S2-04 stdin·시간 제한 | **반영.** stdin 1MiB, 최대 500ms, EOF면 타이머 즉시 해제, 넘치면 원문 없이 크기만 기록, `spawn` `error` 처리. hook마다 `timeout` 5초, Codex `SessionEnd` 3초 | 설계 5.2, 5.3 / 계획 Task 1·2 |
| C-S2-09, A-S2-06 `node`를 PATH에서 | **유지 + 보완.** Claude Code 공식 문서상 hook은 Git Bash 또는 PowerShell, Antigravity는 cmd로 돌아 `node "경로"` 형태가 셋 모두에서 동작합니다(따옴표 친 실행 파일 경로는 PowerShell에서 `&`가 필요). 설치 때 `cmd /c node -v`도 확인하고, 재시작·재부팅 뒤 동작을 현장 확인에 넣었습니다 | 설계 5.2, 8 / 계획 Task 6, 8 |
| C-S2-10 제거 소유권 | **반영.** 명령 전체가 우리 형식과 정확히 같을 때만 지우고, 고친 항목은 안내만. 처음 설치 기록 유지, 기록된 절대 경로로 제거, 원래 있던 `hooks: {}` 보존, 구조 틀린 JSON 건너뜀, 미리보기 뒤 파일이 바뀌면 적용 거부, 임시 파일 → 이름 바꾸기 | 설계 5.1, 5.2, 5.5, 5.6 / 계획 Task 4 |
| C-S2-11, A-S2-03 `PUBLIC_PATHS` | **반영.** `/api/agent/ping` 하나만 추가, 쿠키만 있는 요청 401, `/api/agent/other` 401 테스트. ping은 마지막 수신 시각을 바꾸지 않음 | 설계 5.7 / 계획 Task 5 |
| C-S2-12, A-S2-07 최근 이벤트 목록 | **반영.** `agent_events.device_id`로 고르므로 사용자 동작 이벤트(기기 없음)는 빠집니다. `received_at desc, id desc`, `receivedAt`·`toolName` 반환, 화면은 `EVENT_KIND_LABEL` | 설계 5.7 / 계획 Task 5·7 |
| C-S2-13 재설치 뒤 다른 기기로 전송 | **반영.** ping이 기기 ID를 주고, 대기열 파일마다 보낼 곳(`server`, `deviceId`)을 적습니다. 다르면 `queue-orphaned\`로 옮기고 보내지 않습니다 | 설계 5.1, 5.4, 5.5 / 계획 Task 2·3·6 |
| C-S2-14 순서와 git 기준 시점 | **반영(시점은 일부).** 파일 이름에 단조 시계(ns)를 넣어 같은 밀리초도 발생 순. git은 hook 안에서 읽으면 도구가 멈출 수 있어, hook 직후 도는 전송 프로세스가 **보내기 전에 대기열 전체의 git을 먼저 채우고** 다시 바꾸지 않습니다. 오프라인이어도 git은 로컬이라 바로 채워집니다 | 설계 5.1, 5.4 / 계획 Task 2·3 |
| C-S2-15 현장 확인 결과의 민감 정보 | **반영.** `--verify-uninstall`이 도구별 같음/다름과 남은 항목 수만 출력합니다. 설정 내용은 보내지 않는다고 안내서에 명시 | 설계 5.6, 8 / 계획 Task 4·8 |
| A-S2-01 Antigravity 구조·폴더·필드 | **반영.** 최상위 `biny-ai` 묶음 + 핸들러 배열, `~/.gemini/antigravity*` 폴더로 설치 판정 후 `config` 폴더 생성, `SessionStart` 추가, 하위 에이전트(`rootConversationId`가 다름) 무시. 제목을 보내지 않으므로 `lastUserInput`은 읽지 않습니다 | 설계 5.2, 5.3 / 계획 Task 1·2·4 |
| Codex 질문: Antigravity 두 번째 프롬프트 | **반영.** `invocationNum`에 기대지 않고 대화별 표시 파일로 "`Stop` 전까지 한 번"만 보냅니다. 번호가 턴마다 0부터든 대화 전체 번호든 두 번째 프롬프트도 잡히고, 필드 이름이 다른 버전(`executionNum` 보고)에도 영향이 없습니다 | 설계 5.3 / 계획 Task 2 |
| A-S2-08 `config.toml [hooks]`, `Interrupt` | **반영.** `config.toml`에 `[hooks]`가 있으면 미리보기에서 알림. Claude Code `Interrupt`는 공식 문서에 있어 `canceled`로 추가. Codex `Interrupt`는 사용자 버전 확인 뒤 추가 | 설계 5.2 / 계획 Task 1, 후속 |
| Codex 6절: "이벤트를 잃지 않는다" 표현 | **반영.** 500건 보관, 넘치면 오래된 것부터 버리고 건수·시각 기록으로 고침. 수동 전송 `--flush`, 상태 `--status` 추가 | 설계 2, 5.4 / 계획 Task 3 |
| Codex 5절: Windows CI | **반영.** `.github/workflows/agent-windows.yml`(`windows-latest`)에서 보고 프로그램 테스트와 Windows PowerShell 5.1 구문 검사 | 설계 7 / 계획 Task 6 |
| Codex: 지원하지 않는 이벤트를 넣지 않기 | **일부 반영.** Codex `Interrupt`는 넣지 않습니다. Codex `SessionEnd`는 공개 소스에 있어 넣되, 미리보기에서 보여 주고 현장 확인에서 Codex가 시작할 때 오류를 내면 뺍니다 | 설계 5.2, 8 |
| Codex: `PermissionRequest`가 승인 흐름을 바꾸는지 | **현장 확인에 추가.** 우리는 `{}`만 출력해 결정을 내리지 않습니다 | 설계 5.2, 8 |

## 반대하거나 미룬 것

- **코드 서명(C-S2-06):** 하지 않음. 이유는 위 표.
- **DPAPI(C-S2-07):** 미룸. 이유는 위 표.
- **제목 허용 목록(C-S2-01):** 만들지 않고 제목 전송 자체를 뺌.
- **hook 안에서 git 읽기(C-S2-14):** 하지 않음. 도구가 멈추는 것이 실패 조건 1이라, 직후 전송 프로세스에서 먼저 채웁니다.

## 재검수 요청

바뀐 설계서·계획서만 짧게 봐 주세요. 범위: `git log 190019a..HEAD`.

```
판정: 구현 진행 / 고친 뒤 진행 / 다시 설계
지적:
- [번호] 심각도(높음/중간/낮음) — 문서:절 — 무엇이 문제인지 — 어떻게 바꾸면 좋은지
```

번호는 `R2-01`부터 써 주세요. 특히 봐 주셨으면 하는 것:
1. 위 "반대하거나 미룬 것" 네 가지가 받아들일 만한지.
2. 전송 프로세스의 재확인·잠금 규칙(설계 5.4)에 아직 구멍이 있는지.
3. 마이그레이션 `005_event_device.sql`과 세션 기기 갱신 규칙이 기존 데이터·오피스 표시와 충돌하지 않는지.
4. Antigravity 설정 구조(설계 5.2)가 지금 공식 문서와 맞는지.

---

# 2차 검수 대응

판정은 Codex "고친 뒤 진행"(설계 재검수는 더 필요 없음), Antigravity "구현 진행"(낮음 4건)이었습니다. 번호는 Codex `C-R2-xx`, Antigravity `A-R2-xx`로 구분합니다. 이번으로 문서 검수를 마치고, 다음 검수는 구현 코드와 Windows CI 결과로 합니다.

| 번호 | 대응 | 바뀐 곳 |
|---|---|---|
| C-R2-01, A-R2-02 `db.test.ts`의 마이그레이션 개수 4 | **반영.** 기대값을 폴더의 `.sql` 파일 수로 바꾸고, 004 DB에 005 적용·기존 이벤트 `null`·외래 키·재적용·옛 JSON 백업 복원 테스트를 추가 | 계획 Task 5 |
| C-R2-02, A-R2-01 ①② 잠금 파일 비정상 상태·동시 회수 | **반영.** 내용을 다 쓴 임시 파일을 `linkSync`로 걸어 빈 잠금이 보이지 않게 함. 갱신은 `utimesSync`(수정 시각만). 판단은 수정 시각 60초 기준이라 0바이트·깨진 잠금도 새것이면 건드리지 않음. 회수는 `renameSync`(한 프로세스만 성공) → 다시 확인 → 아니면 되돌림. 보내기 전마다 소유자 확인, 잃으면 멈춤 | 설계 5.4 / 계획 Task 3 |
| C-R2-03 10바퀴 뒤 남은 이벤트 | **반영.** 오류 없이 끝났는데 파일이 남으면 새 전송 프로세스를 하나 실행. 오류로 멈춘 경우는 바로 다시 실행하지 않음 | 설계 5.4 / 계획 Task 3 |
| C-R2-04 지난 업무의 기기 표시가 바뀜 | **반영.** 업무 목록의 기기는 그 업무에 붙은 이벤트 중 기기가 있는 마지막 이벤트의 기기, 없으면 세션의 기기. 오피스 자리는 세션의 최신 기기. 여러 기기에서 한 업무는 마지막 기기만 보임 | 설계 5.7 / 계획 Task 5 |
| C-R2-05, A-R2-03 Antigravity 표시 파일이 남음 | **반영.** `SessionStart`가 표시를 지움, `invocationNum === 0`이면 표시가 있어도 보냄, 3시간 지난 표시는 무시, 표시는 대기열 쓰기 성공 뒤에 만듦. 도구 입력에 턴 식별자는 없음 | 설계 5.1, 5.3 / 계획 Task 2 |
| C-R2-06 단조 시계의 한계 | **반영(표현 완화).** "대기열에 들어온 순서"까지만 보장한다고 고침. 세 도구 hook 입력에는 발생 시각·순번이 없음. 서버는 같은 시각이면 받은 순서대로 처리(기존 동작), 테스트 추가 | 설계 5.1 / 계획 Task 2·5 |
| C-R2-07, A-R2-01 ③ git 선처리 지연 | **반영.** 대기열 전체 대신 20개씩 채우고 바로 보냄. 같은 폴더는 한 번만 git 호출. git이 실패하거나 시간을 넘긴 폴더는 `remote`·`branch` 없이 보내고 다시 시도하지 않음. 500개 한도는 git 전에 먼저 적용 | 설계 5.4 / 계획 Task 3 |
| C-R2-08 바로 실행 한 줄은 해시 확인을 건너뜀 | **반영.** 확인 후 설치를 "회사 PC 권장"으로 표시, 제거에도 확인 명령, 보안 표 표현을 실제 범위로 고침, `.gitattributes`로 줄바꿈 고정, 이미지 스모크 검사가 서버가 실제로 내주는 파일의 해시까지 확인. **버전별 해시 링크는 하지 않음**: 서버에 버전 표시가 없고, 배포는 늘 `main`이라 `main`의 문서를 링크하고 다르면 나중에 다시 하라고 안내 | 설계 5.5, 6 / 계획 Task 6·7 |
| C-R2-09 Antigravity 구조 미확인 | **반영(다른 방식).** Antigravity 검수자가 2차에서 공식 문서와 다시 대조해 일치를 확인했으므로 기대값은 유지. 대신 설치 때 도구마다 적용 여부를 물어 Antigravity만 뺄 수 있게 함(`--only`). Task 1에서 근거를 `docs/integrations.md`에 적음 | 설계 5.5, 10 / 계획 Task 1·4·6 |
| A-R2-04 한글 Windows의 `Get-Acl` 이름 | **반영.** 권한 주체를 SID로 바꿔 현재 사용자, `S-1-5-18`, `S-1-5-32-544`와 비교 | 설계 5.5 / 계획 Task 6 |

반대한 항목은 없습니다. 버전별 해시 링크만 위처럼 다른 방법을 택했습니다.
