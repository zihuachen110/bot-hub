/**
 * 一键启动 Bot Hub 全部进程（Gateway + Admin API + Runtime + 项目服务 + 文档 MCP）
 */
import '../packages/server/src/preload-env.js';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePorts, GATEWAY_PORT, ADMIN_API_PORT, RUNTIME_API_PORT, PROJECT_PORT, DOC_GEN_PORT } from '../packages/server/src/ports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const serverSrc = path.join(ROOT, 'packages/server/src');

validatePorts();

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];

function start(name, cmd, args, opts = {}) {
  const child = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, FORCE_COLOR: '1' },
    stdio: 'inherit',
    windowsHide: true,
    ...opts,
  });
  child.on('exit', (code, signal) => {
    if (signal) console.log(`[${name}] 退出 signal=${signal}`);
    else if (code !== 0) console.log(`[${name}] 退出 code=${code}`);
  });
  children.push(child);
  return child;
}

function killAll() {
  for (const child of children) {
    if (!child.pid) continue;
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      /* ignore */
    }
  }
}

console.log('启动 Bot Hub（多进程）…');
console.log(`  Gateway  ${GATEWAY_PORT}`);
console.log(`  Admin    ${ADMIN_API_PORT}`);
console.log(`  Runtime  ${RUNTIME_API_PORT}`);
console.log(`  Project  ${PROJECT_PORT}`);
console.log(`  Doc-gen  ${DOC_GEN_PORT}\n`);

function waitFor(url, attempts = 30) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const tick = async () => {
      n += 1;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (res.ok) return resolve(true);
      } catch {
        /* retry */
      }
      if (n >= attempts) return reject(new Error(`等待超时: ${url}`));
      setTimeout(tick, 200);
    };
    tick();
  });
}

// Admin 先起并完成 DB 初始化，再起 Runtime（避免 SQLite 双写锁）
start('admin-api', process.execPath, [path.join(serverSrc, 'admin-api.js')]);

try {
  await waitFor(`http://127.0.0.1:${ADMIN_API_PORT}/health`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

start('runtime-api', process.execPath, [path.join(serverSrc, 'runtime-api.js')]);

try {
  await waitFor(`http://127.0.0.1:${RUNTIME_API_PORT}/health`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

start('project-service', process.execPath, [
  path.join(ROOT, 'packages/project-service/launch.js'),
  path.join(ROOT, 'packages/project-service/http_server.py'),
]);
start('doc-gen', process.execPath, [path.join(ROOT, 'packages/doc-gen-service/src/index.js')]);

await new Promise((r) => setTimeout(r, 1200));

start('gateway', process.execPath, [path.join(serverSrc, 'gateway.js')]);

process.on('SIGINT', () => {
  console.log('\n停止全部进程…');
  killAll();
  setTimeout(() => process.exit(0), 500);
});
process.on('SIGTERM', () => {
  killAll();
  setTimeout(() => process.exit(0), 500);
});
