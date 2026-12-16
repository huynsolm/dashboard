# 서버 조사 요약 (0단계)

- 조사일: 2026-12-16, `scripts/survey-server.sh` (읽기 전용) 결과 요약
- 원본은 커밋하지 않는다. 이 저장소는 공개 저장소이므로 IP, 열린 포트 전체 목록, 사이트 이름, 설정 내용, 메신저 전달 대상은 적지 않는다.

## 서버

| 항목 | 결과 |
|---|---|
| OS | Ubuntu 24.04.5 LTS, 가동 60일, 평균 부하 낮음(0.1 이하) |
| CPU | 2 vCPU (AMD EPYC) |
| 메모리 | 총 7.8GiB, 사용 4.3GiB, **사용 가능 약 3.5GiB**, **스왑 없음** |
| 디스크 | 96GB 중 68GB 사용(71%), 여유 29GB. Docker 이미지 약 8.6GB |
| 메모리를 많이 쓰는 것 | OpenClaw 게이트웨이 약 1.8GB(힙 상한 약 3.9GB로 설정됨), Hermes 약 0.6GB, n8n 약 0.4GB, Next.js 앱 여러 개(각 0.1GB 안팎) |

## 기존 구성

| 항목 | 결과 |
|---|---|
| 프록시 | **nginx** 사용 중(Caddy·Traefik 없음). 기존 사이트 14개, 인증서는 Certbot 관리 |
| 포트 3080 | **사용하지 않음** (충돌 없음) |
| Docker | 29.10 / Compose 5.8. 실행 중 컨테이너 1개(Hostinger OpenClaw 이미지), Compose 프로젝트 1개 |
| 프로세스 관리 | systemd 서비스 여러 개, PM2 2개(사용자별) |
| 데이터베이스 | PostgreSQL 16 (대시보드는 쓰지 않음, SQLite 사용) |
| 예약 작업 | root crontab 2개, `/etc/cron.d` 6개(Docker 이미지 정리 포함), systemd 타이머(Certbot 등) |
| 방화벽 | ufw 꺼짐 (Hostinger 패널 방화벽은 확인 안 함) |

## Hermes

| 항목 | 결과 |
|---|---|
| 설치 | `/root/.hermes` (root). `hermes` 명령은 PATH에 없음. 자체 Python 런타임으로 실행 |
| 실행 | root 프로세스, 게이트웨이가 127.0.0.1에서 수신. systemd 서비스로는 등록되어 있지 않음 |
| 예약 작업 | `/root/.hermes/cron/jobs.json`에 5개. 작업마다 `last_run_at`, `last_status`, `last_error`, `failure_streak`, `next_run_at`, `enabled`, `state`, `paused_at` 같은 필드가 있음 → **설정을 바꾸지 않고 읽어서 상태 수집 가능** |
| 실행 결과 | `/root/.hermes/cron/output/` (6개 항목, 최근 변경 2026-12-16) |
| 기존 설정 백업 | Hermes가 자체적으로 `config.yaml`·`.env` 백업을 만들고 있음 |

## OpenClaw

| 항목 | 결과 |
|---|---|
| 설치 | 두 가지가 있음: ① 서버에 직접 설치(`/usr/bin/openclaw`, 2026.11.5, root의 systemd 사용자 서비스) ② Hostinger OpenClaw Docker 컨테이너 |
| 게이트웨이 | ①이 127.0.0.1:18789(루프백 전용)에서 실행 중, 연결 확인 정상 |
| 예약 작업 | ①에 6개(30분 하트비트, 아침 브리핑, 주간 리포트 등). 결과는 Telegram·Slack으로 전달 중 |
| 예약 작업 저장 | SQLite(`/root/.openclaw/state/openclaw.sqlite`). 예전 파일 방식(`cron/runs`)은 2026-06 이후 갱신 없음 |
| hook | 내장 hook 5개 사용 중(부팅, 명령 로그, 세션 메모리 등) |
| CLI 응답 속도 | `openclaw status`가 20초 안에 끝나지 않음 → 수집기가 CLI를 자주 부르면 부담. `cron list`·`gateway status`는 정상 응답 |

## 1단계 결정

| 결정 | 내용 | 근거 |
|---|---|---|
| 프록시 | 기존 nginx 재사용. `/etc/nginx/sites-available/biny-ai` 새 파일 + `sites-enabled` 링크 1개 추가, `nginx -t` 통과 후 reload. 인증서는 `certbot --nginx -d ai.biny.cloud`(새 파일에만 적용) | nginx 사용 중, 기존 14개 사이트 파일은 손대지 않음 |
| 포트 | `127.0.0.1:3080` | 사용 중 아님 |
| 메모리 제한 | **256MB** (Node 힙 160MB) — 계획의 384MB에서 낮춤 | 사용 가능 3.5GiB, 스왑 없음, OpenClaw 힙 상한이 커서 여유를 남김 |
| 이미지 빌드 | 서버에서 빌드하지 않고 GitHub Actions에서 빌드해 받아 옴 | 빌드 중 메모리 0.5~1GB 사용 방지 |
| Docker 이미지 정리 | 기존 정리 작업이 대시보드 이미지를 지우지 않는지 배포 때 확인(실행 중인 컨테이너의 이미지는 지워지지 않음) | `/etc/cron.d`의 이미지 정리 작업 |
| 대시보드 예약 시각 | 백업 03:00 KST, 저녁 보고서 22:00 KST, 최종 집계 00:05 KST | 기존 예약 작업과 겹치지 않음 |
| 3단계 Hermes 수집 | `jobs.json`의 상태 필드만 읽기(작업 지시문 `prompt` 등은 읽지 않음), 1분 간격 | 설정 무변경 |
| 3단계 OpenClaw 수집 | 서버에 직접 설치된 ①을 대상으로, 예약 작업 저장소를 **읽기 전용**으로 열어 실행 결과 수집. CLI는 `cron list`만 15분 간격 | `status` CLI가 느림 |
