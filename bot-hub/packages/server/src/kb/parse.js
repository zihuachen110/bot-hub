/**
 * 知识库文件抽文本：txt/md/html/csv/json + PDF + Word。
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.csv', '.json', '.html', '.htm', '.xml', '.log']);

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

export function sniffExt(filename = '', mime = '') {
  const ext = path.extname(filename || '').toLowerCase();
  if (ext) return ext;
  const m = String(mime || '').toLowerCase();
  if (m.includes('pdf')) return '.pdf';
  if (m.includes('wordprocessingml') || m.includes('msword')) return '.docx';
  if (m.includes('html')) return '.html';
  if (m.includes('markdown')) return '.md';
  return '.txt';
}

export function supportedUpload(filename, mime) {
  const ext = sniffExt(filename, mime);
  return TEXT_EXTS.has(ext) || ext === '.pdf' || ext === '.docx';
}

export async function extractText({ buffer, filename = '', mime = '' }) {
  if (!buffer?.length) throw new Error('文件为空');
  const ext = sniffExt(filename, mime);
  if (ext === '.pdf') return extractPdf(buffer);
  if (ext === '.docx') return extractDocx(buffer);
  if (ext === '.doc') {
    throw new Error('暂不支持旧版 .doc，请另存为 .docx 或 PDF');
  }
  const raw = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (ext === '.html' || ext === '.htm') return stripHtml(raw);
  if (ext === '.json') {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }
  return raw;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

async function extractPdf(buffer) {
  let pdfParse;
  try {
    pdfParse = require('pdf-parse/lib/pdf-parse.js');
  } catch {
    throw new Error('未安装 PDF 解析依赖，请在 bot-hub 目录执行 npm install');
  }
  let data;
  try {
    data = await pdfParse(buffer);
  } catch (err) {
    throw new Error(`PDF 解析失败：${err.message || err}`);
  }
  const text = String(data?.text || '').replace(/\u0000/g, '').trim();
  if (!text) {
    throw new Error('PDF 未提取到文字（可能是扫描件，需 OCR）');
  }
  return text;
}

async function extractDocx(buffer) {
  let mammoth;
  try {
    mammoth = (await import('mammoth')).default || (await import('mammoth'));
  } catch {
    throw new Error('未安装 Word 解析依赖，请在 bot-hub 目录执行 npm install');
  }
  try {
    const result = await mammoth.extractRawText({ buffer });
    const text = String(result?.value || '').trim();
    if (!text) throw new Error('Word 文档没有可提取的正文');
    return text;
  } catch (err) {
    throw new Error(`Word 解析失败：${err.message || err}`);
  }
}
