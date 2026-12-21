export interface FeedMessageBounds {
  index: number;
  top: number;
  bottom: number;
}

export interface FeedNavState {
  prevIndex: number | null;
  nextIndex: number | null;
  /** True when already on the last message but the bottom of the feed is still below the viewport. */
  nextGoesToBottom: boolean;
  canStepPrev: boolean;
  canStepNext: boolean;
  canJumpBottom: boolean;
}

const TOP_ALIGN_TOLERANCE = 18;
const BOTTOM_TOLERANCE = 24;

/**
 * Finds the message index that best represents the user's current top reading position.
 */
export function findCurrentAnchorIndex(scrollTop: number, items: FeedMessageBounds[]): number {
  if (items.length === 0) return -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].bottom > scrollTop + TOP_ALIGN_TOLERANCE) {
      return items[i].index;
    }
  }
  return items[items.length - 1].index;
}

/**
 * Computes the target message index for the top "previous message (↑)" button,
 * or null when already aligned with the start of the first message.
 */
export function findPrevMessageIndex(scrollTop: number, items: FeedMessageBounds[]): number | null {
  if (items.length === 0) return null;
  if (scrollTop <= 12) return null;

  const anchorIdx = findCurrentAnchorIndex(scrollTop, items);
  const current = items.find((m) => m.index === anchorIdx) ?? items[0];

  // If currently scrolled partway inside a tall message, snap to the top of this message first.
  if (current.top < scrollTop - TOP_ALIGN_TOLERANCE) {
    return current.index;
  }

  const pos = items.findIndex((m) => m.index === current.index);
  return pos > 0 ? items[pos - 1].index : null;
}

/**
 * Computes the target message index for the top "next message (↓)" button,
 * or null when there is no next message below (in which case `nextGoesToBottom`
 * handles scrolling smoothly to the end of the feed if not already at bottom).
 */
export function findNextMessageIndex(
  scrollTop: number,
  viewportHeight: number,
  scrollHeight: number,
  items: FeedMessageBounds[],
): number | null {
  if (items.length === 0) return null;
  const distanceFromBottom = scrollHeight - viewportHeight - scrollTop;
  if (distanceFromBottom <= BOTTOM_TOLERANCE) {
    return null;
  }

  const nextBelow = items.find((m) => m.top > scrollTop + TOP_ALIGN_TOLERANCE);
  return nextBelow ? nextBelow.index : null;
}

export function computeFeedNavState(params: {
  scrollTop: number;
  viewportHeight: number;
  scrollHeight: number;
  items: FeedMessageBounds[];
}): FeedNavState {
  const { scrollTop, viewportHeight, scrollHeight, items } = params;
  const distanceFromBottom = scrollHeight - viewportHeight - scrollTop;
  const canJumpBottom = distanceFromBottom > BOTTOM_TOLERANCE;
  const prevIndex = findPrevMessageIndex(scrollTop, items);
  const nextIndex = findNextMessageIndex(scrollTop, viewportHeight, scrollHeight, items);
  const nextGoesToBottom = nextIndex === null && canJumpBottom && items.length > 0;

  return {
    prevIndex,
    nextIndex,
    nextGoesToBottom,
    canStepPrev: prevIndex !== null,
    canStepNext: nextIndex !== null || nextGoesToBottom,
    canJumpBottom,
  };
}
