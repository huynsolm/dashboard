# Hermes 배포 지시서: BINY AI Command Center 1단계 첫 배포

이 문서는 서버를 관리하는 Hermes가 그대로 따라 하는 배포 절차다. 사람용 설명은 `deploy/README.md`에 있다.

## 0. 지켜야 할 규칙 (모든 단계에 적용)

**바꾸면 안 되는 것**
- 기존 서비스를 멈추거나 재시작하거나 설정을 고치지 않는다.
  - 대상: 기존 nginx 사이트 파일, Hermes, OpenClaw, n8n, 기존 Docker 컨테이너, Telegram·Slack 설정.
  - nginx는 `reload`만 하고 `restart`는 하지 않는다.
- 다음 명령은 쓰지 않는다:
  - 방화벽 변경(`ufw`, `iptables`)
  - Docker 데몬 재시작
  - 정리 명령(`docker system prune`, `docker image prune`, `docker volume prune`)
  - 패키지 설치·업그레이드(`apt`)

**새로 만들어도 되는 것은 아래뿐이다**
- `/opt/biny-ai/`
- `/root/biny-ai-predeploy/`
- `/etc/nginx/sites-available/biny-ai`와 그 링크 `/etc/nginx/sites-enabled/biny-ai`
- 컨테이너 `biny-ai`
- `ai.biny.cloud` 인증서

**비밀번호와 2단계 인증은 Hermes가 하지 않는다**
- 6단계(관리자 비밀번호, 2단계 인증)는 **사용자가 SSH로 직접** 한다.
- Hermes는 `set-password`, `setup-totp`를 실행하지 않는다.
- QR 코드, 비밀값, 복구 코드를 보거나 옮기거나 보고하지 않는다.

**보고**
- 보고에는 비밀값, 토큰, `.env`의 값을 넣지 않는다.
- 포트 목록이나 사이트 목록 전체를 그대로 붙이지 않는다. 비교 결과(달라진 줄)만 보고한다.

**멈춤**
- 기대값과 다르게 나오면 **그 자리에서 멈추고** 결과를 보고한 뒤 사용자 지시를 기다린다. 스스로 고치거나 우회하지 않는다.
- **[멈춤]** 표시가 있는 곳에서는 기대값대로 나왔더라도 반드시 보고하고, 사용자가 "진행"이라고 할 때까지 기다린다.

## 배포 대상 (고정값)

| 항목 | 값 |
|---|---|
| 커밋 | `f21c8a3d55cbb45f3c251ee2ec74e2b070287f18` |
| 이미지 | `ghcr.io/huynsolm/biny-ai:f21c8a3d55cbb45f3c251ee2ec74e2b070287f18` (공개, 로그인 불필요) |
| 이미지 digest | `sha256:13007ec17467d4fa9b05216552ddd833ce9e0bb584abb199f25efa70feb58d32` |
| 도메인 | `ai.biny.cloud` |
| 서버 내부 포트 | `127.0.0.1:3080` (외부에 직접 열지 않는다) |
| 실행 계정 | UID 10001 (서버에 계정을 만들지 않는다) |
| 메모리 | 256MB 제한 |

받을 파일과 sha256(아래 값과 다르면 멈춘다):

| 파일 | sha256 |
|---|---|
| `deploy/docker-compose.yml` | `dac8a094eea9d5dc3e4a094517cf7448a03df0278bb0f450254b816385e9ca63` |
| `deploy/.env.example` | `2d0e7e820eeb6e29229699e46218bf916df438aa55e4090c2db32deeb3f8821b` |
| `deploy/nginx/biny-ai.conf` | `c67b3c9043516dc463417c6e49d42f3c67abfafca0717c1e4d73b18c07dc7ab3` |

---

## 1. 사전 확인 (읽기만, 서버를 바꾸지 않음)

```bash
mkdir -p /root/biny-ai-predeploy && chmod 700 /root/biny-ai-predeploy
cd /root/biny-ai-predeploy
```

DNS가 이 서버를 가리키는지 확인한다. 첫 줄의 IP가 둘째 줄 목록에 있어야 한다.

```bash
getent ahostsv4 ai.biny.cloud | awk '{print $1}' | sort -u
ip -4 -o addr show scope global | awk '{print $4}' | cut -d/ -f1
```

나머지 확인:

```bash
ss -tlnp | grep -q ':3080 ' && echo "3080 사용 중" || echo "3080 비어 있음"
getent passwd 10001; getent group 10001; echo "uid10001-check-done"
docker compose version
nginx -t 2>&1 | tail -1
ls /etc/letsencrypt/accounts >/dev/null 2>&1 && echo "certbot 계정 있음" || echo "certbot 계정 없음"
test -e /opt/biny-ai && echo "/opt/biny-ai 이미 있음" || echo "/opt/biny-ai 없음"
free -m | awk '/Mem:/{print "available MB:", $7}'
df -h / | awk 'NR==2{print "disk free:", $4}'
```

