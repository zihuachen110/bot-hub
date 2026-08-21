import * as knowledgeRetrieval from '../../plugins/knowledge-retrieval.js';
import * as dataRetrieval from '../../plugins/data-retrieval.js';
import * as toolInvocation from '../../plugins/tool-invocation.js';
import { canonicalizePluginId, enabledPluginIds } from './plugin-ids.js';
import { listApps, getApp, saveApps as persistApps } from './store.js';

const PLUGIN_REGISTRY = {
  [knowledgeRetrieval.manifest.id]: knowledgeRetrieval,
  [dataRetrieval.manifest.id]: dataRetrieval,
  [toolInvocation.manifest.id]: toolInvocation,
};

export function loadApps(includeSecret = false) {
  return listApps(includeSecret);
}

export function saveApps(apps) {
  return persistApps(apps);
}

export function findApp(id, { includeSecret = false } = {}) {
  return getApp(id, { includeSecret });
}

export function listPluginsMeta() {
  return Object.values(PLUGIN_REGISTRY).map((p) => p.manifest);
}

export function getPlugin(id) {
  return PLUGIN_REGISTRY[canonicalizePluginId(id)];
}

export function listEnabledPlugins(app) {
  return enabledPluginIds(app)
    .map((id) => PLUGIN_REGISTRY[id])
    .filter(Boolean);
}
