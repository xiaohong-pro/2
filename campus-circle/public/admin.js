(() => {
const state = {
  key: sessionStorage.getItem('campus_admin_key') || '',
  csrf: '',
  rules: [],
  editing: null
};

const $ = (sel) => document.querySelector(sel);

const gatePanel = $('#gatePanel');
const gateForm = $('#gateForm');
const gateKey = $('#gateKey');
const adminBody = $('#adminBody');
const engineChip = $('#engineTag');
const statRow = $('#adminStats');
const queueList = $('#queueList');
const queueCount = $('#queueCount');
const ruleRows = $('#ruleRows');
const ruleCount = $('#ruleCount');
const ruleForm = $('#ruleForm');
const ruleWord = $('#ruleWord');
const ruleCategory = $('#ruleCategory');
const ruleSeverity = $('#ruleSeverity');
const ruleAction = $('#ruleAction');
const ruleSubmit = $('#ruleSubmit');
const ruleCancel = $('#ruleCancel');
const toastEl = $('#toast');

const RISK_LABEL = { high: '高风险', medium: '中风险', low: '低风险', none: '无风险' };
const SEVERITY_LABEL = { high: '高', medium: '中', low: '低' };
const ACTION_LABEL = { block: '拦截', review: '复核', flag: '标记' };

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

function timeAgo(iso) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return new Date(iso).toLocaleString('zh-CN');
}

function riskBadge(level) {
  return el('span', `risk risk--${level || 'none'}`, RISK_LABEL[level] || '无风险');
}

async function api(path, options = {}) {
  const headers = { ...(state.key ? { 'X-Admin-Key': state.key } : {}), ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  const method = String(options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && state.csrf) headers['X-CSRF-Token'] = state.csrf;

  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    showGate();
    throw new Error(data.error || '管理密钥无效');
  }
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

function showGate() {
  gatePanel.hidden = false;
  adminBody.hidden = true;
  gateKey.value = '';
  gateKey.focus();
}

function showBody() {
  gatePanel.hidden = true;
  adminBody.hidden = false;
}

function renderEngine(engine) {
  if (engine.ready) {
    engineChip.textContent = `C++ 引擎在线 · :${engine.port}`;
    engineChip.dataset.state = 'ok';
  } else {
    engineChip.textContent = '引擎离线';
    engineChip.dataset.state = 'down';
  }
}

function renderStats(stats, engine) {
  const cards = [
    ['待审动态', stats.pending, '命中规则或疑似重复'],
    ['待审评论', stats.pendingComments ?? 0, '评论同样过风控'],
    ['已发布', stats.published, '信息流可见'],
    ['规则条数', stats.rules, engine.ready ? 'DFA 已加载' : '引擎未加载']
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

function renderQueue(items) {
  queueList.innerHTML = '';
  queueCount.textContent = `${items.length} 条`;
  if (items.length === 0) {
    queueList.appendChild(el('p', 'qempty', '队列已清空，没有待处理内容。'));
    return;
  }

  items.forEach((item) => {
    const box = el('article', 'qitem');
    const head = el('div', 'qitem__head');
    const title =
      item.type === 'comment' ? `评论 #${item.id} · 动态 #${item.postId}` : `动态 #${item.id}`;
    head.appendChild(el('strong', 'qitem__id', title));
    if (item.type === 'comment') head.appendChild(el('span', 'risk', '评论'));
    head.appendChild(riskBadge(item.riskLevel));

    const metaParts = [item.author];
    if (item.zone) metaParts.push(item.zone);
    metaParts.push(timeAgo(item.createdAt));
    head.appendChild(el('span', 'qitem__meta', metaParts.join(' · ')));
    head.appendChild(el('span', 'qitem__score', `风险分 ${item.riskScore}`));

    const body = el('p', 'qitem__body', item.content);
    const reason = el('p', 'qitem__reason', item.reason ? `判定依据：${item.reason}` : '判定依据：人工抽检');

    const foot = el('div', 'qitem__foot');
    const approve = el('button', 'btn btn--primary btn--sm', '通过');
    approve.type = 'button';
    const reject = el('button', 'btn btn--danger btn--sm', '拒绝');
    reject.type = 'button';

    approve.addEventListener('click', () => review(item, 'approve', approve));
    reject.addEventListener('click', () => review(item, 'reject', reject));
    foot.append(approve, reject);

    box.append(head, body, reason, foot);
    queueList.appendChild(box);
  });
}

async function review(item, decision, button) {
  button.disabled = true;
  const endpoint =
    item.type === 'comment'
      ? `/api/admin/comments/${item.id}/review`
      : `/api/admin/posts/${item.id}/review`;
  const target = item.type === 'comment' ? '评论' : '动态';
  try {
    await api(endpoint, {
      method: 'POST',
      body: JSON.stringify({ decision })
    });
    toast(decision === 'approve' ? `已通过，${target}已公开` : `已拒绝该${target}`);
    await Promise.all([loadQueue(), loadOverview()]);
  } catch (error) {
    toast(error.message);
    button.disabled = false;
  }
}

function fillSelect(select, values, labelMap) {
  select.innerHTML = '';
  values.forEach((value) => {
    const option = el('option', null, labelMap ? labelMap[value] : value);
    option.value = value;
    select.appendChild(option);
  });
}

function renderRules() {
  ruleRows.innerHTML = '';
  ruleCount.textContent = `${state.rules.length} 条`;
  state.rules.forEach((rule) => {
    const tr = el('tr');
    tr.appendChild(el('td', 'ruletable__word', rule.word));
    tr.appendChild(el('td', null, rule.category));
    tr.appendChild(el('td', null, SEVERITY_LABEL[rule.severity] || rule.severity));
    tr.appendChild(el('td', null, ACTION_LABEL[rule.action] || rule.action));

    const ops = el('td', 'ruletable__ops');
    const edit = el('button', 'linkbtn', '编辑');
    edit.type = 'button';
    edit.addEventListener('click', () => startEdit(rule));
    const del = el('button', 'linkbtn linkbtn--danger', '删除');
    del.type = 'button';
    del.addEventListener('click', () => removeRule(rule));
    ops.append(edit, del);

    tr.appendChild(ops);
    ruleRows.appendChild(tr);
  });
}

function startEdit(rule) {
  state.editing = rule.index;
  ruleWord.value = rule.word;
  ruleCategory.value = rule.category;
  ruleSeverity.value = rule.severity;
  ruleAction.value = rule.action;
  ruleSubmit.textContent = '保存';
  ruleCancel.hidden = false;
  ruleWord.focus();
}

function resetForm() {
  state.editing = null;
  ruleForm.reset();
  ruleSubmit.textContent = '添加';
  ruleCancel.hidden = true;
}

async function removeRule(rule) {
  if (!window.confirm(`确认删除词条「${rule.word}」？`)) return;
  try {
    const data = await api(`/api/admin/rules/${rule.index}`, { method: 'DELETE' });
    state.rules = data.rules;
    renderRules();
    toast('规则已删除，引擎已重载');
    loadOverview();
  } catch (error) {
    toast(error.message);
  }
}

ruleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = {
    word: ruleWord.value.trim(),
    category: ruleCategory.value,
    severity: ruleSeverity.value,
    action: ruleAction.value
  };
  try {
    if (state.editing == null) {
      const data = await api('/api/admin/rules', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      state.rules = data.rules;
      toast('规则已添加，引擎已重载');
    } else {
      const data = await api(`/api/admin/rules/${state.editing}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      state.rules = data.rules;
      toast('规则已更新，引擎已重载');
    }
    resetForm();
    renderRules();
    loadOverview();
  } catch (error) {
    toast(error.message);
  }
});

ruleCancel.addEventListener('click', resetForm);

async function loadOverview() {
  const data = await api('/api/admin/overview');
  renderEngine(data.engine);
  renderStats(data.stats, data.engine);
}

async function loadQueue() {
  const data = await api('/api/admin/queue');
  renderQueue(data.items);
}

async function loadRules() {
  const data = await api('/api/admin/rules');
  state.rules = data.rules;
  fillSelect(ruleCategory, data.categories);
  fillSelect(ruleSeverity, data.severities, SEVERITY_LABEL);
  fillSelect(ruleAction, data.actions, ACTION_LABEL);
  renderRules();
  renderEngine(data.engine);
}

gateForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  state.key = gateKey.value.trim();
  state.csrf = '';
  try {
    await loadRules();
    sessionStorage.setItem('campus_admin_key', state.key);
    showBody();
    await Promise.all([loadOverview(), loadQueue()]);
    toast('已进入审核台');
  } catch (error) {
    state.key = '';
    sessionStorage.removeItem('campus_admin_key');
    toast(error.message);
  }
});

async function connectPortalSession() {
  try {
    const response = await fetch('/api/portal/auth/session', { credentials: 'same-origin' });
    if (!response.ok) return false;
    const payload = await response.json();
    const session = payload.data || {};
    if (!['moderator', 'leader'].includes(session.user?.role) || session.user.status !== 'active' || session.user.mustChangePassword) return false;
    state.csrf = session.csrfToken || '';
    return Boolean(state.csrf);
  } catch {
    return false;
  }
}

async function init() {
  if (!state.key) await connectPortalSession();
  if (!state.key && !state.csrf) {
    showGate();
    return;
  }
  try {
    await loadRules();
    showBody();
    await Promise.all([loadOverview(), loadQueue()]);
  } catch {
    showGate();
  }
}

window.CampusViews = window.CampusViews || {};
window.CampusViews.admin = {
  refresh() {
    if (!state.key && !state.csrf) return;
    Promise.all([loadOverview(), loadQueue()]).catch(() => {});
  }
};

init();
})();
