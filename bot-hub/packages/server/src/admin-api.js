/**
 * Admin API 进程 — 管理台登录、配置 CRUD、MCP/Skills/KB 管理
 * 与 Runtime 分离，避免聊天/MCP 拖死登录。
 */
import './preload-env.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { findApp, listPluginsMeta, loadApps, saveApps } from './apps.js';
import { recentAudits, usageStats } from './store.js';
import { loginAdmin, verifyAdminToken } from './auth.js';
import { log } from './log.js';
import { projectFetch } from './project-service.js';
import {
  listGlobalMcpServersForDisplay,
  listToolsForApp,
  listMcpCatalog,
  allServersAsApp,
  saveGlobalMcpServers,
  closeAllMcp,
} from './mcp/pool.js';
import {
  listSkills,
  getSkill,
  saveSkillFromMarkdown,
  deleteSkill,
  readSkillRaw,
  importSkillsFromMarkdownList,
} from './skills/repo.js';
import {
  listKnowledgeBases,
  getKnowledgeBase,
  saveKnowledgeBase,
  deleteKnowledgeBase,
  getDocument,
  upsertDocument,
  ingestUploadedFile,
  deleteDocument,
  retrieve,
  embeddingsEnabled,
} from './kb/repo.js';
import { parseMultipart, readRequestBody } from './kb/multipart.js';
import { MAX_UPLOAD_BYTES, supportedUpload } from './kb/parse.js';
import {
  listDataSources,
  getDataSource,
  saveDataSource,
  deleteDataSource,
  executeDataSource,
} from './datasources/repo.js';
import { bootstrapData } from './bootstrap-data.js';
import { send, readJson, requireAdmin } from './http-utils.js';
import { ADMIN_API_PORT, validatePorts } from './ports.js';

