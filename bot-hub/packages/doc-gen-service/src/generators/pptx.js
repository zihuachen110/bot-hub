/**
 * PPTX 生成器（pptxgenjs）
 */
import PptxGenJS from 'pptxgenjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const THEMES = {
  blue: {
    bg: '0F172A',
    accent: '38BDF8',
    title: 'F8FAFC',
    body: 'E2E8F0',
    muted: '94A3B8',
    card: '1E293B',
  },
  light: {
    bg: 'F8FAFC',
    accent: '0369A1',
    title: '0F172A',
    body: '334155',
    muted: '64748B',
    card: 'FFFFFF',
  },
  green: {
    bg: '052E16',
    accent: '4ADE80',
    title: 'F0FDF4',
    body: 'DCFCE7',
    muted: '86EFAC',
    card: '14532D',
  },
};

function pickTheme(name) {
  const key = String(name || 'blue').toLowerCase();
  return THEMES[key] || THEMES.blue;
}

function normalizeSlides(input) {
  if (Array.isArray(input)) return input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : parsed?.slides || [];
    } catch {
      return [];
    }
  }
  if (input && typeof input === 'object' && Array.isArray(input.slides)) {
    return input.slides;
  }
  return [];
}

function addTitleSlide(pptx, slide, theme, deck) {
  const s = pptx.addSlide();
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: '100%',
    h: '100%',
    fill: { color: theme.bg },
  });
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: '100%',
    fill: { color: theme.accent },
  });
  s.addText(slide.title || deck.title || '演示文稿', {
    x: 0.7,
    y: 2.1,
    w: 8.5,
    h: 1.2,
    fontSize: 36,
    bold: true,
    color: theme.title,
    fontFace: 'Microsoft YaHei',
  });
  const subtitle = slide.subtitle || deck.subtitle || '';
  if (subtitle) {
    s.addText(subtitle, {
      x: 0.7,
      y: 3.4,
      w: 8.5,
      h: 0.5,
      fontSize: 18,
      color: theme.muted,
      fontFace: 'Microsoft YaHei',
    });
  }
  if (deck.author) {
    s.addText(deck.author, {
      x: 0.7,
      y: 4.8,
      w: 8.5,
      h: 0.35,
      fontSize: 14,
      color: theme.muted,
      fontFace: 'Microsoft YaHei',
    });
  }
}

function addSectionSlide(pptx, slide, theme) {
  const s = pptx.addSlide();
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: '100%',
    h: '100%',
    fill: { color: theme.bg },
  });
  s.addText(slide.title || '章节', {
    x: 0.7,
    y: 2.4,
    w: 8.5,
    h: 1,
    fontSize: 32,
    bold: true,
    color: theme.accent,
    fontFace: 'Microsoft YaHei',
  });
  if (slide.subtitle) {
    s.addText(slide.subtitle, {
      x: 0.7,
      y: 3.5,
      w: 8.5,
      h: 0.5,
      fontSize: 16,
      color: theme.muted,
      fontFace: 'Microsoft YaHei',
    });
  }
}

function addBulletsSlide(pptx, slide, theme) {
  const s = pptx.addSlide();
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: '100%',
    h: '100%',
    fill: { color: theme.bg },
  });
  s.addText(slide.title || '要点', {
    x: 0.6,
    y: 0.4,
    w: 8.8,
    h: 0.7,
    fontSize: 26,
    bold: true,
    color: theme.title,
    fontFace: 'Microsoft YaHei',
  });
  const bullets = (slide.bullets || []).filter(Boolean).map((t) => String(t));
  if (bullets.length) {
    s.addText(
      bullets.map((text) => ({
        text,
        options: { bullet: true, breakLine: true },
      })),
      {
        x: 0.8,
        y: 1.4,
        w: 8.4,
        h: 3.8,
        fontSize: 18,
        color: theme.body,
        fontFace: 'Microsoft YaHei',
        paraSpaceAfter: 10,
      }
    );
  }
}

function addTwoColumnSlide(pptx, slide, theme) {
  const s = pptx.addSlide();
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: '100%',
    h: '100%',
    fill: { color: theme.bg },
  });
  s.addText(slide.title || '对比', {
    x: 0.6,
    y: 0.4,
    w: 8.8,
    h: 0.7,
    fontSize: 26,
    bold: true,
    color: theme.title,
    fontFace: 'Microsoft YaHei',
  });

  const left = (slide.left || []).map(String);
  const right = (slide.right || []).map(String);

  s.addShape(pptx.ShapeType.roundRect, {
    x: 0.5,
    y: 1.3,
    w: 4.3,
    h: 3.6,
    fill: { color: theme.card },
    rectRadius: 0.1,
  });
  s.addShape(pptx.ShapeType.roundRect, {
    x: 5.2,
    y: 1.3,
    w: 4.3,
    h: 3.6,
    fill: { color: theme.card },
    rectRadius: 0.1,
  });

  if (left.length) {
    s.addText(
      left.map((text) => ({ text, options: { bullet: true, breakLine: true } })),
      {
        x: 0.75,
        y: 1.55,
        w: 3.8,
        h: 3.2,
        fontSize: 15,
        color: theme.body,
        fontFace: 'Microsoft YaHei',
      }
    );
  }
  if (right.length) {
    s.addText(
      right.map((text) => ({ text, options: { bullet: true, breakLine: true } })),
      {
        x: 5.45,
        y: 1.55,
        w: 3.8,
        h: 3.2,
        fontSize: 15,
        color: theme.body,
        fontFace: 'Microsoft YaHei',
      }
    );
  }
}

