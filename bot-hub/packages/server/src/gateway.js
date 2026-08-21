/**
 * Gateway — 静态资源 + /api 反向代理（3780 对外唯一入口）
 * 不含 SQLite / MCP / 模型调用，进程极轻，不易卡死。
 */
import './preload-env.js';
import { createServer, request as httpRequest } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { log } from './log.js';
import { PROJECT_HTTP } from './project-service.js';
import { DOC_GEN_HTTP } from './doc-gen-service.js';
import { apiTarget } from './route-target.js';
import { send, serveFile, safeJoin, corsHeaders } from './http-utils.js';
import {
  GATEWAY_PORT,
  ADMIN_API_HTTP,
  RUNTIME_API_HTTP,
  validatePorts,
} from './ports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');

validatePorts();

function proxyTo(req, res, targetBase) {
  const incoming = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const target = new URL(incoming.pathname + incoming.search, targetBase);
  const chunks = [];

  req.on('data', (c) => chunks.push(c));
  req.on('error', (err) => {
    log.error('gateway_proxy_read_error', { target: targetBase, error: err.message });
    if (!res.headersSent) send(res, req, 400, { error: '请求体读取失败' });
  });

  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const headers = { ...req.headers, host: target.host };
    delete headers.connection;
    delete headers['transfer-encoding'];
    if (body.length) headers['content-length'] = String(body.length);

    const upstream = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        // 上游已带 CORS；Gateway 再叠一层会导致
        // Access-Control-Allow-Origin 变成 "a, a"，浏览器直接拒跨域（3781→3780）
        const outHeaders = { ...proxyRes.headers };
        for (const key of Object.keys(outHeaders)) {
          if (key.toLowerCase().startsWith('access-control-')) delete outHeaders[key];
        }
        Object.assign(outHeaders, corsHeaders(req));
        res.writeHead(proxyRes.statusCode || 502, outHeaders);
        proxyRes.pipe(res);
      }
    );

    upstream.on('error', (err) => {
      log.error('gateway_proxy_error', { target: targetBase, error: err.message });
      if (!res.headersSent) {
        send(res, req, 502, { error: '后端服务不可用，请确认 Admin/Runtime API 已启动' });
      } else {
        res.end();
      }
    });

    if (body.length) upstream.write(body);
    upstream.end();
  });
}

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    send(res, req, 204, '');
    return;
  }

  if (pathname === '/embed.js') {
    serveFile(res, req, path.join(ROOT, 'packages/embed/embed.js'));
    return;
  }

  if (pathname.startsWith('/embed/')) {
    const name = pathname.slice('/embed/'.length);
    serveFile(res, req, safeJoin(path.join(ROOT, 'packages/embed'), name));
    return;
  }

  const ADMIN_DIST = path.join(ROOT, 'apps/admin/dist');
  if (pathname === '/' || pathname === '/admin') {
    res.writeHead(302, { Location: '/admin/', ...corsHeaders(req) });
    res.end();
    return;
  }
  if (pathname.startsWith('/admin/')) {
    const rel = pathname.slice('/admin/'.length) || 'index.html';
    const file = safeJoin(ADMIN_DIST, rel);
    if (file && existsSync(file)) {
      serveFile(res, req, file);
      return;
    }
    serveFile(res, req, path.join(ADMIN_DIST, 'index.html'));
    return;
  }

  if (pathname === '/demo/mcp.html' || pathname === '/demo/mcp') {
    res.writeHead(302, { Location: `${PROJECT_HTTP}/`, ...corsHeaders(req) });
    res.end();
    return;
  }

  if (pathname.startsWith('/demo/')) {
    const name = pathname.slice('/demo/'.length) || 'release.html';
    serveFile(res, req, safeJoin(path.join(ROOT, 'apps/web-demo'), name));
    return;
  }

  const target = apiTarget(pathname, req.method || 'GET');
  if (target === 'admin') {
    proxyTo(req, res, ADMIN_API_HTTP);
    return;
  }
  if (target === 'runtime') {
    proxyTo(req, res, RUNTIME_API_HTTP);
    return;
  }

  send(res, req, 404, { error: 'Not Found', path: pathname });
});

server.listen(GATEWAY_PORT, () => {
  log.info('gateway_start', {
    port: GATEWAY_PORT,
    adminApi: ADMIN_API_HTTP,
    runtimeApi: RUNTIME_API_HTTP,
  });
  const hasKey = !!(process.env.BOT_HUB_API_KEY || process.env.OPENAI_API_KEY);
  const allowMock = process.env.BOT_HUB_ALLOW_MOCK !== 'false';
  console.log(`\nBot Hub Gateway: http://localhost:${GATEWAY_PORT}`);
  console.log(`   控制台:     http://localhost:${GATEWAY_PORT}/admin/`);
  console.log(`   Admin API:  ${ADMIN_API_HTTP}`);
  console.log(`   Runtime:    ${RUNTIME_API_HTTP}`);
  console.log(`   项目台:     ${PROJECT_HTTP}/`);
  console.log(`   文档生成:   ${DOC_GEN_HTTP}/`);
  console.log(`   模型:       ${hasKey ? 'API Key 已配置' : allowMock ? 'Mock' : '未配置'}`);
  console.log(`   管理账号:   ${process.env.BOT_HUB_ADMIN_USER || 'admin'} / ${process.env.BOT_HUB_ADMIN_PASS || 'admin'}\n`);
});

process.on('uncaughtException', (err) => {
  log.error('uncaught_exception', { service: 'gateway', error: err.message || String(err) });
  process.exit(1);
});
