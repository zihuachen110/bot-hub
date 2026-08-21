<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>MCP Servers</h3>
        <div class="tools">
          <input
            v-model="serverQ"
            class="search"
            type="search"
            placeholder="搜索 id / url"
            @input="serverPage = 1"
          />
          <button type="button" class="btn ghost" @click="reload">刷新</button>
          <button type="button" class="btn ghost" @click="loadFullJson">编辑全部 JSON</button>
          <button type="button" class="btn secondary" @click="onNewJson">新建</button>
        </div>
      </div>
      <div class="panel-b">
        <p class="lead">
          和 Cursor 一样：业务方给 <code>mcpServers</code> JSON（<code>url</code>），贴进去保存。中台只连对方、拉
          <code>tools/list</code>，不写工具代码。
        </p>
        <div v-if="error" class="toast err">{{ error }}</div>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>ID</th>
              <th>连接</th>
              <th>状态</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in pagedServers" :key="row.id">
              <td class="mono">{{ row.id }}</td>
              <td class="mono">{{ formatConn(row.conf) }}</td>
              <td>{{ row.conf.disabled ? 'disabled' : 'enabled' }}</td>
              <td class="row-actions">
                <button type="button" class="btn ghost" @click="editOne(row.id)">编辑</button>
                <button type="button" class="btn ghost" @click="onRemove(row.id)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!serverRows.length" class="empty-box">
          <p>还没有配置。点「新建」粘贴业务方给的 JSON 后保存。</p>
        </div>
        <div v-else-if="!filteredServers.length" class="empty-box">
          <p>没有匹配「{{ serverQ }}」的项。</p>
        </div>
        <Pager
          v-if="filteredServers.length > pageSize"
          :page="serverPage"
          :page-size="pageSize"
          :total="filteredServers.length"
          @update:page="serverPage = $event"
        />
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="jsonMode === 'full' ? '配置 JSON' : jsonMode === 'new' ? '新建 MCP Server' : '编辑 MCP Server'"
      hint="Cursor 同款格式。单条保存会合并进现有配置；载入全部后保存会整份替换。"
      wide
      @close="drawerOpen = false"
    >
      <p class="hint-line">业务方给 <code>mcpServers</code> JSON（含 <code>url</code>），贴进去保存。中台只连对方、拉 tools/list。</p>
      <textarea id="mcpJson" ref="jsonEl" v-model="jsonText" rows="16" spellcheck="false" class="json" />
      <div class="toast" :class="{ err: toastErr }">{{ toast }}</div>
      <template #footer>
        <button type="button" class="btn primary" @click="onSaveJson">保存</button>
        <button type="button" class="btn ghost" @click="loadFullJson">载入全部</button>
      </template>
    </SideDrawer>

    <div class="panel bordered">
      <div class="panel-h">
        <h3>Tools</h3>
        <div class="tools">
          <select v-model="toolServer" class="search server-filter" @change="toolPage = 1">
            <option value="">全部 Server</option>
            <option v-for="id in toolServerIds" :key="id" :value="id">{{ id }}</option>
          </select>
          <input
            v-model="toolQ"
            class="search"
            type="search"
            placeholder="搜索工具"
            @input="toolPage = 1"
          />
          <button type="button" class="btn ghost" :disabled="loading" @click="reloadCatalog">
            {{ loading ? '拉取中…' : 'tools/list' }}
          </button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>Server</th>
              <th>name</th>
              <th>说明</th>
              <th>参数</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="t in pagedTools" :key="t.serverId + t.name">
              <tr
                class="clickable"
                :class="{ open: openTool === t.serverId + t.name }"
                @click="toggleTool(t)"
              >
                <td class="mono">{{ t.serverId }}</td>
                <td class="mono">{{ t.name }}</td>
                <td>
                  <div class="preview">{{ t.error ? t.description : t.description || '—' }}</div>
                </td>
                <td class="muted">{{ schemaKeys(t).join('、') || '无' }}</td>
              </tr>
              <tr v-if="openTool === t.serverId + t.name" class="detail-row">
                <td colspan="4">
                  <pre>{{ JSON.stringify(t.inputSchema || { error: t.description }, null, 2) }}</pre>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
        <div v-if="!tools.length && !loading" class="empty-box">
          <p>还没有工具。点「tools/list」向已配置的 MCP url 发 JSON-RPC（不是中台写死的假列表）。</p>
        </div>
        <div v-else-if="tools.length && !filteredTools.length" class="empty-box">
          <p>{{ toolServer ? `「${toolServer}」没有匹配的工具。` : '没有匹配的工具。' }}</p>
        </div>
        <Pager
          v-if="filteredTools.length > pageSize"
          :page="toolPage"
          :page-size="pageSize"
          :total="filteredTools.length"
          @update:page="toolPage = $event"
        />
      </div>
    </div>

    <div class="panel bordered">
      <div class="panel-h">
        <h3>Skills</h3>
        <span class="hint">对方 MCP 的 skill://（可选）</span>
      </div>
      <div class="table-wrap">
        <table v-if="pagedSkills.length" class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>URI</th>
              <th>Server</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in pagedSkills" :key="s.uri">
              <td><strong>{{ s.name }}</strong></td>
              <td class="mono">{{ s.uri }}</td>
              <td class="mono">{{ s.serverId }}</td>
              <td>{{ s.description || '—' }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-box">
          <p>对方未暴露 Skill 时，仍可直接用 Tools。</p>
        </div>
      </div>
      <Pager
        v-if="skills.length > pageSize"
        :page="skillPage"
        :page-size="pageSize"
        :total="skills.length"
        @update:page="skillPage = $event"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, defineComponent, h, nextTick, onMounted, ref, watch } from 'vue';
