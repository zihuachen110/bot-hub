const base = 'http://127.0.0.1:3782';

async function rpc(body) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  console.log('status', res.status);
  console.log(text.slice(0, 1500));
  return text ? JSON.parse(text) : null;
}

await rpc({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'smoke', version: '0.1' },
  },
});

const tools = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
console.log(
  'toolNames',
  (tools?.result?.tools || []).map((t) => t.name)
);

const gen = await rpc({
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: {
    name: 'generate_pptx',
    arguments: {
      title: 'Bot Hub 产品汇报',
      subtitle: '文档生成演示',
      author: 'Demo',
      theme: 'blue',
      slides: [
        { layout: 'title', title: 'Bot Hub 产品汇报', subtitle: '2026 Q3' },
        {
          layout: 'bullets',
          title: '核心能力',
          bullets: ['插件化助手', 'Skill 调 MCP', '文档生成 PPT'],
        },
        {
          layout: 'two_column',
          title: '对比',
          left: ['传统各自对接'],
          right: ['中台统一装配'],
        },
        { layout: 'closing', title: '谢谢' },
      ],
    },
  },
});

const msg = gen?.result?.content?.[0]?.text || '';
console.log('MSG', msg);
const m = msg.match(/https?:\/\/\S+/);
if (m) {
  const r = await fetch(m[0]);
  const buf = Buffer.from(await r.arrayBuffer());
  console.log('DOWNLOAD', m[0], 'bytes', buf.length, 'status', r.status);
}
