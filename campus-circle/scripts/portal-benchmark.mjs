import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

if (process.env.PORTAL_BENCH_CONFIRM_ISOLATED !== '1') {
  throw new Error('基准会写入测试数据；仅在隔离环境设置 PORTAL_BENCH_CONFIRM_ISOLATED=1');
}
const base = (process.env.PORTAL_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const studentNo = process.env.PORTAL_BENCH_STUDENT_NO;
const password = process.env.PORTAL_BENCH_PASSWORD;
if (!studentNo || !password) throw new Error('请设置 PORTAL_BENCH_STUDENT_NO 和 PORTAL_BENCH_PASSWORD');
if (!process.env.PORTAL_DB_PATH) throw new Error('请设置与被测隔离服务一致的 PORTAL_DB_PATH');

const postCount = Number(process.env.PORTAL_BENCH_POSTS || 10000);
const samples = Number(process.env.PORTAL_BENCH_SAMPLES || 100);
const concurrency = Number(process.env.PORTAL_BENCH_CONCURRENCY || 50);
if (!Number.isInteger(postCount) || postCount < 50 || !Number.isInteger(samples) || samples < 50 ||
  !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 200) {
  throw new Error('posts 至少 50、samples 至少 50，concurrency 需为 1–200');
}

const database = new DatabaseSync(resolve(process.env.PORTAL_DB_PATH));
database.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
const client = { cookie: '', csrf: '' };
const runId = randomUUID();
const fixtureIds = [];
const apiPostIds = [];

async function request(method, path, body, key) {
  const headers = { Cookie: client.cookie, Origin: base };
  if (client.csrf) headers['X-CSRF-Token'] = client.csrf;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json();
    return { status: response.status, headers: response.headers, payload };
  } catch {
    return { status: 0, headers: new Headers(), payload: null };
  }
}

function percentile(sorted, ratio) {
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

async function measure(name, count, parallel, acceptable, targetMs, operation) {
  const durations = [];
  const failures = [];
  let cursor = 0;
  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= count) return;
      const started = performance.now();
      const result = await operation(index);
      durations.push(performance.now() - started);
      const validEnvelope = result.payload && result.payload.data !== undefined && result.payload.meta?.requestId;
      failures.push(!acceptable.includes(result.status) || !validEnvelope);
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, count) }, () => worker()));
  const sorted = [...durations].sort((a, b) => a - b);
  const errors = failures.filter(Boolean).length;
  const result = {
    samples: durations.length,
    p50Ms: Number(percentile(sorted, 0.5).toFixed(2)),
    p95Ms: Number(percentile(sorted, 0.95).toFixed(2)),
    maxMs: Number((sorted.at(-1) || 0).toFixed(2)),
    errorRate: durations.length ? errors / durations.length : 1,
    targetP95Ms: targetMs
  };
  result.pass = result.p95Ms <= targetMs && result.errorRate < 0.01 && durations.length === count;
  return result;
}

