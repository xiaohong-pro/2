import { db, nowIso, afterMs } from './database.js';

const TTL_MS = 24 * 60 * 60 * 1000;

export function beginIdempotency(userId, route, key, requestHash) {
  if (!key) return { execute: true };
  const now = nowIso();
  db.prepare('DELETE FROM portal_idempotency_keys WHERE user_id = ? AND route = ? AND idempotency_key = ? AND expires_at <= ?')
    .run(userId, route, key, now);
  const existing = db.prepare(`SELECT * FROM portal_idempotency_keys WHERE user_id = ? AND route = ? AND idempotency_key = ?`)
    .get(userId, route, key);
  if (existing) {
    if (existing.request_hash !== requestHash) return { conflict: true };
    if (existing.response_status == null) return { inProgress: true };
    return { replay: { status: existing.response_status, payload: JSON.parse(existing.response_body) } };
  }
  db.prepare(`INSERT INTO portal_idempotency_keys
    (user_id, route, idempotency_key, request_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(userId, route, key, requestHash, now, afterMs(TTL_MS));
  return { execute: true };
}

export function completeIdempotency(userId, route, key, status, payload) {
  if (!key) return;
  db.prepare(`UPDATE portal_idempotency_keys SET response_status = ?, response_body = ?
    WHERE user_id = ? AND route = ? AND idempotency_key = ?`)
    .run(status, JSON.stringify(payload), userId, route, key);
}

export function releaseIdempotency(userId, route, key) {
  if (!key) return;
  db.prepare(`DELETE FROM portal_idempotency_keys WHERE user_id = ? AND route = ? AND idempotency_key = ? AND response_status IS NULL`)
    .run(userId, route, key);
}

export function cleanupIdempotency(now = nowIso()) {
  return db.prepare('DELETE FROM portal_idempotency_keys WHERE expires_at <= ?').run(now).changes;
}