import { fetchMcpCatalog, fetchMcpServers, saveMcpServers } from '@/api/hub';
import { showPageToast } from '@/utils/page-toast';
import SideDrawer from '@/components/SideDrawer.vue';

const Pager = defineComponent({
  name: 'Pager',
  props: {
    page: { type: Number, required: true },
    pageSize: { type: Number, required: true },
    total: { type: Number, required: true },
  },
  emits: ['update:page'],
  setup(props, { emit }) {
    const pages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)));
    return () =>
      h('div', { class: 'pager' }, [
        h('span', { class: 'pager-meta' }, `共 ${props.total} 条 · ${props.page}/${pages.value}`),
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            disabled: props.page <= 1,
            onClick: () => emit('update:page', props.page - 1),
          },
          '上一页'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            disabled: props.page >= pages.value,
            onClick: () => emit('update:page', props.page + 1),
          },
          '下一页'
        ),
      ]);
  },
});

const EXAMPLE = `{
  "mcpServers": {
    "ogsm-mcp": {
      "url": "http://10.10.2.93:18090/mcp"
    }
  }
}`;

const pageSize = 10;
const servers = ref({});
const tools = ref([]);
const skills = ref([]);
const loading = ref(false);
const error = ref('');
const toast = ref('');
const toastErr = ref(false);
const openTool = ref('');
const serverQ = ref('');
const toolQ = ref('');
const toolServer = ref('');
const serverPage = ref(1);
const toolPage = ref(1);
const skillPage = ref(1);
const jsonText = ref(EXAMPLE);
const jsonEl = ref(null);
const drawerOpen = ref(false);
const jsonMode = ref('full');

const serverRows = computed(() =>
  Object.entries(servers.value || {})
    .map(([id, conf]) => ({ id, conf: conf || {} }))
    .sort((a, b) => a.id.localeCompare(b.id))
);

const filteredServers = computed(() => {
  const q = serverQ.value.trim().toLowerCase();
  if (!q) return serverRows.value;
  return serverRows.value.filter((row) => {
    const blob = `${row.id} ${formatConn(row.conf)}`.toLowerCase();
    return blob.includes(q);
  });
});

