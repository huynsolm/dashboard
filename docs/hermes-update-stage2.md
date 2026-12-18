# Hermes 업데이트 지시서: BINY AI Command Center 2단계 (Windows 자동 수집)

이 문서는 서버를 관리하는 Hermes가 그대로 따라 하는 **업데이트** 절차다. 1.5단계 업데이트(`docs/hermes-update-stage1-5.md`)가 끝난 서버에서 이미지 버전만 바꾼다.

이번 업데이트에서 바뀌는 것:
- **바뀌는 것:**
  - 이미지 버전.
  - DB 구조: 새 마이그레이션 `005_event_device.sql`이 컨테이너 시작 때 자동으로 적용된다. 이벤트 표에 "보낸 기기" 칸 하나와 인덱스 두 개를 더한다. 기존 데이터는 지우거나 바꾸지 않는다.
- **바뀌지 않는 것:**
  - 배포 파일(`docker-compose.yml`, `.env` 형식, nginx 설정)
  - 포트, 메모리 한도, 실행 계정

새로 생기는 것(서버 설정은 필요 없다):
- `https://ai.biny.cloud/agent/` 아래 PC 보고 프로그램 파일 3개(`aidash-report.cjs`, `install.ps1`, `uninstall.ps1`). 이미지 안에 들어 있다.
- `GET /api/agent/ping`: PC가 기기 토큰으로 연결을 확인하는 API. 토큰이 없으면 `401`.
- `GET /api/devices/:id/events`: 설정 화면용. 로그인이 필요하다.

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

**바꾸는 것은 아래뿐이다**
- `/opt/biny-ai/.env`의 `IMAGE_TAG` 한 줄. 바꾸기 전에 백업한다.
- 컨테이너 `biny-ai`를 새 이미지로 다시 만든다(데이터 폴더는 그대로).
- `/root/biny-ai-predeploy/`에 기록 파일을 추가한다.
- `/opt/biny-ai/backups/`에 업데이트 직전 DB 백업 1개를 추가한다.

**비밀값**
- `set-password`, `setup-totp`는 실행하지 않는다. 이번 업데이트에는 필요 없다.
- 기기 등록과 기기 토큰 발급은 사용자가 브라우저에서 한다. Hermes는 토큰을 만들거나 보지 않는다.
- 보고에는 비밀값, 토큰, `.env`의 값(`IMAGE_TAG` 제외)을 넣지 않는다.
- `.env`는 내용을 화면에 출력하지 않는다. 비교할 때도 같은지 다른지만 본다(`cmp -s`).
- 포트·컨테이너·사이트 비교와 로그도 원문을 출력하지 않는다. 같음/다름, 개수, 이름만 본다. 로그 원문은 사용자가 요청할 때만 IP를 가려서 보인다.
- IP 주소, 포트 목록, 사이트 이름 목록을 그대로 붙이지 않는다. 비교 결과만 보고한다.

**멈춤**
- 기대값과 다르게 나오면 **그 자리에서 멈추고** 보고한 뒤 사용자 지시를 기다린다. 스스로 고치거나 우회하지 않는다.
- **[멈춤]** 표시가 있는 곳에서는 기대값대로 나왔더라도 보고하고, 사용자가 "진행"이라고 할 때까지 기다린다.

## 업데이트 대상 (고정값)

| 항목 | 값 |
|---|---|
| 커밋 | `55734a767165317a02643fda2601153ca82b5b60` |
| 이미지 | `ghcr.io/huynsolm/biny-ai:55734a767165317a02643fda2601153ca82b5b60` (공개, 로그인 불필요) |
| 이미지 digest | `sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` |
| 이전 버전(1.5단계) | `99af329f3f1555ede7ac7a97ac55da22747da1ce` |
| GitHub Actions | 테스트, Windows 테스트, 이미지 빌드, 스모크 테스트(실제 실행·로그인·백업·보고 프로그램 해시) 모두 통과 |

배포 파일 sha256은 1단계와 같다(바뀌지 않았다):

| 파일 | sha256 |
|---|---|
| `/opt/biny-ai/docker-compose.yml` | `dac8a094eea9d5dc3e4a094517cf7448a03df0278bb0f450254b816385e9ca63` |
| `/root/biny-ai-predeploy/biny-ai.conf` | `c67b3c9043516dc463417c6e49d42f3c67abfafca0717c1e4d73b18c07dc7ab3` |

