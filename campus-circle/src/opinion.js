import { db } from './db.js';
import { engineStatus } from './engine.js';
import { buildTwinOverview, getTwinZone, normalizeTwinWindow } from './twin.js';
import {
  INSIGHT_WINDOWS,
  INSIGHT_WINDOW_KEYS,
  INSIGHT_ZONES,
  INSIGHT_POST_COLUMNS,
  buildInsightAnalyticsHref,
  buildInsightRankingsHref,
  buildInsightSnapshot,
  buildInsightTwinHref,
  insightBaseWeight,
  insightEmotionOf,
  insightHeatAnchor,
  insightHeatWeight,
  insightIso,
  insightNum,
  insightRingDelta,
  insightRound,
  insightWindowRange,
  insightZoneIdOf,
  isNoiseInsightTopic,
  normalizeInsightWindow,
  normalizeInsightZone
} from './insight-core.js';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

// 校园舆情分析模块（PRD 5.2 / SRS-F-001~013）
// 技术约定：Node ESM + C++ 引擎 + SQLite 单库，零第三方依赖，不新增进程与端口。
// 能力：数据统计（KPI/环比/趋势/区域排行）、情绪分析（分布/区域对比/待关注）、
//       热点挖掘（双阈值 + 冷却合并/榜单）、区块下钻、行为事件入队、CSV 异步导出。

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exportDir = join(root, 'data', 'opinion-exports');
mkdirSync(exportDir, { recursive: true });

db.exec(`
  CREATE TABLE IF NOT EXISTS opinion_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id      TEXT NOT NULL UNIQUE,
    post_id       INTEGER,
    zone          TEXT NOT NULL,
    user_id       TEXT NOT NULL DEFAULT '',
    behavior_type TEXT NOT NULL,
    event_ts      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_opinion_events_window ON opinion_events(behavior_type, event_ts);
  CREATE INDEX IF NOT EXISTS idx_opinion_events_user ON opinion_events(user_id, event_ts);

  CREATE TABLE IF NOT EXISTS opinion_exports (
    id          TEXT PRIMARY KEY,
    window_key  TEXT NOT NULL,
    zone        TEXT NOT NULL DEFAULT 'all',
    status      TEXT NOT NULL DEFAULT 'RUNNING',
    rows        INTEGER NOT NULL DEFAULT 0,
    file        TEXT NOT NULL DEFAULT '',
    error       TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    finished_at TEXT
  );
`);

/** 统计窗口固定 30m / 24h / 7d，与热榜、数字孪生共用窗口定义。非法值回退 24h。 */
const WINDOWS = INSIGHT_WINDOWS;

export const OPINION_WINDOWS = INSIGHT_WINDOW_KEYS;
export const normalizeOpinionWindow = normalizeInsightWindow;

// 舆情分析沿用全局五区块；数字孪生 v2 使用 51 个楼栋级区块，
// 通过代表楼栋映射（宿舍区→松苑宿舍楼、教学楼 A→博学楼1号楼、第三食堂→第三食堂（梅苑餐厅）等）联动定位。
export const OPINION_ZONES = INSIGHT_ZONES;

const ZONE_BY_NAME = new Map(OPINION_ZONES.map((zone) => [zone.name, zone]));
const ZONE_BY_ID = new Map(OPINION_ZONES.map((zone) => [zone.id, zone]));
const twinZoneOf = (zoneId) => ZONE_BY_ID.get(zoneId) || OPINION_ZONES[0];

/** 生成从舆情分析板块跳转到孪生沙盘并定位到对应楼栋/事件的深链 */
export const buildTwinHref = buildInsightTwinHref;
const zoneIdOf = insightZoneIdOf;

export const normalizeZoneFilter = normalizeInsightZone;

const RISK_ORDER = { high: 3, medium: 2, low: 1, none: 0 };
const RISK_ACTION = {
  L1: '无需处理，可作为正面素材',
  L2: '关注，准备统一口径',
  L3: '预警，通知对应部门',
  L4: '立即处置并上报'
};
const RISK_TO_RULE = { none: 'L1', low: 'L2', medium: 'L3', high: 'L4' };
const ATTENTION_RANK = { L4: 4, L3: 3, L2: 2, L1: 1 };
const BEHAVIORS = new Set(['view', 'repost', 'favorite', 'like', 'comment']);
const isNoiseTopic = isNoiseInsightTopic;

const iso = insightIso;
const num = insightNum;
const round = insightRound;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const all = (sql, ...params) => db.prepare(sql).all(...params);
const one = (sql, ...params) => db.prepare(sql).get(...params);
const count = (sql, ...params) => one(sql, ...params)?.n || 0;

const pad = (value) => String(value).padStart(2, '0');

