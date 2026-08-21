import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

export default defineConfig({
  plugins: [vue()],
  base: '/admin/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    // 与 PORTS.md / BOT_HUB_ADMIN_PORT 一致；占用时直接失败，禁止静默换端口
    port: Number(process.env.BOT_HUB_ADMIN_PORT || 5173),
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        // 管理台 API 必须指向 Bot Hub（默认 3780），不要指到 doc-gen（3782）
        target: process.env.HUB_PROXY || process.env.BOT_HUB_HTTP || 'http://127.0.0.1:3780',
        changeOrigin: true,
      },
      '/demo': {
        target: process.env.HUB_PROXY || process.env.BOT_HUB_HTTP || 'http://127.0.0.1:3780',
        changeOrigin: true,
      },
      '/embed': {
        target: process.env.HUB_PROXY || process.env.BOT_HUB_HTTP || 'http://127.0.0.1:3780',
        changeOrigin: true,
      },
      '/embed.js': {
        target: process.env.HUB_PROXY || process.env.BOT_HUB_HTTP || 'http://127.0.0.1:3780',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
