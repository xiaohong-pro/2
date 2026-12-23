import { db } from './database.js';

export function studentHome(userId) {
  const stats = db.prepare(`SELECT COUNT(*) AS posts,
    COALESCE(SUM(CASE WHEN status = 'published' THEN like_count ELSE 0 END), 0) AS likes,
    SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
    FROM posts WHERE user_id = ? AND status <> 'deleted'`).get(userId);
  const comments = db.prepare(`SELECT COUNT(*) AS n FROM comments c JOIN posts p ON p.id = c.post_id
    WHERE p.user_id = ? AND p.status = 'published' AND c.status = 'published'`).get(userId).n;
  const reviews = db.prepare(`SELECT id, status, review_reason, risk_level, created_at, updated_at FROM posts
    WHERE user_id = ? AND status <> 'deleted' ORDER BY updated_at DESC, id DESC LIMIT 8`).all(userId);
  return { stats: { ...stats, comments }, reviews };
}

export function moderatorHome(dayStart) {
  const one = (sql, ...params) => db.prepare(sql).get(...params).n;
  const reports = db.prepare(`SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.created_at
    FROM portal_reports r WHERE r.status = 'pending' ORDER BY r.created_at ASC LIMIT 5`).all();
  return {
    stats: {
      pendingPosts: one("SELECT COUNT(*) AS n FROM posts WHERE status = 'pending'"),
      pendingComments: one("SELECT COUNT(*) AS n FROM comments WHERE status = 'pending'"),
      handledToday: one("SELECT COUNT(*) AS n FROM posts WHERE reviewed_by <> '' AND updated_at >= ?", dayStart),
      pendingReports: one("SELECT COUNT(*) AS n FROM portal_reports WHERE status = 'pending'")
    },
    reports
  };
}

export function leaderHome(dayStart, since24) {
  const totals = db.prepare(`SELECT COUNT(*) AS posts,
    COALESCE(SUM(like_count + comment_count + share_count), 0) AS interactions,
    COALESCE(SUM(CASE WHEN emotion = 'negative' THEN 1 ELSE 0 END), 0) AS negative
    FROM posts WHERE status = 'published' AND created_at >= ?`).get(dayStart);
  const zones = db.prepare(`SELECT zone, COUNT(*) AS posts,
    COALESCE(SUM(like_count + comment_count + share_count), 0) AS interactions,
    COALESCE(SUM(CASE WHEN emotion = 'negative' THEN 1 ELSE 0 END), 0) AS negative
    FROM posts WHERE status = 'published' AND created_at >= ? GROUP BY zone ORDER BY interactions DESC`).all(since24);
  const riskWarnings = db.prepare(`SELECT id, zone, risk_level, emotion, created_at FROM posts
    WHERE status = 'published' AND created_at >= ? AND (risk_level = 'high' OR emotion = 'negative')
    ORDER BY CASE risk_level WHEN 'high' THEN 0 ELSE 1 END, created_at DESC LIMIT 5`).all(since24);
  return {
    stats: {
      todayPosts: totals.posts,
      interactions: totals.interactions,
      negativeRatio: totals.posts ? totals.negative / totals.posts : 0,
      riskWarnings: riskWarnings.length
    },
    zones: zones.map((zone) => ({ ...zone, negativeRatio: zone.posts ? zone.negative / zone.posts : 0 })),
    riskWarnings
  };
}
