# Hermes 업데이트 지시서: BINY AI Command Center 3단계 (오늘 / 보고서)

이 문서는 서버를 관리하는 Hermes가 그대로 따라 하는 **업데이트** 절차다. 2단계 업데이트(`docs/hermes-update-stage2.md`)가 끝난 서버에서 이미지 버전만 바꾼다.

이번 업데이트에서 바뀌는 것:
- **바뀌는 것:**
  - 이미지 버전.
  - DB 구조: 새 마이그레이션 `006_work_log.sql`이 컨테이너 시작 때 자동으로 적용된다. 업무 기록과 보고서 저장용 표 6개(`work_presets`, `work_items`, `work_item_tags`, `work_entries`, `work_item_tasks`, `reports`)와 인덱스를 **더한다**. 기존 표의 데이터는 지우거나 바꾸지 않는다.
- **바뀌지 않는 것:**
  - 배포 파일(`docker-compose.yml`, `.env` 형식, nginx 설정)
  - 포트, 메모리 한도(256MiB), 실행 계정, 백업 가져오기 한도(8MiB)
  - PC 보고 프로그램 파일 3개(2단계와 같은 파일, 같은 해시)

새로 생기는 것(서버 설정은 필요 없다):
- 화면: `/today`(오늘), `/reports`(보고서), `/work/...`(업무 상세·등록).
- 로그인이 필요한 API: `/api/today`, `/api/work-items...`, `/api/reports/:kind`, `/api/work-presets...`, `/api/work-settings`, `/api/work-defaults`, `/api/ai-activity`. 로그인하지 않으면 모두 `401`.

## 0. 지켜야 할 규칙 (모든 단계에 적용)

`docs/hermes-deploy-stage1.md`의 "0. 지켜야 할 규칙"이 그대로 적용된다. 핵심만 다시 적는다.

**바꾸면 안 되는 것**
- 기존 서비스를 멈추거나 재시작하거나 설정을 고치지 않는다.
  - 대상: 기존 nginx 사이트, Hermes, OpenClaw, n8n, 다른 Docker 컨테이너, Telegram·Slack 설정.
- 이번 업데이트에서는 nginx 설정을 바꾸지 않으므로 `reload`도 하지 않는다.
- 다음 명령은 쓰지 않는다:
  - 방화벽 변경
  - Docker 데몬 재시작
  - `docker system/image/volume prune`
  - `apt`
- DB 파일(`/opt/biny-ai/data/`)을 직접 열거나 고치지 않는다. 마이그레이션은 컨테이너가 한다.
- 메모리 한도와 백업 가져오기 한도를 올리지 않는다.

**바꾸는 것은 아래뿐이다**
- `/opt/biny-ai/.env`의 `IMAGE_TAG` 한 줄. 바꾸기 전에 백업한다.
- 컨테이너 `biny-ai`를 새 이미지로 다시 만든다(데이터 폴더는 그대로).
- `/root/biny-ai-predeploy/`에 기록 파일을 추가한다.
- `/opt/biny-ai/backups/`에 업데이트 직전 DB 백업 1개를 추가한다.

**비밀값**
- `set-password`, `setup-totp`는 실행하지 않는다. 이번 업데이트에는 필요 없다.
- 기기 토큰을 만들거나 보지 않는다.
- 보고에는 비밀값, 토큰, `.env`의 값(`IMAGE_TAG` 제외)을 넣지 않는다.
- `.env`는 내용을 화면에 출력하지 않는다. 비교할 때도 같은지 다른지만 본다(`cmp -s`).
- 포트·컨테이너·사이트 비교와 로그도 원문을 출력하지 않는다. 같음/다름과 개수만 보고한다.
- 로그 원문, 사이트 이름, 달라진 컨테이너 이름은 사용자가 따로 요청할 때만 보인다. 사이트는 이름 대신 `sites.txt`의 줄 번호(`사이트 3번`)로 적는다.
- IP 주소, 포트 목록, 사이트 이름 목록을 그대로 붙이지 않는다. 비교 결과만 보고한다.

**멈춤**
- 기대값과 다르게 나오면 **그 자리에서 멈추고** 보고한 뒤 사용자 지시를 기다린다. 스스로 고치거나 우회하지 않는다.
- **[멈춤]** 표시가 있는 곳에서는 기대값대로 나왔더라도 보고하고, 사용자가 "진행"이라고 할 때까지 기다린다.

## 업데이트 대상 (고정값)

| 항목 | 값 |
|---|---|
| 커밋 | `4c5733cbe147a1b95e6eb0bbee61c52ba0fb53ba` |
| 이미지 | `ghcr.io/huynsolm/biny-ai:4c5733cbe147a1b95e6eb0bbee61c52ba0fb53ba` (공개, 로그인 불필요) |
| 이미지 digest | `sha256:33b7652a458ce52e693c29d234afeb282e5218d7883c1d3187bbf791974294c7` |
| 이전 버전(2단계) | `55734a767165317a02643fda2601153ca82b5b60` |
| 이전 이미지 digest | `sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` |
| GitHub Actions | 테스트(서버 427개, 화면 206개), 이미지 빌드, 스모크 테스트(실제 실행·로그인·백업·마이그레이션 개수) 모두 통과 |

배포 파일 sha256은 1단계와 같다(바뀌지 않았다):

