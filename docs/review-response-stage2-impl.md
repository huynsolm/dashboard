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
| C-I-07 / A-I-04 | 늦게 도착한 옛 이벤트가 업무 기기를 바꿈 | 업무 기기는 `order by e.at desc, e.id desc`로 조회. 색인은 2차에서 추가(아래 J-05: 1차 대응표에 추가했다고 적었으나 실제로는 빠져 있었음) | `a late event from an old device does not take the task back`(옛 조회에서는 실패하는 것을 확인) |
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
  - 이 환경에서는 Antigravity 문서 사이트에 접속할 수 없어 문서를 직접 확인하지 못했습니다. **공식 호환성은 확인되지 않았습니다.**
  - 불리언만 허용하고, 그 값은 읽지도 바꾸지도 않습니다. `enabled: false`일 때 Antigravity가 hook을 부르지 않는지는 현장 확인에서 봅니다.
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

## 2차 수정 확인 대응 (`d3cda29` 기준)

Codex 판정: 해결 9건, 부분 해결 5건, 결론 고친 뒤 병합. Antigravity 판정: C-I-07만 부분 해결(색인 누락), 결론 고친 뒤 병합. 두 검수 모두 1차 판단 3가지에 동의했습니다.

| 번호 | 지적 | 조치 | 테스트 |
|---|---|---|---|
| J-01 | 회수 배타 잠금을 정리한 뒤 이번 전송은 물러나 마지막 Stop이 남음. 주인 생존을 보지 않음 | 배타 잠금에 PID·주인을 적음. 10초 넘었고 주인이 죽었거나 내용을 못 읽을 때만 치우고 **바로 다시 시도**(최대 3번). 치울 때는 옮긴 뒤 내용을 다시 보고, 남의 새 것이면 되돌림. 내가 건 것만 풂 | `an abandoned reclaim guard and lock left by a crash do not hold back the last Stop`, `an old reclaim guard whose owner is alive is left alone`, `a reclaimer never removes a guard that is not its own` |
| J-02 | 다른 기기용 대기열 파일을 옮기지 못하면 반복 실행. 한도 초과 파일 삭제도 같은 문제 | `ENOENT`만 처리된 것으로 봄. 다른 오류는 `stoppedBy: 'retry'`로 멈추고 후속 프로세스 없음. 한도 초과 삭제도 같게 처리 | `an event for another device that cannot be moved stops the run without a follow-up`, `over-limit files that cannot be deleted stop the run` |
| J-03 | `config.json`을 지운 뒤 새 파일을 놓기 전에 실패하면 설정이 사라짐 | 이전 파일은 지우지 않고 같은 폴더의 임시 이름으로 옮겨 둠. 새 파일이 자리 잡고 권한 확인까지 끝난 뒤에만 지움. 실패하면 `finally`에서 되돌림 | `install.ps1 keeps the old config.json until the new one is in place and checked` |
| J-04 | 보고 프로그램이 없으면 확인 없이 설치 기록까지 지움 | 보고 프로그램이 없고 설치 기록이 있으면 멈춤. 기록·백업을 남기고, 설치를 다시 실행해 복구(도구 질문은 N)한 뒤 제거하라고 안내 | `uninstall.ps1 stops when the program is missing but an install record remains` |
| J-05 (Antigravity J-01) | 대응표에 적은 `(task_id, at)` 색인이 실제로 없음 | 1차 수정에서 색인을 넣는 명령이 앞 명령의 실패로 실행되지 않았고, 결과를 확인하지 않은 채 대응표에 적었습니다. 005에 `agent_events_task_at ON agent_events(task_id, at DESC, id DESC) WHERE device_id IS NOT NULL` 추가(005는 배포 전). 실행 계획에서 `USE TEMP B-TREE FOR ORDER BY`가 사라지고 이 색인을 씀 | `the task device lookup uses an index without a temporary sort`(실행 계획 검사) |

- 테스트: 서버 309개(이번 8개 추가), 웹 115개, 빌드 통과. `docs/agent-checksums.md`·`$ReportSha256` 갱신.
- PowerShell 쪽 테스트는 스크립트 구조를 확인합니다. 실제 Windows에서의 권한·종료 코드 동작은 현장 확인에서 봅니다.

## 3차 수정 확인 대응 (`9ce26af` 기준)

Codex 판정: J-02·J-04·J-05 해결, J-01·J-03 부분 해결, 결론 고친 뒤 병합. 이번 회차에는 Codex 결과만 받았습니다.

| 번호 | 지적 | 조치 | 테스트 |
|---|---|---|---|
| K-01 | 죽은 회수 배타 잠금을 여러 프로세스가 동시에 치울 때, 남이 새로 건 배타 잠금이 옮겨지고 사라질 수 있음 | 옮겼다 되돌리는 방식을 없앴습니다. 죽은 배타 잠금(내용·수정 시각)마다 표식 파일을 `wx`로 먼저 만든 한 프로세스만 그것을 치울 수 있습니다. 그 프로세스도 내용을 다시 읽어 같을 때만 지웁니다. 죽은 주인은 풀 수 없으므로 확인과 삭제 사이에 파일이 바뀌지 않습니다. 남의 잠금은 옮기지도 지우지도 않습니다. 표식은 10분 뒤 배타 잠금을 쥔 프로세스가 정리합니다 | `clearing a dead guard never removes a guard another process just took`(A 읽음 → B가 새로 걸고 → C 시도), `two processes clearing the same dead guard: only one may remove it` |
| K-02 | 새 설정의 권한 확인에서 예외가 나면 이전 설정을 지움 | `$configPlaced`·`$configVerified`로 상태를 나눔. 권한 확인이 끝까지 성공해야 이전 설정을 지움. 실패하거나 예외가 나면 `finally`가 새 파일을 지우고 이전 설정을 되돌림. 되돌리지 못하면 이전 설정 파일을 남기고 위치를 알려 줌 | `install.ps1 restores the old config.json unless the new one was verified` |

