import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHeaderSwipeEnd,
  evaluateHeaderSwipeMove,
} from './headerSwipe';

test('touch swipe down on header opens drawer even if gesture starts on an interactive button', () => {
  const move = evaluateHeaderSwipeMove({
    source: 'header',
    startX: 120,
    startY: 16,
    currentX: 124,
    currentY: 52,
    drawerOpen: false,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: true,
  });
  assert.equal(move.intent, 'vertical');
  assert.equal(move.shouldPreventDefault, true);
  assert.ok(move.offsetY > 0);

  const end = evaluateHeaderSwipeEnd({
    source: 'header',
    startX: 120,
    startY: 16,
    currentX: 124,
    currentY: 52,
    drawerOpen: false,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: true,
  });
  assert.equal(end.action, 'open');
  assert.equal(end.suppressClick, true);
});

test('mouse drag starting on interactive header button is ignored', () => {
  const end = evaluateHeaderSwipeEnd({
    source: 'header',
    startX: 120,
    startY: 16,
    currentX: 120,
    currentY: 60,
    drawerOpen: false,
    canOpen: true,
    isTouch: false,
    startedOnInteractive: true,
  });
  assert.equal(end.action, 'none');
  assert.equal(end.suppressClick, false);
});

test('horizontal gestures are ignored so taps/reordering keep working', () => {
  const move = evaluateHeaderSwipeMove({
    source: 'header',
    startX: 100,
    startY: 20,
    currentX: 145,
    currentY: 32,
    drawerOpen: false,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: false,
  });
  assert.equal(move.intent, 'horizontal');
  assert.equal(move.shouldPreventDefault, false);

  const end = evaluateHeaderSwipeEnd({
    source: 'header',
    startX: 100,
    startY: 20,
    currentX: 145,
    currentY: 32,
    drawerOpen: false,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: false,
  });
  assert.equal(end.action, 'none');
});

test('touch swipe up on drawer closes when non-scrollable, at bottom, or started on handle', () => {
  const nonScrollable = evaluateHeaderSwipeEnd({
    source: 'drawer',
    startX: 180,
    startY: 180,
    currentX: 182,
    currentY: 120,
    drawerOpen: true,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: true,
    drawerCanScroll: false,
  });
  assert.equal(nonScrollable.action, 'close');
  assert.equal(nonScrollable.suppressClick, true);

  const scrollableMidList = evaluateHeaderSwipeEnd({
    source: 'drawer',
    startX: 180,
    startY: 180,
    currentX: 182,
    currentY: 120,
    drawerOpen: true,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: false,
    drawerCanScroll: true,
    drawerAtBottom: false,
  });
  assert.equal(scrollableMidList.action, 'none');

  const handleClose = evaluateHeaderSwipeEnd({
    source: 'drawer',
    startX: 180,
    startY: 300,
    currentX: 180,
    currentY: 250,
    drawerOpen: true,
    canOpen: true,
    isTouch: true,
    startedOnInteractive: false,
    startedOnHandle: true,
    drawerCanScroll: true,
    drawerAtBottom: false,
  });
  assert.equal(handleClose.action, 'close');
  assert.equal(handleClose.suppressClick, true);
});
