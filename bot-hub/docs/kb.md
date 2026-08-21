# 中台知识库（RAG）

Bot Hub 内置可管理的知识库：**上传文档 → 抽文本 → 切分片段 → 按应用检索 → 插件注入模型上下文**。

检索默认是 **BM25 + 中文 bigram**（不依赖嵌入服务即可工作）。配置 OpenAI 兼容的 `/embeddings` 后，会把向量写入 SQLite，查询时与 BM25 **混合排序**。

演示场景：**发布助手**。

## 怎么用

1. 打开管理台 → **知识库**，查看内置 `release-handbook`，或新建知识库
2. **上传** PDF / Word / Markdown / txt（服务端解析并切分；扫描件 PDF 没有文字层则无法抽取）
3. **应用管理** → 绑定能力 `knowledge-retrieval` + 对应知识库
4. 打开宿主：http://localhost:3780/demo/release.html
5. 问：「发布窗口是什么时候」「能不能周末发布」「灰度怎么做」

引用格式：`kb://{kbId}/{docId}#{chunkIndex}:{title}`

## 数据流

```
用户问题
  → knowledge-retrieval
  → retrieve(应用绑定的 kbIds)
       BM25（始终） + 向量余弦（配置了嵌入模型时）
  → Top-K 片段写入 system prompt
  → 模型生成回答 + citations
```

## 上传与解析

| 格式 | 说明 |
|------|------|
| `.txt` `.md` `.csv` `.json` `.html` | 按 UTF-8 文本读取 |
| `.pdf` | 抽取文字层（需 `pdf-parse`） |
| `.docx` | 抽取正文（需 `mammoth`） |

- 接口：`POST /api/kb/documents/upload`（`multipart/form-data`，字段 `kbId` + `file`）
- 单文件上限 12MB；原文保存在 `packages/server/data/kb-uploads/`
- 扫描件 / 图片 PDF 没有文字层，当前不做 OCR

## 向量检索（可选）

当前聊天网关（例如 DeepSeek）通常 **没有** `/embeddings`。要启用混合 RAG，需单独配置嵌入服务：

```
BOT_HUB_EMBED_API_KEY=
BOT_HUB_EMBED_API_BASE=https://api.openai.com/v1
BOT_HUB_EMBED_MODEL=text-embedding-3-small
```

未配置时仍可上传并问答，检索模式为 `bm25`。配置后新保存/上传的文档会写入向量，检索模式为 `hybrid`。系统页会显示当前模式。

## API（需管理台登录）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/kb` | 知识库列表 |
| POST | `/api/kb` | 创建知识库 |
| GET/PUT/DELETE | `/api/kb/:id` | 详情 / 更新 / 删除 |
| POST | `/api/kb/documents` | 新建/覆盖文档（自动切分，可选向量化） |
| POST | `/api/kb/documents/upload` | 上传文件（解析 + 切分 + 可选向量化） |
| GET/PUT/DELETE | `/api/kb/documents/:id` | 文档读写删 |
| POST | `/api/kb/retrieve` | 试检索 `{ kbIds, query, topK }` |

## 内置种子

- `packages/knowledge/release-handbook.md` → 知识库 `release-handbook`
- 应用 `ops-release` 默认 `kbIds: ["release-handbook"]`，能力 `knowledge-retrieval`
