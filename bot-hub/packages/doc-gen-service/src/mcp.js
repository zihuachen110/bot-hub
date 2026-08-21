/**
 * MCP 工具实现与 JSON-RPC 处理（与 project-service 协议对齐）
 */
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERATORS, listCapabilities, listReadyTools } from './generators/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, 'skills');
const PROTOCOL = '2024-11-05';

/** @type {{ outputDir: string, publicBase: string }} */
let ctx = {
  outputDir: path.join(ROOT, 'output'),
  publicBase: 'http://127.0.0.1:3782',
};

export function setDocGenContext(next) {
  ctx = { ...ctx, ...next };
}

export function getDocGenContext() {
  return ctx;
}

function listSkillResources() {
  if (!existsSync(SKILLS_DIR)) return [];
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const md = path.join(SKILLS_DIR, d.name, 'SKILL.md');
      if (!existsSync(md)) return null;
      const raw = readFileSync(md, 'utf8');
      let description = '';
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith('description:')) {
          description = line.split(':').slice(1).join(':').trim();
          break;
        }
      }
      return {
        uri: `skill://${d.name}`,
        name: d.name,
        description: description || `Skill ${d.name}`,
        mimeType: 'text/markdown',
      };
    })
    .filter(Boolean);
}

function readSkillResource(uri) {
  const name = String(uri || '').replace(/^skill:\/\//, '').trim();
  const md = path.join(SKILLS_DIR, name, 'SKILL.md');
  if (!existsSync(md)) throw new Error(`Resource not found: ${uri}`);
  return {
    uri,
    mimeType: 'text/markdown',
    text: readFileSync(md, 'utf8'),
  };
}

function listOutputs(limit = 20) {
  if (!existsSync(ctx.outputDir)) return [];
  return readdirSync(ctx.outputDir)
    .filter((f) => /\.(pptx|xlsx|docx)$/i.test(f))
    .map((filename) => {
      const full = path.join(ctx.outputDir, filename);
      const st = statSync(full);
      return {
        filename,
        size: st.size,
        mtime: st.mtime.toISOString(),
        url: `${ctx.publicBase}/files/${encodeURIComponent(filename)}`,
      };
    })
    .sort((a, b) => (a.mtime < b.mtime ? 1 : -1))
    .slice(0, limit);
}

function formatArtifact(meta) {
  return [
    `已生成 ${String(meta.type || '').toUpperCase()}`,
    `标题：${meta.title}`,
    meta.slideCount != null ? `页数：${meta.slideCount}` : null,
    `文件：${meta.filename}`,
    `下载：${meta.url}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const EXTRA_TOOLS = [
  {
    name: 'list_doc_capabilities',
    description: '列出文档生成能力（哪些格式已就绪 / 规划中）',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_generated_docs',
    description: '列出最近生成的文档文件及下载链接',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回条数，默认 20' },
      },
    },
  },
];

export function listTools() {
  return [...listReadyTools(), ...EXTRA_TOOLS];
}

export async function callTool(name, args = {}) {
  if (name === 'list_doc_capabilities') {
    const caps = listCapabilities();
    const lines = caps.map(
      (c) => `- ${c.type}: ${c.ready ? '已就绪' : '规划中'}（工具 ${c.tool}）`
    );
    return { text: `文档生成能力：\n${lines.join('\n')}`, isError: false };
  }

  if (name === 'list_generated_docs') {
    const items = listOutputs(Number(args.limit) || 20);
    if (!items.length) return { text: '暂无已生成文档。', isError: false };
    const lines = items.map((f) => `- ${f.filename}（${f.url}）`);
    return { text: `最近生成文件：\n${lines.join('\n')}`, isError: false };
  }

  if (name === 'generate_pptx') {
    const meta = await GENERATORS.pptx.generate(args || {}, ctx);
    return { text: formatArtifact(meta), isError: false, meta };
  }

  if (name === 'generate_xlsx' || name === 'generate_docx') {
    const type = name.replace('generate_', '');
    return {
      text: `${name} 尚未实现。可用：generate_pptx。能力清单请调 list_doc_capabilities。`,
      isError: true,
    };
  }

  return { text: `未知工具: ${name}`, isError: true };
}

function rpcResult(id, payload) {
  return { jsonrpc: '2.0', id, result: payload };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function rpcText(id, text, isError = false) {
  return rpcResult(id, {
    content: [{ type: 'text', text }],
    isError,
  });
}

export async function handleRpc(msg) {
  const method = msg?.method;
  const reqId = msg?.id;
  if (method == null || reqId == null) return null;

  if (method === 'initialize') {
    const requested = msg.params?.protocolVersion || PROTOCOL;
    return rpcResult(reqId, {
      protocolVersion: requested,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
      },
      serverInfo: { name: 'bot-hub-doc-gen-mcp', version: '0.1.0' },
    });
  }

  if (method === 'ping') return rpcResult(reqId, {});

  if (method === 'tools/list') {
    return rpcResult(reqId, { tools: listTools() });
  }

  if (method === 'resources/list') {
    return rpcResult(reqId, { resources: listSkillResources() });
  }

  if (method === 'resources/read') {
    const uri = msg.params?.uri || '';
    try {
      return rpcResult(reqId, { contents: [readSkillResource(uri)] });
    } catch {
      return rpcError(reqId, -32002, `Resource not found: ${uri}`);
    }
  }

  if (method === 'tools/call') {
    const name = msg.params?.name;
    const args = msg.params?.arguments || {};
    try {
      const { text, isError } = await callTool(name, args);
      return rpcText(reqId, text, isError);
    } catch (err) {
      return rpcText(reqId, `工具失败: ${err.message || err}`, true);
    }
  }

  return rpcError(reqId, -32601, `Method not found: ${method}`);
}
