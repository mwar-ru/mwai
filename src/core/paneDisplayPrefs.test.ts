import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PANE_FONT_SIZE_PX,
  MAX_PANE_FONT_SIZE_PX,
  MIN_PANE_FONT_SIZE_PX,
  clampPaneFontSizePx,
  isPaneDisplayCustomized,
  patchPaneDisplayPrefs,
  resetPaneDisplayPrefs,
  resolvePaneDisplayPrefs,
  sanitizePaneDisplayPrefsMap,
  stepPaneFontSizeFromWheel,
} from './paneDisplayPrefs';

describe('paneDisplayPrefs', () => {
  it('clamps font sizes and steps cleanly from wheel deltaY', () => {
    assert.equal(clampPaneFontSizePx(2), MIN_PANE_FONT_SIZE_PX);
    assert.equal(clampPaneFontSizePx(99), MAX_PANE_FONT_SIZE_PX);
    assert.equal(clampPaneFontSizePx(NaN), DEFAULT_PANE_FONT_SIZE_PX);
    assert.equal(stepPaneFontSizeFromWheel(12, -100), 13);
    assert.equal(stepPaneFontSizeFromWheel(12, 100), 11);
    assert.equal(stepPaneFontSizeFromWheel(MAX_PANE_FONT_SIZE_PX, -100), MAX_PANE_FONT_SIZE_PX);
    assert.equal(stepPaneFontSizeFromWheel(MIN_PANE_FONT_SIZE_PX, 100), MIN_PANE_FONT_SIZE_PX);
    assert.equal(stepPaneFontSizeFromWheel(14, 0), 14);
  });

  it('tracks files and terminal independently, drops default entries, and resets on tab close', () => {
    let map = patchPaneDisplayPrefs({}, 'files', { fontSizePx: 15 });
    assert.equal(resolvePaneDisplayPrefs(map, 'files').fontSizePx, 15);
    assert.equal(resolvePaneDisplayPrefs(map, 'files').wordWrap, true);
    assert.equal(resolvePaneDisplayPrefs(map, 'terminal').fontSizePx, DEFAULT_PANE_FONT_SIZE_PX);
    assert.equal(isPaneDisplayCustomized(map, 'files'), true);
    assert.equal(isPaneDisplayCustomized(map, 'terminal'), false);

    map = patchPaneDisplayPrefs(map, 'terminal', { fontSizePx: 10, wordWrap: false });
    assert.equal(resolvePaneDisplayPrefs(map, 'terminal').fontSizePx, 10);
    assert.equal(resolvePaneDisplayPrefs(map, 'terminal').wordWrap, false);

    // Reverting files back to defaults removes the key completely
    map = patchPaneDisplayPrefs(map, 'files', { fontSizePx: DEFAULT_PANE_FONT_SIZE_PX });
    assert.equal(map.files, undefined);
    assert.deepEqual(map.terminal, { fontSizePx: 10, wordWrap: false });

    // Closing terminal forgets its customization without touching files
    map = patchPaneDisplayPrefs(map, 'files', { wordWrap: false });
    map = resetPaneDisplayPrefs(map, 'terminal');
    assert.equal(map.terminal, undefined);
    assert.deepEqual(map.files, { wordWrap: false });
  });

  it('sanitizes invalid config values safely', () => {
    const cleaned = sanitizePaneDisplayPrefsMap({
      files: { fontSizePx: 400, wordWrap: false },
      terminal: { fontSizePx: DEFAULT_PANE_FONT_SIZE_PX, wordWrap: true },
      unknown: { fontSizePx: 20 },
    });
    assert.deepEqual(cleaned, { files: { fontSizePx: MAX_PANE_FONT_SIZE_PX, wordWrap: false } });
    assert.deepEqual(sanitizePaneDisplayPrefsMap(null), {});
  });
});
