#!/bin/bash
# 백업 불러오기 메모리 확인(로컬 전용, 서버에서 실행하지 않는다). root(또는 sudo)와 Docker가 필요하다(데이터 폴더 소유자를 UID 10001로 바꾼다).
# 운영과 같은 조건(메모리 256MB·스왑 없음, 힙 160MB, UID 10001, read-only)의 컨테이너 하나에
# 큰 JSON을 컨테이너를 다시 띄우지 않고 여러 번 연달아 불러온 뒤 최대 메모리를 잰다.
#
# 사용: scripts/import-memory-check.sh <이미지> <행 수> [반복 횟수=3]
#   MODE=events  이면 agent_events 행, 아니면 link_opens 행(열람 시각은 행마다 다름)
#   LIMIT_BYTES  업로드 한도(기본 서버 설정과 같은 값). JSON이 이보다 크면 실패로 본다.
#   MAX_RSS_MIB  서버 프로세스 최대 RSS 상한(기본 224 = 컨테이너 256MiB에서 32MiB 여유). 넘으면 실패.
#
# 주 지표는 서버 프로세스(PID 1)의 최대 RSS(/proc/1/status VmHWM)다.
# cgroup 최대치는 페이지 캐시와 docker exec로 띄운 보조 프로세스까지 합쳐지므로 참고로만 출력한다.
#
# 아래 중 하나라도 어긋나면 0이 아닌 값으로 끝난다:
#   시작 전: Docker Memory·MemorySwap 설정과 컨테이너 안 cgroup 한도가 모두 256MiB(아니면 운영 조건 검증이 아니므로 실패)
#   매 회 HTTP 200, OOM 없음, 컨테이너 실행 중·재시작 0회, 행 수 일치, 최대 메모리 측정 성공·상한 이하, JSON 크기 ≤ 한도
#   PORT 기본값은 비어 있는 임의 포트, 컨테이너 이름은 실행마다 다르다(동시에 돌려도 서로 지우지 않는다).
set -euo pipefail
IMG=$1; N=$2; R=${3:-3}; MODE=${MODE:-links}; LIMIT_BYTES=${LIMIT_BYTES:-$((8 * 1024 * 1024))}; MAX_RSS_MIB=${MAX_RSS_MIB:-224}
MEM=$((256 * 1024 * 1024))
NAME=biny-memcheck-$$-$RANDOM; T=$(mktemp -d)
PORT=${PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')}
cleanup() { docker rm -f $NAME >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
mib() { awk -v k="$1" 'BEGIN { printf "%.1f", k / 1024 }'; } # KiB → MiB(소수 첫째 자리)

install -d -m 700 -o 10001 -g 10001 "$T/d" "$T/b"
docker run -d --name $NAME --user 10001:10001 --read-only --tmpfs /tmp --memory 256m --memory-swap 256m \
  -e NODE_OPTIONS=--max-old-space-size=160 -e COOKIE_SECURE=false \
  -v "$T/d":/data -v "$T/b":/backups -p 127.0.0.1:$PORT:3080 "$IMG" >/dev/null
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:$PORT/api/health >/dev/null 2>&1 && break; sleep 1; done
curl -fsS http://127.0.0.1:$PORT/api/health >/dev/null || fail "서버가 뜨지 않음"

# 운영과 같은 256MiB 제한이 실제로 걸렸는지 확인한다(cgroup v2 memory.max / v1 memory.limit_in_bytes)
cfg=$(docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}}' $NAME)
[ "$cfg" = "$MEM $MEM" ] || fail "Docker 메모리 설정 $cfg (기대 $MEM $MEM)"
limit=$(docker exec $NAME sh -c 'if [ -f /sys/fs/cgroup/memory.max ]; then cat /sys/fs/cgroup/memory.max; elif [ -f /sys/fs/cgroup/memory/memory.limit_in_bytes ]; then cat /sys/fs/cgroup/memory/memory.limit_in_bytes; fi')
[ "$limit" = "$MEM" ] || fail "컨테이너 안 cgroup 메모리 한도 ${limit:-없음} (기대 $MEM): 이 환경에서는 운영 조건 검증이 안 된다"

# 로그인(테스트용 계정, 컨테이너와 함께 지워진다)
printf 'mem-password-1234\nmem-password-1234\n' | docker exec -i $NAME node server/dist/auth/cli.js set-password >/dev/null
secret=$(docker exec $NAME node server/dist/auth/cli.js setup-totp | sed -n 's/.*직접 입력: \([A-Z2-7]*\).*/\1/p')
code=$(docker exec $NAME node -e "import('otplib').then(async m => console.log(await m.generate({ secret: process.argv[1] })))" "$secret")
st=$(curl -s -o /dev/null -w '%{http_code}' -c "$T/jar" -H 'content-type: application/json' \
  -d "{\"password\":\"mem-password-1234\",\"code\":\"$code\"}" http://127.0.0.1:$PORT/api/login)
[ "$st" = 204 ] || fail "로그인 $st"
curl -fsS -b "$T/jar" http://127.0.0.1:$PORT/api/backup/export > "$T/exp.json"

# 앱이 내보내는 것과 같은 공백 없는 JSON으로 만든다
MODE=$MODE python3 - "$T/exp.json" "$N" <<'PY'
import json, os, sys
from datetime import datetime, timedelta, timezone
p, n = sys.argv[1], int(sys.argv[2])
d = json.load(open(p, encoding='utf-8'))
t0 = datetime(2026, 12, 16, tzinfo=timezone.utc)
iso = lambda i: (t0 + timedelta(milliseconds=i * 37)).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
d['data']['projects'].append({'id': 1, 'name': 'p', 'description': '', 'status': 'active', 'allow_prompt_title': 0, 'pinned': 0, 'created_at': iso(0)})
d['data']['project_links'].append({'id': 1, 'project_id': 1, 'type': 'doc', 'label': 'l', 'url': 'https://a.example', 'pinned': 0, 'sort': 0})
if os.environ['MODE'] == 'events':
    d['data']['agent_sessions'] = [{'id': 1, 'tool': 'claude-code', 'external_id': 's1', 'device_id': None, 'remote': 'github.com/a/b', 'branch': 'main', 'state': 'open', 'resume_command': None, 'force_new_task': 0, 'started_at': iso(0), 'last_event_at': iso(0), 'ended_at': None}]
    d['data']['tasks'] = [{'id': 1, 'session_id': 1, 'tool': 'claude-code', 'project_id': 1, 'remote': 'github.com/a/b', 'branch': 'main', 'title': 'big', 'status': 'running', 'source': 'hook', 'notes': '', 'archived': 0, 'conflict_notified_at': None, 'started_at': iso(0), 'last_event_at': iso(0), 'completed_at': None, 'completed_by': None}]
    d['data']['agent_events'] = [{'id': i + 1, 'event_uid': '00000000-0000-4000-8000-%012d' % i, 'session_id': 1, 'task_id': 1, 'event': 'UserPromptSubmit', 'kind': 'work_start', 'at': iso(i), 'received_at': iso(i), 'detail': None} for i in range(n)]
else:
    d['data']['link_opens'] = [{'id': i + 1, 'link_kind': 'project', 'link_id': 1, 'opened_at': iso(i)} for i in range(n)]
with open(p, 'w', encoding='utf-8') as f:
    json.dump(d, f, ensure_ascii=False, separators=(',', ':'))
PY
bytes=$(stat -c %s "$T/exp.json")
[ "$bytes" -le "$LIMIT_BYTES" ] || fail "JSON ${bytes}B > 한도 ${LIMIT_BYTES}B (행 수를 줄이세요)"

# cgroup v2(memory.peak) / v1(memory.max_usage_in_bytes) 자동 구분
peak_file=$(docker exec $NAME sh -c 'if [ -f /sys/fs/cgroup/memory.peak ]; then echo /sys/fs/cgroup/memory.peak; elif [ -f /sys/fs/cgroup/memory/memory.max_usage_in_bytes ]; then echo /sys/fs/cgroup/memory/memory.max_usage_in_bytes; fi')
[ -n "$peak_file" ] || fail "cgroup 최대 메모리 파일을 찾지 못함"
idle=$(docker exec $NAME sh -c "sed -n 's/^VmRSS:[[:space:]]*\([0-9]*\) kB/\1/p' /proc/1/status")
docker exec $NAME sh -c 'tr "\0" " " < /proc/1/cmdline' | grep -q 'server/dist/main.js' || fail "PID 1이 서버가 아님" 
table=$([ "$MODE" = events ] && echo agent_events || echo link_opens)

for i in $(seq 1 "$R"); do
  st=$(curl -s -o "$T/resp" -w '%{http_code}' -b "$T/jar" -H 'content-type: application/json' \
    -H "origin: http://127.0.0.1:$PORT" --data-binary @"$T/exp.json" http://127.0.0.1:$PORT/api/backup/import || echo 000)
  sleep 1
  state=$(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}} {{.State.Running}}' $NAME)
  [ "$state" = "false 0 true" ] || fail "${i}회: OOMKilled/재시작/실행중 = $state (HTTP $st)"
  [ "$st" = 200 ] || fail "${i}회: HTTP $st $(head -c 200 "$T/resp")"
  cnt=$(docker exec $NAME node -e "const D=require('better-sqlite3');const d=new D('/data/biny.db',{readonly:true});console.log(d.prepare('select count(*) c from $table').get().c)")
  [ "$cnt" = "$N" ] || fail "${i}회: $table $cnt행 (기대 $N)"
  peak=$(docker exec $NAME cat "$peak_file")
  hwm=$(docker exec $NAME sh -c "sed -n 's/^VmHWM:[[:space:]]*\([0-9]*\) kB/\1/p' /proc/1/status")
  [[ "$peak" =~ ^[0-9]+$ && "$hwm" =~ ^[0-9]+$ ]] || fail "${i}회: 최대 메모리 측정 실패(cgroup=$peak, VmHWM=$hwm)"
  echo "run=$i status=$st rows=$cnt serverMaxRssMiB=$(mib "$hwm") cgroupPeakMiB=$((peak / 1048576))"
  [ "$hwm" -le $((MAX_RSS_MIB * 1024)) ] || fail "${i}회: 서버 최대 RSS $(mib "$hwm")MiB > ${MAX_RSS_MIB}MiB"
done
echo "OK image=$IMG mode=$MODE rows=$N json=${bytes}B ($(awk -v b="$bytes" 'BEGIN { printf "%.2f", b / 1048576 }')MiB) runs=$R idleRssMiB=$(mib "$idle") serverMaxRssMiB=$(mib "$hwm") cgroupLimit=$limit cgroupPeakMiB=$((peak / 1048576))"
