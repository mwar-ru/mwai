import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';

export interface PaneSearchBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  totalMatches: number;
  activeMatchIndex: number;
  onStep: (direction: 'next' | 'prev') => void;
  onClose: () => void;
  /** Incrementing this nonce focuses the input AND selects all existing text for fast overwrite. */
  focusNonce?: number;
  placeholder?: string;
  ariaLabel?: string;
  testIdPrefix: string;
  noticeText?: string;
  className?: string;
}

/**
 * Compact browser-like in-place search bar (does NOT filter content):
 * - Enter / Down arrow -> next match
 * - Shift+Enter / Up arrow -> previous match
 * - Escape -> close search bar
 * - Re-triggering via `focusNonce` focuses and selects existing text
 */
export function PaneSearchBar({
  query,
  onQueryChange,
  totalMatches,
  activeMatchIndex,
  onStep,
  onClose,
  focusNonce = 0,
  placeholder = 'Найти в тексте…',
  ariaLabel = 'Поиск по содержимому',
  testIdPrefix,
  noticeText,
  className = '',
}: PaneSearchBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusNonce]);

  const hasQuery = query.trim().length > 0;
  const counterLabel = hasQuery
    ? totalMatches > 0
      ? `${Math.min(activeMatchIndex + 1, totalMatches)}/${totalMatches}`
      : '0/0'
    : '';

  return (
    <div
      data-testid={`${testIdPrefix}-search-bar`}
      className={`flex shrink-0 items-center gap-1 border-b border-slate-300/75 bg-white/95 px-2 py-1 text-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95 ${className}`}
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      <input
        ref={inputRef}
        type="text"
        data-testid={`${testIdPrefix}-search-input`}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (hasQuery && totalMatches > 0) {
              onStep(e.shiftKey ? 'prev' : 'next');
            }
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="min-w-0 flex-1 bg-transparent font-sans text-xs text-slate-900 placeholder:text-slate-400 outline-none dark:text-slate-100"
      />
      {noticeText && (
        <span
          className="hidden sm:inline shrink-0 truncate max-w-[140px] text-[0.65625rem] text-amber-600 dark:text-amber-400"
          title={noticeText}
        >
          {noticeText}
        </span>
      )}
      {hasQuery && (
        <span
          data-testid={`${testIdPrefix}-search-count`}
          className="shrink-0 font-mono text-[0.65625rem] tabular-nums text-slate-500 dark:text-slate-400"
        >
          {counterLabel}
        </span>
      )}
      <button
        type="button"
        data-testid={`${testIdPrefix}-search-prev`}
        disabled={!hasQuery || totalMatches <= 0}
        onClick={() => onStep('prev')}
        title="Предыдущее совпадение (Shift+Enter)"
        aria-label="Предыдущее совпадение"
        className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-search-next`}
        disabled={!hasQuery || totalMatches <= 0}
        onClick={() => onStep('next')}
        title="Следующее совпадение (Enter)"
        aria-label="Следующее совпадение"
        className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-search-close`}
        onClick={onClose}
        title="Закрыть поиск (Esc)"
        aria-label="Закрыть поиск"
        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