function bucketLabel(stamp, windowKey) {
  const date = new Date(stamp);
  if (windowKey === '7d') return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (windowKey === '24h') return `${pad(date.getHours())}:00`;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const windowRange = insightWindowRange;
const baseWeight = insightBaseWeight;
const heatWeight = insightHeatWeight;
const ringDelta = insightRingDelta;

const POST_COLUMNS = INSIGHT_POST_COLUMNS;

function fetchPosts(startMs, endMs, zoneFilter = 'all') {
  const params = [iso(startMs), iso(endMs)];
  let sql = `SELECT ${POST_COLUMNS} FROM posts
             WHERE status = 'published' AND created_at >= ? AND created_at < ?`;
  if (zoneFilter && zoneFilter !== 'all') {
    const zone = ZONE_BY_ID.get(zoneFilter);
    if (zone) {
      sql += ' AND zone = ?';
      params.push(zone.name);
    }
  }
  sql += ' ORDER BY created_at ASC';
  return all(sql, ...params);
}

/** 行为事件入队（幂等键 event_id），供浏览量、转发量等去重统计使用。 */
export function recordEvent(event) {
  if (!event || !event.eventId || !event.behaviorType) {
    throw Object.assign(new Error('eventId / behaviorType 不可为空'), { status: 400 });
  }
  const behaviorType = String(event.behaviorType).trim();
  if (!BEHAVIORS.has(behaviorType)) {
    throw Object.assign(new Error('behaviorType 仅支持 view / repost / favorite / like / comment'), { status: 400 });
  }
  const zone = ZONE_BY_ID.get(String(event.zone || '')) || ZONE_BY_NAME.get(String(event.zone || ''));
  if (!zone) {
    throw Object.assign(new Error('zone 不在区块字典内'), { status: 400 });
  }
  let timestamp = new Date().toISOString();
  if (event.eventTs !== undefined && event.eventTs !== null) {
    const parsed = new Date(typeof event.eventTs === 'number' ? event.eventTs : event.eventTs);
    if (Number.isNaN(parsed.getTime())) {
      throw Object.assign(new Error('eventTs 不是合法时间'), { status: 400 });
    }
    timestamp = parsed.toISOString();
  }
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO opinion_events
       (event_id, post_id, zone, user_id, behavior_type, event_ts) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      String(event.eventId),
      event.postId ? Number(event.postId) : null,
      zone.name,
      String(event.userId || ''),
      behaviorType,
      timestamp
    );
  return { accepted: info.changes > 0, eventId: String(event.eventId) };
}

/** 同一用户 withinMs 内只计一次（浏览 10 分钟、转发 24 小时）。 */
function dedupeByUser(rows, withinMs) {
  const last = new Map();
  let total = 0;
  for (const row of rows) {
    const key = row.user_id || `anon-${row.id}`;
    const time = new Date(row.event_ts).getTime();
    const previous = last.get(key);
    if (previous === undefined || time - previous >= withinMs) {
      last.set(key, time);
      total += 1;
    }
  }
  return total;
}

function eventCount(behavior, startMs, endMs, withinMs) {
  const rows = all(
    `SELECT id, user_id, event_ts FROM opinion_events
     WHERE behavior_type = ? AND event_ts >= ? AND event_ts < ?
     ORDER BY event_ts ASC, id ASC`,
    behavior,
    iso(startMs),
    iso(endMs)
  );
  return dedupeByUser(rows, withinMs);
}

