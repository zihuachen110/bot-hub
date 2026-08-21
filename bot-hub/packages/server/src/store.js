/**
 * SQLite 持久化（Node 22+ node:sqlite）
 * 表：apps / sessions / messages / audit_logs
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { canonicalizePluginIds, enabledPluginIds } from './plugin-ids.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const DB_PATH = process.env.BOT_HUB_DB_PATH || path.join(DATA_DIR, 'bot-hub.db');
const APPS_SEED = path.join(DATA_DIR, 'apps.json');

/** @type {import('node:sqlite').DatabaseSync | null} */
let db = null;

const DEFAULT_APPS = [
  {
    id: 'ops-release',
    name: '发布助手',
    welcome: '你好，我是发布助手。可以问：发布窗口、发布前检查、灰度怎么做、能不能周末发。',
    pluginIds: ['knowledge-retrieval'],
    skillIds: [],
    kbIds: ['release-handbook'],
    dataSourceIds: [],
    skin: 'blue',
    secret: 'sk-demo-ops-release',
    mcpServers: {},
  },
  {
    id: 'ops-project',
    name: '项目助手',
    welcome: '你好，我是项目助手。可以问当前项目进度、风险、任务分布。',
    pluginIds: ['data-retrieval'],
    skillIds: [],
    kbIds: [],
    dataSourceIds: ['project-detail', 'project-list'],
    skin: 'blue',
    secret: 'sk-demo-ops-project',
    mcpServers: {},
  },
  {
    id: 'ops-mcp',
    name: 'MCP 工具助手',
    welcome:
      '你好，我调用外部系统通过 MCP 提供的工具。可以问「创建项目」「列出项目」「更新进度」「删除项目」。',
    pluginIds: ['tool-invocation'],
    skillIds: [],
    kbIds: [],
    dataSourceIds: [],
    skin: 'blue',
    secret: 'sk-demo-ops-mcp',
    mcpServers: { demo: true },
  },
  {
    id: 'ops-docs',
    name: '文档生成助手',
    welcome:
      '你好，我可以生成 PPT 演示文稿（Excel / Word 后续支持）。可以说「做一份产品汇报 PPT」。',
    pluginIds: ['tool-invocation'],
    skillIds: [],
    kbIds: [],
    dataSourceIds: [],
    skin: 'blue',
    secret: 'sk-demo-ops-docs',
    mcpServers: { 'doc-gen': true },
  },
];

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

