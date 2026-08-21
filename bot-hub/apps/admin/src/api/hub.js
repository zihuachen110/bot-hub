import { request } from './http';

export function fetchApps() {
  return request('/api/apps');
}

export function saveApps(apps) {
  return request('/api/apps', {
    method: 'PUT',
    body: JSON.stringify({ apps }),
  });
}

export function fetchPlugins() {
  return request('/api/plugins');
}

export function fetchMcpServers() {
  return request('/api/mcp/servers');
}

export function saveMcpServers(servers) {
  const body =
    servers && typeof servers === 'object' && (servers.mcpServers || servers.servers)
      ? servers
      : { mcpServers: servers };
  return request('/api/mcp/servers', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function fetchMcpTools(appId) {
  const q = appId ? `?appId=${encodeURIComponent(appId)}` : '';
  return request(`/api/mcp/tools${q}`);
}

export function fetchMcpCatalog(appId) {
  const q = appId ? `?appId=${encodeURIComponent(appId)}` : '';
  return request(`/api/mcp/catalog${q}`);
}

export function syncSkillsFromMcp(appId) {
  return request('/api/skills/sync-from-mcp', {
    method: 'POST',
    body: JSON.stringify(appId ? { appId } : {}),
  });
}

export function fetchAudit(limit = 50) {
  return request(`/api/audit?limit=${limit}`);
}

export function fetchStats(limit = 500) {
  return request(`/api/stats?limit=${limit}`);
}

export function fetchHealth() {
  return fetch('/api/health').then((r) => r.json());
}

export function fetchSkills(includeBody = false) {
  const q = includeBody ? '?body=1' : '';
  return request(`/api/skills${q}`);
}

export function fetchSkill(id) {
  return request(`/api/skills/${encodeURIComponent(id)}`);
}

export function fetchSkillRaw(id) {
  return request(`/api/skills/${encodeURIComponent(id)}/raw`, {
    rawText: true,
  });
}

export function createSkill(markdown, name) {
  return request('/api/skills', {
    method: 'POST',
    body: JSON.stringify({ markdown, name }),
  });
}

export function updateSkill(id, markdown) {
  return request(`/api/skills/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ markdown }),
  });
}

export function deleteSkill(id) {
  return request(`/api/skills/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchKnowledgeBases() {
  return request('/api/kb');
}

export function fetchKnowledgeBase(id) {
  return request(`/api/kb/${encodeURIComponent(id)}`);
}

export function createKnowledgeBase(payload) {
  return request('/api/kb', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateKnowledgeBase(id, payload) {
  return request(`/api/kb/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteKnowledgeBase(id) {
  return request(`/api/kb/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchDocument(id) {
  return request(`/api/kb/documents/${encodeURIComponent(id)}`);
}

export function saveDocument(payload) {
  return request('/api/kb/documents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDocument(id, payload) {
  return request(`/api/kb/documents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteDocument(id) {
  return request(`/api/kb/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function retrieveKnowledge(payload) {
  return request('/api/kb/retrieve', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function uploadDocument(kbId, file, extra = {}) {
  const body = new FormData();
  body.append('kbId', kbId);
  body.append('file', file);
  if (extra.title) body.append('title', extra.title);
  if (extra.id) body.append('id', extra.id);
  return request('/api/kb/documents/upload', {
    method: 'POST',
    body,
  });
}

export function fetchDataSources() {
  return request('/api/datasources');
}

export function createDataSource(payload) {
  return request('/api/datasources', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDataSource(id, payload) {
  return request(`/api/datasources/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteDataSource(id) {
  return request(`/api/datasources/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function testDataSource(payload) {
  return request('/api/datasources/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
