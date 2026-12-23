import { appendAudit } from '../repositories/audit.js';

export function audit(context, action, { targetType = '', targetId = '', result = 'success', metadata = {} } = {}) {
  appendAudit({
    actorId: context.user?.id || null,
    actorRole: context.user?.role || 'anonymous',
    action,
    targetType,
    targetId,
    result,
    requestId: context.requestId,
    metadata
  });
}
