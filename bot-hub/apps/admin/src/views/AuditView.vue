<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>调用审计</h3>
        <div class="tools">
          <select v-model="filter" class="btn secondary">
            <option value="all">全部应用</option>
            <option v-for="a in apps" :key="a.id" :value="a.id">{{ a.name }} ({{ a.id }})</option>
          </select>
          <button type="button" class="btn ghost" @click="reload">刷新</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>时间</th>
              <th>应用</th>
              <th>问题</th>
              <th>返回内容</th>
              <th>Token</th>
              <th>耗时</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="r in rows" :key="r.id">
              <tr class="clickable" :class="{ open: openId === r.id }" @click="toggle(r.id)">
                <td>{{ formatTime(r.created_at) }}</td>
                <td class="mono">{{ r.app_id || '—' }}</td>
                <td>
                  <div class="preview">{{ r.message_preview || '—' }}</div>
                </td>
                <td>
                  <div class="preview reply">{{ r.ok ? (r.reply_preview || '—') : (r.error || '—') }}</div>
                </td>
                <td class="tokens">{{ formatTokens(r) }}</td>
                <td>{{ r.latency_ms != null ? `${r.latency_ms} ms` : '—' }}</td>
                <td>
                  <span class="badge" :class="r.ok ? 'ok' : 'fail'">{{ r.ok ? '成功' : '失败' }}</span>
                </td>
              </tr>
              <tr v-if="openId === r.id" class="detail-row">
                <td colspan="7">
                  <div class="detail">
                    <section>
                      <h4>问题</h4>
                      <pre>{{ r.message_preview || '—' }}</pre>
                    </section>
                    <section>
                      <h4>返回内容</h4>
                      <pre>{{ r.ok ? (r.reply_preview || '—') : (r.error || '—') }}</pre>
                    </section>
                    <dl>
                      <div>
                        <dt>Token</dt>
                        <dd>{{ formatTokens(r) }}</dd>
                      </div>
                      <div>
                        <dt>模型</dt>
                        <dd>{{ r.model || '—' }}</dd>
                      </div>
                      <div>
                        <dt>插件</dt>
                        <dd>{{ r.plugin_id || '—' }}</dd>
                      </div>
                      <div>
                        <dt>用户</dt>
                        <dd>{{ r.user_id || '—' }}</dd>
                      </div>
                    </dl>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
        <div v-if="!rows.length" class="empty-box">
          <p>暂无审计记录。在演示宿主页发起对话后，这里会出现调用明细。</p>
          <div class="empty-actions">
            <a class="btn primary" href="/demo/release.html" target="_blank" rel="noopener">打开演示页</a>
            <button type="button" class="btn secondary" @click="reload">刷新</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { fetchApps, fetchAudit } from '@/api/hub';
import { formatTime, formatTokens } from '@/utils/format';

const apps = ref([]);
const audits = ref([]);
const filter = ref('all');
const openId = ref(null);

const rows = computed(() =>
  filter.value === 'all' ? audits.value : audits.value.filter((a) => a.app_id === filter.value)
);

function toggle(id) {
  openId.value = openId.value === id ? null : id;
}

async function reload() {
  const [a, t] = await Promise.all([fetchApps(), fetchAudit(100)]);
  apps.value = a.apps || [];
  audits.value = (t.logs || []).map((r) => ({ ...r, ok: !!r.ok }));
}

onMounted(reload);
</script>

<style scoped>
.tools {
  display: flex;
  gap: 8px;
  align-items: center;
}
select.btn {
  padding: 7px 10px;
}
.clickable {
  cursor: pointer;
}
.clickable:hover td,
.clickable.open td {
  background: var(--grey-50);
}
.preview {
  max-width: 220px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
  line-height: 1.45;
}
.preview.reply {
  max-width: 320px;
  color: var(--ink);
}
.tokens {
  font-family: var(--mono);
  font-weight: 600;
  white-space: nowrap;
  color: var(--ink);
}
.detail-row td {
  padding: 0 16px 16px;
  background: var(--grey-50);
  border-bottom: 1px solid var(--line);
}
.detail {
  display: grid;
  gap: var(--s-4);
  padding: var(--s-4);
  background: var(--surface);
  border: 1px solid var(--line);
}
.detail h4 {
  margin: 0 0 var(--s-2);
  font-size: var(--fs-xs);
  font-weight: var(--fw-bold);
  color: var(--muted);
}
.detail pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: var(--fs-sm);
  line-height: 1.6;
  color: var(--ink);
}
.detail dl {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s-3);
  margin: 0;
}
.detail dt {
  font-size: var(--fs-xs);
  color: var(--muted);
  font-weight: var(--fw-bold);
}
.detail dd {
  margin: 4px 0 0;
  font-family: var(--mono);
  font-size: var(--fs-xs);
  color: var(--ink);
}
@media (max-width: 900px) {
  .detail dl {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
