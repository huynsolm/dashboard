# PC 검수 실행기 구현 검수 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`입니다.

- 검수 범위: 커밋 `42c0f3a..ae66916` (10개 커밋, 계획서 Task 1–10)
  - `git diff --stat 42c0f3a..ae66916`로 바뀐 파일을 볼 수 있습니다.
- 근거 설계서: `docs/superpowers/specs/2027-01-01-pc-review-runner-design.md`
- 근거 계획서: `docs/superpowers/plans/2027-01-02-pc-review-runner.md`
- 사용법: `scripts/review/README.md`

공개 저장소입니다. 결과에 서버 주소, IP, 실명, 비밀값, PC 사용자 폴더 경로를 적지 말아 주세요.

## 무엇을 만들었나

PC에서 `review.ps1 <요청문>` 한 줄로 Codex CLI와 Gemini CLI에 검수를 맡기고, 결과를 `review-results` 브랜치에 올리는 실행기입니다.

| 파일 | 하는 일 |
|---|---|
| `scripts/review/lib.cjs` | 인자 해석, 판정 줄 추출과 판정, 폴더 이름, `run.json`·실행 기록, 설정 검사, 오래된 폴더 정리 판단 |
| `scripts/review/scan.cjs` | 공개 금지 값 검사(IP, 토큰 모양, 이메일, 금지 단어, 내부 주소, 공유 링크, 사용자 폴더 경로) |
| `scripts/review/git.cjs` | 검수용 사본 만들기, 결과 브랜치 확인, 게시(최대 4번 시도) |
| `scripts/review/agents.cjs` | CLI 찾기(.exe/.cmd), 보호 옵션 확인, 인증 방식 판정, 실행과 트리 종료 |
| `scripts/review/runner.cjs` | 일반 실행, `-Only`, `-Rerun`, `-Publish`, `-Check`, `-SelfTest`, Ctrl+C, 정리, 종료 코드 |
| `scripts/review/review.ps1` | PowerShell 입구(UTF-8 BOM, Node 22 확인, 인자·종료 코드 전달) |
| `.github/workflows/agent-windows.yml` | Windows에서 review 시험, 5.1 구문 검사, PowerShell 5.1·7 `-SelfTest` 추가 |

확인한 것:
- review 시험 254개, 서버 전체 683개, 웹 206개 통과. 빌드 성공. 기존 서버 시험 수(429)는 그대로입니다.
- Windows CI(windows-latest)에서 시험, 5.1 구문 검사, 두 PowerShell의 `-SelfTest`가 모두 통과했습니다.
- 실제 Codex·Gemini로는 아직 돌려 보지 않았습니다. 그건 현장 확인(`docs/review-runner-field-check.md`)에서 합니다.

## 특히 봐 주세요

1. **공개 금지 값이 새는 길:** 답, `run.json`, 폴더 이름, 커밋 메시지, 콘솔 출력, 미리보기 가운데 검사를 거치지 않고 결과 브랜치나 화면에 나가는 것이 있는지 봐 주세요(`runner.cjs`의 `scanPublish`, `confirmPrepared`, `scan.cjs`).
2. **AI가 쓰지 못하게 막는 장치:** Codex `--sandbox read-only`·`--ask-for-approval never`, Gemini `--approval-mode plan`, 검수용 사본에 원격이 없는 것, 자식 환경에서 API 키와 `GIT_*`를 지우는 것(`agents.cjs`의 `buildArgs`, `childEnv`; `git.cjs`의 `makeReviewCopy`). `shell: true`와 승인·샌드박스 우회 옵션은 어디에도 없어야 합니다.
3. **`-Publish` 재검증:** 보관 폴더(`review-pending`)를 손으로 바꾼 경우, 실행 ID·해시·작성자가 맞지 않는 경우, 원격에 이미 있는 경우에 잘못 게시하지 않는지 봐 주세요(`runner.cjs`의 `loadPending`, `publishMode`; `git.cjs`의 `checkPublished`, `publish`).
4. **Ctrl+C와 정리:** 중단했을 때 프로세스·임시 사본이 남지 않는지, 종료 코드 우선순위(6 > 130 > 2 > 3 > 4 > 5 > 1 > 0)와 게시 상태 안내가 맞는지(`installSignal`, `cleanupRun`, `decideExit`, `cleanOld`).
5. **Windows 동작:** 한글·공백이 든 사용자 이름, npm `.cmd` 래퍼 풀기, `taskkill /T /F`, PowerShell 5.1에서의 인코딩과 종료 코드 전달(`review.ps1`).
6. **제가 정한 것(계획서에 없거나 계획서와 다르게 한 것)** 가운데 틀린 것이 있는지 봐 주세요.
   - `-Publish`도 자기 임시 폴더와 실행 ID를 따로 씁니다. 실행 기록은 게시됐을 때만 바꿉니다.
   - `-Rerun`은 원래 실행 기록에 적힌 작업 브랜치를 씁니다.
   - 답 파일은 BOM 없는 UTF-8, LF로 저장합니다.
   - 확인을 기다리는 동안 실행 기록을 손으로 바꾸면, 실행 자체의 데이터로 다시 만든 뒤 다시 검사·확인합니다.
   - 오래된 폴더 정리는 실제 시계로 나이를 재고, `-Rerun`·`-Publish`가 가리키는 실행은 지우지 않습니다.
   - 성공한 AI가 하나도 없으면 실행 기록만 남기고 게시하지 않습니다.
   - `-Publish` 중 Ctrl+C는 결과가 0(게시됨)이 아니면 130, 임시 폴더를 지우지 못하면 6입니다.
7. **알고 있는 한계:**
   - 이미 게시된 실행에 `-Publish`를 한 번 더 하면 0이 아니라 5("보관 폴더가 없습니다")로 끝납니다.
   - 실행 중 예상하지 못한 오류(디스크 오류 등)가 나면 임시 폴더가 24시간 뒤 자동 정리 때까지 남습니다.
   - CLI 래퍼가 먼저 끝나고 자식이 스스로 떨어져 나가면 트리 종료로 못 잡습니다. Windows CI에서 실제로 남는 것을 확인했습니다. 실제 CLI가 그러는지는 현장 확인 6번에서 봅니다.

   이 셋을 병합 전에 고쳐야 한다고 보면 그렇게 적어 주세요.

## 답변 형식

```
[검수자 이름] PC 검수 실행기 구현 검수
- 판정: 병합 진행 / 고친 뒤 병합 / 다시 구현
- 지적(번호 R-01부터, 심각도 높음·중간·낮음, 파일:줄, 무엇이 문제인지, 재현 방법, 어떻게 고칠지)
- 확인만 한 것(문제없음): ...
```
