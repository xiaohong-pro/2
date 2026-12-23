/**
 * 三模块统一数据口径：热榜（rankings）、舆情分析（opinion）、数字孪生（twin）。
 *
 * 约定：
 * - 只统计 posts.status = 'published' 的动态；
 * - 窗口固定 30m / 24h / 7d，时间对齐方式与舆情分析一致；
 * - 互动口径取窗口内「已发布动态」的累计 like_count / comment_count / share_count；
 * - 加权互动 baseWeight = 3 + 赞 + 3×评 + 5×转；30m 窗口按 30 分钟半衰期衰减；
 * - 区块热度按同一窗口最高区块归一化到 0–100，最高区块恒为 100；
 * - 时间锚点对齐到分钟，保证同一分钟内三个模块得到完全一致的热度数字。
 */
import { db } from './db.js';
import { engineStatus, hotnessBatch, extractKeywords } from './engine.js';
import { findTwinZone } from './twin-zones.js';

export const INSIGHT_WINDOWS = {
  '30m': {
    key: '30m',
    ms: 30 * 60 * 1000,
    buckets: 6,
    label: '近 30 分钟',
    short: '30 分钟',
    windowHours: 0.5,
    bucketMinutes: 5
  },
  '24h': {
    key: '24h',
    ms: 24 * 3600 * 1000,
    buckets: 24,
    label: '近 24 小时',
    short: '24 小时',
    windowHours: 24,
    bucketMinutes: 60
  },
  '7d': {
    key: '7d',
    ms: 7 * 24 * 3600 * 1000,
    buckets: 7,
    label: '近 7 天',
    short: '7 天',
    windowHours: 168,
    bucketMinutes: 1440
  }
};

export const INSIGHT_WINDOW_KEYS = Object.keys(INSIGHT_WINDOWS);
export const normalizeInsightWindow = (value) => (String(value || '') in INSIGHT_WINDOWS ? String(value) : '24h');

const BASE_ZONES = [
  { id: 'dorm', name: '宿舍区', short: '宿舍' },
  { id: 'teach', name: '教学楼 A', short: '教学' },
  { id: 'library', name: '图书馆', short: '图书馆' },
  { id: 'canteen', name: '第三食堂', short: '食堂' },
  { id: 'field', name: '操场', short: '操场' }
];

// 五区块 → 孪生 51 栋中的代表楼栋；与 twin-zones.js 的 LEGACY_ZONE_MAP 一致
export const INSIGHT_ZONES = BASE_ZONES.map((zone) => {
  const target = findTwinZone(zone.id);
  return {
    ...zone,
    twinZoneId: target?.id || zone.id,
    twinZoneName: target?.name || zone.name
  };
});

const ZONE_BY_ID = new Map(INSIGHT_ZONES.map((zone) => [zone.id, zone]));
const ZONE_BY_NAME = new Map(INSIGHT_ZONES.map((zone) => [zone.name, zone]));
const TWIN_TO_INSIGHT = new Map(INSIGHT_ZONES.map((zone) => [zone.twinZoneId, zone]));

export const insightTwinZoneOf = (zoneId) => ZONE_BY_ID.get(zoneId) || INSIGHT_ZONES[0];

export function insightZoneIdOf(value) {
  const text = String(value || '');
  return ZONE_BY_ID.get(text)?.id || ZONE_BY_NAME.get(text)?.id || 'dorm';
}

export function normalizeInsightZone(value) {
  if (!value || value === 'all') return 'all';
  const text = String(value);
  const zone = ZONE_BY_ID.get(text) || ZONE_BY_NAME.get(text);
  return zone ? zone.id : 'all';
}

/** 孪生楼栋 → 舆情五区块（代表楼栋可反查） */
export function insightZoneOfTwin(twinZoneId) {
  return TWIN_TO_INSIGHT.get(twinZoneId) || null;
}

