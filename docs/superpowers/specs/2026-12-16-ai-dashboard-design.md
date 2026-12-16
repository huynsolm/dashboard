# BINY AI Command Center 설계서

- 작성일: 2026-12-16 (v2: 실제 운영 환경, Codex·Antigravity 검토 의견 반영)
- 상태: 방향 승인됨, 세부 내용 사용자 검토 중

## 1. 목적

집과 회사의 Windows PC, 그리고 Hostinger 서버에서 여러 AI(7종)를 함께 쓰는 사람이 **지금 어떤 AI가 어떤 프로젝트에서 무슨 일을 하고 있는지** 한 화면에서 보고, 클릭 한 번으로 해당 작업·저장소·결과물로 넘어가기 위한 개인용 AI 업무 관제센터입니다. 승인 요청·오류·완료는 Telegram과 Slack으로 알려주고, 매일 아침 전날 업무 보고서를 보냅니다.

구독료 관리와 서버 상태는 보조 화면입니다.

## 2. 목표 / 비목표 / 실패 조건

**목표**
- 프로젝트별 AI 작업 현황: 도구, 하는 일, 상태, 마지막 업데이트, 기기, 결과 링크, 작업 이력
- 승인 대기·오류·작업 충돌을 눈에 띄게 표시하고 알림으로 보냄
- 내 프로젝트 허브: 저장소·배포·문서·AI 세션으로 바로 이동
- 자동 수집과 수동 입력을 항상 구분해 표시
- 서버 CPU·RAM·디스크·서비스 상태 확인
- 구독 비용을 결제 주기·이용 상태·통화별로 관리, 결제 기록으로 월별 지출
- 매일 09:00(한국 시간) 전날 업무 보고서를 Telegram·Slack으로 발송

**비목표 (v1에서 하지 않음)**
- 여러 사람이 함께 쓰는 기능 (사용자 1명)
- 대시보드에서 AI에게 업무를 지시·분배하는 기능 (구조만 확장 가능하게 준비, 12절)
- 결제 연동, 구독형 서비스(ChatGPT Plus 등) 사용량 자동 조회, Admin API 사용량 집계
- 서버에서 root가 아닌 대시보드가 볼 수 없는 프로세스별 자원 사용량 (컨테이너 단위만)

**실패 조건 (동작하더라도 실패로 보는 것)**
- 끝난 작업이 계속 "실행 중"으로 남아 화면을 믿을 수 없게 되는 것
- 프롬프트 원문, 코드, 에이전트 인증 정보가 서버에 쌓이는 것
- 설치·연동 과정에서 기존 Hermes·OpenClaw·Telegram·Slack·프록시 설정이 깨지는 것
- 보고 스크립트 때문에 AI 도구가 느려지거나 멈추는 것
- 집/회사 PC 설치가 번거로워 결국 안 쓰게 되는 것

## 3. 운영 환경

| 항목 | 내용 |
|---|---|
| 서버 | Hostinger VPS KVM 2 (Ubuntu), 현재 root로 운영 중 |
| 도메인 | `biny.cloud`, 대시보드 주소 `ai.biny.cloud` |
| 서버에서 도는 AI | Hermes, OpenClaw (설치 상태는 0단계에서 확인) |
| 사용자 PC | Windows (집, 회사) |
| AI 7종 | Claude, Codex, Antigravity, Gemini, ChatGPT, Hermes, OpenClaw |
| 알림 | Telegram, Slack |

## 4. 기존 서버 보호 원칙

서버를 바꾸기 전에 **0단계 서버 조사**를 먼저 한다. 조사는 읽기 전용 스크립트(`scripts/survey-server.sh`)로 하고, 사용자가 서버에서 직접 실행해 결과를 전달한다. 이 스크립트는 아무것도 설치·변경하지 않는다.

조사 항목: OS·자원(CPU·RAM·디스크·스왑), 열린 포트와 사용 프로세스, 프록시(Nginx·Caddy·Traefik) 존재와 설정 위치, Docker·Compose 버전과 실행 중인 컨테이너·네트워크, systemd 서비스와 cron 작업, Hermes·OpenClaw 설치 위치·실행 방식·설정 파일 위치(내용은 읽지 않음), `ai.biny.cloud` DNS 상태.

