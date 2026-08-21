# 插件化 AI 机器人中台（Bot Hub）

业务系统即插即用的悬浮智能助手。

针对多业务系统各自对接 AI、重复建设、体验不统一、能力难复用的问题，构建「悬浮机器人壳 + 统一接入中台 + 可插拔插件」。业务系统通过一行脚本即可嵌入助手；中台按应用（`appId`）装配插件与 **Skill**，经 **MCP Client** 调用外部工具，并注入用户、项目、页面等业务上下文。

定位：多系统统一的 AI 机器人门面与能力装配层，而非重复建设各系统聊天界面。

> 宿主页仍为 Mock 演示数据；中台已具备鉴权、SQLite、审计、限流、MCP Client、可上传 Skill 与 Docker 部署能力。

## 核心亮点

1. **即插即用**：业务系统嵌脚本并配置 `appId` + `appSecret` 即可上线。
2. **插件化复用**：能力一次开发、多系统挂载，换场景主要换插件组合。
3. **Skill → MCP**：外部系统提供工具和 Skill，中台只登记连接、勾选绑定，并展示 `tools/list` 清单。
4. **业务上下文感知**：回答结合当前用户与页面信息，不只是通用聊天。
5. **引擎可替换**：兼容主流大模型接口，后续可对接公司模型网关。

## 快速开始

需要 **Node.js >= 22**（使用内置 `node:sqlite`）和 **Python 3.8+**（项目管理 SQLite 服务）。

```bat
cd bot-hub
copy .env.example .env
npm run admin:build
npm start
```

端口以 [PORTS.md](./PORTS.md) 为准（3780 / 3781 / 3782；开发可选 5173），勿用环境变量临时改口。

开发时前后端可分开起：

```bat
npm run dev
npm run admin:dev
```

| 入口 | 地址 |
|------|------|
| 控制台（构建后） | http://localhost:3780/admin/ |
| 控制台（Vite 开发） | http://localhost:5173/admin/ |
| 项目管理系统（Skill → MCP） | http://127.0.0.1:3781/（`ops-mcp`） |
| 文档生成 MCP（PPT） | http://127.0.0.1:3782/（应用 `ops-docs`） |
| 知识库 | http://localhost:3780/admin/knowledge |
| 宿主 · 发布助手（知识库） | http://localhost:3780/demo/release.html |
| 宿主 · 项目问答 | http://localhost:3780/demo/project.html |
| 宿主 · 文档生成 | http://localhost:3780/demo/docs.html |

管理台默认账号：`admin` / `admin`。

自检：

```bat
npm test
```

## Skill → MCP 怎么用

中台**不写业务工具代码**。项目管理等能力在外部系统的 MCP Server 里；中台只配置连接并查看它提供了哪些工具。

**试用演示（已预置外部项目管理 MCP）**

1. 打开管理台 http://localhost:5173/admin/mcp 查看 `demo` Server 的工具清单
2. 打开项目管理系统 http://127.0.0.1:3781/
3. 问「项目快照」或「创建一个叫支付网关的项目」
4. 运行链路：`tool-invocation` 匹配外部 Skill → MCP Client 调工具 → 模型整理回答；列表会同步变化

**自己接外部系统**

1. 外部系统实现 MCP，并给出 URL（与 Cursor `mcpServers.url` 相同）
2. 管理台「MCP 工具」导入 JSON 或填写 URL，刷新即可看到工具
3. 「应用管理」勾选该 Server，主能力选 `tool-invocation`。不必在中台写 Skill 或工具代码；「MCP 工具」页可查看对方提供了哪些工具。

也可对机器人说「使用 manage-projects」显式指定 Skill。

**试用文档生成（PPT）**

1. 打开 http://localhost:3780/demo/docs.html（应用 `ops-docs`，已绑定 `doc-gen` MCP）
2. 说「做一份产品汇报 PPT」或「生成演示文稿」
3. 助手调用 `generate_pptx`，回复里会给出下载链接（http://127.0.0.1:3782/files/...）

