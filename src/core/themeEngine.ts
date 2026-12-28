import type { WallpaperStyle } from '../types/mwai';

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

export interface WallpaperOptionMeta {
  id: WallpaperStyle;
  label: string;
}

export const WALLPAPER_OPTIONS: WallpaperOptionMeta[] = [
  { id: 'none', label: 'Чистый' },
  { id: 'doodles', label: 'Классика' },
  { id: 'space', label: 'Космос' },
  { id: 'nature', label: 'Природа' },
  { id: 'dev', label: 'Код' },
  { id: 'cozy', label: 'Уют' },
  { id: 'geometry', label: 'Геометрия' },
  { id: 'circuit', label: 'Схема' },
  { id: 'topo', label: 'Топо' },
  { id: 'grid', label: 'Сетка' },
  { id: 'dots', label: 'Точки' },
  { id: 'aurora', label: 'Аврора' },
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
 * by shifting hue +34° (or -28° for warm amber/orange hues to stay vivid).
 */
export function computeGradientColor(accentHex: string): string {
  const hsl = rgbToHsl(hexToRgb(accentHex));
  const shift = hsl.h >= 25 && hsl.h <= 65 ? -28 : 34;
  const nextHue = (hsl.h + shift + 360) % 360;
  const nextSat = Math.max(54, Math.min(82, hsl.s));
  const nextLight = Math.max(52, Math.min(64, hsl.l + (hsl.l < 52 ? 7 : 0)));
  return rgbToHex(hslToRgb({ h: nextHue, s: nextSat, l: nextLight }));
}

export function computeCircularHueDistance(hueA: number, hueB: number): number {
  const a = ((hueA % 360) + 360) % 360;
  const b = ((hueB % 360) + 360) % 360;
  const diff = Math.abs(a - b);
  return Math.min(diff, 360 - diff);
}

/**
 * Picks a vivid, WCAG-contrasted highlight color for structural action icons
 * (e.g. split-right / split-bottom "new pane" region) that never blends into the
 * active app accent or gradient hue.
 */
export function computeDistinctSplitHighlightColor(
  accentHex: string,
  secondaryAccentHex: string,
  surfaceHex: string,
  isDark: boolean,
): { color: string; bg: string } {
  const accentHsl = rgbToHsl(hexToRgb(normalizeHexColor(accentHex)));
  const secondaryHsl = rgbToHsl(hexToRgb(normalizeHexColor(secondaryAccentHex)));
  // Preferred hues: sky-cyan first (matches neutral blue UI expectation), then crisp teal/emerald,
  // warm amber, violet, and rose so whichever accent theme is active, the highlight pops cleanly.
  const candidates = [198, 154, 38, 282, 342];
  const minHueGap = 42;

  let chosenHue = candidates[0];
  let bestMinDist = -1;

  for (const hue of candidates) {
    const d1 = accentHsl.s < 12 ? 180 : computeCircularHueDistance(hue, accentHsl.h);
    const d2 = secondaryHsl.s < 12 ? 180 : computeCircularHueDistance(hue, secondaryHsl.h);
    const minDist = Math.min(d1, d2);
    if (minDist >= minHueGap) {
      chosenHue = hue;
      bestMinDist = minDist;
      break;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      chosenHue = hue;
    }
  }

  const startLight = isDark ? 68 : 38;
  const color = ensureAccentContrast(
    { h: chosenHue, s: isDark ? 78 : 80, l: startLight },
    startLight,
    surfaceHex,
    isDark,
    4.5,
  );
  return {
    color,
    bg: hexToRgba(color, isDark ? 0.24 : 0.18),
  };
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

export function clampUiScale(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(75, Math.min(135, Math.round(value)));
}

export function resolveUiScale(
  uiScaleLandscape: number,
  uiScalePortrait: number,
  isPortrait: boolean,
): number {
  return clampUiScale(isPortrait ? uiScalePortrait : uiScaleLandscape);
}

/**
 * Computes root html font-size (px) for proportional rem scaling across Tailwind UI.
 * Base 15px at 100% keeps desktop & mobile layouts crisp and comfortably compact.
 */
export function computeRootFontSizePx(scalePercent: number, basePx = 15): number {
  const clamped = clampUiScale(scalePercent);
  return Number(((basePx * clamped) / 100).toFixed(2));
}

function encodeSvgDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateWallpaperSeed(): number {
  return Math.floor(100000 + Math.random() * 899999999);
}

// Refined multi-detail motif libraries centered around (0, 0) in ~36x36 local space
const MOTIFS_CLASSIC: string[] = [
  `<path d='M-13-1c0-5.5 5.8-9.8 13-9.8S13-6.5 13-1 7.2 8.8 0 8.8c-2.2 0-4.2-.4-6-1.2l-6.6 3.2 1.6-5.8C-12 3.2-13 1.2-13-1z'/><circle cx='-4.5' cy='-1' r='1.1'/><circle cx='0' cy='-1' r='1.1'/><circle cx='4.5' cy='-1' r='1.1'/>`,
  `<path d='M-12-4.5l24-8.5-9.5 23-4-8.8-10.5-5.7z'/><path d='M-1.5 1.2l11.5-14.2' opacity='.65'/><path d='M-1.5 1.2l-1 6.5' opacity='.5'/>`,
  `<path d='M-7-7l-6.5 7L-7 7M7-7l6.5 7L7 7M2.2-10l-4.4 20'/><circle cx='0' cy='-11.5' r='1' opacity='.6'/>`,
  `<path d='M0-12l2.6 8.2L10.8-1l-8.2 2.8L0 10l-2.6-8.2L-10.8-1l8.2-2.8z'/><circle cx='0' cy='-1' r='2.1' opacity='.55'/>`,
  `<rect x='-13' y='-9.5' width='26' height='19' rx='3.2'/><path d='M-13-4.5h26' opacity='.45'/><circle cx='-9.5' cy='-7' r='.8'/><circle cx='-6.5' cy='-7' r='.8'/><path d='M-8 0.5l3.8 2.8L-8 6.1M-1 5.8h7.5'/>`,
  `<path d='M-9-6h14.5v9.5a5.5 5.5 0 0 1-5.5 5.5h-3.5a5.5 5.5 0 0 1-5.5-5.5V-6zM5.5-3.2h3.2a3.2 3.2 0 0 1 0 6.4H5.5'/><path d='M-4-9.5c-.6-1.8 1.2-2.4.6-4.2M1-9.5c-.6-1.8 1.2-2.4.6-4.2' opacity='.65'/>`,
  `<path d='M-6.5 8c0-9 3.5-15.5 6.5-19 3 3.5 6.5 10 6.5 19l-3.2 2.8h-6.6z'/><path d='M-6.5 3.5l-3.5 4.2 3.5 1.3M6.5 3.5l3.5 4.2-3.5 1.3'/><circle cx='0' cy='-1.5' r='2.4'/><path d='M-2.2 12.2l2.2 3 2.2-3' opacity='.6'/>`,
  `<path d='M2-10.5a9.8 9.8 0 1 0 7.2 16 7.8 7.8 0 1 1-7.2-16z'/><path d='M6.5-6.5l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z' opacity='.7'/>`,
  `<path d='M0-11.5a8.5 8.5 0 0 0-5.2 15.2v2.8h10.4v-2.8a8.5 8.5 0 0 0-5.2-15.2z'/><path d='M-3.5 9.5h7M-2.5 12h5'/><path d='M-2.2-2l2.2 2.5L2.2-2' opacity='.6'/>`,
  `<path d='M-10 5h18.5a5.5 5.5 0 0 0 .8-10.9A7.2 7.2 0 0 0-4.4-7.2 5 5 0 0 0-10 5z'/><path d='M-6 8.5l-.8 2.2M0 8.5l-.8 2.2M6 8.5l-.8 2.2' opacity='.5'/>`,
  `<path d='M-10 8c0-9.5 8.8-16.5 20-16.5 0 9.5-7 18-20 16.5z'/><path d='M-10 8L4.5-4.5'/><path d='M-3 2.2l-1-4.8M1-1.2l4.8-.6' opacity='.55'/>`,
  `<path d='M1.5-12L-7 0h6.2l-2.7 12L7.5-1.5H1.2z'/>`,
  `<circle cx='0' cy='0' r='10'/><path d='M4.8-4.8l-2.4 7.2-7.2 2.4 2.4-7.2z'/><circle cx='0' cy='0' r='1.3'/>`,
  `<path d='M-8 10V-6l16-4V6'/><circle cx='-10.8' cy='10' r='2.8'/><circle cx='5.2' cy='6' r='2.8'/><path d='M-8-1l16-4' opacity='.5'/>`,
  `<path d='M0-11l3 6.2 6.8 1-5 4.7 1.2 6.8L0 14.5l-6 3.2 1.2-6.8-5-4.7 6.8-1z'/><circle cx='0' cy='1' r='2.2' opacity='.45'/>`,
  `<path d='M0 9.2S-9 3.6-9-2.2a4.8 4.8 0 0 1 9-2.3A4.8 4.8 0 0 1 9-2.2C9 3.6 0 9.2 0 9.2z'/>`,
];

const MOTIFS_SPACE: string[] = [
  `<circle cx='0' cy='0' r='8.5'/><ellipse cx='0' cy='0' rx='17.5' ry='4.6' transform='rotate(-22)'/><ellipse cx='0' cy='0' rx='13.5' ry='3.4' transform='rotate(-22)' opacity='.4'/><path d='M-5.5-2.5c3.5 1.8 7.5-.8 11 1' opacity='.55'/>`,
  `<path d='M0-12l2.3 7.6L9.9-2.2 2.3 0.1 0 7.7-2.3.1-9.9-2.2l7.6-2.2z'/><circle cx='0' cy='-2.2' r='1.6'/>`,
  `<path d='M-6.5 9c0-9.5 3.6-16 6.5-19.5C2.9-7 6.5-.5 6.5 9l-3.2 2.8h-6.6z'/><path d='M-6.5 4.2L-11 8.6l4.5 1.2M6.5 4.2L11 8.6l-4.5 1.2'/><circle cx='0' cy='-2' r='2.7'/><path d='M-2.2 13l2.2 4.2L2.2 13' opacity='.65'/>`,
  `<path d='M-3-10.5a10.2 10.2 0 1 0 9 14.2 8.2 8.2 0 1 1-9-14.2z'/><circle cx='5.5' cy='-5.5' r='1' opacity='.7'/>`,
  `<rect x='-4.8' y='-4.8' width='9.6' height='9.6' rx='1'/><path d='M-15-2.8h8.5v5.6H-15zM6.5-2.8H15v5.6H6.5zM-10.7-2.8v5.6M10.7-2.8v5.6' opacity='.85'/><path d='M0 4.8v5.2M-3.5 10h7'/>`,
  `<circle cx='0' cy='0' r='9'/><circle cx='-3.2' cy='-2.4' r='2.1'/><circle cx='3.4' cy='2.6' r='1.5'/><circle cx='1.6' cy='-4.6' r='1.1' opacity='.65'/>`,
  `<path d='M-14 5l6.5-7.5 6.8 3.2 6.7-7.2 7.5 4.8' stroke-dasharray='2.5 2.5' opacity='.65'/><circle cx='-14' cy='5' r='1.9'/><circle cx='-7.5' cy='-2.5' r='1.6'/><circle cx='-0.7' cy='0.7' r='2.2'/><circle cx='6' cy='-6.5' r='1.5'/><circle cx='13.5' cy='-1.7' r='1.9'/>`,
  `<ellipse cx='0' cy='1' rx='13' ry='4.6'/><path d='M-5.5 0a5.5 5.5 0 0 1 11 0'/><path d='M-7 5.2l-2.8 4.8M7 5.2l2.8 4.8M0 5.6v4.6' opacity='.55'/>`,
  `<circle cx='0' cy='0' r='10.8'/><path d='M-8.8-3.4c5.5 3.4 11.5-2.8 17.6 1M-9.2 3.2c5.4-2.4 11.6 3.2 18.2 0' opacity='.7'/><circle cx='4.2' cy='-1.2' r='1.7' opacity='.5'/>`,
  `<circle cx='0' cy='0' r='4.2'/><circle cx='0' cy='0' r='9.5' stroke-dasharray='2.5 3.8' opacity='.7'/><circle cx='0' cy='0' r='14.5' stroke-dasharray='1.5 5' opacity='.45'/><circle cx='9.5' cy='0' r='1.5'/><circle cx='-10.2' cy='10.2' r='1.2'/>`,
  `<path d='M-12 6.5l10-6.5-3.8 7.5 10.2 2.2'/><path d='M-12 6.5l-4 3.5M-12 6.5l-3.2.4' opacity='.45'/><circle cx='4.4' cy='9.7' r='1.6'/>`,
];

const MOTIFS_NATURE: string[] = [
  `<path d='M-12 10c0-11.5 10.8-19 24-19 0 11.5-8.8 21-24 19z'/><path d='M-12 10L5.5-5.2'/><path d='M-4.5 3.5l-1.2-6M-4.5 3.5l5.8 1M1-1.2l-1-4.8M1-1.2l5 .6' opacity='.55'/>`,
  `<path d='M-15 9l8.2-14.5 6.4 9.5 5.4-7.2L15 9z'/><path d='M-9.8-0.2l3 1.4 3-2' opacity='.55'/><path d='M-16 9h32' opacity='.4'/>`,
  `<circle cx='0' cy='0' r='6.2'/><circle cx='0' cy='0' r='3.5' opacity='.4'/><path d='M0-13.5v3.5M0 10v3.5M-13.5 0h3.5M10 0h3.5M-9.6-9.6l2.5 2.5M7.1 7.1l2.5 2.5M-9.6 9.6l2.5-2.5M7.1-7.1l2.5-2.5'/>`,
  `<path d='M-10.5 4.8a7.4 7.4 0 0 1 12.6-2.4A5.4 5.4 0 0 1 1 12h-11.5a4.6 4.6 0 0 1 0-7.2z'/><path d='M-6.5-5.2c1.2-3 4.8-3.8 7.5-2' opacity='.45'/>`,
  `<path d='M0-13.5l-8.5 11.2h17zM0-5.8l-11.2 13.5h22.4zM0 7.7v6.2'/><path d='M-3.5 13.9h7' opacity='.5'/>`,
  `<path d='M-15-2c5.5-5.5 9.5 5.5 15 0s9.5 5.5 15 0M-15 4.5c5.5-5.5 9.5 5.5 15 0s9.5 5.5 15 0'/><path d='M-11 10.2c4-3.6 7.5 3.6 11.5 0s7.5 3.6 11.5 0' opacity='.5'/>`,
  `<circle cx='0' cy='0' r='2.8'/><path d='M0-11c4.5 3.2 4.5 7.8 0 7.8S-4.5-7.8 0-11zM0 11c4.5-3.2 4.5-7.8 0-7.8s-4.5 4.6 0 7.8zM-11 0c3.2-4.5 7.8-4.5 7.8 0s-4.6 4.5-7.8 0zM11 0c-3.2-4.5-7.8-4.5-7.8 0s4.6 4.5 7.8 0z'/><circle cx='0' cy='0' r='13' stroke-dasharray='1 4.5' opacity='.35'/>`,
  `<path d='M0 12.5V-10M0 1.5c-5.8-3.4-7.8-7.6-7.8-7.6s5.6 0 7.8 6.4M0-2c5.8-3.4 7.8-7.6 7.8-7.6s-5.6 0-7.8 6.4M-4.5 12.5h9'/>`,
  `<path d='M0-12.5c4.5 6.8 8.8 11.8 8.8 17.2a8.8 8.8 0 0 1-17.6 0c0-5.4 4.3-10.4 8.8-17.2z'/><path d='M-4.2 5.2a4.8 4.8 0 0 0 4.5 4.4' opacity='.55'/>`,
  `<path d='M-12.5-3c5.8-5.8 12.5-2.2 12.5 4.4 0-6.6 6.7-10.2 12.5-4.4-4.5 5.4-8.8 4.2-12.5 8.8-3.7-4.6-8-3.4-12.5-8.8z'/><path d='M-8.5 7.5c2.2 2.8 5.2 2.5 8.5-.8 3.3 3.3 6.3 3.6 8.5.8' opacity='.6'/>`,
  `<path d='M0-11.5l8 11.5-8 11.5-8-11.5z'/><path d='M0-11.5v23M-8 0h16' opacity='.5'/><circle cx='0' cy='0' r='2.2'/>`,
];

const MOTIFS_DEV: string[] = [
  `<rect x='-13' y='-9.5' width='26' height='19' rx='3'/><path d='M-13-4.5h26' opacity='.45'/><path d='M-8 0.5l4 3-4 3M-1.5 6.5h7.5'/><circle cx='-9.5' cy='-7' r='.8'/>`,
  `<path d='M-8-7.5l-5.5 7.5 5.5 7.5M8-7.5L13.5 0 8 7.5M2.4-10.5l-4.8 21'/>`,
  `<circle cx='-6.5' cy='-8.5' r='3.2'/><circle cx='-6.5' cy='8.5' r='3.2'/><circle cx='8.5' cy='0' r='3.2'/><path d='M-6.5-5.3V5.3M-3.3-8.5c6.5 0 9.5 3.2 11.8 5.3'/><circle cx='-6.5' cy='-8.5' r='1'/>`,
  `<rect x='-7.5' y='-7.5' width='15' height='15' rx='2.2'/><rect x='-3.2' y='-3.2' width='6.4' height='6.4' rx='1' opacity='.55'/><path d='M-3.5-12v4.5M3.5-12v4.5M-3.5 7.5V12M3.5 7.5V12M-12-3.5h4.5M-12 3.5h4.5M7.5-3.5H12M7.5 3.5H12'/>`,
  `<path d='M-6.5-12c-3.2 0-4.2 2.2-4.2 5.4v2.2c0 2.2-3.2 4.4-3.2 4.4s3.2 2.2 3.2 4.4v2.2c0 3.2 1 5.4 4.2 5.4M6.5-12c3.2 0 4.2 2.2 4.2 5.4v2.2c0 2.2 3.2 4.4 3.2 4.4s-3.2 2.2-3.2 4.4v2.2c0 3.2-1 5.4-4.2 5.4'/><circle cx='-2' cy='0' r='.9' opacity='.6'/><circle cx='2' cy='0' r='.9' opacity='.6'/>`,
  `<circle cx='0' cy='0' r='7.8'/><circle cx='0' cy='0' r='3.1'/><path d='M0-12v4.2M0 7.8V12M-12 0h4.2M7.8 0H12M-8.5-8.5l3 3M5.5 5.5l3 3M-8.5 8.5l3-3M5.5-5.5l3-3'/>`,
  `<path d='M0-11.5l10 5.8v11.4l-10 5.8-10-5.8V-5.7z'/><path d='M0-11.5L10-5.7 0 0-10-5.7zM0 0v11.5' opacity='.55'/>`,
  `<path d='M-13 6.5l5.5-11 5.5 6.8 5.5-9.2L13 10'/><path d='M-14 10h28' opacity='.4'/>`,
  `<path d='M-10.5-6l10.5-5.6L10.5-6 0-.4zM-10.5 0.5L0 6.1l10.5-5.6M-10.5 6.8L0 12.4l10.5-5.6'/>`,
  `<circle cx='-8' cy='0' r='3.2'/><circle cx='8' cy='-6.5' r='3.2'/><circle cx='8' cy='6.5' r='3.2'/><path d='M-4.9-1.2L5.1-5.2M-4.9 1.2L5.1 5.2'/><path d='M8-3.3v6.6' stroke-dasharray='2 2' opacity='.5'/>`,
];

const MOTIFS_COZY: string[] = [
  `<path d='M-9.5-4.5h15.5v10.5a6.2 6.2 0 0 1-6.2 6.2h-3.1a6.2 6.2 0 0 1-6.2-6.2V-4.5zM6-1.2h3.4a2.8 2.8 0 0 1 0 5.6H6'/><path d='M-4.5-9.5c-.6-2 1.6-2.4 1-4.5M1.5-9.5c-.6-2 1.6-2.4 1-4.5' opacity='.65'/><path d='M-12 14.2h21' opacity='.4'/>`,
  `<path d='M-13.5-7.5h10.8A3.2 3.2 0 0 1 .5-4.3V9a3.2 3.2 0 0 0-3.2-3.2h-10.8zM13.5-7.5H2.7A3.2 3.2 0 0 0-.5-4.3V9A3.2 3.2 0 0 1 2.7 5.8h10.8z'/><path d='M-10-3h6M-10 0.5h6M4-3h6M4 0.5h6' opacity='.45'/>`,
  `<path d='M-9.8 5.2v-6.5a9.8 9.8 0 0 1 19.6 0v6.5'/><rect x='-12' y='2' width='4.4' height='8.6' rx='1.8'/><rect x='7.6' y='2' width='4.4' height='8.6' rx='1.8'/><path d='M-5 5.2c1.4 3 8.6 3 10 0' opacity='.4'/>`,
  `<path d='M0 9.5S-9.5 3.6-9.5-2.4a5 5 0 0 1 9.5-2.3A5 5 0 0 1 9.5-2.4C9.5 3.6 0 9.5 0 9.5z'/><path d='M-4.8-3.8a2.6 2.6 0 0 1 2.6-1.4' opacity='.55'/>`,
  `<circle cx='-6.8' cy='-4.6' r='2.5'/><circle cx='0' cy='-7.8' r='2.5'/><circle cx='6.8' cy='-4.6' r='2.5'/><path d='M-6.6 4.4c0-5 13.2-5 13.2 0s-3.3 6.6-6.6 6.6-6.6-1.6-6.6-6.6z'/>`,
  `<path d='M-6.5-10h13l4.6 13H-11.1zM0 3v9.8M-5.5 12.8H5.5'/><path d='M-3 6.5l.8 2.2' opacity='.5'/>`,
  `<path d='M-7.5 1h15v10.5h-15z'/><path d='M0 1v-9.5M0-4.2c-4.5-1.6-6.5-5.5-6.5-5.5s5.4-1 6.5 4.2M0-6.2c4.5-1.6 6.5-5.5 6.5-5.5s-5.4-1-6.5 4.2'/><path d='M-9.5 1h19' opacity='.6'/>`,
  `<path d='M-9.8 2.2a9.8 9.8 0 1 0 9.8-9.8'/><circle cx='0' cy='2.2' r='3.8'/><path d='M0-4.2l5.8-5.8' opacity='.6'/>`,
  `<circle cx='0' cy='0' r='10.2'/><circle cx='0' cy='0' r='7.4' stroke-dasharray='1 3.6' opacity='.45'/><path d='M0-5.4V0l4 2.8'/>`,
  `<path d='M-10.2 4.2c3.4-7.6 17-7.6 20.4 0L6.8 9.6h-13.6z'/><circle cx='-4.4' cy='4.2' r='1.1'/><circle cx='0' cy='2.8' r='1.1'/><circle cx='4.4' cy='4.2' r='1.1'/>`,
];

const MOTIFS_GEOMETRY: string[] = [
  `<polygon points='0,-13 11.2,-6.5 11.2,6.5 0,13 -11.2,6.5 -11.2,-6.5'/><polygon points='0,-7.5 6.5,-3.7 6.5,3.7 0,7.5 -6.5,3.7 -6.5,-3.7' opacity='.5'/>`,
  `<polygon points='0,-12 12,9.8 -12,9.8'/><circle cx='0' cy='2.6' r='3.8'/><path d='M0-12v10.8' opacity='.45'/>`,
  `<rect x='-9.5' y='-9.5' width='19' height='19' rx='1.5' transform='rotate(45)'/><rect x='-5' y='-5' width='10' height='10' opacity='.55'/>`,
  `<circle cx='0' cy='0' r='12'/><circle cx='0' cy='0' r='7.2' stroke-dasharray='2.5 2.5' opacity='.65'/><circle cx='0' cy='0' r='2.8'/>`,
  `<polygon points='0,-13 9.8,0 0,13 -9.8,0'/><path d='M0-13v26M-9.8 0h19.6' opacity='.55'/>`,
  `<path d='M-14-3c4.6-7.5 9.2 7.5 14 0s9.4 7.5 14 0M-14 3.5c4.6-7.5 9.2 7.5 14 0s9.4 7.5 14 0' opacity='.8'/>`,
  `<rect x='-9' y='-9' width='18' height='18' rx='2.2'/><line x1='-9' y1='-9' x2='9' y2='9' opacity='.55'/><line x1='9' y1='-9' x2='-9' y2='9' opacity='.55'/>`,
  `<circle cx='0' cy='0' r='2.8'/><circle cx='0' cy='0' r='9.8' stroke-dasharray='3.5 3.5'/><circle cx='0' cy='0' r='14' opacity='.3'/>`,
  `<polygon points='0,-12.5 12,-3.6 7.4,10.5 -7.4,10.5 -12,-3.6'/><polygon points='0,-6 5.8,-1.8 3.6,5 -3.6,5 -5.8,-1.8' opacity='.45'/>`,
  `<circle cx='-4' cy='-3.2' r='7.8'/><circle cx='4' cy='3.2' r='7.8' opacity='.7'/><line x1='-4' y1='-3.2' x2='4' y2='3.2' opacity='.4'/>`,
];

const MOTIFS_MAP: Partial<Record<WallpaperStyle, string[]>> = {
  doodles: MOTIFS_CLASSIC,
  space: MOTIFS_SPACE,
  nature: MOTIFS_NATURE,
  dev: MOTIFS_DEV,
  cozy: MOTIFS_COZY,
  geometry: MOTIFS_GEOMETRY,
};

export function isDoodleWallpaper(style: WallpaperStyle): boolean {
  return Boolean(MOTIFS_MAP[style]);
}

export function isRandomizedWallpaper(style: WallpaperStyle): boolean {
  return Boolean(MOTIFS_MAP[style]) || style === 'circuit' || style === 'topo';
}

function buildRandomizedDoodleSvg(
  motifs: string[],
  seed: number,
  strokeColor: string,
  accentHex: string,
  strokeWidth: string,
  strokeOpacity: string,
): string {
  const rand = mulberry32(seed);
  // Large viewport-scale non-repeating canvas so there is ZERO grid tiling even on ultrawide displays
  const width = 1920;
  const height = 1080;
  const parts: string[] = [];

  // Organic collision-avoided placement (hero layer + medium layer)
  const placed: Array<{ x: number; y: number; r: number }> = [];
  const tryPlace = (targetCount: number, minScale: number, maxScale: number, minDist: number, opBase: number, opRange: number) => {
    let attempts = 0;
    let added = 0;
    const maxAttempts = targetCount * 14;
    while (added < targetCount && attempts < maxAttempts) {
      attempts += 1;
      const cx = 36 + rand() * (width - 72);
      const cy = 36 + rand() * (height - 72);
      const scale = minScale + rand() * (maxScale - minScale);
      const radius = minDist * scale;
      let overlaps = false;
      for (let j = 0; j < placed.length; j += 1) {
        const dx = placed[j].x - cx;
        const dy = placed[j].y - cy;
        const minSep = (placed[j].r + radius) * 0.72;
        if (dx * dx + dy * dy < minSep * minSep) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      placed.push({ x: cx, y: cy, r: radius });
      added += 1;

      const motif = motifs[Math.floor(rand() * motifs.length)];
      const rotate = Math.floor((rand() - 0.5) * 320);
      const flip = rand() > 0.72 ? -1 : 1;
      const op = (opBase + rand() * opRange).toFixed(2);
      const useAccent = rand() < 0.24;
      const strokeAttr = useAccent ? ` stroke='${accentHex}'` : '';
      const tx = cx.toFixed(1);
      const ty = cy.toFixed(1);
      const sx = (scale * flip).toFixed(2);
      const sy = scale.toFixed(2);

      // Subtle halo dot behind selected hero doodles for layered depth
      if (maxScale >= 1.25 && rand() < 0.32) {
        const haloR = (14 + rand() * 14).toFixed(1);
        parts.push(`<circle cx='${tx}' cy='${ty}' r='${haloR}' fill='${accentHex}' fill-opacity='0.06' stroke='none'/>`);
      }

      parts.push(`<g transform='translate(${tx} ${ty}) rotate(${rotate}) scale(${sx} ${sy})' opacity='${op}'${strokeAttr}>${motif}</g>`);
    }
  };

  // Layer 1: Larger hero doodles organically spread across the full 1920x1080 canvas
  tryPlace(58, 0.92, 1.56, 86, 0.56, 0.42);
  // Layer 2: Smaller supporting doodles tucked neatly into open negative space
  tryPlace(52, 0.48, 0.86, 56, 0.34, 0.36);

  // Layer 3: Subtle floating dust, diamond sparkles, pluses, and tiny rings across the whole viewport
  for (let i = 0; i < 120; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const op = (0.26 + rand() * 0.5).toFixed(2);
    const kind = rand();
    const useAccent = rand() < 0.32;
    const strokeAttr = useAccent ? ` stroke='${accentHex}'` : '';
    const fillAttr = useAccent ? accentHex : strokeColor;
    if (kind < 0.42) {
      const r = (1.1 + rand() * 2.2).toFixed(1);
      parts.push(`<circle cx='${x.toFixed(1)}' cy='${y.toFixed(1)}' r='${r}' fill='${fillAttr}' fill-opacity='${(Number(op) * 0.65).toFixed(2)}' stroke='none'/>`);
    } else if (kind < 0.72) {
      const arm = 2.4 + rand() * 3.8;
      parts.push(`<path d='M${(x - arm).toFixed(1)} ${y.toFixed(1)}h${(arm * 2).toFixed(1)}M${x.toFixed(1)} ${(y - arm).toFixed(1)}v${(arm * 2).toFixed(1)}' opacity='${op}'${strokeAttr}/>`);
    } else if (kind < 0.9) {
      const r = (2.6 + rand() * 4.2).toFixed(1);
      parts.push(`<circle cx='${x.toFixed(1)}' cy='${y.toFixed(1)}' r='${r}' opacity='${(Number(op) * 0.75).toFixed(2)}'${strokeAttr}/>`);
    } else {
      const s = 3.2 + rand() * 3.2;
      parts.push(`<path d='M${x.toFixed(1)} ${(y - s).toFixed(1)}l${(s * 0.42).toFixed(1)} ${(s * 0.58).toFixed(1)} ${(s * 0.58).toFixed(1)} ${(s * 0.42).toFixed(1)}-${(s * 0.58).toFixed(1)} ${(s * 0.42).toFixed(1)}L${x.toFixed(1)} ${(y + s).toFixed(1)}l-${(s * 0.42).toFixed(1)}-${(s * 0.58).toFixed(1)}L${(x - s).toFixed(1)} ${y.toFixed(1)}l${(s * 0.58).toFixed(1)}-${(s * 0.42).toFixed(1)}z' opacity='${op}'${strokeAttr}/>`);
    }
  }

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' viewBox='0 0 ${width} ${height}' preserveAspectRatio='xMidYMid slice' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${parts.join('')}</svg>`;
}

function buildRandomizedCircuitSvg(
  seed: number,
  strokeColor: string,
  accentHex: string,
  strokeWidth: string,
  strokeOpacity: string,
): string {
  const rand = mulberry32(seed);
  const width = 1920;
  const height = 1080;
  const step = 24;
  const cols = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const parts: string[] = [];

  for (let i = 0; i < 86; i += 1) {
    let x = Math.floor(rand() * cols) * step;
    let y = Math.floor(rand() * rows) * step;
    const op = (0.28 + rand() * 0.58).toFixed(2);
    const useAccent = rand() < 0.25;
    const strokeAttr = useAccent ? ` stroke='${accentHex}'` : '';
    const segments = 2 + Math.floor(rand() * 3);
    let d = `M${x} ${y}`;
    const startX = x;
    const startY = y;

    for (let s = 0; s < segments; s += 1) {
      const len = (2 + Math.floor(rand() * 6)) * step;
      const mode = rand();
      if (mode < 0.42) {
        const nx = Math.max(24, Math.min(width - 24, x + len * (rand() > 0.5 ? 1 : -1)));
        d += `H${nx}`;
        x = nx;
      } else if (mode < 0.84) {
        const ny = Math.max(24, Math.min(height - 24, y + len * (rand() > 0.5 ? 1 : -1)));
        d += `V${ny}`;
        y = ny;
      } else {
        const diag = (1 + Math.floor(rand() * 3)) * step;
        const nx = Math.max(24, Math.min(width - 24, x + diag * (rand() > 0.5 ? 1 : -1)));
        const ny = Math.max(24, Math.min(height - 24, y + diag * (rand() > 0.5 ? 1 : -1)));
        d += `L${nx} ${ny}`;
        x = nx;
        y = ny;
      }
    }

    const r = (2.8 + rand() * 2.4).toFixed(1);
    parts.push(`<g opacity='${op}'${strokeAttr}><path d='${d}'/><circle cx='${x}' cy='${y}' r='${r}'/><circle cx='${startX}' cy='${startY}' r='2' fill='${useAccent ? accentHex : strokeColor}' stroke='none' opacity='0.7'/></g>`);

    if (rand() > 0.7) {
      const cw = 20 + Math.floor(rand() * 24);
      const ch = 14 + Math.floor(rand() * 14);
      parts.push(`<rect x='${startX - Math.round(cw / 2)}' y='${startY - Math.round(ch / 2)}' width='${cw}' height='${ch}' rx='3' opacity='${op}'${strokeAttr}/>`);
    }
  }

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' viewBox='0 0 ${width} ${height}' preserveAspectRatio='xMidYMid slice' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${parts.join('')}</svg>`;
}

function buildOrganicTopoSvg(
  seed: number,
  strokeColor: string,
  accentHex: string,
  strokeWidth: string,
  strokeOpacity: string,
): string {
  const rand = mulberry32(seed);
  const width = 1920;
  const height = 1080;
  const parts: string[] = [];

  const peakCount = 5 + Math.floor(rand() * 3);
  for (let p = 0; p < peakCount; p += 1) {
    const cx = width * (0.1 + rand() * 0.8);
    const cy = height * (0.12 + rand() * 0.76);
    const rings = 6 + Math.floor(rand() * 4);
    const baseRx = 48 + rand() * 56;
    const baseRy = baseRx * (0.55 + rand() * 0.45);
    const phaseA = rand() * Math.PI * 2;
    const phaseB = rand() * Math.PI * 2;
    const rot = rand() * Math.PI;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const useAccent = p % 2 === 0;

    for (let rIdx = 0; rIdx < rings; rIdx += 1) {
      const k = 1 + rIdx * 0.62;
      const pts: Array<[number, number]> = [];
      const steps = 20;
      for (let i = 0; i < steps; i += 1) {
        const theta = (i / steps) * Math.PI * 2;
        const wobble =
          1 +
          0.16 * Math.sin(theta * 2 + phaseA + rIdx * 0.24) +
          0.1 * Math.cos(theta * 3 + phaseB - rIdx * 0.18);
        const lx = Math.cos(theta) * baseRx * k * wobble;
        const ly = Math.sin(theta) * baseRy * k * wobble;
        const gx = cx + lx * cosR - ly * sinR;
        const gy = cy + lx * sinR + ly * cosR;
        pts.push([gx, gy]);
      }
      let d = '';
      for (let i = 0; i < pts.length; i += 1) {
        const curr = pts[i];
        const next = pts[(i + 1) % pts.length];
        const midX = ((curr[0] + next[0]) / 2).toFixed(1);
        const midY = ((curr[1] + next[1]) / 2).toFixed(1);
        if (i === 0) {
          const prev = pts[pts.length - 1];
          d += `M${((prev[0] + curr[0]) / 2).toFixed(1)} ${((prev[1] + curr[1]) / 2).toFixed(1)}`;
        }
        d += `Q${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${midX} ${midY}`;
      }
      d += 'Z';
      const op = (0.28 + (1 - rIdx / rings) * 0.52).toFixed(2);
      const strokeAttr = useAccent && rIdx === 1 ? ` stroke='${accentHex}'` : '';
      parts.push(`<path d='${d}' opacity='${op}'${strokeAttr}/>`);
    }
  }

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' viewBox='0 0 ${width} ${height}' preserveAspectRatio='xMidYMid slice' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${parts.join('')}</svg>`;
}

export interface WallpaperStyleTokens {
  backgroundImage: string;
  backgroundSize: string;
  backgroundRepeat: string;
  opacity: string;
}

/**
 * Dynamically generates crisp, non-repeating viewport-scale SVG wallpaper layers
 * whose stroke thickness, stroke opacity, and subtle accent tint scale with
 * wallpaperIntensity (0..100). Illustrated, circuit, and topo wallpapers use a
 * seeded PRNG across a 1920x1080 canvas with no-repeat/cover so there is never
 * a visible repeating tile grid on any screen size.
 */
export function buildWallpaperCss(
  style: WallpaperStyle,
  intensityPercent: number,
  accentHex: string,
  gradientEndHex: string,
  isDark: boolean,
  seed = 133742,
): WallpaperStyleTokens {
  const wpFactor = Math.max(0, Math.min(100, intensityPercent)) / 100;
  if (style === 'none' || wpFactor <= 0.001) {
    return {
      backgroundImage: 'none',
      backgroundSize: 'auto',
      backgroundRepeat: 'no-repeat',
      opacity: '0',
    };
  }

  const accent = normalizeHexColor(accentHex);
  const gradEnd = normalizeHexColor(gradientEndHex);
  const aura1 = hexToRgba(accent, (isDark ? 0.26 : 0.24) * Math.max(0.3, wpFactor));
  const aura2 = hexToRgba(gradEnd, (isDark ? 0.22 : 0.2) * Math.max(0.3, wpFactor));

  const strokeWidth = (0.95 + wpFactor * 1.15).toFixed(2);
  const strokeOpacity = (isDark ? 0.16 + wpFactor * 0.44 : 0.14 + wpFactor * 0.42).toFixed(2);
  const baseStrokeColor = isDark ? '#cbd5e1' : '#1e293b';
  const strokeColor = mixHex(baseStrokeColor, accent, wpFactor * 0.36);

  const motifs = MOTIFS_MAP[style];
  if (motifs) {
    const svg = buildRandomizedDoodleSvg(motifs, seed, strokeColor, accent, strokeWidth, strokeOpacity);
    return {
      backgroundImage: `radial-gradient(circle at 16% 18%, ${aura1} 0, transparent 52%), radial-gradient(circle at 84% 80%, ${aura2} 0, transparent 52%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, cover',
      backgroundRepeat: 'no-repeat, no-repeat, no-repeat',
      opacity: Math.max(0.18, Math.min(1, 0.22 + wpFactor * 0.78)).toFixed(2),
    };
  }

  if (style === 'circuit') {
    const svg = buildRandomizedCircuitSvg(seed, strokeColor, accent, strokeWidth, strokeOpacity);
    return {
      backgroundImage: `radial-gradient(circle at 18% 20%, ${aura1} 0, transparent 52%), radial-gradient(circle at 82% 80%, ${aura2} 0, transparent 52%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, cover',
      backgroundRepeat: 'no-repeat, no-repeat, no-repeat',
      opacity: Math.max(0.2, Math.min(1, 0.24 + wpFactor * 0.76)).toFixed(2),
    };
  }

  if (style === 'grid') {
    const lineColor = hexToRgba(strokeColor, isDark ? 0.14 + wpFactor * 0.28 : 0.12 + wpFactor * 0.26);
    const thickness = wpFactor > 0.65 ? '1.5px' : '1px';
    return {
      backgroundImage: `linear-gradient(to right, ${lineColor} ${thickness}, transparent ${thickness}), linear-gradient(to bottom, ${lineColor} ${thickness}, transparent ${thickness})`,
      backgroundSize: '28px 28px',
      backgroundRepeat: 'repeat',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  if (style === 'dots') {
    const dotColor = hexToRgba(strokeColor, isDark ? 0.2 + wpFactor * 0.42 : 0.18 + wpFactor * 0.4);
    const dotRadius = (1 + wpFactor * 1.1).toFixed(2);
    return {
      backgroundImage: `radial-gradient(${dotColor} ${dotRadius}px, transparent ${dotRadius}px)`,
      backgroundSize: '20px 20px',
      backgroundRepeat: 'repeat',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  if (style === 'topo') {
    const svg = buildOrganicTopoSvg(seed, strokeColor, accent, strokeWidth, strokeOpacity);
    return {
      backgroundImage: `radial-gradient(circle at 20% 20%, ${aura1} 0, transparent 50%), radial-gradient(circle at 80% 76%, ${aura2} 0, transparent 52%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, cover',
      backgroundRepeat: 'no-repeat, no-repeat, no-repeat',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  // aurora
  return {
    backgroundImage: `radial-gradient(ellipse 68% 58% at 14% 12%, ${aura1}, transparent 70%), radial-gradient(ellipse 60% 54% at 88% 82%, ${aura2}, transparent 68%), radial-gradient(ellipse 46% 42% at 62% 28%, ${aura1}, transparent 72%)`,
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    opacity: Math.max(0.3, Math.min(1, 0.35 + wpFactor * 0.65)).toFixed(2),
  };
}

export interface ThemeEngineInput {
  accentColor: string;
  accentIntensity: number; // 0..100
  wallpaperIntensity: number; // 0..100
  wallpaper?: WallpaperStyle;
  wallpaperSeed?: number;
  bubbleSurfaceMode?: 'translucent' | 'blur';
  bubbleOpacity?: number; // 0..100
  gradientEnabled: boolean;
  isDark: boolean;
}

export function buildThemeCssVars(input: ThemeEngineInput): Record<string, string> {
  const accent = normalizeHexColor(input.accentColor);
  const gradientEnd = computeGradientColor(accent);
  const aiFactor = Math.max(0, Math.min(100, input.accentIntensity)) / 100;
  const wpFactor = Math.max(0, Math.min(100, input.wallpaperIntensity)) / 100;
  const bubbleMode = input.bubbleSurfaceMode === 'translucent' ? 'translucent' : 'blur';
  const bubblePct = Math.max(
    0,
    Math.min(100, Number.isFinite(input.bubbleOpacity) ? (input.bubbleOpacity as number) : 72),
  );
  const bubbleFactor = bubblePct / 100;
  const isDark = input.isDark;

  const buttonBg = input.gradientEnabled
    ? `linear-gradient(135deg, ${accent} 0%, ${gradientEnd} 100%)`
    : accent;

  const userBgMix = isDark ? 0.18 + aiFactor * 0.28 : 0.14 + aiFactor * 0.26;
  const aiBgMix = isDark ? 0.05 + aiFactor * 0.08 : 0.04 + aiFactor * 0.07;
  const userBorderAlpha = isDark ? 0.3 + aiFactor * 0.42 : 0.28 + aiFactor * 0.38;
  const surfaceTintAlpha = isDark ? aiFactor * 0.1 : aiFactor * 0.09;
  const chromeBorderAlpha = isDark ? 0.16 + aiFactor * 0.24 : 0.22 + aiFactor * 0.22;
  const activeBgAlpha = isDark ? 0.16 + aiFactor * 0.2 : 0.11 + aiFactor * 0.11;

  const baseBg = isDark ? '#070b14' : '#d6e0ec';
  const chromeSolid = mixHex(isDark ? '#0b1120' : '#e8eff7', accent, surfaceTintAlpha);
  const sidebarSolid = mixHex(isDark ? '#0d1424' : '#e4ecf5', accent, surfaceTintAlpha);
  const aiBase = isDark ? '#11192a' : '#eef3f9';
  const aiSolid = mixHex(aiBase, accent, aiBgMix);

  // Terminal surface harmonizes with the app theme while keeping a subtle recessed console tone
  // and high contrast with --mwai-accent-text in both Light and Dark themes.
  const terminalBg = mixHex(
    isDark ? '#0a101d' : '#e4ebf4',
    accent,
    surfaceTintAlpha * (isDark ? 0.55 : 0.6),
  );
  const terminalBarBg = mixHex(
    isDark ? '#10182b' : '#d9e3f0',
    accent,
    surfaceTintAlpha * (isDark ? 0.72 : 0.78),
  );
  const terminalBorder = hexToRgba(
    mixHex(isDark ? '#475569' : '#64748b', accent, 0.24 + aiFactor * 0.2),
    isDark ? 0.42 : 0.34,
  );

  const chromeBg = hexToRgba(chromeSolid, isDark ? 0.82 : 0.88);
  const sidebarBg = hexToRgba(sidebarSolid, isDark ? 0.84 : 0.9);
  const sidebarDrawerBg = hexToRgba(sidebarSolid, isDark ? 0.95 : 0.96);

  const userStart = mixHex(aiBase, accent, userBgMix);
  const userEnd = mixHex(
    aiBase,
    input.gradientEnabled ? gradientEnd : accent,
    userBgMix * (isDark ? 0.8 : 0.76),
  );

  // Smooth continuous bubble surface curve (zero cliff between 99% and 100%):
  // - 0%: completely transparent, no fill, no blur
  // - 1..99% blur: perceptual ease-out blur up to 34px + continuous alpha reaching ~0.988 at 99%
  // - 1..99% translucent: smooth linear alpha from 0.01 to 0.99
  // - 100%: solid 1.000 opaque fill, no backdrop-filter needed
  let aiMsgBg: string;
  let userMsgBg: string;
  let msgBackdrop = 'none';

  if (bubblePct <= 0) {
    aiMsgBg = 'rgba(0, 0, 0, 0.000)';
    userMsgBg = 'rgba(0, 0, 0, 0.000)';
    msgBackdrop = 'none';
  } else if (bubblePct >= 100) {
    aiMsgBg = hexToRgba(aiSolid, 1);
    userMsgBg = `linear-gradient(135deg, ${hexToRgba(userStart, 1)}, ${hexToRgba(userEnd, 1)})`;
    msgBackdrop = 'none';
  } else if (bubbleMode === 'blur') {
    const smoothT = bubbleFactor;
    // Perceptual ramp: vivid frosted glass already at 35-60%, smooth glide to solid at 100%
    const aiAlpha = Math.min(0.995, Number(Math.pow(smoothT, 1.08).toFixed(3)));
    const userAlphaStart = Math.min(0.998, Number(Math.pow(smoothT, 0.98).toFixed(3)));
    const userAlphaEnd = Math.min(0.995, Number(Math.pow(smoothT, 1.04).toFixed(3)));
    const blurPx = Math.max(4, Math.round(4 + Math.pow(smoothT, 0.62) * 30)); // 4px..34px
    const saturate = (1.08 + smoothT * 0.32).toFixed(2);
    aiMsgBg = hexToRgba(aiSolid, aiAlpha);
    userMsgBg = `linear-gradient(135deg, ${hexToRgba(userStart, userAlphaStart)}, ${hexToRgba(userEnd, userAlphaEnd)})`;
    msgBackdrop = `blur(${blurPx}px) saturate(${saturate})`;
  } else {
    const aiAlpha = Number(bubbleFactor.toFixed(3));
    const userAlphaStart = Number(Math.min(1, bubbleFactor).toFixed(3));
    const userAlphaEnd = Number(Math.max(0.01, bubbleFactor * 0.96).toFixed(3));
    aiMsgBg = hexToRgba(aiSolid, aiAlpha);
    userMsgBg = `linear-gradient(135deg, ${hexToRgba(userStart, userAlphaStart)}, ${hexToRgba(userEnd, userAlphaEnd)})`;
    msgBackdrop = 'none';
  }

  const aiBorderBase = mixHex(isDark ? '#64748b' : '#334155', accent, 0.22 + aiFactor * 0.25);
  const aiMsgBorder = hexToRgba(aiBorderBase, bubblePct <= 0 ? 0.26 : isDark ? 0.28 : 0.22);
  const userMsgBorder = hexToRgba(accent, bubblePct <= 0 ? Math.max(0.32, userBorderAlpha * 0.75) : userBorderAlpha);

  const wp = buildWallpaperCss(
    input.wallpaper ?? 'doodles',
    input.wallpaperIntensity,
    accent,
    gradientEnd,
    isDark,
    input.wallpaperSeed ?? 133742,
  );

  const accentHsl = rgbToHsl(hexToRgb(accent));
  const initialAccentLightness = isDark
    ? Math.max(70, Math.min(82, accentHsl.l + 18))
    : Math.max(24, Math.min(36, accentHsl.l - 18));

  const accentTextHex = ensureAccentContrast(
    accentHsl,
    initialAccentLightness,
    terminalBg,
    isDark,
    4.6,
  );

  const splitAddHighlight = computeDistinctSplitHighlightColor(
    accent,
    gradientEnd,
    terminalBarBg,
    isDark,
  );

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
    '--mwai-pattern-opacity': wpFactor.toFixed(2),
    '--mwai-wp-image': wp.backgroundImage,
    '--mwai-wp-size': wp.backgroundSize,
    '--mwai-wp-repeat': wp.backgroundRepeat,
    '--mwai-wp-layer-opacity': wp.opacity,
    '--mwai-accent-btn': buttonBg,
    '--mwai-accent-soft': hexToRgba(accent, activeBgAlpha),
    '--mwai-accent-border': hexToRgba(accent, chromeBorderAlpha),
    '--mwai-canvas-bg': baseBg,
    '--mwai-chrome-bg': chromeBg,
    '--mwai-sidebar-bg': sidebarBg,
    '--mwai-sidebar-drawer-bg': sidebarDrawerBg,
    '--mwai-terminal-bg': terminalBg,
    '--mwai-terminal-bar-bg': terminalBarBg,
    '--mwai-terminal-border': terminalBorder,
    '--mwai-ai-msg-bg': aiMsgBg,
    '--mwai-ai-msg-border': aiMsgBorder,
    '--mwai-user-msg-bg': userMsgBg,
    '--mwai-user-msg-border': userMsgBorder,
    '--mwai-msg-backdrop': msgBackdrop,
    '--mwai-accent-text': accentTextHex,
    '--mwai-split-add': splitAddHighlight.color,
    '--mwai-split-add-bg': splitAddHighlight.bg,
    '--mwai-aura-1': hexToRgba(accent, (isDark ? 0.24 : 0.26) * Math.max(0.25, wpFactor)),
    '--mwai-aura-2': hexToRgba(gradientEnd, (isDark ? 0.2 : 0.22) * Math.max(0.25, wpFactor)),
  };
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((v) => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function ensureAccentContrast(
  accentHsl: HslColor,
  startLightness: number,
  surfaceHex: string,
  isDark: boolean,
  minRatio: number,
): string {
  let l = startLightness;
  let candidate = rgbToHex(hslToRgb({ ...accentHsl, l }));
  let step = 0;
  while (contrastRatio(candidate, surfaceHex) < minRatio && step < 24) {
    l = isDark ? Math.min(92, l + 2) : Math.max(12, l - 2);
    candidate = rgbToHex(hslToRgb({ ...accentHsl, l }));
    step += 1;
  }
  return candidate;
}

