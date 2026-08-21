/**
 * 找到本机 Python 并以前台 stdio 启动指定脚本（供 MCP / HTTP 共用）。
 */
import { spawn, spawnSync } from 'node:child_process';

export function findPython() {
  const candidates =
    process.platform === 'win32'
      ? [
          { cmd: 'python', args: [] },
          { cmd: 'py', args: ['-3'] },
          { cmd: 'python3', args: [] },
        ]
      : [
          { cmd: 'python3', args: [] },
          { cmd: 'python', args: [] },
        ];
  for (const c of candidates) {
    const r = spawnSync(
      c.cmd,
      [...c.args, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'],
      { stdio: 'ignore', windowsHide: true }
    );
    if (r.status === 0) return c;
  }
  throw new Error('需要 Python 3.8+，请安装并加入 PATH');
}

const script = process.argv[2];
if (!script) {
  console.error('usage: node launch.js <script.py> [args...]');
  process.exit(2);
}

const py = findPython();
const child = spawn(py.cmd, [...py.args, script, ...process.argv.slice(3)], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
  },
  windowsHide: true,
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