| 확인 | 기대값 |
|---|---|
| DNS | 첫 줄 IP가 둘째 줄 목록에 있음 |
| 3080 포트 | `3080 비어 있음` |
| UID 10001 | `uid10001-check-done`만 나옴(그 앞에 아무 줄도 없음) |
| docker compose | `Docker Compose version v2` 이상(v5 등 더 높은 버전도 통과). `docker compose`(플러그인)가 동작하면 된다. 옛 `docker-compose` v1만 있으면 실패 |
| nginx -t | `test is successful` |
| certbot | `certbot 계정 있음` |
| /opt/biny-ai | `/opt/biny-ai 없음` |
| 메모리 | available 600MB 이상 |
| 디스크 | 여유 2GB 이상 |
| 사이트 수(`wc -l`) | 1 이상. 0이면 멈춘다 |

배포 전 상태를 남긴다(7단계에서 비교한다):

```bash
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-before.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-before.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-before.txt
# sites-enabled 안은 심볼릭 링크라 -r이 아니라 -R(링크를 따라감)을 쓴다
grep -RhoE '^\s*server_name\s+[^;]+' /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>/dev/null | sed -E 's/^\s*server_name\s+//' | tr -s ' \t' '\n' | grep -E '^[a-z0-9.-]+\.[a-z]+$' | sort -u > sites.txt
wc -l < sites.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-before.txt
tar czf nginx-$(date +%Y%m%d-%H%M%S).tar.gz -C /etc nginx
ls -l /root/biny-ai-predeploy
```

**[멈춤]** 사용자에게 아래를 보고하고 "진행"을 기다린다.
- 위 표의 각 항목: 통과 또는 실패와 그 값. IP 주소는 적지 않고 "일치/불일치"만 적는다.
- 기존 사이트 수와 응답 코드 분포. 예: `12개: 200×10, 301×2`. 사이트 이름은 적지 않는다.
- nginx 백업 파일 이름.

---

## 2. 파일 받기와 설정

```bash
install -d -m 755 /opt/biny-ai
install -d -m 700 -o 10001 -g 10001 /opt/biny-ai/data /opt/biny-ai/backups
C=f21c8a3d55cbb45f3c251ee2ec74e2b070287f18
R=https://raw.githubusercontent.com/huynsolm/dashboard/$C
curl -fsSL "$R/deploy/docker-compose.yml" -o /opt/biny-ai/docker-compose.yml
curl -fsSL "$R/deploy/.env.example" -o /opt/biny-ai/.env
curl -fsSL "$R/deploy/nginx/biny-ai.conf" -o /root/biny-ai-predeploy/biny-ai.conf
chmod 644 /opt/biny-ai/docker-compose.yml && chmod 600 /opt/biny-ai/.env
sha256sum /opt/biny-ai/docker-compose.yml /opt/biny-ai/.env /root/biny-ai-predeploy/biny-ai.conf
```

sha256 세 개가 위 표와 같아야 한다. 하나라도 다르면 멈춘다.

이미지 버전을 넣는다(이 줄만 바꾼다):

```bash
sed -i "s/^IMAGE_TAG=$/IMAGE_TAG=$C/" /opt/biny-ai/.env
grep -c "^IMAGE_TAG=$C$" /opt/biny-ai/.env
stat -c '%a %u:%g %n' /opt/biny-ai/data /opt/biny-ai/backups /opt/biny-ai/.env
```

| 확인 | 기대값 |
|---|---|
| `grep -c` | `1` |
| `data`, `backups` | `700 10001:10001` |
| `.env` | `600 0:0` |

## 3. 컨테이너 실행

