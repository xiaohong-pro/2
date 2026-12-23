import { ApiError } from '../services/api.js';
import { h, replace } from './dom.js';
import { icon } from './icons.js';

export function announce(message) {
  const region = document.getElementById('announcer');
  if (!region) return;
  region.textContent = '';
  window.setTimeout(() => { region.textContent = String(message || ''); }, 20);
}

export function toast(message, { type = 'success', requestId = '', retryAfter = null, duration } = {}) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const retry = retryAfter ? ` 请在 ${retryAfter} 秒后重试。` : '';
  const content = h('div', { class: 'toast-content' },
    h('p', { class: 'toast-message', text: `${message}${retry}` }),
    requestId ? h('span', { class: 'request-id', text: `请求编号：${requestId}` }) : null
  );
  const close = h('button', { class: 'icon-button', type: 'button', 'aria-label': '关闭通知' }, icon('close'));
  const element = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(type === 'error' || type === 'warning' ? 'warning' : 'check'), content, close);
  const remove = () => element.remove();
  close.addEventListener('click', remove);
  region.append(element);
  announce(message);
  window.setTimeout(remove, duration || (type === 'error' ? 12000 : 6500));
}

export function errorMessage(error) {
  if (!(error instanceof ApiError)) return '操作未完成，请稍后重试';
  if (error.status === 429 && !error.retryAfter) return `${error.message}，请稍后重试`;
  return error.message;
}

function moderationMessages(error) {
  const messages = [];
  for (const detail of error?.details || []) {
    const moderation = detail?.moderation;
    if (!moderation) continue;
    for (const reason of moderation.reasons || []) messages.push(String(reason));
    for (const hit of moderation.hits || []) {
      const label = typeof hit === 'string' ? hit : hit?.rule || hit?.category || hit?.word;
      if (label) messages.push(`审核提示：${label}`);
    }
  }
  return [...new Set(messages)].slice(0, 4);
}

export function formMessage(error, { success = false } = {}) {
  const message = success ? String(error) : errorMessage(error);
  const children = [h('span', { text: message })];
  if (!success) {
    const details = moderationMessages(error);
    if (details.length) children.push(h('ul', { class: 'password-rules' }, details.map((item) => h('li', { text: item }))));
    if (error?.requestId) children.push(h('span', { class: 'request-id', text: `请求编号：${error.requestId}` }));
  }
  return h('div', { class: success ? 'form-success' : 'form-error', role: success ? 'status' : 'alert' }, children);
}

export function setFormMessage(container, error, options) {
  replace(container, formMessage(error, options));
}

export function bindSubmit(form, handler, { errorContainer, onError, busyLabel = '正在提交…' } = {}) {
  let pending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pending || !form.reportValidity()) return;
    const submit = form.querySelector('[type="submit"]');
    const original = submit?.textContent || '';
    pending = true;
    form.setAttribute('aria-busy', 'true');
    if (submit) {
      submit.disabled = true;
      submit.textContent = busyLabel;
    }
    if (errorContainer) replace(errorContainer);
    try {
      await handler(new FormData(form), event);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      if (onError) onError(error);
      else if (errorContainer) setFormMessage(errorContainer, error);
      else toast(errorMessage(error), { type: 'error', requestId: error?.requestId, retryAfter: error?.retryAfter });
    } finally {
      pending = false;
      form.removeAttribute('aria-busy');
      if (submit) {
        submit.disabled = false;
        submit.textContent = original;
      }
    }
  });
}

export function skeleton({ rows = 3, compact = false } = {}) {
  return h('div', { class: compact ? 'state compact' : 'skeleton-group', role: 'status', 'aria-label': '内容加载中' },
    Array.from({ length: rows }, (_, index) => h('div', { class: compact ? '' : 'skeleton-block' },
      compact ? [
        h('div', { class: 'skeleton skeleton-line w40' }),
        h('div', { class: `skeleton skeleton-line ${index % 2 ? 'w60' : 'w80'}` })
      ] : h('div', { class: 'skeleton', style: { height: '100%' } })
    ))
  );
}

export function emptyState(title, copy, { compact = false, action } = {}) {
  return h('div', { class: `state${compact ? ' compact' : ''}` }, icon('feed'),
    h('p', { class: 'state-title', text: title }),
    h('p', { class: 'state-copy', text: copy }), action || null);
}

export function errorState(error, { onRetry, compact = false, title = '这部分暂时没能加载' } = {}) {
  const retryCopy = error?.retryAfter ? ` 请在 ${error.retryAfter} 秒后重试。` : '';
  return h('div', { class: `state${compact ? ' compact' : ''}`, role: 'alert' }, icon('warning'),
    h('p', { class: 'state-title', text: title }),
    h('p', { class: 'state-copy', text: `${errorMessage(error)}${retryCopy}` }),
    error?.requestId ? h('span', { class: 'request-id', text: `请求编号：${error.requestId}` }) : null,
    onRetry ? h('button', { class: 'btn btn-secondary', type: 'button', onclick: onRetry }, icon('retry'), '重新加载') : null
  );
}

export function openDialog({ title, content, onClose, labelledBy = 'dialog-title' }) {
  const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': labelledBy });
  const previousFocus = document.activeElement;
  let closed = false;
  const close = (value) => {
    if (!dialog.open) return;
    dialog.close(value);
  };
  const closeButton = h('button', { class: 'icon-button', type: 'button', 'aria-label': '关闭对话框', onclick: () => close('cancel') }, icon('close'));
  const body = h('div', { class: 'dialog-body' }, content);
  dialog.append(h('div', { class: 'dialog-head' }, h('h2', { class: 'dialog-title', id: labelledBy, text: title }), closeButton), body);
  dialog.addEventListener('close', () => {
    if (closed) return;
    closed = true;
    onClose?.(dialog.returnValue);
    dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close('cancel');
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, body, close };
}

export function confirmDialog({ title, message, confirmLabel = '确认', danger = false, detail }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const content = h('div', {},
      h('p', { class: 'panel-copy', text: message }),
      detail ? h('div', { class: 'notice notice-warning' }, icon('warning'), h('span', { text: detail })) : null,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { finish(false); controller.close('cancel'); } }, '取消'),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', onclick: () => { finish(true); controller.close('confirm'); } }, confirmLabel)
      )
    );
    const controller = openDialog({ title, content, onClose: () => finish(false) });
    window.setTimeout(() => content.querySelector(danger ? '.btn-secondary' : '.btn-primary')?.focus(), 0);
  });
}
