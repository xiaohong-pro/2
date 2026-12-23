import { randomUUID } from 'node:crypto';
import { PortalError } from '../errors.js';
import { findUserById } from '../repositories/users.js';
import { cancelDeletionRequest, createDeletionRequest, findDeletionRequest } from '../repositories/deletion.js';
import { verifyPassword } from './passwords.js';
import { audit } from './audit.js';

export function deletionView(request) {
  return {
    status: request.status,
    requestedAt: request.requested_at,
    executeAt: request.execute_at,
    cancelledAt: request.cancelled_at,
    executedAt: request.executed_at
  };
}

export async function requestDeletion(context, input) {
  if (context.user.status !== 'active') throw new PortalError(409, 'DELETION_ALREADY_PENDING', '账号已处于注销冷静期');
  const user = findUserById(context.user.id);
  if (!user || !(await verifyPassword(input.password, user.password_hash))) {
    audit(context, 'account.deletion.request', { result: 'denied' });
    throw new PortalError(403, 'INVALID_PASSWORD', '密码不正确');
  }
  const executeAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const request = createDeletionRequest(user.id, executeAt, context.auth.session.id);
  audit(context, 'account.deletion.request', { targetType: 'deletion', targetId: request.id, metadata: { executeAt } });
  return { status: 200, data: { deletion: deletionView(request) } };
}

export function cancelDeletion(context) {
  const request = cancelDeletionRequest(context.user.id);
  if (!request) throw new PortalError(409, 'NO_PENDING_DELETION', '没有可撤销的注销申请');
  audit(context, 'account.deletion.cancel', { targetType: 'deletion', targetId: request.id });
  return { status: 200, data: { deletion: deletionView(request) } };
}

export function deletionStatus(userId) {
  const request = findDeletionRequest(userId);
  return request ? deletionView(request) : null;
}

export function deletionReplacement(userId) {
  return `deleted_${userId}_${randomUUID()}`;
}
