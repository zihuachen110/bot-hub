/** 知识检索：按应用绑定的知识库检索后生成回答 */
import { retrieveForApp } from '../server/src/kb/repo.js';

export const manifest = {
  id: 'knowledge-retrieval',
  name: '知识检索',
  version: '0.3.0',
  capabilities: ['chat', 'rag'],
};

function isToolIntent(text) {
  const t = String(text || '');
  return /(?:创建|新建|删除|删掉|更新|修改).{0,8}项目|列出项目|项目列表/.test(t);
}

function appHasTools(app) {
  return Object.entries(app?.mcpServers || {}).some(
    ([, v]) => v === true || v === 'global' || (v && typeof v === 'object')
  ) || (app?.pluginIds || []).includes('tool-invocation');
}

export async function tryHandle(ctx) {
  const last = ctx.messages[ctx.messages.length - 1]?.content || '';
  if (isToolIntent(last)) return null;
  return onMessage(ctx);
}

export async function onMessage(ctx) {
  const last = ctx.messages[ctx.messages.length - 1]?.content || '';
  const host = ctx.hostContext || {};
  const app = ctx.app || {};

  let hits = [];
  try {
    hits = await retrieveForApp(app, last, 4);
  } catch (err) {
    return {
      reply: `知识库检索失败：${err.message}`,
      citations: [],
    };
  }

  const refs = hits.map((h, i) => `[${i + 1}] 来源「${h.source}」\n${h.text}`);
  const toolsNote = appHasTools(app)
    ? '本应用还启用了 MCP 工具。若用户要创建/修改/删除项目，不要说自己做不到，应基于工具能力协助，而不是把范围限成知识问答。'
    : '';

  const system = [
    `你是「${app.name || '知识检索服务'}」，回答简洁、可执行。`,
    '优先依据下方检索资料作答；资料不足时明确说明，不要编造制度条款。',
    toolsNote,
    `当前宿主上下文：page=${host.page || '-'}, module=${host.module || '-'}`,
    refs.length
      ? `优先参考资料：\n${refs.join('\n\n')}`
      : '未检索到知识库片段。请提示用户在管理台为该应用绑定知识库并上传文档。',
  ]
    .filter(Boolean)
    .join('\n');

  const reply = await ctx.complete(system, last);
  const citations = hits.map((h) => `kb://${h.kbId}/${h.docId}#${h.chunkIndex}:${h.source}`);

  return {
    reply,
    citations,
    actions: hits.length
      ? [{ type: 'kb_retrieve', kbIds: app.kbIds || [], hitCount: hits.length }]
      : [],
  };
}
