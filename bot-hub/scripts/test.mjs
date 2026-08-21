import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverSrc = path.resolve(__dirname, '../packages/server/src');
const pluginsSrc = path.resolve(__dirname, '../packages/plugins');

const tmp = mkdtempSync(path.join(os.tmpdir(), 'bot-hub-test-'));
process.env.BOT_HUB_DB_PATH = path.join(tmp, 'test.db');
process.env.BOT_HUB_PROJECT_DB = path.join(tmp, 'projects.db');
process.env.BOT_HUB_ALLOW_MOCK = 'true';
process.env.BOT_HUB_ADMIN_USER = 'admin';
process.env.BOT_HUB_ADMIN_PASS = 'secret';
process.env.BOT_HUB_RATE_LIMIT = '5';
process.env.BOT_HUB_RATE_WINDOW_MS = '60000';
process.env.BOT_HUB_DATA_MODE = 'mock';
process.env.BOT_HUB_PROJECT_PORT = process.env.BOT_HUB_PROJECT_PORT || '37991';
process.env.BOT_HUB_MCP_DEMO_URL =
  process.env.BOT_HUB_MCP_DEMO_URL || `http://127.0.0.1:${process.env.BOT_HUB_PROJECT_PORT}/mcp`;

async function load(dir, mod) {
  return import(pathToFileURL(path.join(dir, mod)).href + `?t=${Date.now()}`);
}

const { _resetRateLimit, checkRateLimit } = await load(serverSrc, 'ratelimit.js');
const auth = await load(serverSrc, 'auth.js');
const store = await load(serverSrc, 'store.js');
const apps = await load(serverSrc, 'apps.js');
const { chat } = await load(serverSrc, 'chat.js');
const outbound = await load(pluginsSrc, 'outbound.js');
const datasource = await load(pluginsSrc, 'datasource.js');

assert.equal(auth.loginAdmin('admin', 'wrong'), null);
const session = auth.loginAdmin('admin', 'secret');
assert.ok(session?.token);
assert.equal(auth.verifyAdminToken(`Bearer ${session.token}`), true);
assert.equal(auth.verifyAdminToken('Bearer nope'), false);

store.getDb();
const list = apps.loadApps(true);
assert.ok(list.length >= 2);
assert.equal(apps.findApp('ops-ogsm'), null, 'ops-ogsm should be removed');

const pluginMeta = apps.listPluginsMeta();
assert.deepEqual(
  pluginMeta.map((p) => p.id).sort(),
  ['data-retrieval', 'knowledge-retrieval', 'tool-invocation']
);
assert.equal(apps.getPlugin('kb-assistant')?.manifest.id, 'knowledge-retrieval');
assert.equal(apps.getPlugin('project-qa')?.manifest.id, 'data-retrieval');
assert.equal(apps.getPlugin('skill-runtime')?.manifest.id, 'tool-invocation');
assert.equal(apps.getPlugin('mcp-bridge')?.manifest.id, 'tool-invocation');
assert.equal(apps.getPlugin('tool-runtime')?.manifest.id, 'tool-invocation');

const { canonicalizePluginIds } = await load(serverSrc, 'plugin-ids.js');
assert.deepEqual(canonicalizePluginIds(['mcp-bridge', 'skill-runtime', 'kb-assistant', 'tool-runtime']), [
  'tool-invocation',
  'knowledge-retrieval',
]);

const release = apps.findApp('ops-release', { includeSecret: true });
assert.ok(release, 'ops-release app should exist');
assert.equal(release.secret, 'sk-demo-ops-release');
assert.equal(auth.verifyAppSecret(release, 'sk-demo-ops-release'), true);
assert.equal(auth.verifyAppSecret(release, 'bad'), false);
assert.ok((release.kbIds || []).includes('release-handbook'));
assert.ok((release.pluginIds || []).includes('knowledge-retrieval'));

const dsRepo = await import(pathToFileURL(path.join(serverSrc, 'datasources/repo.js')).href);
dsRepo.seedDataSourcesIfEmpty();
dsRepo.ensureBundledDataSources();
const dsList = dsRepo.listDataSources();
assert.ok(dsList.some((d) => d.id === 'project-detail'));
assert.ok(dsList.some((d) => d.id === 'project-list'));