/** SRS-F-001/002：KPI、环比、分时趋势、区块排行。热度同窗口归一，最热区块恒为 100。 */
export async function getOverview(windowKey, zoneValue) {
  const window = normalizeOpinionWindow(windowKey);
  const config = WINDOWS[window];
  const focus = normalizeZoneFilter(zoneValue);
  const anchor = insightHeatAnchor(Date.now());
  const range = windowRange(window, anchor);
  // 与热榜、数字孪生共用同一份窗口统计（发布量、互动量、区块热度完全一致）
  const snapshot = await buildInsightSnapshot(window, { now: anchor });

  // ---- KPI（全局口径，不随区域筛选变化）----
  const published = snapshot.totals.posts;
  const publishedPrevious = count(
    "SELECT COUNT(*) AS n FROM posts WHERE status='published' AND created_at >= ? AND created_at < ?",
    iso(range.prevStart),
    iso(range.prevEnd)
  );
  const likes = snapshot.totals.likes;
  const likesPrevious = count(
    'SELECT COUNT(*) AS n FROM likes WHERE created_at >= ? AND created_at < ?',
    iso(range.prevStart),
    iso(range.prevEnd)
  );
  const comments = snapshot.totals.comments;
  const commentsPrevious = count(
    "SELECT COUNT(*) AS n FROM comments WHERE status='published' AND created_at >= ? AND created_at < ?",
    iso(range.prevStart),
    iso(range.prevEnd)
  );
  const views = eventCount('view', range.start, range.end, 10 * 60 * 1000);
  const viewsPrevious = eventCount('view', range.prevStart, range.prevEnd, 10 * 60 * 1000);
  const reposts = eventCount('repost', range.start, range.end, 24 * 3600 * 1000);
  const repostsPrevious = eventCount('repost', range.prevStart, range.prevEnd, 24 * 3600 * 1000);

  const kpi = [
    { key: 'posts', name: '发布量', value: published, previous: publishedPrevious, delta: ringDelta(published, publishedPrevious), hint: '窗口内已发布动态' },
    { key: 'views', name: '浏览量', value: views, previous: viewsPrevious, delta: ringDelta(views, viewsPrevious), hint: '同一用户 10 分钟内去重' },
    { key: 'interactions', name: '互动量', value: snapshot.totals.interactions, previous: likesPrevious + commentsPrevious, delta: ringDelta(snapshot.totals.interactions, likesPrevious + commentsPrevious), hint: '窗口内动态的点赞 + 评论' },
    { key: 'reposts', name: '转发量', value: reposts, previous: repostsPrevious, delta: ringDelta(reposts, repostsPrevious), hint: '同一用户 24 小时内去重' }
  ];

  // ---- 分时趋势（受区域筛选影响）----
  const trend = Array.from({ length: config.buckets }, (_, index) => {
    const stamp = range.start + index * range.bucketMs;
    return {
      index,
      start: iso(stamp),
      end: iso(stamp + range.bucketMs),
      label: bucketLabel(stamp, window),
      posts: 0,
      likes: 0,
      comments: 0,
      interactions: 0,
      negative: 0,
      positive: 0,
      neutral: 0
    };
  });

  const focusPosts = fetchPosts(range.start, range.end, focus);
  const bucketIndex = (time) => {
    const index = Math.floor((new Date(time).getTime() - range.start) / range.bucketMs);
    return index >= 0 && index < config.buckets ? index : -1;
  };
  focusPosts.forEach((row) => {
    const index = bucketIndex(row.created_at);
    if (index < 0) return;
    const bucket = trend[index];
    bucket.posts += 1;
    const emotion = row.emotion === 'positive' || row.emotion === 'negative' ? row.emotion : 'neutral';
    bucket[emotion] += 1;
  });

  const likeRows = focus === 'all'
    ? all('SELECT created_at FROM likes WHERE created_at >= ? AND created_at < ?', iso(range.start), iso(range.end))
    : all(
        `SELECT l.created_at FROM likes l JOIN posts p ON p.id = l.post_id
         WHERE p.zone = ? AND l.created_at >= ? AND l.created_at < ?`,
        ZONE_BY_ID.get(focus).name,
        iso(range.start),
        iso(range.end)
      );
  likeRows.forEach((row) => {
    const index = bucketIndex(row.created_at);
    if (index < 0) return;
    trend[index].likes += 1;
    trend[index].interactions += 1;
  });

  const commentRows = focus === 'all'
    ? all(
        "SELECT created_at FROM comments WHERE status='published' AND created_at >= ? AND created_at < ?",
        iso(range.start),
        iso(range.end)
      )
    : all(
        `SELECT c.created_at FROM comments c JOIN posts p ON p.id = c.post_id
         WHERE c.status='published' AND p.zone = ? AND c.created_at >= ? AND c.created_at < ?`,
        ZONE_BY_ID.get(focus).name,
        iso(range.start),
        iso(range.end)
      );
  commentRows.forEach((row) => {
    const index = bucketIndex(row.created_at);
    if (index < 0) return;
    trend[index].comments += 1;
    trend[index].interactions += 1;
  });

  const peakBucket = trend.reduce(
    (best, bucket) => (bucket.posts > (best?.posts ?? 0) ? bucket : best),
    null
  );

  // ---- 区块排行：直接复用统一快照（与热榜、孪生同源同口径）----
  const zones = snapshot.zones.map((zone) => ({
    ...zone,
    analyticsHref: buildInsightAnalyticsHref(zone.id, window),
    rankingsHref: buildInsightRankingsHref('', window)
  }));

  const visibleZones = focus === 'all' ? zones : zones.filter((zone) => zone.id === focus);

  return {
    window,
    label: config.label,
    generatedAt: snapshot.generatedAt,
    dataDelayNote: '数据延迟 12s',
    buckets: config.buckets,
    bucketMs: range.bucketMs,
    focusZone: focus,
    windows: OPINION_WINDOWS.map((key) => ({ key, label: WINDOWS[key].short })),
    kpi,
    totals: {
      posts: snapshot.totals.posts,
      likes: snapshot.totals.likes,
      comments: snapshot.totals.comments,
      shares: snapshot.totals.shares,
      interactions: snapshot.totals.interactions,
      views,
      reposts,
      negative: snapshot.totals.negative,
      positive: snapshot.totals.positive,
      neutral: snapshot.totals.neutral,
      weighted: snapshot.totals.weighted,
      topics: snapshot.totals.topics
    },
    peak: peakBucket && peakBucket.posts > 0
      ? { label: peakBucket.label, posts: peakBucket.posts, negative: peakBucket.negative }
      : null,
    trend,
    zones: visibleZones,
    allZones: zones
  };
}

function velocityOf(row, now) {
  const ageHours = Math.max(0.5, (now - new Date(row.created_at).getTime()) / 3_600_000);
  return (1 + num(row.like_count) + 3 * num(row.comment_count) + 5 * num(row.share_count)) / ageHours;
}

