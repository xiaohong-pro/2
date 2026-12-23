import { ZONES } from '../../../db.js';
import { PortalError } from '../errors.js';
import { pagination, encodeCursor, filterFingerprint } from '../validators/cursor.js';
import { rankingWindow, windowSince } from '../validators/windows.js';
import { assertCanDeletePost, assertCanEditPost } from '../policies/permissions.js';
import { EngineAdapter } from '../adapters/engine.js';
import { AiAdapter } from '../adapters/ai.js';
import { PartnerCacheAdapter } from '../adapters/partner-cache.js';
import { duplicateCandidates, findPost, findVisiblePost, insertPost, likedPostIds, listNewPosts, softDeletePost, updatePost } from '../repositories/posts.js';
import { withTransaction } from '../repositories/database.js';
import { audit } from './audit.js';
import { rateLimit } from './rate-limit.js';
import { rankHotFeed } from './rankings.js';

const AVATAR_COLORS = ['#2F7D62', '#B4693F', '#4C6B8A', '#7A5B8E'];

export function postOut(row, userId, liked = false) {
  return {
    id: row.id,
    content: row.content,
    zone: row.zone,
    anonymous: Boolean(row.anonymous),
    status: row.status,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    riskLevel: row.risk_level,
    reviewReason: row.user_id === userId ? row.review_reason : '',
    emotion: row.emotion || 'neutral',
    emotionSource: row.emotion_source || 'cpp',
    ai: Number(row.ai_confidence) > 0 ? {
      sentiment: row.ai_sentiment,
      confidence: row.ai_confidence,
      irony: Boolean(row.ai_irony),
      topic: row.ai_topic,
      intent: row.ai_intent
    } : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    shareUrl: `/portal/#feed?post=${row.id}`,
    liked,
    mine: row.user_id === userId,
    author: {
      name: row.anonymous ? '匿名同学' : row.author_name,
      color: row.anonymous ? '#8B948D' : AVATAR_COLORS[row.user_id % AVATAR_COLORS.length]
    }
  };
}

function hamming(a, b) {
  if (!a || !b) return 64;
  let value = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (value) {
    value &= value - 1n;
    count += 1;
  }
  return count;
}

function duplicateId(simhash, excludeId = null) {
  if (!simhash) return null;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return duplicateCandidates(since, excludeId).find((row) => hamming(row.simhash, simhash) <= 3)?.id || null;
}

function moderationOut(moderation) {
  return {
    action: moderation.action,
    riskScore: moderation.riskScore || 0,
    level: moderation.level || 'none',
    hits: moderation.hits || [],
    reasons: moderation.reasons || []
  };
}

async function reviewedContent(content) {
  const moderation = await EngineAdapter.moderate(content);
  if (moderation.action === 'block') {
    throw new PortalError(422, 'CONTENT_BLOCKED', '内容包含违规信息，已被拦截', [{ moderation: moderationOut(moderation) }]);
  }
  const [emotion, ai] = await Promise.all([EngineAdapter.emotion(content), AiAdapter.analyze(content)]);
  return { moderation, semantic: AiAdapter.merge(emotion, ai) };
}

export async function createPost(context, input) {
  rateLimit('post', context.user.id, 10);
  const { moderation, semantic } = await reviewedContent(input.content);
  let status = moderation.action === 'review' ? 'pending' : 'published';
  let reason = moderation.action === 'review' ? (moderation.reasons || []).join('；') : '';
  const duplicate = duplicateId(moderation.simhash);
  if (duplicate) {
    status = 'pending';
    reason ||= `疑似与动态 #${duplicate} 重复`;
  }
  const row = insertPost(context.user.id, input, moderation, semantic, status, reason);
  audit(context, 'post.create', { targetType: 'post', targetId: row.id, metadata: { status } });
  PartnerCacheAdapter.invalidateRankings();
  return {
    status: status === 'pending' ? 202 : 201,
    data: { post: postOut(row, context.user.id), moderation: moderationOut(moderation) },
    meta: status === 'pending' ? { message: '内容已提交人工复核' } : {}
  };
}

export function editablePost(context, id) {
  const current = findPost(id);
  assertCanEditPost(context.user, current);
  return current;
}

