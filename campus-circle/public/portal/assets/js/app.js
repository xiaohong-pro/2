import { configureApi, portalApi, setCsrfToken } from './services/api.js';
import { clearSession, getSession, setSession } from './services/session.js';
import { navigate, parseRoute, startRouter } from './services/router.js';
import { createLayout } from './components/layout.js';
import { errorState, toast } from './components/ui.js';
import { h } from './components/dom.js';
import { renderLogin } from './views/login.js';
import { renderHome } from './views/home.js';
import { renderFeed } from './views/feed.js';
import { renderRankings } from './views/rankings.js';
import { renderAccount } from './views/account.js';

const root = document.getElementById('app');
let cleanup = () => {};
let handlingUnauthorized = false;
let handlingRestricted = false;

const viewRenderers = { home: renderHome, feed: renderFeed, rankings: renderRankings, account: renderAccount };

function rememberRoute(route) {
  if (route.name !== 'login') sessionStorage.setItem('portal.next', route.hash);
}

function handleUnauthorized(error) {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  const route = parseRoute();
  rememberRoute(route);
  clearSession();
  setCsrfToken('');
  toast(error?.code === 'AUTH_REQUIRED' ? '登录状态已失效，请重新登录' : error?.message || '请重新登录', {
    type: 'warning', requestId: error?.requestId || ''
  });
  navigate('login', { reason: 'session' }, { replace: true });
  window.setTimeout(() => { handlingUnauthorized = false; }, 0);
}

function handleRestricted(error) {
  const session = getSession();
  if (!session || handlingRestricted) return;
  handlingRestricted = true;
  const passwordRequired = error.code === 'PASSWORD_CHANGE_REQUIRED';
  const fallback = () => {
    const current = getSession();
    if (!current) return;
    setSession({
      ...current,
      user: passwordRequired
        ? { ...current.user, mustChangePassword: true }
        : { ...current.user, status: 'deletion_pending' }
    });
    navigate('login', { mode: passwordRequired ? 'password' : 'deletion' }, { replace: true });
  };
  portalApi.session().then((result) => {
    setSession(result.data);
    setCsrfToken(result.data.csrfToken);
    navigate('login', { mode: passwordRequired ? 'password' : 'deletion' }, { replace: true });
  }).catch(fallback).finally(() => {
    window.setTimeout(() => { handlingRestricted = false; }, 0);
  });
}

configureApi({ unauthorized: handleUnauthorized, restricted: handleRestricted });

function renderRoute(route) {
  cleanup();
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close('route-change'));
  cleanup = () => {};
  let session = getSession();

  if (!session) {
    if (route.name !== 'login') {
      rememberRoute(route);
      navigate('login', {}, { replace: true });
      return;
    }
    if (route.params.has('mode')) {
      navigate('login', {}, { replace: true });
      return;
    }
    cleanup = renderLogin(root, route, { onRoute: () => renderRoute(parseRoute()) }) || (() => {});
    return;
  }

  if (session.user.mustChangePassword) {
    if (route.name !== 'login' || route.params.get('mode') !== 'password') {
      navigate('login', { mode: 'password' }, { replace: true });
      return;
    }
    cleanup = renderLogin(root, route, { onRoute: () => renderRoute(parseRoute()) }) || (() => {});
    return;
  }

  if (session.user.status === 'deletion_pending') {
    if (route.name !== 'login' || route.params.get('mode') !== 'deletion') {
      navigate('login', { mode: 'deletion' }, { replace: true });
      return;
    }
    cleanup = renderLogin(root, route, { onRoute: () => renderRoute(parseRoute()) }) || (() => {});
    return;
  }

  if (route.name === 'login') {
    navigate('home', {}, { replace: true });
    return;
  }

  if (session.permissions && !session.permissions.includes(route.name)) {
    toast('当前角色没有这个工作区的访问权限', { type: 'warning' });
    navigate('home', {}, { replace: true });
    return;
  }

  const layout = createLayout(root, route);
  const context = {
    ...layout, route, session,
    onSession(value) {
      session = value;
      if (value) setCsrfToken(value.csrfToken || getSession()?.csrfToken || '');
    }
  };
  try {
    cleanup = viewRenderers[route.name](context) || (() => {});
    window.setTimeout(() => layout.main.focus({ preventScroll: true }), 0);
  } catch (error) {
    console.error('[portal-view]', error);
    layout.main.replaceChildren(errorState({ message: '页面渲染未完成，请重新进入此工作区。' }, {
      title: '页面暂时无法显示', onRetry: () => renderRoute(parseRoute())
    }));
  }
}

async function bootstrap() {
  document.querySelector('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    const main = document.getElementById('main-content');
    if (main) {
      main.focus({ preventScroll: true });
      main.scrollIntoView({ block: 'start' });
    }
  });
  try {
    const result = await portalApi.session();
    setSession(result.data);
    setCsrfToken(result.data.csrfToken);
  } catch (error) {
    clearSession();
    setCsrfToken('');
    if (error.status !== 401) toast('未能恢复上次会话，你仍可以尝试登录', { type: 'warning', requestId: error.requestId });
  }
  if (!window.location.hash) history.replaceState(null, '', getSession() ? '#home' : '#login');
  startRouter(renderRoute);
}

bootstrap().catch((error) => {
  console.error('[portal-bootstrap]', error);
  root.replaceChildren(h('main', { class: 'boot-screen', id: 'main-content' }, errorState({ message: '应用初始化失败，请刷新页面重试。' })));
});
