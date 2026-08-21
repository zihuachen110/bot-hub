/**
 * 工具调用（中台 Agent Runtime）：
 * - 有真实模型时：装配已启用 MCP 的 tools → 模型规划多步 → 调外部 MCP → 结果回灌
 * - 应用同时绑定知识库时：先做 kb/tools 路由；制度类直接让出给知识库，不进 MCP Agent
 * - 无 Key / Mock：回落关键词 Skill / 工具匹配（演示保底）
 * 中台不实现业务工具；应用只需启用 MCP Server（skillIds 为可选白名单）。
 */
import {
  callMcpTool,
  guessToolArgs,
  listToolsForApp,
  matchTool,
  resolveServerConfigs,
} from '../server/src/mcp/pool.js';
import { loadSkillsForApp } from '../server/src/skills/resolve.js';
import { hasRealModel } from '../server/src/model.js';
import { log } from '../server/src/log.js';
import { retrieveForApp } from '../server/src/kb/repo.js';

export const manifest = {
  id: 'tool-invocation',
  name: '工具调用',
  version: '0.5.0',
  capabilities: ['chat', 'skill', 'mcp', 'tool', 'agent'],
};

const DEFAULT_MAX_ROUNDS = 5;
const KB_SERVER_ID = 'knowledge';
const KB_TOOL_NAME = 'search_knowledge';

function appHasKnowledge(app) {
  return Array.isArray(app?.kbIds) && app.kbIds.some((id) => String(id || '').trim());
}

/** 应用绑了知识库时，给 Agent 一个与 MCP 平级的检索工具，由其自行选型 */
function knowledgeToolDef() {
  return {
    serverId: KB_SERVER_ID,
    name: KB_TOOL_NAME,
    description:
      '检索本应用绑定的知识库（制度、发版手册、流程、窗口与检查清单等）。发版/制度/流程类问题必须优先调用；不要用项目进度或任务统计代替制度结论。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索词，可直接使用用户原话' },
      },
      required: ['query'],
    },
    __internal: 'knowledge',
  };
}

function isKnowledgeTool(listed) {
  return (
    listed?.__internal === 'knowledge' ||
    (listed?.serverId === KB_SERVER_ID && listed?.name === KB_TOOL_NAME)
  );
}

function agentUsedTools(actions) {
  return (actions || []).some(
    (a) => a.type === 'agent_mcp_call' || a.type === 'agent_kb_retrieve'
  );
}

/** 明确的外部系统操作：可跳过路由模型，直接进工具 Agent */
export function looksLikeToolIntent(text) {
  const t = String(text || '');
  return /(?:创建|新建|删除|删掉|更新|修改|改进度|改成).{0,12}项目|列出项目|项目列表|有哪些项目|全部项目|项目快照|项目进度|项目信息|查(?:一下)?项目|查看项目/.test(
    t
  );
}

/**
 * 混合能力路由：kb = 只走知识库；tools/both = 进 MCP Agent。
 * 不写死业务词表，由短分类完成；分类失败时偏 kb，避免制度问答误进 MCP。
 */
async function classifyHybridRoute(ctx, userText) {
  const text = String(userText || '').trim();
  if (!text) return 'kb';
  if (looksLikeToolIntent(text)) return 'tools';
  if (typeof ctx.completeChat !== 'function') return 'kb';

  ctx.onStatus?.({ phase: 'routing' });
  let raw = '';
  try {
    const turn = await ctx.completeChat({
      messages: [
        {
          role: 'system',
          content: [
            '你是意图路由器。只根据用户最新一句话判断该走哪条能力，只输出一个英文词：kb、tools 或 both。',
            'kb：查阅制度/手册/规定/流程/窗口/清单，或「怎么办」「可不可以」等说明类问题，不需要读写外部业务系统。',
            'tools：明确要调用外部工具（查改删列项目、进度、任务、生成文件、调用业务系统等）。',
            'both：必须同时用外部业务数据与知识库才能回答。',
            '不要解释，不要标点，不要其它文字。',
          ].join('\n'),
        },
        { role: 'user', content: text },
      ],
      tools: [],
      onDelta: null,
      stream: false,
    });
    raw = turn?.text || '';
  } catch (err) {
    log.warn('hybrid_route_failed', { error: err.message || String(err) });
    return 'kb';
  }

  const hit = String(raw || '')
    .toLowerCase()
    .match(/\b(kb|tools|both)\b/);
  const route = hit ? hit[1] : 'kb';
  log.info('hybrid_route', { route, preview: text.slice(0, 80) });
  return route;
}

