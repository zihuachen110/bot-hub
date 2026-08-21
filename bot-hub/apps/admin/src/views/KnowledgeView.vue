<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>知识库</h3>
        <button type="button" class="btn secondary" @click="onNewKb">新建</button>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>ID</th>
              <th>文档</th>
              <th>说明</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="k in kbs" :key="k.id" class="clickable" @click="openEdit(k)">
              <td><strong>{{ k.name }}</strong></td>
              <td class="mono">{{ k.id }}</td>
              <td>{{ k.docCount || 0 }} 篇</td>
              <td>{{ k.description || '—' }}</td>
              <td class="row-actions" @click.stop>
                <button type="button" class="btn ghost" @click="openEdit(k)">编辑</button>
                <button type="button" class="btn danger" @click="onDeleteKb(k)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!kbs.length" class="empty-box">
          <p>暂无知识库。新建后上传文档，再在应用里绑定。</p>
        </div>
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="selectedKbId ? '编辑知识库' : '新建知识库'"
      hint="上传 PDF / Word / Markdown，切分后按 BM25（可叠加向量）检索"
      wide
      @close="drawerOpen = false"
    >
      <div class="field-row">
        <div class="field">
          <label for="kbId">ID</label>
          <input id="kbId" v-model="kbForm.id" :disabled="!!selectedKbId" autocomplete="off" />
        </div>
        <div class="field">
          <label for="kbName">名称</label>
          <input id="kbName" v-model="kbForm.name" />
        </div>
      </div>
      <div class="field">
        <label for="kbDesc">说明</label>
        <input id="kbDesc" v-model="kbForm.description" />
      </div>

      <section v-if="selectedKbId" class="docs">
        <div class="docs-h">
          <h4>文档</h4>
          <button type="button" class="btn secondary" @click="onNewDoc">新建文档</button>
        </div>
        <ul class="doc-list">
          <li v-for="d in documents" :key="d.id">
            <button
              type="button"
              :class="{ active: d.id === selectedDocId }"
              @click="selectDoc(d)"
            >
              <span class="name">{{ d.title }}</span>
              <span class="id">{{ d.sourceName || d.id }} · {{ d.chunkCount || 0 }} 片段 · {{ embedLabel(d.embedStatus) }}</span>
            </button>
          </li>
        </ul>
        <div v-if="!documents.length" class="empty">暂无文档，请在下方粘贴或导入。</div>

        <div class="field">
          <label for="docTitle">标题</label>
          <input id="docTitle" v-model="docForm.title" />
        </div>
        <div class="field">
          <label for="docFile">上传文件（服务端解析并索引）</label>
          <input
            id="docFile"
            type="file"
            multiple
            accept=".md,.txt,.pdf,.docx,.html,.htm,.csv,.json,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            :disabled="uploading"
            @change="onFile"
          />
          <p class="file-hint">支持 pdf / docx / md / txt / html / csv / json，单文件不超过 12MB</p>
        </div>
        <div class="field">
          <label for="docContent">正文</label>
          <textarea id="docContent" v-model="docForm.content" rows="12" spellcheck="false" />
        </div>
        <div class="doc-actions">
          <button type="button" class="btn primary" :disabled="uploading" @click="onSaveDoc">
            {{ uploading ? '正在索引…' : '保存文档' }}
          </button>
          <button type="button" class="btn danger" :disabled="!selectedDocId" @click="onDeleteDoc">
            删除文档
          </button>
          <button type="button" class="btn ghost" @click="onTestRetrieve">试检索</button>
        </div>
        <div v-if="retrieveResult" class="retrieve">
          <div class="hint">
            试检索「{{ retrieveQuery }}」→ {{ retrieveResult.length }} 条
            <span v-if="retrieveResult[0]?.mode">（{{ retrieveResult[0].mode }}）</span>
          </div>
          <div v-for="(h, i) in retrieveResult" :key="i" class="hit">
            <strong>{{ h.source }}</strong>
            <span class="score">{{ h.score }} · {{ h.mode || 'bm25' }}</span>
            <pre>{{ h.text }}</pre>
          </div>
        </div>
      </section>

      <div class="toast" :class="{ err: toastErr }">{{ toast }}</div>
      <template #footer>
        <button type="button" class="btn primary" @click="onSaveKb">保存知识库</button>
        <button v-if="selectedKbId" type="button" class="btn danger" @click="onDeleteKb()">删除</button>
      </template>
    </SideDrawer>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import {
  createKnowledgeBase,
  deleteDocument,
  deleteKnowledgeBase,
  fetchDocument,
  fetchKnowledgeBase,
  fetchKnowledgeBases,
  retrieveKnowledge,
  saveDocument,
  updateDocument,
  updateKnowledgeBase,
  uploadDocument,
} from '@/api/hub';
import SideDrawer from '@/components/SideDrawer.vue';
import { showPageToast } from '@/utils/page-toast';

