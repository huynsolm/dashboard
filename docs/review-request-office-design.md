# 1.5단계 "AI 오피스" 디자인 검수 요청 (4차, Codex · Antigravity)

1~3차에서 동작·데이터·보안 검수를 마친 뒤, **디자인 다듬기(Task 8)와 마무리(Task 9)**를 했습니다. 이번에는 그 두 커밋을 봐 주세요.

## 대상

- 저장소: https://github.com/huynsolm/dashboard (공개)
- 브랜치: `claude/bold-mccarthy-pqbsjw`. 사용자 승인으로 `main`에도 병합했습니다(`main` = `1d58dbe`).
- 범위: `git log 5158d9d..1d58dbe` (커밋 2개)
  - `06c56c0` Office visual design: night/day office, furniture, glow, fonts, mobile
  - `1d58dbe` Stage 1.5 office implementation notes
  - `5158d9d`까지는 3차 검수에서 확인이 끝났습니다.
- 서버 배포는 아직 하지 않았습니다. `main` 푸시로 GHCR 이미지 빌드가 돌았습니다.

## 실행 방법

Node 22가 필요합니다.

```bash
git clone -b claude/bold-mccarthy-pqbsjw https://github.com/huynsolm/dashboard.git && cd dashboard && npm ci
```

```bash
npm test && npm run build
```

기대값: 서버 183개, 화면 93개 테스트 통과. 빌드 통과.

화면은 로그인 없이 볼 수 없으므로, 1단계와 같은 방법으로 서버를 띄우고 로그인한 뒤 `http://127.0.0.1:3080/?demo=1`을 엽니다(미리보기 데이터, 서버 호출 없음). 오른쪽 위 "라이트/다크"로 낮·밤을 바꿉니다. 모바일은 브라우저 개발자 도구에서 390×844로 봅니다.

```bash
DATA_DIR=./data BACKUP_DIR=./backups COOKIE_SECURE=false PORT=3080 node server/dist/main.js
```

```bash
printf 'review-password-1\nreview-password-1\n' | DATA_DIR=./data node server/dist/auth/cli.js set-password && DATA_DIR=./data node server/dist/auth/cli.js setup-totp
```

## 무엇이 바뀌었나

| 영역 | 내용 | 파일 |
|---|---|---|
| 글꼴 | Pretendard 동적 서브셋(92개 woff2), Silkscreen(제목 "BINY AI OFFICE"만). 모두 저장소 안 정적 파일, OFL 라이선스 동봉. 합계 3,036,868바이트(2.90MiB) | `web/public/fonts/**`, `web/index.html`, `web/src/theme.css` |
| 낮·밤 | 다크 = 밤 사무실(창문에 달·별), 라이트 = 낮(해·구름). `--o-*` CSS 변수 두 벌 | `web/src/office/office.css`, `sprites.ts` |
| 층 | 왼쪽에 층 번호 칸, 벽·바닥선·창문·소품(책장, 화분, 정수기). 화분은 흔들림 3프레임 | `Floor.tsx`, `office.css`, `sprites.ts` |
| 자리 | 작업 중이면 캐릭터 뒤 빛, 모니터 켜짐. 카드 테두리 색은 상태별. 스프라이트는 정수 배(80/32/64/48px) | `office.css` |
| 위쪽 막대 | 상태 칩을 "작업 4"처럼 붙여 표시(전역 `.num { width: 5rem }`을 오피스 안에서 해제) | `office.css` |
| 세션 목록 | `SessionList`를 분리해 오른쪽 패널과 모바일 아래 창이 같이 씀. 모바일에서는 "세션 목록" 버튼으로 엶(Esc·바깥 누르면 닫힘, 고르면 상세로 넘어감) | `SessionPanel.tsx`, `pages/Office.tsx` |
| 기다리는 업무 | 머리글 버튼으로 접고 펼침(`aria-expanded`). 모바일에서는 하단 메뉴 위에 고정, 최대 높이 45vh | `WaitingBar.tsx`, `office.css` |
| 문서 | "Stage 1.5 office" 결정 목록 | `docs/stage1-implementation-notes.md` |

DB, API, SSE, 런타임 라이브러리는 바뀌지 않았습니다. `deploy/`도 그대로입니다.

## 꼭 봐 주셨으면 하는 것

1. **보안 정책(CSP)과 글꼴:** `default-src 'self'` 아래에서 글꼴이 막히지 않는지, 외부 CDN 요청이 없는지.
2. **글꼴 라이선스:** 동봉한 OFL 파일과 출처 표기가 충분한지.
3. **가독성·대비:** 다크·라이트 모두에서 상태 글자(작업 중, 승인 대기, 응답 대기, 방금 완료)와 칩 색이 잘 읽히는지.
4. **모바일:** 고정된 "나를 기다리는 업무"와 하단 메뉴가 자리 카드나 버튼을 가려 누를 수 없게 만드는 곳이 있는지. 층을 옆으로 밀어 볼 때 불편한 점.
5. **접근성:** 세션 목록 아래 창, 기다리는 업무 접기 버튼, 층 제목(`<span>`으로 나눔)이 화면 읽기 프로그램에서 자연스러운지.
6. **모션:** `prefers-reduced-motion`이면 빛·흔들림까지 멈추는지. 탭이 숨으면 정지하는지.
7. **그림:** 낮·밤 창문, 소품이 유명 작품을 닮지 않았는지.
8. **성능:** 글꼴과 CSS가 첫 화면을 눈에 띄게 늦추지 않는지(빌드: CSS 약 23kB, JS 약 287kB).

## 디자인 단계에서 정한 것

| 결정 | 이유 | 틀렸을 때 비용 |
|---|---|---|
| Pretendard 서브셋을 넣음(2.90MiB) | 계획 한도 3MB 안. 한글 화면 품질 | 첫 방문 시 글꼴 내려받기. 넘치면 시스템 글꼴로 되돌림 |
| 픽셀 글꼴은 제목에만 | Silkscreen 숫자 4·2가 한글 자모처럼 읽힘 | 픽셀 느낌이 조금 줄어듦 |
| 스프라이트 정수 배 표시 | 픽셀이 흐려지지 않게 | 크기 선택 폭이 좁음 |
| 모바일 세션 목록은 버튼 + 아래 창 | 좁은 화면에서 층을 가리지 않게 | 한 번 더 눌러야 함 |
| 스크린샷 확인은 미리보기 데이터로만 | 미리보기는 서버 데이터가 필요 없음 | 실제 데이터에서 긴 이름·많은 자리 배치는 눈으로 확인하지 않음 |

## 알고 있는 작은 문제 (미룸)

- 세션 목록·상세 아래 창을 열어도 키보드 포커스가 창 안으로 옮겨 가지 않습니다.
- 모바일에서 "나를 기다리는 업무"는 펼친 상태로 시작하고, 접은 상태를 기억하지 않습니다.

## 답변 형식

```
판정: 배포해도 됨 / 고친 뒤 배포 / 다시 설계
지적:
- [번호] 심각도(높음/중간/낮음) — 파일:줄 — 무엇이 문제인지 — 어떻게 재현하는지
```

번호는 `D4-01`부터 써 주세요.
