/**
 * 契约兼容的业务项目 API：转发到 Python SQLite 服务
 */
import { projectFetch } from './project-service.js';

export async function handleMockBiz(pathname, url, send, res, req) {
  if (!pathname.startsWith('/api/mock-biz')) return false;

  if (pathname === '/api/mock-biz/projects' && req.method === 'GET') {
    try {
      const r = await projectFetch('/projects');
      if (!r.ok) {
        send(res, req, r.status || 502, r.data || { error: '项目管理服务不可用' });
        return true;
      }
      send(res, req, 200, r.data?.projects || []);
    } catch (err) {
      send(res, req, 502, { error: err.message || '项目管理服务不可用' });
    }
    return true;
  }

  const projectMatch = pathname.match(/^\/api\/mock-biz\/projects\/([^/]+)$/);
  if (projectMatch && req.method === 'GET') {
    const id = decodeURIComponent(projectMatch[1]);
    try {
      const r = await projectFetch(`/projects/${encodeURIComponent(id)}`);
      if (!r.ok) {
        send(res, req, r.status || 404, r.data || { error: `项目不存在: ${id}` });
        return true;
      }
      send(res, req, 200, r.data);
    } catch (err) {
      send(res, req, 502, { error: err.message || '项目管理服务不可用' });
    }
    return true;
  }

  send(res, req, 404, { error: 'Mock biz Not Found', path: pathname });
  return true;
}
