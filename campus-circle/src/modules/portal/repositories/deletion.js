import { db, nowIso, withTransaction } from './database.js';
import { anonymizeUser } from './users.js';

export function findDeletionRequest(userId) {
  return db.prepare('SELECT * FROM portal_deletion_requests WHERE user_id = ?').get(userId);
}

export function createDeletionRequest(userId, executeAt, currentSessionId) {
  return withTransaction(() => {
    const now = nowIso();
    db.prepare(`INSERT INTO portal_deletion_requests (user_id, requested_at, execute_at, status)
      VALUES (?, ?, ?, 'pending')
      ON CONFLICT(user_id) DO UPDATE SET requested_at = excluded.requested_at,
        execute_at = excluded.execute_at, cancelled_at = NULL, executed_at = NULL, status = 'pending'`)
      .run(userId, now, executeAt);
    db.prepare("UPDATE users SET status = 'deletion_pending', updated_at = ? WHERE id = ?").run(now, userId);
    db.prepare('UPDATE portal_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL')
      .run(now, userId, currentSessionId);
    return findDeletionRequest(userId);
  });
}

export function cancelDeletionRequest(userId) {
  const now = nowIso();
  return withTransaction(() => {
    const request = db.prepare("SELECT * FROM portal_deletion_requests WHERE user_id = ? AND status = 'pending'").get(userId);
    if (!request) return null;
    db.prepare("UPDATE portal_deletion_requests SET status = 'cancelled', cancelled_at = ? WHERE id = ?").run(now, request.id);
    db.prepare("UPDATE users SET status = 'active', updated_at = ? WHERE id = ? AND status = 'deletion_pending'").run(now, userId);
    return findDeletionRequest(userId);
  });
}

export function dueDeletionRequests(now = nowIso(), limit = 50) {
  return db.prepare("SELECT * FROM portal_deletion_requests WHERE status = 'pending' AND execute_at <= ? ORDER BY execute_at LIMIT ?")
    .all(now, limit);
}

export function executeDeletionRequest(request, replacement) {
  return withTransaction(() => {
    const current = db.prepare("SELECT * FROM portal_deletion_requests WHERE id = ? AND status = 'pending'").get(request.id);
    if (!current) return false;
    const now = nowIso();
    db.prepare('UPDATE posts SET anonymous = 1, updated_at = ? WHERE user_id = ?').run(now, request.user_id);
    db.prepare(`UPDATE portal_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(now, request.user_id);
    db.prepare(`UPDATE posts SET like_count = MAX(0, like_count - 1), updated_at = ? WHERE id IN
      (SELECT post_id FROM likes WHERE user_id = ?)`).run(now, request.user_id);
    db.prepare('DELETE FROM likes WHERE user_id = ?').run(request.user_id);
    anonymizeUser(request.user_id, replacement);
    db.prepare("UPDATE portal_deletion_requests SET status = 'completed', executed_at = ? WHERE id = ?").run(now, request.id);
    return true;
  });
}
