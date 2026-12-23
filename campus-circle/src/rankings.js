import { db } from './db.js';
import { engineStatus, hotnessBatch } from './engine.js';
import {
  INSIGHT_WINDOW_KEYS,
  INSIGHT_WINDOWS,
  buildInsightSnapshot,
  insightBaseWeight,
  insightBucketKey,
  insightHeatAnchor,
  insightIso,
  insightNum,
  insightRound,
  insightWindowRange,
  normalizeInsightWindow
} from './insight-core.js';

const TTL = 60_000;
const MAX_HOT_POSTS = 10;
const cache = new Map();

/** 轻量数据库指纹：外部脚本或测试直接改库后，缓存自动失效，避免热榜落后于舆情/孪生 */
function dataSignature() {
  const row =
    db
      .prepare(
        `SELECT COUNT(*) AS n,
                COALESCE(MAX(id), 0) AS maxId,
                COALESCE(MAX(created_at), '') AS latest,
                COALESCE(SUM(like_count), 0) AS likes,
                COALESCE(SUM(comment_count), 0) AS comments,
                COALESCE(SUM(share_count), 0) AS shares
         FROM posts WHERE status = 'published'`
      )
      .get() || {};
  return `${row.n}|${row.maxId}|${row.latest}|${row.likes}|${row.comments}|${row.shares}`;
}

export const RANK_WINDOWS = INSIGHT_WINDOW_KEYS;

export const normalizeWindow = normalizeInsightWindow;

async function scoreRows(rows, now, windowKey) {
  let scores = null;
  try {
    scores = await hotnessBatch(
      rows.map((row) => ({
        likeCount: insightNum(row.like_count),
        commentCount: insightNum(row.comment_count),
        shareCount: insightNum(row.share_count),
        ageHours: Math.max(0, (now - new Date(row.created_at).getTime()) / 3_600_000)
      }))
    );
  } catch {
    scores = null;
  }
  return rows.map((row, index) => ({
    id: row.id,
    content: row.content,
    zone: row.zone,
    emotion: row.emotion || 'neutral',
    likeCount: insightNum(row.like_count),
    commentCount: insightNum(row.comment_count),
    shareCount: insightNum(row.share_count),
    createdAt: row.created_at,
    score: Number(scores ? scores[index] ?? insightBaseWeight(row) : insightBaseWeight(row)),
    window: windowKey
  }));
}

async function build(windowKey) {
  // 唯一统计源：与舆情分析、数字孪生共用 buildInsightSnapshot 的窗口 / 过滤 / 加权 / 热度口径
  const snapshot = await buildInsightSnapshot(windowKey, { includeRows: false });
  return {
    ...snapshot,
    hotPosts: snapshot.hotPosts.slice(0, MAX_HOT_POSTS),
    engine: snapshot.engine || engineStatus()
  };
}

export async function getRankings(windowKey) {
  const key = normalizeWindow(windowKey);
  const bucket = insightBucketKey(key);
  const signature = dataSignature();
  const hit = cache.get(key);
  if (hit && hit.bucket === bucket && hit.signature === signature && Date.now() - hit.builtAt < TTL) {
    return { ...hit.data, cached: true };
  }

  const data = await build(key);
  cache.set(key, { builtAt: Date.now(), bucket, signature, data });
  return { ...data, cached: false };
}

export function invalidateRankings() {
  cache.clear();
}

export async function refreshRankings() {
  for (const key of RANK_WINDOWS) {
    try {
      await getRankings(key);
    } catch {
      // 定时刷新失败时保留旧快照，等待下一轮
    }
  }
}

export async function topicPosts(word, windowKey, limit = 20) {
  const key = normalizeWindow(windowKey);
  const anchor = insightHeatAnchor(Date.now());
  const range = insightWindowRange(key, anchor);
  const rows = db
    .prepare(
      `SELECT p.id, p.content, p.zone, p.anonymous, p.like_count, p.comment_count, p.share_count,
              p.emotion, p.created_at, p.user_id, u.name AS author_name
       FROM posts p JOIN users u ON u.id = p.user_id
       WHERE p.status = 'published' AND p.created_at >= ? AND p.created_at < ?
       ORDER BY p.created_at DESC LIMIT 300`
    )
    .all(insightIso(range.start), insightIso(range.end));

  const matched = rows.filter((row) => String(row.content || '').includes(word));
  const scored = await scoreRows(matched, anchor, key);
  const byId = new Map(matched.map((row) => [row.id, row]));

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => ({ ...byId.get(item.id), score: insightRound(item.score, 2) }));
}

// 兼容旧调用方可能引用的窗口表
export { INSIGHT_WINDOWS };