PC 보고 프로그램 파일 sha256(`docs/agent-checksums.md`와 같다):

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
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:99af329f3f1555ede7ac7a97ac55da22747da1ce 2>/dev/null || echo "이전 이미지 없음"
docker compose version
docker compose up --help | grep -q -- '--pull' && echo "pull-flag ok" || echo "pull-flag 없음"
docker inspect --format '{{.State.Health.Status}}' biny-ai 2>/dev/null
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
| `IMAGE_TAG` | `IMAGE_TAG=99af329f3f1555ede7ac7a97ac55da22747da1ce` |
| 실행 중인 이미지 | `ghcr.io/huynsolm/biny-ai:99af329f3f1555ede7ac7a97ac55da22747da1ce` (`.env`와 같아야 함) |
| 이전 이미지(되돌리기용) | 로컬에 있음, digest에 `sha256:54541364ecb833a3003e3c65f4a13ecb0e4be8fab8a1f3bf21ed1dc5718b0167` 포함 |
| `docker compose version` | v2 이상(v2.x, v5.x 등). 값을 보고에 적는다. 실제로 필요한 것은 아래 `--pull` 지원이다 |
| `--pull` 지원 | `pull-flag ok` (`pull-flag 없음`이면 멈춘다. 3단계에서 `up --pull never`를 쓴다) |
| health 상태 | `healthy` |
| sha256 두 개 | 위 표와 같음 |
| 내부·HTTPS health | 둘 다 `{"ok":true}` |
| 메모리 | available 400MB 이상 |
| 디스크 | 여유 1GB 이상, 그리고 `data` 크기의 3배 이상 |

**`IMAGE_TAG`나 실행 중인 이미지가 `99af329...`가 아니면**, 또는 둘이 서로 다르면 멈추고 그 값을 보고한다.
- `f21c8a3...`이면 1.5단계 업데이트가 아직 안 된 서버다. 이 문서를 계속 따르지 않는다.
- `biny-ai` 컨테이너나 `.env`가 없으면 "1단계 미배포"라고 보고한다.

업데이트 전 상태를 남긴다(5단계에서 비교한다). `sites.txt`는 1단계에서 만든 파일을 그대로 쓴다.