const projectApp = apps.findApp('ops-project', { includeSecret: true });
assert.ok((projectApp.dataSourceIds || []).includes('project-detail'));
assert.ok((projectApp.pluginIds || []).includes('data-retrieval'));

const kbRepo = await import(pathToFileURL(path.join(serverSrc, 'kb/repo.js')).href);
await kbRepo.seedKnowledgeIfEmpty();
await kbRepo.ensureBundledKnowledge();
const kbs = kbRepo.listKnowledgeBases();
assert.ok(kbs.some((k) => k.id === 'release-handbook'));
assert.ok(!kbs.some((k) => k.id === 'ogsm-guide'));
const kbHits = await kbRepo.retrieve({ kbIds: ['release-handbook'], query: '发布窗口是什么时候', topK: 3 });
assert.ok(kbHits.length >= 1, 'kb retrieve should hit release handbook');
assert.ok(kbHits[0].text.length > 0);
assert.equal(kbHits[0].mode, 'bm25');

const { extractText } = await import(pathToFileURL(path.join(serverSrc, 'kb/parse.js')).href);
const extracted = await extractText({
  buffer: Buffer.from('# 值班制度\n\n节假日需双人值班，并提前同步发布窗口。\n', 'utf8'),
  filename: 'duty.md',
  mime: 'text/markdown',
});
assert.ok(extracted.includes('双人值班'));

kbRepo.saveKnowledgeBase({ id: 'upload-demo', name: '上传演示' });
const ingested = await kbRepo.ingestUploadedFile({
  kbId: 'upload-demo',
  filename: 'duty.md',
  mime: 'text/markdown',
  buffer: Buffer.from('# 值班制度\n\n节假日需双人值班，并提前同步发布窗口。\n', 'utf8'),
});
assert.ok(ingested.chunkCount >= 1);
const uploadHits = await kbRepo.retrieve({ kbIds: ['upload-demo'], query: '节假日值班怎么安排', topK: 2 });
assert.ok(uploadHits.length >= 1, 'uploaded doc should be retrievable');
assert.ok(uploadHits[0].text.includes('双人值班'));

const { parseMultipart } = await import(pathToFileURL(path.join(serverSrc, 'kb/multipart.js')).href);
const boundary = '----BotHubTestBoundary';
const mp = [
  `--${boundary}`,
  'Content-Disposition: form-data; name="kbId"',
  '',
  'upload-demo',
  `--${boundary}`,
  'Content-Disposition: form-data; name="file"; filename="note.txt"',
  'Content-Type: text/plain',
  '',
  '灰度发布默认先 5%',
  `--${boundary}--`,
  '',
].join('\r\n');
const parsed = parseMultipart(Buffer.from(mp, 'utf8'), `multipart/form-data; boundary=${boundary}`);
assert.equal(parsed.fields.kbId, 'upload-demo');
assert.equal(parsed.files[0].filename, 'note.txt');
assert.ok(parsed.files[0].buffer.toString('utf8').includes('5%'));

_resetRateLimit();
for (let i = 0; i < 5; i++) assert.equal(checkRateLimit('ops-release').ok, true);
assert.equal(checkRateLimit('ops-release').ok, false);

const r1 = await chat({
  appId: 'ops-release',
  message: '发布窗口是什么时候？',
  user: { id: 't1' },
  context: { page: 'release-board' },
});
assert.ok(r1.sessionId);
assert.ok(r1.reply.length > 0);
assert.ok((r1.citations || []).some((c) => String(c).includes('kb://')), 'release assistant should cite kb');

const r2 = await chat({
  appId: 'ops-release',
  sessionId: r1.sessionId,
  message: '能不能周末发布？',
  user: { id: 't1' },
});
assert.equal(r2.sessionId, r1.sessionId);
assert.ok(store.listMessages(r1.sessionId).length >= 4);
const audits = store.recentAudits(10);
assert.ok(audits.length >= 1);
assert.ok(audits[0].reply_preview && String(audits[0].reply_preview).length > 0, 'audit should store reply');
assert.ok(Number(audits[0].tokens) > 0, 'audit should store tokens');
assert.ok(audits[0].prompt_tokens != null, 'audit should store prompt tokens');
assert.ok(audits[0].completion_tokens != null, 'audit should store completion tokens');

