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

// Individual motif libraries centered around (0, 0) in ~32x32 local space
const MOTIFS_CLASSIC: string[] = [
  `<path d='M-12 0c0-5 5-9 12-9s12 4 12 9-5 9-12 9c-2 0-4-.4-6-1l-6 3 1.4-5.5C-11 4-12 2-12 0z'/>`,
  `<path d='M-10-4l20-8-8 20-4-8-8-4z'/><path d='M-2 2l5-5'/>`,
  `<path d='M-7-6l-6 6 6 6M7-6l6 6-6 6M2-9l-4 18'/>`,
  `<path d='M0-10l2.5 7.5 7.5 2.5-7.5 2.5-2.5 7.5-2.5-7.5-7.5-2.5 7.5-2.5z'/>`,
  `<rect x='-12' y='-9' width='24' height='18' rx='3'/><path d='M-7-2l4 3-4 3M0 4h6'/>`,
  `<path d='M-8-6h14v9a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5V-6zM6-3h3a3 3 0 0 1 0 6H6'/>`,
  `<path d='M-10 8c0-9 5-16 10-20 5 4 10 11 10 20l-5 3H-5l-5-3z'/><circle cx='0' cy='-1' r='2.5'/>`,
  `<path d='M2-9a9 9 0 1 0 6 15 7 7 0 1 1-6-15z'/>`,
  `<path d='M0-11a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14zM-3 9h6'/>`,
  `<path d='M-10 4h18a5.5 5.5 0 0 0 1-11 7 7 0 0 0-13-1 5 5 0 0 0-6 12z'/>`,
  `<path d='M-9 7c0-9 8-15 18-15 0 9-6 17-18 15z'/><path d='M-9 7L2-3'/>`,
  `<path d='M1-11l-7 11h6l-3 11 9-12h-6z'/>`,
  `<circle cx='0' cy='0' r='9'/><path d='M4-4l-2 6-6 2 2-6z'/>`,
  `<path d='M0-10l2.8 6 6.2.9-4.5 4.3 1.1 6.2L0 14.5l-5.6 2.9 1.1-6.2-4.5-4.3 6.2-.9z'/>`,
  `<path d='M0 8s-8-5-8-10a4.5 4.5 0 0 1 8-2.4A4.5 4.5 0 0 1 8-2c0 5-8 10-8 10z'/>`,
];

const MOTIFS_SPACE: string[] = [
  `<circle cx='0' cy='0' r='9'/><ellipse cx='0' cy='0' rx='16' ry='4.5' transform='rotate(-22)'/>`,
  `<path d='M0-10l2.2 6.8 6.8 2.2-6.8 2.2-2.2 6.8-2.2-6.8-6.8-2.2 6.8-2.2z'/>`,
  `<path d='M-8 9c0-10 5-17 8-20 3 3 8 10 8 20l-4 3h-8l-4-3z'/><circle cx='0' cy='-1' r='2.5'/>`,
  `<path d='M-4-9a9.5 9.5 0 1 0 8.5 13 8 8 0 1 1-8.5-13z'/>`,
  `<rect x='-5' y='-5' width='10' height='10'/><path d='M-13-2h8v4h-8zM5-2h8v4H5zM0 5v6M-4 11h8'/>`,
  `<circle cx='0' cy='0' r='8'/><circle cx='-3' cy='-2' r='1.8'/><circle cx='3' cy='2.5' r='1.3'/>`,
  `<path d='M-12 4l6-6 6 3 6-6 6 4'/><circle cx='-12' cy='4' r='1.6'/><circle cx='-6' cy='-2' r='1.6'/><circle cx='0' cy='1' r='1.6'/><circle cx='6' cy='-5' r='1.6'/>`,
  `<path d='M-10 0c0-5 12-8 20-3 4 3 1 11-10 11S-10 5-10 0z'/><circle cx='-1' cy='1' r='2'/>`,
  `<circle cx='0' cy='0' r='10'/><path d='M-8-3c5 3 11-3 16 1M-8 4c5-2 11 3 16 0'/>`,
  `<circle cx='0' cy='0' r='5'/><circle cx='0' cy='0' r='11' stroke-dasharray='3 4'/>`,
  `<path d='M-10 6l8-6-3 7 8 2'/><circle cx='-12' cy='8' r='1.3'/>`,
];

