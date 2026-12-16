#!/usr/bin/env bash
# survey-server.sh 검사: (1) 민감 값 가리기 (2) 읽기 전용 (3) 끝까지 실행
# 가짜 비밀값은 실행 중에 이어 붙여 만든다(저장소에 비밀값 형태 문자열을 두지 않기 위해).
set -u
cd "$(dirname "$0")"
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }

SURVEY_LIB_ONLY=1 source ./survey-server.sh

tg="12345678""90:AAH""fakefakefakefakefakefakefake12345"
slack="https://hooks.slack.""com/services/T0000/B0000/""abcdefghijklmnop1234"
xox="xo""xb-1234-5678-abcdefghij"
oai="s""k-proj-abcdefghijklmnop123456"
ant="s""k-ant-api03-abcdefghijklmnop123456"
gh="gh""p_abcdefghijklmnopqrstuvwxyz0123"
ggl="AI""zaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKE12"

input=$(cat <<EOF
0 9 * * * TELEGRAM_BOT_TOKEN=$tg /usr/bin/python3 /root/report.py
*/5 * * * * curl -fsS -X POST $slack -d @x.json
SLACK_BOT=$xox node bot.js
OPENAI_API_KEY=$oai
ANTHROPIC_API_KEY="$ant"
git clone https://$gh@github.com/a/b
curl -H "Authorization: Bearer abc.def.ghi" https://api.example.com
node gateway.js --api-key abcd1234efgh --port 18789
password: "hunter2"
GEMINI_API_KEY=$ggl
https://api.telegram.org/bot$tg/sendMessage
server_name ai.biny.cloud;
listen 443 ssl;
proxy_pass http://127.0.0.1:3080;
EOF
)
out=$(printf '%s\n' "$input" | redact)

for secret in "$tg" "abcdefghijklmnop1234" "$xox" "$oai" "$ant" "$gh" "abc.def.ghi" "abcd1234efgh" "hunter2" "$ggl"; do
  check "가림: ${secret:0:6}…" '! grep -qF -- "$secret" <<<"$out"'
done
check "보존: server_name" 'grep -qF "server_name ai.biny.cloud;" <<<"$out"'
check "보존: listen" 'grep -qF "listen 443 ssl;" <<<"$out"'
check "보존: proxy_pass" 'grep -qF "proxy_pass http://127.0.0.1:3080;" <<<"$out"'
check "보존: 포트 인자" 'grep -qF -- "--port 18789" <<<"$out"'

# 읽기 전용: 변경 명령이 없어야 함
forbidden='(^|[^A-Za-z_-])(rm|mv|cp|tee|install|apt|apt-get|chmod|chown|useradd|kill|pkill|reboot)([[:space:]]|$)|systemctl[[:space:]]+(start|stop|restart|reload|enable|disable)|docker[[:space:]]+(run|rm|stop|kill|exec|pull|restart|start)|docker[[:space:]]+compose[[:space:]]+(up|down|restart)|crontab[[:space:]]+-(e|r)|sed[[:space:]]+-i|openclaw[[:space:]]+(doctor|hooks[[:space:]]+enable)'
check "변경 명령 없음" '! grep -nE "$forbidden" survey-server.sh'
# 파일로 쓰는 리디렉션 없음 (/dev/null 제외)
check "파일 쓰기 없음" '! grep -vE "^[[:space:]]*#" survey-server.sh | grep -E "(^|[^0-9&])>>?[[:space:]]*[^&[:space:]]" | grep -v "/dev/null"'

# 끝까지 실행되는지 (조사 환경과 무관하게)
run_out=$(bash ./survey-server.sh 2>&1)
check "끝까지 실행" 'grep -qF "===== 끝 =====" <<<"$run_out"'

exit $fail
