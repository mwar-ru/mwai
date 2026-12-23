export type HeaderSwipeSource = 'header' | 'drawer';

export interface HeaderSwipeInput {
  source: HeaderSwipeSource;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  drawerOpen: boolean;
  canOpen: boolean;
  isTouch: boolean;
  startedOnInteractive: boolean;
  startedOnHandle?: boolean;
  drawerCanScroll?: boolean;
  drawerAtBottom?: boolean;
}

export interface HeaderSwipeMoveResult {
  intent: 'undecided' | 'vertical' | 'horizontal';
  shouldPreventDefault: boolean;
  offsetY: number;
}

export interface HeaderSwipeEndResult {
  action: 'none' | 'open' | 'close';
  suppressClick: boolean;
}

export const HEADER_SWIPE_DECISION_PX = 8;
export const HEADER_SWIPE_OPEN_THRESHOLD_PX = 24;
export const HEADER_SWIPE_CLOSE_THRESHOLD_PX = 24;
const VERTICAL_DOMINANCE_RATIO = 1.15;

/**
 * Determines whether a touch/pointer gesture on the header or its pull-down drawer
 * should hijack vertical movement and preview a live drag offset.
 */
export function evaluateHeaderSwipeMove(input: HeaderSwipeInput): HeaderSwipeMoveResult {
  const dy = input.currentY - input.startY;
  const dx = Math.abs(input.currentX - input.startX);
  const absDy = Math.abs(dy);

  if (absDy < HEADER_SWIPE_DECISION_PX && dx < HEADER_SWIPE_DECISION_PX) {
    return { intent: 'undecided', shouldPreventDefault: false, offsetY: 0 };
  }

  if (dx >= absDy / VERTICAL_DOMINANCE_RATIO) {
    return { intent: 'horizontal', shouldPreventDefault: false, offsetY: 0 };
  }

  if (input.source === 'header') {
    if (!input.canOpen) {
      return { intent: 'undecided', shouldPreventDefault: false, offsetY: 0 };
    }
    // Mouse drags only operate on empty space; touch swipes work across the full header strip
    if (!input.isTouch && input.startedOnInteractive) {
      return { intent: 'undecided', shouldPreventDefault: false, offsetY: 0 };
    }
    if (!input.drawerOpen && dy > 0) {
      return {
        intent: 'vertical',
        shouldPreventDefault: true,
        offsetY: Math.min(40, Math.round(dy * 0.45)),
      };
    }
    if (input.drawerOpen && dy < 0) {
      return {
        intent: 'vertical',
        shouldPreventDefault: true,
        offsetY: Math.max(-140, Math.round(dy)),
      };
    }
    return { intent: 'vertical', shouldPreventDefault: true, offsetY: 0 };
  }

  // source === 'drawer'
  if (!input.drawerOpen) {
    return { intent: 'undecided', shouldPreventDefault: false, offsetY: 0 };
  }
  const canCloseSwipe =
    Boolean(input.startedOnHandle) ||
    !input.drawerCanScroll ||
    Boolean(input.drawerAtBottom);

  if (dy < 0 && canCloseSwipe) {
    return {
      intent: 'vertical',
      shouldPreventDefault: true,
      offsetY: Math.max(-160, Math.round(dy)),
    };
  }

  return { intent: 'undecided', shouldPreventDefault: false, offsetY: 0 };
}

/**
 * Resolves whether releasing a touch/pointer gesture on the header or drawer
 * opens or closes the pull-down header drawer.
 */
export function evaluateHeaderSwipeEnd(input: HeaderSwipeInput): HeaderSwipeEndResult {
  const dy = input.currentY - input.startY;
  const dx = Math.abs(input.currentX - input.startX);
  const absDy = Math.abs(dy);

  if (absDy < HEADER_SWIPE_DECISION_PX || dx >= absDy / VERTICAL_DOMINANCE_RATIO) {
    return { action: 'none', suppressClick: false };
  }

  if (input.source === 'header') {
    if (!input.canOpen) return { action: 'none', suppressClick: false };
    if (!input.isTouch && input.startedOnInteractive) {
      return { action: 'none', suppressClick: false };
    }
    if (!input.drawerOpen && dy >= HEADER_SWIPE_OPEN_THRESHOLD_PX) {
      return { action: 'open', suppressClick: true };
    }
    if (input.drawerOpen && dy <= -HEADER_SWIPE_CLOSE_THRESHOLD_PX) {
      return { action: 'close', suppressClick: true };
    }
    return { action: 'none', suppressClick: absDy >= 14 };
  }

  // source === 'drawer'
  if (!input.drawerOpen) return { action: 'none', suppressClick: false };
  const canCloseSwipe =
    Boolean(input.startedOnHandle) ||
    !input.drawerCanScroll ||
    Boolean(input.drawerAtBottom);

  if (canCloseSwipe && dy <= -HEADER_SWIPE_CLOSE_THRESHOLD_PX) {
    return { action: 'close', suppressClick: true };
  }

  return { action: 'none', suppressClick: canCloseSwipe && absDy >= 14 };
}
