(() => {
const ZONES = [
  { id: 'dorm', name: '宿舍区' },
  { id: 'teach', name: '教学楼 A' },
  { id: 'library', name: '图书馆' },
  { id: 'canteen', name: '第三食堂' },
  { id: 'field', name: '操场' }
];
const ZONE_NAME = Object.fromEntries(ZONES.map((zone) => [zone.id, zone.name]));
const WINDOW_LABEL = { '30m': '近 30 分钟', '24h': '近 24 小时', '7d': '近 7 天' };
const EMOTION = {
  positive: { label: '正面', color: '#1F7A5C' },
  neutral: { label: '中性', color: '#C9C5B6' },
  negative: { label: '负面', color: '#B03A2E' }
};
const RISK_COLOR = { L1: '#8B948D', L2: '#B4693F', L3: '#B03A2E', L4: '#7A1F1A' };

const $ = (sel) => document.querySelector(sel);

const els = {
  tabs: $('#opTabs'),
  meta: $('#opMeta'),
  delayTag: $('#opDelayTag'),
  syncTag: $('#opSyncTag'),
  windowTabs: $('#opWindowTabs'),
  zoneFilter: $('#opZoneFilter'),
  exportBtn: $('#opExportBtn'),
  exportLink: $('#opExportLink'),
  panels: Array.from(document.querySelectorAll('.op-panel')),
  kpis: $('#opKpis'),
  trend: $('#opTrend'),
  trendMeta: $('#opTrendMeta'),
  trendNote: $('#opTrendNote'),
  zoneTable: $('#opZoneTable'),
  zoneMeta: $('#opZoneMeta'),
  zoneNote: $('#opZoneNote'),
  emotionMeta: $('#opEmotionMeta'),
  donut: $('#opDonut'),
  donutLegend: $('#opDonutLegend'),
  emotionNote: $('#opEmotionNote'),
  regionList: $('#opRegionList'),
  regionNote: $('#opRegionNote'),
  zoneDetail: $('#opZoneDetail'),
  attentionMeta: $('#opAttentionMeta'),
  attentionList: $('#opAttentionList'),
  aiMeta: $('#opAiMeta'),
  aiStats: $('#opAiStats'),
  topicBars: $('#opTopicBars'),
  aiNote: $('#opAiNote'),
  hotMeta: $('#opHotMeta'),
  criteria: $('#opCriteria'),
  hotList: $('#opHotList'),
  hotTwin: $('#opHotTwin'),
  foot: $('#opFoot'),
  toast: $('#toast')
};

const state = {
  panel: 'overview',
  window: '24h',
  zone: 'all',
  activeZone: null,
  zoneDetail: null,
  expandedAttention: null,
  expandedHot: null,
  loading: false,
  data: { overview: null, emotion: null, hotspots: null }
};

const TWIN_ZONE = {
  dorm: { id: 'dorm-songyuan', name: '松苑宿舍楼' },
  teach: { id: 'boxue-1', name: '博学楼1号楼' },
  library: { id: 'library', name: '图书馆' },
  canteen: { id: 'canteen-3', name: '第三食堂（梅苑餐厅）' },
  field: { id: 'sports-field', name: '南湖运动场' }
};

function twinHref({ zone = '', topic = '', window: windowKey = state.window } = {}) {
  const params = new URLSearchParams();
  if (zone) params.set('zone', zone);
  if (topic) params.set('topic', topic);
  if (windowKey) params.set('window', windowKey);
  return `#twin?${params.toString()}`;
}

let toastTimer;
function toast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

const pad = (value) => String(value).padStart(2, '0');
const pct = (ratio) => `${Math.round((Number(ratio) || 0) * 100)}%`;
const clip = (text, size) => (String(text || '').length > size ? `${String(text).slice(0, size)}…` : String(text || ''));
const fmtNum = (value) => Number(value || 0).toLocaleString('zh-CN');

function fmtClock(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return sameDay ? time : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}

function deltaNode(delta) {
  const span = el('span', 'op-delta');
  if (delta === null || delta === undefined) {
    span.textContent = '新增';
    span.classList.add('is-new');
  } else if (delta > 0) {
    span.textContent = `+${delta}%`;
    span.classList.add('is-up');
  } else if (delta < 0) {
    span.textContent = `${delta}%`;
    span.classList.add('is-down');
  } else {
    span.textContent = '持平';
    span.classList.add('is-flat');
  }
  return span;
}

/* ------------------------------ 数据加载 ------------------------------ */

async function loadData() {
  if (state.loading) return;
  state.loading = true;
  try {
    const windowKey = state.window;
    const zoneQuery = state.zone === 'all' ? '' : `&zone=${state.zone}`;
    const [overview, emotion, hotspots] = await Promise.all([
      api(`/api/opinion/overview?window=${windowKey}${zoneQuery}`),
      api(`/api/opinion/emotion?window=${windowKey}`),
      api(`/api/opinion/hotspots?window=${windowKey}`)
    ]);
    state.data = { overview, emotion, hotspots };
    if (state.activeZone) {
      try {
        state.zoneDetail = await api(`/api/opinion/zone/${state.activeZone}?window=${windowKey}`);
      } catch {
        state.activeZone = null;
        state.zoneDetail = null;
      }
    }
    renderAll();
  } catch (error) {
    toast(error.message);
  } finally {
    state.loading = false;
  }
}

/* ------------------------------ 数据概览 ------------------------------ */

function renderKpis(overview) {
  els.delayTag.textContent = overview.dataDelayNote || '数据延迟 12s';
  els.kpis.innerHTML = '';
  overview.kpi.forEach((item) => {
    const card = el('div', 'statcard op-kpi');
    card.dataset.kpi = item.key;
    card.appendChild(el('span', 'statcard__label', item.name));
    card.appendChild(el('strong', 'statcard__value', fmtNum(item.value)));
    const note = el('div', 'statcard__hint op-kpi__note');
    note.appendChild(document.createTextNode('较上一周期 '));
    note.appendChild(deltaNode(item.delta));
    card.appendChild(note);
    card.appendChild(el('span', 'op-kpi__hint', item.hint));
    els.kpis.appendChild(card);
  });
}

function renderTrend(overview) {
  const trend = overview.trend || [];
  const width = 960;
  const height = 236;
  const padLeft = 42;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxPosts = Math.max(1, ...trend.map((item) => item.posts));
  const maxInteractions = Math.max(1, ...trend.map((item) => item.interactions));
  const step = plotW / Math.max(1, trend.length);
  const barW = Math.max(4, Math.min(22, step * 0.52));

  const parts = [`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="分时发帖量柱状图">`];
  for (let g = 0; g <= 2; g += 1) {
    const value = Math.round((maxPosts * (2 - g)) / 2);
    const y = padTop + (plotH * g) / 2;
    parts.push(
      `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#E4E2D9" stroke-width="1" ${g === 2 ? '' : 'stroke-dasharray="3 4"'}/>`,
      `<text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#8B948D">${value}</text>`
    );
  }

  const labelEvery = trend.length <= 6 ? 1 : trend.length <= 24 ? 4 : 1;
  trend.forEach((item, index) => {
    const cx = padLeft + step * index + step / 2;
    const x = cx - barW / 2;
    const baseY = padTop + plotH;
    const postH = (item.posts / maxPosts) * plotH;
    const negH = (item.negative / maxPosts) * plotH;
    const showLabel = index % labelEvery === 0 || index === trend.length - 1;

    parts.push(`<g class="op-bar" data-index="${index}">`);
    parts.push(
      `<rect class="op-bar__hit" x="${padLeft + step * index}" y="${padTop}" width="${step}" height="${plotH}" fill="transparent"></rect>`
    );
    if (item.posts > 0) {
      parts.push(`<rect x="${x}" y="${baseY - postH}" width="${barW}" height="${postH}" rx="3" fill="#BFDACE"></rect>`);
      if (item.negative > 0) {
        parts.push(
          `<rect x="${x}" y="${baseY - negH}" width="${barW}" height="${Math.max(2, negH)}" rx="2" fill="#B03A2E" opacity="0.84"></rect>`
        );
      }
    } else {
      parts.push(`<rect x="${x}" y="${baseY - 2}" width="${barW}" height="2" rx="1" fill="#E4E2D9"></rect>`);
    }
    if (showLabel) {
      parts.push(
        `<text x="${cx}" y="${height - 9}" text-anchor="middle" font-size="10" fill="#8B948D">${item.label}</text>`
      );
    }
    parts.push('</g>');
  });

  if (trend.every((item) => item.posts === 0)) {
    parts.push(
      `<text x="${padLeft + plotW / 2}" y="${padTop + plotH / 2}" text-anchor="middle" font-size="12" fill="#8B948D">当前窗口暂无发帖数据，切换更长时间窗口试试</text>`
    );
  }
  parts.push('</svg>');
  els.trend.innerHTML = `${parts.join('')}<div class="op-tip" id="opTrendTip" hidden></div>`;

  const tooltip = $('#opTrendTip');
  const showTip = (event) => {
    const bar = event.target.closest?.('.op-bar');
    if (!bar || !tooltip) return;
    const item = trend[Number(bar.dataset.index)];
    if (!item) return;
    tooltip.innerHTML = '';
    tooltip.appendChild(el('strong', null, `${item.label} 时段`));
    tooltip.appendChild(el('span', null, `发布 ${item.posts} 条 · 互动 ${item.interactions}`));
    tooltip.appendChild(el('span', null, `正面 ${item.positive} · 中性 ${item.neutral} · 负面 ${item.negative}`));
    tooltip.hidden = false;
    const box = els.trend.getBoundingClientRect();
    const x = Math.min(box.width - 170, Math.max(8, event.clientX - box.left + 12));
    const y = Math.max(8, event.clientY - box.top - 56);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  };
  els.trend.onmousemove = showTip;
  els.trend.onmouseleave = () => {
    if (tooltip) tooltip.hidden = true;
  };

  const totalPosts = trend.reduce((sum, item) => sum + item.posts, 0);
  const totalInteractions = trend.reduce((sum, item) => sum + item.interactions, 0);
  const totalNegative = trend.reduce((sum, item) => sum + item.negative, 0);
  els.trendMeta.textContent = `${WINDOW_LABEL[overview.window]} · ${totalPosts} 条动态 · 互动 ${totalInteractions} · 负面 ${totalNegative}`;
  const focus = overview.focusZone === 'all' ? '' : ` · 当前仅显示 ${ZONE_NAME[overview.focusZone]}`;
  els.trendNote.textContent = (overview.peak
    ? `峰值出现在 ${overview.peak.label} 时段，共 ${overview.peak.posts} 条（其中负面 ${overview.peak.negative} 条）；柱高按发布量等比缩放，红色部分为负面动态。`
    : '当前窗口暂无发布数据，切换更长时间窗口或发布一条动态后再看。') + focus;
}

function renderZoneTable(overview) {
  els.zoneTable.innerHTML = '';
  const header = el('div', 'op-zrow op-zrow--head');
  ['区块', '发布量', '互动量', '负面占比', '热度值', '热度条', '环比'].forEach((label) =>
    header.appendChild(el('span', null, label))
  );
  els.zoneTable.appendChild(header);

  if (!overview.zones.length) {
    els.zoneTable.appendChild(el('p', 'cempty', '当前窗口暂无区块数据。'));
    els.zoneMeta.textContent = '';
    els.zoneNote.textContent = '';
    return;
  }

  overview.zones.forEach((zone) => {
    const row = el('button', 'op-zrow op-zrow--row');
    row.type = 'button';
    row.dataset.zone = zone.id;
    row.title = state.zone === zone.id ? '再次点击取消区域筛选' : `只看${zone.name}`;
    row.classList.toggle('is-active', state.zone === zone.id);

    const name = el('span', 'op-zrow__name');
    name.appendChild(el('i', 'op-zrow__rank', String(zone.rank)));
    name.appendChild(document.createTextNode(zone.name));
    if (zone.alert) {
      const alert = el('i', 'op-alertdot');
      alert.title = '负面占比超过 20% 且热度排名前二';
      name.appendChild(alert);
    }
    row.appendChild(name);

    row.appendChild(el('span', null, fmtNum(zone.posts)));
    row.appendChild(el('span', null, fmtNum(zone.interactions)));

    const ratio = el('span', zone.negativeRatio >= 0.2 ? 'op-zrow__ratio is-high' : 'op-zrow__ratio', pct(zone.negativeRatio));
    row.appendChild(ratio);

    row.appendChild(el('strong', 'op-zrow__heatnum', String(zone.heat)));

    const bar = el('span', 'op-zrow__bar');
    const fill = el('i');
    fill.style.width = `${Math.max(zone.heat > 0 ? 4 : 0, zone.heat)}%`;
    bar.appendChild(fill);
    row.appendChild(bar);

    const deltaWrap = el('span', 'op-zrow__delta');
    deltaWrap.appendChild(deltaNode(zone.delta));
    row.appendChild(deltaWrap);

    row.addEventListener('click', () => {
      setZoneFilter(state.zone === zone.id ? 'all' : zone.id);
    });
    els.zoneTable.appendChild(row);
  });

  els.zoneMeta.textContent = `${overview.label} · 窗口内共 ${overview.totals.posts} 条动态`;
  const focus = overview.focusZone === 'all'
    ? ''
    : ` · 已筛选：${ZONE_NAME[overview.focusZone]}（再次点击该行或“全部区域”可取消）`;
  els.zoneNote.textContent = `热度按窗口内加权互动量归一化（发布 3、评论 3、点赞 1、转发 5；30 分钟窗口按 30 分钟半衰期衰减），最热区块恒为 100；红星标记为“排名前二 + 动态数 ≥2 + 负面占比 >20%”的预警区块。${focus}`;
}

function renderZoneFilter() {
  els.zoneFilter.innerHTML = '';
  const options = [{ id: 'all', name: '全部区域' }, ...ZONES];
  options.forEach((option) => {
    const button = el('button', `op-chip${state.zone === option.id ? ' is-active' : ''}`, option.name);
    button.type = 'button';
    button.dataset.zone = option.id;
    button.addEventListener('click', () => setZoneFilter(option.id));
    els.zoneFilter.appendChild(button);
  });
}

/* ------------------------------ 情绪分析 ------------------------------ */

function renderDonut(emotion) {
  const dist = emotion.distribution;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = [];
  ['positive', 'neutral', 'negative'].forEach((key) => {
    const value = Number(dist[key]) || 0;
    if (value <= 0) return;
    const length = value * circumference;
    segments.push(
      `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="${EMOTION[key].color}" stroke-width="18" ` +
        `stroke-dasharray="${length.toFixed(1)} ${(circumference - length).toFixed(1)}" ` +
        `stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 70 70)"></circle>`
    );
    offset += length;
  });

  const positivePct = emotion.total ? Math.round((dist.positive || 0) * 100) : 0;
  els.donut.innerHTML =
    `<svg viewBox="0 0 140 140" role="img" aria-label="情绪分布环形图">` +
    `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="#EFEDE5" stroke-width="18"></circle>` +
    segments.join('') +
    `<text x="70" y="66" text-anchor="middle" class="op-donut__num">${emotion.total ? `${positivePct}%` : '—'}</text>` +
    `<text x="70" y="84" text-anchor="middle" class="op-donut__cap">正向占比</text>` +
    `</svg>`;

  els.donutLegend.innerHTML = '';
  ['positive', 'neutral', 'negative'].forEach((key) => {
    const item = el('div', 'op-legend__item');
    const dot = el('i', 'op-legend__dot');
    dot.style.background = EMOTION[key].color;
    item.appendChild(dot);
    item.appendChild(el('span', null, EMOTION[key].label));
    item.appendChild(el('strong', null, `${emotion.distributionCounts[key]} 条`));
    item.appendChild(el('span', 'op-legend__pct', pct(dist[key])));
    els.donutLegend.appendChild(item);
  });

  els.emotionMeta.textContent = `${WINDOW_LABEL[emotion.window]} · ${emotion.total} 条内容`;
  const score = Number(emotion.averageScore || 0);
  const mood = score >= 0.15 ? '整体偏正面' : score <= -0.15 ? '整体偏负面' : '整体情绪平稳';
  els.emotionNote.textContent =
    `${mood}，平均情绪指数 ${score.toFixed(2)}（-1 负面 ~ +1 正面）。` +
    `情绪来源：C++ 词典 ${emotion.emotionSources.cpp} 条 / AI 语义 ${emotion.emotionSources.ai} 条。`;
}

function renderRegions(emotion) {
  els.regionList.innerHTML = '';
  const maxTotal = Math.max(1, ...emotion.regionCompare.map((item) => item.total));

  emotion.regionCompare.forEach((region) => {
    const row = el('button', `op-region${state.activeZone === region.id ? ' is-active' : ''}`);
    row.type = 'button';
    row.dataset.zone = region.id;

    const head = el('div', 'op-region__head');
    head.appendChild(el('strong', null, region.name));
    const negTagClass = region.negativeRatio >= 0.2 ? 'op-tag op-tag--danger' : region.negativeRatio >= 0.1 ? 'op-tag op-tag--warn' : 'op-tag op-tag--pos';
    head.appendChild(el('span', negTagClass, `负面 ${pct(region.negativeRatio)}`));
    head.appendChild(el('span', 'op-region__count', `${region.total} 条`));
    row.appendChild(head);

    const bar = el('div', 'op-region__bar');
    const inner = el('div', 'op-region__inner');
    inner.style.width = `${Math.max(region.total ? 26 : 14, Math.round((region.total / maxTotal) * 100))}%`;
    ['positive', 'neutral', 'negative'].forEach((key) => {
      const ratio = Number(region[key]) || 0;
      if (ratio <= 0) return;
      const seg = el('i', `op-region__seg op-region__seg--${key}`);
      seg.style.width = `${ratio * 100}%`;
      seg.title = `${EMOTION[key].label} ${pct(ratio)}`;
      inner.appendChild(seg);
    });
    bar.appendChild(inner);
    row.appendChild(bar);

    row.addEventListener('click', () => {
      if (state.activeZone === region.id) {
        state.activeZone = null;
        state.zoneDetail = null;
        renderEmotion(state.data.emotion);
      } else {
        openZoneDetail(region.id);
      }
    });
    els.regionList.appendChild(row);
  });

  const top = emotion.regionCompare.find((item) => item.total > 0);
  if (!top) {
    els.regionNote.textContent = '当前窗口暂无内容，切换更长时间窗口后再查看区域情绪对比。';
  } else if (top.negativeRatio === 0) {
    els.regionNote.textContent = `按区域看，各区块负面占比均为 0，${top.name}内容量最多（${top.total} 条），整体情绪平稳。`;
  } else {
    const over = emotion.regionCompare.filter((item) => item.total > 0 && item.negativeRatio > 0.2).map((item) => item.name);
    els.regionNote.textContent = `按区域看，${top.name}负面占比最高（${pct(top.negativeRatio)}，${top.counts.negative}/${top.total} 条）` +
      (over.length ? `；负面占比超过 20% 的区块：${over.join('、')}。` : '，整体风险可控。') +
      ' 条形长度代表该区域内容量，负面段越宽代表风险越集中。';
  }
}

async function openZoneDetail(zoneId) {
  state.activeZone = zoneId;
  renderRegions(state.data.emotion);
  renderZoneDetail();
  try {
    state.zoneDetail = await api(`/api/opinion/zone/${zoneId}?window=${state.window}`);
    renderZoneDetail();
  } catch (error) {
    toast(error.message);
  }
}

function renderZoneDetail() {
  if (!state.activeZone || !state.zoneDetail) {
    els.zoneDetail.hidden = true;
    els.zoneDetail.innerHTML = '';
    return;
  }
  const detail = state.zoneDetail;
  const zone = detail.zone;
  const emotion = detail.emotion || zone.sentiment || { positive: 0, neutral: 0, negative: 0, counts: { positive: 0, neutral: 0, negative: 0, total: 0 } };
  els.zoneDetail.hidden = false;
  els.zoneDetail.innerHTML = '';

  const head = el('div', 'panel__head');
  head.appendChild(el('h2', null, `${zone.name} · 区块切片`));
  const close = el('button', 'linkbtn', '收起');
  close.type = 'button';
  close.addEventListener('click', () => {
    state.activeZone = null;
    state.zoneDetail = null;
    renderEmotion(state.data.emotion);
  });
  head.appendChild(close);
  els.zoneDetail.appendChild(head);

  const metrics = el('div', 'op-zdmetrics');
  [
    ['热度指数', `${zone.heat}`, `/100 · 排名 #${zone.rank}`],
    ['发布量', `${zone.posts}`, `窗口内 ${detail.label}`],
    ['互动量', `${fmtNum(zone.interactions)}`, `赞 ${zone.likes} · 评 ${zone.comments}`],
    ['负面占比', pct(zone.negativeRatio), `${zone.negative}/${zone.posts} 条负面`],
    ['环比上一窗口', zone.delta === null ? '新增' : `${zone.delta > 0 ? '+' : ''}${zone.delta}%`, '按未衰减互动量对比'],
    ['待关注 / 热点', `${detail.attentionList.length} / ${detail.hotspots.length}`, 'L2 及以上负面 / 入榜事件']
  ].forEach(([label, value, hint]) => {
    const cell = el('div', 'op-zdmetric');
    cell.appendChild(el('span', null, label));
    cell.appendChild(el('strong', null, value));
    cell.appendChild(el('em', null, hint));
    metrics.appendChild(cell);
  });
  els.zoneDetail.appendChild(metrics);

  const body = el('div', 'op-zdetail-grid');

  // 区块趋势（小柱状图）
  const trendBox = el('div', 'op-zdbox');
  trendBox.appendChild(el('h3', null, '窗口内发帖趋势'));
  const trendData = detail.trend || [];
  const maxPosts = Math.max(1, ...trendData.map((item) => item.posts));
  const svgParts = [`<svg viewBox="0 0 420 110" class="op-minitrend" role="img" aria-label="${zone.name}发帖趋势">`];
  trendData.forEach((item, index) => {
    const step = 400 / Math.max(1, trendData.length);
    const barW = Math.max(4, Math.min(18, step * 0.55));
    const h = (item.posts / maxPosts) * 76;
    const x = 10 + step * index + step / 2 - barW / 2;
    svgParts.push(`<rect x="${x}" y="${92 - h}" width="${barW}" height="${h}" rx="2" fill="${item.negative > 0 ? '#D9A49C' : '#BFDACE'}"></rect>`);
    const show = trendData.length <= 6 || index % (trendData.length <= 24 ? 4 : 1) === 0 || index === trendData.length - 1;
    if (show) svgParts.push(`<text x="${x + barW / 2}" y="106" text-anchor="middle" font-size="8" fill="#8B948D">${item.label}</text>`);
  });
  svgParts.push('</svg>');
  trendBox.insertAdjacentHTML('beforeend', svgParts.join(''));
  body.appendChild(trendBox);

  // 情绪构成
  const sentBox = el('div', 'op-zdbox');
  sentBox.appendChild(el('h3', null, '情绪构成'));
  const sentBar = el('div', 'op-zdbar');
  ['positive', 'neutral', 'negative'].forEach((key) => {
    const ratio = Number(emotion[key]) || 0;
    if (ratio <= 0) return;
    const seg = el('i');
    seg.style.width = `${ratio * 100}%`;
    seg.style.background = EMOTION[key].color;
    sentBar.appendChild(seg);
  });
  sentBox.appendChild(sentBar);
  const sentLegend = el('div', 'op-zdlegend');
  ['positive', 'neutral', 'negative'].forEach((key) => {
    const count = emotion.counts?.[key] ?? 0;
    const row = el('span', null, `${EMOTION[key].label} ${count} 条（${pct(emotion[key])}）`);
    sentLegend.appendChild(row);
  });
  sentBox.appendChild(sentLegend);
  const zoneHot = detail.hotspots[0];
  sentBox.appendChild(el('p', 'op-zdline', zoneHot ? `当前热点：#${zoneHot.word}（${zoneHot.posts} 条讨论，热度 ${zoneHot.heat}，${zoneHot.riskLevel}）` : '当前窗口该区块没有入榜热点事件。'));
  body.appendChild(sentBox);

  els.zoneDetail.appendChild(body);

  // 区块高互动动态
  const postBox = el('div', 'op-zdbox op-zdbox--wide');
  postBox.appendChild(el('h3', null, `高互动动态（${detail.posts.length}）`));
  if (!detail.posts.length) {
    postBox.appendChild(el('p', 'cempty', '该区块在当前窗口暂无已发布动态。'));
  } else {
    const list = el('ol', 'op-zdposts');
    detail.posts.slice(0, 6).forEach((post) => {
      const row = el('li', 'op-zdpost');
      const meta = el('div', 'op-zdpost__meta');
      meta.appendChild(el('span', `emotion emotion--${post.emotion}`, EMOTION[post.emotion]?.label || '中性'));
      meta.appendChild(el('span', `op-tag op-tag--risk-${post.riskLevel}`, post.riskLevel));
      meta.appendChild(el('span', null, `赞 ${post.likeCount} · 评 ${post.commentCount} · 传播 ${post.velocity}/h`));
      meta.appendChild(el('span', null, fmtClock(post.createdAt)));
      row.appendChild(meta);
      row.appendChild(el('p', 'op-zdpost__text', post.content));
      list.appendChild(row);
    });
    postBox.appendChild(list);
  }
  els.zoneDetail.appendChild(postBox);
}

function renderAttention(emotion) {
  els.attentionList.innerHTML = '';
  const list = emotion.attentionList || [];
  const counts = { L2: 0, L3: 0, L4: 0 };
  list.forEach((item) => {
    counts[item.riskLevel] = (counts[item.riskLevel] || 0) + 1;
  });
  els.attentionMeta.textContent = `共 ${emotion.attentionTotal} 条 · L3 ${counts.L3} · L4 ${counts.L4} · L2 ${counts.L2}`;

  if (!list.length) {
    els.attentionList.appendChild(el('p', 'cempty', '当前窗口没有负面情绪内容，暂无待关注条目。'));
    return;
  }

  list.forEach((item) => {
    const wrap = el('div', `op-attitem${state.expandedAttention === item.postId ? ' is-open' : ''}`);
    const row = el('button', 'op-attrow');
    row.type = 'button';

    row.appendChild(el('span', 'op-pill op-pill--neg', `负面 ${Number(item.confidence).toFixed(2)}`));

    const text = el('span', 'op-attrow__text', clip(item.content, 68));
    text.title = item.content;
    row.appendChild(text);

    row.appendChild(el('span', 'op-tag op-tag--zone', item.zoneName));
    const risk = el('span', 'op-risktag', item.riskLevel);
    risk.style.color = RISK_COLOR[item.riskLevel] || '#5C665F';
    risk.style.borderColor = `${RISK_COLOR[item.riskLevel] || '#5C665F'}55`;
    risk.style.background = `${RISK_COLOR[item.riskLevel] || '#5C665F'}12`;
    row.appendChild(risk);
    row.appendChild(el('span', 'op-attrow__caret', state.expandedAttention === item.postId ? '▾' : '▸'));

    row.addEventListener('click', () => {
      state.expandedAttention = state.expandedAttention === item.postId ? null : item.postId;
      renderAttention(emotion);
    });
    wrap.appendChild(row);

    if (state.expandedAttention === item.postId) {
      const detail = el('div', 'op-attdetail');
      const basis = item.basis || {};
      const sourceLabel = item.emotionSource === 'ai' ? 'AI 语义判定' : 'C++ 词典判定';
      const aiExtra = [];
      if (basis.aiTopic) aiExtra.push(`话题「${basis.aiTopic}」`);
      if (basis.aiIntent) aiExtra.push(`意图「${basis.aiIntent}」`);
      if (basis.irony) aiExtra.push('识别到反讽');
      const facts = [
        ['判定依据', `${sourceLabel} · 置信度 ${item.confidence} · 情感分 ${item.emotionScore}${aiExtra.length ? ` · ${aiExtra.join(' · ')}` : ''}`],
        ['传播速度', item.overBaseline || item.spreadMultiple > 0
          ? `约为同区块近 7 天基线的 ${item.spreadMultiple} 倍${item.overBaseline ? '（超过 3 倍基线，触发升级）' : '（未超过 3 倍基线）'}`
          : '同区块基线样本不足，按常规速度处理'],
        ['触发说明', item.alertReason],
        ['建议处置', `${item.riskLevel} · ${item.suggestedAction}`],
        ['互动数据', `赞 ${item.likeCount} · 评 ${item.commentCount} · 转发 ${item.shareCount} · 发布于 ${fmtClock(item.createdAt)}`]
      ];
      facts.forEach(([label, value]) => {
        const line = el('div', 'op-attdetail__row');
        line.appendChild(el('span', 'op-attdetail__label', label));
        line.appendChild(el('span', 'op-attdetail__value', value));
        detail.appendChild(line);
      });
      wrap.appendChild(detail);
    }
    els.attentionList.appendChild(wrap);
  });
}

function renderAi(emotion) {
  const ai = emotion.ai || { analyzed: 0, irony: 0, corrected: 0, coverage: 0, topics: [], intents: [] };
  els.aiMeta.textContent = `覆盖 ${ai.analyzed}/${emotion.total} 条`;
  els.aiStats.innerHTML = '';
  [
    ['语义分析', ai.analyzed, '已打标动态'],
    ['反讽识别', ai.irony, '反语 / 讽刺表达'],
    ['语义修正', ai.corrected, '覆盖词典法结论'],
    ['覆盖率', `${Math.round((ai.coverage || 0) * 100)}%`, '窗口内已发布动态']
  ].forEach(([label, value, hint]) => {
    const card = el('div', 'op-aicard');
    card.appendChild(el('span', null, label));
    card.appendChild(el('strong', null, String(value)));
    card.appendChild(el('em', null, hint));
    els.aiStats.appendChild(card);
  });

  els.topicBars.innerHTML = '';
  const topics = ai.topics || [];
  if (!topics.length) {
    els.topicBars.appendChild(el('p', 'cempty', '暂无语义话题数据。'));
  } else {
    const maxCount = Math.max(1, ...topics.map((topic) => topic.count));
    topics.forEach((topic) => {
      const row = el('div', 'op-topicbar');
      row.appendChild(el('span', 'op-topicbar__name', topic.label));
      const track = el('div', 'op-topicbar__track');
      const fill = el('i');
      fill.style.width = `${Math.max(6, Math.round((topic.count / maxCount) * 100))}%`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el('span', 'op-topicbar__num', String(topic.count)));
      els.topicBars.appendChild(row);
    });
  }
  if (ai.intents && ai.intents.length) {
    const intentRow = el('div', 'op-intents');
    intentRow.appendChild(el('span', 'op-intents__label', '意图分布'));
    ai.intents.forEach((intent) => intentRow.appendChild(el('span', 'op-intentchip', `${intent.label} ${intent.count}`)));
    els.topicBars.appendChild(intentRow);
  }
  els.aiNote.textContent = ai.analyzed
    ? `Python 语义服务为本窗口 ${ai.analyzed} 条动态打标；置信度 ≥0.6 时以 AI 结论覆盖 C++ 词典结果，否则沿用词典法，原始字段保留供人工复核。`
    : '当前窗口暂无 AI 语义打标结果；情绪判定沿用 C++ 词典法，语义服务恢复后启动回填会自动补齐。';
}

function renderEmotion(emotion) {
  if (!emotion) return;
  renderDonut(emotion);
  renderRegions(emotion);
  renderAttention(emotion);
  renderAi(emotion);
  renderZoneDetail();
}

/* ------------------------------ 热点榜单 ------------------------------ */

function renderHotspots(hotspots) {
  const criteria = hotspots.criteria || {};
  const diag = hotspots.diagnostics || {};
  els.hotMeta.textContent = `${WINDOW_LABEL[hotspots.window]} · 每 60 秒重算`;
  els.criteria.innerHTML = '';
  [
    `增速 ≥ ${criteria.growthMultiple ?? 3} 倍基线`,
    `加权互动 ≥ ${criteria.weightedThreshold ?? 50}`,
    `至少 ${criteria.minPosts ?? 2} 条讨论`,
    `冷却合并 ${criteria.mergeWindowMinutes ?? 30} 分钟`,
    `榜单容量前 ${criteria.capacity ?? 20} 条`
  ].forEach((text) => els.criteria.appendChild(el('span', 'op-crit', text)));
  els.criteria.appendChild(
    el('span', 'op-criteria__diag', `候选话题 ${diag.topicCandidates ?? 0} · 达标 ${diag.qualifiedCandidates ?? 0} · 合并后 ${diag.mergedEvents ?? 0}`)
  );

  els.hotList.innerHTML = '';
  const items = hotspots.items || [];
  if (!items.length) {
    const empty = el('li', 'op-hotempty');
    empty.appendChild(el('strong', null, '当前窗口暂无满足双阈值的热点事件'));
    empty.appendChild(el('span', null, '进入候选池需要同话题至少 2 条动态、加权互动 ≥50，且增速达到上一周期 3 倍（上一周期无数据时按“新上榜”处理）。'));
    if (hotspots.window === '30m') empty.appendChild(el('span', null, '30 分钟窗口样本较少，可以切到“24 小时”查看已成型的热点。'));
    els.hotList.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const li = el('li', `op-hotitem${state.expandedHot === item.eventId ? ' is-open' : ''}`);
    const row = el('button', 'op-hotrow');
    row.type = 'button';

    const rankClass = item.rank <= 3 ? ` is-r${item.rank}` : '';
    row.appendChild(el('span', `op-hotrank${rankClass}`, String(item.rank)));

    const body = el('div', 'op-hotbody');
    const titleLine = el('div', 'op-hotbody__title');
    titleLine.appendChild(el('strong', null, `#${item.word}`));
    if (item.mergedCount > 1) titleLine.appendChild(el('span', 'op-tag op-tag--muted', `合并 ${item.mergedCount} 个相似话题`));
    body.appendChild(titleLine);
    body.appendChild(el('p', 'op-hotbody__summary', clip(item.summary || '', 64)));

    const meta = el('div', 'op-hotbody__meta');
    meta.appendChild(el('span', 'op-tag op-tag--zone', item.zoneName));
    meta.appendChild(el('span', null, `${item.posts} 条讨论`));
    const growth = el('span', `op-growth${item.isNew || (item.negativeRatio > 0.2) ? ' is-hot' : ''}`, item.growthLabel || (item.isNew ? '新上榜' : `+${item.growthPct ?? 0}%`));
    meta.appendChild(growth);
    meta.appendChild(el('span', null, `负面占比 ${pct(item.negativeRatio)}`));
    meta.appendChild(el('span', null, `最近活跃 ${fmtClock(item.lastAt)}`));
    body.appendChild(meta);

    const bar = el('div', 'op-hotbar');
    const fill = el('i');
    fill.style.width = `${Math.max(item.heat > 0 ? 4 : 0, item.heat)}%`;
    bar.appendChild(fill);
    body.appendChild(bar);
    row.appendChild(body);

    const heatBox = el('div', 'op-heatbox');
    heatBox.appendChild(el('strong', null, String(item.heat)));
    heatBox.appendChild(el('span', null, '热度'));
    row.appendChild(heatBox);

    row.addEventListener('click', () => {
      state.expandedHot = state.expandedHot === item.eventId ? null : item.eventId;
      renderHotspots(hotspots);
    });
    li.appendChild(row);

    if (state.expandedHot === item.eventId) {
      const detail = el('div', 'op-hotdetail');
      const lines = [
        ['时间线', `首次出现 ${fmtClock(item.firstAt)} · 上榜 ${fmtClock(item.listedAt)} · 峰值 ${fmtClock(item.peakAt)} · 最近活跃 ${fmtClock(item.lastAt)}`],
        ['当前增速', item.isNew ? '新上榜（上一周期无同类内容）' : `${item.growthPct >= 0 ? '+' : ''}${item.growthPct}%（上一周期基线的 ${item.growthMultiple} 倍）`],
        ['互动与情绪', `加权互动 ${item.weighted} · 赞 ${item.likes} · 评 ${item.comments} · 转发 ${item.shares} · 负面占比 ${pct(item.negativeRatio)}（${item.negative}/${item.posts} 条）`],
        ['判定依据', `规则风险 ${item.ruleRisk === 'none' ? '未命中' : item.ruleRisk} · 合并话题 ${(item.mergedWords || [item.word]).join(' / ')}`],
        ['建议处置', `${item.riskLevel} · ${item.suggestedAction}`]
      ];
      lines.forEach(([label, value]) => {
        const line = el('div', 'op-hotdetail__row');
        line.appendChild(el('span', 'op-hotdetail__label', label));
        line.appendChild(el('span', 'op-hotdetail__value', value));
        detail.appendChild(line);
      });
      const target = TWIN_ZONE[item.zone] || { id: item.twinZoneId || item.zone, name: item.twinZoneName || item.zoneName };
      const link = el('a', 'op-linkbtn', `在孪生沙盘中查看 ${item.zoneName}（${item.twinZoneName || target.name}）→`);
      link.href = item.twinHref || twinHref({ zone: item.twinZoneId || target.id, topic: item.word, window: state.window });
      link.title = `打开数字孪生沙盘，定位到「${item.twinZoneName || target.name}」并聚焦热点「${item.word}」`;
      detail.appendChild(link);

      const rankLink = el('a', 'op-linkbtn', `在热榜查看 #${item.word} 与同源区块热度 →`);
      rankLink.href = item.rankingsHref || `#rankings?topic=${encodeURIComponent(item.word)}&window=${state.window}`;
      rankLink.title = '打开热榜，沿用当前窗口与话题';
      detail.appendChild(rankLink);
      li.appendChild(detail);
    }
    els.hotList.appendChild(li);
  });
}

