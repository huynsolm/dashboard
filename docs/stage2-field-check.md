# 2단계 현장 확인 (집 PC, 회사 PC 각각)

서버 배포가 끝난 뒤 PC마다 한 번씩 진행합니다. 결과는 아래 "돌려줄 결과" 칸에 적힌 것만 보내 주세요.

**보내지 않는 것:** 설정 파일 내용(`settings.json`, `hooks.json` 등), 기기 토큰, 내부 주소·IP, `agent.log` 전체. 필요한 줄만 골라 보낼 때도 토큰이나 경로의 사용자 이름이 있으면 가려 주세요.

준비: Node.js 18 이상과 git이 PATH에 있어야 합니다(`node -v`, `git --version`).

## 1. 기기 등록과 설치

1. 대시보드 **설정 → 기기**에서 기기 이름(예: `집 PC`)을 넣고 **토큰 발급**을 누릅니다.
2. 화면의 설치 명령을 PowerShell에 붙여 넣습니다. 회사 PC에서는 **먼저 확인하고 설치하려면**의 명령으로 받은 뒤, `Get-FileHash` 값이 GitHub의 `docs/agent-checksums.md`와 같은지 보고 `& $env:TEMP\biny-install.ps1`로 실행합니다.
3. 서버 주소는 Enter, 토큰은 화면에서 복사해 붙여 넣습니다(입력해도 보이지 않는 것이 정상).
4. 도구마다 미리보기가 나오고 `적용할까요? (y/N)`를 묻습니다. 적용할 도구만 `y`.

- 기대 결과: `기기 확인: 집 PC` → 도구별 미리보기 → `설치를 마쳤습니다.`
- Antigravity 미리보기의 항목(SessionStart, PreInvocation, Stop)이 공식 문서 예시와 같은 구조인지 봅니다.
- **돌려줄 결과:** 도구별 상태(추가 / 이미 설치되어 있음 / 건너뜀과 그 이유), 어느 도구에 `y`를 했는지.

## 2. Codex 신뢰 승인과 재시작

1. Codex에서 `/hooks`를 열어 BINY AI hook을 신뢰하도록 승인합니다.
2. Claude Code, Codex, Antigravity를 모두 껐다 켭니다.

- 기대 결과: 세 도구가 평소처럼 시작되고 hook 관련 오류 창이 없습니다.
- **돌려줄 결과:** 승인 화면이 나왔는지, 시작할 때 오류가 있었는지.

## 3. 도구별 짧은 작업

각 도구에서 짧은 작업을 하나씩 합니다(예: "이 폴더의 파일 목록 알려줘").

- 기대 결과: **설정 → 기기 → 최근 이벤트**에 `Claude Code · Stop · 응답 끝 · 입력 대기 · <시각>` 같은 줄이 생기고, AI 오피스 자리에 업무가 나타납니다.
- 추가로 볼 것:
  - Antigravity: 같은 대화에서 두 번째 프롬프트를 보냈을 때도 "작업 시작"이 뜨는지.
  - Claude Code: 작업 중 Esc로 중단하면 "중단"이 뜨는지.
  - Codex: 명령 실행 승인 창이 평소처럼 뜨는지.
- **돌려줄 결과:** 최근 이벤트에 뜬 도구, 위 세 가지 추가 확인 결과.

## 4. 체감 속도

- 기대 결과: hook 때문에 느려진 느낌이 없습니다(hook은 대기열에 쓰고 바로 끝납니다).
- **돌려줄 결과:** 도구별로 느려졌는지(특히 Antigravity 프롬프트 보낼 때).

## 5. 재시작·재부팅 뒤

1. 도구를 껐다 켠 뒤 작업 하나.
2. PC를 재부팅한 뒤 작업 하나.

- 기대 결과: 두 경우 모두 최근 이벤트가 새로 뜹니다. 안 뜨면 도구가 `node`를 PATH에서 찾지 못하는 경우일 수 있습니다.
- **돌려줄 결과:** 재시작 뒤, 재부팅 뒤 각각 이벤트가 왔는지.

## 6. Codex 버전 정보

PowerShell에서:

```powershell
codex --version
codex resume --help | Select-Object -First 10
```

- 쓰는 곳: Codex 작업의 "재개 명령"과 중단(`Interrupt`) 표시를 확정하는 데 씁니다.
- **돌려줄 결과:** 두 명령의 출력(경로가 나오면 사용자 이름은 가려 주세요).

## 7. 제거 확인

1. 설정 화면의 제거 명령(`irm …/agent/uninstall.ps1 | iex`)을 실행합니다.
2. 마지막에 나오는 `제거 확인:` 아래 줄을 확인합니다.
3. 대시보드 설정 화면에서 그 기기 토큰을 **폐기**합니다.

- 기대 결과: 도구마다 `원본과 같음, 남은 BINY 항목 0개`. 설정 백업은 `%LOCALAPPDATA%\BinyAI\backup`에 남습니다.
- **돌려줄 결과:** `제거 확인:` 아래 줄만(도구별 같음/다름, 남은 항목 수). 설정 파일 내용은 보내지 않습니다.
- 계속 쓸 PC라면 확인 뒤 1단계부터 다시 설치합니다(새 토큰 발급).

## 문제가 생겼을 때 볼 곳

- 오류 기록: `%LOCALAPPDATA%\BinyAI\agent.log`. 토큰과 프롬프트 원문은 기록되지 않습니다. 보낼 때는 해당 줄만 보내 주세요.
- 보내지 못한 이벤트 수: `node "$env:LOCALAPPDATA\BinyAI\aidash-report.cjs" --status`
- 지금 바로 보내기: `node "$env:LOCALAPPDATA\BinyAI\aidash-report.cjs" --flush`
- 토큰을 폐기했거나 서버가 401을 돌려주면 전송을 멈춥니다. 새 토큰으로 설치를 다시 실행하세요.

## 전송이 계속 멈춰 있을 때 (드문 경우)

`--status`의 "보내지 못한 이벤트" 수가 hook이 와도 계속 줄지 않으면, 전송 잠금이 풀리지 않은 것일 수 있습니다. 이 경우 자동으로 풀리지 않습니다.

1. 세 도구를 모두 닫고, 실행 중인 보고 프로그램이 없는지 확인합니다.
   - 확인: `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -like '*aidash-report*'`
   - 아무것도 나오지 않아야 합니다.
2. 잠금 파일만 지웁니다. **대기열(`queue`) 폴더와 그 안의 파일은 지우지 않습니다.**
   - `Remove-Item "$env:LOCALAPPDATA\BinyAI\flush.lock*"`
3. 수동으로 보냅니다: `node "$env:LOCALAPPDATA\BinyAI\aidash-report.cjs" --flush`
4. `--status`로 "보내지 못한 이벤트" 수가 줄었는지 확인합니다.