/** SRS-F-004~006：整体分布、区域情绪对比、待关注内容（含判定依据与建议处置）。 */
export function getEmotionAnalysis(windowKey) {
  const window = normalizeOpinionWindow(windowKey);
  const now = Date.now();
  const range = windowRange(window, now);
  const rows = fetchPosts(range.start, range.end, 'all');

  const distributionCounts = { positive: 0, neutral: 0, negative: 0 };
  const zoneCounts = new Map(
    OPINION_ZONES.map((zone) => [zone.id, { positive: 0, neutral: 0, negative: 0, total: 0 }])
  );

  rows.forEach((row) => {
    const label = row.emotion === 'positive' || row.emotion === 'negative' ? row.emotion : 'neutral';
    distributionCounts[label] += 1;
    const counter = zoneCounts.get(zoneIdOf(row.zone));
    counter[label] += 1;
    counter.total += 1;
  });

  const total = rows.length;
  const distribution = {
    positive: total ? round(distributionCounts.positive / total, 3) : 0,
    neutral: total ? round(distributionCounts.neutral / total, 3) : 0,
    negative: total ? round(distributionCounts.negative / total, 3) : 0,
    sum: 1
  };

  // 传播基线：同区块近 7 天（不含当前动态）的平均传播速度
  const baselineRows = fetchPosts(range.end - 7 * 24 * 3600 * 1000, range.end, 'all');
  const baselineByZone = new Map();
  baselineRows.forEach((row) => {
    const zoneId = zoneIdOf(row.zone);
    const list = baselineByZone.get(zoneId) || [];
    list.push({ id: row.id, velocity: velocityOf(row, now) });
    baselineByZone.set(zoneId, list);
  });

  const attention = [];
  rows.forEach((row) => {
    if (row.emotion !== 'negative') return;
    const zoneId = zoneIdOf(row.zone);
    const velocity = velocityOf(row, now);
    const others = (baselineByZone.get(zoneId) || []).filter((item) => item.id !== row.id);
    const baseline = others.length
      ? others.reduce((sum, item) => sum + item.velocity, 0) / others.length
      : 0;
    const spreadMultiple = baseline > 0 ? round(velocity / baseline, 2) : 0;
    const overBaseline = baseline > 0 && spreadMultiple >= 3;
    const ruleCode = RISK_TO_RULE[row.risk_level] || 'L1';

    let riskLevel = 'L2';
    if (ruleCode === 'L4') riskLevel = 'L4';
    else if (ruleCode === 'L3') riskLevel = 'L3';
    else if (overBaseline) riskLevel = 'L3';

    let alertReason = '负面情绪表达，传播速度处于常规区间';
    if (riskLevel === 'L4') alertReason = '规则引擎判定高风险，涉及人身安全、群体事件或明确违规';
    else if (riskLevel === 'L3' && overBaseline) alertReason = `传播速度约为同区块近 7 天基线的 ${spreadMultiple} 倍`;
    else if (riskLevel === 'L3') alertReason = '规则引擎判定中风险，内容含明确攻击对象';

    const confidence = num(row.ai_confidence) > 0
      ? round(num(row.ai_confidence), 2)
      : round(Math.min(1, Math.abs(num(row.emotion_score)) || 0.5), 2);

    attention.push({
      postId: row.id,
      zone: zoneId,
      zoneName: ZONE_BY_ID.get(zoneId).name,
      content: row.content.slice(0, 120),
      confidence,
      emotionScore: round(num(row.emotion_score), 2),
      emotionSource: row.emotion_source || 'cpp',
      riskLevel,
      suggestedAction: RISK_ACTION[riskLevel],
      alertReason,
      spreadMultiple,
      overBaseline,
      likeCount: num(row.like_count),
      commentCount: num(row.comment_count),
      shareCount: num(row.share_count),
      createdAt: row.created_at,
      basis: {
        emotionSource: row.emotion_source || 'cpp',
        aiSentiment: row.ai_sentiment || '',
        aiConfidence: round(num(row.ai_confidence), 2),
        aiTopic: row.ai_topic || '',
        aiIntent: row.ai_intent || '',
        irony: Boolean(row.ai_irony),
        ruleRisk: ruleCode,
        baselineVelocity: round(baseline, 2),
        velocity: round(velocity, 2),
        spreadMultiple
      }
    });
  });
  attention.sort(
    (a, b) =>
      ATTENTION_RANK[b.riskLevel] - ATTENTION_RANK[a.riskLevel] ||
      Number(b.overBaseline) - Number(a.overBaseline) ||
      b.spreadMultiple - a.spreadMultiple ||
      b.confidence - a.confidence ||
      b.likeCount - a.likeCount
  );

  const regionCompare = OPINION_ZONES.map((zone) => {
    const counter = zoneCounts.get(zone.id);
    const size = Math.max(1, counter.total);
    return {
      id: zone.id,
      name: zone.name,
      short: zone.short,
      twinZoneId: zone.twinZoneId,
      twinZoneName: zone.twinZoneName,
      positive: counter.total ? round(counter.positive / size, 3) : 0,
      neutral: counter.total ? round(counter.neutral / size, 3) : 0,
      negative: counter.total ? round(counter.negative / size, 3) : 0,
      counts: { ...counter },
      total: counter.total,
      negativeRatio: counter.total ? round(counter.negative / size, 3) : 0,
      alert: counter.total >= 2 && counter.negative / size > 0.2
    };
  }).sort((a, b) => b.negativeRatio - a.negativeRatio || b.total - a.total);

  const aiAnalyzed = rows.filter((row) => num(row.ai_confidence) > 0).length;
  const irony = rows.filter((row) => Boolean(row.ai_irony)).length;
  const corrected = rows.filter(
    (row) => row.emotion_source === 'ai' && row.cpp_emotion && row.cpp_emotion !== row.emotion
  ).length;
  const topicMap = new Map();
  const intentMap = new Map();
  rows.forEach((row) => {
    if (row.ai_topic) topicMap.set(row.ai_topic, (topicMap.get(row.ai_topic) || 0) + 1);
    if (row.ai_intent) intentMap.set(row.ai_intent, (intentMap.get(row.ai_intent) || 0) + 1);
  });

  const averageScore = total
    ? round(rows.reduce((sum, row) => sum + num(row.emotion_score), 0) / total, 2)
    : 0;

  return {
    window,
    label: WINDOWS[window].label,
    generatedAt: new Date().toISOString(),
    total,
    averageScore,
    distribution,
    distributionCounts,
    regionCompare,
    attentionList: attention.slice(0, 20),
    attentionTotal: attention.length,
    negativeTotal: distributionCounts.negative,
    emotionSources: {
      cpp: rows.filter((row) => (row.emotion_source || 'cpp') === 'cpp').length,
      ai: rows.filter((row) => row.emotion_source === 'ai').length
    },
    ai: {
      analyzed: aiAnalyzed,
      irony,
      corrected,
      coverage: total ? round(aiAnalyzed / total, 3) : 0,
      topics: [...topicMap.entries()]
        .map(([label, countValue]) => ({ label, count: countValue }))
        .sort((a, b) => b.count - a.count),
      intents: [...intentMap.entries()]
        .map(([label, countValue]) => ({ label, count: countValue }))
        .sort((a, b) => b.count - a.count)
    }
  };
}

