<template>
  <div class="login-page">
    <form class="login-card" @submit.prevent="onSubmit">
      <div class="brand-row">
        <span class="mark" aria-hidden="true" />
        <div>
          <h1>Bot Hub Console</h1>
          <p class="sub">内部运营控制台</p>
        </div>
      </div>
      <label for="loginUser">用户名</label>
      <input id="loginUser" v-model="username" autocomplete="username" required />
      <label for="loginPass">密码</label>
      <input id="loginPass" v-model="password" type="password" autocomplete="current-password" required />
      <button class="btn primary submit" type="submit" :disabled="loading">
        {{ loading ? '登录中…' : '登录' }}
      </button>
      <div class="err" role="alert">{{ error }}</div>
    </form>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { login } from '@/api/auth';

const router = useRouter();
const route = useRoute();
const username = ref('admin');
const password = ref('admin');
const loading = ref(false);
const error = ref('');

async function onSubmit() {
  error.value = '';
  loading.value = true;
  try {
    await login(username.value, password.value);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.replace(redirect);
  } catch (err) {
    error.value = err.message || '登录失败';
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  background:
    radial-gradient(800px 400px at 10% 0%, var(--primary-900) 0%, transparent 55%),
    var(--shell);
}
.login-card {
  width: min(380px, calc(100vw - 32px));
  background: #fff;
  border-radius: var(--radius);
  padding: var(--s-6) var(--s-5);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
}
.brand-row {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  margin-bottom: var(--s-5);
}
.mark {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background: linear-gradient(145deg, var(--primary-600), #67e8f9);
}
h1 {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
}
.sub {
  margin: var(--s-1) 0 0;
  color: var(--muted);
  font-size: var(--fs-xs);
}
label {
  display: block;
  font-size: var(--fs-xs);
  font-weight: var(--fw-bold);
  color: var(--ink-2);
  margin: var(--s-3) 0 var(--s-2);
}
input {
  width: 100%;
  border: 1px solid var(--grey-300);
  border-radius: var(--radius);
  padding: 10px 12px;
  font-size: var(--fs-sm);
}
input:focus {
  outline: 2px solid var(--primary-100);
  border-color: var(--primary-600);
}
.submit {
  width: 100%;
  margin-top: var(--s-4);
  padding: 11px 14px;
}
.submit:disabled { opacity: 0.7; cursor: wait; }
.err {
  min-height: 1.2em;
  margin-top: var(--s-3);
  color: var(--bad);
  font-size: var(--fs-sm);
}
</style>