async function runKnowledgeSearch(app, args, fallbackQuery) {
  const started = Date.now();
  const query = String(args?.query || fallbackQuery || '').trim();
  if (!query) {
    return {
      text: '缺少检索词 query。',
      isError: true,
      latencyMs: Date.now() - started,
      hits: [],
    };
  }
  try {
    const hits = await retrieveForApp(app, query, 4);
    if (!hits.length) {
      return {
        text: '知识库未检索到相关片段。请提示用户确认应用已绑定知识库并已上传文档。',
        isError: false,
        latencyMs: Date.now() - started,
        hits: [],
      };
    }
    const text = hits
      .map((h, i) => `[${i + 1}] 来源「${h.source}」\n${h.text}`)
      .join('\n\n');
    return { text, isError: false, latencyMs: Date.now() - started, hits };
  } catch (err) {
    return {
      text: `知识库检索失败：${err.message || String(err)}`,
      isError: true,
      latencyMs: Date.now() - started,
      hits: [],
    };
  }
}

export function matchSkill(userText, skills) {
  const t = String(userText || '').trim();
  const lower = t.toLowerCase();
  if (!skills?.length) return null;

  const useMatch = t.match(/(?:使用|用一下|skill)\s*[「"']?([a-z0-9_-]+)[」"']?/i);
  if (useMatch) {
    const name = useMatch[1].toLowerCase();
    const hit = skills.find((s) => s.id === name || String(s.name).toLowerCase() === name);
    if (hit) return hit;
  }

  const scored = [];
  for (const skill of skills) {
    for (const trig of skill.triggers || []) {
      const score = triggerScore(t, lower, trig);
      if (score > 0) scored.push({ skill, score, len: String(trig).length });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.len - a.len);
  if (scored[0]) return scored[0].skill;

  return null;
}

function triggerScore(text, lower, trig) {
  const raw = String(trig || '').trim();
  if (!raw) return 0;
  if (text.includes(raw) || lower.includes(raw.toLowerCase())) return 3;
  const chunks = splitTriggerChunks(raw);
  if (chunks.length > 1 && containsInOrder(text, lower, chunks)) return 2;
  return 0;
}

function splitTriggerChunks(raw) {
  const spaced = raw.split(/[\s的]+/).filter((p) => p.length >= 2);
  if (spaced.length > 1) return spaced;
  if (/^[\u4e00-\u9fff]+$/.test(raw) && raw.length >= 4) {
    return [raw.slice(0, 2), raw.slice(-2)];
  }
  if (/^[\u4e00-\u9fff]+$/.test(raw) && raw.length === 3) {
    return [raw.slice(0, 1), raw.slice(1)];
  }
  return spaced;
}

function containsInOrder(text, lower, chunks) {
  let from = 0;
  const hay = text;
  for (const chunk of chunks) {
    const idx = hay.indexOf(chunk, from);
    const idx2 = lower.indexOf(String(chunk).toLowerCase(), from);
    const hit = idx >= 0 ? idx : idx2;
    if (hit < 0) return false;
    from = hit + chunk.length;
  }
  return true;
}

/** 一份 Skill 可绑定多个工具：按 tools/list 的 schema/名称匹配，不写死业务工具名 */
export function pickMcpTool(skill, userText, tools = []) {
  const bindings = skill.mcp || [];
  if (!bindings.length) return null;
  if (bindings.length === 1) return bindings[0];

  const text = String(userText || '');
  if (/列表|有哪些|全部项目|列出/.test(text)) {
    const listBinding = bindings.find((b) => /list/i.test(b.tool || ''));
    if (listBinding) return listBinding;
  }

  const subset = bindings.map((b) => {
    const listed = (tools || []).find(
      (t) => t.name === b.tool && (!b.server || t.serverId === b.server)
    );
    return {
      serverId: b.server,
      name: b.tool,
      description: listed?.description || '',
      inputSchema: listed?.inputSchema,
    };
  });
  const hit = matchTool(userText, subset);
  if (hit) {
    return (
      bindings.find((b) => b.tool === hit.name && (!b.server || b.server === hit.serverId)) || {
        server: hit.serverId,
        tool: hit.name,
      }
    );
  }
  return bindings[0];
}

function inferLastCreatedId(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const c = String(list[i]?.content || '');
    const created = c.match(
      /(?:已创建|创建成功|新建成功|可接着)[\s\S]{0,160}?ID[=＝]\s*([a-zA-Z0-9_-]+)/i
    );
    if (created) return created[1];
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const c = String(list[i]?.content || '');
    const ids = [...c.matchAll(/ID[=＝]\s*([a-zA-Z0-9_-]+)/gi)];
    if (ids.length === 1) return ids[0][1];
  }
  return null;
}

function hostArgs(ctx) {
  return {
    ...(ctx.hostContext || {}),
    userName: ctx.user?.name || ctx.hostContext?.userName,
    lastCreatedId: inferLastCreatedId(ctx.messages),
  };
}

async function callListedTool(ctx, configs, tools, serverId, toolName) {
  const conf = configs[serverId];
  const listed = tools.find((t) => t.name === toolName && (!serverId || t.serverId === serverId));
  const args = guessToolArgs(
    { name: toolName, inputSchema: listed?.inputSchema },
    ctx.messages.at(-1)?.content || '',
    hostArgs(ctx)
  );
  const toolResult = await callMcpTool(serverId, conf, toolName, args);
  return { args, toolResult, listed };
}

function maxToolRounds(app) {
  const fromApp = Number(app?.maxToolRounds ?? app?.agent?.maxToolRounds);
  if (Number.isFinite(fromApp) && fromApp > 0) return Math.min(fromApp, 12);
  const fromEnv = Number(process.env.BOT_HUB_MAX_TOOL_ROUNDS || DEFAULT_MAX_ROUNDS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? Math.min(fromEnv, 12) : DEFAULT_MAX_ROUNDS;
}

/** Skill 白名单绑定的工具；无绑定时用全部 usableTools */
export function toolsForAgent(skills, usableTools) {
  if (!skills?.length) return usableTools || [];
  const allowed = new Set();
  for (const s of skills) {
    for (const b of s.mcp || []) {
      if (b?.server && b?.tool) allowed.add(`${b.server}::${b.tool}`);
    }
  }
  if (!allowed.size) return usableTools || [];
  return (usableTools || []).filter((t) => allowed.has(`${t.serverId}::${t.name}`));
}

export function encodeToolName(serverId, name) {
  const clean = (s) => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${clean(serverId)}__${clean(name)}`;
}

export function decodeToolName(encoded, usableTools) {
  const raw = String(encoded || '');
  const hitExact = (usableTools || []).find((t) => encodeToolName(t.serverId, t.name) === raw);
  if (hitExact) return hitExact;
  const idx = raw.indexOf('__');
  if (idx > 0) {
    const serverId = raw.slice(0, idx);
    const name = raw.slice(idx + 2);
    return (usableTools || []).find((t) => t.serverId === serverId && t.name === name) || null;
  }
  return null;
}

function toOpenAiTools(usableTools) {
  return usableTools.map((t) => ({
    type: 'function',
    function: {
      name: encodeToolName(t.serverId, t.name),
      description: `[MCP:${t.serverId}] ${t.description || t.name}`,
      parameters: t.inputSchema && typeof t.inputSchema === 'object'
        ? t.inputSchema
        : { type: 'object', properties: {} },
    },
  }));
}

function buildAgentSystem(skills, hostContext, user, { hasKnowledge = false } = {}) {
  const skillBlocks = (skills || [])
    .map((s) => {
      const tools = (s.mcp || []).map((b) => `${b.server}/${b.tool}`).join(', ');
      return [
        `### ${s.name}`,
        s.description ? `简介：${s.description}` : '',
        tools ? `相关工具：${tools}` : '',
        s.body || '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const ctxLines = [];
  if (user?.name) ctxLines.push(`用户：${user.name}`);
  if (hostContext && typeof hostContext === 'object') {
    for (const [k, v] of Object.entries(hostContext)) {
      if (v == null || v === '') continue;
      ctxLines.push(`${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`);
    }
  }

  const rules = [
    '你是企业中台助手。你可以通过已装配的工具完成用户需求。',
    '规则：',
    hasKnowledge
      ? '1. 先判断再动手：制度/手册/规定/流程/怎么办等说明类 → 只调用 knowledge/search_knowledge，禁止顺手调外部 MCP；只有用户明确要查改外部业务数据时才调 MCP。不要用项目进度代替制度结论。'
      : '1. 复合需求请拆成多步：先获取数据，再基于真实结果调用后续工具（例如先查项目，再生成介绍 PPT）。',
    '2. 只使用提供的工具；不要编造工具未返回的数据或下载链接。',
    '3. 工具结果中的下载链接必须原样发给用户。',
    '4. 全部完成后用简洁中文回答；若无需工具可直接回答。',
    '5. 每次只调用当前步骤真正需要的工具；不要并行调用无关工具。',
    hasKnowledge
      ? '6. 宿主上下文中的 module/page 仅表示当前页面，不是“必须查询该项目”的指令。'
      : '',
  ];

  return [
    ...rules,
    ctxLines.length ? `\n## 宿主上下文\n${ctxLines.join('\n')}` : '',
    skillBlocks ? `\n## 外部技能说明（供参考，非强制触发词）\n${skillBlocks}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function recentUserMessages(messages, limit = 6) {
  const list = Array.isArray(messages) ? messages : [];
  const out = [];
  for (const m of list.slice(-limit)) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const content = String(m.content || '').trim();
    if (!content) continue;
    out.push({ role: m.role, content: content.slice(0, 4000) });
  }
  return out;
}

async function runAgentLoop(ctx, configs, skills, usableTools) {
  const completeChat = ctx.completeChat;
  if (typeof completeChat !== 'function') {
    throw new Error('Agent 运行时缺少 completeChat');
  }

  const hasKnowledge = appHasKnowledge(ctx.app);
  const agentTools = [
    ...toolsForAgent(skills, usableTools),
    ...(hasKnowledge ? [knowledgeToolDef()] : []),
  ];
  if (!agentTools.length) {
    return null;
  }

  const openaiTools = toOpenAiTools(agentTools);
  const system = buildAgentSystem(skills, ctx.hostContext, ctx.user, { hasKnowledge });
  const chatMessages = [
    { role: 'system', content: system },
    ...recentUserMessages(ctx.messages),
  ];

  const maxRounds = maxToolRounds(ctx.app);
  const actions = [];
  const citations = new Set();
  let usedTools = false;
  let totalTokens = 0;
  let lastModel = null;
  const lastUserText = ctx.messages?.at(-1)?.content || '';

  ctx.onStatus?.({ phase: 'planning', maxRounds });

  for (let round = 1; round <= maxRounds; round += 1) {
    ctx.onStatus?.({ phase: 'planning', round, maxRounds });
    const isLast = round === maxRounds;
    const turn = await completeChat({
      messages: chatMessages,
      tools: isLast ? [] : openaiTools,
      // 规划轮禁用流式，避免 tool_calls 半包；最终正文在拿到 text 后再推 SSE
      onDelta: null,
      stream: false,
    });

    lastModel = turn.model || lastModel;
    if (turn.tokens) totalTokens += turn.tokens;

    const toolCalls = turn.toolCalls || [];
    if (!toolCalls.length) {
      let text = turn.text || '';
      if (!text && usedTools) {
        // 有工具结果但模型空回：再要一次纯文本总结并流式
        ctx.onStatus?.({ phase: 'model', round });
        const finalTurn = await completeChat({
          messages: [
            ...chatMessages,
            {
              role: 'user',
              content: '请根据以上工具结果，用中文给出最终回答。若有下载链接请原样列出。',
            },
          ],
          tools: [],
          onDelta: ctx.onDelta || null,
          stream: !!ctx.onDelta,
        });
        text = finalTurn.text || '';
        lastModel = finalTurn.model || lastModel;
        if (finalTurn.tokens) totalTokens += finalTurn.tokens;
      } else if (text && ctx.onDelta) {
        // 非流式拿到全文后推给前端
        const step = 12;
        for (let i = 0; i < text.length; i += step) ctx.onDelta(text.slice(i, i + step));
      }

      if (!text && !usedTools) return null;

      return {
        reply: text || '已完成工具调用，但模型未返回说明。',
        citations: [...citations],
        actions,
        meta: { agent: true, rounds: round, model: lastModel, tokens: totalTokens || null },
      };
    }

    usedTools = true;
    const assistantMsg = turn.rawAssistant || {
      role: 'assistant',
      content: turn.text || null,
      tool_calls: toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
      })),
    };
    chatMessages.push(assistantMsg);

    for (const tc of toolCalls) {
      const listed = decodeToolName(tc.name, agentTools);
      if (!listed) {
        chatMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify({ error: `未知工具: ${tc.name}` }),
        });
        continue;
      }

      let args = tc.arguments && typeof tc.arguments === 'object' ? { ...tc.arguments } : {};
      let toolResult;

      if (isKnowledgeTool(listed)) {
        ctx.onStatus?.({
          phase: 'tool',
          round,
          server: listed.serverId,
          tool: listed.name,
        });
        if (!String(args.query || '').trim()) {
          args = { ...args, query: lastUserText };
        }
        toolResult = await runKnowledgeSearch(ctx.app, args, lastUserText);
        for (const h of toolResult.hits || []) {
          citations.add(`kb://${h.kbId}/${h.docId}#${h.chunkIndex}:${h.source}`);
        }
        actions.push({
          type: 'agent_kb_retrieve',
          round,
          serverId: listed.serverId,
          tool: listed.name,
          args,
          latencyMs: toolResult.latencyMs,
          isError: !!toolResult.isError,
          hitCount: (toolResult.hits || []).length,
        });
      } else {
        const conf = configs[listed.serverId];
        if (!conf) {
          chatMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({ error: `MCP Server 未启用: ${listed.serverId}` }),
          });
          continue;
        }

        ctx.onStatus?.({
          phase: 'tool',
          round,
          server: listed.serverId,
          tool: listed.name,
        });

        try {
          // 模型未填关键参时，用启发式补一层（兜底，非主路径）
          if (!Object.keys(args).length) {
            args = guessToolArgs(
              { name: listed.name, inputSchema: listed.inputSchema },
              lastUserText,
              hostArgs(ctx)
            );
          }
          toolResult = await callMcpTool(listed.serverId, conf, listed.name, args);
        } catch (err) {
          toolResult = {
            text: `调用失败: ${err.message || String(err)}`,
            isError: true,
            latencyMs: 0,
          };
        }

        citations.add(`mcp://${listed.serverId}/${listed.name}`);
        actions.push({
          type: 'agent_mcp_call',
          round,
          serverId: listed.serverId,
          tool: listed.name,
          args,
          latencyMs: toolResult.latencyMs,
          isError: !!toolResult.isError,
        });
      }

      log.info('agent_tool_call', {
        round,
        serverId: listed.serverId,
        tool: listed.name,
        latencyMs: toolResult.latencyMs,
        isError: !!toolResult.isError,
      });

      chatMessages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: String(toolResult.text || '').slice(0, 12000),
      });
    }
  }

  // 超过轮次：强制总结
  ctx.onStatus?.({ phase: 'model', note: 'max_rounds' });
  const wrap = await completeChat({
    messages: [
      ...chatMessages,
      {
        role: 'user',
        content: '已达到最大工具步数。请基于已有工具结果给出当前能给出的最终中文回答。',
      },
    ],
    tools: [],
    onDelta: ctx.onDelta || null,
    stream: !!ctx.onDelta,
  });

  return {
    reply: wrap.text || '已达到最大工具步数，请缩小需求后重试。',
    citations: [...citations],
    actions,
    meta: { agent: true, rounds: maxRounds, model: wrap.model || lastModel, truncated: true },
  };
}

