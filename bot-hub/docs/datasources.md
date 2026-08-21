# 可配置数据源

业务 HTTP 接口在管理台配置，应用绑定后由插件按 `kind` 调用。目标：**加接口改配置，不改 Hub 内核。**

## 怎么用

1. 打开 http://localhost:3780/admin/datasources
2. 新建或编辑：填 URL 模板、方法、`kind`
3. 「应用管理」→ `ops-project` → 勾选数据源
4. 打开 http://localhost:3780/demo/project.html 提问

演示已预置：

| ID | kind | URL |
|----|------|-----|
| `project-detail` | `project_detail` | `http://127.0.0.1:3780/api/mock-biz/projects/{projectId}` |
| `project-list` | `project_list` | `http://127.0.0.1:3780/api/mock-biz/projects` |

指向本机 Mock 业务 API，可改成真实项目系统地址。

## URL 占位符

| 写法 | 来源 |
|------|------|
| `{projectId}` | `context.projectId` |
| `{page}` | `context.page` |
| `{user.id}` / `{id}` | 用户字段 |
| `{context.xxx}` / `{user.xxx}` | 显式前缀 |

## 能力如何选用

`data-retrieval`（旧 ID `project-qa` 会自动映射）：

1. 若应用绑定了 `dataSourceIds` → 按 `project_detail` / `project_list` 调用配置的 URL  
2. 否则回落：本地 `projects.json` 或 `BOT_HUB_DATA_MODE=http` + 环境变量 BASE  

## API（需管理台登录）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET/POST | `/api/datasources` | 列表 / 创建 |
| GET/PUT/DELETE | `/api/datasources/:id` | 读写删 |
| POST | `/api/datasources/test` | 试调用 `{ id }` 或临时 `{ urlTemplate, context }` |

出站仍受 `BOT_HUB_OUTBOUND_ALLOW` 约束（默认含 localhost）。
