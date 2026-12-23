import { routeHash } from '../services/router.js';
import { h, avatar, relativeTime, formatNumber, statusBadge } from './dom.js';
import { icon } from './icons.js';

function actionButton(name, label, count, onClick, options = {}) {
  return h('button', {
    class: `post-action js-${name}`,
    type: 'button',
    'aria-label': options.ariaLabel || `${label}${count === undefined ? '' : `，${count} 次`}`,
    'aria-pressed': options.pressed === undefined ? null : String(options.pressed),
    'aria-expanded': options.expanded === undefined ? null : String(options.expanded),
    disabled: options.disabled,
    onclick: onClick
  }, icon(options.icon || name), h('span', { text: label }), count === undefined ? null : h('span', { class: 'js-count', text: formatNumber(count) }));
}

export function createPostCard(post, handlers = {}, { detail = false } = {}) {
  const published = post.status === 'published';
  const commentsId = `comments-${post.id}-${detail ? 'detail' : 'list'}`;
  const commentsContainer = h('div', { class: 'comments', id: commentsId, hidden: true });
  const author = post.author || { name: '同学', color: '#526f60' };
  const like = actionButton('heart', post.liked ? '已赞' : '点赞', post.likeCount, () => handlers.onLike?.(post, card), {
    pressed: Boolean(post.liked), disabled: !published, icon: 'heart', ariaLabel: post.liked ? '取消点赞' : '点赞'
  });
  const comment = actionButton('comment', '评论', post.commentCount, () => {
    const opening = commentsContainer.hidden;
    commentsContainer.hidden = !opening;
    comment.setAttribute('aria-expanded', String(opening));
    if (opening) handlers.onComments?.(post, commentsContainer, card);
  }, { disabled: !published, expanded: false, icon: 'comment' });
  const share = actionButton('share', '分享', post.shareCount, () => handlers.onShare?.(post, card), { disabled: !published, icon: 'share' });
  const edit = h('button', { class: 'icon-button', type: 'button', title: '编辑动态', 'aria-label': `编辑动态 ${post.id}`, onclick: () => handlers.onEdit?.(post, card) }, icon('edit'));
  const remove = h('button', { class: 'icon-button', type: 'button', title: '删除动态', 'aria-label': `删除动态 ${post.id}`, onclick: () => handlers.onDelete?.(post, card) }, icon('trash'));
  const report = actionButton('flag', '举报', undefined, () => handlers.onReport?.({ targetType: 'post', targetId: post.id, label: `动态 #${post.id}` }), { icon: 'flag' });
  const zoneLink = h('a', { class: 'post-zone', href: routeHash('feed', { zone: post.zone, sort: 'new' }), text: post.zone });
  const header = h('header', { class: 'post-header' }, avatar(author.name, author.color),
    h('div', { class: 'post-author' },
      h('div', { class: 'post-author-line' }, h('span', { class: 'post-author-name', text: author.name }), post.mine ? h('span', { class: 'small muted', text: '我的动态' }) : null, statusBadge(post.status)),
      h('div', { class: 'post-meta' }, h('span', { text: relativeTime(post.createdAt), title: post.createdAt }), ' · ', zoneLink, detail ? ` · #${post.id}` : null)
    ),
    h('div', { class: 'post-owner-actions' }, post.mine ? edit : null, (post.mine || handlers.canModerate) ? remove : null)
  );
  const content = h(detail ? 'h1' : 'p', { class: 'post-content', id: `post-content-${post.id}-${detail ? 'detail' : 'list'}`, text: post.content });
  const actions = h('div', { class: 'post-actions', 'aria-label': '动态互动操作' }, like, comment, share,
    !post.mine && published ? report : null,
    !detail ? h('a', { class: 'post-action', href: routeHash('feed', { post: post.id }), 'aria-label': `查看动态 ${post.id} 详情` }, icon('arrow'), h('span', { text: '详情' })) : null
  );
  const card = h('article', { class: 'post-card', dataset: { postId: String(post.id) }, 'aria-labelledby': content.id }, header, content,
    post.mine && post.reviewReason ? h('div', { class: 'post-review' }, h('strong', { text: '审核说明：' }), h('span', { text: post.reviewReason })) : null,
    actions, commentsContainer);
  card.post = post;
  card.commentsContainer = commentsContainer;
  card.commentButton = comment;
  card.likeButton = like;
  card.shareButton = share;
  return card;
}

export function replacePostCard(card, post, handlers, options) {
  const wasOpen = !card.commentsContainer?.hidden;
  const next = createPostCard(post, handlers, options);
  card.replaceWith(next);
  if (wasOpen) {
    next.commentsContainer.hidden = false;
    next.commentButton.setAttribute('aria-expanded', 'true');
    handlers.onComments?.(post, next.commentsContainer, next);
  }
  return next;
}
