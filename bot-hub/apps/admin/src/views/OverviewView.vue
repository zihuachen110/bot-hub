<template>
  <div>
    <section class="hero-stats" aria-label="关键指标">
      <div class="hero">
        <div class="hero-label">成功率</div>
        <div class="hero-value">{{ successRate }}</div>
        <div class="hero-sub">近 {{ audits.length }} 次调用 · 失败 {{ failCount }}</div>
      </div>
      <div class="kpi-row">
        <div class="kpi"><b>{{ apps.length }}</b><span>应用</span></div>
        <div class="kpi"><b>{{ audits.length }}</b><span>调用</span></div>
        <div class="kpi"><b>{{ totalTokens }}</b><span>Token</span></div>
        <div class="kpi"><b>{{ avgLatency }}</b><span>均耗时</span></div>
      </div>
    </section>

    <section class="charts-primary">
      <div class="panel featured">
        <div class="panel-h">
          <h3>调用趋势</h3>
          <span class="hint">近 12 小时</span>
        </div>
        <div class="panel-b">
          <BaseChart v-if="hasData" type="bar" :data="trendData" :options="stackedOpts" />
          <div v-else class="empty-box">
            <p>还没有调用数据。先在演示宿主页对话，再回来看趋势。</p>
            <div class="empty-actions">
              <a class="btn primary" href="/demo/release.html" target="_blank" rel="noopener">打开发布助手演示</a>
              <button type="button" class="btn secondary" @click="reload">刷新</button>
            </div>
          </div>
        </div>
      </div>
      <div class="panel featured">
        <div class="panel-h">
          <h3>结果分布</h3>
          <span class="hint">成功 / 失败</span>
        </div>
        <div class="panel-b">
          <BaseChart v-if="hasData" type="doughnut" :data="resultData" :options="doughnutOpts" />
          <div v-else class="empty-box">
            <p>暂无结果可展示。</p>
            <div class="empty-actions">
              <button type="button" class="btn secondary" @click="reload">刷新</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section v-if="hasData" class="charts-secondary">
      <div class="panel soft">
        <div class="panel-h">
          <h3>应用调用量</h3>
        </div>
        <div class="panel-b">
          <BaseChart type="bar" :data="appVolumeData" />
        </div>
      </div>
      <div class="panel soft">
        <div class="panel-h">
          <h3>平均耗时</h3>
          <span class="hint">ms</span>
        </div>
        <div class="panel-b">
          <BaseChart type="bar" :data="latencyData" :options="latencyOpts" />
        </div>
      </div>
    </section>

    <div class="panel bordered">
      <div class="panel-h">
        <h3>最近调用</h3>
        <button type="button" class="btn ghost" @click="reload">刷新</button>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>时间</th>
              <th>应用</th>
              <th>插件</th>
              <th>用户</th>
              <th>Token</th>
              <th>状态</th>
              <th>耗时</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in recent" :key="i">
              <td>{{ formatTime(row.created_at) }}</td>
              <td class="mono">{{ row.app_id || '—' }}</td>
              <td class="mono">{{ row.plugin_id || '—' }}</td>
              <td>{{ row.user_id || '—' }}</td>
              <td class="mono">{{ formatTokens(row) }}</td>
              <td>
                <span class="badge" :class="row.ok ? 'ok' : 'fail'">{{ row.ok ? '成功' : '失败' }}</span>
              </td>
              <td>{{ row.latency_ms != null ? `${row.latency_ms} ms` : '—' }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="!recent.length" class="empty-box">
          <p>暂无调用记录。</p>
          <div class="empty-actions">
            <a class="btn primary" href="/demo/release.html" target="_blank" rel="noopener">去发布页对话</a>
            <button type="button" class="btn secondary" @click="reload">刷新</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseChart from '@/components/charts/BaseChart.vue';
import { fetchApps, fetchAudit } from '@/api/hub';
import { avgLatencyByApp, callsByHour, groupByApp } from '@/utils/chart-data';
import { formatTime, formatTokens } from '@/utils/format';

const COLORS = {
  ok: '#0e7490',
  okSoft: '#0e7490',
  fail: '#b91c1c',
  failSoft: '#dc2626',
  bar: '#164e63',
  accent: '#0891b2',
};

const apps = ref([]);
const audits = ref([]);

const hasData = computed(() => audits.value.length > 0);
const failCount = computed(() => audits.value.filter((a) => !a.ok).length);
const successRate = computed(() => {
  if (!audits.value.length) return '—';
  const ok = audits.value.length - failCount.value;
  return `${Math.round((ok / audits.value.length) * 100)}%`;
});
const avgLatency = computed(() => {
  const vals = audits.value.map((a) => a.latency_ms).filter((n) => n != null);
  if (!vals.length) return '—';
  const avg = Math.round(vals.reduce((s, n) => s + Number(n), 0) / vals.length);
  return `${avg}ms`;
});
const totalTokens = computed(() => {
  const sum = audits.value.reduce((s, a) => s + Number(a.tokens || 0), 0);
  return sum ? String(sum) : '—';
});
const recent = computed(() => audits.value.slice(0, 8));
const byApp = computed(() => groupByApp(audits.value));

const trendData = computed(() => {
  const { labels, okSeries, failSeries } = callsByHour(audits.value, 12);
  return {
    labels,
    datasets: [
      {
        label: '成功',
        data: okSeries,
        backgroundColor: COLORS.okSoft,
        borderRadius: 3,
        stack: 'calls',
      },
      {
        label: '失败',
        data: failSeries,
        backgroundColor: COLORS.failSoft,
        borderRadius: 3,
        stack: 'calls',
      },
    ],
  };
});

const resultData = computed(() => ({
  labels: ['成功', '失败'],
  datasets: [
    {
      data: [audits.value.length - failCount.value, failCount.value],
      backgroundColor: [COLORS.ok, COLORS.fail],
      borderWidth: 0,
      hoverOffset: 4,
    },
  ],
}));

const appVolumeData = computed(() => {
  const rows = byApp.value;
  return {
    labels: rows.map((r) => r.appId),
    datasets: [
      {
        label: '调用次数',
        data: rows.map((r) => r.total),
        backgroundColor: COLORS.bar,
        borderRadius: 3,
      },
    ],
  };
});

const latencyData = computed(() => {
  const rows = avgLatencyByApp(byApp.value);
  return {
    labels: rows.map((r) => r.appId),
    datasets: [
      {
        label: '平均耗时 (ms)',
        data: rows.map((r) => r.avg),
        backgroundColor: COLORS.accent,
        borderRadius: 3,
      },
    ],
  };
});

const stackedOpts = {
  plugins: { legend: { position: 'bottom' } },
  scales: {
    x: { stacked: true, grid: { display: false }, ticks: { color: '#64748b', font: { size: 12 } } },
    y: {
      stacked: true,
      beginAtZero: true,
      grid: { color: '#f1f5f9' },
      ticks: { color: '#64748b', font: { size: 12 }, precision: 0 },
    },
  },
};

const doughnutOpts = {
  plugins: { legend: { position: 'bottom' } },
  cutout: '64%',
};

const latencyOpts = {
  plugins: { legend: { display: false } },
  scales: {
    x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 12 } } },
    y: {
      beginAtZero: true,
      grid: { color: '#f1f5f9' },
      ticks: { color: '#64748b', font: { size: 12 } },
    },
  },
};

