/**
 * @deprecated 请使用 npm start（scripts/start-all.mjs）或多进程入口：
 *   gateway.js / admin-api.js / runtime-api.js
 */
import './preload-env.js';
console.warn('[bot-hub] index.js 已弃用，转发到 scripts/start-all.mjs …');
await import('../../scripts/start-all.mjs');
