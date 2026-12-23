import { portalApi } from '../services/api.js';
import { withIdempotency } from '../services/idempotency.js';
import { h, replace, relativeTime, statusBadge } from './dom.js';
import { bindSubmit, errorState, setFormMessage, skeleton, toast } from './ui.js';

function commentItem(comment, handlers) {
  const report = !comment.mine && comment.status === 'published' ? h('button', {
    class: 'post-action', type: 'button', 'aria-label': `举报评论 ${comment.id}`,
    onclick: () => handlers.onReport?.({ targetType: 'comment', targetId: comment.id, label: `评论 #${comment.id}` })
  }, h('span', { text: '举报' })) : null;
  return h('li', { class: 'comment', dataset: { commentId: String(comment.id) } },
    h('div', { class: 'comment-head' }, h('span', { class: 'comment-author', text: comment.author?.name || '同学' }),
      h('span', { class: 'comment-time', text: relativeTime(comment.createdAt), title: comment.createdAt }),
      comment.status !== 'published' ? statusBadge(comment.status) : null, report),
    h('p', { class: 'comment-content', text: comment.content }),
    comment.mine && comment.reviewReason ? h('p', { class: 'review-reason', text: `审核说明：${comment.reviewReason}` }) : null
  );
}

export function mountComments(post, container, handlers = {}, { force = false } = {}) {
  if (container.dataset.loaded === 'true' && !force) return;
  if (container.dataset.loading === 'true') return;
  container.dataset.loading = 'true';
  replace(container, skeleton({ rows: 2, compact: true }));

  portalApi.comments(post.id).then((result) => {
    container.dataset.loaded = 'true';
    const list = h('ul', { class: 'comment-list', 'aria-label': `动态 ${post.id} 的评论` });
    if (result.data.items.length) list.append(...result.data.items.map((comment) => commentItem(comment, handlers)));
    else list.append(h('li', { class: 'muted small', text: '还没有公开评论，来留下第一句友善回应。' }));

    const inputId = `comment-input-${post.id}`;
    const textarea = h('textarea', { class: 'textarea', id: inputId, name: 'content', maxlength: '300', required: true, placeholder: '友善回应，互相照亮…', 'aria-label': '发表评论' });
    const error = h('div', {});
    const submit = h('button', { class: 'btn btn-primary', type: 'submit', text: '发表评论' });
    const form = h('form', { class: 'comment-form', 'aria-label': '发表评论' }, textarea, submit);
    const scope = `comment:${post.id}`;
    bindSubmit(form, async () => {
      const content = textarea.value.trim();
      if (!content) {
        textarea.setCustomValidity('请输入评论内容');
        textarea.reportValidity();
        textarea.setCustomValidity('');
        return;
      }
      const result = await withIdempotency(scope, (key) => portalApi.createComment(post.id, { content }, key));
      const comment = result.data.comment;
      if (list.querySelector('.muted.small')) replace(list);
      list.append(commentItem(comment, handlers));
      textarea.value = '';
      if (result.status === 201) {
        setFormMessage(error, '评论已公开', { success: true });
        handlers.onPublishedComment?.(post, comment);
      } else if (result.status === 202) {
        setFormMessage(error, result.meta.message || '评论已提交人工复核，公开前仅你可见于本次页面。', { success: true });
        toast('评论已进入人工审核');
      }
    }, { errorContainer: error, busyLabel: '提交中…' });
    replace(container, list, form, error);
  }).catch((error) => {
    if (error.name === 'AbortError') return;
    replace(container, errorState(error, { compact: true, title: '评论暂时无法加载', onRetry: () => {
      delete container.dataset.loading;
      delete container.dataset.loaded;
      mountComments(post, container, handlers, { force: true });
    } }));
  }).finally(() => {
    delete container.dataset.loading;
  });
}