const bigrams = (text) => {
  const clean = String(text || '').replace(/\s+/g, '');
  const grams = new Set();
  for (let i = 0; i + 1 < clean.length; i += 1) grams.add(clean.slice(i, i + 2));
  return grams;
};
const similarity = (left, right) => {
  const a = bigrams(left);
  const b = bigrams(right);
  if (!a.size && !b.size) return 1;
  const union = new Set([...a, ...b]);
  let shared = 0;
  a.forEach((gram) => {
    if (b.has(gram)) shared += 1;
  });
  return union.size ? shared / union.size : 0;
};

/** SRS-F-007~009：双阈值（增速 ≥3 倍基线 + 加权互动 ≥50）+ 30 分钟冷却合并，榜单容量 20。 */
export async function getHotspots(windowKey) {
  const window = normalizeOpinionWindow(windowKey);
  const config = WINDOWS[window];
  const anchor = insightHeatAnchor(Date.now());
  const range = windowRange(window, anchor);
  // 与热榜使用同一统计快照（30m 不再误用 24h 快照词）
  const snapshot = await buildInsightSnapshot(window, { now: anchor, includeRows: true });
  const windowPosts = snapshot.rows;

  // C++ 引擎对窗口内全部动态抽取话题词（最多 12 个），再合并统一榜单快照话题，避免长窗口漏掉核心话题
  const extractedWords = (snapshot.keywords || []).map((word) => String(word || '').trim()).filter((word) => !isNoiseTopic(word));
  const snapshotWords = (snapshot.topics || [])
    .map((topic) => String(topic.word || '').trim())
    .filter((word) => !isNoiseTopic(word));
  const words = [...new Set([...extractedWords, ...snapshotWords])];
  const topics = words.map((word) => ({ word }));
  const candidates = [];

  for (const topic of topics) {
    const word = String(topic.word || '').trim();
    if (!word) continue;

    const curRows = windowPosts.filter((row) => String(row.content || '').includes(word));
    if (curRows.length === 0) continue;

    const like = `%${word}%`;
    const prevRows = all(
      `SELECT id, like_count, comment_count, share_count, created_at
       FROM posts WHERE status='published' AND content LIKE ? AND created_at >= ? AND created_at < ?`,
      like,
      iso(range.prevStart),
      iso(range.start)
    );

    let weighted = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let negative = 0;
    let maxRuleRisk = 'none';
    let peakRow = curRows[0];
    let peakWeight = -1;
    const zoneCounter = new Map();

    curRows.forEach((row) => {
      const weight = baseWeight(row);
      weighted += weight;
      likes += num(row.like_count);
      comments += num(row.comment_count);
      shares += num(row.share_count);
      if (row.emotion === 'negative') negative += 1;
      if ((RISK_ORDER[row.risk_level] ?? 0) > (RISK_ORDER[maxRuleRisk] ?? 0)) maxRuleRisk = row.risk_level;
      if (weight > peakWeight) {
        peakWeight = weight;
        peakRow = row;
      }
      const zoneId = zoneIdOf(row.zone);
      const item = zoneCounter.get(zoneId) || { count: 0, weight: 0 };
      item.count += 1;
      item.weight += weight;
      zoneCounter.set(zoneId, item);
    });

    const [dominantZone] = [...zoneCounter.entries()]
      .sort((a, b) => b[1].count - a[1].count || b[1].weight - a[1].weight)
      .map(([id]) => id);
    const zoneId = dominantZone || zoneIdOf(peakRow.zone);

    const prevWeighted = prevRows.reduce((sum, row) => sum + baseWeight(row), 0);
    let growthMultiple;
    let growthPct = null;
    let isNew = false;
    if (prevWeighted > 0) {
      growthMultiple = round(weighted / prevWeighted, 2);
      growthPct = Math.round(((weighted - prevWeighted) / prevWeighted) * 100);
    } else if (prevRows.length > 0) {
      growthMultiple = round(curRows.length / prevRows.length, 2);
      growthPct = Math.round(((curRows.length - prevRows.length) / prevRows.length) * 100);
    } else {
      isNew = true;
      growthMultiple = 99;
    }

    const qualifiesGrowth = isNew ? curRows.length >= 2 : growthMultiple >= 3;
    const qualifiesVolume = weighted >= 50;
    if (curRows.length < 2 || !qualifiesGrowth || !qualifiesVolume) continue;

    // 上榜时间：按时间累计，首次达到「2 条 + 加权互动 50」的时刻
    let listedAt = null;
    let accCount = 0;
    let accWeight = 0;
    for (const row of curRows) {
      accCount += 1;
      accWeight += baseWeight(row);
      if (!listedAt && accCount >= 2 && accWeight >= 50) listedAt = row.created_at;
    }

    const negativeRatio = negative / curRows.length;
    const firstAt = curRows[0].created_at;
    const lastAt = curRows[curRows.length - 1].created_at;

    candidates.push({
      eventId: `${zoneId}:${encodeURIComponent(word)}:${Math.floor(range.start / 60000)}`,
      word,
      title: word,
      summary: peakRow.content.slice(0, 80),
      zone: zoneId,
      zoneName: ZONE_BY_ID.get(zoneId).name,
      posts: curRows.length,
      likes,
      comments,
      shares,
      negative,
      negativeRatio: round(negativeRatio, 3),
      weighted: round(weighted, 1),
      growthMultiple,
      growthPct,
      isNew,
      qualifiesGrowth,
      qualifiesVolume,
      qualified: true,
      ruleRisk: maxRuleRisk,
      firstAt,
      listedAt: listedAt || firstAt,
      peakAt: peakRow.created_at,
      lastAt,
      topPost: {
        id: peakRow.id,
        content: peakRow.content.slice(0, 90),
        emotion: peakRow.emotion || 'neutral',
        createdAt: peakRow.created_at
      },
      peakWeight,
      mergedWords: [word],
      mergedCount: 1,
      heatRaw: 0,
      heat: 0,
      rank: 0,
      riskLevel: 'L1',
      suggestedAction: RISK_ACTION.L1
    });
  }

  // 冷却合并：同区块、时间相邻 ≤30 分钟、文本相似度 ≥0.5 的事件合并
  candidates.sort((a, b) => b.weighted - a.weighted || b.posts - a.posts);
  const merged = [];
  for (const candidate of candidates) {
    const target = merged.find(
      (item) =>
        item.zone === candidate.zone &&
        Math.abs(new Date(item.peakAt).getTime() - new Date(candidate.peakAt).getTime()) <= 30 * 60 * 1000 &&
        similarity(item.word, candidate.word) >= 0.5
    );
    if (!target) {
      merged.push({ ...candidate });
      continue;
    }
    target.posts += candidate.posts;
    target.likes += candidate.likes;
    target.comments += candidate.comments;
    target.shares += candidate.shares;
    target.negative += candidate.negative;
    target.weighted += candidate.weighted;
    target.mergedWords.push(...candidate.mergedWords);
    target.mergedCount += 1;
    target.firstAt = target.firstAt < candidate.firstAt ? target.firstAt : candidate.firstAt;
    target.lastAt = target.lastAt > candidate.lastAt ? target.lastAt : candidate.lastAt;
    target.peakAt = target.peakWeight >= candidate.peakWeight ? target.peakAt : candidate.peakAt;
    target.peakWeight = Math.max(target.peakWeight, candidate.peakWeight);
    target.summary = target.peakWeight >= candidate.peakWeight ? target.summary : candidate.summary;
  }

  // 热度值 = 互动量(55%) + 增速(25%) + 情绪风险(20%)，在同一窗口内归一化到 0–100
  const maxWeighted = Math.max(1, ...merged.map((item) => item.weighted));
  merged.forEach((item) => {
    item.negativeRatio = round(item.negative / Math.max(1, item.posts), 3);
    const weightedNorm = item.weighted / maxWeighted;
    const growthNorm = item.isNew ? 1 : Math.min(item.growthMultiple, 6) / 6;
    const emotionRisk = item.ruleRisk === 'high'
      ? 1
      : item.ruleRisk === 'medium'
        ? 0.85
        : Math.min(1, item.negativeRatio * 2.5);
    item.heatRaw = weightedNorm * 0.55 + growthNorm * 0.25 + emotionRisk * 0.2;
    delete item.peakWeight;
  });
  const maxRaw = Math.max(0.0001, ...merged.map((item) => item.heatRaw));
  merged.forEach((item) => {
    item.heat = Math.max(1, Math.round((item.heatRaw / maxRaw) * 100));
    delete item.heatRaw;
  });

  merged.sort(
    (a, b) =>
      b.heat - a.heat ||
      (RISK_ORDER[b.ruleRisk] ?? 0) - (RISK_ORDER[a.ruleRisk] ?? 0) ||
      b.negativeRatio - a.negativeRatio ||
      b.weighted - a.weighted
  );

  const items = merged.slice(0, 20).map((item, index) => {
    const rank = index + 1;
    let riskLevel = 'L1';
    if (item.ruleRisk === 'high') riskLevel = 'L4';
    else if (item.ruleRisk === 'medium') riskLevel = 'L3';
    else if (item.negativeRatio > 0.2) riskLevel = rank <= 2 ? 'L3' : 'L2';
    const twinTarget = twinZoneOf(item.zone);
    return {
      ...item,
      rank,
      riskLevel,
      suggestedAction: RISK_ACTION[riskLevel],
      growthLabel: item.isNew ? '新上榜' : `+${item.growthPct}%`,
      twinZoneId: twinTarget.twinZoneId,
      twinZoneName: twinTarget.twinZoneName,
      twinHref: buildTwinHref(item.zone, item.word, window),
      rankingsHref: buildInsightRankingsHref(item.word, window),
      analyticsHref: buildInsightAnalyticsHref(item.zone, window, item.word)
    };
  });

  return {
    window,
    label: config.label,
    generatedAt: new Date().toISOString(),
    criteria: {
      growthMultiple: 3,
      weightedThreshold: 50,
      mergeWindowMinutes: 30,
      capacity: 20,
      minPosts: 2,
      windowMinutes: Math.round((config.ms / config.buckets) / 60000)
    },
    diagnostics: {
      topicCandidates: topics.length,
      qualifiedCandidates: candidates.length,
      mergedEvents: merged.length,
      listed: items.length
    },
    items
  };
}

