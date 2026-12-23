import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCursor, encodeCursor, filterFingerprint, pagination } from '../../../src/modules/portal/validators/cursor.js';
import { rankingWindow, windowSince } from '../../../src/modules/portal/validators/windows.js';

test('双排序游标保留快照与筛选指纹', () => {
  const filter = filterFingerprint({ zone: '图书馆', topic: '', window: '24h' });
  const cursor = encodeCursor({ sort: 'hot', filter, asOf: Date.now(), id: 8, createdAt: new Date().toISOString(), score: 12.5, snapshot: 0 });
  const decoded = decodeCursor(cursor, { sort: 'hot', filter });
  assert.equal(decoded.id, 8);
  assert.equal(decoded.score, 12.5);
  assert.equal(decoded.snapshot, 0);
  assert.throws(() => decodeCursor(cursor, { sort: 'new', filter }), (error) => error.code === 'INVALID_CURSOR');
  assert.throws(() => decodeCursor(cursor, { sort: 'hot', filter: 'different' }), (error) => error.code === 'INVALID_CURSOR');
});

test('游标分页拒绝非法 limit、排序与篡改游标', () => {
  assert.equal(pagination(new URLSearchParams()).limit, 20);
  assert.throws(() => pagination(new URLSearchParams('limit=51')), (error) => error.status === 400);
  assert.throws(() => pagination(new URLSearchParams('sort=unknown')), (error) => error.status === 400);
  assert.throws(() => pagination(new URLSearchParams('cursor=not-base64')), (error) => error.code === 'INVALID_CURSOR');
});

test('热榜窗口固定 30m、24h、7d', () => {
  const now = Date.parse('2026-12-22T12:00:00.000Z');
  assert.equal(windowSince('30m', now), '2026-12-22T11:30:00.000Z');
  assert.equal(windowSince('24h', now), '2026-12-21T12:00:00.000Z');
  assert.equal(windowSince('7d', now), '2026-12-15T12:00:00.000Z');
  assert.equal(rankingWindow('24h'), '24h');
  assert.throws(() => rankingWindow('1h'), (error) => error.status === 400);
});
