<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>Skill 缓存</h3>
        <div class="h-actions">
          <button type="button" class="btn ghost" @click="onSync">从 MCP 同步</button>
          <button type="button" class="btn secondary" @click="onNew">导入对方文件</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>说明</th>
              <th>ID</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in skills" :key="s.id" class="clickable" @click="openEdit(s)">
              <td><strong>{{ s.name }}</strong></td>
              <td>{{ s.description || '—' }}</td>
              <td class="mono">{{ s.id }}</td>
              <td class="row-actions" @click.stop>
                <button type="button" class="btn ghost" @click="openEdit(s)">编辑</button>
                <button type="button" class="btn danger" @click="onDelete(s)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!skills.length" class="empty-box">
          <p>运行时直接读外部 MCP 的 Skill，这里只是可选缓存。请到「MCP」查看对方提供了哪些工具和说明书。</p>
        </div>
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="selectedId ? '缓存中的 SKILL.md' : '导入外部 SKILL.md'"
      hint="Skill 由外部系统提供。中台不写工具代码，同步仅作离线缓存"
      wide
      @close="drawerOpen = false"
    >
      <div class="field">
        <label for="mdFile">从文件导入</label>
        <input id="mdFile" type="file" accept=".md,text/markdown,text/plain" @change="onFile" />
      </div>
      <div class="field">
        <label for="markdown">SKILL.md</label>
        <textarea id="markdown" v-model="markdown" rows="18" spellcheck="false" />
      </div>
      <div v-if="previewMeta" class="meta">
        <div><strong>name</strong> {{ previewMeta.name || '—' }}</div>
        <div><strong>triggers</strong> {{ (previewMeta.triggers || []).join('、') || '—' }}</div>
        <div>
          <strong>mcp</strong>
          <span v-if="!(previewMeta.mcp || []).length">—</span>
          <span v-for="m in previewMeta.mcp || []" :key="m.server + m.tool" class="tag">
            {{ m.server }}/{{ m.tool }}
          </span>
        </div>
      </div>
      <div class="toast" :class="{ err: toastErr }">{{ toast }}</div>
      <template #footer>
        <button type="button" class="btn primary" @click="onSave">写入缓存</button>
        <button type="button" class="btn ghost" :disabled="!selectedId" @click="onDownload">下载原文</button>
        <button v-if="selectedId" type="button" class="btn danger" @click="onDelete()">删除</button>
      </template>
    </SideDrawer>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import {
  createSkill,
  deleteSkill,
  fetchSkillRaw,
  fetchSkills,
  updateSkill,
  syncSkillsFromMcp,
} from '@/api/hub';
import SideDrawer from '@/components/SideDrawer.vue';
import { showPageToast } from '@/utils/page-toast';

const DEFAULT_MD = `---
name: my-skill
description: 一句话说明
triggers: ["触发词"]
mcp:
  - server: demo
    tool: get_project_snapshot
---

# 使用说明

描述何时调用 MCP、参数如何填写、如何解读结果。
`;

const skills = ref([]);
const selectedId = ref('');
const markdown = ref(DEFAULT_MD);
const drawerOpen = ref(false);
const toast = ref('');
const toastErr = ref(false);

const previewMeta = computed(() => {
  try {
    const raw = markdown.value || '';
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) return null;
    const name = (fm[1].match(/^name:\s*(.+)$/m) || [])[1]?.trim();
    const description = (fm[1].match(/^description:\s*(.+)$/m) || [])[1]?.trim();
    let triggers = [];
    const trigLine = (fm[1].match(/^triggers:\s*(.+)$/m) || [])[1]?.trim();
    if (trigLine?.startsWith('[')) {
      try {
        triggers = JSON.parse(trigLine.replace(/'/g, '"'));
      } catch {
        triggers = [];
      }
    }
    const mcp = [];
    const mcpBlock = fm[1].split(/^mcp:\s*$/m)[1] || '';
    const re = /server:\s*(\S+)[\s\S]*?tool:\s*(\S+)/g;
    let m;
    while ((m = re.exec(mcpBlock))) {
      mcp.push({ server: m[1], tool: m[2] });
    }
    return { name, description, triggers, mcp };
  } catch {
    return null;
  }
});

function showToast(text, err = false) {
  toast.value = text;
  toastErr.value = err;
}

async function reload() {
  const data = await fetchSkills();
  skills.value = data.skills || [];
}

async function onSync() {
  try {
    const data = await syncSkillsFromMcp();
    await reload();
    showPageToast(`已从 MCP 同步 ${data.count || 0} 个 Skill`);
  } catch (err) {
    showPageToast(err.message || String(err), true);
  }
}

function onNew() {
  selectedId.value = '';
  markdown.value = DEFAULT_MD;
  showToast('');
  drawerOpen.value = true;
}

async function openEdit(s) {
  selectedId.value = s.id;
  drawerOpen.value = true;
  try {
    const raw = await fetchSkillRaw(s.id);
    markdown.value = typeof raw === 'string' ? raw : raw?.raw || DEFAULT_MD;
    showToast('');
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

function onFile(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    markdown.value = String(reader.result || '');
    selectedId.value = '';
    showToast(`已载入 ${file.name}`);
  };
  reader.readAsText(file, 'utf-8');
  ev.target.value = '';
}

async function onSave() {
  try {
    let msg;
    if (selectedId.value) {
      const { skill } = await updateSkill(selectedId.value, markdown.value);
      selectedId.value = skill.id;
      msg = `已更新 ${skill.id}`;
    } else {
      const { skill } = await createSkill(markdown.value);
      selectedId.value = skill.id;
      msg = `已创建 ${skill.id}`;
    }
    await reload();
    drawerOpen.value = false;
    showPageToast(msg);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onDelete(item) {
  const id = item?.id || selectedId.value;
  if (!id) return;
  if (!confirm(`删除 Skill「${id}」？`)) return;
  try {
    await deleteSkill(id);
    selectedId.value = '';
    markdown.value = DEFAULT_MD;
    drawerOpen.value = false;
    await reload();
    showPageToast('Skill 已删除');
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onDownload() {
  if (!selectedId.value) return;
  const raw = await fetchSkillRaw(selectedId.value);
  const text = typeof raw === 'string' ? raw : String(raw);
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'SKILL.md';
  a.click();
  URL.revokeObjectURL(a.href);
}

onMounted(reload);
</script>

<style scoped>
.h-actions {
  display: flex;
  gap: 8px;
}
textarea {
  width: 100%;
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 12px;
  line-height: 1.45;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 12px;
  resize: vertical;
  background: #fff;
  min-height: 280px;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
  font-size: var(--fs-xs);
  color: var(--muted);
  margin-bottom: var(--s-4);
}
.tag {
  display: inline-block;
  margin-left: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--grey-100);
  color: var(--ink-2);
  font-family: var(--mono, ui-monospace, monospace);
}
</style>
