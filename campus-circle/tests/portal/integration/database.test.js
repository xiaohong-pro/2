import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const directory = mkdtempSync(join(tmpdir(), 'campus-portal-data-'));
process.env.PORTAL_DB_PATH = join(directory, 'isolated.db');
const { db } = await import('../../../src/db.js');
const { withTransaction } = await import('../../../src/modules/portal/repositories/database.js');
const { duplicateCandidates, softDeletePost } = await import('../../../src/modules/portal/repositories/posts.js');
const { insertComment, insertReport, setLike } = await import('../../../src/modules/portal/repositories/interactions.js');
const { beginIdempotency, completeIdempotency } = await import('../../../src/modules/portal/repositories/idempotency.js');
const { cancelDeletionRequest, executeDeletionRequest } = await import('../../../src/modules/portal/repositories/deletion.js');
const { editPost } = await import('../../../src/modules/portal/services/posts.js');
const { comment } = await import('../../../src/modules/portal/services/interactions.js');
const { idempotent } = await import('../../../src/modules/portal/services/idempotency.js');
const { EngineAdapter } = await import('../../../src/modules/portal/adapters/engine.js');
const { AiAdapter } = await import('../../../src/modules/portal/adapters/ai.js');
const { PortalError } = await import('../../../src/modules/portal/errors.js');

const now = new Date().toISOString();
db.exec(`DELETE FROM portal_idempotency_keys; DELETE FROM portal_audit_logs; DELETE FROM portal_reports;
  DELETE FROM portal_deletion_requests; DELETE FROM portal_sessions; DELETE FROM likes; DELETE FROM comments; DELETE FROM posts; DELETE FROM users;`);
const userId = Number(db.prepare(`INSERT INTO users (student_no, name, role, status, created_at, updated_at)
  VALUES ('8000000001', '集成学生', 'student', 'active', ?, ?)`).run(now, now).lastInsertRowid);
const otherId = Number(db.prepare(`INSERT INTO users (student_no, name, role, status, created_at, updated_at)
  VALUES ('8000000002', '另一学生', 'student', 'active', ?, ?)`).run(now, now).lastInsertRowid);
const postId = Number(db.prepare(`INSERT INTO posts
  (user_id, content, zone, status, simhash, created_at, updated_at) VALUES (?, '集成测试动态', '图书馆', 'published', '0123456789abcdef', ?, ?)`)
  .run(userId, now, now).lastInsertRowid);

test.after(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

test('点赞目标状态和计数在同一事务中保持幂等', () => {
  const first = withTransaction(() => setLike(userId, postId, true));
  const repeated = withTransaction(() => setLike(userId, postId, true));
  assert.deepEqual([first.likeCount, first.changed, repeated.likeCount, repeated.changed], [1, true, 1, false]);
  const removed = withTransaction(() => setLike(userId, postId, false));
  const removedAgain = withTransaction(() => setLike(userId, postId, false));
  assert.deepEqual([removed.likeCount, removed.changed, removedAgain.likeCount], [0, true, 0]);
});

test('评论发布计数事务化且参数化内容原样保存', () => {
  const content = "参数化 '); DROP TABLE users;-- <img src=x>";
  const row = withTransaction(() => insertComment(postId, userId, content, { riskScore: 0, level: 'none' }, 'published', ''));
  assert.equal(row.content, content);
  assert.equal(db.prepare('SELECT comment_count FROM posts WHERE id = ?').get(postId).comment_count, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
});

test('举报唯一约束和幂等记录返回首次响应', () => {
  const input = { targetType: 'post', targetId: postId, reason: 'spam', details: '' };
  assert.equal(withTransaction(() => insertReport(userId, input)).existing, false);
  assert.equal(withTransaction(() => insertReport(userId, input)).existing, true);
  const route = '/api/portal/posts';
  const begin = beginIdempotency(userId, route, 'integration-key-1', 'hash-a');
  assert.equal(begin.execute, true);
  assert.equal(beginIdempotency(userId, route, 'integration-key-1', 'hash-a').inProgress, true);
  assert.equal(beginIdempotency(userId, route, 'integration-key-1', 'hash-b').conflict, true);
  completeIdempotency(userId, route, 'integration-key-1', 201, { data: { id: 42 }, meta: {} });
  const replay = beginIdempotency(userId, route, 'integration-key-1', 'hash-a').replay;
  assert.equal(replay.status, 201);
  assert.equal(replay.payload.data.id, 42);
});

test('软删除内容不参与 SimHash 查重候选', () => {
  assert.equal(duplicateCandidates(new Date(0).toISOString()).some((row) => row.id === postId), true);
  assert.equal(softDeletePost(postId), 1);
  assert.equal(duplicateCandidates(new Date(0).toISOString()).some((row) => row.id === postId), false);
  assert.equal(db.prepare('SELECT status FROM posts WHERE id = ?').get(postId).status, 'deleted');
});

test('异步编辑期间删除动态不会复活内容', async () => {
  const raceId = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, created_at, updated_at)
    VALUES (?, '编辑竞争原动态', '图书馆', 'published', ?, ?)`).run(userId, now, now).lastInsertRowid);
  const originals = { moderate: EngineAdapter.moderate, emotion: EngineAdapter.emotion, analyze: AiAdapter.analyze };
  let releaseModeration;
  EngineAdapter.moderate = () => new Promise((resolve) => {
    releaseModeration = () => resolve({ action: 'allow', riskScore: 0, level: 'none', simhash: '', hits: [], reasons: [] });
  });
  EngineAdapter.emotion = async () => ({ sentiment: 'neutral', score: 0 });
  AiAdapter.analyze = async () => null;
  try {
    const pending = editPost({ user: { id: userId, role: 'student' }, requestId: 'req_edit_race' }, raceId, {
      content: '编辑竞争新内容', zone: '图书馆', anonymous: false
    });
    await new Promise((resolve) => setImmediate(resolve));
    softDeletePost(raceId);
    releaseModeration();
    await assert.rejects(pending, (error) => error.code === 'POST_STATE_CONFLICT');
    assert.equal(db.prepare('SELECT status FROM posts WHERE id = ?').get(raceId).status, 'deleted');
  } finally {
    EngineAdapter.moderate = originals.moderate;
    EngineAdapter.emotion = originals.emotion;
    AiAdapter.analyze = originals.analyze;
  }
});

test('异步评论审核后会在事务内复查动态状态', async () => {
  const raceId = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, created_at, updated_at)
    VALUES (?, '评论竞争原动态', '图书馆', 'published', ?, ?)`).run(userId, now, now).lastInsertRowid);
  const original = EngineAdapter.moderate;
  let releaseModeration;
  EngineAdapter.moderate = () => new Promise((resolve) => {
    releaseModeration = () => resolve({ action: 'allow', riskScore: 0, level: 'none', hits: [], reasons: [] });
  });
  try {
    const pending = comment({ user: { id: userId, role: 'student' }, requestId: 'req_comment_race' }, raceId, { content: '竞争评论' });
    await new Promise((resolve) => setImmediate(resolve));
    softDeletePost(raceId);
    releaseModeration();
    await assert.rejects(pending, (error) => error.code === 'POST_NOT_FOUND');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM comments WHERE post_id = ?').get(raceId).n, 0);
  } finally {
    EngineAdapter.moderate = original;
  }
});

