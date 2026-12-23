import { db, nowIso } from './database.js';

export function appendAudit({ actorId = null, actorRole = 'anonymous', action, targetType = '', targetId = '', result = 'success', requestId, metadata = {} }) {
  const safeMetadata = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (['password', 'token', 'content', 'studentNo', 'student_no', 'authorization', 'cookie'].includes(key)) continue;
    if (['string', 'number', 'boolean'].includes(typeof value) || value === null) safeMetadata[key] = value;
  }
  db.prepare(`INSERT INTO portal_audit_logs
    (actor_id, actor_role, action, target_type, target_id, result, request_id, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(actorId, actorRole, action, targetType, String(targetId), result, requestId, JSON.stringify(safeMetadata), nowIso());
}

export function cleanupAudit(now = Date.now()) {
  const cutoff = new Date(now - 180 * 24 * 60 * 60 * 1000).toISOString();
  return db.prepare('DELETE FROM portal_audit_logs WHERE created_at < ?').run(cutoff).changes;
}
