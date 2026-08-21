/**
 * 中台知识库：上传 / 切分 / BM25 + 可选向量混合检索
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { getDb } from '../store.js';
import { chunkText } from './chunk.js';
import { extractText } from './parse.js';
import { cosine, embedConfig, embeddingsEnabled, embedTexts, parseEmbedding } from './embed.js';
import { log } from '../log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_KB = path.resolve(__dirname, '../../../knowledge');
const UPLOAD_DIR = path.resolve(__dirname, '../../data/kb-uploads');

const PRIMARY_KB = {
  id: 'release-handbook',
  name: '研发发布手册',
  description: '发布窗口、检查清单、灰度与回滚（内置种子）',
};

function nowIso() {
  return new Date().toISOString();
}

function safeSeg(id) {
  return String(id || '')
    .replace(/[^a-zA-Z0-9._\u4e00-\u9fff-]/g, '_')
    .slice(0, 80);
}

function ensureKbTables() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_bases (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS kb_documents (
      id TEXT PRIMARY KEY,
      kb_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS kb_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id TEXT NOT NULL,
      kb_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_kb_chunks_kb ON kb_chunks(kb_id);
    CREATE INDEX IF NOT EXISTS idx_kb_docs_kb ON kb_documents(kb_id);
  `);
  const docCols = db.prepare('PRAGMA table_info(kb_documents)').all().map((c) => c.name);
  for (const [name, type] of [
    ['source_name', 'TEXT'],
    ['mime', 'TEXT'],
    ['file_path', 'TEXT'],
    ['embed_status', 'TEXT'],
    ['embed_model', 'TEXT'],
  ]) {
    if (!docCols.includes(name)) db.exec(`ALTER TABLE kb_documents ADD COLUMN ${name} ${type}`);
  }
  const chunkCols = db.prepare('PRAGMA table_info(kb_chunks)').all().map((c) => c.name);
  if (!chunkCols.includes('embedding')) {
    db.exec(`ALTER TABLE kb_chunks ADD COLUMN embedding TEXT`);
  }
}

function slugify(name) {
  const s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || `kb-${randomUUID().slice(0, 8)}`;
}

export function listKnowledgeBases() {
  ensureKbTables();
  const db = getDb();
  const rows = db.prepare('SELECT * FROM knowledge_bases ORDER BY name').all();
  return rows.map((r) => {
    const docCount = db.prepare('SELECT COUNT(*) AS c FROM kb_documents WHERE kb_id = ?').get(r.id).c;
    const chunkCount = db.prepare('SELECT COUNT(*) AS c FROM kb_chunks WHERE kb_id = ?').get(r.id).c;
    const vectorCount = db
      .prepare(
        `SELECT COUNT(*) AS c FROM kb_chunks WHERE kb_id = ? AND embedding IS NOT NULL AND embedding != ''`
      )
      .get(r.id).c;
    return {
      id: r.id,
      name: r.name,
      description: r.description || '',
      updatedAt: r.updated_at,
      docCount,
      chunkCount,
      vectorCount,
      retrieval: vectorCount > 0 ? 'hybrid' : 'bm25',
    };
  });
}

export function getKnowledgeBase(id) {
  ensureKbTables();
  const db = getDb();
  const row = db.prepare('SELECT * FROM knowledge_bases WHERE id = ?').get(id);
  if (!row) return null;
  const docs = listDocuments(id);
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    updatedAt: row.updated_at,
    documents: docs,
  };
}

export function saveKnowledgeBase({ id, name, description = '' }) {
  ensureKbTables();
  if (!name?.trim()) throw new Error('知识库名称不能为空');
  const db = getDb();
  const kid = (id || slugify(name)).trim();
  const existing = db.prepare('SELECT id FROM knowledge_bases WHERE id = ?').get(kid);
  if (existing) {
    db.prepare(`UPDATE knowledge_bases SET name = ?, description = ?, updated_at = ? WHERE id = ?`).run(
      name.trim(),
      description || '',
      nowIso(),
      kid
    );
  } else {
    db.prepare(`INSERT INTO knowledge_bases (id, name, description, updated_at) VALUES (?, ?, ?, ?)`).run(
      kid,
      name.trim(),
      description || '',
      nowIso()
    );
  }
  return getKnowledgeBase(kid);
}

export function deleteKnowledgeBase(id) {
  ensureKbTables();
  const db = getDb();
  const row = db.prepare('SELECT id FROM knowledge_bases WHERE id = ?').get(id);
  if (!row) return false;
  db.prepare('DELETE FROM kb_chunks WHERE kb_id = ?').run(id);
  db.prepare('DELETE FROM kb_documents WHERE kb_id = ?').run(id);
  db.prepare('DELETE FROM knowledge_bases WHERE id = ?').run(id);
  const dir = path.join(UPLOAD_DIR, safeSeg(id));
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  return true;
}

export function listDocuments(kbId) {
  ensureKbTables();
  const db = getDb();
  return db
    .prepare(
      `SELECT id, kb_id, title, updated_at, source_name, mime, embed_status, embed_model,
              LENGTH(content) AS content_length
       FROM kb_documents WHERE kb_id = ? ORDER BY title`
    )
    .all(kbId)
    .map((r) => {
      const chunkCount = db.prepare('SELECT COUNT(*) AS c FROM kb_chunks WHERE doc_id = ?').get(r.id).c;
      return {
        id: r.id,
        kbId: r.kb_id,
        title: r.title,
        updatedAt: r.updated_at,
        contentLength: r.content_length,
        sourceName: r.source_name || '',
        mime: r.mime || '',
        embedStatus: r.embed_status || 'lexical',
        embedModel: r.embed_model || '',
        chunkCount,
      };
    });
}

export function getDocument(docId) {
  ensureKbTables();
  const db = getDb();
  const row = db.prepare('SELECT * FROM kb_documents WHERE id = ?').get(docId);
  if (!row) return null;
  const chunkCount = db.prepare('SELECT COUNT(*) AS c FROM kb_chunks WHERE doc_id = ?').get(docId).c;
  return {
    id: row.id,
    kbId: row.kb_id,
    title: row.title,
    content: row.content,
    updatedAt: row.updated_at,
    sourceName: row.source_name || '',
    mime: row.mime || '',
    filePath: row.file_path || '',
    embedStatus: row.embed_status || 'lexical',
    embedModel: row.embed_model || '',
    chunkCount,
  };
}

function persistUpload(kbId, docId, filename, buffer) {
  const ext = path.extname(filename || '').slice(0, 12);
  const dir = path.join(UPLOAD_DIR, safeSeg(kbId));
  mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `${safeSeg(docId)}${ext}`);
  writeFileSync(dest, buffer);
  return dest;
}

function removeUpload(filePath) {
  if (!filePath) return;
  try {
    if (existsSync(filePath)) rmSync(filePath, { force: true });
  } catch {
    /* ignore */
  }
}

