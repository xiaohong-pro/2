import { readJson, sendResult } from './http.js';
import { validateDeletion, validateLogin, validatePasswordChange } from '../validators/input.js';
import { changePassword, currentSession, login, logout, revoke, sessions } from '../services/auth.js';
import { cancelDeletion, requestDeletion } from '../services/deletion.js';

export async function loginController(context) {
  const input = validateLogin(await readJson(context.req));
  sendResult(context.res, context, await login(context, input));
}

export function sessionController(context) {
  sendResult(context.res, context, currentSession(context));
}

export function logoutController(context) {
  sendResult(context.res, context, logout(context));
}

export async function passwordController(context) {
  const input = validatePasswordChange(await readJson(context.req));
  sendResult(context.res, context, await changePassword(context, input));
}

export function sessionsController(context) {
  sendResult(context.res, context, sessions(context));
}

export function revokeSessionController(context) {
  sendResult(context.res, context, revoke(context, context.params.id));
}

export async function deletionController(context) {
  const input = validateDeletion(await readJson(context.req));
  sendResult(context.res, context, await requestDeletion(context, input));
}

export function cancelDeletionController(context) {
  sendResult(context.res, context, cancelDeletion(context));
}
