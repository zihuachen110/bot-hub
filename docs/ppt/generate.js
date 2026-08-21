const pptxgen = require("pptxgenjs");
const path = require("path");

let pres = new pptxgen();
pres.author = "陈龙";
pres.title = "插件化 AI 机器人中台 — Bot Hub";

// ============================================================
// SLIDE DIMENSIONS
// ============================================================
pres.layout = "LAYOUT_16x9";
const SLIDE_W = 10;
const SLIDE_H = 5.625;
const MARGIN = 0.5;
const CONTENT_X = MARGIN;
const CONTENT_Y = MARGIN;
const CONTENT_W = SLIDE_W - 2 * MARGIN;
const CONTENT_H = SLIDE_H - 2 * MARGIN;
const CENTER_X = SLIDE_W / 2;
const CENTER_Y = SLIDE_H / 2;

// ============================================================
// COLOR PALETTE — Ocean Gradient
// ============================================================
const C = {
  primary: "065A82",
  secondary: "1C7293",
  accent: "21295C",
  deepBlue: "0A4D68",
  light: "F0F7FA",
  lighter: "E8F4F8",
  white: "FFFFFF",
  text: "21295C",
  textLight: "5A7A8C",
  cardBg: "FFFFFF",
  dark: "0A2540",
};

// ============================================================
// CONTAINER SYSTEM
// ============================================================
function createVirtualNode(type, data, parentX = 0, parentY = 0) {
  const opts = data.opts || {};
  const node = {
    type, data,
    absX: parentX + (opts.x || 0),
    absY: parentY + (opts.y || 0),
    w: opts.w || 0, h: opts.h || 0,
    children: [],
  };
  node.addShape = function (shapeType, opts = {}) {
    const child = createVirtualNode("shape", { shapeType, opts }, node.absX, node.absY);
    node.children.push(child);
    return child;
  };
  node.addText = function (text, opts = {}) {
    const safeOpts = { fit: "shrink", ...opts };
    const bulletRe = /^(?:[\u2022\u2023\u25E6\u2043\u2219\u00B7\u25CF\u25CB\u2013\u2014]\s*|\-\s+)/;
    if (Array.isArray(text)) {
      text = text.map((item) => {
        if (item && item.options && item.options.bullet && typeof item.text === "string") {
          return { ...item, text: item.text.replace(bulletRe, "") };
        }
        return item;
      });
    }
    const child = createVirtualNode("text", { text, opts: safeOpts }, node.absX, node.absY);
    node.children.push(child);
    return child;
  };
  node.addImage = function (opts = {}) {
    const child = createVirtualNode("image", { opts }, node.absX, node.absY);
    node.children.push(child);
    return child;
  };
  node.addTable = function (tableData, opts = {}) {
    const child = createVirtualNode("table", { tableData, opts }, node.absX, node.absY);
    node.children.push(child);
    return child;
  };
  return node;
}

function flattenNode(node, realSlide) {
  const absOpts = { ...node.data.opts, x: node.absX, y: node.absY };
  if (node.type === "shape") realSlide.addShape(node.data.shapeType, absOpts);
  else if (node.type === "text") realSlide.addText(node.data.text, absOpts);
  else if (node.type === "image") realSlide.addImage(absOpts);
  else if (node.type === "table") realSlide.addTable(node.data.tableData, absOpts);
  node.children.forEach((child) => flattenNode(child, realSlide));
}