```bash
cd /root/biny-ai-predeploy
T=$(date +%Y%m%d-%H%M%S); echo "$T" > update-2.stamp
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-before-2.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-before-2.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-before-2.txt
docker ps -q | xargs -r docker inspect --format '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' | grep -v '^/biny-ai ' | sort > containers-detail-before-2.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-before-2.txt
wc -l < sites.txt
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

**[멈춤]** 사용자에게 아래를 보고하고 "진행"을 기다린다.
- 위 표의 각 항목: 통과 또는 실패와 그 값(IP는 적지 않는다).
- 기존 사이트 수와 응답 코드 분포. 예: `12개: 200×10, 301×2`. 사이트 이름은 적지 않는다.
- 지금 `biny-ai` 메모리 사용량과 `data` 폴더 크기.

---

## 2. 되돌릴 준비 (버전 기록, `.env` 백업, DB 백업)

이번에는 DB 구조가 바뀌므로 **DB 백업이 반드시 성공해야** 다음 단계로 간다.

```bash
cd /root/biny-ai-predeploy && T=$(cat update-2.stamp)
grep '^IMAGE_TAG=' /opt/biny-ai/.env | tee -a image-history.txt
cp -p /opt/biny-ai/.env env-before-2-$T && chmod 600 env-before-2-$T
OUT=$(cd /opt/biny-ai && docker compose exec -T biny-ai node server/dist/auth/cli.js backup-now); RC=$?
echo "exit=$RC"; echo "$OUT"
NAME=$(printf '%s\n' "$OUT" | sed -n 's#^백업했습니다: /backups/\(before-update-[0-9-]*\.db\)$#\1#p')
echo "name=$NAME"
B=/opt/biny-ai/backups/$NAME
test "$RC" -eq 0 && test -n "$NAME" && test -s "$B" && ls -l "$B" && sha256sum "$B" | tee update-2-backup.txt
```

| 확인 | 기대값 |
|---|---|
| `image-history.txt`에 추가된 줄 | `IMAGE_TAG=99af329...` |
| `exit` | `0` |
| `backup-now` 출력 | `백업했습니다: /backups/before-update-<시각>.db` 한 줄 |
| `name` | 비어 있지 않고 `before-update-`로 시작 |
| `ls -l` | 그 파일 하나, 크기가 0이 아님, 권한 `-rw-------` |
| `sha256sum` | 한 줄이 출력되고 `update-2-backup.txt`에 저장됨 |

최신 파일을 `ls`로 고르지 않는다. `backup-now`가 출력한 그 파일만 쓴다.

백업 사본이 온전한지 읽기 전용으로 검사한다. 운영 DB(`/opt/biny-ai/data/`)는 열지 않는다. 지금 실행 중인 컨테이너(이전 버전)의 Node로 `/backups` 안의 사본만 연다.

이 블록은 앞 블록과 다른 셸에서 실행해도 되도록 기록 파일에서 파일 이름을 다시 읽는다.

```bash
sha256sum -c /root/biny-ai-predeploy/update-2-backup.txt
NAME=$(basename "$(awk 'NR==1{print $2}' /root/biny-ai-predeploy/update-2-backup.txt)"); echo "name=$NAME"
cd /opt/biny-ai && docker compose exec -T biny-ai node -e "const D=require('better-sqlite3');const d=new D('/backups/'+process.argv[1],{readonly:true,fileMustExist:true});console.log('integrity',d.pragma('integrity_check',{simple:true}));console.log('fk',d.pragma('foreign_key_check').length);d.close()" "$NAME"
```

| 확인 | 기대값 |
|---|---|
| `sha256sum -c` | `...before-update-<시각>.db: OK` |
| `name` | 2단계 첫 블록의 `name`과 같음 |
| `integrity` | `ok` |
| `fk` | `0` |

검사하면서 `backups` 폴더에 같은 이름의 빈 `-wal`, `-shm` 파일이 생길 수 있다. 백업 본체(`.db`)와 되돌리기에는 영향이 없으므로 그대로 둔다.

위 두 표 중 하나라도 다르면 멈춘다. 업데이트를 진행하지 않는다.

**[멈춤]** 백업 파일 이름, 크기, sha256, 무결성 결과를 보고하고 "진행"을 기다린다.

## 3. 이미지 바꾸기

먼저 새 이미지를 받기만 하고 digest를 확인한다. 이때는 `.env`도 컨테이너도 바꾸지 않는다.

```bash
NEW=55734a767165317a02643fda2601153ca82b5b60
docker pull ghcr.io/huynsolm/biny-ai:$NEW
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:$NEW
```

| 확인 | 기대값 |
|---|---|
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` 포함 |

다르면 멈춘다. 아직 아무것도 바뀌지 않았으므로 되돌릴 것이 없다.

일치하면 `.env`의 `IMAGE_TAG`만 바꾼다. 다른 줄이 바뀌지 않았는지는 내용을 출력하지 않고 확인한다.

```bash
NEW=55734a767165317a02643fda2601153ca82b5b60
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$NEW/" /opt/biny-ai/.env
grep -c "^IMAGE_TAG=$NEW$" /opt/biny-ai/.env
cmp -s <(grep -v '^IMAGE_TAG=' /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp)) <(grep -v '^IMAGE_TAG=' /opt/biny-ai/.env) && echo "다른 줄 변화 없음" || echo "IMAGE_TAG 외 변경 있음"
stat -c '%a %u:%g' /opt/biny-ai/.env
```

| 확인 | 기대값 |
|---|---|
| `grep -c` | `1` |
| 비교 | `다른 줄 변화 없음` |
| `.env` 권한 | `600 0:0` |

`IMAGE_TAG 외 변경 있음`이 나오면 멈추고 그 문장만 보고한다(내용은 적지 않는다). 이때 `.env`는 백업으로 되돌려 둔다: `cp -p /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp) /opt/biny-ai/.env`.

이미 받아 둔 이미지로만 컨테이너를 다시 만든다(다시 받지 않는다). 마이그레이션 005는 이때 적용된다.

