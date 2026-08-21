# Bot Hub · MCP Client

Bot Hub 只做 **MCP Client**：业务方提供 MCP 地址，中台登记 URL、给应用勾选，然后拉 `tools/list`。业务工具代码写在外部系统里，中台不写。

## 架构

```
外部业务系统
  └─ HTTP MCP  （如 http://10.10.2.93:18090/mcp）
Bot Hub 中台
  ├─ 登记 mcpServers.url（可 disabled）
  ├─ 应用勾选启用
  └─ 展示并调用 tools/list
```

## 中台怎么配

业务方给 Cursor 同款配置即可，不必让中台去拉本地进程：

```json
{
  "mcpServers": {
    "ogsm-mcp": {
      "url": "http://10.10.2.93:18090/mcp",
      "disabled": true
    }
  }
}
```

1. 管理台 **MCP 工具**：把上面 JSON 贴进去导入，或只填 `url`。
2. `disabled: true` 表示只登记、不连接；改成 `false` 或去掉后刷新即可拉工具清单。
3. **应用管理**勾选该 Server，主能力选 `tool-invocation`。

也可编辑 `packages/server/data/mcp-servers.json`。

远程优先走 Streamable HTTP，失败再回退 SSE。可选 `headers` 传鉴权。

应用字段：`mcpServers: { "ogsm-mcp": true }`。

本地演示的项目管理也是 HTTP MCP，配置同样是 url（Hub 只连地址，不拉业务进程当 MCP）：

```json
{
  "demo": {
    "url": "http://127.0.0.1:3781/mcp"
  }
}
```

`{{PROJECT_HTTP}}` 仅测试/换端口时用。stdio 不是正式接入方式。

## 演示 Server 提供的能力（外部系统）

项目管理 MCP 自行实现工具，中台只消费清单：

| Tool | 说明 |
|------|------|
| `list_projects` | 列出项目 |
| `get_project_snapshot` | 按 ID / 名称查询 |
| `create_project` | 创建 |
| `update_project` | 更新 |
| `delete_project` | 删除 |

Skill 说明书在 `packages/project-service/skills/*/SKILL.md`，经 MCP `resources/list` 以 `skill://<id>` 暴露。

试问：打开 http://127.0.0.1:3781/ ，对左下角助手说「创建一个叫支付网关的项目」。列表会同步更新。

## Admin API

需管理员登录：

- `GET /api/mcp/servers` — 已登记连接
- `PUT /api/mcp/servers` — `{ servers }` 或 Cursor 的 `{ mcpServers }`
- `GET /api/mcp/catalog?appId=` — Server + 工具 + Skill 资源
- `GET /api/mcp/tools?appId=` — 仅工具清单
- `POST /api/skills/sync-from-mcp` — 把 MCP 上的 SKILL.md 同步进中台配置库

## 接入自有 MCP Server

1. 业务系统对外提供 MCP HTTP 地址（`tools/list` / `tools/call`）。
2. 把 `{ "mcpServers": { "xxx": { "url": "..." } } }` 配进中台。
3. 应用勾选该 Server。刷新「MCP 工具」即可看到对方提供的工具，无需改中台代码。

不要在中台为每个业务工具写匹配代码。参数按工具自己的 `inputSchema` 从用户话和宿主上下文填写。

## 安全注意

- 远程 URL 等同于信任该业务系统；生产应限制可登记的地址范围。
- 工具结果进入模型上下文，注意脱敏与审计。
