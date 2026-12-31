export interface BrandSnowflakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  opacity: number;
}

/**
 * Returns true during the annual New Year / Winter holiday window:
 * December 20 through January 10 (inclusive, in the user's local calendar).
 */
export function isNewYearSeason(date: Date = new Date()): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate(); // 1..31
  return (month === 12 && day >= 20) || (month === 1 && day <= 10);
}

/**
 * Deterministic, subtle snowfall particles scoped strictly to the header brand zone.
 */
export const NEW_YEAR_BRAND_SNOWFLAKES: readonly BrandSnowflakeSpec[] = [
  { id: 1, leftPct: 6, sizePx: 2.5, durationSec: 4.8, delaySec: -0.4, driftPx: 6, opacity: 0.78 },
  { id: 2, leftPct: 16, sizePx: 3.2, durationSec: 5.9, delaySec: -2.1, driftPx: -7, opacity: 0.88 },
  { id: 3, leftPct: 26, sizePx: 2.0, durationSec: 4.2, delaySec: -3.5, driftPx: 5, opacity: 0.65 },
  { id: 4, leftPct: 36, sizePx: 3.5, durationSec: 6.4, delaySec: -1.3, driftPx: -6, opacity: 0.9 },
  { id: 5, leftPct: 45, sizePx: 2.2, durationSec: 4.6, delaySec: -2.9, driftPx: 8, opacity: 0.72 },
  { id: 6, leftPct: 54, sizePx: 3.0, durationSec: 5.4, delaySec: -0.9, driftPx: -5, opacity: 0.84 },
  { id: 7, leftPct: 63, sizePx: 2.4, durationSec: 4.5, delaySec: -4.0, driftPx: 7, opacity: 0.75 },
  { id: 8, leftPct: 72, sizePx: 3.4, durationSec: 6.1, delaySec: -1.8, driftPx: -8, opacity: 0.9 },
  { id: 9, leftPct: 81, sizePx: 2.1, durationSec: 4.3, delaySec: -3.2, driftPx: 5, opacity: 0.68 },
  { id: 10, leftPct: 90, sizePx: 2.9, durationSec: 5.5, delaySec: -0.6, driftPx: -6, opacity: 0.82 },
  { id: 11, leftPct: 31, sizePx: 2.6, durationSec: 5.1, delaySec: -4.7, driftPx: 6, opacity: 0.76 },
  { id: 12, leftPct: 68, sizePx: 2.3, durationSec: 4.9, delaySec: -2.4, driftPx: -5, opacity: 0.74 },
];
