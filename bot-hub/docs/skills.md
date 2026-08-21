# Bot Hub · Skills

Skill 是外部系统提供的说明书（`SKILL.md`）：何时用、允许调哪些 MCP 工具。中台**不实现业务工具、不写 Skill 代码**，只登记 MCP、给应用勾选启用，并在「MCP 工具」里查看对方暴露了什么。

## 职责划分

| 谁 | 做什么 |
|----|--------|
| 外部业务系统 | 实现 MCP Server：`tools/list` / `tools/call`；可选 `skill://` 资源发布 SKILL.md |
| Bot Hub 中台 | 登记连接、应用勾选 Server、展示工具/Skill 清单、运行时按清单调用 |

运行时 **优先直接读 MCP 上的 Skill**。中台 Skills 页只是可选缓存（断连时用），不是能力来源。

有真实模型时，`tool-invocation` 走 **Agent 多步规划**（模型按 tools/list 选型、可跨 MCP 接力）；`triggers` 仅作 Mock / 无 Key 时的兜底，不是主路由。

## 链路

```
外部 MCP Server
  → tools/list（工具名 + inputSchema）
  → resources/list  skill://…（可选 SKILL.md）
Bot Hub
  → 管理台「MCP 工具」查看清单
  → 应用勾选启用该 Server（skillIds 白名单可选，空 = 全部）
  → tool-invocation：匹配外部 Skill → 白名单调 MCP
     若对方没发 Skill，则按工具清单匹配
```

接入新业务：**对方提供 MCP，中台只配连接，不用改中台代码。**

## SKILL.md 格式

由**业务系统**编写并随 MCP 发布：

```yaml
---
name: manage-projects
description: 项目管理增删改查
triggers: ["项目", "创建项目", "列出项目", "项目快照", "删除项目"]
mcp:
  - server: demo
    tool: list_projects
  - server: demo
    tool: get_project_snapshot
  - server: demo
    tool: create_project
  - server: demo
    tool: update_project
  - server: demo
    tool: delete_project
---

# 正文：何时用哪个工具
```

- `name`：唯一 ID
- `triggers`：用户话中命中则选用该 Skill
- `mcp[]`：该业务允许调用的工具（同一 MCP 上多个 tool 写在一份 Skill 里，不要一对一拆）
- 正文：注入模型提示，说明如何选工具、如何填参

也可说「使用 manage-projects」显式指定。同一 Skill 绑定多个工具时，运行时按工具名/描述匹配该调哪一个。

## 管理台

1. **MCP 工具**（主入口）：登记外部 Server，查看 `tools/list` 和 `skill://`。
2. **应用管理**：勾选 MCP Server；Skill 白名单可不勾（默认用对方全部 Skill）。
3. **Skills 缓存**（可选）：从 MCP 同步或导入对方给的 `.md`，运行时不依赖这一步。

演示 Skill 源文件在外部系统目录 [`packages/project-service/skills/`](../packages/project-service/skills/)。

宿主：http://127.0.0.1:3781/（项目管理系统，嵌入 `ops-mcp`）

## API（需管理员）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/mcp/catalog` | 外部工具 + Skill 清单（运行时同源） |
| GET | `/api/skills` | 中台缓存列表（`?body=1` 含正文） |
| POST | `/api/skills/sync-from-mcp` | 把 MCP 上的 SKILL.md 写入缓存 |
| GET | `/api/skills/:id` | 缓存详情 |
| GET | `/api/skills/:id/raw` | 原始 SKILL.md |
| POST | `/api/skills` | `{ markdown }` 导入对方文件 |
| PUT | `/api/skills/:id` | `{ markdown }` 更新缓存 |
| DELETE | `/api/skills/:id` | 删除缓存 |

## 工具调用

`tool-invocation` 是调用外部 MCP 的能力模块：

| 条件 | 行为 |
|------|------|
| 对方提供 Skill | 按说明书匹配后调用允许的工具 |
| 对方只有 `tools/list` | 按工具名/描述匹配后调用 |

业务实现仍在外部 MCP Server，中台不写工具代码。旧 ID `skill-runtime` / `mcp-bridge` / `tool-runtime` 会自动映射到本模块。
