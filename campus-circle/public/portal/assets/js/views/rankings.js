import { portalApi } from '../services/api.js';
import { routeHash, updateParams } from '../services/router.js';
import { h, replace, formatDate, formatFullDate, formatNumber, percent, WINDOW_LABELS } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { emptyState, errorState, skeleton } from '../components/ui.js';
import { pageHeading, section, railSection } from '../components/layout.js';
import { addRoleShortcuts, hotPostList } from '../components/ranking.js';

function summary(totals) {
  const items = [
    { value: totals.posts, label: '公开动态' },
    { value: totals.interactions, label: '互动总数' },
    { value: totals.topics, label: '有效话题' }
  ];
  return h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } }, items.map((item) => h('div', { class: 'stat' },
    h('strong', { class: 'stat-value', text: formatNumber(item.value) }), h('span', { class: 'stat-label', text: item.label }))));
}

function topicsList(topics, window) {
  if (!topics.length) return emptyState('暂时没有有效话题', '至少两条动态提及同一话题后，才会进入话题榜。', { compact: true });
  return h('ol', { class: 'rank-list' }, topics.map((topic, index) => h('li', { class: 'rank-item' },
    h('span', { class: 'rank-index', text: String(index + 1).padStart(2, '0'), 'aria-hidden': 'true' }),
    h('div', { class: 'rank-main' },
      h('a', { class: 'rank-link', href: routeHash('feed', { topic: topic.word, window, sort: 'hot' }), text: `# ${topic.word}` }),
      topic.topPost?.content ? h('p', { class: 'rank-excerpt', text: topic.topPost.content }) : null,
      h('div', { class: 'rank-stats' }, h('span', { text: `${formatNumber(topic.posts)} 条动态` }), h('span', { text: `${formatNumber(topic.interactions)} 次互动` }),
        h('span', { text: `负面 ${percent(topic.negativeRatio)}` }), topic.lastAt ? h('span', { text: `最近 ${formatDate(topic.lastAt)}` }) : null)),
    h('span', { class: 'heat' }, formatNumber(topic.heat), h('small', { text: '话题热度' }))
  )));
}

function zonesList(zones, window) {
  if (!zones.length) return emptyState('暂时没有区块数据', '当前窗口还没有可统计的公开动态。', { compact: true });
  return h('ol', { class: 'rank-list' }, zones.map((zone, index) => h('li', { class: 'rank-item' },
    h('span', { class: 'rank-index', text: String(index + 1).padStart(2, '0'), 'aria-hidden': 'true' }),
    h('div', { class: 'rank-main' },
      h('a', { class: 'rank-link', href: routeHash('feed', { zone: zone.name, window, sort: 'hot' }), text: zone.name }),
      h('div', { class: 'rank-stats' }, h('span', { text: `${formatNumber(zone.posts)} 条动态` }), h('span', { text: `${formatNumber(zone.interactions)} 次互动` }),
        h('span', { text: `负面 ${formatNumber(zone.negative)} 条 · ${percent(zone.negativeRatio)}` }))),
    h('span', { class: 'heat' }, formatNumber(zone.heat), h('small', { text: '区块热度' }))
  )));
}

export function renderRankings({ main, aside, route, session }) {
  const controller = new AbortController();
  const requested = route.params.get('window') || '24h';
  const window = Object.hasOwn(WINDOW_LABELS, requested) ? requested : '24h';
  const panel = h('div', { role: 'region', 'aria-live': 'polite', 'aria-label': `${WINDOW_LABELS[window]}热榜结果` });
  const tabs = h('div', { class: 'window-tabs', role: 'tablist', 'aria-label': '热榜统计窗口' },
    Object.entries(WINDOW_LABELS).map(([value, label]) => h('button', {
      class: 'window-tab', type: 'button', role: 'tab', id: `window-${value}`, 'aria-selected': String(value === window),
      tabindex: value === window ? '0' : '-1', onclick: () => updateParams(route, { window: value })
    }, label)));
  tabs.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const values = Object.keys(WINDOW_LABELS);
    let index = values.indexOf(window);
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = values.length - 1;
    else index = (index + (event.key === 'ArrowRight' ? 1 : -1) + values.length) % values.length;
    updateParams(route, { window: values[index] });
  });
  replace(main, pageHeading('CAMPUS PULSE', '校园热榜', '同一统计口径下的话题、区块与热帖。点击任一项目，下钻到原始校园动态。'), tabs, panel);
  replace(panel, h('div', { class: 'ranking-sections' },
    section('榜单摘要', skeleton({ rows: 1 })), section('话题 Top 8', skeleton({ rows: 2 })), section('区块热度', skeleton({ rows: 2 })), section('热帖 Top 10', skeleton({ rows: 3 }))));
  document.title = `${WINDOW_LABELS[window]}热榜 · 青禾校园圈`;

  portalApi.rankings(window, controller.signal).then(({ data, meta }) => {
    const hot = hotPostList(data.hotPosts || [], { window });
    const stale = meta.stale ? h('div', { class: 'notice notice-warning', role: 'status' }, icon('warning'),
      h('span', { text: '热榜依赖暂时不可用，当前为过期缓存快照（stale）。数据仅作参考，不代表实时结果。' })) : null;
    replace(panel,
      h('div', { class: 'ranking-meta' }, h('span', {}, icon('clock'), `生成时间：${formatFullDate(data.generatedAt)}`),
        h('span', {}, icon('info'), meta.cached ? `缓存快照${meta.cacheAgeMs ? ` · ${Math.round(meta.cacheAgeMs / 1000)} 秒前` : ''}` : '本次实时重建')),
      stale,
      h('div', { class: 'ranking-sections' },
        section('榜单摘要', summary(data.totals || {}), { kicker: WINDOW_LABELS[data.window] || WINDOW_LABELS[window] }),
        section('话题 Top 8', topicsList(data.topics || [], window), { kicker: '至少两条动态提及' }),
        section('区块热度', zonesList(data.zones || [], window), { kicker: '五个固定校园区块' }),
        section('热帖 Top 10', hot || emptyState('当前窗口还没有热帖', '公开动态产生互动后，会按统一热度公式进入榜单。', { compact: true }), { kicker: '点击查看完整动态与评论' })
      )
    );
    const explanation = h('div', {},
      h('p', { class: 'panel-copy', text: '热度综合点赞、评论、分享与发布时间。话题、区块、热帖使用相同窗口和快照，避免跨口径比较。' }),
      h('ul', { class: 'password-rules' },
        h('li', { text: '缓存有效期为 60 秒' }),
        h('li', { text: 'stale 快照会明确标记，不伪装成实时结果' }),
        h('li', { text: '负面占比是辅助信号，不替代原文与人工判断' })),
      h('p', { class: 'rail-caption', text: `当前快照生成于 ${formatFullDate(data.generatedAt)}` })
    );
    replace(aside, railSection('如何阅读这张榜', explanation, { iconName: 'info' }));
    addRoleShortcuts(aside, session);
  }).catch((error) => {
    if (error.name === 'AbortError') return;
    replace(panel, errorState(error, { title: '热榜服务暂不可用', onRetry: () => updateParams(route, { window }, { replace: true }) }));
    const unavailable = h('div', { class: 'notice notice-error' }, icon('warning'), h('span', { text: '没有可用缓存时，热榜会明确显示不可用；主页与信息流仍可独立使用。' }));
    replace(aside, railSection('服务状态', unavailable, { iconName: 'info' }));
    addRoleShortcuts(aside, session);
  });
  return () => controller.abort();
}
