"""诊断当前微信同步状态"""
import httpx, json

# 1. 后端 sync-messages
print('=== 后端 /api/wechat/sync-messages ===')
r = httpx.get('http://localhost:8000/api/wechat/sync-messages?since=0&limit=200',
              headers={'X-User-ID': 'lizhen'}, timeout=20)
d = r.json()
print(f"weixin_connected={d.get('weixin_connected')} sessions={len(d.get('sessions',[]))} messages={len(d.get('messages',[]))}")
print(f"ilink_poll_running={d.get('ilink_poll_running')}")
msgs = d.get('messages', [])
if msgs:
    print('last 3 msgs:')
    for m in msgs[-3:]:
        print(f"  [{m.get('role')}] {m.get('content')[:60]} sid={m.get('session_id')}")

# 2. 后端 state 文件
print('\n=== backend/data/ilink_state.lizhen.json ===')
with open(r'e:\project\v-staff-studio\backend\data\ilink_state.lizhen.json', 'r', encoding='utf-8') as f:
    st = json.load(f)
print(f"bot_token={'<set>' if st.get('bot_token') else '<empty>'}")
print(f"bot_id={st.get('bot_id')}")
print(f"user_id={st.get('user_id')}")
print(f"bound_at={st.get('bound_at')} (= {__import__('datetime').datetime.fromtimestamp(st.get('bound_at') or 0).isoformat() if st.get('bound_at') else '0'})")

# 3. Hermes Dashboard 里所有 weixin session（不过滤）
print('\n=== Hermes Dashboard 的 weixin sessions ===')
r2 = httpx.get('http://127.0.0.1:9119/api/sessions', timeout=10)
ss = r2.json().get('sessions', [])
wx = [s for s in ss if str(s.get('source', '')).lower() == 'weixin']
print(f'total weixin: {len(wx)}')
for s in wx:
    la = s.get('last_active', 0) or 0
    la_str = __import__('datetime').datetime.fromtimestamp(la).isoformat() if la else '?'
    print(f"  id={s.get('id')} user={s.get('user_id')} last_active={la}({la_str})")

# 4. 和 bound_at 对比
print('\n=== 过滤判断 ===')
bound = st.get('bound_at') or 0
for s in wx:
    la = float(s.get('last_active') or 0)
    pass_flag = la >= bound if bound > 0 else True
    print(f"  {s.get('id')} last_active={la} >= bound_at={bound} -> {pass_flag}")