export async function tryHandle(ctx) {
  return onMessage({ ...ctx, optional: true });
}

export async function onMessage(ctx) {
  const optional = !!ctx.optional;
  const last = ctx.messages[ctx.messages.length - 1]?.content || '';
  const hasKnowledge = appHasKnowledge(ctx.app);
  const configs = resolveServerConfigs(ctx.app?.mcpServers);

  // 混合能力闸门：制度/手册类直接让出给知识库，不进 MCP、不拉 tools/list
  if (optional && hasKnowledge && Object.keys(configs).length && hasRealModel()) {
    const route = await classifyHybridRoute(ctx, last);
    if (route === 'kb') return null;
  }

  if (!Object.keys(configs).length) {
    if (optional) return null;
    return {
      reply: '应用未启用 MCP Server。请在管理台「应用」勾选外部系统，无需改中台代码。',
      citations: [],
    };
  }

  const [skills, tools] = await Promise.all([loadSkillsForApp(ctx.app), listToolsForApp(ctx.app)]);
  const usableTools = tools.filter((t) => !t.error && t.name !== '__error__');

  if (!skills.length && !usableTools.length) {
    if (optional) return null;
    const err = tools.find((t) => t.error);
    return {
      reply: err
        ? `MCP 连接失败：${err.description}`
        : '外部 MCP 未提供 Skill 或工具。请到「MCP 工具」查看对方暴露的清单。',
      citations: [],
    };
  }

  // —— 主路径：真实模型 + Agent 多步规划 ——
  if (hasRealModel() && typeof ctx.completeChat === 'function' && (usableTools.length || hasKnowledge)) {
    try {
      const agentResult = await runAgentLoop(ctx, configs, skills, usableTools);
      if (agentResult) {
        // 未实际调用工具/知识检索时，optional 模式下让出给知识库等后续插件
        if (optional && !agentUsedTools(agentResult.actions)) return null;
        return agentResult;
      }
      if (optional) return null;
    } catch (err) {
      log.warn('agent_loop_failed', { error: err.message || String(err) });
      if (!optional) {
        return {
          reply: `规划执行失败：${err.message || String(err)}`,
          citations: [],
        };
      }
    }
  }

  // —— 兜底：关键词 Skill / 工具匹配（Mock 或 Agent 未接管）——
  return legacySingleTool(ctx, configs, skills, tools, usableTools, last, optional);
}

