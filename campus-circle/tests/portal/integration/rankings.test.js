import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const directory = mkdtempSync(join(tmpdir(), 'campus-portal-ranking-'));
process.env.PORTAL_DB_PATH = join(directory, 'isolated.db');
const { db } = await import('../../../src/db.js');
const { EngineAdapter } = await import('../../../src/modules/portal/adapters/engine.js');
const { getPortalRankings, invalidatePortalRankings } = await import('../../../src/modules/portal/services/rankings.js');
const { buildTwinOverview } = await import('../../../src/twin.js');
db.exec('DELETE FROM likes; DELETE FROM comments; DELETE FROM posts; DELETE FROM users;');
const now = new Date().toISOString();
const userId = Number(db.prepare("INSERT INTO users (student_no, name, created_at, updated_at) VALUES ('8100000001', '榜单用户', ?, ?)")
  .run(now, now).lastInsertRowid);
db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
  VALUES (?, '图书馆学习互助', '图书馆', 'published', 3, ?, ?)`).run(userId, now, now);
db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
  VALUES (?, '已删除不应进入榜单', '图书馆', 'deleted', 1000, ?, ?)`).run(userId, now, now);
db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
  VALUES (?, '待审核不应进入榜单', '图书馆', 'pending', 1000, ?, ?)`).run(userId, now, now);
db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
  VALUES (?, '已拒绝不应进入榜单', '图书馆', 'rejected', 1000, ?, ?)`).run(userId, now, now);

test.after(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

test('伙伴数字孪生只统计已公开实时动态并保留演示样本', () => {
  const overview = buildTwinOverview('24h');
  assert.equal(overview.summary.livePosts, 1);
  assert.equal(overview.summary.samplePosts > 0, true);
});

test('热榜构建期间发生写入时不会缓存旧结果', async () => {
  const originalHotness = EngineAdapter.hotness;
  const originalKeywords = EngineAdapter.keywords;
  let calls = 0;
  let releaseFirst;
  EngineAdapter.hotness = async (items) => {
    calls += 1;
    if (calls === 1) await new Promise((resolve) => { releaseFirst = resolve; });
    const values = items.map(() => 12.5);
    values.source = 'engine';
    return values;
  };
  EngineAdapter.keywords = async () => [];
  try {
    invalidatePortalRankings();
    const pending = getPortalRankings('24h');
    await new Promise((resolve) => setImmediate(resolve));
    db.prepare("UPDATE posts SET status = 'deleted' WHERE content = '图书馆学习互助'").run();
    invalidatePortalRankings();
    releaseFirst();
    const result = await pending;
    assert.equal(calls >= 2, true);
    assert.equal(result.meta.stale, false);
    assert.equal(result.data.totals.posts, 0);
  } finally {
    db.prepare("UPDATE posts SET status = 'published' WHERE content = '图书馆学习互助'").run();
    invalidatePortalRankings();
    EngineAdapter.hotness = originalHotness;
    EngineAdapter.keywords = originalKeywords;
  }
});

test('热榜依赖失败时有缓存返回 stale，无缓存返回 503', async () => {
  const originalHotness = EngineAdapter.hotness;
  const originalKeywords = EngineAdapter.keywords;
  try {
    EngineAdapter.hotness = async (items) => {
      const values = items.map(() => 12.5);
      values.source = 'engine';
      return values;
    };
    EngineAdapter.keywords = async () => [{ word: '图书馆' }];
    invalidatePortalRankings();
    const fresh = await getPortalRankings('24h');
    assert.equal(fresh.meta.stale, false);
    assert.equal(fresh.data.totals.posts, 1);
    assert.equal(fresh.data.hotPosts[0].score, 12.5);
    EngineAdapter.hotness = async () => { throw new Error('offline'); };
    EngineAdapter.keywords = async () => { throw new Error('offline'); };
    const stale = await getPortalRankings('24h', { force: true });
    assert.equal(stale.status, 200);
    assert.equal(stale.meta.stale, true);
    assert.equal(stale.data.totals.posts, 1);
    invalidatePortalRankings();
    await assert.rejects(() => getPortalRankings('24h'), (error) => error.status === 503 && error.code === 'RANKINGS_UNAVAILABLE');
  } finally {
    EngineAdapter.hotness = originalHotness;
    EngineAdapter.keywords = originalKeywords;
  }
});
