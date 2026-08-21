<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>应用列表</h3>
        <button type="button" class="btn secondary" @click="onNew">新建</button>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>App ID</th>
              <th>能力</th>
              <th>知识库</th>
              <th>MCP</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in apps" :key="a.id" class="clickable" @click="openEdit(a)">
              <td>
                <strong>{{ a.name }}</strong>
              </td>
              <td class="mono">{{ a.id }}</td>
              <td>
                <div class="cell-tags">
                  <span v-for="id in capabilityIds(a)" :key="id" class="pill">{{ pluginName(id) }}</span>
                  <span v-if="!capabilityIds(a).length" class="muted">—</span>
                </div>
              </td>
              <td>
                <span class="muted">{{ (a.kbIds || []).length }} 个</span>
              </td>
              <td>
                <span class="muted">{{ mcpCount(a) }} 个</span>
              </td>
              <td class="row-actions" @click.stop>
                <button type="button" class="btn ghost" @click="openEdit(a)">编辑</button>
                <button type="button" class="btn danger" @click="onDelete(a)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!apps.length" class="empty-box">
          <p>暂无应用。新建后即可在业务页接入对话助手。</p>
        </div>
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="isNew ? '新建应用' : '编辑应用'"
      hint="保存后立即生效"
      wide
      @close="closeDrawer"
    >
      <div class="field-row">
        <div class="field">
          <label for="appId">App ID</label>
          <input id="appId" v-model="form.id" autocomplete="off" />
        </div>
        <div class="field">
          <label for="appName">显示名称</label>
          <input id="appName" v-model="form.name" />
        </div>
      </div>
      <div class="field">
        <label for="welcome">欢迎语</label>
        <textarea id="welcome" v-model="form.welcome" />
      </div>
      <div class="field">
        <label for="appSecret">应用密钥</label>
        <div class="secret-row">
          <input id="appSecret" v-model="form.secret" autocomplete="off" />
          <button type="button" class="btn ghost" @click="onCopySecret">复制</button>
          <button type="button" class="btn ghost" @click="form.secret = randomSecret()">重置</button>
        </div>
      </div>
      <div class="field">
        <label>绑定能力（勾选即生效；启用 MCP 会自动带上工具调用）</label>
        <div class="plugins">
          <label v-for="p in plugins" :key="p.id">
            <input v-model="form.pluginIds" type="checkbox" :value="p.id" />
            <span>{{ p.name }}</span>
            <span class="pid">{{ p.id }}</span>
          </label>
        </div>
      </div>
      <div class="field">
        <label>绑定知识库（知识检索使用）</label>
        <div class="plugins">
          <label v-for="k in kbOptions" :key="k.id">
            <input v-model="form.kbIds" type="checkbox" :value="k.id" />
            <span>{{ k.name }}</span>
            <span class="pid">{{ k.id }}</span>
          </label>
          <div v-if="!kbOptions.length" class="hint-inline">
            暂无知识库，请先到「知识库」创建并上传文档。
          </div>
        </div>
      </div>
      <div class="field">
        <label>绑定数据源（数据检索按 kind 调用）</label>
        <div class="plugins">
          <label v-for="d in dsOptions" :key="d.id">
            <input v-model="form.dataSourceIds" type="checkbox" :value="d.id" />
            <span>{{ d.name }}</span>
            <span class="pid">{{ d.kind }} · {{ d.id }}</span>
          </label>
          <div v-if="!dsOptions.length" class="hint-inline">
            暂无数据源，请先到「数据源」配置 HTTP 接口。
          </div>
        </div>
      </div>
      <div class="field">
        <label>启用 MCP Server（勾选后即可创建/查询/更新项目等，不必再单独勾「工具调用」）</label>
        <div class="plugins">
          <label v-for="s in mcpServerOptions" :key="s.id">
            <input v-model="form.mcpServerIds" type="checkbox" :value="s.id" />
            <span>{{ s.description || s.id }}</span>
            <span class="pid">{{ s.id }}</span>
          </label>
          <div v-if="!mcpServerOptions.length" class="hint-inline">
            暂无配置。请到「MCP」粘贴业务方的 mcpServers JSON（含 url）。
          </div>
        </div>
      </div>
      <div class="field">
        <label>Skill 白名单（可选，不勾选 = 使用 MCP 暴露的全部 Skill）</label>
        <div class="plugins">
          <label v-for="s in skillOptions" :key="s.id">
            <input v-model="form.skillIds" type="checkbox" :value="s.id" />
            <span>{{ s.name }}</span>
            <span class="pid">{{ s.fromMcp ? 'MCP' : '缓存' }} · {{ s.id }}</span>
          </label>
          <div v-if="!skillOptions.length" class="hint-inline">
            勾选上方 MCP 后会列出对方提供的 Skill。运行时直接读外部系统，不必在中台写 SKILL.md。
          </div>
        </div>
      </div>
      <div v-if="!isNew" class="snippet-block">
        <div class="snippet-h">
          <span>接入代码</span>
          <button type="button" class="btn ghost" @click="onCopySnippet">复制代码</button>
        </div>
        <pre class="snippet">{{ snippet }}</pre>
      </div>
      <template #footer>
        <div class="drawer-actions">
          <button type="button" class="btn primary" :disabled="saving" @click="onSave">
            {{ saving ? '保存中…' : '保存应用' }}
          </button>
          <button v-if="!isNew" type="button" class="btn danger" :disabled="saving" @click="onDelete()">
            删除
          </button>
        </div>
        <div v-if="toast" class="toast" :class="{ err: toastErr }">{{ toast }}</div>
      </template>
    </SideDrawer>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { fetchApps, fetchDataSources, fetchKnowledgeBases, fetchMcpCatalog, fetchMcpServers, fetchPlugins, fetchSkills, saveApps } from '@/api/hub';
