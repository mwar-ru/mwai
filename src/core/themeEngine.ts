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

// Seamless 220x220 themed vector doodle inner paths
const DOODLE_PATHS_CLASSIC = `
<path d='M18 24c0-5 5-9 12-9s12 4 12 9-5 9-12 9c-2 0-4-.4-6-1l-6 3 1.4-5.5C19 28 18 26 18 24z'/>
<path d='M78 22l22-8-8 22-4.5-9-9.5-5z'/><path d='M87.5 27l5-5'/>
<path d='M138 22l-7 7 7 7M154 22l7 7-7 7M149 18l-6 22'/>
<path d='M192 16l2.5 7.5 7.5 2.5-7.5 2.5-2.5 7.5-2.5-7.5-7.5-2.5 7.5-2.5z'/>
<rect x='22' y='74' width='28' height='22' rx='4'/><path d='M28 82l4 3-4 3M36 88h7'/>
<path d='M86 78h16v11a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6V78zM102 81h3a3 3 0 0 1 0 6h-3'/>
<path d='M91 72c0-2 2-2 2-4M97 72c0-2 2-2 2-4'/>
<path d='M148 96c0-11 6-20 12-24 6 4 12 13 12 24l-6 3h-12l-6-3z'/><circle cx='160' cy='85' r='3'/><path d='M156 99l4 6 4-6'/>
<path d='M196 76a11 11 0 1 0 8 18 9 9 0 1 1-8-18z'/>
<path d='M36 130a10 10 0 0 0-6 18v4h12v-4a10 10 0 0 0-6-18zM32 156h8'/>
<path d='M78 148h24a7 7 0 0 0 1-14 9 9 0 0 0-17-2 6 6 0 0 0-8 16z'/>
<path d='M146 154c0-12 10-20 22-20 0 12-8 22-22 20z'/><path d='M146 154l13-12'/>
<path d='M196 130l-9 14h8l-4 13 11-15h-8z'/>
<path d='M30 202v-16l16-4v16'/><circle cx='27' cy='202' r='3.5'/><circle cx='43' cy='198' r='3.5'/>
<circle cx='94' cy='192' r='12'/><path d='M99 187l-3 8-8 3 3-8z'/>
<path d='M150 182l3.4 7 7.6 1-5.5 5.3 1.3 7.7-6.8-3.6-6.8 3.6 1.3-7.7-5.5-5.3 7.6-1z'/>
<path d='M196 198s-10-6.2-10-12.5a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6.3-10 12.5-10 12.5z'/>
<circle cx='62' cy='54' r='1.6'/><circle cx='120' cy='62' r='1.6'/><circle cx='182' cy='56' r='1.6'/>
<circle cx='62' cy='116' r='1.6'/><circle cx='126' cy='124' r='1.6'/><circle cx='178' cy='114' r='1.6'/>
<circle cx='64' cy='174' r='1.6'/><circle cx='128' cy='172' r='1.6'/><circle cx='180' cy='168' r='1.6'/>
<path d='M60 198h6M63 195v6M120 26h6M123 23v6M18 118h6M21 115v6'/>
`;

const DOODLE_PATHS_SPACE = `
<circle cx='34' cy='34' r='12'/><ellipse cx='34' cy='34' rx='22' ry='6' transform='rotate(-22 34 34)'/>
<path d='M98 16l2.5 8 8 2.5-8 2.5-2.5 8-2.5-8-8-2.5 8-2.5z'/>
<path d='M148 48c0-13 7-22 14-27 7 5 14 14 14 27l-6 4h-16l-6-4z'/><circle cx='162' cy='34' r='3.5'/><path d='M156 52l6 8 6-8M148 44l-6 6M176 44l6 6'/>
<circle cx='202' cy='34' r='2'/><circle cx='192' cy='52' r='1.5'/><circle cx='208' cy='62' r='1.5'/>
<path d='M22 98a12 12 0 1 0 11 16 10 10 0 1 1-11-16z'/>
<path d='M74 96l32-12-8 10 10 6z'/><path d='M68 106l-10 8M74 102l-6 6'/>
<path d='M132 96h12v12h-12zM122 99h10v6h-10zM144 99h10v6h-10zM138 108v8M133 116h10'/>
<circle cx='194' cy='102' r='9'/><circle cx='190' cy='99' r='2'/><circle cx='197' cy='105' r='1.5'/>
<path d='M24 156l6-6 10 4 10-8 10 6'/><circle cx='24' cy='156' r='2'/><circle cx='30' cy='150' r='2'/><circle cx='40' cy='154' r='2'/><circle cx='50' cy='146' r='2'/><circle cx='60' cy='152' r='2'/>
<path d='M96 142l12 24H84l12-24zM84 166l12 10 12-10'/><path d='M96 142l-5 16h10'/>
<circle cx='158' cy='156' r='14'/><path d='M147 150c6 4 16-4 22 2M146 160c7-3 15 4 24 0'/>
<path d='M198 148l2 5 5 2-5 2-2 5-2-5-5-2 5-2z'/>
<circle cx='38' cy='198' r='2.5'/><circle cx='44' cy='192' r='1.2'/><path d='M16 196h8M20 192v8'/>
<path d='M84 198c0-6 16-10 26-4 6 4 2 14-12 14s-14-4-14-10z'/><circle cx='96' cy='200' r='2.5'/>
<path d='M146 196l4 4 8-8 6 6'/><circle cx='146' cy='196' r='1.8'/><circle cx='158' cy='192' r='1.8'/><circle cx='164' cy='198' r='1.8'/>
<circle cx='198' cy='198' r='7'/><circle cx='198' cy='198' r='14' stroke-dasharray='3 4'/>
`;

