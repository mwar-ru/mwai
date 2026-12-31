import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Eye,
  FileJson,
  FileText,
  FolderOpen,
  GitCommitHorizontal,
  Globe,
  GripVertical,
  History,
  LayoutGrid,
  ListChecks,
  Loader2,
  Menu,
  MessageSquare,
  MoveLeft,
  MoveRight,
  Pin,
  Play,
  RefreshCw,
  Search,
  Settings,
  Square,
  Sun,
  Terminal,
} from 'lucide-react';
import {
  partitionRemoteWatchDevices,
  type ActiveSyncConfigMeta,
} from '../core/settingsSync';
import type { AgentPolicy, AppMode, ProjectSession } from '../types/mwai';
import { summarizePlanProgress } from '../core/agentPlan';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  type AgentDesktopPanels,
  type AgentPanelKey,
  type AgentSidePanelTab,
} from '../core/uiLayout';
import {
  evaluateHeaderSwipeEnd,
  evaluateHeaderSwipeMove,
  type HeaderSwipeSource,
} from '../core/headerSwipe';
import { computeWatchCountdown } from '../core/watchKnowledge';
import { WatchProgressFillBg } from './WatchProgressFillBg';
import {
  isNewYearSeason,
  NEW_YEAR_BRAND_SNOWFLAKES,
} from '../core/seasonalTheme';
import { useContextMenuBinder, type ContextMenuItem } from './ui/ContextMenu';

export interface TopBarAgentControls {
  project: ProjectSession;
  sideTab: AgentSidePanelTab;
  isWideMultiColumn: boolean;
  desktopPanels?: AgentDesktopPanels;
  panelOrder?: AgentPanelKey[];
  pinnedFiles: boolean;
  onResetWorkspaceLayout?: () => void;
  onChangePolicy?: (policy: AgentPolicy) => void;
  onChangeSideTab: (tab: AgentSidePanelTab) => void;
  onToggleDesktopPanel?: (panel: keyof AgentDesktopPanels) => void;
  onReorderPanel?: (from: AgentPanelKey, to: AgentPanelKey) => void;
  onTogglePinFiles: () => void;
  onToggleWatchRunning?: (running: boolean) => void;
  onRunWatchCheckNow?: () => void;
  onOpenWatchDigest?: () => void;
  onOpenWatchSettings?: () => void;
  onCheckCiWatchNow?: () => void;
  onWatchInlineChange?: (inline: boolean) => void;
  onPlanInlineChange?: (inline: boolean) => void;
  feedVisible?: boolean;
  onToggleFeedPane?: () => void;
}

export interface TopBarChatInfo {
  title: string;
  messageCount: number;
  hasSystemPrompt: boolean;
}

interface TopBarProps {
  mode: AppMode;
  appVersion?: string;
  syncConfigMeta?: ActiveSyncConfigMeta | null;
  activeRequestCount: number;
  keepAwakeActive: boolean;
  keepAwakeTitle?: string;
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
  sidebarUnreadCount?: number;
  sidebarUnreadHasError?: boolean;
  onTriggerSearch?: () => void;
  onChangeMode?: (mode: AppMode) => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onOpenVersionHistory?: () => void;
  onOpenSyncHistory?: () => void;
  onSyncRemote?: () => void;
  onDisconnectRemote: () => void;
}

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"], [role="switch"]';

