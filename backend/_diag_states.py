import json, glob, os
for f in glob.glob(r'e:\project\v-staff-studio\backend\data\ilink_state.*.json'):
    with open(f, 'r', encoding='utf-8') as fp:
        d = json.load(fp)
    has = 'SET' if d.get('bot_token') else '---'
    name = os.path.basename(f)
    bid = (d.get('bot_id') or '')[:12]
    uid = (d.get('user_id') or '')[:44]
    print(f'  {name:36} token={has} bot={bid:12} user={uid:44} bound_at={d.get("bound_at")}')