const DOODLE_PATHS_NATURE = `
<path d='M18 44c0-16 14-26 30-26 0 16-12 28-30 26z'/><path d='M18 44l18-16M26 36l-4-8M31 31l7 2'/>
<path d='M78 46l18-26 12 16 10-12 16 22z'/><path d='M90 29l6 5 6-5'/>
<circle cx='166' cy='30' r='9'/><path d='M166 13v5M166 42v5M149 30h5M178 30h5M154 18l3.5 3.5M174.5 38.5L178 42M154 42l3.5-3.5M174.5 21.5L178 18'/>
<path d='M196 34a10 10 0 0 1 16-3 7 7 0 0 1-2 13h-16a6 6 0 0 1 2-10z'/>
<path d='M36 74l-14 20h28l-14-20zM36 88l-16 20h32l-16-20zM36 108v8'/>
<path d='M78 96c8-8 16 8 24 0s16 8 24 0M78 106c8-8 16 8 24 0s16 8 24 0'/>
<circle cx='160' cy='96' r='4'/><path d='M160 80c6 4 6 12 0 12s-6-8 0-12zM160 112c6-4 6-12 0-12s-6 8 0 12zM144 96c4-6 12-6 12 0s-8 6-12 0zM176 96c-4-6-12-6-12 0s8 6 12 0z'/>
<path d='M200 108V82M200 94c-7-4-10-10-10-10s8 0 10 8M200 88c7-4 10-10 10-10s-8 0-10 8'/>
<path d='M22 156c8-18 28-18 32-4 2 8-6 14-14 14-8 0-12-4-18-10z'/><path d='M28 156c8-4 14-4 20-2'/>
<path d='M84 164c0-10 8-20 12-26 4 6 12 16 12 26a12 12 0 0 1-24 0z'/>
<path d='M138 154c10-10 22-4 22 6 0-10 12-16 22-6-8 10-16 8-22 14-6-6-14-4-22-14z'/>
<circle cx='198' cy='154' r='10'/><path d='M198 144v20M198 150l-6-4M198 156l6-4'/>
<path d='M18 202c6-10 12-10 18 0s12 10 18 0'/>
<path d='M88 208v-20M80 198l8-8 8 8M78 208h20'/>
<path d='M140 194l10 14 10-14-10-10z'/><path d='M150 184v24'/>
<circle cx='196' cy='198' r='2'/><circle cx='206' cy='190' r='1.5'/><circle cx='186' cy='190' r='1.5'/>
<path d='M122 60c4-4 8 0 12-4M60 124c3-5 7-2 10-6M180 124c3 3 7 0 10 3'/>
`;

