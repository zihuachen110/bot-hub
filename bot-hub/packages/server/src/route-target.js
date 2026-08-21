/**
 * Gateway 路由：决定 /api 请求转发到 Admin 还是 Runtime 进程
 */
export function apiTarget(pathname, method = 'GET') {
  if (pathname === '/api/health') return 'runtime';
  if (pathname.startsWith('/api/mock-biz')) return 'runtime';
  if (pathname === '/api/chat' || pathname === '/api/chat/stream') return 'runtime';
  if (method === 'GET' && /^\/api\/apps\/[^/]+$/.test(pathname)) return 'runtime';
  if (pathname.startsWith('/api/')) return 'admin';
  return null;
}