| 파일 | sha256 |
|---|---|
| `/opt/biny-ai/docker-compose.yml` | `dac8a094eea9d5dc3e4a094517cf7448a03df0278bb0f450254b816385e9ca63` |
| `/root/biny-ai-predeploy/biny-ai.conf` | `c67b3c9043516dc463417c6e49d42f3c67abfafca0717c1e4d73b18c07dc7ab3` |

PC 보고 프로그램 파일 sha256(2단계와 같다, `docs/agent-checksums.md`):

| 파일 | sha256 |
|---|---|
| `aidash-report.cjs` | `c143a8be1f59d5a81f64d792328c8c2743f49d98cf5c8319fbc36899b5ab77dd` |
| `install.ps1` | `110a06e93d93f690ef9982d0219937bebf4dfa86a07fce626fa19440c280f4a6` |
| `uninstall.ps1` | `09daced687251f52db370d05a7323cb1ca19407dc37bac24de47ef370823dd22` |

---

## 1. 사전 확인 (읽기만, 서버를 바꾸지 않음)

```bash
docker ps -a --filter name=^biny-ai$ --format '{{.Names}} {{.Status}}'
grep '^IMAGE_TAG=' /opt/biny-ai/.env 2>/dev/null || echo "env 없음"
docker inspect --format '{{.Config.Image}}' biny-ai 2>/dev/null
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:55734a767165317a02643fda2601153ca82b5b60 2>/dev/null || echo "이전 이미지 없음"
docker compose version
docker compose up --help | grep -q -- '--pull' && echo "pull-flag ok" || echo "pull-flag 없음"
docker inspect --format '{{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' biny-ai 2>/dev/null
sha256sum /opt/biny-ai/docker-compose.yml /root/biny-ai-predeploy/biny-ai.conf
curl -fsS http://127.0.0.1:3080/api/health; echo
curl -fsS https://ai.biny.cloud/api/health; echo
free -m | awk '/Mem:/{print "available MB:", $7}'
df -h / | awk 'NR==2{print "disk free:", $4}'
du -sh /opt/biny-ai/data /opt/biny-ai/backups
```

| 확인 | 기대값 |
|---|---|
| 컨테이너 | `biny-ai Up ... (healthy)` |
| `IMAGE_TAG` | `IMAGE_TAG=55734a767165317a02643fda2601153ca82b5b60` |
| 실행 중인 이미지 | `ghcr.io/huynsolm/biny-ai:55734a767165317a02643fda2601153ca82b5b60` (`.env`와 같아야 함) |
| 이전 이미지(되돌리기용) | 로컬에 있음, digest에 `sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` 포함 |
| `docker compose version` | 값을 보고에 적는다(2단계 때 v5.x) |
| `--pull` 지원 | `pull-flag ok` (`pull-flag 없음`이면 멈춘다) |
| health 상태 | `healthy` |
| sha256 두 개 | 위 표와 같음 |
| 내부·HTTPS health | 둘 다 `{"ok":true}` |
| 메모리 | available 400MB 이상 |
| 디스크 | 여유 1GB 이상, 그리고 `data` 크기의 3배 이상 |

**`IMAGE_TAG`나 실행 중인 이미지가 `55734a7...`가 아니면**, 또는 둘이 서로 다르면 멈추고 그 값을 보고한다.
- `99af329...`이면 2단계 업데이트가 아직 안 된 서버다. 이 문서를 계속 따르지 않는다.
- `biny-ai` 컨테이너나 `.env`가 없으면 "1단계 미배포"라고 보고한다.
- 이전 이미지가 로컬에 없으면 그대로 보고한다(되돌리기 때 다시 받을 수 있으므로 멈출 이유는 아니다. 사용자 판단을 기다린다).

업데이트 전 상태를 남긴다(5단계에서 비교한다). `sites.txt`는 1단계에서 만든 파일을 그대로 쓴다.