function renderHotTwin(overview) {
  els.hotTwin.innerHTML = '';
  const zones = (overview.allZones || overview.zones || []).slice().sort((a, b) => b.heat - a.heat);
  const intro = el('p', 'op-hottwin__intro', '榜单与沙盘共用同一份区块聚合与事件数据，避免“榜单第一但沙盘不热”的口径冲突。点击下方区块进入数字孪生沙盘查看实时热度与情绪点位。');
  els.hotTwin.appendChild(intro);
  const list = el('div', 'op-hottwin__zones');
  zones.forEach((zone) => {
    const target = TWIN_ZONE[zone.id] || { id: zone.twinZoneId || zone.id, name: zone.twinZoneName || zone.name };
    const link = el('a', 'op-hottwin__zone');
    link.href = twinHref({ zone: zone.twinZoneId || target.id, window: state.window });
    link.title = `在孪生沙盘中定位到「${zone.twinZoneName || target.name}」`;
    link.appendChild(el('span', 'op-hottwin__name', zone.name));
    const track = el('i', 'op-hottwin__track');
    const fill = el('b');
    fill.style.width = `${zone.heat}%`;
    track.appendChild(fill);
    link.appendChild(track);
    link.appendChild(el('strong', null, String(zone.heat)));
    list.appendChild(link);
  });
  els.hotTwin.appendChild(list);
  const actions = el('div', 'op-hottwin__actions');
  const go = el('a', 'btn btn--primary btn--sm', '进入数字孪生沙盘 →');
  go.href = twinHref({ window: state.window });
  go.title = '打开数字孪生沙盘并沿用当前统计窗口';
  actions.appendChild(go);
  const goRank = el('a', 'btn btn--ghost btn--sm', '在热榜查看同源榜单 →');
  goRank.href = `#rankings?window=${state.window}`;
  goRank.title = '打开热榜并沿用当前统计窗口';
  actions.appendChild(goRank);
  actions.appendChild(el('span', 'op-hottwin__hint', `同源校验：共 ${hotspotsCount()} 条热点事件，覆盖 ${new Set((state.data.hotspots.items || []).map((item) => item.zone)).size} 个区块`));
  els.hotTwin.appendChild(actions);
}

