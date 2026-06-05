# Hermes Manager 使用说明

`hermes-manager` 是一个轻量级 Hermes 容器管理服务，建议部署在 **Hermes 容器所在服务器** 上，例如 132 服务器。

它的作用是：

- 接收 V-Staff 后端的用户初始化请求
- 按用户分配独立宿主机端口
- 使用预置 Hermes 镜像启动用户专属 Hermes 容器
- 对容器做健康检查
- 返回该用户的 `hermes_base`

典型部署结构：

```text
119 服务器：V-Staff 前端 + 后端
132 服务器：hermes-manager + Docker + Hermes 镜像 + 用户 Hermes 容器
```

---

## 1. 目录结构

把整个 `hermes-manager/` 文件夹复制到 132 服务器后，目录结构应类似：

```text
hermes-manager/
├── main.py
├── requirements.txt
├── start.sh
├── .env.example
├── .env                 # 由 .env.example 复制生成
├── data/                # 自动生成，保存端口/容器注册信息
└── images/
    ├── PLACE_IMAGE_HERE.txt
    └── vstaff-hermes-agent.tar   # 可选，Hermes 镜像 tar 包
```

说明：

- `main.py`：FastAPI 管理服务主程序
- `requirements.txt`：Python 依赖
- `start.sh`：一键启动脚本
- `.env.example`：配置模板
- `.env`：实际运行配置，需要手动创建/修改
- `data/hermes_instances.json`：运行后自动生成，记录用户与端口映射
- `images/`：可放 Hermes 镜像 tar 包

---

## 2. 前置要求

132 服务器需要具备：

### 2.1 Python

建议 Python 版本：

```bash
python3 --version
```

推荐 Python 3.10+。

### 2.2 Docker

132 服务器必须能直接执行 Docker：

```bash
docker --version
docker ps
```

如果 `docker ps` 报权限问题，需要把当前用户加入 docker 组，或使用有 Docker 权限的用户运行 `hermes-manager`。

### 2.3 网络连通

119 服务器需要能访问 132：

```bash
curl http://192.168.10.132:8643/health
```

并且 119 需要能访问用户 Hermes 容器端口池，例如：

```text
192.168.10.132:9100-9999
```

---

## 3. 配置 .env

进入 132 服务器上的 `hermes-manager/` 目录：

```bash
cd hermes-manager
cp .env.example .env
```

然后编辑 `.env`。

示例：

```env
# Hermes Manager 监听配置
MANAGER_HOST=0.0.0.0
MANAGER_PORT=8643
MANAGER_API_KEY=change-me

# 132 服务器对 119 可访问的地址
HERMES_PUBLIC_HOST=192.168.10.132

# 用户 Hermes 容器端口池（宿主机端口 -> 容器 8642）
HERMES_PORT_START=9100
HERMES_PORT_END=9999

# Hermes 镜像信息
HERMES_IMAGE=vstaff-hermes-agent:latest
HERMES_IMAGE_TAR=./images/vstaff-hermes-agent.tar
HERMES_CONTAINER_PORT=8642
HERMES_API_KEY=22f6ff6bef279f2d715cfe94aa58fa6aa61f35e89a387cbb5e459c3d28aa9b41

# 持久化数据
DATA_DIR=./data
```

### 配置项说明

| 配置项 | 说明 |
|---|---|
| `MANAGER_HOST` | 管理服务监听地址，通常用 `0.0.0.0` |
| `MANAGER_PORT` | 管理服务端口，默认 `8643` |
| `MANAGER_API_KEY` | 管理服务鉴权密钥，V-Staff 调用时必须一致 |
| `HERMES_PUBLIC_HOST` | 119 访问 132 时使用的 IP 或域名 |
| `HERMES_PORT_START` | 用户 Hermes 容器宿主机端口起始值 |
| `HERMES_PORT_END` | 用户 Hermes 容器宿主机端口结束值 |
| `HERMES_IMAGE` | Docker 镜像名 |
| `HERMES_IMAGE_TAR` | 镜像 tar 包路径；镜像不存在时自动 `docker load` |
| `HERMES_CONTAINER_PORT` | Hermes 容器内部 API 端口，通常是 `8642` |
| `HERMES_API_KEY` | 注入用户 Hermes 容器的 API key，同时返回给 V-Staff |
| `DATA_DIR` | 注册表数据目录 |

---

## 4. 准备 Hermes 镜像

有两种方式。

### 方式 A：服务器已存在镜像

如果 132 上已经有镜像：

```bash
docker images | grep vstaff-hermes-agent
```

且镜像名与 `.env` 中一致：

