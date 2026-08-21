/**
 * 文档生成器注册表。
 * 当前：pptx；预留：xlsx / docx。
 */
import { generatePptx, pptxToolSchema } from './pptx.js';

/** @type {Record<string, { schema: object, generate: Function, ready: boolean }>} */
export const GENERATORS = {
  pptx: {
    ready: true,
    schema: pptxToolSchema,
    generate: generatePptx,
  },
  xlsx: {
    ready: false,
    schema: {
      name: 'generate_xlsx',
      description: '（规划中）生成 Excel 表格。当前未实现，请勿调用。',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          sheets: { type: 'array' },
        },
        required: ['title'],
      },
    },
    generate: async () => {
      throw new Error('generate_xlsx 尚未实现，请先使用 generate_pptx');
    },
  },
  docx: {
    ready: false,
    schema: {
      name: 'generate_docx',
      description: '（规划中）生成 Word 文档。当前未实现，请勿调用。',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          sections: { type: 'array' },
        },
        required: ['title'],
      },
    },
    generate: async () => {
      throw new Error('generate_docx 尚未实现，请先使用 generate_pptx');
    },
  },
};

/** 仅注册已就绪的工具，避免模型误调未实现能力 */
export function listReadyTools() {
  return Object.values(GENERATORS)
    .filter((g) => g.ready)
    .map((g) => g.schema);
}

export function listCapabilities() {
  return Object.entries(GENERATORS).map(([type, g]) => ({
    type,
    tool: g.schema.name,
    ready: g.ready,
    description: g.schema.description,
  }));
}
