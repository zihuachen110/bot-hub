# Doc Gen Service

Bot Hub 外部 MCP：通用文档生成。当前支持 **PPTX**，结构已预留 Excel / Word。

## 启动

```bat
cd packages/doc-gen-service
npm install
npm start
```

默认：

| 地址 | 说明 |
|------|------|
| http://127.0.0.1:3782/mcp | MCP JSON-RPC |
| http://127.0.0.1:3782/files/{name} | 文件下载 |
| http://127.0.0.1:3782/health | 健康检查 |

Bot Hub `npm start` 时会自动拉起本服务。

## 工具

| 工具 | 状态 | 说明 |
|------|------|------|
| `generate_pptx` | 已就绪 | 结构化大纲 → `.pptx` |
| `list_doc_capabilities` | 已就绪 | 能力清单 |
| `list_generated_docs` | 已就绪 | 最近生成文件 |
| `generate_xlsx` | 规划中 | 表格 |
| `generate_docx` | 规划中 | Word |

## 扩展新格式

1. 在 `src/generators/` 新增 `xlsx.js` / `docx.js`
2. 在 `src/generators/index.js` 注册并设 `ready: true`
3. 更新 `skills/generate-docs/SKILL.md` 的 triggers / mcp 列表

生成器统一返回：

```js
{ id, type, title, filename, path, url, ... }
```
