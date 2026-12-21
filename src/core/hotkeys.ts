export type GlobalHotkeyAction =
  | 'quit_app'
  | 'new_chat'
  | 'toggle_settings'
  | 'toggle_mode'
  | 'open_find'
  | 'toggle_fullscreen'
  | 'open_system_log'
  | 'ui_scale_up'
  | 'ui_scale_down'
  | 'ui_scale_reset'
  | null;

export interface HotkeyEventLike {
  code?: string;
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Matches desktop shortcuts by physical key (`event.code`) first so they work
 * identically across English, Russian, and any other keyboard layout
 * (e.g. Ctrl+Q and Ctrl+Й both emit `KeyQ`). Falls back to `event.key`
 * (including Cyrillic equivalents) when `code` is empty in synthetic events.
 */
export function matchGlobalHotkey(e: HotkeyEventLike): GlobalHotkeyAction {
  const mod = Boolean(e.ctrlKey || e.metaKey);
  const code = e.code || '';
  const key = (e.key || '').toLowerCase();
  const shift = Boolean(e.shiftKey);

  if (!mod && !e.altKey && !shift) {
    if (code === 'F11' || key === 'f11') {
      return 'toggle_fullscreen';
    }
    if (code === 'F12' || key === 'f12') {
      return 'open_system_log';
    }
  }

  if (!mod || e.altKey) return null;

  if (code === 'Equal' || code === 'NumpadAdd' || key === '+' || key === '=') {
    return 'ui_scale_up';
  }
  if (code === 'Minus' || code === 'NumpadSubtract' || key === '-' || key === '_') {
    return 'ui_scale_down';
  }
  if (!shift && (code === 'Digit0' || code === 'Numpad0' || key === '0')) {
    return 'ui_scale_reset';
  }

  if (!shift && (code === 'KeyQ' || key === 'q' || key === 'й')) {
    return 'quit_app';
  }
  if (!shift && (code === 'KeyN' || key === 'n' || key === 'т')) {
    return 'new_chat';
  }
  if (!shift && (code === 'Comma' || key === ',' || key === 'б')) {
    return 'toggle_settings';
  }
  if (shift && (code === 'KeyM' || key === 'm' || key === 'ь')) {
    return 'toggle_mode';
  }
  if (!shift && (code === 'KeyF' || key === 'f' || key === 'а')) {
    return 'open_find';
  }
  return null;
}
