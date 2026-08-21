# Bot Hub · 插件化 AI 机器人中台

2026 AI 应用大赛主选题：**业务系统即插即用的悬浮智能助手**。

多业务系统往往各自对接 AI，重复建设聊天界面、能力无法复用、体验也不统一。Bot Hub 提供「悬浮机器人壳 + 统一接入中台 + 可插拔插件」：业务系统嵌一行脚本即可上线；中台按 `appId` 装配插件与 **Skill**，经 **MCP Client** 调用外部工具，并注入用户、页面等业务上下文。

## 核心能力

| 能力 | 说明 |
|------|------|
| 即插即用 | 宿主页面配置 `appId` + `appSecret`，加载 `/embed.js` 即可 |
| 插件化复用 | 知识检索、数据源查询、工具调用三类能力，多应用共享 |
| Skill → MCP | 外部系统提供工具与 Skill，中台登记连接并白名单调用 |
| 业务上下文 | 回答结合当前用户、页面、模块信息，而非裸聊天 |
| 引擎可替换 | OpenAI 兼容接口，可对接公司模型网关 |

## 仓库结构

```
bisai/
├── bot-hub/                 主项目（Hub 网关、Embed SDK、管理台、插件、演示服务）
│   ├── apps/
│   │   ├── admin/           Vue 3 管理台
│   │   └── web-demo/        宿主演示页（发布 / 项目 / 文档）
│   ├── packages/
│   │   ├── server/          接入网关（鉴权、会话、限流、审计、RAG、MCP）
│   │   ├── embed/           悬浮机器人 SDK
│   │   ├── plugins/         能力模块（knowledge / data / tool-invocation）
│   │   ├── project-service/ 外部演示：项目管理 UI + MCP Server
│   │   ├── doc-gen-service/ 外部演示：文档生成 MCP（PPT）
│   │   └── knowledge/       内置知识库种子
│   ├── docs/                功能与接入文档
│   ├── scripts/test.mjs     冒烟测试
│   └── PORTS.md             端口注册表
├── docs/                    竞赛材料（架构、演进规划、报名）
└── .github/workflows/       CI（bot-hub 测试与构建）
```

## 快速开始

需要 **Node.js ≥ 22**（Hub 使用内置 `node:sqlite`）和 **Python 3.8+**（项目管理演示服务）。

```bat
cd bot-hub
copy .env.example .env
npm run admin:build
npm start
```

| 入口 | 地址 | 说明 |
|------|------|------|
| 管理台 | http://localhost:3780/admin/ | 默认账号 `admin` / `admin` |
| 发布助手（知识库） | http://localhost:3780/demo/release.html | 应用 `ops-release` |
| 项目问答 | http://localhost:3780/demo/project.html | 应用 `ops-project` |
| 文档生成（PPT） | http://localhost:3780/demo/docs.html | 应用 `ops-docs` |
| 项目管理系统 | http://127.0.0.1:3781/ | Skill → MCP 演示后端 |
| 文档生成 MCP | http://127.0.0.1:3782/mcp | PPT 生成服务 |

开发时可前后端分离启动：

```bat
cd bot-hub
npm run dev          REM Hub 网关（3780）
npm run admin:dev    REM 管理台热更新（5173）
```

自检：

```bat
cd bot-hub
npm test
```

## 架构概览

```
业务宿主页 ──► Embed SDK（悬浮机器人）
                    │
                    ▼
              Hub 接入网关（鉴权 / 会话 / 路由 / 审计）
                    │
        ┌───────────┼───────────┐
        ▼           ▼           ▼
  knowledge-   data-      tool-
  retrieval    retrieval  invocation
        │           │           │
        ▼           ▼           ▼
     知识库 RAG   数据源 API   Skill → MCP Client
                                    │
                          ┌─────────┴─────────┐
                          ▼                   ▼
                   project-service      doc-gen-service
                     (:3781)              (:3782)
```

Hub 启动时自动拉起 `3781`（项目管理）与 `3782`（文档生成）两个演示 MCP 服务。端口以 [bot-hub/PORTS.md](bot-hub/PORTS.md) 为准。

## 业务系统接入

```html
<script>
  window.BotHubConfig = {
    endpoint: 'http://localhost:3780',
    appId: 'ops-release',
    appSecret: 'sk-demo-ops-release',
    user: { id: 'u1', name: '演示用户' },
    context: { page: 'release-board', module: 'payment-gateway' }
  };
</script>
<script src="http://localhost:3780/embed.js" defer></script>
```

演示应用与密钥见 [bot-hub/README.md](bot-hub/README.md#业务系统接入)。

## 部署

```bat
cd bot-hub
docker compose up -d --build
```

生产环境建议修改管理台账号、关闭 Mock（`BOT_HUB_ALLOW_MOCK=false`）、配置真实模型 Key，并收紧 CORS 白名单。详见 [bot-hub/README.md](bot-hub/README.md#部署)。

## 文档索引

### 使用与开发（bot-hub）

- [完整 README](bot-hub/README.md)
- [端口注册表](bot-hub/PORTS.md)
- [知识库 RAG](bot-hub/docs/kb.md)
- [可配置数据源](bot-hub/docs/datasources.md)
- [Skills 与 MCP 调用](bot-hub/docs/skills.md)
- [MCP Client 接入](bot-hub/docs/mcp-client.md)
- [首个落地宿主](bot-hub/docs/first-host.md)
- [演示脚本与价值口径](bot-hub/docs/demo-script.md)

### 竞赛材料（docs）

- [可行性与架构](docs/architecture.md)
- [平台演进规划](docs/platform-roadmap.md)
- [报名材料](docs/报名材料.md)

## CI

推送或 PR 涉及 `bot-hub/**` 时，GitHub Actions 会运行 `npm test` 与管理台构建。工作流见 [.github/workflows/bot-hub-ci.yml](.github/workflows/bot-hub-ci.yml)。

## 许可

竞赛演示项目，按需使用与修改。
