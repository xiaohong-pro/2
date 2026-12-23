import { portalApi } from '../services/api.js';
import { routeHash } from '../services/router.js';
import { h, replace, formatNumber, formatDate, relativeTime, percent, statusBadge, ROLE_LABELS } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { errorState, skeleton } from '../components/ui.js';
import { pageHeading, section, railSection } from '../components/layout.js';
import { hotPostList, rankingRailContent } from '../components/ranking.js';

const roleCopy = {
  student: { eyebrow: 'MY CAMPUS NOTES', title: '你的校园，今日有光。', description: '看看校园的新鲜事，也回望自己的表达与审核进度。' },
  moderator: { eyebrow: 'CAMPUS CARE DESK', title: '让每一种声音，被妥善对待。', description: '聚合待审内容与举报待办，从清晰的工作队列开始今天。' },
  leader: { eyebrow: 'CAMPUS OBSERVATORY', title: '看见校园的脉络与呼吸。', description: '从互动、情绪与区块热度中，了解校园此刻的真实状态。' }
};

function statGrid(items) {
  return h('div', { class: 'stat-grid' }, items.map((item) => h('div', { class: 'stat' },
    h('strong', { class: 'stat-value', text: item.value }),
    h('span', { class: 'stat-label', text: item.label }),
    item.note ? h('span', { class: 'stat-note', text: item.note }) : null
  )));
}

