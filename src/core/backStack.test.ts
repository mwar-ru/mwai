import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBackAction, type BackStackSnapshot } from './backStack';

const ROOT: BackStackSnapshot = {
  releaseNotesOpen: false,
  migrationOpen: false,
  projectPickerOpen: false,
  editingChatOpen: false,
  settingsOpen: false,
  settingsSection: 'hub',
  sidebarMobileOpen: false,
  findOpen: false,
  mode: 'chat',
};

test('resolveBackAction pops only the highest-priority overlay one level at a time', () => {
  assert.equal(
    resolveBackAction({ ...ROOT, releaseNotesOpen: true, settingsOpen: true, findOpen: true }, 'escape'),
    'close_release_notes',
  );
  assert.equal(
    resolveBackAction({ ...ROOT, migrationOpen: true, settingsOpen: true }, 'android_back'),
    'close_migration',
  );
  assert.equal(
    resolveBackAction({ ...ROOT, projectPickerOpen: true, sidebarMobileOpen: true }, 'android_back'),
    'close_project_picker',
  );
  assert.equal(
    resolveBackAction({ ...ROOT, editingChatOpen: true }, 'escape'),
    'close_chat_meta',
  );
});

test('SettingsDrawer steps back from subsection to hub before closing', () => {
  assert.equal(
    resolveBackAction({ ...ROOT, settingsOpen: true, settingsSection: 'updates_logs' }, 'android_back'),
    'settings_to_hub',
  );
  assert.equal(
    resolveBackAction({ ...ROOT, settingsOpen: true, settingsSection: 'providers' }, 'escape'),
    'settings_to_hub',
  );
  assert.equal(
    resolveBackAction({ ...ROOT, settingsOpen: true, settingsSection: 'hub' }, 'android_back'),
    'close_settings',
  );
});

test('Android Back exits only from root chat; desktop Escape never flips top-level mode', () => {
  assert.equal(resolveBackAction({ ...ROOT, sidebarMobileOpen: true }, 'android_back'), 'close_mobile_sidebar');
  assert.equal(resolveBackAction({ ...ROOT, mode: 'agent', agentOverlayOpen: true }, 'android_back'), 'close_agent_panel');
  assert.equal(resolveBackAction({ ...ROOT, mode: 'agent', agentOverlayOpen: true }, 'escape'), 'close_agent_panel');
  assert.equal(resolveBackAction({ ...ROOT, findOpen: true }, 'escape'), 'close_find');
  assert.equal(resolveBackAction({ ...ROOT, mode: 'agent' }, 'android_back'), 'switch_to_chat');
  assert.equal(resolveBackAction({ ...ROOT, mode: 'agent' }, 'escape'), 'none');
  assert.equal(resolveBackAction(ROOT, 'android_back'), 'none');
});