/** 生成从任意模块跳转到孪生沙盘并定位楼栋/话题/窗口的深链 */
export function buildInsightTwinHref(zoneId, topic = '', windowKey = '24h') {
  const zone = insightTwinZoneOf(zoneId);
  const params = new URLSearchParams();
  params.set('zone', zone.twinZoneId);
  if (topic) params.set('topic', String(topic));
  params.set('window', normalizeInsightWindow(windowKey));
  return `#twin?${params.toString()}`;
}

/** 生成从任意模块跳转到热榜并定位话题/窗口的深链 */
export function buildInsightRankingsHref(topic = '', windowKey = '24h') {
  const params = new URLSearchParams();
  if (topic) params.set('topic', String(topic));
  params.set('window', normalizeInsightWindow(windowKey));
  return `#rankings?${params.toString()}`;
}

/** 生成从任意模块跳转到舆情分析并定位区块/窗口的深链 */
export function buildInsightAnalyticsHref(zoneId = 'all', windowKey = '24h', topic = '') {
  const params = new URLSearchParams();
  if (zoneId && zoneId !== 'all') params.set('zone', normalizeInsightZone(zoneId));
  if (topic) params.set('topic', String(topic));
  params.set('window', normalizeInsightWindow(windowKey));
  return `#analytics?${params.toString()}`;
}

/** 时间锚点对齐到分钟；三个模块共用，避免毫秒级时间差造成 30m 热度漂移 */
export const insightHeatAnchor = (now = Date.now()) => Math.floor(now / 60_000) * 60_000;

/** 与舆情分析一致的窗口对齐：30m 对齐 5 分钟、24h 对齐整点、7d 对齐自然日。 */
export function insightWindowRange(windowKey, now = Date.now()) {
  const key = normalizeInsightWindow(windowKey);
  const cfg = INSIGHT_WINDOWS[key];
  const bucketMs = cfg.ms / cfg.buckets;
  let start;
  if (key === '30m') {
    start = Math.floor(now / bucketMs) * bucketMs - (cfg.buckets - 1) * bucketMs;
  } else if (key === '24h') {
    const date = new Date(now);
    date.setMinutes(0, 0, 0);
    start = date.getTime() - (cfg.buckets - 1) * bucketMs;
  } else {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    start = date.getTime() - (cfg.buckets - 1) * bucketMs;
  }
  return {
    start,
    end: start + cfg.buckets * bucketMs,
    prevStart: start - cfg.ms,
    prevEnd: start,
    bucketMs,
    now
  };
}

export const insightBucketKey = (windowKey, now = Date.now()) => {
  const key = normalizeInsightWindow(windowKey);
  const cfg = INSIGHT_WINDOWS[key];
  return Math.floor(insightHeatAnchor(now) / (cfg.ms / cfg.buckets));
};

export const insightIso = (ms) => new Date(ms).toISOString();

export const insightNum = (value) => Number(value || 0);

