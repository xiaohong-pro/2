const USER_COLUMNS = [
  ['role', "role TEXT NOT NULL DEFAULT 'student'"],
  ['password_hash', "password_hash TEXT NOT NULL DEFAULT ''"],
  ['must_change_password', 'must_change_password INTEGER NOT NULL DEFAULT 0'],
  ['status', "status TEXT NOT NULL DEFAULT 'active'"],
  ['failed_count', 'failed_count INTEGER NOT NULL DEFAULT 0'],
  ['locked_until', "locked_until TEXT NOT NULL DEFAULT ''"],
  ['password_changed_at', "password_changed_at TEXT NOT NULL DEFAULT ''"],
  ['updated_at', "updated_at TEXT NOT NULL DEFAULT ''"]
];

const POST_COLUMNS = [
  ['updated_at', "updated_at TEXT NOT NULL DEFAULT ''"],
  ['deleted_at', 'deleted_at TEXT']
];

function ensureColumn(db, table, column, ddl) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

export function migratePortalSchema(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [column, ddl] of USER_COLUMNS) ensureColumn(db, 'users', column, ddl);
    for (const [column, ddl] of POST_COLUMNS) ensureColumn(db, 'posts', column, ddl);

    db.exec(`
      UPDATE users SET updated_at = created_at WHERE updated_at = '';
      UPDATE posts SET updated_at = created_at WHERE updated_at = '';

      CREATE TABLE IF NOT EXISTS portal_sessions (
        id                 TEXT PRIMARY KEY,
        user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash         TEXT NOT NULL UNIQUE,
        csrf_hash          TEXT NOT NULL,
        created_at         TEXT NOT NULL,
        last_seen_at       TEXT NOT NULL,
        idle_expires_at    TEXT NOT NULL,
        absolute_expires_at TEXT NOT NULL,
        revoked_at         TEXT,
        device             TEXT NOT NULL DEFAULT '',
        ip_hash            TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_portal_sessions_user
        ON portal_sessions(user_id, revoked_at, absolute_expires_at);
      CREATE INDEX IF NOT EXISTS idx_portal_sessions_expiry
        ON portal_sessions(absolute_expires_at);

      CREATE TABLE IF NOT EXISTS portal_deletion_requests (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id      INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        requested_at TEXT NOT NULL,
        execute_at   TEXT NOT NULL,
        cancelled_at TEXT,
        executed_at  TEXT,
        status       TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_portal_deletion_due
        ON portal_deletion_requests(status, execute_at);

      CREATE TABLE IF NOT EXISTS portal_reports (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        reporter_id INTEGER NOT NULL REFERENCES users(id),
        target_type TEXT NOT NULL,
        target_id   INTEGER NOT NULL,
        reason      TEXT NOT NULL,
        details     TEXT NOT NULL DEFAULT '',
        status      TEXT NOT NULL DEFAULT 'pending',
        created_at  TEXT NOT NULL,
        handled_at  TEXT,
        handled_by  INTEGER REFERENCES users(id),
        UNIQUE(reporter_id, target_type, target_id)
      );

      CREATE INDEX IF NOT EXISTS idx_portal_reports_queue
        ON portal_reports(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_portal_reports_target
        ON portal_reports(target_type, target_id);

      CREATE TABLE IF NOT EXISTS portal_audit_logs (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id      INTEGER REFERENCES users(id),
        actor_role    TEXT NOT NULL,
        action        TEXT NOT NULL,
        target_type   TEXT NOT NULL DEFAULT '',
        target_id     TEXT NOT NULL DEFAULT '',
        result        TEXT NOT NULL,
        request_id    TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at    TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_portal_audit_created
        ON portal_audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_portal_audit_actor
        ON portal_audit_logs(actor_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS portal_idempotency_keys (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        route            TEXT NOT NULL,
        idempotency_key  TEXT NOT NULL,
        request_hash     TEXT NOT NULL,
        response_status  INTEGER,
        response_body    TEXT,
        created_at       TEXT NOT NULL,
        expires_at       TEXT NOT NULL,
        UNIQUE(user_id, route, idempotency_key)
      );

      CREATE INDEX IF NOT EXISTS idx_portal_idempotency_expiry
        ON portal_idempotency_keys(expires_at);

      CREATE INDEX IF NOT EXISTS idx_portal_posts_feed
        ON posts(status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_portal_posts_owner
        ON posts(user_id, status, updated_at DESC);
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
