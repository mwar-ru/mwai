import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { computePopoverPosition, getVisualViewportBounds } from '../../core/viewport';

interface PortalPopoverProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  align?: 'left' | 'right';
  preferredPlacement?: 'bottom' | 'top';
  gap?: number;
  minWidth?: number;
  maxWidth?: number;
  className?: string;
  role?: string;
  ariaLabel?: string;
  testId?: string;
  children: React.ReactNode;
}

/**
 * Renders a dropdown / popover directly into `document.body` at z-[9990] with
 * live `visualViewport` clamping so menus never get clipped by pane `overflow-hidden`
 * or buried behind adjacent split blocks.
 */
export function PortalPopover({
  open,
  anchorEl,
  onClose,
  align = 'right',
  preferredPlacement = 'bottom',
  gap = 4,
  minWidth = 180,
  maxWidth = 380,
  className = '',
  role = 'menu',
  ariaLabel,
  testId,
  children,
}: PortalPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    maxHeight: number;
    ready: boolean;
  }>({
    left: 0,
    top: 0,
    maxHeight: 360,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open || !anchorEl) return;

    const update = () => {
      if (!anchorEl.isConnected) {
        onClose();
        return;
      }
      const anchorRect = anchorEl.getBoundingClientRect();
      const viewport = getVisualViewportBounds();

      const measuredW = popoverRef.current?.offsetWidth || minWidth;
      const measuredH = popoverRef.current?.scrollHeight || 260;
      const effectiveW = Math.min(
        Math.max(measuredW, minWidth),
        Math.min(maxWidth, viewport.width - 16),
      );

      const pos = computePopoverPosition({
        anchor: {
          top: anchorRect.top,
          bottom: anchorRect.bottom,
          left: anchorRect.left,
          right: anchorRect.right,
          width: anchorRect.width,
          height: anchorRect.height,
        },
        viewport,
        menuWidth: effectiveW,
        menuHeight: Math.min(measuredH, 460),
        preferredAlign: align,
        preferredPlacement,
        gap,
        padding: 8,
      });

      setCoords({
        left: Math.round(pos.left),
        top: Math.round(pos.top),
        maxHeight: Math.max(120, Math.round(pos.maxHeight)),
        ready: true,
      });
    };

    update();
    const raf = window.requestAnimationFrame(update);
    const vv = window.visualViewport;
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, [open, anchorEl, align, preferredPlacement, gap, minWidth, maxWidth, onClose]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !anchorEl || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={popoverRef}
      role={role}
      aria-label={ariaLabel}
      data-testid={testId}
      data-portal-popover="true"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        maxHeight: `${coords.maxHeight}px`,
        maxWidth: `min(${maxWidth}px, calc(100vw - 16px))`,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      className={`fixed z-[9990] overflow-y-auto overscroll-contain ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
