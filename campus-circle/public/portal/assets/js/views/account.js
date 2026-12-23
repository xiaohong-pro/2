import { portalApi, setCsrfToken } from '../services/api.js';
import { clearSession, getSession, setSession } from '../services/session.js';
import { navigate } from '../services/router.js';
import { h, replace, avatar, field, formatDate, formatFullDate, statusBadge, ROLE_LABELS } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { bindSubmit, confirmDialog, errorMessage, errorState, openDialog, setFormMessage, skeleton, toast } from '../components/ui.js';
import { pageHeading, section, railSection } from '../components/layout.js';
import { createPasswordForm, passwordInput } from '../components/password-form.js';
import { addRoleShortcuts } from '../components/ranking.js';

function identity(user) {
  const definitions = [
    ['学号', user.studentNo], ['角色', ROLE_LABELS[user.role] || user.role],
    ['账号状态', statusBadge(user.status)], ['账号创建', formatDate(user.createdAt, { includeTime: false })]
  ];
  return h('div', {},
    h('div', { class: 'identity' }, avatar(user.name, '#245c47'), h('div', {},
      h('h2', { class: 'identity-name', text: user.name }), h('p', { class: 'identity-meta', text: `${ROLE_LABELS[user.role] || user.role} · 校园统一账号` }))),
    h('dl', { class: 'definition-grid' }, definitions.map(([term, value]) => h('div', { class: 'definition' }, h('dt', { text: term }), h('dd', {}, value))))
  );
}

function deletionDialog(onDeleted) {
  const password = passwordInput('deletion-password', 'password', '账号密码');
  const confirmation = h('input', { class: 'input', id: 'deletion-confirmation', name: 'confirmation', required: true,
    pattern: 'DELETE', autocomplete: 'off', placeholder: 'DELETE', 'aria-describedby': 'deletion-confirm-hint' });
  const error = h('div', {});
  const form = h('form', {},
    h('div', { class: 'notice notice-warning' }, icon('warning'), h('span', { text: '申请后进入 7 天冷静期。期间仅可查看状态、撤销申请或退出；到期后个人标识清除，历史内容匿名化。' })),
    field('验证账号密码', password.control, { id: password.input.id }),
    field('明确确认', confirmation, { id: confirmation.id, hint: '请输入大写 DELETE，确认你理解上述影响。' }),
    h('div', { class: 'dialog-actions' }, h('button', { class: 'btn btn-secondary', type: 'button', text: '暂不注销', onclick: () => controller.close('cancel') }),
      h('button', { class: 'btn btn-danger', type: 'submit', text: '提交注销申请' })), error);
  const controller = openDialog({ title: '申请注销校园账号', content: form });
  bindSubmit(form, async () => {
    if (confirmation.value !== 'DELETE') {
      confirmation.setCustomValidity('请输入大写 DELETE');
      confirmation.reportValidity();
      confirmation.setCustomValidity('');
      return;
    }
    await portalApi.requestDeletion({ password: password.input.value, confirmation: confirmation.value });
    controller.close('success');
    toast('注销申请已创建，账号进入 7 天冷静期', { type: 'warning' });
    await onDeleted();
  }, { errorContainer: error, busyLabel: '正在验证并申请…' });
}