```env
HERMES_IMAGE=vstaff-hermes-agent:latest
```

则不需要放 tar 包。

### 方式 B：把镜像 tar 放到 images 目录

把镜像文件放到：

```text
hermes-manager/images/vstaff-hermes-agent.tar
```

确保 `.env` 中：

```env
HERMES_IMAGE_TAR=./images/vstaff-hermes-agent.tar
```

首次创建用户容器时，如果本机没有 `HERMES_IMAGE`，服务会自动执行：

```bash
docker load -i ./images/vstaff-hermes-agent.tar
```

---

## 5. 启动 hermes-manager

在 132 服务器执行：

```bash
cd hermes-manager
bash start.sh
```

第一次运行时，脚本会：

1. 创建 Python 虚拟环境 `.venv`
2. 安装 `requirements.txt`
3. 读取 `.env`
4. 启动 FastAPI 服务

启动成功后，应看到类似：

```text
Uvicorn running on http://0.0.0.0:8643
```

测试健康检查：

```bash
curl http://127.0.0.1:8643/health
```

返回：

```json
{"ok":true,"service":"hermes-manager"}
```

---

## 6. 创建/获取用户 Hermes 容器

接口：

```http
POST /api/hermes/instances/ensure
```

请求示例：

```bash
curl -X POST http://127.0.0.1:8643/api/hermes/instances/ensure \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer change-me" \
  -d '{"user_id":"testuser"}'
```

成功返回示例：

```json
{
  "ok": true,
  "user_id": "testuser",
  "container_name": "vstaff-hermes-testuser",
  "image": "vstaff-hermes-agent:latest",
  "port": 9100,
  "base": "http://192.168.10.132:9100",
  "api_key": "22f6ff6bef279f2d715cfe94aa58fa6aa61f35e89a387cbb5e459c3d28aa9b41",
  "updated_at": 1710000000
}
```

此时会创建容器：

```bash
docker ps | grep vstaff-hermes-testuser
```

端口映射类似：

```text
0.0.0.0:9100->8642/tcp
```

---

## 7. 查询用户实例

接口：

```http
GET /api/hermes/instances/{user_id}
```

示例：

```bash
curl http://127.0.0.1:8643/api/hermes/instances/testuser \
  -H "Authorization: Bearer change-me"
```

返回：

```json
{
  "ok": true,
  "user_id": "testuser",
  "container_name": "vstaff-hermes-testuser",
  "port": 9100,
  "base": "http://192.168.10.132:9100",
  "running": true
}
```

---

## 8. 重启用户实例

接口：

```http
POST /api/hermes/instances/{user_id}/restart
```

示例：

```bash
curl -X POST http://127.0.0.1:8643/api/hermes/instances/testuser/restart \
  -H "Authorization: Bearer change-me"
```

---

## 9. 删除用户实例

接口：

```http
DELETE /api/hermes/instances/{user_id}
```

示例：

```bash
curl -X DELETE http://127.0.0.1:8643/api/hermes/instances/testuser \
  -H "Authorization: Bearer change-me"
```

这会执行：

```bash
docker rm -f vstaff-hermes-testuser
```

并从 `data/hermes_instances.json` 释放端口。

---

## 10. V-Staff 后端如何对接

在 119 服务器的 V-Staff 后端 `.env` 中配置：

```env
HERMES_AUTO_PROVISION=true
HERMES_MANAGER_BASE=http://192.168.10.132:8643
HERMES_MANAGER_API_KEY=change-me
```

其中：

- `HERMES_AUTO_PROVISION=true`：开启登录时自动创建用户 Hermes 实例
- `HERMES_MANAGER_BASE`：132 上 `hermes-manager` 的地址
- `HERMES_MANAGER_API_KEY`：必须与 132 `.env` 的 `MANAGER_API_KEY` 一致

用户登录时，V-Staff 会调用：

```text
POST http://192.168.10.132:8643/api/hermes/instances/ensure
```

然后把返回的 `base` 写入：

```text
WORKSPACES_ROOT/{user_id}/user-config.json
```

示例：

```json
{
  "user_id": "testuser",
  "hermes": {
    "base": "http://192.168.10.132:9100",
    "api_key": "...",
    "container_name": "vstaff-hermes-testuser",
    "port": 9100,
    "source": "manager"
  }
}
```

之后该用户所有 Hermes 请求都会走：

```text
http://192.168.10.132:9100
```

而不是全局 `.env` 里的 `HERMES_BASE`。

---

## 11. 端口分配机制

`hermes-manager` 使用：

```env
HERMES_PORT_START=9100
HERMES_PORT_END=9999
```

