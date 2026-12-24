import React, { useState } from 'react';
import { Check, Copy, Download, Eye, RefreshCw, X } from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';

interface WatchDigestModalProps {
  open: boolean;
  projectName: string;
  filePath: string;
  markdown: string;
  onClose: () => void;
  onRefresh: () => void;
  onDownload: () => void;
}

export const WatchDigestModal: React.FC<WatchDigestModalProps> = ({
  open,
  projectName,
  filePath,
  markdown,
  onClose,
  onRefresh,
  onDownload,
}) => {
  const [copied, setCopied] = useState(false);
  const [rawView, setRawView] = useState(false);
  const backdropHandlers = useSafeBackdropClose(onClose);

  if (!open) return null;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(markdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      {...backdropHandlers}
      data-testid="watch-digest-modal"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px] mwai-anim-backdrop-in"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Сводка Watch: ${projectName}`}
        className="flex mwai-modal-max-h w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-violet-500 shrink-0" />
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Сводка Watch · {projectName}
              </h2>
            </div>
            <p className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
              {filePath}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRawView((v) => !v)}
              className="rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {rawView ? 'Превью' : 'Markdown'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Обновить сводку проверкой сейчас"
            >
              <RefreshCw className="h-3 w-3" />
              <span className="hidden sm:inline">Обновить</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Копировать Markdown"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              <span className="hidden sm:inline">{copied ? 'Скопировано' : 'Копировать'}</span>
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[0.6875rem] font-medium text-white hover:bg-violet-500"
              title="Скачать .md"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">.md</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть сводку Watch"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-[0.8125rem]">
          {rawView ? (
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {markdown}
            </pre>
          ) : (
            <MarkdownRenderer content={markdown} />
          )}
        </div>
      </div>
    </div>
  );
};