function addClosingSlide(pptx, slide, theme, deck) {
  const s = pptx.addSlide();
  s.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: '100%',
    h: '100%',
    fill: { color: theme.bg },
  });
  s.addText(slide.title || '谢谢', {
    x: 0.7,
    y: 2.3,
    w: 8.5,
    h: 0.9,
    fontSize: 36,
    bold: true,
    color: theme.title,
    fontFace: 'Microsoft YaHei',
    align: 'center',
  });
  const sub = slide.subtitle || deck.subtitle || '欢迎提问与交流';
  s.addText(sub, {
    x: 0.7,
    y: 3.4,
    w: 8.5,
    h: 0.5,
    fontSize: 16,
    color: theme.muted,
    fontFace: 'Microsoft YaHei',
    align: 'center',
  });
}

/**
 * @param {object} deck
 * @param {{ outputDir: string, publicBase: string }} ctx
 */
export async function generatePptx(deck, ctx) {
  const title = String(deck.title || '未命名演示').trim() || '未命名演示';
  const theme = pickTheme(deck.theme);
  let slides = normalizeSlides(deck.slides ?? deck.slidesJson);
  if (!slides.length) {
    slides = [
      { layout: 'title', title, subtitle: deck.subtitle || '' },
      {
        layout: 'bullets',
        title: '内容概要',
        bullets: ['请补充幻灯片要点'],
      },
      { layout: 'closing', title: '谢谢' },
    ];
  }

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE', width: 10, height: 5.625 });
  pptx.layout = 'WIDE';
  pptx.author = deck.author || 'Bot Hub Doc Gen';
  pptx.title = title;
  pptx.subject = deck.subtitle || '';

  for (const slide of slides.slice(0, 30)) {
    const layout = String(slide.layout || 'bullets').toLowerCase();
    if (layout === 'title' || layout === 'cover') {
      addTitleSlide(pptx, slide, theme, deck);
    } else if (layout === 'section' || layout === 'chapter') {
      addSectionSlide(pptx, slide, theme);
    } else if (layout === 'two_column' || layout === 'two-column' || layout === 'columns') {
      addTwoColumnSlide(pptx, slide, theme);
    } else if (layout === 'closing' || layout === 'end' || layout === 'thanks') {
      addClosingSlide(pptx, slide, theme, deck);
    } else {
      addBulletsSlide(pptx, slide, theme);
    }
  }

  const id = randomUUID().slice(0, 8);
  const safe = title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40) || 'deck';
  const filename = `${safe}-${id}.pptx`;
  const filePath = path.join(ctx.outputDir, filename);
  await pptx.writeFile({ fileName: filePath });

  return {
    id,
    type: 'pptx',
    title,
    filename,
    path: filePath,
    url: `${ctx.publicBase}/files/${encodeURIComponent(filename)}`,
    slideCount: Math.min(slides.length, 30),
    theme: deck.theme || 'blue',
  };
}

export const pptxToolSchema = {
  name: 'generate_pptx',
  description:
    '根据结构化大纲生成 PowerPoint（.pptx）。传入 title 与 slides 数组；layout 支持 title/section/bullets/two_column/closing。',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '演示文稿标题' },
      subtitle: { type: 'string', description: '副标题' },
      author: { type: 'string', description: '作者/汇报人' },
      theme: {
        type: 'string',
        description: '主题配色：blue | light | green',
        enum: ['blue', 'light', 'green'],
      },
      slides: {
        type: 'array',
        description: '幻灯片列表',
        items: {
          type: 'object',
          properties: {
            layout: {
              type: 'string',
              description: 'title | section | bullets | two_column | closing',
            },
            title: { type: 'string' },
            subtitle: { type: 'string' },
            bullets: { type: 'array', items: { type: 'string' } },
            left: { type: 'array', items: { type: 'string' } },
            right: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      slidesJson: {
        type: 'string',
        description: '可选：slides 的 JSON 字符串（当无法传数组时使用）',
      },
    },
    required: ['title'],
  },
};
