# V-Staff Studio · WSL/Ubuntu 部署文档

从拉代码到完全运行的最小步骤。本文以 **WSL2 Ubuntu 22.04+** 为目标环境，原生 Ubuntu 同样适用（去掉 `wsl --` 前缀即可）。

---

## 0. 架构速览

| 组件 | 端口 | 进程 | 说明 |
|------|------|------|------|
| 前端（Vite dev / 生产 dist） | 8080（dev） / 由后端托管 | `npm run dev` 或 `vite build` | React + shadcn |
| 后端（FastAPI） | 8000 | `python backend/main.py` | 业务 API + WebSocket + 静态托管 dist |
| Hermes Dashboard | 9119 | `hermes --profile <p> dashboard` | session/messages API |
| Hermes Gateway | 8642 (iLink) | `python -m hermes_cli.main --profile <p> gateway run` | 微信/MCP 接入层 |

后端依赖 Hermes 提供微信、MCP 工具能力；**先起 Hermes，再起后端**。

---

## 1. 系统准备

```bash
# 进入 WSL
wsl

# 必备工具
sudo apt update
sudo apt install -y git curl build-essential python3 python3-venv python3-pip

# Node.js 20+（推荐用 nvm）
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 20
nvm use 20
node -v   # v20.x
npm -v
```

---

## 2. 拉代码

```bash
mkdir -p ~/project && cd ~/project
git clone <你的仓库地址> v-staff-studio
cd v-staff-studio
```

---

## 3. 前端依赖与构建

```bash
cd ~/project/v-staff-studio
npm install              # 或 npm ci，更快更确定

# 开发模式（热重载，访问 http://<ip>:8080）
npm run dev

# 生产构建（产物 dist/，由后端 main.py 自动托管在 http://<ip>:8000/）
npm run build
```

> 部署到局域网建议直接 `npm run build`，让后端单端口托管前后端，无需 nginx。

---

## 4. 后端依赖

```bash
cd ~/project/v-staff-studio
python3 -m venv .venv
source .venv/bin/activate

pip install -r backend/requirements.txt

# ⚠️ requirements.txt 没有声明 websockets，但 /ws/hermes/setup 等 WS 端点必需
pip install 'websockets>=12.0'
```

---

## 5. Hermes 服务（必须先启）

> Hermes 已安装在 `/home/lizhen/hermes-agent/`。若你新机器没装，按 hermes 自身文档先安装。

```bash
# 选定 profile（与 V-Staff 的 _get_hermes_profile() 返回值一致；常用 lizhen）
PROFILE=lizhen
echo "$PROFILE" > ~/.hermes/active_profile

# 清掉旧进程
pkill -f 'hermes.*dashboard' 2>/dev/null
pkill -f 'hermes.*gateway'   2>/dev/null
sleep 1

# 启动 Dashboard（端口 9119）
nohup /home/lizhen/hermes-agent/.venv/bin/hermes --profile "$PROFILE" dashboard \
  > /tmp/hermes_dash.log 2>&1 &

# 启动 Gateway（承载微信 / MCP）
nohup /home/lizhen/hermes-agent/.venv/bin/python -m hermes_cli.main \
  --profile "$PROFILE" gateway run --replace \
  > /tmp/hermes_gw.log 2>&1 &

# 验证
sleep 5
ps aux | grep -E 'hermes.*(dashboard|gateway)' | grep -v grep
curl -s http://127.0.0.1:9119/api/status | python3 -m json.tool
```

期望看到 `gateway_running: true`、`gateway_state: "running"`、`gateway_platforms` 非空。

---

## 6. 启动后端

```bash
cd ~/project/v-staff-studio
source .venv/bin/activate
cd backend

# 前台跑（调试）
python main.py
# 等同：uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 后台常驻
cd ~/project/v-staff-studio/backend
nohup ../.venv/bin/python main.py > /tmp/vstaff_backend.log 2>&1 &
tail -f /tmp/vstaff_backend.log
```

验证：

```bash
curl http://127.0.0.1:8000/api/health     # {"status":"ok"}
curl http://127.0.0.1:8000/api/hermes/tools | head
```