export function insightRound(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

/** 与舆情分析原口径一致的基础加权互动量 */
export const insightBaseWeight = (row) =>
  3 + insightNum(row.like_count) + 3 * insightNum(row.comment_count) + 5 * insightNum(row.share_count);

/** 30m 窗口按 30 分钟半衰期衰减，其余窗口不衰减 */
export function insightHeatWeight(row, windowKey, now) {
  const base = insightBaseWeight(row);
  if (normalizeInsightWindow(windowKey) !== '30m') return base;
  const ageMinutes = Math.max(0, (now - new Date(row.created_at).getTime()) / 60_000);
  return base * 0.5 ** (ageMinutes / 30);
}

/** 环比：百分比保留 1 位小数；上期为 0 且本期有值返回 null（新增） */
export function insightRingDelta(current, previous) {
  if (previous > 0) return Math.round(((current - previous) / previous) * 1000) / 10;
  if (current > 0) return null;
  return 0;
}

export const insightEmotionOf = (row) =>
  row.emotion === 'positive' || row.emotion === 'negative' ? row.emotion : 'neutral';

export const INSIGHT_POST_COLUMNS = `id, user_id, content, zone, like_count, comment_count, share_count,
  emotion, emotion_score, emotion_source, cpp_emotion, ai_sentiment, ai_score, ai_confidence,
  ai_irony, ai_topic, ai_intent, risk_level, risk_score, created_at`;

/** 统一读取窗口内「已发布」动态；区间左闭右开 */
export function loadInsightRows(startMs, endMs) {
  return db
    .prepare(
      `SELECT ${INSIGHT_POST_COLUMNS} FROM posts
       WHERE status = 'published' AND created_at >= ? AND created_at < ?
       ORDER BY created_at ASC`
    )
    .all(insightIso(startMs), insightIso(endMs));
}

/** 统一计算窗口内 totals 与五区块统计（同步，热榜/舆情/孪生共用） */
export function computeInsightCore(rows, prevRows, windowKey, now, range) {
  const window = normalizeInsightWindow(windowKey);

  const totals = {
    posts: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    interactions: 0,
    positive: 0,
    neutral: 0,
    negative: 0,
    weighted: 0,
    baseWeighted: 0
  };

  const aggregates = new Map(
    INSIGHT_ZONES.map((zone) => [
      zone.id,
      { posts: 0, likes: 0, comments: 0, shares: 0, negative: 0, positive: 0, neutral: 0, heatSum: 0, baseSum: 0 }
    ])
  );

  rows.forEach((row) => {
    const zoneId = insightZoneIdOf(row.zone);
    const item = aggregates.get(zoneId);
    const emotion = insightEmotionOf(row);
    const likes = insightNum(row.like_count);
    const comments = insightNum(row.comment_count);
    const shares = insightNum(row.share_count);
    const base = insightBaseWeight(row);
    const heat = insightHeatWeight(row, window, now);

    item.posts += 1;
    item.likes += likes;
    item.comments += comments;
    item.shares += shares;
    item.heatSum += heat;
    item.baseSum += base;
    item[emotion] += 1;

    totals.posts += 1;
    totals.likes += likes;
    totals.comments += comments;
    totals.shares += shares;
    totals.weighted += heat;
    totals.baseWeighted += base;
    totals[emotion] += 1;
  });
  totals.interactions = totals.likes + totals.comments;
  totals.weighted = insightRound(totals.weighted, 1);
  totals.baseWeighted = insightRound(totals.baseWeighted, 1);

  const previousBase = new Map(INSIGHT_ZONES.map((zone) => [zone.id, 0]));
  (prevRows || []).forEach((row) => {
    const zoneId = insightZoneIdOf(row.zone);
    previousBase.set(zoneId, (previousBase.get(zoneId) || 0) + insightBaseWeight(row));
  });

  const maxHeat = Math.max(0, ...[...aggregates.values()].map((item) => item.heatSum));
  const zones = INSIGHT_ZONES.map((zone) => {
    const item = aggregates.get(zone.id);
    const previous = previousBase.get(zone.id) || 0;
    return {
      id: zone.id,
      name: zone.name,
      short: zone.short,
      twinZoneId: zone.twinZoneId,
      twinZoneName: zone.twinZoneName,
      posts: item.posts,
      likes: item.likes,
      comments: item.comments,
      shares: item.shares,
      interactions: item.likes + item.comments,
      negative: item.negative,
      positive: item.positive,
      neutral: item.neutral,
      negativeRatio: item.posts ? insightRound(item.negative / item.posts, 3) : 0,
      weighted: insightRound(item.heatSum, 1),
      heat: maxHeat > 0 ? Math.round((item.heatSum / maxHeat) * 100) : 0,
      delta: insightRingDelta(item.baseSum, previous),
      rank: 0,
      alert: false,
      twinHref: buildInsightTwinHref(zone.id, '', window),
      rankingsHref: buildInsightRankingsHref('', window)
    };
  })
    .sort((a, b) => b.heat - a.heat || b.weighted - a.weighted || b.posts - a.posts)
    .map((zone, index) => {
      const ranked = { ...zone, rank: index + 1 };
      ranked.alert = ranked.rank <= 2 && ranked.posts >= 2 && ranked.negativeRatio > 0.2;
      return ranked;
    });

  return { totals, zones };
}

/* ---------- 话题抽取 ---------- */

const TOPIC_STOPWORDS = new Set([
  '已经', '晚上', '早上', '上午', '中午', '下午', '今天', '昨天', '明天', '现在', '当时', '最近',
  '比上', '位置', '时候', '感觉', '真的', '可以', '什么', '怎么', '没有', '知道', '看到', '发现',
  '希望', '能不能', '有没有', '是不是', '这个', '那个', '这些', '那些', '我们', '他们', '她们',
  '自己', '一个', '一下', '就是', '不是', '还是', '但是', '因为', '所以', '如果', '然后', '而且',
  '还有', '同学', '学校', '大家', '有点', '一起', '以后', '之前', '之后', '到底', '好像', '可能',
  '应该', '需要', '进行', '关于', '对于', '比较', '非常', '特别', '一直', '一些', '很多', '不少'
]);

export const isNoiseInsightTopic = (word) =>
  !word || TOPIC_STOPWORDS.has(word) || /^[的了呢吗啊吧呀哦嗯哈]+$/.test(word);

/** 引擎离线时的轻量降级：抽取出现 ≥2 次的 2–4 字中文片段 */
function fallbackKeywords(rows) {
  const counts = new Map();
  for (const row of rows) {
    const text = String(row.content || '');
    const chunks = text.match(/[\u4e00-\u9fa5]{2,8}/g) || [];
    for (const chunk of chunks) {
      for (let len = 2; len <= 4; len += 1) {
        for (let i = 0; i + len <= chunk.length; i += 1) {
          const word = chunk.slice(i, i + len);
          if (isNoiseInsightTopic(word)) continue;
          counts.set(word, (counts.get(word) || 0) + 1);
        }
      }
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([word, count]) => ({ word, count }));
}

async function scoreInsightRows(rows, windowKey, now) {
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
    ...row,
    score: Number(scores ? scores[index] ?? insightBaseWeight(row) : insightBaseWeight(row)),
    weighted: insightRound(insightBaseWeight(row), 1),
    heatWeighted: insightRound(insightHeatWeight(row, windowKey, now), 2),
    zoneId: insightZoneIdOf(row.zone),
    emotion: insightEmotionOf(row)
  }));
}

