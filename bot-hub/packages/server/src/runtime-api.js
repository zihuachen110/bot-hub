/**
 * Runtime API 进程 — 对话、Embed 宿主调用、公开应用配置
 * 与 Admin 分离，重负载（模型/MCP/RAG）不影响管理台。
 */
import './preload-env.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { findApp, listEnabledPlugins } from './apps.js';
import { chat } from './chat.js';
import { extractAppKey, verifyAppSecret } from './auth.js';
import { checkRateLimit } from './ratelimit.js';
import { log } from './log.js';
import { handleMockBiz } from './mock-biz.js';
import { PROJECT_HTTP, pingProjectService } from './project-service.js';
import { chatStream } from './stream.js';
import { dataMode } from '../../plugins/datasource.js';
import { closeAllMcp } from './mcp/pool.js';
import { embeddingsEnabled } from './kb/repo.js';
import { embedConfig } from './kb/embed.js';
import { connectDb } from './bootstrap-data.js';
import { send, readJson, corsHeaders } from './http-utils.js';
import { RUNTIME_API_PORT, validatePorts } from './ports.js';

connectDb();
validatePorts();

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;
  const requestId = req.headers['x-request-id'] || randomUUID();

  if (req.method === 'OPTIONS') {
    send(res, req, 204, '');
    return;
  }

  try {
    if (pathname === '/api/health') {
      const projectOk = await pingProjectService();
      send(res, req, 200, {
        ok: true,
        service: 'bot-hub-runtime',
        port: RUNTIME_API_PORT,
        mockAllowed: process.env.BOT_HUB_ALLOW_MOCK !== 'false',
        dataMode: dataMode(),
        projectService: projectOk,
        projectHttp: PROJECT_HTTP,
        rag: {
          retrieval: embeddingsEnabled() ? 'hybrid' : 'bm25',
          embeddings: embeddingsEnabled(),
          embedModel: embeddingsEnabled() ? embedConfig().model : null,
        },
      });
      return;
    }

    if (await handleMockBiz(pathname, url, send, res, req)) {
      return;
    }

    const appMatch = pathname.match(/^\/api\/apps\/([^/]+)$/);
    if (appMatch && req.method === 'GET') {
      const appId = decodeURIComponent(appMatch[1]);
      const app = findApp(appId);
      if (!app) {
        send(res, req, 404, { error: `应用不存在: ${appId}` });
        return;
      }
      const plugins = listEnabledPlugins(app).map((p) => p.manifest);
      send(res, req, 200, { ...app, plugins });
      return;
    }

    if ((pathname === '/api/chat' || pathname === '/api/chat/stream') && req.method === 'POST') {
      const body = await readJson(req);
      const appId = body.appId;
      if (!appId) {
        send(res, req, 400, { error: '缺少 appId' });
        return;
      }

      const app = findApp(appId, { includeSecret: true });
      if (!app) {
        send(res, req, 404, { error: `应用不存在: ${appId}` });
        return;
      }

      const key = extractAppKey(req) || body.appSecret || body.secret || '';
      if (!verifyAppSecret(app, key)) {
        send(res, req, 401, { error: '无效的应用密钥，请设置 X-Bot-Hub-Key 或 BotHubConfig.appSecret' });
        return;
      }

      const rl = checkRateLimit(appId);
      if (!rl.ok) {
        send(res, req, 429, { error: '请求过于频繁', retryAfterSec: rl.retryAfterSec }, {
          'Retry-After': String(rl.retryAfterSec || 60),
        });
        return;
      }

      if (pathname === '/api/chat/stream') {
        await chatStream(chat, { ...body, requestId }, res, req, corsHeaders);
        return;
      }

      const result = await chat({ ...body, requestId });
      send(res, req, 200, result);
      return;
    }

    if (pathname === '/health') {
      send(res, req, 200, { ok: true, service: 'bot-hub-runtime-api', port: RUNTIME_API_PORT });
      return;
    }

    send(res, req, 404, { error: 'Not Found', path: pathname });
  } catch (err) {
    log.error('runtime_request_error', { requestId, path: pathname, error: err.message || String(err) });
    if (!res.headersSent) {
      send(res, req, 500, { error: err.message || 'Internal Error', requestId });
    }
  }
});

server.listen(RUNTIME_API_PORT, '127.0.0.1', () => {
  log.info('runtime_api_start', { port: RUNTIME_API_PORT });
  console.log(`Runtime API 已启动: http://127.0.0.1:${RUNTIME_API_PORT} （仅本机，经 Gateway 3780 对外）`);
});

async function shutdown() {
  await closeAllMcp();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (err) => {
  log.error('uncaught_exception', { service: 'runtime-api', error: err.message || String(err) });
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  const error = reason instanceof Error ? reason.message : String(reason);
  log.error('unhandled_rejection', { service: 'runtime-api', error });
});