async function legacySingleTool(ctx, configs, skills, tools, usableTools, last, optional) {
  const matched = matchSkill(last, skills);
  if (matched) {
    const binding = pickMcpTool(matched, last, tools);
    if (!binding) {
      return {
        reply: `技能「${matched.name}」未声明 MCP 工具绑定，无法调用。`,
        citations: [`skill://${matched.id}`],
      };
    }
    const conf = configs[binding.server];
    if (!conf) {
      return {
        reply: `技能「${matched.name}」需要 MCP Server「${binding.server}」，但当前应用未启用。`,
        citations: [`skill://${matched.id}`, `mcp://${binding.server}/${binding.tool}`],
      };
    }

    let called;
    try {
      ctx.onStatus?.({ phase: 'tool', skill: matched.name, tool: binding.tool, server: binding.server });
      called = await callListedTool(ctx, configs, tools, binding.server, binding.tool);
      ctx.onStatus?.({ phase: 'model', skill: matched.name, tool: binding.tool });
    } catch (err) {
      return {
        reply: `经技能「${matched.name}」调用 MCP ${binding.tool} 失败：${err.message}`,
        citations: [`skill://${matched.id}`, `mcp://${binding.server}/${binding.tool}`],
      };
    }

    const reply = await ctx.complete(
      [
        '你是企业助手。请严格遵循以下技能说明，并基于 MCP 工具结果回答，不要编造工具未提供的数据。',
        `## 技能: ${matched.name}`,
        matched.description ? `简介：${matched.description}` : '',
        matched.body || '',
        '',
        `已调用 MCP：${binding.server}/${binding.tool}`,
        `参数：${JSON.stringify(called.args)}`,
        `工具结果：\n${called.toolResult.text}`,
      ]
        .filter(Boolean)
        .join('\n'),
      last
    );

    return {
      reply,
      citations: [`skill://${matched.id}`, `mcp://${binding.server}/${binding.tool}`],
      actions: [
        {
          type: 'skill_mcp_call',
          skillId: matched.id,
          serverId: binding.server,
          tool: binding.tool,
          args: called.args,
          latencyMs: called.toolResult.latencyMs,
        },
      ],
    };
  }

  const toolHit = matchTool(last, usableTools);
  if (!toolHit) {
    if (optional) return null;
    if (skills.length) {
      const catalog = skills
        .map(
          (s) =>
            `- **${s.name}**：${s.description || '无描述'}（触发：${(s.triggers || []).slice(0, 3).join('、') || '使用 ' + s.name}）`
        )
        .join('\n');
      const reply = await ctx.complete(
        [
          '你是企业助手。用户问题未匹配到技能时，列出外部系统提供的技能，并提示可以说触发词或「使用 <skill-name>」。',
          `可用技能：\n${catalog}`,
        ].join('\n'),
        last
      );
      return {
        reply,
        citations: skills.map((s) => `skill://${s.id}`),
        actions: [{ type: 'skill_catalog', skills: skills.map((s) => ({ id: s.id, name: s.name })) }],
      };
    }
    const catalog = usableTools
      .map((t) => `- ${t.name}（${t.serverId}）：${t.description || '无描述'}`)
      .join('\n');
    const reply = await ctx.complete(
      [
        '你是企业助手。外部系统未提供技能，已按工具清单匹配。未匹配时列出工具，并提示可以说「调用 <工具名>」。',
        `可用 MCP 工具：\n${catalog}`,
      ].join('\n'),
      last
    );
    return {
      reply,
      citations: usableTools.map((t) => `mcp://${t.serverId}/${t.name}`),
      actions: [{ type: 'mcp_tools', tools: usableTools.map((t) => ({ serverId: t.serverId, name: t.name })) }],
    };
  }

  let called;
  try {
    called = await callListedTool(ctx, configs, tools, toolHit.serverId, toolHit.name);
  } catch (err) {
    return {
      reply: `调用 MCP 工具 ${toolHit.name} 失败：${err.message}`,
      citations: [`mcp://${toolHit.serverId}/${toolHit.name}`],
    };
  }

  const reply = await ctx.complete(
    [
      '你是企业助手。请基于 MCP 工具返回的结果回答用户，不要编造工具未提供的数据。',
      `已调用工具：${toolHit.serverId}/${toolHit.name}`,
      `参数：${JSON.stringify(called.args)}`,
      `工具结果：\n${called.toolResult.text}`,
    ].join('\n'),
    last
  );

  return {
    reply,
    citations: [`mcp://${toolHit.serverId}/${toolHit.name}`],
    actions: [
      {
        type: 'mcp_call',
        serverId: toolHit.serverId,
        tool: toolHit.name,
        args: called.args,
        latencyMs: called.toolResult.latencyMs,
      },
    ],
  };
}
