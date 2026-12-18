# 3단계 구현 검수 반영 (ee5171d → 이 개정)

검수 두 건 모두 "고친 뒤 진행". 표기: `C-`는 첫 번째 검수(높음 3·중간 4·낮음 2), `A-`는 두 번째 검수(중간 4·낮음 2). 같은 문제는 한 줄로 묶었습니다.

| 지적 | 반영 | 확인 테스트 |
|---|---|---|
| C-P3I-01 저장 중 더 고친 내용이 저장됨으로 표시 | 저장하는 동안 표·메모 편집을 막음(`fieldset disabled`). 보낸 시점의 편집 번호와 기간을 기억해, 응답이 왔을 때 같을 때만 "저장됨". 다른 기간으로 옮긴 뒤 온 응답은 무시 | `while saving, editing is locked…`, `a save answer that arrives after moving…` |
| C-P3I-02 초안을 받는 중 이전 데이터 저장·복사 | `loading` 상태. 받는 동안 편집·저장·복사·내려받기·다시 만들기·선택 바꾸기를 막고, 선택은 줄과 함께 응답이 오면 바꿈. 기간을 옮기면 이전 줄·메모를 바로 비움 | `while a draft loads after an option change…`, `moving to another period clears the old rows…` |
| C-P3I-03 날짜를 바꾼 직후 이전 날짜 보고서 복사 | 날짜가 바뀌면 보고서·AI 목록·더 보기 목록·커서를 바로 비움. 복사는 `report.start === 지금 날짜`일 때만. 더 보기 응답도 요청 날짜를 확인 | `after moving to another day, the copy buttons wait…` |
| C-P3I-04 고치는 중 로그아웃 | 라우터에 `confirmLeave()`를 두고 로그아웃 버튼이 먼저 묻는다. 거부하면 로그아웃 요청을 보내지 않음 | `logout asks the leave guard first…` |
| C-P3I-05 잘못된 `saved_at` 복원 | 백업 복원에서 ISO 날짜·시각만 받음. 화면도 잘못된 값이면 "(저장 시각 확인 불가)" | 백업 표 테스트 `reports saved_at not a time`, `…date only` |
| C-P3I-06 · A-P3I-06② AI 작업 대상 줄이 배열 번호 | 편집 줄마다 화면 안 번호(key)를 두고 그 번호로 고름. 고른 줄이 지워지면 [보태기]를 막음. 표 줄의 React key도 같은 번호 | `the AI line follows its chosen row…` |
| C-P3I-07 · A-P3I-01 진척도만 입력하면 첫 기록이 빠짐 | `entryFilled`에 진척도 포함(시간 0으로 기록) | `progress alone is enough to send the first entry` |
| C-P3I-08 저장본의 주말 제외 안내 기준 | 저장본이면 "지금 업무 기록 기준으로 … 저장한 보고서 내용은 바뀌지 않았습니다." | `a saved weekly report says the weekend notice…` |
| C-P3I-09 · A-P3I-05① 일시 오류도 "업무 없음" | 404일 때만 없음, 그 밖은 오류 안내, 다음 조회에 성공하면 지움 | `only a 404 shows "not found"…`, `a 404 shows…` |
| A-P3I-05② 다른 탭 변경으로 편집기 리마운트 | 편집기 key를 기록 id로 고정. [다시 열기]는 다시 받은 뒤 편집기를 엶 | `an open entry editor keeps typed text…`, `reopening opens the editor with the reloaded progress` |
| A-P3I-02 없는 `projectId`가 500 | 등록·수정에서 프로젝트가 없으면 400 "프로젝트를 찾을 수 없습니다" | `a project id that does not exist is 400…` |
| A-P3I-03 복원한 하루 기준 시간 검사 없음 | 설정 범위를 `rows.ts` 한곳(`TARGET_HOURS`, `parseTargetHours`)에 두고 API·복원이 함께 씀. 복원에서 1~24 숫자가 아니면 거부, 조회 때 손상 값은 8 | 백업 표 테스트 `settings work.daily_target_hours …`, `a broken daily target setting falls back to 8 hours` |
| A-P3I-04 AI 줄 미리 고른 업무가 목록에 없음, 비동기 오류 미처리 | 연결된 업무가 오늘 목록에 있을 때만 미리 고름. 목록에서 빠지면 고르지 않은 것으로. 보태기·연결·더 보기·업무 찾기에 오류 안내 | `an AI task linked to an item not on this day…`, `a failed add of an AI line shows the error` |
| A-P3I-06① 주간 선택 controlled 경고 | 응답의 선택을 늘 `{detail, weekend}` 두 값으로 정리 | `weekly options from an odd response stay controlled inputs` |

