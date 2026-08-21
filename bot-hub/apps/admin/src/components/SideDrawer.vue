<template>
  <Teleport to="body">
    <Transition name="side-drawer">
      <div
        v-if="open"
        class="side-drawer"
      >
        <div class="side-drawer-mask" @click="close" />
        <aside
          ref="panelEl"
          class="side-drawer-card"
          :class="{ wide }"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          tabindex="-1"
        >
          <header class="side-drawer-h">
            <div class="side-drawer-titles">
              <h3 :id="titleId">{{ title }}</h3>
              <p v-if="hint" class="hint">{{ hint }}</p>
            </div>
            <button type="button" class="btn ghost" @click="close">关闭</button>
          </header>
          <div class="side-drawer-b">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="side-drawer-f">
            <slot name="footer" />
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { nextTick, onUnmounted, ref, useId, watch } from 'vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  hint: { type: String, default: '' },
  wide: { type: Boolean, default: false },
});

const emit = defineEmits(['close']);

const panelEl = ref(null);
const titleId = useId();
let prevOverflow = '';

function close() {
  emit('close');
}

function onKeydown(ev) {
  if (ev.key === 'Escape') close();
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeydown);
      await nextTick();
      panelEl.value?.focus();
    } else {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeydown);
    }
  }
);

onUnmounted(() => {
  document.body.style.overflow = prevOverflow || '';
  window.removeEventListener('keydown', onKeydown);
});
</script>

<style scoped>
.side-drawer {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  justify-content: flex-end;
}
.side-drawer-mask {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.36);
}
.side-drawer-card {
  position: relative;
  z-index: 1;
  width: min(480px, 100vw);
  height: 100%;
  background: var(--surface);
  box-shadow: -16px 0 40px rgba(15, 23, 42, 0.14);
  display: flex;
  flex-direction: column;
  outline: none;
}
.side-drawer-card.wide {
  width: min(640px, 100vw);
}
.side-drawer-h {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s-3);
  padding: var(--s-5) var(--s-5) var(--s-4);
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
.side-drawer-titles h3 {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: var(--fw-bold);
  letter-spacing: -0.02em;
}
.side-drawer-titles .hint {
  margin: var(--s-1) 0 0;
  font-size: var(--fs-xs);
  color: var(--muted);
  font-weight: var(--fw-normal);
}
.side-drawer-b {
  flex: 1;
  overflow: auto;
  padding: var(--s-5);
}
.side-drawer-f {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2);
  padding: var(--s-4) var(--s-5);
  border-top: 1px solid var(--line);
  background: var(--surface);
  flex-shrink: 0;
}
.side-drawer-enter-active,
.side-drawer-leave-active {
  transition: opacity 0.2s ease;
}
.side-drawer-enter-active .side-drawer-card,
.side-drawer-leave-active .side-drawer-card {
  transition: transform 0.24s ease;
}
.side-drawer-enter-from,
.side-drawer-leave-to {
  opacity: 0;
}
.side-drawer-enter-from .side-drawer-card,
.side-drawer-leave-to .side-drawer-card {
  transform: translateX(100%);
}
</style>
