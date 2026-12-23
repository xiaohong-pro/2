import { db } from './database.js';

export function rankingRows(since) {
  return db.prepare(`SELECT id, content, zone, like_count, comment_count, share_count, emotion, created_at
    FROM posts WHERE status = 'published' AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT 10000`).all(since);
}
