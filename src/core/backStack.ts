export type BackNavigationSource = 'escape' | 'android_back';

export interface BackStackSnapshot {
  releaseNotesOpen: boolean;
  migrationOpen: boolean;
  projectPickerOpen: boolean;
  editingChatOpen: boolean;
  settingsOpen: boolean;
  settingsSection: string;
  sidebarMobileOpen: boolean;
  agentOverlayOpen?: boolean;
  findOpen: boolean;
  mode: 'chat' | 'agent';
}

export type BackAction =
  | 'close_release_notes'
  | 'close_migration'
  | 'close_project_picker'
  | 'close_chat_meta'
  | 'settings_to_hub'
  | 'close_settings'
  | 'close_mobile_sidebar'
  | 'close_agent_panel'
  | 'close_find'
  | 'switch_to_chat'
  | 'none';

/**
 * Resolves the single highest-priority internal navigation step for Escape or Android Back.
 * Returns `'none'` ONLY when the app is at its root state so Android exits the app
 * only when there is genuinely nowhere left to go back inside mwai.
 */
export function resolveBackAction(
  state: BackStackSnapshot,
  source: BackNavigationSource,
): BackAction {
  if (state.releaseNotesOpen) return 'close_release_notes';
  if (state.migrationOpen) return 'close_migration';
  if (state.projectPickerOpen) return 'close_project_picker';
  if (state.editingChatOpen) return 'close_chat_meta';
  if (state.settingsOpen) {
    return state.settingsSection !== 'hub' ? 'settings_to_hub' : 'close_settings';
  }
  if (state.sidebarMobileOpen) return 'close_mobile_sidebar';
  if (state.agentOverlayOpen) return 'close_agent_panel';
  if (state.findOpen) return 'close_find';

  // On Android hardware/gesture Back, step back from Агент to Чат before allowing OS exit.
  // On desktop Escape, never unexpectedly flip the top-level mode.
  if (source === 'android_back' && state.mode === 'agent') {
    return 'switch_to_chat';
  }
  return 'none';
}
