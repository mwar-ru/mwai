export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'sky', label: 'Небесный', hex: '#0ea5e9' },
  { id: 'indigo', label: 'Индиго', hex: '#6366f1' },
  { id: 'violet', label: 'Фиолетовый', hex: '#8b5cf6' },
  { id: 'magenta', label: 'Маджента', hex: '#d946ef' },
  { id: 'rose', label: 'Розовый', hex: '#f43f5e' },
  { id: 'emerald', label: 'Изумруд', hex: '#10b981' },
  { id: 'teal', label: 'Бирюза', hex: '#14b8a6' },
  { id: 'amber', label: 'Янтарь', hex: '#f59e0b' },
];

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  h: number;
  s: number;
  l: number;
}

export function normalizeHexColor(hex: string, fallback = '#0ea5e9'): string {
  const trimmed = hex.trim();
  const shortMatch = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): RgbColor {
  const clean = normalizeHexColor(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hn < 60) {
    r = c; g = x; b = 0;
  } else if (hn < 120) {
    r = x; g = c; b = 0;
  } else if (hn < 180) {
    r = 0; g = c; b = x;
  } else if (hn < 240) {
    r = 0; g = x; b = c;
  } else if (hn < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

/**
 * Automatically selects a harmonious analogous gradient partner color
 * by shifting hue +38° (or -34° for warm amber/orange hues to stay vivid)
 * and keeping saturation/lightness balanced for UI contrast.
 */
export function computeGradientColor(accentHex: string): string {
  const hsl = rgbToHsl(hexToRgb(accentHex));
  const shift = hsl.h >= 25 && hsl.h <= 65 ? -28 : 34;
  const nextHue = (hsl.h + shift + 360) % 360;
  const nextSat = Math.max(54, Math.min(82, hsl.s));
  const nextLight = Math.max(52, Math.min(64, hsl.l + (hsl.l < 52 ? 7 : 0)));
  return rgbToHex(hslToRgb({ h: nextHue, s: nextSat, l: nextLight }));
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}

export function mixHex(baseHex: string, tintHex: string, ratio: number): string {
  const a = hexToRgb(baseHex);
  const b = hexToRgb(tintHex);
  const t = Math.max(0, Math.min(1, ratio));
  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

export interface ThemeEngineInput {
  accentColor: string;
  accentIntensity: number; // 0..100
  wallpaperIntensity: number; // 0..100
  gradientEnabled: boolean;
  isDark: boolean;
}

export function buildThemeCssVars(input: ThemeEngineInput): Record<string, string> {
  const accent = normalizeHexColor(input.accentColor);
  const gradientEnd = computeGradientColor(accent);
  const aiFactor = Math.max(0, Math.min(100, input.accentIntensity)) / 100;
  const wpFactor = Math.max(0, Math.min(100, input.wallpaperIntensity)) / 100;
  const isDark = input.isDark;

  const buttonBg = input.gradientEnabled
    ? `linear-gradient(135deg, ${accent} 0%, ${gradientEnd} 100%)`
    : accent;

  // User message tint scales smoothly with accent intensity & stays readable and opaque in both themes
  const userBgMix = isDark ? 0.1 + aiFactor * 0.2 : 0.08 + aiFactor * 0.18;
  const userBorderAlpha = isDark ? 0.22 + aiFactor * 0.42 : 0.22 + aiFactor * 0.38;
  const surfaceTintAlpha = isDark ? aiFactor * 0.08 : aiFactor * 0.075;
  const chromeBorderAlpha = isDark ? 0.08 + aiFactor * 0.24 : 0.1 + aiFactor * 0.2;
  const activeBgAlpha = isDark ? 0.12 + aiFactor * 0.2 : 0.1 + aiFactor * 0.18;
  const patternOpacity = wpFactor;

  const baseBg = isDark ? '#070b14' : '#d8e1ec';
  const chromeBg = mixHex(isDark ? '#0b1120' : '#e6edf5', accent, surfaceTintAlpha);
  const sidebarBg = mixHex(isDark ? '#0d1424' : '#dee6f0', accent, surfaceTintAlpha);
  const aiMsgBg = isDark ? '#11192a' : '#eef3f8';
  const aiMsgBorder = isDark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.14)';

  const userStart = mixHex(aiMsgBg, accent, userBgMix);
  const userEnd = mixHex(
    aiMsgBg,
    input.gradientEnabled ? gradientEnd : accent,
    userBgMix * (isDark ? 0.78 : 0.72),
  );
  const userMsgBg = `linear-gradient(135deg, ${userStart}, ${userEnd})`;

  const userMsgBorder = hexToRgba(accent, userBorderAlpha);

  return {
    '--mwai-accent': accent,
    '--mwai-accent-2': gradientEnd,
    '--mwai-accent-rgb': (() => {
      const { r, g, b } = hexToRgb(accent);
      return `${r}, ${g}, ${b}`;
    })(),
    '--mwai-accent-2-rgb': (() => {
      const { r, g, b } = hexToRgb(gradientEnd);
      return `${r}, ${g}, ${b}`;
    })(),
    '--mwai-accent-intensity': aiFactor.toFixed(2),
    '--mwai-pattern-opacity': patternOpacity.toFixed(2),
    '--mwai-accent-btn': buttonBg,
    '--mwai-accent-soft': hexToRgba(accent, activeBgAlpha),
    '--mwai-accent-border': hexToRgba(accent, chromeBorderAlpha),
    '--mwai-canvas-bg': baseBg,
    '--mwai-chrome-bg': chromeBg,
    '--mwai-sidebar-bg': sidebarBg,
    '--mwai-ai-msg-bg': aiMsgBg,
    '--mwai-ai-msg-border': aiMsgBorder,
    '--mwai-user-msg-bg': userMsgBg,
    '--mwai-user-msg-border': userMsgBorder,
    '--mwai-accent-text': isDark
      ? rgbToHex(hslToRgb({ ...rgbToHsl(hexToRgb(accent)), l: Math.max(66, Math.min(78, rgbToHsl(hexToRgb(accent)).l + 14)) }))
      : rgbToHex(hslToRgb({ ...rgbToHsl(hexToRgb(accent)), l: Math.max(30, Math.min(42, rgbToHsl(hexToRgb(accent)).l - 12)) })),
    '--mwai-aura-1': hexToRgba(accent, (isDark ? 0.24 : 0.28) * Math.max(0.25, wpFactor)),
    '--mwai-aura-2': hexToRgba(gradientEnd, (isDark ? 0.2 : 0.24) * Math.max(0.25, wpFactor)),
  };
}
