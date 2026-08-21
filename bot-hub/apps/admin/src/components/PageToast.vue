<template>
  <Teleport to="body">
    <div class="page-toast-wrap" aria-live="polite">
      <Transition name="page-toast">
        <div
          v-if="pageToast"
          class="page-toast"
          :class="{ err: pageToastErr }"
          role="status"
        >
          <span class="page-toast-icon" aria-hidden="true">{{ pageToastErr ? '!' : '✓' }}</span>
          <span class="page-toast-text">{{ pageToast }}</span>
        </div>
      </Transition>
    </div>
  </Teleport>
</template>

<script setup>
import { pageToast, pageToastErr } from '@/utils/page-toast';
</script>

<style scoped>
.page-toast-wrap {
  position: fixed;
  top: 72px;
  left: 50%;
  z-index: 200;
  transform: translateX(-50%);
  pointer-events: none;
  max-width: calc(100vw - 32px);
}
.page-toast {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 22px;
  background: #047857;
  color: #fff;
  border-radius: 10px;
  font-size: 15px;
  font-weight: var(--fw-bold);
  line-height: 1.4;
  box-shadow: 0 12px 40px rgba(15, 23, 42, 0.28);
  white-space: nowrap;
}
.page-toast.err {
  background: var(--bad-600, #dc2626);
}
.page-toast-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  font-size: 13px;
  flex-shrink: 0;
}
.page-toast-text {
  letter-spacing: 0.01em;
}
.page-toast-enter-active,
.page-toast-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.page-toast-enter-from,
.page-toast-leave-to {
  opacity: 0;
  transform: translateY(-12px) scale(0.96);
}
</style>
