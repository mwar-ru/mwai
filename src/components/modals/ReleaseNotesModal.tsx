import React from 'react';
import { ExternalLink, RefreshCw, Sparkles, History, X } from 'lucide-react';
import type { ReleaseHistoryItem } from '../../core/patchNotes';
import { compareSemver } from '../../core/updater';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';

export type ReleaseNotesModalMode = 'whats_new' | 'full_history';

interface ReleaseNotesModalProps {
  open: boolean;
  mode: ReleaseNotesModalMode;
  currentVersion: string;
  fromVersion?: string | null;
  releases: ReleaseHistoryItem[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRefresh: () => void;
  onOpenExternalUrl: (url: string) => void;
  onSwitchMode?: (mode: ReleaseNotesModalMode) => void;
}

export function ReleaseNotesModal({
  open,
  mode,
  currentVersion,
  fromVersion,
  releases,
  loading,
  error,
  onClose,
  onRefresh,
  onOpenExternalUrl,
  onSwitchMode,
}: ReleaseNotesModalProps) {
  const [rendered, setRendered] = React.useState(open);

  React.useEffect(() => {
    if (open) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 150);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!rendered) return null;

  const isWhatsNew = mode === 'whats_new';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isWhatsNew ? 'Что нового в mwai' : 'История всех обновлений mwai'}
      className={`fixed inset-0 z-[60] flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 safe-area-shell overflow-hidden ${
        open ? 'mwai-anim-modal-in' : 'mwai-anim-modal-out pointer-events-none'
      }`}
    >
      {/* Full-screen header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/95 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
            {isWhatsNew ? <Sparkles className="h-4.5 w-4.5" /> : <History className="h-4.5 w-4.5" />}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {isWhatsNew ? 'Что нового в mwai' : 'История всех обновлений'}
            </h2>
            <p className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
              {isWhatsNew && fromVersion
                ? `Обновление v${fromVersion} → v${currentVersion} · релизов: ${releases.length}`
                : `Текущая версия v${currentVersion} · релизов в списке: ${releases.length}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSwitchMode && isWhatsNew && (
            <button
              type="button"
              onClick={() => onSwitchMode('full_history')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" />
              Вся история
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{loading ? 'Загрузка…' : 'Обновить с GitHub'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно обновлений"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            Закрыть
          </button>
        </div>
      </header>

      {/* Scrollable full-screen content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-4 min-w-0">
          {error && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 break-words">
              Не удалось загрузить свежие заметки с GitHub ({error}). Показана встроенная история из CHANGELOG.md.
            </div>
          )}

          {releases.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              {loading ? 'Загрузка списка релизов…' : 'Заметки об обновлениях не найдены.'}
            </div>
          ) : (
            <div className={isWhatsNew ? 'space-y-4' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}>
              {releases.map((rel) => {
              const isNewUpdate = compareSemver(rel.version, currentVersion) === 1;
              const isCurrent = rel.version === currentVersion;
              const isSincePrev =
                !isNewUpdate &&
                Boolean(fromVersion) &&
                compareSemver(currentVersion, fromVersion!) === 1 &&
                compareSemver(rel.version, fromVersion!) === 1 &&
                compareSemver(rel.version, currentVersion) <= 0;
              const dateLabel = rel.published_at ? rel.published_at.slice(0, 10) : '';
              return (
                <article
                  key={rel.tag || rel.version}
                  className={`rounded-2xl border p-4 shadow-sm sm:p-6 min-w-0 overflow-hidden ${
                    isNewUpdate || isSincePrev
                      ? 'border-sky-500/50 bg-sky-50/60 dark:border-sky-500/40 dark:bg-sky-950/25'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-50">
                        v{rel.version}
                      </span>
                      {isNewUpdate && (
                        <span className="rounded-md bg-sky-600 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
                          Новое
                        </span>
                      )}
                      {isSincePrev && (
                        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-700 dark:text-emerald-300">
                          Новое после v{fromVersion}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          Текущая
                        </span>
                      )}
                      {dateLabel && (
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {dateLabel}
                        </span>
                      )}
                    </div>
                    {rel.html_url && (
                      <button
                        type="button"
                        onClick={() => onOpenExternalUrl(rel.html_url)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="h-3 w-3" />
                        GitHub
                      </button>
                    )}
                  </div>

                  <div className="min-w-0 break-words">
                    {rel.body.trim() ? (
                      <MarkdownRenderer content={rel.body} />
                    ) : (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Описание для этой версии не указано.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
            </div>
          )}
        </div>
      </div>

      {/* Footer for mobile quick switch in whats_new mode */}
      {isWhatsNew && onSwitchMode && (
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950 sm:px-6">
          <button
            type="button"
            onClick={() => onSwitchMode('full_history')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            <History className="h-3.5 w-3.5" />
            Вся история обновлений
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
          >
            Понятно
          </button>
        </footer>
      )}
    </div>
  );
}
