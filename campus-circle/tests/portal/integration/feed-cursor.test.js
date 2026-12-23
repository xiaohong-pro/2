import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const directory = mkdtempSync(join(tmpdir(), 'campus-portal-cursor-'));
process.env.PORTAL_DB_PATH = join(directory, 'isolated.db');
const { db } = await import('../../../src/db.js');
const { listPosts } = await import('../../../src/modules/portal/services/posts.js');
const { EngineAdapter } = await import('../../../src/modules/portal/adapters/engine.js');
const { invalidatePortalRankings } = await import('../../../src/modules/portal/services/rankings.js');
db.exec('DELETE FROM likes; DELETE FROM comments; DELETE FROM posts; DELETE FROM users;');
const now = Date.now();
const userId = Number(db.prepare("INSERT INTO users (student_no, name, created_at, updated_at) VALUES ('8200000001', '游标用户', ?, ?)")
  .run(new Date(now).toISOString(), new Date(now).toISOString()).lastInsertRowid);
for (let index = 0; index < 7; index += 1) {
  const created = new Date(now - index * 1000).toISOString();
  db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
    VALUES (?, ?, '图书馆', 'published', ?, ?, ?)`).run(userId, `游标动态 ${index}`, index, created, created);
}
const context = { user: { id: userId, role: 'student' } };

test.after(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

test('最新与热门游标遍历不重复不遗漏', async () => {
  const original = EngineAdapter.hotness;
  EngineAdapter.hotness = async (items) => {
    const values = items.map((item) => item.likeCount + 1);
    values.source = 'engine';
    return values;
  };
  try {
    for (const sort of ['new', 'hot']) {
      const ids = [];
      let cursor = '';
      do {
        const params = new URLSearchParams({ sort, limit: '3' });
        if (cursor) params.set('cursor', cursor);
        const result = await listPosts(context, params);
        ids.push(...result.data.items.map((item) => item.id));
        cursor = result.meta.nextCursor;
      } while (cursor);
      assert.equal(ids.length, 7);
      assert.equal(new Set(ids).size, 7);
    }
  } finally {
    EngineAdapter.hotness = original;
  }
});

test('热门游标在计数变化和缓存失效后仍固定评分快照', async () => {
  const original = EngineAdapter.hotness;
  EngineAdapter.hotness = async (items) => {
    const values = items.map((item) => item.likeCount + 1);
    values.source = 'engine';
    return values;
  };
  try {
    invalidatePortalRankings();
    const first = await listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3' }));
    const ids = first.data.items.map((item) => item.id);
    db.prepare('UPDATE posts SET like_count = 0 WHERE content = ?').run('游标动态 6');
    db.prepare('UPDATE posts SET like_count = 100 WHERE content = ?').run('游标动态 0');
    invalidatePortalRankings();
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const result = await listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3', cursor }));
      ids.push(...result.data.items.map((item) => item.id));
      cursor = result.meta.nextCursor;
    }
    assert.equal(ids.length, 7);
    assert.equal(new Set(ids).size, 7);
  } finally {
    db.prepare('UPDATE posts SET like_count = 6 WHERE content = ?').run('游标动态 6');
    db.prepare('UPDATE posts SET like_count = 0 WHERE content = ?').run('游标动态 0');
    invalidatePortalRankings();
    EngineAdapter.hotness = original;
  }
});

test('热门后续页保留评分但不会返回已删除动态', async () => {
  const original = EngineAdapter.hotness;
  EngineAdapter.hotness = async (items) => {
    const values = items.map((item) => item.likeCount + 1);
    values.source = 'engine';
    return values;
  };
  try {
    invalidatePortalRankings();
    const first = await listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3' }));
    const ids = first.data.items.map((item) => item.id);
    const deletedId = db.prepare("SELECT id FROM posts WHERE content = '游标动态 0'").get().id;
    db.prepare("UPDATE posts SET status = 'deleted' WHERE id = ?").run(deletedId);
    invalidatePortalRankings();
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const result = await listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3', cursor }));
      ids.push(...result.data.items.map((item) => item.id));
      cursor = result.meta.nextCursor;
    }
    assert.equal(ids.length, 6);
    assert.equal(new Set(ids).size, 6);
    assert.equal(ids.includes(deletedId), false);
  } finally {
    db.prepare("UPDATE posts SET status = 'published' WHERE content = '游标动态 0'").run();
    invalidatePortalRankings();
    EngineAdapter.hotness = original;
  }
});

test('热门首屏并发合并且缓存失效后的游标快照不遗漏', async () => {
  const original = EngineAdapter.hotness;
  let calls = 0;
  let insertedId = null;
  EngineAdapter.hotness = async (items) => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const values = items.map((item) => item.likeCount + 1);
    values.source = 'engine';
    return values;
  };
  try {
    invalidatePortalRankings();
    const responses = await Promise.all(Array.from({ length: 20 }, () =>
      listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3' }))));
    assert.equal(calls, 1);
    assert.equal(new Set(responses.map((response) => response.meta.asOf)).size, 1);

    const first = responses[0];
    const ids = first.data.items.map((item) => item.id);
    const afterSnapshot = new Date(Date.parse(first.meta.asOf) + 1).toISOString();
    insertedId = Number(db.prepare(`INSERT INTO posts (user_id, content, zone, status, like_count, created_at, updated_at)
      VALUES (?, '快照后动态', '图书馆', 'published', 100, ?, ?)`).run(userId, afterSnapshot, afterSnapshot).lastInsertRowid);
    invalidatePortalRankings();

    let cursor = first.meta.nextCursor;
    while (cursor) {
      const result = await listPosts(context, new URLSearchParams({ sort: 'hot', limit: '3', cursor }));
      ids.push(...result.data.items.map((item) => item.id));
      cursor = result.meta.nextCursor;
    }
    assert.equal(ids.length, 7);
    assert.equal(new Set(ids).size, 7);
    assert.equal(ids.includes(insertedId), false);
  } finally {
    if (insertedId) db.prepare('DELETE FROM posts WHERE id = ?').run(insertedId);
    invalidatePortalRankings();
    EngineAdapter.hotness = original;
  }
});