为每个用户分配一个稳定端口。

示例：

| 用户 | 容器 | 端口 | base |
|---|---|---:|---|
| user1 | `vstaff-hermes-user1` | 9100 | `http://192.168.10.132:9100` |
| user2 | `vstaff-hermes-user2` | 9101 | `http://192.168.10.132:9101` |
| user3 | `vstaff-hermes-user3` | 9102 | `http://192.168.10.132:9102` |

端口分配信息保存在：

```text
data/hermes_instances.json
```

服务使用文件锁：

```text
data/hermes_instances.lock
```

避免多个新用户同时登录时抢到同一个端口。

---

## 12. 防火墙/安全建议

由于 `hermes-manager` 可以创建和删除 Docker 容器，权限较高，建议：

1. `MANAGER_API_KEY` 不要使用默认值 `change-me`
2. 132 防火墙只允许 119 访问 `8643`
3. 用户容器端口池 `9100-9999` 也只允许 119 访问
4. 不要把 `8643` 暴露到公网

示例端口：

| 端口 | 用途 | 建议访问来源 |
|---:|---|---|
| 8643 | hermes-manager 管理服务 | 只允许 119 |
| 9100-9999 | 用户 Hermes 容器 API | 只允许 119 |

---

## 13. 常见问题

### 13.1 新用户还是生成 `http://192.168.10.132:8642`

说明 V-Staff 没有调用 `hermes-manager`，仍在走 fallback。

检查 119 的 V-Staff `.env`：

```env
HERMES_AUTO_PROVISION=true
HERMES_MANAGER_BASE=http://192.168.10.132:8643
HERMES_MANAGER_API_KEY=和132一致
```

还要确认用户之前没有生成过旧配置：

```text
WORKSPACES_ROOT/{user_id}/user-config.json
```

如果里面已有：

```json
"source": "fallback-env"
```

则会继续复用旧配置。需要删除该用户的 `user-config.json`，再重新登录测试。

### 13.2 `Unauthorized`

说明请求头里的 token 不对。

检查：

```text
119: HERMES_MANAGER_API_KEY
132: MANAGER_API_KEY
```

两边必须一致。

### 13.3 `Hermes 镜像不存在，且未找到 tar`

说明 132 上既没有 Docker 镜像，也没有找到 tar 包。

解决：

```bash
docker images | grep vstaff-hermes-agent
```

或者把镜像放到：

```text
hermes-manager/images/vstaff-hermes-agent.tar
```

### 13.4 `没有可用 Hermes 端口`

说明端口池耗尽或端口都被占用。

检查 `.env`：

```env
HERMES_PORT_START=9100
HERMES_PORT_END=9999
```

可以扩大范围。

### 13.5 健康检查失败

`hermes-manager` 启动容器后会访问：

```text
http://HERMES_PUBLIC_HOST:{port}/health
```

如果失败，检查：

1. 容器是否正常启动：`docker ps`
2. 容器日志：`docker logs vstaff-hermes-{user_id}`
3. Hermes 容器内部端口是否确实是 `8642`
4. `HERMES_PUBLIC_HOST` 是否是 119 可访问的 132 地址
5. 防火墙是否放行用户端口

---

## 14. 后台运行建议

测试时可以直接：

```bash
bash start.sh
```

生产建议用 systemd 或 nohup。

### nohup 示例

```bash
cd hermes-manager
source .venv/bin/activate
set -a
source .env
set +a
nohup uvicorn main:app --host 0.0.0.0 --port 8643 > manager.log 2>&1 &
```

查看日志：

```bash
tail -f manager.log
```

---

## 15. 验证完整链路

### 15.1 在 132 验证管理服务

```bash
curl http://127.0.0.1:8643/health
```

### 15.2 在 119 验证能访问 132 管理服务

```bash
curl http://192.168.10.132:8643/health
```

### 15.3 在 119 手动创建用户实例

```bash
curl -X POST http://192.168.10.132:8643/api/hermes/instances/ensure \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer change-me" \
  -d '{"user_id":"testuser"}'
```

### 15.4 验证返回的用户 Hermes 地址

假设返回：

```json
"base": "http://192.168.10.132:9100"
```

测试：

```bash
curl http://192.168.10.132:9100/health \
  -H "Authorization: Bearer 你的_HERMES_API_KEY"
```

### 15.5 在 V-Staff 登录新用户

登录新用户后检查：

```text
WORKSPACES_ROOT/{user_id}/user-config.json
```

确认：

```json
"source": "manager"
```

并且 `base` 是：

```text
http://192.168.10.132:9100+
```

而不是：

```text
http://192.168.10.132:8642
```