function buildTopics(scoredRows, keywords, windowKey, now) {
  const draft = [];
  const seen = new Set();
  for (const item of keywords || []) {
    const word = String(item?.word || '').trim();
    if (!word || seen.has(word) || isNoiseInsightTopic(word)) continue;
    seen.add(word);

    const matched = scoredRows.filter((row) => String(row.content || '').includes(word));
    if (matched.length < 2) continue;

    const likes = matched.reduce((sum, row) => sum + insightNum(row.like_count), 0);
    const comments = matched.reduce((sum, row) => sum + insightNum(row.comment_count), 0);
    const shares = matched.reduce((sum, row) => sum + insightNum(row.share_count), 0);
    const negative = matched.filter((row) => row.emotion === 'negative').length;
    const positive = matched.filter((row) => row.emotion === 'positive').length;
    const neutral = matched.length - negative - positive;
    const weightedRaw = matched.reduce((sum, row) => sum + insightHeatWeight(row, windowKey, now), 0);
    const engineSum = matched.reduce((sum, row) => sum + insightNum(row.score), 0);
    const zoneCounter = new Map();
    for (const row of matched) {
      const itemZone = zoneCounter.get(row.zoneId) || { count: 0, weight: 0 };
      itemZone.count += 1;
      itemZone.weight += insightBaseWeight(row);
      zoneCounter.set(row.zoneId, itemZone);
    }
    const [dominantZoneId] = [...zoneCounter.entries()]
      .sort((a, b) => b[1].count - a[1].count || b[1].weight - a[1].weight)
      .map(([id]) => id);
    const zoneId = dominantZoneId || scoredRows[0]?.zoneId || 'dorm';
    const zone = insightTwinZoneOf(zoneId);
    const top = [...matched].sort(
      (a, b) => insightBaseWeight(b) - insightBaseWeight(a) || new Date(b.created_at) - new Date(a.created_at)
    )[0];

    draft.push({
      word,
      posts: matched.length,
      likes,
      comments,
      shares,
      interactions: likes + comments,
      negative,
      positive,
      neutral,
      negativeRatio: insightRound(negative / matched.length, 3),
      weightedRaw,
      weighted: insightRound(weightedRaw, 1),
      score: insightRound(engineSum, 1),
      lastAt: matched[matched.length - 1]?.created_at || '',
      zone: zoneId,
      zoneName: zone.name,
      twinZoneId: zone.twinZoneId,
      twinZoneName: zone.twinZoneName,
      twinHref: buildInsightTwinHref(zoneId, word, windowKey),
      analyticsHref: buildInsightAnalyticsHref(zoneId, windowKey, word),
      topPost: top
        ? {
            id: top.id,
            content: top.content,
            zone: top.zone,
            zoneName: zone.name,
            emotion: top.emotion,
            createdAt: top.created_at
          }
        : null
    });
  }

  draft.sort((a, b) => b.weightedRaw - a.weightedRaw || b.posts - a.posts || b.score - a.score);
  const top = draft.slice(0, 8);
  const maxWeighted = Math.max(0, ...top.map((item) => item.weightedRaw));
  return top.map((item, index) => {
    const { weightedRaw, ...rest } = item;
    return {
      ...rest,
      rank: index + 1,
      heat: maxWeighted > 0 ? Math.max(1, Math.round((weightedRaw / maxWeighted) * 1000) / 10) : 0
    };
  });
}

