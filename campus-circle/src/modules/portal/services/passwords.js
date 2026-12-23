import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
export const SCRYPT = Object.freeze({ N: 16384, r: 8, p: 1, keyLength: 64 });

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keyLength, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password, encoded) {
  try {
    const [algorithm, n, r, p, saltValue, hashValue] = String(encoded).split('$');
    const N = Number(n);
    if (algorithm !== 'scrypt' || !Number.isInteger(N) || N < 1024 || N > 65536 || (N & (N - 1)) !== 0) return false;
    const salt = Buffer.from(saltValue, 'base64');
    const expected = Buffer.from(hashValue, 'base64');
    if (salt.toString('base64') !== saltValue || expected.toString('base64') !== hashValue) return false;
    if (salt.length !== 16 || expected.length < 32 || expected.length > 128) return false;
    const actual = await scrypt(password, salt, expected.length, {
      N,
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function needsPasswordUpgrade(encoded) {
  const parts = String(encoded).split('$');
  return parts[0] !== 'scrypt' || Number(parts[1]) !== SCRYPT.N || Number(parts[2]) !== SCRYPT.r ||
    Number(parts[3]) !== SCRYPT.p || Buffer.from(parts[5] || '', 'base64').length !== SCRYPT.keyLength;
}

export function passwordExpired(changedAt, now = Date.now(), maxAgeDays = 180) {
  if (!changedAt) return true;
  const timestamp = Date.parse(changedAt);
  return !Number.isFinite(timestamp) || now - timestamp >= maxAgeDays * 24 * 60 * 60 * 1000;
}
