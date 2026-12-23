import { randomBytes } from 'node:crypto';
import { db } from '../src/db.js';
import { hashPassword } from '../src/modules/portal/services/passwords.js';
import { revokeAllSessions } from '../src/modules/portal/repositories/sessions.js';

const definitions = [
  {
    role: 'student',
    studentNo: process.env.PORTAL_STUDENT_NO || '2023010101',
    name: process.env.PORTAL_STUDENT_NAME || '林知夏'
  },
  {
    role: 'moderator',
    studentNo: process.env.PORTAL_MODERATOR_NO || '9000000001',
    name: process.env.PORTAL_MODERATOR_NAME || '校园管理员'
  },
  {
    role: 'leader',
    studentNo: process.env.PORTAL_LEADER_NO || '9000000002',
    name: process.env.PORTAL_LEADER_NAME || '学校领导'
  }
];

if (new Set(definitions.map((item) => item.studentNo)).size !== definitions.length ||
  definitions.some((item) => !/^\d{8,12}$/.test(item.studentNo))) {
  throw new Error('三类账号学号必须是互不重复的 8–12 位数字');
}

const accounts = [];
for (const definition of definitions) {
  const password = `PortalA9${randomBytes(18).toString('base64url')}`;
  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM users WHERE student_no = ?').get(definition.studentNo);
  let userId;
  if (existing) {
    userId = existing.id;
    db.prepare(`UPDATE users SET name = ?, role = ?, password_hash = ?, must_change_password = 1,
      status = 'active', failed_count = 0, locked_until = '', password_changed_at = ?, updated_at = ? WHERE id = ?`)
      .run(definition.name, definition.role, passwordHash, now, now, userId);
    db.prepare("UPDATE portal_deletion_requests SET status = 'cancelled', cancelled_at = ? WHERE user_id = ? AND status = 'pending'")
      .run(now, userId);
  } else {
    const result = db.prepare(`INSERT INTO users
      (student_no, name, role, password_hash, must_change_password, status, failed_count, locked_until,
       password_changed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, 'active', 0, '', ?, ?, ?)`)
      .run(definition.studentNo, definition.name, definition.role, passwordHash, now, now, now);
    userId = Number(result.lastInsertRowid);
  }
  revokeAllSessions(userId);
  accounts.push({ role: definition.role, studentNo: definition.studentNo, password, mustChangePassword: true });
}

process.stdout.write(`${JSON.stringify({ accounts }, null, 2)}\n`);
db.close();