const originalAddSlide = pres.addSlide.bind(pres);
pres.addSlide = function (options) {
  const realSlide = originalAddSlide(options);
  const virtualSlide = {
    children: [],
    _realSlide: realSlide,
    set background(val) { realSlide.background = val; },
    get background() { return realSlide.background; },
    addShape: function (shapeType, opts = {}) {
      const node = createVirtualNode("shape", { shapeType, opts }, 0, 0);
      this.children.push(node);
      return node;
    },
    addText: function (text, opts = {}) {
      const safeOpts = { fit: "shrink", ...opts };
      const node = createVirtualNode("text", { text, opts: safeOpts }, 0, 0);
      this.children.push(node);
      return node;
    },
    addImage: function (opts = {}) {
      const node = createVirtualNode("image", { opts }, 0, 0);
      this.children.push(node);
      return node;
    },
    addTable: function (tableData, opts = {}) {
      const node = createVirtualNode("table", { tableData, opts }, 0, 0);
      this.children.push(node);
      return node;
    },
    addChart: function (chartType, data, opts = {}) {
      realSlide.addChart(chartType, data, opts);
    },
    render: function () {
      this.children.forEach((child) => flattenNode(child, realSlide));
    },
  };
  return virtualSlide;
};

const nodeShadow = { type: "outer", blur: 4, offset: 2, color: "000000", opacity: 0.2 };
const cardShadow = { type: "outer", blur: 6, offset: 3, color: "000000", opacity: 0.15 };

// ============================================================
// SLIDE 1: COVER
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.accent };

  // Top decorative bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.06,
    fill: { color: C.secondary },
  });

  // Left accent bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0.8, y: 1.8, w: 0.06, h: 2.0,
    fill: { color: C.secondary },
  });

  // Bot Hub label
  slide.addText("Bot Hub", {
    x: 1.1, y: 1.6, w: 6, h: 0.5,
    fontSize: 18, fontFace: "Georgia",
    color: C.secondary, bold: true, charSpacing: 2,
  });

  // Main title
  slide.addText("插件化 AI 机器人中台", {
    x: 1.1, y: 2.1, w: 7.5, h: 1.0,
    fontSize: 40, fontFace: "Georgia",
    color: C.white, bold: true, charSpacing: 2.5,
  });

  // Subtitle
  slide.addText("业务系统即插即用的悬浮智能助手", {
    x: 1.1, y: 3.1, w: 7.5, h: 0.6,
    fontSize: 20, fontFace: "Georgia",
    color: "A8C4D4", charSpacing: 1,
  });

  // Bottom info bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: SLIDE_H - 0.55, w: SLIDE_W, h: 0.55,
    fill: { color: C.deepBlue },
  });
  slide.addText("2026 AI 应用大赛  |  报名人：陈龙", {
    x: 0.8, y: SLIDE_H - 0.55, w: 8.4, h: 0.55,
    fontSize: 12, fontFace: "Calibri",
    color: "8AAABF", valign: "middle", charSpacing: 1,
  });

  slide.render();
}

