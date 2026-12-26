const VIEWS = {
  feed: { title: '校园圈 · 校园实时动态', script: '/app.js' },
  analytics: { title: '校园圈 · 舆情分析', script: '/analytics.js' },
  rankings: { title: '校园圈 · 热榜', script: '/rankings.js' },
  admin: { title: '校园圈 · 审核台', script: '/admin.js' },
  twin: { title: '校园圈 · 数字孪生沙盘', script: '/twin.js' },
  kb: { title: '校园圈 · 知识库问答', script: '/kb.js' }
};

const pending = new Map();
const visited = new Set();

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, queryString] = raw.split('?');
  return {
    key: VIEWS[name] ? name : 'feed',
    query: new URLSearchParams(queryString || '')
  };
}

function loadScript(src) {
  if (pending.has(src)) return pending.get(src);
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`脚本加载失败：${src}`));
    document.body.appendChild(script);
  });
  pending.set(src, promise);
  return promise;
}

function paintNav(key) {
  document.querySelectorAll('.topnav__item').forEach((button) => {
    const active = button.dataset.view === key;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function showView(key) {
  document.querySelectorAll('.view').forEach((section) => {
    section.hidden = section.dataset.view !== key;
  });
  paintNav(key);
  document.title = VIEWS[key].title;
}

async function activate(key, query) {
  const previous = window.CampusRouter.current;
  if (previous && previous !== key) {
    // 离开上一个视图：孪生视图借此销毁高德实例，避免下次进入拿到冻结的旧底图
    window.CampusViews?.[previous]?.onHide?.();
  }
  showView(key);
  window.CampusRouter.current = key;

  try {
    await loadScript(VIEWS[key].script);
  } catch (error) {
    console.error(error);
    return;
  }

  const view = window.CampusViews?.[key];
  if (key === 'rankings') {
    // 热榜：applyQuery 内部按 window 重新加载并下钻话题
    view?.applyQuery?.(query);
    visited.add(key);
    return;
  }

  if (visited.has(key)) view?.refresh?.();
  visited.add(key);

  if (key === 'analytics') {
    view?.applyQuery?.(query);
  }

  if (key === 'twin') {
    view?.applyQuery?.(query);
    // 视图从隐藏切回时高德底图尺寸会变，交由视图重新量尺寸并回到联动目标
    view?.onShow?.();
  }

  if (key === 'feed') {
    const post = query.get('post');
    if (post) view?.focusPost?.(Number(post));
  }
}

document.getElementById('topnav').addEventListener('click', (event) => {
  const button = event.target.closest('[data-view]');
  if (!button || button.dataset.view === window.CampusRouter.current) return;
  location.hash = button.dataset.view;
});

window.addEventListener('hashchange', () => {
  const { key, query } = parseHash();
  activate(key, query);
  window.scrollTo({ top: 0, behavior: 'auto' });
});

// 点击与当前地址完全相同的锚点不会触发 hashchange
// （例如反复从舆情分析点同一个热点进沙盘），这里强制重新激活一次，
// 保证每次进入都会重新定位到目标楼栋。
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href]');
  if (!link) return;
  const href = link.getAttribute('href') || '';
  if (!href.startsWith('#') && !href.includes('#')) return;
  const hash = link.hash;
  if (!hash || hash === '#' || hash !== location.hash) return;
  event.preventDefault();
  const { key, query } = parseHash();
  activate(key, query);
});

async function boot() {
  window.CampusRouter = { current: 'feed' };
  loadScript('/app.js').catch((error) => console.error(error));

  fetch('/api/health')
    .then((response) => response.json())
    .then((data) => {
      const tag = document.getElementById('engineTag');
      if (!tag || !data?.engine) return;
      tag.textContent = data.engine.ready ? `C++ 引擎在线 · :${data.engine.port}` : 'C++ 引擎离线';
      tag.dataset.state = data.engine.ready ? 'ok' : 'down';
    })
    .catch(() => {});

  if (!location.hash) history.replaceState(null, '', '#feed');
  const { key, query } = parseHash();
  await activate(key, query);
}

boot();
