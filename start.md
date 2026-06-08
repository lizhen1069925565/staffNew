# V-Staff Studio 通用启动流程

本文档用于后续换服务器时快速启动项目，并说明新用户登录时 Hermes 容器自动创建、hermesbase 写入用户配置，以及主 backend 内置 Hermes 管理模块的端口自动分配机制。

## 一、整体架构

启动后包含两类服务：

- **主项目容器**：运行 V-Staff Studio 前后端服务，对外提供 Web/API，并内置 Hermes 容器管理能力。
- **用户 Hermes 容器**：新用户登录时自动创建，每个用户一个独立 Hermes 容器。

新用户登录链路：

```text
用户登录主项目
  -> 后端 /api/auth/login
  -> ensure_user_hermes(username)
  -> 调用 backend 内置 Hermes 管理模块
  -> 创建 vstaff-hermes-{username} 容器
  -> 生成 hermesbase
  -> 写入 /data3/v-staff-studio-data/users/{username}/user-config.json
```

Admin 管理能力：

```text
项目启动
  -> 自动创建 /data3/v-staff-studio-data/users/admin/default/skills
  -> backend 内置 Hermes 管理模块确保 vstaff-hermes-admin 容器存在
  -> admin 登录后可进入“用户管理”页面
  -> 可查看用户 Hermes 容器运行状态
  -> 可启动/重启用户 Hermes 容器；如果容器不存在，会重新创建
  -> 可删除其他用户的工作区、user-config.json、Hermes 容器实例和微信/iLink残留状态
```

说明：管理页面删除的是用户对应的 Hermes 容器实例，例如 `vstaff-hermes-lixin`，不会删除共享 Docker 镜像，例如 `hermes-full-test7-mainpy:latest`。

---

## 二、准备目录

建议新服务器统一使用以下数据目录：

```bash
mkdir -p /data3/v-staff-studio-data/users
mkdir -p /data3/v-staff-studio-data/hermes-manager
```

其中：

- `/data3/v-staff-studio-data/users`：用户工作空间根目录。
- `/data3/v-staff-studio-data/hermes-manager`：backend 内置 Hermes 管理模块的实例注册表、锁文件等持久化数据。

代码目录示例：

```bash
/data1/melo/xrsun/tmp/v-staff-studio-users
```

后续命令若换服务器路径不同，需要替换为实际项目路径。

---

## 三、准备主项目运行镜像

当前已验证可用的主项目运行环境镜像：

```text
v-staff:20260514
```

该镜像作为 `v-staff-0519` 同款运行环境使用。启动时需要：

- 将当前代码目录挂载到容器 `/workspace`。
- 使用代码目录里的虚拟环境启动后端：

```bash
/workspace/backend/.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

检查镜像是否存在：

```bash
docker images | grep 'v-staff'
```

如果新服务器没有该镜像，需要提前导入或拉取。

---

## 四、准备 Hermes 镜像

Hermes 镜像 tar 包当前放在：

```bash
/data3/hermes-full-test7-mainpy-fixed.tar
```

本次已验证的镜像包：

```text
/data3/hermes-full-test7-mainpy-fixed.tar
```

### 方式 1：普通 docker load

如果当前用户有权限读取 tar 文件：

```bash
docker load -i /data3/hermes-full-test7-mainpy-fixed.tar
```

### 方式 2：tar 文件权限受限时导入

如果 tar 是 `root:root 600`，普通用户无法读取，可以使用容器内 root 读取并导入：

```bash
docker run --rm \
  -v /data3:/images \
  v-staff:20260514 \
  sh -lc 'cat /images/hermes-full-test7-mainpy-fixed.tar' | docker load
