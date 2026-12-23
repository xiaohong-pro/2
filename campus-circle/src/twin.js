import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { engineStatus } from './engine.js';
import { aiStatus } from './ai.js';
import { TWIN_ZONES, TWIN_ZONE_COUNT, findTwinZone } from './twin-zones.js';
import {
  BEHAVIOR_WEIGHT,
  NEGATIVE_RATIO_THRESHOLD,
  computeHeat,
  rawWeight,
  decay,
  buildPoints,
  hotspotTopic,
  checkAlerts,
  project,
  heatBand,
  PROJECTION_LEVEL_TEXT,
  PROJECTION_MODEL_VERSION
} from './twin-domain.js';
import { buildSeedDataset } from './twin-seed.js';

export { TWIN_ZONES, TWIN_ZONE_COUNT };

const WINDOWS = {
  '30m': {
    ms: 30 * 60 * 1000,
    buckets: 6,
    label: '30 分钟',
    bucketMinutes: 5,
    horizons: [30, 60],
    horizonLabels: ['未来 30 分钟', '未来 60 分钟']
  },
  '24h': {
    ms: 24 * 3600 * 1000,
    buckets: 24,
    label: '24 小时',
    bucketMinutes: 60,
    horizons: [30, 60],
    horizonLabels: ['未来 30 分钟', '未来 60 分钟']
  },
  '7d': {
    ms: 7 * 24 * 3600 * 1000,
    buckets: 7,
    label: '7 天',
    bucketMinutes: 1440,
    horizons: [1440, 2880],
    horizonLabels: ['未来 24 小时', '未来 48 小时']
  }
};

export const TWIN_WINDOWS = Object.keys(WINDOWS);
export const normalizeTwinWindow = (value) => (value in WINDOWS ? value : '24h');

const SEED_TTL_MS = 60 * 1000;
const GROWTH_WINDOW_MS = 30 * 60 * 1000;
const MAX_EVENT_POSTS = 500;
const DETAIL_POST_LIMIT = 12;
const PROJECTION_LOG_LIMIT = 500;
const PROJECTION_LOG_THROTTLE_MS = 60 * 1000;
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const PROJECTION_LOG_PATH = join(DATA_DIR, 'twin-projection-log.jsonl');

const pad = (value) => String(value).padStart(2, '0');
const pct = (value) => Math.round(value * 1000) / 10;
const toIso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const truncate = (text, length) => {
  const value = String(text ?? '');
  return value.length > length ? `${value.slice(0, length)}…` : value;
};

const toApiSentiment = (label) => (label === 'pos' ? 'positive' : label === 'neg' ? 'negative' : 'neutral');

