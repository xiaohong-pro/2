import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCanDeletePost, assertCanEditPost, canManagePartner, navigationFor, permissionsFor } from '../../../src/modules/portal/policies/permissions.js';

const student = { id: 1, role: 'student', status: 'active', mustChangePassword: false };
const moderator = { id: 2, role: 'moderator', status: 'active', mustChangePassword: false };
const leader = { id: 3, role: 'leader', status: 'active', mustChangePassword: false };

test('RBAC 菜单与服务端权限一致', () => {
  assert.equal(permissionsFor('student').includes('moderation'), false);
  assert.equal(permissionsFor('moderator').includes('moderation'), true);
  assert.equal(permissionsFor('moderator').includes('twin'), false);
  assert.equal(permissionsFor('leader').includes('twin'), true);
  assert.equal(navigationFor('student').some((item) => item.href === '/#admin'), false);
});

test('作者与管理角色的资源边界', () => {
  const own = { user_id: 1, status: 'published' };
  assert.doesNotThrow(() => assertCanEditPost(student, own));
  assert.throws(() => assertCanEditPost(moderator, own), (error) => error.code === 'POST_NOT_FOUND');
  assert.throws(() => assertCanDeletePost({ ...student, id: 9 }, own), (error) => error.code === 'FORBIDDEN');
  assert.doesNotThrow(() => assertCanDeletePost(moderator, own));
  assert.throws(() => assertCanDeletePost(leader, { ...own, status: 'deleted' }));
});

test('伙伴管理鉴权仅接受已改密的活跃管理角色', () => {
  assert.equal(canManagePartner(student), false);
  assert.equal(canManagePartner(moderator), true);
  assert.equal(canManagePartner(leader), true);
  assert.equal(canManagePartner({ ...moderator, mustChangePassword: true }), false);
  assert.equal(canManagePartner({ ...leader, status: 'deletion_pending' }), false);
});