export function getDb() {
  if (db) return db;
  ensureDir();
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS apps (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      welcome TEXT,
      plugin_ids TEXT NOT NULL,
      skin TEXT,
      secret TEXT NOT NULL,
      mcp_servers TEXT DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      user_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT,
      app_id TEXT,
      session_id TEXT,
      user_id TEXT,
      plugin_id TEXT,
      message_preview TEXT,
      reply_preview TEXT,
      model TEXT,
      tokens INTEGER,
      prompt_tokens INTEGER,
      completion_tokens INTEGER,
      latency_ms INTEGER,
      ok INTEGER NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
    CREATE INDEX IF NOT EXISTS idx_audit_app ON audit_logs(app_id);
  `);
  ensureAppColumns();
  ensureAuditColumns();
  fillMissingAuditReplies(db);
  seedAppsIfEmpty();
  ensureOpsMcpApp();
  ensureOpsDocsApp();
  ensureReleaseApp();
  migratePluginIds();
  return db;
}

function ensureAppColumns() {
  const cols = db.prepare('PRAGMA table_info(apps)').all().map((c) => c.name);
  if (!cols.includes('mcp_servers')) {
    db.exec(`ALTER TABLE apps ADD COLUMN mcp_servers TEXT DEFAULT '{}'`);
  }
  if (!cols.includes('skill_ids')) {
    db.exec(`ALTER TABLE apps ADD COLUMN skill_ids TEXT DEFAULT '[]'`);
  }
  if (!cols.includes('kb_ids')) {
    db.exec(`ALTER TABLE apps ADD COLUMN kb_ids TEXT DEFAULT '[]'`);
  }
  if (!cols.includes('data_source_ids')) {
    db.exec(`ALTER TABLE apps ADD COLUMN data_source_ids TEXT DEFAULT '[]'`);
  }
}

function ensureAuditColumns() {
  const cols = db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name);
  const add = [
    ['reply_preview', 'TEXT'],
    ['prompt_tokens', 'INTEGER'],
    ['completion_tokens', 'INTEGER'],
  ];
  for (const [name, type] of add) {
    if (!cols.includes(name)) {
      db.exec(`ALTER TABLE audit_logs ADD COLUMN ${name} ${type}`);
    }
  }
}

function roughTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  return cjk + Math.ceil((s.length - cjk) / 4);
}

/** 用会话消息补齐升级前未写入的回复，并估算入/出 token */
function fillMissingAuditReplies(database) {
  const rows = database
    .prepare(
      `SELECT id, session_id, created_at, tokens, reply_preview, prompt_tokens, completion_tokens
       FROM audit_logs
       WHERE session_id IS NOT NULL
         AND (
           reply_preview IS NULL OR reply_preview = ''
           OR prompt_tokens IS NULL OR completion_tokens IS NULL
         )`
    )
    .all();
  if (!rows.length) return;

  const msgsStmt = database.prepare(
    `SELECT role, content, created_at FROM messages WHERE session_id = ? ORDER BY id ASC`
  );
  const updateReply = database.prepare('UPDATE audit_logs SET reply_preview = ? WHERE id = ?');
  const updateTokens = database.prepare(
    'UPDATE audit_logs SET prompt_tokens = ?, completion_tokens = ? WHERE id = ?'
  );

  for (const row of rows) {
    const msgs = msgsStmt.all(row.session_id);
    let reply = row.reply_preview || '';
    if (!reply) {
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m.role !== 'assistant') continue;
        if (row.created_at && m.created_at > row.created_at) continue;
        reply = String(m.content || '');
        break;
      }
      if (reply) updateReply.run(reply.slice(0, 8000), row.id);
    }
    if (row.tokens != null && (row.prompt_tokens == null || row.completion_tokens == null)) {
      const completion = roughTokens(reply);
      const prompt = Math.max(0, Number(row.tokens) - completion);
      updateTokens.run(prompt, completion, row.id);
    }
  }
}

export function backfillAuditReplies() {
  fillMissingAuditReplies(getDb());
}

/** 已有库补种发布助手；清除遗留 OGSM 应用 */
function ensureReleaseApp() {
  const a = DEFAULT_APPS.find((x) => x.id === 'ops-release');
  if (!a) return;

  const row = db.prepare('SELECT * FROM apps WHERE id = ?').get('ops-release');
  if (!row) {
    db.prepare(
      `INSERT INTO apps (id, name, welcome, plugin_ids, skin, secret, mcp_servers, skill_ids, kb_ids, data_source_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      a.id,
      a.name,
      a.welcome,
      JSON.stringify(a.pluginIds),
      a.skin,
      a.secret,
      JSON.stringify(a.mcpServers || {}),
      JSON.stringify(a.skillIds || []),
      JSON.stringify(a.kbIds || []),
      JSON.stringify(a.dataSourceIds || []),
      nowIso()
    );
  } else {
    let kbIds = [];
    try {
      kbIds = JSON.parse(row.kb_ids || '[]');
    } catch {
      kbIds = [];
    }
    if (!kbIds.includes('release-handbook')) {
      kbIds = [...kbIds, 'release-handbook'];
      db.prepare(
        `UPDATE apps SET plugin_ids = ?, kb_ids = ?, welcome = ?, updated_at = ? WHERE id = ?`
      ).run(
        JSON.stringify(a.pluginIds),
        JSON.stringify(kbIds),
        a.welcome,
        nowIso(),
        'ops-release'
      );
    }
  }

  db.prepare('DELETE FROM apps WHERE id = ?').run('ops-ogsm');

  // 补绑项目助手可配置数据源
  const project = db.prepare('SELECT id, data_source_ids FROM apps WHERE id = ?').get('ops-project');
  if (project) {
    let dsIds = [];
    try {
      dsIds = JSON.parse(project.data_source_ids || '[]');
    } catch {
      dsIds = [];
    }
    const need = ['project-detail', 'project-list'];
    let changed = false;
    for (const id of need) {
      if (!dsIds.includes(id)) {
        dsIds.push(id);
        changed = true;
      }
    }
    if (changed) {
      db.prepare(`UPDATE apps SET data_source_ids = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(dsIds),
        nowIso(),
        'ops-project'
      );
    }
  }

  // 从各应用 skill_ids 去掉 ogsm-lookup
  const apps = db.prepare('SELECT id, skill_ids FROM apps').all();
  for (const app of apps) {
    let skillIds = [];
    try {
      skillIds = JSON.parse(app.skill_ids || '[]');
    } catch {
      skillIds = [];
    }
    if (!skillIds.includes('ogsm-lookup')) continue;
    skillIds = skillIds.filter((id) => id !== 'ogsm-lookup');
    db.prepare(`UPDATE apps SET skill_ids = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(skillIds),
      nowIso(),
      app.id
    );
  }

  // 清理遗留 skills / 旧知识库表（若曾建过）
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        triggers_json TEXT NOT NULL,
        mcp_json TEXT NOT NULL,
        body TEXT,
        source_path TEXT,
        updated_at TEXT NOT NULL
      );
    `);
    db.prepare('DELETE FROM skills WHERE id = ?').run('ogsm-lookup');
  } catch {
    /* ignore */
  }
  try {
    db.prepare('DELETE FROM kb_chunks WHERE kb_id = ?').run('ogsm-guide');
    db.prepare('DELETE FROM kb_documents WHERE kb_id = ?').run('ogsm-guide');
    db.prepare('DELETE FROM knowledge_bases WHERE id = ?').run('ogsm-guide');
  } catch {
    /* 表可能尚未创建 */
  }
}

/** 已有库补种 / 升级 ops-mcp 应用 */
function ensureOpsMcpApp() {
  const a = DEFAULT_APPS.find((x) => x.id === 'ops-mcp');
  if (!a) return;
  const row = db.prepare('SELECT * FROM apps WHERE id = ?').get('ops-mcp');
  if (!row) {
    db.prepare(
      `INSERT INTO apps (id, name, welcome, plugin_ids, skin, secret, mcp_servers, skill_ids, kb_ids, data_source_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      a.id,
      a.name,
      a.welcome,
      JSON.stringify(a.pluginIds),
      a.skin,
      a.secret,
      JSON.stringify(a.mcpServers || {}),
      JSON.stringify(a.skillIds || []),
      JSON.stringify(a.kbIds || []),
      JSON.stringify(a.dataSourceIds || []),
      nowIso()
    );
    return;
  }
  let pluginIds = [];
  try {
    pluginIds = JSON.parse(row.plugin_ids || '[]');
  } catch {
    pluginIds = [];
  }
  const nextPlugins = canonicalizePluginIds(pluginIds.length ? pluginIds : a.pluginIds);
  if (JSON.stringify(nextPlugins) !== JSON.stringify(pluginIds)) {
    db.prepare(
      `UPDATE apps SET plugin_ids = ?, skill_ids = ?, welcome = ?, updated_at = ? WHERE id = ?`
    ).run(
      JSON.stringify(nextPlugins),
      JSON.stringify(a.skillIds || []),
      a.welcome,
      nowIso(),
      a.id
    );
  }
  let skillIds = [];
  try {
    skillIds = JSON.parse(row.skill_ids || '[]');
  } catch {
    skillIds = [];
  }
  const cleaned = skillIds.filter((id) => id !== 'ogsm-lookup');
  const demoSet = ['project-snapshot', 'create-project', 'list-projects', 'update-project', 'delete-project'];
  const isDemoAllowlist =
    cleaned.length === demoSet.length && demoSet.every((id) => cleaned.includes(id));
  const nextSkills = isDemoAllowlist ? [] : cleaned;
  if (JSON.stringify(nextSkills) !== JSON.stringify(skillIds)) {
    db.prepare(`UPDATE apps SET skill_ids = ?, welcome = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(nextSkills),
      a.welcome,
      nowIso(),
      a.id
    );
  }
}

/** 已有库补种文档生成助手 */
function ensureOpsDocsApp() {
  const a = DEFAULT_APPS.find((x) => x.id === 'ops-docs');
  if (!a) return;
  const row = db.prepare('SELECT * FROM apps WHERE id = ?').get('ops-docs');
  if (!row) {
    db.prepare(
      `INSERT INTO apps (id, name, welcome, plugin_ids, skin, secret, mcp_servers, skill_ids, kb_ids, data_source_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      a.id,
      a.name,
      a.welcome,
      JSON.stringify(a.pluginIds),
      a.skin,
      a.secret,
      JSON.stringify(a.mcpServers || {}),
      JSON.stringify(a.skillIds || []),
      JSON.stringify(a.kbIds || []),
      JSON.stringify(a.dataSourceIds || []),
      nowIso()
    );
    return;
  }
  let mcpServers = {};
  try {
    mcpServers = JSON.parse(row.mcp_servers || '{}');
  } catch {
    mcpServers = {};
  }
  if (!mcpServers['doc-gen']) {
    mcpServers = { ...mcpServers, 'doc-gen': true };
    db.prepare(`UPDATE apps SET mcp_servers = ?, welcome = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(mcpServers),
      a.welcome,
      nowIso(),
      a.id
    );
  }
}

function migratePluginIds() {
  const rows = db.prepare('SELECT id, plugin_ids FROM apps').all();
  for (const row of rows) {
    let ids = [];
    try {
      ids = JSON.parse(row.plugin_ids || '[]');
    } catch {
      ids = [];
    }
    const next = canonicalizePluginIds(ids);
    if (JSON.stringify(next) !== JSON.stringify(ids)) {
      db.prepare('UPDATE apps SET plugin_ids = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(next),
        nowIso(),
        row.id
      );
    }
  }
}

function nowIso() {
  return new Date().toISOString();
}

function seedAppsIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS c FROM apps').get();
  if (row.c > 0) return;

  let apps = DEFAULT_APPS;
  if (existsSync(APPS_SEED)) {
    try {
      const raw = JSON.parse(readFileSync(APPS_SEED, 'utf8'));
      if (Array.isArray(raw) && raw.length) {
        apps = raw.map((a, i) => ({
          ...DEFAULT_APPS[i] || {},
          ...a,
          secret: a.secret || DEFAULT_APPS.find((d) => d.id === a.id)?.secret || `sk-demo-${a.id}`,
        }));
      }
    } catch {
      /* use defaults */
    }
  }

  const insert = db.prepare(
    `INSERT INTO apps (id, name, welcome, plugin_ids, skin, secret, mcp_servers, skill_ids, kb_ids, data_source_ids, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const a of apps) {
    insert.run(
      a.id,
      a.name,
      a.welcome || '',
      JSON.stringify(canonicalizePluginIds(a.pluginIds || [])),
      a.skin || 'blue',
      a.secret || `sk-demo-${a.id}`,
      JSON.stringify(a.mcpServers || {}),
      JSON.stringify(a.skillIds || []),
      JSON.stringify(a.kbIds || []),
      JSON.stringify(a.dataSourceIds || []),
      nowIso()
    );
  }
  syncAppsJson(listApps(true));
}

function rowToApp(row, { includeSecret = false } = {}) {
  if (!row) return null;
  let mcpServers = {};
  let skillIds = [];
  let kbIds = [];
  let dataSourceIds = [];
  try {
    mcpServers = JSON.parse(row.mcp_servers || '{}');
  } catch {
    mcpServers = {};
  }
  try {
    skillIds = JSON.parse(row.skill_ids || '[]');
  } catch {
    skillIds = [];
  }
  try {
    kbIds = JSON.parse(row.kb_ids || '[]');
  } catch {
    kbIds = [];
  }
  try {
    dataSourceIds = JSON.parse(row.data_source_ids || '[]');
  } catch {
    dataSourceIds = [];
  }
  const app = {
    id: row.id,
    name: row.name,
    welcome: row.welcome || '',
    pluginIds: canonicalizePluginIds(JSON.parse(row.plugin_ids || '[]')),
    skillIds,
    kbIds,
    dataSourceIds,
    skin: row.skin || 'blue',
    mcpServers,
  };
  if (includeSecret) app.secret = row.secret;
  return app;
}

export function listApps(includeSecret = false) {
  const database = getDb();
  return database
    .prepare('SELECT * FROM apps ORDER BY id')
    .all()
    .map((r) => rowToApp(r, { includeSecret }));
}

export function getApp(id, { includeSecret = false } = {}) {
  const database = getDb();
  const row = database.prepare('SELECT * FROM apps WHERE id = ?').get(id);
  return rowToApp(row, { includeSecret });
}

export function saveApps(apps) {
  if (!Array.isArray(apps)) throw new Error('apps 必须是数组');
  const database = getDb();
  const existing = new Map(
    database
      .prepare('SELECT id, secret, mcp_servers, skill_ids, kb_ids, data_source_ids FROM apps')
      .all()
      .map((r) => [
        r.id,
        {
          secret: r.secret,
          mcp_servers: r.mcp_servers,
          skill_ids: r.skill_ids,
          kb_ids: r.kb_ids,
          data_source_ids: r.data_source_ids,
        },
      ])
  );

  const upsert = database.prepare(
    `INSERT INTO apps (id, name, welcome, plugin_ids, skin, secret, mcp_servers, skill_ids, kb_ids, data_source_ids, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       welcome = excluded.welcome,
       plugin_ids = excluded.plugin_ids,
       skin = excluded.skin,
       secret = excluded.secret,
       mcp_servers = excluded.mcp_servers,
       skill_ids = excluded.skill_ids,
       kb_ids = excluded.kb_ids,
       data_source_ids = excluded.data_source_ids,
       updated_at = excluded.updated_at`
  );

  const keepIds = new Set();
  const tx = database.prepare('BEGIN');
  const commit = database.prepare('COMMIT');
  const rollback = database.prepare('ROLLBACK');

  try {
    tx.run();
    for (const a of apps) {
      if (!a.id || !a.name) throw new Error('每个应用需要 id 与 name');
      const prev = existing.get(a.id);
      const secret =
        a.secret ||
        prev?.secret ||
        `sk-${randomBytes(12).toString('hex')}`;
      let mcpServers = a.mcpServers;
      if (mcpServers == null && prev?.mcp_servers) {
        try {
          mcpServers = JSON.parse(prev.mcp_servers);
        } catch {
          mcpServers = {};
        }
      }
      let skillIds = a.skillIds;
      if (skillIds == null && prev?.skill_ids) {
        try {
          skillIds = JSON.parse(prev.skill_ids);
        } catch {
          skillIds = [];
        }
      }
      let kbIds = a.kbIds;
      if (kbIds == null && prev?.kb_ids) {
        try {
          kbIds = JSON.parse(prev.kb_ids);
        } catch {
          kbIds = [];
        }
      }
      let dataSourceIds = a.dataSourceIds;
      if (dataSourceIds == null && prev?.data_source_ids) {
        try {
          dataSourceIds = JSON.parse(prev.data_source_ids);
        } catch {
          dataSourceIds = [];
        }
      }
      upsert.run(
        a.id,
        a.name,
        a.welcome || '',
        JSON.stringify(
          enabledPluginIds({ pluginIds: a.pluginIds || [], mcpServers: mcpServers || {} })
        ),
        a.skin || 'blue',
        secret,
        JSON.stringify(mcpServers || {}),
        JSON.stringify(skillIds || []),
        JSON.stringify(kbIds || []),
        JSON.stringify(dataSourceIds || []),
        nowIso()
      );
      keepIds.add(a.id);
    }
    for (const id of existing.keys()) {
      if (!keepIds.has(id)) {
        database.prepare('DELETE FROM apps WHERE id = ?').run(id);
      }
    }
    commit.run();
  } catch (err) {
    try {
      rollback.run();
    } catch {
      /* ignore */
    }
    throw err;
  }

  const saved = listApps(true);
  syncAppsJson(saved);
  return listApps(false);
}

function syncAppsJson(appsWithSecret) {
  ensureDir();
  const publicish = appsWithSecret.map(({ secret, ...rest }) => ({
    ...rest,
    // 种子文件保留 secret，便于本地重建；生产以 DB 为准
    secret,
  }));
  writeFileSync(APPS_SEED, JSON.stringify(publicish, null, 2), 'utf8');
}

export function getOrCreateSession(sessionId, appId, user = {}) {
  const database = getDb();
  const existing = database.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (existing && existing.app_id === appId) {
    database
      .prepare('UPDATE sessions SET updated_at = ?, user_json = ? WHERE id = ?')
      .run(nowIso(), JSON.stringify(user || {}), sessionId);
    return sessionId;
  }
  database
    .prepare(
      `INSERT INTO sessions (id, app_id, user_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(sessionId, appId, JSON.stringify(user || {}), nowIso(), nowIso());
  return sessionId;
}

export function listMessages(sessionId) {
  const database = getDb();
  return database
    .prepare('SELECT role, content FROM messages WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId)
    .map((m) => ({ role: m.role, content: m.content }));
}

export function appendMessage(sessionId, role, content) {
  const database = getDb();
  database
    .prepare(
      `INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)`
    )
    .run(sessionId, role, content, nowIso());
  database.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(nowIso(), sessionId);
}

export function writeAudit(entry) {
  const database = getDb();
  database
    .prepare(
      `INSERT INTO audit_logs
       (request_id, app_id, session_id, user_id, plugin_id, message_preview, reply_preview, model, tokens, prompt_tokens, completion_tokens, latency_ms, ok, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.requestId || null,
      entry.appId || null,
      entry.sessionId || null,
      entry.userId || null,
      entry.pluginId || null,
      entry.messagePreview || null,
      entry.replyPreview || null,
      entry.model || null,
      entry.tokens ?? null,
      entry.promptTokens ?? null,
      entry.completionTokens ?? null,
      entry.latencyMs ?? null,
      entry.ok ? 1 : 0,
      entry.error || null,
      nowIso()
    );
}

export function recentAudits(limit = 50) {
  const database = getDb();
  return database
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(limit);
}

/** 用量汇总：按 appId */
export function usageStats(limit = 500) {
  const database = getDb();
  const rows = database
    .prepare(
      `SELECT app_id,
              COUNT(*) AS calls,
              SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS ok_calls,
              SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS fail_calls,
              AVG(latency_ms) AS avg_latency_ms,
              SUM(COALESCE(tokens, 0)) AS tokens
       FROM (
         SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?
       )
       GROUP BY app_id
       ORDER BY calls DESC`
    )
    .all(limit);

  const totals = database
    .prepare(
      `SELECT COUNT(*) AS calls,
              SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS ok_calls,
              SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS fail_calls,
              AVG(latency_ms) AS avg_latency_ms,
              SUM(COALESCE(tokens, 0)) AS tokens
       FROM (
         SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?
       )`
    )
    .get(limit);

  return { byApp: rows, totals, sampleSize: limit };
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}