const pagedServers = computed(() => slicePage(filteredServers.value, serverPage.value, pageSize));

const toolServerIds = computed(() => {
  const ids = new Set(Object.keys(servers.value || {}));
  for (const t of tools.value) {
    if (t.serverId) ids.add(t.serverId);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
});

const filteredTools = computed(() => {
  const q = toolQ.value.trim().toLowerCase();
  return tools.value.filter((t) => {
    if (toolServer.value && t.serverId !== toolServer.value) return false;
    if (!q) return true;
    return `${t.serverId} ${t.name} ${t.description || ''}`.toLowerCase().includes(q);
  });
});
const pagedTools = computed(() => slicePage(filteredTools.value, toolPage.value, pageSize));
const pagedSkills = computed(() => slicePage(skills.value, skillPage.value, pageSize));

watch(filteredServers, (list) => {
  const max = Math.max(1, Math.ceil(list.length / pageSize) || 1);
  if (serverPage.value > max) serverPage.value = max;
});
watch(filteredTools, (list) => {
  const max = Math.max(1, Math.ceil(list.length / pageSize) || 1);
  if (toolPage.value > max) toolPage.value = max;
});
watch(skills, (list) => {
  const max = Math.max(1, Math.ceil(list.length / pageSize) || 1);
  if (skillPage.value > max) skillPage.value = max;
});
watch(toolServerIds, (ids) => {
  if (toolServer.value && !ids.includes(toolServer.value)) toolServer.value = '';
});

function slicePage(list, page, size) {
  const start = (Math.max(1, page) - 1) * size;
  return list.slice(start, start + size);
}

function formatConn(conf) {
  if (conf?.url) return conf.url;
  const cmd = [conf?.command, ...(conf?.args || [])].filter(Boolean).join(' ');
  return cmd || '—';
}

function toCursorJson(map) {
  return `${JSON.stringify({ mcpServers: map || {} }, null, 2)}\n`;
}

function parseCursorJson(text) {
  const raw = JSON.parse(text);
  const map =
    raw?.mcpServers && typeof raw.mcpServers === 'object'
      ? raw.mcpServers
      : raw?.servers && typeof raw.servers === 'object'
        ? raw.servers
        : raw;
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('需要 { "mcpServers": { "id": { "url": "..." } } }');
  }
  return map;
}

function loadFullJson() {
  jsonMode.value = 'full';
  jsonText.value = Object.keys(servers.value || {}).length
    ? toCursorJson(servers.value)
    : EXAMPLE;
  toast.value = '';
  toastErr.value = false;
  drawerOpen.value = true;
}

function onNewJson() {
  jsonMode.value = 'new';
  jsonText.value = EXAMPLE;
  toast.value = '填写后保存，会合并进现有配置';
  toastErr.value = false;
  drawerOpen.value = true;
  nextTick(() => jsonEl.value?.focus());
}

function editOne(id) {
  const conf = servers.value[id];
  if (!conf) return;
  jsonMode.value = 'one';
  jsonText.value = toCursorJson({ [id]: conf });
  toast.value = `已载入 ${id}，改完点保存（会合并进现有配置）`;
  toastErr.value = false;
  drawerOpen.value = true;
  nextTick(() => jsonEl.value?.focus());
}

function schemaKeys(tool) {
  return Object.keys(tool.inputSchema?.properties || {});
}

function toggleTool(t) {
  const id = t.serverId + t.name;
  openTool.value = openTool.value === id ? '' : id;
}

async function loadServers() {
  const srv = await fetchMcpServers();
  servers.value = srv.servers || {};
}

async function reloadCatalog() {
  loading.value = true;
  error.value = '';
  try {
    const cat = await fetchMcpCatalog();
    tools.value = cat.tools || [];
    skills.value = cat.skills || [];
    toolPage.value = 1;
    skillPage.value = 1;
  } catch (err) {
    error.value = err.message || String(err);
  } finally {
    loading.value = false;
  }
}