const DOODLE_PATHS_DEV = `
<rect x='16' y='18' width='32' height='24' rx='4'/><path d='M22 27l5 4-5 4M30 35h10'/>
<path d='M84 20l-8 10 8 10M104 20l8 10-8 10M97 16l-6 28'/>
<circle cx='150' cy='22' r='4'/><circle cx='150' cy='46' r='4'/><circle cx='172' cy='34' r='4'/><path d='M150 26v16M154 22c10 0 14 4 14 8'/>
<rect x='194' y='18' width='18' height='18' rx='3'/><path d='M199 12v6M207 12v6M199 36v6M207 36v6M188 23h6M188 31h6M212 23h6M212 31h6'/>
<path d='M28 74c-4 0-6 2-6 6v6c0 4-4 6-4 6s4 2 4 6v6c0 4 2 6 6 6M48 74c4 0 6 2 6 6v6c0 4 4 6 4 6s-4 2-4 6v6c0 4-2 6-6 6'/>
<circle cx='96' cy='92' r='10'/><circle cx='96' cy='92' r='4'/><path d='M96 76v6M96 102v6M80 92h6M106 92h6M85 81l4 4M103 99l4 4M85 103l4-4M103 85l4-4'/>
<path d='M138 80h32v24h-32zM138 87h32M144 83.5h1M149 83.5h1M144 93h12M144 98h18'/>
<path d='M196 80l12 7v14l-12 7-12-7V87z'/><circle cx='196' cy='94' r='3'/>
<circle cx='24' cy='150' r='4'/><circle cx='46' cy='140' r='4'/><circle cx='46' cy='162' r='4'/><path d='M28 148l14-6M28 152l14 8'/>
<path d='M84 140h28v24H84z'/><path d='M90 148h8v8h-8zM102 148h4M102 154h4'/>
<path d='M140 162l8-16 8 10 8-14 8 20'/>
<path d='M192 142h16M192 150h12M192 158h16M186 142h1M186 150h1M186 158h1'/>
<path d='M20 194l12-8 12 8-12 8zM20 202l12 8 12-8'/>
<circle cx='96' cy='198' r='12'/><path d='M84 198h24M96 186c4 4 4 20 0 24M96 186c-4 4-4 20 0 24'/>
<path d='M142 192h28l-6 14h-16z'/><path d='M150 186v6M162 186v6'/>
<path d='M190 202l6-12 6 12zM193 197h6'/>
`;

const DOODLE_PATHS_COZY = `
<path d='M20 26h20v14a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8V26zM40 30h4a4 4 0 0 1 0 8h-4'/><path d='M26 19c0-3 2-3 2-5M34 19c0-3 2-3 2-5'/>
<path d='M82 22h16a6 6 0 0 1 6 6v20a4 4 0 0 0-4-4H82zM126 22h-16a6 6 0 0 0-6 6v20a4 4 0 0 1 4-4h18z'/>
<path d='M146 38v-8a12 12 0 0 1 24 0v8'/><rect x='143' y='34' width='6' height='12' rx='2'/><rect x='167' y='34' width='6' height='12' rx='2'/>
<path d='M194 40s-10-6.5-10-12.5a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-10 12.5-10 12.5z'/>
<circle cx='28' cy='88' r='3'/><circle cx='36' cy='84' r='3'/><circle cx='44' cy='88' r='3'/><path d='M28 100c0-6 16-6 16 0s-4 8-8 8-8-2-8-8z'/>
<path d='M90 76h16l5 18H85l5-18zM98 94v16M90 110h16'/>
<path d='M150 96v14h16V96'/><path d='M158 96V82M158 88c-6-2-8-8-8-8s7-1 8 6M158 84c6-2 8-8 8-8s-7-1-8 6'/>
<path d='M190 82h20l-2 22h-16l-2-22zM196 82c0-6 8-6 8 0'/>
<path d='M24 142c0-8 12-10 12-10s12 2 12 10-5 16-12 16-12-8-12-16z'/><path d='M36 132c0-4 2-6 5-6M30 144h12'/>
<path d='M84 150a12 12 0 1 0 12-12'/><circle cx='96' cy='150' r='5'/><circle cx='96' cy='150' r='1.5'/>
<path d='M140 162l6-18 6 12 6-12 6 18z'/>
<path d='M196 144l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z'/>
<path d='M22 198c4-10 20-10 24 0l-4 6H26l-4-6zM28 190l-2-6M40 190l2-6'/><circle cx='30' cy='198' r='1.5'/><circle cx='38' cy='198' r='1.5'/>
<path d='M86 202c0-6 5-10 12-10s12 4 12 10v6H86v-6zM92 192v-8h12v8'/>
<circle cx='158' cy='196' r='11'/><path d='M158 190v6l4 3'/>
<circle cx='196' cy='198' r='2'/><circle cx='204' cy='190' r='1.5'/><circle cx='62' cy='58' r='1.5'/><circle cx='122' cy='124' r='1.5'/>
`;

