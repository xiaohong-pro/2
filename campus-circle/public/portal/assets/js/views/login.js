import { portalApi, setCsrfToken } from '../services/api.js';
import { clearSession, getSession, setSession } from '../services/session.js';
import { navigate } from '../services/router.js';
import { h, field, formatFullDate } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { errorMessage, setFormMessage, toast } from '../components/ui.js';
import { createPasswordForm, passwordInput } from '../components/password-form.js';

function authBrand() {
  return h('a', { class: 'brand', href: '/portal/index.html#login', 'aria-label': '青禾校园圈登录' },
    h('span', { class: 'brand-seal' }, icon('leaf')),
    h('span', {}, h('span', { class: 'brand-name', text: '青禾校园圈' }), h('span', { class: 'brand-sub', text: 'Campus field notes' }))
  );
}

function authFrame(card, { title = '把校园日常，写进同一本手账。', copy = '一片叶子、一页纸、一个清晰的工作台。在这里看见校园正在发生的事，也照顾好自己的账号与表达。' } = {}) {
  const intro = h('section', { class: 'auth-intro', 'aria-label': '校园圈简介' },
    h('div', { class: 'leaf-line' }), h('h1', { class: 'auth-title', text: title }), h('p', { class: 'auth-copy', text: copy }),
    h('div', { class: 'auth-note' }, icon('shield'), h('span', { text: '同源会话保护 · 内容安全审核 · 七天注销冷静期' }))
  );
  const page = h('div', { class: 'auth-page' },
    h('header', { class: 'auth-brand' }, authBrand()),
    h('main', { class: 'auth-layout', id: 'main-content', tabindex: '-1' }, intro, card),
    h('footer', { class: 'auth-footer' }, h('span', { text: '青禾校园圈 · 清透校园工作台' }), h('span', { text: '仅使用学校分配的学号登录' }))
  );
  return page;
}

function authCard(title, copy, content) {
  return h('section', { class: 'auth-card', 'aria-labelledby': 'auth-card-title' },
    h('h2', { class: 'auth-card-title', id: 'auth-card-title', text: title }),
    h('p', { class: 'auth-card-copy', text: copy }), content);
}

function acceptSession(data, context) {
  setSession(data);
  setCsrfToken(data.csrfToken);
  context.onSession?.(data);
}

function goAfterLogin(context) {
  const session = getSession();
  if (!session) return;
  if (session.user.mustChangePassword) {
    navigate('login', { mode: 'password' }, { replace: true });
    return;
  }
  if (session.user.status === 'deletion_pending') {
    navigate('login', { mode: 'deletion' }, { replace: true });
    return;
  }
  const next = sessionStorage.getItem('portal.next');
  sessionStorage.removeItem('portal.next');
  if (next && /^#(home|feed|rankings|account)(\?|$)/.test(next)) {
    if (window.location.hash === next) context.onRoute?.();
    else window.location.hash = next;
  } else navigate('home', {}, { replace: true });
}

function loginForm(context) {
  const studentNo = h('input', {
    class: 'input', id: 'login-student-no', name: 'studentNo', type: 'text', inputmode: 'numeric',
    pattern: '[0-9]{8,12}', minlength: '8', maxlength: '12', required: true, autocomplete: 'username', spellcheck: 'false', placeholder: '8–12 位学号'
  });
  const password = passwordInput('login-password', 'password', '密码');
  password.input.required = true;
  password.input.autocomplete = 'current-password';
  const error = h('div', {});
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit', text: '进入校园工作台' });
  const form = h('form', { 'aria-label': '学号密码登录' },
    field('学号', studentNo, { id: studentNo.id }), field('密码', password.control, { id: password.input.id }),
    h('div', { style: { marginTop: '22px' } }, submit), error,
    h('p', { class: 'field-hint', style: { marginTop: '16px' }, text: '连续 5 次失败将锁定 10 分钟。首次登录需先更新初始密码。' })
  );
  let pending = false;
  let lockedUntil = 0;
  let timer = null;
  const unlock = () => {
    lockedUntil = 0;
    if (timer) window.clearInterval(timer);
    timer = null;
    submit.disabled = false;
    submit.textContent = '进入校园工作台';
  };
  const startCountdown = (seconds) => {
    lockedUntil = Date.now() + Math.max(1, seconds || 60) * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      if (!left) { unlock(); return; }
      submit.disabled = true;
      submit.textContent = `账号已锁定 · ${left} 秒`;
    };
    if (timer) window.clearInterval(timer);
    tick();
    timer = window.setInterval(tick, 1000);
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pending || lockedUntil || !form.reportValidity()) return;
    pending = true;
    submit.disabled = true;
    submit.textContent = '正在核对身份…';
    form.setAttribute('aria-busy', 'true');
    error.replaceChildren();
    try {
      const result = await portalApi.login({ studentNo: studentNo.value.trim(), password: password.input.value });
      acceptSession(result.data, context);
      password.input.value = '';
      toast(result.data.user.mustChangePassword ? '身份已确认，请先设置新密码' : `欢迎回来，${result.data.user.name}`);
      goAfterLogin(context);
    } catch (requestError) {
      setFormMessage(error, requestError);
      if (requestError.status === 429) startCountdown(requestError.retryAfter || 60);
    } finally {
      pending = false;
      form.removeAttribute('aria-busy');
      if (!lockedUntil) {
        submit.disabled = false;
        submit.textContent = '进入校园工作台';
      }
    }
  });
  form.cleanup = () => { if (timer) window.clearInterval(timer); };
  return form;
}