const backfillSid = 'audit-backfill-test';
store.getOrCreateSession(backfillSid, 'ops-release', { id: 'bf' });
store.appendMessage(backfillSid, 'user', '窗口几点关');
store.appendMessage(backfillSid, 'assistant', '16:00 关闭');
store.writeAudit({
  appId: 'ops-release',
  sessionId: backfillSid,
  messagePreview: '窗口几点关',
  replyPreview: null,
  tokens: 40,
  ok: true,
});
store.backfillAuditReplies();
const filled = store.recentAudits(20).find((a) => a.session_id === backfillSid);
assert.equal(filled.reply_preview, '16:00 关闭');
assert.equal(Number(filled.tokens), 40);
assert.ok(filled.prompt_tokens != null && filled.completion_tokens != null);

const r3 = await chat({
  appId: 'ops-project',
  message: '项目88进度怎么样',
  user: { id: 't2' },
  context: { projectId: '88', page: 'project-detail' },
});
assert.ok(r3.reply.length > 0);
assert.ok(
  (r3.citations || []).some((c) => String(c).includes('ds://') || String(c).includes('project')),
  'project should cite datasource or project'
);

const mcpApp = apps.findApp('ops-mcp', { includeSecret: true });
assert.ok(mcpApp);
assert.ok(mcpApp.pluginIds.includes('tool-invocation'));
assert.equal(mcpApp.mcpServers?.demo, true);
// skillIds 空 = 用 MCP 全部 Skill；非空 = 白名单。演示可勾 manage-projects / generate-docs
assert.ok(!(mcpApp.skillIds || []).includes('ogsm-lookup'));
if ((mcpApp.skillIds || []).length) {
  assert.ok((mcpApp.skillIds || []).includes('manage-projects'));
}

const { parseSkillMarkdown } = await import(pathToFileURL(path.join(serverSrc, 'skills/parse.js')).href);
const skillRoot = path.join(__dirname, '../packages/project-service/skills');
const demoSkills = readdirSync(skillRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) =>
    parseSkillMarkdown(readFileSync(path.join(skillRoot, d.name, 'SKILL.md'), 'utf8'), {
      fallbackName: d.name,
    })
  );
assert.ok(demoSkills.some((s) => s.id === 'manage-projects'));
assert.equal(demoSkills.length, 1);
assert.ok((demoSkills[0].mcp || []).some((m) => m.tool === 'create_project'));
assert.ok((demoSkills[0].mcp || []).some((m) => m.tool === 'list_projects'));
assert.ok((demoSkills[0].mcp || []).some((m) => m.tool === 'update_project'));
assert.ok((demoSkills[0].mcp || []).some((m) => m.tool === 'delete_project'));
assert.ok((demoSkills[0].mcp || []).some((m) => m.tool === 'get_project_snapshot'));
assert.ok(!demoSkills.some((s) => s.id === 'ogsm-lookup'));

const skillsRepo = await import(pathToFileURL(path.join(serverSrc, 'skills/repo.js')).href);
skillsRepo.seedSkillsIfEmpty();
skillsRepo.ensureBundledSkills();
const seeded = skillsRepo.listSkills();
assert.ok(seeded.some((s) => s.id === 'manage-projects'));
assert.ok(!seeded.some((s) => s.id === 'create-project'));

const toolInvocation = await import(pathToFileURL(path.join(pluginsSrc, 'tool-invocation.js')).href);
assert.equal(toolInvocation.matchSkill('给我项目快照', demoSkills)?.id, 'manage-projects');
assert.equal(toolInvocation.matchSkill('创建一个叫支付网关的项目', demoSkills)?.id, 'manage-projects');
assert.equal(toolInvocation.matchSkill('列出项目', demoSkills)?.id, 'manage-projects');
assert.equal(toolInvocation.matchSkill('把支付网关进度改成30%', demoSkills)?.id, 'manage-projects');
assert.equal(toolInvocation.matchSkill('删除支付网关项目', demoSkills)?.id, 'manage-projects');

