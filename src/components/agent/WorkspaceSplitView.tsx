import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FolderOpen,
  GitCommitHorizontal,
  Globe,
  ListChecks,
  MessageSquare,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react';
import { SplitAddBottomIcon, SplitAddRightIcon } from '../ui/SplitPaneIcons';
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
import { PortalPopover } from '../ui/PortalPopover';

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
    let rafId = 0;
    const applyDims = (rawW: number, rawH: number) => {
      const nextW = Math.round(rawW);
      const nextH = Math.round(rawH);
      if (nextW <= 0 || nextH <= 0) return;
      setBounds((prev) => {
        if (Math.abs(prev.w - nextW) < 4 && Math.abs(prev.h - nextH) < 4) {
          return prev;
        }
        return { w: nextW, h: nextH };
      });
    };
    const rect = el.getBoundingClientRect();
    applyDims(rect.width, rect.height);
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width <= 0 || cr.height <= 0) return;
      const { width, height } = cr;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        applyDims(width, height);
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const underLimit = totalLeaves < MAX_SPLIT_LEAVES;
  const canSplitHorizontal =
    underLimit && canSplitPaneInBounds(leaf.panel, 'files', 'horizontal', bounds.w, bounds.h);
  const canSplitVertical =
    underLimit && canSplitPaneInBounds(leaf.panel, 'files', 'vertical', bounds.w, bounds.h);
  const canClose = totalLeaves > 1;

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
  const firstPaneRef = useRef<HTMLDivElement | null>(null);
  const secondPaneRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [containerPx, setContainerPx] = useState<number>(0);
  const isHorizontal = node.direction === 'horizontal';

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    const el = branchRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const syncDim = (rawDim: number) => {
      const next = Math.round(rawDim);
      if (next <= 0) return;
      setContainerPx((prev) => (Math.abs(prev - next) < 4 ? prev : next));
    };
    const rect = el.getBoundingClientRect();
    syncDim(isHorizontal ? rect.width : rect.height);
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr) return;
      const dim = isHorizontal ? cr.width : cr.height;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncDim(dim);
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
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
    const targetEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      targetEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore unsupported capture
    }
    const rect = host.getBoundingClientRect();
    const axisPx = isHorizontal ? rect.width : rect.height;
    if (axisPx <= SPLITTER_SIZE_PX) return;

    onResizeStateChange?.(true);
    document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    let finished = false;
    let rafId = 0;
    let pendingRatio: number | null = null;
    let committedRatio = effectiveRatio;

    const applyDomPreview = (ratio: number) => {
      if (branchRef.current) {
        branchRef.current.dataset.splitRatio = ratio.toFixed(3);
      }
      if (firstPaneRef.current) {
        firstPaneRef.current.style.flex = `0 0 calc((100% - ${SPLITTER_SIZE_PX}px) * ${ratio})`;
      }
      if (secondPaneRef.current) {
        secondPaneRef.current.style.flex = `1 1 calc((100% - ${SPLITTER_SIZE_PX}px) * ${1 - ratio})`;
      }
    };

    const cleanup = () => {
      if (finished) return;
      finished = true;
      dragCleanupRef.current = null;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (pendingRatio !== null) {
        committedRatio = pendingRatio;
        applyDomPreview(committedRatio);
      }
      onResizeStateChange?.(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        targetEl.releasePointerCapture?.(pointerId);
      } catch {
        // ignore if already released
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      if (Math.abs(committedRatio - node.ratio) > 0.0005) {
        onUpdateRatio(node.id, committedRatio);
      }
    };
    dragCleanupRef.current = cleanup;

    const onMove = (me: PointerEvent) => {
      if (me.pointerType === 'mouse' && me.buttons === 0) {
        cleanup();
        return;
      }
      const offsetPx = isHorizontal ? me.clientX - rect.left : me.clientY - rect.top;
      const axisAvail = Math.max(1, axisPx - SPLITTER_SIZE_PX);
      const proposed = (offsetPx - SPLITTER_SIZE_PX / 2) / axisAvail;
      pendingRatio = clampSplitRatioForContainer(node, axisPx, proposed);
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (pendingRatio !== null) {
            committedRatio = pendingRatio;
            applyDomPreview(committedRatio);
          }
        });
      }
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
        ref={firstPaneRef}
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
        ref={secondPaneRef}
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
 * can switch it to any block, split horizontally/vertically, or close it when another pane exists.
 */
