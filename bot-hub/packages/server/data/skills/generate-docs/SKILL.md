---
name: generate-docs
description: 通用文档生成（当前支持 PPT；Excel/Word 规划中）
triggers: ["生成PPT", "做PPT", "做演示", "生成演示", "幻灯片", "powerpoint", "pptx", "导出PPT", "做汇报PPT", "生成文档"]
mcp:
  - server: doc-gen
    tool: generate_pptx
  - server: doc-gen
    tool: list_doc_capabilities
  - server: doc-gen
    tool: list_generated_docs
---

# 文档生成

根据用户需求生成可下载的办公文档。当前已实现 **PowerPoint（.pptx）**；Excel / Word 后续扩展。

## 选工具

- **生成 PPT**（做演示、做汇报、生成幻灯片）→ `generate_pptx`
- **看能力清单** → `list_doc_capabilities`
- **查已生成文件** → `list_generated_docs`

不要调用尚未就绪的 `generate_xlsx` / `generate_docx`。

## 调用 generate_pptx

先向用户确认：主题、页数（默认 5–8）、受众。然后构造参数：

- `title`（必填）
- `subtitle` / `author` / `theme`（`blue` | `light` | `green`）
- `slides`：数组，每页包含：
  - `layout`：`title` | `section` | `bullets` | `two_column` | `closing`
  - `title`、可选 `subtitle`
  - `bullets`（要点页）
  - `left` / `right`（双栏页）

封面用 `title`，结尾用 `closing`。页数不超过 30。

## 回答

工具成功后，**必须把下载链接原样发给用户**（结果里的 `下载：http://...`）。不要编造文件路径。
