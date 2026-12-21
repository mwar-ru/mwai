import { useCallback, useRef } from 'react';
import type React from 'react';

export interface BackdropCloseTracker {
  pointerStartedOnBackdrop: boolean;
}

export function createBackdropCloseTracker(): BackdropCloseTracker {
  return { pointerStartedOnBackdrop: false };
}

/**
 * Pure state machine for safe modal backdrop dismissal:
 * only closes when BOTH pointerdown started directly on the backdrop element
 * AND the final click ends directly on the backdrop element.
 * Dragging text selection from inside the modal out onto the backdrop will NOT close it.
 */
export function handleBackdropPointerDown(
  tracker: BackdropCloseTracker,
  isDirectBackdropTarget: boolean,
  button = 0,
): void {
  tracker.pointerStartedOnBackdrop = button === 0 && isDirectBackdropTarget;
}

export function shouldCloseOnBackdropClick(
  tracker: BackdropCloseTracker,
  isDirectBackdropTarget: boolean,
): boolean {
  const shouldClose = tracker.pointerStartedOnBackdrop && isDirectBackdropTarget;
  tracker.pointerStartedOnBackdrop = false;
  return shouldClose;
}

export function resetBackdropTracker(tracker: BackdropCloseTracker): void {
  tracker.pointerStartedOnBackdrop = false;
}

/**
 * React hook returning `onPointerDown` and `onClick` handlers for a modal backdrop.
 * Attach both to the backdrop overlay `div`.
 */
export function useSafeBackdropClose(onClose: () => void) {
  const trackerRef = useRef<BackdropCloseTracker>(createBackdropCloseTracker());

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    handleBackdropPointerDown(trackerRef.current, e.target === e.currentTarget, e.button);
  }, []);

  const onClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (shouldCloseOnBackdropClick(trackerRef.current, e.target === e.currentTarget)) {
        onClose();
      }
    },
    [onClose],
  );

  return { onPointerDown, onClick };
}