// ============================================================
// SLIDE 2: 应用介绍
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.light };

  // Title bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.9,
    fill: { color: C.primary },
  });
  slide.addText("应用介绍", {
    x: CONTENT_X, y: 0, w: CONTENT_W, h: 0.9,
    fontSize: 28, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1.5,
  });
  // Page number
  slide.addText("01", {
    x: SLIDE_W - 1.0, y: 0, w: 0.5, h: 0.9,
    fontSize: 14, fontFace: "Georgia",
    color: "8AB4C8", valign: "middle", align: "right",
  });

  // Left column — Problem
  const colW = 4.2;
  const colY = 1.2;
  const colH = 3.8;

  let problemCard = slide.addShape(pres.shapes.RECTANGLE, {
    x: CONTENT_X, y: colY, w: colW, h: colH,
    fill: { color: C.white }, shadow: cardShadow,
  });
  // Red accent bar
  problemCard.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: colW, h: 0.5,
    fill: { color: "C0392B" },
  });
  problemCard.addText("行业痛点", {
    x: 0.2, y: 0, w: colW - 0.4, h: 0.5,
    fontSize: 16, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1,
  });
  problemCard.addText([
    { text: "多系统各自对接 AI", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "重复建设聊天界面", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "交互体验不统一", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "AI 能力难以复用", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "接入成本高、周期长", options: { bullet: true, fontSize: 13, color: C.text } },
  ], {
    x: 0.3, y: 0.7, w: colW - 0.6, h: 2.8,
    fontFace: "Calibri", paraSpaceAfter: 8,
  });

  // Arrow — text-based to avoid dangling line endpoint issue
  slide.addText("\u2192", {
    x: CONTENT_X + colW + 0.1, y: colY + colH / 2 - 0.22,
    w: 0.4, h: 0.44,
    fontSize: 30, fontFace: "Calibri",
    color: C.secondary, align: "center", valign: "middle", bold: true,
  });

  // Right column — Solution
  let solutionCard = slide.addShape(pres.shapes.RECTANGLE, {
    x: CONTENT_X + colW + 0.6, y: colY, w: colW, h: colH,
    fill: { color: C.white }, shadow: cardShadow,
  });
  solutionCard.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: colW, h: 0.5,
    fill: { color: C.secondary },
  });
  solutionCard.addText("Bot Hub 方案", {
    x: 0.2, y: 0, w: colW - 0.4, h: 0.5,
    fontSize: 16, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1,
  });
  solutionCard.addText([
    { text: "悬浮机器人壳 — 统一交互入口", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "统一接入中台 — 鉴权 / 路由 / 审计", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "可插拔插件 — 能力按需装配", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "一行脚本嵌入，配置 appId 即可上线", options: { bullet: true, breakLine: true, fontSize: 13, color: C.text } },
    { text: "能力一次开发，多系统共享复用", options: { bullet: true, fontSize: 13, color: C.text } },
  ], {
    x: 0.3, y: 0.7, w: colW - 0.6, h: 2.8,
    fontFace: "Calibri", paraSpaceAfter: 8,
  });

  // Bottom tagline
  slide.addText("定位：多系统统一的 AI 机器人门面与能力装配层，而非重复建设各系统聊天界面", {
    x: CONTENT_X, y: SLIDE_H - 0.5, w: CONTENT_W, h: 0.35,
    fontSize: 11, fontFace: "Calibri",
    color: C.textLight, italic: true, align: "center",
  });

  slide.render();
}

const IMG_DIR = path.join(__dirname, "..", "img");

function addShotSlide({ no, title, caption, file }) {
  let slide = pres.addSlide();
  slide.background = { color: C.light };

  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.68,
    fill: { color: C.primary },
  });
  slide.addText(title, {
    x: CONTENT_X, y: 0, w: CONTENT_W - 0.7, h: 0.68,
    fontSize: 18, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 0.6,
  });
  slide.addText(no, {
    x: SLIDE_W - 1.15, y: 0, w: 0.65, h: 0.68,
    fontSize: 12, fontFace: "Georgia",
    color: "8AB4C8", valign: "middle", align: "right",
  });
  slide.addText(caption, {
    x: CONTENT_X, y: 0.74, w: CONTENT_W, h: 0.28,
    fontSize: 11, fontFace: "Calibri",
    color: C.textLight, italic: true,
  });
  slide.addImage({
    path: path.join(IMG_DIR, file),
    x: 0.4, y: 1.08, w: 9.2, h: 4.28,
    sizing: { type: "contain", w: 9.2, h: 4.28 },
  });
  slide.render();
}

