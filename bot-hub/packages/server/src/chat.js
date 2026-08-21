import { randomUUID } from 'node:crypto';
import { findApp, getPlugin } from './apps.js';
import { enabledPluginIds, orderedPluginIds } from './plugin-ids.js';
import { complete, completeChat } from './model.js';
import {
  getOrCreateSession,
  listMessages,
  appendMessage,
  writeAudit,
} from './store.js';
import { log } from './log.js';

export async function chat({
  appId,
  sessionId,
  message,
  user = {},
  context = {},
  requestId = randomUUID(),
  onDelta,
  onStatus,
}) {
  const started = Date.now();
  if (!appId) throw new Error('缺少 appId');
  if (!message || !String(message).trim()) throw new Error('消息不能为空');

  const app = findApp(appId);
  if (!app) throw new Error(`应用不存在: ${appId}`);

  const sid = sessionId || randomUUID();
  getOrCreateSession(sid, appId, user);

  const text = String(message).trim();
  appendMessage(sid, 'user', text);

  const messages = listMessages(sid);

  const pluginIds = enabledPluginIds(app);
  if (!pluginIds.length) throw new Error('未绑定任何能力');
  for (const id of pluginIds) {
    if (!getPlugin(id)) throw new Error(`插件未注册: ${id}`);
  }
  let pluginId = pluginIds[0];

  let modelMeta = { model: null, tokens: null, promptTokens: null, completionTokens: null };
  const mergeModelMeta = (result) => {
    if (!result) return;
    modelMeta = {
      model: result.model || modelMeta.model,
      tokens:
        result.tokens != null
          ? (modelMeta.tokens || 0) + result.tokens
          : modelMeta.tokens,
      promptTokens:
        result.promptTokens != null
          ? (modelMeta.promptTokens || 0) + result.promptTokens
          : modelMeta.promptTokens,
      completionTokens:
        result.completionTokens != null
          ? (modelMeta.completionTokens || 0) + result.completionTokens
          : modelMeta.completionTokens,
    };
  };
  const completeWrapped = async (system, userText) => {
    const result = await complete(system, userText, { onDelta });
    mergeModelMeta(result);
    return result.text;
  };
  const completeChatWrapped = async (opts = {}) => {
    const result = await completeChat({
      ...opts,
      onDelta: opts.onDelta !== undefined ? opts.onDelta : onDelta,
    });
    mergeModelMeta(result);
    return result;
  };

  const clip = (s, n) => {
    const t = String(s || '');
    return t.length <= n ? t : t.slice(0, n);
  };

  try {
    const pluginCtx = {
      appId,
      user,
      sessionId: sid,
      hostContext: context,
      messages,
      app,
      complete: completeWrapped,
      completeChat: completeChatWrapped,
      onDelta: typeof onDelta === 'function' ? onDelta : null,
      onStatus: typeof onStatus === 'function' ? onStatus : null,
    };

    let result = null;
    for (const id of orderedPluginIds(app)) {
      const candidate = getPlugin(id);
      if (typeof candidate.tryHandle !== 'function') continue;
      result = (await candidate.tryHandle(pluginCtx)) || null;
      if (result) {
        pluginId = candidate.manifest.id;
        break;
      }
    }
    if (!result) {
      const fallbackId =
        pluginIds.find((id) => id === 'knowledge-retrieval') ||
        pluginIds.find((id) => id !== 'tool-invocation') ||
        pluginIds[0];
      const fallback = getPlugin(fallbackId);
      pluginId = fallback.manifest.id;
      result = await fallback.onMessage(pluginCtx);
    }

    const reply = result?.reply || '暂无回复';
    appendMessage(sid, 'assistant', reply);

    const latencyMs = Date.now() - started;
    writeAudit({
      requestId,
      appId,
      sessionId: sid,
      userId: user.id || null,
      pluginId,
      messagePreview: clip(text, 200),
      replyPreview: clip(reply, 8000),
      model: modelMeta.model,
      tokens: modelMeta.tokens,
      promptTokens: modelMeta.promptTokens,
      completionTokens: modelMeta.completionTokens,
      latencyMs,
      ok: true,
    });

    log.info('chat_ok', {
      requestId,
      appId,
      pluginId,
      sessionId: sid.slice(0, 8),
      userId: user.id || '-',
      latencyMs,
      model: modelMeta.model,
      tokens: modelMeta.tokens,
    });

    return {
      sessionId: sid,
      reply,
      pluginId,
      citations: result?.citations || [],
      actions: result?.actions || [],
      requestId,
      meta: {
        model: modelMeta.model,
        tokens: modelMeta.tokens,
        promptTokens: modelMeta.promptTokens,
        completionTokens: modelMeta.completionTokens,
        latencyMs,
        ...(result?.meta && typeof result.meta === 'object' ? result.meta : {}),
      },
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    writeAudit({
      requestId,
      appId,
      sessionId: sid,
      userId: user.id || null,
      pluginId,
      messagePreview: clip(text, 200),
      replyPreview: null,
      model: modelMeta.model,
      tokens: modelMeta.tokens,
      promptTokens: modelMeta.promptTokens,
      completionTokens: modelMeta.completionTokens,
      latencyMs,
      ok: false,
      error: err.message || String(err),
    });
    log.error('chat_fail', {
      requestId,
      appId,
      pluginId,
      sessionId: sid.slice(0, 8),
      error: err.message || String(err),
      latencyMs,
    });
    throw err;
  }
}
