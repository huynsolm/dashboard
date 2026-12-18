# 사무실 자리 정리 설계 최종 확인 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`.
대상: `docs/superpowers/specs/2026-12-18-office-seat-cleanup-design.md` (2차 검수 반영본, 코드 없음).
이전 요청문: `docs/review-request-office-seat-cleanup-design.md`, `docs/review-request-office-seat-cleanup-design-r2.md`.

공개 저장소입니다. 결과에 서버 주소, IP, 실명, 비밀값을 적지 말아 주세요.

## 2차에서 바뀐 것 (설계서 11절)

1. **세션 변경 번호 `activity_rev` (5.2)**
   - 마이그레이션 007에서 `cleared_at`과 함께 더합니다. 열 추가만 하고, `NOT NULL DEFAULT 0`입니다.
   - `ingestEvent`가 순서가 맞는 신호를 처리할 때마다, 종류와 관계없이 1을 더합니다.
   - 비우기 요청은 패널을 열 때 받은 `seenRev`를 보내고, 서버의 값과 다르면 409 `changed`를 냅니다.
   - 시각 비교는 버렸습니다(Codex R-01).
2. **대표 업무 규칙 `canClearFrom` (5.2)**
   - 패널의 업무 T로 비울 수 있는 경우는 셋입니다.
     1. T가 세션의 최신 업무 L이다.
     2. L이 없거나, 보관됐거나, 완료·취소됐다.
     3. L이 오래된 응답 대기다.
   - 이 밖에는 버튼을 숨기고, 요청이 오면 409 `busy`를 냅니다.
   - 사무실 조회는 결과를 `canClear`로 보냅니다. 비우기 요청도 같은 함수로 다시 확인합니다(Codex R-02).
3. **패널 쪽 (5.3, 5.4)**
   - `seenRev`는 패널을 열 때 고정하고, 409를 받은 뒤에만 새 값으로 바꿉니다(Antigravity R-01).
   - 업무 없는 자리에는 `sessionDeviceName`과 `sessionLastEventAt`을 보여 줍니다.
   - 패널을 여는 조건(업무가 있거나 세션이 있음)과 버튼을 두는 조건을 나눴습니다.
   - 자리와 패널은 업무가 없으면 `sessionId`로 맞춰 봅니다(Codex R-04, Antigravity R-02).
4. **시험 항목과 한계**
   - 풀린 뒤에도 자리 판정을 다시 한다는 점과 `session_start`·`work_done`의 경계 사례를 6절에 넣었습니다(Codex R-03).
   - 되돌린 뒤 다시 배포할 때 보드와 사무실을 대조하는 확인을 8절에 적었습니다.

## 특히 확인해 주세요

1. 2차 지적(Codex R-01–R-04, Antigravity R-01–R-02)이 해결됐는지.
2. `canClearFrom`의 세 조건이 빈틈없는지. 특히 아래 둘을 봐 주세요.
   - L이 `error`나 "완료 확인 필요"인데 이전 업무 A의 패널을 연 경우, 막는 것이 맞는지.
   - L이 `done`인 열린 세션에서 A의 패널로 세션을 비우는 것이 맞는지.
3. `activity_rev`를 모든 순서 맞는 신호에서 올리는 것이 지나치게 409를 내지 않는지.
4. 백업을 가져올 때 `activity_rev`를 0으로 바꾸는 것이 안전한지. 가져오기 직전에 열려 있던 패널은 409를 받을 수도, 통과할 수도 있습니다.

## 답변 형식

```
[검수자 이름] 사무실 자리 정리 설계 최종 확인
- 판정: 계획 작성 진행 / 고친 뒤 진행
- 2차 지적 해결 여부: R-01 해결 / 미해결(이유) ...
- 새 지적(번호 F-01부터, 심각도, 위치, 문제, 고칠 방법)
- 확인만 한 것: ...
```
