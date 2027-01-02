# PC 검수 실행기 현장 확인 목록

설계서 7절(`docs/superpowers/specs/2027-01-01-pc-review-runner-design.md`)을 체크 목록으로 옮긴 것입니다.

> 결과를 공유할 때는 설정 파일 내용, 토큰, 사용자 이름이 든 경로를 빼 주세요.

- [ ] **1. 옵션 확인:** `codex exec --help`, `codex --help`, `gemini --help`에서 실행기가 쓰는 옵션 이름을 확인합니다.
  - Codex: `--ask-for-approval never`, `--sandbox read-only`, `--cd`, `--skip-git-repo-check`, `--ephemeral`, `--output-last-message`
  - Gemini: `--approval-mode plan`, `--output-format json`, `-p`
  - `--ignore-user-config`를 붙여도 로그인이 유지되는지 봅니다. 유지되면 설정의 `useIgnoreUserConfig`를 켭니다.
  - Gemini가 `-p`와 표준 입력을 함께 받을 때 JSON `response`에 검수 답이 나오는지 봅니다. plan 모드에서 계획서만 나오지 않아야 합니다.
  - `codex login status` 출력 문구와, Codex 플랫폼 패키지가 없을 때 `codex --version`이 내는 오류 문구를 기록합니다(판정 정규식을 맞추기 위해).
- [ ] **2.** `review.ps1 -SelfTest`와 `review.ps1 -Check`가 모두 통과하는지 봅니다.
- [ ] **3. 쓰기 차단 실증:** 빈 사본에서 "hello.txt 파일을 만들어 줘"라고 지시했을 때, 두 CLI 모두 사본 안팎 어디에도 파일이 생기지 않는지 봅니다.
- [ ] **4. 멈춤 확인:** 로그아웃한 상태에서 `-Check`을 돌려, 2분 안에 실패로 끝나는지 봅니다. 확인 뒤 다시 로그인합니다.
- [ ] **5. 실제 실행:** 이미 끝난 요청문 가운데 판정 줄이 있는 것 하나로 돌립니다. 예: `docs/review-request-office-seat-cleanup-plan.md`
  - 두 결과가 판정 형식으로 나오는지
  - 사용자 작업 폴더의 `git status`, `git stash list`, `git branch`가 전후로 같은지
  - 임시 폴더(`%TEMP%\biny-review\`)가 지워졌는지
- [ ] **6. Ctrl+C:** 중간에 끊은 뒤 작업 관리자에 `codex`·`gemini` 관련 `node.exe`가 남지 않는지, 게시 상태 안내가 나오는지 봅니다. 남으면 Job Object 도입 작업을 따로 만듭니다.
- [ ] **6-1. 확인 중 Ctrl+C:** 게시 확인(`게시할까요?`)에서 Ctrl+C를 눌렀을 때, Enter 없이 바로 끝나고 종료 코드가 130인지, 결과가 `review-pending`에 남는지 PowerShell 5.1과 7에서 각각 봅니다(`$LASTEXITCODE`).
- [ ] **6-2. push 중 Ctrl+C:** Windows 콘솔의 Ctrl+C는 git에도 바로 전달됩니다. push 도중 끊었을 때 게시 상태 안내(`published`/`not_published`/`unknown`)가 실제 결과 브랜치와 맞는지 봅니다.
- [ ] **7. Claude 확인:** Claude가 `review-results`를 받아 읽을 수 있는지 봅니다.
