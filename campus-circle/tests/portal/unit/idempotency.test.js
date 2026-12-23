import test from 'node:test';
import assert from 'node:assert/strict';
import { requestHash } from '../../../src/modules/portal/validators/idempotency.js';

test('幂等请求摘要稳定且区分请求体', () => {
  assert.equal(requestHash({ content: 'same', anonymous: false }), requestHash({ content: 'same', anonymous: false }));
  assert.notEqual(requestHash({ content: 'one' }), requestHash({ content: 'two' }));
  assert.match(requestHash({}), /^[a-f0-9]{64}$/);
});