const MOTIFS_NATURE: string[] = [
  `<path d='M-11 9c0-11 10-18 22-18 0 11-8 20-22 18z'/><path d='M-11 9L2-2'/>`,
  `<path d='M-14 8l9-13 6 8 5-6 8 11z'/>`,
  `<circle cx='0' cy='0' r='6'/><path d='M0-12v3M0 9v3M-12 0h3M9 0h3M-8.5-8.5l2 2M6.5 6.5l2 2M-8.5 8.5l2-2M6.5-6.5l2-2'/>`,
  `<path d='M-10 4a7 7 0 0 1 12-2 5 5 0 0 1-1 9h-11a4.5 4.5 0 0 1 0-7z'/>`,
  `<path d='M0-12l-9 12H9zM0-4l-11 14h22zM0 10v5'/>`,
  `<path d='M-13 0c5-5 8 5 13 0s8 5 13 0M-13 6c5-5 8 5 13 0s8 5 13 0'/>`,
  `<circle cx='0' cy='0' r='3'/><path d='M0-10c4 3 4 7 0 7s-4-4 0-7zM0 10c4-3 4-7 0-7s-4 4 0 7zM-10 0c3-4 7-4 7 0s-4 4-7 0zM10 0c-3-4-7-4-7 0s4 4 7 0z'/>`,
  `<path d='M0 11V-9M0 1c-5-3-7-7-7-7s5 0 7 6M0-2c5-3 7-7 7-7s-5 0-7 6'/>`,
  `<path d='M0-11c4 6 8 11 8 16a8 8 0 0 1-16 0c0-5 4-10 8-16z'/>`,
  `<path d='M-11-2c5-5 11-2 11 4 0-6 6-9 11-4-4 5-8 4-11 8-3-4-7-3-11-8z'/>`,
  `<path d='M0-9l7 9-7 9-7-9z'/><path d='M0-9v18'/>`,
];

const MOTIFS_DEV: string[] = [
  `<rect x='-12' y='-9' width='24' height='18' rx='3'/><path d='M-7-2l4 3-4 3M0 4h6'/>`,
  `<path d='M-7-7l-5 7 5 7M7-7l5 7-5 7M2-9l-4 18'/>`,
  `<circle cx='-6' cy='-8' r='3'/><circle cx='-6' cy='8' r='3'/><circle cx='8' cy='0' r='3'/><path d='M-6-5v10M-3-8c6 0 9 3 9 5'/>`,
  `<rect x='-7' y='-7' width='14' height='14' rx='2'/><path d='M-3-11v4M3-11v4M-3 7v4M3 7v4M-11-3h4M-11 3h4M7-3h4M7 3h4'/>`,
  `<path d='M-6-11c-3 0-4 2-4 5v2c0 2-3 4-3 4s3 2 3 4v2c0 3 1 5 4 5M6-11c3 0 4 2 4 5v2c0 2 3 4 3 4s-3 2-3 4v2c0 3-1 5-4 5'/>`,
  `<circle cx='0' cy='0' r='7'/><circle cx='0' cy='0' r='2.8'/><path d='M0-11v4M0 7v4M-11 0h4M7 0h4M-7.5-7.5l2.5 2.5M5 5l2.5 2.5'/>`,
  `<path d='M0-10l9 5v10l-9 5-9-5V-5z'/><circle cx='0' cy='0' r='2.5'/>`,
  `<path d='M-11 6l5-10 5 6 5-8 5 12'/>`,
  `<path d='M-9-5l9-5 9 5-9 5zM-9 2l9 5 9-5'/>`,
  `<circle cx='-7' cy='0' r='3'/><circle cx='7' cy='-6' r='3'/><circle cx='7' cy='6' r='3'/><path d='M-4-1l8-4M-4 1l8 4'/>`,
];