const DOODLE_PATHS_GEOMETRY = `
<polygon points='34,14 50,23 50,41 34,50 18,41 18,23'/>
<polygon points='96,18 112,46 80,46'/><circle cx='96' cy='36' r='5'/>
<rect x='146' y='20' width='22' height='22' transform='rotate(45 157 31)'/>
<path d='M190 36c6-12 14 12 20 0M190 44c6-12 14 12 20 0'/>
<circle cx='34' cy='96' r='16'/><circle cx='34' cy='96' r='9'/>
<polygon points='96,76 112,96 96,116 80,96'/><path d='M96 76v40M80 96h32'/>
<polygon points='156,78 172,88 172,106 156,116 140,106 140,88'/><polygon points='156,88 164,93 164,101 156,106 148,101 148,93'/>
<path d='M188 86l12 20 12-20zM194 96l6-10 6 10'/>
<path d='M18 148c10-12 20 12 30 0s20 12 30 0'/><path d='M18 160c10-12 20 12 30 0s20 12 30 0'/>
<rect x='98' y='140' width='24' height='24' rx='4'/><line x1='98' y1='140' x2='122' y2='164'/><line x1='122' y1='140' x2='98' y2='164'/>
<path d='M148 162a14 14 0 1 1 28 0z'/>
<circle cx='198' cy='152' r='3'/><circle cx='198' cy='152' r='11' stroke-dasharray='4 4'/>
<polygon points='34,182 48,196 34,210 20,196'/>
<path d='M78 196h36M96 178v36M83 183l26 26M109 183l-26 26'/>
<polygon points='154,180 170,190 164,208 144,208 138,190'/>
<rect x='190' y='188' width='18' height='18' rx='9'/><rect x='196' y='194' width='18' height='18' rx='9'/>
`;

const DOODLE_PATHS_MAP: Partial<Record<WallpaperStyle, string>> = {
  doodles: DOODLE_PATHS_CLASSIC,
  space: DOODLE_PATHS_SPACE,
  nature: DOODLE_PATHS_NATURE,
  dev: DOODLE_PATHS_DEV,
  cozy: DOODLE_PATHS_COZY,
  geometry: DOODLE_PATHS_GEOMETRY,
};

export function isDoodleWallpaper(style: WallpaperStyle): boolean {
  return Boolean(DOODLE_PATHS_MAP[style]);
}

export interface WallpaperStyleTokens {
  backgroundImage: string;
  backgroundSize: string;
  opacity: string;
}

/**
 * Dynamically generates crisp SVG wallpaper layers whose stroke thickness,
 * stroke opacity, and subtle accent tint all scale with wallpaperIntensity (0..100).
 */
