import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Braces, Check, ChevronDown, Search, X } from 'lucide-react';
import type { TemplateVariableDef } from '../../core/templateVariables';
import { PortalPopover } from './PortalPopover';

interface TemplateVariablesPickerProps {
  title: string;
  description?: string;
  variables: TemplateVariableDef[];
  onInsert: (token: string) => void;
  /** Changing this key (e.g. active settings section or tab) automatically closes the picker modal */
  resetKey?: string;
  buttonLabel?: string;
  testId?: string;
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobile(window.innerWidth < 768);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isMobile;
}

/**
 * Shared templater picker:
 * - On desktop (>= 768px): opens a non-blocking floating modal with search and click-to-insert.
 *   Automatically closes on × click, Escape, or when `resetKey` (e.g. settings section) changes.
 * - On mobile (< 768px): opens as a compact dropdown popover so it never consumes the whole screen.
 */
export function TemplateVariablesPicker({
  title,
  description,
  variables,
  onInsert,
  resetKey,
  buttonLabel = 'Переменные',
  testId = 'template-vars-picker',
}: TemplateVariablesPickerProps) {
  const isMobile = useIsMobileViewport();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [justInserted, setJustInserted] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const prevResetKeyRef = useRef<string | undefined>(resetKey);

  // Close automatically when switching settings section / context
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setOpen(false);
      setQuery('');
    }
  }, [resetKey]);

  // Also close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return variables;
    return variables.filter(
      (v) =>
        v.token.toLowerCase().includes(q) ||
        v.label.toLowerCase().includes(q) ||
        v.example.toLowerCase().includes(q),
    );
  }, [variables, query]);

  const handlePick = (token: string) => {
    onInsert(token);
    setJustInserted(token);
    window.setTimeout(() => {
      setJustInserted((curr) => (curr === token ? null : curr));
    }, 800);
    if (isMobile) {
      setOpen(false);
    }
  };

  const listContent = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative mb-2 shrink-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти переменную…"
          data-testid={`${testId}-search`}
          className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-[0.71875rem] text-slate-800 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="px-2 py-4 text-center text-[0.6875rem] text-slate-500 dark:text-slate-400">
            Переменные не найдены
          </div>
        ) : (
          filtered.map((v) => {
            const copied = justInserted === v.token;
            return (
              <button
                key={v.token}
                type="button"
                data-testid={`${testId}-item-${v.key}`}
                onClick={() => handlePick(v.token)}
                className="flex w-full items-start justify-between gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:border-sky-500/35 hover:bg-sky-500/10 dark:hover:bg-sky-500/15"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <code className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.65625rem] font-semibold text-sky-800 dark:bg-slate-800 dark:text-sky-300">
                      {v.token}
                    </code>
                    {copied && (
                      <span className="inline-flex items-center gap-0.5 text-[0.625rem] font-medium text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3 w-3" />
                        вставлено
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[0.6875rem] text-slate-700 dark:text-slate-200">
                    {v.label}
                  </div>
                  {v.example && (
                    <div className="truncate font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                      напр.: {v.example}
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid={`${testId}-btn`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
          open
            ? 'border-sky-500/60 bg-sky-500/15 text-sky-800 dark:text-sky-200'
            : 'border-slate-300 bg-white/80 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
        }`}
      >
        <Braces className="h-3 w-3" />
        <span>{buttonLabel}</span>
        {isMobile && <ChevronDown className="h-3 w-3 opacity-70" />}
      </button>

      {/* Mobile: compact dropdown popover */}
      {isMobile && (
        <PortalPopover
          open={open}
          anchorEl={buttonRef.current}
          onClose={() => setOpen(false)}
          align="right"
          className="flex w-[300px] max-w-[calc(100vw-24px)] max-h-[55dvh] flex-col rounded-xl border border-slate-300 bg-white/95 p-2.5 shadow-2xl backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95"
        >
          <div className="mb-2 flex items-start justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="text-[0.75rem] font-semibold text-slate-900 dark:text-slate-100">
                {title}
              </div>
              {description && (
                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                  {description}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="Закрыть список переменных"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {listContent}
        </PortalPopover>
      )}

      {/* Desktop: non-blocking floating modal that stays open while typing & closes on section switch / × */}
      {!isMobile &&
        open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-label={title}
            data-testid={`${testId}-modal`}
            data-portal-popover="true"
            className="fixed bottom-5 right-5 z-[120] flex w-[360px] max-w-[calc(100vw-32px)] max-h-[62dvh] flex-col rounded-2xl border border-slate-300/90 bg-white/95 p-3.5 shadow-2xl backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95"
          >
            <div className="mb-2.5 flex items-start justify-between gap-2 shrink-0 border-b border-slate-200/80 pb-2 dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Braces className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>{title}</span>
                </div>
                {description && (
                  <p className="mt-0.5 text-[0.65625rem] leading-snug text-slate-500 dark:text-slate-400">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                data-testid={`${testId}-close`}
                aria-label="Закрыть модалку переменных"
                onClick={() => setOpen(false)}
                className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {listContent}
            <div className="mt-2 shrink-0 text-[0.625rem] text-slate-400 dark:text-slate-500">
              Клик по переменной вставит её в текущую позицию курсора.
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
