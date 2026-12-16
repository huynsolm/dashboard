#!/usr/bin/env bash
# BINY AI Command Center - 0단계 서버 조사 (읽기 전용)
#
# 이 스크립트는 아무것도 설치·변경·삭제하지 않습니다. 결과는 화면(stdout)으로만 나옵니다.
# 사용법 (서버에서, 저장소 밖 폴더에 저장):
#   sudo bash survey-server.sh > ~/biny-survey.txt
# API 키·토큰·웹훅 주소처럼 보이는 문자열은 [REDACTED]로 가려서 출력합니다.
# 그래도 보내기 전에 한 번 훑어보고, 의심스러운 줄이 있으면 지운 뒤 전달해 주세요.
# 이 결과 원본은 GitHub에 올리지 않습니다(요약만 docs/server-survey.md에 저장).

set -u
export LC_ALL=C

# ---------- 민감 정보 가리기 ----------
redact() {
  sed -E \
    -e 's#(https?://)[^/@[:space:]]+@#\1[REDACTED]@#g' \
    -e 's#hooks\.slack\.com/services/[^[:space:]"'"'"']+#hooks.slack.com/services/[REDACTED]#g' \
    -e 's#xox[abposr]-[A-Za-z0-9-]+#[REDACTED]#g' \
    -e 's#[0-9]{8,10}:[A-Za-z0-9_-]{30,}#[REDACTED]#g' \
    -e 's#(sk|rk|pk)-[A-Za-z0-9_-]{16,}#[REDACTED]#g' \
    -e 's#(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}#[REDACTED]#g' \
    -e 's#github_pat_[A-Za-z0-9_]{20,}#[REDACTED]#g' \
    -e 's#AKIA[0-9A-Z]{16}#[REDACTED]#g' \
    -e 's#AIza[0-9A-Za-z_-]{30,}#[REDACTED]#g' \
    -e 's#(Bearer|Basic|bearer|basic)[[:space:]]+[A-Za-z0-9._~+/=-]+#\1 [REDACTED]#g' \
    -e 's#(([A-Za-z0-9_-]*)(api[_-]?key|apikey|token|secret|passw(or)?d|pwd|auth|credential|private[_-]?key|access[_-]?key|webhook)[A-Za-z0-9_-]*)([[:space:]]*[=:][[:space:]]*|[[:space:]]+)("[^"]*"|'"'"'[^'"'"']*'"'"'|[^[:space:]]+)#\1\5[REDACTED]#Ig' \
    -e 's#[A-Za-z0-9+/_-]{40,}={0,2}#[REDACTED]#g'
}

# 한 줄 최대 길이 제한 (긴 명령 인자 노출 줄이기)
clip() { cut -c1-200; }