/**
 * 构建统一快照（热榜/舆情/孪生/热点共用的唯一统计源）。
 * includeRows=true 时额外返回已计算引擎分数的明细行，供热点事件算法复用。
 */
export async function buildInsightSnapshot(windowKey, options = {}) {
  const window = normalizeInsightWindow(windowKey);
  const cfg = INSIGHT_WINDOWS[window];
  const actualNow = options.now ?? Date.now();
  const now = insightHeatAnchor(actualNow);
  const range = insightWindowRange(window, now);
  const rows = loadInsightRows(range.start, range.end);
  const prevRows = loadInsightRows(range.prevStart, range.prevEnd);
  const core = computeInsightCore(rows, prevRows, window, now, range);
  const scoredRows = await scoreInsightRows(rows, window, now);

  let keywords = null;
  try {
    keywords = await extractKeywords(scoredRows.map((row) => String(row.content || '').slice(0, 200)));
  } catch {
    keywords = null;
  }
  if (!Array.isArray(keywords) || keywords.length === 0) keywords = fallbackKeywords(scoredRows);

  const topics = buildTopics(scoredRows, keywords, window, now);
  const hotPosts = [...scoredRows]
    .sort(
      (a, b) =>
        b.score - a.score ||
        insightBaseWeight(b) - insightBaseWeight(a) ||
        new Date(b.created_at) - new Date(a.created_at)
    )
    .slice(0, 10)
    .map((row) => ({
      id: row.id,
      content: row.content,
      zone: row.zone,
      zoneId: row.zoneId,
      emotion: row.emotion,
      likeCount: insightNum(row.like_count),
      commentCount: insightNum(row.comment_count),
      shareCount: insightNum(row.share_count),
      createdAt: row.created_at,
      score: insightRound(row.score, 2),
      weighted: insightRound(insightBaseWeight(row), 1)
    }));

  const totals = {
    ...core.totals,
    topics: topics.length
  };

  const snapshot = {
    window,
    windowHours: cfg.windowHours,
    label: cfg.label,
    generatedAt: insightIso(actualNow),
    generatedAtMs: now,
    buckets: cfg.buckets,
    bucketMs: range.bucketMs,
    range: {
      start: insightIso(range.start),
      end: insightIso(range.end),
      startMs: range.start,
      endMs: range.end,
      prevStartMs: range.prevStart,
      prevEndMs: range.prevEnd
    },
    totals,
    zones: core.zones,
    allZones: core.zones,
    topics,
    hotPosts,
    keywords: (keywords || []).map((item) => String(item?.word || '')).filter(Boolean),
    engine: engineStatus()
  };

  if (options.includeRows) snapshot.rows = scoredRows;
  return snapshot;
}