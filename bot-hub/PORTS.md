# Bot Hub 端口注册表

**唯一权威来源**：本文件 + `bot-hub/.env`（与 `.env.example` 同步）。  
启动前必须按下列端口监听；禁止临时改口或占用他人端口。

## 多进程架构（v0.3+）

`npm start` 会拉起 **5 个独立进程**，避免单 Node 卡死拖垮管理台登录：

| 服务 | 环境变量 | 端口 | 绑定 | 职责 |
|------|----------|------|------|------|
| **Gateway**（对外入口） | `PORT` | **3780** | `0.0.0.0` | 静态资源 + `/api` 反向代理 |
| **Admin API** | `BOT_HUB_ADMIN_API_PORT` | **3783** | `127.0.0.1` | 登录、应用/KB/MCP/Skills 管理 |
| **Runtime API** | `BOT_HUB_RUNTIME_API_PORT` | **3784** | `127.0.0.1` | 对话、Embed 宿主、公开 app 配置 |
| 项目管理（Python） | `BOT_HUB_PROJECT_PORT` | **3781** | `127.0.0.1` | MCP 演示 / 项目 CRUD |
| 文档生成 MCP | `BOT_HUB_DOC_GEN_PORT` | **3782** | `127.0.0.1` | PPT 生成 MCP |

| 管理台 Vite（可选开发） | `BOT_HUB_ADMIN_PORT` | **5173** | `127.0.0.1` | `npm run admin:dev` |

## URL

| 入口 | 地址 |
|------|------|
| Hub / 管理台（构建后） | http://localhost:3780/admin/ |
| 项目管理系统 | http://127.0.0.1:3781/ |
| 文档生成 MCP | http://127.0.0.1:3782/mcp |
| 管理台热更新（开发） | http://127.0.0.1:5173/admin/ |

## 规则

1. 五端口互斥：`3780 ≠ 3783 ≠ 3784 ≠ 3781 ≠ 3782`。
2. 浏览器 / Embed **只访问 3780**；3783/3784 仅本机，由 Gateway 代理。
3. MCP 注册使用模板 `{{PROJECT_HTTP}}` / `{{DOC_GEN_HTTP}}`，勿在 `mcp-servers.json` 写死端口。
4. 生产跑 `npm start`；5173 仅本地改管理台 UI 时使用。
5. 外部 MCP（如 ogsm `10.10.2.93:18090`）不由本仓库启动。

## 停启

```bat
cd bot-hub
npm start
```

单独调试某一进程：

```bat
npm run start:admin
npm run start:runtime
npm run start:gateway
```

## Gateway 路由

| 路径 | 转发到 |
|------|--------|
| `/api/admin/*`、`/api/apps`（管理）、/api/kb/*`、… | Admin API :3783 |
| `/api/chat*`、`/api/health`、`/api/apps/:id`、`/api/mock-biz/*` | Runtime API :3784 |
| `/admin/*`、`/embed*`、`/demo/*` | Gateway 本地静态 |
