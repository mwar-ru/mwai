import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { filterSearchableListItems, stepDropdownActiveIndex } from '../../core/gitHistory';
import { PortalPopover } from './PortalPopover';

export interface SearchableListItem<T = string> {
  id: string;
  value: T;
  searchText: string;
  label: React.ReactNode;
  sublabel?: React.ReactNode;
  trailing?: React.ReactNode;
  active?: boolean;
  title?: string;
}

interface SearchableListPopoverProps<T> {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  items: SearchableListItem<T>[];
  onSelect: (item: SearchableListItem<T>, event?: React.MouseEvent | React.KeyboardEvent) => void;
  placeholder?: string;
  emptyText?: string;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  align?: 'left' | 'right';
  minWidth?: number;
  maxWidth?: number;
  testId?: string;
  searchInputTestId?: string;
}

export function SearchableListPopover<T>({
  open,
  anchorEl,
  onClose,
  items,
  onSelect,
  placeholder = 'Поиск…',
  emptyText = 'Ничего не найдено',
  header,
  footer,
  align = 'right',
  minWidth = 260,
  maxWidth = 380,
  testId,
  searchInputTestId,
}: SearchableListPopoverProps<T>) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(
    () => filterSearchableListItems(items, query, (it) => it.searchText),
    [items, query],
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const preselectedIdx = items.findIndex((it) => it.active);
    setActiveIndex(preselectedIdx >= 0 ? preselectedIdx : items.length > 0 ? 0 : -1);
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    if (filtered.length === 0) {
      setActiveIndex(-1);
    } else if (activeIndex < 0 || activeIndex >= filtered.length) {
      setActiveIndex(0);
    }
  }, [filtered.length, activeIndex, open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = listRef.current?.querySelector(`[data-option-idx="${activeIndex}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Home' ||
      e.key === 'End'
    ) {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((prev) => stepDropdownActiveIndex(prev, filtered.length, e.key as 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'));
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < filtered.length) {
      e.preventDefault();
      e.stopPropagation();
      onSelect(filtered[activeIndex], e);
    }
  };

  return (
    <PortalPopover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      align={align}
      role="listbox"
      testId={testId}
      minWidth={minWidth}
      maxWidth={maxWidth}
      className="mwai-popover rounded-xl border border-slate-300/90 bg-white/98 p-2 text-[0.6875rem] shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
    >
      <div onKeyDown={handleKeyDown} className="flex flex-col gap-1.5">
        {header}
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            data-testid={searchInputTestId}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="w-full rounded-md border border-slate-300/80 bg-slate-50/90 py-1 pl-6 pr-6 text-[0.6875rem] text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500/70 dark:border-slate-700/80 dark:bg-slate-950/80 dark:text-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Очистить поиск"
              className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div ref={listRef} className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
          {filtered.length === 0 ? (
            <div className="px-2 py-2.5 text-center text-[0.6875rem] text-slate-500 dark:text-slate-400">
              {emptyText}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const highlighted = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={highlighted || Boolean(item.active)}
                  data-option-idx={idx}
                  data-active-option={highlighted ? 'true' : undefined}
                  title={item.title}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={(e) => onSelect(item, e)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                    highlighted
                      ? 'border-sky-500/50 bg-sky-500/15 text-slate-950 dark:text-slate-50'
                      : item.active
                        ? 'border-sky-500/25 bg-sky-500/8 text-slate-900 dark:text-slate-100'
                        : 'border-transparent text-slate-700 hover:bg-slate-200/60 dark:text-slate-200 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{item.label}</div>
                    {item.sublabel && (
                      <div className="truncate text-[0.625rem] text-slate-500 dark:text-slate-400">
                        {item.sublabel}
                      </div>
                    )}
                  </div>
                  {item.trailing && <div className="shrink-0">{item.trailing}</div>}
                </button>
              );
            })
          )}
        </div>

        {footer}
      </div>
    </PortalPopover>
  );
}