export function renderAccount({ main, aside, session, onSession }) {
  let disposed = false;
  const sessionsContainer = h('div', {}, skeleton({ rows: 3, compact: true }));
  const passwordContainer = h('div', {});
  const account = session.user;

  async function logout() {
    try { await portalApi.logout(); }
    catch (error) { if (error.status !== 401) toast(errorMessage(error), { type: 'warning', requestId: error.requestId }); }
    finally {
      clearSession(); setCsrfToken(''); sessionStorage.removeItem('portal.next'); navigate('login', {}, { replace: true });
    }
  }

  async function refreshAfterDeletion() {
    const result = await portalApi.session();
    setSession(result.data);
    setCsrfToken(result.data.csrfToken);
    onSession?.(result.data);
    navigate('login', { mode: 'deletion' }, { replace: true });
  }

  async function loadSessions() {
    replace(sessionsContainer, skeleton({ rows: 3, compact: true }));
    try {
      const result = await portalApi.sessions();
      if (disposed) return;
      if (!result.data.items.length) {
        replace(sessionsContainer, h('p', { class: 'muted', text: '没有查询到活跃会话。若当前会话已失效，请重新登录。' }));
        return;
      }
      const list = h('ol', { class: 'session-list' }, result.data.items.map((item) => {
        const revoke = h('button', { class: `btn ${item.current ? 'btn-secondary' : 'btn-danger-ghost'}`, type: 'button', text: item.current ? '退出此设备' : '撤销会话' });
        revoke.addEventListener('click', async () => {
          const confirmed = await confirmDialog({
            title: item.current ? '退出当前设备？' : '撤销这个会话？',
            message: item.current ? '退出后需要重新输入学号和密码。' : '被撤销的设备需要重新登录，其他会话不受影响。',
            confirmLabel: item.current ? '确认退出' : '确认撤销', danger: !item.current
          });
          if (!confirmed) return;
          revoke.disabled = true;
          try {
            const response = await portalApi.revokeSession(item.id);
            if (response.data.current) {
              clearSession(); setCsrfToken(''); toast('当前设备已退出'); navigate('login', {}, { replace: true });
            } else {
              toast('指定会话已撤销');
              await loadSessions();
            }
          } catch (error) {
            toast(errorMessage(error), { type: 'error', requestId: error.requestId, retryAfter: error.retryAfter });
            revoke.disabled = false;
          }
        });
        return h('li', { class: 'session-item' }, h('span', { class: 'session-icon' }, icon('lock')),
          h('div', { class: 'session-info' },
            h('div', { class: 'session-name' }, h('span', { text: item.device || '未知设备' }), item.current ? statusBadge('active', '当前会话') : null),
            h('p', { class: 'session-meta', text: `最近活跃：${formatFullDate(item.lastSeenAt)} · 空闲过期：${formatFullDate(item.idleExpiresAt)}` }),
            h('p', { class: 'session-meta', text: `创建：${formatFullDate(item.createdAt)} · 网络摘要：${String(item.ipHash || '').slice(0, 12) || '未记录'}` })), revoke);
      }));
      replace(sessionsContainer, list);
    } catch (error) {
      if (!disposed) replace(sessionsContainer, errorState(error, { title: '活跃会话暂时无法加载', onRetry: loadSessions }));
    }
  }

  const passwordForm = createPasswordForm({ onSuccess: async (data) => {
    const next = { ...getSession(), user: { ...getSession().user, ...data.user, mustChangePassword: false } };
    setSession(next);
    onSession?.(next);
    await loadSessions();
  } });
  replace(passwordContainer, passwordForm);

  const logoutButton = h('button', { class: 'btn btn-secondary', type: 'button', onclick: logout }, icon('logout'), '退出当前账号');
  const deleteButton = h('button', { class: 'btn btn-danger-ghost', type: 'button', onclick: () => deletionDialog(refreshAfterDeletion) }, icon('trash'), '申请注销账号');
  replace(main,
    pageHeading('ACCOUNT & PRIVACY', '账号中心', '管理密码、登录设备与账号生命周期。敏感操作都需要重新验证。', logoutButton),
    section('我的校园身份', identity(account), { kicker: '服务端会话信息' }),
    section('更新登录密码', h('div', { class: 'paper-panel' }, h('h3', { class: 'panel-title', text: '定期更换，妥善保管' }),
      h('p', { class: 'panel-copy', text: '新密码至少 8 位且包含字母和数字。保存成功后，其他设备的所有会话会被撤销。' }), passwordContainer)),
    section('活跃会话', sessionsContainer, { kicker: '可撤销不再使用的设备' }),
    section('账号注销', h('div', { class: 'paper-panel danger-zone' }, h('h3', { class: 'panel-title', text: '离开之前，留七天考虑' }),
      h('p', { class: 'panel-copy', text: '注销申请需要密码和明确确认。冷静期内可随时撤销；执行后将无法恢复原账号标识。' }), h('div', { class: 'button-row' }, deleteButton)), { className: 'danger-section' })
  );

  const security = h('div', {},
    h('div', { class: 'notice' }, icon('shield'), h('span', { text: 'Portal 使用 HttpOnly 会话 Cookie、同源校验和 CSRF 令牌。不要把密码或验证码交给他人。' })),
    h('ul', { class: 'password-rules' }, h('li', { text: '会话 12 小时无操作过期' }), h('li', { text: '会话最长有效期为 7 天' }), h('li', { text: '网络位置仅展示不可逆摘要' })));
  replace(aside, railSection('账号安全笺', security, { iconName: 'shield' }));
  addRoleShortcuts(aside, session);
  loadSessions();
  return () => { disposed = true; };
}
