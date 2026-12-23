import { PortalError } from '../errors.js';
import { isSecureRequest } from '../services/sessions.js';

export function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

export function sendData(res, context, data, meta = {}, status = 200, headers = {}) {
  if (res.writableEnded) return;
  const responseHeaders = { ...headers };
  if (headers['Set-Cookie']) responseHeaders['Set-Cookie'] = headers['Set-Cookie'];
  res.writeHead(status, responseHeaders);
  res.end(JSON.stringify({ data, meta: { requestId: context.requestId, ...meta } }));
}

export function sendResult(res, context, result) {
  if (result.payload?.error) {
    const cached = result.payload.error;
    const error = new PortalError(result.status, cached.code, cached.message, cached.details || [], result.payload.headers || {});
    return sendError(res, context, error);
  }
  if (result.payload) {
    return sendData(res, context, result.payload.data, { ...(result.payload.meta || {}), idempotentReplay: true }, result.status);
  }
  return sendData(res, context, result.data, { ...(result.meta || {}), ...(result.replayed ? { idempotentReplay: true } : {}) },
    result.status || 200, result.headers || {});
}

export function sendError(res, context, error) {
  if (res.writableEnded) return;
  const status = error instanceof PortalError ? error.status : 500;
  const code = error instanceof PortalError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof PortalError ? error.message : '服务器内部错误';
  const details = error instanceof PortalError ? error.details : [];
  const headers = error instanceof PortalError ? error.headers : {};
  res.writeHead(status, headers);
  res.end(JSON.stringify({ error: { code, message, requestId: context.requestId, details } }));
}

export async function readJson(req) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new PortalError(400, 'INVALID_CONTENT_TYPE', '请求需使用 application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32 * 1024) throw new PortalError(400, 'PAYLOAD_TOO_LARGE', '请求体不能超过 32 KiB');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('object required');
    return value;
  } catch {
    throw new PortalError(400, 'INVALID_JSON', 'JSON 请求体格式错误');
  }
}

export function verifyOrigin(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) throw new PortalError(403, 'ORIGIN_REQUIRED', '写请求必须包含同源 Origin');
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new PortalError(403, 'ORIGIN_REJECTED', 'Origin 校验失败');
  }
  const protocol = isSecureRequest(req) ? 'https:' : 'http:';
  if (parsed.protocol !== protocol || parsed.host !== String(req.headers.host || '')) {
    throw new PortalError(403, 'ORIGIN_REJECTED', 'Origin 校验失败');
  }
}

export function requestIp(req) {
  return String(req.socket.remoteAddress || 'unknown');
}
