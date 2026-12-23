import React, { useEffect, useRef, useState } from 'react';
import { Columns2, RotateCcw, Rows2 } from 'lucide-react';
import {
  canSplitPaneInBounds,
  clampSplitRatioForContainer,
  collectTreeLeaves,
  countTreeLeaves,
  getMinSubtreeSize,
  MAX_SPLIT_LEAVES,
  SPLITTER_SIZE_PX,
  type SplitBranchNode,
  type SplitDirection,
  type SplitLayoutNode,
  type SplitLeafNode,
  type WorkspacePaneKind,
} from '../../core/splitLayout';

export interface WorkspacePaneRenderContext {
  leaf: SplitLeafNode;
  canClose: boolean;
  canSplitHorizontal: boolean;
  canSplitVertical: boolean;
  paneWidth: number;
  paneHeight: number;
  onSplit: (direction: SplitDirection, newPanel?: WorkspacePaneKind) => void;
  onClose: () => void;
  onChangePanel: (panel: WorkspacePaneKind) => void;
}

interface WorkspaceSplitViewProps {
  tree: SplitLayoutNode;
  onSplitPane: (leafId: string, direction: SplitDirection, newPanel?: WorkspacePaneKind) => void;
  onClosePane: (leafId: string) => void;
  onChangePanePanel: (leafId: string, panel: WorkspacePaneKind) => void;
  onUpdateRatio: (splitId: string, nextRatio: number) => void;
  onResizeStateChange?: (resizing: boolean) => void;
  renderPane: (ctx: WorkspacePaneRenderContext) => React.ReactNode;
}