const projectSvc = await import(pathToFileURL(path.join(serverSrc, 'project-service.js')).href);
let mcpPool;
try {
  assert.equal(
    await projectSvc.startProjectService(),
    true,
    'project HTTP MCP should start'
  );

  mcpPool = await import(pathToFileURL(path.join(serverSrc, 'mcp/pool.js')).href);
const demoConf = mcpPool.resolveServerConfigs(mcpApp.mcpServers).demo;
assert.ok(demoConf?.url);
assert.match(String(demoConf.url), /^https?:\/\//);
assert.ok(!demoConf.command, 'MCP 应为独立 HTTP，不由中台 spawn command');
assert.equal(mcpPool.inferMcpTransport(demoConf), 'http');
const mcpTools = await mcpPool.listToolsForApp(mcpApp);
assert.ok(
  !mcpTools.some((t) => t.error),
  mcpTools.find((t) => t.error)?.description || 'mcp tools error'
);
assert.ok(mcpTools.some((t) => t.name === 'get_project_snapshot'));
assert.ok(mcpTools.some((t) => t.name === 'create_project'));
assert.ok(mcpTools.some((t) => t.name === 'list_projects'));
assert.ok(mcpTools.some((t) => t.name === 'update_project'));
assert.ok(mcpTools.some((t) => t.name === 'delete_project'));
assert.ok(!mcpTools.some((t) => t.name.includes('ogsm')));

const createTool = mcpTools.find((t) => t.name === 'create_project');
const updateTool = mcpTools.find((t) => t.name === 'update_project');
const deleteTool = mcpTools.find((t) => t.name === 'delete_project');
assert.ok(createTool?.inputSchema?.properties?.name);
const createArgs = mcpPool.guessToolArgs(createTool, '创建一个叫支付网关的项目', {});
assert.equal(createArgs.name, '支付网关');
assert.equal(mcpPool.guessToolArgs(createTool, '创建支付网关项目', {}).name, '支付网关');
assert.equal(mcpPool.guessToolArgs(createTool, '创建了支付网关项目', {}).name, '支付网关');
assert.deepEqual(mcpPool.guessToolArgs(updateTool, '把支付网关进度改成30%', {}), {
  projectName: '支付网关',
  progress: '30%',
});
assert.deepEqual(mcpPool.guessToolArgs(deleteTool, '删除支付网关项目', {}), {
  projectName: '支付网关',
});

assert.equal(mcpPool.inferMcpTransport({ url: 'http://10.10.2.93:18090/mcp' }), 'http');
assert.equal(
  mcpPool.isMcpDisabled({ url: 'http://10.10.2.93:18090/mcp', disabled: true }),
  true
);
assert.equal(
  mcpPool.parseMcpServersPayload({
    mcpServers: { 'ogsm-mcp': { url: 'http://10.10.2.93:18090/mcp', disabled: true } },
  })['ogsm-mcp'].url,
  'http://10.10.2.93:18090/mcp'
);
const disabledTools = await mcpPool.listToolsForApp({
  mcpServers: { 'ogsm-mcp': { url: 'http://127.0.0.1:9/mcp', disabled: true } },
});
assert.equal(disabledTools.length, 0);

const catalog = await mcpPool.listMcpCatalog(mcpApp);
assert.ok(catalog.skills.some((s) => s.id === 'manage-projects' && s.markdown));
assert.ok(catalog.skills.some((s) => s.uri === 'skill://manage-projects'));

const skillsResolve = await import(pathToFileURL(path.join(serverSrc, 'skills/resolve.js')).href);
const loaded = await skillsResolve.loadSkillsForApp(mcpApp);
assert.ok(loaded.some((s) => s.id === 'manage-projects' && (s.mcp || []).length >= 5));
assert.equal(skillsResolve.filterSkillsByAllowlist(loaded, ['manage-projects']).map((s) => s.id).join(), 'manage-projects');

const picked = toolInvocation.pickMcpTool(demoSkills[0], '创建一个叫支付网关的项目', mcpTools);
assert.equal(picked?.tool, 'create_project');
assert.equal(toolInvocation.pickMcpTool(demoSkills[0], '列出项目', mcpTools)?.tool, 'list_projects');
assert.equal(toolInvocation.pickMcpTool(demoSkills[0], '把支付网关进度改成30%', mcpTools)?.tool, 'update_project');
assert.equal(toolInvocation.pickMcpTool(demoSkills[0], '删除支付网关项目', mcpTools)?.tool, 'delete_project');
assert.equal(toolInvocation.pickMcpTool(demoSkills[0], '项目快照', mcpTools)?.tool, 'get_project_snapshot');

const r4 = await chat({
  appId: 'ops-mcp',
  message: '项目快照',
  user: { id: 't3' },
  context: { projectId: '88' },
});
assert.ok(r4.reply.length > 0);
assert.ok((r4.citations || []).some((c) => String(c).includes('skill://')));
assert.ok((r4.citations || []).some((c) => String(c).includes('mcp://')));
assert.ok((r4.actions || []).some((a) => a.type === 'skill_mcp_call'));

const rCreate = await chat({
  appId: 'ops-mcp',
  message: '创建一个叫支付网关的项目',
  user: { id: 't3', name: '演示同学' },
  context: { page: 'mcp-demo' },
});
assert.ok(rCreate.reply.length > 0);
assert.ok((rCreate.citations || []).some((c) => String(c).includes('manage-projects')));
assert.ok((rCreate.actions || []).some((a) => a.tool === 'create_project'));
assert.match(rCreate.reply, /支付网关/);

const rList = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '列出项目',
  user: { id: 't3' },
  context: {},
});
assert.ok((rList.citations || []).some((c) => String(c).includes('manage-projects')));
assert.match(rList.reply, /支付网关/);

