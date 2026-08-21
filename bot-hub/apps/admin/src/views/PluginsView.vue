<template>
  <div>
    <div class="panel bordered">
      <div class="panel-h">
        <h3>能力模块</h3>
        <span class="hint">进程内注册，当前版本为静态清单</span>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>名称</th>
              <th>ID</th>
              <th>版本</th>
              <th>能力</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in plugins" :key="p.id" class="clickable" @click="openView(p)">
              <td><strong>{{ p.name }}</strong></td>
              <td class="mono">{{ p.id }}</td>
              <td>v{{ p.version || '-' }}</td>
              <td>
                <div class="cell-tags">
                  <span v-for="c in p.capabilities || []" :key="c" class="pill">{{ c }}</span>
                  <span v-if="!(p.capabilities || []).length" class="muted">—</span>
                </div>
              </td>
              <td class="row-actions" @click.stop>
                <button type="button" class="btn ghost" @click="openView(p)">查看</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!plugins.length" class="empty-box">
          <p>暂无插件。当前版本插件在服务端静态注册。</p>
        </div>
      </div>
    </div>

    <SideDrawer
      :open="drawerOpen"
      :title="current?.name || '插件详情'"
      hint="只读清单，当前版本不支持在后台改插件代码"
      @close="drawerOpen = false"
    >
      <div v-if="current" class="detail">
        <div class="field">
          <label>能力 ID</label>
          <div class="mono-line">{{ current.id }}</div>
        </div>
        <div class="field">
          <label>版本</label>
          <div>v{{ current.version || '-' }}</div>
        </div>
        <div class="field">
          <label>能力</label>
          <div class="cell-tags">
            <span v-for="c in current.capabilities || []" :key="c" class="pill">{{ c }}</span>
            <span v-if="!(current.capabilities || []).length" class="muted">无</span>
          </div>
        </div>
      </div>
    </SideDrawer>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { fetchPlugins } from '@/api/hub';
import SideDrawer from '@/components/SideDrawer.vue';

const plugins = ref([]);
const drawerOpen = ref(false);
const current = ref(null);

function openView(p) {
  current.value = p;
  drawerOpen.value = true;
}

onMounted(async () => {
  const data = await fetchPlugins();
  plugins.value = data.plugins || [];
});
</script>

<style scoped>
.muted { color: var(--muted); }
.detail .field { margin-bottom: var(--s-4); }
.mono-line {
  font-family: var(--mono);
  font-size: var(--fs-xs);
  color: var(--grey-600);
}
</style>
