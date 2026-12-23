import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePopoverPosition,
  filterDropdownOptions,
  isSoftKeyboardLikelyOpen,
} from './viewport';

test('computePopoverPosition flips upward when bottom space is tight', () => {
  const pos = computePopoverPosition({
    anchor: { top: 720, bottom: 756, left: 40, right: 240, width: 200, height: 36 },
    menuWidth: 220,
    menuHeight: 260,
    viewport: { width: 1280, height: 800, offsetLeft: 0, offsetTop: 0 },
    preferredPlacement: 'bottom',
  });
  assert.equal(pos.placement, 'top');
  assert.ok(pos.top >= 8);
  assert.ok(pos.top + Math.min(260, pos.maxHeight) <= 720);
});

test('computePopoverPosition flips downward when top space is tight under Android keyboard', () => {
  const pos = computePopoverPosition({
    anchor: { top: 44, bottom: 80, left: 16, right: 320, width: 304, height: 36 },
    menuWidth: 380,
    menuHeight: 340,
    viewport: { width: 390, height: 380, offsetLeft: 0, offsetTop: 0 },
    preferredPlacement: 'top',
  });
  assert.equal(pos.placement, 'bottom');
  assert.ok(pos.left >= 8);
  assert.ok(pos.left + Math.min(380, pos.maxWidth) <= 382);
  assert.ok(pos.maxHeight <= 380 - 80 - 6 - 8);
});

test('computePopoverPosition clamps right overflow inside narrow viewport', () => {
  const pos = computePopoverPosition({
    anchor: { top: 100, bottom: 132, left: 320, right: 380, width: 60, height: 32 },
    menuWidth: 260,
    menuHeight: 200,
    viewport: { width: 390, height: 844, offsetLeft: 0, offsetTop: 0 },
    preferredPlacement: 'bottom',
    preferredAlign: 'left',
  });
  assert.ok(pos.left >= 8);
  assert.ok(pos.left + 260 <= 382);
});

test('isSoftKeyboardLikelyOpen detects significant height shrink', () => {
  assert.equal(isSoftKeyboardLikelyOpen(844, 520), true);
  assert.equal(isSoftKeyboardLikelyOpen(844, 800), false);
});

test('filterDropdownOptions matches label, value, hint, and group case-insensitively', () => {
  const items = [
    { value: 'llama-swap::glimmer15', label: 'glimmer15', hint: 'Локальный · 96k', group: 'llama-swap' },
    { value: 'openrouter::claude', label: 'claude-sonnet-4', hint: 'Онлайн', group: 'OpenRouter' },
    { value: 'ollama::qwen', label: 'qwen2.5-coder:14b', hint: 'Локальный', group: 'Ollama' },
  ];
  assert.equal(filterDropdownOptions(items, '').length, 3);
  assert.deepEqual(
    filterDropdownOptions(items, 'GLIMMER').map((i) => i.value),
    ['llama-swap::glimmer15'],
  );
  assert.deepEqual(
    filterDropdownOptions(items, 'openrouter').map((i) => i.value),
    ['openrouter::claude'],
  );
  assert.deepEqual(
    filterDropdownOptions(items, 'локальный').map((i) => i.value),
    ['llama-swap::glimmer15', 'ollama::qwen'],
  );
  assert.deepEqual(filterDropdownOptions(items, 'nonexistent'), []);
});
