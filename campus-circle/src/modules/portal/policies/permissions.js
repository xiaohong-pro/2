import { PortalError } from '../errors.js';

export const ROLES = Object.freeze(['student', 'moderator', 'leader']);

const ROLE_PERMISSIONS = {
  student: ['home', 'feed', 'rankings', 'account', 'knowledge'],
  moderator: ['home', 'feed', 'rankings', 'account', 'knowledge', 'moderation'],
  leader: ['home', 'feed', 'rankings', 'account', 'knowledge', 'moderation', 'analytics', 'twin']
};

export function permissionsFor(role) {
  return [...(ROLE_PERMISSIONS[role] || [])];
}

export function navigationFor(role) {
  const items = [
    { id: 'home', label: '角色主页', href: '/portal/#home', permission: 'home' },
    { id: 'feed', label: '校园信息流', href: '/portal/#feed', permission: 'feed' },
    { id: 'rankings', label: '校园热榜', href: '/portal/#rankings', permission: 'rankings' },
    { id: 'knowledge', label: '知识库', href: '/#kb', permission: 'knowledge' },
    { id: 'moderation', label: '审核台', href: '/#admin', permission: 'moderation' },
    { id: 'analytics', label: '舆情看板', href: '/#analytics', permission: 'analytics' },
    { id: 'twin', label: '数字孪生', href: '/#twin', permission: 'twin' },
    { id: 'account', label: '账号中心', href: '/portal/#account', permission: 'account' }
  ];
  const allowed = new Set(permissionsFor(role));
  return items.filter((item) => allowed.has(item.permission));
}

export function requireRole(user, roles) {
  if (!user || !roles.includes(user.role)) {
    throw new PortalError(403, 'FORBIDDEN', '当前角色无权执行此操作');
  }
}

export function canManagePartner(user) {
  return Boolean(user && ['moderator', 'leader'].includes(user.role) && user.status === 'active' && !user.mustChangePassword);
}

export function assertCanEditPost(user, post) {
  if (!post || post.status === 'deleted' || post.user_id !== user.id) {
    throw new PortalError(404, 'POST_NOT_FOUND', '动态不存在或无权查看');
  }
}

export function assertCanDeletePost(user, post) {
  if (!post || post.status === 'deleted') {
    throw new PortalError(404, 'POST_NOT_FOUND', '动态不存在或无权查看');
  }
  if (post.user_id !== user.id && !['moderator', 'leader'].includes(user.role)) {
    throw new PortalError(403, 'FORBIDDEN', '只能删除自己的动态');
  }
}
