/**
 * OpenAI 兼容补全（支持真流式 + tools / tool_calls）。
 * BOT_HUB_ALLOW_MOCK=true（默认开发开启）才允许无 Key / 失败时走 Mock。
 */
import { log } from './log.js';

function allowMock() {
  const v = process.env.BOT_HUB_ALLOW_MOCK;
  if (v === undefined || v === '') return true;
  return v === '1' || v.toLowerCase() === 'true';
}

function isPlaceholderKey(apiKey) {
  if (!apiKey) return true;
  return /your-key-here|changeme|placeholder|sk-your-/i.test(apiKey);
}

export function hasRealModel() {
  const { apiKey } = modelConfig();
  return !isPlaceholderKey(apiKey);
}

function modelConfig() {
  const apiKey = process.env.BOT_HUB_API_KEY || process.env.OPENAI_API_KEY;
  const model = process.env.BOT_HUB_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini';
  let base = (process.env.BOT_HUB_API_BASE || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(
    /\/$/,
    ''
  );
  // DeepSeek OpenAI 兼容接口要求 /v1；误配成根域名时自动补上
  if (/^https?:\/\/api\.deepseek\.com$/i.test(base)) {
    base = `${base}/v1`;
  }
  return { apiKey, model, base };
}

function deepseekOpts(payload, { stream = false } = {}) {
  const { model, base } = modelConfig();
  if (stream) {
    payload.stream_options = { include_usage: true };
  }
  if (/deepseek/i.test(base) || /deepseek/i.test(model)) {
    payload.thinking = { type: 'disabled' };
  }
  return payload;
}

function buildPayload(system, userText, { stream = false } = {}) {
  const { model } = modelConfig();
  return deepseekOpts(
    {
      model,
      temperature: 0.3,
      stream,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userText },
      ],
    },
    { stream }
  );
}

/** 粗算 token：汉字约 1，其余约 4 字符 1 个 */
export function estimateTokens(...parts) {
  let n = 0;
  for (const part of parts) {
    const s = String(part || '');
    if (!s) continue;
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    n += cjk + Math.ceil((s.length - cjk) / 4);
  }
  return Math.max(0, n);
}

function usageFrom(data, system, userText, text) {
  const u = data?.usage || {};
  let promptTokens = u.prompt_tokens ?? u.input_tokens ?? null;
  let completionTokens = u.completion_tokens ?? u.output_tokens ?? null;
  let tokens = u.total_tokens ?? null;
  if (tokens == null && promptTokens != null && completionTokens != null) {
    tokens = promptTokens + completionTokens;
  }
  if (tokens == null) {
    promptTokens = promptTokens ?? estimateTokens(system, userText);
    completionTokens = completionTokens ?? estimateTokens(text);
    tokens = promptTokens + completionTokens;
  }
  return { tokens, promptTokens, completionTokens };
}

function mockResult(system, userText, model = 'mock') {
  const text = mockComplete(system, userText);
  const usage = usageFrom({}, system, userText, text);
  return {
    text,
    model,
    ...usage,
    mocked: true,
    toolCalls: [],
  };
}

async function emitText(text, onDelta) {
  if (!onDelta || !text) return;
  const step = 8;
  for (let i = 0; i < text.length; i += step) {
    onDelta(text.slice(i, i + step));
  }
}

function parseToolCalls(message) {
  const raw = message?.tool_calls;
  if (!Array.isArray(raw) || !raw.length) return [];
  return raw.map((tc) => {
    let args = {};
    const argStr = tc.function?.arguments;
    if (typeof argStr === 'string' && argStr.trim()) {
      try {
        args = JSON.parse(argStr);
      } catch {
        args = {};
      }
    } else if (argStr && typeof argStr === 'object') {
      args = argStr;
    }
    return {
      id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
      name: tc.function?.name || tc.name || '',
      arguments: args && typeof args === 'object' ? args : {},
    };
  }).filter((t) => t.name);
}