const MOTIFS_COZY: string[] = [
  `<path d='M-9-4h15v10a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6V-4zM6-1h3a2.5 2.5 0 0 1 0 5H6'/><path d='M-4-9c0-2 2-2 2-4M2-9c0-2 2-2 2-4'/>`,
  `<path d='M-12-7h10a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3h-10zM12-7H2a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h10z'/>`,
  `<path d='M-9 5v-6a9 9 0 0 1 18 0v6'/><rect x='-11' y='2' width='4' height='8' rx='1.5'/><rect x='7' y='2' width='4' height='8' rx='1.5'/>`,
  `<path d='M0 8s-8-5-8-10a4.5 4.5 0 0 1 8-2.4A4.5 4.5 0 0 1 8-2c0 5-8 10-8 10z'/>`,
  `<circle cx='-6' cy='-4' r='2.3'/><circle cx='0' cy='-7' r='2.3'/><circle cx='6' cy='-4' r='2.3'/><path d='M-6 4c0-4.5 12-4.5 12 0s-3 6-6 6-6-1.5-6-6z'/>`,
  `<path d='M-6-9H6l4 12h-20zM0 3v9M-5 12H5'/>`,
  `<path d='M-7 1h14v10H-7z'/><path d='M0 1v-9M0-4c-4-1.5-6-5-6-5s5-1 6 4M0-6c4-1.5 6-5 6-5s-5-1-6 4'/>`,
  `<path d='M-9 2a9 9 0 1 0 9-9'/><circle cx='0' cy='2' r='3.5'/>`,
  `<circle cx='0' cy='0' r='9'/><path d='M0-5v5l3.5 2.5'/>`,
  `<path d='M-9 4c3-7 15-7 18 0l-3 5H-6l-3-5z'/><circle cx='-4' cy='4' r='1'/><circle cx='4' cy='4' r='1'/>`,
];

const MOTIFS_GEOMETRY: string[] = [
  `<polygon points='0,-12 10,-6 10,6 0,12 -10,6 -10,-6'/>`,
  `<polygon points='0,-11 11,9 -11,9'/><circle cx='0' cy='2' r='3.5'/>`,
  `<rect x='-9' y='-9' width='18' height='18' transform='rotate(45)'/>`,
  `<circle cx='0' cy='0' r='11'/><circle cx='0' cy='0' r='5.5'/>`,
  `<polygon points='0,-12 9,0 0,12 -9,0'/><path d='M0-12v24M-9 0h18'/>`,
  `<path d='M-12 0c4-8 8 8 12 0s8 8 12 0'/>`,
  `<rect x='-8' y='-8' width='16' height='16' rx='2'/><line x1='-8' y1='-8' x2='8' y2='8'/><line x1='8' y1='-8' x2='-8' y2='8'/>`,
  `<circle cx='0' cy='0' r='2.5'/><circle cx='0' cy='0' r='9' stroke-dasharray='3 3'/>`,
  `<polygon points='0,-11 11,-3 7,10 -7,10 -11,-3'/>`,
  `<circle cx='-3' cy='-3' r='7'/><circle cx='3' cy='3' r='7'/>`,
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
  return Boolean(MOTIFS_MAP[style]) || style === 'circuit';
}