await bootstrapData();
validatePorts();

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;
  const requestId = req.headers['x-request-id'] || randomUUID();

  if (req.method === 'OPTIONS') {
    send(res, req, 204, '');
    return;
  }

  const admin = () => requireAdmin(req, res, verifyAdminToken);

  try {
    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const body = await readJson(req);
      const result = loginAdmin(body.username, body.password);
      if (!result) {
        send(res, req, 401, { error: '用户名或密码错误' });
        return;
      }
      log.info('admin_login', { requestId, user: body.username });
      send(res, req, 200, result);
      return;
    }

    if (pathname === '/api/plugins' && req.method === 'GET') {
      if (!admin()) return;
      send(res, req, 200, { plugins: listPluginsMeta() });
      return;
    }

    if (pathname === '/api/apps' && req.method === 'GET') {
      if (!admin()) return;
      send(res, req, 200, { apps: loadApps(true) });
      return;
    }

    if (pathname === '/api/apps' && req.method === 'PUT') {
      if (!admin()) return;
      const body = await readJson(req);
      const apps = saveApps(body.apps || body);
      log.info('apps_saved', { requestId, count: apps.length });
      send(res, req, 200, { apps: loadApps(true) });
      return;
    }

    if (pathname === '/api/audit' && req.method === 'GET') {
      if (!admin()) return;
      const limit = Number(url.searchParams.get('limit') || 50);
      send(res, req, 200, { logs: recentAudits(Math.min(limit, 200)) });
      return;
    }

    if (pathname === '/api/projects' && req.method === 'GET') {
      if (!admin()) return;
      const r = await projectFetch('/projects');
      send(res, req, r.status, r.data);
      return;
    }

    if (pathname === '/api/projects' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const r = await projectFetch('/projects', { method: 'POST', body });
      send(res, req, r.status, r.data);
      return;
    }

    const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      if (!admin()) return;
      const id = decodeURIComponent(projectMatch[1]);
      const rel = `/projects/${encodeURIComponent(id)}`;
      if (req.method === 'GET') {
        const r = await projectFetch(rel);
        send(res, req, r.status, r.data);
        return;
      }
      if (req.method === 'PUT') {
        const body = await readJson(req);
        const r = await projectFetch(rel, { method: 'PUT', body });
        send(res, req, r.status, r.data);
        return;
      }
      if (req.method === 'DELETE') {
        const r = await projectFetch(rel, { method: 'DELETE' });
        send(res, req, r.status, r.data);
        return;
      }
    }

    if (pathname === '/api/stats' && req.method === 'GET') {
      if (!admin()) return;
      const limit = Number(url.searchParams.get('limit') || 500);
      send(res, req, 200, usageStats(Math.min(limit, 2000)));
      return;
    }

    if (pathname === '/api/mcp/servers' && req.method === 'GET') {
      if (!admin()) return;
      send(res, req, 200, { servers: listGlobalMcpServersForDisplay() });
      return;
    }

    if (pathname === '/api/mcp/servers' && req.method === 'PUT') {
      if (!admin()) return;
      const body = await readJson(req);
      saveGlobalMcpServers(body);
      await closeAllMcp();
      send(res, req, 200, { servers: listGlobalMcpServersForDisplay() });
      return;
    }

    if (pathname === '/api/mcp/catalog' && req.method === 'GET') {
      if (!admin()) return;
      const appId = url.searchParams.get('appId') || '';
      const app = appId
        ? findApp(appId, { includeSecret: true }) || { id: appId, mcpServers: { demo: true } }
        : allServersAsApp();
      const catalog = await listMcpCatalog(app);
      send(res, req, 200, { appId: appId || null, ...catalog });
      return;
    }

    if (pathname === '/api/mcp/tools' && req.method === 'GET') {
      if (!admin()) return;
      const appId = url.searchParams.get('appId') || '';
      const app = appId
        ? findApp(appId, { includeSecret: true }) || { id: appId, mcpServers: { demo: true } }
        : allServersAsApp();
      const tools = await listToolsForApp(app);
      send(res, req, 200, { appId: appId || null, tools });
      return;
    }

    if (pathname === '/api/skills/sync-from-mcp' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const appId = body.appId || url.searchParams.get('appId') || '';
      const app = appId
        ? findApp(appId, { includeSecret: true }) || { id: appId, mcpServers: { demo: true } }
        : allServersAsApp();
      const catalog = await listMcpCatalog(app);
      const skills = importSkillsFromMarkdownList(catalog.skills);
      log.info('skills_synced_from_mcp', { requestId, count: skills.length });
      send(res, req, 200, { skills, count: skills.length });
      return;
    }

    if (pathname === '/api/skills' && req.method === 'GET') {
      if (!admin()) return;
      const withBody = url.searchParams.get('body') === '1';
      send(res, req, 200, { skills: listSkills({ includeBody: withBody }) });
      return;
    }

    if (pathname === '/api/skills' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const markdown = body.markdown || body.content || body.raw;
      if (!markdown) {
        send(res, req, 400, { error: '请提供 markdown（SKILL.md 全文）' });
        return;
      }
      const skill = saveSkillFromMarkdown(markdown, { fallbackName: body.name });
      log.info('skill_saved', { requestId, id: skill.id });
      send(res, req, 200, { skill });
      return;
    }

    if (pathname === '/api/kb' && req.method === 'GET') {
      if (!admin()) return;
      send(res, req, 200, { knowledgeBases: listKnowledgeBases() });
      return;
    }

    if (pathname === '/api/datasources' && req.method === 'GET') {
      if (!admin()) return;
      send(res, req, 200, { dataSources: listDataSources() });
      return;
    }

    if (pathname === '/api/datasources' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const ds = saveDataSource(body);
      log.info('datasource_saved', { requestId, id: ds.id });
      send(res, req, 200, { dataSource: ds });
      return;
    }

    if (pathname === '/api/datasources/test' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      let runtime = null;
      if (body.id) {
        runtime = getDataSource(body.id);
        if (!runtime) {
          send(res, req, 404, { error: `数据源不存在: ${body.id}` });
          return;
        }
      } else {
        const urlTemplate = body.urlTemplate || body.url_template;
        if (!urlTemplate) {
          send(res, req, 400, { error: '请提供 id 或 urlTemplate' });
          return;
        }
        runtime = {
          id: 'tmp',
          name: body.name || 'tmp',
          kind: body.kind || 'generic',
          method: (body.method || 'GET').toUpperCase(),
          urlTemplate,
          timeoutMs: Number(body.timeoutMs || 8000),
        };
      }
      try {
        const result = await executeDataSource(runtime, {
          context: body.context || { projectId: '88' },
          user: body.user || { id: 'admin', name: 'admin' },
          vars: body.vars || {},
          body: body.body,
        });
        send(res, req, 200, { result });
      } catch (err) {
        send(res, req, 400, { error: err.message || String(err) });
      }
      return;
    }

    const dsMatch = pathname.match(/^\/api\/datasources\/([^/]+)$/);
    if (dsMatch) {
      const dsId = decodeURIComponent(dsMatch[1]);
      if (dsId === 'test') {
        send(res, req, 404, { error: 'Not Found' });
        return;
      }
      if (req.method === 'GET') {
        if (!admin()) return;
        const ds = getDataSource(dsId);
        if (!ds) {
          send(res, req, 404, { error: `数据源不存在: ${dsId}` });
          return;
        }
        send(res, req, 200, { dataSource: ds });
        return;
      }
      if (req.method === 'PUT') {
        if (!admin()) return;
        const body = await readJson(req);
        const ds = saveDataSource({ ...body, id: dsId });
        send(res, req, 200, { dataSource: ds });
        return;
      }
      if (req.method === 'DELETE') {
        if (!admin()) return;
        if (!deleteDataSource(dsId)) {
          send(res, req, 404, { error: `数据源不存在: ${dsId}` });
          return;
        }
        log.info('datasource_deleted', { requestId, id: dsId });
        send(res, req, 200, { ok: true, id: dsId });
        return;
      }
    }

    if (pathname === '/api/kb' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const kb = saveKnowledgeBase({
        id: body.id,
        name: body.name,
        description: body.description || '',
      });
      log.info('kb_saved', { requestId, id: kb.id });
      send(res, req, 200, { knowledgeBase: kb });
      return;
    }

    if (pathname === '/api/kb/retrieve' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const hits = await retrieve({
        kbIds: body.kbIds || (body.kbId ? [body.kbId] : []),
        query: body.query || body.q || '',
        topK: Number(body.topK || 4),
      });
      send(res, req, 200, { hits, mode: hits[0]?.mode || (embeddingsEnabled() ? 'hybrid' : 'bm25') });
      return;
    }

    if (pathname === '/api/kb/documents/upload' && req.method === 'POST') {
      if (!admin()) return;
      const ctype = req.headers['content-type'] || '';
      if (!/multipart\/form-data/i.test(ctype)) {
        send(res, req, 400, { error: '请使用 multipart/form-data 上传文件' });
        return;
      }
      let parsed;
      try {
        const raw = await readRequestBody(req, MAX_UPLOAD_BYTES);
        parsed = parseMultipart(raw, ctype);
      } catch (err) {
        send(res, req, err.code === 'LIMIT' ? 413 : 400, { error: err.message || '上传解析失败' });
        return;
      }
      const file = parsed.files.find((f) => f.fieldName === 'file') || parsed.files[0];
      if (!file) {
        send(res, req, 400, { error: '请选择文件（字段名 file）' });
        return;
      }
      if (!supportedUpload(file.filename, file.mime)) {
        send(res, req, 400, { error: '仅支持 txt / md / pdf / docx / html / csv / json' });
        return;
      }
      const kbId = parsed.fields.kbId || parsed.fields.kb_id;
      if (!kbId) {
        send(res, req, 400, { error: '缺少 kbId' });
        return;
      }
      const doc = await ingestUploadedFile({
        kbId,
        id: parsed.fields.id || undefined,
        title: parsed.fields.title || '',
        filename: file.filename,
        mime: file.mime,
        buffer: file.buffer,
      });
      log.info('kb_doc_uploaded', { requestId, id: doc.id, kbId: doc.kbId, file: file.filename });
      send(res, req, 200, { document: doc });
      return;
    }

    if (pathname === '/api/kb/documents' && req.method === 'POST') {
      if (!admin()) return;
      const body = await readJson(req);
      const doc = await upsertDocument({
        kbId: body.kbId,
        id: body.id,
        title: body.title,
        content: body.content || body.markdown || '',
        sourceName: body.sourceName || '',
        mime: body.mime || 'text/plain',
      });
      log.info('kb_doc_saved', { requestId, id: doc.id, kbId: doc.kbId });
      send(res, req, 200, { document: doc });
      return;
    }

    const kbDocMatch = pathname.match(/^\/api\/kb\/documents\/([^/]+)$/);
    if (kbDocMatch) {
      const docId = decodeURIComponent(kbDocMatch[1]);
      if (req.method === 'GET') {
        if (!admin()) return;
        const doc = getDocument(docId);
        if (!doc) {
          send(res, req, 404, { error: `文档不存在: ${docId}` });
          return;
        }
        send(res, req, 200, { document: doc });
        return;
      }
      if (req.method === 'PUT') {
        if (!admin()) return;
        const body = await readJson(req);
        const existing = getDocument(docId);
        if (!existing) {
          send(res, req, 404, { error: `文档不存在: ${docId}` });
          return;
        }
        const doc = await upsertDocument({
          kbId: body.kbId || existing.kbId,
          id: docId,
          title: body.title || existing.title,
          content: body.content ?? body.markdown ?? existing.content,
        });
        send(res, req, 200, { document: doc });
        return;
      }
      if (req.method === 'DELETE') {
        if (!admin()) return;
        if (!deleteDocument(docId)) {
          send(res, req, 404, { error: `文档不存在: ${docId}` });
          return;
        }
        log.info('kb_doc_deleted', { requestId, id: docId });
        send(res, req, 200, { ok: true, id: docId });
        return;
      }
    }

    const kbMatch = pathname.match(/^\/api\/kb\/([^/]+)$/);
    if (kbMatch) {
      const kbId = decodeURIComponent(kbMatch[1]);
      if (kbId === 'documents' || kbId === 'retrieve') {
        send(res, req, 404, { error: 'Not Found', path: pathname });
        return;
      }
      if (req.method === 'GET') {
        if (!admin()) return;
        const kb = getKnowledgeBase(kbId);
        if (!kb) {
          send(res, req, 404, { error: `知识库不存在: ${kbId}` });
          return;
        }
        send(res, req, 200, { knowledgeBase: kb });
        return;
      }
      if (req.method === 'PUT') {
        if (!admin()) return;
        const body = await readJson(req);
        const kb = saveKnowledgeBase({
          id: kbId,
          name: body.name || kbId,
          description: body.description || '',
        });
        send(res, req, 200, { knowledgeBase: kb });
        return;
      }
      if (req.method === 'DELETE') {
        if (!admin()) return;
        if (!deleteKnowledgeBase(kbId)) {
          send(res, req, 404, { error: `知识库不存在: ${kbId}` });
          return;
        }
        log.info('kb_deleted', { requestId, id: kbId });
        send(res, req, 200, { ok: true, id: kbId });
        return;
      }
    }

    const skillMatch = pathname.match(/^\/api\/skills\/([^/]+)(\/raw)?$/);
    if (skillMatch) {
      const skillId = decodeURIComponent(skillMatch[1]);
      const isRaw = Boolean(skillMatch[2]);

      if (req.method === 'GET') {
        if (!admin()) return;
        if (isRaw) {
          const raw = readSkillRaw(skillId);
          if (raw == null) {
            send(res, req, 404, { error: `Skill 不存在: ${skillId}` });
            return;
          }
          send(res, req, 200, raw, { 'Content-Type': 'text/markdown; charset=utf-8' });
          return;
        }
        const skill = getSkill(skillId, { includeBody: true });
        if (!skill) {
          send(res, req, 404, { error: `Skill 不存在: ${skillId}` });
          return;
        }
        send(res, req, 200, { skill });
        return;
      }

      if (req.method === 'PUT' && !isRaw) {
        if (!admin()) return;
        const body = await readJson(req);
        const markdown = body.markdown || body.content || body.raw;
        if (!markdown) {
          send(res, req, 400, { error: '请提供 markdown' });
          return;
        }
        const parsedName = (markdown.match(/^---[\s\S]*?name:\s*([^\n]+)/) || [])[1]?.trim();
        const skill = saveSkillFromMarkdown(markdown, { fallbackName: body.name || skillId });
        if (skill.id !== skillId && parsedName && parsedName.toLowerCase() !== skillId) {
          if (getSkill(skillId)) deleteSkill(skillId);
        }
        log.info('skill_updated', { requestId, id: skill.id });
        send(res, req, 200, { skill });
        return;
      }

      if (req.method === 'DELETE' && !isRaw) {
        if (!admin()) return;
        if (!deleteSkill(skillId)) {
          send(res, req, 404, { error: `Skill 不存在: ${skillId}` });
          return;
        }
        log.info('skill_deleted', { requestId, id: skillId });
        send(res, req, 200, { ok: true, id: skillId });
        return;
      }
    }

    if (pathname === '/health' || pathname === '/api/health') {
      send(res, req, 200, { ok: true, service: 'bot-hub-admin-api', port: ADMIN_API_PORT });
      return;
    }

    send(res, req, 404, { error: 'Not Found', path: pathname });
  } catch (err) {
    log.error('admin_request_error', { requestId, path: pathname, error: err.message || String(err) });
    send(res, req, 500, { error: err.message || 'Internal Error', requestId });
  }
});

server.listen(ADMIN_API_PORT, '127.0.0.1', () => {
  log.info('admin_api_start', { port: ADMIN_API_PORT });
  console.log(`Admin API 已启动: http://127.0.0.1:${ADMIN_API_PORT} （仅本机，经 Gateway 3780 对外）`);
});

async function shutdown() {
  await closeAllMcp();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (err) => {
  log.error('uncaught_exception', { service: 'admin-api', error: err.message || String(err) });
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  const error = reason instanceof Error ? reason.message : String(reason);
  log.error('unhandled_rejection', { service: 'admin-api', error });
});
