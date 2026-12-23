import { db, nowIso } from './database.js';

export function publishedPost(id) {
  return db.prepare("SELECT * FROM posts WHERE id = ? AND status = 'published'").get(id);
}

export function setLike(userId, postId, liked) {
  const now = nowIso();
  let changed = 0;
  if (liked) {
    changed = db.prepare('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, postId, now).changes;
    if (changed) db.prepare('UPDATE posts SET like_count = like_count + 1, updated_at = ? WHERE id = ?').run(now, postId);
  } else {
    changed = db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(userId, postId).changes;
    if (changed) db.prepare('UPDATE posts SET like_count = MAX(0, like_count - 1), updated_at = ? WHERE id = ?').run(now, postId);
  }
  const post = db.prepare('SELECT like_count FROM posts WHERE id = ?').get(postId);
  return { liked, changed: Boolean(changed), likeCount: post.like_count };
}

export function incrementShare(postId) {
  const now = nowIso();
  db.prepare('UPDATE posts SET share_count = share_count + 1, updated_at = ? WHERE id = ?').run(now, postId);
  return db.prepare('SELECT share_count FROM posts WHERE id = ?').get(postId).share_count;
}

const COMMENT_SELECT = `SELECT c.*, u.name AS author_name FROM comments c JOIN users u ON u.id = c.user_id`;

export function findComment(id) {
  return db.prepare(`${COMMENT_SELECT} WHERE c.id = ?`).get(id);
}

export function listComments(postId, limit = 100) {
  return db.prepare(`${COMMENT_SELECT} WHERE c.post_id = ? AND c.status = 'published'
    ORDER BY c.created_at ASC, c.id ASC LIMIT ?`).all(postId, limit);
}

export function insertComment(postId, userId, content, moderation, status, reason) {
  const now = nowIso();
  const result = db.prepare(`INSERT INTO comments
    (post_id, user_id, content, status, risk_score, risk_level, review_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(postId, userId, content, status, moderation.riskScore || 0, moderation.level || 'none', reason, now);
  if (status === 'published') {
    db.prepare('UPDATE posts SET comment_count = comment_count + 1, updated_at = ? WHERE id = ?').run(now, postId);
  }
  return findComment(Number(result.lastInsertRowid));
}

export function reportTarget(targetType, targetId) {
  if (targetType === 'post') return publishedPost(targetId);
  return db.prepare(`SELECT c.id FROM comments c JOIN posts p ON p.id = c.post_id
    WHERE c.id = ? AND c.status = 'published' AND p.status = 'published'`).get(targetId);
}

export function insertReport(userId, input) {
  const now = nowIso();
  const existing = db.prepare('SELECT id FROM portal_reports WHERE reporter_id = ? AND target_type = ? AND target_id = ?')
    .get(userId, input.targetType, input.targetId);
  if (existing) return { existing: true, id: existing.id };
  const result = db.prepare(`INSERT INTO portal_reports
    (reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)`)
    .run(userId, input.targetType, input.targetId, input.reason, input.details, now);
  return { existing: false, id: Number(result.lastInsertRowid) };
}
