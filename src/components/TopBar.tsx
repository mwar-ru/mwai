import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Bot,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  GripVertical,
  LayoutGrid,
  ListChecks,
  Menu,
  MessageSquare,
  MoveLeft,
  MoveRight,
  Pin,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Terminal,
} from 'lucide-react';
import type { AgentPolicy, AppMode, ProjectSession } from '../types/mwai';
import { summarizePlanProgress } from '../core/agentPlan';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  type AgentDesktopPanels,
  type AgentPanelKey,
  type AgentSidePanelTab,
  type GridRowCount,
} from '../core/uiLayout';
import { useContextMenuBinder, type ContextMenuItem } from './ui/ContextMenu';

export interface TopBarAgentControls {
  project: ProjectSession;
  sideTab: AgentSidePanelTab;
  isWideMultiColumn: boolean;
  desktopPanels?: AgentDesktopPanels;
  panelOrder?: AgentPanelKey[];
  pinnedFiles: boolean;
  showGrid2x2Control?: boolean;
  isGrid2x2Forced?: boolean;
  gridRowCount?: GridRowCount;
  onChangeGridRowCount?: (rows: GridRowCount) => void;
  onChangePolicy: (policy: AgentPolicy) => void;
  onChangeSideTab: (tab: AgentSidePanelTab) => void;
  onToggleDesktopPanel?: (panel: keyof AgentDesktopPanels) => void;
  onReorderPanel?: (from: AgentPanelKey, to: AgentPanelKey) => void;
  onTogglePinFiles: () => void;
}

export interface TopBarChatInfo {
  title: string;
  messageCount: number;
  hasSystemPrompt: boolean;
}

interface TopBarProps {
  mode: AppMode;
  activeRequestCount: number;
  keepAwakeActive: boolean;
  remoteConnectedHost: string | null;
  remoteSyncSummary?: string | null;
  remoteSyncing?: boolean;
  availableUpdateVersion: string | null;
  analyticsSlot?: React.ReactNode;
  chatInfo?: TopBarChatInfo;
  agentControls?: TopBarAgentControls;
  searchActive?: boolean;
  searchTitle?: string;
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
  showSidebarToggleOnDesktop?: boolean;
  onTriggerSearch?: () => void;
  onChangeMode: (mode: AppMode) => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onSyncRemote?: () => void;
  onDisconnectRemote: () => void;
}

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"], [role="switch"]';

