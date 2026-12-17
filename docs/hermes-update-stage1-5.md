# Hermes 업데이트 지시서: BINY AI Command Center 1.5단계 (AI 오피스)

이 문서는 서버를 관리하는 Hermes가 그대로 따라 하는 **업데이트** 절차다. 1단계 첫 배포(`docs/hermes-deploy-stage1.md`)가 끝난 서버에서 이미지 버전만 바꾼다.

이번 업데이트에서 바뀌는 것:
- **바뀌는 것:** 이미지 버전 하나뿐이다.
- **바뀌지 않는 것:**
  - 배포 파일(`docker-compose.yml`, `.env` 형식, nginx 설정)
  - DB 구조(새 마이그레이션 없음)
  - 포트, 메모리 한도, 실행 계정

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

**바꾸는 것은 아래뿐이다**
- `/opt/biny-ai/.env`의 `IMAGE_TAG` 한 줄. 바꾸기 전에 백업한다.
- 컨테이너 `biny-ai`를 새 이미지로 다시 만든다(데이터 폴더는 그대로).
- `/root/biny-ai-predeploy/`에 기록 파일을 추가한다.
- `/opt/biny-ai/backups/`에 업데이트 직전 DB 백업 1개를 추가한다.

**비밀값**
- `set-password`, `setup-totp`는 실행하지 않는다. 이번 업데이트에는 필요 없다.
- 보고에는 비밀값, 토큰, `.env`의 값(`IMAGE_TAG` 제외)을 넣지 않는다.
- IP 주소, 포트 목록, 사이트 이름 목록을 그대로 붙이지 않는다. 비교 결과만 보고한다.

**멈춤**
- 기대값과 다르게 나오면 **그 자리에서 멈추고** 보고한 뒤 사용자 지시를 기다린다. 스스로 고치거나 우회하지 않는다.
- **[멈춤]** 표시가 있는 곳에서는 기대값대로 나왔더라도 보고하고, 사용자가 "진행"이라고 할 때까지 기다린다.

## 업데이트 대상 (고정값)

| 항목 | 값 |
|---|---|
| 커밋 | `99af329f3f1555ede7ac7a97ac55da22747da1ce` |
| 이미지 | `ghcr.io/huynsolm/biny-ai:99af329f3f1555ede7ac7a97ac55da22747da1ce` (공개, 로그인 불필요) |
| 이미지 digest | `sha256:54541364ecb833a3003e3c65f4a13ecb0e4be8fab8a1f3bf21ed1dc5718b0167` |
| 이전 버전(1단계) | `f21c8a3d55cbb45f3c251ee2ec74e2b070287f18` |
| GitHub Actions | 테스트, 이미지 빌드, 스모크 테스트(실제 실행·로그인·백업) 모두 통과 |

배포 파일 sha256은 1단계와 같다(바뀌지 않았다):

| 파일 | sha256 |
|---|---|
| `/opt/biny-ai/docker-compose.yml` | `dac8a094eea9d5dc3e4a094517cf7448a03df0278bb0f450254b816385e9ca63` |
| `/root/biny-ai-predeploy/biny-ai.conf` | `c67b3c9043516dc463417c6e49d42f3c67abfafca0717c1e4d73b18c07dc7ab3` |

---

## 1. 사전 확인 (읽기만, 서버를 바꾸지 않음)

먼저 1단계 배포가 끝난 서버인지 확인한다.

```bash
docker ps -a --filter name=^biny-ai$ --format '{{.Names}} {{.Status}}'
grep -c '^IMAGE_TAG=' /opt/biny-ai/.env 2>/dev/null || echo "env 없음"
grep '^IMAGE_TAG=' /opt/biny-ai/.env 2>/dev/null
docker inspect --format '{{.State.Health.Status}}' biny-ai 2>/dev/null
sha256sum /opt/biny-ai/docker-compose.yml /root/biny-ai-predeploy/biny-ai.conf
curl -fsS http://127.0.0.1:3080/api/health; echo
curl -fsS https://ai.biny.cloud/api/health; echo
free -m | awk '/Mem:/{print "available MB:", $7}'
df -h / | awk 'NR==2{print "disk free:", $4}'
```

