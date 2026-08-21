/**
 * 管理台登录 + 应用密钥校验
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const adminUser = () => process.env.BOT_HUB_ADMIN_USER || 'admin';
const adminPass = () => process.env.BOT_HUB_ADMIN_PASS || 'admin';

/** @type {Map<string, { exp: number }>} */
const tokens = new Map();

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function loginAdmin(username, password) {
  if (username !== adminUser() || password !== adminPass()) {
    return null;
  }
  const token = randomBytes(24).toString('hex');
  tokens.set(hashToken(token), { exp: Date.now() + TOKEN_TTL_MS });
  return { token, expiresIn: TOKEN_TTL_MS / 1000, user: username };
}

export function verifyAdminToken(header) {
  const token = extractBearer(header);
  if (!token) return false;
  const key = hashToken(token);
  const row = tokens.get(key);
  if (!row) return false;
  if (Date.now() > row.exp) {
    tokens.delete(key);
    return false;
  }
  return true;
}

export function extractBearer(header) {
  if (!header || typeof header !== 'string') return '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

export function extractAppKey(req) {
  const h = req.headers || {};
  if (h['x-bot-hub-key']) return String(h['x-bot-hub-key']).trim();
  const bearer = extractBearer(h.authorization || '');
  // 管理 token 与 app key 都可能用 Bearer；调用方按场景区分
  return bearer;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export function verifyAppSecret(app, providedKey) {
  if (!app?.secret) return false;
  if (!providedKey) return false;
  return safeEqual(app.secret, providedKey);
}

export function corsOriginAllowed(origin) {
  const raw =
    process.env.BOT_HUB_CORS_ORIGINS ||
    'http://localhost:3780,http://127.0.0.1:3780,http://localhost:5173,http://127.0.0.1:5173,http://localhost:3781,http://127.0.0.1:3781,http://localhost:3782,http://127.0.0.1:3782';
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*')) return origin || '*';
  if (!origin) return list[0] || '*';
  return list.includes(origin) ? origin : null;
}
