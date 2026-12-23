import { portalApi } from '../services/api.js';
import { withIdempotency } from '../services/idempotency.js';
import { navigate, routeHash, updateParams } from '../services/router.js';
import { h, replace, field, option, ZONES, WINDOW_LABELS, formatNumber } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { bindSubmit, confirmDialog, emptyState, errorMessage, errorState, openDialog, setFormMessage, skeleton, toast } from '../components/ui.js';
import { pageHeading, section } from '../components/layout.js';
import { createPostCard } from '../components/post-card.js';
import { mountComments } from '../components/comments.js';
import { addRoleShortcuts, loadRankingRail } from '../components/ranking.js';

function zoneSelect(id, value = '', includeAll = false) {
  return h('select', { class: 'select', id, name: 'zone', required: !includeAll },
    includeAll ? option('', '全部区块', !value) : option('', '选择校园区块', !value),
    ZONES.map((zone) => option(zone, zone, zone === value))
  );
}

function characterCount(input, maximum) {
  const output = h('span', { class: 'char-count', 'aria-live': 'polite' });
  output.update = () => {
    output.textContent = `${input.value.length} / ${maximum}`;
    output.classList.toggle('is-near', input.value.length >= maximum * .9);
  };
  input.addEventListener('input', output.update);
  output.update();
  return output;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; } catch { /* 使用下方的兼容复制 */ }
  }
  const textarea = h('textarea', { class: 'sr-only', text: value, 'aria-hidden': 'true' });
  textarea.value = value;
  document.body.append(textarea);
  textarea.focus();
  textarea.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  textarea.remove();
  return copied;
}

function manualShareDialog(url) {
  const input = h('input', { class: 'input', value: url, readOnly: true, 'aria-label': '动态分享链接' });
  const copy = h('button', { class: 'btn btn-primary', type: 'button', text: '再次复制' });
  copy.addEventListener('click', async () => {
    if (await copyText(url)) toast('链接已复制');
    else { input.focus(); input.select(); toast('请使用 Ctrl+C 复制已选中的链接', { type: 'warning' }); }
  });
  const controller = openDialog({ title: '复制动态链接', content: h('div', {},
    h('p', { class: 'panel-copy', text: '浏览器未允许自动复制。你仍可以选中链接后手动复制，分享计数已经记录。' }),
    h('div', { class: 'share-field' }, input, copy)) });
  window.setTimeout(() => { input.focus(); input.select(); }, 0);
  return controller;
}

function reportDialog(target) {
  const reason = h('select', { class: 'select', id: 'report-reason', name: 'reason', required: true },
    option('spam', '垃圾信息或重复刷屏'), option('abuse', '辱骂、攻击或骚扰'), option('privacy', '泄露个人隐私'), option('other', '其他违反社区规范的情况'));
  const details = h('textarea', { class: 'textarea', id: 'report-details', name: 'details', maxlength: '500', placeholder: '可补充具体语境，最多 500 字（选填）' });
  const error = h('div', {});
  const form = h('form', {},
    h('p', { class: 'panel-copy', text: `举报${target.label}。同一对象只能举报一次，恶意举报也可能被复核。` }),
    field('举报原因', reason, { id: reason.id }), field('补充说明', details, { id: details.id, count: characterCount(details, 500) }),
    h('div', { class: 'dialog-actions' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => controller.close('cancel'), text: '取消' }),
      h('button', { class: 'btn btn-danger', type: 'submit', text: '提交举报' })), error);
  const scope = `report:${target.targetType}:${target.targetId}`;
  const controller = openDialog({ title: '举报不当内容', content: form });
  bindSubmit(form, async () => {
    await withIdempotency(scope, (key) => portalApi.report({
      targetType: target.targetType, targetId: target.targetId, reason: reason.value, details: details.value.trim()
    }, key));
    controller.close('success');
    toast('举报已进入审核待办，感谢你维护校园秩序');
  }, { errorContainer: error, busyLabel: '正在提交…' });
}