/**
 * 多轮 Agent 用的补全：支持 messages + tools，返回 text 和/或 toolCalls。
 * 中间规划轮不走流式；仅当无 tool_calls 且提供 onDelta 时流式输出正文。
 *
 * @param {{
 *   messages: Array<{role:string, content?:string, tool_calls?:any, tool_call_id?:string, name?:string}>,
 *   tools?: Array<{type:'function', function:{name:string, description?:string, parameters?:object}}>,
 *   onDelta?: (chunk: string) => void,
 *   stream?: boolean,
 * }} opts
 */
export async function completeChat(opts = {}) {
  const messages = Array.isArray(opts.messages) ? opts.messages : [];
  const tools = Array.isArray(opts.tools) ? opts.tools : [];
  const onDelta = typeof opts.onDelta === 'function' ? opts.onDelta : null;
  const wantStream = !!opts.stream && !!onDelta && !tools.length;
  const { apiKey, model, base } = modelConfig();

  if (!messages.length) throw new Error('completeChat: messages 不能为空');

  if (isPlaceholderKey(apiKey)) {
    if (!allowMock()) {
      throw new Error('未配置有效的 BOT_HUB_API_KEY，且已禁用 Mock（BOT_HUB_ALLOW_MOCK=false）');
    }
    const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const system = messages.find((m) => m.role === 'system')?.content || '';
    const result = mockResult(system, userText);
    await emitText(result.text, onDelta);
    return result;
  }

  const payload = deepseekOpts(
    {
      model,
      temperature: 0.3,
      stream: wantStream,
      messages,
      ...(tools.length
        ? {
            tools,
            tool_choice: 'auto',
          }
        : {}),
    },
    { stream: wantStream }
  );

  if (wantStream) {
    try {
      return await completeChatStream(payload, messages, onDelta);
    } catch (err) {
      log.warn('model_stream_failed', { error: err.message || String(err) });
      if (!allowMock()) throw err;
      const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const system = messages.find((m) => m.role === 'system')?.content || '';
      const result = mockResult(system, userText, 'mock-fallback');
      await emitText(result.text, onDelta);
      return result;
    }
  }

  let res;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    const detail = err.name === 'TimeoutError' ? '连接超时' : err.cause?.code || err.message;
    const msg = `无法连接模型服务 ${base}（${detail}）`;
    log.warn('model_fetch_failed', { base, error: detail });
    if (!allowMock()) throw new Error(msg);
    const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const system = messages.find((m) => m.role === 'system')?.content || '';
    return mockResult(system, userText, 'mock-fallback');
  }

  if (!res.ok) {
    const body = await res.text();
    log.warn('model_api_failed', { status: res.status, body: body.slice(0, 300) });
    if (!allowMock()) throw new Error(`模型 API 失败: ${res.status}`);
    const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const system = messages.find((m) => m.role === 'system')?.content || '';
    return mockResult(system, userText, 'mock-fallback');
  }

  const data = await res.json();
  const message = data.choices?.[0]?.message || {};
  const toolCalls = parseToolCalls(message);
  const text = String(message.content || '').trim();
  const usage = usageFrom(data, '', '', text);

  if (toolCalls.length) {
    return {
      text,
      toolCalls,
      rawAssistant: {
        role: 'assistant',
        content: message.content ?? null,
        tool_calls: message.tool_calls,
      },
      model,
      ...usage,
      mocked: false,
    };
  }

  if (!text) {
    if (!allowMock()) throw new Error('模型返回空内容');
    const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const system = messages.find((m) => m.role === 'system')?.content || '';
    return mockResult(system, userText, 'mock-empty');
  }

  await emitText(text, onDelta);
  return { text, toolCalls: [], model, ...usage, mocked: false };
}

async function completeChatStream(payload, messages, onDelta) {
  const { apiKey, model, base } = modelConfig();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const body = await res.text();
    log.warn('model_api_failed', { status: res.status, body: body.slice(0, 200) });
    throw new Error(`模型 API 失败: ${res.status}`);
  }
  if (!res.body) throw new Error('模型未返回流');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let lastUsage = null;

  const consumeLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    const piece = json.choices?.[0]?.delta?.content;
    if (piece) {
      full += piece;
      onDelta(piece);
    }
    if (json.usage) lastUsage = json.usage;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) consumeLine(line);
  }
  if (buffer) consumeLine(buffer);

  const text = full.trim();
  if (!text) throw new Error('模型返回空内容');
  const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const system = messages.find((m) => m.role === 'system')?.content || '';
  return {
    text,
    toolCalls: [],
    model,
    ...usageFrom(lastUsage ? { usage: lastUsage } : {}, system, userText, text),
    mocked: false,
  };
}

