/**
 * 出站权限：插件调用外部/业务 URL 前校验白名单。
 */

/** HTTP 头必须是 ByteString（0–255）；含中文等字符时做 encodeURIComponent */
export function toHeaderValue(value) {
  const s = String(value ?? '');
  if (!s) return '';
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 255) return encodeURIComponent(s);
  }
  return s;
}

export function assertOutboundAllowed(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error('出站拒绝：非法 URL');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('出站拒绝：仅允许 http/https');
  }

  const raw = process.env.BOT_HUB_OUTBOUND_ALLOW || '';
  const hosts = [];
  if (raw.trim() === '*') {
    return true;
  }
  for (const s of raw.split(',')) {
    const h = s.trim().toLowerCase();
    if (h) hosts.push(h);
  }
  for (const envKey of ['BOT_HUB_PROJECT_API_BASE']) {
    const base = process.env[envKey];
    if (!base) continue;
    try {
      hosts.push(new URL(base).host.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  hosts.push('127.0.0.1', 'localhost');

  const host = url.host.toLowerCase();
  const hostname = url.hostname.toLowerCase();
  const ok = [...new Set(hosts)].some((h) => h === host || h === hostname);
  if (!ok) {
    throw new Error(`出站拒绝：主机不在白名单 (${host})`);
  }
  return true;
}
