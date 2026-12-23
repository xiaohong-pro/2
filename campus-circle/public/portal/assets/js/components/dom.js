export const ZONES = Object.freeze(['宿舍区', '教学楼 A', '图书馆', '第三食堂', '操场']);
export const ROLE_LABELS = Object.freeze({ student: '学生', moderator: '管理人员', leader: '学校领导' });
export const STATUS_LABELS = Object.freeze({
  published: '已公开', pending: '审核中', rejected: '未通过', deleted: '已删除',
  active: '正常', deletion_pending: '注销冷静期', cancelled: '已撤销', completed: '已完成',
  high: '高风险', medium: '需关注', low: '低风险', none: '常规'
});
export const WINDOW_LABELS = Object.freeze({ '30m': '近 30 分钟', '24h': '近 24 小时', '7d': '近 7 天' });

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null) continue;
    if (key === 'class' || key === 'className') element.className = value;
    else if (key === 'text') element.textContent = String(value);
    else if (key === 'for') element.htmlFor = value;
    else if (key === 'dataset') Object.assign(element.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(element.style, value);
    else if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2).toLowerCase(), value);
    else if (['value', 'checked', 'disabled', 'selected', 'readOnly', 'required', 'hidden', 'open'].includes(key)) element[key] = value;
    else if (typeof value === 'boolean') {
      if (value) element.setAttribute(key, '');
    } else element.setAttribute(key, String(value));
  }
  append(element, children);
  return element;
}

export function append(parent, children) {
  for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(element) {
  element.replaceChildren();
  return element;
}

export function replace(element, ...children) {
  clear(element);
  append(element, children);
  return element;
}

export function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#526f60';
}

export function initialOf(name) {
  return Array.from(String(name || '同学').trim())[0] || '同';
}

export function avatar(name, color, small = false) {
  return h('span', {
    class: `avatar${small ? ' small' : ''}`,
    text: initialOf(name),
    style: { backgroundColor: safeColor(color) },
    'aria-hidden': 'true'
  });
}

export function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1, notation: Math.abs(number) >= 10000 ? 'compact' : 'standard' }).format(number);
}

export function formatDate(value, { includeTime = true } = {}) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', includeTime ? {
    month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  } : { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
}

export function formatFullDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(date);
}

export function relativeTime(value) {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return '时间未知';
  const seconds = Math.round((time - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const formatter = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' });
  if (absolute < 60) return formatter.format(seconds, 'second');
  if (absolute < 3600) return formatter.format(Math.round(seconds / 60), 'minute');
  if (absolute < 86400) return formatter.format(Math.round(seconds / 3600), 'hour');
  if (absolute < 604800) return formatter.format(Math.round(seconds / 86400), 'day');
  return formatDate(value, { includeTime: false });
}

export function percent(value) {
  const number = Number(value);
  return `${Number.isFinite(number) ? Math.round(number * 100) : 0}%`;
}

export function field(labelText, control, { hint, id, count } = {}) {
  const input = control.matches('input, select, textarea') ? control : control.querySelector('input, select, textarea');
  if (id && input) input.id = id;
  const label = h('label', { for: id || input?.id || control.id, text: labelText });
  const children = [label, control];
  if (hint) children.push(h('p', { class: 'field-hint', text: hint }));
  if (count) children.push(count);
  return h('div', { class: 'field' }, children);
}

export function option(value, label, selected = false) {
  return h('option', { value, text: label, selected });
}

export function statusBadge(status, label = STATUS_LABELS[status] || status || '未知') {
  return h('span', { class: `status status-${String(status).replace(/[^a-z_]/gi, '')}`, text: label });
}
