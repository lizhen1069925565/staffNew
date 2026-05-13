#!/usr/bin/env bash
P=$(cat ~/.hermes/active_profile 2>/dev/null || echo lizhen)
echo "profile=$P"

# 先杀干净
pkill -f 'hermes.*dashboard' 2>/dev/null || true
pkill -f 'hermes.*gateway'   2>/dev/null || true
sleep 2

# Dashboard
nohup /home/lizhen/hermes-agent/.venv/bin/hermes \
  --profile $P dashboard \
  > /tmp/hermes_dash.log 2>&1 &
DASH=$!
echo "dashboard pid=$DASH"

# Gateway
nohup /home/lizhen/hermes-agent/.venv/bin/python -m hermes_cli.main \
  --profile $P gateway run --replace \
  > /tmp/hermes_gw.log 2>&1 &
GW=$!
echo "gateway pid=$GW"

echo "等待 8 秒初始化..."
sleep 8

echo
echo "=========== procs ==========="
ps aux | grep -E 'hermes.*(dashboard|gateway)' | grep -v grep | awk '{print $2, $11, $12, $13, $14, $15, $16, $17}'

echo
echo "=========== gateway log (tail 30) ==========="
tail -30 /tmp/hermes_gw.log

echo
echo "=========== dashboard log (tail 15) ==========="
tail -15 /tmp/hermes_dash.log

echo
echo "=========== status ==========="
curl -s http://127.0.0.1:9119/api/status 2>/dev/null | python3 -m json.tool 2>/dev/null | head -40 || echo "(dashboard not reachable)"
