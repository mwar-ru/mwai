import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFeedScopeKey,
  getFeedScrollPosition,
  pruneFeedScrollMap,
  resolveRestoredScrollTop,
  saveFeedScrollPosition,
  type FeedScrollMap,
  type StorageLike,
} from './feedScrollMemory';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

test('saves and restores independent scroll positions per chat/project scope', () => {
  const storage = createMemoryStorage();
  const chatKey = buildFeedScopeKey('chat', 'chat-1');
  const projKey = buildFeedScopeKey('agent', 'proj-1');

  saveFeedScrollPosition(
    chatKey,
    { scrollTop: 420, atBottom: false, anchorMessageId: 'msg-5', anchorOffsetPx: 14, updatedAt: 100 },
    storage,
  );
  saveFeedScrollPosition(projKey, { scrollTop: 1200, atBottom: true, updatedAt: 200 }, storage);

  const chatSaved = getFeedScrollPosition(chatKey, storage);
  const projSaved = getFeedScrollPosition(projKey, storage);

  assert.equal(chatSaved?.scrollTop, 420);
  assert.equal(chatSaved?.atBottom, false);
  assert.equal(chatSaved?.anchorMessageId, 'msg-5');
  assert.equal(projSaved?.atBottom, true);
});

test('resolveRestoredScrollTop prefers anchor position when available and falls back to scrollTop', () => {
  const withAnchor = resolveRestoredScrollTop({
    saved: { scrollTop: 400, atBottom: false, anchorMessageId: 'm4', anchorOffsetPx: 20, updatedAt: 1 },
    scrollHeight: 2000,
    clientHeight: 600,
    anchorTopPx: 550,
  });
  assert.equal(withAnchor.scrollTop, 530);
  assert.equal(withAnchor.pinnedToBottom, false);

  const fallback = resolveRestoredScrollTop({
    saved: { scrollTop: 400, atBottom: false, updatedAt: 1 },
    scrollHeight: 2000,
    clientHeight: 600,
    anchorTopPx: null,
  });
  assert.equal(fallback.scrollTop, 400);
  assert.equal(fallback.pinnedToBottom, false);

  const atBottom = resolveRestoredScrollTop({
    saved: { scrollTop: 1400, atBottom: true, updatedAt: 1 },
    scrollHeight: 2400,
    clientHeight: 600,
  });
  assert.equal(atBottom.scrollTop, 1800);
  assert.equal(atBottom.pinnedToBottom, true);
});

test('pruneFeedScrollMap keeps most recently updated scopes', () => {
  const map: FeedScrollMap = {
    a: { scrollTop: 10, atBottom: false, updatedAt: 1 },
    b: { scrollTop: 20, atBottom: false, updatedAt: 3 },
    c: { scrollTop: 30, atBottom: false, updatedAt: 2 },
  };
  const pruned = pruneFeedScrollMap(map, 2);
  assert.deepEqual(Object.keys(pruned).sort(), ['b', 'c']);
});
