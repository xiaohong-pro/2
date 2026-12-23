import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const contract = readFileSync(new URL('../../../docs/contracts/portal-openapi.yaml', import.meta.url), 'utf8');

test('OpenAPI 覆盖全部公开 Portal 路由和统一响应', () => {
  assert.match(contract, /^openapi: 3\.1\.0/m);
  const paths = [
    '/api/portal/auth/login:', '/api/portal/auth/session:', '/api/portal/auth/logout:',
    '/api/portal/auth/password:', '/api/portal/auth/sessions:', '/api/portal/auth/sessions/{id}:',
    '/api/portal/account/deletion:', '/api/portal/home:', '/api/portal/posts:',
    '/api/portal/posts/{id}:', '/api/portal/posts/{id}/like:', '/api/portal/posts/{id}/comments:',
    '/api/portal/posts/{id}/share:', '/api/portal/reports:', '/api/portal/rankings:',
    '/api/portal/topics/{word}/posts:'
  ];
  for (const path of paths) assert.ok(contract.includes(path), path);
  for (const component of ['SuccessEnvelope:', 'ErrorEnvelope:', 'Post:', 'Comment:', 'RankingResponse:', 'Deletion:']) {
    assert.ok(contract.includes(component), component);
  }
  assert.match(contract, /name: X-CSRF-Token/);
  assert.match(contract, /name: Idempotency-Key/);
  assert.match(contract, /enum: \[30m, 24h, 7d\]/);
  assert.doesNotMatch(contract, /TODO|TBD/);
});