function quickLinks(navigation, role) {
  const desired = role === 'student' ? ['feed', 'rankings', 'knowledge'] : role === 'moderator' ? ['moderation', 'feed', 'rankings'] : ['analytics', 'twin', 'moderation'];
  const links = desired.map((id) => navigation.find((item) => item.id === id)).filter(Boolean);
  return h('div', { class: 'quick-grid' }, links.map((item) => h('a', {
    class: 'quick-link', href: String(item.href).replace(/^\/portal\//, '/portal/index.html')
  }, h('span', { class: 'quick-link-top' }, icon(item.id === 'feed' ? 'edit' : item.id === 'rankings' ? 'rankings' : item.id === 'knowledge' ? 'book' : item.id === 'moderation' ? 'shield' : item.id === 'analytics' ? 'chart' : 'twin'), icon('arrow')),
  h('span', { class: 'quick-link-label', text: item.label }))));
}

function studentView(data) {
  const student = data.student || { stats: {}, reviews: [] };
  const stats = student.stats || {};
  const statsPanel = statGrid([
    { value: formatNumber(stats.posts), label: '我的动态', note: '不含已删除内容' },
    { value: formatNumber(stats.likes), label: '收到点赞', note: '已公开动态累计' },
    { value: formatNumber(stats.comments), label: '收到评论', note: '公开评论累计' },
    { value: formatNumber(stats.pending), label: '审核中', note: '耐心等候复核结果' }
  ]);
  const reviews = student.reviews?.length ? h('ol', { class: 'review-list' }, student.reviews.map((review) => h('li', { class: 'review-item' },
    h('div', { class: 'review-item-top' }, h('a', { class: 'inline-link', href: routeHash('feed', { post: review.id }), text: `动态 #${review.id}` }),
      statusBadge(review.status), review.risk_level && review.risk_level !== 'none' ? statusBadge(review.risk_level) : null,
      h('span', { class: 'small muted', text: relativeTime(review.updated_at || review.created_at) })),
    review.review_reason ? h('p', { class: 'review-reason', text: `审核说明：${review.review_reason}` }) : h('p', { class: 'review-reason', text: '内容流程正常，可在信息流中查看互动。' })
  ))) : h('div', { class: 'state compact' }, icon('feed'), h('p', { class: 'state-title', text: '还没有审核记录' }), h('a', { class: 'inline-link', href: routeHash('feed') }, '写下第一条动态', icon('arrow')));
  return [section('我的校园手账', statsPanel, { kicker: '个人数据总览' }), section('最近审核与结果', reviews, { kicker: '最近 8 条' })];
}

const reportReasons = { spam: '垃圾信息', abuse: '辱骂攻击', privacy: '隐私风险', other: '其他问题' };

function moderatorView(data) {
  const moderator = data.moderator || { stats: {}, reports: [] };
  const stats = moderator.stats || {};
  const statsPanel = statGrid([
    { value: formatNumber(stats.pendingPosts), label: '待审动态', note: '按提交时间处理' },
    { value: formatNumber(stats.pendingComments), label: '待审评论', note: '一级评论队列' },
    { value: formatNumber(stats.handledToday), label: '今日处理', note: '今日已复核动态' },
    { value: formatNumber(stats.pendingReports), label: '举报待办', note: '等待核实与处置' }
  ]);
  const reports = moderator.reports?.length ? h('ol', { class: 'review-list' }, moderator.reports.map((report) => {
    const targetLink = report.target_type === 'post' ? routeHash('feed', { post: report.target_id }) : routeHash('feed');
    return h('li', { class: 'report-item' },
      h('div', { class: 'report-meta' }, statusBadge('pending', '待处理'), h('strong', { text: reportReasons[report.reason] || report.reason }),
        h('span', { class: 'small muted', text: `${report.target_type === 'post' ? '动态' : '评论'} #${report.target_id}` }),
        h('span', { class: 'small muted', text: relativeTime(report.created_at) })),
      report.details ? h('p', { class: 'report-details', text: report.details }) : h('p', { class: 'report-details', text: '举报人未填写补充说明。' }),
      h('a', { class: 'inline-link', href: targetLink }, report.target_type === 'post' ? '查看被举报动态' : '前往信息流核实', icon('arrow'))
    );
  })) : h('div', { class: 'state compact' }, icon('check'), h('p', { class: 'state-title', text: '举报待办已清空' }), h('p', { class: 'state-copy', text: '新的举报会按提交时间出现在这里。' }));
  return [section('今日审核队列', statsPanel, { kicker: '实时工作数据' }), section('需要核实的举报', reports, { kicker: '最早提交优先' })];
}

function leaderView(data) {
  const leader = data.leader || { stats: {}, zones: [], riskWarnings: [] };
  const stats = leader.stats || {};
  const statsPanel = statGrid([
    { value: formatNumber(stats.todayPosts), label: '今日动态', note: '今日公开内容' },
    { value: formatNumber(stats.interactions), label: '今日互动', note: '赞、评论与分享' },
    { value: percent(stats.negativeRatio), label: '负面情绪占比', note: '今日公开动态口径' },
    { value: formatNumber(stats.riskWarnings), label: '风险预警', note: '近 24 小时需关注' }
  ]);
  const zones = leader.zones || [];
  const max = Math.max(1, ...zones.map((zone) => Number(zone.interactions) || 0));
  const zoneList = zones.length ? h('div', {}, zones.map((zone) => h('div', { class: 'zone-row' },
    h('a', { class: 'inline-link', href: routeHash('feed', { zone: zone.zone, window: '24h', sort: 'hot' }), text: zone.zone }),
    h('div', { class: 'meter', role: 'img', 'aria-label': `${zone.zone} 互动 ${zone.interactions} 次` }, h('div', { class: 'meter-fill', style: { width: `${Math.max(2, Math.round(Number(zone.interactions || 0) / max * 100))}%` } })),
    h('span', { class: 'small muted', text: `${formatNumber(zone.interactions)} 次 · 负面 ${percent(zone.negativeRatio)}` })
  ))) : h('p', { class: 'muted', text: '近 24 小时暂无公开区块数据。' });
  const warnings = leader.riskWarnings?.length ? h('ol', { class: 'review-list' }, leader.riskWarnings.map((warning) => h('li', { class: 'review-item' },
    h('div', { class: 'review-item-top' }, statusBadge(warning.risk_level === 'high' ? 'high' : 'medium', warning.risk_level === 'high' ? '高风险' : '负面情绪'),
      h('a', { class: 'inline-link', href: routeHash('feed', { post: warning.id }), text: `动态 #${warning.id} · ${warning.zone}` })),
    h('p', { class: 'review-reason', text: `${formatDate(warning.created_at)} · 建议结合原文与实际场景核实，不仅凭标签判断。` })
  ))) : h('div', { class: 'state compact' }, icon('check'), h('p', { class: 'state-title', text: '近 24 小时暂无风险预警' }));
  return [section('校园运行摘要', statsPanel, { kicker: '今日与近 24 小时' }), section('区块互动热度', zoneList, { kicker: '近 24 小时' }), section('需要留意的信号', warnings, { kicker: '风险标签仅作辅助' })];
}

function latestPosts(items) {
  if (!items?.length) return h('div', { class: 'state compact' }, icon('feed'), h('p', { class: 'state-title', text: '校园此刻很安静' }), h('p', { class: 'state-copy', text: '新的公开动态会在这里与你见面。' }));
  return h('ol', { class: 'review-list' }, items.map((post) => h('li', { class: 'review-item' },
    h('div', { class: 'review-item-top' }, h('strong', { text: post.author?.name || '同学' }), h('span', { class: 'small muted', text: post.zone }),
      h('span', { class: 'small muted', text: relativeTime(post.createdAt) })),
    h('p', { class: 'rank-excerpt', text: post.content }),
    h('a', { class: 'inline-link', href: routeHash('feed', { post: post.id }) }, `查看动态 · ${formatNumber(post.likeCount)} 赞 ${formatNumber(post.commentCount)} 评论`, icon('arrow'))
  )));
}

function homeTodos(data) {
  const role = data.user.role;
  let items;
  if (role === 'student') {
    const stats = data.student?.stats || {};
    const rejected = (data.student?.reviews || []).filter((review) => review.status === 'rejected').length;
    items = [
      { label: `${formatNumber(stats.pending)} 条内容等待审核`, note: '结果会保留在最近审核中', href: routeHash('home') },
      { label: rejected ? `${rejected} 条内容可查看审核说明` : '近期没有未通过内容', note: '编辑后会重新进入审核', href: routeHash('feed') },
      { label: '记录今天的校园片段', note: '公开表达也需要友善边界', href: routeHash('feed') }
    ];
  } else if (role === 'moderator') {
    const stats = data.moderator?.stats || {};
    items = [
      { label: `${formatNumber(stats.pendingPosts)} 条动态待审`, note: '前往审核台处理', href: '/#admin' },
      { label: `${formatNumber(stats.pendingComments)} 条评论待审`, note: '按队列逐一复核', href: '/#admin' },
      { label: `${formatNumber(stats.pendingReports)} 条举报待核实`, note: '结合原文判断', href: routeHash('home') }
    ];
  } else {
    const stats = data.leader?.stats || {};
    items = [
      { label: `${formatNumber(stats.riskWarnings)} 个风险信号`, note: '近 24 小时需关注', href: routeHash('home') },
      { label: '查看舆情趋势', note: '进入伙伴舆情看板', href: '/#analytics' },
      { label: '核对区块热度', note: '从热榜下钻到原文', href: routeHash('rankings', { window: '24h' }) }
    ];
  }
  return h('ul', { class: 'todo-list' }, items.map((item) => h('li', { class: 'todo-item' }, h('span', { class: 'todo-mark' }),
    h('div', { class: 'todo-copy' }, h('a', { class: 'todo-label', href: item.href, text: item.label }), h('span', { class: 'todo-note', text: item.note })))));
}

function mountHomeRail(aside, data) {
  const todo = railSection(data.user.role === 'student' ? '我的手账待办' : '当前工作待办', homeTodos(data), { caption: '根据角色主页实时数据整理' });
  const container = h('div', {});
  const rank = railSection('此刻热议', container, { iconName: 'flame', caption: '24 小时窗口 · Top 5' });
  aside.replaceChildren(todo, rank, h('p', { class: 'rail-footer-note', text: '热度只是校园的一种切面。阅读原文、尊重语境，再作出判断。' }));
  const renderRanking = (ranking) => replace(container, rankingRailContent(ranking, { onRetry: async () => {
    replace(container, skeleton({ rows: 4, compact: true }));
    try {
      const result = await portalApi.rankings('24h');
      renderRanking({ available: true, items: result.data.hotPosts.slice(0, 5), stale: result.meta.stale, generatedAt: result.data.generatedAt });
    } catch (error) { replace(container, errorState(error, { compact: true, title: '热榜暂时留白' })); }
  } }));
  renderRanking(data.ranking);
}

export function renderHome({ main, aside, session }) {
  const controller = new AbortController();
  const copy = roleCopy[session.user.role] || roleCopy.student;
  replace(main, pageHeading(copy.eyebrow, copy.title, copy.description), skeleton({ rows: 4 }));
  replace(aside, railSection('当前工作待办', skeleton({ rows: 3, compact: true })), railSection('此刻热议', skeleton({ rows: 4, compact: true }), { iconName: 'flame' }));

  portalApi.home(controller.signal).then(({ data }) => {
    const roleContent = data.user.role === 'moderator' ? moderatorView(data) : data.user.role === 'leader' ? leaderView(data) : studentView(data);
    const greeting = h('p', { class: 'welcome-line', text: `${data.user.name} · ${ROLE_LABELS[data.user.role]} · 学号 ${data.user.studentNo}` });
    replace(main, pageHeading(copy.eyebrow, copy.title, copy.description, h('a', { class: 'btn btn-primary', href: routeHash('feed') }, icon('plus'), '发布动态')),
      greeting, section('从这里开始', quickLinks(data.navigation || [], data.user.role), { kicker: '按服务端权限生成' }),
      ...roleContent, section('最新校园动态', latestPosts(data.latest), { kicker: '公开展示 · 最近 5 条' }));
    mountHomeRail(aside, data);
  }).catch((error) => {
    if (error.name === 'AbortError') return;
    if (error.name !== 'ApiError') console.error('[portal-home]', error);
    replace(main, pageHeading(copy.eyebrow, copy.title, copy.description), errorState(error, { title: '角色主页暂时无法打开' }));
    import('../components/ranking.js').then(({ loadRankingRail }) => {
      if (!controller.signal.aborted) {
        replace(aside);
        loadRankingRail(aside);
      }
    }).catch(() => {});
  });
  return () => controller.abort();
}
