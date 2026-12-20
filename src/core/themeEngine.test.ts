import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCENT_PRESETS,
  WALLPAPER_OPTIONS,
  buildThemeCssVars,
  buildWallpaperCss,
  computeGradientColor,
  computeRootFontSizePx,
  normalizeHexColor,
  resolveUiScale,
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

test('buildThemeCssVars respects gradientEnabled, translucency, intensities, and dark vs light contrast', () => {
  const darkGrad = buildThemeCssVars({
    accentColor: '#d946ef',
    accentIntensity: 80,
    wallpaperIntensity: 65,
    wallpaper: 'space',
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(darkGrad['--mwai-accent-btn'].includes('linear-gradient'));
  assert.equal(darkGrad['--mwai-pattern-opacity'], '0.65');
  assert.ok(darkGrad['--mwai-chrome-bg'].startsWith('rgba('));
  assert.ok(darkGrad['--mwai-ai-msg-bg'].startsWith('rgba('));
  assert.ok(darkGrad['--mwai-wp-image'].includes('data:image/svg+xml'));
  assert.notEqual(darkGrad['--mwai-user-msg-bg'], darkGrad['--mwai-ai-msg-bg']);

  const lightSolid = buildThemeCssVars({
    accentColor: '#0ea5e9',
    accentIntensity: 40,
    wallpaperIntensity: 25,
    wallpaper: 'nature',
    gradientEnabled: false,
    isDark: false,
  });
  assert.equal(lightSolid['--mwai-accent-btn'], '#0ea5e9');
  assert.equal(lightSolid['--mwai-pattern-opacity'], '0.25');
  assert.notEqual(lightSolid['--mwai-canvas-bg'], '#ffffff');
  assert.notEqual(lightSolid['--mwai-user-msg-bg'], lightSolid['--mwai-ai-msg-bg']);
});

test('wallpaper intensity makes doodle SVG strokes thicker and more opaque', () => {
  const low = buildWallpaperCss('doodles', 20, '#0ea5e9', '#6366f1', true);
  const high = buildWallpaperCss('doodles', 95, '#0ea5e9', '#6366f1', true);
  const extractSvg = (s: string) => {
    const m = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(s);
    return m ? decodeURIComponent(m[1]) : '';
  };
  const decodeWidth = (s: string) => {
    const m = /stroke-width='([\d.]+)'/.exec(extractSvg(s));
    return m ? Number(m[1]) : 0;
  };
  const decodeOpacity = (s: string) => {
    const m = /stroke-opacity='([\d.]+)'/.exec(extractSvg(s));
    return m ? Number(m[1]) : 0;
  };
  assert.ok(decodeWidth(high.backgroundImage) > decodeWidth(low.backgroundImage));
  assert.ok(decodeOpacity(high.backgroundImage) > decodeOpacity(low.backgroundImage));
  assert.ok(WALLPAPER_OPTIONS.length >= 10);
});

test('UI scaling resolves orientation and computes proportional root font-size', () => {
  assert.equal(resolveUiScale(110, 90, false), 110);
  assert.equal(resolveUiScale(110, 90, true), 90);
  assert.equal(resolveUiScale(200, 50, false), 135);
  assert.equal(resolveUiScale(200, 50, true), 75);
  assert.equal(computeRootFontSizePx(100), 15);
  assert.ok(computeRootFontSizePx(120) > computeRootFontSizePx(100));
  assert.ok(computeRootFontSizePx(85) < computeRootFontSizePx(100));
});

test('bubbleSurfaceMode and bubbleOpacity handle 0% transparent, mid blur/translucent, and 100% opaque', () => {
  const zeroBlur = buildThemeCssVars({
    accentColor: '#0ea5e9',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'blur',
    bubbleOpacity: 0,
    gradientEnabled: true,
    isDark: true,
  });
  assert.equal(zeroBlur['--mwai-ai-msg-bg'], 'rgba(0, 0, 0, 0.000)');
  assert.equal(zeroBlur['--mwai-user-msg-bg'], 'rgba(0, 0, 0, 0.000)');
  assert.equal(zeroBlur['--mwai-msg-backdrop'], 'none');

  const midBlur = buildThemeCssVars({
    accentColor: '#d946ef',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'blur',
    bubbleOpacity: 55,
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(midBlur['--mwai-msg-backdrop'].includes('blur('));
  assert.notEqual(midBlur['--mwai-ai-msg-bg'], midBlur['--mwai-user-msg-bg']);

  const midTranslucent = buildThemeCssVars({
    accentColor: '#d946ef',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'translucent',
    bubbleOpacity: 55,
    gradientEnabled: true,
    isDark: true,
  });
  assert.equal(midTranslucent['--mwai-msg-backdrop'], 'none');
  assert.ok(midTranslucent['--mwai-ai-msg-bg'].includes('0.550'));

  const solid100 = buildThemeCssVars({
    accentColor: '#10b981',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'blur',
    bubbleOpacity: 100,
    gradientEnabled: true,
    isDark: true,
  });
  assert.equal(solid100['--mwai-msg-backdrop'], 'none');
  assert.ok(solid100['--mwai-ai-msg-bg'].includes('1.000)'));
  assert.ok(solid100['--mwai-user-msg-bg'].includes('1.000)'));
});