```

导入后确认镜像标签：

```bash
docker images | grep hermes
```

本次实际导入后的镜像标签是：

```text
hermes-full-test7-mainpy
```

后续 `backend/.env` 中的 `HERMES_IMAGE` 必须与实际标签一致。

---

## 五、配置主项目内置 Hermes 管理模块

配置文件：

```bash
/data1/melo/xrsun/tmp/v-staff-studio-users/backend/.env
```

推荐模板：

```env
DATA_DIR=/data3/v-staff-studio-data
WORKSPACES_ROOT=/data3/v-staff-studio-data/users

HERMES_BASE=http://新服务器IP:8645
HERMES_API_KEY=你的Hermes服务密钥

HERMES_AUTO_PROVISION=true
MANAGER_API_KEY=你的管理密钥
HERMES_PUBLIC_HOST=新服务器IP
HERMES_PORT_START=19100
HERMES_PORT_END=19999
HERMES_IMAGE=hermes-full-test7-mainpy
HERMES_IMAGE_TAR=/data3/hermes-full-test7-mainpy-fixed.tar
HERMES_CONTAINER_PORT=8645
HERMES_SOURCE_DIR=/data3/tangshihan/hermes0603/hermes_0604/hermes
HERMES_SOURCE_TARGET=/hermes
HERMES_MANAGER_DATA_DIR=/data3/v-staff-studio-data/hermes-manager
```

关键说明：

- **HERMES_AUTO_PROVISION=true**：开启新用户登录时自动创建 Hermes 容器。
- **HERMES_PUBLIC_HOST**：写入用户 `hermes.base` 的主机地址，必须是主项目后端和外部调用方能访问到的服务器 IP。
- **HERMES_CONTAINER_PORT=8645**：Hermes 容器内部 API Server 端口，当前挂载的 Hermes 源码按此端口运行。
- **HERMES_PORT_START/HERMES_PORT_END**：宿主机端口池，推荐使用高位端口段，如 `19100-19999`。
- **HERMES_IMAGE**：必须与 `docker load` 后实际镜像标签一致。
- **HERMES_SOURCE_DIR/HERMES_SOURCE_TARGET**：创建用户 Hermes 容器时挂载 Hermes 源码目录到容器内 `/hermes`。
- **HERMES_MANAGER_DATA_DIR**：内置管理模块保存 `hermes_instances.json` 和锁文件的位置。
- **MANAGER_API_KEY** 和 **HERMES_API_KEY**：建议生产环境更换为安全密钥。

现在不需要单独启动 `hermes-manager`。主 backend 启动后会直接提供容器管理能力，同时兼容以下接口：

```bash
curl -H 'Authorization: Bearer 你的管理密钥' \
  http://127.0.0.1:18000/api/hermes/instances
```

---

## 六、配置主项目后端环境变量

配置文件：

```bash
/data1/melo/xrsun/tmp/v-staff-studio-users/backend/.env
```

关键配置已经在上一节合并说明。确认至少包含：

```env
DATA_DIR=/data3/v-staff-studio-data
WORKSPACES_ROOT=/data3/v-staff-studio-data/users
HERMES_AUTO_PROVISION=true
HERMES_PUBLIC_HOST=新服务器IP
HERMES_PORT_START=19100
HERMES_PORT_END=19999
```

说明：

- **DATA_DIR**：项目数据根目录。
- **WORKSPACES_ROOT**：用户工作空间根目录。
- **HERMES_AUTO_PROVISION=true**：开启新用户登录时自动创建 Hermes 容器。
- **HERMES_BASE**：兜底 Hermes 地址。正常新用户会优先使用 `user-config.json` 中的 `hermes.base`。

---

## 七、启动主项目容器

先确认宿主机访问端口是否空闲，例如 `18000`：

```bash
python3 -c "import socket; s=socket.socket(); print(s.connect_ex(('127.0.0.1',18000)))"
```

返回 `111` 通常表示端口空闲。

启动主项目容器：

```bash
docker rm -f v-staff-backend 2>/dev/null || true

