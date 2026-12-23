import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const directory = mkdtempSync(join(tmpdir(), 'campus-portal-contract-'));
process.env.PORTAL_DB_PATH = join(directory, 'isolated.db');
const { db } = await import('../../../src/db.js');
const { handlePortalApi } = await import('../../../src/modules/portal/routes.js');
const { handleApi } = await import('../../../src/api.js');
const { hashPassword } = await import('../../../src/modules/portal/services/passwords.js');
const { cookie } = await import('../../../src/modules/portal/services/sessions.js');
const { PartnerCacheAdapter } = await import('../../../src/modules/portal/adapters/partner-cache.js');

db.exec(`DELETE FROM portal_idempotency_keys; DELETE FROM portal_audit_logs; DELETE FROM portal_reports;
  DELETE FROM portal_deletion_requests; DELETE FROM portal_sessions; DELETE FROM likes; DELETE FROM comments; DELETE FROM posts; DELETE FROM users;`);

async function createAccount(studentNo, name, role, password, mustChange = true) {
  const now = new Date().toISOString();
  const hash = await hashPassword(password);
  return Number(db.prepare(`INSERT INTO users
    (student_no, name, role, password_hash, must_change_password, status, password_changed_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`)
    .run(studentNo, name, role, hash, mustChange ? 1 : 0, now, now, now).lastInsertRowid);
}

const initial = {
  student: 'InitialStudent2026',
  moderator: 'InitialModerator2026',
  leader: 'InitialLeader2026'
};
const changed = {
  student: 'ChangedStudent2026',
  moderator: 'ChangedModerator2026',
  leader: 'ChangedLeader2026'
};
await createAccount('8300000001', '契约学生', 'student', initial.student);
await createAccount('8300000002', '契约管理', 'moderator', initial.moderator);
await createAccount('8300000003', '契约领导', 'leader', initial.leader);
await createAccount('8300000004', '锁定账号', 'student', 'LockedAccount2026', false);

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/portal/')) await handlePortalApi(req, res, url);
    else await handleApi(req, res, url);
  } catch (error) {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    if (!res.writableEnded) res.end(JSON.stringify({ error: 'internal' }));
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;

test.after(() => {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
    resolve();
  }));
});

async function request(client, method, path, options = {}) {
  const headers = {};
  if (client?.cookie) headers.Cookie = client.cookie;
  if (options.authorization) headers.Authorization = options.authorization;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.origin !== false) headers.Origin = base;
  if (options.csrf !== false && client?.csrf) headers['X-CSRF-Token'] = client.csrf;
  if (options.key) headers['Idempotency-Key'] = options.key;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: 'manual'
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

function success(response, status = 200) {
  assert.equal(response.status, status);
  assert.ok(response.body.data !== undefined);
  assert.match(response.body.meta.requestId, /^req_/);
  assert.match(response.headers.get('x-request-id'), /^req_/);
}

function failure(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.body.error.code, code);
  assert.match(response.body.error.requestId, /^req_/);
  assert.ok(Array.isArray(response.body.error.details));
}

async function login(role, password = initial[role]) {
  const client = {};
  const response = await request(client, 'POST', '/api/portal/auth/login', {
    body: { studentNo: { student: '8300000001', moderator: '8300000002', leader: '8300000003' }[role], password },
    csrf: false
  });
  success(response);
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((item) => item.includes('HttpOnly') && item.includes('SameSite=Lax')));
  client.cookie = cookies.map((item) => item.split(';')[0]).join('; ');
  client.csrf = response.body.data.csrfToken;
  client.user = response.body.data.user;
  return { client, response };
}

async function forcePasswordChange(role) {
  const { client } = await login(role);
  assert.equal(client.user.mustChangePassword, true);
  success(await request(client, 'POST', '/api/portal/auth/password', {
    body: { currentPassword: initial[role], newPassword: changed[role] }
  }));
  return client;
}

