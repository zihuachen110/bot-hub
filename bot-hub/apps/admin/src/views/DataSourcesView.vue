<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>数据源</h3>
        <button type="button" class="btn secondary" @click="onNew">新建</button>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>ID</th>
              <th>类型</th>
              <th>方法</th>
              <th>URL</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in items" :key="d.id" class="clickable" @click="openEdit(d)">
              <td>
                <strong>{{ d.name }}</strong>
                <span v-if="d.description" class="cell-sub">{{ d.description }}</span>
              </td>
              <td class="mono">{{ d.id }}</td>
              <td class="mono">{{ d.kind }}</td>
              <td class="mono">{{ d.method }}</td>
              <td class="mono url">{{ d.urlTemplate }}</td>
              <td class="row-actions" @click.stop>
                <button type="button" class="btn ghost" @click="openEdit(d)">编辑</button>
                <button type="button" class="btn danger" @click="onDelete(d)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!items.length" class="empty-box">
          <p>暂无数据源。配置 HTTP 接口后绑定到应用，插件按配置调用。</p>
        </div>
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="selectedId ? '编辑数据源' : '新建数据源'"
      hint="URL 可用占位符 {projectId} / {context.page} / {user.id}"
      wide
      @close="drawerOpen = false"
    >
      <div class="field-row">
        <div class="field">
          <label for="dsId">ID</label>
          <input id="dsId" v-model="form.id" :disabled="!!selectedId" autocomplete="off" />
        </div>
        <div class="field">
          <label for="dsName">名称</label>
          <input id="dsName" v-model="form.name" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="dsKind">类型 kind</label>
          <select id="dsKind" v-model="form.kind">
            <option value="project_detail">project_detail（项目详情）</option>
            <option value="project_list">project_list（项目列表）</option>
            <option value="generic">generic</option>
          </select>
        </div>
        <div class="field">
          <label for="dsMethod">方法</label>
          <select id="dsMethod" v-model="form.method">
            <option>GET</option>
            <option>POST</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="dsUrl">URL 模板</label>
        <input id="dsUrl" v-model="form.urlTemplate" placeholder="http://127.0.0.1:3780/api/mock-biz/projects/{projectId}" />
      </div>
      <div class="field">
        <label for="dsDesc">说明</label>
        <input id="dsDesc" v-model="form.description" />
      </div>
      <div class="field">
        <label for="dsTimeout">超时 (ms)</label>
        <input id="dsTimeout" v-model.number="form.timeoutMs" type="number" min="1000" step="1000" />
      </div>
      <div v-if="testOut" class="test-out">
        <pre>{{ testOut }}</pre>
      </div>
      <div class="toast" :class="{ err: toastErr }">{{ toast }}</div>
      <template #footer>
        <button type="button" class="btn primary" @click="onSave">保存</button>
        <button type="button" class="btn ghost" @click="onTest">试调用</button>
        <button v-if="selectedId" type="button" class="btn danger" @click="onDelete()">删除</button>
      </template>
    </SideDrawer>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import {
  createDataSource,
  deleteDataSource,
  fetchDataSources,
  testDataSource,
  updateDataSource,
} from '@/api/hub';
import { showPageToast } from '@/utils/page-toast';
import SideDrawer from '@/components/SideDrawer.vue';

const items = ref([]);
const selectedId = ref('');
const drawerOpen = ref(false);
const toast = ref('');
const toastErr = ref(false);
const testOut = ref('');

const form = reactive({
  id: '',
  name: '',
  description: '',
  kind: 'project_detail',
  method: 'GET',
  urlTemplate: '',
  timeoutMs: 8000,
});

function showToast(text, err = false) {
  toast.value = text;
  toastErr.value = err;
}

async function reload() {
  const data = await fetchDataSources();
  items.value = data.dataSources || [];
}

function fillForm(d) {
  selectedId.value = d.id;
  form.id = d.id;
  form.name = d.name || '';
  form.description = d.description || '';
  form.kind = d.kind || 'generic';
  form.method = d.method || 'GET';
  form.urlTemplate = d.urlTemplate || '';
  form.timeoutMs = d.timeoutMs || 8000;
  testOut.value = '';
}

function openEdit(d) {
  fillForm(d);
  showToast('');
  drawerOpen.value = true;
}

function onNew() {
  selectedId.value = '';
  form.id = '';
  form.name = '新数据源';
  form.description = '';
  form.kind = 'generic';
  form.method = 'GET';
  form.urlTemplate = 'http://127.0.0.1:3780/api/mock-biz/projects/{projectId}';
  form.timeoutMs = 8000;
  testOut.value = '';
  showToast('填写后保存，再到应用管理绑定');
  drawerOpen.value = true;
}

async function onSave() {
  try {
    if (!form.name.trim() || !form.urlTemplate.trim()) {
      return showToast('请填写名称与 URL', true);
    }
    let msg = '数据源已保存';
    if (selectedId.value) {
      const { dataSource } = await updateDataSource(selectedId.value, { ...form });
      selectedId.value = dataSource.id;
    } else {
      const { dataSource } = await createDataSource({
        id: form.id.trim() || undefined,
        name: form.name,
        description: form.description,
        kind: form.kind,
        method: form.method,
        urlTemplate: form.urlTemplate,
        timeoutMs: form.timeoutMs,
      });
      selectedId.value = dataSource.id;
      form.id = dataSource.id;
      msg = `数据源已创建`;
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
  if (!confirm(`删除数据源「${id}」？`)) return;
  try {
    await deleteDataSource(id);
    drawerOpen.value = false;
    selectedId.value = '';
    await reload();
    showPageToast('数据源已删除');
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

async function onTest() {
  try {
    const payload = selectedId.value
      ? { id: selectedId.value, context: { projectId: '88' } }
      : {
          urlTemplate: form.urlTemplate,
          method: form.method,
          kind: form.kind,
          name: form.name,
          timeoutMs: form.timeoutMs,
          context: { projectId: '88' },
        };
    const { result } = await testDataSource(payload);
    testOut.value = JSON.stringify(result, null, 2);
    showToast(result?.ok ? '试调用成功' : '试调用返回失败', !result?.ok);
  } catch (err) {
    showToast(err.message || String(err), true);
  }
}

onMounted(reload);
</script>

<style scoped>
.url {
  max-width: 280px;
  word-break: break-all;
}
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s-3);
}
.test-out {
  margin-top: var(--s-3);
  background: var(--grey-50);
  border-radius: var(--radius);
  padding: var(--s-3);
  max-height: 280px;
  overflow: auto;
}
.test-out pre {
  margin: 0;
  white-space: pre-wrap;
  font-size: var(--fs-xs);
}
select {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--line, #e2e8f0);
  border-radius: var(--radius);
  font: inherit;
  background: #fff;
}
@media (max-width: 640px) {
  .field-row { grid-template-columns: 1fr; }
}
</style>