// ============================================================
// 现场演示 · 路线总览
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.light };

  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.9,
    fill: { color: C.primary },
  });
  slide.addText("现场演示 · 两条路线", {
    x: CONTENT_X, y: 0, w: CONTENT_W, h: 0.9,
    fontSize: 28, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1.5,
  });
  slide.addText("Demo", {
    x: SLIDE_W - 1.3, y: 0, w: 0.8, h: 0.9,
    fontSize: 14, fontFace: "Georgia",
    color: "8AB4C8", valign: "middle", align: "right",
  });

  const routes = [
    {
      tag: "路线一",
      title: "勾选知识库 → 即时问答",
      color: "C0392B",
      items: [
        "应用勾选知识检索 + 规章制度",
        "发布助手按手册回答检查项",
        "新建知识库并绑定，提问考勤规则",
      ],
    },
    {
      tag: "路线二",
      title: "MCP + Skill → 项目 CRUD → PPT",
      color: C.secondary,
      items: [
        "勾选工具调用，对话创建 / 删除项目",
        "登记 doc-gen MCP，同步 generate-docs",
        "查询「AI比赛」并生成汇报 PPT",
      ],
    },
  ];

  routes.forEach((r, i) => {
    const x = CONTENT_X + i * 4.55;
    let card = slide.addShape(pres.shapes.RECTANGLE, {
      x, y: 1.2, w: 4.35, h: 3.7,
      fill: { color: C.white }, shadow: cardShadow,
    });
    card.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: 0, w: 4.35, h: 0.48,
      fill: { color: r.color },
    });
    card.addText(r.tag, {
      x: 0.2, y: 0, w: 3.95, h: 0.48,
      fontSize: 14, fontFace: "Georgia",
      color: C.white, bold: true, valign: "middle", charSpacing: 1,
    });
    card.addText(r.title, {
      x: 0.25, y: 0.62, w: 3.85, h: 0.55,
      fontSize: 14, fontFace: "Georgia",
      color: C.text, bold: true,
    });
    card.addText(r.items.map((t, idx) => ({
      text: t,
      options: { bullet: true, breakLine: idx < r.items.length - 1, fontSize: 13, color: C.text },
    })), {
      x: 0.3, y: 1.3, w: 3.75, h: 2.1,
      fontFace: "Calibri", paraSpaceAfter: 10,
    });
  });

  slide.render();
}

[
  { no: "A1", title: "应用勾选：知识检索 + 规章制度", caption: "管理台勾选 knowledge-retrieval，绑定「公司规章制度」，保存即生效。", file: "1.编辑选择知识库能力.png" },
  { no: "A2", title: "宿主页挂载发布助手", caption: "发布看板嵌入同一套 Embed，appId=ops-release，回答来自可维护知识库。", file: "2.绑定知识库能力的平台.png" },
  { no: "A3", title: "基于知识库回答发布检查项", caption: "提问「发布前要检查哪些项？」——清单来自研发发布手册，不是写死词条。", file: "3.基于知识库回答.png" },
  { no: "A4", title: "管理台新建 / 维护知识库", caption: "规章制度 + 发布手册已在库中；可继续新建并上传文档。", file: "4.新建新的知识库.png" },
  { no: "A5", title: "应用同时绑定多本知识库", caption: "勾选规章制度与发布手册，同一对话覆盖制度与发版两类问题。", file: "5.绑定新加的知识库.png" },
  { no: "A6", title: "考勤制度问答即时生效", caption: "同一发布助手回答迟到处理规则，证明换知识库无需改业务代码。", file: "6.可以提问考勤相关知识 并基于知识库回答.png" },
  { no: "B1", title: "应用勾选工具调用（MCP）", caption: "ops-mcp 勾选 tool-invocation，通过 MCP 调用外部系统工具。", file: "7.给应用添加mcp能力并勾选相应的skill.png" },
  { no: "B2", title: "对话创建项目，列表实时增加", caption: "「创建 AI比赛项目」→ create_project 写库，表格出现 ID=1003。", file: "8.可以通过聊天窗口直接创建项目.png" },
  { no: "B3", title: "对话删除项目，列表实时减少", caption: "「删除迟到项目」→ delete_project，ID=1002 从列表消失。", file: "9.也可以删除项目.png" },
  { no: "B4", title: "登记文档生成 MCP", caption: "粘贴 mcpServers JSON，doc-gen 暴露 generate_pptx，中台不写工具代码。", file: "10.新建mcp生成ppt的能力.png" },
  { no: "B5", title: "同步 / 上传 Skill", caption: "从 MCP 同步 generate-docs、manage-projects，Skill 描述如何选用工具。", file: "11.上传对应的SKILL.png" },
  { no: "B6", title: "应用勾选 MCP 与 Skill", caption: "同时启用 demo + doc-gen，白名单 generate-docs / manage-projects。", file: "12.选择新加的MCP和SKILL.png" },
  { no: "B7", title: "查询项目并生成汇报 PPT", caption: "「查询AI比赛项目并生成汇报PPT」→ 拉取快照并规划 5 页大纲。", file: "13.让查询项目并生成汇报PPT.png" },
  { no: "B8", title: "生成成功，返回下载链接", caption: "generate_pptx 产出 .pptx，对话中给出本地下载地址。", file: "14.成功生成.png" },
  { no: "Ops", title: "调用数据看板", caption: "管理台概览：近 117 次调用、成功率 95%，Token 与耗时可量化。", file: "15调用数据看板.png" },
  { no: "Audit", title: "服务调用审计", caption: "创建 / 删除项目、生成 PPT、知识库问答全链路留痕，可回放问题与状态。", file: "16 服务调用审计.png" },
].forEach(addShotSlide);

