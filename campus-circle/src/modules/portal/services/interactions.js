import { PortalError } from '../errors.js';
import { withTransaction } from '../repositories/database.js';
import { incrementShare, insertComment, insertReport, listComments, publishedPost, reportTarget, setLike } from '../repositories/interactions.js';
import { EngineAdapter } from '../adapters/engine.js';
import { PartnerCacheAdapter } from '../adapters/partner-cache.js';
import { audit } from './audit.js';
import { rateLimit } from './rate-limit.js';
import { requestIp } from '../controllers/http.js';

function requirePublished(id) {
  const post = publishedPost(id);
  if (!post) throw new PortalError(404, 'POST_NOT_FOUND', '动态不存在或无权查看');
  return post;
}

export function like(context, postId, liked) {
  requirePublished(postId);
  const result = withTransaction(() => {
    const value = setLike(context.user.id, postId, liked);
    if (value.changed) audit(context, liked ? 'post.like' : 'post.unlike', { targetType: 'post', targetId: postId });
    return value;
  });
  if (result.changed) PartnerCacheAdapter.invalidateRankings();
  return { status: 200, data: result };
}

export function share(context, postId) {
  rateLimit('share', requestIp(context.req), 30);
  requirePublished(postId);
  const shareCount = withTransaction(() => {
    const count = incrementShare(postId);
    audit(context, 'post.share', { targetType: 'post', targetId: postId });
    return count;
  });
  PartnerCacheAdapter.invalidateRankings();
  return { status: 200, data: { shareCount, shareUrl: `/portal/#feed?post=${postId}` } };
}

function commentOut(row, userId) {
  return {
    id: row.id,
    postId: row.post_id,
    content: row.content,
    status: row.status,
    reviewReason: row.user_id === userId ? row.review_reason : '',
    createdAt: row.created_at,
    mine: row.user_id === userId,
    author: { name: row.author_name }
  };
}

export function comments(context, postId, searchParams) {
  requirePublished(postId);
  const rawLimit = searchParams.get('limit');
  const limit = rawLimit == null ? 100 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new PortalError(400, 'VALIDATION_ERROR', 'limit 需为 1–200 的整数');
  }
  const rows = listComments(postId, limit);
  return {
    status: 200,
    data: { items: rows.map((row) => commentOut(row, context.user.id)) },
    meta: { total: rows.length, limit }
  };
}

export async function comment(context, postId, input) {
  rateLimit('comment', context.user.id, 30);
  requirePublished(postId);
  const moderation = await EngineAdapter.moderate(input.content);
  const summary = {
    action: moderation.action,
    riskScore: moderation.riskScore || 0,
    level: moderation.level || 'none',
    hits: moderation.hits || [],
    reasons: moderation.reasons || []
  };
  if (moderation.action === 'block') {
    throw new PortalError(422, 'CONTENT_BLOCKED', '评论包含违规信息，已被拦截', [{ moderation: summary }]);
  }
  const status = moderation.action === 'review' ? 'pending' : 'published';
  const reason = moderation.action === 'review' ? (moderation.reasons || []).join('；') : '';
  const row = withTransaction(() => {
    if (!publishedPost(postId)) throw new PortalError(404, 'POST_NOT_FOUND', '动态不存在或无权查看');
    const inserted = insertComment(postId, context.user.id, input.content, moderation, status, reason);
    audit(context, 'comment.create', { targetType: 'comment', targetId: inserted.id, metadata: { status, postId } });
    return inserted;
  });
  PartnerCacheAdapter.invalidateRankings();
  return {
    status: status === 'pending' ? 202 : 201,
    data: { comment: commentOut(row, context.user.id), moderation: summary },
    meta: status === 'pending' ? { message: '评论已提交人工复核' } : {}
  };
}

export function report(context, input) {
  rateLimit('report', context.user.id, 10);
  if (!reportTarget(input.targetType, input.targetId)) {
    throw new PortalError(404, 'REPORT_TARGET_NOT_FOUND', '举报对象不存在或不可见');
  }
  const result = withTransaction(() => insertReport(context.user.id, input));
  if (result.existing) throw new PortalError(409, 'REPORT_EXISTS', '你已举报过该对象');
  audit(context, 'report.create', { targetType: input.targetType, targetId: input.targetId, metadata: { reportId: result.id } });
  return { status: 201, data: { report: { id: result.id, targetType: input.targetType, targetId: input.targetId, status: 'pending' } } };
}
