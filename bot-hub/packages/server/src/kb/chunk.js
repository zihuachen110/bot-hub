/**
 * 轻量文本切分：按段落优先，过长再按行/字数切开。
 */

const DEFAULT_MAX = 500;
const DEFAULT_OVERLAP = 40;

export function chunkText(text, { maxChars = DEFAULT_MAX, overlap = DEFAULT_OVERLAP } = {}) {
  const raw = String(text || '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!raw) return [];

  const paragraphs = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];

  let buf = '';
  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (buf) {
        chunks.push(buf.trim());
        buf = '';
      }
      chunks.push(...splitLong(para, maxChars, overlap));
      continue;
    }
    if (!buf) {
      buf = para;
      continue;
    }
    if (buf.length + 2 + para.length <= maxChars) {
      buf = `${buf}\n\n${para}`;
    } else {
      chunks.push(buf.trim());
      buf = para;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

function splitLong(text, maxChars, overlap) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const end = Math.min(i + maxChars, text.length);
    out.push(text.slice(i, end).trim());
    if (end >= text.length) break;
    i = Math.max(end - overlap, i + 1);
  }
  return out.filter(Boolean);
}
