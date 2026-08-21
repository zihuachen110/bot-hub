/**
 * Python 项目管理服务：启动 HTTP、转发 CRUD。
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from './log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
export const PROJECT_PORT = Number(process.env.BOT_HUB_PROJECT_PORT || 3781);
export const PROJECT_HTTP = (
  process.env.BOT_HUB_PROJECT_HTTP || `http://127.0.0.1:${PROJECT_PORT}`
).replace(/\/$/, '');

let child = null;

export async function projectFetch(relPath, options = {}) {
  const url = `${PROJECT_HTTP}${relPath.startsWith('/') ? relPath : `/${relPath}`}`;
  const timeoutMs = Number(options.timeoutMs || 8000);
  const init = {
    method: options.method || 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body != null ? { 'Content-Type': 'application/json' } : {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  };
  if (options.body != null) {
    init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 200) };
  }
  return { ok: res.ok, status: res.status, data };
}

export async function pingProjectService() {
  try {
    // 健康检查必须快速失败，避免拖死 Hub 事件循环上的其它请求感知
    const r = await projectFetch('/health', { timeoutMs: 1500 });
    return !!(r.ok && r.data?.ok);
  } catch {
    return false;
  }
}

export async function startProjectService() {
  if (await pingProjectService()) {
    log.info('project_py_already_up', { url: PROJECT_HTTP });
    return true;
  }
  const hubPort = Number(process.env.PORT || 3780);
  const hubHttp = (
    process.env.BOT_HUB_HTTP || `http://127.0.0.1:${hubPort}`
  ).replace(/\/$/, '');
  const launch = path.join(ROOT, 'packages/project-service/launch.js');
  const script = path.join(ROOT, 'packages/project-service/http_server.py');
  child = spawn(process.execPath, [launch, script], {
    cwd: path.join(ROOT, 'packages/project-service'),
    env: {
      ...process.env,
      BOT_HUB_PROJECT_PORT: String(PROJECT_PORT),
      BOT_HUB_HTTP: hubHttp,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const onLog = (buf) => {
    const msg = String(buf).trim();
    if (msg) log.info('project_py', { msg: msg.slice(0, 240) });
  };
  child.stdout?.on('data', onLog);
  child.stderr?.on('data', onLog);
  child.on('exit', (code) => {
    log.warn('project_py_exit', { code });
  });

  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    if (await pingProjectService()) {
      log.info('project_py_ready', { url: PROJECT_HTTP, hubHttp });
      return true;
    }
  }
  log.warn('project_py_timeout', { url: PROJECT_HTTP });
  return false;
}

export function stopProjectService() {
  if (!child) return;
  const pid = child.pid;
  try {
    if (process.platform === 'win32' && pid) {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    /* ignore */
  }
  child = null;
}
