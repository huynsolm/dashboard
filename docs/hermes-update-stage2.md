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
| health 상태 | `healthy` |
| sha256 두 개 | 위 표와 같음 |
| 내부·HTTPS health | 둘 다 `{"ok":true}` |
| 메모리 | available 400MB 이상 |
| 디스크 | 여유 1GB 이상, 그리고 `data` 크기의 3배 이상 |

**`IMAGE_TAG`가 `99af329...`가 아니면** 멈추고 그 값을 보고한다.
- `f21c8a3...`이면 1.5단계 업데이트가 아직 안 된 서버다. 이 문서를 계속 따르지 않는다.
- `biny-ai` 컨테이너나 `.env`가 없으면 "1단계 미배포"라고 보고한다.

업데이트 전 상태를 남긴다(5단계에서 비교한다). `sites.txt`는 1단계에서 만든 파일을 그대로 쓴다.

```bash
cd /root/biny-ai-predeploy
T=$(date +%Y%m%d-%H%M%S); echo "$T" > update-2.stamp
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-before-2.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-before-2.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-before-2.txt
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
cp -p /opt/biny-ai/.env /root/biny-ai-predeploy/env-before-2-$T && chmod 600 /root/biny-ai-predeploy/env-before-2-$T
cd /opt/biny-ai && docker compose exec -T biny-ai node server/dist/auth/cli.js backup-now
ls -l /opt/biny-ai/backups | tail -n 3
```

| 확인 | 기대값 |
|---|---|
| `image-history.txt`에 추가된 줄 | `IMAGE_TAG=99af329...` |
| `backup-now` | `백업했습니다: ...db` 한 줄 |
| `backups` 목록 | 방금 만든 백업 파일이 보이고, 크기가 0이 아님 |

방금 만든 `before-update-<시각>.db`의 서버 경로를 기록해 둔다. 되돌릴 때 쓴다.

```bash
B=$(ls -t /opt/biny-ai/backups/before-update-*.db | head -1); echo "$B" | tee /root/biny-ai-predeploy/update-2-backup.txt
```

백업이 실패하거나 파일 크기가 0이면 멈춘다. 업데이트를 진행하지 않는다.

**[멈춤]** 백업 파일 이름과 크기를 보고하고 "진행"을 기다린다.

## 3. 이미지 바꾸기

```bash
NEW=55734a767165317a02643fda2601153ca82b5b60
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$NEW/" /opt/biny-ai/.env
grep -c "^IMAGE_TAG=$NEW$" /opt/biny-ai/.env
diff <(grep -v '^IMAGE_TAG=' /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp)) <(grep -v '^IMAGE_TAG=' /opt/biny-ai/.env) && echo "다른 줄 변화 없음"
stat -c '%a %u:%g' /opt/biny-ai/.env
```

| 확인 | 기대값 |
|---|---|
| `grep -c` | `1` |
| diff | `다른 줄 변화 없음` |
| `.env` 권한 | `600 0:0` |

```bash
cd /opt/biny-ai && docker compose pull && docker compose up -d
sleep 20
curl -fsS http://127.0.0.1:3080/api/health; echo
docker inspect --format '{{.Config.User}} {{.HostConfig.Memory}} {{.State.Health.Status}} {{.HostConfig.ReadonlyRootfs}}' biny-ai
docker inspect --format '{{index .RepoDigests 0}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
ss -tlnp | grep ':3080 '
docker logs --since 2m biny-ai 2>&1 | grep -ciE 'error|migrat' 
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| inspect | `10001:10001 268435456 healthy true` |
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:d3e075d550d67f0df7457f886369d7b517fd1c910bd80b1149161d5ec7a6f7c3` |
| 3080 | `127.0.0.1:3080`로만 열림(`0.0.0.0:3080` 아님) |
| 로그의 error·migrat 줄 수 | `0` (0이 아니면 그 줄만 보고한다. 토큰이 섞여 있으면 가린다) |