async function reindexDocument(db, docId, kbId, content) {
  db.prepare('DELETE FROM kb_chunks WHERE doc_id = ?').run(docId);
  const chunks = chunkText(content);
  const insert = db.prepare(
    `INSERT INTO kb_chunks (doc_id, kb_id, chunk_index, content, updated_at, embedding)
     VALUES (?, ?, ?, ?, ?, NULL)`
  );
  const ts = nowIso();
  chunks.forEach((c, i) => insert.run(docId, kbId, i, c, ts));

  let embedStatus = 'lexical';
  let embedModel = '';
  if (chunks.length && embeddingsEnabled()) {
    try {
      const vectors = await embedTexts(chunks);
      const update = db.prepare(`UPDATE kb_chunks SET embedding = ? WHERE doc_id = ? AND chunk_index = ?`);
      let ok = 0;
      vectors.forEach((v, i) => {
        if (!v) return;
        update.run(JSON.stringify(v), docId, i);
        ok += 1;
      });
      if (ok > 0) {
        embedStatus = ok === chunks.length ? 'ready' : 'partial';
        embedModel = embedConfig().model;
      } else {
        embedStatus = 'failed';
      }
    } catch (err) {
      log.warn('kb_embed_failed', { docId, error: err.message || String(err) });
      embedStatus = 'failed';
    }
  }

  db.prepare(`UPDATE kb_documents SET embed_status = ?, embed_model = ? WHERE id = ?`).run(
    embedStatus,
    embedModel,
    docId
  );
  return { chunkCount: chunks.length, embedStatus, embedModel };
}

