export class ApiError extends Error {
  constructor({ status = 0, code = 'NETWORK_ERROR', message = '网络连接失败，请检查后重试', requestId = '', details = [], retryAfter = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = Array.isArray(details) ? details : [];
    this.retryAfter = retryAfter;
  }
}

let csrfToken = '';
let onUnauthorized = () => {};
let onRestricted = () => {};

export function configureApi({ unauthorized, restricted } = {}) {
  if (unauthorized) onUnauthorized = unauthorized;
  if (restricted) onRestricted = restricted;
}

export function setCsrfToken(value) {
  csrfToken = String(value || '');
}

function queryString(query) {
  if (!query) return '';
  const params = query instanceof URLSearchParams ? query : new URLSearchParams();
  if (!(query instanceof URLSearchParams)) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== '' && value !== null && value !== undefined) params.set(key, String(value));
    }
  }
  const result = params.toString();
  return result ? `?${result}` : '';
}

export async function request(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const writing = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (writing && csrfToken && !path.endsWith('/auth/login')) headers['X-CSRF-Token'] = csrfToken;
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  let response;
  try {
    response = await fetch(`${path}${queryString(options.query)}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError();
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const headerRequestId = response.headers.get('X-Request-Id') || '';

  if (!response.ok) {
    const source = payload?.error || {};
    const retryHeader = Number.parseInt(response.headers.get('Retry-After') || '', 10);
    const error = new ApiError({
      status: response.status,
      code: source.code || `HTTP_${response.status}`,
      message: source.message || `请求未完成（${response.status}）`,
      requestId: source.requestId || headerRequestId,
      details: source.details,
      retryAfter: Number.isFinite(retryHeader) ? retryHeader : null
    });
    if (response.status === 401 && !options.skipAuthRedirect && !path.endsWith('/auth/login')) onUnauthorized(error);
    if (response.status === 403 && ['PASSWORD_CHANGE_REQUIRED', 'ACCOUNT_DELETION_PENDING'].includes(error.code)) onRestricted(error);
    throw error;
  }

  if (!payload || typeof payload !== 'object' || !Object.hasOwn(payload, 'data')) {
    throw new ApiError({ status: response.status, code: 'INVALID_RESPONSE', message: '服务响应格式不正确', requestId: headerRequestId });
  }
  return {
    data: payload.data,
    meta: { ...(payload.meta || {}), requestId: payload.meta?.requestId || headerRequestId },
    status: response.status
  };
}

export const portalApi = {
  login: (body, signal) => request('/api/portal/auth/login', { method: 'POST', body, signal, skipAuthRedirect: true }),
  session: (signal) => request('/api/portal/auth/session', { signal, skipAuthRedirect: true }),
  logout: () => request('/api/portal/auth/logout', { method: 'POST', body: {} }),
  password: (body) => request('/api/portal/auth/password', { method: 'POST', body }),
  sessions: () => request('/api/portal/auth/sessions'),
  revokeSession: (id) => request(`/api/portal/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} }),
  home: (signal) => request('/api/portal/home', { signal }),
  posts: (query, signal) => request('/api/portal/posts', { query, signal }),
  topicPosts: (word, query, signal) => request(`/api/portal/topics/${encodeURIComponent(word)}/posts`, { query, signal }),
  createPost: (body, idempotencyKey) => request('/api/portal/posts', { method: 'POST', body, idempotencyKey }),
  getPost: (id, signal) => request(`/api/portal/posts/${encodeURIComponent(id)}`, { signal }),
  editPost: (id, body) => request(`/api/portal/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deletePost: (id) => request(`/api/portal/posts/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} }),
  like: (id, liked) => request(`/api/portal/posts/${encodeURIComponent(id)}/like`, { method: liked ? 'PUT' : 'DELETE', body: {} }),
  comments: (id, signal) => request(`/api/portal/posts/${encodeURIComponent(id)}/comments`, { query: { limit: 100 }, signal }),
  createComment: (id, body, idempotencyKey) => request(`/api/portal/posts/${encodeURIComponent(id)}/comments`, { method: 'POST', body, idempotencyKey }),
  share: (id, idempotencyKey) => request(`/api/portal/posts/${encodeURIComponent(id)}/share`, { method: 'POST', body: {}, idempotencyKey }),
  report: (body, idempotencyKey) => request('/api/portal/reports', { method: 'POST', body, idempotencyKey }),
  rankings: (window = '24h', signal) => request('/api/portal/rankings', { query: { window }, signal }),
  requestDeletion: (body) => request('/api/portal/account/deletion', { method: 'POST', body }),
  cancelDeletion: () => request('/api/portal/account/deletion', { method: 'DELETE', body: {} })
};