/** 区块下钻：区域情绪对比点击后展开的区块切片（热度、趋势、情绪、热点与高互动动态）。 */
export async function getZoneDetail(zoneValue, windowKey) {
  const zone = ZONE_BY_ID.get(String(zoneValue)) || ZONE_BY_NAME.get(String(zoneValue));
  if (!zone) return null;
  const window = normalizeOpinionWindow(windowKey);
  const range = windowRange(window, Date.now());

  const [overview, filtered, emotion, hotspots] = await Promise.all([
    getOverview(window, 'all'),
    getOverview(window, zone.id),
    Promise.resolve(getEmotionAnalysis(window)),
    getHotspots(window)
  ]);
  const summary = overview.zones.find((item) => item.id === zone.id);
  const rows = fetchPosts(range.start, range.end, zone.id)
    .map((row) => ({
      ...row,
      velocity: velocityOf(row, range.now)
    }))
    .sort((a, b) => b.velocity - a.velocity)
    .slice(0, 10);
  const attentionMap = new Map(emotion.attentionList.map((item) => [item.postId, item]));

  return {
    window,
    label: WINDOWS[window].label,
    generatedAt: new Date().toISOString(),
    zone: {
      ...summary,
      sentiment: emotion.regionCompare.find((item) => item.id === zone.id) || null
    },
    trend: filtered.trend,
    emotion: emotion.regionCompare.find((item) => item.id === zone.id) || null,
    attentionList: emotion.attentionList.filter((item) => item.zone === zone.id),
    hotspots: hotspots.items.filter((item) => item.zone === zone.id),
    posts: rows.map((row) => ({
      id: row.id,
      content: row.content.slice(0, 140),
      emotion: row.emotion === 'positive' || row.emotion === 'negative' ? row.emotion : 'neutral',
      emotionSource: row.emotion_source || 'cpp',
      riskLevel: attentionMap.get(row.id)?.riskLevel || RISK_TO_RULE[row.risk_level] || 'L1',
      likeCount: num(row.like_count),
      commentCount: num(row.comment_count),
      shareCount: num(row.share_count),
      velocity: round(row.velocity, 1),
      createdAt: row.created_at
    }))
  };
}

