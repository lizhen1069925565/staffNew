import httpx

r = httpx.get('http://127.0.0.1:9119/api/sessions', timeout=5)
d = r.json()
found = False
for s in d.get('sessions',[]):
    sid = s['id']
    r2 = httpx.get(f'http://127.0.0.1:9119/api/sessions/{sid}/messages', timeout=5)
    for m in r2.json().get('messages',[]):
        content = str(m.get('content',''))
        if 'Session automatically reset' in content or 'resume to browse' in content:
            print(f"FOUND in {sid}: role={m.get('role')}")
            print(content[:300])
            print('---')
            found = True
if not found:
    print("No 'Session automatically reset' message found in any session")
