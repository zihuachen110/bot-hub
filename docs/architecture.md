# 插件化 AI 机器人中台：可行性与架构

> Bot Hub = 可嵌入的机器人壳 + 统一接入中台 + 可插拔能力插件  
> 形态对齐：业务系统左下角悬浮机器人

## 1. 可行性结论

| 维度 | 结论 |
|------|------|
| 技术可行性 | 高。嵌入脚本 + 对话 API + 插件路由是成熟模式 |
| 竞赛可演示性 | 高。同一机器人挂到两个 Demo 页，换 `appId` 换能力 |
| 2～4 周可交付 | 可行，前提是不做 Dify 全量 |
| 无企内数据权限 | 兼容。Demo 用 Mock；真接 OPS 可后期加 |
| 主要风险 | 范围膨胀；被质疑「重复造轮子」 |

**总评：可行。** 竞赛赢点放在「多系统即插即用 + 插件协议 + 业务上下文注入」。

## 2. 开源对标

| 项目 | 借鉴 |
|------|------|
| [Dify](https://github.com/langgenius/dify) | Chat Bubble 嵌入、`appId/token` 配置、插件解耦、MCP 演进 |
| [FastGPT](https://github.com/labring/FastGPT) | 应用级 API Key、iframe/分享窗、运营日志 |
| [MaxKB](https://github.com/1Panel-dev/MaxKB) | 零代码嵌入第三方业务系统 |
| [Botpress](https://github.com/botpress/botpress) | 会话状态、多 bot 隔离 |
| Dify Plugin / MCP / AIProxy | 插件运行时、工具协议、多模型网关 |

**战略（混合路线）：** 自研 Embed + Hub + 插件协议；引擎走 OpenAI 兼容并可替换为 Dify/FastGPT。

## 3. 四层架构

```
业务宿主页 ──► Embed SDK（悬浮机器人）
                    │
                    ▼
              Hub 接入网关（鉴权 / 会话 / 路由 / 审计）
                    │
                    ▼
              Plugin 插件层（按 appId 装配）
                    │
                    ▼
              Engine（OpenAI 兼容；预留 Dify Adapter）
```

### Embed

一行脚本接入：`endpoint` + `appId` + 可选 `user` / `context`。

### Hub

应用注册、密钥、启用插件、会话、流式输出、限流与审计；注入宿主上下文。

### Plugin

```
PluginManifest: id, name, version, capabilities
PluginContext:  appId, user, sessionId, hostContext, messages
PluginResult:   reply | stream, citations?, actions?
```

- v1：进程内 JS 插件  
- v2：HTTP/Webhook 外部插件  
- v3：MCP Server  

### Engine

v1：OpenAI 兼容 Chat Completions；无 Key 时 Mock 保演示。

## 4. MVP 边界

**做：** 悬浮机器人、Hub 对话 API、2 插件、双宿主 Demo、极简应用配置。  
**不做：** 可视化工作流、完整 RAG 平台、插件市场、真实 OPS SSO。

## 5. 演进

M1 Embed+Hub+2 插件 → M2 上下文/权限/审计 → M3 RAG/工具 → M4 外部插件+MCP → M5 可选对接 Dify。

平台化细节（可观测、安全、多租户、模型网关、插件生态、体验）见 [平台演进规划](platform-roadmap.md)。

## 6. 评委话术

> Dify 等是引擎候选；我们做的是多系统统一机器人门面 + 插件装配 + 业务上下文，引擎可替换。
