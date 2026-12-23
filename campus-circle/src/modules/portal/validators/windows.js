import { PortalError } from '../errors.js';

export const RANKING_WINDOWS = Object.freeze({ '30m': 30 * 60 * 1000, '24h': 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 });

export function rankingWindow(value = '24h') {
  if (!Object.hasOwn(RANKING_WINDOWS, value)) {
    throw new PortalError(400, 'VALIDATION_ERROR', 'window 只能是 30m、24h 或 7d');
  }
  return value;
}

export function windowSince(value, now = Date.now()) {
  return new Date(now - RANKING_WINDOWS[rankingWindow(value)]).toISOString();
}
