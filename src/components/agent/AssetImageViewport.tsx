import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  clampPreviewZoom,
  computeFitZoom,
  computePinchTransform,
  computeWheelNextZoom,
  computeZoomAtPoint,
  MAX_PREVIEW_ZOOM,
  MIN_PREVIEW_ZOOM,
  type PreviewTransformState,
} from '../../core/assetPreview';

interface AssetImageViewportProps {
  src: string;
  alt: string;
  testId: string;
  onNaturalDimensions?: (dims: { w: number; h: number }) => void;
  onImageError?: () => void;
}

interface PointerPoint {
  x: number;
  y: number;
}

export function AssetImageViewport({
  src,
  alt,
  testId,
  onNaturalDimensions,
  onImageError,
}: AssetImageViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [transform, setTransform] = useState<PreviewTransformState>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });
  const transformRef = useRef<PreviewTransformState>(transform);
  transformRef.current = transform;

  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);
  const [viewportBox, setViewportBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isFitMode, setIsFitMode] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const naturalDimsRef = useRef<{ w: number; h: number } | null>(null);
  naturalDimsRef.current = naturalDims;
  const userAdjustedZoomRef = useRef(false);

  const activePointersRef = useRef<Map<number, PointerPoint>>(new Map());
  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const pinchStartRef = useRef<{
    startState: PreviewTransformState;
    startDistance: number;
    startMidOffsetX: number;
    startMidOffsetY: number;
  } | null>(null);

  const fitToViewport = useCallback(
    (dims?: { w: number; h: number } | null) => {
      const box = containerRef.current?.getBoundingClientRect();
      const targetDims = dims ?? naturalDimsRef.current;
      userAdjustedZoomRef.current = false;
      setIsFitMode(true);
      if (box && box.width > 8 && box.height > 8 && targetDims && targetDims.w > 0 && targetDims.h > 0) {
        const fit = computeFitZoom(box.width, box.height, targetDims.w, targetDims.h, 12);
        setTransform({ zoom: fit, panX: 0, panY: 0 });
      } else {
        setTransform({ zoom: 1, panX: 0, panY: 0 });
      }
    },
    [],
  );

  // Reset transform whenever asset source changes
  useEffect(() => {
    setNaturalDims(null);
    naturalDimsRef.current = null;
    userAdjustedZoomRef.current = false;
    setIsFitMode(true);
    setTransform({ zoom: 1, panX: 0, panY: 0 });
    activePointersRef.current.clear();
    dragStartRef.current = null;
    pinchStartRef.current = null;
    setIsDragging(false);
  }, [src]);

  // Refit image smoothly when split-pane container resizes (unless user zoomed manually)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setViewportBox({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
      if (!userAdjustedZoomRef.current && naturalDimsRef.current) {
        fitToViewport(naturalDimsRef.current);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToViewport]);

  // Non-passive wheel listener so Ctrl+Wheel / trackpad pinch zooms the preview without zooming the whole window
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      userAdjustedZoomRef.current = true;
      setIsFitMode(false);
      const rect = el.getBoundingClientRect();
      const focalX = e.clientX - (rect.left + rect.width / 2);
      const focalY = e.clientY - (rect.top + rect.height / 2);
      const nextZoom = computeWheelNextZoom(transformRef.current.zoom, e.deltaY);
      setTransform((cur) => computeZoomAtPoint(cur, nextZoom, focalX, focalY));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const getTwoPointerGeometry = () => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy);
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const rect = containerRef.current?.getBoundingClientRect();
    const midOffsetX = rect ? midX - (rect.left + rect.width / 2) : 0;
    const midOffsetY = rect ? midY - (rect.top + rect.height / 2) : 0;
    return { distance, midOffsetX, midOffsetY };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events in tests
    }
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      dragStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: transformRef.current.panX,
        startPanY: transformRef.current.panY,
      };
      pinchStartRef.current = null;
      setIsDragging(true);
    } else if (activePointersRef.current.size >= 2) {
      dragStartRef.current = null;
      const geom = getTwoPointerGeometry();
      if (geom) {
        pinchStartRef.current = {
          startState: transformRef.current,
          startDistance: Math.max(2, geom.distance),
          startMidOffsetX: geom.midOffsetX,
          startMidOffsetY: geom.midOffsetY,
        };
      }
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      activePointersRef.current.delete(e.pointerId);
      dragStartRef.current = null;
      pinchStartRef.current = null;
      setIsDragging(false);
      return;
    }
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
      const geom = getTwoPointerGeometry();
      if (!geom) return;
      userAdjustedZoomRef.current = true;
      setIsFitMode(false);
      const next = computePinchTransform({
        startState: pinchStartRef.current.startState,
        startDistance: pinchStartRef.current.startDistance,
        currentDistance: geom.distance,
        startMidOffsetX: pinchStartRef.current.startMidOffsetX,
        startMidOffsetY: pinchStartRef.current.startMidOffsetY,
        currentMidOffsetX: geom.midOffsetX,
        currentMidOffsetY: geom.midOffsetY,
      });
      setTransform(next);
      return;
    }

    if (dragStartRef.current && dragStartRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragStartRef.current.startX;
      const dy = e.clientY - dragStartRef.current.startY;
      if (Math.hypot(dx, dy) > 2) {
        userAdjustedZoomRef.current = true;
        setIsFitMode(false);
      }
      setTransform((cur) => ({
        ...cur,
        panX: Math.round((dragStartRef.current!.startPanX + dx) * 100) / 100,
        panY: Math.round((dragStartRef.current!.startPanY + dy) * 100) / 100,
      }));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events
    }

    if (activePointersRef.current.size === 1) {
      const [remainingId, pt] = Array.from(activePointersRef.current.entries())[0];
      pinchStartRef.current = null;
      dragStartRef.current = {
        pointerId: remainingId,
        startX: pt.x,
        startY: pt.y,
        startPanX: transformRef.current.panX,
        startPanY: transformRef.current.panY,
      };
      setIsDragging(true);
    } else if (activePointersRef.current.size === 0) {
      dragStartRef.current = null;
      pinchStartRef.current = null;
      setIsDragging(false);
    }
  };

  const zoomPercent = Math.round(transform.zoom * 100);
  const compactToolbar = viewportBox.w > 0 && viewportBox.w < 290;
  const showHint = viewportBox.h >= 145 && viewportBox.w >= 210;

  const stepZoom = (factor: number) => {
    userAdjustedZoomRef.current = true;
    setIsFitMode(false);
    setTransform((cur) => computeZoomAtPoint(cur, clampPreviewZoom(cur.zoom * factor), 0, 0));
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0 gap-1">
      {/* Compact single-line zoom controls bar */}
      <div className="flex shrink-0 flex-nowrap items-center gap-0.5 overflow-hidden rounded-md border border-slate-300/80 bg-slate-100/80 px-1 py-0.5 text-[0.65625rem] dark:border-slate-800 dark:bg-slate-900/75">
        <button
          type="button"
          data-testid="asset-zoom-out"
          onClick={() => stepZoom(0.8)}
          aria-label="Уменьшить масштаб"
          title="Уменьшить масштаб"
          className="shrink-0 rounded p-0.5 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>

        <input
          type="range"
          data-testid="asset-zoom-slider"
          aria-label="Масштаб изображения"
          min={Math.round(MIN_PREVIEW_ZOOM * 100)}
          max={Math.round(MAX_PREVIEW_ZOOM * 100)}
          step={2}
          value={zoomPercent}
          onChange={(e) => {
            const pct = Number(e.target.value);
            if (Number.isFinite(pct)) {
              userAdjustedZoomRef.current = true;
              setIsFitMode(false);
              setTransform((cur) => computeZoomAtPoint(cur, pct / 100, 0, 0));
            }
          }}
          className="h-1.5 min-w-[36px] flex-1 cursor-pointer accent-sky-500"
        />

        <button
          type="button"
          data-testid="asset-zoom-in"
          onClick={() => stepZoom(1.25)}
          aria-label="Увеличить масштаб"
          title="Увеличить масштаб"
          className="shrink-0 rounded p-0.5 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>

        <span
          data-testid="asset-zoom-percent"
          className="w-8 shrink-0 text-right font-mono font-medium text-slate-700 dark:text-slate-200 tabular-nums"
        >
          {zoomPercent}%
        </span>

        <button
          type="button"
          data-testid="asset-zoom-fit"
          aria-pressed={isFitMode}
          onClick={() => fitToViewport()}
          title="Вписать целиком по ширине и высоте (двойной клик)"
          className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1 py-0.5 font-medium transition-colors whitespace-nowrap ${
            isFitMode
              ? 'mwai-accent-soft'
              : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Minimize2 className="h-3 w-3" />
          {!compactToolbar && <span>Вписать</span>}
        </button>

        <button
          type="button"
          data-testid="asset-zoom-actual"
          aria-pressed={!isFitMode && Math.abs(transform.zoom - 1) < 0.01}
          onClick={() => {
            userAdjustedZoomRef.current = true;
            setIsFitMode(false);
            setTransform({ zoom: 1, panX: 0, panY: 0 });
          }}
          title="Масштаб 1:1 (100%)"
          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-300/80 px-1 py-0.5 font-medium text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <Maximize2 className="h-3 w-3" />
          <span>1:1</span>
        </button>
      </div>

      {/* Interactive pan/zoom canvas */}
      <div
        ref={containerRef}
        data-testid="asset-pan-zoom-viewport"
        data-zoom={String(transform.zoom)}
        data-pan-x={String(transform.panX)}
        data-pan-y={String(transform.panY)}
        data-fit-mode={isFitMode ? 'true' : 'false'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDoubleClick={() => fitToViewport()}
        title="Перетаскивайте ЛКМ или пальцем · Ctrl+колёсико или щипок — масштаб · Двойной клик — вписать"
        className={`relative flex flex-1 min-h-0 min-w-0 w-full items-center justify-center overflow-hidden rounded-lg border border-slate-300/80 p-1.5 select-none touch-none dark:border-slate-800 bg-[length:16px_16px] bg-[image:linear-gradient(45deg,rgba(148,163,184,0.16)_25%,transparent_25%,transparent_75%,rgba(148,163,184,0.16)_75%,rgba(148,163,184,0.16)),linear-gradient(45deg,rgba(148,163,184,0.16)_25%,transparent_25%,transparent_75%,rgba(148,163,184,0.16)_75%,rgba(148,163,184,0.16))] bg-[position:0_0,8px_8px] ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          data-testid={testId}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              const dims = { w: img.naturalWidth, h: img.naturalHeight };
              setNaturalDims(dims);
              naturalDimsRef.current = dims;
              onNaturalDimensions?.(dims);
              fitToViewport(dims);
            }
          }}
          onError={() => onImageError?.()}
          style={
            isFitMode
              ? undefined
              : {
                  transform: `translate3d(${transform.panX}px, ${transform.panY}px, 0) scale(${transform.zoom})`,
                  transformOrigin: 'center center',
                }
          }
          className={
            isFitMode
              ? 'max-h-full max-w-full w-auto h-auto object-contain pointer-events-none select-none drop-shadow-sm'
              : 'max-w-none pointer-events-none select-none drop-shadow-sm will-change-transform'
          }
        />

        {showHint && (
          <span className="pointer-events-none absolute bottom-1 right-1.5 rounded bg-slate-900/55 px-1.5 py-0.5 text-[0.6rem] text-slate-200 backdrop-blur-xs">
            ЛКМ — сдвиг · Ctrl+колесо — зум
          </span>
        )}
      </div>
    </div>
  );
}
