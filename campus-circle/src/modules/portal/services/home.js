import { navigationFor, permissionsFor } from '../policies/permissions.js';
import { recentPosts, likedPostIds } from '../repositories/posts.js';
import { leaderHome, moderatorHome, studentHome } from '../repositories/home.js';
import { publicUser } from './auth.js';
import { postOut } from './posts.js';
import { getPortalRankings } from './rankings.js';

export async function home(context) {
  const latestRows = recentPosts(5);
  const liked = likedPostIds(context.user.id, latestRows.map((row) => row.id));
  let ranking = { available: false, items: [], stale: false };
  try {
    const result = await getPortalRankings('24h');
    ranking = {
      available: true,
      stale: result.meta.stale,
      generatedAt: result.data.generatedAt,
      items: result.data.hotPosts.slice(0, 5)
    };
  } catch {
    ranking = { available: false, items: [], stale: false };
  }
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const since24 = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let roleData;
  if (context.user.role === 'moderator') roleData = moderatorHome(dayStart.toISOString());
  else if (context.user.role === 'leader') roleData = leaderHome(dayStart.toISOString(), since24);
  else roleData = studentHome(context.user.id);
  return {
    status: 200,
    data: {
      user: publicUser(context.user),
      permissions: permissionsFor(context.user.role),
      navigation: navigationFor(context.user.role),
      latest: latestRows.map((row) => postOut(row, context.user.id, liked.has(row.id))),
      ranking,
      [context.user.role]: roleData
    }
  };
}
