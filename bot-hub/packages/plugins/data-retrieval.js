/** 数据检索：优先用应用绑定的 HTTP 数据源；否则回落本地 Mock / 环境变量 HTTP */
import {
  citationForProject,
  dataMode,
  fetchProjectById,
  fetchProjects,
} from './datasource.js';
import {
  executeDataSource,
  getDataSourcesByIds,
  pickDataSource,
} from '../server/src/datasources/repo.js';

export const manifest = {
  id: 'data-retrieval',
  name: '数据检索',
  version: '0.4.0',
  capabilities: ['chat', 'tool', 'datasource'],
};

function formatRecord(record) {
  if (!record || typeof record !== 'object') return String(record ?? '');
  if (record.name && (record.progress != null || record.tasks || record.risk != null)) {
    return [
      `名称：${record.name}（ID=${record.id}）`,
      `进度：${record.progress ?? '-'}`,
      `风险：${record.risk ?? '-'} 项`,
      `任务：未开始 ${record.tasks?.todo ?? 0} / 进行中 ${record.tasks?.doing ?? 0} / 已完成 ${record.tasks?.done ?? 0} / 逾期 ${record.tasks?.overdue ?? 0}`,
      `负责人：${record.owner ?? '-'}`,
    ].join('\n');
  }
  try {
    return JSON.stringify(record, null, 2);
  } catch {
    return String(record);
  }
}

async function fetchViaConfigured(app, hostContext, text, user) {
  const list = getDataSourcesByIds(app?.dataSourceIds || []);
  if (!list.length) return null;

  const detailDs = pickDataSource(list, 'project_detail');
  const listDs = pickDataSource(list, 'project_list');

  const id = hostContext?.projectId || '';
  if (id && detailDs) {
    const result = await executeDataSource(detailDs, { context: hostContext, user });
    if (!result.ok) {
      const err = new Error(result.error || `数据源失败 ${result.status}`);
      err.fallbackHint = `配置的数据源「${detailDs.name}」调用失败：${err.message}`;
      throw err;
    }
    if (result.data?.id) {
      return {
        record: result.data,
        citation: `ds://${detailDs.id}`,
        via: detailDs.id,
      };
    }
  }

  let records = [];
  if (listDs) {
    const result = await executeDataSource(listDs, { context: hostContext, user });
    if (!result.ok) {
      const err = new Error(result.error || `数据源失败 ${result.status}`);
      err.fallbackHint = `配置的数据源「${listDs.name}」调用失败：${err.message}`;
      throw err;
    }
    const data = result.data;
    records = Array.isArray(data) ? data : data?.items || [];
  }

  if (!records.length && detailDs && !id) {
    return null;
  }

  const lower = String(text || '').toLowerCase();
  let record = null;
  for (const val of records) {
    if (
      lower.includes(String(val.id).toLowerCase()) ||
      lower.includes(String(val.name || '').toLowerCase())
    ) {
      record = val;
      break;
    }
  }
  if (!record && id && detailDs) {
    const result = await executeDataSource(detailDs, {
      context: { ...hostContext, projectId: id },
      user,
    });
    if (result.ok && result.data?.id) record = result.data;
  }
  if (!record) record = records[0] || null;
  if (!record) return null;

  if (detailDs && record.id) {
    const result = await executeDataSource(detailDs, {
      context: { ...hostContext, projectId: record.id },
      user,
    });
    if (result.ok && result.data?.id) {
      return {
        record: result.data,
        citation: `ds://${detailDs.id}`,
        via: detailDs.id,
      };
    }
  }

  return {
    record,
    citation: listDs ? `ds://${listDs.id}` : 'ds://bound',
    via: listDs?.id || 'list',
  };
}

async function lookupLegacy(hostContext, text, user) {
  const id = hostContext?.projectId || '';
  if (id) {
    const direct = await fetchProjectById(id, user);
    if (direct) return { id: direct.id, ...direct };
  }

  const list = await fetchProjects(user);
  if (!list.length) return null;

  const lower = String(text || '').toLowerCase();
  for (const val of list) {
    if (
      lower.includes(String(val.id).toLowerCase()) ||
      lower.includes(String(val.name || '').toLowerCase())
    ) {
      return { id: val.id, ...val };
    }
  }
  return { id: list[0].id, ...list[0] };
}

function looksLikeDataQuery(text, hostContext = {}) {
  const t = String(text || '');
  if (/创建|新建|删除|删掉/.test(t)) return false;
  if (hostContext.projectId && /进度|风险|任务|负责人|快照|情况|怎么样/.test(t)) return true;
  return /项目\s*\d+|进度|风险清单|任务分布|负责人/.test(t);
}

export async function tryHandle(ctx) {
  const last = ctx.messages[ctx.messages.length - 1]?.content || '';
  if (!looksLikeDataQuery(last, ctx.hostContext)) return null;
  return onMessage(ctx);
}

export async function onMessage(ctx) {
  const last = ctx.messages[ctx.messages.length - 1]?.content || '';
  const app = ctx.app || {};
  let record = null;
  let citation = null;
  let viaConfigured = false;

  try {
    if ((app.dataSourceIds || []).length) {
      const hit = await fetchViaConfigured(app, ctx.hostContext || {}, last, ctx.user || {});
      if (hit?.record) {
        record = hit.record;
        citation = hit.citation;
        viaConfigured = true;
      }
    }
    if (!record) {
      record = await lookupLegacy(ctx.hostContext || {}, last, ctx.user || {});
      if (record) citation = citationForProject(record.id);
    }
  } catch (err) {
    try {
      record = await lookupLegacy(ctx.hostContext || {}, last, ctx.user || {});
      if (record) citation = citationForProject(record.id);
    } catch {
      /* ignore */
    }
    if (!record) {
      return {
        reply: err.fallbackHint || `获取业务数据失败：${err.message}`,
        citations: [],
        actions: [],
      };
    }
  }

  if (!record) {
    return {
      reply: (app.dataSourceIds || []).length
        ? '已绑定数据源但未取到业务数据，请检查 URL 模板占位符（如 {projectId}）与出站白名单。'
        : dataMode() === 'http'
          ? '业务 API 未返回数据，请确认上下文参数与 BOT_HUB_PROJECT_API_BASE；或在管理台配置数据源。'
          : '当前未配置业务数据。请在管理台「数据源」配置接口并绑定到本应用。',
      citations: [],
      actions: [],
    };
  }

  const snapshot = formatRecord(record);
  const system = [
    `你是「${app.name || '数据检索服务'}」，基于给定业务数据快照回答，不要编造不存在的数据。`,
    '若用户询问风险或进度，依据快照中的数字作答并给出可执行建议。',
    viaConfigured ? '数据来自应用绑定的 HTTP 数据源。' : '',
    `业务数据快照：\n${snapshot}`,
  ]
    .filter(Boolean)
    .join('\n');

  const reply = await ctx.complete(system, last);
  return {
    reply,
    citations: citation ? [citation] : [],
    actions: [
      ...(record.id ? [{ type: 'open_record', recordId: record.id }] : []),
      ...(viaConfigured ? [{ type: 'datasource', ids: app.dataSourceIds || [] }] : []),
    ],
  };
}
