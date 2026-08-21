/**
 * Bot Hub Embed SDK — 悬浮机器人（无框架依赖）
 * 宿主设置 window.BotHubConfig 后加载本脚本即可。
 */
(function () {
  const cfg = window.BotHubConfig || {};
  const endpoint = (cfg.endpoint || '').replace(/\/$/, '');
  const appId = cfg.appId || 'ops-release';
  const appSecret = cfg.appSecret || cfg.secret || '';

  if (!endpoint) {
    console.error('[BotHub] 请设置 BotHubConfig.endpoint');
    return;
  }
  if (!appSecret) {
    console.warn('[BotHub] 未设置 BotHubConfig.appSecret，对话接口将返回 401');
  }

  const robotUrl = `${endpoint}/embed/assets/robot.png`;
  const avatarUrl = `${endpoint}/embed/assets/robot-avatar.png`;

  const state = {
    open: false,
    sessionId: localStorage.getItem(`bothub_sid_${appId}`) || '',
    app: null,
    sending: false,
  };

  const QUICK = {
    'ops-release': ['今天还能发版吗？', '发布前要检查哪些项？', '灰度怎么做？出问题如何回滚？', '能不能周末发布？'],
    'ops-project': ['项目88有哪些任务？', '风险清单有什么？', '进度为什么只有 5%？'],
    'ops-mcp': ['创建一个叫支付网关的项目', '列出项目', '把支付网关进度改成30%', '删除支付网关项目'],
    'ops-docs': ['做一份产品汇报 PPT', '生成 5 页路演演示文稿', '用 light 主题做 PPT', '最近生成了哪些文档？'],
  };

  const style = document.createElement('style');
  style.textContent = `
    #bothub-root {
      all: initial;
      font-family: "Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      color: #0f172a;
    }
    #bothub-root * { box-sizing: border-box; }
    #bothub-launcher {
      position: fixed; left: 10px; bottom: 12px; z-index: 2147483000;
      display: flex; flex-direction: column; align-items: center;
      width: 108px; padding: 0; margin: 0; border: none; background: transparent;
      cursor: grab; touch-action: none; user-select: none;
      filter: drop-shadow(0 10px 20px rgba(8, 145, 178, 0.28));
      transition: filter .2s ease;
    }
    #bothub-launcher.dragging {
      cursor: grabbing;
      filter: drop-shadow(0 14px 26px rgba(8, 145, 178, 0.36));
      z-index: 2147483002;
    }
    #bothub-fab {
      position: relative; width: 108px; height: 108px; border: none; cursor: inherit;
      border-radius: 0; padding: 0; overflow: visible;
      background: transparent;
      transition: transform .2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    #bothub-fab img {
      width: 100%; height: 100%; object-fit: contain;
      display: block; pointer-events: none;
    }
    #bothub-launcher:not(.dragging):hover {
      filter: drop-shadow(0 14px 26px rgba(8, 145, 178, 0.36));
    }
    #bothub-launcher:not(.dragging):hover #bothub-fab:not(.open) {
      transform: translateY(-3px) scale(1.05);
    }
    #bothub-fab:active { transform: scale(0.98); }
    #bothub-fab:focus-visible { outline: 3px solid #22d3ee; outline-offset: 3px; }
    #bothub-fab.open { opacity: .28; pointer-events: none; }

    #bothub-badge {
      position: relative; margin-top: -18px; z-index: 1;
      display: inline-flex; align-items: center; gap: 6px;
      background: #0e7490; color: #fff; font-size: 12px; font-weight: 650; line-height: 1;
      padding: 7px 11px; border-radius: 999px; pointer-events: none;
      box-shadow: 0 8px 18px rgba(14, 116, 144, 0.3);
      max-width: 180px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #bothub-badge .dot {
      width: 7px; height: 7px; border-radius: 50%; background: #4ade80;
      box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.25); flex: 0 0 auto;
    }

    #bothub-panel {
      position: fixed; left: 16px; bottom: 118px; z-index: 2147483000;
      width: min(392px, calc(100vw - 32px)); height: min(560px, calc(100dvh - 130px));
      background: #fff; border-radius: 20px; overflow: hidden; display: none;
      flex-direction: column;
      box-shadow: 0 22px 56px rgba(15, 23, 42, 0.2);
      border: 1px solid #e2e8f0;
    }
    #bothub-panel.open { display: flex; }

    #bothub-header {
      background: linear-gradient(135deg, #0f766e 0%, #0e7490 55%, #0369a1 100%);
      color: #f8fafc; padding: 14px 14px 14px 16px;
      display: flex; align-items: center; gap: 12px;
    }
    #bothub-header .avatar {
      width: 44px; height: 44px; border-radius: 14px; flex: 0 0 auto;
      background: #ecfeff; border: 2px solid rgba(255,255,255,.4); overflow: hidden;
    }
    #bothub-header .avatar img { width: 100%; height: 100%; object-fit: contain; display: block; background: #f0fdfa; }
    #bothub-header .title { font-size: 15px; font-weight: 750; letter-spacing: -0.02em; }
    #bothub-header .sub { font-size: 11px; color: rgba(226,232,240,.88); margin-top: 3px; }
    #bothub-header .meta { flex: 1; min-width: 0; }
    #bothub-close {
      border: none; background: rgba(255,255,255,.14); color: #fff;
      width: 32px; height: 32px; border-radius: 10px; cursor: pointer;
      display: grid; place-items: center; transition: background .15s ease;
    }
    #bothub-close:hover { background: rgba(255,255,255,.22); }

    #bothub-quick {
      display: flex; gap: 8px; padding: 10px 12px 0; overflow: auto;
      background: #f8fafc;
    }
    #bothub-quick button {
      flex: 0 0 auto; border: 1px solid #dbe3ef; background: #fff; color: #334155;
      border-radius: 999px; padding: 7px 11px; font: inherit; font-size: 12px; font-weight: 600;
      cursor: pointer; white-space: nowrap; transition: border-color .15s ease, background .15s ease;
    }
    #bothub-quick button:hover { border-color: #67e8f9; background: #ecfeff; color: #0e7490; }

    #bothub-msgs {
      flex: 1; overflow: auto; padding: 12px 14px 14px; background: #f8fafc;
    }
    .bh-msg { margin-bottom: 12px; display: flex; gap: 8px; align-items: flex-end; }
    .bh-msg.user { justify-content: flex-end; }
    .bh-msg.bot .bh-mini {
      width: 26px; height: 26px; border-radius: 8px; overflow: hidden; flex: 0 0 auto;
      background: #ecfeff; border: 1px solid #a5f3fc;
    }
    .bh-msg.bot .bh-mini img { width: 100%; height: 100%; object-fit: contain; display: block; background: #f0fdfa; }
    .bh-bubble {
      max-width: 78%; padding: 10px 12px; border-radius: 14px;
      font-size: 13px; line-height: 1.55; word-break: break-word;
    }
    .bh-msg.bot .bh-bubble {
      background: #fff; color: #0f172a; border: 1px solid #e2e8f0;
      border-bottom-left-radius: 5px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .bh-msg.bot .bh-bubble a {
      color: #0e7490;
      text-decoration: underline;
      text-underline-offset: 2px;
      word-break: break-all;
      cursor: pointer;
    }
    .bh-msg.bot .bh-bubble a:hover { color: #0891b2; }

    /* —— 思考区：参考 Cursor（弱化、可折叠、工具步骤行）—— */
    .bh-think {
      margin: 0 0 12px;
      padding: 0;
      background: transparent;
      border: none;
      font-size: 12px;
      line-height: 1.5;
      color: #64748b;
    }
    .bh-think-summary {
      cursor: pointer;
      list-style: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      user-select: none;
      color: #64748b;
      font-weight: 500;
      font-size: 12.5px;
      padding: 2px 0;
      border-radius: 4px;
    }
    .bh-think-summary::-webkit-details-marker { display: none; }
    .bh-think-summary:hover { color: #475569; }
    .bh-think-chevron {
      width: 12px; height: 12px; flex: 0 0 auto;
      opacity: 0.7;
      transition: transform .15s ease;
    }
    .bh-think[open] .bh-think-chevron { transform: rotate(90deg); }
    .bh-think[data-live="1"] .bh-think-label::after {
      content: '';
      display: inline-block;
      width: 3px; height: 12px; margin-left: 2px; vertical-align: -2px;
      background: #94a3b8;
      animation: bh-caret 1s steps(1) infinite;
    }
    @keyframes bh-caret {
      0%, 50% { opacity: 1; }
      51%, 100% { opacity: 0; }
    }
    .bh-think-body {
      margin: 6px 0 0;
      padding: 0 0 0 10px;
      border-left: 2px solid #e2e8f0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .bh-think-step {
      color: #94a3b8;
      font-size: 12px;
      padding: 1px 0;
    }
    .bh-think-step[data-kind="tool"] {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 2px 0;
      padding: 6px 8px;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #f8fafc;
      color: #475569;
      font-size: 12px;
    }
    .bh-think-step[data-kind="tool"][data-state="running"] {
      border-color: #a5f3fc;
      background: #ecfeff;
    }
    .bh-think-step[data-kind="tool"][data-state="done"] {
      border-color: #e2e8f0;
      background: #f8fafc;
    }
    .bh-think-ico {
      width: 14px; height: 14px; flex: 0 0 auto;
      color: #64748b;
    }
    .bh-think-step[data-state="running"] .bh-think-ico {
      color: #0e7490;
      animation: bh-spin 0.9s linear infinite;
    }
    @keyframes bh-spin {
      to { transform: rotate(360deg); }
    }
    .bh-think-toolname {
      font-family: ui-monospace, "SF Mono", Consolas, monospace;
      font-size: 11.5px;
      color: #0f172a;
      font-weight: 550;
    }
    .bh-think-meta {
      margin-left: auto;
      font-size: 11px;
      color: #94a3b8;
    }
    .bh-reply { white-space: pre-wrap; word-break: break-word; }
    .bh-msg.user .bh-bubble {
      background: #0e7490; color: #fff; border-bottom-right-radius: 5px;
      white-space: pre-wrap;
    }
    .bh-msg.bot .bh-bubble[data-pending="1"] { color: #64748b; }
    .bh-typing { display: inline-flex; gap: 4px; align-items: center; height: 14px; }
    .bh-typing i {
      width: 5px; height: 5px; border-radius: 50%; background: #94a3b8;
      animation: bh-dot 1s ease-in-out infinite;
    }
    .bh-typing i:nth-child(2) { animation-delay: .15s; }
    .bh-typing i:nth-child(3) { animation-delay: .3s; }
    @keyframes bh-dot {
      0%, 80%, 100% { opacity: .35; transform: translateY(0); }
      40% { opacity: 1; transform: translateY(-2px); }
    }

    #bothub-input-row {
      display: flex; gap: 8px; padding: 12px; border-top: 1px solid #e2e8f0; background: #fff;
    }
    #bothub-input {
      flex: 1; border: 1px solid #cbd5e1; border-radius: 12px;
      padding: 10px 12px; font-size: 13px; outline: none; resize: none; min-height: 44px; max-height: 96px;
      font-family: inherit; color: #0f172a; background: #fff;
      transition: border-color .15s ease, box-shadow .15s ease;
    }
    #bothub-input:focus {
      border-color: #0891b2;
      box-shadow: 0 0 0 3px rgba(8, 145, 178, 0.16);
    }
    #bothub-send {
      border: none; background: #0e7490; color: #fff; border-radius: 12px;
      min-width: 64px; padding: 0 14px; font-size: 13px; cursor: pointer; font-weight: 700;
      transition: background .15s ease, transform .12s ease, opacity .15s ease;
    }
    #bothub-send:hover { background: #155e75; }
    #bothub-send:active { transform: scale(0.98); }
    #bothub-send:disabled { opacity: .5; cursor: not-allowed; }

    @keyframes bh-bob {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-3px); }
    }
    @media (prefers-reduced-motion: no-preference) {
      #bothub-launcher:not(.dragging) #bothub-fab:not(.open) { animation: bh-bob 3.4s ease-in-out infinite; }
      #bothub-launcher:not(.dragging):hover #bothub-fab:not(.open) { animation: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      #bothub-fab, #bothub-send, #bothub-close, #bothub-launcher { transition: none; animation: none !important; }
      #bothub-launcher:hover #bothub-fab, #bothub-fab:active, #bothub-send:active { transform: none; }
      .bh-typing i, .bh-think[data-live="1"] .bh-think-label::after,
      .bh-think-step[data-state="running"] .bh-think-ico { animation: none; }
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'bothub-root';
  root.innerHTML = `
    <div id="bothub-launcher" title="拖拽移动 · 点击打开">
      <button id="bothub-fab" type="button" aria-label="打开 AI 助手" title="AI 助手" aria-expanded="false" aria-controls="bothub-panel">
        <img src="${robotUrl}" alt="" width="96" height="96" decoding="async" />
      </button>
      <div id="bothub-badge"><span class="dot" aria-hidden="true"></span><span class="txt">AI 助手</span></div>
    </div>
    <div id="bothub-panel" role="dialog" aria-modal="false" aria-labelledby="bothub-title">
      <div id="bothub-header">
        <div class="avatar" aria-hidden="true"><img src="${avatarUrl}" alt="" /></div>
        <div class="meta">
          <div class="title" id="bothub-title">AI 助手</div>
          <div class="sub" id="bothub-sub">插件化中台 · 在线</div>
        </div>
        <button id="bothub-close" type="button" aria-label="关闭助手">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3 3l8 8M11 3L3 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div id="bothub-quick" hidden></div>
      <div id="bothub-msgs" aria-live="polite"></div>
      <div id="bothub-input-row">
        <label class="sr-only" for="bothub-input" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">输入消息</label>
        <textarea id="bothub-input" rows="1" placeholder="输入问题，回车发送..."></textarea>
        <button id="bothub-send" type="button">发送</button>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const launcher = root.querySelector('#bothub-launcher');
  const fab = root.querySelector('#bothub-fab');
  const badge = root.querySelector('#bothub-badge');
  const badgeTxt = badge.querySelector('.txt');
  const panel = root.querySelector('#bothub-panel');
  const closeBtn = root.querySelector('#bothub-close');
  const msgs = root.querySelector('#bothub-msgs');
  const quick = root.querySelector('#bothub-quick');
  const input = root.querySelector('#bothub-input');
  const sendBtn = root.querySelector('#bothub-send');
  const titleEl = root.querySelector('#bothub-title');
  const subEl = root.querySelector('#bothub-sub');

  const POS_KEY = `bothub_pos_${appId}`;
  const FAB_SIZE = 108;
  const PANEL_GAP = 106;
  const DRAG_THRESHOLD = 5;
  let pos = { left: 10, bottom: 12 };

  function loadPos() {
    try {
      const raw = localStorage.getItem(POS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (typeof parsed?.left !== 'number' || typeof parsed?.bottom !== 'number') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function clampPos(left, bottom) {
    const maxLeft = Math.max(0, window.innerWidth - FAB_SIZE);
    const maxBottom = Math.max(0, window.innerHeight - FAB_SIZE - 24);
    return {
      left: Math.min(Math.max(0, left), maxLeft),
      bottom: Math.min(Math.max(0, bottom), maxBottom),
    };
  }

  function applyPos() {
    launcher.style.left = `${pos.left}px`;
    launcher.style.bottom = `${pos.bottom}px`;
    launcher.style.top = 'auto';
    launcher.style.right = 'auto';
    const panelW = Math.min(392, window.innerWidth - 32);
    const panelLeft = Math.min(
      Math.max(8, pos.left + 6),
      Math.max(8, window.innerWidth - panelW - 8)
    );
    panel.style.left = `${panelLeft}px`;
    panel.style.bottom = `${pos.bottom + PANEL_GAP}px`;
    panel.style.top = 'auto';
    panel.style.right = 'auto';
  }

  function savePos() {
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
  }

  {
    const saved = loadPos();
    pos = clampPos(saved?.left ?? 10, saved?.bottom ?? 12);
  }
  applyPos();

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** 转义后把 http(s) URL 变成可点击链接（新标签打开） */
  function formatBubbleHtml(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(/https?:\/\/[^\s<>"'`]+/g, (raw) => {
      let href = raw;
      let trail = '';
      while (/[),.;:!?。，、；：！？）》」』】]$/.test(href)) {
        trail = href.slice(-1) + trail;
        href = href.slice(0, -1);
      }
      if (!/^https?:\/\//i.test(href)) return raw;
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${href}</a>${trail}`;
    });
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    if (ms < 1000) return `${Math.max(1, Math.round(ms / 100) * 100)}ms`;
    const s = ms / 1000;
    return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
  }

  function statusToStep(info) {
    if (!info || typeof info !== 'object') return null;
    const phase = info.phase || '';
    if (phase === 'thinking') {
      return { kind: 'text', key: 'thinking', text: '理解需求…' };
    }
    if (phase === 'planning') {
      const round = info.round ? `（第 ${info.round}${info.maxRounds ? `/${info.maxRounds}` : ''} 步）` : '';
      return { kind: 'text', key: `plan-${info.round || 0}`, text: `规划下一步${round}…` };
    }
    if (phase === 'tool') {
      const where = info.server && info.tool
        ? `${info.server}/${info.tool}`
        : info.tool || info.skill || 'tool';
      return {
        kind: 'tool',
        key: `tool-${where}-${info.round || ''}`,
        name: where,
        state: 'running',
      };
    }
    if (phase === 'model') {
      return { kind: 'text', key: 'model', text: '整理回答…' };
    }
    return phase ? { kind: 'text', key: phase, text: phase } : null;
  }

  function chevronSvg() {
    return `<svg class="bh-think-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4.5 2.5L8 6L4.5 9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function spinnerSvg() {
    return `<svg class="bh-think-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5.2" stroke="currentColor" stroke-width="1.6" stroke-dasharray="22 10" stroke-linecap="round"/></svg>`;
  }

  function checkSvg() {
    return `<svg class="bh-think-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3.2 7.2l2.4 2.4 5.2-5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function createThinkTrace(bubble) {
    const startedAt = Date.now();
    const steps = [];
    let toolCount = 0;
    let lastKey = '';
    let finished = false;

    const details = document.createElement('details');
    details.className = 'bh-think';
    details.open = true;
    details.dataset.live = '1';

    const summary = document.createElement('summary');
    summary.className = 'bh-think-summary';
    summary.innerHTML = `${chevronSvg()}<span class="bh-think-label">思考中</span>`;
    const labelEl = summary.querySelector('.bh-think-label');

    const body = document.createElement('div');
    body.className = 'bh-think-body';

    details.appendChild(summary);
    details.appendChild(body);

    const reply = document.createElement('div');
    reply.className = 'bh-reply';

    const ensureMounted = () => {
      if (!details.isConnected) {
        bubble.innerHTML = '';
        bubble.appendChild(details);
        bubble.appendChild(reply);
      }
    };

    const markPrevToolsDone = () => {
      body.querySelectorAll('.bh-think-step[data-kind="tool"][data-state="running"]').forEach((el) => {
        el.dataset.state = 'done';
        const ico = el.querySelector('.bh-think-ico');
        if (ico) ico.outerHTML = checkSvg();
        let meta = el.querySelector('.bh-think-meta');
        if (!meta) {
          meta = document.createElement('span');
          meta.className = 'bh-think-meta';
          el.appendChild(meta);
        }
        meta.textContent = '完成';
      });
    };

    const updateHeader = () => {
      if (!finished) {
        labelEl.textContent = toolCount ? `思考中 · ${toolCount} 个工具` : '思考中';
        return;
      }
      const dur = formatDuration(Date.now() - startedAt);
      labelEl.textContent = dur
        ? `已思考 ${dur}`
        : toolCount
          ? `已思考 · ${toolCount} 个工具`
          : '已思考';
    };

    return {
      pushStatus(info) {
        const step = statusToStep(info);
        if (!step) return;
        if (step.key && step.key === lastKey) return;
        lastKey = step.key || '';

        ensureMounted();
        bubble.dataset.pending = '0';
        markPrevToolsDone();

        if (step.kind === 'tool') {
          toolCount += 1;
          const row = document.createElement('div');
          row.className = 'bh-think-step';
          row.dataset.kind = 'tool';
          row.dataset.state = 'running';
          row.innerHTML = `${spinnerSvg()}<span class="bh-think-toolname">${escapeHtml(step.name)}</span><span class="bh-think-meta">执行中</span>`;
          body.appendChild(row);
          steps.push(step);
        } else {
          const row = document.createElement('div');
          row.className = 'bh-think-step';
          row.dataset.kind = 'text';
          row.textContent = step.text;
          body.appendChild(row);
          steps.push(step);
        }
        updateHeader();
      },
      setReplyText(text, { streaming = false } = {}) {
        ensureMounted();
        bubble.dataset.pending = '0';
        if (streaming) {
          // 开始出字时收起思考（Cursor 风格），仍可点开
          if (details.open && steps.length) details.open = false;
          reply.textContent = text || '';
        } else {
          markPrevToolsDone();
          finished = true;
          details.dataset.live = '0';
          updateHeader();
          if (steps.length) details.open = false;
          reply.innerHTML = formatBubbleHtml(text || '(空回复)');
        }
      },
      applyActions(actions) {
        if (!Array.isArray(actions) || !actions.length) return;
        for (const a of actions) {
          if (a.type === 'agent_mcp_call' || a.type === 'skill_mcp_call' || a.type === 'mcp_call') {
            this.pushStatus({
              phase: 'tool',
              server: a.serverId,
              tool: a.tool,
              round: a.round,
            });
          }
        }
        markPrevToolsDone();
      },
      hasSteps() {
        return steps.length > 0;
      },
      finish() {
        markPrevToolsDone();
        finished = true;
        details.dataset.live = '0';
        updateHeader();
        if (steps.length) details.open = false;
      },
    };
  }

  function setBotBubble(bubble, text) {
    bubble.dataset.pending = '0';
    bubble.innerHTML = `<div class="bh-reply">${formatBubbleHtml(text || '(空回复)')}</div>`;
  }

  function addMsg(role, text, pending = false) {
    const row = document.createElement('div');
    row.className = `bh-msg ${role}`;
    if (role === 'bot') {
      const mini = document.createElement('div');
      mini.className = 'bh-mini';
      mini.innerHTML = `<img src="${avatarUrl}" alt="" />`;
      row.appendChild(mini);
    }
    const bubble = document.createElement('div');
    bubble.className = 'bh-bubble';
    if (pending) {
      bubble.dataset.pending = '1';
      bubble.innerHTML = '<span class="bh-typing" aria-label="思考中"><i></i><i></i><i></i></span>';
    } else if (role === 'bot') {
      setBotBubble(bubble, text);
    } else {
      bubble.textContent = text;
    }
    row.appendChild(bubble);
    msgs.appendChild(row);
    msgs.scrollTop = msgs.scrollHeight;
    return bubble;
  }

  function renderQuick() {
    const list = QUICK[appId] || QUICK['ops-release'];
    quick.innerHTML = list.map((q) => `<button type="button" data-q="${q.replace(/"/g, '&quot;')}">${q}</button>`).join('');
    quick.hidden = false;
    quick.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        input.value = btn.dataset.q || btn.textContent;
        send();
      });
    });
  }

  async function loadApp() {
    const res = await fetch(`${endpoint}/api/apps/${encodeURIComponent(appId)}`);
    if (!res.ok) throw new Error('加载应用配置失败');
    state.app = await res.json();
    titleEl.textContent = state.app.name || 'AI 助手';
    badgeTxt.textContent = `${state.app.name || 'AI 助手'} · 待命`;
    subEl.textContent = (state.app.plugins || []).map((p) => p.name).join(' · ') || '通用对话 · 在线';
  }

  function setOpen(open) {
    state.open = open;
    panel.classList.toggle('open', open);
    fab.classList.toggle('open', open);
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    badgeTxt.textContent = open
      ? `${state.app?.name || 'AI 助手'}对话中`
      : `${state.app?.name || 'AI 助手'} · 待命`;
    if (open && msgs.childElementCount === 0) {
      addMsg('bot', state.app?.welcome || '你好，我是 AI 助手。');
      renderQuick();
    }
    if (open) setTimeout(() => input.focus(), 0);
  }

  async function send() {
    const text = input.value.trim();
    if (!text || state.sending) return;
    state.sending = true;
    sendBtn.disabled = true;
    input.value = '';
    addMsg('user', text);
    const botBubble = addMsg('bot', '', true);

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (appSecret) headers['X-Bot-Hub-Key'] = appSecret;
      const payload = {
        appId,
        sessionId: state.sessionId || undefined,
        message: text,
        user: cfg.user || {},
        context: cfg.context || {},
      };

      const sendJson = async () => {
        const res = await fetch(`${endpoint}/api/chat`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '请求失败');
        state.sessionId = data.sessionId;
        localStorage.setItem(`bothub_sid_${appId}`, data.sessionId);
        const trace = createThinkTrace(botBubble);
        trace.applyActions(data.actions);
        if (trace.hasSteps()) {
          trace.setReplyText(data.reply || '(空回复)');
        } else {
          setBotBubble(botBubble, data.reply || '(空回复)');
        }
      };

      // 优先 SSE 流式；网络失败则回落普通 JSON
      const useStream = cfg.stream !== false;
      if (useStream && window.ReadableStream) {
        try {
          const res = await fetch(`${endpoint}/api/chat/stream`, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || '请求失败');
          }
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let full = '';
          const trace = createThinkTrace(botBubble);
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split('\n\n');
            buffer = parts.pop() || '';
            for (const part of parts) {
              const lines = part.split('\n');
              let event = 'message';
              let dataLine = '';
              for (const line of lines) {
                if (line.startsWith('event:')) event = line.slice(6).trim();
                if (line.startsWith('data:')) dataLine += line.slice(5).trim();
              }
              if (!dataLine) continue;
              let data;
              try {
                data = JSON.parse(dataLine);
              } catch {
                continue;
              }
              if (event === 'status') {
                trace.pushStatus(data);
                msgs.scrollTop = msgs.scrollHeight;
              } else if (event === 'delta' && data.text) {
                full += data.text;
                trace.setReplyText(full, { streaming: true });
                msgs.scrollTop = msgs.scrollHeight;
              } else if (event === 'done') {
                state.sessionId = data.sessionId;
                localStorage.setItem(`bothub_sid_${appId}`, data.sessionId);
                // 若流式未带 status（旧路径），用 actions 补思考步骤
                if (!trace.hasSteps()) trace.applyActions(data.actions);
                if (full) {
                  trace.setReplyText(full);
                } else if (trace.hasSteps()) {
                  trace.setReplyText('(空回复)');
                } else {
                  setBotBubble(botBubble, '(空回复)');
                }
              } else if (event === 'error') {
                throw new Error(data.error || '流式失败');
              }
            }
          }
          if (!full && !trace.hasSteps()) setBotBubble(botBubble, '(空回复)');
          else if (full) trace.setReplyText(full);
        } catch (err) {
          const msg = err?.message || '';
          if (/Failed to fetch|NetworkError|fetch failed/i.test(msg)) {
            await sendJson();
          } else {
            throw err;
          }
        }
      } else {
        await sendJson();
      }
    } catch (err) {
      botBubble.dataset.pending = '0';
      const msg = err?.message || String(err);
      setBotBubble(
        botBubble,
        /Failed to fetch|NetworkError|fetch failed/i.test(msg)
          ? `出错了：中台连不上（${endpoint || '未配置 endpoint'}）。请确认 Bot Hub 已启动：${endpoint || 'http://localhost:3780'}`
          : `出错了：${msg}`
      );
    } finally {
      state.sending = false;
      sendBtn.disabled = false;
      input.focus();
      msgs.scrollTop = msgs.scrollHeight;
    }
  }

  launcher.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('#bothub-panel')) return;
    e.preventDefault();

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = pos.left;
    const origBottom = pos.bottom;
    let moved = false;

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        launcher.classList.add('dragging');
      }
      pos = clampPos(origLeft + dx, origBottom - dy);
      applyPos();
    };

    const onUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      launcher.classList.remove('dragging');
      if (moved) {
        savePos();
        return;
      }
      // 未拖动：当作点击，打开/关闭面板（不依赖 click，避免 capture 丢事件）
      setOpen(!state.open);
    };

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  });

  closeBtn.addEventListener('click', () => setOpen(false));
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) setOpen(false);
  });
  window.addEventListener('resize', () => {
    pos = clampPos(pos.left, pos.bottom);
    applyPos();
  });
  window.addEventListener('bot-hub:ask', (e) => {
    const message = e?.detail?.message;
    if (!message) return;
    setOpen(true);
    input.value = String(message);
    send();
  });

  loadApp()
    .then(() => console.info(`[BotHub] ready appId=${appId}`))
    .catch((err) => {
      badgeTxt.textContent = '助手加载失败';
      console.error('[BotHub]', err);
    });
})();
