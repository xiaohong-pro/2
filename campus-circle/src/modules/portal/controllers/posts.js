import { readJson, sendResult } from './http.js';
import { positiveId, validateComment, validateIdempotencyKey, validatePost, validatePostPatch, validateReport } from '../validators/input.js';
import { createPost, editablePost, editPost, getPost, listPosts, removePost } from '../services/posts.js';
import { comment, comments, like, report, share } from '../services/interactions.js';
import { idempotent } from '../services/idempotency.js';
import { PortalError } from '../errors.js';

async function idempotentWrite(context, body, operation) {
  const key = validateIdempotencyKey(context.req.headers['idempotency-key']);
  const result = await idempotent(context, context.path, key, body, operation);
  sendResult(context.res, context, result);
}

export function listPostsController(context) {
  return listPosts(context, context.url.searchParams).then((result) => sendResult(context.res, context, result));
}

export async function createPostController(context) {
  const body = await readJson(context.req);
  const input = validatePost(body);
  await idempotentWrite(context, body, () => createPost(context, input));
}

export function getPostController(context) {
  sendResult(context.res, context, getPost(context, positiveId(context.params.id)));
}

export async function editPostController(context) {
  const id = positiveId(context.params.id);
  const current = editablePost(context, id);
  const input = validatePostPatch(await readJson(context.req), current);
  sendResult(context.res, context, await editPost(context, id, input));
}

export function deletePostController(context) {
  sendResult(context.res, context, removePost(context, positiveId(context.params.id)));
}

export function likeController(context, liked) {
  sendResult(context.res, context, like(context, positiveId(context.params.id), liked));
}

export function commentsController(context) {
  sendResult(context.res, context, comments(context, positiveId(context.params.id), context.url.searchParams));
}

export async function createCommentController(context) {
  const postId = positiveId(context.params.id);
  const body = await readJson(context.req);
  const input = validateComment(body);
  await idempotentWrite(context, body, () => comment(context, postId, input));
}

export async function shareController(context) {
  const postId = positiveId(context.params.id);
  const body = await readJson(context.req);
  if (Object.keys(body).length) throw new PortalError(400, 'VALIDATION_ERROR', '分享接口请求体必须为空对象');
  await idempotentWrite(context, body, () => share(context, postId));
}

export async function reportController(context) {
  const body = await readJson(context.req);
  const input = validateReport(body);
  await idempotentWrite(context, body, () => report(context, input));
}