export function TopBar({
  mode,
  activeRequestCount,
  keepAwakeActive,
  remoteConnectedHost,
  remoteSyncSummary,
  remoteSyncing,
  availableUpdateVersion,
  analyticsSlot,
  chatInfo,
  agentControls,
  searchActive = false,
  searchTitle = 'Поиск (Ctrl+F)',
  drawerOpen,
  onDrawerOpenChange,
  showSidebarToggleOnDesktop = false,
  onTriggerSearch,
  onChangeMode,
  onToggleSidebar,
  onOpenSettings,
  onOpenUpdates,
  onSyncRemote,
  onDisconnectRemote,
}: TopBarProps) {
  const headerRef = useRef<HTMLElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const justSwipedRef = useRef(false);
  const [headerWidth, setHeaderWidth] = useState(1280);
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);

  const [draggedTab, setDraggedTab] = useState<AgentPanelKey | null>(null);
  const [dragOverTab, setDragOverTab] = useState<AgentPanelKey | null>(null);
  const dragBtnRefs = useRef<Partial<Record<AgentPanelKey, HTMLButtonElement | null>>>({});
  const justDraggedRef = useRef(false);
  const bindContextMenu = useContextMenuBinder();

  const isDrawerOpen = drawerOpen !== undefined ? drawerOpen : internalDrawerOpen;
  const setDrawerOpenSafe = (next: boolean) => {
    if (onDrawerOpenChange) onDrawerOpenChange(next);
    else setInternalDrawerOpen(next);
  };

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setHeaderWidth(Math.round(w));
    };
    updateWidth();
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) setHeaderWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const panelOrder = agentControls?.panelOrder ?? DEFAULT_AGENT_PANEL_ORDER;
  const planSummary = useMemo(
    () => (agentControls ? summarizePlanProgress(agentControls.project.plan) : { done: 0, total: 0 }),
    [agentControls],
  );
  const filesActive = agentControls
    ? agentControls.isWideMultiColumn
      ? Boolean(agentControls.desktopPanels?.files)
      : agentControls.sideTab === 'files'
    : false;
  const activeByKey: Record<AgentPanelKey, boolean> = agentControls
    ? {
        plan: agentControls.isWideMultiColumn
          ? Boolean(agentControls.desktopPanels?.plan)
          : agentControls.sideTab === 'plan',
        files: filesActive,
        terminal: agentControls.isWideMultiColumn
          ? Boolean(agentControls.desktopPanels?.terminal)
          : agentControls.sideTab === 'terminal',
        preview: agentControls.isWideMultiColumn
          ? Boolean(agentControls.desktopPanels?.preview)
          : agentControls.sideTab === 'preview',
      }
    : { plan: false, files: false, terminal: false, preview: false };

  // Responsive single-row collapse thresholds — context % ALWAYS stays visible
  const showWordmarkInline = headerWidth >= 430;
  const showTitleInline = headerWidth >= 520;
  const showPolicyInline = mode === 'agent' && Boolean(agentControls) && headerWidth >= 820;
  const showPanelsInline = mode === 'agent' && Boolean(agentControls) && headerWidth >= 1080;
  const showPanelLabelsInline = headerWidth >= 1380;
  const showRowsInline =
    mode === 'agent' &&
    Boolean(agentControls?.showGrid2x2Control && agentControls?.onChangeGridRowCount) &&
    headerWidth >= 1220;
  const showPinInline = mode === 'agent' && filesActive && headerWidth >= 1260;
  const showAnalyticsInline = Boolean(analyticsSlot);

  const hasDrawerContent =
    (mode === 'chat' && Boolean(chatInfo) && !showTitleInline) ||
    (mode === 'agent' &&
      Boolean(agentControls) &&
      (!showPolicyInline ||
        !showPanelsInline ||
        (Boolean(agentControls?.showGrid2x2Control) && !showRowsInline) ||
        (filesActive && !showPinInline) ||
        !showTitleInline ||
        Boolean(
          agentControls?.project.gitBranch ||
            agentControls?.project.hasAgentsMd ||
            agentControls?.project.trustedAutoRelease,
        )));

  useEffect(() => {
    if (!hasDrawerContent && isDrawerOpen) {
      setDrawerOpenSafe(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDrawerContent]);

  const handlePanelPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    panelKey: AgentPanelKey,
  ) => {
    const onReorderPanel = agentControls?.onReorderPanel;
    if (!onReorderPanel || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let currentOver: AgentPanelKey | null = null;

    const findHoverTarget = (clientX: number, clientY: number): AgentPanelKey | null => {
      for (const candidate of panelOrder) {
        if (candidate === panelKey) continue;
        const el = dragBtnRefs.current[candidate];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left - 6 &&
          clientX <= rect.right + 6 &&
          clientY >= rect.top - 14 &&
          clientY <= rect.bottom + 14
        ) {
          return candidate;
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) >= 6) {
        dragging = true;
        setDraggedTab(panelKey);
      }
      if (!dragging) return;
      ev.preventDefault();
      const target = findHoverTarget(ev.clientX, ev.clientY);
      if (target !== currentOver) {
        currentOver = target;
        setDragOverTab(target);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onUp = () => {
      cleanup();
      if (dragging) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);
        if (currentOver && currentOver !== panelKey) {
          onReorderPanel(panelKey, currentOver);
        }
      }
      setDraggedTab(null);
      setDragOverTab(null);
    };

    const onCancel = () => {
      cleanup();
      setDraggedTab(null);
      setDragOverTab(null);
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!hasDrawerContent) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    swipeStartYRef.current = e.clientY;
    swipeStartXRef.current = e.clientX;
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (swipeStartYRef.current === null || swipeStartXRef.current === null) return;
    const dy = e.clientY - swipeStartYRef.current;
    const dx = Math.abs(e.clientX - swipeStartXRef.current);
    swipeStartYRef.current = null;
    swipeStartXRef.current = null;
    if (Math.abs(dy) >= 24 && Math.abs(dy) > dx) {
      justSwipedRef.current = true;
      window.setTimeout(() => {
        justSwipedRef.current = false;
      }, 120);
      if (dy >= 24 && !isDrawerOpen) setDrawerOpenSafe(true);
      if (dy <= -24 && isDrawerOpen) setDrawerOpenSafe(false);
    }
  };

  const handleHeaderClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!hasDrawerContent || justSwipedRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    setDrawerOpenSafe(!isDrawerOpen);
  };

  const handleDrawerSwipeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    swipeStartYRef.current = e.clientY;
    swipeStartXRef.current = e.clientX;
  };

  const handleDrawerSwipeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeStartYRef.current === null || swipeStartXRef.current === null) return;
    const dy = e.clientY - swipeStartYRef.current;
    const dx = Math.abs(e.clientX - swipeStartXRef.current);
    swipeStartYRef.current = null;
    swipeStartXRef.current = null;
    if (dy <= -28 && Math.abs(dy) > dx) {
      setDrawerOpenSafe(false);
    }
  };

  const renderPolicyControl = (compact: boolean) => {
    if (!agentControls) return null;
    return (
      <div
        role="group"
        aria-label="Политика режима Агент"
        className={`flex shrink-0 items-center gap-0.5 rounded-md bg-slate-200/80 p-0.5 dark:bg-slate-900 ${
          compact ? '' : 'w-full justify-between'
        }`}
      >
        {(['auto', 'plan', 'build', 'watch'] as AgentPolicy[]).map((pol) => (
          <button
            key={pol}
            type="button"
            data-testid={`agent-policy-${pol}`}
            onClick={() => agentControls.onChangePolicy(pol)}
            aria-pressed={agentControls.project.policy === pol}
            className={`rounded font-medium capitalize transition-colors whitespace-nowrap ${
              compact
                ? 'px-1.5 py-0.5 text-[0.6875rem]'
                : 'flex-1 px-2 py-1.5 text-xs'
            } ${
              agentControls.project.policy === pol
                ? pol === 'plan'
                  ? 'bg-amber-500 text-slate-950'
                  : pol === 'watch'
                    ? 'bg-teal-600 text-white'
                    : 'mwai-accent-soft shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {pol === 'watch' ? 'Watch' : pol}
          </button>
        ))}
      </div>
    );
  };

  const renderPanelToggles = (inDrawer: boolean) => {
    if (!agentControls) return null;
    return panelOrder.map((panelKey, idx) => {
      const isActive = activeByKey[panelKey];
      const isDropTarget =
        !inDrawer && draggedTab !== null && draggedTab !== panelKey && dragOverTab === panelKey;
      const meta =
        panelKey === 'plan'
          ? { icon: <ListChecks className="h-3.5 w-3.5" />, label: 'План' }
          : panelKey === 'files'
            ? { icon: <FolderOpen className="h-3.5 w-3.5" />, label: 'Файлы' }
            : panelKey === 'terminal'
              ? { icon: <Terminal className="h-3.5 w-3.5" />, label: 'PTY' }
              : { icon: <Globe className="h-3.5 w-3.5" />, label: 'Демо' };
      const panelMenu =
        !inDrawer && agentControls.onReorderPanel
          ? bindContextMenu(() => {
              const items: ContextMenuItem[] = [];
              if (idx > 0) {
                items.push({
                  id: `panel-move-left-${panelKey}`,
                  label: 'Сдвинуть столбец влево',
                  icon: <MoveLeft className="h-3.5 w-3.5" />,
                  onSelect: () => agentControls.onReorderPanel?.(panelKey, panelOrder[idx - 1]),
                });
              }
              if (idx < panelOrder.length - 1) {
                items.push({
                  id: `panel-move-right-${panelKey}`,
                  label: 'Сдвинуть столбец вправо',
                  icon: <MoveRight className="h-3.5 w-3.5" />,
                  onSelect: () => agentControls.onReorderPanel?.(panelKey, panelOrder[idx + 1]),
                });
              }
              return { title: `Столбец «${meta.label}»`, items };
            })
          : {};
      return (
        <button
          key={panelKey}
          ref={
            inDrawer
              ? undefined
              : (el) => {
                  dragBtnRefs.current[panelKey] = el;
                }
          }
          type="button"
          onPointerDown={inDrawer ? undefined : (e) => handlePanelPointerDown(e, panelKey)}
          {...panelMenu}
          onClick={() => {
            if (!inDrawer && justDraggedRef.current) return;
            if (agentControls.isWideMultiColumn && agentControls.onToggleDesktopPanel) {
              agentControls.onToggleDesktopPanel(panelKey);
            } else {
              agentControls.onChangeSideTab(agentControls.sideTab === panelKey ? 'none' : panelKey);
            }
            if (inDrawer && !agentControls.isWideMultiColumn) {
              setDrawerOpenSafe(false);
            }
          }}
          aria-pressed={isActive}
          data-testid={`agent-toggle-${panelKey}`}
          data-panel-index={idx}
          title={
            !inDrawer && agentControls.onReorderPanel
              ? `${meta.label}: открыть/скрыть, зажмите и потяните (или ПКМ) для порядка`
              : meta.label
          }
          className={`inline-flex shrink-0 select-none items-center justify-center gap-1 rounded-md border font-medium transition-colors whitespace-nowrap tabular-nums ${
            inDrawer ? 'px-2.5 py-1.5 text-xs' : 'px-1.5 py-0.5 text-[0.71875rem]'
          } ${!inDrawer && agentControls.onReorderPanel ? 'cursor-grab active:cursor-grabbing' : ''} ${
            isDropTarget ? 'ring-2 ring-sky-500/80 ring-offset-1 ring-offset-transparent' : ''
          } ${!inDrawer && draggedTab === panelKey ? 'opacity-50' : ''} ${
            isActive
              ? 'mwai-accent-soft'
              : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
          }`}
        >
          {!inDrawer && agentControls.onReorderPanel && showPanelLabelsInline && (
            <GripVertical className="h-3 w-3 shrink-0 opacity-40" aria-hidden="true" />
          )}
          {meta.icon}
          {(inDrawer || showPanelLabelsInline) && <span>{meta.label}</span>}
          {panelKey === 'plan' && planSummary.total > 0 && (inDrawer || showPanelLabelsInline) && (
            <span className="font-mono text-[0.65625rem] opacity-80">
              {planSummary.done}/{planSummary.total}
            </span>
          )}
        </button>
      );
    });
  };

  const renderRowsControl = (inDrawer: boolean) => {
    if (!agentControls?.showGrid2x2Control || !agentControls.onChangeGridRowCount) return null;
    const isForced = Boolean(agentControls.isGrid2x2Forced);
    const currentRows = agentControls.gridRowCount ?? 1;
    const effectiveRows = isForced && currentRows === 1 ? 2 : currentRows;
    return (
      <div
        role="group"
        aria-label="Количество строк панелей"
        data-testid="agent-grid-rows-group"
        title={
          isForced
            ? 'Для текущего размера окна используется сетка из 2–3 строк'
            : 'Количество строк для открытых правых панелей'
        }
        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-slate-300/80 bg-slate-200/70 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-900"
      >
        {(inDrawer || headerWidth >= 1460) && (
          <span className="inline-flex items-center gap-1 pl-1 pr-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
            <LayoutGrid className="h-3 w-3" />
            Строк:
          </span>
        )}
        {([1, 2, 3] as GridRowCount[]).map((cnt) => {
          const active = effectiveRows === cnt;
          const disabled = isForced && cnt === 1;
          return (
            <button
              key={cnt}
              type="button"
              disabled={disabled}
              data-testid={cnt === 2 ? 'agent-toggle-grid2x2' : `agent-grid-rows-${cnt}`}
              data-rows-btn={cnt}
              aria-pressed={active}
              onClick={() => agentControls.onChangeGridRowCount?.(cnt)}
              title={
                disabled
                  ? '1 строка недоступна: колонки не поместятся по ширине'
                  : cnt === 1
                    ? '1 строка (в ряд по колонкам)'
                    : `Разместить открытые панели в ${cnt} строки`
              }
              className={`rounded font-mono font-semibold transition-colors ${
                inDrawer ? 'px-2.5 py-1 text-xs' : 'px-1.5 py-0.5 text-[0.65625rem]'
              } ${
                active
                  ? 'mwai-accent-soft shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
            >
              {cnt}
            </button>
          );
        })}
      </div>
    );
  };

  const activeScopeTitle =
    mode === 'chat' ? chatInfo?.title ?? '' : agentControls?.project.name ?? '';

  return (
    <div className="relative z-30 shrink-0">
      {remoteConnectedHost && (
        <div
          data-testid="remote-connected-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/35 bg-sky-500/15 px-3 py-1 text-[0.71875rem] text-sky-900 backdrop-blur-md dark:border-sky-700/45 dark:bg-sky-950/60 dark:text-sky-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              Подключено к хосту: <strong className="font-mono">{remoteConnectedHost}</strong>
              {remoteSyncSummary ? <span className="opacity-80"> · {remoteSyncSummary}</span> : null}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onSyncRemote && (
              <button
                type="button"
                onClick={onSyncRemote}
                disabled={remoteSyncing}
                className="inline-flex items-center gap-1 text-sky-800 hover:text-sky-950 disabled:opacity-60 dark:text-sky-200 dark:hover:text-white whitespace-nowrap"
              >
                <RefreshCw className={`h-3 w-3 ${remoteSyncing ? 'animate-spin' : ''}`} />
                {remoteSyncing ? 'Синхронизация…' : 'Синхронизировать'}
              </button>
            )}
            <button
              type="button"
              onClick={onDisconnectRemote}
              className="text-sky-700 underline hover:text-sky-900 dark:text-sky-300 whitespace-nowrap"
            >
              Отключиться
            </button>
          </div>
        </div>
      )}

      <header
        ref={headerRef}
        data-testid="unified-topbar"
        onPointerDown={handleHeaderPointerDown}
        onPointerUp={handleHeaderPointerUp}
        onClick={handleHeaderClick}
        className={`relative z-40 flex h-10 min-h-10 flex-nowrap items-center justify-between gap-1.5 sm:gap-2 border-b mwai-chrome px-1.5 sm:px-3 ${
          hasDrawerContent ? 'cursor-pointer select-none sm:cursor-default' : ''
        }`}
      >
        {/* Left: menu, wordmark, mode switcher, active scope title */}
        <div className="flex flex-1 items-center gap-1 sm:gap-2.5 min-w-0 overflow-hidden">
          <button
            type="button"
            data-testid="sidebar-toggle-button"
            onClick={onToggleSidebar}
            aria-label="Открыть или скрыть боковую панель"
            title="Открыть список чатов и проектов"
            className={`flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70 ${
              showSidebarToggleOnDesktop ? '' : 'lg:hidden'
            }`}
          >
            <Menu className="h-4 w-4" />
          </button>

          {showWordmarkInline && (
            <span className="font-display text-[0.9375rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
              mwai
            </span>
          )}

          <nav
            aria-label="Режим работы"
            className="flex items-center gap-0.5 rounded-lg bg-slate-300/40 p-0.5 backdrop-blur-sm dark:bg-slate-900/65 shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeMode('chat')}
              aria-pressed={mode === 'chat'}
              className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'chat'
                  ? 'mwai-accent-soft shadow-xs'
                  : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Чат</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('agent')}
              aria-pressed={mode === 'agent'}
              className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'agent'
                  ? 'mwai-accent-soft shadow-xs'
                  : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              <span>Агент</span>
            </button>
          </nav>

          {showTitleInline && activeScopeTitle && (
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs">
              <span aria-hidden="true" className="shrink-0 text-slate-400">
                ·
              </span>
              {mode === 'chat' ? (
                <h1 className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {activeScopeTitle}
                </h1>
              ) : (
                <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {activeScopeTitle}
                </span>
              )}
              {mode === 'chat' && chatInfo && headerWidth >= 1080 && (
                <span className="shrink-0 text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  · {chatInfo.messageCount} сообщ.
                </span>
              )}
              {mode === 'agent' && agentControls && headerWidth >= 1420 && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-slate-400">
                    ·
                  </span>
                  <span className="shrink-0 font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {agentControls.project.gitBranch}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: inline agent controls (on wide desktop) + analytics + single unified Search + Settings + drawer toggle */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
          {showPolicyInline && renderPolicyControl(true)}
          {showPanelsInline && renderPanelToggles(false)}
          {showRowsInline && renderRowsControl(false)}
          {showPinInline && agentControls && (
            <button
              type="button"
              onClick={agentControls.onTogglePinFiles}
              aria-pressed={agentControls.pinnedFiles}
              title="Закрепить дерево файлов"
              aria-label="Закрепить дерево файлов"
              className={`shrink-0 rounded-md border p-1 transition-colors ${
                agentControls.pinnedFiles
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}

          {showAnalyticsInline && analyticsSlot}

          {keepAwakeActive && (
            <span
              title="Экран ПК удерживается от сна во время активного ответа"
              className="hidden xl:inline-flex items-center gap-1 text-[0.71875rem] font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap"
            >
              <Sun className="h-3.5 w-3.5" />
            </span>
          )}
          {activeRequestCount > 0 && (
            <span
              className="hidden lg:inline-flex items-center gap-1 text-[0.71875rem] font-mono tabular-nums mwai-accent-text whitespace-nowrap"
              title="Активные параллельные запросы"
            >
              <span className="h-1.5 w-1.5 rounded-full mwai-accent-dot animate-pulse" />
              {activeRequestCount}
            </span>
          )}

          {onTriggerSearch && (
            <button
              type="button"
              data-testid="global-search-button"
              onClick={onTriggerSearch}
              aria-pressed={searchActive}
              aria-label={searchTitle}
              title={searchTitle}
              className={`inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                searchActive
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 bg-white/35 text-slate-700 hover:bg-slate-200/70 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:bg-slate-800/80'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}

          {availableUpdateVersion && (
            <button
              type="button"
              onClick={onOpenUpdates}
              aria-label={`Доступно обновление v${availableUpdateVersion}`}
              className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">v{availableUpdateVersion}</span>
            </button>
          )}

          {hasDrawerContent && (
            <button
              type="button"
              data-testid="topbar-drawer-toggle"
              onClick={() => setDrawerOpenSafe(!isDrawerOpen)}
              aria-expanded={isDrawerOpen}
              aria-label={isDrawerOpen ? 'Свернуть панель шапки' : 'Раскрыть панель шапки'}
              title={
                isDrawerOpen
                  ? 'Свернуть дополнительные кнопки'
                  : 'Раскрыть дополнительные кнопки (также клик по пустому месту шапки или свайп вниз)'
              }
              className={`inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                isDrawerOpen
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 bg-white/35 text-slate-700 hover:bg-slate-200/70 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:bg-slate-800/80'
              }`}
            >
              {isDrawerOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Открыть настройки"
            className="inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-lg mwai-accent-btn px-2 sm:px-2.5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Настройки</span>
          </button>
        </div>
      </header>

      {/* Expandable pull-down header drawer (шторка шапки) */}
      {isDrawerOpen && hasDrawerContent && (
        <div
          data-testid="topbar-drawer"
          onPointerDown={handleDrawerSwipeStart}
          onPointerUp={handleDrawerSwipeEnd}
          className="absolute inset-x-0 top-full z-40 max-h-[calc(var(--mwai-vvh,100dvh)-3.5rem)] overflow-y-auto overscroll-contain border-b border-slate-300/90 bg-white/95 px-3 py-2.5 shadow-lg backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/95"
        >
          <div className="mx-auto flex flex-col gap-2">
            {/* Scope summary line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {activeScopeTitle && (
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                    {activeScopeTitle}
                  </span>
                )}
                {mode === 'chat' && chatInfo && (
                  <>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      · {chatInfo.messageCount} сообщ.
                    </span>
                    {chatInfo.hasSystemPrompt && (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        · Системный промпт задан
                      </span>
                    )}
                  </>
                )}
                {mode === 'agent' && agentControls && (
                  <>
                    {agentControls.project.gitBranch && (
                      <span className="font-mono text-[0.71875rem] text-slate-600 dark:text-slate-400">
                        · {agentControls.project.gitBranch}
                      </span>
                    )}
                    {agentControls.project.hasAgentsMd && (
                      <span className="font-mono text-[0.71875rem] text-emerald-700 dark:text-emerald-400">
                        · AGENTS.md
                        {agentControls.project.agentsFilesCount > 1
                          ? ` (+${agentControls.project.agentsFilesCount - 1})`
                          : ''}
                      </span>
                    )}
                    {agentControls.project.trustedAutoRelease && (
                      <span className="font-mono text-[0.71875rem] text-sky-700 dark:text-sky-400">
                        · Авто-релиз
                      </span>
                    )}
                  </>
                )}
              </div>
              {!showAnalyticsInline && analyticsSlot && (
                <div className="shrink-0">{analyticsSlot}</div>
              )}
            </div>

            {mode === 'agent' && agentControls && (
              <>
                {!showPolicyInline && renderPolicyControl(false)}

                {(!showPanelsInline ||
                  (Boolean(agentControls.showGrid2x2Control) && !showRowsInline) ||
                  (filesActive && !showPinInline)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!showPanelsInline && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderPanelToggles(true)}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!showRowsInline && renderRowsControl(true)}
                      {filesActive && !showPinInline && (
                        <button
                          type="button"
                          onClick={agentControls.onTogglePinFiles}
                          aria-pressed={agentControls.pinnedFiles}
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            agentControls.pinnedFiles
                              ? 'mwai-accent-soft'
                              : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                          <span>{agentControls.pinnedFiles ? 'Открепить' : 'Закрепить дерево'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex justify-center pt-0.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
