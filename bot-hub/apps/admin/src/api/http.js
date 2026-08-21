import { getToken, clearToken } from './auth';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function request(path, options = {}) {
  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${getToken()}`,
  };
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !headers['Content-Type'] && !isForm) {
    headers['Content-Type'] = 'application/json';
  }

  const { rawText, ...fetchOpts } = options;
  const res = await fetch(path, { ...fetchOpts, headers });

  if (rawText) {
    const text = await res.text();
    if (res.status === 401) {
      clearToken();
      throw new ApiError('未登录', 401);
    }
    if (!res.ok) {
      let msg = '请求失败';
      try {
        msg = JSON.parse(text).error || msg;
      } catch {
        msg = text || msg;
      }
      throw new ApiError(msg, res.status);
    }
    return text;
  }

  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearToken();
    throw new ApiError(data.error || '未登录', 401);
  }
  if (!res.ok) {
    throw new ApiError(data.error || '请求失败', res.status);
  }
  return data;
}