## 판단한 것

- 저장 중에는 편집 번호 확인에 더해 편집 자체를 막았습니다. 보낸 내용과 화면이 어긋날 틈을 없애는 쪽이 단순하기 때문입니다. 저장은 보통 1초 안에 끝납니다.
- 로그인 만료(401)로 자동으로 로그인 화면이 될 때는 고친 내용을 보존하지 않습니다. 이번에는 사용자가 누르는 로그아웃만 막았습니다(후속 과제).

## 결과

서버 테스트 427개, 웹 테스트 200개 통과, `npm run build` 성공. 보고서 표 첫 열이 보이는지 PC 1280px·휴대폰 390px에서 다시 확인했습니다.

남은 확인(배포 전): 실제 시트 붙여넣기(`docs/stage3-field-check.md`), Docker가 있는 PC에서 `scripts/work-memory-check.sh`.

## 반영 확인 후 추가 수정 (df38e23 → 이 개정)

반영 확인: Antigravity "병합 진행"(새 문제 없음), Codex "고친 뒤 진행"(아래 4건, 지난 지적 13건은 반영됨, A-P3I-04·A-P3I-05②는 아래 R-03·R-01로 보완).

| 지적 | 반영 | 확인 테스트 |
|---|---|---|
| P3I-R-01 그날 편집기가 열린 채 [다시 열기] | 완료·다시 열기를 누르면 그날 편집기를 먼저 닫고, 다시 받기에 성공했을 때만 새 값으로 편집기를 엶(`load()`가 성공 여부를 돌려줌) | `reopening while the editor for that day is open…`, `reopening does not open the editor when the reload fails` |
| P3I-R-02 저장 중 떠났다가 같은 기간으로 돌아옴 | 저장 시점의 조회 순번도 기억해, 새로 받은 화면이면 저장 응답을 적용하지 않고(오류 문구도) 고친 내용이 없으면 저장본을 다시 받음 | `a save answer that arrives after leaving and coming back to the same period…` |
| P3I-R-03 AI 목록이 업무 목록보다 먼저 옴 | 사용자가 고르기 전에는 매번 지금 목록에서 연결 업무를 기본값으로 계산. 직접 고르거나 비우면 그 값을 유지 | `an AI task linked to an item on this day is chosen even when the day list arrives after the AI list` |
| P3I-R-04 지난 날짜 더 보기 오류가 새 날짜에 표시 | 오류도 요청 날짜를 확인하고, 날짜가 바뀌면 안내 문구를 비움 | `a failed "more" from the previous day does not show its error on the new day` |

## 최종 확인 후 추가 수정 (62d2e92 → 이 개정)

최종 확인: R-01~R-04 모두 반영됨(Codex·Antigravity). 새 지적 2건을 반영했습니다.

| 지적 | 반영 | 확인 테스트 |
|---|---|---|
| Codex P3I-F-01 (중간) 편집기를 먼저 닫아 저장하지 않은 입력이 사라짐 | 그날 기록 편집기가 열려 있는 동안 상단 [완료]·[다시 열기]를 막고 "편집 중인 기록을 저장하거나 닫은 뒤…" 안내. 편집기를 닫으면 다시 쓸 수 있음. 먼저 닫는 코드는 지움 | `done and reopen are disabled while that day editor is open, so typed text is not lost` (R-01의 "편집기가 열린 채 다시 열기" 테스트를 대체) |
| Antigravity P3I-F-01 (낮음) 지난 날짜 `/api/today` 오류가 새 날짜에 표시 | 그날 목록 조회 오류도 요청 날짜를 확인 | `a failed day load from the previous day does not show its error on the new day` |

서버 테스트 427개, 웹 테스트 206개 통과, `npm run build` 성공.