```bash
cd /root/biny-ai-predeploy
T=$(date +%Y%m%d-%H%M%S); echo "$T" > update-3.stamp
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-before-3.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-before-3.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-before-3.txt
docker ps -q | xargs -r docker inspect --format '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.RestartCount}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' | grep -v '^/biny-ai ' | sort > containers-detail-before-3.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-before-3.txt
wc -l < sites.txt
awk '{print $2}' sites-before-3.txt | sort | uniq -c
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

**[멈춤]** 사용자에게 아래를 보고하고 "진행"을 기다린다.
- 위 표의 각 항목: 통과 또는 실패와 그 값(IP는 적지 않는다).
- 기존 사이트 수와 응답 코드 분포. 예: `12개: 200×10, 301×1, 000×1`. 사이트 이름은 적지 않는다. 2단계 때 응답이 `000`이던 사이트가 있었으므로, 같은 분포인지도 적는다.
- 지금 `biny-ai` 메모리 사용량과 `data` 폴더 크기.

---

## 2. 되돌릴 준비 (버전 기록, `.env` 백업, DB 백업)

이번에는 DB 구조가 바뀌므로 **DB 백업이 반드시 성공해야** 다음 단계로 간다.

아래 블록은 괄호 안(서브셸)에서 실행하고, 명령마다 실패하면 `중단: <이유>`를 출력하고 그 자리에서 멈춘다. 블록을 나누거나 `||`, `if`로 감싸지 말고 통째로 붙여 실행한다.

```bash
(
  die() { echo "중단: $1"; exit 1; }
  set -uo pipefail
  cd /root/biny-ai-predeploy || die "폴더 이동"
  T=$(cat update-3.stamp) || die "stamp 읽기"
  grep '^IMAGE_TAG=' /opt/biny-ai/.env | tee -a image-history.txt || die "IMAGE_TAG 기록"
  cp -p /opt/biny-ai/.env env-before-3-$T || die ".env 백업"
  chmod 600 env-before-3-$T || die ".env 백업 권한"
  cmp -s /opt/biny-ai/.env env-before-3-$T || die ".env 백업이 원본과 다름"
  stat -c 'env-backup %a %u:%g' env-before-3-$T || die ".env 백업 확인"
  OUT=$(cd /opt/biny-ai && docker compose exec -T biny-ai node server/dist/auth/cli.js backup-now) || die "backup-now 실패"
  echo "$OUT"
  NAME=$(printf '%s\n' "$OUT" | sed -n 's#^백업했습니다: /backups/\(before-update-[0-9-]*\.db\)$#\1#p')
  echo "name=$NAME"
  test -n "$NAME" || die "백업 이름을 찾지 못함"
  B=/opt/biny-ai/backups/$NAME
  test -f "$B" && test -s "$B" || die "백업 파일 없음 또는 비어 있음"
  ls -l "$B"
  sha256sum "$B" > update-3-backup.txt || die "해시 기록"
  cat update-3-backup.txt
  echo "백업 블록 완료"
)
```

| 확인 | 기대값 |
|---|---|
| 마지막 줄 | `백업 블록 완료` (`중단:`이 나오면 그 줄만 보고하고 멈춘다. 아직 서비스는 바뀌지 않았다) |
| `image-history.txt`에 추가된 줄 | `IMAGE_TAG=55734a7...` |
| `.env` 백업 | `env-backup 600 0:0` |
| `backup-now` 출력 | `백업했습니다: /backups/before-update-<시각>.db` 한 줄 |
| `name` | 비어 있지 않고 `before-update-`로 시작 |
| `ls -l` | 그 파일 하나, 크기가 0이 아님, 권한 `-rw-------` |
| `sha256sum` | 한 줄이 출력되고 `update-3-backup.txt`에 저장됨 |

최신 파일을 `ls`로 고르지 않는다. `backup-now`가 출력한 그 파일만 쓴다. 2단계 때 만든 `before-update-20261218-102127.db`와 헷갈리지 않도록 이름을 꼭 확인한다.

백업 사본이 온전한지 읽기 전용으로 검사한다. 운영 DB(`/opt/biny-ai/data/`)는 열지 않는다. 지금 실행 중인 컨테이너(이전 버전)의 Node로 `/backups` 안의 사본만 연다. 사본에는 아직 마이그레이션 006이 적용되지 않았어야 한다(`max` 가 `5`).

이 블록은 앞 블록과 다른 셸에서 실행해도 되도록 기록 파일에서 파일 이름을 다시 읽는다.

```bash
sha256sum -c /root/biny-ai-predeploy/update-3-backup.txt
NAME=$(basename "$(awk 'NR==1{print $2}' /root/biny-ai-predeploy/update-3-backup.txt)"); echo "name=$NAME"
cd /opt/biny-ai && docker compose exec -T biny-ai node -e "const D=require('better-sqlite3');const d=new D('/backups/'+process.argv[1],{readonly:true,fileMustExist:true});console.log('integrity',d.pragma('integrity_check',{simple:true}));console.log('fk',d.pragma('foreign_key_check').length);console.log('max',d.prepare('select max(version) v from schema_migrations').get().v);d.close()" "$NAME"
```

| 확인 | 기대값 |
|---|---|
| `sha256sum -c` | `...before-update-<시각>.db: OK` |
| `name` | 이 단계 첫 블록의 `name`과 같음 |
| `integrity` | `ok` |
| `fk` | `0` |
| `max` | `5` |

검사하면서 `backups` 폴더에 같은 이름의 빈 `-wal`, `-shm` 파일이 생길 수 있다. 백업 본체(`.db`)와 되돌리기에는 영향이 없으므로 그대로 둔다.

위 두 표 중 하나라도 다르면 멈춘다. 업데이트를 진행하지 않는다.

**[멈춤]** 백업 파일 이름, 크기, sha256, 무결성 결과, `max` 값을 보고하고 "진행"을 기다린다.

## 3. 이미지 바꾸기

먼저 새 이미지를 받기만 하고 digest를 확인한다. 이때는 `.env`도 컨테이너도 바꾸지 않는다.

```bash
NEW=4c5733cbe147a1b95e6eb0bbee61c52ba0fb53ba
docker pull ghcr.io/huynsolm/biny-ai:$NEW
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:$NEW
```

| 확인 | 기대값 |
|---|---|
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:33b7652a458ce52e693c29d234afeb282e5218d7883c1d3187bbf791974294c7` 포함 |

다르면 멈춘다. 아직 아무것도 바뀌지 않았으므로 되돌릴 것이 없다.

일치하면 `.env`의 `IMAGE_TAG`만 바꾼다. 바꾸기 **직전**에 `.env`가 2단계의 백업과 아직 같은지 확인하고, 다르면 아무것도 고치지 않고 멈춘다(승인을 기다리는 사이 다른 설정이 바뀌었을 수 있다). 다른 줄이 바뀌지 않았는지는 내용을 출력하지 않고 확인한다. 2단계와 같이 서브셸 한 블록을 통째로 실행한다.

