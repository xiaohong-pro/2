import { db, nowIso, afterMs } from './database.js';

export const IDLE_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;

export function createSession({ id, userId, tokenHash, csrfHash, device, ipHash }) {
  const now = nowIso();
  db.prepare(`INSERT INTO portal_sessions
    (id, user_id, token_hash, csrf_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at, device, ip_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, userId, tokenHash, csrfHash, now, now, afterMs(IDLE_MS), afterMs(ABSOLUTE_MS), device, ipHash);
  return getSessionById(id);
}

export function getSessionById(id) {
  return db.prepare(`SELECT s.*, u.student_no, u.name, u.role, u.password_hash, u.must_change_password,
    u.status AS user_status, u.failed_count, u.locked_until, u.password_changed_at, u.updated_at AS user_updated_at,
    u.created_at AS user_created_at
    FROM portal_sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(id);
}

export function findSessionByTokenHash(tokenHash) {
  return db.prepare(`SELECT s.*, u.student_no, u.name, u.role, u.password_hash, u.must_change_password,
    u.status AS user_status, u.failed_count, u.locked_until, u.password_changed_at, u.updated_at AS user_updated_at,
    u.created_at AS user_created_at
    FROM portal_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
}

export function touchSession(id) {
  const now = nowIso();
  db.prepare('UPDATE portal_sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?')
    .run(now, afterMs(IDLE_MS), id);
}

export function updateCsrfHash(id, csrfHash) {
  db.prepare('UPDATE portal_sessions SET csrf_hash = ? WHERE id = ?').run(csrfHash, id);
}

export function listActiveSessions(userId, now = nowIso()) {
  return db.prepare(`SELECT * FROM portal_sessions WHERE user_id = ? AND revoked_at IS NULL
    AND idle_expires_at > ? AND absolute_expires_at > ? ORDER BY last_seen_at DESC`).all(userId, now, now);
}

export function revokeSession(userId, id) {
  return db.prepare('UPDATE portal_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
    .run(nowIso(), id, userId).changes;
}

export function revokeOtherSessions(userId, currentId) {
  return db.prepare('UPDATE portal_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL')
    .run(nowIso(), userId, currentId).changes;
}

export function revokeAllSessions(userId) {
  return db.prepare('UPDATE portal_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
    .run(nowIso(), userId).changes;
}

export function cleanupSessions(now = Date.now()) {
  const cutoff = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  return db.prepare(`DELETE FROM portal_sessions WHERE
    (absolute_expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?))`).run(cutoff, cutoff).changes;
}