// ============================================================
// SLIDE 3: 应用原理
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.light };

  // Title bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.9,
    fill: { color: C.primary },
  });
  slide.addText("应用原理", {
    x: CONTENT_X, y: 0, w: CONTENT_W, h: 0.9,
    fontSize: 28, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1.5,
  });
  slide.addText("02", {
    x: SLIDE_W - 1.0, y: 0, w: 0.5, h: 0.9,
    fontSize: 14, fontFace: "Georgia",
    color: "8AB4C8", valign: "middle", align: "right",
  });

  // Architecture diagram — vertical flow (left side)
  const layers = [
    { label: "业务宿主页", desc: "Web 系统", color: C.deepBlue },
    { label: "Embed SDK", desc: "悬浮机器人 · 一行脚本接入", color: C.primary },
    { label: "Hub 接入网关", desc: "鉴权 · 会话 · 路由 · 审计", color: C.secondary },
    { label: "Plugin 插件层", desc: "按 appId 装配能力", color: C.accent },
    { label: "Engine 引擎", desc: "OpenAI 兼容 · 可替换", color: C.deepBlue },
  ];

  const archX = 0.6;
  const nodeW = 3.2;
  const nodeH = 0.48;
  const gap = 0.3;
  const archStartY = 1.1;

  layers.forEach((layer, i) => {
    const y = archStartY + i * (nodeH + gap);

    // Node
    let node = slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x: archX, y, w: nodeW, h: nodeH,
      fill: { color: layer.color }, rectRadius: 0.12, shadow: nodeShadow,
    });
    node.addText(layer.label, {
      x: 0.15, y: 0.03, w: nodeW - 0.3, h: 0.26,
      fontSize: 12, fontFace: "Georgia",
      color: C.white, bold: true, valign: "middle", align: "center", charSpacing: 0.5,
    });
    node.addText(layer.desc, {
      x: 0.15, y: 0.27, w: nodeW - 0.3, h: 0.18,
      fontSize: 8, fontFace: "Calibri",
      color: "C8DAE6", valign: "middle", align: "center",
    });

    // Arrow connector — text-based to avoid dangling line issues
    if (i < layers.length - 1) {
      slide.addText("\u2193", {
        x: archX + nodeW / 2 - 0.12, y: y + nodeH - 0.04,
        w: 0.24, h: gap + 0.08,
        fontSize: 12, fontFace: "Calibri",
        color: C.textLight, align: "center", valign: "middle", bold: true,
      });
    }
  });

  // Right side — Plugin capabilities
  const rightX = 4.6;
  const rightW = 4.8;

  // Section header
  slide.addShape(pres.shapes.RECTANGLE, {
    x: rightX, y: archStartY, w: rightW, h: 0.42,
    fill: { color: C.secondary },
  });
  slide.addText("三大插件能力", {
    x: rightX + 0.15, y: archStartY, w: rightW - 0.3, h: 0.42,
    fontSize: 14, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1,
  });

  // Plugin cards
  const plugins = [
    { title: "知识检索 Knowledge", desc: "文件上传 → BM25 / 向量混合 RAG\n回答基于中台知识库", color: C.primary },
    { title: "数据源查询 Data", desc: "可配置多数据源 API\n查询业务实时数据", color: C.secondary },
    { title: "工具调用 Tool → MCP", desc: "Skill → MCP Client\n白名单调用外部工具", color: C.accent },
  ];

  const pluginY = archStartY + 0.58;
  const pluginH = 0.82;
  const pluginGap = 0.15;

  plugins.forEach((p, i) => {
    const py = pluginY + i * (pluginH + pluginGap);
    let card = slide.addShape(pres.shapes.RECTANGLE, {
      x: rightX, y: py, w: rightW, h: pluginH,
      fill: { color: C.white }, shadow: cardShadow,
    });
    // Left accent
    card.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: 0, w: 0.07, h: pluginH,
      fill: { color: p.color },
    });
    card.addText(p.title, {
      x: 0.25, y: 0.08, w: rightW - 0.4, h: 0.28,
      fontSize: 12, fontFace: "Georgia",
      color: p.color, bold: true, charSpacing: 0.5,
    });
    card.addText(p.desc, {
      x: 0.25, y: 0.36, w: rightW - 0.4, h: 0.4,
      fontSize: 10, fontFace: "Calibri",
      color: C.text, valign: "top",
    });
  });

  // Bottom flow annotation
  slide.addText("用户提问 → 中台路由 → 插件执行 → 模型调用 → 结果返回（全链路注入用户与页面上下文）", {
    x: CONTENT_X, y: SLIDE_H - 0.38, w: CONTENT_W, h: 0.28,
    fontSize: 10, fontFace: "Calibri",
    color: C.textLight, italic: true, align: "center",
  });

  slide.render();
}

