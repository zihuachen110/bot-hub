/**
 * 可配置 HTTP 数据源：管理台配置 URL，运行时按上下文占位符请求
 */
import { getDb } from '../store.js';
import { assertOutboundAllowed, toHeaderValue } from '../../../plugins/outbound.js';

function nowIso() {
  return new Date().toISOString();
}

function ensureTable() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS data_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      kind TEXT NOT NULL,
      method TEXT NOT NULL,
      url_template TEXT NOT NULL,
      timeout_ms INTEGER DEFAULT 8000,
      updated_at TEXT NOT NULL
    );
  `);
}

function slugify(name) {
  const s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || `ds-${Date.now().toString(36)}`;
}

function rowToDs(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    kind: row.kind || 'generic',
    method: (row.method || 'GET').toUpperCase(),
    urlTemplate: row.url_template,
    timeoutMs: Number(row.timeout_ms || 8000),
    updatedAt: row.updated_at,
  };
}

export function listDataSources() {
  ensureTable();
  return getDb()
    .prepare('SELECT * FROM data_sources ORDER BY name')
    .all()
    .map(rowToDs);
}

export function getDataSource(id) {
  ensureTable();
  const row = getDb().prepare('SELECT * FROM data_sources WHERE id = ?').get(id);
  return rowToDs(row);
}

export function getDataSourcesByIds(ids = []) {
  if (!ids?.length) return [];
  return ids.map((id) => getDataSource(id)).filter(Boolean);
}

export function saveDataSource(input = {}) {
  ensureTable();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('数据源名称不能为空');
  const urlTemplate = String(input.urlTemplate || input.url_template || '').trim();
  if (!urlTemplate) throw new Error('URL 模板不能为空');
  const method = String(input.method || 'GET').toUpperCase();
  if (!['GET', 'POST'].includes(method)) throw new Error('method 仅支持 GET/POST');
  const kind = String(input.kind || 'generic').trim() || 'generic';
  const id = String(input.id || slugify(name)).trim();
  const timeoutMs = Number(input.timeoutMs || input.timeout_ms || 8000);
  const description = String(input.description || '');
  const db = getDb();
  const existing = db.prepare('SELECT id FROM data_sources WHERE id = ?').get(id);
  const ts = nowIso();
  if (existing) {
    db.prepare(
      `UPDATE data_sources
       SET name = ?, description = ?, kind = ?, method = ?, url_template = ?, timeout_ms = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, description, kind, method, urlTemplate, timeoutMs, ts, id);
  } else {
    db.prepare(
      `INSERT INTO data_sources (id, name, description, kind, method, url_template, timeout_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, name, description, kind, method, urlTemplate, timeoutMs, ts);
  }
  return getDataSource(id);
}

export function deleteDataSource(id) {
  ensureTable();
  const info = getDb().prepare('DELETE FROM data_sources WHERE id = ?').run(id);
  return info.changes > 0;
}

/**
 * 用 hostContext / user 替换 {projectId} 等占位符
 */
export function resolveUrlTemplate(template, { context = {}, user = {}, vars = {} } = {}) {
  const bag = {
    ...flatten('context', context),
    ...flatten('user', user),
    ...context,
    ...user,
    ...vars,
  };
  return String(template).replace(/\{([a-zA-Z0-9_.]+)\}/g, (_, key) => {
    const v = bag[key];
    if (v == null || v === '') return '';
    return encodeURIComponent(String(v));
  });
}

function flatten(prefix, obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    out[`${prefix}.${k}`] = v;
  }
  return out;
}

/**
 * 执行数据源请求
 * @returns {{ ok: boolean, url: string, status?: number, data?: any, error?: string, source: object }}
 */
export async function executeDataSource(dsOrId, { context = {}, user = {}, vars = {}, body } = {}) {
  const ds = typeof dsOrId === 'string' ? getDataSource(dsOrId) : dsOrId;
  if (!ds) throw new Error('数据源不存在');

  const url = resolveUrlTemplate(ds.urlTemplate, { context, user, vars });
  if (!url || url.includes('{')) {
    throw new Error(`URL 占位符未解析完整: ${url || ds.urlTemplate}`);
  }
  assertOutboundAllowed(url);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ds.timeoutMs || 8000);
  try {
    const init = {
      method: ds.method,
      headers: {
        Accept: 'application/json',
        'X-User-Id': toHeaderValue(user.id || ''),
        'X-User-Name': toHeaderValue(user.name || ''),
      },
      signal: ctrl.signal,
    };
    if (ds.method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body ?? { context, user, vars });
    }
    const res = await fetch(url, init);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      return {
        ok: false,
        url,
        status: res.status,
        error: typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 200),
        source: ds,
      };
    }
    return { ok: true, url, status: res.status, data, source: ds };
  } finally {
    clearTimeout(timer);
  }
}

export function pickDataSource(list, kind) {
  if (!list?.length) return null;
  const hit = list.find((d) => d.kind === kind);
  return hit || null;
}

/** 空库时种入指向本地 mock-biz 的演示数据源 */
export function seedDataSourcesIfEmpty() {
  ensureTable();
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS c FROM data_sources').get().c;
  if (count > 0) {
    ensureBundledDataSources();
    return;
  }
  ensureBundledDataSources();
}

export function ensureBundledDataSources() {
  ensureTable();
  const port = process.env.PORT || 3780;
  const base = `http://127.0.0.1:${port}/api/mock-biz`;
  const seeds = [
    {
      id: 'project-detail',
      name: '项目详情',
      description: '按 projectId 查询项目进度/风险/任务（演示指向 mock-biz）',
      kind: 'project_detail',
      method: 'GET',
      urlTemplate: `${base}/projects/{projectId}`,
    },
    {
      id: 'project-list',
      name: '项目列表',
      description: '项目列表（演示指向 mock-biz）',
      kind: 'project_list',
      method: 'GET',
      urlTemplate: `${base}/projects`,
    },
  ];
  for (const s of seeds) {
    if (getDataSource(s.id)) continue;
    saveDataSource(s);
  }
}

export { ensureTable as ensureDataSourceTable };
