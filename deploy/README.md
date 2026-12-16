# BINY AI Command Center 배포 (Hostinger KVM 2)

기존 서비스(nginx 사이트 14개, Hermes, OpenClaw, n8n 등)를 **멈추거나 고치지 않는 것**이 원칙이다.
서버에 새로 생기는 것은 아래뿐이다.

| 새로 생기는 것 | 위치 |
|---|---|
| 컨테이너 `biny-ai` 1개 (비root 전용 UID 10001, 메모리 256MB, 127.0.0.1:3080) | Docker |
| 데이터·백업·설정 | `/opt/biny-ai/` |
| nginx 사이트 파일 1개 + 링크 | `/etc/nginx/sites-available/biny-ai`, `sites-enabled/biny-ai` |
| 인증서 | `certbot --nginx -d ai.biny.cloud` (새 사이트 파일에만 적용) |

서버에서는 이미지를 빌드하지 않는다. 이미지는 GitHub Actions가 `ghcr.io/huynsolm/biny-ai`로 올린다.

---

## 1. 사전 확인

- `docs/server-survey.md`의 결정: nginx 사용, 3080 포트 비어 있음, 메모리 여유 3.5GiB, 스왑 없음.
- 배포 전 상태를 남긴다(7번에서 비교).

```bash
sudo mkdir -p /root/biny-ai-predeploy
```

```bash
sudo sh -c 'ss -tulpn > /root/biny-ai-predeploy/ports-before.txt; ps -eo pid,user,comm | grep -Ei "hermes|openclaw|node" > /root/biny-ai-predeploy/procs-before.txt'
```

```bash
sudo ss -tulpn | grep -q ':3080 ' && echo "3080 사용 중 — 멈추고 알려 주세요" || echo "3080 비어 있음"
```

## 2. DNS

Hostinger DNS에서 `ai.biny.cloud` A 레코드 → 서버 IP. 확인:

```bash
dig +short ai.biny.cloud
```

## 3. 폴더와 설정 파일

컨테이너는 전용 번호 UID 10001로 실행한다. 서버에 새 계정은 만들지 않는다.
DB와 백업에는 로그인 정보(비밀번호 해시, 2단계 인증 비밀값)가 들어 있으므로 폴더는 그 번호만 읽게 한다.

먼저 10001번을 쓰는 기존 계정이 없는지 확인한다. 아무것도 출력되지 않아야 한다(출력되면 멈추고 알려 주세요).

```bash
getent passwd 10001; getent group 10001
```

```bash
sudo install -d -m 700 -o 10001 -g 10001 /opt/biny-ai/data /opt/biny-ai/backups
```

```bash
sudo stat -c '%a %u:%g %n' /opt/biny-ai/data /opt/biny-ai/backups
```

기대값: 두 줄 모두 `700 10001:10001`. 앱은 새 파일을 `0600`(주인만 읽기)으로 만든다.

저장소의 `deploy/docker-compose.yml`, `deploy/.env.example`을 서버로 복사한 뒤:

```bash
sudo cp docker-compose.yml /opt/biny-ai/docker-compose.yml && sudo cp .env.example /opt/biny-ai/.env && sudo chmod 600 /opt/biny-ai/.env
```

`/opt/biny-ai/.env`의 `IMAGE_TAG=`에 배포할 커밋 SHA(GitHub Actions에서 스모크 테스트까지 통과한 것)를 넣는다. 비어 있으면 compose가 실행을 거부한다.

`HOST_PORT`는 3080 그대로 둔다(서버 조사에서 비어 있음 확인). 바꿔야 한다면 같은 번호로 세 곳을 함께 바꾼다: `.env`의 `HOST_PORT`, nginx 사이트 파일의 `proxy_pass http://127.0.0.1:<포트>`, 이 문서의 확인 명령(1·4번의 `3080`). 컨테이너 안 포트는 3080 고정이라 바꾸지 않는다.

## 4. 컨테이너 실행

이미지가 비공개라면 먼저 GitHub의 `read:packages` 권한 토큰으로 로그인한다(이미지에는 비밀 값이 없으므로 GitHub 패키지 설정에서 공개로 바꿔도 된다).

```bash
cd /opt/biny-ai && sudo docker compose pull && sudo docker compose up -d
```

```bash
sleep 10; curl -fsS http://127.0.0.1:3080/api/health; sudo docker inspect --format '{{.Config.User}} {{.HostConfig.Memory}} {{.State.Health.Status}}' biny-ai
```

기대값: `{"ok":true}` 와 `10001:10001 268435456 healthy`

## 5. nginx와 인증서

기존 사이트 파일은 고치지 않는다. 먼저 `/etc/nginx` 전체를 백업한다.

```bash
sudo tar czf /root/biny-ai-predeploy/nginx-$(date +%Y%m%d-%H%M).tar.gz -C /etc nginx
```

저장소의 `deploy/nginx/biny-ai.conf`를 새 파일로 추가하고 링크:

```bash
sudo cp biny-ai.conf /etc/nginx/sites-available/biny-ai && sudo ln -s /etc/nginx/sites-available/biny-ai /etc/nginx/sites-enabled/biny-ai
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t`가 실패하면 reload하지 말고 링크를 지운 뒤 알려 주세요(`sudo rm /etc/nginx/sites-enabled/biny-ai`).

```bash
sudo certbot --nginx -d ai.biny.cloud
```

## 6. 관리자 등록

비밀번호(12자 이상) 설정 후 2단계 인증을 설정한다. QR을 인증 앱으로 찍고 복구 코드 8개를 보관한다.