async function reload() {
  error.value = '';
  try {
    await loadServers();
  } catch (err) {
    error.value = err.message || String(err);
    return;
  }
  await reloadCatalog();
}

async function onSaveJson() {
  let map;
  try {
    map = parseCursorJson(jsonText.value);
  } catch (err) {
    toast.value = err.message || 'JSON 无法解析';
    toastErr.value = true;
    return;
  }

  // 「载入全部」后保存 = 整份替换；「编辑 JSON」只带一条时 = 合并进现有配置
  const keys = Object.keys(map);
  const existingKeys = Object.keys(servers.value || {});
  const sameSet =
    keys.length === existingKeys.length && keys.every((k) => existingKeys.includes(k));
  const next = sameSet || !existingKeys.length ? map : { ...servers.value, ...map };

  try {
    const data = await saveMcpServers({ mcpServers: next });
    servers.value = data.servers || next;
    jsonText.value = toCursorJson(servers.value);
    jsonMode.value = 'full';
    const disabledCount = Object.values(next).filter((c) => c && c.disabled === true).length;
    const msg = disabledCount
      ? `已保存 ${Object.keys(next).length} 个（${disabledCount} 个 disabled）`
      : `已保存 ${Object.keys(next).length} 个 MCP Server`;
    serverPage.value = 1;
    drawerOpen.value = false;
    showPageToast(msg);
    await reloadCatalog();
  } catch (err) {
    toast.value = err.message || String(err);
    toastErr.value = true;
  }
}

async function onRemove(id) {
  if (!confirm(`从配置中删除「${id}」？`)) return;
  const next = { ...servers.value };
  delete next[id];
  try {
    const data = await saveMcpServers({ mcpServers: next });
    servers.value = data.servers || next;
    jsonText.value = toCursorJson(servers.value);
    drawerOpen.value = false;
    await reloadCatalog();
    showPageToast(`已删除 ${id}`);
  } catch (err) {
    toast.value = err.message || String(err);
    toastErr.value = true;
  }
}

onMounted(async () => {
  await reload();
});
</script>

<style scoped>
.tools {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.search {
  min-width: 160px;
  font: inherit;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
}
.server-filter {
  min-width: 140px;
  background: #fff;
}
.lead {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--ink-2);
  line-height: 1.55;
}
.lead code,
.hint-line code,
.empty-box code {
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 12px;
}
.hint {
  color: var(--muted);
  font-size: var(--fs-xs);
}
.hint-line {
  margin: 0 0 10px;
  font-size: var(--fs-xs);
  color: var(--muted);
}
.table-wrap {
  overflow: auto;
}
.data {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}
.data th {
  text-align: left;
  font-size: var(--fs-xs);
  color: var(--muted);
  font-weight: var(--fw-bold);
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
}
.data td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}
.mono {
  font-family: var(--mono, ui-monospace, monospace);
  font-size: var(--fs-xs);
  word-break: break-all;
}
.muted {
  color: var(--muted);
  font-size: var(--fs-xs);
}
.preview {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.clickable {
  cursor: pointer;
}
.clickable:hover {
  background: var(--grey-100);
}
.clickable.open {
  background: var(--accent-soft, #e0f2fe);
}
.detail-row td {
  background: #f8fafc;
}
.detail-row pre {
  margin: 0;
  font-size: 12px;
  white-space: pre-wrap;
}
.empty-box {
  padding: var(--s-4);
  color: var(--muted);
  font-size: var(--fs-sm);
}
.json {
  width: 100%;
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 12px;
  line-height: 1.45;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  resize: vertical;
  background: #fff;
}
.row-actions {
  white-space: nowrap;
}
.toast {
  margin-top: var(--s-3);
  font-size: var(--fs-sm);
  color: var(--accent, #0369a1);
}
.toast.err {
  color: #b91c1c;
}
.pager {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--line);
}
.pager-meta {
  margin-right: auto;
  font-size: var(--fs-xs);
  color: var(--muted);
}
</style>
