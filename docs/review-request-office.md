# 1.5단계 "AI 오피스" 화면 뼈대 검수 요청 (Codex · Antigravity)

첫 화면 `/`를 픽셀 오피스로 바꾸는 작업의 **뼈대와 미리보기 모드**가 완성되었습니다. 꾸밈(글꼴, 낮/밤 연출, 모바일 아래 창)은 아직 하지 않았습니다. 디자인 다듬기에 들어가기 전에 **동작·데이터·보안 쪽 검수**를 부탁드립니다.

## 대상

- 저장소: https://github.com/huynsolm/dashboard (공개)
- 브랜치: `claude/bold-mccarthy-pqbsjw`
- 범위: 커밋 `93c3e70` 이후 전부 (`git log 93c3e70..claude/bold-mccarthy-pqbsjw`, 커밋 8개)
  - `93c3e70`까지는 계획서이고, 그 앞은 이미 검수가 끝난 1단계 코드입니다(`main` = `f21c8a3`).
- 서버 배포와 `main` 병합은 아직 하지 않았습니다.

## 먼저 읽을 문서

| 문서 | 내용 |
|---|---|
| `docs/superpowers/specs/2026-12-17-ai-office-design.md` | 오피스 설계서 (승인본, 검수자 수정 반영) |
| `docs/superpowers/plans/2026-12-17-ai-office.md` | 실행 계획 (Task 1~9, Global Constraints, Review Focus) |
| 이 문서의 "계획과 다르게 정한 것" | 구현 중 내린 결정 |

## 실행 방법

Node 22가 필요합니다.

```bash
git clone -b claude/bold-mccarthy-pqbsjw https://github.com/huynsolm/dashboard.git && cd dashboard && npm ci
```

```bash
npm test
```

기대값: 서버 179개, 화면 76개 테스트 통과.

화면을 직접 보려면 1단계와 같은 방법으로 서버를 띄우고 로그인한 뒤 `http://127.0.0.1:3080/?demo=1`을 엽니다.

```bash
npm run build && DATA_DIR=./data BACKUP_DIR=./backups COOKIE_SECURE=false PORT=3080 node server/dist/main.js
```

```bash
printf 'review-password-1\nreview-password-1\n' | DATA_DIR=./data node server/dist/auth/cli.js set-password && DATA_DIR=./data node server/dist/auth/cli.js setup-totp
```

빈 DB에서는 실제 데이터가 없으므로 모든 자동 수집 도구가 "미연결"(빈 의자)로 보이는 것이 정상입니다. 움직임은 미리보기 스위치나 `?demo=1`로 확인합니다.

## 무엇이 바뀌었나

| 커밋 | 내용 | 주요 파일 |
|---|---|---|
| `485cee1` | 읽기 전용 `GET /api/office`. 세션별 자리, 연결 상태, 나를 기다리는 업무(충돌 포함), KST 요약 | `server/src/office/*`, `server/src/tasks/board.ts`(`todayTodos` 분리) |
| `3deea65` | 실시간 연결 훅 `useLive`를 보드와 오피스가 같이 씀. 오피스 타입·훅 | `web/src/useLive.ts`, `useOffice.ts`, `useBoard.ts` |
| `68965d2` | 순수 규칙: 층, 포즈, 접기(+N), 이름 #n, 경과 시간, 세션 묶기, 보기 기억 | `web/src/office/model.ts` |
| `12bc996` | 미리보기 고정 시나리오(서버 호출 없음, example.com, demo-* 이름) | `web/src/office/demo.ts` |
| `69411b0` | 픽셀 스프라이트(SVG, 직접 그림), 층·책상·위쪽 막대·기다리는 업무 바·미리보기 띠, 모션 규칙 | `web/src/office/{sprites,Desk,Floor,TopBar,WaitingBar}.tsx`, `pages/Office.tsx` |
| `b5f82e2` | 상세 패널(기존 `GET /api/tasks/:id`), 실시간 세션 패널 | `web/src/office/{DetailPanel,SessionPanel}.tsx` |
| `bb2f4ee` | `/` = 오피스, `/board` = 기존 홈, 메뉴 "오피스", 보기 기억 규칙 | `web/src/App.tsx`, `pages/Home.tsx` |
| `8d00b3b` | 모바일 세로 쌓기, 자리 폭 | `web/src/office/office.css` |

DB 마이그레이션, 새 SSE 이벤트 종류, 새 런타임 라이브러리는 없습니다.

## 꼭 봐 주셨으면 하는 것 (계획서 Review Focus)

