import { PortalError } from '../errors.js';
import { requestHash } from '../validators/idempotency.js';
import { beginIdempotency, completeIdempotency, releaseIdempotency } from '../repositories/idempotency.js';

export async function idempotent(context, route, key, body, operation) {
  const hash = requestHash(body);
  const begin = beginIdempotency(context.user.id, route, key, hash);
  if (begin.conflict) throw new PortalError(409, 'IDEMPOTENCY_CONFLICT', '同一幂等键不能用于不同请求');
  if (begin.inProgress) throw new PortalError(409, 'IDEMPOTENCY_IN_PROGRESS', '相同请求正在处理中，请稍后查询');
  if (begin.replay) return { ...begin.replay, replayed: true };
  try {
    const result = await operation();
    completeIdempotency(context.user.id, route, key, result.status, { data: result.data, meta: result.meta || {} });
    return { ...result, replayed: false };
  } catch (error) {
    if (error instanceof PortalError && error.status < 500 && error.status !== 429) {
      completeIdempotency(context.user.id, route, key, error.status, {
        error: { code: error.code, message: error.message, details: error.details },
        headers: error.headers
      });
    } else {
      releaseIdempotency(context.user.id, route, key);
    }
    throw error;
  }
}
