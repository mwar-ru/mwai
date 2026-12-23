export interface RectLike {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ViewportBounds {
  width: number;
  height: number;
  offsetLeft: number;
  offsetTop: number;
}

export interface ComputedPopoverPosition {
  top: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
  placement: 'top' | 'bottom';
}

export interface SearchableOptionLike {
  value: string;
  label: string;
  hint?: string;
  group?: string;
}

export function getVisualViewportBounds(): ViewportBounds {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, offsetLeft: 0, offsetTop: 0 };
  }
  const vv = window.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) {
    return {
      width: vv.width,
      height: vv.height,
      offsetLeft: vv.offsetLeft || 0,
      offsetTop: vv.offsetTop || 0,
    };
  }
  return {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
    offsetLeft: 0,
    offsetTop: 0,
  };
}

export function isSoftKeyboardLikelyOpen(
  windowInnerHeight: number,
  visualViewportHeight: number,
): boolean {
  if (!Number.isFinite(windowInnerHeight) || !Number.isFinite(visualViewportHeight)) return false;
  return windowInnerHeight - visualViewportHeight > 140;
}

/**
 * Computes a viewport-clamped `position: fixed` placement for dropdowns and popovers.
 * Automatically flips between top/bottom when space is tight (e.g. near viewport edges or
 * when the Android soft keyboard shrinks `visualViewport.height`).
 */
export function computePopoverPosition(params: {
  anchor: RectLike;
  menuWidth: number;
  menuHeight: number;
  viewport: ViewportBounds;
  preferredPlacement?: 'top' | 'bottom';
  preferredAlign?: 'left' | 'right';
  gap?: number;
  padding?: number;
  minHeight?: number;
}): ComputedPopoverPosition {
  const {
    anchor,
    menuWidth,
    menuHeight,
    viewport,
    preferredPlacement = 'bottom',
    preferredAlign = 'left',
    gap = 6,
    padding = 8,
    minHeight = 110,
  } = params;

  const vpLeft = viewport.offsetLeft;
  const vpTop = viewport.offsetTop;
  const vpRight = vpLeft + viewport.width;
  const vpBottom = vpTop + viewport.height;

  const maxWidth = Math.max(120, Math.floor(viewport.width - padding * 2));
  const effectiveWidth = Math.min(Math.max(120, Math.ceil(menuWidth)), maxWidth);

  const rawLeft = preferredAlign === 'right' ? anchor.right - effectiveWidth : anchor.left;
  const minLeft = vpLeft + padding;
  const maxLeft = Math.max(minLeft, vpRight - effectiveWidth - padding);
  const left = Math.round(Math.min(Math.max(rawLeft, minLeft), maxLeft));

  const spaceBelow = Math.max(0, vpBottom - anchor.bottom - gap - padding);
  const spaceAbove = Math.max(0, anchor.top - vpTop - gap - padding);
  const needed = Math.max(1, menuHeight);
  const flipThreshold = Math.min(needed, 200);

  let placement: 'top' | 'bottom' = preferredPlacement;
  if (preferredPlacement === 'bottom' && spaceBelow < flipThreshold && spaceAbove > spaceBelow) {
    placement = 'top';
  } else if (preferredPlacement === 'top' && spaceAbove < flipThreshold && spaceBelow > spaceAbove) {
    placement = 'bottom';
  }

  const availableOnSide = placement === 'bottom' ? spaceBelow : spaceAbove;
  const maxAbsoluteHeight = Math.max(minHeight, Math.floor(viewport.height - padding * 2));
  const maxHeight = Math.min(
    maxAbsoluteHeight,
    Math.max(minHeight, Math.floor(availableOnSide)),
  );
  const renderedHeight = Math.min(needed, maxHeight);

  let top: number;
  if (placement === 'bottom') {
    top = anchor.bottom + gap;
    if (top + renderedHeight + padding > vpBottom) {
      top = Math.max(vpTop + padding, vpBottom - renderedHeight - padding);
    }
  } else {
    top = anchor.top - gap - renderedHeight;
    if (top < vpTop + padding) {
      top = vpTop + padding;
    }
  }

  return {
    top: Math.round(top),
    left,
    maxHeight,
    maxWidth,
    placement,
  };
}

export function filterDropdownOptions<T extends SearchableOptionLike>(
  options: T[],
  rawQuery: string,
): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return options;
  return options.filter((opt) => {
    const label = opt.label.toLowerCase();
    const value = opt.value.toLowerCase();
    const hint = (opt.hint ?? '').toLowerCase();
    const group = (opt.group ?? '').toLowerCase();
    return label.includes(q) || value.includes(q) || hint.includes(q) || group.includes(q);
  });
}
