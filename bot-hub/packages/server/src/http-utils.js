import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { corsOriginAllowed } from './auth.js';

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function corsHeaders(req) {
  const origin = req.headers.origin;
  const allowed = corsOriginAllowed(origin);
  const headers = {
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Bot-Hub-Key',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  };
  if (allowed) headers['Access-Control-Allow-Origin'] = allowed;
  return headers;
}

export function send(res, req, status, body, extraHeaders = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    ...corsHeaders(req),
    ...extraHeaders,
  });
  res.end(payload);
}

export function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function safeJoin(base, reqPath) {
  const cleaned = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(base, cleaned);
  if (!full.startsWith(base)) return null;
  return full;
}

export function serveFile(res, req, filePath) {
  if (!filePath || !existsSync(filePath)) {
    send(res, req, 404, { error: 'Not Found' });
    return;
  }
  const ext = path.extname(filePath);
  const data = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    ...corsHeaders(req),
  });
  res.end(data);
}

export function requireAdmin(req, res, verifyAdminToken) {
  if (!verifyAdminToken(req.headers.authorization || '')) {
    send(res, req, 401, { error: '未登录或令牌无效，请先 POST /api/admin/login' });
    return false;
  }
  return true;
}