`healthy`가 아니면 20초 더 기다려 한 번 더 확인한다. 그래도 아니면 아래를 보고하고 멈춘다. 스스로 되돌리지 않는다.

```bash
docker logs --tail 50 biny-ai
```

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
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-after-2.txt
echo "== ports"; diff ports-before-2.txt ports-after-2.txt
echo "== procs"; diff procs-before-2.txt procs-after-2.txt
echo "== containers"; diff containers-before-2.txt containers-after-2.txt
echo "== sites"; diff sites-before-2.txt sites-after-2.txt
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

| 확인 | 기대값 |
|---|---|
| ports, procs, containers, sites | 네 개 모두 차이 없음 |
| 메모리 | `biny-ai` 사용량이 256MiB 한도의 절반 이하 |

sites에 차이가 있으면 그 사이트 하나만 다시 확인한다(일시적인 오류일 수 있다). 계속 다르면 보고한다. 이때는 그 이름을 적어도 된다.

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
- 이미지: 99af329 → 55734a7 (digest 일치: 예/아니오)
- 컨테이너: 10001:10001, 256MB, healthy, read-only, 127.0.0.1:3080만
- 마이그레이션: 시작 로그에 오류 없음
- HTTPS: health ok, /api/me·/api/office·/api/devices 401, /api/agent/ping 토큰 없음·가짜 토큰 401, / no-cache
- 보고 프로그램 파일 해시: 3개 모두 일치 / 불일치(파일 이름)
- 기존 서비스: ports / procs / containers / sites 모두 차이 없음(사이트 N개)
- biny-ai 메모리: 업데이트 전 XX MiB → 후 XX MiB
- 되돌리기 준비: image-history.txt 기록, env-before-2-<시각>, DB 백업 파일 이름과 크기
- 특이사항: (없으면 "없음")
```

## 되돌리기 (사용자가 요청할 때만)

### A. 이미지만 되돌리기 (먼저 이것)

마이그레이션 005는 칸과 인덱스를 **더하기만** 한다. 이전 버전(`99af329`)은 새 칸을 쓰지 않고 무시하며, 이미 적용된 마이그레이션 기록도 문제 삼지 않는다. 그래서 이미지만 되돌려도 동작한다. 업데이트 뒤에 쌓인 PC 이벤트도 남는다.

```bash
cd /opt/biny-ai && docker compose down
cp -p /root/biny-ai-predeploy/env-before-2-$(cat /root/biny-ai-predeploy/update-2.stamp) /opt/biny-ai/.env
grep '^IMAGE_TAG=' /opt/biny-ai/.env
docker compose up -d
sleep 20
docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' biny-ai
curl -fsS http://127.0.0.1:3080/api/health; echo
```

| 확인 | 기대값 |
|---|---|
| `IMAGE_TAG` | `99af329f3f1555ede7ac7a97ac55da22747da1ce` |
| inspect | `...:99af329... healthy` |
| health | `{"ok":true}` |

되돌린 뒤에는 PC의 보고 프로그램이 서버에 연결하지 못해 대기열에 쌓는다. PC에는 손대지 않아도 된다. 다시 업데이트하면 쌓인 것을 보낸다.

### B. DB까지 되돌리기 (사용자가 따로 요청할 때만)

A로 해결되지 않을 때만 한다. **업데이트 뒤에 들어온 모든 데이터(PC 이벤트, 등록한 기기, 바꾼 업무)가 사라진다.** `deploy/README.md`의 "업데이트 되돌리기" 순서를 따르고, 백업 파일은 `/root/biny-ai-predeploy/update-2-backup.txt`에 적힌 것을 쓴다.

```bash
cat /root/biny-ai-predeploy/update-2-backup.txt
```

순서: 컨테이너 `down` → `.env`를 이전 버전으로(A와 같음) → 백업 파일로 DB 덮어쓰기(`-wal`, `-shm` 삭제, 소유자 `10001:10001`, 권한 `600`) → `up -d` → healthy와 로그인 확인.
