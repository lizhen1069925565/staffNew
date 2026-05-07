import httpx, json, datetime

# Dashboard API
r = httpx.get('http://127.0.0.1:9119/api/sessions', timeout=5)
d = r.json()
ss = [s for s in d.get('sessions', []) if 'weixin' in str(s.get('source', '')).lower()]
ss.sort(key=lambda s: s.get('last_active', 0) or 0, reverse=True)

for s in ss[:3]:
    sid = s['id']
    la = s.get('last_active', 0)
    mc = s.get('message_count', 0)
    la_str = datetime.datetime.fromtimestamp(la).isoformat() if la else 'N/A'
    print(f'Session {sid}: msgs={mc} last_active={la_str}')
    r2 = httpx.get(f'http://127.0.0.1:9119/api/sessions/{sid}/messages', timeout=5)
    msgs = r2.json().get('messages', [])
    for m in msgs[-4:]:
        role = m.get('role', '?')
        content = str(m.get('content', ''))[:60]
        ts = m.get('timestamp', 0)
        ts_str = datetime.datetime.fromtimestamp(ts).strftime('%H:%M:%S') if isinstance(ts, (int, float)) else str(ts)
        print(f'  {role} | {ts_str} | {content}')

print('\n--- Gateway state ---')
r3 = httpx.get('http://127.0.0.1:8000/api/wechat/sessions', headers={'X-User-ID': 'lizhen'}, timeout=10)
d3 = r3.json()
print(f'weixin_connected: {d3.get("weixin_connected")}')
print(f'ilink_poll_running: {d3.get("ilink_poll_running")}')
