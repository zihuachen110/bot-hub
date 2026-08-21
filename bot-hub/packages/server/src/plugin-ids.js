/** 能力模块 ID 规范化。旧 ID 仅作兼容，管理台只展示 canonical。 */

export const PLUGIN_ALIASES = {
  'kb-assistant': 'knowledge-retrieval',
  'project-qa': 'data-retrieval',
  'skill-runtime': 'tool-invocation',
  'mcp-bridge': 'tool-invocation',
  'tool-runtime': 'tool-invocation',
};

export function canonicalizePluginId(id) {
  if (!id) return id;
  return PLUGIN_ALIASES[id] || id;
}

export function canonicalizePluginIds(ids = []) {
  const out = [];
  const seen = new Set();
  for (const raw of ids) {
    const id = canonicalizePluginId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function appEnablesMcp(app) {
  return Object.entries(app?.mcpServers || {}).some(
    ([, v]) => v === true || v === 'global' || (v && typeof v === 'object')
  );
}

/** 勾选的能力都会生效；勾选 MCP Server 即具备工具调用 */
export function enabledPluginIds(app) {
  const ids = canonicalizePluginIds(app?.pluginIds || []);
  if (appEnablesMcp(app) && !ids.includes('tool-invocation')) ids.push('tool-invocation');
  return ids;
}

const PLUGIN_PRIORITY = ['tool-invocation', 'data-retrieval', 'knowledge-retrieval'];

export function orderedPluginIds(app) {
  const ids = enabledPluginIds(app);
  const set = new Set(ids);
  return [...PLUGIN_PRIORITY.filter((id) => set.has(id)), ...ids.filter((id) => !PLUGIN_PRIORITY.includes(id))];
}
