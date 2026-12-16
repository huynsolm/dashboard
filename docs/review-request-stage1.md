# 1단계 코드 검수 요청 (Codex · Antigravity)

> **1차 검수 반영 결과는 [review-response-stage1.md](review-response-stage1.md)에 있습니다.** 재검수는 그 문서의 표를 기준으로 봐 주세요.

BINY AI Command Center 1단계(코어 서버 + 화면 + 배포 파일) 코드가 완성되었습니다. **실제 서버 배포 전에** 검수를 부탁드립니다.

## 대상

- 저장소: https://github.com/huynsolm/dashboard (공개)
- 브랜치: `claude/bold-mccarthy-pqbsjw`
- 1단계 코드 범위: 커밋 `a244a44` 이후 전부 (`git log a244a44..claude/bold-mccarthy-pqbsjw`)
  - 그 앞 커밋은 설계서·계획서·0단계 조사 문서입니다.
- 아직 `main` 브랜치가 없습니다. 검수가 끝나면 `main`을 만들어 병합할 예정입니다.

## 먼저 읽을 문서

| 문서 | 내용 |
|---|---|
| `docs/superpowers/specs/2026-12-16-ai-dashboard-design.md` | 설계서 v4 (기준) |
| `docs/superpowers/plans/2026-12-16-stage0-1-core.md` | 1단계 실행 계획 (Task 1~12, Global Constraints, Review Focus) |
| `docs/stage1-implementation-notes.md` | **구현 중 계획과 다르게 정한 것 36건**과 미뤄 둔 문제 |
| `docs/server-survey.md`, `docs/stage0-report.md` | 0단계 서버 조사 요약 (Hostinger KVM 2, nginx, Hermes·OpenClaw) |
| `deploy/README.md` | 서버 배포 순서와 되돌리기 |

## 실행 방법

Node 22가 필요합니다.

```bash
git clone -b claude/bold-mccarthy-pqbsjw https://github.com/huynsolm/dashboard.git && cd dashboard && npm ci
```

```bash
npm test
```

기대값: 서버 127개, 화면 12개 테스트 통과. 테스트는 `TZ=UTC`로 돌아가 KST 날짜 계산이 서버 시간대와 무관한지도 확인합니다.

화면까지 보려면:

```bash
npm run build && DATA_DIR=./data BACKUP_DIR=./backups COOKIE_SECURE=false PORT=3080 node server/dist/main.js
```

```bash
printf 'review-password-1\nreview-password-1\n' | DATA_DIR=./data node server/dist/auth/cli.js set-password && DATA_DIR=./data node server/dist/auth/cli.js setup-totp
```

`http://127.0.0.1:3080`에서 로그인합니다(인증 앱으로 QR 등록 또는 출력된 복구 코드 사용).

## 구조 한눈에

```
server/src/
  app.ts                 라우트 등록, trustProxy
  auth/                  비밀번호(argon2id), TOTP, 복구 코드, 로그인 세션, 실패 제한, 관리자 CLI
  events/mapping.ts      도구별 이벤트 → 종류 대응표 (한 파일)
  events/ingest.ts       이벤트 수신 규칙 1~7 (세션·업무·이벤트 분리, 중복·순서)
  tasks/                 화면용 상태, 충돌 계산, 홈 보드, 업무 API
  projects/remote.ts     git 원격 주소 정규화
  backup/                JSON 내보내기·불러오기, SQLite 백업
  live/                  SSE 실시간 갱신
  web.ts                 화면 파일 제공, 보안 헤더
  db/migrations/001_init.sql
web/src/                 React 화면 (홈, 프로젝트, 업무 상세, AI & 비용, 설정)
deploy/                  Dockerfile, docker-compose.yml, nginx/biny-ai.conf, README.md
.github/workflows/image.yml   테스트 → ghcr.io 이미지 빌드
```

## 꼭 봐 주셨으면 하는 것

### 1. 보안 (공개 URL에 올라갑니다)

