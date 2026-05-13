#!/usr/bin/env bash
set -e
P=$(cat ~/.hermes/active_profile 2>/dev/null || echo lizhen)
ENV=~/.hermes/profiles/$P/.env
echo "profile=$P env=$ENV"

# 补白名单开关
sed -i '/^GATEWAY_ALLOW_ALL_USERS=/d' $ENV 2>/dev/null || true
echo "GATEWAY_ALLOW_ALL_USERS=true" >> $ENV

# 重启 gateway
pkill -f 'hermes.*gateway' 2>/dev/null || true
sleep 1
nohup /home/lizhen/hermes-agent/.venv/bin/python -m hermes_cli.main \
  --profile $P gateway run --replace \
  > /tmp/hermes_gw.log 2>&1 &
GW=$!
echo "started pid=$GW"
sleep 6

echo "---log---"
tail -40 /tmp/hermes_gw.log
echo "---proc---"
ps aux | grep -E 'hermes.*gateway' | grep -v grep || echo "(no gateway)"
echo "---status---"
curl -s http://127.0.0.1:9119/api/status 2>/dev/null \
  | python3 -c "import json,sys; d=json.load(sys.stdin); [print(k,':',d.get(k)) for k in ['gateway_running','gateway_state','gateway_platforms','active_sessions']]" 2>/dev/null \
  || echo "(dashboard 9119 not reachable)"
