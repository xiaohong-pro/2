import { PortalError } from '../errors.js';
import { findUserByStudentNo, findUserById, markLoginFailure, markLoginSuccess, resetLoginWindow, updatePassword } from '../repositories/users.js';
import { listActiveSessions, revokeOtherSessions, revokeSession } from '../repositories/sessions.js';
import { findDeletionRequest } from '../repositories/deletion.js';
import { hashPassword, verifyPassword, needsPasswordUpgrade, passwordExpired } from './passwords.js';
import { issueSession, csrfForSession, clearSessionCookies } from './sessions.js';
import { navigationFor, permissionsFor } from '../policies/permissions.js';
import { audit } from './audit.js';
import { rateLimit } from './rate-limit.js';
import { requestIp } from '../controllers/http.js';

export function publicUser(user) {
  return {
    id: user.id,
    studentNo: user.studentNo ?? user.student_no,
    name: user.name,
    role: user.role,
    status: user.status ?? user.user_status,
    mustChangePassword: user.mustChangePassword !== undefined
      ? Boolean(user.mustChangePassword)
      : Boolean(user.must_change_password) || passwordExpired(user.password_changed_at),
    createdAt: user.createdAt ?? user.created_at
  };
}

function deletionOut(request) {
  if (!request) return null;
  return {
    status: request.status,
    requestedAt: request.requested_at,
    executeAt: request.execute_at,
    cancelledAt: request.cancelled_at,
    executedAt: request.executed_at
  };
}

export async function login(context, credentials) {
  rateLimit('login', requestIp(context.req), 20);
  let user = findUserByStudentNo(credentials.studentNo);
  const genericFailure = () => new PortalError(401, 'INVALID_CREDENTIALS', '学号或密码错误');
  if (user && !['active', 'deletion_pending'].includes(user.status)) user = null;
  if (user?.locked_until && Date.parse(user.locked_until) > Date.now()) {
    const retryAfter = Math.max(1, Math.ceil((Date.parse(user.locked_until) - Date.now()) / 1000));
    throw new PortalError(429, 'AUTH_LOCKED', '登录尝试过多，账号已临时锁定', [], { 'Retry-After': String(retryAfter) });
  }
  if (user?.locked_until) {
    resetLoginWindow(user.id);
    user = findUserById(user.id);
  }

  const valid = user?.password_hash ? await verifyPassword(credentials.password, user.password_hash) : false;
  if (!valid) {
    const failure = user ? markLoginFailure(user.id) : null;
    audit(context, 'auth.login', { targetType: 'user', targetId: user?.id || '', result: 'denied' });
    if (failure?.locked) {
      audit(context, 'auth.locked', { targetType: 'user', targetId: user.id, result: 'success', metadata: { failedCount: failure.failedCount } });
      throw new PortalError(429, 'AUTH_LOCKED', '登录尝试过多，账号已临时锁定', [], { 'Retry-After': '600' });
    }
    throw genericFailure();
  }

  const upgraded = needsPasswordUpgrade(user.password_hash) ? await hashPassword(credentials.password) : null;
  user = markLoginSuccess(user.id, upgraded);
  const issued = issueSession(user, context.req);
  const view = publicUser(user);
  view.mustChangePassword = Boolean(user.must_change_password) || passwordExpired(user.password_changed_at);
  const authenticatedContext = { ...context, user: view };
  audit(authenticatedContext, 'auth.login', { targetType: 'user', targetId: user.id });
  return {
    status: 200,
    data: {
      user: view,
      permissions: permissionsFor(user.role),
      navigation: navigationFor(user.role),
      csrfToken: issued.csrfToken,
      deletion: deletionOut(findDeletionRequest(user.id))
    },
    meta: { idleExpiresAt: issued.session.idle_expires_at, absoluteExpiresAt: issued.session.absolute_expires_at },
    headers: { 'Set-Cookie': issued.cookies }
  };
}

export function currentSession(context) {
  const csrf = csrfForSession(context.req, context.auth);
  const request = findDeletionRequest(context.user.id);
  return {
    status: 200,
    data: {
      user: publicUser(context.user),
      permissions: permissionsFor(context.user.role),
      navigation: navigationFor(context.user.role),
      csrfToken: csrf.token,
      deletion: deletionOut(request)
    },
    meta: {
      sessionId: context.auth.session.id,
      idleExpiresAt: context.auth.session.idle_expires_at,
      absoluteExpiresAt: context.auth.session.absolute_expires_at
    },
    headers: csrf.cookies.length ? { 'Set-Cookie': csrf.cookies } : {}
  };
}

export function logout(context) {
  audit(context, 'auth.logout', { targetType: 'session', targetId: context.auth.session.id });
  revokeSession(context.user.id, context.auth.session.id);
  return { status: 200, data: { loggedOut: true }, headers: { 'Set-Cookie': clearSessionCookies(context.req) } };
}

export async function changePassword(context, input) {
  const user = findUserById(context.user.id);
  if (!user || !(await verifyPassword(input.currentPassword, user.password_hash))) {
    audit(context, 'auth.password', { result: 'denied' });
    throw new PortalError(403, 'INVALID_PASSWORD', '原密码不正确');
  }
  const updated = updatePassword(user.id, await hashPassword(input.newPassword));
  const revoked = revokeOtherSessions(user.id, context.auth.session.id);
  audit(context, 'auth.password', { metadata: { revokedSessions: revoked } });
  return { status: 200, data: { changed: true, user: publicUser(updated) } };
}

export function sessions(context) {
  const items = listActiveSessions(context.user.id).map((session) => ({
    id: session.id,
    device: session.device,
    ipHash: session.ip_hash,
    createdAt: session.created_at,
    lastSeenAt: session.last_seen_at,
    idleExpiresAt: session.idle_expires_at,
    absoluteExpiresAt: session.absolute_expires_at,
    current: session.id === context.auth.session.id
  }));
  return { status: 200, data: { items }, meta: { total: items.length } };
}

export function revoke(context, sessionId) {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new PortalError(404, 'SESSION_NOT_FOUND', '会话不存在');
  const changes = revokeSession(context.user.id, sessionId);
  if (!changes) throw new PortalError(404, 'SESSION_NOT_FOUND', '会话不存在');
  audit(context, 'auth.session.revoke', { targetType: 'session', targetId: sessionId });
  const current = sessionId === context.auth.session.id;
  return {
    status: 200,
    data: { revoked: true, current },
    headers: current ? { 'Set-Cookie': clearSessionCookies(context.req) } : {}
  };
}
