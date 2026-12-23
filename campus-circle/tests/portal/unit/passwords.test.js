import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, needsPasswordUpgrade, passwordExpired, verifyPassword } from '../../../src/modules/portal/services/passwords.js';

test('scrypt 密码哈希带随机盐且可验证', async () => {
  const first = await hashPassword('Campus2026safe');
  const second = await hashPassword('Campus2026safe');
  assert.match(first, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('Campus2026safe', first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  assert.equal(await verifyPassword('Campus2026safe', `${first}x`), false);
  assert.equal(needsPasswordUpgrade(first), false);
  assert.equal(needsPasswordUpgrade(first.replace('$16384$', '$8192$')), true);
});

test('密码过期按 180 天判断', () => {
  const now = Date.parse('2026-12-22T00:00:00.000Z');
  assert.equal(passwordExpired('', now), true);
  assert.equal(passwordExpired('2026-12-01T00:00:00.000Z', now), false);
  assert.equal(passwordExpired('2026-01-01T00:00:00.000Z', now), true);
});
