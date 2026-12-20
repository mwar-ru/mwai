import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCENT_PRESETS,
  buildThemeCssVars,
  computeGradientColor,
  normalizeHexColor,
} from './themeEngine';

test('normalizeHexColor validates short and full hex values', () => {
  assert.equal(normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(normalizeHexColor('#D946EF'), '#d946ef');
  assert.equal(normalizeHexColor('invalid', '#0ea5e9'), '#0ea5e9');
});

test('computeGradientColor returns a distinct valid hex partner for every preset', () => {
  for (const preset of ACCENT_PRESETS) {
    const partner = computeGradientColor(preset.hex);
    assert.match(partner, /^#[0-9a-f]{6}$/);
    assert.notEqual(partner, preset.hex.toLowerCase());
  }
});

test('buildThemeCssVars respects gradientEnabled, intensities, and dark vs light contrast', () => {
  const darkGrad = buildThemeCssVars({
    accentColor: '#d946ef',
    accentIntensity: 80,
    wallpaperIntensity: 65,
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(darkGrad['--mwai-accent-btn'].includes('linear-gradient'));
  assert.equal(darkGrad['--mwai-pattern-opacity'], '0.65');
  assert.notEqual(darkGrad['--mwai-user-msg-bg'], darkGrad['--mwai-ai-msg-bg']);

  const lightSolid = buildThemeCssVars({
    accentColor: '#0ea5e9',
    accentIntensity: 40,
    wallpaperIntensity: 25,
    gradientEnabled: false,
    isDark: false,
  });
  assert.equal(lightSolid['--mwai-accent-btn'], '#0ea5e9');
  assert.equal(lightSolid['--mwai-pattern-opacity'], '0.25');
  assert.notEqual(lightSolid['--mwai-canvas-bg'], '#ffffff');
  assert.notEqual(lightSolid['--mwai-user-msg-bg'], lightSolid['--mwai-ai-msg-bg']);
});