/**
 * @param {string} system
 * @param {string} userText
 * @param {{ onDelta?: (chunk: string) => void }} [opts]
 * @returns {Promise<{ text: string, model: string, tokens: number, promptTokens: number, completionTokens: number, mocked: boolean }>}
 */
export async function complete(system, userText, opts = {}) {
  const onDelta = typeof opts.onDelta === 'function' ? opts.onDelta : null;
  const { apiKey, model, base } = modelConfig();

  if (isPlaceholderKey(apiKey)) {
    if (!allowMock()) {
      throw new Error('未配置有效的 BOT_HUB_API_KEY，且已禁用 Mock（BOT_HUB_ALLOW_MOCK=false）');
    }
    const result = mockResult(system, userText);
    await emitText(result.text, onDelta);
    return result;
  }

  if (onDelta) {
    try {
      return await completeStream(system, userText, onDelta);
    } catch (err) {
      log.warn('model_stream_failed', { error: err.message || String(err) });
      if (!allowMock()) throw err;
      const result = mockResult(system, userText, 'mock-fallback');
      await emitText(result.text, onDelta);
      return result;
    }
  }

  let res;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildPayload(system, userText)),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    const detail = err.name === 'TimeoutError' ? '连接超时' : err.cause?.code || err.message;
    const msg = `无法连接模型服务 ${base}（${detail}）`;
    log.warn('model_fetch_failed', { base, error: detail });
    if (!allowMock()) throw new Error(msg);
    return mockResult(system, userText, 'mock-fallback');
  }

  if (!res.ok) {
    const body = await res.text();
    log.warn('model_api_failed', { status: res.status, body: body.slice(0, 200) });
    if (!allowMock()) {
      throw new Error(`模型 API 失败: ${res.status}`);
    }
    return mockResult(system, userText, 'mock-fallback');
  }

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    if (!allowMock()) throw new Error('模型返回空内容');
    return mockResult(system, userText, 'mock-empty');
  }

  return { text, model, ...usageFrom(data, system, userText, text), mocked: false, toolCalls: [] };
}

async function completeStream(system, userText, onDelta) {
  const { apiKey, model, base } = modelConfig();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(buildPayload(system, userText, { stream: true })),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const body = await res.text();
    log.warn('model_api_failed', { status: res.status, body: body.slice(0, 200) });
    throw new Error(`模型 API 失败: ${res.status}`);
  }
  if (!res.body) throw new Error('模型未返回流');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let lastUsage = null;

  const consumeLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    const piece = json.choices?.[0]?.delta?.content;
    if (piece) {
      full += piece;
      onDelta(piece);
    }
    if (json.usage) lastUsage = json.usage;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) consumeLine(line);
  }
  if (buffer) consumeLine(buffer);

  const text = full.trim();
  if (!text) throw new Error('模型返回空内容');
  return {
    text,
    model,
    ...usageFrom(lastUsage ? { usage: lastUsage } : {}, system, userText, text),
    mocked: false,
    toolCalls: [],
  };
}

function mockComplete(system, userText) {
  const tool = system.match(/工具结果：\n([\s\S]+)$/);
  if (tool) {
    return `根据工具结果：\n${tool[1].trim()}\n\n（演示模式：未配置大模型）`;
  }

  const ref = system.match(/优先参考资料：\n([\s\S]+)$/);
  if (ref) {
    return `根据知识库检索结果：\n\n${ref[1].trim()}\n\n（演示模式：未配置大模型，以上为知识库命中原文）`;
  }

  const snap = system.match(/项目快照：\n([\s\S]+)$/);
  if (snap) {
    return `根据当前项目数据：\n${snap[1].trim()}\n\n建议：优先处理风险项，并同步本周里程碑负责人。\n（演示模式：未配置模型 Key）`;
  }

  return `已收到：「${userText}」\n\n我是 Bot Hub 演示助手。配置 BOT_HUB_API_KEY 后可启用真实大模型；当前为 Mock 回复。`;
}
