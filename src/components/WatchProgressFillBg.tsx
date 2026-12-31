import React, { useEffect, useState } from 'react';
import { computeWatchCountdown } from '../core/watchKnowledge';

interface WatchProgressFillBgProps {
  intervalSec?: number | null;
  lastCheckAt?: string | null;
  running: boolean;
  testId?: string;
}

/**
 * Smoothly animated filling background progress bar for Watch header & banner blocks.
 * Uses pure SVG geometry (zero inline styles) and respects prefers-reduced-motion.
 */
export const WatchProgressFillBg: React.FC<WatchProgressFillBgProps> = ({
  intervalSec,
  lastCheckAt,
  running,
  testId = 'watch-progress-bg',
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (!running) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tickMs = reducedMotion ? 1000 : 200;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [running, lastCheckAt, intervalSec]);

  if (!running) return null;

  const { progressPct } = computeWatchCountdown({
    intervalSec,
    lastCheckAt,
    running,
    nowMs,
  });

  const clampedPct = Math.min(100, Math.max(0, progressPct));

  return (
    <svg
      data-testid={testId}
      data-progress={String(Math.round(clampedPct))}
      aria-hidden="true"
      viewBox="0 0 100 10"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <rect
        x="0"
        y="0"
        height="10"
        width={clampedPct}
        className="fill-cyan-500/20 dark:fill-cyan-400/20"
      />
      {clampedPct > 0.5 && clampedPct < 99.8 && (
        <line
          x1={clampedPct}
          y1="0"
          x2={clampedPct}
          y2="10"
          vectorEffect="non-scaling-stroke"
          strokeWidth="1.5"
          className="stroke-cyan-500/45 dark:stroke-cyan-300/45"
        />
      )}
      <rect
        x="0"
        y="9.2"
        height="0.8"
        width={clampedPct}
        className="fill-cyan-500/65 dark:fill-cyan-300/65"
      />
    </svg>
  );
};
