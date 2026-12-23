/* ============================================================
 * ReviewDesk 内嵌审核工作台（原生 JS，零依赖，直接调用 /api/v1）
 * 身份：右上角切换种子审核员 → 每个请求带 X-User-Id 请求头
 * ============================================================ */
(function () {
  'use strict';

  var API = '/api/v1';
  var TABS = ['queue', 'dashboard', 'appeals', 'audit', 'rules', 'models', 'intake'];

  var STATUS_LABEL = {
    CREATED: '已创建', AI_REVIEWING: 'AI 初审中', PENDING_MANUAL: '待人工复审', IN_REVIEW: '人工复审中',
    RESOLVED: '已处置', APPEALING: '申诉复核中', FINAL: '已终审', ARCHIVED: '已归档'
  };
  var ACTION_LABEL = { PASS: '通过', REJECT: '驳回', DELETE: '删除', BAN: '禁言建议' };
  var VERDICT_LABEL = { PASS: 'AI 放行', BLOCK: 'AI 拦截', MANUAL: 'AI 转人工' };
  var RISK_LABEL = { P0: 'P0 · 红线', P1: 'P1 · 高风险', P2: 'P2 · 中风险', P3: 'P3 · 低风险' };
  var ALLOWED_ACTIONS = {
    P0: ['DELETE', 'BAN'],
    P1: ['REJECT', 'DELETE', 'BAN'],
    P2: ['PASS', 'REJECT', 'DELETE'],
    P3: ['PASS', 'REJECT']
  };
  var APPEAL_STATUS_LABEL = {
    SUBMITTED: '待受理', SUPPLEMENT_REQUIRED: '需补充材料', REVIEWING: '复核中',
    UPHELD: '维持原判', DOWNGRADED: '降级', REVOKED: '撤销原判', UPGRADED_DELETE: '改判删除'
  };
  var CONCLUSIONS = [
    ['UPHELD', '维持原判'], ['DOWNGRADED', '降级'], ['REVOKED', '撤销原判'], ['UPGRADED_DELETE', '改判删除']
  ];
  var RULE_TYPE_LABEL = { KEYWORD: '关键词', REGEX: '正则表达式', MODEL_THRESHOLD: '模型分阈值' };
  var MODEL_STATUS_LABEL = { ONLINE: '在线', GRAYSCALE: '灰度', OFFLINE: '已下线' };
  var ENGINE_LABEL = {
    LEXICON: '词典规则引擎', LLM: '大模型推理（LLM）',
    LEXICON_FALLBACK: '词典引擎（LLM 不可用自动降级）'
  };
  var PROVIDER_LABEL = { lexicon: '内置词典引擎', llm: 'OpenAI 兼容大模型', auto: '大模型优先 + 自动回退词典' };
  var KNOWN_LABELS = ['广告引流', '辱骂攻击', '代考替考', '网络赌博', '色情低俗', '刷单返利诈骗', '暴力血腥', '涉毒涉枪'];
  var SAMPLES = {
    p2: '加微信 abc12345 领取免费学习资料，先到先得',
    p0: '出冰毒 私聊报价 同城可送',
    p3: '今天图书馆人好多，找个一起自习的同学，二楼靠窗'
  };

  var state = {
    accounts: [],
    accountsEnabled: false,
    userId: localStorage.getItem('rd_user_id') || '',
    me: null,
    tab: 'queue',
    stats: null,
    statsError: null,
    dashboard: { data: null, error: null, loading: false },
    queue: { status: 'PENDING_MANUAL', risk: '', label: '', page: 1, size: 10, data: null, error: null, selected: [], batch: null, batchMsg: null, loading: false },
    appeals: { status: '', overdue: false, page: 1, size: 10, data: null, error: null, loading: false, showCreate: false, createMsg: null },
    audit: { taskId: '', page: 1, size: 30, data: null, verify: null, error: null, loading: false },
    rules: { list: [], error: null, loading: false },
    models: { list: [], info: null, error: null, loading: false },
    intake: { token: localStorage.getItem('rd_token') || 'campus-circle-internal-dev', postId: randPostId(), result: null },
    detail: null,
    detailError: null
  };

  // ---------------- 小工具 ----------------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function randPostId() { return String(Math.floor(100000 + Math.random() * 800000)); }
  function fmtTime(s) { return s ? String(s).replace('T', ' ').slice(0, 19) : '—'; }
  function fmtShort(s) { return s ? String(s).slice(5, 16).replace('T', ' ') : '—'; }
  function pct(v) { return (Number(v || 0) * 100).toFixed(1) + '%'; }
  function engineLabel(e) { return ENGINE_LABEL[e] || (e ? String(e) : '未记录（历史数据按词典引擎）'); }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /** 在正文中高亮 AI 命中规则里的命中文本（hitRules 形如 ruleId:命中文本）。 */
  function highlightContent(text, hitRules) {
    var safe = esc(text || '');
    if (!safe) return '（无内容）';
    var needles = [];
    (hitRules || []).forEach(function (h) {
      var s = String(h || '');
      var idx = s.indexOf(':');
      if (idx >= 0) {
        var n = s.slice(idx + 1).trim();
        if (n) needles.push(esc(n));
      }
    });
    needles = needles.filter(function (n, i, a) { return n && a.indexOf(n) === i; })
      .sort(function (a, b) { return b.length - a.length; });
    if (!needles.length) return safe;
    try {
      var re = new RegExp(needles.map(escRe).join('|'), 'g');
      return safe.replace(re, function (m) { return '<mark class="hl">' + m + '</mark>'; });
    } catch (e) {
      return safe;
    }
  }
  /** 将 ISO 本地时间解析为毫秒；无效返回 NaN。 */
  function parseLocal(s) { return s ? new Date(String(s)).getTime() : NaN; }
  /** 待审任务截止倒计时文案：剩余/超时。 */
  function slaText(deadline) {
    var end = parseLocal(deadline);
    if (isNaN(end)) return '—';
    var diff = end - Date.now();
    var abs = Math.abs(diff);
    var mins = Math.floor(abs / 60000);
    var text;
    if (mins < 60) text = mins + ' 分钟';
    else if (mins < 1440) text = Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分';
    else text = Math.floor(mins / 1440) + ' 天 ' + (Math.floor(mins / 60) % 24) + ' 小时';
    return diff >= 0 ? '剩 ' + text : '已超时 ' + text;
  }
  function slaCell(t) {
    if (!t.deadline) return '—';
    if (t.status !== 'PENDING_MANUAL' && t.status !== 'IN_REVIEW') {
      return '<span class="muted">' + esc(fmtShort(t.deadline)) + '</span>';
    }
    return '<span class="countdown" data-deadline="' + esc(t.deadline) + '" title="处置截止 ' + esc(fmtTime(t.deadline)) + '">' + esc(fmtShort(t.deadline)) + '</span>';
  }
  /** 刷新页面上所有倒计时元素（每 30 秒执行一次）。 */
  function updateCountdowns() {
    var nodes = $$('.countdown[data-deadline]');
    nodes.forEach(function (el) {
      var end = parseLocal(el.dataset.deadline);
      if (isNaN(end)) return;
      el.textContent = slaText(el.dataset.deadline);
      el.classList.toggle('countdown--over', end <= Date.now());
      el.classList.toggle('countdown--soon', end > Date.now() && end - Date.now() <= 3600000);
    });
  }
  function roleLabel(role) { return { REVIEWER: '初审审核员', SENIOR_REVIEWER: '复核审核员', ADMIN: '平台管理员' }[role] || role; }

  function toast(message, type) {
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' toast--error' : type === 'warn' ? ' toast--warn' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, type === 'error' ? 5200 : 3600);
  }

  function riskBadge(level) {
    if (!level) return '<span class="badge risk-none">未评级</span>';
    return '<span class="badge risk-' + esc(level) + '">' + esc(RISK_LABEL[level] || level) + '</span>';
  }
  function statusBadge(status) {
    return '<span class="badge st-' + esc(status) + '">' + esc(STATUS_LABEL[status] || status) + '</span>';
  }
  function verdictBadge(v) {
    if (!v) return '<span class="badge v-none">无 AI 判定</span>';
    return '<span class="badge v-' + esc(v) + '">' + esc(VERDICT_LABEL[v] || v) + '</span>';
  }
  /** 任务列表中的初审结论：MANUAL 不落 aiVerdict，按状态补出「AI 转人工 / 人工处置」。 */
  function taskVerdictBadge(t) {
    if (t.aiVerdict) return verdictBadge(t.aiVerdict);
    if (t.status === 'PENDING_MANUAL' || t.status === 'IN_REVIEW') return '<span class="badge v-MANUAL">AI 转人工</span>';
    if (t.status === 'RESOLVED' || t.status === 'APPEALING' || t.status === 'FINAL' || t.status === 'ARCHIVED') {
      return '<span class="badge v-none">人工处置</span>';
    }
    return verdictBadge(null);
  }
  function appealStatusBadge(a) {
    return '<span class="badge ap-' + esc(a.status) + '">' + esc(a.statusLabel || APPEAL_STATUS_LABEL[a.status] || a.status) + '</span>';
  }
  function pagerHtml(total, page, size) {
    var pages = Math.max(1, Math.ceil((total || 0) / size));
    return '<div class="pager">' +
      '<span>共 ' + (total || 0) + ' 条 · 第 ' + page + ' / ' + pages + ' 页</span>' +
      '<div class="pager__btns">' +
      '<button type="button" class="btn btn--ghost btn--sm" data-page="prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-page="next"' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
      '</div></div>';
  }
  function loadingHtml(text) { return '<div class="loading"><span class="spinner"></span>' + esc(text || '加载中…') + '</div>'; }
  function errorNotice(err, hint) {
    var code = err && err.status ? '（HTTP ' + err.status + '）' : '';
    return '<div class="notice notice--danger"><div><strong>请求失败' + code + '：</strong>' + esc(err && err.message || '未知错误') +
      (hint ? '<br>' + esc(hint) : '') + '</div></div>';
  }

  // ---------------- API ----------------
  function api(method, path, body, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    var user = opts.user !== undefined ? opts.user : state.userId;
    if (user) headers['X-User-Id'] = String(user);
    var payload;
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    return fetch(API + path, { method: method, headers: headers, body: payload }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = { message: text }; } }
        if (!res.ok) {
          var err = new Error((data && data.message) || ('请求失败（HTTP ' + res.status + '）'));
          err.status = res.status;
          err.code = data && data.code;
          throw err;
        }
        if (data && typeof data === 'object') {
          Object.defineProperty(data, '__status', { value: res.status, enumerable: false });
        }
        return data;
      });
    }, function () {
      var err = new Error('无法连接审核台服务，请确认服务已启动');
      err.status = 0;
      throw err;
    });
  }

  // ---------------- 身份 ----------------
  function renderIdentity() {
    var sel = $('#identitySelect');
    if (state.accounts.length) {
      sel.innerHTML = state.accounts.map(function (a) {
        return '<option value="' + a.reviewerId + '">' + esc(a.name) + '（' + esc(a.roleLabel) + ' · ' + a.reviewerId + '）</option>';
      }).join('');
      sel.disabled = false;
      sel.value = String(state.userId || '');
      if (sel.value !== String(state.userId || '')) {
        var opt = document.createElement('option');
        opt.value = String(state.userId || '');
        opt.textContent = '用户 ' + (state.userId || '（未设置）');
        sel.prepend(opt);
        sel.value = String(state.userId || '');
      }
    } else {
      sel.innerHTML = '<option value="' + esc(state.userId) + '">' + (state.userId ? '用户 ' + esc(state.userId) : '未设置身份') + '</option>';
      sel.disabled = true;
    }
  }

  function renderRoleChip() {
    var chip = $('#identityRole');
    chip.className = 'rolechip';
    if (state.me) {
      if (state.me.role === 'ADMIN') chip.classList.add('rolechip--admin');
      else if (state.me.role === 'SENIOR_REVIEWER') chip.classList.add('rolechip--senior');
      chip.textContent = state.me.name + ' · ' + state.me.roleLabel;
      chip.title = '审核员 ' + state.me.reviewerId + '，角色 ' + state.me.role + '，在办 ' + state.me.workload + ' 件，' + (state.me.online ? '在线' : '离线');
    } else {
      chip.classList.add('rolechip--unknown');
      chip.textContent = state.userId ? '身份未识别' : '未选择身份';
      chip.title = '可在右上角切换审核员账号（2001～2005）';
    }
  }

  function loadMe() {
    if (!state.userId) { state.me = null; renderRoleChip(); return Promise.resolve(); }
    return api('GET', '/auth/me').then(function (me) {
      state.me = me;
    }, function () {
      state.me = null;
    }).then(renderRoleChip);
  }

  function selectIdentity(id, opts) {
    opts = opts || {};
    var changed = String(id) !== String(state.userId);
    state.userId = String(id || '');
    if (state.userId) localStorage.setItem('rd_user_id', state.userId);
    else localStorage.removeItem('rd_user_id');
    renderIdentity();
    closeDrawer();
    if (changed) {
      state.queue.selected = [];
      state.queue.batch = null;
      state.queue.batchMsg = null;
      state.queue.page = 1;
      state.appeals.page = 1;
      state.appeals.createMsg = null;
      state.audit.page = 1;
      state.intake.result = null;
      state.dashboard.data = null;
      state.dashboard.error = null;
      state.models.info = null;
      state.dashboard.loading = false;
    }
    return loadMe().then(function () {
      if (opts.boot) return null;
      return Promise.all([loadStats(), loadTab()]);
    });
  }

  // ---------------- 统计看板 ----------------
  function statCard(label, value, sub, tone, dot) {
    return '<div class="statcard' + (tone ? ' statcard--' + tone : '') + '">' +
      '<div class="statcard__label"><span class="statcard__dot' + (dot ? ' statcard__dot--' + dot : '') + '"></span>' + esc(label) + '</div>' +
      '<div class="statcard__value">' + esc(value) + '</div>' +
      '<div class="statcard__sub" title="' + esc(sub) + '">' + esc(sub) + '</div></div>';
  }

  function renderStats() {
    var el = $('#stats');
    var hint = $('#modeHint');
    var isAdmin = state.me && state.me.role === 'ADMIN';
    var s = state.stats;
    if (!s) {
      if (state.statsError && state.statsError.status === 403) {
        el.innerHTML = '<div class="notice" style="grid-column:1/-1;margin:0"><div><strong>统计看板仅平台管理员可见</strong>：请在右上角切换到「赵管理员（2005）」。当前身份：' +
          esc(state.me ? state.me.name + '（' + state.me.roleLabel + '）' : '未识别') + '</div></div>';
      } else if (state.statsError) {
        el.innerHTML = '<div class="notice notice--warn" style="grid-column:1/-1;margin:0"><div><strong>统计看板加载失败：</strong>' +
          esc(state.statsError.message || '未知错误') + '</div></div>';
      } else {
        el.innerHTML = ['待人工复审', '人工复审中', '待办申诉', 'AI 降级转人工', '审计日志', '任务总量'].map(function (label) {
          return statCard(label, '…', '加载中', '', '');
        }).join('');
      }
    } else {
      var st = s.tasksByStatus || {};
      var bl = s.backlog || {};
      var ab = s.appealsByStatus || {};
      el.innerHTML = [
        statCard('待人工复审', bl.PENDING_MANUAL == null ? 0 : bl.PENDING_MANUAL,
          '复审中 ' + (bl.IN_REVIEW || 0) + ' · 申诉中 ' + (bl.APPEALING || 0), 'warn', 'warn'),
        statCard('人工复审中', st.IN_REVIEW || 0, '已领取、等待提交处置', 'info', 'info'),
        statCard('待办申诉', s.openAppeals || 0,
          '累计 ' + (s.totalAppeals || 0) + ' · 复核中 ' + (ab.REVIEWING || 0) + ' · 待受理 ' + (ab.SUBMITTED || 0), 'warn', 'warn'),
        statCard('AI 降级转人工', s.fallbackTasks || 0,
          '降级率 ' + pct(s.fallbackRate) + ' · 总任务 ' + (s.totalTasks || 0), '', ''),
        statCard('审计日志', s.totalAuditLogs || 0,
          '规则 ' + (s.totalRules || 0) + ' · 标签 ' + (s.totalLabels || 0) + ' · 模型 ' + (s.totalModels || 0), '', 'brand'),
        statCard('任务总量', s.totalTasks || 0,
          '已处置 ' + (st.RESOLVED || 0) + ' · 申诉中 ' + (st.APPEALING || 0) + ' · 终审 ' + (st.FINAL || 0) +
          ((st.ARCHIVED || 0) > 0 ? ' · 归档 ' + st.ARCHIVED : ''), 'accent', 'brand')
      ].join('');
    }
    hint.textContent = 'X-User-Id 身份 · 接口前缀 /api/v1 · 当前身份：' + (state.me ? state.me.name + '（' + state.me.roleLabel + '）' : '未识别');
  }

  function loadStats() {
    if (!state.userId) { state.stats = null; state.statsError = { message: '未选择身份' }; renderStats(); return Promise.resolve(); }
    return api('GET', '/stats/overview').then(function (s) {
      state.stats = s;
      state.statsError = null;
    }, function (e) {
      state.stats = null;
      state.statsError = e;
    }).then(renderStats);
  }

  // ---------------- 分区路由 ----------------
  function renderTabs() {
    $$('#tabs .tab').forEach(function (btn) {
      var active = btn.dataset.tab === state.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function activateTab(tab) {
    state.tab = tab;
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    renderTabs();
    loadTab();
  }

  function loadTab() {
    if (state.tab === 'queue') return loadQueue();
    if (state.tab === 'dashboard') return loadDashboard();
    if (state.tab === 'appeals') return loadAppeals();
    if (state.tab === 'audit') return loadAudit();
    if (state.tab === 'rules') return loadRules();
    if (state.tab === 'models') return loadModels();
    if (state.tab === 'intake') { renderIntake(); return Promise.resolve(); }
    return Promise.resolve();
  }

  // ============================================================
  // 一、待审队列
  // ============================================================
  function loadQueue() {
    var q = state.queue;
    q.loading = true;
    q.error = null;
    renderQueue();
    var params = new URLSearchParams();
    if (q.status) params.set('status', q.status);
    if (q.risk) params.set('riskLevel', q.risk);
    if (q.label.trim()) params.set('label', q.label.trim());
    params.set('page', String(q.page));
    params.set('size', String(q.size));
    return api('GET', '/review/tasks?' + params.toString()).then(function (data) {
      q.data = data;
      q.error = null;
      q.selected = [];
      var pages = Math.max(1, Math.ceil(data.total / q.size));
      if (q.page > pages) { q.page = pages; return loadQueue(); }
    }, function (e) {
      q.data = null;
      q.error = e;
    }).then(function () {
      q.loading = false;
      if (state.tab === 'queue') renderQueue();
    });
  }

  function renderQueue() {
    var panel = $('#panel');
    var q = state.queue;
    var me = state.me;
    var statusOptions = ['PENDING_MANUAL', 'IN_REVIEW', 'RESOLVED', 'APPEALING', 'FINAL', 'ARCHIVED'];
    var html = '' +
      '<div class="panel__head"><h2>待审队列</h2><span class="muted">' +
      (me ? '当前：' + esc(me.name) + '（' + esc(me.roleLabel) + '）' : '未识别身份') +
      ' · 按优先级分值倒序 · 默认显示待人工复审</span></div>' +
      '<p class="panel__note">任务由主系统推送后先经 AI 初审：P0/P1 直接拦截、P3 高置信度自动放行、P2 或置信度不足 / 超时降级转人工。人工处置需先领取；驳回 / 删除 / 禁言须填 ≥10 字理由；删除、禁言为不可逆动作须二次确认；批量处置按批次 5 分钟内可撤销。</p>' +
      '<div class="toolbar">' +
      '<label class="field"><span>状态</span><select id="qStatus" class="select select--sm">' +
      statusOptions.map(function (s) { return '<option value="' + s + '"' + (q.status === s ? ' selected' : '') + '>' + STATUS_LABEL[s] + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>风险等级</span><select id="qRisk" class="select select--sm">' +
      '<option value="">全部</option>' +
      ['P0', 'P1', 'P2', 'P3'].map(function (r) { return '<option value="' + r + '"' + (q.risk === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field field--grow"><span>AI 标签（模糊匹配）</span><input id="qLabel" class="input input--sm" list="labelOptions" maxlength="40" placeholder="例如：广告引流" value="' + esc(q.label) + '"></label>' +
      '<datalist id="labelOptions">' + KNOWN_LABELS.map(function (l) { return '<option value="' + l + '">'; }).join('') + '</datalist>' +
      '<button type="button" class="btn btn--primary btn--sm" id="qSearch">查询</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" id="qReset">重置</button>' +
      '</div>' +
      '<div class="batchbar">' +
      '<span class="batchbar__picked" id="pickedCount">已选 0 条</span>' +
      '<label class="field"><span>批量动作</span><select id="batchAction" class="select select--sm">' +
      '<option value="PASS">通过</option><option value="REJECT">驳回</option><option value="DELETE">删除</option><option value="BAN">禁言建议</option>' +
      '</select></label>' +
      '<label class="field field--grow"><span>批量理由（非「通过」须 ≥10 字）</span><input id="batchReason" class="input input--sm" maxlength="500" placeholder="例如：正文含联系方式引流，违反社区广告规范"></label>' +
      '<label class="check"><input type="checkbox" id="batchConfirm"> 二次确认（5 分钟内可撤销）</label>' +
      '<button type="button" class="btn btn--primary btn--sm" id="batchBtn" disabled>批量处置</button>' +
      '</div>';

    if (q.batch) {
      var b = q.batch;
      var fails = (b.items || []).filter(function (it) { return !it.success; });
      html += '<div class="notice notice--ok batchresult"><div><strong>批次 <span class="mono">' + esc(b.batchNo) + '</span> 处置结果：</strong>' +
        '成功 ' + b.successCount + ' / 共 ' + b.total + (b.failureCount ? '，失败 ' + b.failureCount : '') +
        (fails.length ? '<ul class="batchresult__items">' + fails.map(function (it) {
          return '<li>任务 #' + esc(it.taskId) + '：' + esc(it.message || '失败') + '</li>';
        }).join('') + '</ul>' : '') +
        '<span class="muted"> · 撤销窗口 5 分钟，仅提交人（' + esc(me ? me.name : '') + '）可撤销</span></div>' +
        (b.successCount > 0 ? '<button type="button" class="btn btn--ghost btn--sm" id="batchRevoke" data-batch="' + esc(b.batchNo) + '">撤销本批次</button>' : '') +
        '</div>';
    }
    if (q.batchMsg) {
      html += '<div class="notice ' + (q.batchMsg.type === 'ok' ? 'notice--ok' : 'notice--warn') + '"><div>' + esc(q.batchMsg.text) + '</div></div>';
    }

    if (q.loading) {
      html += loadingHtml('正在加载待审队列…');
    } else if (q.error) {
      html += errorNotice(q.error, q.error.status === 401 ? '请先在右上角选择审核员账号（2001～2005）。' : '');
    } else if (!q.data || !q.data.items.length) {
      html += '<div class="empty">当前筛选条件下没有任务。<br>可切换状态为「已处置」查看自动放行 / 拦截结果，或到「送审接入」推送一条测试内容。</div>';
    } else {
      html += '<div class="tablewrap"><table class="table"><thead><tr>' +
        '<th style="width:30px"><input type="checkbox" id="qSelectAll" aria-label="全选本页"></th>' +
        '<th>任务 / 帖子</th><th>风险等级</th><th>状态</th><th>AI 初审结论</th><th>领取人</th><th>处置截止</th><th>操作</th>' +
        '</tr></thead><tbody>' +
        q.data.items.map(function (t) {
          return '<tr>' +
            '<td><input type="checkbox" class="rowcheck" data-id="' + t.taskId + '" aria-label="选择任务 ' + t.taskId + '"></td>' +
            '<td><div class="table__main">#' + esc(t.taskId) + '</div><div class="table__sub">帖子 #' + esc(t.postId) + ' · 版本 v' + esc(t.contentVersion) + ' · 建 ' + esc(fmtShort(t.createdAt)) + '</div></td>' +
            '<td>' + riskBadge(t.riskLevel) + (t.escalated ? ' <span class="badge risk-P1">超时升级</span>' : '') + '</td>' +
            '<td>' + statusBadge(t.status) + '</td>' +
            '<td>' + taskVerdictBadge(t) + (t.fallbackReason ? '<div class="table__sub table__clip" title="' + esc(t.fallbackReason) + '">' + esc(t.fallbackReason) + '</div>' : '') + '</td>' +
            '<td class="nowrap">' + (t.assigneeId ? '审核员 #' + esc(t.assigneeId) : '<span class="muted">未领取</span>') + '</td>' +
            '<td class="nowrap num">' + slaCell(t) + '</td>' +
            '<td><button type="button" class="btn btn--ghost btn--sm" data-detail="' + t.taskId + '">详情</button></td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>' + pagerHtml(q.data.total, q.page, q.size);
    }

    panel.innerHTML = html;
    bindQueue();
    updateCountdowns();
  }

  function updatePickedUI() {
    var q = state.queue;
    var el = $('#pickedCount');
    if (el) el.textContent = '已选 ' + q.selected.length + ' 条';
    var btn = $('#batchBtn');
    if (btn) btn.disabled = q.selected.length === 0;
    var all = $('#qSelectAll');
    if (all && q.data && q.data.items) {
      all.checked = q.data.items.length > 0 && q.selected.length === q.data.items.length;
      all.indeterminate = q.selected.length > 0 && q.selected.length < q.data.items.length;
    }
    $$('.rowcheck').forEach(function (cb) { cb.checked = q.selected.indexOf(Number(cb.dataset.id)) >= 0; });
  }

  function bindQueue() {
    var q = state.queue;
    var panel = $('#panel');

    function bindPager(loader) {
      var el = $('.pager', panel);
      if (!el) return;
      el.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-page]');
        if (!btn || btn.disabled) return;
        if (btn.dataset.page === 'prev' && q.page > 1) q.page--;
        if (btn.dataset.page === 'next') q.page++;
        loader();
      });
    }

    var searchBtn = $('#qSearch', panel);
    if (searchBtn) {
      searchBtn.addEventListener('click', function () {
        q.status = $('#qStatus', panel).value;
        q.risk = $('#qRisk', panel).value;
        q.label = $('#qLabel', panel).value;
        q.page = 1;
        loadQueue();
      });
    }
    var labelInput = $('#qLabel', panel);
    if (labelInput) {
      labelInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (searchBtn) searchBtn.click(); }
      });
    }
    var resetBtn = $('#qReset', panel);
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        q.status = 'PENDING_MANUAL'; q.risk = ''; q.label = ''; q.page = 1; q.batch = null; q.batchMsg = null;
        loadQueue();
      });
    }
    var selectAll = $('#qSelectAll', panel);
    if (selectAll) {
      selectAll.addEventListener('change', function () {
        if (!q.data || !q.data.items) return;
        q.selected = selectAll.checked ? q.data.items.map(function (t) { return t.taskId; }) : [];
        updatePickedUI();
      });
    }
    $$('.rowcheck', panel).forEach(function (cb) {
      cb.addEventListener('change', function () {
        var id = Number(cb.dataset.id);
        var idx = q.selected.indexOf(id);
        if (cb.checked && idx < 0) q.selected.push(id);
        if (!cb.checked && idx >= 0) q.selected.splice(idx, 1);
        updatePickedUI();
      });
    });
    $$('[data-detail]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () { openDetail(Number(btn.dataset.detail)); });
    });
    var batchBtn = $('#batchBtn', panel);
    if (batchBtn) {
      batchBtn.addEventListener('click', function () {
        if (!q.selected.length) { toast('请先勾选要处置的任务', 'warn'); return; }
        var action = $('#batchAction', panel).value;
        var reason = $('#batchReason', panel).value.trim();
        var confirmed = $('#batchConfirm', panel).checked;
        if (action !== 'PASS' && Array.from(reason).length < 10) {
          toast('批量' + ACTION_LABEL[action] + '须填写不少于 10 个字的理由（当前 ' + Array.from(reason).length + ' 字）', 'warn');
          return;
        }
        if (!confirmed) { toast('批量处置需勾选「二次确认」后再提交', 'warn'); return; }
        var ids = q.selected.slice();
        batchBtn.disabled = true;
        api('POST', '/review/batch-actions', { taskIds: ids, action: action, reason: reason, confirmed: true }).then(function (res) {
          q.batch = res;
          q.batchMsg = null;
          q.selected = [];
          toast('批次 ' + res.batchNo + ' 完成：成功 ' + res.successCount + ' / ' + res.total, res.failureCount ? 'warn' : 'ok');
          return Promise.all([loadQueue(), loadStats()]);
        }, function (e) {
          toast(e.message, 'error');
          batchBtn.disabled = false;
        });
      });
    }
    var revokeBtn = $('#batchRevoke', panel);
    if (revokeBtn) {
      revokeBtn.addEventListener('click', function () {
        var batchNo = revokeBtn.dataset.batch;
        revokeBtn.disabled = true;
        api('POST', '/review/batches/' + encodeURIComponent(batchNo) + '/revoke').then(function (res) {
          var failText = (res.failures && res.failures.length)
            ? '；失败 ' + res.failures.length + ' 条（' + res.failures.map(function (f) { return '#' + f.taskId + ' ' + f.reason; }).join('；') + '）'
            : '';
          var msg = '批次 ' + res.batchNo + ' 已撤销 ' + res.revokedCount + ' / ' + res.total + ' 条，任务恢复为待人工复审' + failText;
          q.batchMsg = { type: res.failureCount ? 'warn' : 'ok', text: msg };
          q.batch = null;
          toast('已撤销 ' + res.revokedCount + ' 条', res.failureCount ? 'warn' : 'ok');
          return Promise.all([loadQueue(), loadStats()]);
        }, function (e) {
          toast(e.message, 'error');
          revokeBtn.disabled = false;
        });
      });
    }
    bindPager(loadQueue);
    updatePickedUI();
  }

  // ============================================================
  // 二、任务详情抽屉
  // ============================================================
  function openDetail(taskId) {
    state.detail = null;
    state.detailError = null;
    $('#drawer').hidden = false;
    document.body.classList.add('is-locked');
    $('#drawerPanel').innerHTML = loadingHtml('正在加载任务详情…');
    reloadDetail(taskId);
  }

  function closeDrawer() {
    state.detail = null;
    state.detailError = null;
    $('#drawer').hidden = true;
    document.body.classList.remove('is-locked');
  }

  function reloadDetail(taskId) {
    return api('GET', '/review/tasks/' + taskId).then(function (data) {
      state.detail = data;
      state.detailError = null;
    }, function (e) {
      state.detail = null;
      state.detailError = e;
    }).then(renderDetail);
  }

  function afterDetailMutation(taskId) {
    return reloadDetail(taskId).then(function () {
      return Promise.all([loadQueue(), loadStats()]);
    });
  }

  function detailActionBox(d) {
    var task = d.task;
    var me = state.me;
    var isMine = me && task.assigneeId != null && Number(task.assigneeId) === Number(me.reviewerId);
    if (task.status === 'PENDING_MANUAL') {
      var canClaim = !!task.claimable;
      return '<div class="actionbox"><h3>人工复审 · 领取任务</h3>' +
        '<div class="actionbox__row"><button type="button" class="btn btn--primary" id="dClaim"' + (canClaim ? '' : ' disabled') + '>领取任务（版本 v' + d.version + '）</button></div>' +
        '<p class="actionbox__hint">' + (canClaim
          ? '领取后任务从「待人工复审」进入「人工复审中」并绑定你为唯一领取人；若当前角色不在该风险等级的队列范围（初审审核员仅 P2/P3），服务端会拒绝。'
          : '任务当前不可领取（已被领取或状态已变化），请刷新。') + '</p>' +
        '<div class="actionbox__error" id="dError" hidden></div></div>';
    }
    if (task.status === 'IN_REVIEW') {
      if (!isMine) {
        return '<div class="notice notice--info"><div>任务已由审核员 #' + esc(task.assigneeId) + ' 领取，仅领取人可提交处置。可切换右上角身份后操作，或等待对方处理。</div></div>';
      }
      var risk = task.riskLevel || 'P2';
      var allowed = ALLOWED_ACTIONS[risk] || ['PASS', 'REJECT'];
      return '<div class="actionbox"><h3>人工复审 · 提交处置</h3>' +
        '<div class="actionbox__row">' +
        '<label class="field"><span>处置动作（' + esc(risk) + ' 允许：' + allowed.map(function (a) { return ACTION_LABEL[a]; }).join(' / ') + '）</span>' +
        '<select id="dAction" class="select">' + allowed.map(function (a) {
          return '<option value="' + a + '">' + ACTION_LABEL[a] + '（' + a + '）</option>';
        }).join('') + '</select></label>' +
        '<label class="check" id="dConfirmWrap" hidden><input type="checkbox" id="dConfirm"> 不可逆操作二次确认</label>' +
        '</div>' +
        '<label class="field"><span>处置理由（驳回 / 删除 / 禁言须 ≥10 字；通过可留空）</span>' +
        '<textarea id="dReason" class="textarea" maxlength="500" placeholder="写明违规事实与处置依据，至少 10 个字"></textarea></label>' +
        '<div class="actionbox__row" style="margin-top:9px"><button type="button" class="btn btn--primary" id="dSubmit">提交处置（版本 v' + d.version + '）</button></div>' +
        '<p class="actionbox__hint">提交后任务转为 RESOLVED，帖子可见性按动作更新（通过恢复公开；删除 / 禁言保持隐藏），同时写入处置记录、审计日志与主系统事件。</p>' +
        '<div class="actionbox__error" id="dError" hidden></div></div>';
    }
    if (task.status === 'RESOLVED') {
      return '<div class="notice notice--ok"><div><strong>已处置：</strong>' + (task.aiVerdict ? 'AI 判定 ' + esc(VERDICT_LABEL[task.aiVerdict] || task.aiVerdict) : '人工处置') +
        '。作者可在 7 日内申诉；申诉受理与终审请到「申诉复核」分区处理。</div></div>';
    }
    if (task.status === 'APPEALING') {
      return '<div class="notice notice--info"><div>任务处于申诉复核中，终审请到「申诉复核」分区处理。</div></div>';
    }
    if (task.status === 'FINAL' || task.status === 'ARCHIVED') {
      return '<div class="notice"><div>任务已' + (task.status === 'FINAL' ? '终审' : '归档') + '，为终态记录，不可再处置或申诉。</div></div>';
    }
    return '<div class="notice"><div>当前状态：' + esc(STATUS_LABEL[task.status] || task.status) + '，暂无可用人工动作。</div></div>';
  }

  function renderDetail() {
    var panel = $('#drawerPanel');
    if (state.detailError) {
      panel.innerHTML = '<div class="drawer__head"><h2>任务详情</h2><button type="button" class="drawer__close" data-drawer-close aria-label="关闭">×</button></div>' +
        '<div class="drawer__body">' + errorNotice(state.detailError, '可从队列重新打开该任务。') + '</div>';
      return;
    }
    var d = state.detail;
    if (!d) { panel.innerHTML = loadingHtml('正在加载任务详情…'); return; }
    var task = d.task;
    var post = d.post || {};
    var ai = d.aiResult;
    var snap = d.snapshot;
    var records = d.records || [];

    var html = '<div class="drawer__head">' +
      '<h2>任务 #' + esc(task.taskId) + '</h2>' + riskBadge(task.riskLevel) + statusBadge(task.status) +
      (task.escalated ? '<span class="badge risk-P1">超时升级</span>' : '') +
      '<button type="button" class="drawer__close" data-drawer-close aria-label="关闭">×</button>' +
      '</div><div class="drawer__body">' + detailActionBox(d);

    html += '<div class="card"><h3 class="card__title">帖子内容（版本 v' + esc(post.contentVersion != null ? post.contentVersion : task.contentVersion) + '）</h3>' +
      '<div class="contentbox">' + highlightContent(post.content, ai ? ai.hitRules : null) + '</div>' +
      (ai && ai.hitRules && ai.hitRules.length ? '<div class="muted" style="font-size:11.5px;margin-top:6px">黄色高亮为 AI 命中规则命中的原文片段</div>' : '') +
      '<div class="kv" style="margin-top:10px">' +
      '<div class="kv__item"><b>帖子 ID</b><span>#' + esc(post.postId) + '</span></div>' +
      '<div class="kv__item"><b>作者 ID</b><span>' + esc(post.authorId) + '</span></div>' +
      '<div class="kv__item"><b>内容类型</b><span>' + esc(post.contentType || '—') + '</span></div>' +
      '<div class="kv__item"><b>发布时间</b><span>' + esc(fmtTime(post.publishTime)) + '</span></div>' +
      '<div class="kv__item"><b>当前可见性</b><span>' + (post.visible ? '<span class="badge v-PASS">公开可见</span>' : '<span class="badge st-ARCHIVED">不公开</span>') + '</span></div>' +
      '</div></div>';

    html += '<div class="card"><h3 class="card__title">任务与时限</h3><div class="kv">' +
      '<div class="kv__item"><b>状态</b><span>' + esc(STATUS_LABEL[task.status] || task.status) + '（' + esc(task.status) + '）</span></div>' +
      '<div class="kv__item"><b>风险等级</b><span>' + esc(task.riskLevel || '未评级') + '</span></div>' +
      '<div class="kv__item"><b>领取人</b><span>' + (task.assigneeId ? '审核员 #' + esc(task.assigneeId) : '未领取') + '</span></div>' +
      '<div class="kv__item"><b>处置截止</b><span>' + esc(fmtTime(task.deadline)) + '</span></div>' +
      '<div class="kv__item"><b>创建时间</b><span>' + esc(fmtTime(task.createdAt)) + '</span></div>' +
      '<div class="kv__item"><b>乐观锁版本</b><span>v' + esc(d.version) + '</span></div>' +
      '</div>' + (task.fallbackReason ? '<div class="notice" style="margin:10px 0 0"><div><strong>AI 初审备注：</strong>' + esc(task.fallbackReason) + '</div></div>' : '') + '</div>';

    if (ai) {
      var labels = ai.labels || [];
      var hitRules = ai.hitRules || [];
      html += '<div class="card"><h3 class="card__title">AI 初审结果</h3><div class="kv">' +
        '<div class="kv__item"><b>模型版本</b><span class="mono">' + esc(ai.modelVersion || '—') + '</span></div>' +
        '<div class="kv__item"><b>推理引擎</b><span>' + esc(engineLabel(ai.engine)) + '</span></div>' +
        '<div class="kv__item"><b>置信度</b><span>' + (ai.confidence == null ? '—' : esc(Number(ai.confidence).toFixed(2))) + '</span></div>' +
        '<div class="kv__item"><b>结果 ID</b><span>#' + esc(ai.resultId) + '</span></div>' +
        '</div>' +
        '<div style="margin-top:9px"><b style="font-size:11px;color:var(--text-3);font-weight:500">命中违规标签（' + labels.length + '）</b>' +
        (labels.length ? '<div class="chiprow">' + labels.map(function (l) {
          return '<span class="labelchip" title="' + esc((l.lawBasis || '') + ' · ' + (l.category || '')) + '">' + esc(l.name) +
            ' <small>' + esc(l.severity || '') + ' · ' + esc(l.category || '') + '</small></span>';
        }).join('') + '</div>' : '<div class="muted" style="font-size:12.5px;margin-top:3px">无</div>') + '</div>' +
        '<div style="margin-top:9px"><b style="font-size:11px;color:var(--text-3);font-weight:500">命中规则（' + hitRules.length + '）</b>' +
        (hitRules.length ? '<div class="chiprow">' + hitRules.map(function (r) { return '<span class="labelchip mono">' + esc(r) + '</span>'; }).join('') + '</div>'
          : '<div class="muted" style="font-size:12.5px;margin-top:3px">无</div>') + '</div>' +
        '</div>';
    } else {
      html += '<div class="card"><h3 class="card__title">AI 初审结果</h3><div class="muted" style="font-size:12.5px">无 AI 结果（模型超时或不可用，已按降级策略转人工复核）</div></div>';
    }

    html += '<div class="card"><h3 class="card__title">证据快照</h3>' +
      (snap ? '<div class="kv">' +
        '<div class="kv__item"><b>证据 ID</b><span>#' + esc(snap.evidenceId) + '</span></div>' +
        '<div class="kv__item"><b>采集时间</b><span>' + esc(fmtTime(snap.captureAt)) + '</span></div>' +
        '</div>' +
        '<div style="margin-top:8px"><b style="font-size:11px;color:var(--text-3);font-weight:500">内容哈希</b><div class="hashline">' + esc(snap.contentHash) + '</div></div>' +
        '<div style="margin-top:6px"><b style="font-size:11px;color:var(--text-3);font-weight:500">存储键</b><div class="hashline">' + esc(snap.storageKey) + '</div></div>'
        : '<div class="muted" style="font-size:12.5px">无快照记录</div>') + '</div>';

    html += '<div class="card"><h3 class="card__title">处置记录（' + records.length + '）</h3>' +
      (records.length ? '<div class="timeline">' + records.map(function (r) {
        return '<div class="timeline__item' + (r.revoked ? ' timeline__item--revoked' : '') + '">' +
          '<div class="timeline__head"><strong>' + esc(r.actionLabel || ACTION_LABEL[r.action] || r.action) + '</strong>' +
          '<span class="badge">#' + esc(r.recordId) + '</span>' +
          '<span class="muted" style="font-size:11.5px">审核员 #' + esc(r.reviewerId) + ' · ' + esc(fmtTime(r.submitTime)) + '</span>' +
          (r.revoked ? '<span class="badge badge--overdue">已撤销</span>' : '') +
          (!r.submitted ? '<span class="badge">未提交</span>' : '') + '</div>' +
          (r.reason ? '<div class="timeline__reason">' + esc(r.reason) + '</div>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="muted" style="font-size:12.5px">尚无人工处置记录</div>') + '</div>';

    html += '</div>';
    panel.innerHTML = html;
    bindDetail(d);
  }

  function showDetailError(msg) {
    var el = $('#dError');
    if (el) { el.textContent = msg; el.hidden = false; }
    if (msg) toast(msg, 'warn');
  }

  function bindDetail(d) {
    var task = d.task;
    var claimBtn = $('#dClaim');
    if (claimBtn) {
      claimBtn.addEventListener('click', function () {
        claimBtn.disabled = true;
        api('POST', '/review/tasks/' + task.taskId + '/claim', { expectedVersion: d.version }).then(function (res) {
          toast('已领取任务 #' + task.taskId + '，状态 ' + res.status + '（版本 v' + res.lockVersion + '）', 'ok');
          return afterDetailMutation(task.taskId);
        }, function (e) {
          toast(e.message, 'error');
          if (e.status === 409) afterDetailMutation(task.taskId);
          else claimBtn.disabled = false;
        });
      });
    }
    var actionSel = $('#dAction');
    var confirmWrap = $('#dConfirmWrap');
    var confirmBox = $('#dConfirm');
    function syncConfirm() {
      if (!actionSel || !confirmWrap) return;
      var irreversible = actionSel.value === 'DELETE' || actionSel.value === 'BAN';
      confirmWrap.hidden = !irreversible;
      if (!irreversible && confirmBox) confirmBox.checked = false;
    }
    if (actionSel) actionSel.addEventListener('change', syncConfirm);
    syncConfirm();

    var submitBtn = $('#dSubmit');
    if (submitBtn) {
      submitBtn.addEventListener('click', function () {
        var action = actionSel.value;
        var reason = $('#dReason').value.trim();
        var len = Array.from(reason).length;
        if (action !== 'PASS' && len < 10) {
          showDetailError('处置理由不少于 10 个字（当前 ' + len + ' 字）');
          return;
        }
        if ((action === 'DELETE' || action === 'BAN') && !(confirmBox && confirmBox.checked)) {
          showDetailError('「' + ACTION_LABEL[action] + '」为不可逆操作，请勾选二次确认');
          return;
        }
        submitBtn.disabled = true;
        api('POST', '/review/tasks/' + task.taskId + '/actions', {
          action: action, reason: reason, expectedVersion: d.version
        }).then(function (res) {
          toast('已提交处置：' + (res.actionLabel || ACTION_LABEL[action]) + '，记录 #' + res.recordId + '，任务状态 ' + res.status, 'ok');
          return afterDetailMutation(task.taskId);
        }, function (e) {
          toast(e.message, 'error');
          if (e.status === 409) afterDetailMutation(task.taskId);
          else {
            showDetailError(e.message);
            submitBtn.disabled = false;
          }
        });
      });
    }
  }

  // ============================================================
  // 三、申诉复核
  // ============================================================
  function loadAppeals() {
    var a = state.appeals;
    a.loading = true;
    a.error = null;
    renderAppeals();
    var params = new URLSearchParams();
    if (a.status) params.set('status', a.status);
    if (a.overdue) params.set('overdue', 'true');
    params.set('page', String(a.page));
    params.set('size', String(a.size));
    return api('GET', '/appeals?' + params.toString()).then(function (data) {
      a.data = data;
      a.error = null;
      var pages = Math.max(1, Math.ceil(data.total / a.size));
      if (a.page > pages) { a.page = pages; return loadAppeals(); }
    }, function (e) {
      a.data = null;
      a.error = e;
    }).then(function () {
      a.loading = false;
      if (state.tab === 'appeals') renderAppeals();
    });
  }

  function appealActionsHtml(ap) {
    var me = state.me;
    var id = ap.appealId;
    if (ap.status === 'SUBMITTED') {
      return '<div class="appealcard__actions">' +
        '<button type="button" class="btn btn--primary btn--sm" data-claim-appeal="' + id + '">受理申诉</button>' +
        '<span class="muted" style="font-size:11.5px;line-height:1.6">仅复核审核员可受理（李静 2003 / 周航 2004）；若当前身份就是原审核员 #' + esc(ap.originalReviewerId) + '，服务端将返回 403 回避。</span>' +
        '</div>';
    }
    if (ap.status === 'REVIEWING') {
      var mine = me && ap.handlerId != null && Number(ap.handlerId) === Number(me.reviewerId);
      if (!mine) {
        return '<div class="notice" style="margin:0"><div>复核中：当前复核人 #' + esc(ap.handlerId) + '。仅当前复核人可要求补充材料或提交终审。</div></div>';
      }
      return '<div class="appealcard__actions">' +
        '<label class="field"><span>终审结论</span><select class="select select--sm" data-conclusion="' + id + '">' +
        CONCLUSIONS.map(function (c) { return '<option value="' + c[0] + '">' + c[1] + '（' + c[0] + '）</option>'; }).join('') +
        '</select></label>' +
        '<label class="field" style="flex:2 1 230px"><span>依据条款（改判必填，≤500 字）</span><input class="input input--sm" data-law="' + id + '" maxlength="500" placeholder="例如：《校园社区公约》第 3.2 条 不实信息"></label>' +
        '<label class="check"><input type="checkbox" data-confirm-appeal="' + id + '"> 改判删除二次确认</label>' +
        '<button type="button" class="btn btn--primary btn--sm" data-finalize="' + id + '">提交终审</button>' +
        '</div>' +
        '<div class="appealcard__actions" style="border-top:0;padding-top:6px">' +
        '<label class="field" style="flex:1 1 230px"><span>材料不足：要求补充说明（48 小时）</span><input class="input input--sm" data-supp-note="' + id + '" maxlength="500" placeholder="说明需要作者补充的材料"></label>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-supplement="' + id + '">要求补充</button>' +
        '</div>';
    }
    if (ap.status === 'SUPPLEMENT_REQUIRED') {
      return '<div class="notice notice--warn" style="margin:0"><div>已要求作者补充材料，等待补交（48 小时）。当前状态无可提交的终审动作。</div></div>';
    }
    return '<div class="appealcard__done">终审结论：' + esc(ap.statusLabel || APPEAL_STATUS_LABEL[ap.status] || ap.status) +
      (ap.lawBasis ? ' · 依据：' + esc(ap.lawBasis) : '') + '</div>';
  }

  function renderAppeals() {
    var panel = $('#panel');
    var a = state.appeals;
    var me = state.me;
    var html = '<div class="panel__head"><h2>申诉复核</h2>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      (me && me.role === 'SENIOR_REVIEWER' ? '<span class="badge ap-REVIEWING">复核审核员可受理与终审</span>' : '<span class="badge">仅复核审核员可受理 / 终审</span>') +
      '<button type="button" class="btn btn--ghost btn--sm" id="apToggleCreate">' + (a.showCreate ? '收起申诉表单' : '发起申诉（作者侧）') + '</button>' +
      '</div></div>' +
      '<p class="panel__note">作者对已处置内容可在 7 日内申诉；复核审核员受理后须在 24 小时内终审（超时标红）。原审核员须回避，不得受理本人处置过的申诉；改判必须填写依据条款；改判为「删除」须二次确认。</p>';

    if (a.showCreate) {
      html += '<div class="card" style="margin-bottom:12px;background:var(--info-soft);border-color:var(--info-line)">' +
        '<h3 class="card__title" style="color:#234b85">作者发起申诉 · POST /api/v1/appeals</h3>' +
        '<form id="appealCreateForm" class="inlineform">' +
        '<label class="field"><span>帖子 ID（postId）</span><input id="apPostId" class="input input--sm" type="number" min="1" required placeholder="如 100001"></label>' +
        '<label class="field"><span>申请人 ID（X-User-Id）</span><input id="apApplicant" class="input input--sm" type="number" min="1" required value="3001"></label>' +
        '<label class="field" style="flex:1 1 240px"><span>申诉理由（必填，≤1000 字）</span><input id="apReason" class="input input--sm" maxlength="1000" required placeholder="例如：该内容为正常学习资料分享，并非广告引流"></label>' +
        '<button type="submit" class="btn btn--primary btn--sm">提交申诉</button>' +
        '</form>' +
        (a.createMsg ? '<div class="notice ' + (a.createMsg.type === 'ok' ? 'notice--ok' : a.createMsg.type === 'warn' ? 'notice--warn' : 'notice--danger') + '" style="margin:10px 0 0"><div>' + esc(a.createMsg.text) + '</div></div>' : '') +
        '</div>';
    }

    html += '<div class="toolbar">' +
      '<label class="field"><span>申诉状态</span><select id="apStatus" class="select select--sm">' +
      '<option value="">全部</option>' +
      Object.keys(APPEAL_STATUS_LABEL).map(function (s) {
        return '<option value="' + s + '"' + (a.status === s ? ' selected' : '') + '>' + APPEAL_STATUS_LABEL[s] + '（' + s + '）</option>';
      }).join('') +
      '</select></label>' +
      '<label class="check" style="padding-bottom:7px"><input type="checkbox" id="apOverdue"' + (a.overdue ? ' checked' : '') + '> 仅看超期（超 24h 未终审）</label>' +
      '<button type="button" class="btn btn--primary btn--sm" id="apSearch">查询</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" id="apReset">重置</button>' +
      '</div>';

    if (a.loading) {
      html += loadingHtml('正在加载申诉单…');
    } else if (a.error) {
      html += errorNotice(a.error, a.error.status === 401 ? '请先选择审核员账号。' : '');
    } else if (!a.data || !a.data.items.length) {
      html += '<div class="empty">当前筛选条件下没有申诉单。<br>可在「待审队列」处置一条内容后，用「发起申诉（作者侧）」填入对应帖子 ID 体验申诉复核全流程。</div>';
    } else {
      html += '<div class="appeals">' + a.data.items.map(function (ap) {
        return '<article class="appealcard' + (ap.overdue ? ' appealcard--overdue' : '') + '">' +
          '<div class="appealcard__head">' +
          '<span class="appealcard__id">申诉单 #' + esc(ap.appealId) + '</span>' +
          appealStatusBadge(ap) +
          (ap.overdue ? '<span class="badge badge--overdue">已超 24h 受理期</span>' : '') +
          '<span class="muted" style="margin-left:auto;font-size:11.5px">帖子 #' + esc(ap.postId) + ' · 任务 #' + esc(ap.taskId) + '</span>' +
          '</div>' +
          '<div class="appealcard__meta">' +
          '<div><b>原审核员</b>' + (ap.originalReviewerId != null ? '#' + esc(ap.originalReviewerId) : '—') + '</div>' +
          '<div><b>原处置记录</b>#' + esc(ap.originalRecordId != null ? ap.originalRecordId : '—') + '</div>' +
          '<div><b>提交时间</b>' + esc(fmtTime(ap.submitTime)) + '</div>' +
          '<div><b>受理截止</b>' + esc(fmtTime(ap.acceptDeadline)) + '</div>' +
          '<div><b>复核人</b>' + (ap.handlerId ? '审核员 #' + esc(ap.handlerId) : '待受理') + '</div>' +
          (ap.lawBasis ? '<div><b>依据条款</b>' + esc(ap.lawBasis) + '</div>' : '') +
          '</div>' +
          '<div class="appealcard__quote"><span>申诉理由</span>' + esc(ap.reason || '—') + '</div>' +
          (ap.supplementNote ? '<div class="appealcard__quote"><span>要求补充说明</span>' + esc(ap.supplementNote) + '</div>' : '') +
          appealActionsHtml(ap) +
          '</article>';
      }).join('') + '</div>' + pagerHtml(a.data.total, a.page, a.size);
    }

    panel.innerHTML = html;
    bindAppeals();
  }

  function bindAppeals() {
    var a = state.appeals;
    var panel = $('#panel');
    var toggle = $('#apToggleCreate', panel);
    if (toggle) {
      toggle.addEventListener('click', function () {
        a.showCreate = !a.showCreate;
        if (!a.showCreate) a.createMsg = null;
        renderAppeals();
      });
    }
    var form = $('#appealCreateForm', panel);
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var postId = Number($('#apPostId').value);
        var applicant = String($('#apApplicant').value || '').trim();
        var reason = $('#apReason').value.trim();
        if (!postId || postId < 1) { toast('请填写正确的帖子 ID', 'warn'); return; }
        if (!applicant) { toast('请填写申请人 ID（作为 X-User-Id）', 'warn'); return; }
        if (!reason) { toast('请填写申诉理由', 'warn'); return; }
        api('POST', '/appeals', { postId: postId, reason: reason }, { user: applicant }).then(function (res) {
          a.createMsg = {
            type: res.duplicate ? 'warn' : 'ok',
            text: res.duplicate
              ? '已存在待处理 / 已处理的申诉单 #' + res.appealId + '（幂等返回，状态：' + (res.statusLabel || res.status) + '），未重复创建。'
              : '申诉单 #' + res.appealId + ' 已创建（' + (res.statusLabel || res.status) + '），受理截止 ' + fmtTime(res.acceptDeadline) + '。'
          };
          toast(a.createMsg.text, res.duplicate ? 'warn' : 'ok');
          return Promise.all([loadAppeals(), loadStats(), loadQueue()]);
        }, function (err) {
          a.createMsg = { type: 'danger', text: '发起申诉失败（HTTP ' + (err.status || '?') + '）：' + err.message };
          toast(err.message, 'error');
          renderAppeals();
        });
      });
    }
    var search = $('#apSearch', panel);
    if (search) {
      search.addEventListener('click', function () {
        a.status = $('#apStatus', panel).value;
        a.overdue = $('#apOverdue', panel).checked;
        a.page = 1;
        loadAppeals();
      });
    }
    var reset = $('#apReset', panel);
    if (reset) {
      reset.addEventListener('click', function () {
        a.status = ''; a.overdue = false; a.page = 1;
        loadAppeals();
      });
    }
    var pager = $('.pager', panel);
    if (pager) {
      pager.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-page]');
        if (!btn || btn.disabled) return;
        if (btn.dataset.page === 'prev' && a.page > 1) a.page--;
        if (btn.dataset.page === 'next') a.page++;
        loadAppeals();
      });
    }
    $$('[data-claim-appeal]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.claimAppeal;
        btn.disabled = true;
        api('POST', '/appeals/' + id + '/claim').then(function (res) {
          toast('已受理申诉单 #' + id + '，状态 ' + (res.statusLabel || res.status), 'ok');
          return Promise.all([loadAppeals(), loadStats(), loadQueue()]);
        }, function (e) {
          toast(e.message, 'error');
          btn.disabled = false;
        });
      });
    });
    $$('[data-supplement]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.supplement;
        var input = panel.querySelector('[data-supp-note="' + id + '"]');
        var note = input ? input.value.trim() : '';
        if (!note) { toast('请填写要求补充的说明', 'warn'); return; }
        btn.disabled = true;
        api('POST', '/appeals/' + id + '/supplement', { note: note }).then(function (res) {
          toast('已要求作者补充材料（申诉单 #' + id + ' → ' + (res.statusLabel || res.status) + '）', 'ok');
          return Promise.all([loadAppeals(), loadStats()]);
        }, function (e) {
          toast(e.message, 'error');
          btn.disabled = false;
        });
      });
    });
    $$('[data-finalize]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.finalize;
        var sel = panel.querySelector('[data-conclusion="' + id + '"]');
        var lawInput = panel.querySelector('[data-law="' + id + '"]');
        var confirm = panel.querySelector('[data-confirm-appeal="' + id + '"]');
        var conclusion = sel ? sel.value : '';
        var lawBasis = lawInput ? lawInput.value.trim() : '';
        var changed = conclusion === 'DOWNGRADED' || conclusion === 'REVOKED' || conclusion === 'UPGRADED_DELETE';
        if (changed && !lawBasis) { toast('改判（' + APPEAL_STATUS_LABEL[conclusion] + '）必须填写依据条款', 'warn'); return; }
        if (conclusion === 'UPGRADED_DELETE' && !(confirm && confirm.checked)) { toast('改判删除须勾选二次确认', 'warn'); return; }
        btn.disabled = true;
        api('POST', '/appeals/' + id + '/finalize', { conclusion: conclusion, lawBasis: lawBasis }).then(function (res) {
          toast('终审完成：申诉单 #' + id + ' → ' + (res.statusLabel || APPEAL_STATUS_LABEL[res.status] || res.status), 'ok');
          return Promise.all([loadAppeals(), loadStats(), loadQueue()]);
        }, function (e) {
          toast(e.message, 'error');
          btn.disabled = false;
        });
      });
    });
  }

  // ============================================================
  // 四、审计日志
  // ============================================================
  function loadAudit() {
    var a = state.audit;
    a.loading = true;
    a.error = null;
    renderAudit();
    var params = new URLSearchParams();
    if (a.taskId) params.set('taskId', String(a.taskId));
    params.set('page', String(a.page));
    params.set('size', String(a.size));
    var logsReq = api('GET', '/audit/logs?' + params.toString());
    return logsReq.then(function (data) {
      return api('GET', '/audit/verify').then(function (verify) {
        a.data = data;
        a.verify = verify;
        a.error = null;
      }, function (ve) {
        a.data = data;
        a.verify = null;
        a.error = ve;
      });
    }, function (e) {
      a.data = null;
      a.verify = null;
      a.error = e;
    }).then(function () {
      a.loading = false;
      if (state.tab === 'audit') renderAudit();
    });
  }

  function renderAudit() {
    var panel = $('#panel');
    var a = state.audit;
    var me = state.me;
    var html = '<div class="panel__head"><h2>审计日志与哈希链</h2><span class="muted">' +
      (me ? '当前：' + esc(me.name) + '（' + esc(me.roleLabel) + '）' : '未识别身份') + ' · 仅平台管理员可查询</span></div>' +
      '<p class="panel__note">所有任务流转、人工处置、批量撤销、申诉受理与终审、规则与模型变更都会追加一条审计日志，不可修改或删除。每条日志的 <span class="mono">hash = SHA-256(prevHash | content)</span>，形成哈希链；下方校验会逐条检查链路连续性与哈希匹配，可定位被篡改的记录。</p>';

    if (a.error && a.error.status === 403) {
      html += errorNotice(a.error, '请切换为平台管理员「赵管理员（2005）」后再查看审计日志。');
      panel.innerHTML = html;
      bindAudit();
      return;
    }

    html += '<div class="toolbar">' +
      '<label class="field"><span>任务 ID（taskId，平台级日志为 0）</span><input id="auTaskId" class="input input--sm" type="number" min="0" placeholder="留空查全部" value="' + esc(a.taskId) + '"></label>' +
      '<button type="button" class="btn btn--primary btn--sm" id="auSearch">查询</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" id="auReset">重置</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" id="auVerify" style="margin-left:auto">重新校验哈希链</button>' +
      '</div>';

    if (a.verify) {
      if (a.verify.valid) {
        html += '<div class="notice notice--ok"><div><strong>哈希链校验通过</strong> · 已校验 ' + esc(a.verify.checkedCount) + ' 条 · ' + esc(a.verify.reason || '') + '</div></div>';
      } else {
        html += '<div class="notice notice--danger"><div><strong>哈希链校验失败</strong> · 已校验 ' + esc(a.verify.checkedCount) + ' 条 · ' +
          (a.verify.brokenLogId != null ? '首个异常日志 #' + esc(a.verify.brokenLogId) + ' · ' : '') + esc(a.verify.reason || '') + '</div></div>';
      }
    }

    if (a.loading) {
      html += loadingHtml('正在加载审计日志…');
    } else if (a.error && a.error.status !== 403) {
      html += errorNotice(a.error, a.error.status === 401 ? '请先选择审核员账号。' : '');
    } else if (!a.data || !a.data.items.length) {
      html += '<div class="empty">没有符合条件的审计日志。</div>';
    } else {
      html += '<div class="tablewrap"><table class="table"><thead><tr>' +
        '<th>日志 ID</th><th>时间</th><th>操作</th><th>任务</th><th>内容</th><th>哈希（前 16 位）</th>' +
        '</tr></thead><tbody>' +
        a.data.items.map(function (log) {
          return '<tr>' +
            '<td class="mono nowrap">#' + esc(log.logId) + '</td>' +
            '<td class="nowrap num">' + esc(fmtTime(log.createdAt)) + '</td>' +
            '<td class="nowrap"><span class="badge badge--mono">' + esc(log.operation) + '</span></td>' +
            '<td class="nowrap">' + (log.taskId === 0 ? '<span class="muted">平台</span>' : '#' + esc(log.taskId)) + '</td>' +
            '<td><div class="table__clip mono" style="max-width:360px;font-size:11.8px" title="' + esc(log.content) + '">' + esc(log.content) + '</div></td>' +
            '<td class="mono nowrap" title="hash: ' + esc(log.hash) + '\nprevHash: ' + esc(log.prevHash) + '">' + esc(String(log.hash || '').slice(0, 16)) + '…</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>' + pagerHtml(a.data.total, a.page, a.size);
    }
    panel.innerHTML = html;
    bindAudit();
  }

  function bindAudit() {
    var a = state.audit;
    var panel = $('#panel');
    var search = $('#auSearch', panel);
    if (search) {
      search.addEventListener('click', function () {
        var raw = $('#auTaskId', panel).value.trim();
        if (raw && !/^\d+$/.test(raw)) { toast('任务 ID 必须是非负整数', 'warn'); return; }
        a.taskId = raw; a.page = 1;
        loadAudit();
      });
    }
    var reset = $('#auReset', panel);
    if (reset) reset.addEventListener('click', function () { a.taskId = ''; a.page = 1; loadAudit(); });
    var verify = $('#auVerify', panel);
    if (verify) {
      verify.addEventListener('click', function () {
        api('GET', '/audit/verify').then(function (res) {
          a.verify = res;
          toast(res.valid ? '哈希链校验通过（' + res.checkedCount + ' 条）' : '哈希链校验失败：' + res.reason, res.valid ? 'ok' : 'error');
          if (state.tab === 'audit') renderAudit();
        }, function (e) { toast(e.message, 'error'); });
      });
    }
    var pager = $('.pager', panel);
    if (pager) {
      pager.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-page]');
        if (!btn || btn.disabled) return;
        if (btn.dataset.page === 'prev' && a.page > 1) a.page--;
        if (btn.dataset.page === 'next') a.page++;
        loadAudit();
      });
    }
  }

  // ============================================================
  // 五、规则库
  // ============================================================
  function loadRules() {
    var r = state.rules;
    r.loading = true;
    r.error = null;
    renderRules();
    return api('GET', '/rules').then(function (list) {
      r.list = list || [];
      r.error = null;
    }, function (e) {
      r.list = [];
      r.error = e;
    }).then(function () {
      r.loading = false;
      if (state.tab === 'rules') renderRules();
    });
  }

  function renderRules() {
    var panel = $('#panel');
    var r = state.rules;
    var html = '<div class="panel__head"><h2>审核规则库</h2><span class="muted">仅平台管理员可管理 · 每次增改与启停都会写审计日志</span></div>' +
      '<p class="panel__note">规则参与 AI 初审的文本匹配：<strong>关键词</strong>按逗号分隔命中；<strong>正则表达式</strong>按正则匹配；<strong>模型分阈值</strong>只使用阈值（threshold）与模型打分比较。停用规则后不再参与匹配，但仍保留历史版本。</p>';

    if (r.error && r.error.status === 403) {
      html += errorNotice(r.error, '请切换为平台管理员「赵管理员（2005）」后再管理规则。');
      panel.innerHTML = html;
      return;
    }

    html += '<form class="ruleform" id="ruleForm">' +
      '<label class="field"><span>规则类型</span><select id="ruleType" class="select select--sm">' +
      Object.keys(RULE_TYPE_LABEL).map(function (t) { return '<option value="' + t + '">' + RULE_TYPE_LABEL[t] + '（' + t + '）</option>'; }).join('') +
      '</select></label>' +
      '<label class="field field--expr"><span>表达式（关键词用逗号分隔 / 正则正文）</span><input id="ruleExpr" class="input input--sm" maxlength="500" placeholder="例如：兼职刷单,高薪日结 或 正则 (加|私聊)\\s*微信"></label>' +
      '<label class="field"><span>阈值（仅模型分阈值使用）</span><input id="ruleThreshold" class="input input--sm input--num" type="number" step="0.05" min="0" value="0.60"></label>' +
      '<button type="submit" class="btn btn--primary btn--sm">新增规则</button>' +
      '</form>';

    if (r.loading) {
      html += loadingHtml('正在加载规则库…');
    } else if (r.error) {
      html += errorNotice(r.error, r.error.status === 401 ? '请先选择审核员账号。' : '');
    } else if (!r.list.length) {
      html += '<div class="empty">规则库为空。</div>';
    } else {
      html += '<div class="tablewrap"><table class="table"><thead><tr>' +
        '<th>规则 ID</th><th>类型</th><th>表达式</th><th>阈值</th><th>版本</th><th>状态</th><th>操作</th>' +
        '</tr></thead><tbody>' +
        r.list.map(function (rule) {
          return '<tr>' +
            '<td class="mono nowrap">#' + esc(rule.ruleId) + '</td>' +
            '<td class="nowrap"><div class="table__main" style="font-size:12.5px">' + esc(RULE_TYPE_LABEL[rule.ruleType] || rule.ruleType) + '</div><div class="table__sub mono">' + esc(rule.ruleType) + '</div></td>' +
            '<td><div class="mono" style="font-size:11.8px;word-break:break-all;max-width:420px">' + esc(rule.expression) + '</div></td>' +
            '<td class="num">' + esc(rule.threshold) + '</td>' +
            '<td class="num">v' + esc(rule.version) + '</td>' +
            '<td>' + (rule.enabled ? '<span class="badge v-PASS">启用</span>' : '<span class="badge st-ARCHIVED">停用</span>') +
            (rule.active ? '' : ' <span class="badge risk-P2" title="规则内容不参与生效匹配">未生效</span>') + '</td>' +
            '<td><button type="button" class="btn btn--ghost btn--sm" data-toggle-rule="' + rule.ruleId + '" data-enabled="' + (rule.enabled ? '1' : '0') + '">' + (rule.enabled ? '停用' : '启用') + '</button></td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }
    panel.innerHTML = html;

    var form = $('#ruleForm', panel);
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var type = $('#ruleType', panel).value;
        var expr = $('#ruleExpr', panel).value.trim();
        var threshold = Number($('#ruleThreshold', panel).value);
        if (!expr) { toast('请填写规则表达式', 'warn'); return; }
        if (isNaN(threshold) || threshold < 0) { toast('阈值必须是不小于 0 的数字', 'warn'); return; }
        var btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        api('POST', '/rules', { ruleType: type, expression: expr, threshold: threshold }).then(function (res) {
          toast('规则已创建：#' + res.ruleId + '（v' + res.version + '，' + (res.enabled ? '启用' : '停用') + '）', 'ok');
          return Promise.all([loadRules(), loadStats()]);
        }, function (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        });
      });
    }
    $$('[data-toggle-rule]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.toggleRule;
        var enable = btn.dataset.enabled !== '1';
        btn.disabled = true;
        api('PATCH', '/rules/' + id, { enabled: enable }).then(function (res) {
          toast('规则 #' + id + ' 已' + (res.enabled ? '启用' : '停用'), 'ok');
          return loadRules();
        }, function (e) {
          toast(e.message, 'error');
          btn.disabled = false;
        });
      });
    });
  }

  // ============================================================
  // 六、模型版本
  // ============================================================
  function loadModels() {
    var m = state.models;
    m.loading = true;
    m.error = null;
    renderModels();
    return Promise.all([api('GET', '/models'), api('GET', '/models/engine')]).then(function (res) {
      m.list = res[0] || [];
      m.info = res[1] || null;
      m.error = null;
    }, function (e) {
      m.list = [];
      m.info = null;
      m.error = e;
    }).then(function () {
      m.loading = false;
      if (state.tab === 'models') renderModels();
    });
  }

  function renderModels() {
    var panel = $('#panel');
    var m = state.models;
    var html = '<div class="panel__head"><h2>模型版本管理</h2><span class="muted">仅平台管理员可切换状态 · 变更写审计日志</span></div>' +
      '<p class="panel__note">AI 初审每次推理优先选择状态为「在线（ONLINE）」的版本，没有在线版本时取灰度（GRAYSCALE）版本；全部离线则初审降级转人工（AI_FALLBACK），不会放行未审内容。已下线（OFFLINE）版本仅用于历史结果追溯。</p>';

    if (m.error && m.error.status === 403) {
      html += errorNotice(m.error, '请切换为平台管理员「赵管理员（2005）」后再管理模型版本。');
      panel.innerHTML = html;
      return;
    }
    var e = m.info;
    if (e) {
      var provider = e.provider || 'lexicon';
      html += '<div class="enginebar">' +
        '<div class="enginebar__main"><span class="enginebar__label">当前初审引擎</span>' +
        '<span class="badge ' + (provider === 'lexicon' ? 'v-MANUAL' : 'v-PASS') + '">' + esc(String(provider).toUpperCase()) + '</span>' +
        '<strong>' + esc(PROVIDER_LABEL[provider] || provider) + '</strong>' +
        '<span class="muted">' + esc(e.description || '') + '</span></div>' +
        '<div class="enginebar__meta">' +
        (provider !== 'lexicon'
          ? '模型 <span class="mono">' + esc(e.llmModel || '—') + '</span> · 接口 <span class="mono">' + esc(e.llmHost || '未配置') + '</span> · '
          : '') +
        '同步超时 ' + esc(e.timeoutMs) + 'ms · 置信度下限 ' + esc(Number(e.minConfidence || 0).toFixed(2)) +
        '</div></div>';
      if (provider !== 'lexicon' && !e.llmConfigured) {
        html += '<div class="notice notice--warn"><div><strong>大模型接口尚未配置：</strong>请设置环境变量 ' +
          '<span class="mono">MODERATION_AI_LLM_BASE_URL</span> / <span class="mono">MODERATION_AI_LLM_API_KEY</span> 后重启；当前' +
          (provider === 'auto' ? '会自动回退词典引擎，审核不中断。' : '初审将无法调用模型而降级转人工。') + '</div></div>';
      }
    }
    if (m.loading) {
      html += loadingHtml('正在加载模型版本…');
    } else if (m.error) {
      html += errorNotice(m.error, m.error.status === 401 ? '请先选择审核员账号。' : '');
    } else if (!m.list.length) {
      html += '<div class="empty">暂无模型版本记录。</div>';
    } else {
      html += '<div class="modelgrid">' + m.list.map(function (mv) {
        var metrics = mv.metrics || {};
        var metricKeys = Object.keys(metrics);
        var badgeCls = mv.status === 'ONLINE' ? 'v-PASS' : mv.status === 'GRAYSCALE' ? 'st-IN_REVIEW' : 'st-ARCHIVED';
        return '<article class="modelcard">' +
          '<div class="modelcard__head">' +
          '<span class="modelcard__id">' + esc(mv.versionId) + '</span>' +
          '<span class="badge ' + badgeCls + '">' + esc(MODEL_STATUS_LABEL[mv.status] || mv.status) + ' · ' + esc(mv.status) + '</span>' +
          '<span class="badge ' + (mv.available ? 'v-PASS' : 'st-ARCHIVED') + '">' + (mv.available ? '可承接推理' : '不可用') + '</span>' +
          '</div>' +
          '<div class="kv">' +
          '<div class="kv__item"><b>提供方</b><span>' + esc(mv.provider || '—') + '</span></div>' +
          '<div class="kv__item"><b>发布时间</b><span>' + esc(fmtTime(mv.releasedAt)) + '</span></div>' +
          '</div>' +
          (metricKeys.length ? '<div style="margin-top:9px"><b style="font-size:11px;color:var(--text-3);font-weight:500">评估指标</b><div class="chiprow">' +
            metricKeys.map(function (k) { return '<span class="labelchip mono">' + esc(k) + ' <small>' + esc(metrics[k]) + '</small></span>'; }).join('') + '</div></div>' : '') +
          '<div class="modelcard__actions">' +
          '<label class="field"><span>切换状态</span><select class="select select--sm" data-model-select="' + esc(mv.versionId) + '">' +
          ['ONLINE', 'GRAYSCALE', 'OFFLINE'].map(function (s) {
            return '<option value="' + s + '"' + (mv.status === s ? ' selected' : '') + '>' + MODEL_STATUS_LABEL[s] + '（' + s + '）</option>';
          }).join('') + '</select></label>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-model-update="' + esc(mv.versionId) + '">更新状态</button>' +
          '</div></article>';
      }).join('') + '</div>';
    }
    panel.innerHTML = html;

    $$('[data-model-update]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var versionId = btn.dataset.modelUpdate;
        var sel = panel.querySelector('[data-model-select="' + versionId + '"]');
        if (!sel) return;
        btn.disabled = true;
        api('PATCH', '/models/' + encodeURIComponent(versionId), { status: sel.value }).then(function (res) {
          toast('模型 ' + versionId + ' 状态已切换为 ' + (MODEL_STATUS_LABEL[res.status] || res.status), 'ok');
          return Promise.all([loadModels(), loadStats()]);
        }, function (e) {
          toast(e.message, 'error');
          btn.disabled = false;
        });
      });
    });
  }

  // ============================================================
  // 数据看板（近 7 日趋势、判定/引擎/动作分布与审核员工作量）
  // ============================================================
  function loadDashboard() {
    var d = state.dashboard;
    d.loading = true;
    d.error = null;
    renderDashboard();
    return api('GET', '/stats/dashboard').then(function (data) {
      d.data = data;
      d.error = null;
    }, function (e) {
      d.data = null;
      d.error = e;
    }).then(function () {
      d.loading = false;
      if (state.tab === 'dashboard') renderDashboard();
    });
  }

  function distCard(title, rows, total) {
    var body = rows.map(function (row) {
      var n = Number(row.count || 0);
      var w = total > 0 ? Math.round(n * 100 / total) : 0;
      return '<div class="distrow">' +
        '<div class="distrow__head"><span>' + esc(row.label) + '</span><span class="num">' + esc(n) + (total > 0 ? ' · ' + w + '%' : '') + '</span></div>' +
        '<div class="distrow__track"><div class="distrow__fill distrow__fill--' + esc(row.tone || 'neutral') + '" style="width:' + w + '%"></div></div>' +
        '</div>';
    }).join('');
    return '<div class="card"><h3 class="card__title">' + esc(title) + '</h3>' + body + '</div>';
  }

  function renderDashboard() {
    var panel = $('#panel');
    var d = state.dashboard;
    var html = '<div class="panel__head"><h2>数据看板</h2><span class="muted">近 7 日运行趋势 · 仅平台管理员可查看</span></div>' +
      '<p class="panel__note">数据来自审核任务、AI 初审结果与人工处置记录的实时聚合（只读）。趋势图展示每日新建任务与完成处置的任务量；分布图展示 AI 判定、实际推理引擎与人工处置动作构成。</p>';
    if (d.error && d.error.status === 403) {
      html += '<div class="notice"><div><strong>数据看板仅平台管理员可见</strong>：请在右上角切换到「赵管理员（2005）」。当前身份：' +
        esc(state.me ? state.me.name + '（' + state.me.roleLabel + '）' : '未识别') + '</div></div>';
      panel.innerHTML = html;
      return;
    }
    if (d.loading && !d.data) {
      html += loadingHtml('正在加载运行看板…');
      panel.innerHTML = html;
      return;
    }
    if (d.error) {
      html += errorNotice(d.error, d.error.status === 401 ? '请先在右上角选择审核员账号（2001～2005）。' : '');
      panel.innerHTML = html;
      return;
    }
    if (!d.data) {
      html += '<div class="empty">暂无看板数据。</div>';
      panel.innerHTML = html;
      return;
    }
    var data = d.data;
    var days = data.days || [];
    var maxDay = 1;
    days.forEach(function (p) { maxDay = Math.max(maxDay, Number(p.created || 0), Number(p.decided || 0)); });
    html += '<div class="card"><h3 class="card__title">近 7 日任务趋势</h3>' +
      '<div class="legend"><span><i class="legend__dot legend__dot--created"></i>新建任务</span><span><i class="legend__dot legend__dot--decided"></i>完成处置</span></div>' +
      '<div class="chart">' + days.map(function (p) {
        var c = Number(p.created || 0);
        var de = Number(p.decided || 0);
        var hc = c > 0 ? Math.max(4, Math.round(c * 100 / maxDay)) : 0;
        var hd = de > 0 ? Math.max(4, Math.round(de * 100 / maxDay)) : 0;
        return '<div class="chart__col" title="' + esc(p.date) + ' 新建 ' + c + ' · 完成处置 ' + de + '">' +
          '<div class="chart__values"><span>' + c + '</span><span>' + de + '</span></div>' +
          '<div class="chart__bars">' +
          '<div class="chart__bar chart__bar--created" style="height:' + hc + '%"></div>' +
          '<div class="chart__bar chart__bar--decided" style="height:' + hd + '%"></div>' +
          '</div><div class="chart__label">' + esc(p.label || p.date) + '</div></div>';
      }).join('') + '</div></div>';

    var v = data.verdicts || {};
    var en = data.engines || {};
    var ac = data.actions || {};
    html += '<div class="dashgrid">' +
      distCard('AI 初审结论分布', [
        { label: 'AI 放行 PASS', count: v.PASS || 0, tone: 'ok' },
        { label: 'AI 拦截 BLOCK', count: v.BLOCK || 0, tone: 'danger' },
        { label: 'AI 转人工 MANUAL', count: v.MANUAL || 0, tone: 'warn' }
      ], (v.PASS || 0) + (v.BLOCK || 0) + (v.MANUAL || 0)) +
      distCard('实际推理引擎分布', [
        { label: '词典规则引擎 LEXICON', count: en.LEXICON || 0, tone: 'neutral' },
        { label: '大模型 LLM', count: en.LLM || 0, tone: 'ok' },
        { label: '词典回退 LEXICON_FALLBACK', count: en.LEXICON_FALLBACK || 0, tone: 'warn' }
      ], (en.LEXICON || 0) + (en.LLM || 0) + (en.LEXICON_FALLBACK || 0)) +
      distCard('人工处置动作分布（有效记录）', [
        { label: '通过 PASS', count: ac.PASS || 0, tone: 'ok' },
        { label: '驳回 REJECT', count: ac.REJECT || 0, tone: 'danger' },
        { label: '删除 DELETE', count: ac.DELETE || 0, tone: 'danger' },
        { label: '禁言建议 BAN', count: ac.BAN || 0, tone: 'warn' }
      ], (ac.PASS || 0) + (ac.REJECT || 0) + (ac.DELETE || 0) + (ac.BAN || 0)) +
      '</div>';

    var loads = data.reviewerLoad || [];
    var maxLoad = 1;
    loads.forEach(function (r) { maxLoad = Math.max(maxLoad, Number(r.handled || 0)); });
    html += '<div class="card"><h3 class="card__title">审核员工作量（有效处置）</h3>' +
      (loads.length ? '<div class="loadlist">' + loads.map(function (r) {
        var w = Math.round(Number(r.handled || 0) * 100 / maxLoad);
        return '<div class="distrow"><div class="distrow__head"><span>' + esc(r.name) +
          (r.reviewerId ? ' <span class="muted">#' + esc(r.reviewerId) + '</span>' : '') + '</span><span class="num">' + esc(r.handled) + ' 条</span></div>' +
          '<div class="distrow__track"><div class="distrow__fill distrow__fill--brand" style="width:' + w + '%"></div></div></div>';
      }).join('') + '</div>' : '<div class="muted">尚无人工处置记录。</div>') + '</div>';

    panel.innerHTML = html;
  }

  // ============================================================
  // 七、送审接入（模拟主系统推送，联调用）
  // ============================================================
  function renderIntake() {
    var panel = $('#panel');
    var it = state.intake;
    var me = state.me;
    var html = '<div class="panel__head"><h2>送审接入（主系统 → 审核台）</h2><span class="muted">POST /api/v1/internal/tasks · 请求头 X-Internal-Token</span></div>' +
      '<p class="panel__note">正式环境中由主系统后端在发帖 / 改帖时调用本接口（服务端到服务端），并把返回的 <span class="mono">status</span> 映射为帖子状态：<span class="mono">RESOLVED + PASS</span> 直接公开、<span class="mono">BLOCK</span> 不公开、<span class="mono">PENDING_MANUAL</span> 显示审核中。下面的表单仅用于联调与课堂演示，请勿把内部令牌放进公网前端。</p>' +
      '<div class="samples">' +
      '<button type="button" class="btn btn--ghost btn--sm" data-sample="p2">填入示例：广告引流 → 转人工（P2）</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-sample="p0">填入示例：涉毒 → 自动拦截（P0）</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-sample="p3">填入示例：正常内容 → 自动放行（P3）</button>' +
      '</div>' +
      '<form id="intakeForm">' +
      '<div class="formgrid">' +
      '<label class="field"><span>内部令牌（X-Internal-Token）</span><input id="inToken" class="input input--sm" required value="' + esc(it.token) + '" autocomplete="off"></label>' +
      '<label class="field"><span>帖子 ID（postId）</span><input id="inPostId" class="input input--sm" type="number" min="1" required value="' + esc(it.postId) + '"></label>' +
      '<label class="field"><span>作者 ID（authorId）</span><input id="inAuthorId" class="input input--sm" type="number" min="1" required value="3001"></label>' +
      '<label class="field"><span>内容版本（contentVersion）</span><input id="inVersion" class="input input--sm" type="number" min="1" required value="1"></label>' +
      '</div>' +
      '<div class="formgrid" style="grid-template-columns:160px minmax(0,1fr)">' +
      '<label class="field"><span>内容类型</span><select id="inType" class="select select--sm"><option value="TEXT">TEXT 文本</option><option value="IMAGE">IMAGE 图文</option><option value="VIDEO">VIDEO 视频</option></select></label>' +
      '<label class="field"><span>内容正文（≤4000 字）</span><input id="inContent" class="input input--sm" required maxlength="4000" placeholder="输入要送审的帖子内容"></label>' +
      '</div>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<button type="submit" class="btn btn--primary" id="inSubmit">推送审核任务</button>' +
      '<span class="muted" style="font-size:11.5px">同一 (postId, contentVersion) 重复推送会幂等返回已有任务（HTTP 200）</span>' +
      '</div>' +
      '<div class="actionbox__error" id="inError" hidden></div>' +
      '</form>';

    var r = it.result;
    if (r) {
      var ai = r.aiResult;
      html += '<div class="resultcard">' +
        '<div class="resultcard__head">' +
        '<strong>' + (r.idempotentHit ? '幂等命中：返回已有任务' : '任务已接入审核台') + '</strong>' +
        statusBadge(r.status) + riskBadge(r.riskLevel) + taskVerdictBadge({ aiVerdict: r.aiVerdict, status: r.status }) +
        '<span class="badge">HTTP ' + esc(r.__status) + '</span>' +
        '</div>' +
        '<div class="kv">' +
        '<div class="kv__item"><b>任务 ID</b><span>#' + esc(r.taskId) + '</span></div>' +
        '<div class="kv__item"><b>帖子 / 版本</b><span>#' + esc(r.postId) + ' · v' + esc(r.contentVersion) + '</span></div>' +
        '<div class="kv__item"><b>乐观锁版本</b><span>v' + esc(r.version) + '</span></div>' +
        '<div class="kv__item"><b>处置截止</b><span>' + esc(fmtTime(r.deadline)) + '</span></div>' +
        (ai ? '<div class="kv__item"><b>模型 / 置信度</b><span class="mono">' + esc(ai.modelVersion) + ' · ' + esc(ai.confidence) + '</span></div>' : '') +
        '</div>' +
        (r.fallbackReason ? '<div class="notice" style="margin:10px 0 0"><div><strong>初审备注：</strong>' + esc(r.fallbackReason) + '</div></div>' : '') +
        (ai && ai.labels && ai.labels.length ? '<div class="chiprow" style="margin-top:9px">' + ai.labels.map(function (l) { return '<span class="labelchip">' + esc(l) + '</span>'; }).join('') + '</div>' : '') +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
        '<button type="button" class="btn btn--primary btn--sm" data-detail="' + r.taskId + '">查看任务详情</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" id="inGoQueue">去待审队列</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" id="inGoResolved">看已处置任务</button>' +
        '</div>' +
        '<pre>' + esc(JSON.stringify(r, null, 2)) + '</pre>' +
        '</div>';
    }
    html += '</div>';
    panel.innerHTML = html;

    $$('[data-sample]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.sample;
        var content = $('#inContent', panel);
        if (content && SAMPLES[key]) {
          content.value = SAMPLES[key];
          if (key === 'p2') $('#inType', panel).value = 'TEXT';
          content.focus();
        }
      });
    });

    var form = $('#intakeForm', panel);
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var token = $('#inToken', panel).value.trim();
        var postId = Number($('#inPostId', panel).value);
        var authorId = Number($('#inAuthorId', panel).value);
        var version = Number($('#inVersion', panel).value);
        var type = $('#inType', panel).value;
        var content = $('#inContent', panel).value.trim();
        var errEl = $('#inError', panel);
        errEl.hidden = true;
        if (!token) { errEl.textContent = '请填写内部令牌'; errEl.hidden = false; return; }
        if (!postId || postId < 1 || !authorId || authorId < 1 || !version || version < 1) {
          errEl.textContent = 'postId / authorId / contentVersion 必须是正整数'; errEl.hidden = false; return;
        }
        if (!content) { errEl.textContent = '请填写送审内容'; errEl.hidden = false; return; }
        it.token = token;
        localStorage.setItem('rd_token', token);
        var btn = $('#inSubmit', panel);
        btn.disabled = true;
        api('POST', '/internal/tasks', {
          postId: postId, authorId: authorId, contentType: type, content: content, contentVersion: version
        }, { headers: { 'X-Internal-Token': token } }).then(function (res) {
          it.result = res;
          it.postId = randPostId();
          toast('任务已接入：#' + res.taskId + '（' + (STATUS_LABEL[res.status] || res.status) + '）', 'ok');
          return Promise.all([loadStats(), loadQueue()]).then(function () {
            if (state.tab === 'intake') renderIntake();
          });
        }, function (err) {
          errEl.textContent = '推送失败（HTTP ' + (err.status || '?') + '）：' + err.message;
          errEl.hidden = false;
          toast(err.message, 'error');
          btn.disabled = false;
        });
      });
    }

    $$('[data-detail]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () { openDetail(Number(btn.dataset.detail)); });
    });
    var goQueue = $('#inGoQueue', panel);
    if (goQueue) {
      goQueue.addEventListener('click', function () {
        state.queue.status = 'PENDING_MANUAL'; state.queue.risk = ''; state.queue.label = ''; state.queue.page = 1;
        activateTab('queue');
      });
    }
    var goResolved = $('#inGoResolved', panel);
    if (goResolved) {
      goResolved.addEventListener('click', function () {
        state.queue.status = 'RESOLVED'; state.queue.risk = ''; state.queue.label = ''; state.queue.page = 1;
        activateTab('queue');
      });
    }
  }

  // ---------------- 全局绑定与启动 ----------------
  function bindGlobal() {
    $('#refreshBtn').addEventListener('click', function () {
      loadMe().then(function () {
        return Promise.all([loadStats(), loadTab()]);
      }).then(function () { toast('已刷新', 'ok'); });
    });
    $('#identitySelect').addEventListener('change', function (e) {
      selectIdentity(e.target.value);
    });
    $('#tabs').addEventListener('click', function (e) {
      var btn = e.target.closest('.tab[data-tab]');
      if (!btn) return;
      if (btn.dataset.tab === state.tab) { loadTab(); return; }
      activateTab(btn.dataset.tab);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#drawer').hidden) closeDrawer();
    });
    $('#drawer').addEventListener('click', function (e) {
      if (e.target.closest('[data-drawer-close]')) closeDrawer();
    });
    window.addEventListener('hashchange', function () {
      var t = (location.hash || '').replace('#', '');
      if (TABS.indexOf(t) >= 0 && t !== state.tab) activateTab(t);
    });
    setInterval(updateCountdowns, 30000);
  }

  function boot() {
    var qs = new URLSearchParams(location.search);
    if (qs.get('userId')) state.userId = qs.get('userId');
    var hash = (location.hash || '').replace('#', '');
    if (TABS.indexOf(hash) >= 0) state.tab = hash;

    api('GET', '/auth/accounts', null, { user: '' }).then(function (res) {
      state.accountsEnabled = !!res.enabled;
      state.accounts = res.accounts || [];
    }, function () {
      state.accounts = [];
    }).then(function () {
      if (!state.userId && state.accounts.length) state.userId = String(state.accounts[0].reviewerId);
      bindGlobal();
      renderTabs();
      return selectIdentity(state.userId, { boot: true });
    }).then(function () {
      return Promise.all([loadStats(), loadTab()]);
    }).then(function () {
      // 支持 ?taskId=1004 直接打开任务详情抽屉（便于分享链接 / 演示）
      var taskId = Number(qs.get('taskId') || 0);
      if (taskId > 0) openDetail(taskId);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
