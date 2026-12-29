import { useEffect, useState } from 'react';
import { Check, Copy, FileDiff, RotateCcw, X } from 'lucide-react';
import type { AttachmentItem } from '../../types/mwai';

interface AttachmentDiffModalProps {
  attachment: AttachmentItem | null;
  onClose: () => void;
  onRevertOriginal?: (att: AttachmentItem) => void;
  reverting?: boolean;
}

export function AttachmentDiffModal({
  attachment,
  onClose,
  onRevertOriginal,
  reverting = false,
}: AttachmentDiffModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const diffText = (attachment.diffText || attachment.changeSummary || '').trim();
  const lines = diffText ? diffText.split(/\r?\n/) : [];
  const canRevert = Boolean(
    onRevertOriginal &&
      attachment.editedInPlace &&
      attachment.sourceDiskPath &&
      (attachment.originalBackupMediaId || attachment.originalBackupBase64),
  );

  const handleCopy = () => {
    if (!diffText) return;
    navigator.clipboard
      ?.writeText(diffText)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Изменения файла ${attachment.name}`}
      data-testid="attachment-diff-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileDiff className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <h2 className="truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                {attachment.name}
              </h2>
              {attachment.editedInPlace && (
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-emerald-700 dark:text-emerald-300">
                  Оригинал обновлён
                </span>
              )}
            </div>
            {attachment.sourceDiskPath && (
              <p
                className="mt-0.5 truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400"
                title={attachment.sourceDiskPath}
              >
                {attachment.sourceDiskPath}
              </p>
            )}
            {attachment.changeSummary && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {attachment.changeSummary}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно изменений"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-[160px] flex-1 overflow-auto bg-slate-50/80 p-3 font-mono text-xs leading-relaxed dark:bg-slate-950/80">
          {lines.length === 0 ? (
            <div className="py-8 text-center text-slate-500 dark:text-slate-400">
              Подробный список изменений для этого файла не записан.
            </div>
          ) : (
            <pre className="m-0 whitespace-pre">
              {lines.map((line, i) => {
                let rowClass = 'text-slate-700 dark:text-slate-300';
                if (line.startsWith('+++') || line.startsWith('---')) {
                  rowClass = 'font-semibold text-slate-500 dark:text-slate-400';
                } else if (line.startsWith('@@')) {
                  rowClass = 'bg-sky-500/10 text-sky-700 dark:text-sky-300';
                } else if (line.startsWith('+')) {
                  rowClass = 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300';
                } else if (line.startsWith('-')) {
                  rowClass = 'bg-rose-500/12 text-rose-800 dark:text-rose-300';
                } else if (line.startsWith('!')) {
                  rowClass = 'bg-amber-500/12 text-amber-800 dark:text-amber-300';
                }
                return (
                  <div key={i} className={`px-2 py-0.5 ${rowClass}`}>
                    {line || ' '}
                  </div>
                );
              })}
            </pre>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!diffText}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Скопировано' : 'Скопировать diff'}</span>
            </button>
            {canRevert && (
              <button
                type="button"
                disabled={reverting}
                onClick={() => onRevertOriginal?.(attachment)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{reverting ? 'Откатываю…' : 'Откатить оригинал'}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-700 dark:bg-slate-200 dark:text-slate-900 dark:hover:bg-white"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
