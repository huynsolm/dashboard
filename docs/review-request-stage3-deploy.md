# 3단계 "오늘 / 보고서" 배포 지시서 검수 요청

저장소 `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`.
검수 대상: `docs/hermes-update-stage3.md` (서버 관리 에이전트 Hermes가 그대로 따라 하는 업데이트 절차).
비교 기준: 실제로 배포에 성공한 2단계 지시서 `docs/hermes-update-stage2.md`. 3단계 지시서는 이 문서의 구조와 명령을 그대로 쓰고 값만 바꿨습니다.

공개 저장소입니다. 검수 결과에도 서버 주소, IP, 포트 목록, 사이트 이름, 비밀값을 적지 말아 주세요.

## 배경

- 지금 서버에서 도는 버전은 2단계 이미지 `55734a7`입니다.
- 3단계 코드는 `main`의 `4c5733c`이고, GitHub Actions에서 테스트·이미지 빌드·스모크 테스트를 통과했습니다.
  - 이미지 digest `sha256:33b7652a458ce52e693c29d234afeb282e5218d7883c1d3187bbf791974294c7`
- 이번 업데이트에서 바뀌는 것은 이미지와 DB 구조뿐입니다. DB 구조는 `server/src/db/migrations/006_work_log.sql`이 표 6개와 인덱스를 **더하기만** 합니다.
- 배포 파일(`deploy/`), PC 보고 프로그램(`web/public/agent/`, `server/src/agent/`), CI 설정은 `55734a7` 이후 바뀌지 않았습니다(`git diff 55734a7 4c5733c -- deploy web/public/agent server/src/agent .github`가 비어 있음).

## 지시서 흐름

| 단계 | 하는 일 | 서버 변경 |
|---|---|---|
| 1 | 사전 확인, 기존 서비스 상태 기록 **[멈춤]** | 기록 파일만 |
| 2 | `.env` 백업, DB 백업(`backup-now`), 백업 사본 무결성·`max(version)=5` 확인 **[멈춤]** | 백업 파일 추가 |
| 3 | 새 이미지 pull·digest 확인 → `IMAGE_TAG` 한 줄 변경 → `up --pull never` → 상태 확인 | 컨테이너 교체 |
| 4 | HTTPS: 로그인 없는 API 9개 `401`, 출처 없는 `POST` `403`, 화면 `200`, PC 프로그램 해시 | 없음 |
| 5 | 기존 서비스(포트·프로세스·컨테이너·사이트) 전후 비교 | 없음 |
| 6 | 사용자 브라우저 확인 | 없음 |
| 되돌리기 A | 이미지만 `55734a7`로 | 컨테이너 교체 |
| 되돌리기 B | DB까지 업데이트 직전 백업으로 | DB 파일 덮어쓰기 |

## 특히 봐 주세요

1. **되돌리기 A가 정말 안전한가.** 이전 버전의 마이그레이션 실행기(`server/src/db/migrate.ts`)는 DB에 남은 006 기록을 무시하고, 새 표도 쓰지 않습니다. 업무 표의 외래 키(`work_items.project_id` → `projects` ON DELETE SET NULL, `work_item_tasks` → `tasks` ON DELETE CASCADE)가 이전 버전의 작업·프로젝트 삭제나 JSON 복원과 부딪히지 않는지 봐 주세요. 지시서는 "되돌린 상태에서 JSON 백업 가져오기를 하지 않는다"고만 적었습니다.
2. **되돌리기 B 명령.** `update-3-backup.txt` 첫 줄에서 백업 경로를 읽고, 경로 형식을 확인한 뒤 `down → .env 복구 → DB 덮어쓰기(-wal/-shm 삭제, 10001:10001, 600) → up`. 2단계 백업 파일을 잘못 쓸 여지가 없는지, 순서에 빈틈이 없는지.
3. **마이그레이션 적용 판단.** 운영 DB를 열지 않고 "`healthy`면 006 적용"으로 판단합니다. 근거: `server/src/main.ts`가 서버를 열기 전에 `migrate(db)`를 부르고, 마이그레이션은 트랜잭션 안에서 실행되어 실패하면 프로세스가 시작되지 않음. 이 판단이 맞는지.
4. **HTTPS 기대값.** CSRF 검사(`server/src/auth/csrf.ts`)가 로그인 검사(`server/src/auth/routes.ts`)보다 먼저 등록되어(`server/src/app.ts` 34–35행), Origin이 없는 `POST /api/work-items`는 `403`이 됩니다. 나머지 GET API는 `401`, `/today`·`/reports`는 화면 파일로 `200`(`server/src/web.ts`의 not-found 처리).
5. **멈춤 조건과 비밀값.** 기대값과 다를 때 모두 멈추는지, 스스로 고치거나 되돌리는 곳이 없는지. `.env` 내용·IP·사이트 이름이 출력되거나 보고에 들어갈 곳이 없는지. `set-password`, `setup-totp`, 기기 토큰을 쓰지 않는지.

## 알고 있는 한계

- 256MiB 메모리 한도에서의 대량 데이터 확인 스크립트(`scripts/work-memory-check.sh`)는 Docker가 있는 곳에서 아직 돌리지 않았습니다. 지시서 5단계는 배포 직후(업무 데이터 없음)의 메모리만 봅니다. 쿼리 속도는 `server/test/work-perf.test.ts`(업무 5,000·기록 30,000)로 확인했습니다.
- 2단계 때 업데이트 전부터 응답이 `000`이던 기존 사이트가 하나 있었습니다. 전후 비교에서 그대로 `000`이면 "같음"으로 봅니다.

## 답변 형식

```
[검수자 이름] 3단계 배포 지시서 검수
- 판정: 그대로 배포 / 고친 뒤 배포
- 지적(번호, 심각도 높음·중간·낮음, 위치(절·명령), 무엇이 문제인지, 어떻게 고칠지)
  D-01 ...
- 확인만 한 것(문제없음): ...
```