- 로그인을 우회할 수 있는 경로가 있는지: `auth/routes.ts`의 `onRequest` 훅이 `/api/health`, `/api/login`, `/api/events`만 빼고 막습니다. 경로 표기 변형(대소문자, 인코딩, 슬래시)으로 빠져나갈 수 있는지.
- `/api/events`는 기기 토큰(Bearer)만 받고 로그인 쿠키로는 안 됩니다. 토큰은 SHA-256으로만 저장.
- 실패 제한이 실제 접속자 IP 기준인지: nginx → `127.0.0.1:3080` → 컨테이너 경로에서 `trustProxy: 'loopback, linklocal, uniquelocal'`와 `X-Forwarded-For` 조합이 맞는지, 위조 헤더로 제한을 피할 수 없는지.
- 프롬프트·도구 입력·인증 정보가 DB에 남지 않는지 (`events/schema.ts`에서 모르는 키는 버림).
- 원격 주소 안의 토큰(`https://ghp_xxx@github.com/...`)이 저장되지 않는지 (`projects/remote.ts`).
- 백업 JSON에 비밀번호 해시·TOTP 비밀·기기 토큰 해시가 빠지는지, 불러오기 때 SQL이 파일 내용으로 만들어지지 않는지 (`backup/importJson.ts`는 컬럼 이름을 테이블 정의에서만 가져옴).
- 쿠키 설정(httpOnly, SameSite=Lax, Secure), CSP 등 보안 헤더(`web.ts`), CSRF 위험.
- 화면에서 링크는 모두 `target="_blank" rel="noopener noreferrer"`, `javascript:` 주소는 서버에서 거부.

### 2. 데이터 규칙 (설계서 9~10절)

- 세션 시작은 업무를 만들지 않음, 응답 종료(`waiting`)는 완료가 아님, `done`은 사용자·PR 병합·서버 에이전트 완료만.
- 같은 `eventId`는 한 번만 반영, 늦게 도착한 이벤트는 기록만 하고 상태를 되돌리지 않음, 미래 시각은 현재 시각으로.
- 새 업무를 나누는 기준: **main에서 시작한 업무가 기능 브랜치로 옮겨 가면 같은 업무**, 기능 브랜치끼리 바뀔 때만 새 업무 (계획서의 문장과 예시가 달라 예시를 따랐습니다 — 이 해석이 맞는지 의견 부탁드립니다).
- 충돌은 저장하지 않고 조회할 때마다 계산 (`tasks/conflicts.ts`).
- KST 날짜 경계(`time.ts`)와 "오늘" 할 일 목록.

### 3. 기존 서버 보호 (Hostinger KVM 2)

- `deploy/docker-compose.yml`: 비root(1차 검수 후 전용 UID 10001), `mem_limit: 256m`, 힙 160MB, `127.0.0.1:3080`만 열림, 읽기 전용 파일 시스템, 권한 축소.
- `deploy/nginx/biny-ai.conf`: 새 파일 하나만 추가, SSE용 버퍼링 끔. 기존 14개 사이트에 영향이 없는지.
- `deploy/README.md`의 순서·백업·되돌리기·배포 전후 포트 비교가 충분한지.
- Dockerfile은 `npm ci --ignore-scripts`로 컴파일 없이 빌드합니다(better-sqlite3·argon2가 미리 빌드된 파일을 씀). 이 판단이 위험한지.

### 4. 화면 (Antigravity께 특히 부탁)

- 한국어 문구, 모바일(720px 미만 1열·하단 탭), 다크 모드.
- 홈에서 "최근 작업 이어서 하기 → 링크·명령 복사"가 바로 쓰기 편한지.
- 프로젝트 편집 화면의 링크 목록이 휴대폰에서 길어지는 문제(알고 있음) 개선 방향.

## 이미 알고 있는 것 (지적해 주셔도 좋지만 의도적으로 미룬 것)

- 도구 사용 이벤트(`other`)는 세션만 갱신해 3시간 넘게 도구만 쓰면 '확인 필요'로 보일 수 있음 → 2단계 실제 훅에서 재검토.
- TOTP 코드는 약 60초 안에 재사용 가능(실패 제한으로 무차별 대입은 막음).
- `pre-import-*.db`는 자동 삭제되지 않음.
- 화면 타입(`web/src/types.ts`)은 서버 응답을 손으로 옮긴 것.
- 캘린더·보고서·비용·Hermes/OpenClaw 수집은 3~6단계 범위.

## 답변 형식

아래처럼 적어 주시면 바로 반영하겠습니다.

```
[심각도] 치명 / 중요 / 사소
[위치] 파일:줄 (또는 문서 절)
[문제] 무엇이 잘못되는지
[재현] 어떤 입력·상황에서 어떻게 되는지
[제안] 고치는 방법 (있으면)
```

마지막에 **"배포해도 됨 / 고친 뒤 배포 / 배포 보류"** 중 하나로 의견을 주세요.
