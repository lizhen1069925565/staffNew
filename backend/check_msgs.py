import httpx

r = httpx.get('http://127.0.0.1:9119/api/sessions', timeout=5)
d = r.json()
ss = [s for s in d.get('sessions',[]) if 'weixin' in str(s.get('source','')).lower()]
ss.sort(key=lambda s: s.get('last_active',0) or 0, reverse=True)

for s in ss[:2]:
    sid = s['id']
    r2 = httpx.get(f'http://127.0.0.1:9119/api/sessions/{sid}/messages', timeout=5)
    msgs = r2.json().get('messages',[])
    for m in msgs[-3:]:
        role = m.get('role','?')
        content = str(m.get('content',''))[:80]
        print(f"{role} | {content}")
    print()
