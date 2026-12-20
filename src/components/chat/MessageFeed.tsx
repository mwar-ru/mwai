import React, { useEffect, useRef, useState } from 'react';
import {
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
import type { MessageItem, PlatformKind } from '../../types/mwai';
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
  const [expandedThink, setExpandedThink] = useState<Record<string, boolean>>({});
  const [expandedTriggers, setExpandedTriggers] = useState<Record<string, boolean>>({});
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

  const updateScrollArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    const threshold = 24;
    setCanScrollUp(el.scrollTop > threshold);
    setCanScrollDown(el.scrollHeight - el.clientHeight - el.scrollTop > threshold);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollArrows();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollArrows) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateScrollArrows);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollArrows);
    };
  }, [filteredMessages.length, findOpen]);

  const prevCountRef = useRef(messages.length);
  useEffect(() => {
    if (messages.length > prevCountRef.current && scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
    prevCountRef.current = messages.length;
    requestAnimationFrame(updateScrollArrows);
  }, [messages.length]);

  const scrollTo = (pos: 'top' | 'bottom') => {
    if (!scrollRef.current) return;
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
        <div className="flex items-center gap-2 border-b mwai-chrome px-3.5 py-1.5 text-xs">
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
        onScroll={updateScrollArrows}
        className="flex-1 overflow-y-auto px-3 py-3 sm:px-5 min-w-0"
        data-testid="message-feed"
      >
        <div className="mx-auto max-w-4xl space-y-2.5">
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

              let cardClasses =
                'rounded-xl border transition-colors px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0';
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
                      {msg.tokensUsed !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {msg.tokensUsed} tok
                            {msg.tokPerSec ? ` (${msg.tokPerSec.toFixed(1)} tok/s)` : ''}
                          </span>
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
                        {isTriggerOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                        )}
                      </button>
                      {isTriggerOpen && (
                        <div className="mt-2.5 border-t border-amber-300/50 pt-2.5 text-xs leading-relaxed text-slate-700 dark:border-amber-500/30 dark:text-slate-300">
                          {msg.content}
                        </div>
                      )}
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
                            {isThinkOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {isThinkOpen && (
                            <div className="border-t border-slate-200/70 px-3 py-2.5 text-xs leading-relaxed text-slate-600 whitespace-pre-wrap dark:border-slate-800 dark:text-slate-400">
                              {msg.thinking}
                            </div>
                          )}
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
            <div className="flex items-center gap-2.5 rounded-xl border mwai-accent-soft px-4 py-3 text-xs">
              <span className="h-2 w-2 rounded-full mwai-accent-dot animate-pulse shrink-0" />
              <span>
                Потоковая генерация активна — вы можете свободно переключиться в другой чат или
                проект, не прерывая ответ.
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
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          {canScrollDown && (
            <button
              type="button"
              onClick={() => scrollTo('bottom')}
              aria-label="Прокрутить вниз"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border mwai-chrome text-slate-700 shadow-sm hover:opacity-95 dark:text-slate-200"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
