import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const directory = mkdtempSync(join(tmpdir(), 'campus-portal-smoke-'));
process.env.PORTAL_DB_PATH = join(directory, 'smoke.db');
let server;
let db;
let checks = 0;

function check(value, message) {
  assert.ok(value, message);
  checks += 1;
}

try {
  const { stdout } = await execute(process.execPath, ['scripts/portal-bootstrap.mjs'], {
    env: { ...process.env, PORTAL_DB_PATH: process.env.PORTAL_DB_PATH },
    windowsHide: true
  });
  const bootstrapped = JSON.parse(stdout);
  check(bootstrapped.accounts.length === 3, '初始化三类账号');

  ({ db } = await import('../src/db.js'));
  const { handlePortalApi } = await import('../src/modules/portal/routes.js');
  const { handleApi } = await import('../src/api.js');
  server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      if (url.pathname.startsWith('/api/portal/')) await handlePortalApi(req, res, url);
      else await handleApi(req, res, url);
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: 'internal' }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function api(client, method, path, { body, csrf = true, origin = true, key } = {}) {
    const headers = {};
    if (client?.cookie) headers.Cookie = client.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (origin) headers.Origin = base;
    if (csrf && client?.csrf) headers['X-CSRF-Token'] = client.csrf;
    if (key) headers['Idempotency-Key'] = key;
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json();
    return { status: response.status, headers: response.headers, payload };
  }

  const clients = {};
  for (const account of bootstrapped.accounts) {
    const client = {};
    const login = await api(client, 'POST', '/api/portal/auth/login', {
      body: { studentNo: account.studentNo, password: account.password }, csrf: false
    });
    check(login.status === 200 && login.payload.data.user.mustChangePassword, `${account.role} 首登`);
    client.cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
    client.csrf = login.payload.data.csrfToken;
    const nextPassword = `NextA9${randomBytes(15).toString('base64url')}`;
    const password = await api(client, 'POST', '/api/portal/auth/password', {
      body: { currentPassword: account.password, newPassword: nextPassword }
    });
    check(password.status === 200 && !password.payload.data.user.mustChangePassword, `${account.role} 改密`);
    client.password = nextPassword;
    const home = await api(client, 'GET', '/api/portal/home', { origin: false });
    check(home.status === 200 && home.payload.data[account.role], `${account.role} 角色主页`);
    clients[account.role] = client;
  }

  const created = await api(clients.student, 'POST', '/api/portal/posts', {
    body: { content: 'Portal 冒烟：校园学习互助', zone: '图书馆', anonymous: false }, key: 'portal-smoke-post-001'
  });
  check(created.status === 202, '引擎不可用时发帖进入审核');
  const postId = created.payload.data.post.id;
  const reviewed = await api(clients.moderator, 'POST', `/api/admin/posts/${postId}/review`, {
    body: { decision: 'approve' }
  });
  check(reviewed.status === 200, '管理人员会话访问伙伴审核接口');
  const leaderReview = await api(clients.leader, 'GET', '/api/admin/overview', { origin: false });
  check(leaderReview.status === 200, '领导会话访问伙伴管理接口');
  const studentAdmin = await api(clients.student, 'GET', '/api/admin/overview', { origin: false });
  check(studentAdmin.status === 403, '学生管理接口拒绝');

  const liked = await api(clients.student, 'PUT', `/api/portal/posts/${postId}/like`);
  check(liked.status === 200 && liked.payload.data.likeCount === 1, '点赞计数');
  const commented = await api(clients.student, 'POST', `/api/portal/posts/${postId}/comments`, {
    body: { content: 'Portal 冒烟评论' }, key: 'portal-smoke-comment-001'
  });
  check(commented.status === 202, '评论进入审核');
  const commentId = commented.payload.data.comment.id;
  check((await api(clients.moderator, 'POST', `/api/admin/comments/${commentId}/review`, {
    body: { decision: 'approve' }
  })).status === 200, '伙伴审核评论');
  const shared = await api(clients.student, 'POST', `/api/portal/posts/${postId}/share`, {
    body: {}, key: 'portal-smoke-share-001'
  });
  check(shared.status === 200 && shared.payload.data.shareCount === 1, '分享计数与深链');
  const reported = await api(clients.student, 'POST', '/api/portal/reports', {
    body: { targetType: 'post', targetId: postId, reason: 'other', details: '冒烟举报' }, key: 'portal-smoke-report-001'
  });
  check(reported.status === 201, '举报待办');
  const moderatorHome = await api(clients.moderator, 'GET', '/api/portal/home', { origin: false });
  check(moderatorHome.payload.data.moderator.stats.pendingReports >= 1, '管理主页聚合举报');
  const deleted = await api(clients.student, 'DELETE', `/api/portal/posts/${postId}`);
  check(deleted.status === 200 && deleted.payload.data.status === 'deleted', '作者软删除');
  const deletion = await api(clients.student, 'POST', '/api/portal/account/deletion', {
    body: { password: clients.student.password, confirmation: 'DELETE' }
  });
  check(deletion.status === 200 && deletion.payload.data.deletion.status === 'pending', '注销进入冷静期');
  check((await api(clients.student, 'DELETE', '/api/portal/account/deletion')).status === 200, '撤销注销');

  for (const [role, client] of Object.entries(clients)) {
    const logout = await api(client, 'POST', '/api/portal/auth/logout');
    check(logout.status === 200, `${role} 退出`);
  }
  process.stdout.write(`${JSON.stringify({ status: 'ok', checks, database: 'isolated-temporary', roles: Object.keys(clients) }, null, 2)}\n`);
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) db.close();
  rmSync(directory, { recursive: true, force: true });
}
