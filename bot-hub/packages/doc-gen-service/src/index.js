/**
 * 文档生成 MCP HTTP 服务
 * - POST /mcp  JSON-RPC（Streamable HTTP 兼容）
 * - GET  /files/:name  下载生成文件
 * - GET  /health
 *
 * 默认端口 3782。可由 Bot Hub 自动拉起。
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRpc, setDocGenContext } from './mcp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = process.env.DOC_GEN_OUTPUT_DIR || path.join(ROOT, 'output');
const HOST = process.env.BOT_HUB_DOC_GEN_HOST || '127.0.0.1';
const PORT = Number(process.env.BOT_HUB_DOC_GEN_PORT || 3782);
const PUBLIC_BASE = (
  process.env.BOT_HUB_DOC_GEN_HTTP || `http://${HOST}:${PORT}`
).replace(/\/$/, '');

if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true });
setDocGenContext({ outputDir: OUTPUT_DIR, publicBase: PUBLIC_BASE });

function corsHeaders(req) {
  const origin = req.headers.origin || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, mcp-session-id, mcp-protocol-version',
    'Access-Control-Expose-Headers': 'mcp-session-id',
    Vary: 'Origin',
  };
}

function sendJson(res, req, status, body, extraHeaders = {}) {
  const raw = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(raw.length),
    'Cache-Control': 'no-store',
    ...corsHeaders(req),
    ...extraHeaders,
  });
  res.end(raw);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8') || '{}';
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function safeFile(name) {
  const base = path.basename(String(name || ''));
  if (!base || base.includes('..') || base !== String(name || '').replace(/^\/+/, '')) {
    return null;
  }
  if (!/\.(pptx|xlsx|docx)$/i.test(base)) return null;
  const full = path.join(OUTPUT_DIR, base);
  const resolved = path.resolve(full);
  if (!resolved.startsWith(path.resolve(OUTPUT_DIR))) return null;
  if (!existsSync(resolved)) return null;
  return { filename: base, full: resolved };
}

const MIME = {
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

async function handleMcp(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }
  if (req.method === 'GET') {
    res.writeHead(405, { Allow: 'POST, DELETE, OPTIONS', ...corsHeaders(req) });
    res.end();
    return;
  }
  if (req.method === 'DELETE') {
    res.writeHead(200, corsHeaders(req));
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, corsHeaders(req));
    res.end();
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    sendJson(res, req, 400, {
      jsonrpc: '2.0',
      error: { code: -32700, message: `JSON 无效: ${err.message}` },
    });
    return;
  }

  const headers = { 'mcp-session-id': 'doc-gen' };

  if (Array.isArray(body)) {
    const replies = [];
    for (const item of body) {
      if (item && typeof item === 'object') {
        const out = await handleRpc(item);
        if (out) replies.push(out);
      }
    }
    if (!replies.length) {
      res.writeHead(202, corsHeaders(req));
      res.end();
      return;
    }
    sendJson(res, req, 200, replies, headers);
    return;
  }

  const out = await handleRpc(body && typeof body === 'object' ? body : {});
  if (out == null) {
    res.writeHead(202, corsHeaders(req));
    res.end();
    return;
  }
  sendJson(res, req, 200, out, headers);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  if (pathname === '/health') {
    sendJson(res, req, 200, { ok: true, service: 'doc-gen', port: PORT });
    return;
  }

  if (pathname === '/mcp') {
    await handleMcp(req, res);
    return;
  }

  if (pathname.startsWith('/files/')) {
    const name = pathname.slice('/files/'.length);
    const hit = safeFile(name);
    if (!hit) {
      sendJson(res, req, 404, { error: 'file not found' });
      return;
    }
    const data = readFileSync(hit.full);
    const ext = path.extname(hit.filename).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': String(data.length),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(hit.filename)}`,
      'Cache-Control': 'no-store',
      ...corsHeaders(req),
    });
    res.end(data);
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    sendJson(res, req, 200, {
      service: 'bot-hub-doc-gen-mcp',
      mcp: `${PUBLIC_BASE}/mcp`,
      health: `${PUBLIC_BASE}/health`,
      files: `${PUBLIC_BASE}/files/{filename}`,
      capabilities: ['pptx', 'xlsx(planned)', 'docx(planned)'],
    });
    return;
  }

  sendJson(res, req, 404, { error: 'Not Found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[doc-gen] MCP http://${HOST}:${PORT}/mcp`);
  console.log(`[doc-gen] files ${PUBLIC_BASE}/files/`);
  console.log(`[doc-gen] output ${OUTPUT_DIR}`);
});