/** 复用孪生模块的区块聚合，保证榜单与沙盘同源（F-009）。 */
export function getTwinSnapshot(windowKey) {
  const window = normalizeTwinWindow(windowKey);
  return {
    window,
    syncNote: '实时同步',
    pollFallbackMs: 10000,
    zoneBridge: Object.fromEntries(
      OPINION_ZONES.map((zone) => [
        zone.id,
        { zone: zone.id, zoneName: zone.name, twinZoneId: zone.twinZoneId, twinZoneName: zone.twinZoneName }
      ])
    ),
    overview: buildTwinOverview(window)
  };
}

/** PRD 5.3.4：最近 6 个时间片最小二乘外推，结果必须标注“估算”。 */
export function predictTrend(zoneId, windowKey, horizonMinutes = 30) {
  const zone = getTwinZone(zoneId, normalizeTwinWindow(windowKey));
  if (!zone) return null;
  const projection = zone.zone.projection || {};
  return {
    zone: zone.zone.id,
    zoneName: zone.zone.name,
    twinZoneId: twinZoneOf(zoneId).twinZoneId,
    twinZoneName: zone.zone.name,
    current: projection.current ?? 0,
    expected: projection.expected ?? projection.current ?? 0,
    low: projection.low ?? 0,
    high: projection.high ?? 0,
    level: projection.level || 'stable',
    title: projection.title || '热度趋于平稳',
    advice: projection.advice || '按常规节奏处理',
    confidence: projection.confidence,
    confidenceLabel: projection.confidenceLabel,
    horizonMinutes,
    horizon: projection.horizonLabel || projection.horizon || '',
    estimated: true,
    note: '估算',
    generatedAt: new Date().toISOString()
  };
}

/* ------------------------------ CSV 异步导出 ------------------------------ */

function exportTaskOut(row) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    window: row.window_key,
    zone: row.zone,
    rows: row.rows,
    error: row.error || undefined,
    createdAt: row.created_at,
    finishedAt: row.finished_at || undefined,
    downloadUrl: row.status === 'DONE' ? `/api/opinion/export/${row.id}/download` : ''
  };
}

