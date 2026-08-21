export function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function formatTokens(row) {
  if (!row || row.tokens == null || row.tokens === '') return '—';
  const total = Number(row.tokens);
  if (!Number.isFinite(total)) return '—';
  const p = row.prompt_tokens;
  const c = row.completion_tokens;
  if (p != null && c != null) return `${total}（入 ${p} / 出 ${c}）`;
  return String(total);
}

export function randomSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `sk-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function copyText(text) {
  await navigator.clipboard.writeText(text || '');
}
