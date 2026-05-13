#!/bin/bash
echo "=== active user ==="
for f in /mnt/e/project/v-staff-studio/backend/data/ilink_state.*.json; do
  [ -f "$f" ] || continue
  uid=$(basename "$f" .json | sed 's/ilink_state\.//')
  bot=$(python3 -c "import json; d=json.load(open('$f')); print(bool(d.get('bot_token')))" 2>/dev/null || echo '?')
  run=$(python3 -c "import json; d=json.load(open('$f')); print(d.get('running', False))" 2>/dev/null || echo '?')
  echo "user=$uid bot_token=$bot running=$run"
done
[ -z "$(ls /mnt/e/project/v-staff-studio/backend/data/ilink_state.*.json 2>/dev/null)" ] && echo "NO state files"

echo
echo "=== dashboard weixin sessions ==="
curl -s --max-time 5 'http://127.0.0.1:9119/api/sessions' | python3 -c "
import sys, json
data = json.load(sys.stdin)
wx = [s for s in data.get('sessions', []) if any(k in str(s.get('platform','')+s.get('source','')+s.get('title','')).lower() for k in ['weixin','wechat','微信'])]
print(f'weixin sessions: {len(wx)}')
for s in wx[:5]:
    print(f\"  id={s['id']}, platform={s.get('platform')}, source={s.get('source')}, title={s.get('title','?')}\")
" 2>/dev/null || echo 'NO weixin sessions or parse error'