function editDialog(post, onSaved) {
  const textarea = h('textarea', { class: 'textarea', id: 'edit-post-content', name: 'content', maxlength: '1000', required: true });
  textarea.value = post.content;
  const zone = zoneSelect('edit-post-zone', post.zone);
  const anonymous = h('input', { type: 'checkbox', name: 'anonymous', checked: Boolean(post.anonymous) });
  const error = h('div', {});
  const form = h('form', {},
    h('div', { class: 'notice notice-warning' }, icon('info'), h('span', { text: '保存后动态会重新进入人工审核，通过前不再公开展示。' })),
    field('动态内容', textarea, { id: textarea.id, count: characterCount(textarea, 1000) }),
    field('校园区块', zone, { id: zone.id }),
    h('label', { class: 'checkbox', style: { marginTop: '16px' } }, anonymous, h('span', { text: '匿名发布（公开展示为“匿名同学”）' })),
    h('div', { class: 'dialog-actions' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => controller.close('cancel'), text: '取消' }),
      h('button', { class: 'btn btn-primary', type: 'submit', text: '保存并送审' })), error);
  const controller = openDialog({ title: `编辑动态 #${post.id}`, content: form });
  bindSubmit(form, async () => {
    const content = textarea.value.trim();
    if (!content) {
      textarea.setCustomValidity('动态内容不能为空');
      textarea.reportValidity();
      textarea.setCustomValidity('');
      return;
    }
    const result = await portalApi.editPost(post.id, { content, zone: zone.value, anonymous: anonymous.checked });
    controller.close('success');
    toast(result.meta.message || '修改已保存，动态进入人工复核', { type: 'warning' });
    onSaved(result.data.post);
  }, { errorContainer: error, busyLabel: '正在审核修改…' });
}

function updateAction(button, iconName, label, count) {
  button.replaceChildren(icon(iconName), h('span', { text: label }), count === undefined ? null : h('span', { class: 'js-count', text: formatNumber(count) }));
}

