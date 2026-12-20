import test from 'node:test';
import assert from 'node:assert/strict';
import { matchGlobalHotkey } from './hotkeys';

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
