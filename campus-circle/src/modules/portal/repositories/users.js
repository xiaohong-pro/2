import { db, nowIso, withTransaction } from './database.js';

export function findUserByStudentNo(studentNo) {
  return db.prepare('SELECT * FROM users WHERE student_no = ?').get(studentNo);
}

export function findUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function markLoginSuccess(id, passwordHash = null) {
  const now = nowIso();
  if (passwordHash) {
    db.prepare(`UPDATE users SET failed_count = 0, locked_until = '', password_hash = ?, updated_at = ? WHERE id = ?`)
      .run(passwordHash, now, id);
  } else {
    db.prepare(`UPDATE users SET failed_count = 0, locked_until = '', updated_at = ? WHERE id = ?`).run(now, id);
  }
  return findUserById(id);
}

export function markLoginFailure(id, now = Date.now()) {
  return withTransaction(() => {
    const user = findUserById(id);
    if (!user) return null;
    const failedCount = Number(user.failed_count) + 1;
    const locked = failedCount >= 5;
    const lockedUntil = locked ? new Date(now + 10 * 60 * 1000).toISOString() : '';
    db.prepare('UPDATE users SET failed_count = ?, locked_until = ?, updated_at = ? WHERE id = ?')
      .run(failedCount, lockedUntil, new Date(now).toISOString(), id);
    return { failedCount, locked, lockedUntil };
  });
}

export function resetLoginWindow(id) {
  db.prepare("UPDATE users SET failed_count = 0, locked_until = '', updated_at = ? WHERE id = ?").run(nowIso(), id);
}

export function updatePassword(id, passwordHash) {
  const now = nowIso();
  db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ?,
    failed_count = 0, locked_until = '', updated_at = ? WHERE id = ?`).run(passwordHash, now, now, id);
  return findUserById(id);
}

export function setAccountStatus(id, status) {
  db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), id);
}

export function anonymizeUser(id, replacement) {
  const now = nowIso();
  db.prepare(`UPDATE users SET student_no = ?, name = '已注销用户', role = 'student', password_hash = '',
    must_change_password = 0, status = 'deleted', failed_count = 0, locked_until = '',
    password_changed_at = '', updated_at = ? WHERE id = ?`).run(replacement, now, id);
}