docker run -d \
  --name v-staff-backend \
  --restart unless-stopped \
  -p 18000:8000 \
  -v /data1/melo/xrsun/tmp/v-staff-studio-users:/workspace \
  -v /data3/v-staff-studio-data:/data3/v-staff-studio-data \
  -v /data3/v-staff-studio-data:/data \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -w /workspace/backend \
  v-staff:20260514 \
  /workspace/backend/.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

验证主项目：

```bash
curl http://127.0.0.1:18000/api/health
```

期望返回：

```json
{"status":"ok"}
```

浏览器访问：

```text
http://新服务器IP:18000
```

---

## 八、验证新用户自动创建 Hermes 容器

测试登录：

```bash
curl -X POST http://127.0.0.1:18000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"testuser"}'
```

检查用户配置：

```bash
cat /data3/v-staff-studio-data/users/testuser/user-config.json
```

期望包含：

```json
{
  "user_id": "testuser",
  "hermes": {
    "base": "http://新服务器IP:19100",
    "container_name": "vstaff-hermes-testuser",
    "port": 19100,
    "source": "manager"
  }
}
```

检查 Hermes 容器：

```bash
docker ps | grep vstaff-hermes-testuser
```

期望端口映射类似：

```text
0.0.0.0:19100->8645/tcp
```

验证 Hermes 健康：

```bash
curl -H 'Authorization: Bearer 你的Hermes服务密钥' \
  http://127.0.0.1:19100/health
```

期望返回：

```json
{"status":"ok","platform":"hermes-agent"}
```

---

## 九、backend 内置 Hermes 管理端口自动分配机制

主 backend 内置 Hermes 管理模块会在创建用户 Hermes 容器时，从以下范围自动寻找端口：

```env
HERMES_PORT_START=19100
HERMES_PORT_END=19999
```

自动分配逻辑：

1. 从 `HERMES_PORT_START` 遍历到 `HERMES_PORT_END`。
2. 跳过已经记录在 `hermes_instances.json` 里的端口。
3. 使用 socket 检查宿主机端口是否空闲。
4. 选择第一个空闲端口。
5. 写入：

```bash
/data3/v-staff-studio-data/hermes-manager/hermes_instances.json
```

6. 执行容器创建：

```text
docker run -p <宿主机分配端口>:8645
```

因此，如果 `19100` 被占用，理论上会继续尝试 `19101`、`19102` 等端口。

### 注意竞态风险

端口自动分配不是绝对无风险。存在以下竞态：

```text
backend 内置管理模块检查端口空闲
  -> 写入 hermes_instances.json
  -> docker run 启动容器
```

如果端口在“检查通过”之后、“docker run”之前被其他进程抢占，仍可能出现：

```text
bind: address already in use
```

因此建议：

- 使用高位端口段，如 `19100-19999`。
- 避免使用容易冲突的 `9100-9999`。
- 换服务器前先批量探测目标端口段。

批量探测示例：

```bash
python3 - <<'PY'
import socket

for port in range(19100, 19120):
    s = socket.socket()
    r = s.connect_ex(("127.0.0.1", port))
    s.close()
    print(port, "free" if r == 111 else "used")
PY
```

---

## 十、常见问题

### 1. 主项目容器启动后访问不通

检查：

```bash
docker ps | grep v-staff-backend
docker logs --tail 100 v-staff-backend
```

确认启动命令是否使用：

```bash
/workspace/backend/.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

### 2. 新用户登录成功，但没有生成 user-config.json

检查主 backend 和内置实例接口是否可用：

```bash
curl http://127.0.0.1:18000/api/health
curl -H 'Authorization: Bearer 你的管理密钥' \
  http://127.0.0.1:18000/api/hermes/instances
