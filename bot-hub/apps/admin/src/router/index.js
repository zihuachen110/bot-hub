import { createRouter, createWebHistory } from 'vue-router';
import { getToken } from '@/api/auth';

const router = createRouter({
  history: createWebHistory('/admin/'),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      component: () => import('@/layouts/AdminLayout.vue'),
      children: [
        { path: '', name: 'overview', component: () => import('@/views/OverviewView.vue') },
        { path: 'apps', name: 'apps', component: () => import('@/views/AppsView.vue') },
        { path: 'knowledge', name: 'knowledge', component: () => import('@/views/KnowledgeView.vue') },
        { path: 'datasources', name: 'datasources', component: () => import('@/views/DataSourcesView.vue') },
        { path: 'skills', name: 'skills', component: () => import('@/views/SkillsView.vue') },
        { path: 'mcp', name: 'mcp', component: () => import('@/views/McpView.vue') },
        { path: 'plugins', name: 'plugins', component: () => import('@/views/PluginsView.vue') },
        { path: 'audit', name: 'audit', component: () => import('@/views/AuditView.vue') },
        { path: 'system', name: 'system', component: () => import('@/views/SystemView.vue') },
      ],
    },
  ],
});

router.beforeEach((to) => {
  if (to.meta.public) return true;
  if (!getToken()) return { name: 'login', query: { redirect: to.fullPath } };
  return true;
});

export default router;
