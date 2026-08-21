/**
 * 文档生成 MCP 服务：启动 HTTP（PPT / 后续 Excel、Word）。
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from './log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
export const DOC_GEN_PORT = Number(process.env.BOT_HUB_DOC_GEN_PORT || 3782);
export const DOC_GEN_HTTP = (
  process.env.BOT_HUB_DOC_GEN_HTTP || `http://127.0.0.1:${DOC_GEN_PORT}`
).replace(/\/$/, '');

let child = null;

export async function pingDocGenService() {
  try {
    const res = await fetch(`${DOC_GEN_HTTP}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return !!(data && data.ok);
  } catch {
    return false;
  }
}

export async function startDocGenService() {
  if (await pingDocGenService()) {
    log.info('doc_gen_already_up', { url: DOC_GEN_HTTP });
    return true;
  }
  const entry = path.join(ROOT, 'packages/doc-gen-service/src/index.js');
  child = spawn(process.execPath, [entry], {
    cwd: path.join(ROOT, 'packages/doc-gen-service'),
    env: {
      ...process.env,
      BOT_HUB_DOC_GEN_PORT: String(DOC_GEN_PORT),
      BOT_HUB_DOC_GEN_HTTP: DOC_GEN_HTTP,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const onLog = (buf) => {
    const msg = String(buf).trim();
    if (msg) log.info('doc_gen', { msg: msg.slice(0, 240) });
  };
  child.stdout?.on('data', onLog);
  child.stderr?.on('data', onLog);
  child.on('exit', (code) => {
    log.warn('doc_gen_exit', { code });
  });

  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    if (await pingDocGenService()) {
      log.info('doc_gen_ready', { url: DOC_GEN_HTTP });
      return true;
    }
  }
  log.warn('doc_gen_timeout', { url: DOC_GEN_HTTP });
  return false;
}

export function stopDocGenService() {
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