export function TopBar({
  mode,
  appVersion,
  syncConfigMeta = null,
  activeRequestCount,
  keepAwakeActive,
  keepAwakeTitle,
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
  sidebarUnreadCount = 0,
  sidebarUnreadHasError = false,
  onTriggerSearch,
  onChangeMode,
  onToggleSidebar,
  onOpenSettings,
  onOpenUpdates,
  onOpenVersionHistory,
  onOpenSyncHistory,
  onSyncRemote,
  onDisconnectRemote,
}: TopBarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const swipeStateRef = useRef<{
    source: HeaderSwipeSource;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    isTouch: boolean;
    startedOnInteractive: boolean;
    startedOnHandle: boolean;
    drawerCanScroll: boolean;
    drawerAtBottom: boolean;
    lockedVertical: boolean;
  } | null>(null);
  const justSwipedRef = useRef(false);
  const isDrawerOpenRef = useRef(false);
  const hasDrawerContentRef = useRef(false);
  const setDrawerOpenSafeRef = useRef<(next: boolean) => void>(() => {});
  const [headerWidth, setHeaderWidth] = useState(1280);
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);
  const [drawerDragOffsetY, setDrawerDragOffsetY] = useState(0);

  const [draggedTab, setDraggedTab] = useState<AgentPanelKey | null>(null);
  const [dragOverTab, setDragOverTab] = useState<AgentPanelKey | null>(null);
  const dragBtnRefs = useRef<Partial<Record<AgentPanelKey, HTMLButtonElement | null>>>({});
  const justDraggedRef = useRef(false);
  const bindContextMenu = useContextMenuBinder();
  const isNewYearBrandActive = useMemo(() => isNewYearSeason(), []);

  const isDrawerOpen = drawerOpen !== undefined ? drawerOpen : internalDrawerOpen;
  const setDrawerOpenSafe = (next: boolean) => {
    setDrawerDragOffsetY(0);
    if (onDrawerOpenChange) onDrawerOpenChange(next);
    else setInternalDrawerOpen(next);
  };
  isDrawerOpenRef.current = isDrawerOpen;
  setDrawerOpenSafeRef.current = setDrawerOpenSafe;

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setHeaderWidth(Math.round(w));
    };
    updateWidth();
    const ro = new ResizeObserver((entries) => {
      const target = entries[0]?.target as HTMLElement | undefined;
      const w = target?.getBoundingClientRect().width ?? entries[0]?.contentRect?.width;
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
        git: agentControls.isWideMultiColumn
          ? Boolean(agentControls.desktopPanels?.git)
          : agentControls.sideTab === 'git',
      }
    : { plan: false, files: false, terminal: false, preview: false, git: false };

  // Responsive single-row collapse thresholds — current Agent policy status ALWAYS stays visible
  const showWordmarkInline = headerWidth >= 340;
  const showVersionInline =
    Boolean(appVersion?.trim()) &&
    showWordmarkInline &&
    headerWidth >= (mode === 'agent' ? 660 : 500);
  const showTitleInline = headerWidth >= 420;
  const showPanelsInline = mode === 'agent' && Boolean(agentControls) && headerWidth >= 940;
  const showPinInline = mode === 'agent' && filesActive && headerWidth >= 1140;
  const planActive = mode === 'agent' && agentControls?.project.policy === 'plan';
  const watchActive = mode === 'agent' && agentControls?.project.policy === 'watch';
  const ciWatchActive = mode === 'agent' && Boolean(agentControls?.project.ciWatch);
  const showPlanInline = planActive && headerWidth >= 860;
  const showPlanFull = planActive && headerWidth >= 1340;
  const showWatchInline = watchActive && headerWidth >= 1040;
  const showWatchFull = watchActive && headerWidth >= 1340;
  const showCiWatchInline = ciWatchActive && headerWidth >= 1080;
  const showAnalyticsInline = Boolean(analyticsSlot);
  const hasAnyAgentInlineBadge = showPlanInline || showWatchInline || showCiWatchInline;
  const showSyncMetaInline =
    Boolean(syncConfigMeta) &&
    showVersionInline &&
    headerWidth >= (mode === 'agent' ? 1040 : 820);
  const showSyncMetaFullInline =
    Boolean(syncConfigMeta) &&
    showSyncMetaInline &&
    headerWidth >= (mode === 'agent' ? (hasAnyAgentInlineBadge ? 1480 : 1280) : 1020);
  const hasInlineStatuses =
    showPlanInline ||
    showWatchInline ||
    (showCiWatchInline && Boolean(agentControls?.project.ciWatch)) ||
    keepAwakeActive ||
    activeRequestCount > 0;
  const showPanelLabelsInline =
    headerWidth >=
    (showSyncMetaFullInline
      ? hasAnyAgentInlineBadge
        ? 1880
        : 1740
      : showSyncMetaInline
        ? hasAnyAgentInlineBadge
          ? 1720
          : 1580
        : hasAnyAgentInlineBadge
          ? 1560
          : 1400);

  useEffect(() => {
    agentControls?.onWatchInlineChange?.(showWatchInline);
  }, [showWatchInline, agentControls?.onWatchInlineChange]);

  useEffect(() => {
    agentControls?.onPlanInlineChange?.(showPlanInline);
  }, [showPlanInline, agentControls?.onPlanInlineChange]);

  const hasRemoteWatchDevices = Boolean(
    agentControls?.project.remoteWatchDevices?.some((d) => d.active),
  );
  const watchRunningInline = showWatchInline && Boolean(agentControls?.project.watchState?.running);
  const [watchNowMs, setWatchNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    setWatchNowMs(Date.now());
    if (!hasRemoteWatchDevices && !watchRunningInline) return;
    const tickMs = watchRunningInline ? 1000 : 30_000;
    const timer = window.setInterval(() => {
      setWatchNowMs(Date.now());
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [hasRemoteWatchDevices, watchRunningInline, agentControls?.project.watchState?.lastCheckAt]);

  // Expand topbar drawer ONLY when there are genuinely collapsed controls/info not shown inline
  const hasVersionInDrawer = Boolean(appVersion?.trim()) && !showVersionInline;
  const hasSyncMetaInDrawer = Boolean(syncConfigMeta) && !showSyncMetaFullInline;
  const hasCollapsedChatControls =
    mode === 'chat' &&
    ((Boolean(chatInfo) && !showTitleInline) || (!showAnalyticsInline && Boolean(analyticsSlot)));
  const hasCollapsedAgentControls =
    mode === 'agent' &&
    Boolean(agentControls) &&
    (!showTitleInline ||
      !showPanelsInline ||
      (watchActive && !showWatchFull && Boolean(agentControls.onOpenWatchDigest)) ||
      (filesActive && !showPinInline) ||
      (!showAnalyticsInline && Boolean(analyticsSlot)));
  const hasDrawerContent =
    hasCollapsedChatControls ||
    hasCollapsedAgentControls ||
    hasVersionInDrawer ||
    hasSyncMetaInDrawer;
  hasDrawerContentRef.current = hasDrawerContent;

  useEffect(() => {
    if (!hasDrawerContent && isDrawerOpen) {
      setDrawerOpenSafe(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDrawerContent]);

  // Collapse topbar dropdown on any click/tap outside the topbar + drawer (e.g. workspace area)
  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-portal-popover="true"]')) return;
      setDrawerOpenSafe(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpenSafe(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDrawerOpen]);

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

  const markJustSwiped = () => {
    justSwipedRef.current = true;
    window.setTimeout(() => {
      justSwipedRef.current = false;
    }, 260);
  };

  const beginSwipe = (
    source: HeaderSwipeSource,
    startX: number,
    startY: number,
    isTouch: boolean,
    target: EventTarget | null,
  ) => {
    const el = target instanceof Element ? target : null;
    const startedOnInteractive = Boolean(el?.closest(INTERACTIVE_SELECTOR));
    const startedOnHandle = Boolean(el?.closest('[data-testid="topbar-drawer-handle"]'));
    if (!isTouch && startedOnInteractive && !startedOnHandle) return;
    if (source === 'header' && !hasDrawerContentRef.current) return;
    const drawerEl = drawerRef.current;
    const drawerCanScroll = Boolean(drawerEl && drawerEl.scrollHeight > drawerEl.clientHeight + 2);
    const drawerAtBottom = Boolean(
      drawerEl && drawerEl.scrollTop + drawerEl.clientHeight >= drawerEl.scrollHeight - 2,
    );
    swipeStateRef.current = {
      source,
      startX,
      startY,
      lastX: startX,
      lastY: startY,
      isTouch,
      startedOnInteractive,
      startedOnHandle,
      drawerCanScroll,
      drawerAtBottom,
      lockedVertical: false,
    };
  };

  const moveSwipe = (
    currentX: number,
    currentY: number,
    preventDefault: () => void,
  ) => {
    const s = swipeStateRef.current;
    if (!s) return;
    s.lastX = currentX;
    s.lastY = currentY;
    const res = evaluateHeaderSwipeMove({
      source: s.source,
      startX: s.startX,
      startY: s.startY,
      currentX,
      currentY,
      drawerOpen: isDrawerOpenRef.current,
      canOpen: hasDrawerContentRef.current,
      isTouch: s.isTouch,
      startedOnInteractive: s.startedOnInteractive,
      startedOnHandle: s.startedOnHandle,
      drawerCanScroll: s.drawerCanScroll,
      drawerAtBottom: s.drawerAtBottom,
    });
    if (res.intent === 'horizontal') {
      swipeStateRef.current = null;
      setDrawerDragOffsetY(0);
      return;
    }
    if (res.intent === 'vertical') {
      s.lockedVertical = true;
      if (res.shouldPreventDefault) preventDefault();
      if (isDrawerOpenRef.current && res.offsetY < 0) {
        setDrawerDragOffsetY(res.offsetY);
      } else {
        setDrawerDragOffsetY(0);
      }
    }
  };

  const finishSwipe = (endX?: number, endY?: number) => {
    const s = swipeStateRef.current;
    swipeStateRef.current = null;
    if (!s) {
      setDrawerDragOffsetY(0);
      return;
    }
    const res = evaluateHeaderSwipeEnd({
      source: s.source,
      startX: s.startX,
      startY: s.startY,
      currentX: endX ?? s.lastX,
      currentY: endY ?? s.lastY,
      drawerOpen: isDrawerOpenRef.current,
      canOpen: hasDrawerContentRef.current,
      isTouch: s.isTouch,
      startedOnInteractive: s.startedOnInteractive,
      startedOnHandle: s.startedOnHandle,
      drawerCanScroll: s.drawerCanScroll,
      drawerAtBottom: s.drawerAtBottom,
    });
    setDrawerDragOffsetY(0);
    if (res.suppressClick) markJustSwiped();
    if (res.action === 'open' && !isDrawerOpenRef.current) {
      setDrawerOpenSafeRef.current(true);
    } else if (res.action === 'close' && isDrawerOpenRef.current) {
      setDrawerOpenSafeRef.current(false);
    }
  };

  const cancelSwipe = () => {
    swipeStateRef.current = null;
    setDrawerDragOffsetY(0);
  };

  // Native non-passive touch listeners so mobile browsers/WebView cannot cancel vertical swipes
  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl) return;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      beginSwipe('header', t.clientX, t.clientY, true, e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      moveSwipe(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };
    const onTouchEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      finishSwipe(t?.clientX, t?.clientY);
    };
    headerEl.addEventListener('touchstart', onTouchStart, { passive: true });
    headerEl.addEventListener('touchmove', onTouchMove, { passive: false });
    headerEl.addEventListener('touchend', onTouchEnd, { passive: true });
    headerEl.addEventListener('touchcancel', cancelSwipe, { passive: true });
    return () => {
      headerEl.removeEventListener('touchstart', onTouchStart);
      headerEl.removeEventListener('touchmove', onTouchMove);
      headerEl.removeEventListener('touchend', onTouchEnd);
      headerEl.removeEventListener('touchcancel', cancelSwipe);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const drawerEl = drawerRef.current;
    if (!drawerEl || !isDrawerOpen) return;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      beginSwipe('drawer', t.clientX, t.clientY, true, e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      moveSwipe(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };
    const onTouchEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      finishSwipe(t?.clientX, t?.clientY);
    };
    drawerEl.addEventListener('touchstart', onTouchStart, { passive: true });
    drawerEl.addEventListener('touchmove', onTouchMove, { passive: false });
    drawerEl.addEventListener('touchend', onTouchEnd, { passive: true });
    drawerEl.addEventListener('touchcancel', cancelSwipe, { passive: true });
    return () => {
      drawerEl.removeEventListener('touchstart', onTouchStart);
      drawerEl.removeEventListener('touchmove', onTouchMove);
      drawerEl.removeEventListener('touchend', onTouchEnd);
      drawerEl.removeEventListener('touchcancel', cancelSwipe);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDrawerOpen]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    beginSwipe('header', e.clientX, e.clientY, false, e.target);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    moveSwipe(e.clientX, e.clientY, () => {});
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    finishSwipe(e.clientX, e.clientY);
  };

  const handleHeaderClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (justSwipedRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleHeaderClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!hasDrawerContent || justSwipedRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    setDrawerOpenSafe(!isDrawerOpen);
  };

  const handleDrawerSwipeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    beginSwipe('drawer', e.clientX, e.clientY, false, e.target);
  };

  const handleDrawerSwipeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    moveSwipe(e.clientX, e.clientY, () => {});
  };

  const handleDrawerSwipeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    finishSwipe(e.clientX, e.clientY);
  };

  const renderPanelToggles = (inDrawer: boolean) => {
    if (!agentControls) return null;
    const reopenFeedBtn =
      agentControls.onToggleFeedPane && agentControls.feedVisible === false ? (
        <button
          key="reopen-feed"
          type="button"
          data-testid="agent-reopen-feed"
          onClick={() => {
            agentControls.onToggleFeedPane?.();
            if (inDrawer) setDrawerOpenSafe(false);
          }}
          title="Вернуть блок «Диалог» в рабочую область"
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-500/45 bg-sky-500/15 px-2 text-[0.71875rem] font-medium text-sky-700 transition-colors hover:bg-sky-500/25 dark:text-sky-200"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          {(inDrawer || showPanelLabelsInline) && <span>Диалог</span>}
        </button>
      ) : null;
    const items = panelOrder.map((panelKey, idx) => {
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
              : panelKey === 'git'
                ? { icon: <GitCommitHorizontal className="h-3.5 w-3.5" />, label: 'Git' }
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
    return reopenFeedBtn ? [reopenFeedBtn, ...items] : items;
  };

  const activeScopeTitle =
    mode === 'chat' ? chatInfo?.title ?? '' : agentControls?.project.name ?? '';

  return (
    <div ref={rootRef} className="relative z-30 shrink-0">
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
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={cancelSwipe}
        onClickCapture={handleHeaderClickCapture}
        onClick={handleHeaderClick}
        aria-expanded={hasDrawerContent ? isDrawerOpen : undefined}
        title={
          hasDrawerContent
            ? isDrawerOpen
              ? 'Свернуть панель шапки (клик по пустому месту или свайп вверх)'
              : 'Раскрыть дополнительные кнопки (клик по пустому месту или свайп вниз)'
            : undefined
        }
        className={`group/topbar relative z-40 flex h-10 min-h-10 flex-nowrap items-center justify-between gap-1.5 sm:gap-2 border-b mwai-chrome px-1.5 sm:px-3 ${
          hasDrawerContent ? 'cursor-pointer select-none touch-pan-x sm:cursor-default' : ''
        }`}
      >
        {/* Left: menu, wordmark, mode switcher (never clipped), then shrinkable sync meta + active scope title */}
        <div className="flex min-w-0 shrink items-center gap-1.5 sm:gap-2.5">
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              data-testid="sidebar-toggle-button"
              onClick={onToggleSidebar}
              aria-label={
                sidebarUnreadCount > 0
                  ? `Открыть или скрыть боковую панель (непрочитанных: ${sidebarUnreadCount})`
                  : 'Открыть или скрыть боковую панель'
              }
              title={
                sidebarUnreadCount > 0
                  ? `Открыть список чатов и проектов (непрочитанных: ${sidebarUnreadCount})`
                  : 'Открыть список чатов и проектов'
              }
              className={`relative flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70 ${
                showSidebarToggleOnDesktop ? '' : 'lg:hidden'
              }`}
            >
              <Menu className="h-4 w-4" />
              {sidebarUnreadCount > 0 && (
                <span
                  data-testid="sidebar-toggle-unread-badge"
                  aria-label={`Непрочитанных чатов и проектов: ${sidebarUnreadCount}`}
                  className={`pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-1 text-[0.5625rem] font-bold leading-none tabular-nums text-white shadow-sm ring-1 ring-white dark:ring-slate-950 ${
                    sidebarUnreadHasError ? 'bg-rose-500' : 'bg-emerald-500'
                  }`}
                >
                  {sidebarUnreadCount > 99 ? '99+' : sidebarUnreadCount}
                </span>
              )}
            </button>

            {showWordmarkInline && (
              <div
                data-testid={isNewYearBrandActive ? 'new-year-brand-zone' : undefined}
                className={`relative flex items-center gap-1.5 shrink-0 ${
                  isNewYearBrandActive ? 'h-10 px-1.5 -mx-1' : ''
                }`}
              >
                {isNewYearBrandActive && (
                  <span
                    aria-hidden="true"
                    data-testid="new-year-brand-snowfall"
                    className="pointer-events-none absolute -inset-x-2 inset-y-0 overflow-hidden"
                  >
                    {NEW_YEAR_BRAND_SNOWFLAKES.map((flake) => (
                      <span
                        key={flake.id}
                        className={`mwai-ny-flake mwai-ny-flake-${flake.id}`}
                      />
                    ))}
                  </span>
                )}
                <span
                  title={isNewYearBrandActive ? 'mwai · С Новым годом!' : undefined}
                  className="relative z-10 font-display text-[0.9375rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
                >
                  {isNewYearBrandActive ? (
                    <>
                      <span className="relative inline-block">
                        m
                        <svg
                          aria-hidden="true"
                          data-testid="new-year-santa-hat"
                          viewBox="0 0 28 22"
                          className="pointer-events-none absolute -top-[4.5px] -left-[3px] h-[13px] w-[17px] -rotate-[10deg] drop-shadow-[0_1px_1.5px_rgba(15,23,42,0.35)]"
                        >
                          <defs>
                            <linearGradient id="mwai-santa-red" x1="4" y1="3" x2="21" y2="16" gradientUnits="userSpaceOnUse">
                              <stop offset="0%" stopColor="#ef4444" />
                              <stop offset="55%" stopColor="#dc2626" />
                              <stop offset="100%" stopColor="#991b1b" />
                            </linearGradient>
                          </defs>
                          <path
                            d="M4 15.5 C6 6.2, 14 2.2, 22.8 5.2 C19.5 7.5, 18.8 10.8, 19.2 15.5 Z"
                            fill="url(#mwai-santa-red)"
                            stroke="#991b1b"
                            strokeWidth="0.7"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M7.6 14.1 C9.1 8.5, 14 5.5, 19 6"
                            fill="none"
                            stroke="rgba(255,255,255,0.3)"
                            strokeWidth="1.15"
                            strokeLinecap="round"
                          />
                          <rect
                            x="2.2"
                            y="14"
                            width="18.2"
                            height="4.4"
                            rx="2.2"
                            fill="#ffffff"
                            stroke="#cbd5e1"
                            strokeWidth="0.75"
                          />
                          <circle
                            cx="23.6"
                            cy="6.4"
                            r="2.8"
                            fill="#ffffff"
                            stroke="#cbd5e1"
                            strokeWidth="0.75"
                          />
                        </svg>
                      </span>
                      wai
                    </>
                  ) : (
                    'mwai'
                  )}
                </span>
                {showVersionInline && appVersion && (
                  onOpenVersionHistory ? (
                    <button
                      type="button"
                      data-testid="topbar-app-version"
                      onClick={onOpenVersionHistory}
                      title={`Версия приложения mwai v${appVersion} — открыть историю версий`}
                      className="rounded px-1 py-0.5 font-mono text-[0.65625rem] font-medium text-slate-500/90 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400/90 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 whitespace-nowrap shrink-0 transition-colors"
                    >
                      v{appVersion}
                    </button>
                  ) : (
                    <span
                      data-testid="topbar-app-version"
                      title={`Версия приложения mwai v${appVersion}`}
                      className="font-mono text-[0.65625rem] font-medium text-slate-500/90 dark:text-slate-400/90 whitespace-nowrap select-none shrink-0"
                    >
                      v{appVersion}
                    </span>
                  )
                )}
              </div>
            )}
          </div>

          {(showSyncMetaInline || (showTitleInline && activeScopeTitle)) && (
            <div className="flex min-w-0 shrink items-center gap-1.5 overflow-hidden">
              {showSyncMetaInline && syncConfigMeta && (() => {
                const versionLabel = syncConfigMeta.appVersion
                  ? `v${syncConfigMeta.appVersion}`
                  : 'конфиг';
                const timeLabel = syncConfigMeta.compactTimestamp;
                const deviceLabel = syncConfigMeta.deviceName;
                const fullTooltip = [
                  `Общий конфиг: ${syncConfigMeta.fileName || syncConfigMeta.filePath}`,
                  syncConfigMeta.appVersion ? `версия v${syncConfigMeta.appVersion}` : null,
                  syncConfigMeta.fullTimestamp || null,
                  deviceLabel ? `устройство: ${deviceLabel}` : null,
                  syncConfigMeta.isNewerAppVersion
                    ? 'новее текущей версии приложения (только чтение)'
                    : null,
                  'нажмите для истории версий и отката',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <button
                    type="button"
                    data-testid="topbar-sync-meta"
                    onClick={onOpenSyncHistory}
                    title={fullTooltip}
                    className={`inline-flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.65625rem] transition-colors shrink overflow-hidden ${
                      showSyncMetaFullInline ? 'max-w-[290px]' : 'max-w-[155px]'
                    } ${
                      syncConfigMeta.isNewerAppVersion
                        ? 'border-amber-400/60 bg-amber-500/15 text-amber-900 hover:bg-amber-500/25 dark:border-amber-500/45 dark:bg-amber-950/50 dark:text-amber-200'
                        : 'border-slate-300/75 bg-white/40 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <FileJson className="h-3 w-3 shrink-0 opacity-75" />
                    {showSyncMetaFullInline && (
                      <span className="shrink-0 opacity-75 whitespace-nowrap">конфиг</span>
                    )}
                    <span className="font-mono font-semibold shrink-0 whitespace-nowrap">
                      {versionLabel}
                    </span>
                    {timeLabel && (
                      <span className="font-mono tabular-nums opacity-80 shrink-0 whitespace-nowrap">
                        · {timeLabel}
                      </span>
                    )}
                    {showSyncMetaFullInline && deviceLabel && (
                      <span className="truncate opacity-85">· {deviceLabel}</span>
                    )}
                  </button>
                );
              })()}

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
                  {mode === 'chat' && chatInfo && headerWidth >= (showSyncMetaFullInline ? 1240 : 1080) && (
                    <span className="shrink-0 text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      · {chatInfo.messageCount} сообщ.
                    </span>
                  )}
                  {mode === 'agent' &&
                    agentControls &&
                    headerWidth >= (showSyncMetaInline ? 1860 : hasAnyAgentInlineBadge ? 1560 : 1420) && (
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
          )}
        </div>

        {/* Middle gap: flattened drawn drawer chevron centered in remaining free space */}
        <div className="flex min-w-2 flex-1 items-center justify-center overflow-hidden px-1">
          {hasDrawerContent && (
            <svg
              data-testid="topbar-drawer-indicator"
              aria-hidden="true"
              viewBox="0 0 32 10"
              fill="none"
              className={`pointer-events-none h-2.5 w-8 max-w-full shrink-0 text-slate-500/70 transition-all duration-200 group-hover/topbar:text-slate-700 dark:text-slate-400/70 dark:group-hover/topbar:text-slate-200 ${
                isDrawerOpen ? 'rotate-180' : ''
              }`}
            >
              <path
                d="M3 2.5L16 7.5L29 2.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>

        {hasInlineStatuses && (
          <div
            data-testid="topbar-middle-statuses"
            className="flex shrink-0 items-center justify-end gap-1 sm:gap-1.5"
          >
              {showPlanInline && (
                <span
                  data-testid="topbar-plan-inline"
                  title="Режим Plan: мутирующие операции с файлами, Git-запись и локальный shell заблокированы."
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/50 dark:text-amber-200 whitespace-nowrap"
                >
                  <ListChecks className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{showPlanFull ? 'Plan · только чтение' : 'RO'}</span>
                </span>
              )}

              {showWatchInline && agentControls && (() => {
                const ws = agentControls.project.watchState;
                const running = Boolean(ws?.running);
                const checks = ws?.checkCount ?? 0;
                const intervalSec = agentControls.project.watchConfig?.intervalSec;
                const countdown = computeWatchCountdown({
                  intervalSec,
                  lastCheckAt: ws?.lastCheckAt,
                  running,
                  nowMs: watchNowMs,
                });
                const partitionedRemote = partitionRemoteWatchDevices(
                  agentControls.project.remoteWatchDevices,
                  { projectIntervalSec: intervalSec, nowMs: watchNowMs },
                );
                const nextCheckTooltip = running
                  ? countdown.isDueNow
                    ? ' · проверка сейчас'
                    : ` · следующая проверка в ${countdown.nextCheckTimeLabel} (через ${countdown.remainingLabel})`
                  : '';
                const summaryTitle = `Watch (${running ? 'активен' : 'пауза'}) · интервал: ${countdown.intervalLabel}${nextCheckTooltip}${
                  ws?.lastSummary ? ` · ${ws.lastSummary}` : ''
                } · проверок: ${checks}${
                  partitionedRemote.live.length > 0
                    ? ` · также на: ${partitionedRemote.live.map((d) => d.deviceName).join(', ')}`
                    : ''
                }${
                  partitionedRemote.stale.length > 0
                    ? ` · нет пинга: ${partitionedRemote.stale.map((d) => d.deviceName).join(', ')}`
                    : ''
                }`;
                const watchLabelInner = (
                  <>
                    <Eye
                      className={`h-3 w-3 shrink-0 ${
                        running ? 'text-teal-600 dark:text-teal-400 animate-pulse' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    {showWatchFull ? (
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <span>
                          Watch {running ? '●' : '⏸'}{' '}
                          <span className="font-mono tabular-nums opacity-80">{checks}</span>
                        </span>
                        <span
                          data-testid="topbar-watch-timing"
                          className="inline-flex items-center gap-1 font-mono tabular-nums text-[0.65625rem] font-medium text-teal-800/85 dark:text-cyan-100/90"
                        >
                          <span className="opacity-55">·</span>
                          <span className="opacity-80">{countdown.intervalLabel}</span>
                          {running && countdown.remainingLabel && (
                            <>
                              <span className="opacity-55">·</span>
                              <span className="font-semibold text-cyan-800 dark:text-cyan-200">
                                {countdown.remainingLabel}
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                    ) : (
                      <span
                        data-testid="topbar-watch-timing"
                        className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold"
                      >
                        <span>{checks}</span>
                        <span className="opacity-55">·</span>
                        <span className="text-[0.65625rem] text-cyan-800 dark:text-cyan-200">
                          {running && countdown.remainingLabel
                            ? countdown.remainingLabel
                            : countdown.intervalLabel}
                        </span>
                      </span>
                    )}
                  </>
                );
                return (
                  <div
                    data-testid="topbar-watch-inline"
                    title={summaryTitle}
                    className="relative overflow-hidden inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-400/50 bg-teal-500/10 px-1.5 py-0.5 text-[0.6875rem] text-teal-900 dark:border-teal-500/40 dark:bg-teal-950/50 dark:text-teal-100 whitespace-nowrap"
                  >
                    <WatchProgressFillBg
                      intervalSec={intervalSec}
                      lastCheckAt={ws?.lastCheckAt}
                      running={running}
                      testId="topbar-watch-progress-bg"
                    />
                    {agentControls.onOpenWatchSettings ? (
                      <button
                        type="button"
                        data-testid="topbar-watch-settings-trigger"
                        onClick={agentControls.onOpenWatchSettings}
                        title={`${summaryTitle} — нажмите, чтобы открыть настройки Watch`}
                        aria-label="Открыть настройки Watch для текущего проекта"
                        className="relative z-10 inline-flex items-center gap-1 rounded px-0.5 hover:bg-teal-500/20 transition-colors"
                      >
                        {watchLabelInner}
                      </button>
                    ) : (
                      <span className="relative z-10 inline-flex items-center gap-1">
                        {watchLabelInner}
                      </span>
                    )}
                    {agentControls.onOpenWatchDigest && (
                      <button
                        type="button"
                        data-testid="topbar-watch-digest-btn"
                        onClick={agentControls.onOpenWatchDigest}
                        title="Открыть сводку Watch"
                        aria-label="Открыть сводку Watch"
                        className={
                          showWatchFull
                            ? 'relative z-10 rounded px-1 py-0.5 text-[0.65625rem] font-medium hover:bg-teal-500/20'
                            : 'relative z-10 rounded p-0.5 hover:bg-teal-500/20'
                        }
                      >
                        {showWatchFull ? 'Сводка' : <FileText className="h-3 w-3" />}
                      </button>
                    )}
                    {agentControls.onRunWatchCheckNow && (
                      <button
                        type="button"
                        onClick={agentControls.onRunWatchCheckNow}
                        title="Проверить Watch сейчас"
                        aria-label="Проверить Watch сейчас"
                        className="relative z-10 rounded p-0.5 hover:bg-teal-500/20"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
                    {agentControls.onToggleWatchRunning && (
                      <button
                        type="button"
                        onClick={() => agentControls.onToggleWatchRunning?.(!running)}
                        title={running ? 'Поставить Watch на паузу' : 'Запустить Watch'}
                        aria-label={running ? 'Поставить Watch на паузу' : 'Запустить Watch'}
                        className={`relative z-10 rounded p-0.5 ${
                          running
                            ? 'text-rose-600 hover:bg-rose-500/15 dark:text-rose-400'
                            : 'text-teal-700 hover:bg-teal-500/20 dark:text-teal-300'
                        }`}
                      >
                        {running ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                      </button>
                    )}
                  </div>
                );
              })()}

              {showCiWatchInline && agentControls?.project.ciWatch && (
                <button
                  type="button"
                  data-testid="topbar-ci-watch-inline"
                  onClick={agentControls.onCheckCiWatchNow}
                  title={`Ожидание CI${agentControls.project.ciWatch.runId ? ` #${agentControls.project.ciWatch.runId}` : ''} · проверок: ${agentControls.project.ciWatch.pollCount}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-sky-800 hover:bg-sky-500/20 dark:border-sky-500/40 dark:text-sky-200 whitespace-nowrap"
                >
                  <Loader2 className="h-3 w-3 animate-spin text-sky-600 dark:text-sky-400" />
                  <span className="font-mono tabular-nums">CI:{agentControls.project.ciWatch.pollCount}</span>
                </button>
              )}

              {keepAwakeActive && (
                <span
                  data-testid="topbar-keep-awake-indicator"
                  title={keepAwakeTitle || 'Экран ПК удерживается от сна'}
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
          </div>
        )}

        {/* Right: inline agent controls (on wide desktop) + Search + Updates + Settings */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
          {showPanelsInline && renderPanelToggles(false)}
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
          ref={drawerRef}
          data-testid="topbar-drawer"
          onPointerDown={handleDrawerSwipeStart}
          onPointerMove={handleDrawerSwipeMove}
          onPointerUp={handleDrawerSwipeEnd}
          onPointerCancel={cancelSwipe}
          onClickCapture={handleHeaderClickCapture}
          style={
            drawerDragOffsetY !== 0
              ? { transform: `translateY(${drawerDragOffsetY}px)`, transition: 'none' }
              : undefined
          }
          className="absolute inset-x-0 top-full z-40 max-h-[calc(var(--mwai-vvh,100dvh)-3.5rem)] overflow-y-auto overscroll-contain border-b border-slate-300/90 bg-white/95 px-3 py-2.5 shadow-lg backdrop-blur-xl transition-transform duration-150 dark:border-slate-800 dark:bg-slate-950/95"
        >
          <div className="mx-auto flex flex-col gap-2">
            {/* Scope summary line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {!showVersionInline && appVersion && (
                  onOpenVersionHistory ? (
                    <button
                      type="button"
                      data-testid="topbar-drawer-version"
                      onClick={() => {
                        setDrawerOpenSafe(false);
                        onOpenVersionHistory();
                      }}
                      title={`Версия приложения mwai v${appVersion} — открыть историю версий`}
                      className="rounded px-1 py-0.5 font-mono text-[0.6875rem] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80"
                    >
                      v{appVersion}
                    </button>
                  ) : (
                    <span
                      data-testid="topbar-drawer-version"
                      className="font-mono text-[0.6875rem] font-medium text-slate-500 dark:text-slate-400"
                    >
                      v{appVersion}
                    </span>
                  )
                )}
                {!showVersionInline && appVersion && activeScopeTitle && (
                  <span aria-hidden="true" className="text-slate-400">·</span>
                )}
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

            {/* Active shared config version & rollback trigger (collapsed into drawer on narrow/busy headers) */}
            {(hasSyncMetaInDrawer || (hasVersionInDrawer && onOpenVersionHistory)) && (
              <div className="flex flex-wrap items-center gap-2">
                {syncConfigMeta && hasSyncMetaInDrawer && (
                  <button
                    type="button"
                    data-testid="topbar-drawer-sync-meta"
                    onClick={() => {
                      setDrawerOpenSafe(false);
                      onOpenSyncHistory?.();
                    }}
                    className={`flex w-full sm:w-auto max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-[0.71875rem] transition-colors ${
                      syncConfigMeta.isNewerAppVersion
                        ? 'border-amber-400/60 bg-amber-500/15 text-amber-900 hover:bg-amber-500/25 dark:border-amber-500/45 dark:bg-amber-950/45 dark:text-amber-200'
                        : 'border-slate-300/80 bg-slate-100/75 text-slate-700 hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
                      <FileJson className="h-3.5 w-3.5 shrink-0 opacity-80" />
                      <span>Конфиг:</span>
                      <span className="font-mono">
                        {syncConfigMeta.appVersion ? `v${syncConfigMeta.appVersion}` : 'подключён'}
                      </span>
                    </span>
                    {syncConfigMeta.fullTimestamp && (
                      <span className="shrink-0 font-mono text-[0.6875rem] tabular-nums opacity-85">
                        {syncConfigMeta.fullTimestamp}
                      </span>
                    )}
                    {syncConfigMeta.deviceName && (
                      <span className="min-w-0 truncate opacity-90">
                        · {syncConfigMeta.deviceName}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-300">
                      <History className="h-3 w-3" />
                      <span>История и откат</span>
                    </span>
                  </button>
                )}
              </div>
            )}

            {mode === 'agent' && agentControls && (
              <>
                {watchActive && !showWatchFull && agentControls.onOpenWatchDigest && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-400/50 bg-teal-500/10 px-2.5 py-1.5 text-xs text-teal-900 dark:border-teal-500/40 dark:bg-teal-950/45 dark:text-teal-100">
                    <div className="min-w-0 flex-1 truncate">
                      <span className="font-semibold">
                        Watch ({agentControls.project.watchState?.running ? 'активен' : 'пауза'})
                      </span>
                      <span className="ml-1.5 font-mono text-[0.6875rem] opacity-80">
                        проверок: {agentControls.project.watchState?.checkCount ?? 0}
                      </span>
                      {agentControls.project.watchState?.lastSummary && (
                        <span className="ml-1.5 text-[0.6875rem] opacity-80">
                          · {agentControls.project.watchState.lastSummary}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="topbar-drawer-watch-digest-btn"
                      onClick={() => {
                        setDrawerOpenSafe(false);
                        agentControls.onOpenWatchDigest?.();
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-500/50 bg-white/90 px-2 py-1 text-[0.6875rem] font-semibold text-teal-900 hover:bg-teal-100 dark:border-teal-600/60 dark:bg-slate-900 dark:text-teal-200 dark:hover:bg-teal-950/70"
                    >
                      <FileText className="h-3 w-3" />
                      <span>Сводка Watch</span>
                    </button>
                  </div>
                )}

                {(!showPanelsInline ||
                  Boolean(agentControls.onResetWorkspaceLayout) ||
                  (filesActive && !showPinInline)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!showPanelsInline && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderPanelToggles(true)}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {agentControls.onResetWorkspaceLayout && (
                        <button
                          type="button"
                          data-testid="topbar-reset-layout-btn"
                          onClick={() => {
                            agentControls.onResetWorkspaceLayout?.();
                            setDrawerOpenSafe(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                          <span>Сбросить макет блоков</span>
                        </button>
                      )}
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

            <div
              data-testid="topbar-drawer-handle"
              className="flex touch-none justify-center py-1.5 -mb-1 sm:py-1"
              aria-hidden="true"
            >
              <span className="h-1 w-12 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