export async function upsertDocument({
  kbId,
  id,
  title,
  content,
  sourceName = '',
  mime = '',
  filePath = '',
} = {}) {
  ensureKbTables();
  if (!kbId) throw new Error('缺少 kbId');
  if (!title?.trim()) throw new Error('文档标题不能为空');
  if (!String(content || '').trim()) throw new Error('文档内容不能为空');

  const db = getDb();
  const kb = db.prepare('SELECT id FROM knowledge_bases WHERE id = ?').get(kbId);
  if (!kb) throw new Error(`知识库不存在: ${kbId}`);

  const docId = (id || randomUUID()).trim();
  const existing = db.prepare('SELECT id, file_path FROM kb_documents WHERE id = ?').get(docId);
  const ts = nowIso();
  if (existing) {
    if (filePath && existing.file_path && existing.file_path !== filePath) {
      removeUpload(existing.file_path);
    }
    db.prepare(
      `UPDATE kb_documents SET kb_id = ?, title = ?, content = ?, updated_at = ?,
        source_name = COALESCE(NULLIF(?, ''), source_name),
        mime = COALESCE(NULLIF(?, ''), mime),
        file_path = COALESCE(NULLIF(?, ''), file_path)
       WHERE id = ?`
    ).run(kbId, title.trim(), content, ts, sourceName, mime, filePath, docId);
  } else {
    db.prepare(
      `INSERT INTO kb_documents (id, kb_id, title, content, updated_at, source_name, mime, file_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(docId, kbId, title.trim(), content, ts, sourceName || '', mime || '', filePath || '');
  }
  const indexed = await reindexDocument(db, docId, kbId, content);
  db.prepare(`UPDATE knowledge_bases SET updated_at = ? WHERE id = ?`).run(ts, kbId);
  return { ...getDocument(docId), ...indexed };
}

export async function ingestUploadedFile({ kbId, id, title, filename, mime, buffer } = {}) {
  if (!kbId) throw new Error('缺少 kbId');
  if (!buffer?.length) throw new Error('请选择要上传的文件');
  const text = await extractText({ buffer, filename, mime });
  if (!String(text).trim()) throw new Error('未能从文件中提取到文本');
  const docId = (id || randomUUID()).trim();
  const stored = persistUpload(kbId, docId, filename, buffer);
  const docTitle = (title || '').trim() || String(filename || '未命名').replace(/\.[^.]+$/, '');
  return upsertDocument({
    kbId,
    id: docId,
    title: docTitle,
    content: text,
    sourceName: filename || '',
    mime: mime || '',
    filePath: stored,
  });
}

export function deleteDocument(docId) {
  ensureKbTables();
  const db = getDb();
  const row = db.prepare('SELECT kb_id, file_path FROM kb_documents WHERE id = ?').get(docId);
  if (!row) return false;
  db.prepare('DELETE FROM kb_chunks WHERE doc_id = ?').run(docId);
  db.prepare('DELETE FROM kb_documents WHERE id = ?').run(docId);
  db.prepare(`UPDATE knowledge_bases SET updated_at = ? WHERE id = ?`).run(nowIso(), row.kb_id);
  removeUpload(row.file_path);
  return true;
}

export function tokenize(text) {
  const q = String(text || '')
    .toLowerCase()
    .trim();
  if (!q) return [];
  const tokens = [];
  const parts = q
    .split(/[\s,，。．.？?！!；;：:、/\\|（）()【】\[\]「」""'']+/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const p of parts) {
    if (p.length >= 2) tokens.push(p);
    const compact = p.replace(/[^\u4e00-\u9fff]/g, '');
    for (let i = 0; i < compact.length - 1; i++) {
      tokens.push(compact.slice(i, i + 2));
    }
  }
  return tokens;
}

function bm25Scores(queryTokens, docs) {
  const N = docs.length;
  if (!N || !queryTokens.length) return docs.map(() => 0);
  const k1 = 1.5;
  const b = 0.75;
  const avgdl = docs.reduce((s, d) => s + d.tokens.length, 0) / N;
  const df = new Map();
  for (const d of docs) {
    const seen = new Set(d.tokens);
    for (const t of seen) df.set(t, (df.get(t) || 0) + 1);
  }
  const tfQuery = new Map();
  for (const t of queryTokens) tfQuery.set(t, (tfQuery.get(t) || 0) + 1);
  const uniqueQ = [...tfQuery.keys()];

  return docs.map((d) => {
    const tf = new Map();
    for (const t of d.tokens) tf.set(t, (tf.get(t) || 0) + 1);
    const dl = d.tokens.length || 1;
    let score = 0;
    for (const t of uniqueQ) {
      const n = df.get(t) || 0;
      if (!n) continue;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const f = tf.get(t) || 0;
      if (!f) continue;
      const denom = f + k1 * (1 - b + b * (dl / Math.max(avgdl, 1)));
      score += idf * ((f * (k1 + 1)) / denom);
    }
    return score;
  });
}

function minmax(values) {
  if (!values.length) return [];
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min;
  if (span <= 0) return values.map((v) => (v > 0 ? 1 : 0));
  return values.map((v) => (v - min) / span);
}

function lexicalBonus(content, title, query) {
  const text = String(content || '').toLowerCase();
  const titleL = String(title || '').toLowerCase();
  const q = query.toLowerCase().trim();
  let score = 0;
  if (q && text.includes(q)) score += 8;
  if (q && titleL.includes(q)) score += 6;
  return score;
}

/**
 * 混合检索：BM25 + 短语加成；有向量时与余弦相似度融合。
 */
export async function retrieve({ kbIds = [], query, topK = 4 } = {}) {
  ensureKbTables();
  const q = String(query || '').trim();
  if (!q || !kbIds?.length) return [];

  const db = getDb();
  const placeholders = kbIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT c.content, c.chunk_index, c.doc_id, c.kb_id, c.embedding, d.title
       FROM kb_chunks c
       JOIN kb_documents d ON d.id = c.doc_id
       WHERE c.kb_id IN (${placeholders})`
    )
    .all(...kbIds);

  if (!rows.length) return [];

  const docs = rows.map((row) => ({
    ...row,
    tokens: tokenize(`${row.title}\n${row.content}`),
    vector: parseEmbedding(row.embedding),
  }));
  const qTokens = tokenize(q);
  const lexical = bm25Scores(qTokens, docs);
  const bonus = docs.map((d) => lexicalBonus(d.content, d.title, q));
  const lexicalCombined = lexical.map((s, i) => s + bonus[i] * 0.15);
  const lexN = minmax(lexicalCombined);

  let vecN = docs.map(() => 0);
  let usedVector = false;
  const hasVectors = docs.some((d) => d.vector);
  if (hasVectors && embeddingsEnabled()) {
    try {
      const [qVec] = await embedTexts([q]);
      if (qVec) {
        const raw = docs.map((d) => (d.vector ? cosine(qVec, d.vector) : 0));
        vecN = minmax(raw);
        usedVector = raw.some((v) => v > 0);
      }
    } catch (err) {
      log.warn('kb_query_embed_failed', { error: err.message || String(err) });
    }
  }

  const scored = docs.map((row, i) => {
    const vectorScore = vecN[i] || 0;
    const lexicalScore = lexN[i] || 0;
    const score = usedVector ? 0.62 * vectorScore + 0.38 * lexicalScore : lexicalScore;
    return {
      text: row.content,
      score: Math.round(score * 10000) / 10000,
      lexicalScore: Math.round(lexicalScore * 10000) / 10000,
      vectorScore: Math.round(vectorScore * 10000) / 10000,
      mode: usedVector ? 'hybrid' : 'bm25',
      source: row.title,
      docId: row.doc_id,
      kbId: row.kb_id,
      chunkIndex: row.chunk_index,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);
  return scored.filter((h) => h.score > 0).slice(0, Math.max(1, Math.min(topK, 10)));
}

export async function retrieveForApp(app, query, topK = 4) {
  const kbIds = app?.kbIds || [];
  return retrieve({ kbIds, query, topK });
}

function loadPrimarySeedDoc() {
  const file = path.join(BUNDLED_KB, `${PRIMARY_KB.id}.md`);
  if (existsSync(file)) {
    const content = readFileSync(file, 'utf8');
    const titleLine = content.match(/^#\s+(.+)$/m);
    return {
      id: PRIMARY_KB.id,
      title: titleLine ? titleLine[1].trim() : PRIMARY_KB.name,
      content,
    };
  }
  return {
    id: PRIMARY_KB.id,
    title: PRIMARY_KB.name,
    content: DEFAULT_RELEASE_MD,
  };
}

async function ensurePrimaryKnowledge() {
  saveKnowledgeBase(PRIMARY_KB);
  const db = getDb();
  const exists = db.prepare('SELECT id FROM kb_documents WHERE id = ?').get(PRIMARY_KB.id);
  if (exists) return;
  const doc = loadPrimarySeedDoc();
  await upsertDocument({
    kbId: PRIMARY_KB.id,
    id: doc.id,
    title: doc.title,
    content: doc.content,
    sourceName: `${PRIMARY_KB.id}.md`,
    mime: 'text/markdown',
  });
}

/** 空库时种入内置发布手册知识库 */
export async function seedKnowledgeIfEmpty() {
  ensureKbTables();
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS c FROM knowledge_bases').get().c;
  if (count > 0) {
    await ensureBundledKnowledge();
    return;
  }
  await ensurePrimaryKnowledge();
}

/** 确保内置发布手册存在（不覆盖用户已改文档） */
export async function ensureBundledKnowledge() {
  ensureKbTables();
  const db = getDb();
  const row = db.prepare('SELECT id FROM knowledge_bases WHERE id = ?').get(PRIMARY_KB.id);
  if (row) {
    const docCount = db
      .prepare('SELECT COUNT(*) AS c FROM kb_documents WHERE kb_id = ?')
      .get(PRIMARY_KB.id).c;
    if (docCount > 0) return;
  }
  await ensurePrimaryKnowledge();
}

const DEFAULT_RELEASE_MD = `# 研发发布手册

## 发布窗口
工作日 10:00–11:30、14:00–16:00；周五下午与节前下午默认不发。

## 发布前检查
CI 全绿、变更说明、回滚方案、相关方确认。

## 灰度与回滚
默认 5%→20%→50%→100%；异常立即暂停并评估回滚。
`;

export { ensureKbTables, PRIMARY_KB, embeddingsEnabled };
