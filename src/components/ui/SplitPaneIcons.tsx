import React from 'react';

interface SplitPaneIconProps {
  className?: string;
}

/**
 * Split-right icon ("add column on the right").
 * The right pane region and centered plus glyph use the adaptive
 * `--mwai-split-add` / `--mwai-split-add-bg` semantic CSS variables so they
 * stay distinct from the active app accent color and legible on both light and dark themes.
 */
export function SplitAddRightIcon({ className = 'h-3.5 w-3.5' }: SplitPaneIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Existing pane outer border */}
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="2"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.25"
      />
      {/* Highlighted new column region on the right */}
      <path
        d="M8.5 3.1H12.5C13.2732 3.1 13.9 3.7268 13.9 4.5V11.5C13.9 12.2732 13.2732 12.9 12.5 12.9H8.5V3.1Z"
        fill="var(--mwai-split-add-bg, rgba(16, 185, 129, 0.24))"
      />
      <rect
        x="8.25"
        y="2.5"
        width="6.25"
        height="11"
        rx="1.75"
        stroke="var(--mwai-split-add, #34d399)"
        strokeWidth="1.35"
      />
      {/* Small crisp plus inside the new right column */}
      <path
        d="M11.35 6.2V9.8M9.55 8H13.15"
        stroke="var(--mwai-split-add, #34d399)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Split-bottom icon ("add row at the bottom").
 * The bottom pane region and centered plus glyph use the adaptive
 * `--mwai-split-add` / `--mwai-split-add-bg` semantic CSS variables so they
 * stay distinct from the active app accent color and legible on both light and dark themes.
 */
export function SplitAddBottomIcon({ className = 'h-3.5 w-3.5' }: SplitPaneIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Existing pane outer border */}
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="2"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.25"
      />
      {/* Highlighted new row region at the bottom */}
      <path
        d="M2.1 8.2H13.9V11.5C13.9 12.2732 13.2732 12.9 12.5 12.9H3.5C2.7268 12.9 2.1 12.2732 2.1 11.5V8.2Z"
        fill="var(--mwai-split-add-bg, rgba(16, 185, 129, 0.24))"
      />
      <rect
        x="1.5"
        y="7.95"
        width="13"
        height="5.55"
        rx="1.75"
        stroke="var(--mwai-split-add, #34d399)"
        strokeWidth="1.35"
      />
      {/* Small crisp plus inside the new bottom row */}
      <path
        d="M8 9.25V12.25M6.5 10.75H9.5"
        stroke="var(--mwai-split-add, #34d399)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}
