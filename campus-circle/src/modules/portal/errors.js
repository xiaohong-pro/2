export class PortalError extends Error {
  constructor(status, code, message, details = [], headers = {}) {
    super(message);
    this.name = 'PortalError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export function assertPortal(condition, status, code, message, details = []) {
  if (!condition) throw new PortalError(status, code, message, details);
}
