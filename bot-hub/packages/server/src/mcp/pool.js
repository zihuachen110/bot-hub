/**
 * MCP Client 连接池
 * 业务方提供 URL（或本地 stdio），中台只登记配置。见 mcp-servers.json。
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from '../log.js';
import { PROJECT_HTTP } from '../project-service.js';
import { DOC_GEN_HTTP } from '../doc-gen-service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// packages/server/src/mcp → bot-hub 根
const ROOT = path.resolve(__dirname, '../../../..');
const GLOBAL_FILE = path.resolve(__dirname, '../../data/mcp-servers.json');

/** @type {Map<string, { client: import('@modelcontextprotocol/sdk/client/index.js').Client, config: object }>} */
const pool = new Map();

function loadGlobalServers() {
  if (!existsSync(GLOBAL_FILE)) return {};
  try {
    return JSON.parse(readFileSync(GLOBAL_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** 解析应用绑定的 server id → 完整配置 */
export function resolveServerConfigs(appMcpServers = {}) {
  const global = loadGlobalServers();
  const out = {};
  for (const [id, conf] of Object.entries(appMcpServers || {})) {
    if (conf === true || conf === 'global') {
      if (global[id]) out[id] = { id, ...global[id] };
      continue;
    }
    if (typeof conf === 'object' && conf) {
      out[id] = { id, ...(global[id] || {}), ...conf };
    }
  }
  // 若应用未配但环境变量开启默认 demo
  if (!Object.keys(out).length && process.env.BOT_HUB_MCP_DEMO === '1') {
    if (global['demo']) out.demo = { id: 'demo', ...global.demo };
  }
  if (out.demo && process.env.BOT_HUB_MCP_DEMO_URL) {
    out.demo = { ...out.demo, url: process.env.BOT_HUB_MCP_DEMO_URL };
  }
  return out;
}

export function isMcpDisabled(config) {
  if (!config || typeof config !== 'object') return false;
  return config.disabled === true || config.enabled === false;
}

/** http | sse | stdio。有 url 即远程，与 Cursor mcpServers 一致 */
export function inferMcpTransport(config = {}) {
  const explicit = String(config.transport || config.type || '').toLowerCase();
  if (explicit === 'sse' || explicit === 'stdio' || explicit === 'http') return explicit;
  if (explicit === 'streamable-http' || explicit === 'streamablehttp') return 'http';
  if (config.url) return 'http';
  if (config.command) return 'stdio';
  return 'http';
}

export function configFingerprint(config = {}) {
  return JSON.stringify({
    url: expandVars(config.url || ''),
    command: config.command || '',
    args: (config.args || []).map((a) => expandVars(a)),
    cwd: config.cwd || '',
    transport: config.transport || config.type || '',
    headers: config.headers || {},
    disabled: isMcpDisabled(config),
  });
}

function expandVars(value) {
  return String(value || '')
    .replace(/\{\{ROOT\}\}/g, ROOT.replace(/\\/g, '/'))
    .replace(/\{\{PROJECT_HTTP\}\}/g, PROJECT_HTTP)
    .replace(/\{\{DOC_GEN_HTTP\}\}/g, DOC_GEN_HTTP);
}

function expandCommand(config) {
  const command = config.command || 'node';
  const args = [...(config.args || [])].map((a) => expandVars(a));
  return { command, args, cwd: config.cwd || ROOT, env: config.env };
}

function requestInitFromConfig(config) {
  const headers = config.headers && typeof config.headers === 'object' ? config.headers : {};
  return { headers };
}

async function connectStdio(serverId, config) {
  const { command, args, cwd, env } = expandCommand(config);
  log.info('mcp_connect', { serverId, transport: 'stdio', command, args });
  const transport = new StdioClientTransport({
    command,
    args,
    cwd,
    env: {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      ...(env || {}),
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'bot-hub', version: '0.2.0' });
  await client.connect(transport);
  return client;
}

const MCP_CONNECT_MS = Number(process.env.BOT_HUB_MCP_CONNECT_MS || 8_000);
const MCP_LIST_MS = Number(process.env.BOT_HUB_MCP_LIST_MS || 8_000);
const MCP_CALL_MS = Number(process.env.BOT_HUB_MCP_CALL_MS || 20_000);

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function dropPoolClient(serverId) {
  const cached = pool.get(serverId);
  if (!cached) return;
  pool.delete(serverId);
  try {
    await cached.client.close();
  } catch {
    /* ignore */
  }
}

async function connectHttp(serverId, config) {
  const rawUrl = expandVars(config.url || '').trim();
  if (!rawUrl) throw new Error(`MCP Server「${serverId}」缺少 url`);
  const url = new URL(rawUrl);
  const requestInit = requestInitFromConfig(config);
  const preferSse = inferMcpTransport(config) === 'sse';
  const attempts = preferSse
    ? [['sse', () => new SSEClientTransport(url, { requestInit })]]
    : [
        ['http', () => new StreamableHTTPClientTransport(url, { requestInit })],
        ['sse', () => new SSEClientTransport(url, { requestInit })],
      ];

  let lastErr;
  for (const [name, factory] of attempts) {
    const client = new Client({ name: 'bot-hub', version: '0.2.0' });
    try {
      await withTimeout(client.connect(factory()), MCP_CONNECT_MS, `MCP 连接 ${serverId}/${name}`);
      log.info('mcp_connect', { serverId, transport: name, url: rawUrl });
      return client;
    } catch (err) {
      lastErr = err;
      log.warn('mcp_connect_failed', { serverId, transport: name, url: rawUrl, error: err.message });
      try {
        await client.close();
      } catch {
        /* ignore */
      }
    }
  }
  throw lastErr || new Error(`无法连接 MCP ${rawUrl}`);
}

export async function getMcpClient(serverId, config) {
  if (isMcpDisabled(config)) {
    throw new Error(`MCP Server「${serverId}」已停用（disabled）`);
  }

  const fp = configFingerprint(config);
  const cached = pool.get(serverId);
  if (cached) {
    if (cached.fp === fp) return cached.client;
    await dropPoolClient(serverId);
  }

  const kind = inferMcpTransport(config);
  const client = kind === 'stdio' ? await connectStdio(serverId, config) : await connectHttp(serverId, config);
  pool.set(serverId, { client, config, fp });
  return client;
}

export async function listToolsForApp(app) {
  const configs = resolveServerConfigs(app?.mcpServers);
  const tools = [];
  for (const [serverId, conf] of Object.entries(configs)) {
    if (isMcpDisabled(conf)) continue;
    try {
      const client = await getMcpClient(serverId, conf);
      const listed = await withTimeout(client.listTools(), MCP_LIST_MS, `MCP listTools ${serverId}`);
      for (const t of listed.tools || []) {
        tools.push({
          serverId,
          name: t.name,
          description: t.description || '',
          inputSchema: t.inputSchema,
        });
      }
    } catch (err) {
      log.warn('mcp_list_tools_failed', { serverId, error: err.message });
      await dropPoolClient(serverId);
      tools.push({
        serverId,
        name: '__error__',
        description: `连接失败: ${err.message}`,
        error: true,
      });
    }
  }
  return tools;
}

export async function callMcpTool(serverId, config, toolName, args = {}) {
  const client = await getMcpClient(serverId, config);
  const started = Date.now();
  let result;
  try {
    result = await withTimeout(
      client.callTool({ name: toolName, arguments: args || {} }),
      MCP_CALL_MS,
      `MCP call ${serverId}/${toolName}`
    );
  } catch (err) {
    await dropPoolClient(serverId);
    throw err;
  }
  const texts = (result.content || [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('\n');
  return {
    serverId,
    toolName,
    text: texts || JSON.stringify(result),
    isError: !!result.isError,
    latencyMs: Date.now() - started,
  };
}

const VERB_HINTS = [
  { re: /列出|列表|有哪些|全部/, keys: ['list'] },
  { re: /删除|删掉|去掉/, keys: ['delete', 'remove'] },
  { re: /更新|修改|改成|改进度|改负责人/, keys: ['update', 'set', 'patch'] },
  { re: /创建|新建|开个|建一个/, keys: ['create', 'add'] },
  { re: /查询|查看|查一下|快照|详情/, keys: ['get', 'fetch', 'read', 'snapshot', 'query'] },
];

/** 按工具名 / 描述 / 通用动词前缀匹配，不绑定具体业务工具 */
export function matchTool(userText, tools) {
  const text = String(userText || '').trim();
  const lower = text.toLowerCase();
  const usable = tools.filter((x) => !x.error && x.name !== '__error__');
  if (!usable.length) return null;

  const callMatch = text.match(/(?:调用|call|用一下)\s*([a-z0-9_-]+)/i);
  if (callMatch) {
    const name = callMatch[1].toLowerCase();
    const hit = usable.find((x) => x.name.toLowerCase() === name);
    if (hit) return hit;
  }

  let best = null;
  let bestScore = 0;
  for (const tool of usable) {
    const score = toolMatchScore(text, lower, tool);
    if (score > bestScore) {
      bestScore = score;
      best = tool;
    }
  }
  return bestScore >= 3 ? best : null;
}

function toolMatchScore(text, lower, tool) {
  const name = String(tool.name || '').toLowerCase();
  if (!name) return 0;
  if (lower.includes(name)) return 12;

  const parts = name.split(/[_-]+/).filter(Boolean);
  let score = 0;
  for (const hint of VERB_HINTS) {
    if (hint.re.test(text) && parts.some((p) => hint.keys.includes(p))) score += 4;
  }

  const blob = `${tool.description || ''}`;
  const tokens = blob.split(/[^a-z0-9\u4e00-\u9fff]+/).filter((w) => w.length >= 2);
  for (const tok of tokens) {
    if (text.includes(tok) || lower.includes(tok.toLowerCase())) score += 1;
  }
  return score;
}

/** 按 MCP inputSchema 从用户话和宿主上下文填参，不写死某个业务工具 */
export function guessToolArgs(tool, userText, hostContext = {}) {
  const schema = tool?.inputSchema || {};
  const props = schema.properties || {};
  const required = new Set(schema.required || []);
  const keys = Object.keys(props);
  const t = String(userText || '').trim();
  const args = {};
  if (!keys.length) return args;

  const toolName = String(tool?.name || '');
  const destructive = /^(delete|remove|drop)/i.test(toolName);
  const creating = /^(create|add)/i.test(toolName);

  const quoted = extractQuoted(t);
  const createdName = extractCreatedName(t);
  const targetName = extractTargetName(t) || extractQueryName(t);
  const entityName = createdName || targetName || quoted;
  const explicitId = extractExplicitId(t);
  const renamed = extractRename(t);
  const progress = extractProgress(t);
  const owner = extractLabeled(t, /(?:负责人|owner)[:：是为改成\s]*([^\s，,。]+)/i);
  const risk = extractRisk(t);

  for (const key of keys) {
    const spec = props[key] || {};
    const type = Array.isArray(spec.type) ? spec.type[0] : spec.type;
    if (isIdKey(key)) {
      if (explicitId) args[key] = explicitId;
      continue;
    }
    if (isTargetNameKey(key) && targetName) {
      args[key] = targetName;
      continue;
    }
    if (isPrimaryNameKey(key)) {
      if (renamed) args[key] = renamed;
      else if (creating && (createdName || quoted || entityName)) {
        args[key] = createdName || quoted || entityName;
      } else if (creating && required.has(key)) {
        args[key] = '未命名';
      }
      continue;
    }
    if (isProgressKey(key) && progress) {
      args[key] = progress;
      continue;
    }
    if (isOwnerKey(key)) {
      if (owner) args[key] = owner;
      else if (creating && hostContext.userName) args[key] = hostContext.userName;
      continue;
    }
    if (isRiskKey(key) && risk != null) {
      args[key] = type === 'number' || type === 'integer' ? Number(risk) : String(risk);
      continue;
    }
    if (type === 'string' && quoted && !args[key]) {
      args[key] = quoted;
    }
  }

  for (const key of keys) {
    if (args[key] != null && args[key] !== '') continue;
    if (!isIdKey(key)) continue;
    if (hostContext.lastCreatedId) args[key] = String(hostContext.lastCreatedId);
    else if (!destructive && !creating && (hostContext[key] || hostContext.projectId)) {
      args[key] = String(hostContext[key] || hostContext.projectId);
    }
  }

  return args;
}

function isIdKey(key) {
  return /^(id|.*id)$/i.test(String(key).replace(/_/g, ''));
}

function isPrimaryNameKey(key) {
  return String(key).toLowerCase() === 'name';
}

function isTargetNameKey(key) {
  const k = String(key).toLowerCase();
  return k !== 'name' && /name$/.test(k);
}

function isProgressKey(key) {
  return /progress|percent|完成度/i.test(key);
}

function isOwnerKey(key) {
  return /owner|assignee|负责人/i.test(key);
}

function isRiskKey(key) {
  return /risk/i.test(key);
}

function extractQuoted(t) {
  const m = String(t).match(/[「"'《]([^」"'》]+)[」"'》]/);
  return cleanEntityName(m?.[1]);
}

function extractCreatedName(t) {
  const patterns = [
    /(?:创建|新建|开个|建一个)了?(?:一个|个)?(?:叫|名为|名字叫)?[「"'《]?(.+?)[」"'》]?(?:的)?(?:项目|应用|记录|任务)?$/,
    /(?:创建|新建)了?(?:项目|应用|记录)[:：\s]+(.+)$/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    const cand = cleanEntityName(m?.[1]);
    if (cand) return cand;
  }
  return '';
}

function extractTargetName(t) {
  const patterns = [
    /(?:删除|删掉|去掉|更新|修改)(?:一下)?(?:这个|该)?(?:项目|应用|记录)?[「"'《]?(.+?)[」"'》]?$/,
    /(?:删除|删掉|去掉|更新|修改)(?:一下)?[「"'《]?(.+?)[」"'》]?(?:的)?(?:项目|应用|记录)/,
    /把[「"'《]?(.+?)[」"'》]?(?:项目)?(?:的)?(?:进度|负责人|名称|风险|名字|改成)/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    const cand = cleanEntityName(m?.[1]);
    if (cand) return cand;
  }
  return '';
}

function extractQueryName(t) {
  const patterns = [
    /(?:查询|查看|查一下|看看|检索)(?:一下)?[「"'《]?(.+?)[」"'》]?(?:的)?(?:项目|应用|记录|信息|快照|进度|详情)/,
    /[「"'《]([^」"'》]+)[」"'》]/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    const cand = cleanEntityName(m?.[1]);
    if (cand) return cand;
  }
  return '';
}

function extractExplicitId(t) {
  const labeled = t.match(/(?:ID|id|编号)[:：\s]*([a-zA-Z0-9_-]+)/);
  if (labeled) return labeled[1];
  const afterNoun = t.match(/(?:快照|详情)\s*[:：]?\s*([a-zA-Z][\w-]*|\d{2,})\s*$/);
  if (afterNoun) return afterNoun[1];
  const afterType = t.match(/(?:项目|应用|记录)\s+([a-zA-Z][\w-]*|\d{2,})\b/);
  if (afterType) return afterType[1];
  return '';
}

function extractRename(t) {
  const m = t.match(/(?:改名|名称改成|改名叫)[:：为成\s]*[「"'《]?([^」"'》\s，,。]+)/);
  return cleanEntityName(m?.[1]);
}

function extractProgress(t) {
  const m = t.match(/进度[:：是为改成到\s]*(\d+%?)/);
  if (!m) return '';
  return m[1].endsWith('%') ? m[1] : `${m[1]}%`;
}

function extractLabeled(t, re) {
  const m = t.match(re);
  return m?.[1] ? String(m[1]).trim() : '';
}

function extractRisk(t) {
  const m = t.match(/风险[:：是为改成\s]*(\d+)/);
  return m ? Number(m[1]) : null;
}

function cleanEntityName(raw) {
  let cand = String(raw || '')
    .replace(/[。！!？?\s]+$/g, '')
    .replace(/的$/g, '')
    .replace(/^(叫|名为|名字叫)/, '')
    .replace(/(?:项目|应用|记录|任务)$/g, '')
    .trim();
  if (!cand || /^(一个|叫|名为|信息|快照|进度|详情)$/.test(cand)) return '';
  return cand;
}

export async function closeAllMcp() {
  for (const [id, entry] of pool.entries()) {
    try {
      await entry.client.close();
    } catch {
      /* ignore */
    }
    pool.delete(id);
  }
}

export async function listSkillResourcesForApp(app) {
  const configs = resolveServerConfigs(app?.mcpServers);
  const out = [];
  for (const [serverId, conf] of Object.entries(configs)) {
    if (isMcpDisabled(conf)) continue;
    try {
      const client = await getMcpClient(serverId, conf);
      let listed;
      try {
        listed = await client.listResources();
      } catch {
        continue;
      }
      for (const r of listed.resources || []) {
        const uri = String(r.uri || '');
        if (!uri.startsWith('skill://')) continue;
        let markdown = '';
        try {
          const read = await client.readResource({ uri });
          markdown = (read.contents || [])
            .map((c) => c.text || '')
            .filter(Boolean)
            .join('\n');
        } catch {
          markdown = '';
        }
        out.push({
          serverId,
          uri,
          id: uri.replace(/^skill:\/\//, ''),
          name: r.name || uri.replace(/^skill:\/\//, ''),
          description: r.description || '',
          mimeType: r.mimeType || 'text/markdown',
          markdown,
        });
      }
    } catch (err) {
      log.warn('mcp_list_resources_failed', { serverId, error: err.message });
    }
  }
  return out;
}

export async function listMcpCatalog(app) {
  const configs = resolveServerConfigs(app?.mcpServers);
  const tools = await listToolsForApp(app);
  const skills = await listSkillResourcesForApp(app);
  return {
    servers: Object.entries(configs).map(([id, conf]) => ({
      id,
      transport: inferMcpTransport(conf),
      url: expandVars(conf.url || ''),
      disabled: isMcpDisabled(conf),
      command: conf.command,
      args: (conf.args || []).map((a) => expandVars(a)),
      description: conf.description || '',
    })),
    tools,
    skills,
  };
}

export function parseMcpServersPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('servers 须为对象，键为 Server ID');
  }
  if (body.mcpServers && typeof body.mcpServers === 'object' && !Array.isArray(body.mcpServers)) {
    return body.mcpServers;
  }
  if (body.servers && typeof body.servers === 'object' && !Array.isArray(body.servers)) {
    return body.servers;
  }
  return body;
}

export function saveGlobalMcpServers(servers) {
  const map = parseMcpServersPayload(servers);
  for (const [id, conf] of Object.entries(map)) {
    if (!conf || typeof conf !== 'object' || Array.isArray(conf)) {
      throw new Error(`Server「${id}」配置须为对象`);
    }
    if (!conf.url && !conf.command) {
      throw new Error(`Server「${id}」需提供 url（业务方 HTTP MCP）或 command（本地 stdio）`);
    }
  }
  writeFileSync(GLOBAL_FILE, `${JSON.stringify(map, null, 2)}\n`, 'utf8');
}

export function allServersAsApp() {
  const global = loadGlobalServers();
  return {
    id: '_catalog',
    mcpServers: Object.fromEntries(Object.keys(global).map((id) => [id, true])),
  };
}

export function listGlobalMcpServers() {
  return loadGlobalServers();
}

/** 给管理台看的已展开 URL（{{PROJECT_HTTP}} / {{DOC_GEN_HTTP}} → 实际地址） */
export function listGlobalMcpServersForDisplay() {
  const raw = loadGlobalServers();
  const out = {};
  for (const [id, conf] of Object.entries(raw)) {
    if (!conf || typeof conf !== 'object') {
      out[id] = conf;
      continue;
    }
    const copy = { ...conf };
    if (copy.url) copy.url = expandVars(copy.url);
    if (Array.isArray(copy.args)) copy.args = copy.args.map((a) => expandVars(a));
    out[id] = copy;
  }
  return out;
}