```

检查主项目 `.env`：

```env
HERMES_AUTO_PROVISION=true
HERMES_PUBLIC_HOST=新服务器IP
HERMES_PORT_START=19100
HERMES_PORT_END=19999
HERMES_IMAGE=hermes-full-test7-mainpy
HERMES_CONTAINER_PORT=8645
HERMES_SOURCE_DIR=/data3/tangshihan/hermes0603/hermes_0604/hermes
HERMES_MANAGER_DATA_DIR=/data3/v-staff-studio-data/hermes-manager
```

检查主项目日志：

```bash
docker logs --tail 100 v-staff-backend
```

### 3. Hermes 容器处于 Created，没有运行

检查端口是否被占用：

```bash
docker ps -a | grep vstaff-hermes
```

尝试启动查看错误：

```bash
docker start vstaff-hermes-用户名
```

如果出现：

```text
bind: address already in use
```

说明宿主机映射端口被占用。建议更换 `HERMES_PORT_START/HERMES_PORT_END` 到更高的空闲端口段，并清理失败实例后重新登录。

### 4. Hermes 镜像 tar 无法读取

如果报：

```text
permission denied
```

可以使用容器内 root 读取方式导入：

```bash
docker run --rm \
  -v /data3:/images \
  v-staff:20260514 \
  sh -lc 'cat /images/hermes-full-test7-mainpy-fixed.tar' | docker load
```

---

## 十一、Admin 用户管理

项目启动后会自动确保 `admin` 用户和 `admin` 专属 Hermes 容器实例存在。

### 访问方式

使用用户名登录：

```text
admin
```

登录后左侧 ActivityBar 会出现“用户管理”入口。

### 管理页面能力

Admin 页面会展示：

- 用户名
- 用户工作区是否存在
- Hermes base
- Hermes 容器名
- Hermes 容器运行状态
- 宿主机端口
- 镜像名
- 微信绑定状态

Admin 可在页面中对用户 Hermes 容器执行“启动/重启”：

- 容器已停止：拉起原容器。
- 容器不存在或 registry 缺失：调用 backend 内置管理模块重新创建容器并写回用户配置。
- 容器运行中：执行重启并等待健康检查通过。

### 删除用户

Admin 可以删除非 `admin` 用户。删除操作会清理：

- `/data3/v-staff-studio-data/users/{username}` 用户工作区目录
- 用户 `user-config.json`
- 用户 Hermes 容器实例，例如 `vstaff-hermes-{username}`
- backend 内置管理模块注册表中的端口记录
- 微信/iLink 状态文件和内存状态

删除操作不可恢复，前端会弹出确认框。

### 后端接口

列出用户：

```bash
curl -H 'X-User-ID: admin' http://127.0.0.1:18000/api/admin/users
```

重启/启动用户 Hermes 容器：

```bash
curl -X POST \
  -H 'X-User-ID: admin' \
  http://127.0.0.1:18000/api/admin/users/testuser/hermes/restart
```

删除用户：

```bash
curl -X DELETE \
  -H 'X-User-ID: admin' \
  http://127.0.0.1:18000/api/admin/users/testuser
```

### 注意

删除用户不会删除共享 Docker 镜像，例如：

```text
hermes-full-test7-mainpy:latest
```

该镜像被多个用户容器复用。若确实要删除镜像，需确认没有任何用户容器引用后，人工执行 `docker rmi`。

---

## 十二、当前已验证配置摘要

当前已验证成功的关键配置：

```text
主项目容器：v-staff-backend
主项目镜像：v-staff:20260514
代码挂载：/data1/melo/xrsun/tmp/v-staff-studio-users -> /workspace
主项目访问端口：18000 -> 8000
数据目录：/data3/v-staff-studio-data
用户目录：/data3/v-staff-studio-data/users
Hermes 管理方式：主 backend 内置，无需单独启动 hermes-manager
Hermes 管理数据目录：/data3/v-staff-studio-data/hermes-manager
Hermes 镜像：hermes-full-test7-mainpy
Hermes 容器内端口：8645
Hermes 宿主机端口池：19100-19999
测试用户 hermesbase：http://192.168.10.119:19100
```