import { copyText, randomSecret } from '@/utils/format';
import { showPageToast } from '@/utils/page-toast';
import SideDrawer from '@/components/SideDrawer.vue';

const apps = ref([]);
const plugins = ref([]);
const cachedSkills = ref([]);
const liveMcpSkills = ref([]);
const skillOptions = computed(() => {
  const map = new Map();
  for (const s of cachedSkills.value) {
    map.set(s.id, { id: s.id, name: s.name, description: s.description, fromMcp: false });
  }
  for (const s of liveMcpSkills.value) {
    map.set(s.id, { id: s.id, name: s.name, description: s.description, fromMcp: true });
  }
  return [...map.values()];
});
const kbOptions = ref([]);
const dsOptions = ref([]);
const mcpServerOptions = ref([]);
/** 保存时保留已有自定义对象配置（非 true 开关） */
const mcpConfigCache = ref({});
const selectedId = ref('');
const drawerOpen = ref(false);
const saving = ref(false);
const toast = ref('');
const toastErr = ref(false);

const form = reactive({
  id: '',
  name: '',
  welcome: '',
  secret: '',
  pluginIds: [],
  skillIds: [],
  kbIds: [],
  dataSourceIds: [],
  mcpServerIds: [],
});

const isNew = computed(() => !apps.value.some((a) => a.id === selectedId.value));

const PLUGIN_ALIASES = {
  'kb-assistant': 'knowledge-retrieval',
  'project-qa': 'data-retrieval',
  'skill-runtime': 'tool-invocation',
  'mcp-bridge': 'tool-invocation',
  'tool-runtime': 'tool-invocation',
};

function pluginName(id) {
  const canonical = PLUGIN_ALIASES[id] || id;
  return plugins.value.find((p) => p.id === canonical)?.name || id;
}

function mcpCount(app) {
  return Object.entries(app.mcpServers || {}).filter(([, v]) => v === true || v === 'global' || (v && typeof v === 'object')).length;
}

