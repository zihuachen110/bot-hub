---
name: manage-projects
description: 项目管理（同一 MCP 上的增删改查：创建、列表、快照、更新、删除）
triggers: ["项目", "创建项目", "新建项目", "列出项目", "项目列表", "有哪些项目", "全部项目", "项目快照", "项目进度", "项目信息", "查询", "查一下", "快照", "风险", "任务分布", "查看项目", "更新项目", "修改项目", "改进度", "改成", "进度", "删除项目", "删掉项目"]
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

# 项目管理

同一套项目数据，按用户意图调用对应 MCP 工具。不要编造工具未返回的数据。

## 选工具

- **列出**（有哪些项目、项目列表）→ `list_projects`，无参数。
- **查询单个**（快照、进度、风险、某某项目信息）→ `get_project_snapshot`。
  - 有 ID 用 `projectId`；按名称用 `projectName`；都没有时用上下文或刚创建的项目。
- **创建**（新建/创建一个叫某某的项目）→ `create_project`，必填 `name`。
- **更新**（改进度、改负责人、改名）→ `update_project`，用名称或 ID 定位，再传要改的字段。
- **删除** → `delete_project`。未指明时用刚操作的项目，不要默认删固定 ID。

## 回答

只根据工具结果确认；创建/更新/删除后说明已写入同一份项目库。