test('Portal HTTP 全链路契约与安全边界', async (t) => {
  let student;
  let moderator;
  let leader;
  let postId;
  let commentId;

  await t.test('未登录、统一错误与安全头', async () => {
    const response = await request(null, 'GET', '/api/portal/home', { origin: false });
    failure(response, 401, 'AUTH_REQUIRED');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    failure(await request(null, 'POST', '/api/portal/auth/login', {
      body: { studentNo: '8300000001', password: initial.student }, origin: false, csrf: false
    }), 403, 'ORIGIN_REQUIRED');
  });

  await t.test('学生首登改密、CSRF 与角色主页', async () => {
    const logged = await login('student');
    student = logged.client;
    assert.equal(student.user.role, 'student');
    failure(await request(student, 'GET', '/api/portal/home', { origin: false }), 403, 'PASSWORD_CHANGE_REQUIRED');
    failure(await request(student, 'POST', '/api/portal/auth/password', {
      body: { currentPassword: initial.student, newPassword: changed.student }, csrf: false
    }), 403, 'CSRF_REJECTED');
    success(await request(student, 'POST', '/api/portal/auth/password', {
      body: { currentPassword: initial.student, newPassword: changed.student }
    }));
    const session = await request(student, 'GET', '/api/portal/auth/session', { origin: false });
    success(session);
    assert.equal(session.body.data.user.mustChangePassword, false);
    assert.equal(session.body.data.csrfToken, student.csrf);
    const home = await request(student, 'GET', '/api/portal/home', { origin: false });
    success(home);
    assert.ok(home.body.data.student);
    assert.equal(home.body.data.moderator, undefined);
    assert.equal(typeof home.body.data.ranking.available, 'boolean');
  });

  await t.test('管理人员和领导改密并获得各自权限', async () => {
    moderator = await forcePasswordChange('moderator');
    leader = await forcePasswordChange('leader');
    const moderatorHome = await request(moderator, 'GET', '/api/portal/home', { origin: false });
    const leaderHome = await request(leader, 'GET', '/api/portal/home', { origin: false });
    success(moderatorHome);
    success(leaderHome);
    assert.ok(moderatorHome.body.data.moderator);
    assert.ok(leaderHome.body.data.leader);
    assert.equal(moderatorHome.body.data.navigation.some((item) => item.id === 'moderation'), true);
    assert.equal(moderatorHome.body.data.navigation.some((item) => item.id === 'twin'), false);
    assert.equal(leaderHome.body.data.navigation.some((item) => item.id === 'twin'), true);
  });

  await t.test('发布幂等、引擎失败安全与伙伴审核鉴权', async () => {
    const input = { content: '契约测试动态：图书馆座位互助', zone: '图书馆', anonymous: false };
    failure(await request(student, 'POST', '/api/portal/posts', {
      body: { ...input, unexpected: true }, key: 'contract-post-extra'
    }), 400, 'VALIDATION_ERROR');
    const created = await request(student, 'POST', '/api/portal/posts', { body: input, key: 'contract-post-001' });
    success(created, 202);
    postId = created.body.data.post.id;
    const replay = await request(student, 'POST', '/api/portal/posts', { body: input, key: 'contract-post-001' });
    success(replay, 202);
    assert.equal(replay.body.data.post.id, postId);
    assert.equal(replay.body.meta.idempotentReplay, true);
    failure(await request(student, 'POST', '/api/portal/posts', {
      body: { ...input, content: '不同请求' }, key: 'contract-post-001'
    }), 409, 'IDEMPOTENCY_CONFLICT');
    const studentAdmin = await request(student, 'GET', '/api/admin/overview', { origin: false });
    assert.equal(studentAdmin.status, 403);
    const moderatorAdmin = await request(moderator, 'GET', '/api/admin/overview', { origin: false });
    assert.equal(moderatorAdmin.status, 200);
    assert.equal((await request(moderator, 'POST', `/api/admin/posts/${postId}/review`, {
      body: { decision: 'approve' }, csrf: false
    })).status, 403);
    assert.equal((await request(moderator, 'POST', `/api/admin/posts/${postId}/review`, {
      body: { decision: 'approve' }, origin: false
    })).status, 403);
    const reviewed = await request(moderator, 'POST', `/api/admin/posts/${postId}/review`, {
      body: { decision: 'approve' }
    });
    assert.equal(reviewed.status, 200);
    const detail = await request(student, 'GET', `/api/portal/posts/${postId}`, { origin: false });
    success(detail);
    assert.equal(detail.body.data.post.status, 'published');
    const oldDate = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const oldPostId = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, created_at, updated_at)
      VALUES (?, '契约历史话题', '图书馆', 'published', ?, ?)`).run(student.user.id, oldDate, oldDate).lastInsertRowid);
    const allTime = await request(student, 'GET', '/api/portal/topics/契约历史话题/posts?sort=new', { origin: false });
    success(allTime);
    assert.equal(allTime.body.data.items.some((item) => item.id === oldPostId), true);
    failure(await request(student, 'GET', '/api/portal/rankings?window=24h', { origin: false }), 503, 'RANKINGS_UNAVAILABLE');
  });

  await t.test('点赞目标状态、评论审核、分享与举报幂等', async () => {
    let result = await request(student, 'PUT', `/api/portal/posts/${postId}/like`);
    success(result);
    assert.deepEqual([result.body.data.liked, result.body.data.likeCount, result.body.data.changed], [true, 1, true]);
    result = await request(student, 'PUT', `/api/portal/posts/${postId}/like`);
    assert.deepEqual([result.body.data.likeCount, result.body.data.changed], [1, false]);
    result = await request(student, 'DELETE', `/api/portal/posts/${postId}/like`);
    assert.deepEqual([result.body.data.liked, result.body.data.likeCount], [false, 0]);
    const commented = await request(student, 'POST', `/api/portal/posts/${postId}/comments`, {
      body: { content: '契约评论' }, key: 'contract-comment-001'
    });
    success(commented, 202);
    commentId = commented.body.data.comment.id;
    assert.equal((await request(moderator, 'POST', `/api/admin/comments/${commentId}/review`, {
      body: { decision: 'approve' }
    })).status, 200);
    const comments = await request(student, 'GET', `/api/portal/posts/${postId}/comments`, { origin: false });
    success(comments);
    assert.equal(comments.body.data.items.length, 1);
    const shared = await request(student, 'POST', `/api/portal/posts/${postId}/share`, { body: {}, key: 'contract-share-001' });
    success(shared);
    assert.equal(shared.body.data.shareCount, 1);
    assert.match(shared.body.data.shareUrl, /^\/portal\/#feed\?post=/);
    const sharedAgain = await request(student, 'POST', `/api/portal/posts/${postId}/share`, { body: {}, key: 'contract-share-001' });
    assert.equal(sharedAgain.body.data.shareCount, 1);
    assert.equal(sharedAgain.body.meta.idempotentReplay, true);
    const reported = await request(student, 'POST', '/api/portal/reports', {
      body: { targetType: 'post', targetId: postId, reason: 'spam', details: '契约举报' }, key: 'contract-report-001'
    });
    success(reported, 201);
    success(await request(student, 'POST', '/api/portal/reports', {
      body: { targetType: 'post', targetId: postId, reason: 'spam', details: '契约举报' }, key: 'contract-report-001'
    }), 201);
    failure(await request(student, 'POST', '/api/portal/reports', {
      body: { targetType: 'post', targetId: postId, reason: 'spam', details: '契约举报' }, key: 'contract-report-002'
    }), 409, 'REPORT_EXISTS');
  });

  await t.test('旧版互动通过适配器失效新旧榜单缓存', async () => {
    const legacyLogin = await request(null, 'POST', '/api/auth/login', {
      body: { studentNo: '8300000001', name: '契约学生' }, csrf: false, origin: false
    });
    assert.equal(legacyLogin.status, 200);
    const authorization = `Bearer ${legacyLogin.body.token}`;
    const original = PartnerCacheAdapter.invalidateRankings;
    let invalidations = 0;
    PartnerCacheAdapter.invalidateRankings = () => { invalidations += 1; };
    try {
      assert.equal((await request(null, 'POST', `/api/posts/${postId}/like`, {
        body: {}, authorization, csrf: false, origin: false
      })).status, 200);
      assert.equal((await request(null, 'POST', `/api/posts/${postId}/like`, {
        body: {}, authorization, csrf: false, origin: false
      })).status, 200);
      assert.equal((await request(null, 'POST', `/api/posts/${postId}/share`, {
        body: {}, authorization, csrf: false, origin: false
      })).status, 200);
      assert.equal(invalidations, 3);
    } finally {
      PartnerCacheAdapter.invalidateRankings = original;
    }
  });

  await t.test('编辑重新审核、双排序信息流与软删除', async () => {
    const edited = await request(student, 'PATCH', `/api/portal/posts/${postId}`, { body: { content: '编辑后重新审核' } });
    success(edited, 202);
    assert.equal(edited.body.data.post.status, 'pending');
    assert.equal((await request(moderator, 'POST', `/api/admin/posts/${postId}/review`, {
      body: { decision: 'approve' }
    })).status, 200);
    for (const sort of ['new', 'hot']) {
      const feed = await request(student, 'GET', `/api/portal/posts?sort=${sort}&limit=1`, { origin: false });
      success(feed);
      assert.equal(feed.body.data.items.length, 1);
      assert.equal(feed.body.data.items[0].id, postId);
    }
    failure(await request(student, 'GET', '/api/portal/posts?cursor=broken', { origin: false }), 400, 'INVALID_CURSOR');
    success(await request(student, 'DELETE', `/api/portal/posts/${postId}`));
    failure(await request(student, 'GET', `/api/portal/posts/${postId}`, { origin: false }), 404, 'POST_NOT_FOUND');
    const feed = await request(student, 'GET', '/api/portal/posts', { origin: false });
    assert.equal(feed.body.data.items.some((item) => item.id === postId), false);
    assert.equal((await request(null, 'GET', `/api/posts/${postId}/comments`, { origin: false })).status, 404);
    const twin = await request(null, 'GET', '/api/twin/overview?window=24h', { origin: false });
    assert.equal(twin.status, 200);
    assert.equal(twin.body.summary.livePosts, 0);
    assert.equal(twin.body.events.some((item) => item.id === postId), false);
  });

  await t.test('会话撤销、注销冷静期与退出', async () => {
    const second = (await login('student', changed.student)).client;
    const listed = await request(student, 'GET', '/api/portal/auth/sessions', { origin: false });
    success(listed);
    const other = listed.body.data.items.find((item) => !item.current);
    assert.ok(other);
    success(await request(student, 'DELETE', `/api/portal/auth/sessions/${other.id}`));
    failure(await request(second, 'GET', '/api/portal/home', { origin: false }), 401, 'AUTH_REQUIRED');
    const legacyLogin = await request(null, 'POST', '/api/auth/login', {
      body: { studentNo: '8300000001', name: '契约学生' }, csrf: false, origin: false
    });
    assert.equal(legacyLogin.status, 200);
    const legacyToken = legacyLogin.body.token;
    const requested = await request(student, 'POST', '/api/portal/account/deletion', {
      body: { password: changed.student, confirmation: 'DELETE' }
    });
    success(requested);
    assert.equal(requested.body.data.deletion.status, 'pending');
    const legacyMe = await request(null, 'GET', '/api/auth/me', {
      origin: false, authorization: `Bearer ${legacyToken}`
    });
    assert.equal(legacyMe.status, 401);
    const legacyRelogin = await request(null, 'POST', '/api/auth/login', {
      body: { studentNo: '8300000001', name: '契约学生' }, csrf: false, origin: false
    });
    assert.equal(legacyRelogin.status, 403);
    success(await request(student, 'DELETE', '/api/portal/account/deletion'));
    success(await request(student, 'POST', '/api/portal/account/deletion', {
      body: { password: changed.student, confirmation: 'DELETE' }
    }));
    failure(await request(student, 'GET', '/api/portal/home', { origin: false }), 403, 'ACCOUNT_DELETION_PENDING');
    success(await request(student, 'GET', '/api/portal/auth/session', { origin: false }));
    success(await request(student, 'DELETE', '/api/portal/account/deletion'));
    success(await request(student, 'GET', '/api/portal/home', { origin: false }));
    const logout = await request(student, 'POST', '/api/portal/auth/logout');
    success(logout);
    assert.ok(logout.headers.getSetCookie().every((item) => item.includes('Max-Age=0')));
    failure(await request(student, 'GET', '/api/portal/home', { origin: false }), 401, 'AUTH_REQUIRED');
  });

  await t.test('连续失败锁定与 Secure Cookie 规则', async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await request(null, 'POST', '/api/portal/auth/login', {
        body: { studentNo: '8300000004', password: `WrongPassword${index}` }, csrf: false
      });
      assert.equal(response.status, index === 4 ? 429 : 401);
      if (index === 4) assert.ok(Number(response.headers.get('retry-after')) > 0);
    }
    const locked = await request(null, 'POST', '/api/portal/auth/login', {
      body: { studentNo: '8300000004', password: 'LockedAccount2026' }, csrf: false
    });
    failure(locked, 429, 'AUTH_LOCKED');
    const secure = cookie('portal_session', 'token', { socket: { encrypted: true }, headers: {} });
    assert.match(secure, /Secure/);
    assert.doesNotMatch(cookie('portal_session', 'token', { socket: {}, headers: {} }), /Secure/);
  });

  await t.test('UGC 原样存储且 SQL 注入不破坏表', async () => {
    const content = "'); DROP TABLE users;-- <img src=x onerror=alert(1)>";
    const response = await request(moderator, 'POST', '/api/portal/posts', {
      body: { content, zone: '宿舍区', anonymous: true }, key: 'contract-ugc-001'
    });
    success(response, 202);
    assert.equal(response.body.data.post.content, content);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 4);
    assert.equal(db.prepare('SELECT content FROM posts WHERE id = ?').get(response.body.data.post.id).content, content);
  });
});
