# V-Staff Studio Docker 一键部署指南

## 前置条件

| 依赖 | 最低版本 | 说明 |
|------|----------|------|
| Docker | 24.0+ | 需支持 BuildKit（默认已开启） |
| Docker Compose | v2.20+ | `docker compose` 插件形式 |
| Hermes Agent | 独立部署 | 网络可达即可，HTTP API 端口 8642 |

---

## 快速开始（简单模式）

后端直接提供服务，包含前端静态页面，单容器部署。

```bash
# 1. 克隆项目
cd /opt/v-staff-studio

# 2. 构建并启动
docker compose up -d --build

# 3. 验证
curl http://localhost:8000/api/hermes/health
```

浏览器访问 `http://<服务器IP>:8000` 即可。

---

## 生产模式（nginx 反代）

nginx 在前端做反向代理，更适合对外暴露。

```bash
# 构建并启动（含 nginx）
docker compose --profile production up -d --build

# 仅重启后端（不重建）
docker compose restart backend
```

浏览器访问 `http://<服务器IP>`（80 端口）。

---

## 环境变量

在 `docker-compose.yml` 中修改以下变量以适配你的环境：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `8000` | 后端监听端口 |
| `DATA_DIR` | `/app/data` | 数据根目录（容器内） |
| `WORKSPACES_ROOT` | `/app/data/workspaces` | 工作区根目录 |
| `HERMES_BASE` | `http://192.168.22.222:8642` | ★ Hermes Agent API 地址 |
| `HERMES_API_KEY` | `22f6ff...` | ★ Hermes API 密钥 |

修改后重新构建：

```bash
docker compose up -d --build
```

---

## 数据持久化

容器内 `/app/data` 通过 volume 映射到宿主机的 `./data` 目录：

```
项目根目录/
├── data/
│   ├── workspaces/    # 用户工作区文件
│   ├── skills/        # AI 技能文件
│   ├── uploads/       # 上传文件
│   └── templates/     # 文档模板
├── docker-compose.yml
└── Dockerfile
```

**备份数据**：直接打包 `./data` 目录即可。

```bash
tar -czf backup-$(date +%Y%m%d).tar.gz ./data
```

---

## 常用运维命令

```bash
# 查看日志
docker compose logs -f backend       # 后端实时日志
docker compose logs --tail=100 backend  # 最近 100 行

# 进入容器调试
docker compose exec backend bash

# 重启服务
docker compose restart backend

# 停止所有服务
docker compose down

# 彻底清理（含数据卷）
docker compose down -v
```

---

## 架构说明

```
┌─────────────────────────────────────────────┐
│                  服务器                       │
│  ┌──────────┐    ┌──────────────────────┐   │
│  │  nginx   │───→│   v-staff-backend     │   │
│  │  :80     │    │   :8000               │   │
│  │  (可选)  │    │   FastAPI + 前端静态   │   │
│  └──────────┘    └──────────┬───────────┘   │
│                             │                │
│                    HTTP API │                │
│                             ▼                │
│                   ┌──────────────────┐       │
│                   │  Hermes Agent    │       │
│                   │  :8642 (独立部署) │       │
│                   └──────────────────┘       │
└─────────────────────────────────────────────┘
```

后端直接内嵌前端静态文件（Vite build → `backend/dist/`），无需额外静态文件服务。nginx 是可选的性能增强层，主要提供 gzip 压缩、连接复用、限流等。

---

## 故障排查

### 前端页面空白 / API 请求 404

确认后端已正常启动且静态文件已构建：

```bash
docker compose exec backend ls /app/backend/dist/index.html
```

应能看到 `index.html` 存在。如果不存在，重新构建：

```bash
docker compose build --no-cache backend
```

### Hermes 连接失败

确认 `HERMES_BASE` 地址从容器内可达：

```bash
docker compose exec backend python -c "import httpx; print(httpx.get('http://192.168.22.222:8642/v1/health').text)"
```

### 端口被占用

```bash
# 查看 8000 端口占用
lsof -i :8000

# 或改用其他端口
PORT=9000 docker compose up -d
```
