/**
 * 结构化日志
 */
export function createLogger(scope = 'bot-hub') {
  function line(level, msg, fields = {}) {
    const entry = {
      ts: new Date().toISOString(),
      level,
      scope,
      msg,
      ...fields,
    };
    const text = JSON.stringify(entry);
    if (level === 'error') console.error(text);
    else if (level === 'warn') console.warn(text);
    else console.log(text);
  }

  return {
    info: (msg, fields) => line('info', msg, fields),
    warn: (msg, fields) => line('warn', msg, fields),
    error: (msg, fields) => line('error', msg, fields),
  };
}

export const log = createLogger();
