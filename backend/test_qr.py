import httpx

# 1. 获取新二维码
r = httpx.post('http://127.0.0.1:8000/api/wechat/qrcode', headers={'X-User-ID':'lizhen'}, timeout=35)
d = r.json()
qrcode_val = d.get('qrcode', '')
print(f'qrcode: {qrcode_val}')
print(f'status: {d.get("status")}')
if d.get('error'):
    print(f'error: {d["error"]}')

if qrcode_val:
    # 2. 轮询扫码状态
    import time
    for i in range(30):
        time.sleep(2)
        r2 = httpx.get(f'http://127.0.0.1:8000/api/wechat/qrcode-status?qrcode={qrcode_val}', headers={'X-User-ID':'lizhen'}, timeout=35)
        d2 = r2.json()
        status = d2.get('status', '')
        print(f'  [{i*2}s] status={status}')
        if status == 'confirmed':
            print(f'  bot_id={d2.get("ilink_bot_id","")}')
            print(f'  setup_step={d2.get("_setup_step","")}')
            break
        elif status == 'expired':
            print('  QR code expired!')
            break
