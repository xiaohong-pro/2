const keys = new Map();

function randomKey() {
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `portal-${id}`;
}

export function idempotencyKey(scope) {
  if (!keys.has(scope)) keys.set(scope, randomKey());
  return keys.get(scope);
}

export function rotateIdempotencyKey(scope) {
  keys.delete(scope);
}

export async function withIdempotency(scope, operation) {
  const key = idempotencyKey(scope);
  try {
    const result = await operation(key);
    rotateIdempotencyKey(scope);
    return result;
  } catch (error) {
    // 后端会缓存已完成的 4xx；网络中断则保留原键以便安全重试。
    if (Number(error?.status) > 0) rotateIdempotencyKey(scope);
    throw error;
  }
}