```bash
(
  die() { echo "중단: $1"; exit 1; }
  set -uo pipefail
  NEW=4c5733cbe147a1b95e6eb0bbee61c52ba0fb53ba
  EB=/root/biny-ai-predeploy/env-before-3-$(cat /root/biny-ai-predeploy/update-3.stamp) || die "stamp 읽기"
  cmp -s "$EB" /opt/biny-ai/.env || die "백업 뒤 .env가 바뀌었거나 비교 실패, 고치지 않음"
  echo ".env 바꾸기 시작"
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$NEW/" /opt/biny-ai/.env || die "IMAGE_TAG 변경 실패"
  test "$(grep -c "^IMAGE_TAG=$NEW$" /opt/biny-ai/.env)" = 1 || die "새 IMAGE_TAG 확인 실패"
  cmp -s <(grep -v '^IMAGE_TAG=' "$EB") <(grep -v '^IMAGE_TAG=' /opt/biny-ai/.env) || die "IMAGE_TAG 외 변경 있음"
  test "$(stat -c '%a %u:%g' /opt/biny-ai/.env)" = "600 0:0" || die ".env 권한이 600 0:0이 아님"
  echo ".env 변경 완료"
)
```

| 확인 | 기대값 |
|---|---|
| 마지막 줄 | `.env 변경 완료` |

멈췄을 때(내용은 적지 않고 `중단:` 줄만 보고한다):
- `.env 바꾸기 시작`이 나오기 **전**에 멈췄으면 `.env`는 그대로다. 보고하고 기다린다.
- 그 **뒤**에 멈췄으면 `.env`가 바뀌었을 수 있다. 컨테이너는 아직 다시 만들지 않았으므로 서비스는 이전 버전 그대로다. `.env`를 스스로 되돌리지 말고 보고한 뒤 사용자 지시를 기다린다.

이미 받아 둔 이미지로만 컨테이너를 다시 만든다(다시 받지 않는다). 마이그레이션 006은 이때 적용된다.

```bash
cd /opt/biny-ai && docker compose up -d --no-deps --pull never biny-ai; echo "up-exit=$?"
```

**`up-exit`가 `0`이 아니면** 아래 확인 블록으로 가지 않는다. "3-1. `up` 실패 시"로 간다.

`up-exit=0`이면 20초 기다린 뒤 확인한다.

```bash
sleep 20
curl -fsS http://127.0.0.1:3080/api/health; echo
docker inspect --format '{{.Config.Image}}' biny-ai
docker inspect --format '{{.Config.User}} {{.HostConfig.Memory}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}} {{.HostConfig.ReadonlyRootfs}}' biny-ai
docker inspect --format '{{join .RepoDigests " "}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
L=$(ss -tln | awk '$4 ~ /:3080$/ {print $4}' | sort -u); [ "$L" = "127.0.0.1:3080" ] && echo "3080 내부 전용 정상" || echo "3080 바인딩 비정상"
if LOGS=$(docker logs --since 2m biny-ai 2>&1); then echo "log-errors=$(printf '%s\n' "$LOGS" | grep -ciE 'error|migrat' || true)"; else echo "로그 조회 실패"; fi
docker exec biny-ai sha256sum server/dist/db/migrations/006_work_log.sql
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| 실행 이미지 | `ghcr.io/huynsolm/biny-ai:4c5733cbe147a1b95e6eb0bbee61c52ba0fb53ba` |
| inspect | `10001:10001 268435456 healthy true` |
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:33b7652a458ce52e693c29d234afeb282e5218d7883c1d3187bbf791974294c7` 포함 |
| 3080 | `3080 내부 전용 정상` |
| 로그 | `log-errors=0` (`로그 조회 실패`면 검증 실패로 보고하고 멈춘다. 0이 아니면 개수만 보고한다) |
| 006 파일 | `ddd45009f1e883c2a24349cb01d3740ea01aabedd687f7553b19009c858261f7  server/dist/db/migrations/006_work_log.sql` |

마이그레이션은 서버가 요청을 받기 전에 파일마다 한 번에(전부 또는 전혀) 적용된다. 006이 실패하면 서버가 시작되지 않아 `healthy`가 되지 않는다. 그래서 "업데이트 전 DB가 버전 5(2단계에서 확인)", "실행 중인 이미지에 006 파일이 있고 해시가 같음", "`healthy`와 로그 오류 0건"이 모두 맞으면 006은 적용된 것으로 본다. 운영 DB를 열어 따로 확인하지 않는다. 업무 기능이 실제로 되는지는 6절에서 사용자가 로그인해 확인한다.

`healthy`가 아니면 20초 더 기다려 한 번 더 확인한다. 그래도 아니면 아래 요약(줄 수만)을 보고하고 멈춘다. 스스로 되돌리지 않는다.

```bash
LOGS=$(docker logs --tail 200 biny-ai 2>&1)
for k in error warn migrat fail; do printf '%s %s\n' "$k" "$(printf '%s\n' "$LOGS" | grep -ciE "$k" || true)"; done
```