```bash
cd /opt/biny-ai && sudo docker compose exec biny-ai node server/dist/auth/cli.js set-password
```

```bash
cd /opt/biny-ai && sudo docker compose exec biny-ai node server/dist/auth/cli.js setup-totp
```

`https://ai.biny.cloud`에서 로그인한다.

## 7. 기존 서비스 확인

```bash
sudo sh -c 'ss -tulpn > /root/biny-ai-predeploy/ports-after.txt; ps -eo pid,user,comm | grep -Ei "hermes|openclaw|node" > /root/biny-ai-predeploy/procs-after.txt'
```

```bash
sudo diff <(awk '{print $1,$5}' /root/biny-ai-predeploy/ports-before.txt | sort -u) <(awk '{print $1,$5}' /root/biny-ai-predeploy/ports-after.txt | sort -u)
```

기대값: 늘어난 줄은 `127.0.0.1:3080` 하나뿐(줄어든 줄 없음). Hermes·OpenClaw 프로세스가 그대로인지 `procs-before/after`로 확인한다.

## 8. 되돌리기

전부 걷어내기:

```bash
cd /opt/biny-ai && sudo docker compose down
```

```bash
sudo rm /etc/nginx/sites-enabled/biny-ai && sudo nginx -t && sudo systemctl reload nginx
```

선택: 인증서 삭제 `sudo certbot delete --cert-name ai.biny.cloud`, 데이터 삭제 `sudo rm -rf /opt/biny-ai`.

## 9. 복원

자동 백업: 매일 03:00 KST, `/opt/biny-ai/backups/biny-YYYYMMDD-HHmmss.db`, 14일 보관(복원 전 백업 `pre-import-*.db`도 14일).

```bash
cd /opt/biny-ai && sudo docker compose stop
```

```bash
sudo cp /opt/biny-ai/backups/biny-<날짜>.db /opt/biny-ai/data/biny.db && sudo rm -f /opt/biny-ai/data/biny.db-wal /opt/biny-ai/data/biny.db-shm && sudo chown 10001:10001 /opt/biny-ai/data/biny.db && sudo chmod 600 /opt/biny-ai/data/biny.db
```

```bash
cd /opt/biny-ai && sudo docker compose start
```

이 `stop → cp → start` 순서는 **이미지 버전을 그대로 둘 때만** 쓴다. 업데이트를 되돌릴 때는 아래 "업데이트 되돌리기"를 따른다(`start`는 기존 컨테이너를 그대로 다시 켜므로 바뀐 `IMAGE_TAG`가 반영되지 않는다).

화면의 설정 → 백업에서 JSON 내보내기·불러오기도 할 수 있다(불러오기 전 상태는 `pre-import-*.db`로 자동 저장, 기기 토큰은 모두 폐기되므로 다시 발급).

## 업데이트

`main`에 병합되면 GitHub Actions가 테스트하고, 이미지를 실제로 띄워 확인(스모크 테스트)한 뒤 `ghcr.io/huynsolm/biny-ai:<커밋 SHA>`로 올린다.

1. 지금 버전과 DB를 남긴다(되돌릴 때 쓴다).

```bash
sudo grep IMAGE_TAG /opt/biny-ai/.env | sudo tee -a /root/biny-ai-predeploy/image-history.txt
```

```bash
cd /opt/biny-ai && sudo docker compose exec biny-ai node server/dist/auth/cli.js backup-now
```

2. `/opt/biny-ai/.env`의 `IMAGE_TAG`를 새 커밋 SHA로 바꾸고:

```bash
cd /opt/biny-ai && sudo docker compose pull && sudo docker compose up -d
```

3. 4번의 확인 명령으로 `healthy`인지 본다.

### 업데이트 되돌리기

새 버전이 DB 구조를 바꿨을 수 있으므로(새 마이그레이션) **새 버전 컨테이너를 먼저 지우고**, DB를 되돌린 뒤 이전 이미지로 **새로 만든다**. 새 버전이 되돌린 DB를 다시 열지 않게 하려는 순서다.

1. 새 버전 컨테이너를 멈추고 지운다(데이터 폴더는 그대로 남는다).

```bash
cd /opt/biny-ai && sudo docker compose down
```

2. `/opt/biny-ai/.env`의 `IMAGE_TAG`를 `image-history.txt`의 직전 값으로 되돌리고, 그 이미지가 있는지 확인한다.

```bash
sudo tail -n 3 /root/biny-ai-predeploy/image-history.txt
```

```bash
cd /opt/biny-ai && sudo docker compose pull
```

3. 업데이트 직전 백업으로 DB를 되돌린다(`<시각>`은 업데이트 1단계에서 출력된 파일 이름).

```bash
sudo cp /opt/biny-ai/backups/before-update-<시각>.db /opt/biny-ai/data/biny.db && sudo rm -f /opt/biny-ai/data/biny.db-wal /opt/biny-ai/data/biny.db-shm && sudo chown 10001:10001 /opt/biny-ai/data/biny.db && sudo chmod 600 /opt/biny-ai/data/biny.db
```

4. 이전 이미지로 컨테이너를 새로 만든다.

```bash
cd /opt/biny-ai && sudo docker compose up -d
```

5. 4번의 확인 명령으로 `healthy`와 이미지 버전을 보고, 브라우저에서 실제로 로그인해 본다.

```bash
sudo docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' biny-ai
```

`before-update-*.db`는 자동으로 지우지 않으므로, 확인이 끝나면 직접 지운다.
