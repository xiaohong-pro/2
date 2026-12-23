import { db, nowIso } from './database.js';

const POST_SELECT = `SELECT p.*, u.name AS author_name FROM posts p JOIN users u ON u.id = p.user_id`;

export function findPost(id) {
  return db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(id);
}

export function findVisiblePost(id, userId) {
  return db.prepare(`${POST_SELECT} WHERE p.id = ? AND (p.status = 'published' OR (p.user_id = ? AND p.status <> 'deleted'))`)
    .get(id, userId);
}

function feedConditions({ zone, topic, since, asOf }) {
  const conditions = ["p.status = 'published'", 'p.created_at <= ?'];
  const params = [asOf];
  if (since) {
    conditions.push('p.created_at >= ?');
    params.push(since);
  }
  if (zone) {
    conditions.push('p.zone = ?');
    params.push(zone);
  }
  if (topic) {
    conditions.push('instr(p.content, ?) > 0');
    params.push(topic);
  }
  return { conditions, params };
}

export function listNewPosts(options) {
  const { conditions, params } = feedConditions(options);
  if (options.cursor) {
    conditions.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    params.push(options.cursor.createdAt, options.cursor.createdAt, options.cursor.id);
  }
  return db.prepare(`${POST_SELECT} WHERE ${conditions.join(' AND ')}
    ORDER BY p.created_at DESC, p.id DESC LIMIT ?`).all(...params, options.limit + 1);
}

export function listHotPosts(options) {
  const { conditions, params } = feedConditions(options);
  return db.prepare(`${POST_SELECT} WHERE ${conditions.join(' AND ')}
    ORDER BY p.created_at DESC, p.id DESC LIMIT 10000`).all(...params);
}

export function likedPostIds(userId, postIds) {
  if (!postIds.length) return new Set();
  const placeholders = postIds.map(() => '?').join(',');
  return new Set(db.prepare(`SELECT post_id FROM likes WHERE user_id = ? AND post_id IN (${placeholders})`)
    .all(userId, ...postIds).map((row) => row.post_id));
}

export function insertPost(userId, input, moderation, semantic, status, reviewReason) {
  const now = nowIso();
  const result = db.prepare(`INSERT INTO posts
    (user_id, content, anonymous, zone, status, created_at, updated_at, simhash, risk_score, risk_level, review_reason,
     emotion, emotion_score, cpp_emotion, emotion_source, ai_sentiment, ai_score, ai_confidence, ai_irony, ai_topic, ai_intent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, input.content, input.anonymous ? 1 : 0, input.zone, status, now, now,
      moderation.simhash || '', moderation.riskScore || 0, moderation.level || 'none', reviewReason,
      semantic.emotion, semantic.emotionScore, semantic.cppEmotion, semantic.emotionSource,
      semantic.aiSentiment, semantic.aiScore, semantic.aiConfidence, semantic.aiIrony, semantic.aiTopic, semantic.aiIntent);
  return findPost(Number(result.lastInsertRowid));
}

export function updatePost(id, input, moderation, semantic, reviewReason) {
  const now = nowIso();
  const result = db.prepare(`UPDATE posts SET content = ?, anonymous = ?, zone = ?, status = 'pending', updated_at = ?,
    simhash = ?, risk_score = ?, risk_level = ?, review_reason = ?, reviewed_by = '',
    emotion = ?, emotion_score = ?, cpp_emotion = ?, emotion_source = ?,
    ai_sentiment = ?, ai_score = ?, ai_confidence = ?, ai_irony = ?, ai_topic = ?, ai_intent = ?
    WHERE id = ? AND status <> 'deleted'`)
    .run(input.content, input.anonymous ? 1 : 0, input.zone, now, moderation.simhash || '', moderation.riskScore || 0,
      moderation.level || 'none', reviewReason, semantic.emotion, semantic.emotionScore, semantic.cppEmotion,
      semantic.emotionSource, semantic.aiSentiment, semantic.aiScore, semantic.aiConfidence, semantic.aiIrony,
      semantic.aiTopic, semantic.aiIntent, id);
  return result.changes ? findPost(id) : null;
}

export function softDeletePost(id) {
  const now = nowIso();
  return db.prepare("UPDATE posts SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ? AND status <> 'deleted'")
    .run(now, now, id).changes;
}

export function duplicateCandidates(since, excludeId = null) {
  return db.prepare(`SELECT id, simhash FROM posts WHERE simhash <> '' AND created_at >= ?
    AND status NOT IN ('rejected', 'deleted') AND (? IS NULL OR id <> ?) ORDER BY id DESC LIMIT 500`)
    .all(since, excludeId, excludeId);
}

export function recentPosts(limit = 5) {
  return db.prepare(`${POST_SELECT} WHERE p.status = 'published' ORDER BY p.created_at DESC, p.id DESC LIMIT ?`).all(limit);
}
