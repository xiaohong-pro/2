import { db, ZONES } from './db.js';
import { PartnerAuthAdapter } from './modules/portal/adapters/partner-auth.js';
import { PartnerCacheAdapter } from './modules/portal/adapters/partner-cache.js';
import { verifyOrigin } from './modules/portal/controllers/http.js';
import { verifyCsrf } from './modules/portal/services/sessions.js';
import { signToken, verifyToken } from './auth.js';
import { engineStatus, moderateText, hotnessBatch, reloadEngine, analyzeEmotion } from './engine.js';
import { analyzeSemantics, aiStatus, kbHealth, searchKnowledge, askKnowledge } from './ai.js';
import { getRankings, topicPosts, normalizeWindow } from './rankings.js';
import { buildTwinOverview, getTwinZone, normalizeTwinWindow } from './twin.js';
import { handleOpinionApi, recordEvent } from './opinion.js';
import {
  readRules,
  writeRules,
  validateRule,
  CATEGORIES,
  SEVERITIES,
  ACTIONS
} from './rules.js';

const ADMIN_KEY = process.env.ADMIN_KEY || 'campus-admin';
const AVATAR_COLORS = ['#2F7D62', '#B4693F', '#4C6B8A', '#7A5B8E'];
const colorFor = (id) => AVATAR_COLORS[Number(id) % AVATAR_COLORS.length];

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  const type = req.headers['content-type'] || '';
  if (!type.includes('application/json')) {
    const error = new Error('请求需使用 application/json');
    error.status = 415;
    throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32 * 1024) {
      const error = new Error('请求体过大');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('JSON 格式错误');
    error.status = 400;
    throw error;
  }
}

function currentUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload) return null;
  const user = db.prepare('SELECT status FROM users WHERE id = ?').get(payload.uid);
  return user?.status === 'active' ? payload : null;
}

function requireAdmin(req, res) {
  if ((req.headers['x-admin-key'] || '') === ADMIN_KEY) return true;
  const principal = PartnerAuthAdapter.principal(req);
  if (principal.kind === 'manager') {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      try {
        verifyOrigin(req);
      } catch (error) {
        send(res, error.status || 403, { error: error.message || 'Origin 校验失败' });
        return false;
      }
      if (!verifyCsrf(req, principal)) {
        send(res, 403, { error: 'CSRF 令牌校验失败' });
        return false;
      }
    }
    return true;
  }
  if (principal.kind === 'forbidden') {
    send(res, 403, { error: '当前角色无管理权限' });
    return false;
  }
  send(res, 401, { error: '管理密钥无效或登录已失效' });
  return false;
}

const postWindow = new Map();
function allowPost(userId) {
  const now = Date.now();
  const recent = (postWindow.get(userId) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 10) {
    postWindow.set(userId, recent);
    return false;
  }
  recent.push(now);
  postWindow.set(userId, recent);
  return true;
}

const kbWindow = new Map();
function allowKb(ip) {
  const now = Date.now();
  const recent = (kbWindow.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) {
    kbWindow.set(ip, recent);
    return false;
  }
  recent.push(now);
  kbWindow.set(ip, recent);
  return true;
}

const shareWindow = new Map();
function allowShare(ip) {
  const now = Date.now();
  const recent = (shareWindow.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 30) {
    shareWindow.set(ip, recent);
    return false;
  }
  recent.push(now);
  shareWindow.set(ip, recent);
  return true;
}

const commentWindow = new Map();
function allowComment(userId) {
  const now = Date.now();
  const recent = (commentWindow.get(userId) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 30) {
    commentWindow.set(userId, recent);
    return false;
  }
  recent.push(now);
  commentWindow.set(userId, recent);
  return true;
}

const publicUser = (row) => ({
  id: row.id,
  studentNo: row.student_no,
  name: row.name,
  color: colorFor(row.id)
});

function likedSetFor(viewerId) {
  if (viewerId == null) return new Set();
  const rows = db.prepare('SELECT post_id FROM likes WHERE user_id = ?').all(viewerId);
  return new Set(rows.map((row) => row.post_id));
}