// ============================================================
// SLIDE 4: 应用价值
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.light };

  // Title bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.9,
    fill: { color: C.primary },
  });
  slide.addText("应用价值", {
    x: CONTENT_X, y: 0, w: CONTENT_W, h: 0.9,
    fontSize: 28, fontFace: "Georgia",
    color: C.white, bold: true, valign: "middle", charSpacing: 1.5,
  });
  slide.addText("03", {
    x: SLIDE_W - 1.0, y: 0, w: 0.5, h: 0.9,
    fontSize: 14, fontFace: "Georgia",
    color: "8AB4C8", valign: "middle", align: "right",
  });

  // 5 value cards — 2 rows
  const values = [
    { title: "即插即用", desc: "嵌入脚本 + 配置 appId\n即可上线，接入成本极低", color: C.primary },
    { title: "插件化复用", desc: "能力一次开发\n多系统挂载共享", color: C.secondary },
    { title: "形态贴合现网", desc: "悬浮助手对齐\n业务系统左下角形态", color: C.accent },
    { title: "上下文感知", desc: "回答结合用户与\n页面信息，非裸聊天", color: C.deepBlue },
    { title: "引擎可替换", desc: "兼容主流大模型接口\n可对接公司模型网关", color: C.secondary },
  ];

  // Row 1: 3 cards, Row 2: 2 cards
  const cardW = 2.75;
  const cardH = 1.5;
  const cardGap = 0.2;
  const row1Y = 1.15;
  const row2Y = row1Y + cardH + cardGap;

  // Row 1 — 3 cards centered
  const row1TotalW = 3 * cardW + 2 * cardGap;
  const row1StartX = (SLIDE_W - row1TotalW) / 2;

  for (let i = 0; i < 3; i++) {
    const cx = row1StartX + i * (cardW + cardGap);
    const v = values[i];
    let card = slide.addShape(pres.shapes.RECTANGLE, {
      x: cx, y: row1Y, w: cardW, h: cardH,
      fill: { color: C.white }, shadow: cardShadow,
    });
    // Top accent
    card.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: 0, w: cardW, h: 0.06,
      fill: { color: v.color },
    });
    // Number circle
    card.addShape(pres.shapes.OVAL, {
      x: 0.15, y: 0.2, w: 0.35, h: 0.35,
      fill: { color: v.color },
    });
    card.addText(String(i + 1), {
      x: 0.15, y: 0.2, w: 0.35, h: 0.35,
      fontSize: 12, fontFace: "Georgia",
      color: C.white, bold: true, align: "center", valign: "middle",
    });
    card.addText(v.title, {
      x: 0.55, y: 0.18, w: cardW - 0.7, h: 0.35,
      fontSize: 13, fontFace: "Georgia",
      color: v.color, bold: true, valign: "middle", charSpacing: 0.5,
    });
    card.addText(v.desc, {
      x: 0.2, y: 0.62, w: cardW - 0.4, h: 0.7,
      fontSize: 10, fontFace: "Calibri",
      color: C.text, valign: "top",
    });
  }

  // Row 2 — 2 cards centered
  const row2TotalW = 2 * cardW + cardGap;
  const row2StartX = (SLIDE_W - row2TotalW) / 2;

  for (let i = 0; i < 2; i++) {
    const cx = row2StartX + i * (cardW + cardGap);
    const v = values[i + 3];
    let card = slide.addShape(pres.shapes.RECTANGLE, {
      x: cx, y: row2Y, w: cardW, h: cardH,
      fill: { color: C.white }, shadow: cardShadow,
    });
    card.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: 0, w: cardW, h: 0.06,
      fill: { color: v.color },
    });
    card.addShape(pres.shapes.OVAL, {
      x: 0.15, y: 0.2, w: 0.35, h: 0.35,
      fill: { color: v.color },
    });
    card.addText(String(i + 4), {
      x: 0.15, y: 0.2, w: 0.35, h: 0.35,
      fontSize: 12, fontFace: "Georgia",
      color: C.white, bold: true, align: "center", valign: "middle",
    });
    card.addText(v.title, {
      x: 0.55, y: 0.18, w: cardW - 0.7, h: 0.35,
      fontSize: 13, fontFace: "Georgia",
      color: v.color, bold: true, valign: "middle", charSpacing: 0.5,
    });
    card.addText(v.desc, {
      x: 0.2, y: 0.62, w: cardW - 0.4, h: 0.7,
      fontSize: 10, fontFace: "Calibri",
      color: C.text, valign: "top",
    });
  }

  // Bottom — landing scenarios bar
  const scenarioY = row2Y + cardH + 0.2;
  slide.addShape(pres.shapes.RECTANGLE, {
    x: CONTENT_X, y: scenarioY, w: CONTENT_W, h: 0.45,
    fill: { color: C.accent },
  });
  slide.addText([
    { text: "落地场景：  ", options: { bold: true, color: "8AB4C8", fontSize: 11 } },
    { text: "发布管理", options: { color: C.white, fontSize: 11 } },
    { text: "  ·  ", options: { color: "5A7A8C", fontSize: 11 } },
    { text: "项目管理", options: { color: C.white, fontSize: 11 } },
    { text: "  ·  ", options: { color: "5A7A8C", fontSize: 11 } },
    { text: "文档生成（PPT）", options: { color: C.white, fontSize: 11 } },
    { text: "  ·  ", options: { color: "5A7A8C", fontSize: 11 } },
    { text: "横向扩展更多 Web 系统", options: { color: C.white, fontSize: 11 } },
  ], {
    x: CONTENT_X, y: scenarioY, w: CONTENT_W, h: 0.45,
    fontFace: "Calibri", align: "center", valign: "middle", charSpacing: 0.5,
  });

  slide.render();
}

