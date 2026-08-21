/**
 * OpenAI 兼容 Embedding。未配置模型时跳过，检索走 BM25。
 */
import { log } from '../log.js';

function isPlaceholderKey(apiKey) {
  if (!apiKey) return true;
  return /your-key-here|changeme|placeholder|sk-your-/i.test(apiKey);
}

export function embedConfig() {
  const apiKey =
    process.env.BOT_HUB_EMBED_API_KEY || process.env.BOT_HUB_API_KEY || process.env.OPENAI_API_KEY || '';
  const model = process.env.BOT_HUB_EMBED_MODEL || process.env.OPENAI_EMBED_MODEL || '';
  const base = (
    process.env.BOT_HUB_EMBED_API_BASE ||
    process.env.BOT_HUB_API_BASE ||
    process.env.OPENAI_BASE_URL ||
    'https://api.openai.com/v1'
  ).replace(/\/$/, '');
  const enabled = Boolean(model.trim() && apiKey && !isPlaceholderKey(apiKey));
  return { apiKey, model: model.trim(), base, enabled };
}

export function embeddingsEnabled() {
  return embedConfig().enabled;
}

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function parseEmbedding(raw) {
  if (!raw) return null;
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(arr) && arr.length ? arr : null;
  } catch {
    return null;
  }
}

/**
 * @param {string[]} texts
 * @returns {Promise<(number[] | null)[]>}
 */
export async function embedTexts(texts) {
  const list = (texts || []).map((t) => String(t || '').slice(0, 8000));
  if (!list.length) return [];
  const { apiKey, model, base, enabled } = embedConfig();
  if (!enabled) return list.map(() => null);

  const out = [];
  const batchSize = 16;
  for (let i = 0; i < list.length; i += batchSize) {
    const batch = list.slice(i, i + batchSize);
    const vectors = await embedBatch(batch, { apiKey, model, base });
    out.push(...vectors);
  }
  return out;
}

async function embedBatch(input, { apiKey, model, base }) {
  let res;
  try {
    res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    log.warn('embed_fetch_failed', { base, error: err.message || String(err) });
    throw new Error(`无法连接嵌入服务 ${base}`);
  }
  if (!res.ok) {
    const body = await res.text();
    log.warn('embed_api_failed', { status: res.status, body: body.slice(0, 200) });
    throw new Error(`嵌入 API 失败: ${res.status}`);
  }
  const data = await res.json();
  const byIndex = new Map();
  for (const row of data.data || []) {
    byIndex.set(row.index, row.embedding);
  }
  return input.map((_, i) => {
    const v = byIndex.get(i) || data.data?.[i]?.embedding;
    return Array.isArray(v) ? v : null;
  });
}
