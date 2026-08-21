/**
 * 端口注册（权威说明见 PORTS.md）
 */
export const GATEWAY_PORT = Number(process.env.PORT || 3780);
export const ADMIN_API_PORT = Number(process.env.BOT_HUB_ADMIN_API_PORT || 3783);
export const RUNTIME_API_PORT = Number(process.env.BOT_HUB_RUNTIME_API_PORT || 3784);
export const PROJECT_PORT = Number(process.env.BOT_HUB_PROJECT_PORT || 3781);
export const DOC_GEN_PORT = Number(process.env.BOT_HUB_DOC_GEN_PORT || 3782);

export const ADMIN_API_HTTP = (
  process.env.BOT_HUB_ADMIN_API_HTTP || `http://127.0.0.1:${ADMIN_API_PORT}`
).replace(/\/$/, '');

export const RUNTIME_API_HTTP = (
  process.env.BOT_HUB_RUNTIME_API_HTTP || `http://127.0.0.1:${RUNTIME_API_PORT}`
).replace(/\/$/, '');

export function validatePorts() {
  const ports = [GATEWAY_PORT, ADMIN_API_PORT, RUNTIME_API_PORT, PROJECT_PORT, DOC_GEN_PORT];
  const unique = new Set(ports);
  if (unique.size !== ports.length || ports.some((p) => !Number.isFinite(p) || p <= 0)) {
    throw new Error(
      `端口冲突或无效（见 PORTS.md）：gateway=${GATEWAY_PORT} admin=${ADMIN_API_PORT} runtime=${RUNTIME_API_PORT} project=${PROJECT_PORT} doc-gen=${DOC_GEN_PORT}`
    );
  }
}
