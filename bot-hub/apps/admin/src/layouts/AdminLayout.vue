<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="logo">
        <span class="mark" aria-hidden="true" />
        <div>
          Bot Hub
          <small>Console</small>
        </div>
      </div>
      <nav aria-label="主导航">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          v-slot="{ href, navigate, isActive, isExactActive }"
          :to="item.to"
          custom
        >
          <a
            :href="href"
            class="nav-btn"
            :class="{ active: item.to === '/' ? isExactActive : isActive }"
            @click="navigate"
          >
            {{ item.label }}
          </a>
        </RouterLink>
      </nav>
      <div class="foot">
        <div class="who">管理员已登录</div>
        <button type="button" class="btn ghost logout" @click="onLogout">退出登录</button>
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <h1>{{ title }}</h1>
        <div class="meta">
          <span class="pill" :class="healthOk ? 'ok' : 'bad'">{{ healthText }}</span>
          <span class="clock">{{ clock }}</span>
        </div>
      </header>
      <div class="content">
        <RouterView />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { logout } from '@/api/auth';
import { fetchHealth } from '@/api/hub';

const route = useRoute();
const router = useRouter();

const nav = [
  { to: '/', label: '概览' },
  { to: '/apps', label: '应用管理' },
  { to: '/knowledge', label: '知识库' },
  { to: '/datasources', label: '数据源' },
  { to: '/mcp', label: 'MCP' },
  { to: '/skills', label: 'Skills' },
  { to: '/plugins', label: '插件中心' },
  { to: '/audit', label: '调用审计' },
  { to: '/system', label: '系统' },
];

const titles = {
  overview: '概览',
  apps: '应用管理',
  knowledge: '知识库',
  datasources: '数据源',
  mcp: 'MCP',
  skills: 'Skills',
  plugins: '插件中心',
  audit: '调用审计',
  system: '系统',
};

const title = computed(() => titles[route.name] || 'Bot Hub');
const healthOk = ref(false);
const healthText = ref('检测中…');
const clock = ref('');
let timer;

async function refreshHealth() {
  try {
    const h = await fetchHealth();
    healthOk.value = !!h.ok;
    healthText.value = h.ok ? 'Hub 正常' : 'Hub 异常';
  } catch {
    healthOk.value = false;
    healthText.value = 'Hub 异常';
  }
}

function onLogout() {
  logout();
  router.push({ name: 'login' });
}

onMounted(() => {
  refreshHealth();
  clock.value = new Date().toLocaleString('zh-CN', { hour12: false });
  timer = setInterval(() => {
    clock.value = new Date().toLocaleString('zh-CN', { hour12: false });
  }, 30_000);
});

onUnmounted(() => clearInterval(timer));
</script>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-w) 1fr;
  min-height: 100dvh;
}
.sidebar {
  background: var(--shell);
  color: var(--grey-400);
  display: flex;
  flex-direction: column;
  padding: var(--s-5) var(--s-3);
  position: sticky;
  top: 0;
  height: 100dvh;
}
.logo {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  padding: var(--s-1) var(--s-3) var(--s-5);
  color: #f8fafc;
  font-weight: var(--fw-bold);
  font-size: var(--fs-sm);
}
.logo .mark {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  background: linear-gradient(145deg, var(--primary-600), #67e8f9);
  flex-shrink: 0;
}
.logo small {
  display: block;
  font-weight: var(--fw-normal);
  font-size: 10px;
  color: var(--grey-500);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin-top: 2px;
}
.nav-btn {
  display: block;
  width: 100%;
  color: var(--grey-400);
  text-decoration: none;
  padding: 10px 12px;
  border-radius: var(--radius);
  font-size: var(--fs-sm);
  font-weight: var(--fw-normal);
  margin-bottom: 2px;
}
.nav-btn:hover {
  background: rgba(255, 255, 255, 0.06);
  color: var(--grey-100);
}
.nav-btn.active {
  background: var(--primary-900);
  color: #ecfeff;
  font-weight: var(--fw-bold);
}
.foot {
  margin-top: auto;
  padding: var(--s-4) var(--s-2) 0;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}
.who {
  font-size: var(--fs-xs);
  color: var(--grey-500);
  margin-bottom: var(--s-2);
  padding: 0 var(--s-2);
}
.logout {
  width: 100%;
  color: var(--grey-400) !important;
  text-align: left;
}
.logout:hover {
  color: #fff !important;
  background: rgba(255, 255, 255, 0.06) !important;
}
.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.topbar {
  height: 64px;
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--s-5);
  position: sticky;
  top: 0;
  z-index: 10;
}
.topbar h1 {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  letter-spacing: -0.02em;
}
.meta {
  display: flex;
  align-items: center;
  gap: var(--s-3);
}
.clock {
  font-size: var(--fs-xs);
  color: var(--muted);
}
.content {
  padding: var(--s-5) var(--s-5) var(--s-6);
  max-width: 1280px;
}
@media (max-width: 960px) {
  .shell { grid-template-columns: 1fr; }
  .sidebar {
    position: static;
    height: auto;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1);
    padding: var(--s-3);
  }
  .logo { width: 100%; padding-bottom: var(--s-2); }
  .foot { width: 100%; margin-top: var(--s-2); }
}
</style>
