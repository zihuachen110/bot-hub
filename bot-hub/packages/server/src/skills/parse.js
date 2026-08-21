/**
 * 解析 Cursor 风格 SKILL.md（YAML frontmatter + markdown body）
 * 仅支持本项目需要的字段子集，不引入 yaml 依赖。
 */

/**
 * @typedef {{ server: string, tool: string }} SkillMcpBinding
 * @typedef {{
 *   id: string,
 *   name: string,
 *   description: string,
 *   triggers: string[],
 *   mcp: SkillMcpBinding[],
 *   body: string,
 *   raw: string,
 * }} ParsedSkill
 */

/**
 * @param {string} markdown
 * @param {{ fallbackName?: string }} [opts]
 * @returns {ParsedSkill}
 */
export function parseSkillMarkdown(markdown, opts = {}) {
  const raw = String(markdown || '').replace(/^\uFEFF/, '');
  if (!raw.trim()) throw new Error('SKILL.md 内容为空');

  let front = '';
  let body = raw;
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fm) {
    front = fm[1];
    body = (fm[2] || '').trim();
  }

  const meta = parseFrontmatter(front);
  const name = String(meta.name || opts.fallbackName || '').trim();
  if (!name) throw new Error('Skill 缺少 name（frontmatter）');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(name)) {
    throw new Error('Skill name 仅允许字母数字、下划线、连字符');
  }

  const id = name.toLowerCase();
  const description = String(meta.description || '').trim();
  const triggers = normalizeStringList(meta.triggers);
  const mcp = normalizeMcpList(meta.mcp);

  return {
    id,
    name: id,
    description,
    triggers,
    mcp,
    body,
    raw,
  };
}

function parseFrontmatter(text) {
  /** @type {Record<string, unknown>} */
  const out = {};
  if (!text.trim()) return out;

  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const kv = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
    if (!kv) {
      i += 1;
      continue;
    }
    const key = kv[1];
    const rest = kv[2].trim();

    if (rest === '' || rest === '|' || rest === '>') {
      // 多行块：收集缩进行；或空值后跟 list
      const { value, next } = parseBlockOrList(lines, i + 1, rest === '|' || rest === '>');
      out[key] = value;
      i = next;
      continue;
    }

    if (rest.startsWith('[')) {
      out[key] = parseInlineJsonLike(rest);
      i += 1;
      continue;
    }

    out[key] = unquote(rest);
    i += 1;
  }
  return out;
}

function parseBlockOrList(lines, start, isScalarBlock) {
  if (isScalarBlock) {
    const parts = [];
    let i = start;
    while (i < lines.length) {
      const l = lines[i];
      if (/^[A-Za-z0-9_]+\s*:/.test(l) && !/^\s/.test(l)) break;
      parts.push(l.replace(/^\s{2}/, ''));
      i += 1;
    }
    return { value: parts.join('\n').trim(), next: i };
  }

  // list under key
  const items = [];
  let i = start;
  while (i < lines.length) {
    const l = lines[i];
    if (/^[A-Za-z0-9_]+\s*:/.test(l) && !/^\s/.test(l)) break;
    const m = l.match(/^\s*-\s+(.*)$/);
    if (!m) {
      if (l.trim() === '') {
        i += 1;
        continue;
      }
      break;
    }
    const itemRest = m[1].trim();
    if (/^[A-Za-z0-9_]+\s*:/.test(itemRest) || itemRest === '') {
      // object list item spanning following indented lines
      const obj = {};
      if (itemRest && itemRest.includes(':')) {
        const [k, ...vs] = itemRest.split(':');
        obj[k.trim()] = unquote(vs.join(':').trim());
      }
      i += 1;
      while (i < lines.length) {
        const nested = lines[i].match(/^\s{2,}([A-Za-z0-9_]+)\s*:\s*(.*)$/);
        if (!nested) break;
        obj[nested[1]] = unquote(nested[2].trim());
        i += 1;
      }
      items.push(obj);
      continue;
    }
    items.push(unquote(itemRest));
    i += 1;
  }
  return { value: items, next: i };
}

function parseInlineJsonLike(s) {
  try {
    return JSON.parse(s.replace(/'/g, '"'));
  } catch {
    const inner = s.replace(/^\[/, '').replace(/\]$/, '');
    if (!inner.trim()) return [];
    return inner.split(',').map((x) => unquote(x.trim())).filter(Boolean);
  }
}

function unquote(s) {
  const t = String(s || '').trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function normalizeStringList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string' && v.trim()) return [v.trim()];
  return [];
}

function normalizeMcpList(v) {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const server = String(item.server || '').trim();
      const tool = String(item.tool || '').trim();
      if (!server || !tool) return null;
      return { server, tool };
    })
    .filter(Boolean);
}
