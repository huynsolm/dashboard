# PC 검수 실행기 구현 검수 요청 (2차)

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`입니다.

- 검수 범위: 커밋 `ae66916..69205bb` (1차 지적 반영, 커밋 3개)
  - `c52110d`는 1차 요청문만 더한 커밋입니다.
  - `3107584`: 지적 반영
  - `69205bb`: Windows CI에서 실패한 시험 하나 수정
  - `git diff --stat ae66916..69205bb`로 바뀐 파일을 볼 수 있습니다.
- 1차 요청문: `docs/review-request-pc-review-runner-impl.md`
- 근거 설계서: `docs/superpowers/specs/2027-01-01-pc-review-runner-design.md`

공개 저장소입니다. 결과에 서버 주소, IP, 실명, 비밀값, PC 사용자 폴더 경로를 적지 말아 주세요.

## 확인한 것

- review 시험 297개 통과(1차 때 254개). 서버 전체 726개, 웹 206개 통과. 빌드 성공. `-SelfTest` 통과.
- 기존 서버·웹 시험은 바꾸지 않았습니다. 바꾼 시험은 검수 실행기 자체 시험 4곳뿐입니다(아래 "제가 정한 것" 마지막 줄).
- Windows CI(`69205bb`)에서 시험, 5.1 구문 검사, PowerShell 5.1·7 `-SelfTest`가 모두 통과했습니다.
- 지적마다 먼저 실패하는 시험을 만들고, 고친 뒤 통과하는 것을 확인했습니다. 새 시험은 `server/test/review/final-fixes.test.ts`, `final-fixes-units.test.ts`에 있습니다.

## 1차 지적과 반영

세 검수(Codex, Antigravity, 별도 검수자)의 지적을 합쳐 한 번에 고쳤습니다. 번호는 각 검수의 번호입니다(C = Codex, A = Antigravity).

| 지적 | 고친 것 | 위치 |
|---|---|---|
| C R-01 확인 중 바뀐 답을 다시 판정하지 않음 | 바뀐 답도 판정 줄·허용값·사용자 폴더 검사를 다시 거칩니다. 맞지 않으면 종료 코드 5, 게시 안 함 | `runner.cjs` `confirmPrepared` |
| C R-02 공백 든 다른 사용자 폴더 | 이름을 다음 경로 구분자(또는 줄 끝)까지로 봅니다 | `scan.cjs` `GENERIC_USER_RE` |
| C R-03, A R-06 JSON 인증 헤더, Telegram, JWT | 따옴표 키의 `Authorization`, `/bot<토큰>`, JWT 첫 구간(`eyJ` 포함 10자)을 잡습니다 | `scan.cjs` |
| A R-01 슬래시 없는 공유 링크 | 주소 뒤에 `/`가 없어도 공유 링크로 막습니다 | `scan.cjs` `SHARE_LINK_RE` |
| (별도 검수) 긴 `a.a.a…` 줄에서 검사가 멈춤 | 공유 링크 정규식 앞 경계에 `.`을 넣어 선형으로 바꿨습니다 | `scan.cjs` |
| C R-04 Codex 활성 프로필의 공급자 | 최상위 `profile`이 가리키는 `[profiles.이름]`의 `model_provider`까지 봅니다. 해석할 수 없으면 `config_unparsable` | `agents.cjs` `codexAuth`, `parseTomlLite` |
| C R-05 설정 오류인데 `-Check`이 시험 요청을 보냄 | 설정이 틀리면 인증 확인과 시험 실행은 건너뜁니다 | `runner.cjs` `checkMode` |
| C R-06 메모장 실행 실패 | `spawn`/`error` 이벤트를 기다리고, 실패하면 취소(종료 코드 4, 보관)합니다. 입력을 받을 수 없으면 메모장을 열기 전에 끝냅니다 | `runner.cjs` `defaultConfirm` |
| C R-07, A R-04 예상하지 못한 오류 | 일반 실행과 `-Publish` 본문을 감싸 정리·보관·기록을 거친 뒤 5(게시 중이면 3, `unknown`)로 끝냅니다. 게시 성공 뒤 보관 폴더 삭제 실패는 안내만 합니다. `main`도 오류를 5로 바꿉니다. 오류 원문은 보여 주지 않습니다 | `runner.cjs` `runMode`, `publishMode`, `main`, `errCode` |
| C R-08, A R-03 확인 중 Ctrl+C | 확인 함수에 중단 신호를 넘기고, 중단되면 `readline`을 닫아 바로 끝냅니다. 중단 뒤 들어온 `y`는 승인으로 보지 않습니다. 종료 코드 130 | `runner.cjs` `defaultConfirm`, `confirmPrepared` |
| C R-09 `-Publish` 종료 코드 규칙 | 사용자가 중단했으면 게시 여부와 관계없이 130, 게시 상태는 따로 알립니다(일반 실행과 같은 규칙) | `runner.cjs` `publishMode` |
| C R-10 재게시 미리보기 폴더 | 미리보기 폴더에 재게시용 임시 ID를 씁니다 | `runner.cjs` `writePreview` |
| C R-11, A R-05 실행 기록 검증 | 커밋·해시 형식, 요청문 경로, `finishedAt`, AI 상태 값, 상태와 파일 목록의 관계, 기록 안의 실행 ID를 확인합니다 | `lib.cjs` `parseRunRecord`, `runner.cjs` `loadPending` |
| C R-12 재게시 실패 때 보관 폴더를 다시 씀 | `-Publish`에서는 보관 폴더를 건드리지 않습니다. 일반 실행의 보관은 옆 폴더에 다 쓴 뒤 바꿔 넣습니다 | `runner.cjs` `keepPending` |
| C R-13 원격 주소 표시 | GitHub가 아닌 원격은 `<원격 저장소>`로만 보여 줍니다 | `lib.cjs` `displayRemote` |
| C R-14 화면의 경로와 CLI 출력 | 화면 경로의 사용자 폴더를 `%USERPROFILE%`로 바꿉니다. CLI 버전은 버전 줄만 남깁니다. 자체 시험 오류는 코드만 보여 줍니다 | `runner.cjs` `showPath`, `agents.cjs` `probeCli` |
| C R-15 트리 종료 실패를 성공으로 봄 | `taskkill` 실패도 종료 미확인으로 기록합니다 | `agents.cjs` `runAgent` |
| C R-16 `-Check` Ctrl+C·정리 | 단계마다 중단을 확인하고 130으로 끝냅니다. 시험 실행 종료가 확인되지 않으면 사본을 남기고 6 | `runner.cjs` `checkMode` |
| A R-02 Codex 플랫폼 패키지 없음이 `help_failed`로 나옴 | 버전 확인을 도움말 확인보다 먼저 합니다. 가짜 CLI도 도움말에서 실패하게 맞췄습니다 | `runner.cjs` `preflight` |
| A R-06③ 목록의 빈 항목 | `forbiddenHosts` 등 나머지 목록의 빈 항목도 설정 오류로 봅니다 | `lib.cjs` `validateConfig` |
| A R-07 `runCli` 중단, 타이머, `.cmd` 경로 | `runCli`가 중단 신호를 받고, 종료 뒤 최대 10초만 기다립니다. 종료 대기 타이머를 지웁니다. `%~dp0` 뒤 `\` 없는 꼴도 읽습니다 | `agents.cjs` |
| (별도 검수) 사본의 reflog에 원본 경로 | 사본의 `.git/logs`를 지웁니다 | `git.cjs` `makeReviewCopy` |
| (별도 검수) Windows에서 Ctrl+C가 git에 바로 전달됨 | README 한계와 현장 확인 6-1, 6-2에 적었습니다 | `README.md`, `docs/review-runner-field-check.md` |

## 제가 정한 것

- 확인 중 바뀐 답은 거절하지 않고 다시 판정·검사·확인합니다. 모든 편집을 막으라는 제안(C R-01의 두 번째 안) 대신 계획의 "다시 검사" 흐름을 유지했습니다.
- 공백이 든 사용자 폴더 이름은 다음 `\`나 줄 끝까지 가립니다. 같은 줄의 뒤 문장까지 가려질 수 있지만, 덜 가리는 것보다 안전한 쪽입니다.
- 공유 링크 주소는 경로가 없어도 막습니다. 본문에 `docs.google.com`만 적어도 막히고, 필요하면 `allowedValues`로 정확한 값만 통과시킵니다.
- JWT 첫 구간은 `eyJ`를 포함해 10자로 셉니다.
- 설정 오류일 때 `-Check`은 git, Node, 원격, CLI 버전·도움말까지는 확인합니다.
- 화면 경로는 자기 홈 폴더를 `%USERPROFILE%`로, 다른 사용자 폴더는 `<사용자폴더>`로 바꿉니다.
- 검수 실행기 자체 시험 4곳을 새 규칙에 맞게 바꿨습니다.
  - JWT 경계값
  - GitHub 외 원격 표시
  - 실행 기록 고정값의 해시 형식
  - 자체 시험 폴더를 화면 경로에서 찾는 방식(Windows CI 실패 원인)

## 남겨 둔 것 (병합 뒤 처리 예정)

- 이미 게시된 실행에 `-Publish`를 한 번 더 하면 0이 아니라 5로 끝납니다. 1차에서 Codex는 병합 뒤 보완해도 된다고 봤습니다.
- Ctrl+C 뒤 네트워크가 멈추면 게시 여부 재확인이 최대 20분쯤 걸릴 수 있습니다.
- `-SelfTest`가 사용자 작업 폴더가 그대로인지 단언하지 않습니다. 자체 시험은 자기 저장소만 쓰므로 구조상 지켜집니다.
- 스스로 떨어져 나간 자식 프로세스는 트리 종료로 잡지 못합니다. 현장 확인 6번 결과를 보고 Job Object 도입을 정합니다.
- Gemini의 작업 폴더·시스템 `settings.json` 우선순위는 읽지 않습니다. 설계가 사용자 설정만 정하고 있습니다.

이 가운데 병합 전에 고쳐야 한다고 보는 것이 있으면 적어 주세요.

## 특히 봐 주세요

1. **반영 확인:** 위 표의 각 줄이 실제 코드와 시험에 들어갔는지, 1차에서 직접 재현한 입력이 이제 막히는지 봐 주세요.
2. **새로 생긴 문제:** 이번 변경으로 새로 생긴 문제가 있는지 봐 주세요. 특히 아래입니다.
   - 사용자 폴더 정규식과 공유 링크 정규식의 성능과 과잉 차단
   - `runMode`·`publishMode`의 `try/catch`가 종료 코드 우선순위와 기록을 바꾸지 않는지
   - `keepPending`의 바꿔 넣기가 Windows에서 안전한지(`rename` 중 잠금)
   - `parseTomlLite`가 놓치는 TOML 형태가 인증 판정을 잘못 통과시키는지
3. **제가 정한 것** 가운데 틀린 것이 있는지 봐 주세요.

## 답변 형식

```
[검수자 이름] PC 검수 실행기 구현 검수 (2차)
- 판정: 병합 진행 / 고친 뒤 병합 / 다시 구현
- 1차 지적 반영 확인(지적 번호별: 반영됨 / 부분 반영 / 반영 안 됨)
- 새 지적(번호 S-01부터, 심각도 높음·중간·낮음, 파일:줄, 무엇이 문제인지, 재현 방법, 어떻게 고칠지)
- 확인만 한 것(문제없음): ...
```
