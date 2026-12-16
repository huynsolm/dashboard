#!/bin/bash
# 백업 불러오기 메모리 확인: 운영과 같은 조건(256MB, 힙 160MB, UID 10001)의 컨테이너에 큰 JSON을 불러와 최대 메모리를 잰다.
# 사용: scripts/import-memory-check.sh <이미지> <행 수>   (MODE=events 이면 agent_events, 아니면 link_opens)
# cgroup v1 기준(/sys/fs/cgroup/memory). 로컬 확인용이며 서버에서 실행하지 않는다.
# usage: memtest.sh <image> <link_opens count>
set -euo pipefail
IMG=$1; N=$2; T=$(mktemp -d)
install -d -m 700 -o 10001 -g 10001 $T/d $T/b
docker rm -f memt >/dev/null 2>&1 || true
docker run -d --name memt --user 10001:10001 --read-only --tmpfs /tmp --memory 256m --memory-swap 256m \
  -e NODE_OPTIONS=--max-old-space-size=160 -e COOKIE_SECURE=false -v $T/d:/data -v $T/b:/backups -p 127.0.0.1:3090:3080 $IMG >/dev/null
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:3090/api/health >/dev/null 2>&1 && break; sleep 1; done
printf 'mem-password-1234\nmem-password-1234\n' | docker exec -i memt node server/dist/auth/cli.js set-password >/dev/null
secret=$(docker exec memt node server/dist/auth/cli.js setup-totp | sed -n 's/.*직접 입력: \([A-Z2-7]*\).*/\1/p')
code=$(docker exec memt node -e "import('otplib').then(async m => console.log(await m.generate({ secret: process.argv[1] })))" "$secret")
curl -s -o /dev/null -c $T/jar -H 'content-type: application/json' -d "{\"password\":\"mem-password-1234\",\"code\":\"$code\"}" http://127.0.0.1:3090/api/login
curl -s -b $T/jar http://127.0.0.1:3090/api/backup/export > $T/exp.json
python3 - "$T/exp.json" "$N" <<'PY'
import json,sys
p,n=sys.argv[1],int(sys.argv[2])
d=json.load(open(p))
d['data']['projects'].append({'id':1,'name':'p','description':'','status':'active','allow_prompt_title':0,'pinned':0,'created_at':'2026-12-16T00:00:00Z'})
d['data']['project_links'].append({'id':1,'project_id':1,'type':'doc','label':'l','url':'https://a.example','pinned':0,'sort':0})
import os
if os.environ.get('MODE')=='events':
    d['data']['agent_sessions']=[{'id':1,'tool':'claude-code','external_id':'s1','device_id':None,'remote':'github.com/a/b','branch':'main','state':'open','resume_command':None,'force_new_task':0,'started_at':'2026-12-16T00:00:00.000Z','last_event_at':'2026-12-16T00:00:00.000Z','ended_at':None}]
    d['data']['tasks']=[{'id':1,'session_id':1,'tool':'claude-code','project_id':1,'remote':'github.com/a/b','branch':'main','title':'big','status':'running','source':'hook','notes':'','archived':0,'conflict_notified_at':None,'started_at':'2026-12-16T00:00:00.000Z','last_event_at':'2026-12-16T00:00:00.000Z','completed_at':None,'completed_by':None}]
    d['data']['agent_events']=[{'id':i+1,'event_uid':'00000000-0000-4000-8000-%012d'%i,'session_id':1,'task_id':1,'event':'UserPromptSubmit','kind':'work_start','at':'2026-12-16T00:00:00.000Z','received_at':'2026-12-16T00:00:00.000Z','detail':None} for i in range(n)]
else:
    d['data']['link_opens']=[{'id':i+1,'link_kind':'project','link_id':1,'opened_at':'2026-12-16T00:00:00.000Z'} for i in range(n)]
json.dump(d,open(p,'w'))
PY
size=$(du -m $T/exp.json | cut -f1)
base=$(docker exec memt cat /sys/fs/cgroup/memory/memory.usage_in_bytes)
st=$(curl -s -o $T/resp -w '%{http_code}' -b $T/jar -H 'content-type: application/json' -H 'origin: http://127.0.0.1:3090' --data-binary @$T/exp.json http://127.0.0.1:3090/api/backup/import || echo 000)
sleep 1
oom=$(docker inspect -f '{{.State.OOMKilled}} restarts={{.RestartCount}} running={{.State.Running}}' memt)
peak=$(docker exec memt cat /sys/fs/cgroup/memory/memory.max_usage_in_bytes 2>/dev/null || echo "?")
cnt=$(docker exec memt node -e "const D=require('better-sqlite3');const d=new D('/data/biny.db',{readonly:true});console.log(d.prepare('select (select count(*) from link_opens)+(select count(*) from agent_events) c').get().c)" 2>/dev/null || echo "?")
echo "image=$IMG rows=$N json=${size}MB status=$st idleMB=$((base/1048576)) peakMB=$( [ "$peak" = "?" ] && echo '?' || echo $((peak/1048576)) ) $oom link_opens=$cnt"
docker rm -f memt >/dev/null; rm -rf $T
