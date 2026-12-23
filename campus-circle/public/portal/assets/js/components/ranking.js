import { portalApi } from '../services/api.js';
import { routeHash } from '../services/router.js';
import { h, replace, formatDate, formatNumber } from './dom.js';
import { icon } from './icons.js';
import { errorState, skeleton } from './ui.js';
import { railSection } from './layout.js';

export function hotPostList(items, { compact = false, window = '' } = {}) {
  if (!items?.length) return null;
  return h('ol', { class: `rank-list${compact ? ' rail-rank' : ''}` }, items.map((post, index) => {
    const params = { post: post.id };
    const link = h('a', { class: 'rank-link', href: routeHash('feed', params), text: post.content || `动态 #${post.id}` });
    return h('li', { class: 'rank-item' },
      h('span', { class: 'rank-index', text: String(index + 1).padStart(2, '0'), 'aria-hidden': 'true' }),
      h('div', { class: 'rank-main' }, link,
        h('div', { class: 'rank-stats' },
          h('span', { text: post.zone || '校园' }),
          h('span', { text: `${formatNumber(post.interactions ?? ((post.likeCount || 0) + (post.commentCount || 0) + (post.shareCount || 0)))} 次互动` }),
          post.likeCount !== undefined ? h('span', { text: `${formatNumber(post.likeCount)} 赞` }) : null
        )
      ),
      compact ? null : h('span', { class: 'heat' }, formatNumber(post.score), h('small', { text: '热度' }))
    );
  }));
}

export function rankingRailContent(ranking, { onRetry } = {}) {
  if (!ranking?.available) {
    return errorState({ message: '热榜服务暂不可用，其他校园功能不受影响。' }, { compact: true, title: '热榜暂时留白', onRetry });
  }
  const list = hotPostList(ranking.items || [], { compact: true });
  return h('div', {},
    ranking.stale ? h('div', { class: 'notice notice-warning' }, icon('warning'), h('span', { text: '当前展示缓存快照，热度可能不是最新。' })) : null,
    ranking.generatedAt ? h('p', { class: 'rail-caption', text: `生成于 ${formatDate(ranking.generatedAt)}` }) : null,
    list || h('p', { class: 'muted small', text: '当前窗口还没有热帖，去写下第一条校园见闻吧。' }),
    h('a', { class: 'inline-link', href: routeHash('rankings', { window: '24h' }) }, '查看完整热榜', icon('arrow'))
  );
}

export async function loadRankingRail(aside, { title = '此刻热议', window = '24h' } = {}) {
  const container = h('div', {}, skeleton({ rows: 4, compact: true }));
  const section = railSection(title, container, { iconName: 'flame', caption: '统一热度口径 · 每 60 秒更新' });
  aside.prepend(section);
  try {
    const result = await portalApi.rankings(window);
    const ranking = {
      available: true,
      items: result.data.hotPosts.slice(0, 5),
      stale: Boolean(result.meta.stale),
      generatedAt: result.data.generatedAt
    };
    replace(container, rankingRailContent(ranking, { onRetry: () => { section.remove(); loadRankingRail(aside, { title, window }); } }));
  } catch (error) {
    if (error.name === 'AbortError') return;
    replace(container, errorState(error, { compact: true, title: '热榜暂时留白', onRetry: () => { section.remove(); loadRankingRail(aside, { title, window }); } }));
  }
  return section;
}

export function addRoleShortcuts(aside, session) {
  const role = session.user.role;
  const items = role === 'moderator' ? [
    { label: '处理审核队列', note: '查看待审动态与评论', href: '/#admin', icon: 'shield' },
    { label: '巡视校园信息流', note: '关注举报与异常内容', href: routeHash('feed'), icon: 'feed' }
  ] : role === 'leader' ? [
    { label: '查看舆情看板', note: '进入全校趋势与风险视图', href: '/#analytics', icon: 'chart' },
    { label: '打开数字孪生', note: '切换校园空间状态', href: '/#twin', icon: 'twin' }
  ] : [
    { label: '写下校园见闻', note: '发布一条新动态', href: routeHash('feed'), icon: 'edit' },
    { label: '查看我的账号', note: '管理密码与登录设备', href: routeHash('account'), icon: 'account' }
  ];
  const list = h('ul', { class: 'todo-list' }, items.map((item) => h('li', { class: 'todo-item' },
    h('span', { class: 'todo-mark', 'aria-hidden': 'true' }),
    h('div', { class: 'todo-copy' }, h('a', { class: 'todo-label', href: item.href, text: item.label }), h('span', { class: 'todo-note', text: item.note })),
    icon(item.icon)
  )));
  aside.append(railSection(role === 'student' ? '我的下一步' : '工作待办', list));
}
