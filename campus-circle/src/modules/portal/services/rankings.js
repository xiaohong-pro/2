import { ZONES } from '../../../db.js';
import { PortalError } from '../errors.js';
import { RANKING_WINDOWS, windowSince } from '../validators/windows.js';
import { EngineAdapter } from '../adapters/engine.js';
import { rankingRows } from '../repositories/rankings.js';
import { listHotPosts } from '../repositories/posts.js';

const TTL_MS = 60_000;
const HOT_FEED_TTL_MS = 1_000;
const HOT_FEED_CACHE_SIZE = 8;
const HOT_SNAPSHOT_TTL_MS = 5 * 60_000;
const HOT_SNAPSHOT_CACHE_SIZE = 64;
const cache = new Map();
const inFlight = new Map();
const hotFeedCache = new Map();
const hotFeedInFlight = new Map();
const hotSnapshotCache = new Map();
let rankingGeneration = 0;
let hotFeedGeneration = 0;

async function buildRanking(window) {
  const now = Date.now();
  const rows = rankingRows(windowSince(window, now));
  const scores = await EngineAdapter.hotness(rows.map((row) => ({
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    ageHours: Math.max(0, now - Date.parse(row.created_at)) / 3_600_000
  })), { allowFallback: false });
  const posts = rows.map((row, index) => ({
    id: row.id,
    content: row.content,
    zone: row.zone,
    emotion: row.emotion || 'neutral',
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    interactions: row.like_count + row.comment_count + row.share_count,
    createdAt: row.created_at,
    score: Number(scores[index]) || 0
  }));
  const keywords = await EngineAdapter.keywords(posts.map((post) => post.content.slice(0, 200)));
  const topics = keywords.map((item) => {
    const matched = posts.filter((post) => post.content.includes(item.word));
    const heat = matched.reduce((sum, post) => sum + post.score, 0);
    return {
      word: item.word,
      posts: matched.length,
      interactions: matched.reduce((sum, post) => sum + post.interactions, 0),
      negative: matched.filter((post) => post.emotion === 'negative').length,
      negativeRatio: matched.length ? matched.filter((post) => post.emotion === 'negative').length / matched.length : 0,
      heat: Number(heat.toFixed(3)),
      lastAt: matched[0]?.createdAt || null,
      topPost: matched.length ? { id: matched[0].id, content: matched[0].content, zone: matched[0].zone } : null
    };
  }).filter((topic) => topic.posts >= 2)
    .sort((a, b) => b.heat - a.heat || a.word.localeCompare(b.word)).slice(0, 8);

  const zones = ZONES.map((name) => {
    const matched = posts.filter((post) => post.zone === name);
    const negative = matched.filter((post) => post.emotion === 'negative').length;
    return {
      name,
      posts: matched.length,
      interactions: matched.reduce((sum, post) => sum + post.interactions, 0),
      negative,
      negativeRatio: matched.length ? negative / matched.length : 0,
      heat: Number(matched.reduce((sum, post) => sum + post.score, 0).toFixed(3))
    };
  }).sort((a, b) => b.heat - a.heat || a.name.localeCompare(b.name));

  const hotPosts = [...posts].sort((a, b) => b.score - a.score || Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
    .slice(0, 10).map((post) => ({ ...post, score: Number(post.score.toFixed(3)) }));
  return {
    window,
    generatedAt: new Date(now).toISOString(),
    totals: {
      posts: posts.length,
      interactions: posts.reduce((sum, post) => sum + post.interactions, 0),
      topics: topics.length
    },
    topics,
    zones,
    hotPosts
  };
}

async function buildHotFeed(options) {
  const pool = listHotPosts(options);
  const asOf = Date.parse(options.asOf);
  const scores = await EngineAdapter.hotness(pool.map((row) => ({
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    ageHours: Math.max(0, asOf - Date.parse(row.created_at)) / 3_600_000
  })));
  return {
    asOf: options.asOf,
    source: scores.source,
    rows: pool.map((row, index) => ({ row, score: Number(scores[index]) || 0 }))
      .sort((a, b) => b.score - a.score || Date.parse(b.row.created_at) - Date.parse(a.row.created_at) || b.row.id - a.row.id)
  };
}

function pruneHotSnapshots(now) {
  for (const [key, entry] of hotSnapshotCache) {
    if (now - entry.builtAt >= HOT_SNAPSHOT_TTL_MS) hotSnapshotCache.delete(key);
  }
  while (hotSnapshotCache.size > HOT_SNAPSHOT_CACHE_SIZE) {
    hotSnapshotCache.delete(hotSnapshotCache.keys().next().value);
  }
}

export async function rankHotFeed(options) {
  const now = Date.now();
  for (const [cacheKey, entry] of hotFeedCache) {
    if (now - entry.builtAt >= HOT_FEED_TTL_MS) hotFeedCache.delete(cacheKey);
  }
  pruneHotSnapshots(now);

  if (options.cursor) {
    const key = JSON.stringify([options.cursor.snapshot, options.asOf, options.window, options.zone, options.topic]);
    const hit = hotSnapshotCache.get(key);
    if (!hit) throw new PortalError(409, 'CURSOR_SNAPSHOT_EXPIRED', '热门排序快照已过期，请刷新后重新分页');
    const currentRows = new Map(listHotPosts(options).map((row) => [row.id, row]));
    return {
      ...hit,
      rows: hit.rows.flatMap((item) => {
        const current = currentRows.get(item.row.id);
        return current ? [{ row: current, score: item.score }] : [];
      })
    };
  }

  const generation = hotFeedGeneration;
  const snapshot = Math.floor(Date.parse(options.asOf) / 1_000) * 1_000;
  const key = JSON.stringify([generation, false, snapshot, options.window, options.zone, options.topic]);
  const hit = hotFeedCache.get(key);
  if (hit) return hit;

  let building = hotFeedInFlight.get(key);
  if (!building) {
    building = buildHotFeed(options);
    hotFeedInFlight.set(key, building);
  }
  try {
    const result = { snapshot: generation, ...(await building) };
    const snapshotKey = JSON.stringify([generation, result.asOf, options.window, options.zone, options.topic]);
    hotSnapshotCache.set(snapshotKey, { builtAt: Date.now(), ...result });
    pruneHotSnapshots(Date.now());
    if (generation === hotFeedGeneration) {
      hotFeedCache.set(key, { builtAt: Date.now(), ...result });
      while (hotFeedCache.size > HOT_FEED_CACHE_SIZE) {
        hotFeedCache.delete(hotFeedCache.keys().next().value);
      }
    }
    return result;
  } finally {
    if (hotFeedInFlight.get(key) === building) hotFeedInFlight.delete(key);
  }
}

export async function getPortalRankings(window, { force = false } = {}) {
  const hit = cache.get(window);
  const now = Date.now();
  if (!force && hit && now - hit.builtAt < TTL_MS) {
    return { status: 200, data: hit.data, meta: { cached: true, stale: false, cacheAgeMs: now - hit.builtAt } };
  }

  while (true) {
    const generation = rankingGeneration;
    let building = inFlight.get(window);
    if (!building || building.generation !== generation) {
      building = { generation, promise: buildRanking(window) };
      inFlight.set(window, building);
    }
    try {
      const data = await building.promise;
      if (generation !== rankingGeneration) continue;
      cache.set(window, { builtAt: Date.now(), data });
      return { status: 200, data, meta: { cached: false, stale: false, cacheAgeMs: 0 } };
    } catch {
      if (generation !== rankingGeneration) continue;
      const fallback = cache.get(window);
      if (fallback) {
        return {
          status: 200,
          data: fallback.data,
          meta: { cached: true, stale: true, cacheAgeMs: Date.now() - fallback.builtAt, dependency: 'unavailable' }
        };
      }
      throw new PortalError(503, 'RANKINGS_UNAVAILABLE', '热榜依赖暂不可用，请稍后重试');
    } finally {
      if (inFlight.get(window) === building) inFlight.delete(window);
    }
  }
}

export function invalidatePortalRankings() {
  rankingGeneration += 1;
  cache.clear();
  hotFeedCache.clear();
  hotFeedGeneration += 1;
}

export async function refreshPortalRankings() {
  for (const window of Object.keys(RANKING_WINDOWS)) {
    await getPortalRankings(window, { force: true }).catch(() => {});
  }
}
