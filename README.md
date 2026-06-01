# V-Staff Studio

基于 React + FastAPI 的 AI 智能体工作台，支持微信接入、MCP 工具调度、文件引用与多用户隔离。

## 架构

| 组件 | 端口 | 说明 |
|------|------|------|
| 前端 (React + Vite) | 8080 (dev) / 8000 (prod) | shadcn/ui + Tailwind CSS |
| 后端 (FastAPI) | 8000 | 业务 API + 静态文件托管 |
| Hermes Agent | 8642 | AI 对话引擎、微信/MCP 网关 |

后端依赖 Hermes 提供 AI 对话、微信、MCP 工具能力——**先起 Hermes，再起后端**。

---

## 本地启动

### 环境要求

- Node.js 20+
- Python 3.11+
- Hermes Agent（独立部署，见下方）

### 1. 安装依赖

```bash
# 前端
cd v-staff-studio
npm install

# 后端
python3 -m venv .venv
source .venv/bin/activate          # Linux/WSL
# .venv\Scripts\activate           # Windows
pip install -r backend/requirements.txt
```

### 2. 环境变量

```bash
# 后端环境变量（可在 backend/.env 或 shell 中设置）
export HERMES_BASE=http://localhost:8642       # Hermes Agent 地址
export HERMES_API_KEY=your_api_key_here         # Hermes API 密钥
export DATA_DIR=/path/to/data                   # 数据存储根目录（默认见下文）
export WORKSPACES_ROOT=/path/to/data/workspaces # 工作区根目录
```

### 3. 启动

```bash
# 启动 Hermes Agent（需先部署）
hermes --profile default dashboard &   # Dashboard（端口 9119）
hermes --profile default gateway run & # Gateway（端口 8642）

# 启动后端
cd backend
python main.py
# 访问 http://localhost:8000

# 开发模式前端（热重载，可选）
npm run dev
# 访问 http://localhost:8080
```

> 后端 `main.py` 会自动托管前端 `dist/` 构建产物，生产环境只需 `npm run build` 后启动后端即可，单端口 `8000` 同时提供前后端服务。

### 4. 一键启动脚本（Linux/WSL）

```bash
bash start-backend.sh   # 启动后端（后台运行）
bash start-fronted.sh   # 启动前端 dev server（后台运行）
```

---

## 工作空间路径

### 路径结构

```
{WORKSPACES_ROOT}/
├── {user_id}/              ← 用户隔离目录
│   ├── default/            ← 默认工作区
│   │   ├── example.md
│   │   └── skills/
│   ├── test/               ← 自定义工作区
│   │   └── my_file.txt
│   └── ...
├── skills/                 ← Skill 模板存储
├── uploads/                ← 上传文件
└── templates/              ← 文档模板
```

### 配置

| 环境变量 | 默认值 | 说明 |
|----------|--------|------|
| `DATA_DIR` | `\\192.168.23.161\share\data` (Win) | 全部数据根目录 |
| `WORKSPACES_ROOT` | `{DATA_DIR}/workspaces` | 工作区文件根目录 |

**本地开发**：通常指向网络共享盘或本地路径，如：
```bash
export DATA_DIR=/home/user/vstaff-data
export WORKSPACES_ROOT=/home/user/vstaff-data/workspaces
```

**Docker 部署**：容器内路径为 `/app/data/workspaces`，通过 volume 映射到宿主机：
```yaml
# docker-compose.yml
volumes:
  - ./data:/app/data
environment:
  - DATA_DIR=/app/data
  - WORKSPACES_ROOT=/app/data/workspaces
```

### 引用文件（referencedDocs）路径规则

前端引用的文件使用**工作区相对路径**，例如用户在工作区 `test` 中引用了 `审查概要.md`，传递的是 `审查概要.md`。后端自动拼接：

```
{WORKSPACES_ROOT}/{user_id}/{workspace_name}/审查概要.md
```

因此部署时只需将文件放入对应的工作区子目录即可，无需修改前端或代码中的路径。

### 配置说明

- `config.py` 中所有路径常量均可通过同名环境变量覆盖
- 多用户场景下，每个用户自动获得独立的 `{WORKSPACES_ROOT}/{user_id}/` 子目录
- `DATA_DIR` 建议使用网络共享路径，确保多节点部署时数据一致
