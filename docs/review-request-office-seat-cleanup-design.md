# 사무실 자리 정리 설계 검수 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`, 커밋 `231667c` 이후.
검수 대상: `docs/superpowers/specs/2026-12-18-office-seat-cleanup-design.md` (설계서만, 코드 없음).

공개 저장소입니다. 검수 결과에도 서버 주소, IP, 실명, 회사명, 비밀값을 적지 말아 주세요.

## 배경

- PC의 AI 도구(Claude Code, Codex, Antigravity)가 hook으로 "작업 시작", "답변 끝" 같은 신호를 보내고, 사무실 화면은 그 신호로 AI별 자리 카드를 그립니다.
- 앱이나 터미널을 꺼도 "꺼졌다"는 신호가 거의 오지 않습니다. 집 PC에서 확인한 바로는:
  - Codex와 Antigravity에는 세션 종료 신호가 없습니다.
  - Claude Code는 정상 종료 때만 종료 신호를 보냅니다.
- 그래서 카드가 마지막 상태("작업 중", "응답 대기", "오류")에 멈춰 남습니다.
- 사용자가 고른 방향은 두 가지입니다.
  - 응답 대기 카드는 30분 뒤 자리에서 내립니다.
  - 모든 카드에 "자리 비우기/확인함" 버튼을 둡니다.
- PC 보고 프로그램은 바꾸지 않고, 서버만 고칩니다.

## 지금 코드에서 관련된 곳

| 곳 | 지금 동작 |
|---|---|
| `server/src/office/office.ts` `getOffice` | 사무실 화면을 만듭니다. DB를 바꾸지 않는 읽기입니다.<br>자리 후보는 열린 세션이거나, 보관 안 된 `running·waiting·approval·error` 업무가 남은 끝난 세션입니다.<br>`waitingForMe`는 이 상태의 업무 중 대기 성격인 것입니다. |
| `server/src/tasks/display.ts` `displayStatus` | 활성 업무의 화면 상태를 정합니다.<br>세션이 끝났으면 `unconfirmed`, 마지막 신호 후 `stale_hours`(기본 3)가 지났으면 `stale`입니다. |
| `server/src/events/ingest.ts` | 신호를 받아 세션·업무 상태를 바꾸고 `agent_events`에 기록합니다.<br>`waiting·approval` 신호는 끝난 세션을 다시 엽니다. |
| `server/src/db/migrations/001_init.sql` | `agent_events.kind`에 CHECK 허용 목록이 있습니다.<br>사용자 동작은 `title_changed`, `user_done`, `user_archive`, `user_new_task`로 기록됩니다(`server/src/tasks/repo.ts` `recordUserEvent`). |
| `server/src/db/migrate.ts` | DB에 기록된 모르는 마이그레이션 번호를 무시합니다. 그래서 이전 이미지도 새 DB에서 돕니다. |
| `server/src/app.ts` | CSRF 검사가 로그인 검사보다 먼저 등록돼 있습니다.<br>Origin 없는 POST는 `401`, 다른 사이트 Origin은 `403`입니다. |
| `web/src/office/Desk.tsx`, `DetailPanel.tsx` | 카드 전체가 버튼이고, 누르면 상세 패널이 열립니다. |

## 설계 요약

1. **응답 대기 내리기**
   - 새 설정 `waiting_idle_minutes`(기본 30, 5~1440)를 둡니다.
   - 화면 상태가 `waiting`이고 이 시간이 지나면, 그 세션을 자리에 앉히지 않고 `waitingForMe`에서도 뺍니다.
   - 업무 상태는 바꾸지 않습니다. `approval`에는 이 규칙을 쓰지 않습니다.
2. **자리 비우기**
   - `agent_sessions.cleared_event_id` 열을 추가합니다(마이그레이션 007).
   - `POST /api/sessions/:id/clear`가 그 세션의 사용자 아닌 이벤트 중 가장 큰 `id`를 저장합니다.
   - 그보다 큰 사용자 아닌 이벤트가 생길 때까지 그 세션은 자리와 `waitingForMe`에서 빠집니다.
   - 업무·세션 상태와 보관 여부는 바꾸지 않습니다.
3. **화면**
   - 상세 패널에 버튼을 둡니다. 오류, 완료 확인 필요, 무소식 업무에는 "확인함", 나머지에는 "자리 비우기"로 보이고, 누르기 전에 확인 창을 띄웁니다.
   - 설정 화면에 시간 입력을 둡니다.

## 특히 봐 주세요

1. **실제로 일하는 AI가 사라질 수 있는가.**
   - 응답 대기 30분 규칙이 `running`이나 `approval` 업무에 잘못 걸릴 경로가 없는지 봐 주세요.
   - 같은 세션에 여러 업무가 있을 때, 자리는 최신 업무(`latest_id`)로 정합니다. 이 경우에도 문제없는지 봐 주세요.
2. **비운 자리가 돌아오는 조건이 맞는가.**
   - 시각이 아니라 `agent_events.id`로 비교합니다. PC 시계 오차를 피하려는 것입니다.
   - 사용자 이벤트는 비교에서 제외합니다. 제외 목록이 하드코딩된 4개 kind인 점이 앞으로 kind가 늘 때 깨지기 쉬운지 봐 주세요.
   - 한 PC 세션이 다른 세션 ID로 다시 들어오는 경우가 있는지도 봐 주세요.
3. **`waitingForMe`와 다른 화면의 일관성.**
   - 사무실에서는 빠지는데, 홈 보드나 업무 목록에서는 계속 "응답 대기"로 보입니다. 이것이 사용자에게 혼란스러운지 봐 주세요.
   - 위쪽 상태 개수(`counts`)가 자리 기준이라 자연히 맞는지도 봐 주세요.
4. **DB 변경과 되돌리기.**
   - 열 추가(`ALTER TABLE agent_sessions ADD COLUMN cleared_event_id INTEGER`)만으로 이전 이미지가 안전한지 봐 주세요. 이전 코드에 `select *`나 열 개수에 기대는 곳이 있는지 확인 부탁드립니다.
   - JSON 백업 내보내기·가져오기(`server/src/backup/`)가 새 열을 어떻게 다뤄야 하는지, 빠뜨린 게 없는지 봐 주세요.
5. **성능.**
   - `getOffice`는 자주 불립니다. 비우기 판정에 세션마다 `max(id)` 하위 조회가 붙습니다.
   - 지금 인덱스(`agent_events`에 `at`, `task_id`)로 충분한지, `session_id` 인덱스가 필요한지 봐 주세요.
6. **보안.**
   - 새 POST가 기존 로그인·CSRF 검사를 그대로 받는지, 다른 사람 세션 ID 같은 문제는 없는지 봐 주세요. 사용자는 한 명입니다.

## 알고 있는 한계

- 앱을 끈 순간을 자동으로 알지는 못합니다. "작업 중인데 앱을 끈" 카드는 3시간 무소식 규칙이나 버튼으로만 정리됩니다.
- 버튼이 카드가 아니라 상세 패널에 있어서 두 번 눌러야 합니다.

## 답변 형식

```
[검수자 이름] 사무실 자리 정리 설계 검수
- 판정: 그대로 계획 작성 / 고친 뒤 계획 작성 / 다시 설계
- 지적(번호, 심각도 높음·중간·낮음, 위치(설계서 절), 무엇이 문제인지, 어떻게 고칠지)
  S-01 ...
- 확인만 한 것(문제없음): ...
```
