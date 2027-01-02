# PC 검수 실행기 구현 계획서 검수 요청 (2차)

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`, 이 요청문이 들어간 커밋 기준입니다.

- 검수 대상: `docs/superpowers/plans/2027-01-02-pc-review-runner.md`
- 1차 지적을 반영했습니다. 반영 내역은 계획서 끝의 "1차 검수 반영" 표에 있습니다.
- 근거 설계서: `docs/superpowers/specs/2027-01-01-pc-review-runner-design.md`

공개 저장소입니다. 결과에 서버 주소, IP, 실명, 비밀값, PC 사용자 폴더 경로를 적지 말아 주세요.

## 1차에서 크게 바뀐 것

- **작업 수:** 흐름 작업을 Task 5–9 다섯 개로 나눠 모두 10개가 됐습니다. 다섯 작업의 공통 정의(`Deps`, 시험 도우미, 게시 결과별 종료 코드 표)는 "Task 5–9 공통"에 있습니다.
- **git 인터페이스 (Task 3):**
  - 모든 함수가 `GitContext`를 받고, local 모드와 remote 모드로 나눠 실행합니다.
  - `publish`는 `reason`과 `attemptedPush`를 돌려줍니다.
  - `checkPublished`는 `run.json`의 `runId`와 해시로 판정합니다.
  - `-Check`용 `checkPushable`을 더했습니다.
- **AI 실행 (Task 4):**
  - Codex 도움말을 둘로 나눠 받습니다.
  - 로그인 확인 결과에 종료 코드를 포함합니다.
  - 인증 확인은 사본을 만든 뒤 실제 작업 폴더와 자식 환경으로 합니다.
  - 가짜 CLI 모드를 늘렸습니다.
- **중단:** `AbortSignal`을 git과 AI에 함께 넘깁니다(Task 3, 4, 9).

## 특히 봐 주세요

1. **1차 지적 반영:** 계획서 끝 표의 각 줄이 해당 작업 본문과 시험에 실제로 들어갔는지 봐 주세요.
2. **Task 5–9 사이 인터페이스:**
   - `RunState`, `Prepared`, `PublishResult`, `decideExit`가 작업 사이에서 같은 이름과 형태로 쓰이는지 봐 주세요.
   - 앞 작업에서 만든 시험이 뒤 작업의 변경으로 깨질 곳이 있는지 봐 주세요. 예: Task 5의 `stopAfter`, Task 6의 `removeDir`.
3. **제가 정한 것:**
   - 무결성·작성자 검증 실패는 종료 코드 5로 끝내고 `pending`에 보관하지 않습니다(Task 5–9 공통 표).
   - 래퍼가 먼저 끝나면 자식이 남는 한계를 시험으로 고정합니다(Task 4 `parent-exit`).
   - 권한 거부 시험은 서버 쪽 `pre-receive` 훅으로 만듭니다(Task 3).
4. **Windows CI에서 깨질 곳:** 아래 시험이 windows-latest에서 그대로 동작할지 봐 주세요.
   - `pre-receive` 훅 시험
   - `update-index --cacheinfo 120000` 시험
   - `barrier`, `parent-exit`, 정션 시험
5. **새로 생긴 문제:** 이번 변경으로 새로 생긴 모순이나 빠진 것이 있는지 봐 주세요.

큰 문제가 없으면 판정을 "그대로 구현"으로 해 주세요. 작은 것은 구현 중에 반영하겠습니다.

## 답변 형식

```
[검수자 이름] PC 검수 실행기 구현 계획서 검수 (2차)
- 판정: 그대로 구현 / 고친 뒤 구현 / 다시 계획
- 지적(번호 Q-01부터, 심각도 높음·중간·낮음, 위치(작업·단계), 무엇이 문제인지, 어떻게 고칠지)
- 확인만 한 것(문제없음): ...
```
