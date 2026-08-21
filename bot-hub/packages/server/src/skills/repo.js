/**
 * Skill 仓储：SQLite + data/skills/<id>/SKILL.md
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from '../store.js';
import { parseSkillMarkdown } from './parse.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_SKILLS = path.resolve(__dirname, '../../data/skills');
const PROJECT_SKILLS = path.resolve(__dirname, '../../../project-service/skills');
const DOC_GEN_SKILLS = path.resolve(__dirname, '../../../doc-gen-service/skills');

function listBundledSkillRoots() {
  return [PROJECT_SKILLS, DOC_GEN_SKILLS].filter((root) => existsSync(root));
}

function nowIso() {
  return new Date().toISOString();
}

function ensureSkillsTable() {
  const db = getDb();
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
}

function skillDir(id) {
  return path.join(DATA_SKILLS, id);
}

function skillFile(id) {
  return path.join(skillDir(id), 'SKILL.md');
}

function rowToSkill(row, { includeBody = true } = {}) {
  if (!row) return null;
  let triggers = [];
  let mcp = [];
  try {
    triggers = JSON.parse(row.triggers_json || '[]');
  } catch {
    triggers = [];
  }
  try {
    mcp = JSON.parse(row.mcp_json || '[]');
  } catch {
    mcp = [];
  }
  const skill = {
    id: row.id,
    name: row.name,
    description: row.description || '',
    triggers,
    mcp,
    sourcePath: row.source_path || null,
    updatedAt: row.updated_at,
  };
  if (includeBody) skill.body = row.body || '';
  return skill;
}

function writeSkillFile(parsed) {
  const dir = skillDir(parsed.id);
  mkdirSync(dir, { recursive: true });
  const file = skillFile(parsed.id);
  writeFileSync(file, parsed.raw.endsWith('\n') ? parsed.raw : `${parsed.raw}\n`, 'utf8');
  return file;
}

function upsertParsed(parsed) {
  ensureSkillsTable();
  const db = getDb();
  const file = writeSkillFile(parsed);
  const rel = path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/');
  db.prepare(
    `INSERT INTO skills (id, name, description, triggers_json, mcp_json, body, source_path, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       triggers_json = excluded.triggers_json,
       mcp_json = excluded.mcp_json,
       body = excluded.body,
       source_path = excluded.source_path,
       updated_at = excluded.updated_at`
  ).run(
    parsed.id,
    parsed.name,
    parsed.description,
    JSON.stringify(parsed.triggers || []),
    JSON.stringify(parsed.mcp || []),
    parsed.body || '',
    rel,
    nowIso()
  );
  return getSkill(parsed.id);
}

export function listSkills({ includeBody = false } = {}) {
  ensureSkillsTable();
  const db = getDb();
  return db
    .prepare('SELECT * FROM skills ORDER BY id')
    .all()
    .map((r) => rowToSkill(r, { includeBody }));
}

export function getSkill(id, { includeBody = true } = {}) {
  ensureSkillsTable();
  const db = getDb();
  const row = db.prepare('SELECT * FROM skills WHERE id = ?').get(id);
  return rowToSkill(row, { includeBody });
}

export function getSkillsByIds(ids = [], { includeBody = true } = {}) {
  const order = (ids || []).map(String);
  const set = new Set(order);
  const found = listSkills({ includeBody }).filter((s) => set.has(s.id));
  found.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return found;
}

export function importSkillsFromMarkdownList(items = []) {
  const imported = [];
  for (const item of items) {
    if (!item?.markdown) continue;
    try {
      imported.push(
        saveSkillFromMarkdown(item.markdown, { fallbackName: item.id || item.name })
      );
    } catch (err) {
      console.warn('[skills] import from mcp failed', item.uri || item.name, err.message);
    }
  }
  return imported;
}

/** 从 markdown 创建或覆盖 */
export function saveSkillFromMarkdown(markdown, { fallbackName } = {}) {
  const parsed = parseSkillMarkdown(markdown, { fallbackName });
  return upsertParsed(parsed);
}

export function deleteSkill(id) {
  ensureSkillsTable();
  const db = getDb();
  const existing = getSkill(id, { includeBody: false });
  if (!existing) return false;
  db.prepare('DELETE FROM skills WHERE id = ?').run(id);
  const dir = skillDir(id);
  if (existsSync(dir)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
  return true;
}

export function readSkillRaw(id) {
  const file = skillFile(id);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const skill = getSkill(id, { includeBody: true });
  if (!skill) return null;
  // 重建
  const fm = [
    '---',
    `name: ${skill.name}`,
    `description: ${skill.description || ''}`,
    `triggers: ${JSON.stringify(skill.triggers || [])}`,
    'mcp:',
    ...(skill.mcp || []).map((m) => `  - server: ${m.server}\n    tool: ${m.tool}`),
    '---',
    '',
    skill.body || '',
  ].join('\n');
  return fm;
}

/** 库空时把外部演示 SKILL.md 写入中台缓存（运行时仍优先读 MCP） */
export function seedSkillsIfEmpty() {
  ensureSkillsTable();
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS c FROM skills').get().c;
  if (count > 0) return;

  for (const root of listBundledSkillRoots()) {
    const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const d of dirs) {
      const file = path.join(root, d.name, 'SKILL.md');
      if (!existsSync(file)) continue;
      try {
        saveSkillFromMarkdown(readFileSync(file, 'utf8'), { fallbackName: d.name });
      } catch (err) {
        console.warn('[skills] seed failed', d.name, err.message);
      }
    }
  }
}

/** 测试/补种：演示 Skill；并清掉旧的一对一 Skill 缓存 */
export function ensureBundledSkills() {
  ensureSkillsTable();
  const legacy = ['project-snapshot', 'create-project', 'list-projects', 'update-project', 'delete-project'];
  for (const id of legacy) deleteSkill(id);
  const pairs = [
    [PROJECT_SKILLS, 'manage-projects'],
    [DOC_GEN_SKILLS, 'generate-docs'],
  ];
  for (const [root, id] of pairs) {
    const file = path.join(root, id, 'SKILL.md');
    if (!existsSync(file)) continue;
    try {
      saveSkillFromMarkdown(readFileSync(file, 'utf8'), { fallbackName: id });
    } catch {
      /* ignore */
    }
  }
}

export { parseSkillMarkdown };
