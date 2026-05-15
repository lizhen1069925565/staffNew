# ─── V-Staff Studio 前端构建 + nginx 部署 ───
# 阶段 1：构建前端
FROM docker.io/library/node:20-alpine AS build

WORKDIR /app

# 安装依赖（利用 Docker 缓存层）
COPY package.json package-lock.json ./
RUN npm ci

# 复制源码并构建
COPY . .
RUN npm run build

# ─── 阶段 2：nginx 服务 ───
FROM docker.io/library/nginx:alpine

# 复制构建产物到 nginx 静态目录
COPY --from=build /app/dist /usr/share/nginx/html

# 复制 nginx 配置
COPY nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
