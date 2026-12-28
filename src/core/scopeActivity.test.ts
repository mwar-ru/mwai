import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearScopeUnread,
  formatLastReplyDateTime,
  makeScopeActivityKey,
  markScopeUnread,
  summarizeAllUnreadScopes,
  summarizeUnreadCounts,
} from './scopeActivity';

test('markScopeUnread, clearScopeUnread, and summarizeUnreadCounts track chat and project events independently', () => {
  let map = markScopeUnread({}, 'agent', 'proj-mwai', 'result', '2026-12-23T10:00:00.000Z');
  map = markScopeUnread(map, 'agent', 'proj-mwai', 'error', '2026-12-23T10:01:00.000Z');
  map = markScopeUnread(map, 'chat', 'chat-1', 'result', '2026-12-23T10:02:00.000Z');

  assert.equal(map[makeScopeActivityKey('agent', 'proj-mwai')].count, 2);
  assert.equal(map[makeScopeActivityKey('agent', 'proj-mwai')].hasError, true);
  assert.equal(map[makeScopeActivityKey('chat', 'chat-1')].count, 1);
  assert.equal(map[makeScopeActivityKey('chat', 'chat-1')].hasError, false);

  const projSummary = summarizeUnreadCounts(map, 'agent', ['proj-mwai', 'proj-other']);
  assert.deepEqual(projSummary, { totalCount: 2, unreadScopes: 1, hasError: true });

  const chatSummary = summarizeUnreadCounts(map, 'chat', ['chat-1']);
  assert.deepEqual(chatSummary, { totalCount: 1, unreadScopes: 1, hasError: false });

  // Multiple unread messages inside proj-mwai still count as 1 unread project + 1 unread chat = 2
  const combined = summarizeAllUnreadScopes(map, ['chat-1', 'chat-2'], ['proj-mwai', 'proj-other']);
  assert.deepEqual(combined, { totalCount: 3, unreadScopes: 2, hasError: true });

  map = clearScopeUnread(map, 'agent', 'proj-mwai');
  assert.equal(map[makeScopeActivityKey('agent', 'proj-mwai')], undefined);
  assert.equal(map[makeScopeActivityKey('chat', 'chat-1')].count, 1);

  const afterClear = summarizeAllUnreadScopes(map, ['chat-1', 'chat-2'], ['proj-mwai']);
  assert.deepEqual(afterClear, { totalCount: 1, unreadScopes: 1, hasError: false });
});

test('formatLastReplyDateTime displays compact date and time for ISO strings and preserves legacy HH:MM', () => {
  const now = new Date(2026, 11, 23, 15, 0, 0);
  const sameYearIso = new Date(2026, 11, 23, 14, 25, 8).toISOString();
  const formatted = formatLastReplyDateTime(sameYearIso, null, now);
  assert.ok(formatted);
  assert.equal(formatted.short, '23.12 14:25');
  assert.equal(formatted.full, '23.12.2026 14:25:08');

  const prevYearIso = new Date(2025, 4, 9, 8, 5, 0).toISOString();
  const formattedPrev = formatLastReplyDateTime(prevYearIso, null, now);
  assert.ok(formattedPrev);
  assert.equal(formattedPrev.short, '09.05.25 08:05');

  const legacy = formatLastReplyDateTime(null, '09:41', now);
  assert.deepEqual(legacy, { short: '09:41', full: '09:41' });
  assert.equal(formatLastReplyDateTime(null, '', now), null);
});