```bash
cd /opt/biny-ai && docker compose up -d --no-deps --pull never biny-ai; echo "up-exit=$?"
```

**`up-exit`가 `0`이 아니면** 아래 확인 블록으로 가지 않는다. "3-1. `up` 실패 시"로 간다.

`up-exit=0`이면 20초 기다린 뒤 확인한다.

```bash
sleep 20
curl -fsS http://127.0.0.1:3080/api/health; echo
docker inspect --format '{{.Config.Image}}' biny-ai
docker inspect --format '{{.Config.User}} {{.HostConfig.Memory}} {{.State.Health.Status}} {{.HostConfig.ReadonlyRootfs}}' biny-ai
docker inspect --format '{{join .RepoDigests " "}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
L=$(ss -tln | awk '$4 ~ /:3080$/ {print $4}' | sort -u); [ "$L" = "127.0.0.1:3080" ] && echo "3080 내부 전용 정상" || echo "3080 바인딩 비정상"
if LOGS=$(docker logs --since 2m biny-ai 2>&1); then echo "log-errors=$(printf '%s\n' "$LOGS" | grep -ciE 'error|migrat' || true)"; else echo "로그 조회 실패"; fi
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| 실행 이미지 | `ghcr.io/huynsolm/biny-ai:55734a767165317a02643fda2601153ca82b5b60` |
| inspect | `10001:10001 268435456 healthy true` |
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` 포함 |
| 3080 | `3080 내부 전용 정상` |
| 로그 | `log-errors=0` (`로그 조회 실패`면 검증 실패로 보고하고 멈춘다. 0이 아니면 개수만 보고한다) |

`healthy`가 아니면 20초 더 기다려 한 번 더 확인한다. 그래도 아니면 아래 요약을 보고하고 멈춘다. 스스로 되돌리지 않는다. 이 명령은 IP를 가리고, 오류·경고 줄만 최대 20줄, 줄마다 200자까지 보인다.

```bash
docker logs --tail 200 biny-ai 2>&1 | grep -iE 'error|warn|migrat|fail' | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/<IP>/g' | cut -c1-200 | tail -n 20
```

### 3-1. `up` 실패 시 (`up-exit`가 0이 아닐 때)

`.env`는 이미 새 버전으로 바뀐 상태다. 먼저 컨테이너 상태만 읽는다. 아무것도 바꾸지 않는다.

```bash
docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' biny-ai 2>/dev/null || echo "biny-ai 컨테이너 없음"
curl -fsS -m 5 http://127.0.0.1:3080/api/health; echo
```

| 상태 | 처리 |
|---|---|
| `...:99af329... running healthy`이고 health가 `{"ok":true}` (이전 컨테이너가 그대로 정상) | `.env`만 백업으로 되돌린다(아래 명령). 컨테이너는 건드리지 않는다. "업데이트 안 됨, 이전 버전 정상, `.env` 복구함"으로 보고한다. |
| `biny-ai 컨테이너 없음`, 또는 `running`이 아님 | 서비스가 멈춘 상태다. `.env`도 컨테이너도 건드리지 않고 상태를 보고한 뒤 사용자 지시를 기다린다. |
| `...:55734a7...`인데 `healthy`가 아님 | 새 버전이 시작되며 마이그레이션이 이미 적용됐을 수 있다. 아무것도 바꾸지 않고, 위의 로그 요약 명령 결과와 함께 보고한 뒤 기다린다. |
| 그 밖의 경우(어느 버전인지 판단할 수 없음) | 더 바꾸지 않고 그대로 보고한 뒤 기다린다. |

첫 번째 경우에만 쓰는 `.env` 복구 명령:

```bash
cp -p /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp) /opt/biny-ai/.env
grep '^IMAGE_TAG=' /opt/biny-ai/.env
```

기대값: `IMAGE_TAG=99af329f3f1555ede7ac7a97ac55da22747da1ce`.

되돌리기(컨테이너 교체, DB 복원)는 어떤 경우에도 사용자가 요청할 때만 한다.

## 4. HTTPS로 새 버전 확인

