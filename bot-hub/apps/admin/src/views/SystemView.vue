<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h"><h3>运行状态</h3></div>
      <div class="panel-b">
        <dl class="kv">
          <dt>服务</dt><dd>{{ health.service || 'bot-hub' }}</dd>
          <dt>健康</dt><dd>{{ health.ok ? 'OK' : 'DOWN' }}</dd>
          <dt>端口</dt><dd>{{ health.port || '—' }}</dd>
          <dt>Mock 模式</dt><dd>{{ health.mockAllowed ? '允许' : '禁用' }}</dd>
          <dt>数据源</dt><dd>{{ health.dataMode || 'mock' }}</dd>
          <dt>项目服务</dt><dd>{{ health.projectService ? health.projectHttp || 'OK' : '未连接' }}</dd>
          <dt>知识检索</dt><dd>{{ ragLabel }}</dd>
          <dt>Endpoint</dt><dd>{{ origin }}</dd>
        </dl>
      </div>
    </div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>预览宿主</h3>
        <span class="hint">项目管理系统即 Skill → MCP 演示宿主</span>
      </div>
      <div class="panel-b">
        <div class="links">
          <a class="btn secondary" href="http://127.0.0.1:3781/" target="_blank" rel="noopener">项目管理系统</a>
          <a class="btn secondary" href="/demo/release.html" target="_blank" rel="noopener">发布助手 · 知识库</a>
          <a class="btn secondary" href="/demo/project.html" target="_blank" rel="noopener">项目助手</a>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { fetchHealth } from '@/api/hub';

const health = ref({});
const origin = location.origin;
const ragLabel = computed(() => {
  const rag = health.value.rag;
  if (!rag) return '—';
  if (rag.embeddings) return `混合（BM25 + ${rag.embedModel}）`;
  return 'BM25（未配置嵌入模型）';
});

onMounted(async () => {
  try {
    health.value = await fetchHealth();
  } catch {
    health.value = { ok: false };
  }
});
</script>

<style scoped>
.kv {
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: var(--s-2) var(--s-4);
  font-size: var(--fs-sm);
  margin: 0;
}
.kv dt { color: var(--muted); font-weight: var(--fw-normal); }
.kv dd {
  margin: 0;
  font-family: var(--mono);
  font-size: var(--fs-xs);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
}
.links a { text-decoration: none; }
</style>