로그 원문은 사용자가 따로 요청할 때만 아래 명령으로 보인다. 인증·비밀값 관련 낱말(`authorization`, `bearer`, `basic`, `token`, `cookie`, `password`, `secret`, `api-key`, `biny_sid` 등)이 들어간 줄은 **통째로 뺀다**. 남은 줄에서도 같은 낱말 뒤의 값, IPv4·IPv6 주소(콜론이 두 개 이상인 16진수 묶음. 시각도 함께 가려질 수 있다), 주소창의 `?` 뒤(쿼리)를 가린다. 최대 20줄, 줄마다 200자까지다. 그래도 도메인이나 데이터가 남을 수 있으니 보고 전에 한 번 더 읽고 지운다.

```bash
docker logs --tail 200 biny-ai 2>&1 | grep -iE 'error|warn|migrat|fail' \
  | grep -ivE 'authori[sz]ation|bearer|basic|token|cookie|passw|secret|api[_-]?key|biny_sid|session' \
  | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/<IP>/g; s/[0-9a-fA-F]*:[0-9a-fA-F]*:[0-9a-fA-F:]*/<IP6>/g; s/\?[^ "]*/?<가림>/g; s/((bearer|basic|token|cookie|password|secret|biny_sid)[^ :=,"]*)(["]?[ :=]+["]?)[^ ,"&;}]+/\1\3<가림>/Ig' \
  | cut -c1-200 | tail -n 20
```

### 3-1. `up` 실패 시 (`up-exit`가 0이 아닐 때)

`.env`는 이미 새 버전으로 바뀐 상태다. 먼저 컨테이너 상태만 읽는다. 아무것도 바꾸지 않는다.

```bash
docker inspect --format '{{.Config.Image}} {{.State.Status}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' biny-ai 2>/dev/null || echo "biny-ai 컨테이너 없음"
curl -fsS -m 5 http://127.0.0.1:3080/api/health; echo
```

| 상태 | 처리 |
|---|---|
| `...:55734a7... running healthy`이고 health가 `{"ok":true}` (이전 컨테이너가 그대로 정상) | `.env`만 백업으로 되돌린다(아래 명령). 컨테이너는 건드리지 않는다. "업데이트 안 됨, 이전 버전 정상, `.env` 복구함"으로 보고한다. |
| `biny-ai 컨테이너 없음`, 또는 `running`이 아님 | 서비스가 멈춘 상태다. `.env`도 컨테이너도 건드리지 않고 상태를 보고한 뒤 사용자 지시를 기다린다. |
| `...:4c5733c...`인데 `healthy`가 아님 | 새 버전이 시작되며 마이그레이션이 이미 적용됐을 수 있다. 아무것도 바꾸지 않고, 위의 로그 요약 명령 결과와 함께 보고한 뒤 기다린다. |
| 그 밖의 경우(어느 버전인지 판단할 수 없음) | 더 바꾸지 않고 그대로 보고한 뒤 기다린다. |

첫 번째 경우에만 쓰는 `.env` 복구 명령:

```bash
cp -p /root/biny-ai-predeploy/env-before-3-$(cat /root/biny-ai-predeploy/update-3.stamp) /opt/biny-ai/.env
grep '^IMAGE_TAG=' /opt/biny-ai/.env
```

기대값: `IMAGE_TAG=55734a767165317a02643fda2601153ca82b5b60`.

되돌리기(컨테이너 교체, DB 복원)는 어떤 경우에도 사용자가 요청할 때만 한다.

## 4. HTTPS로 새 버전 확인

```bash
curl -fsS https://ai.biny.cloud/api/health; echo
for p in /api/me /api/office /api/devices /api/today /api/work-items /api/reports/daily /api/work-presets /api/work-settings /api/ai-activity; do printf '%s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' "https://ai.biny.cloud$p")"; done
printf 'post-login %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' https://ai.biny.cloud/api/work-items)"
printf 'post-csrf %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H 'Origin: https://example.invalid' -d '{}' https://ai.biny.cloud/api/work-items)"
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/agent/ping
for p in /today /reports; do printf '%s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' "https://ai.biny.cloud$p")"; done
for f in aidash-report.cjs install.ps1 uninstall.ps1; do printf '%s ' "$f"; curl -fsS "https://ai.biny.cloud/agent/$f" | sha256sum | cut -d' ' -f1; done
curl -sI https://ai.biny.cloud/ | grep -iE '^(cache-control|content-security-policy):'
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| API 9개(`/api/me` ~ `/api/ai-activity`) | 모두 `401` (로그인 전이므로 정상) |
| `post-login` (Origin 없음, 로그인 없음) | `401` (명령줄 요청은 출처 검사를 건너뛰고 로그인 검사에서 막힌다) |
| `post-csrf` (다른 사이트 Origin) | `403` (다른 사이트에서 보낸 변경 요청을 먼저 막는다) |
| `/api/agent/ping` 토큰 없음 | `401` |
| `/today`, `/reports` | 둘 다 `200` (화면 파일) |
| 보고 프로그램 파일 3개 | 해시가 위 "PC 보고 프로그램 파일" 표와 모두 같음 |
| `/` cache-control | `no-cache` |
| `/` CSP | `default-src 'self'`로 시작 |

API 9개 중 `401`이 아닌 값이 하나라도 나오면(특히 `200`은 로그인 없이 데이터가 보인다는 뜻) 멈추고 그 경로와 코드만 보고한다. `post-login`이 `401`이 아니거나 `post-csrf`가 `403`이 아니어도 멈춘다. 어느 경우에도 데이터는 만들어지지 않는다. 해시가 하나라도 다르면 멈추고 보고한다.

## 5. 기존 서비스 확인

```bash
cd /root/biny-ai-predeploy
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-after-3.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-after-3.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-after-3.txt
docker ps -q | xargs -r docker inspect --format '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.RestartCount}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' | grep -v '^/biny-ai ' | sort > containers-detail-after-3.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-after-3.txt
for k in ports procs containers containers-detail sites; do cmp -s $k-before-3.txt $k-after-3.txt && echo "$k 같음" || echo "$k 다름"; done
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

