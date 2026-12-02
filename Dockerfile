# ============================================================
# xmail 单镜像构建：多阶段构建，生产环境由 Node 托管前端静态文件
# ============================================================

# ---------- 构建阶段：安装依赖并编译前端 ----------
FROM node:22-bookworm AS build
WORKDIR /app

# 先复制依赖清单，利用 Docker 层缓存
COPY package.json package-lock.json* ./
RUN npm ci

# 复制源码并构建
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

# 移除开发依赖，只保留运行期依赖（含已编译的 better-sqlite3）
RUN npm prune --omit=dev

# ---------- 运行阶段 ----------
FROM node:22-bookworm-slim
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8787 \
    DATA_DIR=/data

# 运行期依赖与后端源码
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY server ./server

# 前端构建产物
COPY --from=build /app/dist ./dist

# 数据目录：数据库、附件、加密密钥、本地安全备份
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 8787

CMD ["node", "server/index.js"]
