export type AdjustablePaneKey = 'files' | 'terminal';

export interface PaneDisplayPrefs {
  fontSizePx: number;
  wordWrap: boolean;
}

export type PaneDisplayPrefsMap = Partial<Record<AdjustablePaneKey, Partial<PaneDisplayPrefs>>>;

export const MIN_PANE_FONT_SIZE_PX = 8;
export const MAX_PANE_FONT_SIZE_PX = 28;
export const DEFAULT_PANE_FONT_SIZE_PX = 12;

export const DEFAULT_PANE_DISPLAY_PREFS: Record<AdjustablePaneKey, PaneDisplayPrefs> = {
  files: { fontSizePx: DEFAULT_PANE_FONT_SIZE_PX, wordWrap: true },
  terminal: { fontSizePx: DEFAULT_PANE_FONT_SIZE_PX, wordWrap: true },
};

export function clampPaneFontSizePx(value: unknown, fallback = DEFAULT_PANE_FONT_SIZE_PX): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(MIN_PANE_FONT_SIZE_PX, Math.min(MAX_PANE_FONT_SIZE_PX, Math.round(num)));
}

/**
 * Converts a wheel event deltaY (under Ctrl/Meta) into the next font size in pixels.
 * Negative deltaY (scroll up) increases font size; positive deltaY (scroll down) decreases it.
 */
export function stepPaneFontSizeFromWheel(currentPx: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return clampPaneFontSizePx(currentPx);
  }
  const delta = deltaY < 0 ? 1 : -1;
  return clampPaneFontSizePx(currentPx + delta);
}

export function resolvePaneDisplayPrefs(
  map: PaneDisplayPrefsMap | undefined | null,
  key: AdjustablePaneKey,
): PaneDisplayPrefs {
  const defaults = DEFAULT_PANE_DISPLAY_PREFS[key];
  const raw = map?.[key];
  return {
    fontSizePx:
      raw?.fontSizePx !== undefined
        ? clampPaneFontSizePx(raw.fontSizePx, defaults.fontSizePx)
        : defaults.fontSizePx,
    wordWrap: typeof raw?.wordWrap === 'boolean' ? raw.wordWrap : defaults.wordWrap,
  };
}

export function sanitizePaneDisplayPrefsMap(raw: unknown): PaneDisplayPrefsMap {
  if (!raw || typeof raw !== 'object') return {};
  const src = raw as Record<string, unknown>;
  const out: PaneDisplayPrefsMap = {};

  for (const key of ['files', 'terminal'] as const) {
    const entry = src[key];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const defaults = DEFAULT_PANE_DISPLAY_PREFS[key];
    const cleaned: Partial<PaneDisplayPrefs> = {};

    if (typeof obj.fontSizePx === 'number' && Number.isFinite(obj.fontSizePx)) {
      const clamped = clampPaneFontSizePx(obj.fontSizePx, defaults.fontSizePx);
      if (clamped !== defaults.fontSizePx) {
        cleaned.fontSizePx = clamped;
      }
    }
    if (typeof obj.wordWrap === 'boolean' && obj.wordWrap !== defaults.wordWrap) {
      cleaned.wordWrap = obj.wordWrap;
    }
    if (Object.keys(cleaned).length > 0) {
      out[key] = cleaned;
    }
  }

  return out;
}

export function patchPaneDisplayPrefs(
  map: PaneDisplayPrefsMap | undefined | null,
  key: AdjustablePaneKey,
  patch: Partial<PaneDisplayPrefs>,
): PaneDisplayPrefsMap {
  const defaults = DEFAULT_PANE_DISPLAY_PREFS[key];
  const current = resolvePaneDisplayPrefs(map, key);
  const next: PaneDisplayPrefs = {
    fontSizePx:
      patch.fontSizePx !== undefined
        ? clampPaneFontSizePx(patch.fontSizePx, current.fontSizePx)
        : current.fontSizePx,
    wordWrap: typeof patch.wordWrap === 'boolean' ? patch.wordWrap : current.wordWrap,
  };

  const out: PaneDisplayPrefsMap = sanitizePaneDisplayPrefsMap(map);
  const stored: Partial<PaneDisplayPrefs> = {};
  if (next.fontSizePx !== defaults.fontSizePx) {
    stored.fontSizePx = next.fontSizePx;
  }
  if (next.wordWrap !== defaults.wordWrap) {
    stored.wordWrap = next.wordWrap;
  }

  if (Object.keys(stored).length > 0) {
    out[key] = stored;
  } else {
    delete out[key];
  }
  return out;
}

export function resetPaneDisplayPrefs(
  map: PaneDisplayPrefsMap | undefined | null,
  key: AdjustablePaneKey,
): PaneDisplayPrefsMap {
  const out = sanitizePaneDisplayPrefsMap(map);
  delete out[key];
  return out;
}

export function isPaneDisplayCustomized(
  map: PaneDisplayPrefsMap | undefined | null,
  key: AdjustablePaneKey,
): boolean {
  const resolved = resolvePaneDisplayPrefs(map, key);
  const defaults = DEFAULT_PANE_DISPLAY_PREFS[key];
  return resolved.fontSizePx !== defaults.fontSizePx || resolved.wordWrap !== defaults.wordWrap;
}
