import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFeedNavState,
  findCurrentAnchorIndex,
  findNextMessageIndex,
  findPrevMessageIndex,
  type FeedMessageBounds,
} from './feedNavigation';

const SAMPLE_ITEMS: FeedMessageBounds[] = [
  { index: 0, top: 0, bottom: 180 },
  { index: 1, top: 192, bottom: 520 },
  { index: 2, top: 532, bottom: 900 },
  { index: 3, top: 912, bottom: 1300 },
];

test('top navigation hides prev at top of first message and hides next/jump at bottom', () => {
  const atTop = computeFeedNavState({
    scrollTop: 0,
    viewportHeight: 500,
    scrollHeight: 1320,
    items: SAMPLE_ITEMS,
  });
  assert.equal(atTop.canStepPrev, false);
  assert.equal(atTop.prevIndex, null);
  assert.equal(atTop.canStepNext, true);
  assert.equal(atTop.nextIndex, 1);
  assert.equal(atTop.canJumpBottom, true);

  const atBottom = computeFeedNavState({
    scrollTop: 820,
    viewportHeight: 500,
    scrollHeight: 1320,
    items: SAMPLE_ITEMS,
  });
  assert.equal(atBottom.canStepPrev, true);
  assert.equal(atBottom.prevIndex, 2);
  assert.equal(atBottom.canStepNext, false);
  assert.equal(atBottom.nextIndex, null);
  assert.equal(atBottom.canJumpBottom, false);
});

test('prev snaps to top of a tall partially scrolled message before stepping earlier', () => {
  assert.equal(findCurrentAnchorIndex(320, SAMPLE_ITEMS), 1);
  assert.equal(findPrevMessageIndex(320, SAMPLE_ITEMS), 1);
  assert.equal(findPrevMessageIndex(192, SAMPLE_ITEMS), 0);
  assert.equal(findNextMessageIndex(192, 500, 1320, SAMPLE_ITEMS), 2);
});