export async function editPost(context, id, input) {
  const current = findPost(id);
  assertCanEditPost(context.user, current);
  const { moderation, semantic } = await reviewedContent(input.content);
  const duplicate = duplicateId(moderation.simhash, id);
  const reasons = ['编辑后需重新审核', ...(moderation.action === 'review' ? moderation.reasons || [] : [])];
  if (duplicate) reasons.push(`疑似与动态 #${duplicate} 重复`);
  const row = updatePost(id, input, moderation, semantic, reasons.join('；'));
  if (!row) throw new PortalError(409, 'POST_STATE_CONFLICT', '动态已删除，无法完成编辑');
  audit(context, 'post.edit', { targetType: 'post', targetId: id, metadata: { status: 'pending' } });
  PartnerCacheAdapter.invalidateRankings();
  return { status: 202, data: { post: postOut(row, context.user.id), moderation: moderationOut(moderation) } };
}

export function removePost(context, id) {
  const current = findPost(id);
  assertCanDeletePost(context.user, current);
  withTransaction(() => {
    if (!softDeletePost(id)) throw new PortalError(409, 'POST_STATE_CONFLICT', '动态状态已变化');
    audit(context, 'post.delete', { targetType: 'post', targetId: id });
  });
  PartnerCacheAdapter.invalidateRankings();
  return { status: 200, data: { id, status: 'deleted' } };
}

export function getPost(context, id) {
  const row = findVisiblePost(id, context.user.id);
  if (!row) throw new PortalError(404, 'POST_NOT_FOUND', '动态不存在或无权查看');
  const liked = likedPostIds(context.user.id, [id]).has(id);
  return { status: 200, data: { post: postOut(row, context.user.id, liked) } };
}

function queryOptions(searchParams, forced = {}) {
  const zone = forced.zone ?? searchParams.get('zone') ?? '';
  const topic = forced.topic ?? searchParams.get('topic') ?? '';
  if (zone && !ZONES.includes(zone)) throw new PortalError(400, 'VALIDATION_ERROR', 'zone 不是有效的校园区块');
  if (topic.length > 40) throw new PortalError(400, 'VALIDATION_ERROR', '话题词不能超过 40 个字符');
  const window = searchParams.get('window') || forced.window || '';
  if (window) rankingWindow(window);
  const filters = { zone, topic, window };
  const page = pagination(searchParams, filters);
  return {
    ...page,
    filter: filterFingerprint(filters),
    zone,
    topic,
    asOf: new Date(page.asOf).toISOString(),
    since: window ? windowSince(window, page.asOf) : null
  };
}

export async function listPosts(context, searchParams, forced = {}) {
  const options = queryOptions(searchParams, forced);
  let rows;
  let scores = null;
  if (options.sort === 'hot') {
    const ranked = await rankHotFeed(options);
    scores = { source: ranked.source, snapshot: ranked.snapshot };
    rows = ranked.rows;
    options.asOf = ranked.asOf;
    if (options.cursor) {
      const cursor = options.cursor;
      rows = rows.filter(({ row, score }) => score < cursor.score ||
        (score === cursor.score && (row.created_at < cursor.createdAt ||
          (row.created_at === cursor.createdAt && row.id < cursor.id))));
    }
    rows = rows.slice(0, options.limit + 1);
  } else {
    rows = listNewPosts(options);
  }

  const hasMore = rows.length > options.limit;
  const visible = rows.slice(0, options.limit);
  const rawRows = visible.map((item) => item.row || item);
  const liked = likedPostIds(context.user.id, rawRows.map((row) => row.id));
  const last = visible.at(-1);
  let nextCursor = null;
  if (hasMore && last) {
    const row = last.row || last;
    nextCursor = encodeCursor({
      sort: options.sort,
      filter: options.filter,
      asOf: Date.parse(options.asOf),
      id: row.id,
      createdAt: row.created_at,
      ...(options.sort === 'hot' ? { score: last.score, snapshot: scores.snapshot } : {})
    });
  }
  return {
    status: 200,
    data: { items: rawRows.map((row) => postOut(row, context.user.id, liked.has(row.id))) },
    meta: {
      limit: options.limit,
      sort: options.sort,
      hasMore,
      nextCursor,
      asOf: options.asOf,
      rankedBy: options.sort === 'new' ? 'new' : scores.source
    }
  };
}