function SplitLeafContainer({
  leaf,
  totalLeaves,
  feedCount,
  onSplitPane,
  onClosePane,
  onChangePanePanel,
  renderPane,
}: {
  leaf: SplitLeafNode;
  totalLeaves: number;
  feedCount: number;
  onSplitPane: (leafId: string, direction: SplitDirection, newPanel?: WorkspacePaneKind) => void;
  onClosePane: (leafId: string) => void;
  onChangePanePanel: (leafId: string, panel: WorkspacePaneKind) => void;
  renderPane: (ctx: WorkspacePaneRenderContext) => React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [bounds, setBounds] = useState<{ w: number; h: number }>({ w: 640, h: 480 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBounds({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setBounds({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const underLimit = totalLeaves < MAX_SPLIT_LEAVES;
  const canSplitHorizontal =
    underLimit && canSplitPaneInBounds(leaf.panel, 'files', 'horizontal', bounds.w, bounds.h);
  const canSplitVertical =
    underLimit && canSplitPaneInBounds(leaf.panel, 'files', 'vertical', bounds.w, bounds.h);
  const canClose = totalLeaves > 1 && (leaf.panel !== 'feed' || feedCount > 1);

  return (
    <div
      ref={containerRef}
      data-testid={`split-leaf-${leaf.panel}`}
      data-split-leaf-id={leaf.id}
      data-split-pane-kind={leaf.panel}
      className="flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden"
    >
      {renderPane({
        leaf,
        canClose,
        canSplitHorizontal,
        canSplitVertical,
        paneWidth: bounds.w,
        paneHeight: bounds.h,
        onSplit: (dir, newPanel) => onSplitPane(leaf.id, dir, newPanel),
        onClose: () => onClosePane(leaf.id),
        onChangePanel: (panel) => onChangePanePanel(leaf.id, panel),
      })}
    </div>
  );
}

function SplitBranchContainer({
  node,
  totalLeaves,
  feedCount,
  onSplitPane,
  onClosePane,
  onChangePanePanel,
  onUpdateRatio,
  onResizeStateChange,
  renderPane,
}: {
  node: SplitBranchNode;
  totalLeaves: number;
  feedCount: number;
  onSplitPane: (leafId: string, direction: SplitDirection, newPanel?: WorkspacePaneKind) => void;
  onClosePane: (leafId: string) => void;
  onChangePanePanel: (leafId: string, panel: WorkspacePaneKind) => void;
  onUpdateRatio: (splitId: string, nextRatio: number) => void;
  onResizeStateChange?: (resizing: boolean) => void;
  renderPane: (ctx: WorkspacePaneRenderContext) => React.ReactNode;
}) {
  const branchRef = useRef<HTMLDivElement | null>(null);
  const [containerPx, setContainerPx] = useState<number>(0);
  const isHorizontal = node.direction === 'horizontal';

  useEffect(() => {
    const el = branchRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      const dim = isHorizontal ? rect.width : rect.height;
      if (dim > 0) setContainerPx(Math.round(dim));
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const dim = isHorizontal ? rect.width : rect.height;
      if (dim > 0) setContainerPx(Math.round(dim));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isHorizontal]);

  const effectiveRatio =
    containerPx > 0
      ? clampSplitRatioForContainer(node, containerPx, node.ratio)
      : Math.max(0.15, Math.min(0.85, node.ratio));

  const firstMin = getMinSubtreeSize(node.first);
  const secondMin = getMinSubtreeSize(node.second);
  const availablePx = Math.max(0, containerPx - SPLITTER_SIZE_PX);
  const firstMinAxis = isHorizontal ? firstMin.width : firstMin.height;
  const secondMinAxis = isHorizontal ? secondMin.width : secondMin.height;
  const totalMinAxis = Math.max(1, firstMinAxis + secondMinAxis);
  const resolvedFirstMinPx =
    availablePx === 0 || availablePx >= totalMinAxis
      ? firstMinAxis
      : Math.max(120, Math.floor((availablePx * firstMinAxis) / totalMinAxis));
  const resolvedSecondMinPx =
    availablePx === 0 || availablePx >= totalMinAxis
      ? secondMinAxis
      : Math.max(100, Math.floor((availablePx * secondMinAxis) / totalMinAxis));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const host = branchRef.current;
    if (!host) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = host.getBoundingClientRect();
    const axisPx = isHorizontal ? rect.width : rect.height;
    if (axisPx <= SPLITTER_SIZE_PX) return;

    onResizeStateChange?.(true);
    document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      onResizeStateChange?.(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
    };

    const onMove = (me: PointerEvent) => {
      if (me.pointerType === 'mouse' && me.buttons === 0) {
        cleanup();
        return;
      }
      const offsetPx = isHorizontal ? me.clientX - rect.left : me.clientY - rect.top;
      const availablePx = Math.max(1, axisPx - SPLITTER_SIZE_PX);
      const proposed = (offsetPx - SPLITTER_SIZE_PX / 2) / availablePx;
      const clamped = clampSplitRatioForContainer(node, axisPx, proposed);
      onUpdateRatio(node.id, clamped);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  const handleResetRatio = () => {
    const host = branchRef.current;
    const axisPx = host
      ? isHorizontal
        ? host.getBoundingClientRect().width
        : host.getBoundingClientRect().height
      : containerPx;
    const target = axisPx > 0 ? clampSplitRatioForContainer(node, axisPx, 0.5) : 0.5;
    onUpdateRatio(node.id, target);
  };

  const firstBasis = `calc((100% - ${SPLITTER_SIZE_PX}px) * ${effectiveRatio})`;
  const secondBasis = `calc((100% - ${SPLITTER_SIZE_PX}px) * ${1 - effectiveRatio})`;

  return (
    <div
      ref={branchRef}
      data-testid={`split-branch-${node.direction}`}
      data-split-id={node.id}
      data-split-ratio={effectiveRatio.toFixed(3)}
      className={`flex h-full w-full min-h-0 min-w-0 overflow-hidden ${
        isHorizontal ? 'flex-row' : 'flex-col'
      }`}
    >
      <div
        style={
          isHorizontal
            ? {
                flex: `0 0 ${firstBasis}`,
                minWidth: `${resolvedFirstMinPx}px`,
              }
            : {
                flex: `0 0 ${firstBasis}`,
                minHeight: `${resolvedFirstMinPx}px`,
              }
        }
        className="flex min-h-0 min-w-0 overflow-hidden"
      >
        <SplitNodeView
          node={node.first}
          totalLeaves={totalLeaves}
          feedCount={feedCount}
          onSplitPane={onSplitPane}
          onClosePane={onClosePane}
          onChangePanePanel={onChangePanePanel}
          onUpdateRatio={onUpdateRatio}
          onResizeStateChange={onResizeStateChange}
          renderPane={renderPane}
        />
      </div>

      <div
        role="separator"
        aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
        aria-label={isHorizontal ? 'Изменить ширину блоков' : 'Изменить высоту блоков'}
        data-testid={`split-divider-${node.direction}`}
        data-split-divider-id={node.id}
        onPointerDown={handlePointerDown}
        onDoubleClick={handleResetRatio}
        title={
          isHorizontal
            ? 'Потяните для изменения ширины (двойной клик — 50/50)'
            : 'Потяните для изменения высоты (двойной клик — 50/50)'
        }
        style={
          isHorizontal
            ? { width: `${SPLITTER_SIZE_PX}px` }
            : { height: `${SPLITTER_SIZE_PX}px` }
        }
        className={`group relative z-20 flex shrink-0 touch-none select-none items-center justify-center bg-slate-300/65 transition-colors hover:bg-sky-500/35 active:bg-sky-500/55 dark:bg-slate-800/85 ${
          isHorizontal ? 'h-full cursor-col-resize' : 'w-full cursor-row-resize'
        }`}
      >
        <span
          className={`rounded-full bg-slate-500/45 transition-colors group-hover:bg-sky-400 group-active:bg-sky-300 ${
            isHorizontal ? 'h-9 w-0.5' : 'h-0.5 w-9'
          }`}
        />
      </div>

      <div
        style={
          isHorizontal
            ? {
                flex: `1 1 ${secondBasis}`,
                minWidth: `${resolvedSecondMinPx}px`,
              }
            : {
                flex: `1 1 ${secondBasis}`,
                minHeight: `${resolvedSecondMinPx}px`,
              }
        }
        className="flex min-h-0 min-w-0 overflow-hidden"
      >
        <SplitNodeView
          node={node.second}
          totalLeaves={totalLeaves}
          feedCount={feedCount}
          onSplitPane={onSplitPane}
          onClosePane={onClosePane}
          onChangePanePanel={onChangePanePanel}
          onUpdateRatio={onUpdateRatio}
          onResizeStateChange={onResizeStateChange}
          renderPane={renderPane}
        />
      </div>
    </div>
  );
}

function SplitNodeView({
  node,
  totalLeaves,
  feedCount,
  onSplitPane,
  onClosePane,
  onChangePanePanel,
  onUpdateRatio,
  onResizeStateChange,
  renderPane,
}: {
  node: SplitLayoutNode;
  totalLeaves: number;
  feedCount: number;
  onSplitPane: (leafId: string, direction: SplitDirection, newPanel?: WorkspacePaneKind) => void;
  onClosePane: (leafId: string) => void;
  onChangePanePanel: (leafId: string, panel: WorkspacePaneKind) => void;
  onUpdateRatio: (splitId: string, nextRatio: number) => void;
  onResizeStateChange?: (resizing: boolean) => void;
  renderPane: (ctx: WorkspacePaneRenderContext) => React.ReactNode;
}) {
  if (node.type === 'leaf') {
    return (
      <SplitLeafContainer
        leaf={node}
        totalLeaves={totalLeaves}
        feedCount={feedCount}
        onSplitPane={onSplitPane}
        onClosePane={onClosePane}
        onChangePanePanel={onChangePanePanel}
        renderPane={renderPane}
      />
    );
  }
  return (
    <SplitBranchContainer
      node={node}
      totalLeaves={totalLeaves}
      feedCount={feedCount}
      onSplitPane={onSplitPane}
      onClosePane={onClosePane}
      onChangePanePanel={onChangePanePanel}
      onUpdateRatio={onUpdateRatio}
      onResizeStateChange={onResizeStateChange}
      renderPane={renderPane}
    />
  );
}

export function WorkspaceSplitView({
  tree,
  onSplitPane,
  onClosePane,
  onChangePanePanel,
  onUpdateRatio,
  onResizeStateChange,
  renderPane,
}: WorkspaceSplitViewProps) {
  const leaves = collectTreeLeaves(tree);
  const totalLeaves = countTreeLeaves(tree);
  const feedCount = leaves.filter((l) => l.panel === 'feed').length;

  return (
    <div
      data-testid="workspace-split-view"
      data-split-leaf-count={totalLeaves}
      className="flex h-full w-full flex-1 min-h-0 min-w-0 overflow-hidden"
    >
      <SplitNodeView
        node={tree}
        totalLeaves={totalLeaves}
        feedCount={feedCount}
        onSplitPane={onSplitPane}
        onClosePane={onClosePane}
        onChangePanePanel={onChangePanePanel}
        onUpdateRatio={onUpdateRatio}
        onResizeStateChange={onResizeStateChange}
        renderPane={renderPane}
      />
    </div>
  );
}

/**
 * Slim DevTools-style pane header for the main Agent dialog feed so the user
 * can split the dialog pane itself horizontally (+ Столбец) or vertically (+ Строка)
 * into arbitrary multi-row / multi-column workspaces.
 */
export function FeedPaneHeaderBar({
  projectName,
  canSplitHorizontal,
  canSplitVertical,
  showReset,
  onSplitHorizontal,
  onSplitVertical,
  onResetLayout,
}: {
  projectName: string;
  canSplitHorizontal: boolean;
  canSplitVertical: boolean;
  showReset: boolean;
  onSplitHorizontal: () => void;
  onSplitVertical: () => void;
  onResetLayout?: () => void;
}) {
  return (
    <div
      data-testid="feed-split-toolbar"
      className="flex h-8 min-h-8 shrink-0 items-center justify-between gap-2 border-b border-slate-300/70 bg-slate-100/55 px-2.5 text-[0.71875rem] dark:border-slate-800 dark:bg-slate-950/60"
    >
      <div className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
        <span className="truncate">Диалог · {projectName}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-testid="split-pane-horizontal-feed"
          disabled={!canSplitHorizontal}
          onClick={onSplitHorizontal}
          title={
            canSplitHorizontal
              ? 'Разделить этот блок по горизонтали (добавить столбец справа)'
              : 'Достигнут минимальный порог ширины блока'
          }
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Columns2 className="h-3 w-3" />
          <span className="hidden sm:inline">+ Столбец</span>
        </button>
        <button
          type="button"
          data-testid="split-pane-vertical-feed"
          disabled={!canSplitVertical}
          onClick={onSplitVertical}
          title={
            canSplitVertical
              ? 'Разделить этот блок по вертикали (добавить строку снизу)'
              : 'Достигнут минимальный порог высоты блока'
          }
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Rows2 className="h-3 w-3" />
          <span className="hidden sm:inline">+ Строка</span>
        </button>
        {showReset && onResetLayout && (
          <button
            type="button"
            data-testid="reset-workspace-split-btn"
            onClick={onResetLayout}
            title="Сбросить макет блоков к стандартному"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
