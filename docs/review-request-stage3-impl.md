# 3단계 "오늘 / 보고서" 구현 검수 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`, 범위 `3ec3080..HEAD`(구현 커밋 12개).
설계서 `docs/superpowers/specs/2026-12-18-stage3-work-log-design.md`, 계획서 `docs/superpowers/plans/2026-12-18-stage3-work-log.md`(2차 검수 반영본)를 기준으로 봐 주세요.

공개 저장소입니다. 검수 결과에도 회사명·고객명·실명·시트 링크·서버 주소를 적지 말아 주세요.

## 무엇을 만들었나

| 영역 | 파일 |
|---|---|
| DB | `server/src/db/migrations/006_work_log.sql` (표 6개, CHECK, 인덱스 3개) |
| 상태 계산 | `server/src/work/state.ts` (`stateAt`, `reopenProgress`, 순수 함수) |
| 저장·조회 | `server/src/work/{rows,repo,dates}.ts` |
| 보고서 줄 | `server/src/work/report.ts` (일일·주간, 한도, 정렬) |
| API | `server/src/work/routes.ts` (설계 8절 전부) |
| 백업 | `server/src/backup/*` (version 2, version 1 호환, 새 표 검사, 내보내기 크기 경고) |
| 웹 | `web/src/work/{sheet,dates,aiLine,types}.ts`, `web/src/pages/{Today,WorkForm,WorkDetail,Reports}.tsx`, `web/src/router.ts`(이동 막기) |
| 확인 | `server/test/work-perf.test.ts`, `scripts/work-memory-check.sh`, `docs/stage3-field-check.md` |

테스트: 서버 421개, 웹 184개 통과. `npm run build` 성공. 성능(업무 5,000·기록 30,000·태그 10,000): 9개 요청 모두 5회 최댓값 10ms 미만(기준 200ms).

## 특히 봐 주세요

1. 상태 규칙(설계 5.4): 지난 기록 수정·삭제, 완료 후 다시 열기(같은 날/다른 날), 완료 뒤 이른 날짜 기록 — `state.ts`, `repo.ts`의 `writeEntry`.
2. 시트 복사: `web/src/work/sheet.ts`의 수식 방지 정규식과 TSV 따옴표 처리. `- PC 수정`처럼 영문·숫자 불릿에는 `'`가 붙습니다(설계 7.3 규칙대로).
3. 편집 보호: `router.ts`의 popstate 한 곳 처리와 `history.go` 되돌리기, `Reports.tsx`의 확인 흐름(메뉴 이동·뒤로 가기·기간 바꾸기·다시 만들기·선택 바꾸기).
4. 백업: version 1에 새 표 키가 있으면 거부, version 2 표 누락 거부, `rows_json`·`options_json` 검사, 복원 뒤 `activity_date` 재계산.
5. 보안: 새 API 20개 모두 로그인 없이 401, 변경 요청 12개 모두 다른 Origin에 403(테스트 `every work API needs login and mutations check Origin`).

## 계획과 다르게 정한 것(빌더 판단)

- 업무 상세·찾기에서 `asOf`가 없으면 모든 기록으로 상태 계산(설계 5.4 "현재 상태 = 가장 늦은 기록").
- `/api/ai-activity`에 연결된 업무 id(`workItemIds`) 추가.
- 업무 찾기 SQL에 `INDEXED BY work_items_activity`(전체 정렬 없음을 테스트가 확인).
- 보고서 초안에 같은 기간 저장본의 저장 시각 표시("저장 안 됨 · 저장본 … 있음").
- 주간 "상세히"의 같은 줄 생략은 업무별 묶음 안에서만.
- version 1 백업 확인문은 일반 확인문을 대신해 한 번만 묻습니다.
- Markdown: 기록 내용의 `- ` 불릿을 떼고 한 단계 들여 씀, 주간 묶음의 두 번째 이후 줄 머리는 같은 깊이 항목.
- 태그 입력은 쉼표 구분. 완료 업무 다시 열기는 확인창 대신 기록 편집기.
- 보고서 화면의 주간 선택은 주소가 아닌 화면 상태(기간을 바꾸면 기본값으로 저장본 또는 초안).
- 붙여넣기 안내는 현재 종류의 열만(일일 D열 / 주간 C열).
- `office.css`의 `.card`가 전역이라 보고서 표 앞 열이 잘려 보였습니다. 3단계 화면(`.work-page`) 안에서만 기본 카드로 되돌렸습니다. 기존 화면(프로젝트·설정 등)도 같은 영향을 받는 것으로 보이나, "기존 화면 그대로" 조건 때문에 건드리지 않았습니다.

## 실행하지 못한 확인

- `scripts/work-memory-check.sh`(256MiB 컨테이너 최대 RSS): 작업 환경에 Docker 데몬이 없어 실행하지 못했습니다. 사용자 확인 항목입니다.
- 실제 시트 붙여넣기: `docs/stage3-field-check.md`대로 사용자가 확인합니다.

## 답변 형식

항목마다 `[P3I-번호] 심각도(높음/중간/낮음) · 파일:줄 · 문제 · 재현 · 제안`, 마지막에 결론 한 줄: "병합 진행" 또는 "고친 뒤 진행".
