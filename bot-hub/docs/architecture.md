# Bot Hub 架构（实现对照）

详见仓库根目录 [docs/architecture.md](../../docs/architecture.md)。

本目录实现映射：

| 架构层 | 代码位置 |
|--------|----------|
| Embed | `packages/embed/embed.js` |
| Hub 网关 | `packages/server/src/index.js` |
| 鉴权 / CORS | `packages/server/src/auth.js` |
| 限流 | `packages/server/src/ratelimit.js` |
| 会话 / 审计 / 应用 | `packages/server/src/store.js`（SQLite） |
| 对话路由 | `packages/server/src/chat.js` |
| 模型引擎 | `packages/server/src/model.js` |
| 能力模块 | `packages/plugins/*.js`（knowledge-retrieval / data-retrieval / tool-invocation） |
| 管理台 | `apps/admin`（Vue 3 + Vite） |
| 数据源 | `packages/plugins/datasource.js`（mock / http） |
| 出站白名单 | `packages/plugins/outbound.js` |
| Mock 业务 API | `packages/server/src/mock-biz.js` |
| 流式对话 | `packages/server/src/stream.js` + Embed SSE |
| 用量统计 | `GET /api/stats` |
| 宿主 Demo | `apps/web-demo/*.html` |