```bash
cd /opt/biny-ai && docker compose pull && docker compose up -d
sleep 15
curl -fsS http://127.0.0.1:3080/api/health; echo
docker inspect --format '{{.Config.User}} {{.HostConfig.Memory}} {{.State.Health.Status}} {{.HostConfig.ReadonlyRootfs}}' biny-ai
docker inspect --format '{{index .RepoDigests 0}}' "$(docker inspect --format '{{.Image}}' biny-ai)"
ss -tlnp | grep ':3080 '
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| inspect | `10001:10001 268435456 healthy true` |
| RepoDigests | `ghcr.io/huynsolm/biny-ai@sha256:13007ec17467d4fa9b05216552ddd833ce9e0bb584abb199f25efa70feb58d32` |
| 3080 | `127.0.0.1:3080`로만 열림(`0.0.0.0:3080` 아님) |

실패하면 아래를 보고하고 멈춘다. 컨테이너는 그대로 둔다.

```bash
docker logs --tail 50 biny-ai
```

## 4. nginx 사이트 추가

기존 사이트 파일은 열거나 고치지 않는다. 새 파일만 추가한다.

```bash
test -e /etc/nginx/sites-available/biny-ai && echo "biny-ai 사이트 파일이 이미 있음: 여기서 멈추고 보고" || echo "새 파일 추가 가능"
```

`이미 있음`이 나오면 아래를 실행하지 않고 멈춘다.

```bash
cp /root/biny-ai-predeploy/biny-ai.conf /etc/nginx/sites-available/biny-ai
ln -s /etc/nginx/sites-available/biny-ai /etc/nginx/sites-enabled/biny-ai
nginx -t
```

`nginx -t`가 실패하면 reload하지 않는다. 링크를 지우고 멈춘다.

```bash
rm /etc/nginx/sites-enabled/biny-ai
nginx -t
```

성공했으면 reload하고 확인한다.

```bash
systemctl reload nginx
curl -s -H 'Host: ai.biny.cloud' http://127.0.0.1/api/health; echo
```

기대값: `{"ok":true}`.

## 5. HTTPS 인증서

이 명령은 새 사이트 파일 `biny-ai`에만 HTTPS 설정을 추가한다.

```bash
certbot --nginx -d ai.biny.cloud --non-interactive --redirect
nginx -t
curl -fsS https://ai.biny.cloud/api/health; echo
curl -s -o /dev/null -w '%{http_code}\n' https://ai.biny.cloud/api/me
curl -s -o /dev/null -w '%{http_code}\n' http://ai.biny.cloud/
```

| 확인 | 기대값 |
|---|---|
| health | `{"ok":true}` |
| `/api/me` | `401` (로그인 전이므로 정상) |
| http | `301` (https로 이동) |

certbot이 실패하면 멈춘다. 사이트는 http로만 열린 상태로 남아 있다. 이때도 `COOKIE_SECURE=true`라서 로그인은 되지 않는다(정상).

## 6. 관리자 등록: 사용자가 직접 (Hermes는 하지 않는다)

**[멈춤]** 사용자에게 아래 문장을 그대로 보내고 기다린다.

> 서버 쪽 설치가 끝났습니다. 관리자 비밀번호와 2단계 인증은 비밀값이 들어가므로 직접 SSH로 접속해서 설정해 주세요.
>
> ```bash
> cd /opt/biny-ai && docker compose exec biny-ai node server/dist/auth/cli.js set-password
> ```
>
> ```bash
> cd /opt/biny-ai && docker compose exec biny-ai node server/dist/auth/cli.js setup-totp
> ```
>
> - 비밀번호는 12자 이상입니다.
> - 2단계 인증은 화면의 QR을 인증 앱(Google Authenticator 등)으로 찍습니다.
> - 복구 코드 8개는 안전한 곳에 보관하세요.
> - 그다음 https://ai.biny.cloud 에서 로그인해 보시고, 되면 "로그인 됨"이라고 알려 주세요.

## 7. 기존 서비스 확인 (사용자가 "로그인 됨"이라고 한 뒤)

```bash
cd /root/biny-ai-predeploy
ss -tlnp | awk 'NR>1{print $4}' | sort -u > ports-after.txt
ps -eo user,comm,args | grep -Ei 'hermes|openclaw' | grep -v grep | awk '{print $1, $2}' | sort > procs-after.txt
docker ps --format '{{.Names}} {{.Status}}' | sed 's/ (.*//; s/Up .*/Up/' | sort > containers-after.txt
while read -r h; do printf '%s %s\n' "$h" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$h/")"; done < sites.txt > sites-after.txt
echo "== ports"; diff ports-before.txt ports-after.txt
echo "== procs"; diff procs-before.txt procs-after.txt
echo "== containers"; diff containers-before.txt containers-after.txt
echo "== sites"; diff sites-before.txt sites-after.txt
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' biny-ai
```

| 확인 | 기대값 |
|---|---|
| ports | 늘어난 줄은 `127.0.0.1:3080` 하나. 줄어든 줄 없음 |
| procs | 차이 없음 |
| containers | 늘어난 줄은 `biny-ai Up` 하나. 줄어든 줄 없음 |
| sites | 차이 없음 |
| 메모리 | `biny-ai` 사용량이 256MiB 한도의 절반 이하(보통 100MiB 안팎) |

sites에 차이가 있으면 그 사이트 하나만 다시 확인한다(일시적인 오류일 수 있다). 계속 다르면 보고한다. 이때 이름은 보고해도 된다(사용자에게만 보내는 보고이므로).

---

## 8. 완료 보고 형식

```
[BINY AI 배포 보고]
- 결과: 성공 / 실패(멈춘 단계: N)
- 이미지: f21c8a3 (digest 일치: 예/아니오)
- 컨테이너: 10001:10001, 256MB, healthy, 127.0.0.1:3080만
- HTTPS: health ok, /api/me 401, http→https 301
- 기존 서비스: ports 차이 = 3080 1줄 / procs 차이 없음 / containers 차이 = biny-ai 1줄 / sites 차이 없음(N개)
- biny-ai 메모리: XX MiB
- 백업 위치: /root/biny-ai-predeploy/nginx-*.tar.gz
- 특이사항: (없으면 "없음")
```

## 되돌리기 (사용자가 요청할 때만)

```bash
cd /opt/biny-ai && docker compose down
rm -f /etc/nginx/sites-enabled/biny-ai && nginx -t && systemctl reload nginx
```

인증서 삭제(`certbot delete --cert-name ai.biny.cloud`)와 데이터 삭제(`rm -rf /opt/biny-ai`)는 사용자가 따로 요청할 때만 한다.
