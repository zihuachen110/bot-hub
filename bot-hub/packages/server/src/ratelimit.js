/**
 * 按 appId 简单滑动窗口限流
 */
const windows = new Map();

export function checkRateLimit(appId) {
  const limit = Number(process.env.BOT_HUB_RATE_LIMIT || 60);
  const windowMs = Number(process.env.BOT_HUB_RATE_WINDOW_MS || 60_000);
  if (!limit || limit <= 0) return { ok: true };

  const now = Date.now();
  let bucket = windows.get(appId);
  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    windows.set(appId, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return {
      ok: false,
      retryAfterSec: Math.ceil((windowMs - (now - bucket.start)) / 1000),
      limit,
    };
  }
  return { ok: true, remaining: limit - bucket.count };
}

/** @internal 测试用 */
export function _resetRateLimit() {
  windows.clear();
}