function deltaPct(current, previous) {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

function labelFor(stamp, windowKey) {
  const date = new Date(stamp);
  if (windowKey === '7d') return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function bucketBounds(windowKey, now) {
  const cfg = WINDOWS[windowKey];
  const size = cfg.ms / cfg.buckets;
  const start = now - cfg.ms;
  const bounds = [];
  for (let index = 0; index < cfg.buckets; index += 1) {
    const begin = start + index * size;
    const end = index === cfg.buckets - 1 ? now : begin + size;
    bounds.push({ start: begin, end });
  }
  return bounds;
}

function bucketIndexFor(stamp, rangeStart, size, count) {
  return Math.min(count - 1, Math.max(0, Math.floor((stamp - rangeStart) / size)));
}

function growthRateOf(events, now) {
  const current = rawWeight(events, now - GROWTH_WINDOW_MS, now);
  const previous = rawWeight(events, now - 2 * GROWTH_WINDOW_MS, now - GROWTH_WINDOW_MS);
  if (previous <= 0) return current > 0 ? 9.99 : 1;
  return Number((current / previous).toFixed(2));
}

/* ---------- 数据源：楼栋级演示样本 + 全局实时动态 ---------- */

let seedCache = { at: 0, dataset: null };

function getSeedDataset(now) {
  if (!seedCache.dataset || now < seedCache.at || now - seedCache.at > SEED_TTL_MS) {
    seedCache = { at: now, dataset: buildSeedDataset(now) };
  }
  return seedCache.dataset;
}

function timestampOf(value) {
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** 读取全局实时动态，按代表楼栋映射到楼栋级区块，并把发布/评论/点赞/转发拆成行为事件 */
function loadLiveDataset() {
  const rows = db
    .prepare(
      `SELECT id, content, zone, like_count, comment_count, share_count, emotion, ai_topic, created_at
       FROM posts
       WHERE status != 'rejected'
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(MAX_EVENT_POSTS);

  const likeRows = db.prepare('SELECT post_id, created_at FROM likes').all();
  const commentRows = db.prepare("SELECT post_id, created_at FROM comments WHERE status = 'published'").all();
  const likeTimes = new Map();
  const commentTimes = new Map();
  for (const row of likeRows) {
    const at = timestampOf(row.created_at);
    if (at == null) continue;
    const list = likeTimes.get(row.post_id) || [];
    list.push(at);
    likeTimes.set(row.post_id, list);
  }
  for (const row of commentRows) {
    const at = timestampOf(row.created_at);
    if (at == null) continue;
    const list = commentTimes.get(row.post_id) || [];
    list.push(at);
    commentTimes.set(row.post_id, list);
  }

  const posts = [];
  const events = [];
  for (const row of rows) {
    const zone = findTwinZone(row.zone);
    if (!zone) continue;
    const createdAt = timestampOf(row.created_at);
    if (createdAt == null) continue;
    const sentiment = row.emotion === 'positive' ? 'pos' : row.emotion === 'negative' ? 'neg' : 'neu';
    const likeCount = Number(row.like_count || 0);
    const commentCount = Number(row.comment_count || 0);
    const shareCount = Number(row.share_count || 0);
    posts.push({
      id: row.id,
      zoneId: zone.id,
      content: row.content,
      topic: row.ai_topic || '校园动态',
      sentiment,
      createdAt,
      likeCount,
      commentCount,
      shareCount,
      source: 'live'
    });

    events.push({ postId: row.id, zoneId: zone.id, type: 'publish', at: createdAt, count: 1 });

    const likeList = likeTimes.get(row.id) || [];
    likeList.forEach((at) => events.push({ postId: row.id, zoneId: zone.id, type: 'like', at, count: 1 }));
    const restLikes = Math.max(0, likeCount - likeList.length);
    if (restLikes > 0) events.push({ postId: row.id, zoneId: zone.id, type: 'like', at: createdAt, count: restLikes });

    const commentList = commentTimes.get(row.id) || [];
    commentList.forEach((at) => events.push({ postId: row.id, zoneId: zone.id, type: 'comment', at, count: 1 }));
    const restComments = Math.max(0, commentCount - commentList.length);
    if (restComments > 0) {
      events.push({ postId: row.id, zoneId: zone.id, type: 'comment', at: createdAt, count: restComments });
    }
    if (shareCount > 0) events.push({ postId: row.id, zoneId: zone.id, type: 'repost', at: createdAt, count: shareCount });
  }
  return { posts, events };
}

function buildDataset(now) {
  const seed = getSeedDataset(now);
  const live = loadLiveDataset();
  const posts = seed.posts.concat(live.posts);
  const events = seed.events.concat(live.events);

  const postsByZone = new Map();
  const eventsByZone = new Map();
  const eventsByPost = new Map();
  for (const post of posts) {
    const list = postsByZone.get(post.zoneId) || [];
    list.push(post);
    postsByZone.set(post.zoneId, list);
  }
  for (const list of postsByZone.values()) list.sort((a, b) => a.createdAt - b.createdAt);
  for (const event of events) {
    const zoneList = eventsByZone.get(event.zoneId) || [];
    zoneList.push(event);
    eventsByZone.set(event.zoneId, zoneList);
    const postList = eventsByPost.get(event.postId) || [];
    postList.push(event);
    eventsByPost.set(event.postId, postList);
  }
  for (const list of eventsByZone.values()) list.sort((a, b) => a.at - b.at);

  return { posts, events, postsByZone, eventsByZone, eventsByPost, livePosts: live.posts.length };
}

function postWeightOf(eventsByPost, postId, rangeStart, now) {
  const events = eventsByPost.get(postId) || [];
  let sum = 0;
  for (const event of events) {
    if (event.at < rangeStart || event.at > now) continue;
    sum += (BEHAVIOR_WEIGHT[event.type] ?? 0) * (event.count ?? 1) * decay(event.at, now);
  }
  return sum;
}

/* ---------- 推演留痕 ---------- */

let projectionRecords = null;

function loadProjectionRecords() {
  if (projectionRecords) return projectionRecords;
  projectionRecords = [];
  try {
    if (existsSync(PROJECTION_LOG_PATH)) {
      const lines = readFileSync(PROJECTION_LOG_PATH, 'utf8').split(/\r?\n/).filter(Boolean);
      for (const line of lines.slice(-PROJECTION_LOG_LIMIT)) {
        try {
          projectionRecords.push(JSON.parse(line));
        } catch {
          // 忽略损坏行
        }
      }
    }
  } catch {
    // 读取失败不影响主流程
  }
  return projectionRecords;
}

function latestProjectionFor(zoneId) {
  const records = loadProjectionRecords();
  for (let index = records.length - 1; index >= 0; index -= 1) {
    if (records[index].zoneId === zoneId) return records[index];
  }
  return null;
}

function addProjectionRecord(payload) {
  const records = loadProjectionRecords();
  const recordedAtMs = Date.now();
  const record = {
    ...payload,
    id: `proj-${randomUUID().slice(0, 8)}`,
    recordedAt: new Date(recordedAtMs).toISOString(),
    recordedAtMs
  };
  records.push(record);
  if (records.length > PROJECTION_LOG_LIMIT) records.shift();
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    appendFileSync(PROJECTION_LOG_PATH, `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // 写文件失败不阻塞推演返回
  }
  return record;
}

function projectionHistoryFor(zoneId, limit = 5) {
  const records = loadProjectionRecords().filter((record) => record.zoneId === zoneId);
  return records
    .slice(-Math.max(1, limit))
    .reverse()
    .map((record) => ({
      id: record.id,
      zoneId: record.zoneId,
      zoneName: record.zoneName,
      horizon: record.horizon,
      horizonLabel: record.horizonLabel,
      current: record.current,
      expected: record.expected,
      low: record.low,
      high: record.high,
      level: record.level,
      confidence: record.confidence,
      confidenceLabel: record.confidenceLabel,
      modelVersion: record.modelVersion,
      recordedAt: record.recordedAt
    }));
}

/* ---------- 总览聚合 ---------- */

function buildOverviewInternal(windowKey) {
  const cfg = WINDOWS[windowKey];
  const now = Date.now();
  const windowMs = cfg.ms;
  const rangeStart = now - windowMs;
  const size = cfg.ms / cfg.buckets;
  const bounds = bucketBounds(windowKey, now);
  const dataset = buildDataset(now);

  const timeline = bounds.map((bound, index) => ({
    index,
    label: labelFor(bound.start, windowKey),
    start: toIso(bound.start),
    end: toIso(bound.end),
    total: 0,
    negative: 0,
    alert: false,
    hottestZoneId: null,
    hottestZoneName: null,
    topZoneIds: [],
    zones: Object.fromEntries(
      TWIN_ZONES.map((zone) => [
        zone.id,
        { posts: 0, weight: 0, pos: 0, neu: 0, neg: 0 }
      ])
    )
  }));

  let totalCurrentWeight = 0;
  let totalPreviousWeight = 0;
  let totalNegative = 0;
  let livePostsInWindow = 0;

  const zoneDrafts = [];

  for (const zone of TWIN_ZONES) {
    const events = dataset.eventsByZone.get(zone.id) || [];
    const postsAll = dataset.postsByZone.get(zone.id) || [];
    const { heat } = computeHeat(events, windowMs, now);
    const previousWeight = rawWeight(events, rangeStart - windowMs, rangeStart);
    const currentRawWeight = rawWeight(events, rangeStart, now);
    totalCurrentWeight += currentRawWeight;
    totalPreviousWeight += previousWeight;

    const postsInWindow = [];
    const sentiment = { positive: 0, neutral: 0, negative: 0 };
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let topItem = null;

    for (const post of postsAll) {
      if (post.createdAt < rangeStart || post.createdAt > now) continue;
      postsInWindow.push(post);
      likes += post.likeCount || 0;
      comments += post.commentCount || 0;
      shares += post.shareCount || 0;
      if (post.source === 'live') livePostsInWindow += 1;
      if (post.sentiment === 'pos') sentiment.positive += 1;
      else if (post.sentiment === 'neg') sentiment.negative += 1;
      else sentiment.neutral += 1;

      const weight = postWeightOf(dataset.eventsByPost, post.id, rangeStart, now);
      if (!topItem || weight > topItem.weight || (weight === topItem.weight && post.createdAt > topItem.post.createdAt)) {
        topItem = { post, weight };
      }

      const bucket = timeline[bucketIndexFor(post.createdAt, rangeStart, size, cfg.buckets)];
      bucket.total += 1;
      if (post.sentiment === 'neg') bucket.negative += 1;
      const zoneBucket = bucket.zones[zone.id];
      zoneBucket.posts += 1;
      if (post.sentiment === 'pos') zoneBucket.pos += 1;
      else if (post.sentiment === 'neg') zoneBucket.neg += 1;
      else zoneBucket.neu += 1;
    }

    for (const event of events) {
      if (event.at < rangeStart || event.at > now) continue;
      const bucket = timeline[bucketIndexFor(event.at, rangeStart, size, cfg.buckets)];
      bucket.zones[zone.id].weight += (BEHAVIOR_WEIGHT[event.type] ?? 0) * (event.count ?? 1);
    }

    const posts = postsInWindow.length;
    const negativeRatio = posts ? sentiment.negative / posts : 0;
    const hotTopic = hotspotTopic(postsInWindow, rangeStart, now + 1);
    const points = buildPoints(zone.id, {
      pos: sentiment.positive,
      neu: sentiment.neutral,
      neg: sentiment.negative
    }).map((point) => ({ ...point, sentiment: toApiSentiment(point.sentiment) }));

    zoneDrafts.push({
      id: zone.id,
      zoneId: zone.id,
      name: zone.name,
      short: zone.short,
      category: zone.category,
      kind: zone.kind,
      aliases: zone.aliases,
      order: zone.order,
      heatBaselineHint: zone.heatBaselineHint,
      geoCenter: zone.geoCenter,
      geoPolygon: zone.geoPolygon,
      center: zone.center,
      polygon: zone.polygon,
      bbox: zone.bbox,
      posts,
      likes,
      comments,
      shares,
      heat,
      band: heatBand(heat),
      rank: 0,
      delta: deltaPct(currentRawWeight, previousWeight),
      growthRate: growthRateOf(events, now),
      activeBuckets: 0,
      avgHeat: 0,
      sentiment,
      negativeRatio: Number(negativeRatio.toFixed(3)),
      hotTopic,
      hotspot: topItem
        ? {
            id: topItem.post.id,
            content: truncate(topItem.post.content, 48),
            emotion: toApiSentiment(topItem.post.sentiment),
            topic: topItem.post.topic || '校园动态',
            createdAt: toIso(topItem.post.createdAt)
          }
        : null,
      points,
      alert: null,
      trend: []
    });

    totalNegative += sentiment.negative;
  }

  // 时间片内按最大区块归一化热度，并标记最热区块、前二与片内预警
  for (const bucket of timeline) {
    let maxWeight = 0;
    for (const zone of TWIN_ZONES) {
      const weight = bucket.zones[zone.id].weight;
      if (weight > maxWeight) maxWeight = weight;
    }
    const rows = [];
    for (const zone of TWIN_ZONES) {
      const raw = bucket.zones[zone.id];
      const total = raw.posts;
      const negativeRatio = total ? raw.neg / total : 0;
      const heat = maxWeight > 0 ? Math.min(100, Math.round((raw.weight / maxWeight) * 100)) : 0;
      bucket.zones[zone.id] = {
        posts: total,
        heat,
        weight: Number(raw.weight.toFixed(2)),
        positive: raw.pos,
        neutral: raw.neu,
        negative: raw.neg,
        negativeRatio: Number(negativeRatio.toFixed(3))
      };
      rows.push({
        zoneId: zone.id,
        name: zone.name,
        weight: raw.weight,
        posts: total,
        negativeRatio
      });
    }
    rows.sort((a, b) => b.weight - a.weight || b.posts - a.posts);
    const top = rows.filter((row) => row.weight > 0).slice(0, 2);
    bucket.topZoneIds = top.map((row) => row.zoneId);
    bucket.hottestZoneId = top[0]?.zoneId ?? null;
    bucket.hottestZoneName = top[0]?.name ?? null;
    bucket.alert = top.some((row) => row.posts >= 2 && row.negativeRatio > NEGATIVE_RATIO_THRESHOLD);
  }

  // 补全区块趋势、均值与活跃片
  for (const zone of zoneDrafts) {
    const trend = timeline.map((bucket) => ({
      label: bucket.label,
      heat: bucket.zones[zone.id].heat,
      posts: bucket.zones[zone.id].posts,
      negative: bucket.zones[zone.id].negative,
      start: bucket.start,
      end: bucket.end
    }));
    zone.trend = trend;
    zone.activeBuckets = trend.filter((item) => item.posts > 0).length;
    zone.avgHeat = Math.round(trend.reduce((sum, item) => sum + item.heat, 0) / Math.max(1, trend.length));
  }

  // 排名：热度降序，同热度按讨论量降序
  const ranked = zoneDrafts.slice().sort((a, b) => b.heat - a.heat || b.posts - a.posts);
  ranked.forEach((zone, index) => {
    zone.rank = index + 1;
  });

  const alerts = checkAlerts(ranked);
  const alertByZone = new Map(alerts.map((alert) => [alert.zoneId, alert]));
  for (const zone of zoneDrafts) {
    zone.alert = alertByZone.get(zone.id) || null;
  }

  const marks = timeline.map((bucket) => {
    let topZone = TWIN_ZONES[0];
    let topHeat = -1;
    for (const zone of TWIN_ZONES) {
      const cell = bucket.zones[zone.id];
      if (cell.heat > topHeat || (cell.heat === topHeat && cell.posts > (bucket.zones[topZone.id]?.posts || 0))) {
        topHeat = cell.heat;
        topZone = zone;
      }
    }
    return {
      index: bucket.index,
      label: bucket.label,
      posts: bucket.total,
      negative: bucket.negative,
      zoneId: topZone.id,
      zoneName: topZone.name,
      heat: Math.max(0, topHeat),
      alert: bucket.alert
    };
  });

  const totalPosts = zoneDrafts.reduce((sum, zone) => sum + zone.posts, 0);
  const hottest = totalPosts > 0 ? ranked[0] : null;
  const hotZones = zoneDrafts.filter((zone) => zone.heat >= 60).length;
  const avgHeat = Math.round(zoneDrafts.reduce((sum, zone) => sum + zone.heat, 0) / Math.max(1, zoneDrafts.length));
  const peakMark = marks
    .slice()
    .sort((a, b) => b.heat - a.heat || b.posts - a.posts)
    .find((mark) => mark.posts > 0);

  const weightedPosts = [];
  for (const zone of TWIN_ZONES) {
    const events = dataset.eventsByZone.get(zone.id) || [];
    for (const post of dataset.postsByZone.get(zone.id) || []) {
      if (post.createdAt < rangeStart || post.createdAt > now) continue;
      weightedPosts.push({
        post,
        weight: postWeightOf(dataset.eventsByPost, post.id, rangeStart, now),
        zoneName: zone.name
      });
    }
  }
  weightedPosts.sort((a, b) => b.weight - a.weight || b.post.createdAt - a.post.createdAt);
  const events = weightedPosts.slice(0, 12).map(({ post, weight, zoneName }) => ({
    id: post.id,
    postId: post.id,
    zoneId: post.zoneId,
    zoneName,
    content: truncate(post.content, 64),
    sentiment: toApiSentiment(post.sentiment),
    topic: post.topic || '校园动态',
    score: Math.round(weight),
    likeCount: post.likeCount || 0,
    commentCount: post.commentCount || 0,
    createdAt: toIso(post.createdAt),
    at: post.createdAt,
    source: post.source
  }));

  const amapKey = (process.env.AMAP_JS_KEY || '').trim();
  const amapSecurityCode = (process.env.AMAP_SECURITY_CODE || '').trim();

  const overview = {
    generatedAt: toIso(now),
    now,
    window: windowKey,
    windows: TWIN_WINDOWS.map((key) => ({ key, label: WINDOWS[key].label, buckets: WINDOWS[key].buckets })),
    zoneCount: TWIN_ZONE_COUNT,
    map: {
      defaultMode: amapKey ? 'amap' : 'svg',
      amapKey,
      amapSecurityCode
    },
    summary: {
      posts: totalPosts,
      livePosts: livePostsInWindow,
      samplePosts: Math.max(0, totalPosts - livePostsInWindow),
      activeZones: zoneDrafts.filter((zone) => zone.posts > 0).length,
      zoneCount: TWIN_ZONE_COUNT,
      hottest: hottest ? { id: hottest.id, name: hottest.name, heat: hottest.heat } : null,
      negativeRatio: totalPosts ? Number((totalNegative / totalPosts).toFixed(3)) : 0,
      alerts: alerts.length,
      hotZones,
      avgHeat,
      delta: deltaPct(totalCurrentWeight, totalPreviousWeight),
      peak:
        totalPosts > 0 && peakMark
          ? { label: peakMark.label, heat: peakMark.heat, zoneName: peakMark.zoneName }
          : null
    },
    zones: ranked,
    timeline,
    marks,
    events,
    alerts,
    engine: engineStatus(),
    ai: aiStatus()
  };

  return { overview, dataset, now, rangeStart, cfg };
}

export function buildTwinOverview(windowKey) {
  const key = normalizeTwinWindow(windowKey);
  return buildOverviewInternal(key).overview;
}

/* ---------- 区块下钻 ---------- */

function buildProjection(zone, windowKey, cfg, nowIso, horizon, horizonLabel) {
  const result = project({
    samples: zone.trend.map((item) => item.heat),
    current: zone.heat,
    negativeRatio: zone.negativeRatio,
    horizon,
    bucketMinutes: cfg.bucketMinutes,
    growthRate: zone.growthRate
  });
  return {
    ...result,
    zoneId: zone.id,
    zoneName: zone.name,
    window: windowKey,
    horizon,
    horizonLabel,
    title: PROJECTION_LEVEL_TEXT[result.level] || result.level,
    estimated: true,
    negativeRatio: zone.negativeRatio,
    slope: result.inputs.slope,
    generatedAt: nowIso,
    modelVersion: PROJECTION_MODEL_VERSION
  };
}

export function getTwinZone(idOrName, windowKey) {
  const zoneConfig = findTwinZone(idOrName);
  if (!zoneConfig) return null;

  const key = normalizeTwinWindow(windowKey);
  const { overview, dataset, now, rangeStart, cfg } = buildOverviewInternal(key);
  const zone = overview.zones.find((item) => item.id === zoneConfig.id);
  if (!zone) return null;
  const nowIso = toIso(now);

  const zonePosts = (dataset.postsByZone.get(zoneConfig.id) || [])
    .filter((post) => post.createdAt >= rangeStart && post.createdAt <= now)
    .map((post) => ({
      post,
      weight: postWeightOf(dataset.eventsByPost, post.id, rangeStart, now)
    }))
    .sort((a, b) => b.weight - a.weight || b.post.createdAt - a.post.createdAt);

  const firstPost = zonePosts.reduce(
    (best, item) => (!best || item.post.createdAt < best.post.createdAt ? item : best),
    null
  );

  let remaining = zonePosts;
  if (remaining.length > DETAIL_POST_LIMIT) {
    remaining = remaining.slice(0, DETAIL_POST_LIMIT);
    if (firstPost && !remaining.some((item) => item.post.id === firstPost.post.id)) {
      remaining = [...remaining.slice(0, DETAIL_POST_LIMIT - 1), firstPost];
    }
  }

  const posts = remaining.map(({ post, weight }) => ({
    id: post.id,
    content: post.content,
    sentiment: toApiSentiment(post.sentiment),
    topic: post.topic || '校园动态',
    likeCount: post.likeCount || 0,
    commentCount: post.commentCount || 0,
    shareCount: post.shareCount || 0,
    score: Math.round(weight),
    createdAt: toIso(post.createdAt),
    isFirst: Boolean(firstPost && post.id === firstPost.post.id),
    source: post.source
  }));

  let listedAt = null;
  for (const bucket of overview.timeline) {
    if (bucket.topZoneIds.includes(zone.id)) {
      listedAt = bucket.start;
      break;
    }
  }

  let peakAt = null;
  let peakHeat = 0;
  for (const item of zone.trend) {
    if (item.heat >= peakHeat) {
      peakHeat = item.heat;
      peakAt = item.start;
    }
  }
  if (peakHeat <= 0) {
    peakHeat = 0;
    peakAt = null;
  }

  const projection = buildProjection(zone, key, cfg, nowIso, cfg.horizons[0], cfg.horizonLabels[0]);
  const projectionLong = buildProjection(zone, key, cfg, nowIso, cfg.horizons[1], cfg.horizonLabels[1]);

  const lastRecord = latestProjectionFor(zone.id);
  if (!lastRecord || now - (lastRecord.recordedAtMs || 0) > PROJECTION_LOG_THROTTLE_MS) {
    const record = addProjectionRecord({
      ...projection,
      zoneId: zone.id,
      zoneName: zone.name,
      window: key,
      horizon: cfg.horizons[0],
      horizonLabel: cfg.horizonLabels[0]
    });
    projection.id = record.id;
    projection.recordedAt = record.recordedAt;
  } else {
    projection.id = lastRecord.id;
    projection.recordedAt = lastRecord.recordedAt;
  }

  return {
    generatedAt: overview.generatedAt,
    window: key,
    zoneCount: TWIN_ZONE_COUNT,
    zone: {
      ...zone,
      firstAt: firstPost ? toIso(firstPost.post.createdAt) : null,
      listedAt,
      peakAt,
      peakHeat,
      projection,
      projectionLong
    },
    posts,
    projectionHistory: projectionHistoryFor(zone.id, 5),
    summary: overview.summary,
    windows: overview.windows,
    map: overview.map,
    engine: overview.engine,
    ai: overview.ai
  };
}

/* 供测试脚本复核内部口径 */
export function twinDebugInfo() {
  return {
    zoneCount: TWIN_ZONE_COUNT,
    windows: TWIN_WINDOWS,
    projectionModel: PROJECTION_MODEL_VERSION,
    zoneNames: TWIN_ZONES.map((zone) => zone.name)
  };
}
