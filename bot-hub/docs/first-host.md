# 首个落地宿主（已锁定）

> 状态：一期宿主页与业务数据契约已锁定。当前用 Demo 宿主 + Mock/可切换 HTTP 数据源跑通闭环；真实 OPS 只读 API 就绪后，改环境变量即可切换，无需改 Embed。

## 锁定结论

| 项 | 选择 |
|----|------|
| 首个业务域 | 发布管理 / 项目管理 |
| 首个页面 | 发布看板 / 项目详情（Demo：`/demo/release.html`、`/demo/project.html`） |
| 首个应用 | `ops-release`（发布助手）、`ops-project`（项目助手） |
| 首个能力 | `knowledge-retrieval`、`data-retrieval` |
| 数据策略 | 知识库走中台 KB；项目数据默认 Mock，`BOT_HUB_DATA_MODE=http` 时走业务只读 API |

## 宿主上下文约定（Host Context）

业务页通过 `BotHubConfig.context` 注入：

```js
context: {
  page: 'release-board' | 'project-list' | 'project-detail' | string,
  projectId?: string,
  module?: string,
  dept?: string
}
```

用户身份：

```js
user: { id: string, name?: string, roles?: string[] }
```

## 业务只读 API 契约（联调目标）

插件在 `http` 模式下请求：

| 用途 | Method | Path | 说明 |
|------|--------|------|------|
| 项目详情 | GET | `{BOT_HUB_PROJECT_API_BASE}/projects/{id}` | 返回进度/风险/任务 |
| 项目列表 | GET | `{BOT_HUB_PROJECT_API_BASE}/projects` | 可选 |

项目详情响应示例：

```json
{
  "id": "88",
  "name": "项目88",
  "progress": "5%",
  "risk": 13,
  "tasks": { "todo": 1, "doing": 0, "done": 0, "overdue": 0 },
  "owner": "演示负责人"
}
```

本地已提供契约兼容的 Mock 业务接口：

- `GET /api/mock-biz/projects`
- `GET /api/mock-biz/projects/:id`

设置示例：

```bat
set BOT_HUB_DATA_MODE=http
set BOT_HUB_PROJECT_API_BASE=http://127.0.0.1:3780/api/mock-biz
```

真实业务就绪后，将 BASE 改为公司只读网关地址，并配置出站权限白名单。

## 联调人 / 环境（待填）

| 角色 | 负责人 | 备注 |
|------|--------|------|
| 业务宿主 | （待指定） | 发布/项目页面嵌入 |
| 只读 API | （待指定） | 项目接口 |
| 模型网关 | （待指定） | OpenAI 兼容 |
| Bot Hub | 陈龙 | 中台与插件 |

## 验收对照

- [x] 首个宿主页面与 appId 已锁定  
- [x] 上下文与业务 API 契约已文档化  
- [x] Mock 业务 API 可本地联调  
- [x] 中台知识库可管理，发布助手（knowledge-retrieval）按应用检索  
- [ ] 真实业务只读接口联通（依赖对接人）  
