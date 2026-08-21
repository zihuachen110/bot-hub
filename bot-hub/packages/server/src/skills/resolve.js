/**
 * 运行时 Skill 解析：优先读外部 MCP 的 skill:// 资源，中台库只作可选缓存/白名单。
 */
import { listSkillResourcesForApp } from '../mcp/pool.js';
import { parseSkillMarkdown } from './parse.js';
import { getSkillsByIds } from './repo.js';

export function filterSkillsByAllowlist(skills, skillIds) {
  const allow = (skillIds || []).map(String).filter(Boolean);
  if (!allow.length) return skills || [];
  const set = new Set(allow);
  return (skills || []).filter((s) => set.has(s.id));
}

export function parseRemoteSkills(resources = []) {
  const out = [];
  for (const r of resources) {
    if (!r?.markdown) continue;
    try {
      out.push(
        parseSkillMarkdown(r.markdown, {
          fallbackName: String(r.id || r.name || '').replace(/^skill:\/\//, ''),
        })
      );
    } catch {
      /* 外部 SKILL.md 不合法时跳过，不阻断工具清单 */
    }
  }
  return out;
}

/**
 * 应用启用 MCP 后即可用。skillIds 为空 = 使用外部暴露的全部 Skill。
 * MCP 未暴露 Skill 时，才回落到中台缓存（需事先同步或导入）。
 */
export async function loadSkillsForApp(app) {
  const remote = await listSkillResourcesForApp(app);
  const fromMcp = parseRemoteSkills(remote);
  if (fromMcp.length) return filterSkillsByAllowlist(fromMcp, app?.skillIds);

  const ids = app?.skillIds || [];
  if (ids.length) return getSkillsByIds(ids, { includeBody: true });
  return [];
}
