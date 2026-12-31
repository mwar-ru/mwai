import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cog,
  Copy,
  Info,
  Loader2,
  Rocket,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { SystemEventTone } from '../../types/mwai';
import {
  splitHighlightedStatusText,
  type FeedDisplayItem,
  type NormalizedFeedSystemEvent,
} from '../../core/feedEvents';
import {
  formatMessageTimestampFull,
  formatMessageTimestampLabel,
} from '../../core/persistence';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { ContextMenuItem } from '../ui/ContextMenu';

type SystemGroupItem = Extract<FeedDisplayItem, { kind: 'system_group' }>;

interface SystemEventGroupCardProps {
  group: SystemGroupItem;
  displayIndex: number;
  isActiveSearchMatch: boolean;
  activeSearchOccurrence: number | null;
  highlightQuery?: string;
  isPulsing: boolean;
  copied: boolean;
  onCopy: () => void;
  onToggleContext: (kind: 'permanent' | 'temporary') => void;
  onDelete: () => void;
  onOpenExternalUrl?: (url: string) => void;
  bindContextMenu: (
    factory: () => { title?: string; items: ContextMenuItem[] },
  ) => Record<string, unknown>;
}

const COMPACT_VISIBLE_TAIL_COUNT = 3;

function getToneSurfaceClasses(tone: SystemEventTone): string {
  switch (tone) {
    case 'success':
      return 'border-emerald-500/35 bg-emerald-500/[0.06] dark:border-emerald-500/30 dark:bg-emerald-950/20';
    case 'error':
      return 'border-rose-500/40 bg-rose-500/[0.06] dark:border-rose-500/35 dark:bg-rose-950/20';
    case 'running':
      return 'border-sky-500/35 bg-sky-500/[0.06] dark:border-sky-500/30 dark:bg-sky-950/20';
    case 'warning':
      return 'border-amber-500/40 bg-amber-500/[0.06] dark:border-amber-500/35 dark:bg-amber-950/20';
    default:
      return 'border-slate-300/75 bg-slate-100/60 dark:border-slate-700/75 dark:bg-slate-900/55';
  }
}

export function getToneTextClasses(tone: SystemEventTone): string {
  switch (tone) {
    case 'success':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'error':
      return 'text-rose-700 dark:text-rose-400';
    case 'running':
      return 'text-sky-700 dark:text-sky-400';
    case 'warning':
      return 'text-amber-700 dark:text-amber-300';
    default:
      return 'text-slate-700 dark:text-slate-300';
  }
}

function ToneIcon({
  tone,
  kind,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  tone: SystemEventTone;
  kind?: NormalizedFeedSystemEvent['kind'];
  className?: string;
}) {
  if (kind === 'watch_release') {
    return <Rocket className={`${className} text-emerald-600 dark:text-emerald-400`} />;
  }
  if (kind === 'watch_ai') {
    return (
      <Sparkles
        className={`${className} ${
          tone === 'error'
            ? 'text-rose-600 dark:text-rose-400'
            : tone === 'success'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-violet-600 dark:text-violet-400'
        }`}
      />
    );
  }
  switch (tone) {
    case 'success':
      return <CheckCircle2 className={`${className} text-emerald-600 dark:text-emerald-400`} />;
    case 'error':
      return <XCircle className={`${className} text-rose-600 dark:text-rose-400`} />;
    case 'running':
      return <Loader2 className={`${className} text-sky-600 dark:text-sky-400`} />;
    case 'warning':
      return <AlertTriangle className={`${className} text-amber-600 dark:text-amber-400`} />;
    default:
      return kind === 'info' ? (
        <Info className={`${className} text-slate-500 dark:text-slate-400`} />
      ) : (
        <Cog className={`${className} text-slate-500 dark:text-slate-400`} />
      );
  }
}