function buildRandomizedDoodleSvg(
  motifs: string[],
  seed: number,
  strokeColor: string,
  strokeWidth: string,
  strokeOpacity: string,
): string {
  const rand = mulberry32(seed);
  const size = 512;
  const cols = 6;
  const rows = 6;
  const cellW = size / cols;
  const cellH = size / rows;
  const parts: string[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Occasionally skip a cell to create organic breathing space
      if (rand() < 0.16) continue;
      const motif = motifs[Math.floor(rand() * motifs.length)];
      const jitterX = (rand() - 0.5) * cellW * 0.62;
      const jitterY = (rand() - 0.5) * cellH * 0.62;
      const cx = (c + 0.5) * cellW + jitterX;
      const cy = (r + 0.5) * cellH + jitterY;
      const scale = 0.56 + rand() * 0.88;
      const rotate = Math.floor(rand() * 360);
      const flip = rand() > 0.72 ? -1 : 1;
      const op = (0.48 + rand() * 0.52).toFixed(2);
      const tx = cx.toFixed(1);
      const ty = cy.toFixed(1);
      const sx = (scale * flip).toFixed(2);
      const sy = scale.toFixed(2);
      parts.push(`<g transform='translate(${tx} ${ty}) rotate(${rotate}) scale(${sx} ${sy})' opacity='${op}'>${motif}</g>`);
    }
  }

  // Scatter subtle random accent specks/pluses so spacing feels truly chaotic
  for (let i = 0; i < 28; i++) {
    const x = (rand() * size).toFixed(1);
    const y = (rand() * size).toFixed(1);
    const op = (0.35 + rand() * 0.55).toFixed(2);
    if (rand() > 0.42) {
      const radius = (0.9 + rand() * 1.9).toFixed(1);
      parts.push(`<circle cx='${x}' cy='${y}' r='${radius}' opacity='${op}'/>`);
    } else {
      const arm = (2 + rand() * 3).toFixed(1);
      const xn = Number(x);
      const yn = Number(y);
      const an = Number(arm);
      parts.push(`<path d='M${(xn - an).toFixed(1)} ${y}h${(an * 2).toFixed(1)}M${x} ${(yn - an).toFixed(1)}v${(an * 2).toFixed(1)}' opacity='${op}'/>`);
    }
  }

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 ${size} ${size}' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${parts.join('')}</svg>`;
}

function buildRandomizedCircuitSvg(
  seed: number,
  strokeColor: string,
  strokeWidth: string,
  strokeOpacity: string,
): string {
  const rand = mulberry32(seed);
  const size = 480;
  const parts: string[] = [];

  for (let i = 0; i < 24; i++) {
    const startX = Math.floor(rand() * 24) * 20;
    const startY = Math.floor(rand() * 24) * 20;
    const seg1 = (1 + Math.floor(rand() * 5)) * 20;
    const seg2 = (1 + Math.floor(rand() * 3)) * 20;
    const diag = rand() > 0.5 ? 20 : -20;
    const horiz = rand() > 0.5;
    const op = (0.4 + rand() * 0.6).toFixed(2);
    let d = '';
    let endX = startX;
    let endY = startY;
    if (horiz) {
      const x1 = startX + seg1 * (rand() > 0.5 ? 1 : -1);
      const x2 = x1 + Math.abs(diag) * (x1 >= startX ? 1 : -1);
      const y2 = startY + diag;
      endX = x2 + seg2 * (x1 >= startX ? 1 : -1);
      endY = y2;
      d = `M${startX} ${startY}H${x1}L${x2} ${y2}H${endX}`;
    } else {
      const y1 = startY + seg1 * (rand() > 0.5 ? 1 : -1);
      const x2 = startX + diag;
      const y2 = y1 + Math.abs(diag) * (y1 >= startY ? 1 : -1);
      endX = x2;
      endY = y2 + seg2 * (y1 >= startY ? 1 : -1);
      d = `M${startX} ${startY}V${y1}L${x2} ${y2}V${endY}`;
    }
    const r = (2.2 + rand() * 2).toFixed(1);
    parts.push(`<g opacity='${op}'><path d='${d}'/><circle cx='${endX}' cy='${endY}' r='${r}'/></g>`);
    if (rand() > 0.68) {
      const cw = 12 + Math.floor(rand() * 14);
      const ch = 10 + Math.floor(rand() * 10);
      parts.push(`<rect x='${startX - Math.round(cw / 2)}' y='${startY - Math.round(ch / 2)}' width='${cw}' height='${ch}' rx='2' opacity='${op}'/>`);
    }
  }

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 ${size} ${size}' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${parts.join('')}</svg>`;
}