section() { printf '\n===== %s =====\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }
run() {  # run 설명 명령 [인자...]: 명령이 없거나 실패해도 계속
  local label="$1"; shift
  printf -- '--- %s\n' "$label"
  if have "$1"; then
    timeout 20 "$@" </dev/null 2>&1 | redact | clip || true
  else
    echo "(없음: $1)"
  fi
}

# ---------- 조사 항목 ----------
survey_basic() {
  section "실행 정보"
  echo "조사 시각(UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "실행 사용자: $(id -un) (uid $(id -u))"
  run "OS" lsb_release -ds
  run "커널" uname -r
}

survey_resources() {
  section "자원"
  run "CPU 개수" nproc
  grep -m1 'model name' /proc/cpuinfo 2>/dev/null || true
  run "메모리" free -h
  run "스왑" swapon --show
  run "디스크" df -h -x tmpfs -x devtmpfs -x overlay
  run "가동 시간·부하" uptime
  echo "--- 메모리 많이 쓰는 프로세스 상위 15 (이름만)"
  ps -eo rss,pcpu,user,comm --sort=-rss 2>/dev/null | head -16 || true
}

survey_ports() {
  section "열린 포트"
  run "TCP/UDP 수신 포트" ss -tulpn
  run "방화벽(ufw)" ufw status
}

survey_proxy() {
  section "프록시"
  for svc in nginx caddy traefik apache2 haproxy; do
    if have systemctl; then
      printf '%-8s %s\n' "$svc" "$(systemctl is-active "$svc" 2>/dev/null || true)"
    fi
  done
  echo "--- 설정 폴더 (파일 이름만)"
  ls -1 /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/caddy /etc/traefik 2>/dev/null || true
  if have nginx; then
    echo "--- nginx 사이트 요약 (server_name / listen / proxy_pass 줄만)"
    nginx -T 2>/dev/null | grep -E '^[[:space:]]*(server_name|listen|proxy_pass)[[:space:]]' | redact | clip | sort | uniq -c || true
  fi
  if [ -r /etc/caddy/Caddyfile ]; then
    echo "--- Caddy 사이트 주소·reverse_proxy 줄만"
    grep -E '^[^#[:space:]].*\{[[:space:]]*$|reverse_proxy' /etc/caddy/Caddyfile | redact | clip || true
  fi
}

survey_docker() {
  section "Docker"
  if ! have docker; then echo "(Docker 없음)"; return; fi
  run "Docker 버전" docker version --format '{{.Server.Version}}'
  run "Compose 버전" docker compose version --short
  run "컨테이너 (환경 변수는 출력하지 않음)" docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
  run "Compose 프로젝트" docker compose ls
  run "네트워크" docker network ls
  run "컨테이너 자원" docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
  run "Docker 디스크 사용량" docker system df
  echo "--- Traefik 라우터 규칙 (라벨 중 rule만)"
  docker ps --format '{{.Names}}|{{.Labels}}' 2>/dev/null | tr ',' '\n' | grep -E 'traefik\.http\.routers\.[^.=]+\.rule=' | redact | clip || true
}

survey_services() {
  section "서비스와 예약 작업"
  if have systemctl; then
    run "실행 중인 서비스" systemctl list-units --type=service --state=running --no-pager --plain --no-legend
    run "타이머" systemctl list-timers --no-pager --no-legend
  fi
  echo "--- root crontab (주석 제외, 민감 값 가림)"
  crontab -l 2>/dev/null | grep -vE '^[[:space:]]*(#|$)' | redact | clip || echo "(없음)"
  echo "--- /etc/cron.d (파일 이름만)"
  ls -1 /etc/cron.d 2>/dev/null || true
}

survey_agents() {
  section "Hermes / OpenClaw"
  for bin in hermes openclaw node python3 npm; do
    printf '%-9s %s\n' "$bin" "$(command -v "$bin" 2>/dev/null || echo '(없음)')"
  done
  if have hermes; then run "hermes 버전" hermes --version; fi
  if have openclaw; then
    run "openclaw 버전" openclaw --version
    run "openclaw 상태" openclaw status
    run "openclaw 게이트웨이 상태" openclaw gateway status
    run "openclaw 예약 작업 상태" openclaw cron status
    run "openclaw 예약 작업 목록" openclaw cron list
    run "openclaw hook 목록" openclaw hooks list
  fi
  if have hermes; then
    run "hermes 예약 작업 목록" hermes cron list
    run "hermes 게이트웨이 상태" hermes gateway status
  fi

  echo "--- 관련 프로세스 (인자는 민감 값 가림, 200자까지)"
  ps -eo user,pid,rss,etime,args 2>/dev/null | grep -Ei 'hermes|openclaw' | grep -v -E 'grep|survey-server' | redact | clip || true

  echo "--- 관련 systemd 서비스 (실행 사용자·폴더·상태만)"
  if have systemctl; then
    systemctl list-units --type=service --all --no-pager --plain --no-legend 2>/dev/null \
      | awk '{print $1}' | grep -Ei 'hermes|openclaw' | while read -r unit; do
        echo "[$unit]"
        systemctl show "$unit" -p User -p WorkingDirectory -p ActiveState -p SubState -p MemoryCurrent -p ExecMainStartTimestamp 2>/dev/null | redact
      done
  fi

  echo "--- 설정 폴더 (이름과 크기만, 내용은 읽지 않음)"
  for d in "$HOME/.hermes" "$HOME/.openclaw" /root/.hermes /root/.openclaw /opt/hermes* /opt/openclaw*; do
    [ -d "$d" ] || continue
    echo "[$d]"
    ls -la "$d" 2>/dev/null | awk 'NR>1 {print $1, $5, $9}' | head -40
  done | awk '!seen[$0]++'

  echo "--- 예약 작업 파일 구조 (개수와 필드 이름만, 값은 출력하지 않음)"
  for f in "$HOME/.hermes/cron/jobs.json" "$HOME/.openclaw/cron/jobs.json"; do
    [ -r "$f" ] || continue
    printf '%s: ' "$f"
    python3 - "$f" 2>/dev/null <<'PY' || echo "(읽기 실패)"
import json, sys
data = json.load(open(sys.argv[1]))
jobs = data.get("jobs", data) if isinstance(data, dict) else data
if isinstance(jobs, dict):
    jobs = list(jobs.values())
keys = sorted({k for j in jobs if isinstance(j, dict) for k in j})
print(f"작업 {len(jobs)}개, 필드: {', '.join(keys)}")
PY
  done
  for d in "$HOME/.hermes/cron/output" "$HOME/.openclaw/cron/runs"; do
    [ -d "$d" ] || continue
    echo "$d: 하위 항목 $(ls -1 "$d" 2>/dev/null | wc -l)개, 최근 변경 $(ls -1t "$d" 2>/dev/null | head -1 | xargs -I{} stat -c '%y' "$d/{}" 2>/dev/null)"
  done
}

survey_dns() {
  section "DNS"
  for h in biny.cloud ai.biny.cloud; do
    printf '%-15s %s\n' "$h" "$(getent hosts "$h" 2>/dev/null | awk '{print $1}' | tr '\n' ' ' || true)"
  done
  echo "--- 이 서버의 공인 IP 후보 (인터페이스 주소)"
  ip -4 -o addr show scope global 2>/dev/null | awk '{print $2, $4}' || true
}

main() {
  echo "BINY AI Command Center 서버 조사 (읽기 전용)"
  survey_basic
  survey_resources
  survey_ports
  survey_proxy
  survey_docker
  survey_services
  survey_agents
  survey_dns
  section "끝"
  echo "민감해 보이는 값은 [REDACTED]로 가렸습니다. 보내기 전에 한 번 훑어봐 주세요."
}

if [ "${SURVEY_LIB_ONLY:-0}" != 1 ]; then
  main
fi