function hotspotsCount() {
  return (state.data.hotspots?.items || []).length;
}

/* ------------------------------ 汇总渲染 ------------------------------ */

function renderFoot() {
  const overview = state.data.overview;
  if (!overview) return;
  const time = new Date(overview.generatedAt).toLocaleTimeString('zh-CN');
  const latest = new Date(overview.generatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  els.foot.textContent =
    `统计口径：发布量=审核通过并进入信息流的帖子；浏览量同一用户 10 分钟去重；互动量=点赞+评论，转发单列；转发同一用户 24 小时去重；区块热度按窗口内加权互动量归一化，最热区块恒为 100。` +
    `数据生成于 ${latest}，每 30 秒自动刷新${time ? '' : ''}。`;
}

function renderMeta() {
  const { overview, emotion, hotspots } = state.data;
  if (!overview || !emotion || !hotspots) return;
  if (state.panel === 'overview') {
    els.meta.textContent = `${overview.label} · 口径：发布量含审核通过内容，区域筛选只作用于趋势与排行`;
  } else if (state.panel === 'emotion') {
    els.meta.textContent = `${WINDOW_LABEL[emotion.window]} · ${emotion.total} 条内容 · 待关注 ${emotion.attentionTotal} 条`;
  } else {
    els.meta.textContent = `${WINDOW_LABEL[hotspots.window]} · 入榜 ${hotspots.items.length} 条 · 每 60 秒重算`;
  }
}

function renderAll() {
  const { overview, emotion, hotspots } = state.data;
  if (!overview || !emotion || !hotspots) return;
  renderZoneFilter();
  renderKpis(overview);
  renderTrend(overview);
  renderZoneTable(overview);
  renderEmotion(emotion);
  renderHotspots(hotspots);
  renderHotTwin(overview);
  renderFoot();
  renderMeta();
  els.zoneFilter.hidden = state.panel !== 'overview';
}

/* ------------------------------ 交互切换 ------------------------------ */

function paintSubnav() {
  els.tabs.querySelectorAll('[data-panel]').forEach((button) => {
    const active = button.dataset.panel === state.panel;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  els.panels.forEach((panel) => {
    panel.hidden = panel.dataset.panel !== state.panel;
  });
  els.zoneFilter.hidden = state.panel !== 'overview';
  renderMeta();
}

function setPanel(panel) {
  if (!['overview', 'emotion', 'hotspots'].includes(panel) || panel === state.panel) return;
  state.panel = panel;
  paintSubnav();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function paintWindowTabs() {
  els.windowTabs.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.window === state.window;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
}

function setWindow(windowKey) {
  if (windowKey === state.window) return;
  state.window = windowKey;
  state.activeZone = null;
  state.zoneDetail = null;
  state.expandedAttention = null;
  state.expandedHot = null;
  els.exportLink.hidden = true;
  paintWindowTabs();
  loadData();
}

function setZoneFilter(zone) {
  if (zone === state.zone) return;
  state.zone = zone;
  els.exportLink.hidden = true;
  loadData();
}

async function applyQuery(query) {
  while (state.loading) await new Promise((resolve) => setTimeout(resolve, 30));
  const queryWindow = query?.get('window');
  if (queryWindow && WINDOW_LABEL[queryWindow]) state.window = queryWindow;
  const queryZone = query?.get('zone');
  if (queryZone && (queryZone === 'all' || ZONE_NAME[queryZone])) state.zone = queryZone;
  const topic = query?.get('topic');
  if (topic) state.panel = 'hotspots';
  state.activeZone = null;
  state.zoneDetail = null;
  state.expandedAttention = null;
  state.expandedHot = null;
  paintWindowTabs();
  paintSubnav();
  await loadData();
  if (topic && state.data.hotspots) {
    const hit = (state.data.hotspots.items || []).find(
      (item) => item.word === topic || (item.mergedWords || []).includes(topic)
    );
    if (hit) {
      state.expandedHot = hit.eventId;
      renderHotspots(state.data.hotspots);
    }
  }
}

/* ------------------------------ CSV 导出 ------------------------------ */

async function exportCsv() {
  const button = els.exportBtn;
  if (!button || button.disabled) return;
  button.disabled = true;
  button.textContent = '导出中…';
  const exportZone = state.panel === 'overview' ? state.zone : 'all';
  try {
    const task = await api('/api/opinion/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ window: state.window, zone: exportZone })
    });
    let current = task;
    for (let i = 0; i < 40 && current.status === 'RUNNING'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      current = await api(`/api/opinion/export/${encodeURIComponent(current.id)}`);
    }
    if (current.status !== 'DONE') throw new Error(current.error || '导出任务未完成');

    els.exportLink.href = current.downloadUrl;
    els.exportLink.textContent = `下载 ${current.rows} 行 CSV`;
    els.exportLink.hidden = false;
    els.exportLink.setAttribute('download', '');
    toast(`CSV 导出完成（${current.rows} 行，范围：${WINDOW_LABEL[current.window]} · ${current.zone === 'all' ? '全部区域' : ZONE_NAME[current.zone]}）`);

    const anchor = document.createElement('a');
    anchor.href = current.downloadUrl;
    anchor.download = '';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = '导出 CSV';
  }
}

/* ------------------------------ 事件绑定与启动 ------------------------------ */

els.tabs.addEventListener('click', (event) => {
  const button = event.target.closest('[data-panel]');
  if (button) setPanel(button.dataset.panel);
});

els.windowTabs.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (tab) setWindow(tab.dataset.window);
});

els.exportBtn.addEventListener('click', exportCsv);

window.CampusViews = window.CampusViews || {};
window.CampusViews.analytics = { refresh: loadData, applyQuery };

paintSubnav();
paintWindowTabs();
loadData();

setInterval(() => {
  if (window.CampusRouter?.current !== 'analytics') return;
  if (document.hidden) return;
  loadData();
}, 30_000);
})();