function insertFixtures() {
  const user = database.prepare('SELECT id FROM users WHERE student_no = ?').get(studentNo);
  if (!user) throw new Error('基准账号不在指定隔离数据库中');
  database.exec('BEGIN IMMEDIATE');
  try {
    database.prepare('DELETE FROM posts WHERE content LIKE ?').run('benchmark-fixture-%');
    const insert = database.prepare(`INSERT INTO posts
      (user_id, content, zone, status, like_count, comment_count, share_count, created_at, updated_at, emotion, cpp_emotion)
      VALUES (?, ?, ?, 'published', ?, ?, ?, ?, ?, 'neutral', 'neutral') RETURNING id`);
    const zones = ['宿舍区', '教学楼 A', '图书馆', '第三食堂', '操场'];
    const now = Date.now();
    for (let index = 0; index < postCount; index += 1) {
      const createdAt = new Date(now - (index % 10080) * 60_000).toISOString();
      const row = insert.get(user.id, `benchmark-fixture-${runId}-${index} 校园动态`, zones[index % zones.length],
        index % 17, index % 7, index % 3, createdAt, createdAt);
      fixtureIds.push(Number(row.id));
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function cleanup() {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.prepare('DELETE FROM posts WHERE content LIKE ?').run(`benchmark-fixture-${runId}-%`);
    if (apiPostIds.length) {
      const marks = apiPostIds.map(() => '?').join(',');
      database.prepare(`DELETE FROM posts WHERE id IN (${marks})`).run(...apiPostIds);
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

try {
  const login = await request('POST', '/api/portal/auth/login', { studentNo, password });
  if (login.status !== 200) throw new Error(`基准登录失败：HTTP ${login.status}`);
  client.cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
  client.csrf = login.payload.data.csrfToken;
  if (login.payload.data.user.mustChangePassword) {
    const nextPassword = `BenchmarkA9${randomBytes(15).toString('base64url')}`;
    const changed = await request('POST', '/api/portal/auth/password', { currentPassword: password, newPassword: nextPassword });
    if (changed.status !== 200) throw new Error(`基准账号首登改密失败：HTTP ${changed.status}`);
  }

  insertFixtures();
  const health = await request('GET', '/api/health');
  const engineReady = Boolean(health.payload?.engine?.ready);
  const warmFeed = await request('GET', '/api/portal/posts?sort=hot&limit=20');
  if (warmFeed.status !== 200) throw new Error(`热门信息流预热失败：HTTP ${warmFeed.status}`);
  const warmRanking = await request('GET', '/api/portal/rankings?window=24h');
  if (warmRanking.status !== 200) throw new Error('热榜预热失败；请确认隔离服务的 C++ 引擎正常运行');

  const metrics = {};
  metrics.home = await measure('home', samples, concurrency, [200], 500,
    () => request('GET', '/api/portal/home'));
  metrics.feedNew = await measure('feedNew', samples, concurrency, [200], 500,
    () => request('GET', '/api/portal/posts?sort=new&limit=20'));
  metrics.feedHot = await measure('feedHot', samples, concurrency, [200], 500,
    () => request('GET', '/api/portal/posts?sort=hot&limit=20'));
  metrics.rankingCached = await measure('rankingCached', samples, concurrency, [200], 200,
    () => request('GET', '/api/portal/rankings?window=24h'));
  metrics.publish = await measure('publish', 5, 5, [201, 202], 1000, async (index) => {
    const result = await request('POST', '/api/portal/posts', {
      content: `benchmark-api-${runId}-${index} 正常校园分享`,
      zone: '图书馆', anonymous: false
    }, `benchmark-post-${runId}-${index}`);
    if ([201, 202].includes(result.status) && result.payload?.data?.post?.id) apiPostIds.push(result.payload.data.post.id);
    return result;
  });
  metrics.edit = await measure('edit', apiPostIds.length, Math.max(1, apiPostIds.length), [202], 1000,
    (index) => request('PATCH', `/api/portal/posts/${apiPostIds[index]}`, { content: `benchmark-edit-${runId}-${index} 编辑后审核` }));
  metrics.likeWrite = await measure('likeWrite', 50, concurrency, [200], 1000,
    (index) => request('PUT', `/api/portal/posts/${fixtureIds[index]}/like`));

  const pass = Object.values(metrics).every((item) => item.pass);
  process.stdout.write(`${JSON.stringify({
    status: pass ? 'pass' : 'fail',
    measuredAt: new Date().toISOString(),
    runtime: process.version,
    engineReady,
    config: { posts: postCount, samples, concurrency },
    note: '结果为当前机器实测；只有 2C4G、10000 条动态和 50 并发配置对应规格基线。',
    metrics
  }, null, 2)}\n`);
  if (!pass) process.exitCode = 1;
} finally {
  try {
    cleanup();
  } finally {
    database.close();
  }
}