export interface WallpaperStyleTokens {
  backgroundImage: string;
  backgroundSize: string;
  opacity: string;
}

/**
 * Dynamically generates crisp SVG wallpaper layers whose stroke thickness,
 * stroke opacity, and subtle accent tint all scale with wallpaperIntensity (0..100).
 * Illustrated wallpapers use a seeded PRNG over a large tile so placement,
 * rotation, size, and motif selection feel organic and non-repetitive.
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
    const svg = buildRandomizedDoodleSvg(motifs, seed, strokeColor, strokeWidth, strokeOpacity);
    return {
      backgroundImage: `radial-gradient(circle at 16% 18%, ${aura1} 0, transparent 50%), radial-gradient(circle at 84% 80%, ${aura2} 0, transparent 50%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, 512px 512px',
      opacity: Math.max(0.18, Math.min(1, 0.22 + wpFactor * 0.78)).toFixed(2),
    };
  }

  if (style === 'circuit') {
    const svg = buildRandomizedCircuitSvg(seed, strokeColor, strokeWidth, strokeOpacity);
    return {
      backgroundImage: `radial-gradient(circle at 18% 20%, ${aura1} 0, transparent 50%), radial-gradient(circle at 82% 80%, ${aura2} 0, transparent 50%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, 480px 480px',
      opacity: Math.max(0.2, Math.min(1, 0.24 + wpFactor * 0.76)).toFixed(2),
    };
  }

  if (style === 'grid') {
    const lineColor = hexToRgba(strokeColor, isDark ? 0.14 + wpFactor * 0.28 : 0.12 + wpFactor * 0.26);
    const thickness = wpFactor > 0.65 ? '1.5px' : '1px';
    return {
      backgroundImage: `linear-gradient(to right, ${lineColor} ${thickness}, transparent ${thickness}), linear-gradient(to bottom, ${lineColor} ${thickness}, transparent ${thickness})`,
      backgroundSize: '28px 28px',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  if (style === 'dots') {
    const dotColor = hexToRgba(strokeColor, isDark ? 0.2 + wpFactor * 0.42 : 0.18 + wpFactor * 0.4);
    const dotRadius = (1 + wpFactor * 1.1).toFixed(2);
    return {
      backgroundImage: `radial-gradient(${dotColor} ${dotRadius}px, transparent ${dotRadius}px)`,
      backgroundSize: '20px 20px',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  if (style === 'topo') {
    const ringColor = hexToRgba(strokeColor, isDark ? 0.1 + wpFactor * 0.24 : 0.09 + wpFactor * 0.24);
    const ringWidth = wpFactor > 0.65 ? '1.6px' : '1px';
    return {
      backgroundImage: `radial-gradient(circle at 20% 20%, ${aura1} 0, transparent 48%), radial-gradient(circle at 80% 76%, ${aura2} 0, transparent 50%), repeating-radial-gradient(circle at 22% 72%, ${ringColor} 0 ${ringWidth}, transparent ${ringWidth} 26px)`,
      backgroundSize: '100% 100%',
      opacity: Math.max(0.25, wpFactor).toFixed(2),
    };
  }

  // aurora
  return {
    backgroundImage: `radial-gradient(ellipse 68% 58% at 14% 12%, ${aura1}, transparent 70%), radial-gradient(ellipse 60% 54% at 88% 82%, ${aura2}, transparent 68%), radial-gradient(ellipse 46% 42% at 62% 28%, ${aura1}, transparent 72%)`,
    backgroundSize: '100% 100%',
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

