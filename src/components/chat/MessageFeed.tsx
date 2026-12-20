import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cog,
  Copy,
  Play,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { MessageItem, MessageUsageDetails, PlatformKind } from '../../types/mwai';
import { matchGlobalHotkey } from '../../core/hotkeys';
import { getFeedSearchAriaLabel } from '../../core/platformCopy';
import { MarkdownRenderer } from './MarkdownRenderer';

interface MessageFeedProps {
  messages: MessageItem[];
  isChatMode: boolean;
  isStreaming: boolean;
  emptyTitle: string;
  emptyDescription: string;
  onToggleContext: (msgId: string, kind: 'permanent' | 'temporary') => void;
  onDeleteMessage: (msgId: string) => void;
  onContinueFromInterrupt: (msgId: string) => void;
  onReplaceSource?: (filename: string, code: string) => void;
  findOpen?: boolean;
  onFindOpenChange?: (open: boolean) => void;
  platform?: PlatformKind;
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
  messages,
  isChatMode,
  isStreaming,
  emptyTitle,
  emptyDescription,
  onToggleContext,
  onDeleteMessage,
  onContinueFromInterrupt,
  onReplaceSource,
  findOpen: controlledFindOpen,
  onFindOpenChange,
  platform = 'windows',
}: MessageFeedProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isPinnedToBottomRef = useRef(true);
  const programmaticScrollUntilRef = useRef(0);
  const lastUserMsgIdRef = useRef<string | null>(
    [...messages].reverse().find((m) => m.role === 'user')?.id ?? null,
  );
  const [expandedThink, setExpandedThink] = useState<Record<string, boolean>>({});
  const [expandedTriggers, setExpandedTriggers] = useState<Record<string, boolean>>({});
  const [expandedUsage, setExpandedUsage] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [internalFindOpen, setInternalFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');

  const findOpen = controlledFindOpen ?? internalFindOpen;
  const setFindOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(findOpen) : next;
    if (onFindOpenChange) onFindOpenChange(value);
    else setInternalFindOpen(value);
    if (!value) setFindQuery('');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (matchGlobalHotkey(e) === 'open_find') {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === 'Escape' && findOpen && !onFindOpenChange) {
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, onFindOpenChange]);

  const filteredMessages = findQuery.trim()
    ? messages.filter(
        (m) =>
          m.content.toLowerCase().includes(findQuery.toLowerCase()) ||
          (m.thinking?.toLowerCase().includes(findQuery.toLowerCase()) ?? false),
      )
    : messages;

  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
    const inProgrammaticScroll = Date.now() < programmaticScrollUntilRef.current;
    if (!inProgrammaticScroll) {
      isPinnedToBottomRef.current = distanceFromBottom <= 56;
    } else if (distanceFromBottom <= 8) {
      isPinnedToBottomRef.current = true;
    }
    setCanScrollUp(el.scrollTop > 24);
    setCanScrollDown(distanceFromBottom > 24);
  }, []);

  const stickToBottomIfPinned = useCallback(
    (smooth = false, force = false) => {
      const el = scrollRef.current;
      if (!el) return;
      if (!force && !isPinnedToBottomRef.current) return;
      programmaticScrollUntilRef.current = Date.now() + (smooth ? 480 : 140);
      if (smooth) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
      requestAnimationFrame(() => {
        if (scrollRef.current && isPinnedToBottomRef.current && !smooth) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
        updateScrollState();
      });
    },
    [updateScrollState],
  );

  // Observe both container & inner content height so streaming growth auto-scrolls smoothly
  useEffect(() => {
    const el = scrollRef.current;
    const inner = contentRef.current;
    if (!el) return;
    updateScrollState();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (isPinnedToBottomRef.current) {
              programmaticScrollUntilRef.current = Date.now() + 140;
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
  }, [filteredMessages.length, findOpen, updateScrollState]);

  // Auto-scroll on outgoing user messages, incoming assistant messages, and live streaming updates
  const prevCountRef = useRef(messages.length);
  const lastMsg = messages[messages.length - 1];
  const lastUserMsgId = [...messages].reverse().find((m) => m.role === 'user')?.id ?? null;
  const lastContentLen = lastMsg?.content.length ?? 0;
  const lastThinkingLen = lastMsg?.thinking?.length ?? 0;

  useEffect(() => {
    const added = messages.length > prevCountRef.current;
    prevCountRef.current = messages.length;
    const newUserMessageSent =
      lastUserMsgId !== null && lastUserMsgId !== lastUserMsgIdRef.current && added;
    lastUserMsgIdRef.current = lastUserMsgId;

    if (newUserMessageSent) {
      // User just sent a new prompt (often appended together with the streaming assistant bubble)
      isPinnedToBottomRef.current = true;
      stickToBottomIfPinned(false, true);
    } else if (added && isPinnedToBottomRef.current) {
      stickToBottomIfPinned(false, false);
    } else if (isPinnedToBottomRef.current) {
      // Content grew during live streaming or updated metadata while pinned to bottom
      stickToBottomIfPinned(false, false);
    }
  }, [
    messages.length,
    lastMsg?.id,
    lastUserMsgId,
    lastContentLen,
    lastThinkingLen,
    isStreaming,
    stickToBottomIfPinned,
  ]);

  const scrollTo = (pos: 'top' | 'bottom') => {
    if (!scrollRef.current) return;
    if (pos === 'bottom') {
      isPinnedToBottomRef.current = true;
      programmaticScrollUntilRef.current = Date.now() + 550;
    } else {
      isPinnedToBottomRef.current = false;
      programmaticScrollUntilRef.current = 0;
    }
    scrollRef.current.scrollTo({
      top: pos === 'top' ? 0 : scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  };

  const handleCopy = (msg: MessageItem) => {
    navigator.clipboard?.writeText(msg.content).catch(() => {});
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="relative flex flex-1 flex-col min-h-0 min-w-0">
      {findOpen && (
        <div className="flex items-center gap-2 border-b mwai-chrome px-3.5 py-1.5 text-xs mwai-anim-pop-down-in">
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Поиск по ленте сообщений…"
            aria-label={getFeedSearchAriaLabel(platform)}
            autoFocus
            className="flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
          <span className="text-slate-500 tabular-nums">
            {filteredMessages.length} / {messages.length}
          </span>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindQuery('');
            }}
            aria-label="Закрыть поиск"
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/70"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={updateScrollState}
        className="flex-1 overflow-y-auto px-3 py-3 sm:px-5 min-w-0"
        data-testid="message-feed"
      >
        <div ref={contentRef} className="mx-auto max-w-4xl space-y-2.5">
          {filteredMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-400/50 mwai-glass-card px-5 py-10 text-center dark:border-slate-700/80">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {findQuery ? 'Совпадений не найдено' : emptyTitle}
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                {findQuery
                  ? 'Попробуйте изменить запрос или очистите фильтр поиска.'
                  : emptyDescription}
              </p>
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isUser = msg.role === 'user';
              const hasIssue = Boolean(msg.stepIssueLabel);
              const isTrigger = Boolean(msg.isSystemTrigger);
              const isThinkOpen = Boolean(expandedThink[msg.id]);
              const isTriggerOpen = Boolean(expandedTriggers[msg.id]);
              const isUsageOpen = Boolean(expandedUsage[msg.id]);
              const usageItems = !isUser && !isTrigger ? buildUsageGridItems(msg) : [];
              const hasUsageStats = usageItems.length > 0;
              const summaryTokens = msg.usage?.totalTokens ?? msg.tokensUsed;
              const summarySpeed = msg.usage?.tokPerSec ?? msg.tokPerSec;

              let cardClasses =
                'rounded-xl border transition-colors px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0 mwai-anim-msg-enter';
              if (isTrigger) {
                cardClasses +=
                  ' border-amber-400/60 bg-amber-100/65 backdrop-blur-sm dark:border-amber-500/35 dark:bg-amber-950/30';
              } else if (hasIssue) {
                cardClasses +=
                  ' border-amber-400/70 bg-amber-100/50 backdrop-blur-sm dark:border-amber-500/45 dark:bg-slate-900/70';
              } else if (isUser) {
                cardClasses += ' mwai-msg-user';
              } else {
                cardClasses += ' mwai-msg-ai';
              }

              return (
                <article
                  key={msg.id}
                  data-role={isTrigger ? 'trigger' : isUser ? 'user' : 'assistant'}
                  className={cardClasses}
                >
                  {/* Quiet metadata header (zero-pill discipline) */}
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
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
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums mwai-accent-text">
                            шаг {msg.stepNumber}
                          </span>
                        </>
                      )}
                      {msg.sourceDevice && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{msg.sourceDevice}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{msg.createdAt}</span>
                      {hasUsageStats && (
                        <>
                          <span aria-hidden="true">·</span>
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
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleContext(msg.id, 'permanent')}
                        title={
                          msg.inContext
                            ? 'В постоянном контексте (нажмите, чтобы исключить)'
                            : 'Исключено из контекста (нажмите, чтобы включить)'
                        }
                        aria-label={`Постоянный контекст для сообщения ${msg.id}`}
                        className={`rounded px-1.5 py-1 text-xs transition-colors ${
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
                        className={`rounded px-1.5 py-1 text-xs transition-colors ${
                          msg.temporaryContext
                            ? 'mwai-accent-soft font-medium'
                            : 'text-slate-500 hover:bg-slate-300/50 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        title="Копировать сообщение"
                        aria-label={`Копировать сообщение ${msg.id}`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMessage(msg.id)}
                        title="Удалить запись"
                        aria-label={`Удалить сообщение ${msg.id}`}
                        className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
                        <div className="mb-2.5 rounded-lg border border-slate-300/60 bg-slate-100/55 px-3 py-2 text-[11px] dark:border-slate-700/70 dark:bg-slate-950/55">
                          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <span>Детализация запроса и токенов</span>
                            {msg.usage?.providerName && (
                              <span className="font-normal normal-case">{msg.usage.providerName}</span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                            {usageItems.map((item) => (
                              <div key={item.label} className="min-w-0">
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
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

                  {/* Warning label for preserved failed attempts */}
                  {hasIssue && (
                    <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{msg.stepIssueLabel}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        in_context: {msg.inContext ? 'да' : 'нет'}
                      </span>
                    </div>
                  )}

                  {/* Collapsible system trigger card */}
                  {isTrigger ? (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTriggers((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        aria-expanded={isTriggerOpen}
                        className="flex w-full items-center gap-2 text-left text-xs font-medium text-amber-800 dark:text-amber-200"
                      >
                        <Cog className="h-3.5 w-3.5 shrink-0" />
                        <span className="flex-1 truncate">
                          {msg.systemTriggerSummary || '⚙️ Система: системный промпт-триггер'}
                        </span>
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                            isTriggerOpen ? 'rotate-90' : ''
                          }`}
                        />
                      </button>
                      <div className="mwai-collapse" data-open={isTriggerOpen ? 'true' : 'false'}>
                        <div>
                          <div className="mt-2.5 border-t border-amber-300/50 pt-2.5 text-xs leading-relaxed text-slate-700 dark:border-amber-500/30 dark:text-slate-300">
                            {msg.content}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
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
                            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11.5px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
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
                                {msg.thinking}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Tool call traces */}
                      {msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="mb-3 space-y-1.5">
                          {msg.toolCalls.map((tc) => (
                            <div
                              key={tc.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/70"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Wrench className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                  {tc.timestamp}
                                </span>
                                <span className="font-mono font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {tc.toolName}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400 truncate">
                                  {tc.summary}
                                </span>
                              </div>
                              <span
                                className={`text-[11px] font-medium shrink-0 ${
                                  tc.status === 'ok'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : tc.status === 'blocked'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : tc.status === 'error'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-sky-600 dark:text-sky-400'
                                }`}
                              >
                                {tc.status === 'ok'
                                  ? 'Выполнено'
                                  : tc.status === 'blocked'
                                    ? 'Заблокировано (Plan)'
                                    : tc.status === 'error'
                                      ? 'Ошибка'
                                      : 'Выполняется…'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Message attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2 text-xs">
                          {msg.attachments.map((att) => (
                            <div
                              key={att.id}
                              className="inline-flex items-center gap-2 rounded-lg border border-slate-400/35 bg-white/60 px-2.5 py-1.5 dark:border-slate-700/80 dark:bg-slate-950/55"
                            >
                              {att.kind === 'image' && att.dataUrl && (
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="h-12 w-12 rounded object-cover border border-black/10 dark:border-white/10"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="max-w-[200px] truncate font-mono text-[11.5px] font-medium text-slate-800 dark:text-slate-100">
                                  {att.name}
                                </div>
                                <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                  {att.previewText || `${Math.max(1, Math.round(att.sizeBytes / 1024))} КБ`}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <MarkdownRenderer
                        content={msg.content}
                        showReplaceSourceAction={isChatMode && !isUser}
                        onReplaceSource={onReplaceSource}
                      />

                      {msg.interrupted && (
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
                          <span className="text-amber-600 dark:text-amber-400">
                            Генерация прервана пользователем или обрывом потока.
                          </span>
                          <button
                            type="button"
                            onClick={() => onContinueFromInterrupt(msg.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap"
                          >
                            <Play className="h-3 w-3" />
                            Продолжить с места обрыва
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })
          )}

          {isStreaming && (
            <div className="flex items-center gap-2.5 rounded-xl border mwai-accent-soft px-4 py-2.5 text-xs mwai-anim-msg-enter">
              <span className="h-2 w-2 rounded-full mwai-accent-dot animate-pulse shrink-0" />
              <span>
                Потоковая генерация в реальном времени — можно свободно переключаться между чатами и проектами.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Conditional floating scroll arrows (hidden when already at top/bottom) */}
      {(canScrollUp || canScrollDown) && (
        <div className="pointer-events-none absolute bottom-3 right-3 flex flex-col gap-1.5">
          {canScrollUp && (
            <button
              type="button"
              onClick={() => scrollTo('top')}
              aria-label="Прокрутить вверх"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200 mwai-anim-pop-up-in"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          {canScrollDown && (
            <button
              type="button"
              onClick={() => scrollTo('bottom')}
              aria-label="Прокрутить вниз"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200 mwai-anim-pop-up-in"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

