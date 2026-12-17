# 2단계 구현 검수 대응 (Codex·Antigravity, `99af329..ddf1bb3`)

두 검수 모두 결론은 **고친 뒤 병합**이었습니다. 지적 14건(겹치는 3건 포함)을 코드에서 확인했습니다. 모두 실제로 있는 문제였고, 각각 문제를 재현하는 테스트를 먼저 쓴 뒤 고쳤습니다.

- Codex 지적은 `C-I-xx`, Antigravity 지적은 `A-I-xx`로 적었습니다.
- 같은 문제를 짚은 것: C-I-06 = A-I-02, C-I-07 = A-I-04, C-I-09 = A-I-05의 두 번째 항목.

## 대응표

| 번호 | 지적 | 조치 | 테스트 |
|---|---|---|---|
| C-I-01 | 테스트가 개발자 PC의 `CODEX_HOME`·`CLAUDE_CONFIG_DIR`를 그대로 넘김 | 명령 줄 테스트가 두 값을 임시 home 안으로 고정 | `a CODEX_HOME or CLAUDE_CONFIG_DIR outside the test home is never touched`: 바깥에 둔 가짜 설정이 그대로인지 확인 |
| C-I-02 | 오래된 잠금 동시 회수 경쟁 | 회수는 별도 배타 잠금(`flush.lock.reclaim`, `wx`로 생성) 안에서만 함. 그 안에서 잠금 상태를 다시 확인한 뒤 옮김. 회수 중 죽은 프로세스가 남긴 배타 잠금은 10초 뒤 치우고 그번 전송은 물러남 | `a reclaimer that lost the race leaves the new lock alone`(A 판단 → B 회수 → C 끼어들기 순서) |
| C-I-03 | 보낸 파일을 지우지 못하면 반복 전송, 읽기 오류를 깨진 JSON처럼 버림 | 지우기 실패(`EBUSY`·`EPERM` 등)면 그 전송 작업을 멈추고 후속 프로세스도 띄우지 않음. 읽기 오류는 버리지 않고 멈춤. `ENOENT`는 건너뜀. 깨진 JSON만 버림 | `a sent file that cannot be deleted stops the run…`(요청 1회, 후속 0회), `a queue file that cannot be read now is kept`, `broken JSON in the queue is still dropped` |
| C-I-04 | 재설치 때 이전 `config.json`의 권한이 남을 수 있음 | 설치 폴더가 링크(정션)면 멈춤. 토큰은 같은 폴더의 새 임시 파일에 쓰고 그 파일 권한을 SID로 확인. 이전 `config.json`은 지우고 그 자리로 옮김. 옮긴 뒤 다시 확인하고, 다른 권한이 있으면 지우고 멈춤 | `install.ps1 writes the token into a fresh file whose own ACL is checked` |
| C-I-05 | 설치 중간 실패나 기록 손상 시 hook이 남음, 제거 확인이 항상 성공 | ① 도구마다 설정을 바꾸기 **전에** 설치 기록을 저장 ② `install-state.json`이 깨졌으면 "설치 없음"으로 보지 않고 오류로 멈춤 ③ `--verify-uninstall`은 남은 항목이 있으면 종료 코드 1. 기록에 없는 현재 설정 경로도 확인 ④ 제거 스크립트는 확인이 실패하면 보고 프로그램과 설치 기록을 지우지 않음 | `a write failure part way keeps the record…`, `a broken install-state.json stops uninstall…`, `--verify-uninstall fails while BINY hooks remain, even without install-state`, `uninstall.ps1 keeps the program and record when hooks remain` |
| C-I-06 / A-I-02 | git 정보 캐시가 전송 작업 전체에 남음 | 대기열을 다시 읽는 바퀴마다 새로 만듦 | `a branch switch between rounds reaches the next event` |
| C-I-07 / A-I-04 | 늦게 도착한 옛 이벤트가 업무 기기를 바꿈 | 업무 기기는 `order by e.at desc, e.id desc`로 조회. 마이그레이션 005에 `agent_events(task_id, at)` 색인 추가(005는 아직 배포 전이라 같은 파일에 넣음) | `a late event from an old device does not take the task back`(옛 조회에서는 실패하는 것을 확인) |
| C-I-08 | `folder.local/team/repository` 같은 상대 경로를 원격 주소로 받음 | PC에서는 `scheme://` 또는 `[user@]host:path` 형식일 때만 정규화함. 서버와 같은 정규화 규칙은 그대로 둠 | `a relative path that looks like a host is not sent as a remote` |
| C-I-09 / A-I-05 ② | 사용자가 만든 빈 hook 묶음을 지움, 공유 묶음의 `matcher`를 바꿈 | 우리 항목을 빼서 비게 된 묶음만 지움. 사용자 항목과 같은 묶음이면 `matcher`를 바꾸지 않고, 우리 항목만 빼서 따로 넣음(`갱신`으로 표시) | `install keeps a user empty hook group…`, `a group shared with user hooks keeps its matcher…` |
| A-I-01 | Antigravity 묶음의 `enabled` 불리언 | `enabled`는 불리언이면 허용. 제거 뒤 `enabled`만 남으면 묶음도 지움 | `Antigravity group with an enabled flag is valid…` |
| A-I-03 | PowerShell 5.1에서 외부 명령의 오류 출력이 Stop 오류가 됨, 임시 파일이 남음 | 외부 명령(`node`, `git`, `icacls`, `cmd`)은 모두 `Invoke-Native`로 실행. 오류 출력은 화면에만 보이고, 성공 여부는 `$LASTEXITCODE`로 판단. 임시 파일은 `finally`에서 지움. 제거 스크립트는 지우지 못한 파일을 모아 알려 줌 | `external commands go through Invoke-Native…`, 임시 파일 정리는 C-I-04 테스트에 포함 |
| A-I-05 ① | 회수 중 `EPERM`·`EBUSY` | 경합으로 보고 물러남 | `a busy lock file during reclaim is contention, not a crash` |

