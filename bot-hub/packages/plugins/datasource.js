/**
 * 插件数据源：mock（本地 JSON）| http（业务只读 API）
 * 出站前经 outbound 白名单校验。
 */
import { loadJsonData } from './load-data.js';
import { assertOutboundAllowed, toHeaderValue } from './outbound.js';

const mode = () => (process.env.BOT_HUB_DATA_MODE || 'mock').toLowerCase();
const timeoutMs = () => Number(process.env.BOT_HUB_HTTP_TIMEOUT_MS || 8000);

async function httpGet(url, user = {}) {
  assertOutboundAllowed(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs());
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-User-Id': toHeaderValue(user.id || ''),
        'X-User-Name': toHeaderValue(user.name || ''),
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`业务 API ${res.status}: ${body.slice(0, 120)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function dataMode() {
  return mode() === 'http' ? 'http' : 'mock';
}

export async function fetchProjectById(projectId, user = {}) {
  if (!projectId) return null;

  if (dataMode() === 'http') {
    const base = (process.env.BOT_HUB_PROJECT_API_BASE || '').replace(/\/$/, '');
    if (!base) {
      throw new Error('BOT_HUB_DATA_MODE=http 但未配置 BOT_HUB_PROJECT_API_BASE');
    }
    try {
      const data = await httpGet(`${base}/projects/${encodeURIComponent(projectId)}`, user);
      if (!data?.id) return null;
      return data;
    } catch (err) {
      err.fallbackHint = '项目数据接口不可用，请稍后重试或联系管理员。';
      throw err;
    }
  }

  const list = loadJsonData('projects.json', []);
  return list.find((p) => p.id === projectId) || null;
}

export async function fetchProjects(user = {}) {
  if (dataMode() === 'http') {
    const base = (process.env.BOT_HUB_PROJECT_API_BASE || '').replace(/\/$/, '');
    if (!base) throw new Error('未配置 BOT_HUB_PROJECT_API_BASE');
    const data = await httpGet(`${base}/projects`, user);
    return Array.isArray(data) ? data : data?.items || [];
  }
  return loadJsonData('projects.json', []);
}

export function citationForProject(projectId) {
  return dataMode() === 'http'
    ? `api://project/${projectId}`
    : `mock://project/${projectId}`;
}