- 테스트: 서버 312개(3개 추가), 웹 115개, 빌드 통과. `docs/agent-checksums.md`·`$ReportSha256` 갱신.
- K-02는 PowerShell 코드 구조만 테스트로 확인합니다. 실제 Windows에서 예외가 나는 경우는 재현하지 못했습니다.

## 4차 수정 확인 대응 (`e42489c` 기준)

두 검수 모두 K-02 해결, K-01 부분 해결, 결론 고친 뒤 병합. 두 검수가 같은 새 문제 L-01을 짚었습니다.

| 번호 | 지적 | 조치 | 테스트 |
|---|---|---|---|
| L-01 | 표식을 만든 프로세스가 배타 잠금을 지우기 전에 죽거나 지우기에 실패하면 표식이 남아, 이후 회수와 전송이 영구히 막힘(`cleanMarkers`는 배타 잠금을 잡은 뒤에만 실행) | ① 표식에 PID·주인을 적음 ② 배타 잠금 읽기·지우기가 `ENOENT` 외 오류로 실패하면 내 표식을 치우고 물러남. 다음 전송이 다시 시도함 ③ 표식이 이미 있으면, 10초가 넘었고 주인 프로세스가 없거나 10분이 넘은 경우에만 다음 단계 표식(`-1`, `-2` …, 최대 5단계)을 `wx`로 먼저 만든 한 프로세스가 넘겨받음. 죽은 표식은 지우지 않으므로 넘겨받기끼리 겹치지 않음 ④ 배타 잠금을 지운 뒤에는 표식을 바로 치움(그 죽은 잠금은 다시 나타나지 않음) | `a busy guard right after taking the marker clears my marker and the next run sends`, `a process that died holding the marker is taken over once the marker is old`, `a marker held by a live process is not taken over` |

- 테스트: 서버 315개(3개 추가), 웹 115개, 빌드 통과. `docs/agent-checksums.md`·`$ReportSha256` 갱신.
- 남는 한계: 같은 죽은 배타 잠금을 치우던 프로세스가 다섯 번 연달아 죽어야 다시 막힙니다. 이 경우는 자동으로 풀리지 않으므로, `--status`로 대기열이 줄지 않는 것을 확인한 뒤 설치 폴더의 `flush.lock*` 파일을 지우면 됩니다.

## 5차 수정 확인 대응 (`bfe9431` 기준)

Codex 판정: L-01 부분 해결, 결론 고친 뒤 병합. 이번 회차에는 Codex 결과만 받았습니다. 최대 5단계 제한은 첫 배포 기준으로 받아들일 수 있다는 의견이었습니다.

| 번호 | 지적 | 조치 | 테스트 |
|---|---|---|---|
| M-01 | 10분이 지나면 살아 있는 표식 주인도 넘겨받혀, 멈췄다 재개한 주인이 남의 배타 잠금을 지울 수 있음 | 주인 PID가 있고 살아 있으면 시간과 관계없이 넘겨받지 않습니다. 주인이 죽었으면 10초 뒤에 넘겨받습니다. 주인을 읽을 수 없는 표식(빈 파일 등)만 10분 뒤에 넘겨받습니다 | `a live owner keeps its marker however old it is`(601초), `an unreadable marker is taken over only after 10 minutes` |
| (의견) | 수동 복구 안내 보강 | `docs/stage2-field-check.md`에 "전송이 계속 멈춰 있을 때" 절을 추가했습니다. 실행 중인 보고 프로그램이 없는지 확인, 잠금 파일만 삭제(대기열은 그대로), 수동 전송 뒤 대기열 감소 확인 순서입니다 | (문서) |

- 테스트: 서버 317개(2개 추가), 웹 115개, 빌드 통과. `docs/agent-checksums.md`·`$ReportSha256` 갱신.

## 6차 확인 결과 (`160e967` 기준)

Codex 판정: M-01 해결, 추가 지적 없음, 결론 **병합 진행**.
- 새 테스트 2개를 수정 전 구현에 적용하면 실패하고(43/45), 수정 후에는 모두 통과(45/45).
- 실제 Node.js 프로세스 두 개로 경쟁 상황을 다시 재현: 수정 전에는 서로의 잠금을 지우거나 옮겼고, 수정 후에는 한쪽이 물러나고 다른 쪽이 정상으로 잠금을 얻음.
- 최대 5단계 넘겨받기 제한은 수동 복구 안내를 포함해 첫 배포 기준으로 수용.
- Antigravity는 2차(J) 회차까지 검수했고, 3차 이후는 Codex만 검수했습니다.
