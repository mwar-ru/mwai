import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, GitMerge, Sparkles, X } from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { getPlatformDisplayLabel } from '../../core/platformCopy';
import type {
  SyncAutoMergedEntry,
  SyncConflictAnalysis,
  SyncConflictChoiceSide,
  SyncConflictDiffEntry,
  SyncConflictResolutionChoices,
  SyncConflictSectionId,
} from '../../core/settingsSync';

interface SyncConflictModalProps {
  conflict: SyncConflictAnalysis | null;
  onClose: () => void;
  onResolve: (resolution: SyncConflictResolutionChoices) => Promise<void> | void;
}

function formatStamp(iso: string): string {
  if (!iso) return 'не указано';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getDiffKindMeta(kind: SyncConflictDiffEntry['kind']): {
  label: string;
  className: string;
} {
  switch (kind) {
    case 'added_local':
      return {
        label: 'только здесь',
        className:
          'border-amber-400/40 bg-amber-500/10 text-amber-700 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300',
      };
    case 'added_incoming':
      return {
        label: 'новое в файле',
        className:
          'border-emerald-400/40 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300',
      };
    case 'removed_local':
      return {
        label: 'удалено здесь',
        className:
          'border-rose-400/40 bg-rose-500/10 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300',
      };
    case 'removed_incoming':
      return {
        label: 'удалено в файле',
        className:
          'border-rose-400/40 bg-rose-500/10 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300',
      };
    default:
      return {
        label: 'конфликт значения',
        className:
          'border-violet-400/40 bg-violet-500/10 text-violet-700 dark:border-violet-500/35 dark:bg-violet-500/15 dark:text-violet-300',
      };
  }
}

function getAutoMergeSourceLabel(source: SyncAutoMergedEntry['source']): {
  label: string;
  className: string;
} {
  if (source === 'local') {
    return {
      label: 'с этого устройства',
      className:
        'border-amber-400/35 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    };
  }
  if (source === 'incoming') {
    return {
      label: 'из файла',
      className:
        'border-emerald-400/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    };
  }
  return {
    label: 'объединено',
    className:
      'border-sky-400/35 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  };
}

function makeItemChoiceKey(sectionId: SyncConflictSectionId, diffKey: string): string {
  return `${sectionId}::${diffKey}`;
}

const DEFAULT_VISIBLE_DIFFS = 12;

export function SyncConflictModal({
  conflict,
  onClose,
  onResolve,
}: SyncConflictModalProps) {
  const [sectionChoices, setSectionChoices] = useState<
    Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>>
  >({});
  const [itemChoices, setItemChoices] = useState<Record<string, SyncConflictChoiceSide>>({});
  const [expandedDiffSections, setExpandedDiffSections] = useState<Record<string, boolean>>({});
  const [showAutoMerged, setShowAutoMerged] = useState(false);
  const [applying, setApplying] = useState(false);
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (!conflict) return;
    const nextSections: Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>> = {};
    const nextItems: Record<string, SyncConflictChoiceSide> = {};
    for (const item of conflict.items) {
      nextSections[item.id] = item.defaultChoice;
      for (const diff of item.diffs ?? []) {
        nextItems[makeItemChoiceKey(item.id, diff.key)] = diff.defaultChoice ?? item.defaultChoice;
      }
    }
    setSectionChoices(nextSections);
    setItemChoices(nextItems);
    setExpandedDiffSections({});
    setShowAutoMerged(false);
  }, [conflict]);

  const stats = useMemo(() => {
    if (!conflict) {
      return { totalDecisions: 0, localCount: 0, incomingCount: 0 };
    }
    let totalDecisions = 0;
    let localCount = 0;
    let incomingCount = 0;
    for (const item of conflict.items) {
      const diffs = item.diffs ?? [];
      if (diffs.length === 0) {
        totalDecisions += 1;
        const side = sectionChoices[item.id] ?? item.defaultChoice;
        if (side === 'local') localCount += 1;
        else incomingCount += 1;
      } else {
        for (const diff of diffs) {
          totalDecisions += 1;
          const side =
            itemChoices[makeItemChoiceKey(item.id, diff.key)] ??
            diff.defaultChoice ??
            sectionChoices[item.id] ??
            item.defaultChoice;
          if (side === 'local') localCount += 1;
          else incomingCount += 1;
        }
      }
    }
    return { totalDecisions, localCount, incomingCount };
  }, [conflict, itemChoices, sectionChoices]);

  if (!conflict || !conflict.hasConflict || conflict.items.length === 0) {
    return null;
  }

  const autoMerged = conflict.autoMerged ?? [];

  const getDiffSide = (
    sectionId: SyncConflictSectionId,
    diff: SyncConflictDiffEntry,
    fallback: SyncConflictChoiceSide,
  ): SyncConflictChoiceSide =>
    itemChoices[makeItemChoiceKey(sectionId, diff.key)] ??
    diff.defaultChoice ??
    sectionChoices[sectionId] ??
    fallback;

  const setSingleDiffSide = (
    sectionId: SyncConflictSectionId,
    diffKey: string,
    side: SyncConflictChoiceSide,
  ) => {
    setItemChoices((prev) => ({
      ...prev,
      [makeItemChoiceKey(sectionId, diffKey)]: side,
    }));
  };

  const setWholeSectionSide = (
    sectionId: SyncConflictSectionId,
    diffs: SyncConflictDiffEntry[],
    side: SyncConflictChoiceSide,
  ) => {
    setSectionChoices((prev) => ({ ...prev, [sectionId]: side }));
    if (diffs.length > 0) {
      setItemChoices((prev) => {
        const next = { ...prev };
        for (const diff of diffs) {
          next[makeItemChoiceKey(sectionId, diff.key)] = side;
        }
        return next;
      });
    }
  };

  const pickAllNewer = () => {
    const nextSections: Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>> = {};
    const nextItems: Record<string, SyncConflictChoiceSide> = {};
    for (const item of conflict.items) {
      nextSections[item.id] = item.defaultChoice;
      for (const diff of item.diffs ?? []) {
        nextItems[makeItemChoiceKey(item.id, diff.key)] = diff.defaultChoice ?? item.defaultChoice;
      }
    }
    setSectionChoices(nextSections);
    setItemChoices(nextItems);
  };

  const pickAll = (side: SyncConflictChoiceSide) => {
    const nextSections: Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>> = {};
    const nextItems: Record<string, SyncConflictChoiceSide> = {};
    for (const item of conflict.items) {
      nextSections[item.id] = side;
      for (const diff of item.diffs ?? []) {
        nextItems[makeItemChoiceKey(item.id, diff.key)] = side;
      }
    }
    setSectionChoices(nextSections);
    setItemChoices(nextItems);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplying(true);
    try {
      const effectiveSectionChoices: Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>> =
        {};
      const effectiveItemChoices: Record<string, SyncConflictChoiceSide> = {};

      for (const item of conflict.items) {
        const diffs = item.diffs ?? [];
        if (diffs.length === 0) {
          effectiveSectionChoices[item.id] = sectionChoices[item.id] ?? item.defaultChoice;
        } else {
          for (const diff of diffs) {
            effectiveItemChoices[makeItemChoiceKey(item.id, diff.key)] = getDiffSide(
              item.id,
              diff,
              item.defaultChoice,
            );
          }
        }
      }

      await onResolve({
        sectionChoices: effectiveSectionChoices,
        itemChoices: effectiveItemChoices,
      });
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const incomingPlatformLabel = conflict.incomingPlatform
    ? getPlatformDisplayLabel(conflict.incomingPlatform)
    : '';
  const deviceSuffix =
    incomingPlatformLabel &&
    !conflict.incomingDevice.toLowerCase().includes(incomingPlatformLabel.toLowerCase())
      ? `${conflict.incomingDevice} (${incomingPlatformLabel})`
      : conflict.incomingDevice;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Сверка конфликтующих изменений настроек"
      data-testid="sync-conflict-modal"
      {...backdropClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs mwai-anim-backdrop-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex mwai-modal-max-h w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <GitMerge className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Сверка изменений синхронизации
              </h3>
              <p className="truncate text-[0.6875rem] text-slate-500 dark:text-slate-400">
                На устройстве: {formatStamp(conflict.localUpdatedAt)} · В файле ({deviceSuffix}):{' '}
                {formatStamp(conflict.incomingUpdatedAt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть сверку синхронизации"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary & Quick Global Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/85 px-4 py-2 text-[0.6875rem] dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-700 dark:text-slate-200">
              Требуют выбора: <strong>{stats.totalDecisions}</strong>{' '}
              <span className="text-slate-500 dark:text-slate-400">
                (нажмите на нужный вариант в каждом пункте)
              </span>
            </span>
            {autoMerged.length > 0 && (
              <button
                type="button"
                data-testid="sync-conflict-auto-merged-toggle"
                aria-expanded={showAutoMerged}
                onClick={() => setShowAutoMerged((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <Sparkles className="h-3 w-3" />
                Авто-объединено: {autoMerged.length}
                {showAutoMerged ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="sync-conflict-pick-newer"
              onClick={pickAllNewer}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Выбрать более новые
            </button>
            <button
              type="button"
              data-testid="sync-conflict-pick-all-incoming"
              onClick={() => pickAll('incoming')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Всё из файла
            </button>
            <button
              type="button"
              data-testid="sync-conflict-pick-all-local"
              onClick={() => pickAll('local')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Всё локальное
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {/* Auto-merged collapsible info block */}
          {autoMerged.length > 0 && (
            <div
              data-testid="sync-conflict-auto-merged-panel"
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2 dark:border-emerald-500/25 dark:bg-emerald-950/20"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-emerald-800 dark:text-emerald-200">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Умное слияние автоматически объединило {autoMerged.length} неконфликтующих
                    изменений — ниже показаны только спорные пункты.
                  </span>
                </div>
                <button
                  type="button"
                  aria-expanded={showAutoMerged}
                  onClick={() => setShowAutoMerged((v) => !v)}
                  className="shrink-0 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                >
                  {showAutoMerged ? 'Скрыть' : 'Показать список'}
                </button>
              </div>
              {showAutoMerged && (
                <ul
                  data-testid="sync-conflict-auto-merged-list"
                  className="mt-2 space-y-1 border-t border-emerald-500/20 pt-2 text-[0.6875rem]"
                >
                  {autoMerged.map((entry, idx) => {
                    const srcMeta = getAutoMergeSourceLabel(entry.source);
                    return (
                      <li
                        key={`${entry.sectionId}::${entry.key}::${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white/70 px-2 py-1 dark:bg-slate-950/50"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-slate-800 dark:text-slate-100">
                            {entry.label}
                          </span>
                          {entry.detail && (
                            <span className="ml-1.5 font-mono text-[0.65625rem] text-slate-600 dark:text-slate-400">
                              → {entry.detail}
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[0.625rem] font-medium ${srcMeta.className}`}
                        >
                          {srcMeta.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* Conflicting Sections */}
          {conflict.items.map((item) => {
            const diffs = item.diffs ?? [];
            const isExpanded = Boolean(expandedDiffSections[item.id]);
            const visibleDiffs =
              isExpanded || diffs.length <= DEFAULT_VISIBLE_DIFFS
                ? diffs
                : diffs.slice(0, DEFAULT_VISIBLE_DIFFS);
            const hiddenCount = diffs.length - visibleDiffs.length;

            let secLocal = 0;
            let secIncoming = 0;
            if (diffs.length > 0) {
              for (const diff of diffs) {
                const s = getDiffSide(item.id, diff, item.defaultChoice);
                if (s === 'local') secLocal += 1;
                else secIncoming += 1;
              }
            } else {
              const s = sectionChoices[item.id] ?? item.defaultChoice;
              if (s === 'local') secLocal = 1;
              else secIncoming = 1;
            }

            const sectionState: 'all_local' | 'all_incoming' | 'mixed' =
              secLocal > 0 && secIncoming > 0
                ? 'mixed'
                : secLocal > 0
                  ? 'all_local'
                  : 'all_incoming';

            return (
              <section
                key={item.id}
                data-testid={`sync-conflict-item-${item.id}`}
                aria-label={item.title}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/75 p-3 dark:border-slate-800 dark:bg-slate-900/55"
              >
                {/* Section Header + Per-Section Quick Pick */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h4>
                    <span
                      data-testid={`sync-conflict-section-state-${item.id}`}
                      className={`rounded-md border px-1.5 py-0.5 text-[0.625rem] font-medium ${
                        sectionState === 'mixed'
                          ? 'border-violet-400/45 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                          : sectionState === 'all_local'
                            ? 'border-amber-400/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'border-emerald-400/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {sectionState === 'mixed'
                        ? `Смешанный выбор: ${secLocal} локально · ${secIncoming} из файла`
                        : sectionState === 'all_local'
                          ? diffs.length > 1
                            ? `Все локальные (${secLocal})`
                            : 'Выбрано локальное'
                          : diffs.length > 1
                            ? `Все из файла (${secIncoming})`
                            : 'Выбрано из файла'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`sync-conflict-${item.id}-local`}
                      aria-pressed={sectionState === 'all_local'}
                      onClick={() => setWholeSectionSide(item.id, diffs, 'local')}
                      className={`rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
                        sectionState === 'all_local'
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:border-amber-400/50 dark:bg-amber-500/20 dark:text-amber-200'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {diffs.length > 1 ? 'Все: локально' : 'Локально'}
                    </button>
                    <button
                      type="button"
                      data-testid={`sync-conflict-${item.id}-incoming`}
                      aria-pressed={sectionState === 'all_incoming'}
                      onClick={() => setWholeSectionSide(item.id, diffs, 'incoming')}
                      className={`rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
                        sectionState === 'all_incoming'
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:border-emerald-400/50 dark:bg-emerald-500/20 dark:text-emerald-200'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {diffs.length > 1 ? 'Все: из файла' : 'Из файла'}
                    </button>
                  </div>
                </div>

                {/* Granular per-item selectable cards */}
                {diffs.length > 0 ? (
                  <div
                    data-testid={`sync-conflict-diffs-${item.id}`}
                    className="space-y-2"
                  >
                    {visibleDiffs.map((diff) => {
                      const side = getDiffSide(item.id, diff, item.defaultChoice);
                      const kindMeta = getDiffKindMeta(diff.kind);
                      return (
                        <div
                          key={diff.key}
                          data-testid={`sync-conflict-diff-row-${item.id}-${diff.key}`}
                          className="rounded-lg border border-slate-200/90 bg-white/90 p-2 dark:border-slate-800/90 dark:bg-slate-950/75"
                        >
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[0.71875rem]">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {diff.label}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-medium ${kindMeta.className}`}
                            >
                              {kindMeta.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            <button
                              type="button"
                              data-testid={`sync-conflict-diff-${item.id}-${diff.key}-local`}
                              aria-pressed={side === 'local'}
                              aria-label={`${diff.label}: выбрать локальный вариант`}
                              onClick={() => setSingleDiffSide(item.id, diff.key, 'local')}
                              className={`group flex flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
                                side === 'local'
                                  ? 'border-amber-500/70 bg-amber-500/12 text-slate-900 shadow-xs ring-1 ring-amber-500/30 dark:border-amber-400/65 dark:bg-amber-500/15 dark:text-slate-50'
                                  : 'border-slate-200/90 bg-slate-50/70 text-slate-600 hover:border-amber-400/50 hover:bg-amber-50/40 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:border-amber-500/40 dark:hover:bg-slate-900'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-1.5 text-[0.65625rem] font-semibold">
                                <span
                                  className={
                                    side === 'local'
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  На этом устройстве
                                </span>
                                {side === 'local' ? (
                                  <span className="inline-flex items-center gap-0.5 text-[0.625rem] text-amber-700 dark:text-amber-300">
                                    <Check className="h-3.5 w-3.5 shrink-0" />
                                    Выбрано
                                  </span>
                                ) : (
                                  <span className="text-[0.625rem] opacity-0 transition-opacity group-hover:opacity-75">
                                    Выбрать
                                  </span>
                                )}
                              </div>
                              <div className="w-full break-words font-mono text-[0.6875rem] leading-snug">
                                {diff.localValue}
                              </div>
                            </button>

                            <button
                              type="button"
                              data-testid={`sync-conflict-diff-${item.id}-${diff.key}-incoming`}
                              aria-pressed={side === 'incoming'}
                              aria-label={`${diff.label}: выбрать вариант из файла`}
                              onClick={() => setSingleDiffSide(item.id, diff.key, 'incoming')}
                              className={`group flex flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
                                side === 'incoming'
                                  ? 'border-emerald-500/70 bg-emerald-500/12 text-slate-900 shadow-xs ring-1 ring-emerald-500/30 dark:border-emerald-400/65 dark:bg-emerald-500/15 dark:text-slate-50'
                                  : 'border-slate-200/90 bg-slate-50/70 text-slate-600 hover:border-emerald-400/50 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:border-emerald-500/40 dark:hover:bg-slate-900'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-1.5 text-[0.65625rem] font-semibold">
                                <span
                                  className={
                                    side === 'incoming'
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  Из файла
                                </span>
                                {side === 'incoming' ? (
                                  <span className="inline-flex items-center gap-0.5 text-[0.625rem] text-emerald-700 dark:text-emerald-300">
                                    <Check className="h-3.5 w-3.5 shrink-0" />
                                    Выбрано
                                  </span>
                                ) : (
                                  <span className="text-[0.625rem] opacity-0 transition-opacity group-hover:opacity-75">
                                    Выбрать
                                  </span>
                                )}
                              </div>
                              <div className="w-full break-words font-mono text-[0.6875rem] leading-snug">
                                {diff.incomingValue}
                              </div>
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {diffs.length > DEFAULT_VISIBLE_DIFFS && (
                      <button
                        type="button"
                        data-testid={`sync-conflict-expand-${item.id}`}
                        onClick={() =>
                          setExpandedDiffSections((prev) => ({
                            ...prev,
                            [item.id]: !isExpanded,
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.6875rem] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Свернуть отличия
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Показать все отличия (ещё {hiddenCount})
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  /* Fallback whole-section summary buttons when no per-item diffs exist */
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      aria-pressed={sectionState === 'all_local'}
                      onClick={() => setWholeSectionSide(item.id, diffs, 'local')}
                      className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors ${
                        sectionState === 'all_local'
                          ? 'border-amber-500/70 bg-amber-500/12 text-slate-900 dark:border-amber-400/65 dark:bg-amber-500/15 dark:text-slate-50'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1 text-[0.6875rem] font-semibold">
                        <span>На этом устройстве ({formatStamp(conflict.localUpdatedAt)})</span>
                        {sectionState === 'all_local' && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </div>
                      <div className="line-clamp-3 break-words font-mono text-[0.65625rem] opacity-85">
                        {item.localSummary}
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-pressed={sectionState === 'all_incoming'}
                      onClick={() => setWholeSectionSide(item.id, diffs, 'incoming')}
                      className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors ${
                        sectionState === 'all_incoming'
                          ? 'border-emerald-500/70 bg-emerald-500/12 text-slate-900 dark:border-emerald-400/65 dark:bg-emerald-500/15 dark:text-slate-50'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1 text-[0.6875rem] font-semibold">
                        <span>Из файла ({formatStamp(conflict.incomingUpdatedAt)})</span>
                        {sectionState === 'all_incoming' && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </div>
                      <div className="line-clamp-3 break-words font-mono text-[0.65625rem] opacity-85">
                        {item.incomingSummary}
                      </div>
                    </button>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/40">
          <div
            data-testid="sync-conflict-footer-summary"
            className="text-[0.6875rem] text-slate-600 dark:text-slate-300"
          >
            Выбрано:{' '}
            <span className="font-semibold text-amber-700 dark:text-amber-300">
              {stats.localCount} локально
            </span>{' '}
            ·{' '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">
              {stats.incomingCount} из файла
            </span>
            {autoMerged.length > 0 && (
              <>
                {' '}
                <span className="ml-1 text-slate-500 dark:text-slate-400">
                  (+{autoMerged.length} авто)
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={applying}
              data-testid="sync-conflict-apply"
              className="mwai-accent-btn rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              {applying ? 'Применение…' : 'Применить выбор'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