// ============================================================
// SLIDE 5: 总结与展望
// ============================================================
{
  let slide = pres.addSlide();
  slide.background = { color: C.accent };

  // Top decorative bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: SLIDE_W, h: 0.06,
    fill: { color: C.secondary },
  });

  // Title
  slide.addText("总结与展望", {
    x: CONTENT_X, y: 0.4, w: CONTENT_W, h: 0.7,
    fontSize: 30, fontFace: "Georgia",
    color: C.white, bold: true, charSpacing: 2,
  });

  // Core positioning card
  let posCard = slide.addShape(pres.shapes.RECTANGLE, {
    x: 0.8, y: 1.3, w: 8.4, h: 0.85,
    fill: { color: C.deepBlue }, shadow: nodeShadow,
  });
  posCard.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: 0, w: 0.07, h: 0.85,
    fill: { color: C.secondary },
  });
  posCard.addText([
    { text: "核心定位：", options: { bold: true, color: "8AB4C8", fontSize: 13 } },
    { text: "多系统统一 AI 机器人门面 + 插件装配 + 业务上下文注入，引擎可替换", options: { color: C.white, fontSize: 13 } },
  ], {
    x: 0.3, y: 0, w: 8.0, h: 0.85,
    fontFace: "Calibri", valign: "middle", charSpacing: 0.5,
  });

  // Roadmap timeline — horizontal
  const milestones = [
    { label: "M1", title: "MVP", desc: "Embed+Hub\n2 插件+双宿主", color: C.primary },
    { label: "M2", title: "上下文", desc: "权限 / 审计\n上下文注入", color: C.secondary },
    { label: "M3", title: "RAG/工具", desc: "向量混合检索\n工具协议增强", color: C.accent },
    { label: "M4", title: "MCP 生态", desc: "外部插件\nMCP Server", color: C.deepBlue },
    { label: "M5", title: "平台化", desc: "对接 Dify\n可视化编排", color: C.primary },
  ];

  const msW = 1.55;
  const msH = 1.6;
  const msGap = 0.15;
  const msTotalW = milestones.length * msW + (milestones.length - 1) * msGap;
  const msStartX = (SLIDE_W - msTotalW) / 2;
  const msY = 2.5;

  milestones.forEach((m, i) => {
    const mx = msStartX + i * (msW + msGap);

    // Node
    let node = slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x: mx, y: msY, w: msW, h: msH,
      fill: { color: m.color }, rectRadius: 0.1, shadow: nodeShadow,
    });
    node.addText(m.label, {
      x: 0, y: 0.1, w: msW, h: 0.3,
      fontSize: 16, fontFace: "Georgia",
      color: "8AB4C8", bold: true, align: "center", valign: "middle", charSpacing: 1,
    });
    node.addText(m.title, {
      x: 0, y: 0.4, w: msW, h: 0.3,
      fontSize: 12, fontFace: "Georgia",
      color: C.white, bold: true, align: "center", valign: "middle",
    });
    node.addText(m.desc, {
      x: 0.1, y: 0.72, w: msW - 0.2, h: 0.7,
      fontSize: 9, fontFace: "Calibri",
      color: "C8DAE6", align: "center", valign: "top",
    });

    // Arrow between nodes (text-based, no overlap)
    if (i < milestones.length - 1) {
      slide.addText("\u2192", {
        x: mx + msW - 0.02, y: msY + msH / 2 - 0.15,
        w: msGap + 0.04, h: 0.3,
        fontSize: 14, fontFace: "Calibri",
        color: "5A7A8C", align: "center", valign: "middle", bold: true,
      });
    }
  });

  // Bottom thank you bar
  slide.addShape(pres.shapes.RECTANGLE, {
    x: 0, y: SLIDE_H - 0.55, w: SLIDE_W, h: 0.55,
    fill: { color: C.deepBlue },
  });
  slide.addText("谢谢！  |  Bot Hub — 让每个业务系统都拥有智能助手", {
    x: 0.8, y: SLIDE_H - 0.55, w: 8.4, h: 0.55,
    fontSize: 12, fontFace: "Calibri",
    color: "8AAABF", valign: "middle", align: "center", charSpacing: 1,
  });

  slide.render();
}

// ============================================================
// WRITE FILE
// ============================================================
pres.writeFile({ fileName: "d:\\work\\bisai\\docs\\ppt\\Bot-Hub-介绍.pptx" })
  .then((fileName) => {
    console.log("Generated: " + fileName);
  })
  .catch((err) => {
    console.error("Error:", err);
  });
