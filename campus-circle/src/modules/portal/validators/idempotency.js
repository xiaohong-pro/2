import { createHash } from 'node:crypto';

export function requestHash(body) {
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}
