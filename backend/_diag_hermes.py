import httpx, time
time.sleep(6)
r = httpx.get('http://127.0.0.1:9119/api/status', timeout=5).json()
print('profile:', r.get('hermes_home','').split('/')[-1])
print('gateway_running:', r.get('gateway_running'))
print('gateway_state:', r.get('gateway_state'))
print('platforms:', list(r.get('gateway_platforms',{}).keys()))
print('active_sessions:', r.get('active_sessions'))
print()
r2 = httpx.get('http://127.0.0.1:9119/api/sessions', timeout=5).json()
ss = r2.get('sessions', [])
wx = [s for s in ss if str(s.get('source','')).lower() == 'weixin']
print(f'total sessions={len(ss)} weixin={len(wx)}')
for s in wx:
    print(f"  id={s.get('id')} user={s.get('user_id')} last_active={s.get('last_active')}")
