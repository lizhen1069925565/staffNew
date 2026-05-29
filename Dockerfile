# ============================================================
# V-Staff Studio 多阶段 Dockerfile
# ============================================================
# 构建： docker build -t v-staff-studio .
# 运行： docker run -d -p 8000:8000 -v ./data:/app/data --name v-staff v-staff-studio
# ============================================================

# ─── 第一阶段：构建前端 ───
FROM node:20-alpine AS frontend-builder

WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY . .
RUN npm run build

# ─── 第二阶段：Python 后端 + 前端静态文件 ───
FROM python:3.13-slim AS backend

WORKDIR /app

# 安装系统依赖（qrcode 需要 libjpeg）
RUN apt-get update -y && \
    apt-get install -y --no-install-recommends \
        libjpeg62-turbo \
        zlib1g \
    && rm -rf /var/lib/apt/lists/*

# 安装 Python 依赖
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 复制后端源码
COPY backend/ ./backend/

# 复制前端构建产物到 backend/dist/
COPY --from=frontend-builder /build/dist ./backend/dist/

# 数据目录（运行时通过 volume 挂载持久化）
RUN mkdir -p /app/data /app/data/uploads /app/data/templates /app/data/workspaces /app/data/skills

WORKDIR /app/backend

# 环境变量默认值（可在 docker run / docker-compose 中覆盖）
ENV PORT=8000
ENV DATA_DIR=/app/data
ENV WORKSPACES_ROOT=/app/data/workspaces
ENV HERMES_BASE=http://192.168.22.222:8642
ENV HERMES_API_KEY=22f6ff6bef279f2d715cfe94aa58fa6aa61f35e89a387cbb5e459c3d28aa9b41

EXPOSE 8000

# 启动后端（uvicorn）
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
