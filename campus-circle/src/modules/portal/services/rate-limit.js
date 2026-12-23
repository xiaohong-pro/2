import { PortalError } from '../errors.js';

const buckets = new Map();

export function rateLimit(scope, identity, limit, windowMs = 60_000) {
  const now = Date.now();
  const key = `${scope}:${identity}`;
  const recent = (buckets.get(key) || []).filter((timestamp) => now - timestamp < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    throw new PortalError(429, 'RATE_LIMITED', '操作过于频繁，请稍后重试', [], { 'Retry-After': String(retryAfter) });
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [bucketKey, timestamps] of buckets) {
      if (!timestamps.some((timestamp) => now - timestamp < windowMs)) buckets.delete(bucketKey);
    }
  }
}

export function clearRateLimits() {
  buckets.clear();
}
