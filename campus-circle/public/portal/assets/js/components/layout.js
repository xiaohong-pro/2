import { getSession } from '../services/session.js';
import { navigate } from '../services/router.js';
import { portalApi } from '../services/api.js';
import { clearSession, setSession } from '../services/session.js';
import { setCsrfToken } from '../services/api.js';
import { h, avatar, ROLE_LABELS } from './dom.js';
import { icon, navigationIcon } from './icons.js';
import { toast } from './ui.js';

const routeTitles = { home: '角色主页', feed: '校园信息流', rankings: '校园热榜', account: '账号中心' };

function brand() {
  return h('a', { class: 'brand', href: '/portal/index.html#home', 'aria-label': '青禾校园圈首页' },
    h('span', { class: 'brand-seal' }, icon('leaf')),
    h('span', {}, h('span', { class: 'brand-name', text: '青禾校园圈' }), h('span', { class: 'brand-sub', text: 'Campus field notes' }))
  );
}

function navigation(route) {
  const session = getSession();
  const items = session?.navigation || [];
  const internal = items.filter((item) => String(item.href).includes('/portal/'));
  const partners = items.filter((item) => !String(item.href).includes('/portal/'));
  const makeLink = (item) => {
    const active = route.name === item.id;
    const href = String(item.href).replace(/^\/portal\//, '/portal/index.html');
    return h('a', {
      class: `nav-link${String(item.href).includes('/portal/') ? '' : ' partner'}`,
      href,
      'aria-current': active ? 'page' : null
    }, navigationIcon(item.id), h('span', { text: item.label }));
  };
  const nav = h('nav', { class: 'role-nav', id: 'role-navigation', 'aria-label': '角色导航' },
    internal.map(makeLink),
    partners.length ? [h('div', { class: 'nav-divider' }), h('p', { class: 'nav-caption', text: '伙伴应用' }), partners.map(makeLink)] : null
  );
  nav.addEventListener('click', () => {
    nav.classList.remove('is-open');
    document.querySelector('.nav-toggle')?.setAttribute('aria-expanded', 'false');
  });
  return nav;
}

export function createLayout(root, route) {
  const session = getSession();
  const user = session.user;
  const main = h('main', { class: 'main-content', id: 'main-content', tabindex: '-1' });
  const aside = h('aside', { class: 'context-rail', 'aria-label': '校园上下文与待办' });
  const toggle = h('button', {
    class: 'icon-button nav-toggle', type: 'button', 'aria-label': '展开角色导航', 'aria-expanded': 'false', 'aria-controls': 'role-navigation'
  }, icon('menu'));
  const nav = navigation(route);
  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起角色导航' : '展开角色导航');
  });
  const logout = h('button', { class: 'icon-button', type: 'button', 'aria-label': '退出当前账号', title: '退出当前账号' }, icon('logout'));
  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      await portalApi.logout();
    } catch (error) {
      if (error.status !== 401) toast('退出请求未确认，本地会话已清除', { type: 'warning', requestId: error.requestId });
    } finally {
      clearSession();
      setCsrfToken('');
      sessionStorage.removeItem('portal.next');
      navigate('login', {}, { replace: true });
    }
  });
  const today = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
  const header = h('header', { class: 'topbar' }, h('div', { class: 'topbar-inner' }, brand(),
    h('span', { class: 'topbar-date', text: today }), toggle,
    h('div', { class: 'user-chip' }, avatar(user.name, '#245c47'),
      h('div', {}, h('div', { class: 'user-chip-name', text: user.name }), h('div', { class: 'user-chip-role', text: ROLE_LABELS[user.role] || user.role })),
      logout)
  ));
  const sidebar = h('div', { class: 'sidebar' }, h('p', { class: 'nav-caption', text: `${ROLE_LABELS[user.role] || ''}工作区` }), nav,
    h('div', { class: 'sidebar-note' }, h('strong', { text: '今日工作笺' }), h('span', { text: '把重要的事放在眼前，把校园的声音留在这里。' }))
  );
  const workspace = h('div', { class: 'workspace' }, sidebar, main, aside);
  root.replaceChildren(header, workspace);
  document.title = `${routeTitles[route.name] || '校园工作台'} · 青禾校园圈`;
  return { main, aside, header };
}

export function pageHeading(eyebrow, title, description, action) {
  return h('header', { class: 'page-heading' },
    h('div', {}, h('div', { class: 'eyebrow', text: eyebrow }), h('h1', { class: 'page-title', text: title }), h('p', { class: 'page-description', text: description })),
    action || null
  );
}

export function section(title, content, { kicker, className = '' } = {}) {
  return h('section', { class: `section ${className}`.trim() },
    h('div', { class: 'section-heading' }, h('h2', { class: 'section-title', text: title }), kicker ? h('span', { class: 'section-kicker', text: kicker }) : null), content);
}

export function railSection(title, content, { iconName, action, caption } = {}) {
  return h('section', { class: 'rail-section' },
    h('div', { class: 'rail-heading' }, h('h2', { class: 'rail-title' }, iconName ? icon(iconName) : null, title), action || null),
    caption ? h('p', { class: 'rail-caption', text: caption }) : null,
    content
  );
}

export function updateSessionUser(user) {
  const session = getSession();
  if (!session) return;
  setSession({ ...session, user: { ...session.user, ...user } });
}
