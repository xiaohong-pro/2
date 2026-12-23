import { portalApi } from '../services/api.js';
import { h, field } from './dom.js';
import { icon } from './icons.js';
import { bindSubmit, setFormMessage } from './ui.js';

export function passwordInput(id, name, label, autocomplete = 'current-password') {
  const input = h('input', {
    class: 'input', id, name, type: 'password', required: true, maxlength: '128', autocomplete
  });
  const toggle = h('button', { class: 'icon-button password-toggle', type: 'button', 'aria-label': `显示${label}`, 'aria-pressed': 'false' }, icon('eye'));
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
    toggle.setAttribute('aria-label', `${show ? '隐藏' : '显示'}${label}`);
    toggle.replaceChildren(icon(show ? 'eye-off' : 'eye'));
  });
  return { input, control: h('div', { class: 'password-wrap' }, input, toggle) };
}

export function createPasswordForm({ onSuccess, firstLogin = false, compact = false } = {}) {
  const current = passwordInput(`current-password-${firstLogin ? 'first' : 'account'}`, 'currentPassword', '原密码');
  const next = passwordInput(`new-password-${firstLogin ? 'first' : 'account'}`, 'newPassword', '新密码', 'new-password');
  next.input.minLength = 8;
  next.input.pattern = '(?=.*[A-Za-z])(?=.*[0-9]).{8,128}';
  next.input.title = '至少 8 位，且同时包含字母和数字';
  const confirmation = passwordInput(`confirm-password-${firstLogin ? 'first' : 'account'}`, 'confirmation', '确认新密码', 'new-password');
  confirmation.input.minLength = 8;
  const error = h('div', {});
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit', text: firstLogin ? '更新密码并进入工作台' : '保存新密码' });
  const form = h('form', { novalidate: false },
    field(firstLogin ? '当前密码' : '原密码', current.control, { id: current.input.id }),
    field('新密码', next.control, { id: next.input.id, hint: '8–128 位，必须同时包含字母和数字；修改后其他设备将退出。' }),
    field('确认新密码', confirmation.control, { id: confirmation.input.id }),
    h('div', { class: 'button-row', style: { marginTop: '20px' } }, submit), error
  );
  bindSubmit(form, async () => {
    if (next.input.value !== confirmation.input.value) {
      confirmation.input.setCustomValidity('两次输入的新密码不一致');
      confirmation.input.reportValidity();
      confirmation.input.setCustomValidity('');
      return;
    }
    if (next.input.value === current.input.value) {
      next.input.setCustomValidity('新密码不能与原密码相同');
      next.input.reportValidity();
      next.input.setCustomValidity('');
      return;
    }
    const result = await portalApi.password({ currentPassword: current.input.value, newPassword: next.input.value });
    form.reset();
    setFormMessage(error, '密码已更新，其他活跃会话已撤销。', { success: true });
    await onSuccess?.(result.data, result.meta);
  }, { errorContainer: error, busyLabel: '正在安全更新…' });
  if (compact) form.classList.add('compact');
  return form;
}