function capabilityIds(app) {
  const ids = [];
  const seen = new Set();
  for (const raw of app.pluginIds || []) {
    const id = PLUGIN_ALIASES[raw] || raw;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (mcpCount(app) && !seen.has('tool-invocation')) ids.push('tool-invocation');
  return ids;
}

function enabledMcpIds(mcpServers = {}) {
  return Object.entries(mcpServers || {})
    .filter(([, v]) => v === true || v === 'global' || (v && typeof v === 'object'))
    .map(([id]) => id);
}

function buildMcpServers(ids, prev = {}) {
  const out = {};
  for (const id of ids) {
    const prevConf = prev[id] ?? mcpConfigCache.value[id];
    if (prevConf && typeof prevConf === 'object') out[id] = prevConf;
    else out[id] = true;
  }
  return out;
}

const snippet = computed(() => `<script>
  window.BotHubConfig = {
    endpoint: '${location.origin}',
    appId: '${form.id || 'your-app-id'}',
    appSecret: '${form.secret || 'your-app-secret'}',
    user: { id: 'u1', name: '用户' },
    context: { page: 'home', projectId: '88' }
  };
<\/script>
<script src="${location.origin}/embed.js" defer><\/script>`);

function showToast(text, err = false) {
  toast.value = text;
  toastErr.value = err;
}

function fillForm(app) {
  selectedId.value = app.id;
  form.id = app.id;
  form.name = app.name || '';
  form.welcome = app.welcome || '';
  form.secret = app.secret || '';
  form.pluginIds = capabilityIds(app);
  form.skillIds = [...(app.skillIds || [])];
  form.kbIds = [...(app.kbIds || [])];
  form.dataSourceIds = [...(app.dataSourceIds || [])];
  form.mcpServerIds = enabledMcpIds(app.mcpServers);
  mcpConfigCache.value = { ...(app.mcpServers || {}) };
}

function openEdit(app) {
  fillForm(app);
  showToast('');
  drawerOpen.value = true;
}

function closeDrawer() {
  drawerOpen.value = false;
}

function onNew() {
  fillForm({
    id: 'new-app',
    name: '新助手',
    welcome: '你好，我是新助手。',
    secret: randomSecret(),
    pluginIds: plugins.value[0] ? [plugins.value[0].id] : [],
    skillIds: [],
    kbIds: [],
    dataSourceIds: [],
    mcpServers: {},
  });
  selectedId.value = '';
  showToast('填写后点击保存');
  drawerOpen.value = true;
}

async function onSave() {
  if (!form.id || !form.name) return showToast('请填写 App ID 与名称', true);
  const pluginIds = [...form.pluginIds];
  if (form.mcpServerIds.length && !pluginIds.includes('tool-invocation')) {
    pluginIds.push('tool-invocation');
  }
  if (!pluginIds.length) return showToast('请至少绑定一项能力，或启用 MCP Server', true);

  const list = apps.value.map((a) => ({ ...a }));
  const idx = list.findIndex((a) => a.id === form.id.trim() || a.id === selectedId.value);
  const prevMcp = idx >= 0 ? list[idx].mcpServers || {} : {};

  const next = {
    id: form.id.trim(),
    name: form.name.trim(),
    welcome: form.welcome.trim(),
    secret: form.secret.trim() || undefined,
    pluginIds,
    skillIds: [...form.skillIds],
    kbIds: [...form.kbIds],
    dataSourceIds: [...form.dataSourceIds],
    mcpServers: buildMcpServers(form.mcpServerIds, prevMcp),
    skin: 'blue',
  };

  if (idx >= 0) {
    next.secret = next.secret || list[idx].secret;
    list[idx] = { ...list[idx], ...next };
  } else {
    list.push(next);
  }

  saving.value = true;
  showToast('');
  try {
    const data = await saveApps(list);
    apps.value = data.apps || [];
    drawerOpen.value = false;
    await nextTick();
    showPageToast('保存成功');
  } catch (err) {
    showToast(err.message || '保存失败', true);
  } finally {
    saving.value = false;
  }
}

async function onDelete(app) {
  const id = app?.id || selectedId.value || form.id;
  if (!id) return;
  if (!confirm(`确认删除应用 ${id}？`)) return;
  try {
    const data = await saveApps(apps.value.filter((a) => a.id !== id));
    apps.value = data.apps || [];
    drawerOpen.value = false;
    selectedId.value = '';
    await nextTick();
    showPageToast('应用已删除');
  } catch (err) {
    showToast(err.message || '删除失败', true);
  }
}

async function onCopySecret() {
  await copyText(form.secret);
  showToast('密钥已复制');
}

async function onCopySnippet() {
  await copyText(snippet.value);
  showToast('接入代码已复制');
}

async function refreshLiveSkills() {
  try {
    const cat = await fetchMcpCatalog();
    const enabled = new Set(form.mcpServerIds);
    liveMcpSkills.value = (cat.skills || []).filter((s) => !enabled.size || enabled.has(s.serverId));
  } catch {
    liveMcpSkills.value = [];
  }
}

watch(
  () => [...form.mcpServerIds],
  (ids) => {
    refreshLiveSkills();
    if (ids.length && !form.pluginIds.includes('tool-invocation')) {
      form.pluginIds = [...form.pluginIds, 'tool-invocation'];
    }
  }
);

onMounted(async () => {
  const [a, p, s, m, k, d] = await Promise.all([
    fetchApps(),
    fetchPlugins(),
    fetchSkills(),
    fetchMcpServers(),
    fetchKnowledgeBases(),
    fetchDataSources(),
  ]);
  apps.value = a.apps || [];
  plugins.value = p.plugins || [];
  cachedSkills.value = s.skills || [];
  kbOptions.value = k.knowledgeBases || [];
  dsOptions.value = d.dataSources || [];
  const servers = m.servers || {};
  mcpServerOptions.value = Object.entries(servers).map(([id, conf]) => ({
    id,
    description: conf?.description || conf?.transport || id,
  }));
  await refreshLiveSkills();
});
</script>

<style scoped>
.muted { color: var(--muted); }
.drawer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2);
  width: 100%;
}
.toast {
  width: 100%;
  margin-top: var(--s-2);
  min-height: 0;
}
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s-4);
}
.secret-row {
  display: flex;
  gap: var(--s-2);
  align-items: center;
}
.secret-row input {
  flex: 1;
  font-family: var(--mono);
  font-size: var(--fs-xs);
}
.plugins {
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
}
.plugins label {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  margin: 0;
  padding: var(--s-3);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  font-size: var(--fs-sm);
  font-weight: var(--fw-normal);
  cursor: pointer;
  text-transform: none;
  letter-spacing: 0;
  color: var(--ink);
}
.plugins label:hover { background: var(--grey-50); }
.plugins input { width: auto; accent-color: var(--accent); }
.plugins .pid {
  margin-left: auto;
  font-family: var(--mono);
  font-size: var(--fs-xs);
  color: var(--muted);
}
.hint-inline {
  font-size: var(--fs-xs);
  color: var(--muted);
  padding: var(--s-2) 0;
}
.snippet-block { margin-top: var(--s-2); }
.snippet-h {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--fs-xs);
  font-weight: var(--fw-bold);
  color: var(--muted);
  margin-bottom: var(--s-2);
}
.snippet {
  margin: 0;
  background: var(--shell);
  color: #e2e8f0;
  padding: var(--s-4);
  border-radius: var(--radius);
  font-family: var(--mono);
  font-size: var(--fs-xs);
  line-height: 1.55;
  overflow: auto;
}
@media (max-width: 640px) {
  .field-row { grid-template-columns: 1fr; }
}
</style>