| 확인 | 기대값 |
|---|---|
| ports, procs, containers, sites | 네 개 모두 `같음` |
| containers-detail | `같음`: `biny-ai`를 뺀 모든 컨테이너의 ID, 시작 시각, 재시작 횟수, health가 그대로(다시 시작된 컨테이너가 없음) |
| 메모리 | `biny-ai` 사용량이 256MiB 한도의 절반 이하 |

`다름`이 나오면 원문 `diff`를 출력하지 말고 아래처럼 요약만 본다.

```bash
cd /root/biny-ai-predeploy
echo "ports 바뀐 줄 수: $(diff ports-before-3.txt ports-after-3.txt | grep -c '^[<>]')"
echo "procs 바뀐 줄 수: $(diff procs-before-3.txt procs-after-3.txt | grep -c '^[<>]')"
echo "달라진 컨테이너 수: $(diff containers-before-3.txt containers-after-3.txt | awk '/^[<>]/{print $2}' | sort -u | grep -c .)"
echo "달라진 컨테이너(상세) 수: $(diff containers-detail-before-3.txt containers-detail-after-3.txt | awk '/^[<>]/{print $2}' | sort -u | grep -c .)"
echo "달라진 사이트(줄 번호, 전→후 코드):"; paste -d' ' <(awk '{print $2}' sites-before-3.txt) <(awk '{print $2}' sites-after-3.txt) | awk '$1!=$2{print NR"번", $1"→"$2}'
```

- containers-detail만 다르면 30초 뒤 한 번 더 비교한다(health가 `starting`일 수 있다). 계속 다르면 달라진 컨테이너 수만 보고한다. 이름은 사용자가 요청할 때만 알린다.
- sites가 다르면 그 사이트만 다시 확인한다(일시적인 오류일 수 있다). 계속 다르면 줄 번호와 응답 코드 변화(`사이트 3번 200→502`)만 보고한다. 이름은 사용자가 요청할 때만 알린다. 업데이트 전부터 `000`이던 사이트는 그대로 `000`이면 "같음"이다.
- ports, procs가 다르면 바뀐 줄 수만 보고한다. 주소나 프로세스 원문은 적지 않는다.

## 6. 사용자 확인 (Hermes는 하지 않는다)

사용자가 브라우저에서 확인한다.

1. `https://ai.biny.cloud`에 로그인하면 기존처럼 픽셀 오피스와 보드가 나온다. 기존 업무, 이벤트, 기기 목록이 그대로 있다.
2. 왼쪽 메뉴에 "오늘"과 "보고서"가 보이고, 둘 다 열린다.
3. `docs/stage3-field-check.md`의 순서대로 업무 등록, 날짜별 기록, 일간·주간 보고서, 시트 붙여넣기를 확인한다. 연습에는 `고객A`, `서비스1` 같은 가짜 값을 쓴다.
4. 설정 화면의 백업에서 "JSON 내보내기"가 되는지 확인한다(이제 업무 기록도 함께 들어간다).

---

## 7. 완료 보고 형식

```
[BINY AI 3단계 업데이트 보고]
- 결과: 성공 / 실패(멈춘 단계: N)
- 이미지: 55734a7 → 4c5733c (실행 전 digest 일치: 예/아니오, 실행 후 digest 일치: 예/아니오)
- 컨테이너: 10001:10001, 256MB, healthy, read-only, 내부 전용 포트 확인 완료
- 마이그레이션 006: 업데이트 전 DB 버전 5, 실행 이미지에 006 파일 있음(해시 일치), 새 이미지 healthy, 시작 로그 오류 0건. 업무 기능 확인은 사용자 로그인 뒤
- HTTPS: health ok, API 9개 401, POST 로그인 없음 401·다른 사이트 403, /api/agent/ping 401, /today·/reports 200, / no-cache
- 보고 프로그램 파일 해시: 3개 모두 일치 / 불일치(파일 이름)
- 기존 서비스: ports / procs / containers / containers-detail / sites 모두 같음(사이트 N개, 재시작된 컨테이너 0개)
- biny-ai 메모리: 업데이트 전 XX MiB → 후 XX MiB
- 되돌리기 준비: image-history.txt 기록, env-before-3-<시각>, DB 백업 파일 이름·크기·sha256, 무결성 ok·fk 0·max 5
- 특이사항: (없으면 "없음")
```

## 되돌리기 (사용자가 요청할 때만)

### A. 이미지만 되돌리기 (먼저 이것)

마이그레이션 006은 표와 인덱스를 **더하기만** 한다. 이전 버전(`55734a7`)은 새 표를 쓰지 않고 무시하며, 이미 적용된 마이그레이션 기록(006)도 문제 삼지 않는다(모르는 번호는 건너뛴다). 그래서 이미지만 되돌려도 동작한다. 업데이트 뒤에 적은 업무 기록과 저장한 보고서는 DB에 그대로 남고, 다시 3단계로 올리면 다시 보인다.

