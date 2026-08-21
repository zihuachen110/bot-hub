/**
 * 将审计日志聚合成图表数据
 */

export function groupByApp(audits) {
  const map = new Map();
  for (const a of audits) {
    const key = a.app_id || 'unknown';
    const row = map.get(key) || { appId: key, total: 0, ok: 0, fail: 0, latencySum: 0, latencyN: 0 };
    row.total += 1;
    if (a.ok) row.ok += 1;
    else row.fail += 1;
    if (a.latency_ms != null) {
      row.latencySum += Number(a.latency_ms) || 0;
      row.latencyN += 1;
    }
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/** 最近 N 个时间桶（按小时）的调用量 */
export function callsByHour(audits, buckets = 12) {
  const now = Date.now();
  const hourMs = 60 * 60 * 1000;
  const labels = [];
  const okSeries = [];
  const failSeries = [];

  for (let i = buckets - 1; i >= 0; i--) {
    const start = now - (i + 1) * hourMs;
    const end = now - i * hourMs;
    const d = new Date(end);
    labels.push(
      `${String(d.getHours()).padStart(2, '0')}:00`
    );
    let ok = 0;
    let fail = 0;
    for (const a of audits) {
      const t = new Date(a.created_at).getTime();
      if (Number.isNaN(t) || t < start || t >= end) continue;
      if (a.ok) ok += 1;
      else fail += 1;
    }
    okSeries.push(ok);
    failSeries.push(fail);
  }
  return { labels, okSeries, failSeries };
}

export function avgLatencyByApp(rows) {
  return rows.map((r) => ({
    appId: r.appId,
    avg: r.latencyN ? Math.round(r.latencySum / r.latencyN) : 0,
  }));
}