1. 같은 업무가 여러 자리에 나오거나, 보관(archived)한 업무가 자리에 남는지. 기대: 자리는 세션당 하나, 업무는 그 세션의 최신 비보관 업무.
2. 끝난 세션의 미완료 업무가 자리에서 사라지는지. 기대: "완료 확인 필요"로 자리를 지키고, 완료하면 빠짐.
3. 상세 패널이 열린 채 실시간 갱신이 오거나 업무가 사라질 때. 기대: 다시 받아 갱신하고, 404면 "이 업무는 더 이상 없습니다".
4. 아주 긴 프로젝트 이름·제목, 제목 없는 업무. 기대: 한 줄 말줄임, 제목 없으면 `작업 (브랜치)`.
5. 미리보기에서 진짜 링크가 열리거나 진짜 명령이 복사되는지. 기대: 버튼 비활성, 서버 호출 0회.

그 밖에 봐 주시면 좋은 것:

- **가짜 활동 금지:** 실제 데이터에서 타자 치는 모션은 `displayStatus === 'running'`일 때만 나오는지. 수동 도구(Gemini, ChatGPT)는 항상 휴식인지.
- **서버 부담:** `/api/office`는 SSE `board` 이벤트마다 다시 불립니다. 도구 수 × 세션 수만큼 작은 쿼리를 돕니다(세션별 최신 업무 1건). 열린 세션이 많아졌을 때 부담이 괜찮은지.
- **인증:** `/api/office`가 로그인 없이 401인지(테스트 있음).
- **모션:** `prefers-reduced-motion`이면 정지, 탭이 숨으면 애니메이션 정지(`paused`).
- **그림:** 캐릭터가 유명 캐릭터를 닮지 않았는지(`web/src/office/sprites.ts`의 문자 격자).

## 계획과 다르게 정한 것

| # | 결정 | 이유 | 틀렸을 때 비용 |
|---|---|---|---|
| 1 | 수동 도구 자리는 업무 상태와 상관없이 위쪽 개수에서 "휴식"으로 센다. '나를 기다리는 업무'에는 그대로 나온다 | 설계서 "수동 도구는 항상 휴식" | 수동 업무가 승인 대기여도 대기 숫자에 안 잡힘 |
| 2 | 수동 도구에 보여 줄 업무 = 24시간 안 최신 비보관 업무(출처 구분 없음) | 수동 도구에는 원래 직접 만든 업무만 생김 | 수동 도구에 자동 수집 업무가 보일 수 있음 |
| 3 | 다른 층과의 충돌은 "그 층에 충돌 자리가 하나뿐"이면 ⇄ 배지 | `OfficeTask`에 저장소 주소가 없어 정확한 짝을 모름 | 짝을 잘못 이을 수 있음(배지 자체는 맞음) |
| 4 | 스프라이트는 16×16 격자를 2배로 그림 | 설계서는 24 또는 32 | 픽셀이 조금 굵음 |
| 5 | 경과 시간에 "방금 시작", "방금", "N시간 전" 추가 | 계획서는 세 값만 정함 | 문구만 다름 |
| 6 | `useLive`에 `enabled` 인자 추가 | 미리보기 중 SSE를 끄기 위해 | 없음 |
| 7 | 상세 패널은 오피스 데이터가 갱신될 때마다 다시 받음 | 설계서 "열려 있는 동안 갱신이 오면 다시 받음" | 열려 있는 동안 갱신마다 요청 1회 |
| 8 | 첫 진입 보기 복원은 `App` 첫 렌더에서 한 번(`replaceState`) | 테스트하기 쉽고 한 번만 실행됨 | 없음 |
| 9 | 프로젝트 삭제 후에는 `/board`로 이동(업무 삭제는 그대로 `/`) | 프로젝트 카드가 보드에 있음 | 이동 위치만 다름 |
| 10 | 1F 대표실에 "BINY" 캐릭터(왕관) | 설계서 "내 캐릭터" | 없음 |

## 아직 하지 않은 것 (다음 단계)

- Task 8: 다크 관제실 꾸밈, 낮/밤 창문, 작업 중 모니터 불빛, Pretendard·픽셀 글꼴, 모바일에서 세션 목록·상세를 아래에서 올라오는 창으로
- Task 9: 정리 문서, 최종 검토
- getdesign 연결 후 바깥 UI 다듬기

## 답변 형식

1단계와 같은 형식으로 부탁드립니다.

- 결론: `배포해도 됨` / `고친 뒤 배포` / `다시 설계`
- 문제마다: 번호(예: `O1-01`), 심각도(높음/중간/낮음), 파일:줄, 무엇이 문제인지, 재현 방법, 고치는 방법 제안