설치 원칙:
- 대시보드는 Docker 컨테이너 안에서 **root가 아닌 사용자(UID 1000)**로 실행. 서버에는 전용 계정 `biny-ai`와 전용 폴더 `/opt/biny-ai`를 만든다.
- 앱 포트는 `127.0.0.1:3080`에만 연다. 외부 노출은 **기존 프록시를 재사용**해 `ai.biny.cloud`만 추가한다. 프록시가 없을 때만 Caddy를 새로 띄운다.
- 기존 설정 파일을 고칠 때는 먼저 날짜가 붙은 백업을 만들고, 되돌리는 절차를 배포 문서에 적어 둔다.
- Docker 관리 소켓은 대시보드에 직접 연결하지 않는다. 컨테이너 상태가 필요하면 읽기 전용 소켓 프록시(`CONTAINERS=1`만 허용)를 내부 네트워크에만 둔다.
- 기존 Telegram 봇과 Slack 연동은 건드리지 않고, 대시보드 전용 봇과 전용 Slack 웹훅을 새로 만든다.
- 메모리 제한: 대시보드 컨테이너 384MB (0단계 조사 결과로 조정).

## 5. AI 7종 연동 범위

| AI | 실행 위치 | 연동 방법 | 확인 상태 |
|---|---|---|---|
| Claude Code | Windows | hook(command)이 보고 스크립트 호출 | 공식 문서 확인 |
| Claude Code (클라우드 세션) | 클라우드 | GitHub 브랜치·PR 수집 | 클라우드 hook은 기대하지 않음 |
| Codex CLI | Windows | `$CODEX_HOME/hooks.json` command hook | 공식 문서 확인 (`SessionStart`, `SessionEnd`, `PreToolUse` 등) |
| Codex (클라우드 작업) | 클라우드 | GitHub 브랜치·PR 수집 | — |
| Antigravity | Windows | `~/.gemini/config/hooks.json` command hook | 공식 문서 확인 (Antigravity 검토 의견) |
| Gemini | Windows | Gemini CLI를 쓰면 hook 연동 시도, 웹앱이면 수동 | **미확인 → 2단계에서 확인** |
| ChatGPT | 웹/앱 | 공개 hook 없음. 서비스 목록·비용·수동 할 일만 | 자동 수집 불가 |
| Hermes | 서버 | 자체 hook/로그/예약 작업에서 수집 | **미확인 → 0단계 조사 후 결정** |
| OpenClaw | 서버 | 자체 hook/게이트웨이/예약 작업에서 수집 | **미확인 → 0단계 조사 후 결정** |

Hermes와 OpenClaw는 서버 안에서 대시보드로 직접 신호를 보내는 방식(도구 자체 hook → `http://127.0.0.1:3080/api/events`)을 우선한다. 대시보드가 root 파일을 읽는 방식은 쓰지 않는다.

## 6. 화면 구성

모든 화면은 한국어, 모바일 대응, 다크 모드(시스템 설정 따름 + 수동 전환). 화면은 SSE로 실시간 갱신하고, 승인 대기가 있으면 브라우저 탭 제목에 `(1) 승인 대기`처럼 표시한다.

### 6.1 작업 현황 (첫 화면)

```
┌ 프로젝트: dashboard ─────────────────────────────────┐
│ [저장소] [배포] [문서]                                  │
│ ● Claude Code  계획서 작성 중     10분 전 · 자동 · 집    │
│ ⚠ Codex        승인 대기          2분 전 · 자동 · 회사   │
│ ⇄ 충돌 주의: Claude Code·Codex가 같은 브랜치에서 작업 중 │
│ ✓ Codex        PR #3 생성        어제 · GitHub → [PR]   │
│ ✎ 내 할 일      도메인 구매                 · 수동        │
└───────────────────────────────────────────────────────┘
```

- 정렬: 승인 대기·오류 > 실행 중 > 응답 대기 > 나머지.
- 작업 줄 클릭: 결과 링크(PR, 세션 URL)로 이동. 없으면 작업 상세(이벤트 이력).
- 작업별 버튼: 완료 처리, 숨기기(보관).
- 필터: 진행 중만/전체, 도구, 기기.
- 프로젝트에 연결되지 않은 작업은 "미분류" 카드에서 프로젝트를 지정한다(지정하면 그 저장소 주소가 프로젝트에 추가된다).

