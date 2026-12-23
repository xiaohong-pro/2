import { db } from '../../../db.js';

export { db };

export function withTransaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export const nowIso = () => new Date().toISOString();
export const afterMs = (milliseconds) => new Date(Date.now() + milliseconds).toISOString();
