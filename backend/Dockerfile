# ─── V-Staff Studio Backend（含前端静态文件托管） ───
# 构建上下文：项目根目录
# 构建前先执行：npm run build
FROM docker.io/library/python:3.12-slim

# 安装系统依赖（hermes 运行时可能需要）
# 用国内镜像源避免网络问题，加重试
RUN sed -i 's/deb.debian.org/mirrors.ustc.edu.cn/g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    apt-get update -o Acquire::Retries=5 && \
    apt-get install -y --no-install-recommends -o Acquire::Retries=5 \
        curl tmux ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 安装 Python 依赖
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 复制后端代码
COPY backend/ .

# 复制前端构建产物（让后端托管 SPA）
COPY dist /dist

# 创建运行时数据目录
RUN mkdir -p data/skills data/workspaces data/uploads data/templates data/quests

# 默认数据目录使用容器内路径，可通过 volume 挂载覆盖
VOLUME ["/app/data"]

EXPOSE 8000

# 启动 FastAPI（生产模式，无热重载）
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