export function HighlightedEventSummary({
  text,
  tone,
}: {
  text: string;
  tone: SystemEventTone;
}) {
  const segments = useMemo(() => splitHighlightedStatusText(text, tone), [text, tone]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.tone ? (
          <span
            key={idx}
            data-status-tone={seg.tone}
            className={`font-semibold ${getToneTextClasses(seg.tone)}`}
          >
            {seg.text}
          </span>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function formatSubEventTime(ts: string, startIso: string): string {
  const trimmed = (ts ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) return trimmed.slice(0, 5);
  const ms = Date.parse(trimmed);
  const startMs = Date.parse(startIso);
  if (Number.isNaN(ms)) return trimmed;
  const d = new Date(ms);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (!Number.isNaN(startMs)) {
    const sd = new Date(startMs);
    if (
      d.getFullYear() === sd.getFullYear() &&
      d.getMonth() === sd.getMonth() &&
      d.getDate() === sd.getDate()
    ) {
      return hhmm;
    }
  }
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)} ${hhmm}`;
}

function pluralizeEventsRu(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} событий`;
  if (mod10 === 1) return `${count} событие`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} события`;
  return `${count} событий`;
}

export function SystemEventGroupCard({
  group,
  displayIndex,
  isActiveSearchMatch,
  activeSearchOccurrence,
  highlightQuery,
  isPulsing,
  copied,
  onCopy,
  onToggleContext,
  onDelete,
  onOpenExternalUrl,
  bindContextMenu,
}: SystemEventGroupCardProps) {
  const [expandedEventIds, setExpandedEventIds] = useState<Record<string, boolean>>({});
  const [showHiddenMiddle, setShowHiddenMiddle] = useState(false);

  const isMulti = group.events.length > 1;
  const singleEvent = !isMulti ? group.events[0] : null;
  const hasCollapsedMiddle =
    isMulti && !showHiddenMiddle && group.events.length > COMPACT_VISIBLE_TAIL_COUNT + 1;

  const visibleEvents = useMemo(() => {
    if (!hasCollapsedMiddle) {
      return group.events.map((ev, index) => ({ ev, index, isGapAfter: false }));
    }
    const first = { ev: group.events[0], index: 0, isGapAfter: true };
    const tail = group.events
      .slice(-COMPACT_VISIBLE_TAIL_COUNT)
      .map((ev, offset) => ({
        ev,
        index: group.events.length - COMPACT_VISIBLE_TAIL_COUNT + offset,
        isGapAfter: false,
      }));
    return [first, ...tail];
  }, [group.events, hasCollapsedMiddle]);

  const hiddenMiddleCount = hasCollapsedMiddle
    ? group.events.length - (COMPACT_VISIBLE_TAIL_COUNT + 1)
    : 0;

  const toggleEvent = (eventId: string) => {
    setExpandedEventIds((prev) => ({ ...prev, [eventId]: !prev[eventId] }));
  };

  const startLabel = formatMessageTimestampLabel(group.startedAt);
  const startFull = formatMessageTimestampFull(group.startedAt) || group.startedAt;
  const latestFull = formatMessageTimestampFull(group.latestAt) || group.latestAt;
  const headerIconKind = useMemo(() => {
    const last = group.events[group.events.length - 1];
    if (!last) return undefined;
    if (last.kind === 'watch_ai' && group.events.length >= 2) {
      const prevPrimary = [...group.events]
        .slice(0, -1)
        .reverse()
        .find((e) => e.kind !== 'watch_ai');
      if (prevPrimary) return prevPrimary.kind;
    }
    return last.kind;
  }, [group.events]);
  const hasCrossDaySubEvent = useMemo(
    () =>
      visibleEvents.some(({ ev }) => formatSubEventTime(ev.timestamp, group.startedAt).includes(' ')),
    [visibleEvents, group.startedAt],
  );
  const timeColWidthClass = hasCrossDaySubEvent ? 'w-[84px]' : 'w-[42px]';
  const detailIndentClass = hasCrossDaySubEvent ? 'ml-[92px]' : 'ml-[50px]';
  const gapIndentClass = hasCrossDaySubEvent ? 'pl-[92px]' : 'pl-[50px]';
  const timeTooltip =
    isMulti && group.latestAt !== group.startedAt
      ? `Начало: ${startFull} · Последнее событие: ${latestFull}`
      : startFull;

  const cardClasses = [
    'rounded-xl border transition-colors px-3 py-2 sm:px-3.5 min-w-0 backdrop-blur-xs mwai-anim-msg-enter',
    getToneSurfaceClasses(group.headlineTone),
    isActiveSearchMatch ? 'ring-2 ring-sky-500/75' : '',
    isPulsing ? 'mwai-anim-msg-refresh' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      data-feed-msg-index={displayIndex}
      data-feed-msg-id={group.id}
      data-role="trigger"
      data-system-group-count={group.events.length}
      data-system-tone={group.headlineTone}
      data-updated-pulse={isPulsing ? 'true' : undefined}
      data-testid={`system-event-group-${group.id}`}
      className={cardClasses}
      {...bindContextMenu(() => {
        const selected = window.getSelection()?.toString().trim() ?? '';
        const items: ContextMenuItem[] = [];
        if (selected) {
          items.push({
            id: 'copy-selection',
            label: 'Копировать выделенное',
            icon: <Copy className="h-3.5 w-3.5" />,
            shortcut: 'Ctrl+C',
            onSelect: () => {
              navigator.clipboard?.writeText(selected).catch(() => {});
            },
          });
        }
        items.push(
          {
            id: 'copy-group',
            label: isMulti ? 'Копировать сводку блока' : 'Копировать событие',
            icon: <Copy className="h-3.5 w-3.5" />,
            onSelect: onCopy,
          },
          {
            id: 'toggle-perm-ctx',
            label: group.inContext
              ? 'Убрать из постоянного контекста'
              : 'Включить в постоянный контекст',
            icon: <Check className="h-3.5 w-3.5" />,
            dividerBefore: true,
            onSelect: () => onToggleContext('permanent'),
          },
          {
            id: 'toggle-temp-ctx',
            label: group.temporaryContext
              ? 'Снять временный контекст'
              : 'Добавить во временный контекст',
            icon: <Clock className="h-3.5 w-3.5" />,
            onSelect: () => onToggleContext('temporary'),
          },
          {
            id: 'delete-group',
            label: isMulti ? `Удалить блок (${group.events.length})` : 'Удалить событие',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            dividerBefore: true,
            onSelect: onDelete,
          },
        );
        return {
          title: group.groupTitle,
          items,
        };
      })}
    >
      {/* Compact single-row metadata & actions header */}
      <div
        data-testid={`message-header-${group.id}`}
        className="flex items-center justify-between gap-2 text-[0.71875rem] text-slate-500 dark:text-slate-400"
      >
        <div
          data-testid={`message-meta-${group.id}`}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-5"
        >
          <ToneIcon
            tone={group.headlineTone}
            kind={headerIconKind}
            className="h-3.5 w-3.5 shrink-0"
          />
          <span className="font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
            {group.groupTitle}
          </span>
          <span aria-hidden="true" className="opacity-55">
            ·
          </span>
          <span
            data-testid={`system-group-start-time-${group.id}`}
            className="font-mono tabular-nums whitespace-nowrap"
            title={timeTooltip}
          >
            {startLabel}
          </span>
          {isMulti && (
            <>
              <span aria-hidden="true" className="opacity-55">
                ·
              </span>
              <span className="tabular-nums whitespace-nowrap">
                {pluralizeEventsRu(group.events.length)}
              </span>
              {group.versionTag && (
                <>
                  <span aria-hidden="true" className="opacity-55">
                    ·
                  </span>
                  <span
                    className={`font-mono font-semibold whitespace-nowrap ${getToneTextClasses(
                      group.headlineTone,
                    )}`}
                  >
                    {group.versionTag}
                  </span>
                </>
              )}
            </>
          )}
        </div>

        <div
          data-testid={`message-actions-${group.id}`}
          className="flex shrink-0 items-center gap-0.5"
        >
          <button
            type="button"
            onClick={() => onToggleContext('permanent')}
            title={
              group.inContext
                ? 'В постоянном контексте (нажмите, чтобы исключить)'
                : 'Исключено из контекста (нажмите, чтобы включить)'
            }
            aria-label={`Постоянный контекст для сообщения ${group.id}`}
            className={`inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors ${
              group.inContext
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium'
                : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleContext('temporary')}
            title="Временный контекст (только на 1 следующий шаг)"
            aria-label={`Временный контекст для сообщения ${group.id}`}
            className={`inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors ${
              group.temporaryContext
                ? 'mwai-accent-soft font-medium'
                : 'text-slate-500 hover:bg-slate-300/50 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid={`copy-message-${group.id}`}
            onClick={onCopy}
            title={isMulti ? 'Копировать сводку событий' : 'Копировать сообщение'}
            aria-label={`Копировать сообщение ${group.id}`}
            className="inline-flex h-6 items-center justify-center rounded px-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onDelete}
            title={isMulti ? 'Удалить блок событий' : 'Удалить запись'}
            aria-label={`Удалить сообщение ${group.id}`}
            className="inline-flex h-6 items-center justify-center rounded px-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Single-event ultra-compact expandable line OR multi-event structured timeline */}
      {singleEvent ? (
        <div className="mt-1">
          <button
            type="button"
            data-testid={`system-event-row-${singleEvent.id}`}
            onClick={() => toggleEvent(singleEvent.id)}
            aria-expanded={Boolean(expandedEventIds[singleEvent.id])}
            className="flex w-full items-center gap-2 rounded-md py-1 text-left text-xs leading-snug text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-white transition-colors"
          >
            <span className="min-w-0 flex-1 break-words">
              <HighlightedEventSummary
                text={singleEvent.compactSummary}
                tone={singleEvent.tone}
              />
              {singleEvent.lastCheckedAt && (
                <span className="ml-1.5 font-mono text-[0.6875rem] tabular-nums text-slate-500 dark:text-slate-400">
                  · пров.{' '}
                  {singleEvent.checkedCount && singleEvent.checkedCount > 1
                    ? `×${singleEvent.checkedCount} `
                    : ''}
                  {singleEvent.lastCheckedAt}
                </span>
              )}
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                expandedEventIds[singleEvent.id] ? 'rotate-90' : ''
              }`}
            />
          </button>
          <div
            className="mwai-collapse"
            data-open={expandedEventIds[singleEvent.id] ? 'true' : 'false'}
          >
            <div>
              <div className="mt-1.5 border-t border-slate-300/50 pt-2 text-xs leading-relaxed text-slate-700 dark:border-slate-700/60 dark:text-slate-300">
                <MarkdownRenderer
                  content={singleEvent.content}
                  onOpenExternalUrl={onOpenExternalUrl}
                  highlightQuery={highlightQuery}
                  activeHighlightOccurrence={activeSearchOccurrence}
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid={`system-event-timeline-${group.id}`}
          className="mt-1.5 divide-y divide-slate-300/45 border-t border-slate-300/50 dark:divide-slate-700/50 dark:border-slate-700/60"
        >
          {visibleEvents.map(({ ev, index, isGapAfter }) => {
            const isOpen = Boolean(expandedEventIds[ev.id]);
            const isLatest = index === group.events.length - 1;
            const timeLabel = formatSubEventTime(ev.timestamp, group.startedAt);
            const fullTime = formatMessageTimestampFull(ev.timestamp) || ev.timestamp;
            return (
              <React.Fragment key={ev.id}>
                <div className="py-0.5">
                  <button
                    type="button"
                    data-testid={`system-event-row-${ev.id}`}
                    data-event-tone={ev.tone}
                    onClick={() => toggleEvent(ev.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-left text-xs leading-snug transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.04]"
                  >
                    <span
                      data-testid={`system-event-time-${ev.id}`}
                      className={`mt-[1px] ${timeColWidthClass} shrink-0 whitespace-nowrap font-mono text-[0.6875rem] tabular-nums text-slate-500 dark:text-slate-400`}
                      title={fullTime}
                    >
                      {timeLabel}
                    </span>
                    <ToneIcon
                      tone={ev.tone}
                      kind={ev.kind}
                      className="mt-[2px] h-3.5 w-3.5 shrink-0"
                    />
                    <span
                      className={`min-w-0 flex-1 break-words ${
                        isLatest
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <HighlightedEventSummary text={ev.compactSummary} tone={ev.tone} />
                      {ev.lastCheckedAt && (
                        <span className="ml-1.5 font-mono text-[0.6875rem] tabular-nums text-slate-500 dark:text-slate-400">
                          · пров.{' '}
                          {ev.checkedCount && ev.checkedCount > 1 ? `×${ev.checkedCount} ` : ''}
                          {ev.lastCheckedAt}
                        </span>
                      )}
                    </span>
                    <ChevronRight
                      className={`mt-[2px] h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                        isOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>

                  <div
                    className="mwai-collapse"
                    data-open={isOpen ? 'true' : 'false'}
                    data-testid={`system-event-details-${ev.id}`}
                  >
                    <div>
                      <div className={`mb-1.5 ${detailIndentClass} border-t border-slate-300/45 pt-1.5 pr-1 text-xs leading-relaxed text-slate-700 dark:border-slate-700/50 dark:text-slate-300`}>
                        <MarkdownRenderer
                          content={ev.content}
                          onOpenExternalUrl={onOpenExternalUrl}
                          highlightQuery={highlightQuery}
                          activeHighlightOccurrence={
                            isActiveSearchMatch ? activeSearchOccurrence : null
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {isGapAfter && hiddenMiddleCount > 0 && (
                  <div className={`py-1 ${gapIndentClass}`}>
                    <button
                      type="button"
                      data-testid={`system-event-expand-middle-${group.id}`}
                      onClick={() => setShowHiddenMiddle(true)}
                      className="text-[0.6875rem] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors"
                    >
                      Показать промежуточные события ({hiddenMiddleCount})…
                    </button>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </article>
  );
}
