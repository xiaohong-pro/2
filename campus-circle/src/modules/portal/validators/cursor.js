import { createHash } from 'node:crypto';
import { PortalError } from '../errors.js';

export function filterFingerprint(filters) {
  return createHash('sha256').update(JSON.stringify(filters)).digest('base64url').slice(0, 22);
}

export function encodeCursor(value) {
  return Buffer.from(JSON.stringify({ v: 1, ...value }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor, expected) {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!value || value.v !== 1 || value.sort !== expected.sort || value.filter !== expected.filter) {
      throw new Error('mismatch');
    }
    if (!Number.isFinite(value.asOf) || value.asOf < 0 || value.asOf > Date.now() + 60_000) {
      throw new Error('invalid');
    }
    if (value.sort === 'new') {
      if (!Number.isSafeInteger(value.id) || value.id < 1 || !Number.isFinite(Date.parse(value.createdAt))) {
        throw new Error('invalid');
      }
    } else if (
      !Number.isSafeInteger(value.id) || value.id < 1 || !Number.isFinite(value.score) ||
      !Number.isSafeInteger(value.snapshot) || value.snapshot < 0 || !Number.isFinite(Date.parse(value.createdAt))
    ) {
      throw new Error('invalid');
    }
    return value;
  } catch {
    throw new PortalError(400, 'INVALID_CURSOR', '游标无效或已不适用于当前查询');
  }
}

export function pagination(searchParams, filters = {}) {
  const sort = searchParams.get('sort') || 'new';
  if (!['new', 'hot'].includes(sort)) throw new PortalError(400, 'VALIDATION_ERROR', 'sort 只能是 new 或 hot');
  const rawLimit = searchParams.get('limit');
  const limit = rawLimit == null ? 20 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new PortalError(400, 'VALIDATION_ERROR', 'limit 需为 1–50 的整数');
  }
  const filter = filterFingerprint(filters);
  const cursor = decodeCursor(searchParams.get('cursor'), { sort, filter });
  return { sort, limit, cursor, asOf: cursor?.asOf || Date.now() };
}