export function FeedPaneHeaderBar({
  projectName,
  canSplitHorizontal,
  canSplitVertical,
  canClose = false,
  showReset,
  tierLabel,
  analyticsSlot,
  onSplitHorizontal,
  onSplitVertical,
  onClose,
  onChangePanel,
  onResetLayout,
}: {
  projectName: string;
  canSplitHorizontal: boolean;
  canSplitVertical: boolean;
  canClose?: boolean;
  showReset: boolean;
  tierLabel?: string;
  analyticsSlot?: React.ReactNode;
  onSplitHorizontal: () => void;
  onSplitVertical: () => void;
  onClose?: () => void;
  onChangePanel?: (panel: WorkspacePaneKind) => void;
  onResetLayout?: () => void;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherBtnRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div
      data-testid="feed-split-toolbar"
      className="@container flex h-8 min-h-8 shrink-0 items-center justify-between gap-2 border-b border-slate-300/70 bg-slate-100/55 px-2 text-[0.71875rem] dark:border-slate-800 dark:bg-slate-950/60"
    >
      <div className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
        {onChangePanel ? (
          <>
            <button
              ref={switcherBtnRef}
              type="button"
              data-testid="pane-switcher-feed"
              aria-haspopup="menu"
              aria-expanded={switcherOpen}
              onClick={() => setSwitcherOpen((v) => !v)}
              title="Переключить тип панели в этом блоке"
              className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-slate-200/75 dark:hover:bg-slate-800"
            >
              <MessageSquare className="h-3 w-3 shrink-0 opacity-75" />
              <span className="truncate">Диалог</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
            </button>
            <PortalPopover
              open={switcherOpen}
              anchorEl={switcherBtnRef.current}
              onClose={() => setSwitcherOpen(false)}
              align="left"
              role="menu"
              testId="pane-switcher-menu-feed"
              minWidth={172}
              maxWidth={228}
              className="mwai-popover w-44 rounded-lg border border-slate-300/90 bg-white/98 p-1 text-[0.71875rem] font-normal shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
            >
              {(
                [
                  { id: 'feed', label: 'Диалог', icon: <MessageSquare className="h-3.5 w-3.5" /> },
                  { id: 'files', label: 'Файлы', icon: <FolderOpen className="h-3.5 w-3.5" /> },
                  { id: 'terminal', label: 'PTY (Терминал)', icon: <Terminal className="h-3.5 w-3.5" /> },
                  { id: 'git', label: 'История Git', icon: <GitCommitHorizontal className="h-3.5 w-3.5" /> },
                  { id: 'plan', label: 'План задач', icon: <ListChecks className="h-3.5 w-3.5" /> },
                  { id: 'preview', label: 'HTML-демо', icon: <Globe className="h-3.5 w-3.5" /> },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  data-testid={`pane-switch-feed-to-${item.id}`}
                  onClick={() => {
                    onChangePanel(item.id);
                    setSwitcherOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                    item.id === 'feed'
                      ? 'mwai-accent-soft font-medium'
                      : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.id === 'feed' && <Check className="h-3 w-3" />}
                </button>
              ))}
            </PortalPopover>
            <span className="hidden truncate font-normal text-slate-500 @[560px]:inline dark:text-slate-400">
              · {projectName}
            </span>
          </>
        ) : (
          <span className="truncate">Диалог · {projectName}</span>
        )}
        {tierLabel && (
          <span
            data-testid="workspace-width-tier-chip"
            title="Активный пресет раскладки для текущей ширины рабочей области"
            className="hidden shrink-0 rounded border border-slate-300/75 bg-white/70 px-1 py-0 text-[0.59375rem] font-medium text-slate-500 @[700px]:inline dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400"
          >
            {tierLabel}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {analyticsSlot && (
          <div data-testid="feed-header-analytics" className="shrink-0">
            {analyticsSlot}
          </div>
        )}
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
          <SplitAddRightIcon className="h-3.5 w-3.5" />
          <span className="hidden @[620px]:inline">+ Столбец</span>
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
          <SplitAddBottomIcon className="h-3.5 w-3.5" />
          <span className="hidden @[620px]:inline">+ Строка</span>
        </button>
        {showReset && onResetLayout && (
          <button
            type="button"
            data-testid="reset-workspace-split-btn"
            onClick={onResetLayout}
            title="Сбросить макет блоков для текущей ширины окна к стандартному"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
        {canClose && onClose && (
          <button
            type="button"
            data-testid="close-pane-feed"
            onClick={onClose}
            title="Закрыть блок «Диалог»"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
