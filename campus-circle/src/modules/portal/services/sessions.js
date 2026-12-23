import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createSession, findSessionByTokenHash, touchSession, updateCsrfHash, IDLE_MS, ABSOLUTE_MS } from '../repositories/sessions.js';
import { passwordExpired } from './passwords.js';

export const SESSION_COOKIE = 'portal_session';
export const CSRF_COOKIE = 'portal_csrf';

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    try {
      result[key] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      result[key] = '';
    }
  }
  return result;
}

export function isSecureRequest(req) {
  return Boolean(req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

export function cookie(name, value, req, { maxAge = Math.floor(ABSOLUTE_MS / 1000), clear = false } = {}) {
  const parts = [`${name}=${clear ? '' : encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (isSecureRequest(req)) parts.push('Secure');
  parts.push(`Max-Age=${clear ? 0 : maxAge}`);
  if (clear) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  return parts.join('; ');
}

export function clearSessionCookies(req) {
  return [cookie(SESSION_COOKIE, '', req, { clear: true }), cookie(CSRF_COOKIE, '', req, { clear: true })];
}

export function issueSession(user, req) {
  const token = newToken();
  const csrfToken = newToken();
  const session = createSession({
    id: randomUUID(),
    userId: user.id,
    tokenHash: hashToken(token),
    csrfHash: hashToken(csrfToken),
    device: String(req.headers['user-agent'] || '').slice(0, 200),
    ipHash: hashToken(String(req.socket.remoteAddress || 'unknown')).slice(0, 32)
  });
  return {
    session,
    csrfToken,
    cookies: [
      cookie(SESSION_COOKIE, token, req),
      cookie(CSRF_COOKIE, csrfToken, req)
    ]
  };
}

export function userFromSession(row) {
  return {
    id: row.user_id,
    studentNo: row.student_no,
    name: row.name,
    role: row.role,
    status: row.user_status,
    mustChangePassword: Boolean(row.must_change_password) || passwordExpired(row.password_changed_at),
    createdAt: row.user_created_at
  };
}

export function authenticate(req, { touch = true } = {}) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const row = findSessionByTokenHash(hashToken(token));
  if (!row || row.revoked_at || !['active', 'deletion_pending'].includes(row.user_status)) return null;
  const now = Date.now();
  if (Date.parse(row.idle_expires_at) <= now || Date.parse(row.absolute_expires_at) <= now) return null;
  if (touch) touchSession(row.id);
  return { session: row, user: userFromSession(row), cookies };
}

export function csrfForSession(req, auth) {
  const supplied = auth.cookies[CSRF_COOKIE];
  if (supplied) {
    const actual = Buffer.from(hashToken(supplied));
    const expected = Buffer.from(auth.session.csrf_hash);
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) return { token: supplied, cookies: [] };
  }
  const token = newToken();
  updateCsrfHash(auth.session.id, hashToken(token));
  return { token, cookies: [cookie(CSRF_COOKIE, token, req)] };
}

export function verifyCsrf(req, auth) {
  const token = String(req.headers['x-csrf-token'] || '');
  const cookieToken = auth.cookies[CSRF_COOKIE] || '';
  if (!token || token !== cookieToken) return false;
  const actual = Buffer.from(hashToken(token));
  const expected = Buffer.from(auth.session.csrf_hash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const SESSION_LIMITS = { IDLE_MS, ABSOLUTE_MS };
