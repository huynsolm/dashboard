#!/bin/bash
# 3단계 업무 기록 메모리 확인(로컬 전용, 서버에서 실행하지 않는다). root(또는 sudo)와 Docker가 필요하다.
# import-memory-check.sh와 같은 조건(메모리 256MB·스왑 없음, 힙 160MB, UID 10001, read-only)의 컨테이너에
# 업무 5,000건·기록 30,000줄·태그 10,000개를 넣고, 오늘·보고서 초안·업무 찾기·보고서 저장(200줄) 요청을
# 반복한 뒤 서버 프로세스(PID 1)의 최대 RSS(/proc/1/status VmHWM)를 잰다.
#
# 사용: scripts/work-memory-check.sh <이미지> [반복 횟수=100]
#   MAX_RSS_MIB  서버 최대 RSS 상한(기본 224 = 256MiB에서 32MiB 여유). 넘으면 실패.
#
# 아래 중 하나라도 어긋나면 0이 아닌 값으로 끝난다:
#   Docker·cgroup 메모리 한도가 256MiB가 아님, 데이터 건수 불일치, HTTP 200이 아닌 응답,
#   OOM·재시작·중지, 최대 RSS 측정 실패 또는 상한 초과
set -euo pipefail
IMG=$1; R=${2:-100}; MAX_RSS_MIB=${MAX_RSS_MIB:-224}
MEM=$((256 * 1024 * 1024))
NAME=biny-workmem-$$-$RANDOM; T=$(mktemp -d)
PORT=${PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')}
cleanup() { docker rm -f $NAME >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
mib() { awk -v k="$1" 'BEGIN { printf "%.1f", k / 1024 }'; }

install -d -m 700 -o 10001 -g 10001 "$T/d" "$T/b"
docker run -d --name $NAME --user 10001:10001 --read-only --tmpfs /tmp --memory 256m --memory-swap 256m \
  -e NODE_OPTIONS=--max-old-space-size=160 -e COOKIE_SECURE=false \
  -v "$T/d":/data -v "$T/b":/backups -p 127.0.0.1:$PORT:3080 "$IMG" >/dev/null
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:$PORT/api/health >/dev/null 2>&1 && break; sleep 1; done
curl -fsS http://127.0.0.1:$PORT/api/health >/dev/null || fail "서버가 뜨지 않음"

cfg=$(docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}}' $NAME)
[ "$cfg" = "$MEM $MEM" ] || fail "Docker 메모리 설정 $cfg (기대 $MEM $MEM)"
limit=$(docker exec $NAME sh -c 'if [ -f /sys/fs/cgroup/memory.max ]; then cat /sys/fs/cgroup/memory.max; elif [ -f /sys/fs/cgroup/memory/memory.limit_in_bytes ]; then cat /sys/fs/cgroup/memory/memory.limit_in_bytes; fi')
[ "$limit" = "$MEM" ] || fail "컨테이너 안 cgroup 메모리 한도 ${limit:-없음} (기대 $MEM)"
docker exec $NAME sh -c 'tr "\0" " " < /proc/1/cmdline' | grep -q 'server/dist/main.js' || fail "PID 1이 서버가 아님"

# 로그인(테스트용 계정, 컨테이너와 함께 지워진다)
printf 'mem-password-1234\nmem-password-1234\n' | docker exec -i $NAME node server/dist/auth/cli.js set-password >/dev/null
secret=$(docker exec $NAME node server/dist/auth/cli.js setup-totp | sed -n 's/.*직접 입력: \([A-Z2-7]*\).*/\1/p')
code=$(docker exec $NAME node -e "import('otplib').then(async m => console.log(await m.generate({ secret: process.argv[1] })))" "$secret")
st=$(curl -s -o /dev/null -w '%{http_code}' -c "$T/jar" -H 'content-type: application/json' \
  -d "{\"password\":\"mem-password-1234\",\"code\":\"$code\"}" http://127.0.0.1:$PORT/api/login)
[ "$st" = 204 ] || fail "로그인 $st"

# server/test/work-perf.test.ts와 같은 모양의 데이터(가짜 값). 서버가 만든 DB에 별도 프로세스로 넣는다(WAL).
docker exec -i $NAME node - <<'JS'
const D = require('better-sqlite3');
const db = new D('/data/biny.db');
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const S = ['서비스1', '서비스2', '서비스3', '서비스4', '서비스5'], C = ['운영 관리', '개발', '기획', '디자인'], K = ['운영', '개선', '신규'];
const T0 = '2025-01-01T00:00:00.000Z', MON = '2026-12-14';
const item = db.prepare(`insert into work_items(id, work_type, summary, service, category, work_class, start_date, planned, note, activity_date, created_at, updated_at) values(?, ?, ?, ?, ?, ?, '2025-01-01', 0, '', '2025-01-01', '${T0}', '${T0}')`);
const tag = db.prepare('insert into work_item_tags(work_item_id, tag, position) values(?, ?, ?)');
const entry = db.prepare(`insert into work_entries(work_item_id, date, hours, detail, status, progress, created_at, updated_at) values(?, ?, ?, ?, ?, ?, '${T0}', '${T0}')`);
db.transaction(() => {
  for (let i = 1; i <= 5000; i++) {
    const old = i > 4980;
    item.run(i, `작업${i % 40}`, `설명 ${i}`, S[i % 5], C[i % 4], K[i % 3]);
    tag.run(i, i % 10 === 0 ? '고객A' : `고객${i % 97}`, 0);
    tag.run(i, old ? '오래된태그' : `묶음${i % 13}`, 1);
    const dates = [];
    if (i <= 60) { for (let k = 0; k < 4; k++) dates.push(addDays(MON, k)); if (i <= 12) dates.push('2026-12-18'); }
    const base = addDays(MON, -1 - Math.floor((i / 5000) * 700));
    for (let k = 0; dates.length < 6; k++) dates.unshift(addDays(base, -k * 2));
    dates.sort();
    const lastDone = old || (i > 60 && i % 3 === 0);
    dates.forEach((d, k) => { const done = k === dates.length - 1 && lastDone; entry.run(i, d, 1 + (k % 3) * 0.5, `- 진행 ${k}\n- 확인`, done ? 'done' : 'doing', done ? 100 : k * 10); });
  }
})();
db.prepare(`update work_items set activity_date = coalesce((select max(date) from work_entries e where e.work_item_id = work_items.id), date(created_at, '+9 hours'))`).run();
const n = (t) => db.prepare(`select count(*) n from ${t}`).get().n;
console.log(`seed items=${n('work_items')} entries=${n('work_entries')} tags=${n('work_item_tags')}`);
JS
counts=$(docker exec $NAME node -e "const D=require('better-sqlite3');const d=new D('/data/biny.db',{readonly:true});const n=t=>d.prepare('select count(*) n from '+t).get().n;console.log(n('work_items'),n('work_entries'),n('work_item_tags'))")
[ "$counts" = "5000 30000 10000" ] || fail "데이터 건수 $counts (기대 5000 30000 10000)"

python3 - "$T/put.json" <<'PY'
import json, sys
row = lambda k: {'service': '서비스1', 'category': '운영 관리', 'workClass': '운영', 'workType': f'팝업 교체 {k}',
  'detail': '[진행 중] 고객A - 팝업 교체 : 12월 팝업\n' + '- 확인 내용\n' * 40, 'startDate': '2026-12-14', 'dueDate': '2026-12-18',
  'progress': 50, 'doneDate': None, 'hours': 40, 'note': '비고', 'source': {'workItemIds': [k + 1], 'entryIds': [k + 1]}}
json.dump({'options': {'detail': 'full', 'weekend': False}, 'rows': [row(k) for k in range(200)], 'memo': '메모'}, open(sys.argv[1], 'w'), ensure_ascii=False)
PY

B=http://127.0.0.1:$PORT
first=$(curl -fsS -b "$T/jar" "$B/api/work-items" | python3 -c 'import json,sys; print(json.load(sys.stdin)["next"])')
URLS=(
  "/api/today?date=2026-12-18"
  "/api/reports/daily?start=2026-12-18&draft=1"
  "/api/reports/weekly?start=2026-12-14&detail=full&weekend=false&draft=1"
  "/api/work-items"
  "/api/work-items?cursor=$(python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$first")"
  "/api/work-items?status=doing&tag=%EA%B3%A0%EA%B0%9DA"
  "/api/work-items?status=done&tag=%EC%98%A4%EB%9E%98%EB%90%9C%ED%83%9C%EA%B7%B8"
  "/api/work-items?tag=nothing"
)
idle=$(docker exec $NAME sh -c "sed -n 's/^VmRSS:[[:space:]]*\([0-9]*\) kB/\1/p' /proc/1/status")
for i in $(seq 1 "$R"); do
  for u in "${URLS[@]}"; do
    st=$(curl -s -o /dev/null -w '%{http_code}' -b "$T/jar" "$B$u" || echo 000)
    [ "$st" = 200 ] || fail "${i}회: GET $u → $st"
  done
  st=$(curl -s -o /dev/null -w '%{http_code}' -X PUT -b "$T/jar" -H 'content-type: application/json' -H "origin: $B" \
    --data-binary @"$T/put.json" "$B/api/reports/weekly?start=2026-12-14" || echo 000)
  [ "$st" = 200 ] || fail "${i}회: PUT 보고서 → $st"
  if [ $((i % 10)) = 0 ] || [ "$i" = "$R" ]; then
    state=$(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}} {{.State.Running}}' $NAME)
    [ "$state" = "false 0 true" ] || fail "${i}회: OOMKilled/재시작/실행중 = $state"
    hwm=$(docker exec $NAME sh -c "sed -n 's/^VmHWM:[[:space:]]*\([0-9]*\) kB/\1/p' /proc/1/status")
    [[ "$hwm" =~ ^[0-9]+$ ]] || fail "${i}회: 최대 RSS 측정 실패"
    echo "run=$i serverMaxRssMiB=$(mib "$hwm")"
    [ "$hwm" -le $((MAX_RSS_MIB * 1024)) ] || fail "${i}회: 서버 최대 RSS $(mib "$hwm")MiB > ${MAX_RSS_MIB}MiB"
  fi
done
echo "OK image=$IMG runs=$R requestsPerRun=$((${#URLS[@]} + 1)) idleRssMiB=$(mib "$idle") serverMaxRssMiB=$(mib "$hwm") cgroupLimit=$limit"
