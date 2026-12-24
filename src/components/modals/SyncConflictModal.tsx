import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, GitMerge, X } from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { getPlatformDisplayLabel } from '../../core/platformCopy';
import type {
  SyncConflictAnalysis,
  SyncConflictDiffEntry,
  SyncConflictSectionId,
} from '../../core/settingsSync';

interface SyncConflictModalProps {
  conflict: SyncConflictAnalysis | null;
  onClose: () => void;
  onResolve: (
    choices: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>>,
  ) => Promise<void> | void;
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

function getDiffKindLabel(kind: SyncConflictDiffEntry['kind']): string {
  switch (kind) {
    case 'added_local':
      return 'только здесь';
    case 'added_incoming':
      return 'новое в файле';
    case 'removed_local':
      return 'удалено здесь';
    case 'removed_incoming':
      return 'удалено в файле';
    default:
      return 'изменено';
  }
}

const DEFAULT_VISIBLE_DIFFS = 5;

export function SyncConflictModal({
  conflict,
  onClose,
  onResolve,
}: SyncConflictModalProps) {
  const [choices, setChoices] = useState<Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>>>(
    {},
  );
  const [expandedDiffSections, setExpandedDiffSections] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (!conflict) return;
    const defaults: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>> = {};
    for (const item of conflict.items) {
      defaults[item.id] = item.defaultChoice;
    }
    setChoices(defaults);
    setExpandedDiffSections({});
  }, [conflict]);

  if (!conflict || !conflict.hasConflict || conflict.items.length === 0) {
    return null;
  }

  const pickAllNewer = () => {
    const next: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>> = {};
    for (const item of conflict.items) next[item.id] = item.defaultChoice;
    setChoices(next);
  };

  const pickAll = (side: 'local' | 'incoming') => {
    const next: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>> = {};
    for (const item of conflict.items) next[item.id] = side;
    setChoices(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplying(true);
    try {
      await onResolve(choices);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const deviceSuffix = conflict.incomingPlatform
    ? `${conflict.incomingDevice} (${getPlatformDisplayLabel(conflict.incomingPlatform)})`
    : conflict.incomingDevice;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Сверка конфликтующих изменений настроек"
      data-testid="sync-conflict-modal"
      {...backdropClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs mwai-anim-backdrop-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex mwai-modal-max-h w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <GitMerge className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Сверка изменений синхронизации
              </h3>
              <p className="truncate text-[0.6875rem] text-slate-500 dark:text-slate-400">
                Локально: {formatStamp(conflict.localUpdatedAt)} · Из файла ({deviceSuffix}):{' '}
                {formatStamp(conflict.incomingUpdatedAt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть сверку синхронизации"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3.5 py-1.5 text-[0.6875rem] dark:border-slate-800/80 dark:bg-slate-900/50">
          <span className="text-slate-600 dark:text-slate-300">
            Различающихся разделов: <strong>{conflict.items.length}</strong> (по умолчанию выбраны более новые)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="sync-conflict-pick-newer"
              onClick={pickAllNewer}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Выбрать более новые
            </button>
            <button
              type="button"
              data-testid="sync-conflict-pick-all-incoming"
              onClick={() => pickAll('incoming')}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Всё из файла
            </button>
            <button
              type="button"
              data-testid="sync-conflict-pick-all-local"
              onClick={() => pickAll('local')}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Всё локальное
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-xs">
          {conflict.items.map((item) => {
            const selected = choices[item.id] ?? item.defaultChoice;
            const diffs = item.diffs ?? [];
            const isExpanded = Boolean(expandedDiffSections[item.id]);
            const visibleDiffs =
              isExpanded || diffs.length <= DEFAULT_VISIBLE_DIFFS
                ? diffs
                : diffs.slice(0, DEFAULT_VISIBLE_DIFFS);
            const hiddenCount = diffs.length - visibleDiffs.length;

            return (
              <div
                key={item.id}
                data-testid={`sync-conflict-item-${item.id}`}
                className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  {diffs.length > 0 && (
                    <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      Отличий: {diffs.length}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid={`sync-conflict-${item.id}-local`}
                    aria-pressed={selected === 'local'}
                    onClick={() => setChoices((prev) => ({ ...prev, [item.id]: 'local' }))}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-2 text-left transition-colors ${
                      selected === 'local'
                        ? 'mwai-accent-soft'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1 text-[0.6875rem] font-semibold">
                      <span>На этом устройстве ({formatStamp(conflict.localUpdatedAt)})</span>
                      {selected === 'local' && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </div>
                    <div className="line-clamp-3 break-words font-mono text-[0.65625rem] opacity-85">
                      {item.localSummary}
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid={`sync-conflict-${item.id}-incoming`}
                    aria-pressed={selected === 'incoming'}
                    onClick={() => setChoices((prev) => ({ ...prev, [item.id]: 'incoming' }))}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-2 text-left transition-colors ${
                      selected === 'incoming'
                        ? 'mwai-accent-soft'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1 text-[0.6875rem] font-semibold">
                      <span>Из файла ({formatStamp(conflict.incomingUpdatedAt)})</span>
                      {selected === 'incoming' && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </div>
                    <div className="line-clamp-3 break-words font-mono text-[0.65625rem] opacity-85">
                      {item.incomingSummary}
                    </div>
                  </button>
                </div>

                {diffs.length > 0 && (
                  <div
                    data-testid={`sync-conflict-diffs-${item.id}`}
                    className="space-y-1.5 rounded-lg border border-slate-200/90 bg-white/85 p-2 dark:border-slate-800/90 dark:bg-slate-950/65"
                  >
                    <div className="text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300">
                      Конкретные отличия
                    </div>
                    <div className="space-y-1.5">
                      {visibleDiffs.map((diff) => (
                        <div
                          key={diff.key}
                          className="rounded-md border border-slate-200/80 bg-slate-50/70 p-1.5 dark:border-slate-800/80 dark:bg-slate-900/60"
                        >
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[0.6875rem]">
                            <span className="font-medium text-slate-800 dark:text-slate-100">
                              {diff.label}
                            </span>
                            <span className="rounded border border-slate-300/80 px-1.5 py-0.5 text-[0.625rem] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                              {getDiffKindLabel(diff.kind)}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 font-mono text-[0.65625rem] leading-snug">
                            <div
                              className={`rounded border px-1.5 py-1 break-words ${
                                selected === 'local'
                                  ? 'border-amber-400/60 bg-amber-50/70 text-slate-900 dark:border-amber-500/40 dark:bg-amber-950/25 dark:text-slate-100'
                                  : 'border-slate-200/70 bg-white/70 text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300'
                              }`}
                            >
                              <span className="mr-1 font-sans text-[0.625rem] font-semibold uppercase opacity-70">
                                Локально:
                              </span>
                              {diff.localValue}
                            </div>
                            <div
                              className={`rounded border px-1.5 py-1 break-words ${
                                selected === 'incoming'
                                  ? 'border-emerald-400/60 bg-emerald-50/70 text-slate-900 dark:border-emerald-500/40 dark:bg-emerald-950/25 dark:text-slate-100'
                                  : 'border-slate-200/70 bg-white/70 text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300'
                              }`}
                            >
                              <span className="mr-1 font-sans text-[0.625rem] font-semibold uppercase opacity-70">
                                Из файла:
                              </span>
                              {diff.incomingValue}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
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
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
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
                )}
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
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
      </form>
    </div>
  );
}