async function reload() {
  const [a, t] = await Promise.all([fetchApps(), fetchAudit(200)]);
  apps.value = a.apps || [];
  audits.value = (t.logs || []).map((r) => ({ ...r, ok: !!r.ok }));
}

onMounted(reload);
</script>

<style scoped>
.hero-stats {
  display: grid;
  grid-template-columns: 1.1fr 1.4fr;
  gap: var(--s-4);
  margin-bottom: var(--s-5);
}
.hero {
  background: var(--shell);
  color: #f8fafc;
  border-radius: var(--radius);
  padding: var(--s-5);
}
.hero-label {
  font-size: var(--fs-xs);
  color: var(--grey-400);
  font-weight: var(--fw-bold);
  margin-bottom: var(--s-2);
}
.hero-value {
  font-size: var(--fs-xl);
  font-weight: var(--fw-bold);
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.hero-sub {
  margin-top: var(--s-3);
  font-size: var(--fs-xs);
  color: var(--grey-400);
}
.kpi-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--s-3);
}
.kpi {
  background: var(--surface);
  border-radius: var(--radius);
  padding: var(--s-4);
}
.kpi b {
  display: block;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  letter-spacing: -0.02em;
  margin-bottom: var(--s-1);
}
.kpi span {
  font-size: var(--fs-xs);
  color: var(--muted);
}

.charts-primary {
  display: grid;
  grid-template-columns: 1.5fr 1fr;
  gap: var(--s-4);
  margin-bottom: var(--s-5);
}
.charts-secondary {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s-4);
  margin-bottom: var(--s-5);
}
.panel.featured {
  background: var(--surface);
  border: 1px solid var(--line);
}
.panel.soft {
  background: var(--surface);
  border: 0;
  box-shadow: inset 0 0 0 1px var(--grey-100);
}
.panel.bordered {
  border: 1px solid var(--line);
}

@media (max-width: 960px) {
  .hero-stats,
  .charts-primary,
  .charts-secondary {
    grid-template-columns: 1fr;
  }
  .kpi-row { grid-template-columns: repeat(2, 1fr); }
}
</style>
