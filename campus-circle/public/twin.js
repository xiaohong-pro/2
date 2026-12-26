(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BASE_VIEW = { x: 150, y: 10, w: 610, h: 600 };
  const MIN_VIEW_W = 100;
  const MAX_VIEW_W = 610;
  const AMAP_SCRIPT_ID = 'campus-twin-amap-script';
  const LS_KEY = 'campusTwin.amapKey';
  const LS_SEC = 'campusTwin.amapSecurityCode';
  const LS_MAP_MODE = 'campusTwin.mapMode';
  const WINDOW_KEYS = ['30m', '24h', '7d'];
  const WINDOW_LABELS = { '30m': '30 分钟', '24h': '24 小时', '7d': '7 天' };
  const HEAT_COLORS = ['#dbeafe', '#bae6fd', '#fde047', '#fb923c', '#ef4444'];
  const SENT_COLORS = ['#DCE4DF', '#CFE9D6', '#E9D8B2', '#E6B3A2', '#DC857A'];
  const EMOTION_COLORS = { positive: '#10b981', neutral: '#94a3b8', negative: '#ef4444' };
  const EMOTION_TEXT = { positive: '正向', neutral: '中性', negative: '负面' };
  const LEVEL_TEXT = {
    heating: '扩散风险较高',
    rising: '热度可能继续上升',
    stable: '热度趋于平稳',
    cooling: '热度正在回落'
  };

  const $ = (selector) => document.querySelector(selector);
  const pad = (value) => String(value).padStart(2, '0');
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function svgEl(tag, attrs = {}, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      node.setAttribute(key, String(value));
    }
    if (text != null) node.textContent = text;
    return node;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function pct(ratio) {
    return `${Math.round((ratio || 0) * 1000) / 10}%`;
  }

  function fmtTime(value) {
    if (value == null || value === '') return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return sameDay ? clock : `${date.getMonth() + 1}-${pad(date.getDate())} ${clock}`;
  }

  function fmtAgo(ms) {
    if (!ms) return '—';
    const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (seconds < 10) return '刚刚';
    if (seconds < 60) return `${seconds} 秒前`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} 分钟前`;
    return `${Math.round(minutes / 60)} 小时前`;
  }

  function deltaText(delta) {
    if (delta == null) return '新增';
    if (delta === 0) return '持平';
    return `${delta > 0 ? '+' : ''}${delta}%`;
  }

  function deltaClass(delta) {
    if (delta == null) return 'is-new';
    if (delta > 0) return 'is-up';
    if (delta < 0) return 'is-down';
    return 'is-flat';
  }

  function heatBand(heat) {
    if (heat >= 80) return 4;
    if (heat >= 60) return 3;
    if (heat >= 40) return 2;
    if (heat >= 20) return 1;
    return 0;
  }

  function heatColor(heat) {
    return HEAT_COLORS[heatBand(heat)];
  }

  function negBand(ratio) {
    if (ratio > 0.5) return 4;
    if (ratio > 0.3) return 3;
    if (ratio > 0.15) return 2;
    if (ratio > 0.01) return 1;
    return 0;
  }

  function negColor(ratio) {
    return SENT_COLORS[negBand(ratio)];
  }

  function emotionColor(sentiment) {
    return EMOTION_COLORS[sentiment] || EMOTION_COLORS.neutral;
  }

  function toast(message) {
    const node = $('#twToast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('is-show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('is-show'), 2400);
  }

  async function api(path) {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  function queryParam(name) {
    try {
      const search = new URLSearchParams(location.search);
      if (search.get(name)) return search.get(name);
      const hash = location.hash || '';
      const index = hash.indexOf('?');
      if (index >= 0) {
        const hashParams = new URLSearchParams(hash.slice(index + 1));
        if (hashParams.get(name)) return hashParams.get(name);
      }
    } catch {
      // ignore
    }
    return '';
  }

  function readLocalKey() {
    try {
      return {
        key: localStorage.getItem(LS_KEY) || '',
        securityCode: localStorage.getItem(LS_SEC) || ''
      };
    } catch {
      return { key: '', securityCode: '' };
    }
  }

  const state = {
    window: '24h',
    layer: 'heat',
    mapMode: 'svg',
    overview: null,
    zoneId: '',
    zoneDetail: null,
    bucketIndex: null,
    playing: false,
    timer: null,
    loading: false,
    queuedReload: false,
    hoveredId: null,
    search: '',
    showPosts: false,
    camera: { ...BASE_VIEW },
    projection: { open: false, long: false },
    savedKey: '',
    savedSecurityCode: '',
    pendingAmap: false,
    amapConfigResolved: false,
    lastError: '',
    lastUpdateAt: 0,
    focusTopic: '',
    focusZoneName: '',
    pendingFocus: null,
    amap: {
      key: '',
      securityCode: '',
      source: 'none',
      loadedKey: '',
      ready: false,
      loading: false,
      error: '',
      observer: null,
      map: null,
      AMap: null,
      heatmap: null,
      overlays: [],
      polygons: new Map(),
      lastHoverId: null
    }
  };

  /* ---------- DOM 模板 ---------- */

  const TEMPLATE = `
<main class="shell shell--wide tw-shell">
  <section class="pagehead tw-head">
    <div class="tw-head__main">
      <p class="pagehead__kicker">数字孪生沙盘 · 51 栋楼宇级</p>
      <h1>此刻校园，哪一栋楼在热</h1>
      <p class="pagehead__sub">中国矿业大学南湖校区 51 个真实楼栋区块：与热榜、舆情分析共用同一份已发布动态统计（不再叠加合成样本），支持 30 分钟 / 24 小时 / 7 天三档窗口回放、热力与情绪双图层、trend-v2 多因子态势推演。</p>
    </div>
    <div class="tw-head__side">
      <span class="envtag tw-sync" id="twSync"><i class="tw-dotp"></i><span id="twSyncText">加载中</span></span>
      <div class="tabs twin-window" id="twWindowTabs" role="tablist" aria-label="统计窗口">
        <button class="tab" type="button" data-window="30m" role="tab">30 分钟</button>
        <button class="tab is-active" type="button" data-window="24h" role="tab">24 小时</button>
        <button class="tab" type="button" data-window="7d" role="tab">7 天</button>
      </div>
    </div>
  </section>

  <div class="tw-focusbar" id="twFocusBar" hidden></div>

  <section class="tw-kpis" id="twKpis" aria-label="关键指标"></section>

  <div class="tw-alertbar" id="twAlertBar"></div>

  <div class="tw-layout">
    <aside class="panel tw-side">
      <div class="tw-side__sec">
        <div class="tw-side__title"><span>情绪构成</span><em id="twDonutMeta">窗口内动态</em></div>
        <div class="tw-donutwrap">
          <svg id="twDonut" class="tw-donut" viewBox="0 0 120 120" role="img" aria-label="情绪构成"></svg>
          <div class="tw-donutlegend" id="twDonutLegend"></div>
        </div>
      </div>
      <div class="tw-side__sep"></div>
      <div class="tw-side__sec tw-side__sec--grow">
        <div class="tw-side__title"><span>区块排行</span><em id="twRankMeta">—</em></div>
        <input class="tw-search" id="twSearch" type="search" placeholder="搜索楼栋 / 别名 / 类型" autocomplete="off" aria-label="搜索楼栋">
        <div class="tw-rail" id="twRail"></div>
      </div>
    </aside>

    <section class="panel tw-map-panel">
      <div class="panel__head tw-maphead">
        <h2>校园态势沙盘</h2>
        <span id="twMeta">加载中</span>
      </div>
      <div class="tw-toolbar">
        <div class="tw-seg" id="twMapMode" role="tablist" aria-label="底图模式">
          <button type="button" data-mode="svg" class="is-on" role="tab">离线实景</button>
          <button type="button" data-mode="amap" role="tab">高德 3D</button>
        </div>
        <div class="tw-seg" id="twLayerTabs" role="tablist" aria-label="图层">
          <button type="button" data-layer="heat" class="is-on" role="tab">热力</button>
          <button type="button" data-layer="sent" role="tab">情绪</button>
        </div>
        <span class="tw-replaytag" id="twReplayTag" hidden>回放模式</span>
        <span class="tw-zoominfo" id="twZoomInfo">100%</span>
        <button type="button" class="tw-keybtn" id="twKeyBtn" title="设置高德 JS API Key">高德 Key</button>
      </div>
      <div class="tw-map" id="twMapBox">
        <div class="tw-mapview" id="twSvgWrap">
          <svg id="twSvg" class="tw-svg" viewBox="150 10 610 600" role="img" aria-label="中国矿业大学南湖校区楼栋级数字孪生沙盘"></svg>
        </div>
        <div class="tw-mapview" id="twAmapWrap" hidden>
          <div id="twAmap"></div>
          <div class="tw-amap-mask" id="twAmapMask" hidden></div>
        </div>
        <div class="tw-ctrl" id="twZoomCtrl">
          <button type="button" id="twZoomLocate" aria-label="定位选中楼栋并放大" title="定位选中楼栋并放大">⌖</button>
          <button type="button" id="twZoomIn" aria-label="放大">+</button>
          <button type="button" id="twZoomOut" aria-label="缩小">−</button>
          <button type="button" id="twZoomReset" aria-label="复位视角">⟳</button>
        </div>
        <div class="tw-legend" id="twLegend"></div>
        <div class="tw-empty" id="twEmpty" hidden>
          <strong>该窗口暂无动态</strong>
          <span>换个时间窗口，或先到信息流发布一条动态</span>
          <button class="btn btn--sm btn--ghost" id="twEmptySwitch" type="button">切换窗口</button>
        </div>
        <div class="tw-loading" id="twLoading">正在加载孪生数据…</div>
        <div class="tw-tip" id="twTip" hidden></div>
      </div>
      <div class="tw-timeline">
        <button class="btn btn--sm btn--ghost" id="twPlayBtn" type="button">播放</button>
        <div class="tw-timeline__track">
          <div class="tw-marks" id="twMarks"></div>
          <input type="range" id="twSlider" min="0" max="23" value="23" step="1" aria-label="时间轴回放">
        </div>
        <span class="tw-timelabel" id="twTimeLabel">实时</span>
        <button class="btn btn--sm btn--ghost" id="twLiveBtn" type="button">回到实时</button>
      </div>
      <p class="tw-bucketmeta" id="twBucketMeta"></p>
    </section>

    <aside class="panel tw-detail" id="twDetail" aria-live="polite">
      <div class="tw-detail__head">
        <div class="tw-detail__title">
          <span class="tw-cat" id="twZoneCat">—</span>
          <h2 id="twZoneName">加载中</h2>
          <p id="twZoneMeta">—</p>
        </div>
        <span class="twin-rank" id="twZoneRank">#—</span>
      </div>
      <div class="tw-zonealert" id="twZoneAlert" hidden></div>
      <div class="tw-metrics">
        <div class="tw-metric"><span>热度指数</span><div><strong id="twZoneHeat">—</strong><em>/100</em></div></div>
        <div class="tw-metric"><span>讨论量</span><div><strong id="twZonePosts">—</strong><em>条</em></div></div>
        <div class="tw-metric"><span>负面占比</span><div><strong id="twZoneNeg">—</strong></div></div>
      </div>
      <div class="tw-sentbar" id="twZoneSentBar"></div>
      <p class="tw-senttext" id="twZoneSentText">正向 0 · 中性 0 · 负面 0</p>
      <div class="tw-spark" id="twSpark"></div>
      <p class="tw-cap">窗口内热度曲线 · 圆点为当前时间片</p>
      <dl class="tw-facts">
        <div><dt>环比上一窗口</dt><dd id="twZoneDelta">—</dd></div>
        <div><dt>活跃时间片</dt><dd id="twZoneActive">—</dd></div>
        <div><dt>首次出现</dt><dd id="twZoneFirst">—</dd></div>
        <div><dt>进入前二</dt><dd id="twZoneListed">—</dd></div>
        <div><dt>热度峰值</dt><dd id="twZonePeak">—</dd></div>
        <div><dt>当前热点</dt><dd id="twZoneHot">—</dd></div>
      </dl>
      <div class="tw-actions">
        <button class="btn btn--primary btn--sm" id="twProjBtn" type="button">态势推演</button>
        <button class="btn btn--ghost btn--sm" id="twLocateBtn" type="button">沙盘定位</button>
        <button class="btn btn--ghost btn--sm" id="twPostsBtn" type="button">查看楼栋动态</button>
      </div>
      <p class="tw-replayhint" id="twReplayHint" hidden>回放模式展示该时间片的聚合数据，切换回实时后可查看动态明细与态势推演。</p>
      <ol class="tw-postlist" id="twPostList" hidden></ol>
    </aside>
  </div>

  <div class="tw-bottom">
    <section class="panel">
      <div class="panel__head"><h2>实时事件流</h2><span id="twEventMeta">按互动热度排序</span></div>
      <ol class="tw-events" id="twEvents"></ol>
    </section>
    <section class="panel">
      <div class="panel__head"><h2>全局预警</h2><span id="twAlertMeta">0 条</span></div>
      <div class="tw-alertlist" id="twAlertList"></div>
    </section>
  </div>

  <p class="tw-foot" id="twFoot">
    热度口径：与热榜、舆情分析共用同一窗口内已发布动态；加权互动 = 3 + 赞 + 3×评 + 5×转（30 分钟窗口按 30 分钟半衰期衰减），按最高区块归一化到 0–100。
    预警条件：排名 ≤ 2 且动态数 ≥ 2 且负面占比 &gt; 20%。态势推演为 trend-v2 估算值（置信区间 / 因子拆解 / 推演留痕），仅供态势参考。
    数据源：仅使用窗口内已发布实时动态，按代表楼栋映射到 51 栋（不再叠加合成样本）；高德 3D 底图需在页面填写自己的 JS API Key（仅存浏览器本地，未配置时使用离线真实建筑轮廓沙盘）。
  </p>

  <div class="tw-modal" id="twProjModal" hidden>
    <div class="tw-modal__mask" data-close="proj"></div>
    <div class="tw-modal__card tw-proj" role="dialog" aria-modal="true" aria-labelledby="twProjTitle">
      <div class="tw-modal__head">
        <div>
          <span class="tw-modal__kicker">态势推演 · <b id="twProjModel">trend-v2</b></span>
          <h2 id="twProjTitle">—</h2>
        </div>
        <button class="tw-modal__close" type="button" data-close="proj" aria-label="关闭">✕</button>
      </div>
      <div class="tw-proj__switch" id="twProjSwitch"></div>
      <div class="tw-proj__body" id="twProjBody"></div>
    </div>
  </div>

  <div class="tw-modal" id="twKeyModal" hidden>
    <div class="tw-modal__mask" data-close="key"></div>
    <div class="tw-modal__card tw-keycard" role="dialog" aria-modal="true" aria-labelledby="twKeyTitle">
      <div class="tw-modal__head">
        <div>
          <span class="tw-modal__kicker">可选增强 · 仓库不保存密钥</span>
          <h2 id="twKeyTitle">接入高德 3D 底图</h2>
        </div>
        <button class="tw-modal__close" type="button" data-close="key" aria-label="关闭">✕</button>
      </div>
      <p class="tw-keytip">在<a href="https://console.amap.com/dev/key/app" target="_blank" rel="noreferrer">高德开放平台控制台</a>创建「Web 端（JS API）」Key，并按下述方式填写：Key 与安全密钥只保存在当前浏览器 localStorage，不进入仓库；也可由服务端环境变量 <code>AMAP_JS_KEY</code> / <code>AMAP_SECURITY_CODE</code> 注入，或在地址栏使用 <code>?amapKey=</code>。未填写时自动使用离线真实建筑轮廓沙盘。</p>
      <label class="tw-field"><span>JS API Key</span><input id="twAmapKeyInput" type="text" placeholder="32 位高德 Web 端 (JS API) Key" autocomplete="off" spellcheck="false"></label>
      <label class="tw-field"><span>安全密钥 securityJsCode（可空）</span><input id="twAmapSecInput" type="text" placeholder="若控制台开启了安全密钥校验则填写" autocomplete="off" spellcheck="false"></label>
      <p class="tw-keyerr" id="twKeyErr" hidden></p>
      <div class="tw-keyactions">
        <button class="btn btn--primary btn--sm" id="twKeySave" type="button">保存并使用高德底图</button>
        <button class="btn btn--ghost btn--sm" id="twKeyClear" type="button">清除 Key</button>
        <button class="btn btn--ghost btn--sm" data-close="key" type="button">取消</button>
      </div>
    </div>
  </div>
</main>
<div class="tw-toast" id="twToast" role="status"></div>
`;

  /* ---------- 状态辅助 ---------- */

  function windowLabelOf(key) {
    return state.overview?.windows?.find((item) => item.key === key)?.label || WINDOW_LABELS[key] || key;
  }

  function isLive() {
    if (!state.overview) return true;
    return state.bucketIndex == null || state.bucketIndex >= state.overview.timeline.length - 1;
  }

  function currentBucket() {
    return state.overview?.timeline?.[state.bucketIndex] || null;
  }

  function currentMark() {
    return state.overview?.marks?.[state.bucketIndex] || null;
  }

  function findZone(zoneId) {
    return state.overview?.zones?.find((zone) => zone.id === zoneId) || null;
  }

  function bucketRank(zoneId) {
    const bucket = currentBucket();
    if (!bucket) return 0;
    const order = Object.entries(bucket.zones || {})
      .map(([id, cell]) => ({ id, heat: cell.heat, posts: cell.posts }))
      .sort((a, b) => b.heat - a.heat || b.posts - a.posts);
    return order.findIndex((item) => item.id === zoneId) + 1;
  }

  function zoneView(zone) {
    if (isLive()) {
      return {
        heat: zone.heat,
        posts: zone.posts,
        sentiment: {
          positive: zone.sentiment.positive,
          neutral: zone.sentiment.neutral,
          negative: zone.sentiment.negative
        },
        negativeRatio: zone.negativeRatio,
        rank: zone.rank,
        alert: zone.alert,
        delta: zone.delta,
        replay: false
      };
    }
    const bucket = currentBucket();
    const cell = bucket?.zones?.[zone.id] || {
      heat: 0,
      posts: 0,
      positive: 0,
      neutral: 0,
      negative: 0,
      negativeRatio: 0
    };
    const negativeRatio = cell.negativeRatio != null ? cell.negativeRatio : cell.posts ? cell.negative / cell.posts : 0;
    const rank = bucketRank(zone.id);
    const alert =
      cell.posts >= 2 && rank >= 1 && rank <= 2 && negativeRatio > 0.2
        ? {
            level: 'warn',
            title: `${zone.name} 负面情绪偏高`,
            text: `负面占比 ${pct(negativeRatio)}%，热度排名第 ${rank}，当前热点「${zone.hotTopic || '校园动态'}」。`,
            advice: '回放时间片内的预警，仅作态势参考'
          }
        : null;
    return {
      heat: cell.heat,
      posts: cell.posts,
      sentiment: { positive: cell.positive, neutral: cell.neutral, negative: cell.negative },
      negativeRatio,
      rank,
      alert,
      delta: null,
      replay: true
    };
  }

  /* ---------- 文案/渲染：KPI、预警、环形图 ---------- */

  function renderKpis() {
    const summary = state.overview.summary;
    const windowLabel = windowLabelOf(state.window);
    const cards = [
      {
        tone: '',
        icon: '◈',
        label: '窗口讨论总量',
        value: String(summary.posts),
        unit: '条',
        hint: `${windowLabel} · 楼栋样本 ${summary.samplePosts} · 实时 ${summary.livePosts}`
      },
      {
        tone: 'orange',
        icon: '▲',
        label: '热点区块',
        value: String(summary.hotZones),
        unit: `/ ${state.overview.zoneCount}`,
        hint: '热度指数 ≥ 60 的楼栋'
      },
      {
        tone: 'red',
        icon: '!',
        label: '活跃预警',
        value: String(summary.alerts),
        unit: '条',
        hint: '排名 ≤2 · 动态 ≥2 · 负面 >20%'
      },
      {
        tone: 'cyan',
        icon: '◎',
        label: '最热楼栋',
        value: summary.hottest?.name || '—',
        unit: '',
        hint: summary.hottest ? `热度指数 ${summary.hottest.heat} · 讨论 ${summary.hottest.posts ?? ''}` : '暂无数据',
        long: true
      },
      {
        tone: 'amber',
        icon: '∿',
        label: '平均热度',
        value: String(summary.avgHeat ?? 0),
        unit: '/ 100',
        hint: `${windowLabel}全楼栋均值`
      }
    ];

    $('#twKpis').replaceChildren(
      ...cards.map((card) => {
        const box = el('div', `tw-kpi${card.tone ? ` tw-kpi--${card.tone}` : ''}`);
        box.append(el('div', 'tw-kpi__icon', card.icon));
        const body = el('div', 'tw-kpi__body');
        body.append(el('span', 'tw-kpi__label', card.label));
        const valueRow = el('div', 'tw-kpi__value');
        const strong = el('strong', card.long ? 'is-long' : '', card.value);
        strong.title = card.value;
        valueRow.append(strong);
        if (card.unit) valueRow.append(el('em', '', card.unit));
        body.append(valueRow, el('span', 'tw-kpi__hint', card.hint));
        box.append(body);
        return box;
      })
    );
  }

  function renderAlertBar() {
    const box = $('#twAlertBar');
    const alerts = state.overview.alerts || [];
    if (!alerts.length) {
      box.classList.add('is-clear');
      box.replaceChildren(
        el('span', 'tw-alertbar__tag', '当前无预警'),
        el('span', 'tw-alertbar__empty', '当前窗口没有满足预警条件的楼栋（排名 ≤ 2 · 动态数 ≥ 2 · 负面占比 > 20%）')
      );
      return;
    }
    box.classList.remove('is-clear');
    const nodes = [el('span', 'tw-alertbar__tag', `活跃预警 ${alerts.length}`)];
    alerts.slice(0, 3).forEach((alert) => {
      const chip = el('button', 'tw-alertchip');
      chip.type = 'button';
      chip.dataset.zone = alert.zoneId;
      chip.append(el('strong', '', alert.zoneName), el('span', '', alert.text), el('em', '', alert.advice));
      nodes.push(chip);
    });
    box.replaceChildren(...nodes);
  }

  function renderDonut() {
    const totals = { positive: 0, neutral: 0, negative: 0 };
    for (const zone of state.overview.zones) {
      totals.positive += zone.sentiment.positive;
      totals.neutral += zone.sentiment.neutral;
      totals.negative += zone.sentiment.negative;
    }
    const total = totals.positive + totals.neutral + totals.negative;
    const radius = 44;
    const circumference = 2 * Math.PI * radius;
    const svg = $('#twDonut');
    const nodes = [svgEl('circle', { cx: 60, cy: 60, r: radius, fill: 'none', stroke: '#EFEDE5', 'stroke-width': 14 })];
    let offset = 0;
    for (const key of ['positive', 'neutral', 'negative']) {
      const value = totals[key];
      if (!value || !total) continue;
      const length = (value / total) * circumference;
      nodes.push(
        svgEl('circle', {
          cx: 60,
          cy: 60,
          r: radius,
          fill: 'none',
          stroke: EMOTION_COLORS[key],
          'stroke-width': 14,
          'stroke-dasharray': `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`,
          'stroke-dashoffset': String(-offset),
          transform: 'rotate(-90 60 60)'
        })
      );
      offset += length;
    }
    nodes.push(
      svgEl('text', { x: 60, y: 58, 'text-anchor': 'middle', fill: '#1B211E', style: 'font: 600 17px Georgia, serif' }, String(total)),
      svgEl('text', { x: 60, y: 72, 'text-anchor': 'middle', fill: '#8A938E', style: 'font: 9px sans-serif' }, '条动态')
    );
    svg.replaceChildren(...nodes);
    $('#twDonutMeta').textContent = `窗口内 ${total} 条`;

    const legend = $('#twDonutLegend');
    legend.replaceChildren(
      ...['positive', 'neutral', 'negative'].map((key) => {
        const row = el('div', 'tw-donutlegend__row');
        const dot = el('i');
        dot.style.background = EMOTION_COLORS[key];
        row.append(dot, el('span', '', EMOTION_TEXT[key]), el('strong', '', String(totals[key])), el('span', '', total ? pct(totals[key] / total) : '0%'));
        return row;
      })
    );
  }

  /* ---------- 区块排行 ---------- */

  function visibleZones() {
    const query = state.search.trim().toLowerCase();
    const zones = state.overview.zones;
    if (!query) return zones;
    return zones.filter(
      (zone) =>
        zone.name.toLowerCase().includes(query) ||
        zone.short.toLowerCase().includes(query) ||
        zone.id.toLowerCase().includes(query) ||
        (zone.category && zone.category.includes(query)) ||
        (zone.aliases || []).some((alias) => String(alias).toLowerCase().includes(query))
    );
  }

  function renderRail() {
    if (!state.overview) return;
    const list = visibleZones();
    $('#twRankMeta').textContent = `${list.length}/${state.overview.zoneCount} 栋 · 按热度`;
    const rail = $('#twRail');
    if (!list.length) {
      rail.replaceChildren(el('p', 'tw-rail__empty', '没有匹配的楼栋，换个关键词试试'));
      return;
    }
    rail.replaceChildren(
      ...list.map((zone) => {
        const view = zoneView(zone);
        const row = el('button', 'tw-rail__row');
        row.type = 'button';
        row.dataset.zone = zone.id;
        row.title = `${zone.name} · ${zone.category}`;
        if (zone.id === state.zoneId) row.classList.add('is-active');
        if (view.alert) row.classList.add('is-alert');
        row.append(el('span', 'tw-rail__rank', String(view.rank || zone.rank)));
        const main = el('span', 'tw-rail__main');
        main.append(el('b', '', zone.name), el('em', '', `${zone.category} · ${view.posts} 条`));
        row.append(main, el('span', `tw-rail__heat${view.alert ? ' is-alert' : ''}`, String(view.heat)));
        const bar = el('span', 'tw-rail__bar');
        const fill = el('i');
        fill.style.width = `${clamp(view.heat, 0, 100)}%`;
        bar.append(fill);
        row.append(bar);
        return row;
      })
    );
  }

  /* ---------- 离线 SVG 沙盘 ---------- */

  let suppressClick = false;
  let dragState = null;

  function buildSvgBase() {
    const svg = $('#twSvg');
    svg.innerHTML = `
      <defs>
        <linearGradient id="twGrass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e9f3de"></stop>
          <stop offset="100%" stop-color="#dcecc9"></stop>
        </linearGradient>
      </defs>
      <rect x="150" y="10" width="610" height="600" fill="#f1f0ea"></rect>
      <rect x="150" y="14" width="610" height="20" fill="#f6d97a"></rect>
      <line x1="150" y1="24" x2="760" y2="24" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="14 10" opacity="0.9"></line>
      <text x="158" y="29" font-size="10" fill="#8a6d1d" font-weight="700">三环南路</text>
      <rect x="712" y="10" width="24" height="600" fill="#f6d97a"></rect>
      <line x1="724" y1="10" x2="724" y2="610" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="14 10" opacity="0.9"></line>
      <text x="733" y="560" font-size="10" fill="#8a6d1d" font-weight="700" transform="rotate(90 733 560)">大学路</text>
      <rect x="150" y="586" width="610" height="20" fill="#e9e5da"></rect>
      <text x="158" y="600" font-size="10" fill="#8a8375" font-weight="700">南侧路</text>
      <rect x="176" y="42" width="530" height="542" rx="22" fill="url(#twGrass)" stroke="#bcd6a0" stroke-width="1.2"></rect>
      <g stroke="#eef1ea" stroke-width="9" stroke-linecap="round" fill="none">
        <line x1="606" y1="44" x2="606" y2="582"></line>
        <line x1="425" y1="44" x2="425" y2="582"></line>
        <line x1="290" y1="44" x2="290" y2="582"></line>
        <line x1="180" y1="260" x2="700" y2="260"></line>
        <line x1="180" y1="382" x2="700" y2="382"></line>
        <line x1="180" y1="455" x2="700" y2="455"></line>
        <line x1="180" y1="150" x2="700" y2="150"></line>
      </g>
      <g stroke="#eef1ea" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.9">
        <line x1="180" y1="210" x2="700" y2="210"></line>
        <line x1="180" y1="330" x2="700" y2="330"></line>
        <line x1="180" y1="520" x2="700" y2="520"></line>
      </g>
      <g fill="#d3e6b8" opacity="0.5">
        <rect x="410" y="430" width="150" height="90" rx="16"></rect>
        <rect x="320" y="150" width="95" height="50" rx="14"></rect>
      </g>
      <g id="twZones"></g>
      <g id="twDots" aria-hidden="true"></g>
      <g id="twLabels" pointer-events="none"></g>
      <g font-size="10" font-weight="700" fill="#334155" pointer-events="none">
        <circle cx="606.8" cy="71.2" r="5.5" fill="#ffffff" stroke="#0ea5e9" stroke-width="2"></circle>
        <text x="622" y="75">北门</text>
        <circle cx="601.9" cy="381.6" r="5.5" fill="#ffffff" stroke="#0ea5e9" stroke-width="2"></circle>
        <text x="592" y="402" text-anchor="middle">东门</text>
        <circle cx="272.1" cy="558.2" r="5.5" fill="#ffffff" stroke="#0ea5e9" stroke-width="2"></circle>
        <text x="272" y="577" text-anchor="middle">南门</text>
      </g>
      <g transform="translate(733,64)" pointer-events="none">
        <circle r="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2" opacity="0.96"></circle>
        <polygon points="0,-10 3.5,0 0,10 -3.5,0" fill="#ef4444"></polygon>
        <polygon points="0,-10 3.5,0 0,0" fill="#fca5a5"></polygon>
        <text y="-20" text-anchor="middle" font-size="9" fill="#475569" font-weight="700">N</text>
      </g>
    `;
    const layer = $('#twZones');
    layer.addEventListener('click', (event) => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      const group = event.target.closest('[data-zone]');
      if (group) selectZone(group.dataset.zone, { focusMap: false, revealMap: false });
    });
    layer.addEventListener('mouseover', (event) => {
      const group = event.target.closest('[data-zone]');
      if (!group) return;
      const zone = findZone(group.dataset.zone);
      if (!zone) return;
      setHovered(zone.id);
      showTip(zone, event.clientX, event.clientY);
    });
    layer.addEventListener('mousemove', (event) => {
      const group = event.target.closest('[data-zone]');
      if (!group) return;
      const tip = $('#twTip');
      if (!tip.hidden) positionTip(event.clientX, event.clientY);
    });
    layer.addEventListener('mouseout', (event) => {
      const group = event.target.closest('[data-zone]');
      if (!group || group.contains(event.relatedTarget)) return;
      setHovered(null);
      $('#twTip').hidden = true;
    });
  }

  function ensureSvgPolygons() {
    const layer = $('#twZones');
    if (!layer || layer.childElementCount) return;
    const frag = document.createDocumentFragment();
    for (const zone of state.overview.zones) {
      const group = svgEl('g', { class: 'tw-zone', 'data-zone': zone.id, role: 'img', 'aria-label': zone.name });
      const polygon = svgEl('polygon', {
        points: zone.polygon.map((point) => `${point[0]},${point[1]}`).join(' '),
        class: 'tw-zone__shape'
      });
      group.append(polygon);
      frag.append(group);
    }
    layer.append(frag);
  }

  function baseShape(zone) {
    if (zone.kind === 'water') return { fill: '#9FD5F2', opacity: 0.9, amapFill: '#7CC6F0', amapOpacity: 0.55 };
    if (zone.kind === 'green') return { fill: '#CBE4B6', opacity: 0.8, amapFill: '#A9D18E', amapOpacity: 0.4 };
    if (zone.kind === 'sport') return { fill: '#D9E4EA', opacity: 0.9, amapFill: '#8FB3C7', amapOpacity: 0.35 };
    return { fill: '#E7ECE9', opacity: 0.92, amapFill: '#7F9DB3', amapOpacity: 0.3 };
  }

  function renderSvgZones() {
    if (!state.overview) return;
    const sent = state.layer === 'sent';
    for (const zone of state.overview.zones) {
      const group = $(`#twZones [data-zone="${zone.id}"]`);
      if (!group) continue;
      const polygon = group.querySelector('.tw-zone__shape');
      const view = zoneView(zone);
      const selected = zone.id === state.zoneId;
      const hovered = zone.id === state.hoveredId;
      const alerting = Boolean(view.alert);
      group.classList.toggle('is-selected', selected);
      group.classList.toggle('is-hovered', hovered);
      group.classList.toggle('is-alert', alerting && !selected);

      const base = baseShape(zone);
      let fill = base.fill;
      let opacity = base.opacity;
      if (sent) {
        if (view.posts > 0) {
          fill = negColor(view.negativeRatio);
          opacity = 0.58;
        }
      } else if (view.posts > 0 && view.heat > 0) {
        fill = heatColor(view.heat);
        opacity = 0.26 + (clamp(view.heat, 0, 100) / 100) * 0.5;
      } else if (view.posts > 0) {
        fill = '#EAE4D1';
        opacity = 0.72;
      }

      polygon.setAttribute('fill', fill);
      polygon.setAttribute('fill-opacity', opacity.toFixed(2));
      polygon.setAttribute('stroke', selected ? '#0369a1' : hovered ? '#0ea5e9' : alerting ? '#dc2626' : '#9fb6c4');
      polygon.setAttribute('stroke-width', selected ? '2.8' : hovered ? '2.2' : alerting ? '1.8' : '1.1');
      polygon.setAttribute('stroke-dasharray', selected ? '7 4' : 'none');
      polygon.setAttribute('stroke-opacity', selected || hovered ? '1' : '0.88');
    }
  }

  function renderDots() {
    const layer = $('#twDots');
    if (!layer) return;
    layer.replaceChildren();
    if (!isLive() || !state.overview) return;
    const sent = state.layer === 'sent';
    const zoom = BASE_VIEW.w / state.camera.w;
    const dotScale = clamp(1.25 / Math.max(zoom, 1), 0.28, 1);
    for (const zone of state.overview.zones) {
      if (!zone.points || !zone.points.length) continue;
      const bbox = zone.bbox;
      for (const point of zone.points) {
        const cx = bbox.minX + point.localX * (bbox.maxX - bbox.minX);
        const cy = bbox.minY + point.localY * (bbox.maxY - bbox.minY);
        const radius = Math.min(8, (2 + Math.log2((point.count || 1) + 1) * 0.95) * (sent ? 1.3 : 0.85)) * dotScale;
        layer.append(
          svgEl('circle', {
            cx: cx.toFixed(1),
            cy: cy.toFixed(1),
            r: radius.toFixed(1),
            fill: emotionColor(point.sentiment),
            'fill-opacity': '0.92',
            class: `tw-dot${point.sentiment === 'negative' ? ' is-neg' : ''}`
          })
        );
      }
    }
  }

  function pickLabelZones(viewMap, topCount = 5) {
    const zones = state.overview.zones;
    const topIds = new Set(
      zones
        .slice()
        .sort((a, b) => viewMap.get(b.id).heat - viewMap.get(a.id).heat)
        .slice(0, topCount)
        .map((zone) => zone.id)
    );
    const candidates = zones.filter(
      (zone) => zone.id === state.zoneId || zone.id === state.hoveredId || topIds.has(zone.id) || viewMap.get(zone.id).alert
    );
    const priority = (zone) => (zone.id === state.zoneId ? 4 : 0) + (zone.id === state.hoveredId ? 2 : 0) + (viewMap.get(zone.id).alert ? 1 : 0);
    candidates.sort((a, b) => priority(b) - priority(a) || viewMap.get(b.id).heat - viewMap.get(a.id).heat);
    const placed = [];
    const output = [];
    for (const zone of candidates) {
      const cx = zone.center.x;
      const cy = zone.center.y;
      const width = Math.max(52, zone.name.length * 11 + 44);
      const height = 34;
      const box = { x0: cx - width / 2, y0: cy - height / 2, x1: cx + width / 2, y1: cy + height / 2 };
      const force = zone.id === state.zoneId || zone.id === state.hoveredId;
      const collide = placed.some((prev) => !(box.x1 < prev.x0 || box.x0 > prev.x1 || box.y1 < prev.y0 || box.y0 > prev.y1));
      if (!force && collide) continue;
      placed.push(box);
      output.push({ zone, view: viewMap.get(zone.id) });
    }
    return output;
  }

  function renderLabels() {
    const layer = $('#twLabels');
    if (!layer || !state.overview) return;
    layer.replaceChildren();
    const sent = state.layer === 'sent';
    const zoom = BASE_VIEW.w / state.camera.w;
    const labelScale = clamp(1.25 / Math.max(zoom, 1), 0.25, 1);
    const viewMap = new Map(state.overview.zones.map((zone) => [zone.id, zoneView(zone)]));
    const items = pickLabelZones(viewMap, zoom > 1.6 ? 9 : 5);
    for (const { zone, view } of items) {
      const cx = zone.center.x;
      const cy = zone.center.y;
      const group = svgEl('g', {
        class: 'tw-label',
        transform: labelScale < 0.999 ? `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${labelScale.toFixed(3)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})` : ''
      });
      const width = zone.bbox.maxX - zone.bbox.minX;
      const name = svgEl(
        'text',
        { x: cx.toFixed(1), y: (cy - 2).toFixed(1), 'text-anchor': 'middle', class: width < 70 ? 'tw-label__name--sm' : '' },
        zone.name
      );
      group.append(name);
      if (view.posts > 0 || isLive()) {
        const badge = sent ? `${Math.round(view.negativeRatio * 100)}%` : String(view.heat);
        const color = sent ? negColor(view.negativeRatio) : heatColor(view.heat);
        const dark = sent ? negBand(view.negativeRatio) >= 3 : view.heat >= 60;
        const badgeWidth = Math.max(26, badge.length * 6 + 14);
        const rect = svgEl('rect', {
          x: (cx - badgeWidth / 2).toFixed(1),
          y: (cy + 6).toFixed(1),
          width: badgeWidth.toFixed(1),
          height: 15,
          rx: 7.5,
          fill: color,
          stroke: '#ffffff',
          'stroke-width': 1
        });
        const badgeText = svgEl(
          'text',
          {
            x: cx.toFixed(1),
            y: (cy + 17).toFixed(1),
            'text-anchor': 'middle',
            class: 'tw-label__badge-text',
            style: `fill:${dark ? '#ffffff' : '#18242E'};font-weight:800;font-size:9px`
          },
          badge
        );
        group.append(rect, badgeText);
      }
      layer.append(group);
    }
  }

  function renderLegend() {
    const legend = $('#twLegend');
    const emotions = `<span class="tw-legend__emotions"><span><i style="background:#10b981"></i>正向</span><span><i style="background:#94a3b8"></i>中性</span><span><i style="background:#ef4444"></i>负面</span></span>`;
    legend.innerHTML =
      state.layer === 'heat'
        ? `<strong>热度</strong><span class="tw-lgbar"></span><span>低 → 高</span>${emotions}`
        : `<strong>负面占比</strong><span class="tw-lgbar is-sent"></span><span>≤1% · ≤15% · ≤30% · ≤50% · &gt;50%</span>${emotions}`;
  }

  function showTip(zone, clientX, clientY) {
    const tip = $('#twTip');
    if (!tip) return;
    const view = zoneView(zone);
    tip.replaceChildren(
      el('strong', '', zone.name),
      el('span', '', `${zone.category} · ${isLive() ? '实时' : '回放'}`),
      el('span', '', `热度 ${view.heat} · 讨论 ${view.posts} 条`),
      el('span', '', `负面占比 ${pct(view.negativeRatio)}${view.alert ? ' · 触发预警' : ''}`)
    );
    tip.hidden = false;
    positionTip(clientX, clientY);
  }

  function positionTip(clientX, clientY) {
    const box = $('#twMapBox');
    const tip = $('#twTip');
    if (!box || !tip || tip.hidden) return;
    const rect = box.getBoundingClientRect();
    const x = clamp(clientX - rect.left + 14, 8, Math.max(8, rect.width - 210));
    const y = clamp(clientY - rect.top - 12, 8, Math.max(8, rect.height - 92));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  function setHovered(zoneId) {
    const next = zoneId && findZone(zoneId) ? zoneId : null;
    if (state.hoveredId === next) return;
    state.hoveredId = next;
    if (!state.overview) return;
    if (state.mapMode === 'svg') {
      renderSvgZones();
      renderLabels();
    } else {
      applyAmapHover();
    }
  }

  /* ---------- 相机交互 ---------- */

  function applyCamera() {
    const svg = $('#twSvg');
    if (!svg) return;
    const { x, y, w, h } = state.camera;
    svg.setAttribute('viewBox', `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
    $('#twZoomInfo').textContent = `${Math.round((BASE_VIEW.w / w) * 100)}%`;
  }

  function zoomAt(factor, ratioX, ratioY) {
    const camera = state.camera;
    const ratio = BASE_VIEW.h / BASE_VIEW.w;
    const nextW = clamp(camera.w * factor, MIN_VIEW_W, MAX_VIEW_W);
    const nextH = nextW * ratio;
    const anchorX = camera.x + ratioX * camera.w;
    const anchorY = camera.y + ratioY * camera.h;
    camera.x = clamp(anchorX - ratioX * nextW, BASE_VIEW.x, BASE_VIEW.x + BASE_VIEW.w - nextW);
    camera.y = clamp(anchorY - ratioY * nextH, BASE_VIEW.y, BASE_VIEW.y + BASE_VIEW.h - nextH);
    camera.w = nextW;
    camera.h = nextH;
    applyCamera();
    if (state.overview && state.mapMode === 'svg') renderLabels();
  }

  function resetCamera() {
    state.camera = { ...BASE_VIEW };
    applyCamera();
    if (state.overview && state.mapMode === 'svg') {
      renderDots();
      renderLabels();
    }
  }

  function zoneFocusCamera(zone) {
    const bbox = zone.bbox || {
      minX: zone.center.x - 24,
      maxX: zone.center.x + 24,
      minY: zone.center.y - 24,
      maxY: zone.center.y + 24
    };
    const cx = (bbox.minX + bbox.maxX) / 2;
    const cy = (bbox.minY + bbox.maxY) / 2;
    const bw = Math.max(bbox.maxX - bbox.minX, 12);
    const bh = Math.max(bbox.maxY - bbox.minY, 12);
    const ratio = BASE_VIEW.h / BASE_VIEW.w;
    const nextW = clamp(Math.max(bw * 2.8, (bh * 2.8) / ratio, 115), MIN_VIEW_W, BASE_VIEW.w);
    const nextH = nextW * ratio;
    return {
      x: clamp(cx - nextW / 2, BASE_VIEW.x, BASE_VIEW.x + BASE_VIEW.w - nextW),
      y: clamp(cy - nextH / 2, BASE_VIEW.y, BASE_VIEW.y + BASE_VIEW.h - nextH),
      w: nextW,
      h: nextH
    };
  }

  function focusAmapZone(zone, zoomLevel = 18.2) {
    const map = state.amap?.map;
    if (!state.amap?.ready || !map || !zone?.geoPolygon?.length) return false;
    const lngs = zone.geoPolygon.map((point) => point[0]);
    const lats = zone.geoPolygon.map((point) => point[1]);
    const center = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
    try {
      // 视图重新显示后容器尺寸会变，先让高德同步一次尺寸再定位，否则会停在旧投影上
      map.resize?.();
      map.setZoomAndCenter(zoomLevel, center, true);
      // 把本次定位结果镜像到 DOM，便于排查 3D 底图是否真的重新居中
      const box = $('#twAmap');
      if (box) {
        const real = map.getCenter?.();
        box.dataset.lastFocus = JSON.stringify({
          zone: zone.id || '',
          name: zone.name || '',
          want: center.map((v) => Number(v.toFixed(6))),
          real: real ? [Number(real.lng.toFixed(6)), Number(real.lat.toFixed(6))] : null,
          zoom: map.getZoom?.() ?? zoomLevel,
          at: Date.now()
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  function revealMapIfNeeded() {
    const box = $('#twMapBox');
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!viewportH) return;
    const fullyVisible = rect.top >= 72 && rect.top + Math.min(rect.height, viewportH * 0.88) <= viewportH;
    if (!fullyVisible) box.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  function focusCameraOnZone(zone, options = {}) {
    if (!zone) return false;
    if (state.mapMode === 'svg' || !state.overview) {
      state.camera = zoneFocusCamera(zone);
      applyCamera();
      if (state.overview) renderLabels();
      if (options.reveal) revealMapIfNeeded();
      return true;
    }
    // 高德 3D：视图刚显示 / 刚从隐藏切回时容器尺寸不稳定，分帧重试两次
    // 同时同步离线沙盘相机，切换底图时视角保持一致
    state.camera = zoneFocusCamera(zone);
    resizeAmap();
    focusAmapZone(zone);
    requestAnimationFrame(() => {
      if (state.mapMode !== 'amap') return;
      resizeAmap();
      focusAmapZone(zone);
    });
    clearTimeout(focusCameraOnZone.timer);
    focusCameraOnZone.timer = setTimeout(() => {
      if (state.mapMode !== 'amap') return;
      resizeAmap();
      focusAmapZone(zone);
      if (options.reveal) revealMapIfNeeded();
    }, 260);
    if (options.reveal) revealMapIfNeeded();
    return true;
  }

  /**
   * 视图重新可见时调用：高德底图重新量尺寸，并按当前联动目标重新定位。
   * 从舆情分析 / 热榜第二次、第三次进入时也能回到目标楼栋。
   */
  function onViewShow() {
    if (!state.overview) return;
    if (state.mapMode === 'amap') {
      // 视图刚显示时容器尺寸会先变一次，这里同步量一次并在下一帧再量一次
      resizeAmap();
      requestAnimationFrame(resizeAmap);
      if (!state.amap.ready && state.amap.key && !state.amap.loading) ensureAmap();
    }
    if (state.focusTopic || state.focusZoneName || state.pendingFocus) {
      if (state.pendingFocus) {
        applyPendingFocus();
        return;
      }
      const zone = findZone(state.zoneId);
      if (zone) focusCameraOnZone(zone, { reveal: true });
    }
  }

  function locateSelectedZone() {
    const zone = findZone(state.zoneId);
    if (!zone) {
      toast('请先在左侧排行或地图上选择一栋楼');
      return;
    }
    focusCameraOnZone(zone, { reveal: true });
    toast(`已定位并放大：${zone.name}`);
  }

  function bindSvgCamera() {
    const svg = $('#twSvg');
    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || state.mapMode !== 'svg') return;
      dragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        cameraX: state.camera.x,
        cameraY: state.camera.y,
        moved: false,
        captured: false
      };
    });
    svg.addEventListener('pointermove', (event) => {
      if (!dragState || event.pointerId !== dragState.pointerId) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = event.clientX - dragState.startX;
      const dy = event.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) > 4) {
        dragState.moved = true;
        dragState.captured = true;
        try {
          svg.setPointerCapture(event.pointerId);
        } catch {
          dragState.captured = false;
        }
        svg.classList.add('is-dragging');
      }
      if (!dragState.moved) return;
      const camera = state.camera;
      camera.x = clamp(dragState.cameraX - (dx / rect.width) * camera.w, BASE_VIEW.x, BASE_VIEW.x + BASE_VIEW.w - camera.w);
      camera.y = clamp(dragState.cameraY - (dy / rect.height) * camera.h, BASE_VIEW.y, BASE_VIEW.y + BASE_VIEW.h - camera.h);
      applyCamera();
    });
    const endDrag = (event) => {
      if (!dragState || (event && event.pointerId !== dragState.pointerId)) return;
      if (dragState.captured && event && svg.hasPointerCapture?.(event.pointerId)) {
        try {
          svg.releasePointerCapture(event.pointerId);
        } catch {
          // ignore
        }
      }
      svg.classList.remove('is-dragging');
      if (dragState.moved) {
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 80);
      }
      dragState = null;
    };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
    svg.addEventListener('lostpointercapture', () => {
      svg.classList.remove('is-dragging');
      dragState = null;
    });
    svg.addEventListener('pointerleave', () => {
      if (dragState && !dragState.captured) dragState = null;
    });
    svg.addEventListener(
      'wheel',
      (event) => {
        if (state.mapMode !== 'svg') return;
        event.preventDefault();
        if (dragState) {
          svg.classList.remove('is-dragging');
          dragState = null;
        }
        const rect = svg.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const ratioX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
        const ratioY = clamp((event.clientY - rect.top) / rect.height, 0, 1);
        zoomAt(event.deltaY > 0 ? 1.16 : 1 / 1.16, ratioX, ratioY);
      },
      { passive: false }
    );
    svg.addEventListener('dblclick', (event) => {
      if (state.mapMode !== 'svg') return;
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const ratioX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const ratioY = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      zoomAt(0.72, ratioX, ratioY);
    });
    $('#twZoomIn').addEventListener('click', () => zoomAt(0.8, 0.5, 0.5));
    $('#twZoomOut').addEventListener('click', () => zoomAt(1.25, 0.5, 0.5));
    $('#twZoomReset').addEventListener('click', resetCamera);
    $('#twZoomLocate')?.addEventListener('click', locateSelectedZone);
    $('#twLocateBtn')?.addEventListener('click', locateSelectedZone);
  }

  /* ---------- 高德 3D 底图（可选） ---------- */

  function updateMapModeButtons() {
    document.querySelectorAll('#twMapMode [data-mode]').forEach((button) => {
      const active = button.dataset.mode === state.mapMode;
      button.classList.toggle('is-on', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function updateKeyBtn() {
    const button = $('#twKeyBtn');
    if (!button) return;
    const configured = Boolean(state.amap.key);
    button.classList.toggle('is-on', configured);
    button.textContent = configured ? '高德 Key · 已配置' : '高德 Key';
    const sourceLabel = { url: 'URL 参数', env: '服务端环境变量', local: '浏览器本地' }[state.amap.source] || '';
    button.title = configured ? `当前高德 Key 来源：${sourceLabel}，点击修改` : '设置高德 JS API Key（可选）';
  }

  function showAmapMask(title, description, actions = []) {
    const mask = $('#twAmapMask');
    if (!mask) return;
    mask.hidden = false;
    const card = el('div', 'tw-amap-card');
    card.append(el('div', 'tw-amap-card__icon', '高'), el('h3', '', title), el('p', '', description));
    if (actions.length) {
      const row = el('div', 'tw-amap-card__actions');
      actions.forEach((action) => {
        const button = el('button', `btn btn--sm ${action.primary ? 'btn--primary' : 'btn--ghost'}`, action.label);
        button.type = 'button';
        button.addEventListener('click', action.onClick);
        row.append(button);
      });
      card.append(row);
    }
    mask.replaceChildren(card);
  }

  function showAmapSetup(reason) {
    if (reason) {
      showAmapMask('高德底图加载失败', `${reason}。可以检查 Key / 安全密钥或网络后重试，也可以继续使用离线实景底图。`, [
        { label: '重新设置 Key', primary: true, onClick: () => openKeyModal(true) },
        { label: '使用离线底图', onClick: () => activateMapMode('svg') }
      ]);
    } else {
      showAmapMask(
        '接入高德 3D 底图',
        '高德底图为可选增强：填写自己的高德 Web 端（JS API）Key 即可启用，Key 只保存在当前浏览器，不进入仓库。未配置时使用离线真实建筑轮廓沙盘。',
        [
          { label: '去设置 Key', primary: true, onClick: () => openKeyModal(true) },
          { label: '继续用离线底图', onClick: () => activateMapMode('svg') }
        ]
      );
    }
  }

  function loadAMapScript(key, securityCode) {
    return new Promise((resolve, reject) => {
      if (window.AMap) {
        resolve(window.AMap);
        return;
      }
      const existing = document.getElementById(AMAP_SCRIPT_ID);
      if (existing) existing.remove();
      window._AMapSecurityConfig = { securityJsCode: securityCode || '' };
      const script = document.createElement('script');
      script.id = AMAP_SCRIPT_ID;
      script.async = true;
      script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${encodeURIComponent('AMap.HeatMap,AMap.Scale,AMap.ToolBar')}`;
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
        if (fn === reject) {
          try {
            script.remove();
          } catch {
            // ignore
          }
        }
        fn(value);
      };
      const timer = setTimeout(() => finish(reject, new Error('高德地图脚本加载超时，请检查网络')), 12000);
      script.onload = () => {
        if (window.AMap) finish(resolve, window.AMap);
        else finish(reject, new Error('高德地图脚本已加载但 AMap 未就绪'));
      };
      script.onerror = () => finish(reject, new Error('高德地图脚本加载失败，请检查网络或 Key'));
      document.head.appendChild(script);
    });
  }

  async function ensureAmap() {
    const amap = state.amap;
    if (!amap.key) {
      showAmapSetup('');
      return;
    }
    // 视图隐藏（display:none）时容器尺寸为 0，此时创建实例会让高德把投影锁死在 0 尺寸上，
    // 之后无论怎么 resize / setZoomAndCenter，底图都停在旧位置。等视图可见再建。
    const mapBox = $('#twAmap');
    if (mapBox && (mapBox.offsetWidth === 0 || mapBox.offsetHeight === 0)) {
      amap.pendingCreate = true;
      return;
    }
    if (amap.ready) {
      resizeAmap();
      renderAmapOverlays();
      const mask = $('#twAmapMask');
      if (mask) mask.hidden = true;
      return;
    }
    if (amap.loading) return;
    amap.loading = true;
    amap.error = '';
    showAmapMask('正在加载高德 3D 底图', '首次加载需要访问 webapi.amap.com，请稍候…');
    try {
      const AMap = await loadAMapScript(amap.key, amap.securityCode);
      amap.AMap = AMap;
      amap.loadedKey = amap.key;
      const map = new AMap.Map($('#twAmap'), {
        viewMode: '3D',
        zoom: 16.8,
        pitch: 50,
        rotation: -6,
        center: [117.1451, 34.2146],
        mapStyle: 'amap://styles/whitesmoke',
        features: ['bg', 'road', 'building', 'point'],
        resizeEnable: true,
        showLabel: true,
        skyColor: '#e6f1fb',
        wallColor: '#e3eaf2',
        roofColor: '#f8fafc'
      });
      try {
        map.addControl(new AMap.Scale());
        map.addControl(new AMap.ToolBar({ position: 'RT' }));
      } catch {
        // 插件不可用不影响主流程
      }
      try {
        amap.heatmap = new AMap.HeatMap(map, {
          radius: 32,
          opacity: [0, 0.68],
          gradient: { 0.2: '#bae6fd', 0.4: '#fde047', 0.65: '#fb923c', 0.85: '#ef4444', 1.0: '#b91c1c' },
          zIndex: 12
        });
      } catch {
        amap.heatmap = null;
      }
      amap.map = map;
      amap.ready = true;
      amap.pendingCreate = false;
      amap.overlays = [];
      amap.polygons = new Map();
      watchAmapResize();
      const mask = $('#twAmapMask');
      if (mask) mask.hidden = true;
      updateKeyBtn();
      resizeAmap();
      renderAmapOverlays();
      if (state.zoneId) focusAmapZone(findZone(state.zoneId));
      requestAnimationFrame(resizeAmap);
      toast('高德 3D 底图已加载');
    } catch (error) {
      amap.ready = false;
      amap.loadedKey = '';
      amap.error = error?.message || '高德底图加载失败';
      showAmapSetup(amap.error);
      toast(amap.error);
    } finally {
      amap.loading = false;
      updateKeyBtn();
    }
  }

  function resizeAmap() {
    try {
      state.amap.map?.resize?.();
    } catch {
      // ignore
    }
  }

  /**
   * 高德底图容器在视图隐藏时尺寸为 0，重新显示后必须 resize，
   * 否则会出现拖不动、缩放无效、定位停在旧位置的现象。
   */
  function watchAmapResize() {
    if (typeof ResizeObserver === 'undefined') return;
    const box = $('#twAmap');
    if (!box) return;
    try {
      state.amap.observer?.disconnect?.();
      state.amap.observer = new ResizeObserver(() => {
        if (state.mapMode !== 'amap') return;
        resizeAmap();
      });
      state.amap.observer.observe(box);
    } catch {
      state.amap.observer = null;
    }
  }

  /**
   * 销毁高德实例。视图隐藏后实例仍会保留一份“冻结”的渲染状态，
   * 再显示时底图停在旧位置、只有标注跟着换名字，因此离开视图或切回离线底图时直接销毁，
   * 下次进入按当前可见尺寸重建，保证底图与定位一致。
   */
  function destroyAmap() {
    const amap = state.amap;
    if (!amap) return;
    amap.observer?.disconnect?.();
    amap.observer = null;
    try {
      amap.heatmap?.setMap?.(null);
    } catch {
      // ignore
    }
    try {
      amap.map?.destroy?.();
    } catch {
      // ignore
    }
    amap.heatmap = null;
    amap.map = null;
    amap.ready = false;
    amap.loading = false;
    amap.overlays = [];
    amap.polygons = new Map();
    amap.pendingCreate = false;
    const box = $('#twAmap');
    if (box) delete box.dataset.lastFocus;
  }

  function geoPointOf(zone, localX, localY) {
    const lngs = zone.geoPolygon.map((point) => point[0]);
    const lats = zone.geoPolygon.map((point) => point[1]);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    return [minLng + localX * (maxLng - minLng), maxLat - localY * (maxLat - minLat)];
  }

  function applyAmapHover() {
    const amap = state.amap;
    if (!amap.ready || !amap.polygons) return;
    const ids = new Set([amap.lastHoverId, state.hoveredId]);
    for (const id of ids) {
      if (!id) continue;
      const item = amap.polygons.get(id);
      const zone = findZone(id);
      if (!item || !zone) continue;
      const view = zoneView(zone);
      const selected = id === state.zoneId;
      const hovered = id === state.hoveredId;
      try {
        item.polygon.setOptions({
          strokeColor: selected ? '#0369a1' : hovered ? '#0ea5e9' : view.alert ? '#dc2626' : '#7aa7c7',
          strokeWeight: selected ? 3.4 : hovered ? 2.6 : 1.8,
          strokeStyle: selected ? 'dashed' : 'solid'
        });
      } catch {
        // ignore
      }
    }
    amap.lastHoverId = state.hoveredId;
  }

  function renderAmapOverlays() {
    const amap = state.amap;
    if (!amap.ready || !amap.map || !amap.AMap || !state.overview || state.mapMode !== 'amap') return;
    const AMap = amap.AMap;
    const map = amap.map;
    for (const overlay of amap.overlays) {
      try {
        overlay.setMap(null);
      } catch {
        // ignore
      }
    }
    amap.overlays = [];
    amap.polygons = new Map();
    amap.lastHoverId = null;

    const sent = state.layer === 'sent';
    const zones = state.overview.zones;
    const viewMap = new Map(zones.map((zone) => [zone.id, zoneView(zone)]));

    if (amap.heatmap) {
      try {
        if (sent) {
          amap.heatmap.setDataSet({ data: [], max: 100 });
        } else {
          const data = zones
            .map((zone) => ({ lng: zone.geoCenter[0], lat: zone.geoCenter[1], count: viewMap.get(zone.id).heat }))
            .filter((item) => item.count > 0);
          amap.heatmap.setDataSet({ data, max: 100 });
        }
      } catch {
        // ignore
      }
    }

    for (const zone of zones) {
      const view = viewMap.get(zone.id);
      const selected = zone.id === state.zoneId;
      const hovered = zone.id === state.hoveredId;
      const alerting = Boolean(view.alert);
      const base = baseShape(zone);
      let fill = base.amapFill;
      let opacity = base.amapOpacity;
      if (sent) {
        if (view.posts > 0) {
          fill = negColor(view.negativeRatio);
          opacity = 0.26 + negBand(view.negativeRatio) * 0.08;
        }
      } else if (view.posts > 0 && view.heat > 0) {
        fill = heatColor(view.heat);
        opacity = 0.16 + (clamp(view.heat, 0, 100) / 100) * 0.42;
      }
      const polygon = new AMap.Polygon({
        path: zone.geoPolygon,
        fillColor: fill,
        fillOpacity: opacity,
        strokeColor: selected ? '#0369a1' : hovered ? '#0ea5e9' : alerting ? '#dc2626' : '#7aa7c7',
        strokeWeight: selected ? 3.4 : hovered ? 2.6 : 1.8,
        strokeOpacity: selected || hovered ? 1 : 0.86,
        strokeStyle: selected ? 'dashed' : 'solid',
        zIndex: selected ? 26 : 20,
        cursor: 'pointer',
        bubble: true
      });
      polygon.on('click', () => selectZone(zone.id, { focusMap: false, revealMap: false }));
      polygon.on('mouseover', (event) => {
        setHovered(zone.id);
        const origin = event?.originEvent;
        if (origin) showTip(zone, origin.clientX, origin.clientY);
      });
      polygon.on('mousemove', (event) => {
        const origin = event?.originEvent;
        if (origin) positionTip(origin.clientX, origin.clientY);
      });
      polygon.on('mouseout', () => {
        setHovered(null);
        $('#twTip').hidden = true;
      });
      map.add(polygon);
      amap.overlays.push(polygon);
      amap.polygons.set(zone.id, { polygon });
    }

    for (const { zone, view } of pickLabelZones(viewMap, 5)) {
      const selected = zone.id === state.zoneId;
      const sentBadge = sent ? `${Math.round(view.negativeRatio * 100)}%` : String(view.heat);
      const badgeColor = sent ? negColor(view.negativeRatio) : heatColor(view.heat);
      const darkBadge = sent ? negBand(view.negativeRatio) >= 3 : view.heat >= 60;
      const content = `<div class="tw-amlabel${selected ? ' is-selected' : ''}${view.alert ? ' is-alert' : ''}"><span>${escapeHtml(zone.name)}</span>${view.posts > 0 || isLive() ? `<span class="tw-amlabel__badge" style="background:${badgeColor};color:${darkBadge ? '#ffffff' : '#18242E'}">${escapeHtml(sentBadge)}</span>` : ''}</div>`;
      const marker = new AMap.Marker({
        position: [zone.geoCenter[0], zone.geoCenter[1]],
        content,
        anchor: 'center',
        offset: new AMap.Pixel(0, -16),
        zIndex: selected ? 46 : 42,
        bubble: true
      });
      marker.on('click', () => selectZone(zone.id, { focusMap: false, revealMap: false }));
      marker.on('mouseover', (event) => {
        const origin = event?.originEvent;
        if (origin) showTip(zone, origin.clientX, origin.clientY);
      });
      marker.on('mouseout', () => {
        $('#twTip').hidden = true;
      });
      map.add(marker);
      amap.overlays.push(marker);
    }

    if (isLive()) {
      for (const zone of zones) {
        for (const point of zone.points || []) {
          const position = geoPointOf(zone, point.localX, point.localY);
          const color = emotionColor(point.sentiment);
          const size = Math.min(14, (6 + Math.log2((point.count || 1) + 1) * 1.3) * (sent ? 1.35 : 1));
          const content = `<div class="tw-adot${point.sentiment === 'negative' ? ' is-neg' : ''}" style="width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;background:${color};box-shadow:0 0 0 3px ${color}33"></div>`;
          const marker = new AMap.Marker({ position, content, anchor: 'center', zIndex: 36, bubble: false });
          map.add(marker);
          amap.overlays.push(marker);
        }
      }
    }
  }

  function activateMapMode(mode) {
    state.mapMode = mode === 'amap' ? 'amap' : 'svg';
    try {
      localStorage.setItem(LS_MAP_MODE, state.mapMode);
    } catch {
      // ignore
    }
    $('#twSvgWrap').hidden = state.mapMode !== 'svg';
    $('#twAmapWrap').hidden = state.mapMode !== 'amap';
    $('#twZoomCtrl').hidden = state.mapMode !== 'svg';
    updateMapModeButtons();
    $('#twTip').hidden = true;
    if (state.mapMode === 'svg') {
      if (state.amap.ready) destroyAmap();
      applyCamera();
      renderMapAll();
    } else if (!state.amap.key) {
      showAmapSetup('');
    } else {
      ensureAmap();
    }
  }

  function syncAmapConfigFromOverview() {
    if (state.amapConfigResolved) return;
    state.amapConfigResolved = true;
    const local = readLocalKey();
    state.savedKey = local.key;
    state.savedSecurityCode = local.securityCode;

    const urlKey = queryParam('amapKey');
    const server = state.overview?.map || {};
    let config;
    if (urlKey) config = { key: urlKey, securityCode: queryParam('amapSecurityCode'), source: 'url' };
    else if (server.amapKey) config = { key: server.amapKey, securityCode: server.amapSecurityCode || '', source: 'env' };
    else if (local.key) config = { key: local.key, securityCode: local.securityCode, source: 'local' };
    else config = { key: '', securityCode: '', source: 'none' };

    state.amap.key = config.key;
    state.amap.securityCode = config.securityCode;
    state.amap.source = config.source;
    updateKeyBtn();

    let savedMode = '';
    try {
      savedMode = localStorage.getItem(LS_MAP_MODE) || '';
    } catch {
      savedMode = '';
    }
    const defaultMode = savedMode === 'amap' || savedMode === 'svg' ? savedMode : config.key ? 'amap' : 'svg';
    activateMapMode(defaultMode);
  }

  function openKeyModal(pending) {
    state.pendingAmap = Boolean(pending);
    const modal = $('#twKeyModal');
    modal.hidden = false;
    $('#twAmapKeyInput').value = state.savedKey || state.amap.key || '';
    $('#twAmapSecInput').value = state.savedSecurityCode || state.amap.securityCode || '';
    $('#twKeyErr').hidden = true;
    setTimeout(() => $('#twAmapKeyInput')?.focus(), 0);
  }

  function showKeyError(message) {
    const node = $('#twKeyErr');
    node.textContent = message;
    node.hidden = !message;
  }

  function saveKey() {
    const key = $('#twAmapKeyInput').value.trim();
    if (!key) {
      showKeyError('请填写高德 Web 端（JS API）Key；若暂无 Key，点击取消继续使用离线底图。');
      return;
    }
    const securityCode = $('#twAmapSecInput').value.trim();
    const keyChanged = Boolean(state.amap.loadedKey && state.amap.loadedKey !== key);
    try {
      localStorage.setItem(LS_KEY, key);
      localStorage.setItem(LS_SEC, securityCode);
    } catch {
      // ignore
    }
    state.savedKey = key;
    state.savedSecurityCode = securityCode;
    state.amap.key = key;
    state.amap.securityCode = securityCode;
    state.amap.source = 'local';
    state.amap.error = '';
    $('#twKeyModal').hidden = true;
    const pending = state.pendingAmap;
    state.pendingAmap = false;
    updateKeyBtn();
    if (keyChanged) {
      toast('Key 已保存，页面将刷新以重新加载高德底图');
      setTimeout(() => location.reload(), 700);
      return;
    }
    if (pending || state.mapMode === 'amap') activateMapMode('amap');
    else toast('Key 已保存，点击「高德 3D」即可使用');
  }

  function clearKey() {
    try {
      localStorage.removeItem(LS_KEY);
      localStorage.removeItem(LS_SEC);
    } catch {
      // ignore
    }
    state.savedKey = '';
    state.savedSecurityCode = '';
    state.amap.key = '';
    state.amap.securityCode = '';
    state.amap.source = 'none';
    state.amap.error = '';
    state.amap.ready = false;
    $('#twKeyModal').hidden = true;
    state.pendingAmap = false;
    updateKeyBtn();
    const mask = $('#twAmapMask');
    if (mask) mask.hidden = true;
    if (state.mapMode === 'amap') activateMapMode('svg');
    toast('已清除高德 Key，使用离线实景底图');
  }

  function renderMapAll() {
    if (!state.overview) return;
    if (state.mapMode === 'svg') {
      ensureSvgPolygons();
      renderSvgZones();
      renderDots();
      renderLabels();
    } else {
      renderAmapOverlays();
    }
    renderLegend();
  }

  /* ---------- 详情面板、曲线、推演 ---------- */

  function renderSpark(trend, bucketIndex, projection) {
    const box = $('#twSpark');
    if (!box) return;
    const width = 300;
    const height = 104;
    const padL = 8;
    const padR = 46;
    const padT = 10;
    const padB = 24;
    const n = trend.length;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const xOf = (index) => padL + (n <= 1 ? 0.5 : index / (n - 1)) * plotW;
    const yOf = (value) => padT + (1 - clamp(value, 0, 100) / 100) * plotH;
    const points = trend.map((item, index) => ({ x: xOf(index), y: yOf(item.heat) }));
    const line = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const area = points.length
      ? `M ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points.map((point) => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' L ')} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';
    const last = points[points.length - 1];
    const marker = points[clamp(bucketIndex ?? points.length - 1, 0, Math.max(0, points.length - 1))] || last;
    let projectionMarkup = '';
    if (projection && last) {
      const endX = width - 10;
      const highY = yOf(projection.high);
      const lowY = yOf(projection.low);
      projectionMarkup = `
        <polygon class="tw-spark-band" points="${last.x.toFixed(1)},${last.y.toFixed(1)} ${endX},${highY.toFixed(1)} ${endX},${lowY.toFixed(1)}"></polygon>
        <path class="tw-spark-proj" d="M ${last.x.toFixed(1)} ${last.y.toFixed(1)} L ${endX} ${highY.toFixed(1)}"></path>
        <path class="tw-spark-proj" d="M ${last.x.toFixed(1)} ${last.y.toFixed(1)} L ${endX} ${lowY.toFixed(1)}"></path>
        <text class="tw-spark-label" x="${endX - 2}" y="${(highY - 4).toFixed(1)}" text-anchor="end">推演</text>
      `;
    }
    const firstLabel = trend[0]?.label || '';
    const lastLabel = trend[trend.length - 1]?.label || '';
    box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="楼栋热度曲线">
      <line class="tw-spark-grid" x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${width - padR}" y2="${(padT + plotH).toFixed(1)}"></line>
      <line class="tw-spark-grid tw-spark-grid--dash" x1="${padL}" y1="${yOf(50).toFixed(1)}" x2="${width - padR}" y2="${yOf(50).toFixed(1)}"></line>
      <path class="tw-spark-area" d="${area}"></path>
      <polyline class="tw-spark-line" points="${line}"></polyline>
      ${projectionMarkup}
      ${marker ? `<line class="tw-spark-cursor" x1="${marker.x.toFixed(1)}" y1="${padT}" x2="${marker.x.toFixed(1)}" y2="${(padT + plotH).toFixed(1)}"></line><circle class="tw-spark-dot" cx="${marker.x.toFixed(1)}" cy="${marker.y.toFixed(1)}" r="3"></circle>` : ''}
      <text class="tw-spark-label" x="${padL}" y="${height - 5}">${escapeHtml(firstLabel)}</text>
      <text class="tw-spark-label" x="${width - padR}" y="${height - 5}" text-anchor="end">${escapeHtml(lastLabel)}</text>
    </svg>`;
  }

  function renderPosts(posts) {
    const list = $('#twPostList');
    if (!posts.length) {
      list.replaceChildren(el('li', 'tw-post', '当前窗口暂无该楼栋动态'));
      return;
    }
    list.replaceChildren(
      ...posts.map((post) => {
        const item = el('li', 'tw-post');
        const head = el('div', 'tw-post__head');
        head.append(el('span', `emotion emotion--${post.sentiment}`, EMOTION_TEXT[post.sentiment] || '中性'));
        if (post.isFirst) head.append(el('span', 'tw-post__first', '首发'));
        if (post.source === 'live') head.append(el('span', 'tw-post__live', '实时'));
        head.append(el('span', 'tw-post__score', `热度 ${post.score}`));
        const meta = `赞 ${post.likeCount} · 评 ${post.commentCount}${post.shareCount ? ` · 转 ${post.shareCount}` : ''} · ${post.topic || '校园动态'}`;
        item.append(head, el('p', 'tw-post__body', post.content), el('div', 'tw-post__meta', `${fmtTime(post.createdAt)} · ${meta}`));
        return item;
      })
    );
  }

  function renderDetail() {
    if (!state.overview) return;
    const zone = findZone(state.zoneId);
    if (!zone) return;
    const live = isLive();
    const view = zoneView(zone);
    const detail = state.zoneDetail && state.zoneDetail.zone?.id === zone.id ? state.zoneDetail : null;

    $('#twZoneCat').textContent = zone.category || '校园';
    $('#twZoneName').textContent = zone.name;
    $('#twZoneMeta').textContent = live
      ? `最近更新 ${fmtTime(state.overview.generatedAt)} · ${windowLabelOf(state.window)}窗口`
      : `回放 ${currentBucket()?.label || '—'} · ${windowLabelOf(state.window)}窗口`;
    $('#twZoneRank').textContent = `#${view.rank || '—'}`;
    $('#twZoneHeat').textContent = String(view.heat);
    $('#twZonePosts').textContent = String(view.posts);
    $('#twZoneNeg').textContent = view.posts ? pct(view.negativeRatio) : '—';

    const alertBox = $('#twZoneAlert');
    if (view.alert) {
      alertBox.hidden = false;
      alertBox.replaceChildren(el('strong', '', view.alert.title), el('span', '', view.alert.text), el('em', '', view.alert.advice));
    } else {
      alertBox.hidden = true;
      alertBox.replaceChildren();
    }

    const total = view.sentiment.positive + view.sentiment.neutral + view.sentiment.negative;
    const bar = $('#twZoneSentBar');
    bar.replaceChildren(
      ...['positive', 'neutral', 'negative'].map((key) => {
        const seg = el('span', `tw-sentbar__seg tw-sentbar__seg--${key}`);
        seg.style.width = `${total ? (view.sentiment[key] / total) * 100 : 0}%`;
        seg.style.background = EMOTION_COLORS[key];
        return seg;
      })
    );
    $('#twZoneSentText').textContent = `正向 ${view.sentiment.positive} · 中性 ${view.sentiment.neutral} · 负面 ${view.sentiment.negative}`;

    const deltaNode = $('#twZoneDelta');
    if (live) {
      deltaNode.textContent = deltaText(view.delta);
      deltaNode.className = deltaClass(view.delta);
    } else {
      deltaNode.textContent = '—';
      deltaNode.className = '';
    }
    $('#twZoneActive').textContent = detail ? `${detail.zone.activeBuckets}/${state.overview.timeline.length} 片` : '—';
    $('#twZoneFirst').textContent = detail ? fmtTime(detail.zone.firstAt) : '—';
    $('#twZoneListed').textContent = detail ? fmtTime(detail.zone.listedAt) : '—';
    $('#twZonePeak').textContent = detail ? (detail.zone.peakAt ? `${fmtTime(detail.zone.peakAt)} · ${detail.zone.peakHeat}` : '—') : '—';
    $('#twZoneHot').textContent = live
      ? detail?.zone?.hotspot?.content || zone.hotspot?.content || zone.hotTopic || '暂无动态'
      : '回放模式不展示动态正文';

    renderSpark(detail?.zone?.trend || zone.trend || [], state.bucketIndex, live ? detail?.zone?.projection : null);

    const projBtn = $('#twProjBtn');
    const postsBtn = $('#twPostsBtn');
    projBtn.disabled = !live || !detail;
    postsBtn.disabled = !live || !detail;
    $('#twReplayHint').hidden = live;

    const postList = $('#twPostList');
    if (!live || !detail || !state.showPosts) {
      postList.hidden = true;
    } else {
      postList.hidden = false;
      renderPosts(detail.posts || []);
    }

    if ((!live || !detail) && state.projection.open) {
      state.projection.open = false;
      $('#twProjModal').hidden = true;
    } else if (state.projection.open) {
      renderProjectionModal();
    }
  }

  function renderEvents() {
    const list = $('#twEvents');
    const events = state.overview.events || [];
    $('#twEventMeta').textContent = events.length ? '按互动热度排序' : '暂无事件';
    if (!events.length) {
      list.replaceChildren(el('li', 'tw-events__empty', '当前窗口暂无事件'));
      return;
    }
    list.replaceChildren(
      ...events.map((event) => {
        const item = el('li');
        if (
          state.focusTopic &&
          `${event.content || ''} ${event.topic || ''} ${event.zoneName || ''}`.includes(state.focusTopic)
        ) {
          item.classList.add('is-focus');
        }
        const button = el('button', 'tw-event__main');
        button.type = 'button';
        button.dataset.zone = event.zoneId;
        const head = el('div', 'tw-event__head');
        head.append(
          el('span', 'tw-event__zone', event.zoneName),
          el('span', `emotion emotion--${event.sentiment}`, EMOTION_TEXT[event.sentiment] || '中性')
        );
        if (event.source === 'live') head.append(el('span', 'tw-post__live', '实时'));
        head.append(el('span', 'tw-event__score', `热度 ${event.score}`));
        button.append(
          head,
          el('p', 'tw-event__body', event.content),
          el('div', 'tw-event__meta', `${fmtTime(event.createdAt)} · 赞 ${event.likeCount} · 评 ${event.commentCount} · ${event.topic}`)
        );
        item.append(button);
        return item;
      })
    );
  }

  function renderAlertList() {
    const alerts = state.overview.alerts || [];
    $('#twAlertMeta').textContent = alerts.length ? `${alerts.length} 条待关注` : '0 条';
    const box = $('#twAlertList');
    if (!alerts.length) {
      box.replaceChildren(el('p', 'tw-alertlist__empty', '当前窗口无预警。预警规则：排名 ≤ 2 且动态数 ≥ 2 且负面占比 > 20%。'));
      return;
    }
    box.replaceChildren(
      ...alerts.map((alert) => {
        const card = el('button', 'tw-alertcard');
        card.type = 'button';
        card.dataset.zone = alert.zoneId;
        card.append(el('strong', '', alert.title), el('span', '', alert.text), el('em', '', alert.advice));
        return card;
      })
    );
  }

  function renderMarks() {
    const marks = state.overview?.marks || [];
    const box = $('#twMarks');
    const last = marks.length - 1;
    box.replaceChildren(
      ...marks.map((mark) => {
        const button = el('button', 'tw-mark');
        button.type = 'button';
        button.dataset.index = String(mark.index);
        button.title = `${mark.label} · ${mark.zoneName} 最热 ${mark.heat} · ${mark.posts} 条`;
        button.setAttribute('aria-label', `跳到时间片 ${mark.label}`);
        if (mark.posts > 0) button.classList.add('is-live');
        if (mark.alert) button.classList.add('is-alert');
        if (mark.index === state.bucketIndex) button.classList.add('is-current');
        button.style.left = `${last > 0 ? (mark.index / last) * 100 : 0}%`;
        return button;
      })
    );
  }

  function updateSync() {
    const sync = $('#twSync');
    const text = $('#twSyncText');
    if (!sync || !text) return;
    const live = isLive();
    const failed = state.lastError === 'load';
    sync.classList.toggle('is-warn', failed);
    sync.classList.toggle('is-replay', !live && !failed);
    if (failed) text.textContent = '刷新失败，稍后重试';
    else if (!live) text.textContent = '回放模式';
    else if (!state.overview) text.textContent = '加载中';
    else text.textContent = `每 10 秒刷新 · ${fmtAgo(state.lastUpdateAt)}`;
  }

  function updateTimelineUI() {
    if (!state.overview) return;
    const live = isLive();
    const bucket = currentBucket();
    const mark = currentMark();
    const slider = $('#twSlider');
    const last = state.overview.timeline.length - 1;
    slider.max = String(last);
    slider.value = String(state.bucketIndex ?? last);
    $('#twTimeLabel').textContent = live ? '实时' : `${bucket?.label || ''} · 回放`;
    $('#twReplayTag').hidden = live;
    $('#twMeta').textContent = live
      ? `更新于 ${fmtTime(state.overview.generatedAt)} · ${windowLabelOf(state.window)}`
      : `${bucket?.label || ''} 时间片 · ${windowLabelOf(state.window)}`;
    const metaNode = $('#twBucketMeta');
    if (live) {
      metaNode.textContent = state.overview.summary.peak
        ? `窗口峰值：${state.overview.summary.peak.label} · ${state.overview.summary.peak.zoneName} 最热 ${state.overview.summary.peak.heat}`
        : '窗口内暂无动态';
    } else if (mark) {
      metaNode.textContent = mark.posts
        ? `${mark.label} · ${mark.zoneName} 最热 ${mark.heat} · 该片 ${mark.posts} 条 · 负面 ${mark.negative} 条${mark.alert ? ' · 触发预警' : ''}`
        : `${mark.label} · 该时间片暂无动态`;
    } else {
      metaNode.textContent = '';
    }
    $('#twPlayBtn').textContent = state.playing ? '暂停' : '播放';
    $('#twEmpty').hidden = state.overview.summary.posts > 0;
    renderMarks();
    updateSync();
  }

  function updateWindowTabs() {
    document.querySelectorAll('#twWindowTabs [data-window]').forEach((button) => {
      const active = button.dataset.window === state.window;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const rankLink = document.getElementById('twinToRankings');
    if (rankLink) rankLink.href = `#rankings?window=${state.window}${state.focusTopic ? `&topic=${encodeURIComponent(state.focusTopic)}` : ''}`;
    const legacyZone = { 'dorm-songyuan': 'dorm', 'boxue-1': 'teach', library: 'library', 'canteen-3': 'canteen', 'sports-field': 'field' }[state.zoneId];
    const opParams = new URLSearchParams();
    opParams.set('window', state.window);
    if (legacyZone) opParams.set('zone', legacyZone);
    if (state.focusTopic) opParams.set('topic', state.focusTopic);
    const opLink = document.getElementById('twinToAnalytics');
    if (opLink) opLink.href = `#analytics?${opParams.toString()}`;
  }

  function renderAll() {
    if (!state.overview) return;
    renderKpis();
    renderAlertBar();
    renderDonut();
    renderRail();
    ensureSvgPolygons();
    renderMapAll();
    renderDetail();
    renderEvents();
    renderAlertList();
    updateTimelineUI();
    $('#twLoading').hidden = true;
  }

  /* ---------- 投影弹窗 ---------- */

  function closeModals() {
    state.projection.open = false;
    state.pendingAmap = false;
    $('#twProjModal').hidden = true;
    $('#twKeyModal').hidden = true;
  }

  function openProjection() {
    const detail = state.zoneDetail;
    if (!detail || !isLive()) return;
    state.projection.open = true;
    state.projection.long = false;
    $('#twProjModal').hidden = false;
    renderProjectionModal();
  }

  function buildProjectionChart(zone, projection) {
    const W = 560;
    const H = 172;
    const padL = 34;
    const padR = 14;
    const padT = 12;
    const padB = 26;
    const histX0 = padL;
    const histX1 = 360;
    const projX0 = 360;
    const projX1 = W - padR;
    const yOf = (value) => padT + (1 - clamp(value, 0, 100) / 100) * (H - padT - padB);
    const inputs = projection.inputs || {};
    const samples = (inputs.samples && inputs.samples.length ? inputs.samples : (zone.trend || []).map((item) => item.heat)).slice(-8);
    const histPoints = samples.map((value, index) => ({
      x: histX0 + (samples.length <= 1 ? 1 : index / (samples.length - 1)) * (histX1 - histX0),
      y: yOf(value)
    }));
    const trajectory = projection.trajectory && projection.trajectory.length
      ? projection.trajectory
      : [{ minutes: 0, heat: projection.current }, { minutes: 1, heat: projection.expected }];
    const maxMinute = Math.max(1, ...trajectory.map((item) => item.minutes));
    const trajPoints = trajectory.map((item) => ({
      x: projX0 + (item.minutes / maxMinute) * (projX1 - projX0),
      y: yOf(item.heat)
    }));
    const lastHist = histPoints[histPoints.length - 1] || { x: histX0, y: yOf(projection.current) };
    const histLine = histPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const trajLine = trajPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const grid = [0, 25, 50, 75, 100]
      .map(
        (value) =>
          `<line class="tw-pj-grid${value === 50 ? ' tw-pj-grid--dash' : ''}" x1="${padL}" y1="${yOf(value).toFixed(1)}" x2="${W - padR}" y2="${yOf(value).toFixed(1)}"></line>
           <text class="tw-pj-label" x="${padL - 5}" y="${(yOf(value) + 3).toFixed(1)}" text-anchor="end">${value}</text>`
      )
      .join('');
    const histDots = histPoints.map((point) => `<circle class="tw-pj-hist-dot" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="2"></circle>`).join('');
    const trajDots = trajPoints
      .slice(1)
      .map((point) => `<circle class="tw-pj-traj-dot" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="2.4"></circle>`)
      .join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="推演轨迹与置信区间">
      ${grid}
      <polygon class="tw-pj-band" points="${lastHist.x.toFixed(1)},${lastHist.y.toFixed(1)} ${projX1},${yOf(projection.high).toFixed(1)} ${projX1},${yOf(projection.low).toFixed(1)}"></polygon>
      ${histPoints.length > 1 ? `<polyline class="tw-pj-hist" points="${histLine}"></polyline>` : ''}
      ${histDots}
      <polyline class="tw-pj-traj" points="${trajLine}"></polyline>
      ${trajDots}
      <line class="tw-pj-grid tw-pj-grid--dash" x1="${projX0}" y1="${padT}" x2="${projX0}" y2="${(H - padB).toFixed(1)}"></line>
      <text class="tw-pj-label tw-pj-label--now" x="${padL}" y="${H - 6}">最近 ${samples.length} 个采样点</text>
      <text class="tw-pj-label tw-pj-label--now" x="${projX1}" y="${H - 6}" text-anchor="end">${escapeHtml(projection.horizonLabel || '推演')} · 估算区间 ${projection.low}—${projection.high}</text>
    </svg>`;
  }

  function renderProjectionModal() {
    const modal = $('#twProjModal');
    if (modal.hidden) return;
    const detail = state.zoneDetail;
    if (!detail || !isLive()) {
      modal.hidden = true;
      state.projection.open = false;
      return;
    }
    const zone = detail.zone;
    const projection = state.projection.long ? zone.projectionLong : zone.projection;
    if (!projection) {
      modal.hidden = true;
      return;
    }
    $('#twProjModel').textContent = projection.modelVersion || 'trend-v2';
    $('#twProjTitle').textContent = `${zone.name} · 态势推演`;

    const switcher = $('#twProjSwitch');
    const shortButton = el('button', !state.projection.long ? 'is-on' : '', zone.projection?.horizonLabel || '短期推演');
    shortButton.type = 'button';
    shortButton.addEventListener('click', () => {
      state.projection.long = false;
      renderProjectionModal();
    });
    const longButton = el('button', state.projection.long ? 'is-on' : '', zone.projectionLong?.horizonLabel || '长期推演');
    longButton.type = 'button';
    longButton.addEventListener('click', () => {
      state.projection.long = true;
      renderProjectionModal();
    });
    switcher.replaceChildren(shortButton, longButton);

    const level = projection.level || 'stable';
    const hero = el('div', 'tw-proj__hero');
    const currentBox = el('div', 'tw-proj__num');
    currentBox.append(el('span', '', '当前热度'), el('strong', '', String(projection.current)), el('em', '', '/ 100'));
    const arrow = el('span', 'tw-proj__arrow', '→');
    const expectedBox = el('div', 'tw-proj__num');
    expectedBox.append(
      el('span', '', `预计热度 · ${projection.horizonLabel || ''}`),
      el('strong', '', String(projection.expected)),
      el('em', '', `置信度 ${projection.confidenceLabel || '—'} ${Math.round((projection.confidence || 0) * 100)}%`)
    );
    const levelChip = el('span', `tw-proj__level is-${level}`, LEVEL_TEXT[level] || projection.title || level);
    hero.append(currentBox, arrow, expectedBox, levelChip);

    const range = el('div', 'tw-proj__range');
    const bar = el('div', 'tw-proj__bar');
    const band = el('i', 'tw-proj__band');
    band.style.left = `${clamp(projection.low, 0, 100)}%`;
    band.style.width = `${Math.max(1.5, clamp(projection.high - projection.low, 0, 100))}%`;
    const nowMark = el('i', 'tw-proj__now');
    nowMark.style.left = `${clamp(projection.current, 0, 100)}%`;
    const expMark = el('i', 'tw-proj__exp');
    expMark.style.left = `${clamp(projection.expected, 0, 100)}%`;
    bar.append(band, nowMark, expMark);
    const legendRow = el('div', 'tw-proj__legendrow');
    legendRow.append(
      el('span', '', `预计区间 ${projection.low} — ${projection.high}`),
      el('span', '', `置信度 ${Math.round((projection.confidence || 0) * 100)}%（${projection.confidenceLabel || '—'}）`)
    );
    range.append(bar, legendRow);
    const advice = el('p', 'tw-proj__advice', `${LEVEL_TEXT[level] || ''}。${projection.advice || ''}`);

    const chart = el('div', 'tw-proj__chart');
    chart.innerHTML = buildProjectionChart(zone, projection);

    const driversBox = el('div', 'tw-proj__drivers');
    (projection.drivers || []).forEach((driver) => {
      const item = el('div', `tw-driver is-${driver.tone || 'neutral'}`);
      item.append(el('span', '', driver.label), el('strong', '', driver.value));
      driversBox.append(item);
    });

    const inputs = projection.inputs || {};
    const meta = el(
      'p',
      'tw-proj__meta',
      `估算值 · ${projection.modelVersion || 'trend-v2'}（近端加权回归 + 趋势动能 + 斜率阻尼，置信区间按回归残差、样本波动与负面占比估算）；样本 ${(inputs.samples || []).length} 个 · 斜率 ${inputs.slope ?? projection.slope ?? '—'}/桶 · R² ${inputs.r2 ?? '—'} · RMSE ${inputs.rmse ?? '—'} · 动能 ${inputs.momentum ?? '—'} · 互动增速 ${inputs.growthRate ?? '—'}×${projection.id ? ` · 留痕 ${projection.id}（${fmtTime(projection.recordedAt)}）` : ''}`
    );

    const historyBox = el('div', 'tw-proj__history');
    const history = detail.projectionHistory || [];
    const historyTitle = el('h3', '', '推演留痕');
    historyTitle.append(el('span', '', `最近 ${history.length} 条 · 同一楼栋每 60 秒最多记录一次`));
    const historyList = el('ul');
    if (!history.length) {
      historyList.append(el('li', '', '暂无留痕记录'));
    } else {
      history.forEach((record) => {
        const item = el('li');
        item.append(
          el('b', '', `${fmtTime(record.recordedAt)} · ${record.horizonLabel || ''}`),
          el('span', '', `${record.current} → ${record.expected}（${record.low}—${record.high}）`),
          el('em', '', `${record.confidenceLabel || '—'} · ${record.modelVersion || ''}`)
        );
        historyList.append(item);
      });
    }
    historyBox.append(historyTitle, historyList);

    $('#twProjBody').replaceChildren(hero, range, advice, chart, driversBox, meta, historyBox);
  }

  /* ---------- 数据加载 ---------- */

  function ensureZoneSelection() {
    const zones = state.overview.zones;
    if (!state.zoneId || !zones.some((zone) => zone.id === state.zoneId)) {
      state.zoneId = state.overview.summary.hottest?.id || zones[0]?.id || '';
      state.zoneDetail = null;
      state.showPosts = false;
    }
  }

  async function loadOverview({ keepBucket = false } = {}) {
    const requestWindow = state.window;
    const data = await api(`/api/twin/overview?window=${encodeURIComponent(requestWindow)}`);
    if (!data || !Array.isArray(data.zones) || !Array.isArray(data.timeline)) {
      if (state.window === requestWindow) {
        state.lastError = 'load';
        $('#twLoading').hidden = Boolean(state.overview);
        if (!state.overview) {
          const loading = $('#twLoading');
          loading.hidden = false;
          loading.textContent = '孪生数据加载失败，10 秒后自动重试…';
        }
        updateSync();
      }
      return false;
    }
    if (state.window !== requestWindow) return false;
    state.overview = data;
    state.lastError = '';
    state.lastUpdateAt = Date.now();
    const last = data.timeline.length - 1;
    if (!keepBucket || state.bucketIndex == null) state.bucketIndex = last;
    else state.bucketIndex = Math.min(state.bucketIndex, last);
    if (!state.amapConfigResolved) syncAmapConfigFromOverview();
    ensureZoneSelection();
    if (!keepBucket) state.showPosts = false;
    renderAll();
    if (state.pendingFocus) applyPendingFocus();
    return true;
  }

  async function loadZone(zoneId) {
    const requestWindow = state.window;
    const data = await api(`/api/twin/zones/${encodeURIComponent(zoneId)}?window=${encodeURIComponent(requestWindow)}`);
    if (!data || data.zone?.id !== zoneId) return;
    if (state.window !== requestWindow || state.zoneId !== zoneId) return;
    state.zoneDetail = data;
    renderDetail();
  }

  async function refreshAll() {
    if (state.loading) {
      state.queuedReload = true;
      return;
    }
    state.loading = true;
    try {
      const ok = await loadOverview({ keepBucket: Boolean(state.overview) });
      if (ok && state.zoneId && isLive()) await loadZone(state.zoneId);
    } finally {
      state.loading = false;
      if (state.queuedReload) {
        state.queuedReload = false;
        refreshAll();
      }
    }
  }

  /* ---------- 交互 ---------- */
  // SVG 点击委托：点击地图楼栋只选中，不强制移动视角
  // （其余入口走 selectZone 默认定位并放大）

  function stopPlay() {
    if (state.playing) {
      state.playing = false;
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function jumpTo(index) {
    if (!state.overview) return;
    stopPlay();
    state.bucketIndex = clamp(Number(index) || 0, 0, state.overview.timeline.length - 1);
    renderRail();
    renderMapAll();
    renderDetail();
    updateTimelineUI();
  }

  function togglePlay() {
    if (!state.overview) return;
    if (state.playing) {
      stopPlay();
      updateTimelineUI();
      return;
    }
    const last = state.overview.timeline.length - 1;
    if (isLive()) {
      state.bucketIndex = 0;
      renderRail();
      renderMapAll();
      renderDetail();
    }
    state.playing = true;
    updateTimelineUI();
    state.timer = setInterval(() => {
      if (!state.playing) return;
      if (state.bucketIndex >= last) {
        stopPlay();
        updateTimelineUI();
        refreshAll();
        return;
      }
      state.bucketIndex += 1;
      renderRail();
      renderMapAll();
      renderDetail();
      updateTimelineUI();
      if (state.bucketIndex >= last) {
        stopPlay();
        updateTimelineUI();
        refreshAll();
      }
    }, 900);
  }

  /* ---------- 舆情分析热点联动 ---------- */

  const LEGACY_ZONE_IDS = {
    dorm: 'dorm-songyuan',
    teach: 'boxue-1',
    library: 'library',
    canteen: 'canteen-3',
    field: 'sports-field',
    '宿舍区': 'dorm-songyuan',
    '教学楼 A': 'boxue-1',
    '教学楼A': 'boxue-1',
    '图书馆': 'library',
    '第三食堂': 'canteen-3',
    '操场': 'sports-field'
  };

  function resolveOverviewZone(key) {
    const raw = String(key || '').trim();
    if (!raw || !state.overview) return null;
    const zones = state.overview.zones || [];
    const lower = raw.toLowerCase();
    const mapped = LEGACY_ZONE_IDS[raw] || LEGACY_ZONE_IDS[lower] || raw;
    return (
      zones.find((zone) => zone.id === mapped) ||
      zones.find((zone) => zone.id === raw) ||
      zones.find((zone) => zone.id === lower) ||
      zones.find((zone) => zone.name === raw) ||
      zones.find((zone) => zone.short === raw) ||
      zones.find((zone) => (zone.aliases || []).includes(raw)) ||
      null
    );
  }

  function renderFocusBar() {
    const bar = $('#twFocusBar');
    if (!bar) return;
    const zone = findZone(state.zoneId);
    const targetName = zone?.name || state.focusZoneName;
    if (!state.focusTopic && !targetName) {
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    bar.hidden = false;
    bar.replaceChildren();
    bar.append(el('span', 'tw-focusbar__tag', '舆情热点联动'));
    const source = state.focusTopic ? `热点「${state.focusTopic}」` : '热点榜单';
    const text = targetName
      ? `来自舆情分析${source}，已定位到数字孪生楼栋「${targetName}」${state.focusTopic ? '并高亮相关事件' : ''} · ${windowLabelOf(state.window)}窗口`
      : `来自舆情分析${source}，已切换至${windowLabelOf(state.window)}窗口`;
    bar.append(el('span', 'tw-focusbar__text', text));
    const legacyZone = {
      'dorm-songyuan': 'dorm',
      'boxue-1': 'teach',
      library: 'library',
      'canteen-3': 'canteen',
      'sports-field': 'field'
    }[state.zoneId];
    const rankParams = new URLSearchParams();
    if (state.focusTopic) rankParams.set('topic', state.focusTopic);
    rankParams.set('window', state.window);
    const rankLink = el('a', 'tw-focusbar__link', '在热榜查看同源榜单');
    rankLink.href = `#rankings?${rankParams.toString()}`;
    bar.append(rankLink);

    const opParams = new URLSearchParams();
    opParams.set('window', state.window);
    if (legacyZone) opParams.set('zone', legacyZone);
    if (state.focusTopic) opParams.set('topic', state.focusTopic);
    const opLink = el('a', 'tw-focusbar__link', '在舆情分析查看');
    opLink.href = `#analytics?${opParams.toString()}`;
    bar.append(opLink);

    const clear = el('button', 'tw-focusbar__clear', '清除联动');
    clear.type = 'button';
    clear.addEventListener('click', () => clearFocus(true));
    bar.append(clear);
  }

  function clearFocus(updateHash = false) {
    state.focusTopic = '';
    state.focusZoneName = '';
    state.pendingFocus = null;
    const bar = $('#twFocusBar');
    if (bar) {
      bar.hidden = true;
      bar.replaceChildren();
    }
    if (state.overview) renderEvents();
    if (updateHash && window.CampusRouter?.current === 'twin') {
      history.replaceState(null, '', '#twin');
    }
  }

  function applyPendingFocus() {
    if (!state.overview || !state.pendingFocus) return;
    const { zoneKey, topic } = state.pendingFocus;
    state.pendingFocus = null;
    state.focusTopic = topic || '';
    const zone = resolveOverviewZone(zoneKey);
    if (zone) {
      state.focusZoneName = zone.name;
      state.zoneId = zone.id;
      state.zoneDetail = null;
      state.showPosts = false;
      renderFocusBar();
      selectZone(zone.id, { focusMap: true, revealMap: true });
    } else {
      if (zoneKey) toast(`未在孪生沙盘找到对应楼栋「${zoneKey}」，已展示当前最热楼栋`);
      state.focusZoneName = findZone(state.zoneId)?.name || '';
      renderFocusBar();
      renderEvents();
    }
  }

  function applyQuery(query) {
    if (!query) return;
    const zoneKey = query.get('zone') || '';
    const topic = (query.get('topic') || '').trim();
    const requestWindow = query.get('window') || '';
    if (!zoneKey && !topic && !requestWindow) {
      clearFocus(false);
      return;
    }
    const validWindow = WINDOW_KEYS.includes(requestWindow) ? requestWindow : '';
    if (validWindow && validWindow !== state.window) {
      stopPlay();
      state.window = validWindow;
      state.bucketIndex = null;
      state.zoneDetail = null;
      state.showPosts = false;
      updateWindowTabs();
      state.pendingFocus = { zoneKey, topic };
      refreshAll();
      return;
    }
    state.pendingFocus = { zoneKey, topic };
    if (state.overview) applyPendingFocus();
    else refreshAll();
  }

  function selectZone(zoneId, options = {}) {
    if (!state.overview || !findZone(zoneId)) return;
    const { focusMap = true, revealMap = false } = options;
    if (state.zoneId === zoneId && state.zoneDetail) {
      if (focusMap) focusCameraOnZone(findZone(zoneId), { reveal: revealMap });
      renderRail();
      renderMapAll();
      renderDetail();
      return;
    }
    state.zoneId = zoneId;
    state.zoneDetail = null;
    state.showPosts = false;
    if (state.projection.open) {
      state.projection.open = false;
      $('#twProjModal').hidden = true;
    }
    if (focusMap) focusCameraOnZone(findZone(zoneId), { reveal: revealMap });
    renderRail();
    renderMapAll();
    renderDetail();
    loadZone(zoneId);
  }

  function switchWindow(key) {
    if (!WINDOW_KEYS.includes(key) || key === state.window) return;
    stopPlay();
    state.window = key;
    state.bucketIndex = null;
    state.zoneDetail = null;
    state.showPosts = false;
    if (state.projection.open) {
      state.projection.open = false;
      $('#twProjModal').hidden = true;
    }
    updateWindowTabs();
    refreshAll();
  }

  function bindEvents() {
    const section = document.querySelector('section.view[data-view="twin"]');

    section.addEventListener('click', (event) => {
      const zoneTarget = event.target.closest('[data-zone]');
      if (zoneTarget && !event.target.closest('#twZones')) {
        selectZone(zoneTarget.dataset.zone);
      }
    });

    $('#twWindowTabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-window]');
      if (button) switchWindow(button.dataset.window);
    });

    $('#twLayerTabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-layer]');
      if (!button) return;
      const layer = button.dataset.layer === 'sent' ? 'sent' : 'heat';
      if (layer === state.layer) return;
      state.layer = layer;
      document.querySelectorAll('#twLayerTabs [data-layer]').forEach((item) => {
        const active = item.dataset.layer === layer;
        item.classList.toggle('is-on', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderMapAll();
    });

    $('#twMapMode').addEventListener('click', (event) => {
      const button = event.target.closest('[data-mode]');
      if (!button) return;
      const mode = button.dataset.mode === 'amap' ? 'amap' : 'svg';
      if (mode === state.mapMode && (mode === 'svg' || state.amap.ready || state.amap.loading)) return;
      if (mode === 'amap' && !state.amap.key) {
        openKeyModal(true);
        return;
      }
      activateMapMode(mode);
    });

    const rail = $('#twRail');
    rail.addEventListener('mouseover', (event) => {
      const row = event.target.closest('[data-zone]');
      if (row) setHovered(row.dataset.zone);
    });
    rail.addEventListener('mouseleave', () => setHovered(null));

    $('#twSearch').addEventListener('input', (event) => {
      state.search = event.target.value || '';
      renderRail();
    });

    const slider = $('#twSlider');
    slider.addEventListener('input', (event) => jumpTo(Number(event.target.value)));
    $('#twMarks').addEventListener('click', (event) => {
      const mark = event.target.closest('[data-index]');
      if (mark) jumpTo(Number(mark.dataset.index));
    });
    $('#twPlayBtn').addEventListener('click', togglePlay);
    $('#twLiveBtn').addEventListener('click', () => jumpTo(state.overview?.timeline?.length - 1 ?? 0));
    $('#twEmptySwitch').addEventListener('click', () => {
      const index = WINDOW_KEYS.indexOf(state.window);
      switchWindow(WINDOW_KEYS[(index + 1) % WINDOW_KEYS.length]);
    });

    $('#twProjBtn').addEventListener('click', openProjection);
    $('#twPostsBtn').addEventListener('click', () => {
      state.showPosts = !state.showPosts;
      renderDetail();
    });
    $('#twProjModal').addEventListener('click', (event) => {
      if (event.target.closest('[data-close="proj"]')) closeModals();
    });
    $('#twKeyModal').addEventListener('click', (event) => {
      if (event.target.closest('[data-close="key"]')) {
        state.pendingAmap = false;
        $('#twKeyModal').hidden = true;
      }
    });
    $('#twKeyBtn').addEventListener('click', () => openKeyModal(false));
    $('#twKeySave').addEventListener('click', saveKey);
    $('#twKeyClear').addEventListener('click', clearKey);
    $('#twAmapKeyInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') saveKey();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeModals();
    });
    window.addEventListener('resize', () => {
      if (state.mapMode === 'amap') resizeAmap();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (window.CampusRouter?.current !== 'twin') return;
      if (state.overview && isLive() && !state.playing) refreshAll();
    });
  }

  /* ---------- 启动 ---------- */

  function ensureCss() {
    if (document.querySelector('link[data-twin-styles]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/twin.css';
    link.dataset.twinStyles = '1';
    document.head.appendChild(link);
  }

  function boot() {
    ensureCss();
    const section = document.querySelector('section.view[data-view="twin"]');
    if (!section) return;
    section.innerHTML = TEMPLATE;
    buildSvgBase();
    bindSvgCamera();
    bindEvents();
    applyCamera();
    updateWindowTabs();
    refreshAll();

    setInterval(() => {
      if (document.hidden) return;
      if (window.CampusRouter?.current !== 'twin') return;
      if (!state.overview || !isLive() || state.playing || state.loading) return;
      refreshAll();
    }, 10000);

    setInterval(() => {
      if (state.overview && isLive() && !state.lastError) updateSync();
    }, 5000);
  }

  window.CampusViews = window.CampusViews || {};
  window.CampusViews.twin = {
    refresh() {
      refreshAll();
    },
    /** 路由每次切到孪生视图都会调用：重新量尺寸并回到联动目标楼栋 */
    onShow() {
      onViewShow();
    },
    /** 离开孪生视图：销毁高德实例，避免下次进入拿到冻结的旧底图 */
    onHide() {
      if (state.mapMode === 'amap') destroyAmap();
    },
    applyQuery(query) {
      applyQuery(query);
    },
    focusZone(zoneKey, topic = '') {
      state.pendingFocus = { zoneKey, topic };
      if (state.overview) applyPendingFocus();
      else refreshAll();
    },
    locate() {
      locateSelectedZone();
    }
  };

  boot();
})();