### 6.2 프로젝트 관리
프로젝트 이름, 설명, git 원격 주소(여러 개), 링크(이름·URL 자유), 상태(진행/보류/완료), 프롬프트 제목 허용 여부(기본 꺼짐), 수동 할 일(제목, 상태, 링크).

### 6.3 AI 서비스
이름, 종류(코딩 에이전트/채팅/서버 에이전트/API), 역할(자유 입력, 기본값은 아래), 실행 바로가기, 결제·해지 페이지 링크, 최근 작업 수.

기본 역할: Claude 기획·설계·문서 / Codex 개발·테스트·리뷰 / Antigravity UI·프론트엔드 / Gemini 조사·분석 / ChatGPT 아이디어·업무 지원 / Hermes 자율·반복 작업 / OpenClaw 자동화·메신저 연동.

### 6.4 비용 관리
- 구독: 서비스, 요금제, 결제 주기(월간/연간/없음), 이용 상태(무료/체험/유료), 통화, 정가, 다음 결제일, 체험 종료일, 유지 여부(유지/고민 중/해지 예정).
- 결제 기록: 날짜, 금액, 통화, 실제 원화 청구액(세금·수수료 포함). 일괄 세율 없음.
- 요약: 이번 달 예상 지출(연간은 월 환산), 7일 내 결제·체험 종료(체험 종료 강조), 정리 검토 중인 월 지출. 월별 지출 그래프(결제 기록 기반, 원화 청구액 없으면 수동 기준 환율로 환산).

### 6.5 서버 상태
CPU·RAM·디스크 사용률(1분 간격 수집, 7일 보관), 컨테이너 실행 상태, 등록한 서비스(Hermes·OpenClaw 등)의 상태 확인(HTTP 주소 또는 TCP 포트), 마지막 재부팅 시각, 마지막 자동 백업 결과.

경고 기준: CPU 90% 이상 10분 지속, RAM 90% 이상, 디스크 85% 이상, 서비스 상태 확인 2회 연속 실패.

### 6.6 설정
기기 관리(토큰 발급·폐기, 기기별 프롬프트 제목 허용), 알림 채널과 종류별 수신 설정, GitHub 저장소 목록, 기준 환율, 백업 내보내기/불러오기, 로그인 비밀번호·2단계 인증.

## 7. 자동 수집

```
[집/회사 Windows] Claude Code · Codex · Antigravity · (Gemini CLI)
      └─ hook → aidash-report ─(HTTPS, 기기 토큰)─┐
[서버] Hermes · OpenClaw ─(127.0.0.1)──────────────┼─► POST /api/events ─► SQLite
GitHub API ◄─ 10분마다 수집 ─────────────────────────┘
```

### 7.1 보고 스크립트 `aidash-report` (Windows)
- Node.js 단일 파일. 설치 시 `node.exe` 절대 경로를 hook 설정에 기록(경로 공백 처리).
- 작업 폴더는 **프로세스의 현재 폴더가 아니라 hook이 stdin으로 준 `cwd` 또는 `workspacePaths[0]`**을 쓴다. 그 폴더에서 `git -C <폴더>`로 원격 주소와 브랜치를 읽는다.
- AI 도구를 막지 않는다: stdin을 읽고 전송할 내용을 만든 뒤 **전송은 분리된 백그라운드 프로세스에 맡기고 즉시 종료**한다. stdout에는 `{}`만 출력한다(Antigravity는 stdout을 JSON으로 파싱).
- 전송 실패 시 로컬 대기열 파일에 쌓고 다음 호출 때 재전송(최대 500건, 오래된 것부터 버림).
- 전송 필드만 허용 목록으로: 도구, 이벤트 이름, 세션 ID, git 원격 주소, 브랜치, 시각, (허용 시) 제목, Antigravity의 `terminationReason`. 프롬프트 전문·코드·도구 입출력·인증 정보는 절대 보내지 않는다.
- Antigravity는 호출이 잦으므로 `PreInvocation`은 `invocationNum === 0`일 때만 보낸다.