```bash
curl -fsS https://ai.biny.cloud/api/health; echo
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/me
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/office
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/devices
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/agent/ping
curl -s -o /dev/null -w '%{http_code}\n' -H 'Authorization: Bearer not-a-real-token' https://ai.biny.cloud/api/agent/ping
for f in aidash-report.cjs install.ps1 uninstall.ps1; do printf '%s ' "$f"; curl -fsS "https://ai.biny.cloud/agent/$f" | sha256sum | cut -d' ' -f1; done
curl -sI https://ai.biny.cloud/ | grep -iE '^(cache-control|content-security-policy):'
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| `/api/me` | `401` (로그인 전이므로 정상) |
| `/api/office` | `401` |
| `/api/devices` | `401` (로그인이 필요함) |
| `/api/agent/ping` 토큰 없음 | `401` |
| `/api/agent/ping` 가짜 토큰 | `401` |
| 보고 프로그램 파일 3개 | 해시가 위 "PC 보고 프로그램 파일" 표와 모두 같음 |
| `/` cache-control | `no-cache` |
| `/` CSP | `default-src 'self'`로 시작 |

해시가 하나라도 다르면 멈추고 보고한다. PC 설치는 이 해시로 확인하므로 다르면 설치가 거부된다.

## 5. 기존 서비스 확인

```bash
cd /root/biny-ai-predeploy
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-after-2.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-after-2.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-after-2.txt
docker ps -q | xargs -r docker inspect --format '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' | grep -v '^/biny-ai ' | sort > containers-detail-after-2.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-after-2.txt
for k in ports procs containers containers-detail sites; do cmp -s $k-before-2.txt $k-after-2.txt && echo "$k 같음" || echo "$k 다름"; done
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
echo "ports 바뀐 줄 수: $(diff ports-before-2.txt ports-after-2.txt | grep -c '^[<>]')"
echo "procs 바뀐 줄 수: $(diff procs-before-2.txt procs-after-2.txt | grep -c '^[<>]')"
echo "달라진 컨테이너:"; diff containers-before-2.txt containers-after-2.txt | awk '/^[<>]/{print $2}' | sort -u
echo "달라진 컨테이너(상세):"; diff containers-detail-before-2.txt containers-detail-after-2.txt | awk '/^[<>]/{print $2}' | sort -u
echo "달라진 사이트:"; diff sites-before-2.txt sites-after-2.txt | awk '/^[<>]/{print $2}' | sort -u
```

- containers-detail만 다르면 30초 뒤 한 번 더 비교한다(health가 `starting`일 수 있다). 계속 다르면 컨테이너 이름만 보고한다.
- sites가 다르면 그 사이트 하나만 다시 확인한다(일시적인 오류일 수 있다). 계속 다르면 그 이름만 보고한다.
- ports, procs가 다르면 바뀐 줄 수만 보고한다. 주소나 프로세스 원문은 적지 않는다.

## 6. 사용자 확인 (Hermes는 하지 않는다)

사용자가 브라우저와 각 PC에서 확인한다.

1. `https://ai.biny.cloud`에 로그인하면 기존처럼 픽셀 오피스와 보드가 나온다. 기존 업무와 이벤트가 그대로 있다.
2. 설정 화면의 기기 목록이 열린다.
3. 집 PC와 회사 PC에서 `docs/stage2-field-check.md`의 순서대로 기기 등록, 설치, 현장 확인을 한다.

---

## 7. 완료 보고 형식

```
[BINY AI 2단계 업데이트 보고]
- 결과: 성공 / 실패(멈춘 단계: N)
- 이미지: 99af329 → 55734a7 (실행 전 digest 일치: 예/아니오, 실행 후 digest 일치: 예/아니오)
- 컨테이너: 10001:10001, 256MB, healthy, read-only, 내부 전용 포트 확인 완료
- 마이그레이션: 시작 로그 조회 성공, 오류 0건
- HTTPS: health ok, /api/me·/api/office·/api/devices 401, /api/agent/ping 토큰 없음·가짜 토큰 401, / no-cache
- 보고 프로그램 파일 해시: 3개 모두 일치 / 불일치(파일 이름)
- 기존 서비스: ports / procs / containers / containers-detail / sites 모두 같음(사이트 N개, 재시작된 컨테이너 0개)
- biny-ai 메모리: 업데이트 전 XX MiB → 후 XX MiB
- 되돌리기 준비: image-history.txt 기록, env-before-2-<시각>, DB 백업 파일 이름·크기·sha256, 무결성 ok·fk 0
- 특이사항: (없으면 "없음")
```

