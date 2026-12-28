import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCENT_PRESETS,
  WALLPAPER_OPTIONS,
  buildThemeCssVars,
  buildWallpaperCss,
  computeCircularHueDistance,
  computeDistinctSplitHighlightColor,
  computeGradientColor,
  computeRootFontSizePx,
  contrastRatio,
  hexToRgb,
  isRandomizedWallpaper,
  normalizeHexColor,
  resolveUiScale,
  rgbToHsl,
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
    wallpaperSeed: 42,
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
    wallpaperSeed: 7,
    gradientEnabled: false,
    isDark: false,
  });
  assert.equal(lightSolid['--mwai-accent-btn'], '#0ea5e9');
  assert.equal(lightSolid['--mwai-pattern-opacity'], '0.25');
  assert.notEqual(lightSolid['--mwai-canvas-bg'], '#ffffff');
  assert.notEqual(lightSolid['--mwai-user-msg-bg'], lightSolid['--mwai-ai-msg-bg']);
});

test('wallpaper intensity makes doodle SVG strokes thicker and more opaque', () => {
  const low = buildWallpaperCss('doodles', 20, '#0ea5e9', '#6366f1', true, 101);
  const high = buildWallpaperCss('doodles', 95, '#0ea5e9', '#6366f1', true, 101);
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

test('chaotic wallpapers vary layout by seed and use non-repeating 1920x1080 canvases while regular patterns stay deterministic', () => {
  assert.equal(isRandomizedWallpaper('doodles'), true);
  assert.equal(isRandomizedWallpaper('circuit'), true);
  assert.equal(isRandomizedWallpaper('topo'), true);
  assert.equal(isRandomizedWallpaper('grid'), false);
  assert.equal(isRandomizedWallpaper('dots'), false);

  const extractSvg = (s: string) => {
    const m = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(s);
    return m ? decodeURIComponent(m[1]) : '';
  };

  const doodlesA = buildWallpaperCss('doodles', 70, '#0ea5e9', '#6366f1', true, 12345);
  const doodlesB = buildWallpaperCss('doodles', 70, '#0ea5e9', '#6366f1', true, 67890);
  assert.notEqual(doodlesA.backgroundImage, doodlesB.backgroundImage);
  assert.equal(doodlesA.backgroundRepeat, 'no-repeat, no-repeat, no-repeat');
  assert.ok(extractSvg(doodlesA.backgroundImage).includes("width='1920' height='1080'"));

  const circuitA = buildWallpaperCss('circuit', 70, '#0ea5e9', '#6366f1', true, 12345);
  const circuitB = buildWallpaperCss('circuit', 70, '#0ea5e9', '#6366f1', true, 67890);
  assert.notEqual(circuitA.backgroundImage, circuitB.backgroundImage);
  assert.equal(circuitA.backgroundRepeat, 'no-repeat, no-repeat, no-repeat');
  assert.ok(extractSvg(circuitA.backgroundImage).includes("width='1920' height='1080'"));

  const topoA = buildWallpaperCss('topo', 70, '#0ea5e9', '#6366f1', true, 12345);
  const topoB = buildWallpaperCss('topo', 70, '#0ea5e9', '#6366f1', true, 67890);
  assert.notEqual(topoA.backgroundImage, topoB.backgroundImage);
  assert.equal(topoA.backgroundRepeat, 'no-repeat, no-repeat, no-repeat');
  assert.ok(extractSvg(topoA.backgroundImage).includes("width='1920' height='1080'"));

  const gridA = buildWallpaperCss('grid', 70, '#0ea5e9', '#6366f1', true, 12345);
  const gridB = buildWallpaperCss('grid', 70, '#0ea5e9', '#6366f1', true, 67890);
  assert.equal(gridA.backgroundImage, gridB.backgroundImage);
  assert.equal(gridA.backgroundRepeat, 'repeat');

  const vars = buildThemeCssVars({
    accentColor: '#0ea5e9',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    wallpaper: 'space',
    wallpaperSeed: 99,
    gradientEnabled: true,
    isDark: true,
  });
  assert.equal(vars['--mwai-wp-repeat'], 'no-repeat, no-repeat, no-repeat');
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

test('bubbleSurfaceMode and bubbleOpacity provide smooth blur curve with no 99->100 cliff', () => {
  const extractAlpha = (rgba: string) => {
    const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(rgba);
    return m ? Number(m[1]) : NaN;
  };
  const extractBlurPx = (filter: string) => {
    const m = /blur\(([\d.]+)px\)/.exec(filter);
    return m ? Number(m[1]) : 0;
  };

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
    bubbleOpacity: 50,
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(extractBlurPx(midBlur['--mwai-msg-backdrop']) >= 18);
  assert.notEqual(midBlur['--mwai-ai-msg-bg'], midBlur['--mwai-user-msg-bg']);

  const blur99 = buildThemeCssVars({
    accentColor: '#10b981',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'blur',
    bubbleOpacity: 99,
    gradientEnabled: true,
    isDark: true,
  });
  const solid100 = buildThemeCssVars({
    accentColor: '#10b981',
    accentIntensity: 70,
    wallpaperIntensity: 60,
    bubbleSurfaceMode: 'blur',
    bubbleOpacity: 100,
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(
    Math.abs(extractAlpha(solid100['--mwai-ai-msg-bg']) - extractAlpha(blur99['--mwai-ai-msg-bg'])) <= 0.03,
  );
  assert.ok(
    Math.abs(extractAlpha(solid100['--mwai-user-msg-bg']) - extractAlpha(blur99['--mwai-user-msg-bg'])) <= 0.03,
  );
  assert.equal(solid100['--mwai-msg-backdrop'], 'none');
  assert.ok(solid100['--mwai-ai-msg-bg'].includes('1.000)'));
  assert.ok(solid100['--mwai-user-msg-bg'].includes('1.000)'));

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
});

test('floating sidebar drawer uses high opacity and light accent-soft stays legible', () => {
  const extractAlpha = (rgba: string) => {
    const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(rgba);
    return m ? Number(m[1]) : NaN;
  };
  const lightPurple = buildThemeCssVars({
    accentColor: '#8b5cf6',
    accentIntensity: 100,
    wallpaperIntensity: 70,
    gradientEnabled: true,
    isDark: false,
  });
  assert.ok(extractAlpha(lightPurple['--mwai-sidebar-drawer-bg']) >= 0.94);
  assert.ok(extractAlpha(lightPurple['--mwai-sidebar-bg']) >= 0.88);
  assert.ok(extractAlpha(lightPurple['--mwai-accent-soft']) <= 0.25);

  const darkPurple = buildThemeCssVars({
    accentColor: '#8b5cf6',
    accentIntensity: 100,
    wallpaperIntensity: 70,
    gradientEnabled: true,
    isDark: true,
  });
  assert.ok(extractAlpha(darkPurple['--mwai-sidebar-drawer-bg']) >= 0.94);
});

test('terminal theme tokens match light/dark theme with subtle distinction and >= 4.5 WCAG contrast for accent commands', () => {
  const relativeLuminance = (hex: string): number => {
    const clean = hex.replace('#', '');
    const channels = [0, 2, 4].map((offset) => {
      const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const contrastRatio = (a: string, b: string): number => {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  const accents = [...ACCENT_PRESETS.map((p) => p.hex), '#9333ea'];
  for (const isDark of [false, true]) {
    for (const accentColor of accents) {
      for (const accentIntensity of [0, 65, 100]) {
        const vars = buildThemeCssVars({
          accentColor,
          accentIntensity,
          wallpaperIntensity: 60,
          gradientEnabled: true,
          isDark,
        });
        const termBg = vars['--mwai-terminal-bg'];
        const termBarBg = vars['--mwai-terminal-bar-bg'];
        const accentText = vars['--mwai-accent-text'];

        assert.match(termBg, /^#[0-9a-f]{6}$/);
        assert.match(termBarBg, /^#[0-9a-f]{6}$/);
        assert.ok(vars['--mwai-terminal-border'].startsWith('rgba('));
        assert.notEqual(termBg, termBarBg);
        assert.notEqual(termBg, vars['--mwai-canvas-bg']);

        const termLum = relativeLuminance(termBg);
        if (isDark) {
          assert.ok(termLum < 0.04, `dark terminal bg ${termBg} should stay dark`);
        } else {
          assert.ok(termLum > 0.65, `light terminal bg ${termBg} should stay light`);
        }

        const ratio = contrastRatio(accentText, termBg);
        assert.ok(
          ratio >= 4.5,
          `Expected contrast >= 4.5 for ${isDark ? 'dark' : 'light'} accent ${accentColor} (intensity ${accentIntensity}): ${accentText} on ${termBg} was ${ratio.toFixed(2)}`,
        );
      }
    }
  }
});

test('split-add icon highlight avoids blending with active accent hue and keeps >= 4.5 contrast', () => {
  const presets = [...ACCENT_PRESETS.map((p) => p.hex), '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];
  for (const isDark of [false, true]) {
    for (const accent of presets) {
      const vars = buildThemeCssVars({
        accentColor: accent,
        accentIntensity: 80,
        wallpaperIntensity: 50,
        gradientEnabled: true,
        isDark,
      });
      const splitHex = vars['--mwai-split-add'];
      const splitBg = vars['--mwai-split-add-bg'];
      const barBg = vars['--mwai-terminal-bar-bg'];

      assert.match(splitHex, /^#[0-9a-f]{6}$/);
      assert.ok(splitBg.startsWith('rgba('));
      assert.ok(
        contrastRatio(splitHex, barBg) >= 4.5,
        `split-add ${splitHex} on ${barBg} contrast should be >= 4.5 (accent ${accent}, dark=${isDark})`,
      );

      const accentHue = rgbToHsl(hexToRgb(accent)).h;
      const splitHue = rgbToHsl(hexToRgb(splitHex)).h;
      const gap = computeCircularHueDistance(accentHue, splitHue);
      assert.ok(
        gap >= 38,
        `split-add hue ${splitHue}° too close to accent ${accent} (${accentHue}°), gap=${gap}°`,
      );
    }
  }

  // On default sky-blue theme (#0ea5e9), highlight must shift away from blue
  const onSky = computeDistinctSplitHighlightColor('#0ea5e9', '#6366f1', '#10182b', true);
  assert.ok(computeCircularHueDistance(rgbToHsl(hexToRgb(onSky.color)).h, 199) >= 40);
  // On emerald theme (#10b981), highlight prefers crisp sky-cyan (198°)
  const onEmerald = computeDistinctSplitHighlightColor('#10b981', '#0ea5e9', '#10182b', true);
  assert.ok(computeCircularHueDistance(rgbToHsl(hexToRgb(onEmerald.color)).h, 158) >= 40);
});


