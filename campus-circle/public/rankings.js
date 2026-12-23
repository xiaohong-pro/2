(() => {
const EMOTION_LABEL = { positive: '正面', neutral: '中性', negative: '负面' };
const WINDOW_LABEL = { '30m': '近 30 分钟', '24h': '近 24 小时', '7d': '近 7 天' };
const VALID_WINDOWS = ['30m', '24h', '7d'];

const $ = (sel) => document.querySelector(sel);

const statRow = $('#rankStats');
const windowTabs = $('#rankWindowTabs');
const rankMeta = $('#rankMeta');
const topicList = $('#topicList');
const topicMeta = $('#topicMeta');
const zoneTable = $('#rankZoneTable');
const postList = $('#rankPostList');
const topicPanel = $('#topicPanel');
const topicTitle = $('#topicTitle');
const topicLinks = $('#topicLinks');
const topicPosts = $('#topicPosts');
const topicClose = $('#topicClose');
const engineTag = $('#engineTag');
const rankFoot = $('#rankFoot');
const rankToAnalytics = $('#rankToAnalytics');
const rankToTwin = $('#rankToTwin');
const toastEl = $('#toast');

const state = {
  window: '24h',
  data: null,
  topic: ''
};

let toastTimer;

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

async function api(path) {
  const response = await fetch(path);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

const clip = (text, size) => (text.length > size ? `${text.slice(0, size)}…` : text);

function syncTabs() {
  Array.from(windowTabs.children).forEach((tab) => {
    const active = tab.dataset.window === state.window;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
}

function syncTopLinks() {
  if (rankToAnalytics) rankToAnalytics.href = `#analytics?window=${state.window}`;
  if (rankToTwin) rankToTwin.href = `#twin?window=${state.window}`;
}

function renderStats(data) {
  const interactions = data.totals.interactions ?? data.totals.likes + data.totals.comments;
  const cards = [
    ['话题数', data.totals.topics, `${WINDOW_LABEL[data.window]}聚合`],
    ['覆盖动态', data.totals.posts, '窗口内已发布 · 与舆情/孪生同源'],
    ['互动总量', interactions, `赞 ${data.totals.likes} · 评 ${data.totals.comments} · 转 ${data.totals.shares || 0}`],
    ['引擎状态', data.engine.ready ? '在线' : '离线', data.engine.ready ? `:${data.engine.port}` : '规则与话题降级']
  ];

  statRow.innerHTML = '';
  cards.forEach(([label, value, hint]) => {
    const card = el('div', 'statcard');
    card.appendChild(el('span', 'statcard__label', label));
    card.appendChild(el('strong', 'statcard__value', String(value)));
    card.appendChild(el('span', 'statcard__hint', hint));
    statRow.appendChild(card);
  });
}

function renderTopics(topics) {
  topicList.innerHTML = '';
  topicMeta.textContent = `${topics.length} 个话题`;

  if (topics.length === 0) {
    topicList.appendChild(el('li', 'cempty', '当前窗口内还没有形成话题，多发几条动态试试。'));
    return;
  }

  const maxHeat = Math.max(1, ...topics.map((topic) => topic.heat));

  topics.forEach((topic, index) => {
    const item = el('li', 'topicitem');
    const button = el('button', 'topicitem__main');
    button.type = 'button';
    button.dataset.word = topic.word;

    button.appendChild(el('span', 'topicitem__rank', String(index + 1)));

    const body = el('span', 'topicitem__body');
    body.appendChild(el('strong', 'topicitem__word', `#${topic.word}`));
    body.appendChild(
      el(
        'span',
        'topicitem__meta',
        `${topic.posts} 条动态 · 赞 ${topic.likes} · 评 ${topic.comments}${topic.negative ? ` · 负面 ${topic.negative}` : ''}`
      )
    );
    button.appendChild(body);

    const heat = el('span', 'topicitem__heat');
    const track = el('span', 'topicitem__track');
    const fill = el('i');
    fill.style.width = `${Math.max(4, Math.round((topic.heat / maxHeat) * 100))}%`;
    track.appendChild(fill);
    heat.append(track, el('strong', null, Number(topic.heat).toFixed(1)));
    button.appendChild(heat);

    button.addEventListener('click', () => openTopic(topic.word));
    item.appendChild(button);
    topicList.appendChild(item);
  });

  paintActiveTopic();
}

function paintActiveTopic() {
  Array.from(topicList.querySelectorAll('.topicitem')).forEach((item) => {
    const word = item.querySelector('.topicitem__main').dataset.word;
    item.classList.toggle('is-active', word === state.topic);
  });
}

function renderZones(zones) {
  const maxHeat = Math.max(1, ...zones.map((zone) => zone.heat));
  zoneTable.innerHTML = '';

  const head = el('div', 'zonerow zonerow--head');
  ['区块', '动态', '赞', '评论', '负面', '热度'].forEach((label) =>
    head.appendChild(el('span', null, label))
  );
  zoneTable.appendChild(head);

  zones.forEach((zone) => {
    const row = el('div', 'zonerow');

    const nameCell = el('span', 'zonerow__name');
    const analyticsLink = el('a', null, zone.name);
    analyticsLink.href = zone.analyticsHref || `#analytics?zone=${encodeURIComponent(zone.id || '')}&window=${state.window}`;
    analyticsLink.title = '在舆情分析查看该区块';
    nameCell.appendChild(analyticsLink);

    const twinLink = el('a', 'zonerow__twin', '沙盘');
    twinLink.href = zone.twinHref || `#twin?zone=${encodeURIComponent(zone.twinZoneId || zone.id || '')}&window=${state.window}`;
    twinLink.title = `在孪生沙盘查看 ${zone.twinZoneName || zone.name || ''}`;
    nameCell.appendChild(twinLink);
    row.appendChild(nameCell);

    row.appendChild(el('span', null, String(zone.posts)));
    row.appendChild(el('span', null, String(zone.likes)));
    row.appendChild(el('span', null, String(zone.comments)));

    const negative = el('span', zone.negative > 0 ? 'zonerow__ratio is-high' : 'zonerow__ratio');
    negative.textContent = String(zone.negative);
    row.appendChild(negative);

    const heat = el('span', 'zonerow__heat');
    const track = el('div', 'zonerow__track');
    const fill = el('i');
    fill.style.width = `${Math.round((zone.heat / maxHeat) * 100)}%`;
    track.appendChild(fill);
    heat.appendChild(track);
    row.appendChild(heat);

    zoneTable.appendChild(row);
  });
}

function renderPosts(posts) {
  postList.innerHTML = '';
  if (posts.length === 0) {
    postList.appendChild(el('li', 'cempty', '当前窗口内暂无已发布动态。'));
    return;
  }

  posts.forEach((post, index) => {
    const row = el('li', 'rankrow');
    row.appendChild(el('span', `rankrow__rank${index < 3 ? ' is-top' : ''}`, String(index + 1)));

    const body = el('div', 'rankrow__body');
    body.appendChild(el('p', 'rankrow__text', clip(post.content, 90)));

    const meta = el('div', 'rankrow__meta');
    meta.appendChild(el('span', 'tag tag--zone', post.zone));
    meta.appendChild(
      el('span', `emotion emotion--${post.emotion}`, EMOTION_LABEL[post.emotion] || '中性')
    );
    meta.appendChild(el('span', null, `赞 ${post.likeCount} · 评 ${post.commentCount}`));
    body.appendChild(meta);

    row.appendChild(body);
    row.appendChild(el('span', 'rankrow__score', Number(post.score).toFixed(1)));
    postList.appendChild(row);
  });
}

function renderTopicPosts(items) {
  topicPosts.innerHTML = '';
  if (items.length === 0) {
    topicPosts.appendChild(el('p', 'cempty', '该话题下暂无可用动态。'));
    return;
  }

  items.forEach((post) => {
    const card = el('article', 'topicpost');
    const head = el('div', 'topicpost__head');
    head.appendChild(el('span', 'tag tag--zone', post.zone));
    head.appendChild(
      el('span', `emotion emotion--${post.emotion}`, EMOTION_LABEL[post.emotion] || '中性')
    );
    head.appendChild(el('span', 'topicpost__score', `热度 ${Number(post.score).toFixed(1)}`));
    card.appendChild(head);
    card.appendChild(el('p', 'topicpost__body', post.content));
    card.appendChild(
      el('p', 'topicpost__meta', `${post.author.name} · 赞 ${post.likeCount} · 评 ${post.commentCount}`)
    );
    topicPosts.appendChild(card);
  });
}

function renderTopicLinks(topic) {
  if (!topicLinks) return;
  topicLinks.innerHTML = '';
  if (!topic) {
    topicLinks.hidden = true;
    return;
  }
  topicLinks.hidden = false;

  const analytics = el('a', 'btn btn--ghost btn--sm', '在舆情分析查看该热点');
  analytics.href = topic.analyticsHref || `#analytics?zone=${encodeURIComponent(topic.zone || '')}&topic=${encodeURIComponent(topic.word)}&window=${state.window}`;
  topicLinks.appendChild(analytics);

  const twin = el('a', 'btn btn--primary btn--sm', '在孪生沙盘查看');
  twin.href = topic.twinHref || `#twin?zone=${encodeURIComponent(topic.twinZoneId || '')}&topic=${encodeURIComponent(topic.word)}&window=${state.window}`;
  topicLinks.appendChild(twin);

  const note = el('span', 'synclinks__hint', `${topic.twinZoneName || '代表楼栋'} · 同窗口同口径`);
  topicLinks.appendChild(note);
}

async function openTopic(word) {
  state.topic = word;
  paintActiveTopic();
  topicPanel.hidden = false;
  topicTitle.textContent = `话题 · #${word}`;
  const topic = (state.data?.topics || []).find((item) => item.word === word);
  renderTopicLinks(topic);
  topicPosts.innerHTML = '';
  topicPosts.appendChild(el('p', 'cempty', '话题动态加载中…'));

  try {
    const data = await api(
      `/api/topics/${encodeURIComponent(word)}/posts?window=${state.window}`
    );
    renderTopicPosts(data.items);
    topicTitle.textContent = `话题 · #${word} · ${data.total} 条`;
  } catch (error) {
    topicPosts.innerHTML = '';
    topicPosts.appendChild(el('p', 'cempty', error.message));
  }

  const params = new URLSearchParams();
  params.set('topic', word);
  params.set('window', state.window);
  window.history.replaceState(null, '', `#rankings?${params.toString()}`);
  topicPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closeTopic() {
  state.topic = '';
  topicPanel.hidden = true;
  renderTopicLinks(null);
  paintActiveTopic();
  window.history.replaceState(null, '', `#rankings?window=${state.window}`);
}

function setWindow(windowKey, options = {}) {
  const next = VALID_WINDOWS.includes(windowKey) ? windowKey : '24h';
  if (!VALID_WINDOWS.includes(windowKey)) return;
  state.window = next;
  syncTabs();
  syncTopLinks();
  if (state.topic) {
    state.topic = '';
    topicPanel.hidden = true;
    renderTopicLinks(null);
    paintActiveTopic();
  }
  if (!options.silent) {
    window.history.replaceState(null, '', `#rankings?window=${next}`);
  }
  load();
}

async function load() {
  try {
    const data = await api(`/api/rankings?window=${state.window}`);
    state.data = data;

    engineTag.textContent = data.engine.ready
      ? `C++ 引擎在线 · :${data.engine.port}`
      : 'C++ 引擎离线';
    engineTag.dataset.state = data.engine.ready ? 'ok' : 'down';

    renderStats(data);
    renderTopics(data.topics);
    renderZones(data.zones);
    renderPosts(data.hotPosts);

    const time = new Date(data.generatedAt).toLocaleTimeString('zh-CN');
    rankMeta.textContent = `${WINDOW_LABEL[data.window]} · 生成于 ${time}${data.cached ? '（缓存）' : ''}`;
    rankFoot.textContent = `与舆情分析、数字孪生共用同一窗口内已发布动态统计：加权互动 = 3 + 赞 + 3×评 + 5×转；区块热度按最高区块归一化到 0–100 · 每 60 秒自动刷新`;

    const activeTopic = (data.topics || []).find((item) => item.word === state.topic);
    if (state.topic) renderTopicLinks(activeTopic || null);
  } catch (error) {
    toast(error.message);
  }
}

windowTabs.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (tab && tab.dataset.window !== state.window) setWindow(tab.dataset.window);
});

topicClose.addEventListener('click', closeTopic);

async function applyQuery(query) {
  const queryWindow = query?.get('window');
  if (queryWindow && VALID_WINDOWS.includes(queryWindow)) {
    state.window = queryWindow;
  }
  syncTabs();
  syncTopLinks();
  await load();
  const topic = query?.get('topic');
  if (topic) await openTopic(topic);
  else {
    state.topic = '';
    topicPanel.hidden = true;
    renderTopicLinks(null);
    paintActiveTopic();
  }
}

async function init() {
  syncTabs();
  syncTopLinks();
  await load();
  setInterval(() => {
    if (window.CampusRouter?.current !== 'rankings') return;
    load();
  }, 60_000);
}

window.CampusViews = window.CampusViews || {};
window.CampusViews.rankings = { refresh: load, openTopic, closeTopic, applyQuery, setWindow };

init();
})();