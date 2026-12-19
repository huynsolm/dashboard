# 사무실 자리 정리 구현 계획서 검수 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`, 커밋 `228eb45` 이후.
검수 대상: `docs/superpowers/plans/2026-12-18-office-seat-cleanup.md` (계획서만, 코드 없음).
근거 설계서: `docs/superpowers/specs/2026-12-18-office-seat-cleanup-design.md` (설계 검수 3회 반영, e1dd1d4).

공개 저장소입니다. 결과에 서버 주소, IP, 실명, 비밀값을 적지 말아 주세요.

## 계획서 구성

| 작업 | 내용 | 주로 고치는 파일 |
|---|---|---|
| 1 | 마이그레이션 007(`cleared_at`, `activity_rev`)과 신호 수신 | `db/migrations/007_office_seat.sql`, `events/mapping.ts`, `events/ingest.ts` |
| 2 | `waiting_idle_minutes` 설정, 복원 세대, 백업 처리 | `office/visibility.ts`(새 파일), `settingsRoutes.ts`, `backup/exportJson.ts`, `backup/importJson.ts` |
| 3 | 사무실 조회의 숨김 규칙, 대표 업무 규칙, 응답 필드 | `office/visibility.ts`, `office/office.ts`, `tasks/conflicts.ts` |
| 4 | `POST /api/sessions/:id/clear` | `office/routes.ts` |
| 5 | 웹: 타입, 패널, `ClearSeat` 버튼, 409 처리, 설정 입력 | `web/src/office/*`, `web/src/pages/Office.tsx`, `Settings.tsx`, `api.ts`, `types.ts` |
| 6 | 문서와 전체 확인 | `docs/integrations.md` |

각 작업은 실패하는 시험 → 실패 확인 → 구현 → 통과 확인 → 커밋 순서입니다.

## 특히 봐 주세요

1. **설계서와 어긋나는 곳이 없는지.** 설계 5.0–5.5와 6절의 시험 항목이 모두 어느 작업에 들어 있는지 봐 주세요. 빠진 항목이 있으면 알려 주세요.
2. **작업 1: 변경 번호를 올리는 위치.** 계획은 `ingest.ts`에서 `outOfOrder`가 아닌 경로(`switch` 앞)에서 `activity_rev`를 올리고, 활동 신호이면 `cleared_at`을 풉니다.
   - 새 세션을 만드는 첫 신호도 이 경로를 지나 rev가 1이 되는지, 실제 코드 흐름으로 봐 주세요.
   - 중복 신호가 이 경로에 오기 전에 걸러지는지도 봐 주세요.
3. **작업 2: 복원 세대.** 키 `office.restore_generation`을 `INTERNAL_SETTINGS`에 넣습니다.
   - 계획이 기대하는 동작: 내보내지 않고, 가져올 때 파일 값을 무시하고, 서버 값은 지우지 않고 둔 뒤 트랜잭션 끝에서 `bumpRestoreGen`이 덮어씁니다.
   - 지금 `importJson.ts`의 내부 설정 처리(지우기 제외, 파일 행 걸러 내기)와 정말 그렇게 맞물리는지 봐 주세요.
4. **작업 3: `getOffice` 순서와 성능.**
   - 계획한 순서: 숨길 업무 집합 → 충돌 계산(제외 집합) → 세션별 최신 업무 맵을 한 번 만들기 → 자리 → `waitingForMe` → `alsoHides`.
   - `alsoHides`는 "숨김 전 기준"으로 셉니다. 이 정의가 설계 F-02 의도와 맞는지 봐 주세요.
   - 업무가 많을 때 추가 쿼리가 업무 수만큼 늘지 않는지 봐 주세요.
5. **작업 3: 기존 시험 단언 변경.** `Seat`에 필드가 늘어, 기존 `toEqual({ sessionId: null, seatNo: 1, task: null, justDone: false })` 단언들을 `EMPTY_SEAT` 상수로 바꿉니다. 단언의 뜻을 바꾸지 않는 범위인지 봐 주세요.
6. **작업 4: 트랜잭션과 409.** 트랜잭션 안에서 결과를 정해 돌려주고, 409는 밖에서 `reply.code(409).send({ error, reason })`로 보냅니다. 기존 오류 처리기(`{ error }`만 보냄)와 화면 `ApiError`가 `reason`을 받도록 바꾸는 부분(작업 5)에 빈틈이 없는지 봐 주세요.
7. **작업 5: `ClearSeat`의 상태 흐름.**
   - 열 때 `seenRev`·`seenGen`을 고정합니다.
   - 409(`changed`·`busy`)가 오면 `await reload()`를 하고, 그 뒤 받은 props에서 `found`이면 새 값을 쓰고, 아니면 "사라짐" 문구를 보여 줍니다.
   - `reload`가 실패하면 버튼을 막은 채 둡니다.
   - 성공하면 `onCleared` 한 번 부른 뒤 끝입니다.
   - React에서 "reload가 끝난 뒤의 props"를 이 방식으로 확실히 받을 수 있는지(경합), 더 단순한 방법이 있는지 봐 주세요.
8. **작업 5: 패널 찾기 `findPicked`.** 자리 → `waitingForMe` → 같은 `sessionId`의 업무 없는 자리 순서입니다. 지금 `Office.tsx`의 `same`, `detail()`, `DetailPanel` `key`와 어긋나지 않는지 봐 주세요.
9. **Review Focus 다섯 줄.** 미래 시각 업무, 수동 업무, 업무가 아주 많은 세션, 성공 직후 SSE, 마이그레이션 직후 rev 0입니다. 시험으로 충분한지, 더 위험한 경우가 있는지 봐 주세요.

## 답변 형식

```
[검수자 이름] 사무실 자리 정리 계획서 검수
- 판정: 그대로 구현 / 고친 뒤 구현 / 다시 계획
- 지적(번호 P-01부터, 심각도 높음·중간·낮음, 위치(작업·단계), 무엇이 문제인지, 어떻게 고칠지)
- 확인만 한 것(문제없음): ...
```
