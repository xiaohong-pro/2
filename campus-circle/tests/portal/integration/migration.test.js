import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const directory = mkdtempSync(join(tmpdir(), 'campus-portal-migration-'));
process.env.PORTAL_DB_PATH = join(directory, 'isolated.db');
const { db, DB_PATH } = await import('../../../src/db.js');
const { migratePortalSchema } = await import('../../../src/modules/portal/schema.js');

test.after(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

test('迁移使用独立数据库且可重复执行', () => {
  assert.equal(DB_PATH, process.env.PORTAL_DB_PATH);
  assert.doesNotThrow(() => migratePortalSchema(db));
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((row) => row.name);
  const postColumns = db.prepare('PRAGMA table_info(posts)').all().map((row) => row.name);
  for (const column of ['role', 'password_hash', 'must_change_password', 'status', 'failed_count', 'locked_until', 'password_changed_at', 'updated_at']) {
    assert.ok(userColumns.includes(column), `users.${column}`);
  }
  for (const column of ['share_count', 'simhash', 'updated_at', 'deleted_at']) {
    assert.ok(postColumns.includes(column), `posts.${column}`);
  }
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
  for (const table of ['portal_sessions', 'portal_deletion_requests', 'portal_reports', 'portal_audit_logs', 'portal_idempotency_keys']) {
    assert.ok(tables.includes(table), table);
  }
  assert.ok(db.prepare('SELECT id, student_no, name, created_at FROM users LIMIT 1').get());
});

test('迁移保留原有用户与动态数据', () => {
  const before = db.prepare('SELECT COUNT(*) AS n FROM posts').get().n;
  assert.ok(before > 0);
  migratePortalSchema(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, before);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status NOT IN ('published','pending','rejected','deleted')").get().n, 0);
});
