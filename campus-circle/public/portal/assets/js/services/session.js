let currentSession = null;

export function getSession() {
  return currentSession;
}

export function setSession(value) {
  currentSession = value || null;
  return currentSession;
}

export function clearSession() {
  currentSession = null;
}

export function hasPermission(permission) {
  return Boolean(currentSession?.permissions?.includes(permission));
}