export function renderFeed({ main, aside, route, session }) {
  const controller = new AbortController();
  const canModerate = ['moderator', 'leader'].includes(session.user.role);
  const deepLinkId = route.params.get('post');
  let items = [];
  let nextCursor = null;
  let hasMore = false;
  let loading = false;
  let listContainer;
  let paginationContainer;
  let submissionContainer;
  let detailContainer;
  let composerForm;

  const handlers = {
    canModerate,
    onReport: reportDialog,
    onComments(post, container) { mountComments(post, container, handlers); },
    onPublishedComment(post) {
      post.commentCount = Number(post.commentCount || 0) + 1;
      const card = findCard(post.id);
      if (card) updateAction(card.commentButton, 'comment', '评论', post.commentCount);
    },
    async onLike(post, card) {
      const button = card.likeButton;
      button.disabled = true;
      try {
        const result = await portalApi.like(post.id, !post.liked);
        post.liked = result.data.liked;
        post.likeCount = result.data.likeCount;
        button.setAttribute('aria-pressed', String(post.liked));
        button.setAttribute('aria-label', post.liked ? '取消点赞' : '点赞');
        updateAction(button, 'heart', post.liked ? '已赞' : '点赞', post.likeCount);
      } catch (error) {
        toast(errorMessage(error), { type: 'error', requestId: error.requestId, retryAfter: error.retryAfter });
      } finally { button.disabled = false; }
    },
    onEdit(post, card) {
      editDialog(post, (updated) => {
        Object.assign(post, updated);
        const next = createPostCard(post, handlers, { detail: Boolean(deepLinkId) });
        card.replaceWith(next);
        toast('动态已进入审核，公开列表会在通过后更新', { type: 'warning' });
      });
    },
    async onDelete(post, card) {
      const confirmed = await confirmDialog({
        title: '删除这条动态？', message: '删除后公开页面不再展示，互动入口也会关闭。', confirmLabel: '确认删除', danger: true,
        detail: '这是软删除操作；审计与既有统计记录仍按校园规范保留。'
      });
      if (!confirmed) return;
      try {
        await portalApi.deletePost(post.id);
        card.remove();
        toast('动态已删除');
        if (deepLinkId) navigate('feed', {}, { replace: true });
        else if (listContainer && !listContainer.querySelector('.post-card')) replace(listContainer, emptyState('这里暂时没有动态', '可以调整筛选，或写下新的校园见闻。'));
      } catch (error) { toast(errorMessage(error), { type: 'error', requestId: error.requestId, retryAfter: error.retryAfter }); }
    },
    async onShare(post, card) {
      card.shareButton.disabled = true;
      const scope = `share:${post.id}`;
      try {
        const result = await withIdempotency(scope, (key) => portalApi.share(post.id, key));
        post.shareCount = result.data.shareCount;
        post.shareUrl = result.data.shareUrl;
        updateAction(card.shareButton, 'share', '分享', post.shareCount);
        const url = new URL(result.data.shareUrl, window.location.origin).href;
        if (await copyText(url)) toast('动态深链已复制，分享计数已更新');
        else manualShareDialog(url);
      } catch (error) { toast(errorMessage(error), { type: 'error', requestId: error.requestId, retryAfter: error.retryAfter }); }
      finally { card.shareButton.disabled = false; }
    }
  };

  function findCard(id) {
    return main.querySelector(`[data-post-id="${CSS.escape(String(id))}"]`);
  }

  function composer() {
    const textarea = h('textarea', { class: 'textarea', id: 'new-post-content', name: 'content', maxlength: '1000', required: true,
      placeholder: '此刻，校园里有什么值得留下？\n写下真实的见闻、求助或一句善意提醒。', 'aria-describedby': 'composer-privacy' });
    const zone = zoneSelect('new-post-zone');
    const anonymous = h('input', { type: 'checkbox', name: 'anonymous' });
    const error = h('div', {});
    const count = characterCount(textarea, 1000);
    const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('plus'), '发布动态');
    const form = h('form', { class: 'paper-panel composer', 'aria-label': '发布校园动态' },
      h('div', { class: 'composer-heading' }, icon('edit'), h('h2', { class: 'panel-title', text: '写一页校园手账' })),
      h('label', { class: 'sr-only', for: textarea.id, text: '动态内容' }), textarea,
      h('div', { class: 'composer-footer' },
        h('div', { class: 'composer-zone' }, h('label', { class: 'sr-only', for: zone.id, text: '选择校园区块' }), zone),
        h('label', { class: 'checkbox', id: 'composer-privacy' }, anonymous, h('span', { text: '匿名发布' })), count, submit), error
    );
    bindSubmit(form, async () => {
      const content = textarea.value.trim();
      if (!content) {
        textarea.setCustomValidity('请输入想分享的校园内容');
        textarea.reportValidity();
        textarea.setCustomValidity('');
        return;
      }
      const scope = 'post:create';
      const result = await withIdempotency(scope, (key) => portalApi.createPost({ content, zone: zone.value, anonymous: anonymous.checked }, key));
      form.reset();
      count.update();
      if (result.status === 201) {
        setFormMessage(error, '动态已公开发布。', { success: true });
        toast('动态已公开，愿它遇见友善的回应');
        loadPosts(false);
      } else if (result.status === 202) {
        setFormMessage(error, result.meta.message || '动态已提交人工复核。', { success: true });
        toast('动态已进入人工审核，结果会保留在角色主页', { type: 'warning' });
        const pending = createPostCard(result.data.post, handlers);
        replace(submissionContainer, section('刚提交的审核进度', pending, { kicker: '仅你可见的本次提交状态' }));
      }
    }, { errorContainer: error, busyLabel: '正在安全审核…' });
    return form;
  }

  function controls() {
    const sort = route.params.get('sort') === 'hot' ? 'hot' : 'new';
    const zone = route.params.get('zone') || '';
    const topic = route.params.get('topic') || '';
    const window = route.params.get('window') || '';
    const newest = h('button', { class: 'segment', type: 'button', 'aria-pressed': String(sort === 'new'), onclick: () => updateParams(route, { sort: 'new', post: null }) }, '最新');
    const hottest = h('button', { class: 'segment', type: 'button', 'aria-pressed': String(sort === 'hot'), onclick: () => updateParams(route, { sort: 'hot', post: null }) }, '最热');
    const zones = zoneSelect('feed-zone-filter', zone, true);
    zones.classList.add('filter-select');
    zones.setAttribute('aria-label', '按校园区块筛选');
    zones.addEventListener('change', () => updateParams(route, { zone: zones.value, post: null }));
    const windows = h('select', { class: 'select filter-select', id: 'feed-window-filter', 'aria-label': '按时间窗口筛选' },
      option('', '全部时间', !window), Object.entries(WINDOW_LABELS).map(([value, label]) => option(value, label, value === window)));
    windows.addEventListener('change', () => updateParams(route, { window: windows.value, post: null }));
    const topicInput = h('input', { class: 'input', id: 'feed-topic-filter', name: 'topic', value: topic, maxlength: '40', autocomplete: 'off', spellcheck: 'false', placeholder: '输入话题词…', 'aria-label': '按话题筛选' });
    const topicForm = h('form', { class: 'topic-filter', role: 'search' }, topicInput,
      h('button', { class: 'btn btn-secondary', type: 'submit', 'aria-label': '搜索话题' }, icon('search'), '筛选'));
    topicForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = topicInput.value.trim();
      if (!value) { updateParams(route, { topic: null, post: null }); return; }
      updateParams(route, { topic: value, sort: 'hot', post: null });
    });
    const active = h('div', { class: 'active-filters' });
    if (topic) active.append(h('a', { class: 'filter-chip', href: routeHash('feed', { sort, zone, window }) }, `话题：${topic}`, icon('close')));
    if (zone) active.append(h('a', { class: 'filter-chip', href: routeHash('feed', { sort, topic, window }) }, `区块：${zone}`, icon('close')));
    if (window) active.append(h('a', { class: 'filter-chip', href: routeHash('feed', { sort, topic, zone }) }, WINDOW_LABELS[window] || window, icon('close')));
    return h('div', {}, h('div', { class: 'feed-controls', 'aria-label': '信息流排序与筛选' },
      h('div', { class: 'segmented', 'aria-label': '排序方式' }, newest, hottest), zones, windows, topicForm), active);
  }

  function renderCards() {
    if (!items.length) {
      replace(listContainer, emptyState('这页手账还是空白', route.params.get('topic') ? '这个话题下暂时没有匹配的公开动态，试试清除话题或时间筛选。' : '没有符合当前条件的公开动态，调整筛选或写下第一条吧。', {
        action: h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { composerForm?.querySelector('textarea')?.focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, '写下动态')
      }));
      return;
    }
    replace(listContainer, items.map((post) => createPostCard(post, handlers)));
  }

  function renderPagination() {
    if (!items.length) { replace(paginationContainer); return; }
    if (!hasMore) {
      replace(paginationContainer, h('p', { class: 'feed-end', text: '— 这一页校园手账已读完 —' }));
      return;
    }
    const more = h('button', { class: 'btn btn-secondary load-more', type: 'button', text: '加载更多校园动态' });
    more.addEventListener('click', () => loadPosts(true));
    replace(paginationContainer, more);
  }

  async function loadPosts(append = false) {
    if (loading || (append && (!nextCursor || !hasMore))) return;
    loading = true;
    if (!append) replace(listContainer, skeleton({ rows: 3 }));
    const more = paginationContainer.querySelector('button');
    if (more) { more.disabled = true; more.textContent = '正在加载…'; }
    const query = {
      sort: route.params.get('sort') === 'hot' ? 'hot' : 'new', limit: 12,
      zone: route.params.get('zone') || '', window: route.params.get('window') || '',
      ...(append ? { cursor: nextCursor } : {})
    };
    const topic = route.params.get('topic') || '';
    try {
      const result = topic ? await portalApi.topicPosts(topic, query, controller.signal) : await portalApi.posts({ ...query, topic }, controller.signal);
      items = append ? [...items, ...result.data.items] : result.data.items;
      nextCursor = result.meta.nextCursor || null;
      hasMore = Boolean(result.meta.hasMore);
      renderCards();
      renderPagination();
      if (result.meta.rankedBy && result.meta.rankedBy !== 'new') {
        paginationContainer.setAttribute('data-ranking-source', result.meta.rankedBy);
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (!append) replace(listContainer, errorState(error, { title: '信息流暂时无法加载', onRetry: () => loadPosts(false) }));
      else toast(errorMessage(error), { type: 'error', requestId: error.requestId, retryAfter: error.retryAfter });
    } finally {
      loading = false;
      if (more?.isConnected) { more.disabled = false; more.textContent = '加载更多校园动态'; }
    }
  }

  async function loadDetail() {
    replace(detailContainer, skeleton({ rows: 3 }));
    try {
      const result = await portalApi.getPost(deepLinkId, controller.signal);
      const card = createPostCard(result.data.post, handlers, { detail: true });
      replace(detailContainer, card);
      if (result.data.post.status === 'published') {
        card.commentsContainer.hidden = false;
        card.commentButton.setAttribute('aria-expanded', 'true');
        mountComments(result.data.post, card.commentsContainer, handlers);
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      replace(detailContainer, errorState(error, { title: '这条动态无法打开', onRetry: loadDetail }),
        h('div', { class: 'button-row', style: { justifyContent: 'center' } }, h('a', { class: 'btn btn-secondary', href: routeHash('feed'), text: '返回完整信息流' })));
    }
  }

  if (deepLinkId) {
    detailContainer = h('div', {});
    replace(main, h('a', { class: 'inline-link detail-back', href: routeHash('feed') }, icon('arrow'), '返回校园信息流'), detailContainer);
    document.title = `动态 #${deepLinkId} · 青禾校园圈`;
    loadDetail();
  } else {
    listContainer = h('div', { class: 'post-list', 'aria-live': 'polite', 'aria-busy': 'true' });
    paginationContainer = h('div', {});
    submissionContainer = h('div', { class: 'submission-strip' });
    composerForm = composer();
    replace(main, pageHeading('CAMPUS STREAM', '校园信息流', '五个校园区块，同一份真实日常。公开表达、友善互动，也保留修改与退出的权利。'),
      composerForm, submissionContainer, controls(), listContainer, paginationContainer);
    loadPosts(false).finally(() => listContainer.setAttribute('aria-busy', 'false'));
  }

  loadRankingRail(aside, { title: '校园热帖', window: route.params.get('window') || '24h' });
  addRoleShortcuts(aside, session);
  aside.append(h('p', { class: 'rail-footer-note', text: '发布即表示愿意共同维护真实、友善、保护隐私的校园表达空间。' }));
  return () => controller.abort();
}