扩展 Excel / Word：在 `packages/doc-gen-service` 的 `src/generators/` 增加生成器即可，见该包 README。

详细说明：[docs/skills.md](./docs/skills.md) · MCP Client：[docs/mcp-client.md](./docs/mcp-client.md)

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

对话请求需携带应用密钥（`X-Bot-Hub-Key` 或配置中的 `appSecret`）。

演示应用与密钥：

| appId | secret | 能力 |
|-------|--------|------|
| `ops-release` | `sk-demo-ops-release` | 知识检索（发布手册） |
| `ops-project` | `sk-demo-ops-project` | 数据检索（项目数据源） |
| `ops-mcp` | `sk-demo-ops-mcp` | 工具调用（Skill → MCP） |

## 部署

```bat
docker compose up -d --build
```

数据卷挂载 SQLite（`BOT_HUB_DB_PATH=/data/bot-hub.db`）。生产建议：

- 修改 `BOT_HUB_ADMIN_USER` / `BOT_HUB_ADMIN_PASS`
- 设置 `BOT_HUB_ALLOW_MOCK=false` 并配置 `BOT_HUB_API_KEY`
- 将 `BOT_HUB_CORS_ORIGINS` 收紧为业务域名

## 目录

```
apps/admin/                    Vue3 + Vite 管理台
apps/web-demo/                 Mock 宿主页（发布 / 项目问答）
packages/embed/                悬浮机器人 SDK（原生 JS）
packages/server/src/           Hub 网关（鉴权 / 限流 / 审计）
packages/server/src/mcp/       MCP Client 连接池
packages/server/src/skills/    Skill 解析与仓储
packages/server/src/kb/        知识库上传、切分、BM25 / 向量检索
packages/server/data/          SQLite + apps / skills 数据
packages/project-service/        外部演示：项目管理页 + MCP Server + Skills
packages/plugins/              通用能力（knowledge-retrieval / data-retrieval / tool-invocation）
packages/knowledge/            内置知识库种子 Markdown
packages/doc-gen-service/      文档生成 MCP（PPT 等）
scripts/test.mjs               冒烟测试
Dockerfile / docker-compose.yml
.env.example
```

管理台模块：概览 / 应用 / 知识库 / 数据源 / Skills / **MCP 工具** / 插件 / 审计 / 系统。

## 环境变量

见 [`.env.example`](.env.example)。常用项：

| 变量 | 说明 |
|------|------|
| `BOT_HUB_ADMIN_*` | 管理台账号 |
| `BOT_HUB_API_KEY` | 模型 Key |
| `BOT_HUB_ALLOW_MOCK` | 无 Key 时是否允许 Mock（生产建议 `false`） |
| `BOT_HUB_CORS_ORIGINS` | CORS 白名单 |
| `BOT_HUB_RATE_LIMIT` | 每 appId 每分钟请求上限 |
| `BOT_HUB_DATA_MODE` | `mock` 或 `http` 业务只读 API |
| `BOT_HUB_PROJECT_API_BASE` | 项目 API 根路径（http 模式） |
| `BOT_HUB_OUTBOUND_ALLOW` | 出站主机白名单 |
| `BOT_HUB_MCP_DEMO` | 设为 `1` 时，无应用绑定也启用全局 demo MCP |
| `BOT_HUB_EMBED_MODEL` | 嵌入模型名；配置后知识库走 BM25+向量混合检索 |
| `BOT_HUB_EMBED_API_BASE` | 嵌入服务根路径（OpenAI 兼容 `/embeddings`） |

## 相关文档

- [知识库（RAG：上传 + BM25 / 向量）](docs/kb.md)
- [可配置数据源](docs/datasources.md)
- [Skills（经 Skill 调 MCP）](docs/skills.md)
- [MCP Client 接入](docs/mcp-client.md)
- [首个落地宿主](docs/first-host.md)
- [报名材料](../docs/报名材料.md)
- [可行性与架构](../docs/architecture.md)
- [平台演进规划](../docs/platform-roadmap.md)
- [演示脚本与价值口径](docs/demo-script.md)