## 되돌리기 (사용자가 요청할 때만)

### A. 이미지만 되돌리기 (먼저 이것)

마이그레이션 005는 칸과 인덱스를 **더하기만** 한다. 이전 버전(`99af329`)은 새 칸을 쓰지 않고 무시하며, 이미 적용된 마이그레이션 기록도 문제 삼지 않는다. 그래서 이미지만 되돌려도 동작한다. 업데이트 뒤에 쌓인 PC 이벤트도 남는다.

먼저 이전 이미지를 확보하고 digest를 확인한다. 이때는 아직 아무것도 멈추지 않는다.

```bash
OLD=99af329f3f1555ede7ac7a97ac55da22747da1ce
docker image inspect ghcr.io/huynsolm/biny-ai:$OLD >/dev/null 2>&1 || docker pull ghcr.io/huynsolm/biny-ai:$OLD
docker image inspect --format '{{join .RepoDigests " "}}' ghcr.io/huynsolm/biny-ai:$OLD
```

기대값: `ghcr.io/huynsolm/biny-ai@sha256:54541364ecb833a3003e3c65f4a13ecb0e4be8fab8a1f3bf21ed1dc5718b0167` 포함. 다르거나 이미지를 받지 못하면 멈춘다. 지금 컨테이너는 그대로 둔다.

일치하면 바꾼다.

```bash
cd /opt/biny-ai && docker compose down
cp -p /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp) /opt/biny-ai/.env
grep '^IMAGE_TAG=' /opt/biny-ai/.env
docker compose up -d --no-deps --pull never biny-ai; echo "up-exit=$?"
sleep 20
docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' biny-ai
docker inspect --format '{{join .RepoDigests " "}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
curl -fsS http://127.0.0.1:3080/api/health; echo
```

| 확인 | 기대값 |
|---|---|
| `up-exit` | `0` |
| RepoDigests | `sha256:54541364...` 포함 |
| `IMAGE_TAG` | `99af329f3f1555ede7ac7a97ac55da22747da1ce` |
| inspect | `...:99af329... healthy` |
| health | `{"ok":true}` |

이전 버전에도 이벤트 수집 API(`POST /api/events`)가 있으므로, 이미 설치된 PC는 되돌린 뒤에도 이벤트를 계속 보낼 수 있다. 다만 2단계에서 더한 기능은 쓸 수 없다.
- 이벤트에 보낸 기기가 기록되지 않는다.
- 새 PC 설치(`/agent/*`), 연결 확인(`/api/agent/ping`), 설정 화면의 기기별 최근 이벤트가 동작하지 않는다.
- 이전 버전이 모르는 이벤트(예: Claude 작업 중단)는 반영되지 않거나 버려질 수 있다.

되돌린 상태가 길어지면 사용자가 각 PC에서 자동 수집을 잠시 멈추고(`--uninstall-hooks`), 다시 업데이트한 뒤 `docs/stage2-field-check.md`로 다시 확인한다. Hermes는 PC에 손대지 않는다.

### B. DB까지 되돌리기 (사용자가 따로 요청할 때만)

A로 해결되지 않을 때만 한다. **업데이트 뒤에 들어온 모든 데이터(PC 이벤트, 등록한 기기, 바꾼 업무)가 사라진다.** `deploy/README.md`의 "업데이트 되돌리기" 순서를 따르고, 백업 파일은 `/root/biny-ai-predeploy/update-2-backup.txt`에 적힌 것을 쓴다.

```bash
cat /root/biny-ai-predeploy/update-2-backup.txt
```

파일이 백업 때와 같은지 먼저 확인한다(`sha256sum -c`는 파일에 적힌 경로를 확인한다).

```bash
sha256sum -c /root/biny-ai-predeploy/update-2-backup.txt
```

기대값: `...: OK`. 다르면 멈춘다.

순서: A의 이전 이미지 확보·digest 확인 → 컨테이너 `down` → `.env`를 이전 버전으로(A와 같음) → 백업 파일로 DB 덮어쓰기(`-wal`, `-shm` 삭제, 소유자 `10001:10001`, 권한 `600`) → `up -d` → healthy와 로그인 확인.