| 확인 | 기대값 |
|---|---|
| 컨테이너 | `biny-ai Up ... (healthy)` |
| `IMAGE_TAG` | `IMAGE_TAG=f21c8a3d55cbb45f3c251ee2ec74e2b070287f18` |
| health 상태 | `healthy` |
| sha256 두 개 | 위 표와 같음 |
| 내부·HTTPS health | 둘 다 `{"ok":true}` |
| 메모리 | available 400MB 이상 |
| 디스크 | 여유 1GB 이상 |

**`biny-ai` 컨테이너가 없거나 `/opt/biny-ai/.env`가 없으면** 1단계 배포가 아직 끝나지 않은 서버다.
- 여기서 멈추고 "1단계 미배포"라고 보고한다.
- 이 문서를 계속 따르지 않는다.
- 사용자가 1단계 지시서부터 진행할지 정한다.

업데이트 전 상태를 남긴다(5단계에서 비교한다). `sites.txt`는 1단계에서 만든 파일을 그대로 쓴다.

```bash
cd /root/biny-ai-predeploy
T=$(date +%Y%m%d-%H%M%S); echo "$T" > update-1-5.stamp
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-before-1-5.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-before-1-5.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-before-1-5.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-before-1-5.txt
wc -l < sites.txt
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

**[멈춤]** 사용자에게 아래를 보고하고 "진행"을 기다린다.
- 위 표의 각 항목: 통과 또는 실패와 그 값(IP는 적지 않는다).
- 기존 사이트 수와 응답 코드 분포. 예: `12개: 200×10, 301×2`. 사이트 이름은 적지 않는다.
- 지금 `biny-ai` 메모리 사용량.

---

## 2. 되돌릴 준비 (버전 기록, `.env` 백업, DB 백업)

```bash
cd /root/biny-ai-predeploy && T=$(cat update-1-5.stamp)
grep '^IMAGE_TAG=' /opt/biny-ai/.env | tee -a image-history.txt
cp -p /opt/biny-ai/.env /root/biny-ai-predeploy/env-before-1-5-$T && chmod 600 /root/biny-ai-predeploy/env-before-1-5-$T
cd /opt/biny-ai && docker compose exec -T biny-ai node server/dist/auth/cli.js backup-now
ls -l /opt/biny-ai/backups | tail -n 3
```

| 확인 | 기대값 |
|---|---|
| `image-history.txt`에 추가된 줄 | `IMAGE_TAG=f21c8a3...` |
| `backup-now` | `백업했습니다: ...db` 한 줄 |
| `backups` 목록 | 방금 만든 백업 파일이 보임 |

백업이 실패하면 멈춘다. 업데이트를 진행하지 않는다.

## 3. 이미지 바꾸기

```bash
NEW=99af329f3f1555ede7ac7a97ac55da22747da1ce
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$NEW/" /opt/biny-ai/.env
grep -c "^IMAGE_TAG=$NEW$" /opt/biny-ai/.env
diff <(grep -v '^IMAGE_TAG=' /root/biny-ai-predeploy/env-before-1-5-$(cat /root/biny-ai-predeploy/update-1-5.stamp)) <(grep -v '^IMAGE_TAG=' /opt/biny-ai/.env) && echo "다른 줄 변화 없음"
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
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| inspect | `10001:10001 268435456 healthy true` |
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:54541364ecb833a3003e3c65f4a13ecb0e4be8fab8a1f3bf21ed1dc5718b0167` |
| 3080 | `127.0.0.1:3080`로만 열림(`0.0.0.0:3080` 아님) |

`healthy`가 아니면 20초 더 기다려 한 번 더 확인한다. 그래도 아니면 아래를 보고하고 멈춘다. 스스로 되돌리지 않는다.

```bash
docker logs --tail 50 biny-ai
```

## 4. HTTPS로 새 버전 확인

```bash
curl -fsS https://ai.biny.cloud/api/health; echo
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/me
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/office
curl -sI https://ai.biny.cloud/ | grep -iE '^(cache-control|content-security-policy):'
A=$(curl -s https://ai.biny.cloud/ | grep -oE '/assets/[^"]+\.js' | head -1); echo "$A"
curl -sI "https://ai.biny.cloud$A" | grep -i '^cache-control:'
curl -sI https://ai.biny.cloud/fonts/pixel/pixel.css | grep -iE '^(HTTP/|cache-control:)'
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| `/api/me` | `401` (로그인 전이므로 정상) |
| `/api/office` | `401` (새 API, 로그인이 필요함) |
| `/` cache-control | `no-cache` |
| `/` CSP | `default-src 'self'`로 시작 |
| `/assets/...js` | 경로가 출력되고 `public, max-age=31536000, immutable` |
| `/fonts/pixel/pixel.css` | `200`, `public, max-age=604800` |

## 5. 기존 서비스 확인

```bash
cd /root/biny-ai-predeploy
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-after-1-5.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-after-1-5.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-after-1-5.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-after-1-5.txt
echo "== ports"; diff ports-before-1-5.txt ports-after-1-5.txt
echo "== procs"; diff procs-before-1-5.txt procs-after-1-5.txt
echo "== containers"; diff containers-before-1-5.txt containers-after-1-5.txt
echo "== sites"; diff sites-before-1-5.txt sites-after-1-5.txt
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

| 확인 | 기대값 |
|---|---|
| ports, procs, containers, sites | 네 개 모두 차이 없음 |
| 메모리 | `biny-ai` 사용량이 256MiB 한도의 절반 이하 |

sites에 차이가 있으면 그 사이트 하나만 다시 확인한다(일시적인 오류일 수 있다). 계속 다르면 보고한다. 이때는 그 이름을 적어도 된다.

## 6. 사용자 확인 (Hermes는 하지 않는다)

사용자가 브라우저에서 확인한다.

1. `https://ai.biny.cloud`에 로그인하면 첫 화면이 **픽셀 오피스**로 나온다.
2. 메뉴 "오피스" 화면 위쪽 [보드]를 누르면 기존 보드(`/board`)로 간다.
3. 미리보기 스위치를 켜면(`/?demo=1`) "미리보기 데이터입니다. 실제 AI 활동이 아닙니다" 띠와 움직이는 캐릭터가 나온다.
4. 실제 데이터에서는 아직 자동 수집(2단계)이 없으므로, 자동 수집 도구가 "미연결"(빈 의자)로 보이는 것이 정상이다.

---

## 7. 완료 보고 형식

```
[BINY AI 1.5단계 업데이트 보고]
- 결과: 성공 / 실패(멈춘 단계: N)
- 이미지: f21c8a3 → 99af329 (digest 일치: 예/아니오)
- 컨테이너: 10001:10001, 256MB, healthy, read-only, 127.0.0.1:3080만
- HTTPS: health ok, /api/me 401, /api/office 401, / no-cache, assets immutable, fonts 7일
- 기존 서비스: ports / procs / containers / sites 모두 차이 없음(사이트 N개)
- biny-ai 메모리: 업데이트 전 XX MiB → 후 XX MiB
- 되돌리기 준비: image-history.txt 기록, env-before-1-5-<시각>, DB 백업 파일 이름
- 특이사항: (없으면 "없음")
```

## 되돌리기 (사용자가 요청할 때만)

이번 업데이트는 DB 구조를 바꾸지 않았다. 그래서 이전 이미지로 바꾸는 것만으로 되돌릴 수 있다.

```bash
cd /opt/biny-ai && docker compose down
cp -p /root/biny-ai-predeploy/env-before-1-5-$(cat /root/biny-ai-predeploy/update-1-5.stamp) /opt/biny-ai/.env
grep '^IMAGE_TAG=' /opt/biny-ai/.env
docker compose up -d
sleep 20
docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' biny-ai
```

| 확인 | 기대값 |
|---|---|
| `IMAGE_TAG` | `f21c8a3d55cbb45f3c251ee2ec74e2b070287f18` |
| inspect | `...:f21c8a3... healthy` |

DB까지 업데이트 직전으로 되돌리는 것은 사용자가 따로 요청할 때만 한다. 그 절차는 `deploy/README.md`의 "업데이트 되돌리기" 3단계를 따른다. 이 문서 2단계에서 만든 백업 파일을 쓴다.
