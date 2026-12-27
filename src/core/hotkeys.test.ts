import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNewlineShortcutLabel,
  getSendShortcutLabel,
  matchGlobalHotkey,
  normalizeComposerSendShortcut,
  shouldSubmitComposerKey,
} from './hotkeys';

test('matchGlobalHotkey matches physical Key codes under Russian layout', () => {
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'KeyQ', key: 'й' }), 'quit_app');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'KeyN', key: 'т' }), 'new_chat');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'Comma', key: 'б' }), 'toggle_settings');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, shiftKey: true, code: 'KeyM', key: 'Ь' }), 'toggle_mode');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'KeyF', key: 'а' }), 'open_find');
});

test('matchGlobalHotkey supports English layout and synthetic events without code', () => {
  assert.equal(matchGlobalHotkey({ metaKey: true, code: 'KeyQ', key: 'q' }), 'quit_app');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, key: 'Й' }), 'quit_app');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, key: 'т' }), 'new_chat');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, key: 'б' }), 'toggle_settings');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, shiftKey: true, key: 'Ь' }), 'toggle_mode');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, key: 'а' }), 'open_find');
});

test('matchGlobalHotkey rejects wrong modifiers', () => {
  assert.equal(matchGlobalHotkey({ ctrlKey: true, altKey: true, code: 'KeyQ', key: 'q' }), null);
  assert.equal(matchGlobalHotkey({ ctrlKey: true, shiftKey: true, code: 'KeyQ', key: 'Q' }), null);
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'KeyM', key: 'm' }), null);
  assert.equal(matchGlobalHotkey({ code: 'KeyQ', key: 'q' }), null);
});

test('matchGlobalHotkey matches plain F11 fullscreen and F12 system log', () => {
  assert.equal(matchGlobalHotkey({ code: 'F11', key: 'F11' }), 'toggle_fullscreen');
  assert.equal(matchGlobalHotkey({ code: 'F12', key: 'F12' }), 'open_system_log');
  assert.equal(matchGlobalHotkey({ shiftKey: true, code: 'F12', key: 'F12' }), null);
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'F11', key: 'F11' }), null);
});

test('matchGlobalHotkey matches Ctrl++ / Ctrl+- / Ctrl+0 UI scaling combos', () => {
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'Equal', key: '=' }), 'ui_scale_up');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, shiftKey: true, code: 'Equal', key: '+' }), 'ui_scale_up');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'NumpadAdd', key: '+' }), 'ui_scale_up');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'Minus', key: '-' }), 'ui_scale_down');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'NumpadSubtract', key: '-' }), 'ui_scale_down');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'Digit0', key: '0' }), 'ui_scale_reset');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, code: 'Numpad0', key: '0' }), 'ui_scale_reset');
  assert.equal(matchGlobalHotkey({ ctrlKey: true, altKey: true, code: 'Equal', key: '=' }), null);
});

test('shouldSubmitComposerKey handles Enter mode (default) and Ctrl+Enter mode', () => {
  // Default 'enter' mode
  assert.equal(shouldSubmitComposerKey({ key: 'Enter' }, 'enter'), true);
  assert.equal(shouldSubmitComposerKey({ code: 'NumpadEnter' }, 'enter'), true);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', ctrlKey: true }, 'enter'), true);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', metaKey: true }, 'enter'), true);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', shiftKey: true }, 'enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', altKey: true }, 'enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', isComposing: true }, 'enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', keyCode: 229 }, 'enter'), false);

  // 'ctrl_enter' mode
  assert.equal(shouldSubmitComposerKey({ key: 'Enter' }, 'ctrl_enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', shiftKey: true }, 'ctrl_enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', ctrlKey: true }, 'ctrl_enter'), true);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', metaKey: true }, 'ctrl_enter'), true);
  assert.equal(shouldSubmitComposerKey({ code: 'NumpadEnter', ctrlKey: true }, 'ctrl_enter'), true);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', ctrlKey: true, shiftKey: true }, 'ctrl_enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', ctrlKey: true, altKey: true }, 'ctrl_enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'Enter', ctrlKey: true, isComposing: true }, 'ctrl_enter'), false);
  assert.equal(shouldSubmitComposerKey({ key: 'a', ctrlKey: true }, 'ctrl_enter'), false);
});

test('normalizeComposerSendShortcut and shortcut labels resolve cleanly per platform', () => {
  assert.equal(normalizeComposerSendShortcut(undefined), 'enter');
  assert.equal(normalizeComposerSendShortcut('invalid'), 'enter');
  assert.equal(normalizeComposerSendShortcut('ctrl_enter'), 'ctrl_enter');

  assert.equal(getSendShortcutLabel('enter', 'windows'), 'Enter');
  assert.equal(getSendShortcutLabel('ctrl_enter', 'windows'), 'Ctrl+Enter');
  assert.equal(getSendShortcutLabel('ctrl_enter', 'linux'), 'Ctrl+Enter');
  assert.equal(getSendShortcutLabel('ctrl_enter', 'macos'), 'Cmd+Enter');

  assert.equal(getNewlineShortcutLabel('enter'), 'Shift+Enter');
  assert.equal(getNewlineShortcutLabel('ctrl_enter'), 'Enter');
});