/** SRS-F-003：异步 CSV 导出，范围与筛选条件一致，任务状态持久化可查询。 */
export function submitExport(windowKey, zoneValue) {
  const window = normalizeOpinionWindow(windowKey);
  const zone = normalizeZoneFilter(zoneValue);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO opinion_exports (id, window_key, zone, status, rows, file, created_at)
     VALUES (?, ?, ?, 'RUNNING', 0, '', ?)`
  ).run(id, window, zone, createdAt);

  setImmediate(async () => {
    try {
      const overview = await getOverview(window, zone === 'all' ? undefined : zone);
      const emotion = getEmotionAnalysis(window);
      const hotspots = await getHotspots(window);
      const attentionByZone = new Map();
      emotion.attentionList.forEach((item) => {
        attentionByZone.set(item.zone, (attentionByZone.get(item.zone) || 0) + 1);
      });
      const hotByZone = new Map();
      hotspots.items.forEach((item) => {
        hotByZone.set(item.zone, (hotByZone.get(item.zone) || 0) + 1);
      });

      const lines = [
        '\uFEFF统计窗口,区块,发布量,点赞数,评论数,转发数,负面内容数,负面占比,热度指数,环比上一窗口,待关注数,热点事件数'
      ];
      overview.zones.forEach((item) => {
        const delta = item.delta === null ? '新增' : `${item.delta}%`;
        lines.push(
          [
            overview.label,
            item.name,
            item.posts,
            item.likes,
            item.comments,
            item.shares,
            item.negative,
            `${Math.round(item.negativeRatio * 100)}%`,
            item.heat,
            delta,
            attentionByZone.get(item.id) || 0,
            hotByZone.get(item.id) || 0
          ]
            .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
            .join(',')
        );
      });

      const file = join(exportDir, `${id}.csv`);
      writeFileSync(file, lines.join('\n'), 'utf8');
      db.prepare(
        "UPDATE opinion_exports SET status='DONE', rows=?, file=?, finished_at=? WHERE id=?"
      ).run(overview.zones.length, file, new Date().toISOString(), id);
    } catch (error) {
      db.prepare("UPDATE opinion_exports SET status='FAILED', error=?, finished_at=? WHERE id=?").run(
        String(error?.message || error),
        new Date().toISOString(),
        id
      );
    }
  });

  return exportTaskOut(one('SELECT * FROM opinion_exports WHERE id = ?', id));
}

export function getExportTask(id) {
  return exportTaskOut(one('SELECT * FROM opinion_exports WHERE id = ?', String(id)));
}

export function getExportFile(id) {
  const row = one('SELECT file, status FROM opinion_exports WHERE id = ?', String(id));
  if (!row || row.status !== 'DONE' || !row.file || !existsSync(row.file)) return null;
  return row.file;
}

/* ------------------------------ HTTP 适配 ------------------------------ */

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function sendCsv(res, file, filename) {
  const data = readFileSync(file);
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

async function readJson(req) {
  const type = req.headers['content-type'] || '';
  if (!type.includes('application/json')) {
    throw Object.assign(new Error('请求需使用 application/json'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32 * 1024) throw Object.assign(new Error('请求体过大'), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('JSON 格式错误'), { status: 400 });
  }
}

/** 由 api.js 在 handleApi 顶部委托；仅处理 /api/opinion/*。 */
export async function handleOpinionApi(req, res, url, method, path) {
  const params = url.searchParams;
  try {
    if (path === '/api/opinion/health' && method === 'GET') {
      return send(res, 200, {
        status: 'ok',
        module: 'opinion-analysis',
        version: '2.0',
        windows: OPINION_WINDOWS,
        zones: OPINION_ZONES.map((zone) => zone.id),
        zoneNames: Object.fromEntries(OPINION_ZONES.map((zone) => [zone.id, zone.name])),
        twinZones: Object.fromEntries(
          OPINION_ZONES.map((zone) => [zone.id, { id: zone.twinZoneId, name: zone.twinZoneName }])
        ),
        engine: engineStatus(),
        events: count('SELECT COUNT(*) AS n FROM opinion_events'),
        exports: count('SELECT COUNT(*) AS n FROM opinion_exports'),
        time: new Date().toISOString()
      });
    }
    if (path === '/api/opinion/overview' && method === 'GET') {
      return send(res, 200, await getOverview(params.get('window'), params.get('zone')));
    }
    if (path === '/api/opinion/emotion' && method === 'GET') {
      return send(res, 200, getEmotionAnalysis(params.get('window')));
    }
    if (path === '/api/opinion/hotspots' && method === 'GET') {
      return send(res, 200, await getHotspots(params.get('window')));
    }
    if (path === '/api/opinion/twin' && method === 'GET') {
      return send(res, 200, getTwinSnapshot(params.get('window')));
    }
    if (path === '/api/opinion/trend' && method === 'GET') {
      const prediction = predictTrend(
        params.get('zone') || 'dorm',
        params.get('window'),
        Number(params.get('horizon')) || 30
      );
      return prediction ? send(res, 200, prediction) : send(res, 404, { error: '区块不存在' });
    }
    const zoneMatch = path.match(/^\/api\/opinion\/zone\/([^/]+)$/);
    if (zoneMatch && method === 'GET') {
      const detail = await getZoneDetail(decodeURIComponent(zoneMatch[1]), params.get('window'));
      return detail ? send(res, 200, detail) : send(res, 404, { error: '区块不存在' });
    }
    if (path === '/api/opinion/events' && method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, recordEvent(body));
    }
    if (path === '/api/opinion/export' && method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, submitExport(body.window, body.zone));
    }
    const downloadMatch = path.match(/^\/api\/opinion\/export\/([^/]+)\/download$/);
    if (downloadMatch && method === 'GET') {
      const id = decodeURIComponent(downloadMatch[1]);
      const file = getExportFile(id);
      if (!file) return send(res, 404, { error: '导出文件不存在或任务尚未完成' });
      const task = getExportTask(id);
      return sendCsv(res, file, `opinion-${task.window}-${task.zone}-${id.slice(0, 8)}.csv`);
    }
    const exportMatch = path.match(/^\/api\/opinion\/export\/([^/]+)$/);
    if (exportMatch && method === 'GET') {
      const task = getExportTask(decodeURIComponent(exportMatch[1]));
      return task ? send(res, 200, task) : send(res, 404, { error: '导出任务不存在' });
    }
    return send(res, 404, { error: '接口不存在' });
  } catch (error) {
    const status = error?.status || 500;
    return send(res, status, { error: String(error?.message || error) });
  }
}