const postOut = (row, viewerId, likedSet = null) => ({
  id: row.id,
  content: row.content,
  zone: row.zone,
  anonymous: Boolean(row.anonymous),
  likeCount: row.like_count,
  commentCount: row.comment_count,
  shareCount: row.share_count,
  status: row.status,
  riskLevel: row.risk_level,
  emotion: row.emotion || 'neutral',
  emotionSource: row.emotion_source || 'cpp',
  ai: Number(row.ai_confidence) > 0
    ? {
        sentiment: row.ai_sentiment,
        score: row.ai_score,
        confidence: row.ai_confidence,
        irony: Boolean(row.ai_irony),
        topic: row.ai_topic,
        intent: row.ai_intent
      }
    : null,
  reviewReason: viewerId != null && viewerId === row.user_id ? row.review_reason : '',
  createdAt: row.created_at,
  liked: likedSet ? likedSet.has(row.id) : false,
  author: {
    name: row.anonymous ? '匿名同学' : row.author_name,
    color: row.anonymous ? '#8B948D' : colorFor(row.user_id)
  },
  mine: viewerId != null && viewerId === row.user_id
});

const commentOut = (row, viewerId) => ({
  id: row.id,
  postId: row.post_id,
  content: row.content,
  createdAt: row.created_at,
  mine: viewerId != null && viewerId === row.user_id,
  author: {
    name: row.author_name,
    color: colorFor(row.user_id)
  }
});

function hamming(a, b) {
  if (!a || !b) return 64;
  let value = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (value) {
    value &= value - 1n;
    count += 1;
  }
  return count;
}

function findDuplicate(simhash) {
  if (!simhash) return null;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const rows = db
    .prepare(
      "SELECT id, simhash FROM posts WHERE simhash <> '' AND created_at >= ? AND status NOT IN ('rejected', 'deleted') ORDER BY id DESC LIMIT 500"
    )
    .all(since);
  const hit = rows.find((row) => hamming(row.simhash, simhash) <= 3);
  return hit ? hit.id : null;
}