function passwordGate(context) {
  const form = createPasswordForm({ firstLogin: true, onSuccess: async (data) => {
    const session = getSession();
    setSession({ ...session, user: { ...session.user, ...data.user, mustChangePassword: false } });
    toast('新密码已生效，现在可以进入工作台');
    goAfterLogin(context);
  } });
  return authCard('先换一把新的钥匙', '首次登录或密码过期后，需要更新密码才能继续使用校园服务。', form);
}

async function logout(context) {
  try { await portalApi.logout(); } catch (error) {
    if (error.status !== 401) toast(errorMessage(error), { type: 'warning', requestId: error.requestId });
  } finally {
    clearSession();
    setCsrfToken('');
    navigate('login', {}, { replace: true });
  }
}

function deletionGate(context) {
  const session = getSession();
  const deletion = session?.deletion;
  const cancel = h('button', { class: 'btn btn-primary btn-block', type: 'button', text: '撤销注销申请' });
  const leave = h('button', { class: 'btn btn-secondary btn-block', type: 'button', text: '退出当前账号', onclick: () => logout(context) });
  const error = h('div', {});
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    cancel.textContent = '正在撤销…';
    error.replaceChildren();
    try {
      await portalApi.cancelDeletion();
      const refreshed = await portalApi.session();
      acceptSession(refreshed.data, context);
      toast('注销申请已撤销，账号已恢复正常');
      navigate('home', {}, { replace: true });
    } catch (requestError) { setFormMessage(error, requestError); }
    finally { cancel.disabled = false; cancel.textContent = '撤销注销申请'; }
  });
  const content = h('div', {},
    h('div', { class: 'notice notice-warning' }, icon('clock'), h('span', { text: '冷静期内不能访问主页、信息流或热榜。到期后个人标识会清除，历史内容将匿名化。' })),
    h('div', { class: 'cooling-date' }, h('span', { class: 'small muted', text: '预计执行时间' }),
      h('strong', { text: formatFullDate(deletion?.executeAt) }),
      h('span', { class: 'small muted', text: `申请于 ${formatFullDate(deletion?.requestedAt)}` })),
    h('div', { class: 'button-row' }, cancel, leave), error
  );
  return authCard('账号正在注销冷静期', '你仍可以撤销注销，或安全退出当前设备。', content);
}

export function renderLogin(root, route, context) {
  const session = getSession();
  let card;
  if (session?.user.mustChangePassword || route.params.get('mode') === 'password') card = passwordGate(context);
  else if (session?.user.status === 'deletion_pending' || route.params.get('mode') === 'deletion') card = deletionGate(context);
  else card = authCard('欢迎回来', '使用学校分配的学号与密码。角色和可用菜单由服务端自动识别。', loginForm(context));
  root.replaceChildren(authFrame(card));
  document.title = `${session?.user.mustChangePassword ? '首次登录改密' : session?.user.status === 'deletion_pending' ? '注销冷静期' : '登录'} · 青禾校园圈`;
  window.setTimeout(() => card.querySelector('input, button')?.focus(), 0);
  return () => card.querySelector('form')?.cleanup?.();
}