export function buildWallpaperCss(
  style: WallpaperStyle,
  intensityPercent: number,
  accentHex: string,
  gradientEndHex: string,
  isDark: boolean,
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
  const aura1 = hexToRgba(accent, (isDark ? 0.24 : 0.24) * Math.max(0.3, wpFactor));
  const aura2 = hexToRgba(gradEnd, (isDark ? 0.2 : 0.2) * Math.max(0.3, wpFactor));

  // Stroke brightness/opacity & thickness scale noticeably with intensity slider
  const strokeWidth = (0.95 + wpFactor * 1.15).toFixed(2); // 0.95px .. 2.10px
  const strokeOpacity = (isDark ? 0.16 + wpFactor * 0.44 : 0.14 + wpFactor * 0.42).toFixed(2);
  const baseStrokeColor = isDark ? '#cbd5e1' : '#1e293b';
  const strokeColor = mixHex(baseStrokeColor, accent, wpFactor * 0.36);

  const doodleInner = DOODLE_PATHS_MAP[style];
  if (doodleInner) {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220' viewBox='0 0 220 220' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-linecap='round' stroke-linejoin='round' stroke-opacity='${strokeOpacity}'>${doodleInner}</svg>`;
    return {
      backgroundImage: `radial-gradient(circle at 16% 18%, ${aura1} 0, transparent 50%), radial-gradient(circle at 84% 80%, ${aura2} 0, transparent 50%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, 236px 236px',
      opacity: Math.max(0.18, Math.min(1, 0.22 + wpFactor * 0.78)).toFixed(2),
    };
  }

  if (style === 'circuit') {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120' fill='none' stroke='${strokeColor}' stroke-width='${strokeWidth}' stroke-opacity='${strokeOpacity}'><path d='M0 24h34l12 12h28'/><circle cx='78' cy='36' r='3.5'/><path d='M120 84H86L72 70H42'/><circle cx='38' cy='70' r='3.5'/><path d='M22 0v48l10 10'/><circle cx='32' cy='62' r='2.5'/><path d='M96 120V92l-8-8'/><circle cx='88' cy='80' r='2.5'/><path d='M52 14h18v12H52z'/><path d='M60 120v-22'/><circle cx='60' cy='94' r='3'/></svg>`;
    return {
      backgroundImage: `radial-gradient(circle at 18% 20%, ${aura1} 0, transparent 50%), radial-gradient(circle at 82% 80%, ${aura2} 0, transparent 50%), ${encodeSvgDataUri(svg)}`,
      backgroundSize: '100% 100%, 100% 100%, 156px 156px',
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

  // Translucent frosted chrome surfaces so background patterns softly shine through
  const userBgMix = isDark ? 0.18 + aiFactor * 0.28 : 0.14 + aiFactor * 0.26;
  const aiBgMix = isDark ? 0.05 + aiFactor * 0.08 : 0.04 + aiFactor * 0.07;
  const userBorderAlpha = isDark ? 0.3 + aiFactor * 0.42 : 0.28 + aiFactor * 0.38;
  const surfaceTintAlpha = isDark ? aiFactor * 0.1 : aiFactor * 0.09;
  const chromeBorderAlpha = isDark ? 0.12 + aiFactor * 0.24 : 0.14 + aiFactor * 0.2;
  const activeBgAlpha = isDark ? 0.16 + aiFactor * 0.22 : 0.14 + aiFactor * 0.2;

  const baseBg = isDark ? '#070b14' : '#d6e0ec';
  const chromeSolid = mixHex(isDark ? '#0b1120' : '#e6edf5', accent, surfaceTintAlpha);
  const sidebarSolid = mixHex(isDark ? '#0d1424' : '#dde6f0', accent, surfaceTintAlpha);
  const aiBase = isDark ? '#11192a' : '#eef3f9';
  const aiSolid = mixHex(aiBase, accent, aiBgMix);

  const chromeBg = hexToRgba(chromeSolid, isDark ? 0.72 : 0.76);
  const sidebarBg = hexToRgba(sidebarSolid, isDark ? 0.74 : 0.78);

  const userStart = mixHex(aiBase, accent, userBgMix);
  const userEnd = mixHex(
    aiBase,
    input.gradientEnabled ? gradientEnd : accent,
    userBgMix * (isDark ? 0.8 : 0.76),
  );

  // Bubble surface mode:
  // - 0%: completely transparent, no background fill, no blur
  // - 100%: completely opaque solid in both modes, no blur needed
  // - 1..99%: translucent tinted fill OR frosted blurred fill with active accent tint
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
    // Frosted glass: keep fill slightly airier in mid-range so the blur effect is vivid,
    // reaching solid smoothly near 100%.
    const aiAlpha = Number((Math.pow(bubbleFactor, 1.08) * 0.88).toFixed(3));
    const userAlphaStart = Number((Math.pow(bubbleFactor, 1.02) * 0.92).toFixed(3));
    const userAlphaEnd = Number((Math.pow(bubbleFactor, 1.06) * 0.86).toFixed(3));
    const blurPx = Math.max(2, Math.round(2 + bubbleFactor * 16));
    aiMsgBg = hexToRgba(aiSolid, aiAlpha);
    userMsgBg = `linear-gradient(135deg, ${hexToRgba(userStart, userAlphaStart)}, ${hexToRgba(userEnd, userAlphaEnd)})`;
    msgBackdrop = `blur(${blurPx}px) saturate(1.18)`;
  } else {
    // Pure translucent tint without backdrop blur
    const aiAlpha = Number(bubbleFactor.toFixed(3));
    const userAlphaStart = Number(Math.min(1, bubbleFactor * 1.04).toFixed(3));
    const userAlphaEnd = Number(Math.max(0.02, bubbleFactor * 0.94).toFixed(3));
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
    '--mwai-ai-msg-bg': aiMsgBg,
    '--mwai-ai-msg-border': aiMsgBorder,
    '--mwai-user-msg-bg': userMsgBg,
    '--mwai-user-msg-border': userMsgBorder,
    '--mwai-msg-backdrop': msgBackdrop,
    '--mwai-accent-text': isDark
      ? rgbToHex(hslToRgb({ ...rgbToHsl(hexToRgb(accent)), l: Math.max(66, Math.min(78, rgbToHsl(hexToRgb(accent)).l + 14)) }))
      : rgbToHex(hslToRgb({ ...rgbToHsl(hexToRgb(accent)), l: Math.max(30, Math.min(42, rgbToHsl(hexToRgb(accent)).l - 12)) })),
    '--mwai-aura-1': hexToRgba(accent, (isDark ? 0.24 : 0.26) * Math.max(0.25, wpFactor)),
    '--mwai-aura-2': hexToRgba(gradientEnd, (isDark ? 0.2 : 0.22) * Math.max(0.25, wpFactor)),
  };
}

