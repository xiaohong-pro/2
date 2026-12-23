import { sendResult } from './http.js';
import { getPortalRankings } from '../services/rankings.js';
import { rankingWindow } from '../validators/windows.js';
import { listPosts } from '../services/posts.js';
import { PortalError } from '../errors.js';

export async function rankingsController(context) {
  const window = rankingWindow(context.url.searchParams.get('window') || '24h');
  sendResult(context.res, context, await getPortalRankings(window));
}

export async function topicPostsController(context) {
  let word = context.params.word;
  try {
    word = decodeURIComponent(word);
  } catch {
    word = '';
  }
  word = word.trim();
  if (!word || word.length > 40) throw new PortalError(400, 'VALIDATION_ERROR', '话题词需为 1–40 个字符');
  const params = new URLSearchParams(context.url.searchParams);
  if (!params.has('sort')) params.set('sort', 'hot');
  const requestedWindow = params.get('window');
  const window = requestedWindow ? rankingWindow(requestedWindow) : '';
  if (window) params.set('window', window);
  sendResult(context.res, context, await listPosts(context, params, { topic: word, window }));
}