### 7.2 상태 판정 (서버 한곳의 대응표)

| 상태 | 표시 | 들어오는 경우 |
|---|---|---|
| `running` | 실행 중 | 세션 시작, 프롬프트 제출, 첫 호출 |
| `waiting` | 응답 대기 | 턴 종료(`Stop`, 정상 종료 사유) |
| `approval` | 승인 대기 | 권한 요청 알림 |
| `error` | 오류 | `StopFailure`, `terminationReason=ERROR` |
| `canceled` | 중단 | `terminationReason=USER_CANCELED` |
| `ended` | 종료 | `SessionEnd` |
| `done` | 완료 | 사용자가 완료 처리 |
| (계산) | 확인 필요 | `running`/`waiting`/`approval`인데 마지막 이벤트 후 3시간 무소식 |

도구별 이벤트 이름 → 상태 대응은 서버 코드 한 파일에 둔다(보고 스크립트 재설치 없이 고칠 수 있게).

### 7.3 작업 묶기와 충돌 감지
- hook 작업의 고유 키는 `(도구, 세션 ID)`. 이벤트가 올 때마다 브랜치를 최신 값으로 갱신.
- 프로젝트 연결은 정규화한 git 원격 주소로 (`git@github.com:a/b.git` = `https://github.com/a/b`).
- GitHub PR·브랜치와 hook 작업은 **기본 브랜치(`main`, `master`, 저장소 기본 브랜치)를 제외한** 같은 저장소·같은 브랜치일 때만 묶는다.
- **충돌 감지**: 같은 프로젝트·같은 브랜치에서 서로 다른 세션 2개 이상이 `running`/`waiting`/`approval`이면 해당 작업들에 충돌 표시 + 알림.

### 7.4 프롬프트 제목
- 기본은 **보내지 않음**. 기기 설정(설치 시 선택, 기본 꺼짐)과 프로젝트 설정(기본 꺼짐)이 **둘 다 켜져 있을 때만** 첫 프롬프트 첫 줄 80자를 제목으로 저장. 아니면 "작업 (브랜치명)".
- 기기 설정이 꺼져 있으면 스크립트가 아예 보내지 않는다. 프로젝트 설정은 서버에서 적용(기기가 켜져 있으면 전송은 되지만 저장 전에 버림).

### 7.5 GitHub 수집
등록 저장소의 열린 PR과 최근 7일 브랜치를 10분마다 가져온다. 브랜치 접두어(`claude/`, `codex/` 등, 설정 가능)로 도구를 추정한다. hook 없이 GitHub에서만 보이는 작업도 "자동(GitHub)"으로 표시.

## 8. 알림

- 채널: Telegram(전용 봇 토큰 + chat ID), Slack(전용 Incoming Webhook). 각각 켜고 끌 수 있고 종류별로 받을지 정한다.
- 기본 수신표:

| 종류 | Telegram | Slack |
|---|:---:|:---:|
| 작업 시작 | | ✅ |
| 작업 완료(응답 대기·종료) | ✅ | ✅ |
| 승인 요청 | ✅ | ✅ |
| 오류 | ✅ | ✅ |
| 작업 충돌 | ✅ | ✅ |
| GitHub PR 생성 | | ✅ |
| 서버 경고 | ✅ | ✅ |
| 결제·체험 종료 임박(3일 전) | ✅ | |
| 일일 보고서 | ✅ | ✅ |

- 같은 작업·같은 종류 알림은 10분 안에 한 번만(중복 방지). 발송 실패는 기록하고 대시보드에 표시.

### 8.1 일일 보고서
- 매일 09:00 Asia/Seoul, 전날 00:00~24:00(KST) 집계: AI별 완료 건수, 완료·진행 중·확인 필요·오류 합계, 이번 달 AI 비용, 서버 CPU·RAM·디스크, 대시보드 링크.
- 서버가 09:00에 꺼져 있었으면 다시 켜질 때 그날 보고서를 보낸다(발송 기록으로 중복 방지).

## 9. 보안