const kbs = ref([]);
const selectedKbId = ref('');
const documents = ref([]);
const selectedDocId = ref('');
const drawerOpen = ref(false);
const toast = ref('');
const toastErr = ref(false);
const retrieveQuery = ref('发布窗口是什么时候');
const retrieveResult = ref(null);
const uploading = ref(false);

const kbForm = reactive({ id: '', name: '', description: '' });
const docForm = reactive({ title: '', content: '' });

function showToast(text, err = false) {
  toast.value = text;
  toastErr.value = err;
}

function embedLabel(status) {
  if (status === 'ready') return '向量已就绪';
  if (status === 'partial') return '部分向量';
  if (status === 'failed') return '向量失败 · BM25';
  return 'BM25';
}

async function reloadKbs() {
  const data = await fetchKnowledgeBases();
  kbs.value = data.knowledgeBases || [];
}

async function loadKb(k) {
  selectedKbId.value = k.id;
  kbForm.id = k.id;
  kbForm.name = k.name || '';
  kbForm.description = k.description || '';
  selectedDocId.value = '';
  docForm.title = '';
  docForm.content = '';
  retrieveResult.value = null;
  const detail = await fetchKnowledgeBase(k.id);
  documents.value = detail.knowledgeBase?.documents || [];
}

async function openEdit(k) {
  showToast('');
  drawerOpen.value = true;
  try {
    await loadKb(k);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

function onNewKb() {
  selectedKbId.value = '';
  kbForm.id = '';
  kbForm.name = '新知识库';
  kbForm.description = '';
  documents.value = [];
  selectedDocId.value = '';
  docForm.title = '';
  docForm.content = '';
  retrieveResult.value = null;
  showToast('填写后点击保存知识库');
  drawerOpen.value = true;
}

async function onSaveKb() {
  try {
    if (!kbForm.name.trim()) return showToast('请填写名称', true);
    let msg = '知识库已保存';
    if (selectedKbId.value) {
      await updateKnowledgeBase(selectedKbId.value, {
        name: kbForm.name,
        description: kbForm.description,
      });
      msg = '知识库已更新';
    } else {
      const { knowledgeBase } = await createKnowledgeBase({
        id: kbForm.id.trim() || undefined,
        name: kbForm.name,
        description: kbForm.description,
      });
      selectedKbId.value = knowledgeBase.id;
      kbForm.id = knowledgeBase.id;
      msg = '知识库已创建';
    }
    await reloadKbs();
    drawerOpen.value = false;
    showPageToast(msg);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onDeleteKb(item) {
  const id = item?.id || selectedKbId.value;
  if (!id) return;
  if (!confirm(`删除知识库「${id}」及其全部文档？`)) return;
  try {
    await deleteKnowledgeBase(id);
    drawerOpen.value = false;
    selectedKbId.value = '';
    await reloadKbs();
    showPageToast('知识库已删除');
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

function onNewDoc() {
  selectedDocId.value = '';
  docForm.title = '新文档';
  docForm.content = '# 标题\n\n在此粘贴制度 / 手册说明…\n';
  showToast('填写后点击保存文档');
}

async function selectDoc(d) {
  selectedDocId.value = d.id;
  try {
    const { document } = await fetchDocument(d.id);
    docForm.title = document.title || '';
    docForm.content = document.content || '';
    showToast('');
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onFile(ev) {
  const files = [...(ev.target.files || [])];
  ev.target.value = '';
  if (!files.length) return;
  if (!selectedKbId.value) return showToast('请先保存知识库', true);
  uploading.value = true;
  try {
    let last = null;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      showToast(`正在解析 ${file.name}…`);
      const extra = {};
      if (files.length === 1 && selectedDocId.value) extra.id = selectedDocId.value;
      const { document } = await uploadDocument(selectedKbId.value, file, extra);
      last = document;
    }
    if (last) {
      selectedDocId.value = last.id;
      docForm.title = last.title || '';
      docForm.content = last.content || '';
      const vec = last.embedStatus === 'ready' ? ' · 向量已写入' : '';
      showToast(`已上传并索引（${last.chunkCount || 0} 片段${vec}）`);
    }
    const detail = await fetchKnowledgeBase(selectedKbId.value);
    documents.value = detail.knowledgeBase?.documents || [];
    await reloadKbs();
  } catch (err) {
    showToast(err.message || String(err), true);
  } finally {
    uploading.value = false;
  }
}

async function onSaveDoc() {
  if (!selectedKbId.value) return showToast('请先选择知识库', true);
  try {
    let msg;
    if (selectedDocId.value) {
      const { document } = await updateDocument(selectedDocId.value, {
        kbId: selectedKbId.value,
        title: docForm.title,
        content: docForm.content,
      });
      selectedDocId.value = document.id;
      msg = `文档已更新（${document.chunkCount || 0} 片段）`;
    } else {
      const { document } = await saveDocument({
        kbId: selectedKbId.value,
        title: docForm.title,
        content: docForm.content,
      });
      selectedDocId.value = document.id;
      msg = `文档已保存（${document.chunkCount || 0} 片段）`;
    }
    const detail = await fetchKnowledgeBase(selectedKbId.value);
    documents.value = detail.knowledgeBase?.documents || [];
    await reloadKbs();
    drawerOpen.value = false;
    showPageToast(msg);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onDeleteDoc() {
  if (!selectedDocId.value) return;
  if (!confirm('删除该文档？')) return;
  try {
    await deleteDocument(selectedDocId.value);
    showToast('文档已删除');
    onNewDoc();
    const detail = await fetchKnowledgeBase(selectedKbId.value);
    documents.value = detail.knowledgeBase?.documents || [];
    await reloadKbs();
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onTestRetrieve() {
  if (!selectedKbId.value) return;
  const q = window.prompt('试检索关键词', retrieveQuery.value || '发布窗口是什么时候');
  if (q == null) return;
  retrieveQuery.value = q;
  try {
    const { hits } = await retrieveKnowledge({
      kbIds: [selectedKbId.value],
      query: q,
      topK: 4,
    });
    retrieveResult.value = hits || [];
    showToast(`命中 ${retrieveResult.value.length} 条`);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

onMounted(reloadKbs);
</script>

<style scoped>
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s-3);
}
.docs {
  margin-top: var(--s-2);
  padding-top: var(--s-4);
  border-top: 1px solid var(--line);
}
.docs-h {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--s-3);
}
.docs-h h4 {
  margin: 0;
  font-size: var(--fs-sm);
  font-weight: var(--fw-bold);
}
.doc-list {
  list-style: none;
  margin: 0 0 var(--s-4);
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.doc-list li button {
  width: 100%;
  text-align: left;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  padding: var(--s-3);
  cursor: pointer;
}
.doc-list li button:hover { background: var(--grey-50); }
.doc-list li button.active {
  background: var(--primary-50);
  box-shadow: inset 3px 0 0 var(--primary-600);
}
.name { display: block; font-weight: var(--fw-bold); font-size: var(--fs-sm); }
.id { display: block; font-size: var(--fs-xs); color: var(--muted); margin-top: 2px; }
.file-hint {
  margin: 6px 0 0;
  font-size: var(--fs-xs);
  color: var(--muted);
}
.doc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
  margin-bottom: var(--s-3);
}
.retrieve { margin-top: var(--s-4); }
.hit {
  border-top: 1px solid var(--line, #e2e8f0);
  padding: var(--s-3) 0;
}
.hit .score {
  margin-left: var(--s-2);
  font-size: var(--fs-xs);
  color: var(--muted);
}
.hit pre {
  white-space: pre-wrap;
  font-size: var(--fs-xs);
  background: var(--grey-50);
  padding: var(--s-3);
  border-radius: var(--radius);
  margin: var(--s-2) 0 0;
}
.hint {
  font-size: var(--fs-xs);
  color: var(--muted);
  margin-bottom: var(--s-2);
}
@media (max-width: 640px) {
  .field-row { grid-template-columns: 1fr; }
}
</style>