먼저 이전 이미지를 확보하고 digest를 확인한다. 이때는 아직 아무것도 멈추지 않는다.

```bash
OLD=55734a767165317a02643fda2601153ca82b5b60
docker image inspect ghcr.io/huynsolm/biny-ai:$OLD >/dev/null 2>&1 || docker pull ghcr.io/huynsolm/biny-ai:$OLD
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:$OLD
```

기대값: `ghcr.io/huynsolm/biny-ai@sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` 포함. 다르거나 이미지를 받지 못하면 멈춘다. 지금 컨테이너는 그대로 둔다.

일치하면 바꾼다. 아래 블록은 괄호 안(서브셸)에서 실행하고, 명령마다 실패하면 `중단: <이유>`를 출력하고 그 자리에서 멈춘다(다음 명령을 실행하지 않는다. 접속한 셸은 닫히지 않는다). 블록을 나누거나 `||`, `if`로 감싸지 말고 통째로 붙여 실행한다. 마지막 줄이 `A 완료`가 아니면 그 위의 `중단:` 줄만 보고하고 멈춘다.

```bash
(
  die() { echo "중단: $1"; exit 1; }
  set -uo pipefail
  OLD=55734a767165317a02643fda2601153ca82b5b60
  EB=/root/biny-ai-predeploy/env-before-3-$(cat /root/biny-ai-predeploy/update-3.stamp) || die "stamp 읽기"
  test -s "$EB" || die ".env 백업 없음"
  grep -qx "IMAGE_TAG=$OLD" "$EB" || die ".env 백업의 IMAGE_TAG가 이전 버전이 아님"
  cd /opt/biny-ai || die "폴더 이동"
  docker compose down || die "compose down"
  LEFT=$(docker ps -aq --filter 'name=^/?biny-ai$') || die "컨테이너 상태 조회 실패"
  test -z "$LEFT" || die "biny-ai 컨테이너가 아직 있음"
  cp -p "$EB" /opt/biny-ai/.env || die ".env 복구"
  grep -qx "IMAGE_TAG=$OLD" /opt/biny-ai/.env || die ".env 복구 확인"
  docker compose up -d --no-deps --pull never biny-ai || die "compose up"
  echo "A 완료"
)
```

`A 완료`이면 20초 기다린 뒤 확인한다.

```bash
sleep 20
docker inspect --format '{{.Config.Image}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' biny-ai
docker inspect --format '{{join .RepoDigests " "}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
curl -fsS http://127.0.0.1:3080/api/health; echo
```

| 확인 | 기대값 |
|---|---|
| 앞 블록 마지막 줄 | `A 완료` |
| RepoDigests | `sha256:d3e075d5...` 포함 |
| inspect | `...:55734a7... healthy` |
| health | `{"ok":true}` |

되돌린 상태에서 주의할 점(사용자에게 그대로 전한다):
- "오늘", "보고서" 화면이 사라진다. 적어 둔 업무 기록은 DB에 남아 있지만 보이지 않는다.
- 이전 버전의 "JSON 내보내기"에는 업무 기록이 들어가지 않는다.
- 되돌린 상태에서는 **JSON 백업 가져오기와 기존 프로젝트·작업 삭제를 하지 않는다.** 업무 기록과 보고서 본문은 남지만, 업무와 프로젝트·AI 작업 사이의 연결이 지워진다. 다시 3단계로 올려도 저절로 돌아오지 않는다.
- PC 자동 수집(2단계 기능)은 그대로 동작한다.

### B. DB까지 되돌리기 (사용자가 따로 요청할 때만)

A로 해결되지 않을 때만 한다. **업데이트 뒤에 들어온 모든 데이터(업무 기록, 저장한 보고서, PC 이벤트, 바꾼 업무)가 사라진다.** 아래 명령은 `deploy/README.md`의 "업데이트 되돌리기"와 같은 순서다. 백업 파일은 `/root/biny-ai-predeploy/update-3-backup.txt`에 적힌 것만 쓴다(README의 `<시각>`을 손으로 채우지 않는다).

먼저 A의 첫 블록으로 이전 이미지를 확보하고 digest를 확인한다(이미 했으면 건너뛴다).

그다음 아래 블록 하나로 확인과 복원을 함께 한다. 백업 경로는 처음에 한 번만 읽고, 확인한 그 경로로 해시 검사와 복원을 한다. A와 같이 괄호 안(서브셸)에서 명령마다 실패하면 `중단: <이유>`를 출력하고 멈추므로, 어느 확인이든 실패하면 그 자리에서 멈추고, 컨테이너를 지우기 전이면 아무것도 바뀌지 않는다. 확인 순서는 다음과 같다.

1. 기록 파일이 정확히 한 줄(해시와 경로 두 칸)이고, 그 줄의 해시가 맞다.
2. 경로가 `backup-now` 이름 규칙(`before-update-YYYYMMDD-HHMMSS.db`, 같은 초에 겹치면 `-2` 같은 번호가 붙음)과 맞는 일반 파일이고 비어 있지 않다.
3. 2단계 기록 파일(`update-2-backup.txt`)이 있으면 그것을 읽을 수 있고, 그 백업과 같은 파일이 아니다.
4. 이전 이미지의 Node로 백업 사본을 읽어 무결성 `ok`, 외래 키 오류 `0`, 마이그레이션 버전 `5`다(운영 DB가 아니라 `/backups` 안의 사본만 연다).
5. 그다음에만 컨테이너를 지우고, 지워졌는지 확인한 뒤 `.env`와 DB를 되돌리고 새로 만든다.