test('限流错误不会写入幂等缓存', async () => {
  const context = { user: { id: userId, role: 'student' } };
  let attempts = 0;
  const operation = async () => {
    attempts += 1;
    if (attempts === 1) throw new PortalError(429, 'RATE_LIMITED', '请稍后重试');
    return { status: 200, data: { ok: true }, meta: {} };
  };
  await assert.rejects(
    idempotent(context, '/api/portal/test-rate-limit', 'rate-limit-key', { value: 1 }, operation),
    (error) => error.status === 429
  );
  const result = await idempotent(context, '/api/portal/test-rate-limit', 'rate-limit-key', { value: 1 }, operation);
  assert.equal(result.data.ok, true);
  assert.equal(attempts, 2);
});

test('注销撤销可恢复，到期执行清除标识并匿名化内容', () => {
  const livePost = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, created_at, updated_at)
    VALUES (?, '注销后保留的匿名内容', '宿舍区', 'published', ?, ?)`).run(userId, now, now).lastInsertRowid);
  const otherPost = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, created_at, updated_at)
    VALUES (?, '其他人的动态', '操场', 'published', ?, ?)`).run(otherId, now, now).lastInsertRowid);
  withTransaction(() => setLike(userId, otherPost, true));
  const sessionId = '11111111-1111-4111-8111-111111111111';
  db.prepare(`INSERT INTO portal_sessions
    (id, user_id, token_hash, csrf_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
    VALUES (?, ?, 'token-hash', 'csrf-hash', ?, ?, '2099-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z')`)
    .run(sessionId, userId, now, now);
  db.prepare(`INSERT INTO portal_deletion_requests (user_id, requested_at, execute_at, status)
    VALUES (?, ?, '2099-01-01T00:00:00.000Z', 'pending')`).run(userId, now);
  db.prepare("UPDATE users SET status = 'deletion_pending' WHERE id = ?").run(userId);
  assert.equal(cancelDeletionRequest(userId).status, 'cancelled');
  assert.equal(db.prepare('SELECT status FROM users WHERE id = ?').get(userId).status, 'active');
  db.prepare(`UPDATE portal_deletion_requests SET status = 'pending', execute_at = '2000-01-01T00:00:00.000Z',
    cancelled_at = NULL WHERE user_id = ?`).run(userId);
  db.prepare("UPDATE users SET status = 'deletion_pending' WHERE id = ?").run(userId);
  const request = db.prepare('SELECT * FROM portal_deletion_requests WHERE user_id = ?').get(userId);
  assert.equal(executeDeletionRequest(request, 'deleted_test_identifier'), true);
  const deleted = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  assert.equal(deleted.student_no, 'deleted_test_identifier');
  assert.equal(deleted.name, '已注销用户');
  assert.equal(deleted.status, 'deleted');
  assert.equal(db.prepare('SELECT anonymous FROM posts WHERE id = ?').get(livePost).anonymous, 1);
  assert.notEqual(db.prepare('SELECT revoked_at FROM portal_sessions WHERE id = ?').get(sessionId).revoked_at, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM likes WHERE user_id = ?').get(userId).n, 0);
  assert.equal(db.prepare('SELECT like_count FROM posts WHERE id = ?').get(otherPost).like_count, 0);
});