## 그대로 두거나 다르게 정한 점

- **C-I-05 "중간 실패 시 이미 적용한 설정을 복구"**
  - 되돌리는 대신 기록을 먼저 저장하는 방식을 택했습니다. 바꾼 도구는 제거로 지울 수 있고, 되돌리기 쓰기가 또 실패하는 경우를 만들지 않습니다.
- **C-I-07 "과거 이벤트가 현재 업무에 연결되는 경우"**
  - 늦게 도착한 이벤트는 지금처럼 세션의 최신 업무에 **기록만** 하고, 상태는 바꾸지 않습니다.
  - 기기 조회를 발생 시각 순으로 바꿨으므로 그 기록이 기기 표시를 바꾸지도 않습니다.
- **A-I-01 `enabled` 필드**
  - 이 환경에서는 Antigravity 문서 사이트에 접속할 수 없어 문서를 직접 확인하지 못했습니다.
  - 허용해도 위험이 없어서 방어적으로 반영했습니다. 현장 확인 1단계에서 실제 파일 구조를 봅니다.
- **A-I-03 제거 스크립트의 `Remove-Item`**
  - `SilentlyContinue`로 조용히 넘기지 않고, 지우지 못한 파일을 모아 다시 실행하라고 안내합니다.
- **C-I-01 테스트**
  - 같은 수정에서 테스트 도우미를 고쳐, 새 회귀 테스트가 실패하는 단계는 따로 보지 않았습니다.
- **TASK_SELECT 비용 (Codex 4절)**
  - 측정값(4.76ms → 9.28ms, 이벤트 10만 건)을 그대로 받아들입니다. 이번에 추가한 `(task_id, at)` 색인이 그 조회를 받칩니다.

## 확인

- `npm test`: 서버 301개(이전 283개 + 18개), 웹 115개 통과. `npm run build` 통과.
- `docs/agent-checksums.md`와 `install.ps1`의 `$ReportSha256`을 갱신했습니다. 저장소 파일과 빌드 결과의 해시가 같습니다.
- Windows CI(`agent-windows`, `b4ae8d5`): 보고 프로그램 테스트 113개 통과, PowerShell 5.1 구문 오류 0개.
- 실제 Windows PC 설치·제거는 배포 후 `docs/stage2-field-check.md`로 확인합니다.