---

## 7. 访问

- **生产模式**（已 `npm run build`）：浏览器打开 `http://<WSL_IP>:8000/`
- **开发模式**（运行 `npm run dev`）：浏览器打开 `http://<WSL_IP>:8080/`，vite 自动把 `/api`、`/ws` 代理到 8000

WSL2 IP 获取：

```bash
ip addr show eth0 | grep 'inet '
# 或在 PowerShell：wsl hostname -I
```

Windows 宿主访问 WSL 服务一般直接用 `localhost` 即可（WSL2 自动转发）。

---

## 8. 常见问题

### Q1. WebSocket 连接失败 `ws://localhost:8080/ws/hermes/setup failed`
- **缺 `websockets` 包**：`pip install websockets`，重启后端
- 后端 8000 没起 / vite 代理目标错

### Q2. 微信消息单向同步（网页 → 微信 OK，微信 → 网页 0 条）
- Hermes gateway 没在跑 → 见第 5 步，确认 `gateway_running: true`
- profile 错位：Dashboard profile 和 V-Staff `_get_hermes_profile()` 不一致 → 都用同一个 profile 重启

### Q3. `subprocess` 报 `wsl: command not found`
- 项目里 `run_cmd(["wsl","--", ...])` 是为 Windows 调 WSL 设计；在 Ubuntu 内跑后端时，需要在 [`backend/config.py`](backend/config.py) 的 `run_cmd` 里跳过 wsl 前缀（按平台判断 `sys.platform != "win32"` 时去掉 `wsl --`）

### Q4. UnicodeDecodeError: 'gbk' codec ...
- Windows 下才会出现；`run_cmd` 已统一注入 `encoding="utf-8"`，Linux 原生不受影响

### Q5. iLink 长轮询起不来（后端日志 `[ilink] Failed to ...`）
- 确认 `~/.hermes/profiles/<profile>/.env` 里 `WEIXIN_TOKEN`、`WEIXIN_ACCOUNT_ID` 已填
- 没扫码绑定：先在网页"微信"面板扫码（走 `/ws/hermes/setup`），凭证写入 `.env` 后自动启动

### Q6. OnlyOffice 文档无法编辑
- 缺 `PyJWT` → 已在 requirements.txt，确认 `pip list | grep PyJWT`

---

## 9. 一键启动脚本（可选）

把以下保存为 `~/start-vstaff.sh`：

```bash
#!/usr/bin/env bash
set -e
PROFILE=lizhen
ROOT=~/project/v-staff-studio
HERMES=/home/lizhen/hermes-agent/.venv/bin

echo "[1/3] Hermes ..."
echo "$PROFILE" > ~/.hermes/active_profile
pkill -f 'hermes.*dashboard' 2>/dev/null || true
pkill -f 'hermes.*gateway'   2>/dev/null || true
sleep 1
nohup "$HERMES/hermes" --profile "$PROFILE" dashboard > /tmp/hermes_dash.log 2>&1 &
nohup "$HERMES/python" -m hermes_cli.main --profile "$PROFILE" gateway run --replace > /tmp/hermes_gw.log 2>&1 &
sleep 6

echo "[2/3] Backend ..."
cd "$ROOT/backend"
pkill -f 'backend/main.py'   2>/dev/null || true
pkill -f 'uvicorn main:app'  2>/dev/null || true
sleep 1
nohup "$ROOT/.venv/bin/python" main.py > /tmp/vstaff_backend.log 2>&1 &
sleep 3

echo "[3/3] Healthcheck"
curl -s http://127.0.0.1:8000/api/health
echo
curl -s http://127.0.0.1:9119/api/status | python3 -m json.tool | head -10
echo "OK. http://$(hostname -I | awk '{print $1}'):8000/"
```

```bash
chmod +x ~/start-vstaff.sh
~/start-vstaff.sh
```

---

## 10. 停止

```bash
pkill -f 'backend/main.py'
pkill -f 'hermes.*dashboard'
pkill -f 'hermes.*gateway'
```
