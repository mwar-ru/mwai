import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  FileDiff,
  FileOutput,
  FileText,
  Film,
  FolderOpen,
  ListChecks,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { isAttachmentEligibleForOriginalEdit } from '../../core/textFileEditor';
import type {
  AgentPolicy,
  AttachmentItem,
  AutonomousPlanCountdown,
  MessageItem,
  MessageUsageDetails,
  PlanModeSwitchPrompt,
  PlatformKind,
  ProjectTaskPlan,
} from '../../types/mwai';
import {
  formatCountdownDuration,
  shouldShowStartPlanExecutionButton,
} from '../../core/agentPlan';
import {
  describeAgentStepActivity,
  describeStreamingBanner,
} from '../../core/stepActivity';
import { resolveToolCallStatusDisplay } from '../../core/scopeRunControl';
import { base64ToBytes } from '../../core/officeDocuments';
import {
  computeFeedNavState,
  type FeedMessageBounds,
  type FeedNavState,
} from '../../core/feedNavigation';
import {
  getFeedScrollPosition,
  resolveRestoredScrollTop,
  saveFeedScrollPosition,
} from '../../core/feedScrollMemory';
import {
  findFeedSearchMatches,
  stepFeedSearchIndex,
} from '../../core/feedSearch';
import { matchGlobalHotkey } from '../../core/hotkeys';
import { getFeedSearchAriaLabel } from '../../core/platformCopy';
import { shouldCollapseShellOutput } from '../../core/shellGuard';
import { buildRawAssistantMessageText, stripToolCallMarkup } from '../../core/parser';
import {
  formatMessageTimestampFull,
  formatMessageTimestampLabel,
} from '../../core/persistence';
import { formatElapsedCompact } from '../../core/telemetryAnalytics';
import { MarkdownRenderer, renderHighlightedPlainText } from './MarkdownRenderer';
import { SystemEventGroupCard } from './SystemEventGroupCard';
import { buildFeedDisplayItems } from '../../core/feedEvents';
import { useContextMenuBinder, type ContextMenuItem } from '../ui/ContextMenu';

interface MessageFeedProps {
  scopeKey: string;
  messages: MessageItem[];
  isChatMode: boolean;
  isStreaming: boolean;
  activePlan?: ProjectTaskPlan | null;
  activeRequestStartedAt?: number | null;
  emptyTitle: string;
  emptyDescription: string;
  onToggleContext: (msgId: string, kind: 'permanent' | 'temporary') => void;
  onDeleteMessage: (msgId: string) => void;
  onContinueFromInterrupt: (msgId: string) => void;
  canContinueAgentTask?: boolean;
  agentPauseReason?: 'step_limit' | 'supervisor';
  onContinueAgentTask?: () => void;
  onReplaceSource?: (filename: string, code: string) => void;
  onOpenExternalUrl?: (url: string) => void;
  onOpenAttachment?: (att: AttachmentItem) => void;
  onSaveAttachment?: (att: AttachmentItem) => void;
  onRevealAttachment?: (att: AttachmentItem) => void;
  onCopyAttachmentPath?: (att: AttachmentItem) => void;
  onToggleAttachmentOriginalEdit?: (att: AttachmentItem) => void;
  onInspectAttachmentDiff?: (att: AttachmentItem) => void;
  onRevertAttachmentOriginal?: (att: AttachmentItem) => void;
  onConvertAttachmentToPdf?: (att: AttachmentItem) => void;
  findOpen?: boolean;
  findFocusNonce?: number;
  onFindOpenChange?: (open: boolean) => void;
  platform?: PlatformKind;
  archivedCount?: number;
  loadingArchive?: boolean;
  onLoadOlderArchive?: () => void;
  scrollToBottomNonce?: number;
  busyLabel?: string | null;
  queuePosition?: number;
  projectPolicy?: AgentPolicy;
  onOpenPlanQuestionnaire?: () => void;
  onStartPlanExecution?: () => void;
  autonomousCountdown?: AutonomousPlanCountdown | null;
  onCancelAutonomousCountdown?: () => void;
  onContinueAutonomousNow?: () => void;
  planModeSwitchPrompt?: PlanModeSwitchPrompt | null;
  onSwitchPlanModeAndExecute?: (targetPolicy: 'build' | 'auto') => void;
  onDismissPlanModeSwitchPrompt?: () => void;
}