const rFollow = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '项目快照',
  user: { id: 't3' },
  context: { projectId: '88' },
});
assert.ok((rFollow.actions || []).some((a) => a.tool === 'get_project_snapshot'));
assert.match(rFollow.reply, /支付网关/);

const rUpdate = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '把支付网关进度改成30%',
  user: { id: 't3' },
  context: {},
});
assert.ok((rUpdate.actions || []).some((a) => a.tool === 'update_project'));
assert.equal(rUpdate.actions.find((a) => a.tool === 'update_project')?.skillId, 'manage-projects');
assert.match(rUpdate.reply, /30%|更新/);

const rAfterUpdate = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '查询支付网关信息',
  user: { id: 't3' },
  context: {},
});
assert.match(rAfterUpdate.reply, /30%/);

const rDelete = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '删除支付网关项目',
  user: { id: 't3' },
  context: {},
});
assert.ok((rDelete.actions || []).some((a) => a.tool === 'delete_project'));
assert.match(rDelete.reply, /已删除|删除/);

const rAfterDelete = await chat({
  appId: 'ops-mcp',
  sessionId: rCreate.sessionId,
  message: '列出项目',
  user: { id: 't3' },
  context: {},
});
assert.doesNotMatch(rAfterDelete.reply, /支付网关/);
} finally {
  if (mcpPool) await mcpPool.closeAllMcp();
  projectSvc.stopProjectService();
}

const stats = store.usageStats(100);
assert.ok(stats.totals.calls >= 2);
assert.ok(Array.isArray(stats.byApp));

const next = apps.loadApps(true).map((a) =>
  a.id === 'ops-release' ? { ...a, welcome: '测试欢迎语' } : a
);
apps.saveApps(next);
assert.equal(apps.findApp('ops-release').welcome, '测试欢迎语');

assert.equal(datasource.dataMode(), 'mock');
const project = await datasource.fetchProjectById('88');
assert.equal(project?.name, '项目88');
assert.ok(outbound.assertOutboundAllowed('http://127.0.0.1:3780/api/mock-biz/projects/88'));
assert.throws(() => outbound.assertOutboundAllowed('https://evil.example/x'), /出站拒绝/);

store.closeDb();
try {
  rmSync(tmp, { recursive: true, force: true });
} catch {
  /* Windows 可能短暂锁住 sqlite 文件 */
}
console.log('ok — all tests passed');