async function handleAdmin(req, res, url, method, path) {
  if (!requireAdmin(req, res)) return;

  if (path === '/api/admin/overview' && method === 'GET') {
    const count = (sql, ...params) => db.prepare(sql).get(...params).n;
    const rules = await readRules();
    return send(res, 200, {
      stats: {
        pending: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'pending'"),
        pendingComments: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'pending'"),
        published: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'"),
        rejected: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'rejected'"),
        comments: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'published'"),
        rules: rules.length
      },
      engine: engineStatus()
    });
  }

  if (path === '/api/admin/rules' && method === 'GET') {
    return send(res, 200, {
      rules: await readRules(),
      categories: CATEGORIES,
      severities: SEVERITIES,
      actions: ACTIONS,
      engine: engineStatus()
    });
  }

  if (path === '/api/admin/rules' && method === 'POST') {
    const body = await readJson(req);
    const error = validateRule(body);
    if (error) return send(res, 400, { error });

    const rules = await readRules();
    const word = String(body.word).trim();
    if (rules.some((rule) => rule.word === word)) {
      return send(res, 409, { error: '该词条已存在' });
    }
    rules.push({ word, category: body.category, severity: body.severity, action: body.action });
    await writeRules(rules);
    const reload = await reloadEngine();
    return send(res, 201, { rules: await readRules(), reload, engine: engineStatus() });
  }

  const ruleMatch = path.match(/^\/api\/admin\/rules\/(\d+)$/);
  if (ruleMatch) {
    const index = Number(ruleMatch[1]);
    const rules = await readRules();
    if (index < 0 || index >= rules.length) return send(res, 404, { error: '规则不存在' });

    if (method === 'PUT') {
      const body = await readJson(req);
      const error = validateRule(body);
      if (error) return send(res, 400, { error });

      const word = String(body.word).trim();
      if (rules.some((rule, i) => i !== index && rule.word === word)) {
        return send(res, 409, { error: '该词条已存在' });
      }
      rules[index] = { word, category: body.category, severity: body.severity, action: body.action };
      await writeRules(rules);
      const reload = await reloadEngine();
      return send(res, 200, { rules: await readRules(), reload, engine: engineStatus() });
    }

    if (method === 'DELETE') {
      rules.splice(index, 1);
      await writeRules(rules);
      const reload = await reloadEngine();
      return send(res, 200, { rules: await readRules(), reload, engine: engineStatus() });
    }
  }

  if (path === '/api/admin/queue' && method === 'GET') {
    const posts = db
      .prepare(
        `SELECT p.*, u.name AS author_name, u.student_no
         FROM posts p JOIN users u ON u.id = p.user_id
         WHERE p.status = 'pending'
         ORDER BY p.created_at DESC LIMIT 50`
      )
      .all();
    const comments = db
      .prepare(
        `SELECT c.*, u.name AS author_name, u.student_no
         FROM comments c JOIN users u ON u.id = c.user_id
         WHERE c.status = 'pending'
         ORDER BY c.created_at DESC LIMIT 50`
      )
      .all();

    const items = [
      ...posts.map((row) => ({
        type: 'post',
        id: row.id,
        content: row.content,
        zone: row.zone,
        anonymous: Boolean(row.anonymous),
        author: row.anonymous ? '匿名同学' : row.author_name,
        studentNo: row.student_no,
        riskScore: row.risk_score,
        riskLevel: row.risk_level,
        reason: row.review_reason,
        createdAt: row.created_at
      })),
      ...comments.map((row) => ({
        type: 'comment',
        id: row.id,
        postId: row.post_id,
        content: row.content,
        zone: '',
        anonymous: false,
        author: row.author_name,
        studentNo: row.student_no,
        riskScore: row.risk_score,
        riskLevel: row.risk_level,
        reason: row.review_reason,
        createdAt: row.created_at
      }))
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return send(res, 200, { items: items.slice(0, 50) });
  }

  const reviewMatch = path.match(/^\/api\/admin\/posts\/(\d+)\/review$/);
  if (reviewMatch && method === 'POST') {
    const id = Number(reviewMatch[1]);
    const body = await readJson(req);
    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : '';
    if (!decision) return send(res, 400, { error: 'decision 只能是 approve 或 reject' });

    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
    if (!row) return send(res, 404, { error: '动态不存在' });
    if (row.status !== 'pending') return send(res, 409, { error: '该动态已处理' });

    const status = decision === 'approve' ? 'published' : 'rejected';
    db.prepare('UPDATE posts SET status = ?, reviewed_by = ?, updated_at = ? WHERE id = ?')
      .run(status, 'admin', new Date().toISOString(), id);
    if (decision === 'approve') PartnerCacheAdapter.invalidateRankings();
    return send(res, 200, { id, status });
  }

  const commentReviewMatch = path.match(/^\/api\/admin\/comments\/(\d+)\/review$/);
  if (commentReviewMatch && method === 'POST') {
    const id = Number(commentReviewMatch[1]);
    const body = await readJson(req);
    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : '';
    if (!decision) return send(res, 400, { error: 'decision 只能是 approve 或 reject' });

    const row = db.prepare('SELECT * FROM comments WHERE id = ?').get(id);
    if (!row) return send(res, 404, { error: '评论不存在' });
    if (row.status !== 'pending') return send(res, 409, { error: '该评论已处理' });

    if (decision === 'approve') {
      db.exec('BEGIN');
      try {
        db.prepare("UPDATE comments SET status = 'published' WHERE id = ?").run(id);
        db.prepare('UPDATE posts SET comment_count = comment_count + 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), row.post_id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    } else {
      db.prepare("UPDATE comments SET status = 'rejected' WHERE id = ?").run(id);
    }
    if (decision === 'approve') PartnerCacheAdapter.invalidateRankings();
    return send(res, 200, { id, status: decision === 'approve' ? 'published' : 'rejected' });
  }

  if (path === '/api/admin/engine/reload' && method === 'POST') {
    const reload = await reloadEngine();
    return send(res, 200, { reload, engine: engineStatus() });
  }

  return send(res, 404, { error: '接口不存在' });
}

export async function handleApi(req, res, url) {
  const path = url.pathname;
  const method = req.method;

  if (path.startsWith('/api/opinion/')) {
    return handleOpinionApi(req, res, url, method, path);
  }

  if (path.startsWith('/api/admin/')) {
    return handleAdmin(req, res, url, method, path);
  }

  if (path === '/api/health' && method === 'GET') {
    return send(res, 200, {
      status: 'ok',
      storage: 'sqlite',
      engine: engineStatus(),
      ai: aiStatus(),
      time: new Date().toISOString()
    });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJson(req);
    const studentNo = String(body.studentNo ?? '').trim();
    const name = String(body.name ?? '').trim();
    if (!/^\d{8,12}$/.test(studentNo)) return send(res, 400, { error: '学号应为 8–12 位数字' });
    if (name.length < 2 || name.length > 12) return send(res, 400, { error: '昵称长度需在 2–12 个字符之间' });

    let user = db.prepare('SELECT * FROM users WHERE student_no = ?').get(studentNo);
    if (user && user.status !== 'active') {
      return send(res, 403, { error: '账号已注销或处于注销冷静期' });
    }
    if (user) {
      if (user.name !== name) {
        db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, user.id);
        user.name = name;
      }
    } else {
      const result = db
        .prepare('INSERT INTO users (student_no, name, created_at) VALUES (?, ?, ?)')
        .run(studentNo, name, new Date().toISOString());
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
    }
    return send(res, 200, { token: signToken(user.id), user: publicUser(user) });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const viewer = currentUser(req);
    if (!viewer) return send(res, 401, { error: '登录已失效，请重新登录' });
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(viewer.uid);
    if (!row) return send(res, 401, { error: '账号不存在' });
    return send(res, 200, { user: publicUser(row) });
  }

  if (path === '/api/posts' && method === 'GET') {
    const viewer = currentUser(req);
    const viewerId = viewer ? viewer.uid : null;
    const liked = likedSetFor(viewerId);
    const sort = url.searchParams.get('sort') === 'hot' ? 'hot' : 'new';
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(20, Math.max(1, Number(url.searchParams.get('pageSize')) || 8));
    const zone = url.searchParams.get('zone') || '';

    const conditions = ["p.status = 'published'"];
    const params = [];
    if (zone && ZONES.includes(zone)) {
      conditions.push('p.zone = ?');
      params.push(zone);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const { n: total } = db.prepare(`SELECT COUNT(*) AS n FROM posts p ${where}`).get(...params);

    if (sort === 'hot') {
      const pool = db
        .prepare(
          `SELECT p.*, u.name AS author_name
           FROM posts p JOIN users u ON u.id = p.user_id
           ${where} ORDER BY p.created_at DESC LIMIT 300`
        )
        .all(...params);
      const now = Date.now();
      const scores = await hotnessBatch(
        pool.map((row) => ({
          likeCount: row.like_count,
          commentCount: row.comment_count,
          shareCount: row.share_count,
          ageHours: Math.max(0, (now - new Date(row.created_at).getTime()) / 3_600_000)
        }))
      );
      const ranked = pool
        .map((row, i) => ({
          row,
          score: scores ? scores[i] ?? 0 : row.like_count
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            new Date(b.row.created_at).getTime() - new Date(a.row.created_at).getTime()
        );

      return send(res, 200, {
        items: ranked.slice((page - 1) * pageSize, page * pageSize).map(({ row }) => postOut(row, viewerId, liked)),
        page,
        pageSize,
        total,
        hasMore: page * pageSize < total,
        rankedBy: scores ? 'engine' : 'fallback'
      });
    }

    const rows = db
      .prepare(
        `SELECT p.*, u.name AS author_name
         FROM posts p JOIN users u ON u.id = p.user_id
         ${where} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, (page - 1) * pageSize);

    return send(res, 200, {
      items: rows.map((row) => postOut(row, viewerId, liked)),
      page,
      pageSize,
      total,
      hasMore: page * pageSize < total,
      rankedBy: 'new'
    });
  }

  if (path === '/api/posts' && method === 'POST') {
    const viewer = currentUser(req);
    if (!viewer) return send(res, 401, { error: '请先登录' });
    if (!allowPost(viewer.uid)) return send(res, 429, { error: '发布太频繁，请稍后再试' });

    const body = await readJson(req);
    const content = String(body.content ?? '').trim();
    const zone = String(body.zone ?? '');
    if (!content) return send(res, 400, { error: '内容不能为空' });
    if (content.length > 1000) return send(res, 400, { error: '内容不能超过 1000 字' });
    if (!ZONES.includes(zone)) return send(res, 400, { error: '请选择有效的校园区块' });

    const moderation = (await moderateText(content)) ?? {
      action: 'review',
      riskScore: 50,
      level: 'medium',
      simhash: '',
      hits: [],
      reasons: ['规则引擎不可用，已转人工复核']
    };

    const summary = {
      action: moderation.action,
      riskScore: moderation.riskScore,
      level: moderation.level,
      hits: moderation.hits,
      reasons: moderation.reasons
    };

    if (moderation.action === 'block') {
      return send(res, 422, { error: '内容包含违规信息，已被拦截', moderation: summary });
    }

    let status = moderation.action === 'review' ? 'pending' : 'published';
    let reviewReason = moderation.action === 'review' ? moderation.reasons.join('；') : '';

    const duplicateId = findDuplicate(moderation.simhash);
    if (duplicateId) {
      status = 'pending';
      reviewReason = reviewReason || `疑似与动态 #${duplicateId} 重复`;
    }

    const anonymous = body.anonymous === true ? 1 : 0;
    const sentiment = (await analyzeEmotion(content)) ?? { sentiment: 'neutral', score: 0 };
    const semantic = await analyzeSemantics(content);

    let emotion = sentiment.sentiment || 'neutral';
    let emotionScore = Number(sentiment.score) || 0;
    let emotionSource = 'cpp';
    if (semantic && Number(semantic.confidence) >= 0.6) {
      emotion = semantic.sentiment || emotion;
      emotionScore = Number(semantic.score) || 0;
      emotionSource = 'ai';
    }

    const result = db
      .prepare(
        `INSERT INTO posts
           (user_id, content, anonymous, zone, status, created_at, simhash, risk_score, risk_level, review_reason,
            emotion, emotion_score, cpp_emotion, emotion_source,
            ai_sentiment, ai_score, ai_confidence, ai_irony, ai_topic, ai_intent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        viewer.uid,
        content,
        anonymous,
        zone,
        status,
        new Date().toISOString(),
        moderation.simhash || '',
        moderation.riskScore || 0,
        moderation.level || 'none',
        reviewReason,
        emotion,
        emotionScore,
        sentiment.sentiment || 'neutral',
        emotionSource,
        semantic?.sentiment || '',
        Number(semantic?.score) || 0,
        Number(semantic?.confidence) || 0,
        semantic?.irony ? 1 : 0,
        semantic?.topic || '',
        semantic?.intent || ''
      );
    const row = db
      .prepare(
        `SELECT p.*, u.name AS author_name
         FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`
      )
      .get(result.lastInsertRowid);

    if (status === 'pending') {
      return send(res, 202, {
        post: postOut(row, viewer.uid),
        moderation: summary,
        message: '内容已提交人工复核，通过后进入信息流'
      });
    }

    PartnerCacheAdapter.invalidateRankings();
    return send(res, 201, { post: postOut(row, viewer.uid), moderation: summary });
  }

  const postMatch = path.match(/^\/api\/posts\/(\d+)$/);
  if (postMatch && method === 'GET') {
    const viewer = currentUser(req);
    const viewerId = viewer ? viewer.uid : null;
    const row = db
      .prepare(
        `SELECT p.*, u.name AS author_name
         FROM posts p JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND p.status = 'published'`
      )
      .get(Number(postMatch[1]));
    if (!row) return send(res, 404, { error: '动态不存在或未公开' });
    // 舆情分析：浏览行为入队（同一用户 10 分钟内在分析模块计一次）
    try {
      const actor = viewerId ? `u${viewerId}` : `ip${req.socket.remoteAddress || 'local'}`;
      const slot = Math.floor(Date.now() / (10 * 60 * 1000));
      recordEvent({
        eventId: `view:${row.id}:${actor}:${slot}`,
        postId: row.id,
        zone: row.zone,
        userId: actor,
        behaviorType: 'view'
      });
    } catch {
      // 埋点失败不影响详情读取
    }
    return send(res, 200, postOut(row, viewerId, likedSetFor(viewerId)));
  }

  const shareMatch = path.match(/^\/api\/posts\/(\d+)\/share$/);
  if (shareMatch && method === 'POST') {
    if (!allowShare(req.socket.remoteAddress || 'unknown')) {
      return send(res, 429, { error: '操作过于频繁，请稍后再试' });
    }
    const postId = Number(shareMatch[1]);
    const post = db
      .prepare("SELECT id, zone FROM posts WHERE id = ? AND status = 'published'")
      .get(postId);
    if (!post) return send(res, 404, { error: '动态不存在' });

    db.prepare('UPDATE posts SET share_count = share_count + 1 WHERE id = ?').run(postId);
    const { share_count: shareCount } = db
      .prepare('SELECT share_count FROM posts WHERE id = ?')
      .get(postId);
// 舆情分析：转发行为入队（同一用户 24 小时内在分析模块计一次）
    try {
      const viewer = currentUser(req);
      const actor = viewer ? `u${viewer.uid}` : `ip${req.socket.remoteAddress || 'local'}`;
      recordEvent({
        eventId: `repost:${postId}:${actor}:${Date.now()}`,
        postId,
        zone: post.zone,
        userId: actor,
        behaviorType: 'repost'
      });
    } catch {
      // 埋点失败不影响分享计数
    }
    PartnerCacheAdapter.invalidateRankings();
    return send(res, 200, { shareCount });
  }

  const likeMatch = path.match(/^\/api\/posts\/(\d+)\/like$/);
  if (likeMatch && method === 'POST') {
    const viewer = currentUser(req);
    if (!viewer) return send(res, 401, { error: '请先登录' });

    const postId = Number(likeMatch[1]);
    const post = db
      .prepare("SELECT id FROM posts WHERE id = ? AND status = 'published'")
      .get(postId);
    if (!post) return send(res, 404, { error: '动态不存在' });

    const existing = db
      .prepare('SELECT 1 AS hit FROM likes WHERE user_id = ? AND post_id = ?')
      .get(viewer.uid, postId);

    db.exec('BEGIN');
    try {
      if (existing) {
        db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(viewer.uid, postId);
        db.prepare('UPDATE posts SET like_count = MAX(0, like_count - 1) WHERE id = ?').run(postId);
      } else {
        db.prepare('INSERT INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(
          viewer.uid,
          postId,
          new Date().toISOString()
        );
        db.prepare('UPDATE posts SET like_count = like_count + 1 WHERE id = ?').run(postId);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const { like_count: likeCount } = db
      .prepare('SELECT like_count FROM posts WHERE id = ?')
      .get(postId);
    PartnerCacheAdapter.invalidateRankings();
    return send(res, 200, { liked: !existing, likeCount });
  }

  const commentsMatch = path.match(/^\/api\/posts\/(\d+)\/comments$/);
  if (commentsMatch && (method === 'GET' || method === 'POST')) {
    const postId = Number(commentsMatch[1]);
    const post = db.prepare('SELECT id, status FROM posts WHERE id = ?').get(postId);
    if (!post) return send(res, 404, { error: '动态不存在' });

    if (method === 'GET') {
      if (post.status !== 'published') return send(res, 404, { error: '动态不存在或未公开' });
      const viewer = currentUser(req);
      const rows = db
        .prepare(
          `SELECT c.*, u.name AS author_name
           FROM comments c JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ? AND c.status = 'published'
           ORDER BY c.created_at ASC LIMIT 100`
        )
        .all(postId);
      return send(res, 200, { items: rows.map((row) => commentOut(row, viewer ? viewer.uid : null)) });
    }

    const viewer = currentUser(req);
    if (!viewer) return send(res, 401, { error: '请先登录' });
    if (!allowComment(viewer.uid)) return send(res, 429, { error: '评论太频繁，请稍后再试' });
    if (post.status !== 'published') return send(res, 409, { error: '该动态暂不可评论' });

    const body = await readJson(req);
    const content = String(body.content ?? '').trim();
    if (!content) return send(res, 400, { error: '评论不能为空' });
    if (content.length > 300) return send(res, 400, { error: '评论不能超过 300 字' });

    const moderation = (await moderateText(content)) ?? {
      action: 'review',
      riskScore: 50,
      level: 'medium',
      hits: [],
      reasons: ['规则引擎不可用，已转人工复核']
    };
    const summary = {
      action: moderation.action,
      riskScore: moderation.riskScore,
      level: moderation.level,
      hits: moderation.hits,
      reasons: moderation.reasons
    };

    if (moderation.action === 'block') {
      return send(res, 422, { error: '评论包含违规信息，已被拦截', moderation: summary });
    }

    const status = moderation.action === 'review' ? 'pending' : 'published';
    const reviewReason = moderation.action === 'review' ? moderation.reasons.join('；') : '';

    db.exec('BEGIN');
    let commentId;
    try {
      const result = db
        .prepare(
          `INSERT INTO comments (post_id, user_id, content, status, risk_score, risk_level, review_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          postId,
          viewer.uid,
          content,
          status,
          moderation.riskScore || 0,
          moderation.level || 'none',
          reviewReason,
          new Date().toISOString()
        );
      commentId = Number(result.lastInsertRowid);
      if (status === 'published') {
        db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(postId);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const row = db
      .prepare(
        `SELECT c.*, u.name AS author_name
         FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`
      )
      .get(commentId);

    if (status === 'pending') {
      return send(res, 202, {
        comment: commentOut(row, viewer.uid),
        moderation: summary,
        message: '评论已提交人工复核，通过后展示'
      });
    }
    PartnerCacheAdapter.invalidateRankings();
    return send(res, 201, { comment: commentOut(row, viewer.uid), moderation: summary });
  }

  if (path === '/api/analytics/overview' && method === 'GET') {
    const now = Date.now();
    const since24 = new Date(now - 24 * 3600 * 1000).toISOString();
    const one = (sql, ...params) => db.prepare(sql).get(...params)?.n || 0;

    const published = one("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'");
    const last24h = one(
      "SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND created_at >= ?",
      since24
    );
    const pending = one("SELECT COUNT(*) AS n FROM posts WHERE status = 'pending'");
    const pendingComments = one("SELECT COUNT(*) AS n FROM comments WHERE status = 'pending'");
    const comments = one("SELECT COUNT(*) AS n FROM comments WHERE status = 'published'");
    const likes = one('SELECT COUNT(*) AS n FROM likes');

    const sentimentRows = db
      .prepare(
        "SELECT CASE WHEN emotion IN ('positive','negative') THEN emotion ELSE 'neutral' END AS key, COUNT(*) AS n FROM posts WHERE status = 'published' GROUP BY key"
      )
      .all();
    const sentiment = { positive: 0, neutral: 0, negative: 0 };
    sentimentRows.forEach((row) => {
      sentiment[row.key] = row.n;
    });
    const avgScore =
      db.prepare("SELECT AVG(emotion_score) AS s FROM posts WHERE status = 'published'").get().s || 0;

    const riskRows = db
      .prepare("SELECT risk_level AS key, COUNT(*) AS n FROM posts WHERE status = 'published' GROUP BY risk_level")
      .all();
    const risk = { none: 0, low: 0, medium: 0, high: 0 };
    riskRows.forEach((row) => {
      if (row.key in risk) risk[row.key] = row.n;
    });

    const hourMs = 3600 * 1000;
    const base = new Date(now);
    base.setMinutes(0, 0, 0);
    const baseTime = base.getTime() - 23 * hourMs;
    const trend = Array.from({ length: 24 }, (_, i) => {
      const stamp = new Date(baseTime + i * hourMs);
      return {
        hour: stamp.toISOString(),
        label: `${String(stamp.getHours()).padStart(2, '0')}:00`,
        posts: 0,
        negative: 0
      };
    });
    db.prepare("SELECT created_at, emotion FROM posts WHERE status = 'published' AND created_at >= ?")
      .all(new Date(baseTime).toISOString())
      .forEach((row) => {
        const index = Math.floor((new Date(row.created_at).getTime() - baseTime) / hourMs);
        if (index >= 0 && index < 24) {
          trend[index].posts += 1;
          if (row.emotion === 'negative') trend[index].negative += 1;
        }
      });

    const zoneRows = db
      .prepare(
        `SELECT zone,
                COUNT(*) AS posts,
                COALESCE(SUM(like_count), 0) AS likes,
                COALESCE(SUM(comment_count), 0) AS comments,
                COALESCE(SUM(CASE WHEN emotion = 'negative' THEN 1 ELSE 0 END), 0) AS negative
         FROM posts WHERE status = 'published' GROUP BY zone`
      )
      .all();
    const zoneMap = new Map(zoneRows.map((row) => [row.zone, row]));
    const zones = ZONES.map((name) => {
      const row = zoneMap.get(name) || { posts: 0, likes: 0, comments: 0, negative: 0 };
      return {
        name,
        posts: row.posts,
        likes: row.likes,
        comments: row.comments,
        negative: row.negative,
        negativeRatio: row.posts ? row.negative / row.posts : 0,
        heat: row.likes + row.comments * 3
      };
    }).sort((a, b) => b.heat - a.heat);

    const pool = db
      .prepare(
        `SELECT p.*, u.name AS author_name FROM posts p JOIN users u ON u.id = p.user_id
         WHERE p.status = 'published' AND p.created_at >= ?
         ORDER BY p.created_at DESC LIMIT 100`
      )
      .all(new Date(now - 7 * 24 * 3600 * 1000).toISOString());
    const scores = await hotnessBatch(
      pool.map((row) => ({
        likeCount: row.like_count,
        commentCount: row.comment_count,
        shareCount: row.share_count,
        ageHours: Math.max(0, (now - new Date(row.created_at).getTime()) / 3600000)
      }))
    );
    const hotPosts = pool
      .map((row, i) => ({
        id: row.id,
        content: row.content,
        zone: row.zone,
        likeCount: row.like_count,
        commentCount: row.comment_count,
        emotion: row.emotion || 'neutral',
        score: scores ? scores[i] ?? 0 : row.like_count
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const aiRows = db
      .prepare(
        `SELECT ai_topic, ai_irony, ai_sentiment, ai_confidence, cpp_emotion, emotion_source
         FROM posts WHERE status = 'published'`
      )
      .all();
    const aiTopicCounts = new Map();
    let aiAnalyzed = 0;
    let aiIrony = 0;
    let aiCorrected = 0;
    aiRows.forEach((row) => {
      if (Number(row.ai_confidence) > 0) aiAnalyzed += 1;
      if (row.ai_irony) aiIrony += 1;
      if (row.emotion_source === 'ai' && row.cpp_emotion && row.ai_sentiment !== row.cpp_emotion) {
        aiCorrected += 1;
      }
      if (row.ai_topic) {
        aiTopicCounts.set(row.ai_topic, (aiTopicCounts.get(row.ai_topic) || 0) + 1);
      }
    });
    const aiTopics = [...aiTopicCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return send(res, 200, {
      generatedAt: new Date().toISOString(),
      totals: { published, last24h, pending, pendingComments, comments, likes },
      sentiment: { ...sentiment, avgScore: Number(avgScore.toFixed(3)) },
      risk,
      trend,
      zones,
      hotPosts,
      ai: {
        ...aiStatus(),
        analyzed: aiAnalyzed,
        irony: aiIrony,
        corrected: aiCorrected,
        topics: aiTopics
      },
      engine: engineStatus()
    });
  }

  if (path === '/api/kb/health' && method === 'GET') {
    const state = await kbHealth();
    if (!state) return send(res, 503, { error: '知识库服务不可用' });
    return send(res, 200, state);
  }

  if (path === '/api/kb/search' && method === 'POST') {
    const body = await readJson(req);
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query || query.length > 120) {
      return send(res, 400, { error: 'query 需为 1–120 个字符' });
    }
    const topK = Math.min(8, Math.max(1, Number(body.topK) || 4));
    const data = await searchKnowledge(query, topK);
    if (!data) return send(res, 503, { error: '知识库服务不可用' });
    return send(res, 200, data);
  }

  if (path === '/api/kb/ask' && method === 'POST') {
    if (!allowKb(req.socket.remoteAddress || 'unknown')) {
      return send(res, 429, { error: '提问过于频繁，请稍后再试' });
    }
    const body = await readJson(req);
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 200) {
      return send(res, 400, { error: 'question 需为 1–200 个字符' });
    }
    const data = await askKnowledge(question);
    if (!data) return send(res, 503, { error: '知识库服务不可用' });
    return send(res, 200, data);
  }

  if (path === '/api/zones' && method === 'GET') {
    const rows = db
      .prepare("SELECT zone, COUNT(*) AS n FROM posts WHERE status = 'published' GROUP BY zone")
      .all();
    const counts = new Map(rows.map((row) => [row.zone, row.n]));
    return send(res, 200, {
      zones: ZONES.map((name) => ({ name, posts: counts.get(name) || 0 }))
    });
  }

  if (path === '/api/rankings' && method === 'GET') {
    const windowKey = normalizeWindow(url.searchParams.get('window') || '24h');
    return send(res, 200, await getRankings(windowKey));
  }

  if (path === '/api/twin/overview' && method === 'GET') {
    const windowKey = normalizeTwinWindow(url.searchParams.get('window') || '24h');
    return send(res, 200, buildTwinOverview(windowKey));
  }

  const twinZoneMatch = path.match(/^\/api\/twin\/zones\/([^/]+)$/);
  if (twinZoneMatch && method === 'GET') {
    let zoneId = twinZoneMatch[1];
    try {
      zoneId = decodeURIComponent(zoneId);
    } catch {
      // 保留原始片段
    }
    const windowKey = normalizeTwinWindow(url.searchParams.get('window') || '24h');
    const data = getTwinZone(zoneId.trim(), windowKey);
    if (!data) return send(res, 404, { error: '区块不存在' });
    return send(res, 200, data);
  }

  const topicMatch = path.match(/^\/api\/topics\/([^/]+)\/posts$/);
  if (topicMatch && method === 'GET') {
    let word = topicMatch[1];
    try {
      word = decodeURIComponent(word);
    } catch {
      // 保留原始片段
    }
    word = word.trim();
    if (!word || word.length > 40) return send(res, 400, { error: '话题词不合法' });

    const viewer = currentUser(req);
    const viewerId = viewer ? viewer.uid : null;
    const windowKey = normalizeWindow(url.searchParams.get('window') || '24h');
    const rows = await topicPosts(word, windowKey);
    const liked = likedSetFor(viewerId);

    return send(res, 200, {
      word,
      window: windowKey,
      total: rows.length,
      items: rows.map((row) => ({
        ...postOut(row, viewerId, liked),
        score: Number(row.score.toFixed(1))
      })),
      engine: engineStatus()
    });
  }

  return send(res, 404, { error: '接口不存在' });
}
