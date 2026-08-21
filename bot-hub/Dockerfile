FROM node:22-bookworm-slim

WORKDIR /app

COPY apps/admin/package.json apps/admin/package-lock.json* ./apps/admin/
RUN cd apps/admin && npm install

COPY . .
RUN cd apps/admin && npm run build

# 端口注册见 PORTS.md（与 .env.example 一致）
ENV PORT=3780
ENV BOT_HUB_HTTP=http://127.0.0.1:3780
ENV BOT_HUB_PROJECT_HOST=127.0.0.1
ENV BOT_HUB_PROJECT_PORT=3781
ENV BOT_HUB_PROJECT_HTTP=http://127.0.0.1:3781
ENV BOT_HUB_DOC_GEN_HOST=127.0.0.1
ENV BOT_HUB_DOC_GEN_PORT=3782
ENV BOT_HUB_DOC_GEN_HTTP=http://127.0.0.1:3782
ENV BOT_HUB_ADMIN_PORT=5173
ENV BOT_HUB_ALLOW_MOCK=true
ENV BOT_HUB_DB_PATH=/data/bot-hub.db
ENV BOT_HUB_CORS_ORIGINS=*

EXPOSE 3780
VOLUME ["/data"]

CMD ["node", "scripts/start-all.mjs"]