```bash
(
  die() { echo "중단: $1"; exit 1; }
  set -uo pipefail
  OLD=55734a767165317a02643fda2601153ca82b5b60
  IMG=ghcr.io/huynsolm/biny-ai:$OLD
  R=/root/biny-ai-predeploy/update-3-backup.txt
  EB=/root/biny-ai-predeploy/env-before-3-$(cat /root/biny-ai-predeploy/update-3.stamp) || die "stamp 읽기"
  test -f "$R" || die "기록 파일 없음"
  test "$(awk 'END{print NR}' "$R")" = 1 || die "기록 파일이 한 줄이 아님"
  test "$(awk '{print NF}' "$R")" = 2 || die "기록 파일 형식(해시 경로)이 아님"
  B=$(awk 'NR==1{print $2}' "$R") || die "기록 파일 읽기"
  echo "backup=$B"
  [[ "$B" =~ ^/opt/biny-ai/backups/before-update-[0-9]{8}-[0-9]{6}(-[0-9]+)?\.db$ ]] || die "백업 경로 형식"
  test -f "$B" && test ! -L "$B" && test -s "$B" || die "백업 파일 상태"
  sha256sum -c "$R" || die "백업 해시"
  R2=/root/biny-ai-predeploy/update-2-backup.txt
  if [ -e "$R2" ]; then
    B2=$(awk 'NR==1{print $2}' "$R2") || die "2단계 기록 파일 읽기"
    test -n "$B2" || die "2단계 기록 파일이 비어 있음"
    test "$B" != "$B2" || die "2단계 백업과 같은 파일"
    test ! "$B" -ef "$B2" || die "2단계 백업과 같은 파일(링크)"
  fi
  CHECK=$(docker run --rm --network none --user 10001:10001 -v /opt/biny-ai/backups:/backups --entrypoint node "$IMG" -e "const D=require('better-sqlite3');const d=new D('/backups/'+process.argv[1],{readonly:true,fileMustExist:true});console.log(d.pragma('integrity_check',{simple:true}),d.pragma('foreign_key_check').length,d.prepare('select max(version) v from schema_migrations').get().v);d.close()" "$(basename "$B")") || die "백업 사본 검사 실행"
  echo "check=$CHECK"
  test "$CHECK" = "ok 0 5" || die "백업 사본 검사 결과"
  test -s "$EB" || die ".env 백업 없음"
  grep -qx "IMAGE_TAG=$OLD" "$EB" || die ".env 백업의 IMAGE_TAG가 이전 버전이 아님"
  echo "확인 끝, 복원 시작"
  cd /opt/biny-ai || die "폴더 이동"
  docker compose down || die "compose down"
  LEFT=$(docker ps -aq --filter 'name=^/?biny-ai$') || die "컨테이너 상태 조회 실패"
  test -z "$LEFT" || die "biny-ai 컨테이너가 아직 있음"
  cp -p "$EB" /opt/biny-ai/.env || die ".env 복구"
  grep -qx "IMAGE_TAG=$OLD" /opt/biny-ai/.env || die ".env 복구 확인"
  cp "$B" /opt/biny-ai/data/biny.db || die "DB 복사"
  rm -f /opt/biny-ai/data/biny.db-wal /opt/biny-ai/data/biny.db-shm || die "-wal/-shm 삭제"
  chown 10001:10001 /opt/biny-ai/data/biny.db && chmod 600 /opt/biny-ai/data/biny.db || die "DB 권한"
  test "$(stat -c '%a %u:%g' /opt/biny-ai/data/biny.db)" = "600 10001:10001" || die "DB 권한 확인"
  cmp -s "$B" /opt/biny-ai/data/biny.db || die "DB 복사본이 백업과 다름"
  docker compose up -d --no-deps --pull never biny-ai || die "compose up"
  echo "B 완료"
)
```

- `확인 끝, 복원 시작`이 나오기 전에 멈췄으면 아무것도 바뀌지 않았다. `중단:` 줄과 `backup=`, `check=` 값만 보고한다.
- `확인 끝, 복원 시작` 뒤에 멈췄으면 서비스가 멈춰 있을 수 있다. 더 고치지 않고 `중단:` 줄을 보고한 뒤 사용자 지시를 기다린다.

`B 완료`이면 20초 기다린 뒤 확인한다.

```bash
sleep 20
docker inspect --format '{{.Config.Image}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}}' biny-ai
docker inspect --format '{{join .RepoDigests " "}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
grep '^IMAGE_TAG=' /opt/biny-ai/.env
curl -fsS http://127.0.0.1:3080/api/health; echo
```

| 확인 | 기대값 |
|---|---|
| 앞 블록 마지막 줄 | `B 완료` (`check=ok 0 5`가 그 위에 있음) |
| inspect | `...:55734a7... healthy` |
| RepoDigests | `sha256:d3e075d5...` 포함 |
| `IMAGE_TAG` | `55734a767165317a02643fda2601153ca82b5b60` |
| health | `{"ok":true}` |

그다음 사용자가 브라우저에서 로그인해 본다.
