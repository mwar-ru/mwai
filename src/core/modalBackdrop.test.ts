import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackdropCloseTracker,
  handleBackdropPointerDown,
  resetBackdropTracker,
  shouldCloseOnBackdropClick,
} from './modalBackdrop';

test('direct click on backdrop closes modal', () => {
  const tracker = createBackdropCloseTracker();
  handleBackdropPointerDown(tracker, true, 0);
  assert.equal(shouldCloseOnBackdropClick(tracker, true), true);
  // Second click without a fresh pointerdown does not fire again
  assert.equal(shouldCloseOnBackdropClick(tracker, true), false);
});

test('dragging text selection from inside modal to backdrop does NOT close modal', () => {
  const tracker = createBackdropCloseTracker();
  handleBackdropPointerDown(tracker, false, 0);
  assert.equal(shouldCloseOnBackdropClick(tracker, true), false);
});

test('pointerdown on backdrop followed by release inside modal does NOT close modal', () => {
  const tracker = createBackdropCloseTracker();
  handleBackdropPointerDown(tracker, true, 0);
  assert.equal(shouldCloseOnBackdropClick(tracker, false), false);
});

test('right-click or middle-click on backdrop does NOT arm close', () => {
  const tracker = createBackdropCloseTracker();
  handleBackdropPointerDown(tracker, true, 2);
  assert.equal(shouldCloseOnBackdropClick(tracker, true), false);
});

test('resetBackdropTracker clears armed state', () => {
  const tracker = createBackdropCloseTracker();
  handleBackdropPointerDown(tracker, true, 0);
  resetBackdropTracker(tracker);
  assert.equal(shouldCloseOnBackdropClick(tracker, true), false);
});