function formatDurationMs(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} мс`;
  return `${(ms / 1000).toFixed(2)} с`;
}

function formatInt(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('ru-RU');
}

function formatSpeed(tps?: number): string {
  if (typeof tps !== 'number' || !Number.isFinite(tps) || tps <= 0) return '—';
  return `${tps.toFixed(1)} ток/с`;
}

function buildUsageGridItems(msg: MessageItem): Array<{ label: string; value: string }> {
  const u: MessageUsageDetails = msg.usage ?? {};
  const total = u.totalTokens ?? msg.tokensUsed;
  const speed = u.tokPerSec ?? msg.tokPerSec;
  const items: Array<{ label: string; value: string }> = [];

  if (typeof u.inputTokens === 'number') {
    items.push({ label: 'Входящие (prompt)', value: `${formatInt(u.inputTokens)} ток` });
  }
  if (typeof u.cachedInputTokens === 'number' && u.cachedInputTokens > 0) {
    items.push({ label: 'Из кэша (cached)', value: `${formatInt(u.cachedInputTokens)} ток` });
  }
  if (typeof u.outputTokens === 'number') {
    items.push({ label: 'Исходящие (ответ)', value: `${formatInt(u.outputTokens)} ток` });
  }
  if (typeof u.reasoningTokens === 'number' && u.reasoningTokens > 0) {
    items.push({ label: 'Размышления', value: `${formatInt(u.reasoningTokens)} ток` });
  }
  if (typeof total === 'number') {
    items.push({ label: 'Всего токенов', value: `${formatInt(total)} ток` });
  }
  if (typeof u.prefillMs === 'number') {
    items.push({ label: 'Prefill (TTFT)', value: formatDurationMs(u.prefillMs) });
  }
  if (typeof u.prefillTokPerSec === 'number' && u.prefillTokPerSec > 0) {
    items.push({ label: 'Скорость prefill', value: formatSpeed(u.prefillTokPerSec) });
  }
  if (typeof u.generationMs === 'number') {
    items.push({ label: 'Генерация', value: formatDurationMs(u.generationMs) });
  }
  if (typeof speed === 'number' && speed > 0) {
    items.push({ label: 'Скорость генерации', value: formatSpeed(speed) });
  }
  if (typeof u.totalDurationMs === 'number') {
    items.push({ label: 'Общее время', value: formatDurationMs(u.totalDurationMs) });
  }
  if (u.finishReason) {
    items.push({ label: 'Статус завершения', value: u.finishReason });
  }
  return items;
}

export function MessageFeed({
  scopeKey,
  messages,
  isChatMode,
  isStreaming,
  activePlan = null,
  activeRequestStartedAt = null,
  emptyTitle,
  emptyDescription,
  onToggleContext,
  onDeleteMessage,
  onContinueFromInterrupt,
  canContinueAgentTask = false,
  agentPauseReason = 'step_limit',
  onContinueAgentTask,
  onReplaceSource,
  onOpenExternalUrl,
  onOpenAttachment,
  onSaveAttachment,
  onRevealAttachment,
  onCopyAttachmentPath,
  onToggleAttachmentOriginalEdit,
  onInspectAttachmentDiff,
  onRevertAttachmentOriginal,
  onConvertAttachmentToPdf,
  findOpen: controlledFindOpen,
  findFocusNonce = 0,
  onFindOpenChange,
  platform = 'windows',
  archivedCount = 0,
  loadingArchive = false,
  onLoadOlderArchive,
  scrollToBottomNonce = 0,
  busyLabel = null,
  queuePosition = 0,
  projectPolicy,
  onOpenPlanQuestionnaire,
  onStartPlanExecution,
  autonomousCountdown = null,
  onCancelAutonomousCountdown,
  onContinueAutonomousNow,
  planModeSwitchPrompt = null,
  onSwitchPlanModeAndExecute,
  onDismissPlanModeSwitchPrompt,
}: MessageFeedProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isPinnedToBottomRef = useRef(true);
  const restoringScopeRef = useRef(true);
  const activeScopeKeyRef = useRef(scopeKey);
  const saveScrollTimerRef = useRef<number | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const forcePinUntilRef = useRef(0);
  const lastScrollNonceRef = useRef(scrollToBottomNonce);
  const lastProgrammaticTopRef = useRef(0);
  const userScrollCooldownUntilRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const pendingPrependRef = useRef<{
    scrollHeight: number;
    scrollTop: number;
    prevLen: number;
    prevFirstId: string | null;
  } | null>(null);
  const [isNearTop, setIsNearTop] = useState(true);
  const lastUserMsgIdRef = useRef<string | null>(
    [...messages].reverse().find((m) => m.role === 'user')?.id ?? null,
  );
  const [expandedThink, setExpandedThink] = useState<Record<string, boolean>>({});
  const [expandedUsage, setExpandedUsage] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [expandedToolGroups, setExpandedToolGroups] = useState<Record<string, boolean>>({});
  const [copiedState, setCopiedState] = useState<{ id: string; raw: boolean } | null>(null);
  const [copiedToolPart, setCopiedToolPart] = useState<string | null>(null);
  const [internalFindOpen, setInternalFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(-1);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isStreaming || !activeRequestStartedAt) return;
    setLiveNowMs(Date.now());
    const timer = window.setInterval(() => {
      setLiveNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [isStreaming, activeRequestStartedAt]);

  const findOpen = controlledFindOpen ?? internalFindOpen;
  const setFindOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === 'function' ? next(findOpen) : next;
      if (onFindOpenChange) onFindOpenChange(value);
      else setInternalFindOpen(value);
      if (!value) {
        setFindQuery('');
        setActiveMatchIdx(-1);
      }
    },
    [findOpen, onFindOpenChange],
  );

  const [pulsingMsgIds, setPulsingMsgIds] = useState<Record<string, string>>({});
  const seenPulseByMsgRef = useRef<Map<string, string>>(new Map());
  const pulseTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const seen = seenPulseByMsgRef.current;
    const timers = pulseTimersRef.current;
    for (const msg of messages) {
      if (!msg.updatedPulseAt) continue;
      if (seen.get(msg.id) === msg.updatedPulseAt) continue;
      seen.set(msg.id, msg.updatedPulseAt);
      // Skip initial historical messages on mount unless freshly updated within 15s
      const ageMs = Date.now() - Date.parse(msg.updatedPulseAt);
      if (Number.isFinite(ageMs) && ageMs > 15_000) continue;
      const pulseKey = msg.updatedPulseAt;
      setPulsingMsgIds((prev) => ({ ...prev, [msg.id]: pulseKey }));
      const prevTimer = timers.get(msg.id);
      if (prevTimer) window.clearTimeout(prevTimer);
      timers.set(
        msg.id,
        window.setTimeout(() => {
          setPulsingMsgIds((prev) => {
            if (prev[msg.id] !== pulseKey) return prev;
            const next = { ...prev };
            delete next[msg.id];
            return next;
          });
          timers.delete(msg.id);
        }, 1750),
      );
    }
  }, [messages]);

  useEffect(() => {
    const timers = pulseTimersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (findOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [findOpen, findFocusNonce]);

  useEffect(() => {
    if (onFindOpenChange) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (matchGlobalHotkey(e) === 'open_find') {
        e.preventDefault();
        setFindOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      } else if (e.key === 'Escape' && findOpen) {
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, onFindOpenChange, setFindOpen]);

  // In-context search: NEVER filter out messages; highlight and jump across matches instead.
  const searchMatches = useMemo(
    () => findFeedSearchMatches(messages, findQuery),
    [messages, findQuery],
  );

  useEffect(() => {
    if (!findQuery.trim() || searchMatches.length === 0) {
      setActiveMatchIdx(-1);
    } else {
      setActiveMatchIdx((prev) =>
        prev >= 0 && prev < searchMatches.length ? prev : 0,
      );
    }
  }, [findQuery, searchMatches.length]);

  const activeMatch =
    activeMatchIdx >= 0 && activeMatchIdx < searchMatches.length
      ? searchMatches[activeMatchIdx]
      : null;

  const stepSearchMatch = useCallback(
    (direction: 'next' | 'prev') => {
      if (searchMatches.length === 0) return;
      setActiveMatchIdx((prev) => stepFeedSearchIndex(prev, searchMatches.length, direction));
    },
    [searchMatches.length],
  );

  const displayItems = useMemo(() => buildFeedDisplayItems(messages), [messages]);

  const messageIdToDisplayId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of displayItems) {
      if (item.kind === 'system_group') {
        for (const id of item.messageIds) {
          map.set(id, item.id);
        }
      } else {
        map.set(item.message.id, item.message.id);
      }
    }
    return map;
  }, [displayItems]);

  // Auto-expand <think> block and scroll smoothly to the active highlighted match.
  useEffect(() => {
    if (!activeMatch) return;
    if (activeMatch.field === 'thinking') {
      setExpandedThink((prev) =>
        prev[activeMatch.messageId] ? prev : { ...prev, [activeMatch.messageId]: true },
      );
    }
    const resolvedDomId = messageIdToDisplayId.get(activeMatch.messageId) ?? activeMatch.messageId;
    const timer = window.setTimeout(() => {
      const container = scrollRef.current;
      if (!container) return;
      const targetMark =
        container.querySelector<HTMLElement>('[data-search-match-active="true"]') ??
        container.querySelector<HTMLElement>(
          `[data-feed-msg-id="${CSS.escape(resolvedDomId)}"]`,
        );
      if (!targetMark) return;
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = Date.now() + 450;
      const cRect = container.getBoundingClientRect();
      const mRect = targetMark.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        mRect.top - cRect.top + container.scrollTop - Math.max(60, container.clientHeight * 0.3),
      );
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }, activeMatch.field === 'thinking' ? 65 : 15);
    return () => window.clearTimeout(timer);
  }, [activeMatch, messageIdToDisplayId]);

  const bindContextMenu = useContextMenuBinder();
  const [navState, setNavState] = useState<FeedNavState>({
    prevIndex: null,
    nextIndex: null,
    nextGoesToBottom: false,
    canStepPrev: false,
    canStepNext: false,
    canJumpBottom: false,
  });

  const collectMessageBounds = useCallback((): FeedMessageBounds[] => {
    const el = scrollRef.current;
    if (!el) return [];
    const scrollRect = el.getBoundingClientRect();
    const nodes = el.querySelectorAll<HTMLElement>('[data-feed-msg-index]');
    const items: FeedMessageBounds[] = [];
    nodes.forEach((node) => {
      const idx = Number(node.dataset.feedMsgIndex);
      if (!Number.isFinite(idx)) return;
      const r = node.getBoundingClientRect();
      items.push({
        index: idx,
        top: r.top - scrollRect.top + el.scrollTop,
        bottom: r.bottom - scrollRect.top + el.scrollTop,
      });
    });
    return items;
  }, []);

  const persistCurrentScrollPosition = useCallback((targetScope: string) => {
    const el = scrollRef.current;
    if (!el || !targetScope || restoringScopeRef.current) return;
    const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
    const atBottom = distanceFromBottom <= 28;
    let anchorMessageId: string | undefined;
    let anchorOffsetPx: number | undefined;
    if (!atBottom) {
      const scrollRect = el.getBoundingClientRect();
      const nodes = el.querySelectorAll<HTMLElement>('[data-feed-msg-id]');
      for (const node of nodes) {
        const r = node.getBoundingClientRect();
        if (r.bottom > scrollRect.top + 8) {
          anchorMessageId = node.dataset.feedMsgId;
          anchorOffsetPx = r.top - scrollRect.top;
          break;
        }
      }
    }
    saveFeedScrollPosition(targetScope, {
      scrollTop: el.scrollTop,
      atBottom,
      anchorMessageId,
      anchorOffsetPx,
    });
  }, []);

  const schedulePersistScroll = useCallback(
    (targetScope: string) => {
      if (restoringScopeRef.current) return;
      if (saveScrollTimerRef.current !== null) {
        window.clearTimeout(saveScrollTimerRef.current);
      }
      saveScrollTimerRef.current = window.setTimeout(() => {
        saveScrollTimerRef.current = null;
        persistCurrentScrollPosition(targetScope);
      }, 120);
    },
    [persistCurrentScrollPosition],
  );

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
    const now = Date.now();
    const inProgrammaticScroll = now < programmaticScrollUntilRef.current;
    const inForcePin = now < forcePinUntilRef.current;
    const userScrolledAboveProgrammatic =
      el.scrollTop < lastProgrammaticTopRef.current - 6;

    if (inForcePin) {
      isPinnedToBottomRef.current = true;
    } else if (userScrolledAboveProgrammatic && distanceFromBottom > 28) {
      // User moved upward even while a streaming update ran — unlock immediately.
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = 0;
    } else if (!inProgrammaticScroll) {
      isPinnedToBottomRef.current = distanceFromBottom <= 28;
    } else if (distanceFromBottom <= 8) {
      isPinnedToBottomRef.current = true;
    }
    if (!restoringScopeRef.current) {
      schedulePersistScroll(activeScopeKeyRef.current);
    }
    const nonScrollable = el.scrollHeight <= el.clientHeight + 24;
    const nearTop = nonScrollable || el.scrollTop <= 64;
    setIsNearTop((prev) => (prev === nearTop ? prev : nearTop));
    const items = collectMessageBounds();
    setNavState(
      computeFeedNavState({
        scrollTop: el.scrollTop,
        viewportHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        items,
      }),
    );
  }, [collectMessageBounds, schedulePersistScroll]);

  // Restore exact saved scroll position whenever switching chat / project / mode or reopening app.
  useEffect(() => {
    const prevScope = activeScopeKeyRef.current;
    if (prevScope && prevScope !== scopeKey) {
      persistCurrentScrollPosition(prevScope);
    }
    activeScopeKeyRef.current = scopeKey;
    restoringScopeRef.current = true;
    lastUserMsgIdRef.current =
      [...messages].reverse().find((m) => m.role === 'user')?.id ?? null;

    let raf1 = 0;
    let raf2 = 0;
    const restore = () => {
      const el = scrollRef.current;
      if (!el) {
        restoringScopeRef.current = false;
        return;
      }
      const saved = getFeedScrollPosition(scopeKey);
      let anchorTopPx: number | null = null;
      if (saved && !saved.atBottom && saved.anchorMessageId) {
        const node = el.querySelector<HTMLElement>(
          `[data-feed-msg-id="${CSS.escape(saved.anchorMessageId)}"]`,
        );
        if (node) {
          const scrollRect = el.getBoundingClientRect();
          const nodeRect = node.getBoundingClientRect();
          anchorTopPx = nodeRect.top - scrollRect.top + el.scrollTop;
        }
      }
      const resolved = resolveRestoredScrollTop({
        saved,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        anchorTopPx,
      });
      isPinnedToBottomRef.current = resolved.pinnedToBottom;
      lastProgrammaticTopRef.current = resolved.scrollTop;
      programmaticScrollUntilRef.current = Date.now() + 180;
      el.scrollTop = resolved.scrollTop;
      restoringScopeRef.current = false;
      updateScrollState();
    };

    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(restore);
    });

    const flushOnHide = () => persistCurrentScrollPosition(scopeKey);
    window.addEventListener('pagehide', flushOnHide);
    window.addEventListener('beforeunload', flushOnHide);

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (saveScrollTimerRef.current !== null) {
        window.clearTimeout(saveScrollTimerRef.current);
        saveScrollTimerRef.current = null;
      }
      persistCurrentScrollPosition(scopeKey);
      window.removeEventListener('pagehide', flushOnHide);
      window.removeEventListener('beforeunload', flushOnHide);
    };
    // Intentionally keyed on scopeKey so switching chats/projects restores once cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  const handleUserWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = 0;
      forcePinUntilRef.current = 0;
      userScrollCooldownUntilRef.current = Date.now() + 260;
    }
  }, []);

  const handleUserTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleUserTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const startY = touchStartYRef.current;
    const curY = e.touches[0]?.clientY;
    if (startY !== null && typeof curY === 'number' && curY - startY > 4) {
      // Finger dragging downward = scrolling feed upward.
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = 0;
      forcePinUntilRef.current = 0;
      userScrollCooldownUntilRef.current = Date.now() + 300;
    }
  }, []);

  const handleUserPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    // Detect scrollbar thumb interaction on the right edge.
    const rect = el.getBoundingClientRect();
    if (e.clientX >= rect.right - 20) {
      programmaticScrollUntilRef.current = 0;
      forcePinUntilRef.current = 0;
      userScrollCooldownUntilRef.current = Date.now() + 400;
    }
  }, []);

  const stickToBottomIfPinned = useCallback(
    (smooth = false, force = false) => {
      const el = scrollRef.current;
      if (!el) return;
      if (!force && !isPinnedToBottomRef.current) return;
      if (!force && Date.now() < userScrollCooldownUntilRef.current) return;
      const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
      lastProgrammaticTopRef.current = targetTop;
      programmaticScrollUntilRef.current = Date.now() + (smooth ? 420 : 60);
      if (smooth) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
      requestAnimationFrame(() => {
        if (
          scrollRef.current &&
          isPinnedToBottomRef.current &&
          !smooth &&
          Date.now() >= userScrollCooldownUntilRef.current
        ) {
          const nextTarget = Math.max(
            0,
            scrollRef.current.scrollHeight - scrollRef.current.clientHeight,
          );
          lastProgrammaticTopRef.current = nextTarget;
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
        updateScrollState();
      });
    },
    [updateScrollState],
  );

  // Observe both container & inner content height so streaming growth auto-scrolls only when pinned
  useEffect(() => {
    const el = scrollRef.current;
    const inner = contentRef.current;
    if (!el) return;
    updateScrollState();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (
              isPinnedToBottomRef.current &&
              Date.now() >= userScrollCooldownUntilRef.current
            ) {
              lastProgrammaticTopRef.current = Math.max(0, el.scrollHeight - el.clientHeight);
              programmaticScrollUntilRef.current = Date.now() + 60;
              el.scrollTop = el.scrollHeight;
            }
            updateScrollState();
          })
        : null;
    ro?.observe(el);
    if (inner) ro?.observe(inner);
    window.addEventListener('resize', updateScrollState);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [messages.length, findOpen, updateScrollState]);

  // Auto-scroll on outgoing user messages, incoming assistant messages, and live streaming updates
  const prevCountRef = useRef(messages.length);
  const lastMsg = messages[messages.length - 1];
  const lastUserMsgId = [...messages].reverse().find((m) => m.role === 'user')?.id ?? null;
  const lastContentLen = lastMsg?.content.length ?? 0;
  const lastThinkingLen = lastMsg?.thinking?.length ?? 0;

  const firstMsgId = messages[0]?.id ?? null;

  useLayoutEffect(() => {
    const pending = pendingPrependRef.current;
    const el = scrollRef.current;
    if (!pending || !el) return;
    if (messages.length > pending.prevLen && firstMsgId !== pending.prevFirstId) {
      const delta = el.scrollHeight - pending.scrollHeight;
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = Date.now() + 120;
      const targetTop = Math.max(0, pending.scrollTop + delta);
      lastProgrammaticTopRef.current = targetTop;
      el.scrollTop = targetTop;
      pendingPrependRef.current = null;
      updateScrollState();
    } else if (!loadingArchive) {
      pendingPrependRef.current = null;
    }
  }, [messages.length, firstMsgId, loadingArchive, updateScrollState]);

  const forcePinAndScrollToBottom = useCallback(
    (smooth = false) => {
      isPinnedToBottomRef.current = true;
      userScrollCooldownUntilRef.current = 0;
      forcePinUntilRef.current = Date.now() + (smooth ? 600 : 380);
      stickToBottomIfPinned(smooth, true);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (
            isPinnedToBottomRef.current &&
            Date.now() >= userScrollCooldownUntilRef.current
          ) {
            stickToBottomIfPinned(false, true);
          }
        });
      });
    },
    [stickToBottomIfPinned],
  );

  // Explicit UI submit signal: immediately scroll to bottom and re-enable auto-follow.
  useEffect(() => {
    if (scrollToBottomNonce > 0 && scrollToBottomNonce !== lastScrollNonceRef.current) {
      lastScrollNonceRef.current = scrollToBottomNonce;
      forcePinAndScrollToBottom(false);
    }
  }, [scrollToBottomNonce, forcePinAndScrollToBottom]);

  useEffect(() => {
    prevCountRef.current = messages.length;
    const newUserMessageSent =
      !restoringScopeRef.current &&
      lastUserMsgId !== null &&
      lastUserMsgId !== lastUserMsgIdRef.current;
    lastUserMsgIdRef.current = lastUserMsgId;

    if (pendingPrependRef.current) return;
    if (newUserMessageSent) {
      forcePinAndScrollToBottom(false);
    } else if (isPinnedToBottomRef.current && Date.now() >= userScrollCooldownUntilRef.current) {
      stickToBottomIfPinned(false, false);
    }
  }, [
    messages.length,
    lastMsg?.id,
    lastUserMsgId,
    lastContentLen,
    lastThinkingLen,
    isStreaming,
    forcePinAndScrollToBottom,
    stickToBottomIfPinned,
  ]);

  const scrollToMessageIndex = (targetIdx: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const targetNode = el.querySelector<HTMLElement>(`[data-feed-msg-index="${targetIdx}"]`);
    if (!targetNode) return;
    isPinnedToBottomRef.current = false;
    forcePinUntilRef.current = 0;
    programmaticScrollUntilRef.current = Date.now() + 450;
    const scrollRect = el.getBoundingClientRect();
    const nodeRect = targetNode.getBoundingClientRect();
    const targetTop = Math.max(0, nodeRect.top - scrollRect.top + el.scrollTop - 10);
    el.scrollTo({ top: targetTop, behavior: 'smooth' });
  };

  const scrollToBottom = () => {
    if (!scrollRef.current) return;
    forcePinAndScrollToBottom(true);
  };

  const handleCopy = (msg: MessageItem, rawMode = false) => {
    const isAi = msg.role === 'assistant' && !msg.isSystemTrigger;
    const useRaw = isAi && rawMode;
    const text = useRaw
      ? buildRawAssistantMessageText(msg)
      : isAi
        ? stripToolCallMarkup(msg.content) || msg.content
        : msg.content;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedState({ id: msg.id, raw: useRaw });
    setTimeout(() => {
      setCopiedState((prev) => (prev?.id === msg.id ? null : prev));
    }, 1700);
  };

  const handleCopyToolText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedToolPart(key);
    setTimeout(() => setCopiedToolPart((prev) => (prev === key ? null : prev)), 1500);
  };

  return (
    <div data-search-zone="feed" className="relative flex flex-1 flex-col min-h-0 min-w-0">
      {findOpen && (
        <div
          data-testid="feed-search-bar"
          className="flex items-center gap-1.5 border-b mwai-chrome px-3 py-1.5 text-xs mwai-anim-pop-down-in"
        >
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            data-testid="feed-search-input"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setActiveMatchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                stepSearchMatch(e.shiftKey ? 'prev' : 'next');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              }
            }}
            placeholder="Поиск по ленте (Enter — далее, Shift+Enter — назад)…"
            aria-label={getFeedSearchAriaLabel(platform)}
            autoFocus
            className="flex-1 min-w-0 bg-transparent text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
          <span
            data-testid="feed-search-counter"
            className="text-slate-500 tabular-nums whitespace-nowrap px-1"
          >
            {findQuery.trim()
              ? `${searchMatches.length > 0 && activeMatchIdx >= 0 ? activeMatchIdx + 1 : 0} / ${searchMatches.length}`
              : `${messages.length} сообщ.`}
          </span>
          <button
            type="button"
            data-testid="feed-search-prev"
            disabled={searchMatches.length === 0}
            onClick={() => stepSearchMatch('prev')}
            aria-label="Предыдущее совпадение (Shift+Enter)"
            title="Предыдущее совпадение (Shift+Enter)"
            className="rounded p-1 text-slate-600 hover:bg-slate-200/70 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800/70"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="feed-search-next"
            disabled={searchMatches.length === 0}
            onClick={() => stepSearchMatch('next')}
            aria-label="Следующее совпадение (Enter)"
            title="Следующее совпадение (Enter)"
            className="rounded p-1 text-slate-600 hover:bg-slate-200/70 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800/70"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="feed-search-close"
            onClick={() => {
              setFindOpen(false);
            }}
            aria-label="Закрыть поиск"
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/70"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top-right step-by-message navigation buttons (↑ previous, ↓ next) */}
      {(navState.canStepPrev || navState.canStepNext) && (
        <div
          data-testid="feed-top-nav"
          className="pointer-events-none absolute top-3 right-3 z-10 flex flex-col gap-1.5"
        >
          {navState.canStepPrev && navState.prevIndex !== null && (
            <button
              type="button"
              data-testid="feed-nav-prev"
              onClick={() => scrollToMessageIndex(navState.prevIndex!)}
              aria-label="Предыдущее сообщение"
              title="На 1 сообщение вверх"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200 mwai-anim-pop-down-in"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          {navState.canStepNext && (navState.nextIndex !== null || navState.nextGoesToBottom) && (
            <button
              type="button"
              data-testid="feed-nav-next"
              onClick={() => {
                if (navState.nextIndex !== null) {
                  scrollToMessageIndex(navState.nextIndex);
                } else {
                  scrollToBottom();
                }
              }}
              aria-label="Следующее сообщение"
              title={navState.nextGoesToBottom ? 'В конец ленты' : 'На 1 сообщение вниз'}
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200 mwai-anim-pop-down-in"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={updateScrollState}
        onWheel={handleUserWheel}
        onTouchStart={handleUserTouchStart}
        onTouchMove={handleUserTouchMove}
        onPointerDown={handleUserPointerDown}
        className="flex-1 overflow-y-auto px-3 py-3 sm:px-5 min-w-0"
        data-testid="message-feed"
      >
        <div ref={contentRef} className="mx-auto max-w-4xl space-y-2.5">
          {archivedCount > 0 && onLoadOlderArchive && (isNearTop || loadingArchive) && (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                data-testid="load-older-archive-btn"
                disabled={loadingArchive}
                onClick={() => {
                  const el = scrollRef.current;
                  if (el) {
                    pendingPrependRef.current = {
                      scrollHeight: el.scrollHeight,
                      scrollTop: el.scrollTop,
                      prevLen: messages.length,
                      prevFirstId: messages[0]?.id ?? null,
                    };
                  }
                  onLoadOlderArchive();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border mwai-chrome px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-200/70 disabled:opacity-60 dark:text-slate-200 dark:hover:bg-slate-800/80"
              >
                <ArrowUp className="h-3.5 w-3.5 opacity-80" />
                <span>
                  {loadingArchive
                    ? 'Загрузка старых событий…'
                    : `Догрузить старые события (${archivedCount})`}
                </span>
              </button>
            </div>
          )}
          {displayItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-400/50 mwai-glass-card px-5 py-10 text-center dark:border-slate-700/80">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {emptyTitle}
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                {emptyDescription}
              </p>
            </div>
          ) : (
            displayItems.map((displayItem, displayIdx) => {
              if (displayItem.kind === 'system_group') {
                const group = displayItem;
                const isActiveMatchGroup = Boolean(
                  activeMatch && group.messageIds.includes(activeMatch.messageId),
                );
                const groupPulseKey = group.messageIds
                  .map((id) => pulsingMsgIds[id])
                  .filter(Boolean)
                  .join('|');
                return (
                  <SystemEventGroupCard
                    key={groupPulseKey ? `${group.id}::${groupPulseKey}` : group.id}
                    group={group}
                    displayIndex={displayIdx}
                    isActiveSearchMatch={isActiveMatchGroup}
                    activeSearchOccurrence={
                      isActiveMatchGroup && activeMatch?.field === 'content'
                        ? activeMatch.occurrenceInField
                        : null
                    }
                    highlightQuery={findQuery.trim() || undefined}
                    isPulsing={Boolean(groupPulseKey)}
                    copied={copiedState?.id === group.id}
                    onCopy={() => {
                      const text =
                        group.events.length === 1
                          ? group.events[0].content || group.events[0].compactSummary
                          : group.events
                              .map((ev) => {
                                const time = formatMessageTimestampLabel(ev.timestamp);
                                return `[${time}] ${ev.compactSummary}\n${ev.content}`;
                              })
                              .join('\n\n---\n\n');
                      navigator.clipboard?.writeText(text).catch(() => {});
                      setCopiedState({ id: group.id, raw: false });
                      setTimeout(() => {
                        setCopiedState((prev) => (prev?.id === group.id ? null : prev));
                      }, 1700);
                    }}
                    onToggleContext={(kind) => {
                      const targetState =
                        kind === 'permanent' ? !group.inContext : !group.temporaryContext;
                      for (const msgId of group.messageIds) {
                        const found = messages.find((m) => m.id === msgId);
                        if (!found) continue;
                        const current =
                          kind === 'permanent'
                            ? Boolean(found.inContext)
                            : Boolean(found.temporaryContext);
                        if (current !== targetState) {
                          onToggleContext(msgId, kind);
                        }
                      }
                    }}
                    onDelete={() => {
                      for (const msgId of group.messageIds) {
                        onDeleteMessage(msgId);
                      }
                    }}
                    onOpenExternalUrl={onOpenExternalUrl}
                    bindContextMenu={bindContextMenu}
                  />
                );
              }

              const msg = displayItem.message;
              const idx = displayItem.messageIndex;
              const isUser = msg.role === 'user';
              const hasIssue = Boolean(msg.stepIssueLabel);
              const isHardErrorIssue = Boolean(
                msg.stepIssueLabel &&
                  /(ошибк|сбой|failed|error|отклон|rejected|exception|превышен)/i.test(
                    msg.stepIssueLabel,
                  ),
              );
              const isTrigger = Boolean(msg.isSystemTrigger);
              const isThinkOpen = Boolean(expandedThink[msg.id]);
              const isUsageOpen = Boolean(expandedUsage[msg.id]);
              const usageItems = !isUser && !isTrigger ? buildUsageGridItems(msg) : [];
              const hasUsageStats = usageItems.length > 0;
              const summaryTokens = msg.usage?.totalTokens ?? msg.tokensUsed;
              const summarySpeed = msg.usage?.tokPerSec ?? msg.tokPerSec;
              const isActiveMatchMsg = activeMatch?.messageId === msg.id;

              let cardClasses =
                'rounded-xl border transition-colors px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0 mwai-anim-msg-enter';
              if (hasIssue && isHardErrorIssue) {
                cardClasses +=
                  ' border-rose-500/45 bg-rose-500/[0.06] backdrop-blur-sm dark:border-rose-500/40 dark:bg-rose-950/20';
              } else if (hasIssue) {
                cardClasses +=
                  ' border-amber-400/70 bg-amber-100/50 backdrop-blur-sm dark:border-amber-500/45 dark:bg-slate-900/70';
              } else if (isUser) {
                cardClasses += ' mwai-msg-user';
              } else {
                cardClasses += ' mwai-msg-ai';
              }
              if (isActiveMatchMsg) {
                cardClasses += ' ring-2 ring-sky-500/75';
              }
              const pulseKey = pulsingMsgIds[msg.id];
              if (pulseKey) {
                cardClasses += ' mwai-anim-msg-refresh';
              }

              return (
                <article
                  key={pulseKey ? `${msg.id}::${pulseKey}` : msg.id}
                  data-feed-msg-index={displayIdx}
                  data-feed-msg-id={msg.id}
                  data-role={isUser ? 'user' : 'assistant'}
                  data-updated-pulse={pulseKey ? 'true' : undefined}
                  className={cardClasses}
                  {...bindContextMenu(() => {
                    const selected = window.getSelection()?.toString().trim() ?? '';
                    const menuItems: ContextMenuItem[] = [];
                    if (selected) {
                      menuItems.push({
                        id: 'copy-selection',
                        label: 'Копировать выделенное',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        shortcut: 'Ctrl+C',
                        onSelect: () => {
                          navigator.clipboard?.writeText(selected).catch(() => {});
                        },
                      });
                    }
                    menuItems.push(
                      {
                        id: 'copy-msg',
                        label: 'Копировать сообщение',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        onSelect: () => handleCopy(msg, false),
                      },
                      ...(!isUser && !isTrigger
                        ? [
                            {
                              id: 'copy-msg-raw',
                              label: 'Копировать в сыром виде (raw)',
                              shortcut: 'Ctrl+ЛКМ',
                              icon: <Copy className="h-3.5 w-3.5" />,
                              onSelect: () => handleCopy(msg, true),
                            },
                          ]
                        : []),
                      {
                        id: 'toggle-perm-ctx',
                        label: msg.inContext
                          ? 'Убрать из постоянного контекста'
                          : 'Включить в постоянный контекст',
                        icon: <Check className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onSelect: () => onToggleContext(msg.id, 'permanent'),
                      },
                      {
                        id: 'toggle-temp-ctx',
                        label: msg.temporaryContext
                          ? 'Снять временный контекст'
                          : 'Добавить во временный контекст',
                        icon: <Clock className="h-3.5 w-3.5" />,
                        onSelect: () => onToggleContext(msg.id, 'temporary'),
                      },
                      {
                        id: 'delete-msg',
                        label: 'Удалить сообщение',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onSelect: () => onDeleteMessage(msg.id),
                      },
                    );
                    return {
                      title: isTrigger ? 'Системное событие' : isUser ? 'Ваше сообщение' : msg.model || 'Ответ модели',
                      items: menuItems,
                    };
                  })}
                >
                  {/* Quiet metadata header: action buttons stay pinned top-right on Row 1, while overflowing metadata wraps cleanly across full-width Row 2 */}
                  <div
                    data-testid={`message-header-${msg.id}`}
                    className="mb-1.5 flow-root text-[0.71875rem] text-slate-500 dark:text-slate-400"
                  >
                    <div
                      data-testid={`message-actions-${msg.id}`}
                      className="float-right ml-2 flex h-6 items-center gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleContext(msg.id, 'permanent')}
                        title={
                          msg.inContext
                            ? 'В постоянном контексте (нажмите, чтобы исключить)'
                            : 'Исключено из контекста (нажмите, чтобы включить)'
                        }
                        aria-label={`Постоянный контекст для сообщения ${msg.id}`}
                        className={`inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors ${
                          msg.inContext
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium'
                            : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleContext(msg.id, 'temporary')}
                        title="Временный контекст (только на 1 следующий шаг)"
                        aria-label={`Временный контекст для сообщения ${msg.id}`}
                        className={`inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors ${
                          msg.temporaryContext
                            ? 'mwai-accent-soft font-medium'
                            : 'text-slate-500 hover:bg-slate-300/50 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`copy-message-${msg.id}`}
                        onClick={(e) => handleCopy(msg, !isUser && !isTrigger && (e.ctrlKey || e.metaKey))}
                        title={
                          !isUser && !isTrigger
                            ? 'Копировать сообщение (Ctrl+ЛКМ — скопировать в сыром виде)'
                            : 'Копировать сообщение'
                        }
                        aria-label={`Копировать сообщение ${msg.id}`}
                        className="inline-flex h-6 items-center justify-center gap-1 rounded px-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {copiedState?.id === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            {copiedState.raw && (
                              <span
                                data-testid={`copy-raw-badge-${msg.id}`}
                                className="font-mono text-[0.625rem] font-semibold leading-none text-emerald-500"
                              >
                                RAW
                              </span>
                            )}
                          </>
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMessage(msg.id)}
                        title="Удалить запись"
                        aria-label={`Удалить сообщение ${msg.id}`}
                        className="inline-flex h-6 items-center justify-center rounded px-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div
                      data-testid={`message-meta-${msg.id}`}
                      className="leading-6 break-words"
                    >
                      <span
                        className={`font-semibold ${
                          isUser && !isTrigger
                            ? 'mwai-accent-text'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {isTrigger ? '⚙️ Система' : isUser ? 'Вы' : msg.model || 'Модель'}
                      </span>
                      {msg.stepNumber !== undefined && (
                        <>
                          {' '}
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span aria-hidden="true" className="opacity-65">·</span>
                            <span className="font-mono tabular-nums mwai-accent-text">
                              шаг {msg.stepNumber}
                            </span>
                          </span>
                        </>
                      )}
                      {msg.sourceDevice && (
                        <>
                          {' '}
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span aria-hidden="true" className="opacity-65">·</span>
                            <span>{msg.sourceDevice}</span>
                          </span>
                        </>
                      )}
                      {' '}
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span aria-hidden="true" className="opacity-65">·</span>
                        <span
                          className="tabular-nums"
                          title={formatMessageTimestampFull(msg.createdAt) || msg.createdAt}
                        >
                          {formatMessageTimestampLabel(msg.createdAt)}
                        </span>
                      </span>
                      {isStreaming &&
                      idx === messages.length - 1 &&
                      !isUser &&
                      !isTrigger &&
                      activeRequestStartedAt ? (
                        <>
                          {' '}
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span aria-hidden="true" className="opacity-65">·</span>
                            <span
                              data-testid="live-response-timer"
                              className="inline-flex items-center gap-1 font-mono font-medium tabular-nums mwai-accent-text"
                              title="Живой таймер текущей генерации ответа"
                            >
                              <Clock className="h-3 w-3 animate-pulse" />
                              {formatElapsedCompact(Math.max(0, liveNowMs - activeRequestStartedAt))}
                            </span>
                          </span>
                        </>
                      ) : !isUser &&
                        !isTrigger &&
                        typeof msg.usage?.totalDurationMs === 'number' &&
                        msg.usage.totalDurationMs > 0 ? (
                        <>
                          {' '}
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span aria-hidden="true" className="opacity-65">·</span>
                            <span
                              className="font-mono tabular-nums text-slate-500 dark:text-slate-400"
                              title="Время выполнения этого ответа"
                            >
                              {formatElapsedCompact(msg.usage.totalDurationMs)}
                            </span>
                          </span>
                        </>
                      ) : null}
                      {hasUsageStats && (
                        <>
                          {' '}
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <span aria-hidden="true" className="opacity-65">·</span>
                            <button
                              type="button"
                              data-testid={`usage-toggle-${msg.id}`}
                              aria-expanded={isUsageOpen}
                              onClick={() =>
                                setExpandedUsage((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                              title="Показать подробную детализацию токенов и таймингов запроса"
                              className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono tabular-nums text-slate-600 hover:bg-slate-300/40 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 transition-colors"
                            >
                              <Activity className="h-3 w-3 opacity-75 mwai-accent-text" />
                              <span>
                                {summaryTokens !== undefined ? `${summaryTokens} tok` : 'Метрики'}
                                {summarySpeed && summarySpeed > 0
                                  ? ` (${summarySpeed.toFixed(1)} tok/s)`
                                  : ''}
                              </span>
                              <ChevronDown
                                className={`h-3 w-3 opacity-70 transition-transform duration-150 ${
                                  isUsageOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Expandable per-request token & timing breakdown */}
                  {hasUsageStats && (
                    <div
                      className="mwai-collapse"
                      data-open={isUsageOpen ? 'true' : 'false'}
                      data-testid={`usage-panel-${msg.id}`}
                    >
                      <div>
                        <div className="mb-2.5 rounded-lg border border-slate-300/60 bg-slate-100/55 px-3 py-2 text-[0.6875rem] dark:border-slate-700/70 dark:bg-slate-950/55">
                          <div className="mb-1.5 flex items-center justify-between text-[0.65625rem] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <span>Детализация запроса и токенов</span>
                            {msg.usage?.providerName && (
                              <span className="font-normal normal-case">{msg.usage.providerName}</span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                            {usageItems.map((item) => (
                              <div key={item.label} className="min-w-0">
                                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400 truncate">
                                  {item.label}
                                </div>
                                <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums truncate">
                                  {item.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Semantic status label for preserved failed/interrupted attempts */}
                  {hasIssue && (
                    <div
                      className={`mb-2 flex items-center gap-2 text-xs font-medium ${
                        isHardErrorIssue
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{msg.stepIssueLabel}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        in_context: {msg.inContext ? 'да' : 'нет'}
                      </span>
                    </div>
                  )}

                  <>
                      {/* Collapsible <think> block */}
                      {msg.thinking && (
                        <div className="mb-2 rounded-lg border border-slate-300/60 bg-slate-100/45 backdrop-blur-xs dark:border-slate-700/70 dark:bg-slate-950/45">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedThink((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            aria-expanded={isThinkOpen}
                            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[0.71875rem] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                          >
                            <span>Размышления модели (&lt;think&gt;)</span>
                            <ChevronRight
                              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                isThinkOpen ? 'rotate-90' : ''
                              }`}
                            />
                          </button>
                          <div className="mwai-collapse" data-open={isThinkOpen ? 'true' : 'false'}>
                            <div>
                              <div className="border-t border-slate-200/70 px-3 py-2.5 text-xs leading-relaxed text-slate-600 whitespace-pre-wrap dark:border-slate-800 dark:text-slate-400">
                                {findQuery.trim()
                                  ? renderHighlightedPlainText(msg.thinking, {
                                      query: findQuery.trim(),
                                      activeOccurrence:
                                        activeMatch?.messageId === msg.id &&
                                        activeMatch.field === 'thinking'
                                          ? activeMatch.occurrenceInField
                                          : null,
                                      nextOrdinal: 0,
                                    })
                                  : msg.thinking}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Compact unified hairline-divided tool call traces */}
                      {msg.toolCalls && msg.toolCalls.length > 0 && (() => {
                        const isLiveStep = isStreaming && idx === messages.length - 1;
                        const totalCalls = msg.toolCalls.length;
                        let okCount = 0;
                        let errCount = 0;
                        let warnCount = 0;
                        let runCount = 0;
                        let totalDurationMs = 0;
                        const resolvedCalls = msg.toolCalls.map((tc) => {
                          const statusDisplay = resolveToolCallStatusDisplay(
                            tc.status,
                            tc.summary,
                            isLiveStep,
                          );
                          if (statusDisplay.tone === 'ok') okCount += 1;
                          else if (statusDisplay.tone === 'error') errCount += 1;
                          else if (
                            statusDisplay.tone === 'blocked' ||
                            statusDisplay.tone === 'interrupted'
                          ) {
                            warnCount += 1;
                          } else {
                            runCount += 1;
                          }
                          if (typeof tc.durationMs === 'number' && Number.isFinite(tc.durationMs)) {
                            totalDurationMs += tc.durationMs;
                          }
                          return { tc, statusDisplay };
                        });
                        const defaultCollapsed = totalCalls >= 5 && !isLiveStep;
                        const isGroupExpanded =
                          expandedToolGroups[msg.id] ?? !defaultCollapsed;
                        const visibleCalls =
                          !isGroupExpanded && totalCalls >= 3
                            ? resolvedCalls.slice(-2)
                            : resolvedCalls;
                        const hiddenCount = resolvedCalls.length - visibleCalls.length;

                        return (
                          <div
                            data-testid={`tool-call-group-${msg.id}`}
                            className="mb-2.5 overflow-hidden rounded-lg border border-slate-300/60 bg-slate-100/50 text-xs dark:border-slate-800 dark:bg-slate-950/65 divide-y divide-slate-200/75 dark:divide-slate-800/80"
                          >
                            {totalCalls >= 2 && (
                              <div
                                data-testid={`tool-group-header-${msg.id}`}
                                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-slate-200/35 px-2.5 py-1 text-[0.6875rem] text-slate-600 dark:bg-slate-900/55 dark:text-slate-400"
                              >
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                                  <Wrench className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="font-medium text-slate-700 dark:text-slate-200">
                                    Инструменты ({totalCalls})
                                  </span>
                                  {okCount > 0 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-50">·</span>
                                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                        {okCount} ок
                                      </span>
                                    </>
                                  )}
                                  {errCount > 0 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-50">·</span>
                                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                                        {errCount} ошиб.
                                      </span>
                                    </>
                                  )}
                                  {warnCount > 0 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-50">·</span>
                                      <span className="font-medium text-amber-700 dark:text-amber-300">
                                        {warnCount} прерв.
                                      </span>
                                    </>
                                  )}
                                  {runCount > 0 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-50">·</span>
                                      <span className="font-medium text-sky-700 dark:text-sky-400">
                                        {runCount} в работе
                                      </span>
                                    </>
                                  )}
                                  {totalDurationMs > 0 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-50">·</span>
                                      <span className="font-mono text-[0.65625rem]">
                                        {formatDurationMs(totalDurationMs)}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {totalCalls >= 3 && (
                                  <button
                                    type="button"
                                    data-testid={`tool-group-toggle-${msg.id}`}
                                    onClick={() =>
                                      setExpandedToolGroups((prev) => ({
                                        ...prev,
                                        [msg.id]: !isGroupExpanded,
                                      }))
                                    }
                                    className="font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors"
                                  >
                                    {isGroupExpanded
                                      ? 'Свернуть'
                                      : `Показать все (+${hiddenCount})`}
                                  </button>
                                )}
                              </div>
                            )}

                            {visibleCalls.map(({ tc, statusDisplay }) => {
                              const isToolOpen = Boolean(expandedTools[tc.id]);
                              const displaySummary =
                                tc.status === 'running' && !isLiveStep
                                  ? 'Не завершено: шаг прерван'
                                  : tc.summary;
                              const argsDisplay = tc.argsText?.trim() || tc.argsPreview || '{}';
                              const outputDisplay = tc.outputText?.trim() || displaySummary;
                              return (
                                <div key={tc.id} data-testid={`tool-call-${tc.id}`}>
                                  <button
                                    type="button"
                                    data-testid={`tool-call-toggle-${tc.id}`}
                                    aria-expanded={isToolOpen}
                                    onClick={() =>
                                      setExpandedTools((prev) => ({
                                        ...prev,
                                        [tc.id]: !prev[tc.id],
                                      }))
                                    }
                                    className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1.5 text-left transition-colors hover:bg-slate-200/50 dark:hover:bg-slate-900/55"
                                  >
                                    <div className="flex min-w-0 flex-1 basis-[140px] items-center gap-2 overflow-hidden">
                                      {totalCalls === 1 && (
                                        <Wrench className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                      )}
                                      <span className="font-mono text-[0.6875rem] text-slate-500 tabular-nums shrink-0">
                                        {tc.timestamp}
                                      </span>
                                      <span className="font-mono font-medium text-slate-800 dark:text-slate-100 shrink-0">
                                        {tc.toolName}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400 truncate">
                                        {displaySummary}
                                      </span>
                                    </div>
                                    <div className="ml-auto flex items-center gap-2 shrink-0">
                                      {typeof tc.durationMs === 'number' && (
                                        <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                                          {formatDurationMs(tc.durationMs)}
                                        </span>
                                      )}
                                      <span
                                        className={`text-[0.6875rem] font-semibold ${
                                          statusDisplay.tone === 'ok'
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : statusDisplay.tone === 'blocked' ||
                                                statusDisplay.tone === 'interrupted'
                                              ? 'text-amber-700 dark:text-amber-300'
                                              : statusDisplay.tone === 'error'
                                                ? 'text-rose-700 dark:text-rose-400'
                                                : 'text-sky-700 dark:text-sky-400'
                                        }`}
                                      >
                                        {statusDisplay.label}
                                      </span>
                                      <ChevronRight
                                        className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${
                                          isToolOpen ? 'rotate-90' : ''
                                        }`}
                                      />
                                    </div>
                                  </button>

                                  <div
                                    className="mwai-collapse"
                                    data-open={isToolOpen ? 'true' : 'false'}
                                    data-testid={`tool-call-panel-${tc.id}`}
                                  >
                                    <div>
                                      <div className="space-y-2 border-t border-slate-200/80 px-2.5 py-2 dark:border-slate-800/80">
                                        <div>
                                          <div className="mb-1 flex items-center justify-between text-[0.65625rem] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            <span>Параметры вызова</span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleCopyToolText(`${tc.id}-args`, argsDisplay)
                                              }
                                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.625rem] font-medium normal-case text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                            >
                                              {copiedToolPart === `${tc.id}-args` ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                              ) : (
                                                <Copy className="h-3 w-3" />
                                              )}
                                              Копировать
                                            </button>
                                          </div>
                                          <pre className="max-h-40 overflow-auto rounded-md border border-slate-300/60 bg-white/75 p-2 font-mono text-[0.6875rem] leading-relaxed text-slate-800 whitespace-pre-wrap break-words dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
                                            {argsDisplay}
                                          </pre>
                                        </div>

                                        <div>
                                          <div className="mb-1 flex items-center justify-between text-[0.65625rem] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            <span>Вывод / результат</span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleCopyToolText(`${tc.id}-out`, outputDisplay)
                                              }
                                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.625rem] font-medium normal-case text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                            >
                                              {copiedToolPart === `${tc.id}-out` ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                              ) : (
                                                <Copy className="h-3 w-3" />
                                              )}
                                              Копировать
                                            </button>
                                          </div>
                                          <pre className="max-h-64 overflow-auto rounded-md border border-slate-300/60 bg-white/75 p-2 font-mono text-[0.6875rem] leading-relaxed text-slate-800 whitespace-pre-wrap break-words dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
                                            {outputDisplay}
                                          </pre>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* Message attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2 text-xs">
                          {msg.attachments.map((att) => {
                              const hasAttachmentPayload = Boolean(
                                att.dataUrl ||
                                  att.dataBase64 ||
                                  att.textContent ||
                                  att.mediaCacheKey ||
                                  att.diskPath,
                              );
                              const triggerFallbackDownload = (item: AttachmentItem) => {
                                let blob: Blob;
                                if (item.dataBase64) {
                                  const bytes = base64ToBytes(item.dataBase64);
                                  const safeCopy = new Uint8Array(bytes.byteLength);
                                  safeCopy.set(bytes);
                                  blob = new Blob([safeCopy.buffer], {
                                    type: item.mimeType || 'application/octet-stream',
                                  });
                                } else if (item.dataUrl) {
                                  const bytes = base64ToBytes(item.dataUrl);
                                  const safeCopy = new Uint8Array(bytes.byteLength);
                                  safeCopy.set(bytes);
                                  blob = new Blob([safeCopy.buffer], {
                                    type: item.mimeType || 'application/octet-stream',
                                  });
                                } else {
                                  blob = new Blob([item.textContent || ''], {
                                    type: item.mimeType || 'text/plain;charset=utf-8',
                                  });
                                }
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = item.name || 'document';
                                document.body.appendChild(a);
                                a.click();
                                a.remove();
                                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                              };
                              const handleOpen = () => {
                                if (onOpenAttachment) onOpenAttachment(att);
                                else if (hasAttachmentPayload) triggerFallbackDownload(att);
                              };
                              const handleSave = () => {
                                if (onSaveAttachment) onSaveAttachment(att);
                                else if (hasAttachmentPayload) triggerFallbackDownload(att);
                              };
                              const handleReveal = () => {
                                if (onRevealAttachment) onRevealAttachment(att);
                              };
                              const handleCopyPath = () => {
                                if (onCopyAttachmentPath) onCopyAttachmentPath(att);
                                else {
                                  navigator.clipboard?.writeText(att.diskPath || att.name).catch(() => {});
                                }
                              };
                              const canToggleOriginal = Boolean(
                                att.sourceDiskPath &&
                                  isAttachmentEligibleForOriginalEdit(att) &&
                                  onToggleAttachmentOriginalEdit,
                              );
                              const canInspectDiff = Boolean(
                                (att.diffText || att.changeSummary) && onInspectAttachmentDiff,
                              );
                              const canRevertOriginal = Boolean(
                                att.editedInPlace &&
                                  att.sourceDiskPath &&
                                  (att.originalBackupMediaId || att.originalBackupBase64) &&
                                  onRevertAttachmentOriginal,
                              );
                              const canConvertToPdf = Boolean(
                                onConvertAttachmentToPdf &&
                                  /\.(docx|xlsx|pptx|odt|ods|odp)$/i.test(att.name) &&
                                  hasAttachmentPayload,
                              );
                              const attCtxProps = bindContextMenu(() => ({
                                title: att.name,
                                items: [
                                  {
                                    id: 'open',
                                    label: 'Открыть файл',
                                    icon: <ExternalLink className="h-3.5 w-3.5" />,
                                    disabled: !hasAttachmentPayload,
                                    onSelect: handleOpen,
                                  },
                                  {
                                    id: 'reveal',
                                    label: 'Открыть папку с файлом',
                                    icon: <FolderOpen className="h-3.5 w-3.5" />,
                                    disabled: !hasAttachmentPayload,
                                    onSelect: handleReveal,
                                  },
                                  {
                                    id: 'save-as',
                                    label: 'Сохранить как…',
                                    icon: <ArrowDownToLine className="h-3.5 w-3.5" />,
                                    disabled: !hasAttachmentPayload,
                                    onSelect: handleSave,
                                  },
                                  ...(canInspectDiff
                                    ? [
                                        {
                                          id: 'inspect-diff',
                                          label: 'Что изменилось',
                                          icon: <FileDiff className="h-3.5 w-3.5" />,
                                          dividerBefore: true,
                                          onSelect: () => onInspectAttachmentDiff?.(att),
                                        },
                                      ]
                                    : []),
                                  ...(canRevertOriginal
                                    ? [
                                        {
                                          id: 'revert-original',
                                          label: 'Откатить оригинал',
                                          icon: <RotateCcw className="h-3.5 w-3.5" />,
                                          onSelect: () => onRevertAttachmentOriginal?.(att),
                                        },
                                      ]
                                    : []),
                                  ...(canToggleOriginal
                                    ? [
                                        {
                                          id: 'toggle-original',
                                          label: att.allowOriginalEdit
                                            ? 'Переключить на копию (запретить правку оригинала)'
                                            : 'Разрешить правку оригинала на диске',
                                          icon: <Pencil className="h-3.5 w-3.5" />,
                                          dividerBefore: !canInspectDiff && !canRevertOriginal,
                                          onSelect: () => onToggleAttachmentOriginalEdit?.(att),
                                        },
                                      ]
                                    : []),
                                  ...(canConvertToPdf
                                    ? [
                                        {
                                          id: 'convert-pdf',
                                          label: 'Конвертировать в PDF (LibreOffice)',
                                          icon: <FileOutput className="h-3.5 w-3.5" />,
                                          dividerBefore: true,
                                          onSelect: () => onConvertAttachmentToPdf?.(att),
                                        },
                                      ]
                                    : []),
                                  {
                                    id: 'copy-path',
                                    label: 'Скопировать путь',
                                    icon: <Copy className="h-3.5 w-3.5" />,
                                    dividerBefore: true,
                                    onSelect: handleCopyPath,
                                  },
                                ],
                              }));
                              const compactDiskPath = att.diskPath
                                ? att.diskPath.length > 48
                                  ? `…${att.diskPath.slice(-45)}`
                                  : att.diskPath
                                : null;

                              return (
                                <div
                                  key={att.id}
                                  data-testid={`message-attachment-${att.kind}`}
                                  {...attCtxProps}
                                  className={`group/att inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-400/35 bg-white/60 px-2.5 py-1.5 transition-colors hover:border-sky-400/50 dark:border-slate-700/80 dark:bg-slate-950/55 dark:hover:border-sky-500/45 ${
                                    att.kind === 'audio' && att.dataUrl ? 'flex-col items-start gap-1.5 sm:flex-row sm:items-center' : ''
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={handleOpen}
                                    disabled={!hasAttachmentPayload}
                                    title={
                                      att.diskPath
                                        ? `Открыть ${att.name}\n${att.diskPath}\n(ПКМ — открыть папку / сохранить как)`
                                        : `Нажмите, чтобы открыть ${att.name} (ПКМ — открыть папку / сохранить как)`
                                    }
                                    className="flex min-w-0 items-center gap-2 text-left transition-opacity hover:opacity-90 disabled:cursor-default"
                                  >
                                    {att.kind === 'image' && att.dataUrl && (
                                      <img
                                        src={att.dataUrl}
                                        alt={att.name}
                                        className="h-12 w-12 shrink-0 rounded object-cover border border-black/10 dark:border-white/10"
                                      />
                                    )}
                                    {att.kind === 'video' && (
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-violet-500/15 text-violet-700 dark:text-violet-300">
                                        <Film className="h-4 w-4" />
                                      </span>
                                    )}
                                    {att.kind === 'pdf' && (
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-rose-500/15 text-rose-700 dark:text-rose-300">
                                        <FileText className="h-4 w-4" />
                                      </span>
                                    )}
                                    {att.kind === 'document' && (
                                      <span
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded ${
                                          /\.xlsx?$/i.test(att.name) || /\.ods$/i.test(att.name) || /\.csv$/i.test(att.name)
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                            : /\.pptx?$/i.test(att.name) || /\.odp$/i.test(att.name)
                                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                              : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                        }`}
                                      >
                                        <FileText className="h-4 w-4" />
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <div className="max-w-[220px] truncate font-mono text-[0.71875rem] font-medium text-slate-800 group-hover/att:text-sky-700 dark:text-slate-100 dark:group-hover/att:text-sky-300">
                                          {att.name}
                                        </div>
                                        {att.editedInPlace && (
                                          <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[0.58rem] font-semibold text-emerald-800 dark:text-emerald-300">
                                            Оригинал обновлён
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                        {att.previewText || `${Math.max(1, Math.round(att.sizeBytes / 1024))} КБ`}
                                      </div>
                                      {compactDiskPath && (
                                        <div
                                          className="max-w-[240px] truncate font-mono text-[0.6rem] text-slate-400 dark:text-slate-500"
                                          title={att.diskPath}
                                        >
                                          {compactDiskPath}
                                        </div>
                                      )}
                                    </div>
                                  </button>
                                  {(hasAttachmentPayload || canToggleOriginal || canInspectDiff || canRevertOriginal) && (
                                    <div className="flex shrink-0 items-center gap-1">
                                      {canToggleOriginal && !att.editedInPlace && (
                                        <button
                                          type="button"
                                          data-testid="message-attachment-original-toggle"
                                          aria-pressed={Boolean(att.allowOriginalEdit)}
                                          title={
                                            att.allowOriginalEdit
                                              ? 'Прямое редактирование оригинала разрешено — нажмите, чтобы вернуться к копиям'
                                              : 'Разрешить модели редактировать этот исходный файл напрямую на диске'
                                          }
                                          aria-label={
                                            att.allowOriginalEdit
                                              ? `Запретить правку оригинала ${att.name}`
                                              : `Разрешить правку оригинала ${att.name}`
                                          }
                                          onClick={() => onToggleAttachmentOriginalEdit?.(att)}
                                          className={`inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[0.625rem] font-medium transition-colors ${
                                            att.allowOriginalEdit
                                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:border-amber-400/45 dark:bg-amber-500/20 dark:text-amber-200'
                                              : 'border-slate-300/80 bg-white/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                                          }`}
                                        >
                                          <Pencil className="h-3 w-3" />
                                          <span>{att.allowOriginalEdit ? 'Оригинал ✓' : 'Оригинал'}</span>
                                        </button>
                                      )}
                                      {canInspectDiff && (
                                        <button
                                          type="button"
                                          data-testid="message-attachment-diff"
                                          title={`Что изменилось в ${att.name}`}
                                          aria-label={`Что изменилось в ${att.name}`}
                                          onClick={() => onInspectAttachmentDiff?.(att)}
                                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300/80 bg-white/80 text-slate-600 transition-colors hover:bg-violet-500/15 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-violet-500/20 dark:hover:text-violet-200"
                                        >
                                          <FileDiff className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {canRevertOriginal && (
                                        <button
                                          type="button"
                                          data-testid="message-attachment-revert"
                                          title={`Откатить оригинал ${att.name} к исходной версии`}
                                          aria-label={`Откатить оригинал ${att.name}`}
                                          onClick={() => onRevertAttachmentOriginal?.(att)}
                                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200"
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {hasAttachmentPayload && (
                                        <>
                                          <button
                                            type="button"
                                            data-testid="message-attachment-open"
                                            title={`Открыть ${att.name}`}
                                            aria-label={`Открыть ${att.name}`}
                                            onClick={handleOpen}
                                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300/80 bg-white/80 text-slate-600 transition-colors hover:bg-sky-500/15 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-sky-500/20 dark:hover:text-sky-200"
                                          >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                          </button>
                                          {onRevealAttachment && (
                                            <button
                                              type="button"
                                              data-testid="message-attachment-reveal"
                                              title={`Открыть папку с файлом ${att.name}`}
                                              aria-label={`Открыть папку с файлом ${att.name}`}
                                              onClick={handleReveal}
                                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300/80 bg-white/80 text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                                            >
                                              <FolderOpen className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            data-testid="message-attachment-download"
                                            title={`Сохранить ${att.name} как…`}
                                            aria-label={`Сохранить ${att.name} как`}
                                            onClick={handleSave}
                                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300/80 bg-white/80 text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                                          >
                                            <ArrowDownToLine className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                  {att.kind === 'audio' && att.dataUrl && (
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={att.dataUrl}
                                      className="h-8 max-w-[240px]"
                                      aria-label={`Аудиовложение ${att.name}`}
                                    />
                                  )}
                                </div>
                              );
                          })}
                        </div>
                      )}

                      {(() => {
                        const displayContent =
                          !isUser && !msg.isSystemTrigger
                            ? stripToolCallMarkup(msg.content)
                            : msg.content;
                        const hasQuestionnaireCard = Boolean(msg.planQuestionnaireCard);
                        const qCard = msg.planQuestionnaireCard;
                        const isLatestMsg = idx === messages.length - 1;
                        let nearestUserTopic: string | null = null;
                        if (!isUser && !msg.isSystemTrigger && !displayContent && !hasQuestionnaireCard) {
                          for (let back = idx - 1; back >= 0; back -= 1) {
                            const prev = messages[back];
                            if (prev.role === 'user' && !prev.isSystemTrigger && prev.content.trim()) {
                              nearestUserTopic = prev.content;
                              break;
                            }
                          }
                        }
                        const stepActivity =
                          !isUser && !msg.isSystemTrigger && !displayContent && !hasQuestionnaireCard
                            ? describeAgentStepActivity({
                                message: msg,
                                isStreaming,
                                isLatestMessage: isLatestMsg,
                                activePlan,
                                busyLabel,
                                taskTopic: nearestUserTopic,
                                projectPolicy,
                              })
                            : null;

                        return (
                          <>
                            {displayContent ? (
                              <MarkdownRenderer
                                content={displayContent}
                                showReplaceSourceAction={isChatMode && !isUser}
                                onReplaceSource={onReplaceSource}
                                onOpenExternalUrl={onOpenExternalUrl}
                                highlightQuery={findQuery.trim() || undefined}
                                activeHighlightOccurrence={
                                  activeMatch?.messageId === msg.id && activeMatch.field === 'content'
                                    ? activeMatch.occurrenceInField
                                    : null
                                }
                              />
                            ) : stepActivity ? (
                              <div
                                data-testid="step-activity-line"
                                className="flex items-center gap-2 py-0.5 text-xs text-slate-600 dark:text-slate-300"
                              >
                                {stepActivity.phase === 'running' ? (
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500 animate-pulse" />
                                ) : (
                                  <Activity className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                                )}
                                <span
                                  className={
                                    stepActivity.phase === 'running'
                                      ? 'font-medium text-slate-700 dark:text-slate-200'
                                      : 'italic text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  {stepActivity.text}
                                </span>
                              </div>
                            ) : null}

                            {qCard && (
                              <div
                                data-testid="feed-questionnaire-card"
                                data-status={qCard.status}
                                className={`mt-2 rounded-xl border p-3 text-xs ${
                                  qCard.status === 'submitted'
                                    ? 'border-emerald-500/35 bg-emerald-500/8 dark:bg-emerald-950/25'
                                    : 'mwai-accent-soft'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <ClipboardList className="h-4 w-4 shrink-0" />
                                    <div className="min-w-0">
                                      <div className="font-semibold truncate">
                                        {qCard.title || 'Уточняющие вопросы по плану'}
                                      </div>
                                      <div className="text-[0.6875rem] opacity-80">
                                        {qCard.status === 'submitted'
                                          ? 'Ответы сохранены и переданы агенту'
                                          : `Вопросов: ${qCard.questionCount} · пошаговый опросник открыт в панели «План»`}
                                      </div>
                                    </div>
                                  </div>
                                  {onOpenPlanQuestionnaire && (
                                    <button
                                      type="button"
                                      data-testid="feed-open-questionnaire-btn"
                                      onClick={onOpenPlanQuestionnaire}
                                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                                        qCard.status === 'submitted'
                                          ? 'border border-emerald-500/40 bg-white/80 text-emerald-800 hover:bg-white dark:bg-slate-900/70 dark:text-emerald-200'
                                          : 'mwai-accent-btn'
                                      }`}
                                    >
                                      <ListChecks className="h-3.5 w-3.5" />
                                      {qCard.status === 'submitted'
                                        ? 'Посмотреть в «Плане»'
                                        : 'Ответить в «Плане»'}
                                    </button>
                                  )}
                                </div>
                                {qCard.status === 'submitted' && qCard.summaryMarkdown && (
                                  <div className="mt-2 border-t border-emerald-500/25 pt-2">
                                    <MarkdownRenderer
                                      content={qCard.summaryMarkdown}
                                      onOpenExternalUrl={onOpenExternalUrl}
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        );
                      })()}

                      {msg.shellResult && (() => {
                        const sr = msg.shellResult;
                        const cleanOut = sr.output.trim();
                        if (sr.status === 'running') {
                          return (
                            <div
                              data-testid={`shell-result-${msg.id}`}
                              className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400"
                            >
                              <span className="h-2 w-2 rounded-full bg-sky-500 animate-pulse" />
                              <span>Выполняется…</span>
                            </div>
                          );
                        }
                        if (!cleanOut) {
                          return (
                            <div
                              data-testid={`shell-result-${msg.id}`}
                              className={`mt-2 text-xs font-medium ${
                                sr.status === 'error'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              Результат: команда завершена
                              {typeof sr.exitCode === 'number' ? ` (код ${sr.exitCode})` : ''}.
                            </div>
                          );
                        }
                        const isLarge = shouldCollapseShellOutput(cleanOut);
                        const collapseKey = `shell-out-${msg.id}`;
                        const isOpen = Boolean(expandedTools[collapseKey]);
                        const lineCount = cleanOut.split('\n').length;
                        if (!isLarge) {
                          return (
                            <div
                              data-testid={`shell-result-${msg.id}`}
                              className="mt-2 rounded-lg border border-slate-300/70 bg-slate-100/70 px-3 py-2 text-xs dark:border-slate-700/70 dark:bg-slate-950/60"
                            >
                              <span
                                className={`font-semibold ${
                                  sr.status === 'error'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                Результат{typeof sr.exitCode === 'number' && sr.exitCode !== 0 ? ` (код ${sr.exitCode})` : ''}:
                              </span>{' '}
                              <span className="whitespace-pre-wrap break-words font-mono text-[0.75rem] text-slate-800 dark:text-slate-200">
                                {cleanOut}
                              </span>
                            </div>
                          );
                        }
                        return (
                          <div
                            data-testid={`shell-result-${msg.id}`}
                            className="mt-2 overflow-hidden rounded-lg border border-slate-300/75 bg-slate-100/70 dark:border-slate-700/75 dark:bg-slate-950/65"
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpandedTools((prev) => ({
                                  ...prev,
                                  [collapseKey]: !prev[collapseKey],
                                }))
                              }
                              className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <ChevronRight
                                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 shrink-0 ${
                                    isOpen ? 'rotate-90' : ''
                                  }`}
                                />
                                <span
                                  className={`font-semibold ${
                                    sr.status === 'error'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  Результат ({lineCount} стр.
                                  {typeof sr.exitCode === 'number' && sr.exitCode !== 0
                                    ? ` · код ${sr.exitCode}`
                                    : ''}
                                  )
                                </span>
                              </div>
                              <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400 shrink-0">
                                {isOpen ? 'Свернуть' : 'Показать вывод'}
                              </span>
                            </button>
                            <div
                              className="mwai-collapse"
                              data-open={isOpen ? 'true' : 'false'}
                            >
                              <div>
                                <div className="border-t border-slate-300/70 px-3 py-2 dark:border-slate-800/80">
                                  <div className="mb-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => handleCopyToolText(collapseKey, cleanOut)}
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    >
                                      {copiedToolPart === collapseKey ? (
                                        <Check className="h-3 w-3 text-emerald-500" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                      <span>{copiedToolPart === collapseKey ? 'Скопировано' : 'Копировать'}</span>
                                    </button>
                                  </div>
                                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.71875rem] leading-relaxed text-slate-800 dark:text-slate-200">
                                    {cleanOut}
                                  </pre>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {msg.interrupted && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
                          <span className="text-amber-600 dark:text-amber-400">
                            Генерация прервана. Отправьте новое сообщение (продолжит с места обрыва) или нажмите:
                          </span>
                          <button
                            type="button"
                            onClick={() => onContinueFromInterrupt(msg.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
                          >
                            <Play className="h-3 w-3" />
                            Продолжить с места обрыва
                          </button>
                        </div>
                      )}
                    </>
                </article>
              );
            })
          )}

          {!isStreaming && canContinueAgentTask && onContinueAgentTask && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-100/60 px-4 py-2.5 text-xs dark:border-amber-500/40 dark:bg-amber-950/35 mwai-anim-msg-enter">
              <span className="text-amber-900 dark:text-amber-200">
                {agentPauseReason === 'supervisor'
                  ? 'Агент приостановлен супервизором (защита от цикла без инструментов). Можно продолжить выполнение с текущего контекста.'
                  : 'Агент приостановился на лимите шагов. Можно продолжить выполнение с текущего контекста.'}
              </span>
              <button
                type="button"
                data-testid="agent-continue-task"
                onClick={onContinueAgentTask}
                className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 font-semibold whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                Продолжить выполнение
              </button>
            </div>
          )}

          {!isChatMode &&
            !isStreaming &&
            projectPolicy === 'plan' &&
            planModeSwitchPrompt &&
            onSwitchPlanModeAndExecute && (
              <div
                data-testid="plan-mode-switch-banner"
                className="flex flex-col gap-2.5 w-full min-w-0 overflow-hidden rounded-xl border border-amber-500/45 bg-amber-500/10 px-3.5 py-2.5 text-xs dark:border-amber-400/40 dark:bg-amber-950/35 mwai-anim-msg-enter"
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold leading-snug text-amber-950 dark:text-amber-100 break-words">
                        Режим Plan (только чтение) — для выполнения шагов нужен Build или Auto
                      </div>
                      <div className="mt-0.5 text-[0.71875rem] leading-snug text-amber-900/90 dark:text-amber-200/90 break-words">
                        {planModeSwitchPrompt.reason}
                        {planModeSwitchPrompt.blockedCount > 0
                          ? ` (заблокировано шагов: ${planModeSwitchPrompt.blockedCount}; при переключении статусы разблокируются автоматически)`
                          : ''}
                      </div>
                    </div>
                  </div>
                  {onDismissPlanModeSwitchPrompt && (
                    <button
                      type="button"
                      data-testid="plan-switch-dismiss-btn"
                      onClick={onDismissPlanModeSwitchPrompt}
                      aria-label="Скрыть предложение переключения режима"
                      className="shrink-0 -mr-1 -mt-0.5 rounded-md p-1 text-amber-800/70 hover:bg-amber-500/15 hover:text-amber-950 dark:text-amber-200/70 dark:hover:text-amber-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    data-testid="plan-switch-build-btn"
                    onClick={() => onSwitchPlanModeAndExecute('build')}
                    className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 text-center font-semibold leading-tight"
                  >
                    <Play className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 break-words">Переключить в Build и запустить</span>
                  </button>
                  <button
                    type="button"
                    data-testid="plan-switch-auto-btn"
                    onClick={() => onSwitchPlanModeAndExecute('auto')}
                    className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/45 bg-white/85 px-2.5 py-1.5 text-center font-semibold leading-tight text-amber-900 hover:bg-amber-100 dark:border-amber-400/40 dark:bg-slate-900/80 dark:text-amber-100 dark:hover:bg-amber-950/60"
                  >
                    <span className="min-w-0 break-words">В Auto и запустить</span>
                  </button>
                </div>
              </div>
            )}

          {!isChatMode &&
            onStartPlanExecution &&
            !(projectPolicy === 'plan' && planModeSwitchPrompt) &&
            shouldShowStartPlanExecutionButton({
              plan: activePlan,
              messages,
              isStreaming,
              policy: projectPolicy,
            }) && (
              <div
                data-testid="start-plan-execution-bar"
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs dark:border-emerald-500/35 dark:bg-emerald-950/35 mwai-anim-msg-enter"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="min-w-0">
                    <div className="font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                      План готов к запуску ({activePlan?.steps.length ?? 0} шаг.)
                    </div>
                    {activePlan?.title && (
                      <div className="text-[0.6875rem] text-emerald-800/80 dark:text-emerald-300/80 truncate">
                        {activePlan.title}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="start-plan-execution-btn"
                  onClick={onStartPlanExecution}
                  className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3.5 py-1.5 font-semibold whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  Приступить к выполнению
                </button>
              </div>
            )}

          {!isChatMode && !isStreaming && autonomousCountdown && (
            <div
              data-testid="autonomous-plan-countdown-banner"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-500/45 bg-sky-500/10 px-4 py-2.5 text-xs dark:border-sky-400/40 dark:bg-sky-950/40 mwai-anim-msg-enter"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Timer className="mt-0.5 h-4 w-4 shrink-0 animate-pulse text-sky-600 dark:text-sky-400" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-sky-950 dark:text-sky-100">
                    <span>Автопереход к следующему этапу</span>
                    <span
                      data-testid="autonomous-countdown-timer"
                      className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[0.6875rem] text-sky-800 dark:text-sky-200 tabular-nums"
                    >
                      через {formatCountdownDuration(autonomousCountdown.remainingSec)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[0.71875rem] text-sky-900/90 dark:text-sky-200/90 break-words">
                    Следующий этап {autonomousCountdown.nextStepPath}: {autonomousCountdown.nextStepTitle}
                  </div>
                  {autonomousCountdown.completedStageTitle && (
                    <div className="mt-0.5 text-[0.65625rem] text-sky-800/75 dark:text-sky-300/75 truncate">
                      Завершён: {autonomousCountdown.completedStageTitle}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {onCancelAutonomousCountdown && (
                  <button
                    type="button"
                    data-testid="autonomous-countdown-stop"
                    onClick={onCancelAutonomousCountdown}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/10 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-500/20 dark:border-rose-400/40 dark:text-rose-300 whitespace-nowrap"
                  >
                    <Square className="h-3 w-3" />
                    Остановить
                  </button>
                )}
                {onContinueAutonomousNow && (
                  <button
                    type="button"
                    data-testid="autonomous-countdown-continue"
                    onClick={onContinueAutonomousNow}
                    className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 font-semibold whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Продолжить
                  </button>
                )}
              </div>
            </div>
          )}

          {isStreaming && (() => {
            let latestUserTopic: string | null = null;
            for (let back = messages.length - 1; back >= 0; back -= 1) {
              const prev = messages[back];
              if (prev.role === 'user' && !prev.isSystemTrigger && prev.content.trim()) {
                latestUserTopic = prev.content;
                break;
              }
            }
            const banner = describeStreamingBanner({
              isChatMode,
              activePlan,
              latestMessage: messages[messages.length - 1] ?? null,
              busyLabel,
              queuePosition,
              taskTopic: latestUserTopic,
              projectPolicy,
            });
            return (
              <div
                data-testid={banner.isPlan ? 'feed-streaming-plan-step' : 'feed-streaming-banner'}
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2 text-xs mwai-anim-msg-enter ${
                  banner.isQueued
                    ? 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:border-sky-400/35 dark:bg-sky-950/35 dark:text-sky-200'
                    : 'mwai-accent-soft'
                }`}
              >
                <span
                  className={`mt-1 h-2 w-2 rounded-full animate-pulse shrink-0 ${
                    banner.isQueued ? 'bg-sky-500' : 'mwai-accent-dot'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="leading-snug font-medium break-words">{banner.primary}</div>
                  {banner.secondary && (
                    <div className="mt-0.5 text-[0.6875rem] opacity-85 leading-snug break-words">
                      {banner.secondary}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Bottom-right jump-to-end button (shown only when not at bottom) */}
      {navState.canJumpBottom && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10">
          <button
            type="button"
            data-testid="feed-jump-bottom"
            onClick={scrollToBottom}
            aria-label="В конец ленты"
            title="Прокрутить в самый низ"
            className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200 mwai-anim-pop-up-in"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
