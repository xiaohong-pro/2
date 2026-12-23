import { ZONES } from '../../../db.js';
import { PortalError } from '../errors.js';

const bad = (message, details = []) => new PortalError(400, 'VALIDATION_ERROR', message, details);

function object(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('请求体必须是 JSON 对象');
  const extra = Object.keys(body).filter((key) => !allowed.includes(key));
  if (extra.length) throw bad('请求体包含不支持的字段', [{ fields: extra }]);
  return body;
}

export function validateLogin(body) {
  const value = object(body, ['studentNo', 'password']);
  const studentNo = typeof value.studentNo === 'string' ? value.studentNo.trim() : '';
  const password = typeof value.password === 'string' ? value.password : '';
  if (!/^\d{8,12}$/.test(studentNo) || password.length < 1 || password.length > 128) {
    throw bad('学号或密码格式不正确');
  }
  return { studentNo, password };
}

export function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw bad('新密码至少 8 位，且必须包含字母和数字');
  }
  return password;
}

export function validatePasswordChange(body) {
  const value = object(body, ['currentPassword', 'newPassword']);
  const currentPassword = typeof value.currentPassword === 'string' ? value.currentPassword : '';
  if (!currentPassword || currentPassword.length > 128) throw bad('原密码不正确');
  return { currentPassword, newPassword: validateNewPassword(value.newPassword) };
}

export function validatePost(body) {
  const value = object(body, ['content', 'zone', 'anonymous']);
  const content = typeof value.content === 'string' ? value.content.trim() : '';
  const zone = typeof value.zone === 'string' ? value.zone : '';
  if (!content || content.length > 1000) throw bad('内容长度需为 1–1000 个字符');
  if (!ZONES.includes(zone)) throw bad('请选择有效的校园区块');
  if (typeof value.anonymous !== 'boolean') throw bad('anonymous 必须是布尔值');
  return { content, zone, anonymous: value.anonymous };
}

export function validatePostPatch(body, current) {
  const value = object(body, ['content', 'zone', 'anonymous']);
  if (!['content', 'zone', 'anonymous'].some((key) => Object.hasOwn(value, key))) {
    throw bad('至少提供一个可编辑字段');
  }
  return validatePost({
    content: Object.hasOwn(value, 'content') ? value.content : current.content,
    zone: Object.hasOwn(value, 'zone') ? value.zone : current.zone,
    anonymous: Object.hasOwn(value, 'anonymous') ? value.anonymous : Boolean(current.anonymous)
  });
}

export function validateComment(body) {
  const value = object(body, ['content']);
  const content = typeof value.content === 'string' ? value.content.trim() : '';
  if (!content || content.length > 300) throw bad('评论长度需为 1–300 个字符');
  return { content };
}

export function validateReport(body) {
  const value = object(body, ['targetType', 'targetId', 'reason', 'details']);
  const targetType = value.targetType;
  const targetId = Number(value.targetId);
  const reasons = ['spam', 'abuse', 'privacy', 'other'];
  const details = typeof value.details === 'string' ? value.details.trim() : '';
  if (!['post', 'comment'].includes(targetType) || !Number.isSafeInteger(targetId) || targetId < 1) {
    throw bad('举报对象不合法');
  }
  if (!reasons.includes(value.reason)) throw bad('举报原因不合法');
  if (details.length > 500) throw bad('补充说明不能超过 500 个字符');
  return { targetType, targetId, reason: value.reason, details };
}

export function validateDeletion(body) {
  const value = object(body, ['password', 'confirmation']);
  const password = typeof value.password === 'string' ? value.password : '';
  if (!password || password.length > 128 || value.confirmation !== 'DELETE') {
    throw bad('注销需要原密码和 confirmation=DELETE 的明确确认');
  }
  return { password };
}

export function validateIdempotencyKey(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(value)) {
    throw bad('Idempotency-Key 需为 8–128 位字母、数字或 ._:-');
  }
  return value;
}

export function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw bad('资源 ID 不合法');
  return id;
}
