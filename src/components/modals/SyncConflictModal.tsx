import React, { useEffect, useState } from 'react';
import { Check, GitMerge, X } from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { getPlatformDisplayLabel } from '../../core/platformCopy';
import type { SyncConflictAnalysis, SyncConflictSectionId } from '../../core/settingsSync';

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

export function SyncConflictModal({
  conflict,
  onClose,
  onResolve,
}: SyncConflictModalProps) {
  const [choices, setChoices] = useState<Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>>>(
    {},
  );
  const [applying, setApplying] = useState(false);
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (!conflict) return;
    const defaults: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>> = {};
    for (const item of conflict.items) {
      defaults[item.id] = item.defaultChoice;
    }
    setChoices(defaults);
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
        className="flex mwai-modal-max-h w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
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
            return (
              <div
                key={item.id}
                data-testid={`sync-conflict-item-${item.id}`}
                className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {item.title}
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