- HTTPS(`ai.biny.cloud`), 비밀번호 + **TOTP 2단계 인증**(복구 코드 8개), HTTPS 전용 세션 쿠키 14일, 로그인 실패 15분에 5회 제한.
- 이벤트 수신은 기기 토큰(`Authorization: Bearer`)으로만. 토큰은 발급 시 한 번만 보여주고 SHA-256 해시로 저장. 서버 안의 Hermes·OpenClaw도 각자 토큰을 쓴다.
- GitHub 토큰, Telegram 봇 토큰, Slack 웹훅 주소는 서버 환경 변수 파일(`/opt/biny-ai/.env`, 권한 600)에만 두고 브라우저로 내려보내지 않는다.
- JSON 백업에는 비밀번호 해시, TOTP 비밀값, 기기 토큰 해시, 환경 변수 값을 넣지 않는다.

## 10. 백업과 복원

- 매일 03:00 KST SQLite 온라인 백업(`.backup`) → `/opt/biny-ai/backups`, 14일 보관. 결과를 서버 상태 화면과 알림에 반영.
- JSON 내보내기/불러오기: 불러오기는 **현재 데이터를 자동 백업한 뒤 전체 교체**(병합 없음). 비밀값은 포함되지 않으므로 복원 후 기기 토큰은 다시 발급.
- 복원 절차(백업 파일로 DB 교체)는 배포 문서에 적는다.

## 11. 기술 선택 (빌더 판단, KVM 2 자원 고려)

- 서버: Node.js 22 + TypeScript + Fastify, DB는 better-sqlite3 (WAL 모드, `busy_timeout=5000`). Next.js보다 메모리가 적다.
- 화면: Vite + React + TypeScript, 빌드 결과를 Fastify가 정적 파일로 제공.
- 테스트: Vitest.
- 배포: Docker Compose 1개 서비스(+ 필요 시 읽기 전용 소켓 프록시).
- 보고 스크립트·설치: Node.js 단일 파일 + PowerShell 설치/제거 스크립트. 기존 hook 설정은 **병합**하고(덮어쓰지 않음), 추가한 항목에 표식을 남겨 제거 시 그 항목만 지운다. 고치기 전 원본을 백업.

## 12. 향후 확장: AI에게 업무 지시·분배

v1에서는 구현하지 않고 자리만 만든다.
- `commands` 테이블(대상 AI, 프로젝트, 지시 내용, 상태, 결과 작업 ID)
- 어댑터 인터페이스 `AgentAdapter { tool; canDispatch(): boolean; dispatch(command): Promise<DispatchResult> }`. 도구별 수집 코드도 같은 어댑터 폴더에 둔다.
- 후보 경로: Hermes·OpenClaw(서버 내 API/메신저), Claude Code·Codex(클라우드 작업 생성 API 또는 GitHub 이슈 할당).

## 13. 단계

0. 서버 조사(읽기 전용) + 미확인 연동(Gemini·Hermes·OpenClaw) 확인
1. 코어 서버: 로그인·2단계 인증, 프로젝트·서비스·기기, 이벤트 수신, 상태 판정, 충돌 감지, 실시간 화면, 백업, 배포
2. Windows 보고 스크립트와 PowerShell 설치/제거, Claude Code·Codex·Antigravity(·Gemini CLI) 연동
3. GitHub 수집과 작업 묶기
4. 서버 에이전트(Hermes·OpenClaw) 연동 + 서버 상태 모니터링
5. 알림(Telegram·Slack)과 일일 보고서
6. 비용 관리
7. (향후) 업무 지시·분배

## 14. 빌더에게 맡기는 것
화면 세부 디자인, 도구별 hook 설정의 정확한 형식(각 공식 문서 기준), 재전송 대기열 구현, 그래프 라이브러리.

## 참고 문서
- Claude Code hooks: https://code.claude.com/docs/en/hooks
- Codex hooks: https://developers.openai.com/codex/hooks
- Antigravity hooks: https://antigravity.google/docs/hooks.md
- Antigravity hook 버그 보고: https://discuss.ai.google.dev/t/stop-and-posttooluse-hooks-in-agents-hooks-json-never-fire-antigravity-ide-1-107-0-windows/178288
