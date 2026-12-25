import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  computePopoverPosition,
  filterDropdownOptions,
  getVisualViewportBounds,
} from '../../core/viewport';

export interface AnimatedSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
}

interface AnimatedSelectProps<T extends string = string> {
  value: T;
  options: AnimatedSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  placement?: 'top' | 'bottom';
  align?: 'left' | 'right';
  size?: 'xs' | 'sm' | 'md';
  prefix?: React.ReactNode;
  compactIconOnly?: boolean;
  triggerClassName?: string;
  className?: string;
  menuClassName?: string;
  testId?: string;
  mono?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  placement: 'top' | 'bottom';
}

export function AnimatedSelect<T extends string = string>({
  value,
  options,
  onChange,
  disabled = false,
  title,
  ariaLabel,
  placeholder,
  searchable = true,
  searchPlaceholder = 'Поиск по списку…',
  placement = 'bottom',
  align = 'left',
  size = 'sm',
  prefix,
  compactIconOnly = false,
  triggerClassName = '',
  className = '',
  menuClassName = '',
  testId,
  mono = false,
}: AnimatedSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((o) => o.value === value);
  const filteredOptions = useMemo(
    () => (searchable ? filterDropdownOptions(options, query) : options),
    [options, query, searchable],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const anchor = trigger.getBoundingClientRect();
    const vp = getVisualViewportBounds();
    const measuredMenu = menuRef.current;
    const desiredMinWidth = Math.max(180, Math.round(anchor.width));
    const menuWidth = measuredMenu
      ? Math.max(desiredMinWidth, Math.ceil(measuredMenu.getBoundingClientRect().width))
      : desiredMinWidth;
    const menuHeight = measuredMenu
      ? Math.min(340, Math.ceil(measuredMenu.scrollHeight))
      : Math.min(320, filteredOptions.length * 36 + (searchable ? 52 : 12));
    const pos = computePopoverPosition({
      anchor,
      menuWidth,
      menuHeight,
      viewport: vp,
      preferredPlacement: placement,
      preferredAlign: align,
      gap: 6,
      padding: 8,
      minHeight: 120,
    });
    setCoords({
      top: pos.top,
      left: pos.left,
      minWidth: Math.min(desiredMinWidth, pos.maxWidth),
      maxWidth: pos.maxWidth,
      maxHeight: Math.min(340, pos.maxHeight),
      placement: pos.placement,
    });
  }, [align, filteredOptions.length, placement, searchable]);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setQuery('');
      const currentIdx = options.findIndex((o) => o.value === value);
      setActiveIdx(currentIdx >= 0 ? currentIdx : 0);
      return;
    }
    const t = window.setTimeout(() => setRendered(false), 145);
    return () => window.clearTimeout(t);
  }, [open, options, value]);

  useLayoutEffect(() => {
    if (!rendered || !open) return;
    updatePosition();
  }, [rendered, open, filteredOptions.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    // Focus search input automatically on fine pointer devices (desktop) without unexpectedly
    // popping up the soft keyboard on short mobile dropdowns.
    if (
      searchable &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(pointer: fine)').matches
    ) {
      const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    const vv = window.visualViewport;
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    vv?.addEventListener('resize', onScrollOrResize);
    vv?.addEventListener('scroll', onScrollOrResize);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      vv?.removeEventListener('resize', onScrollOrResize);
      vv?.removeEventListener('scroll', onScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent | PointerEvent) => {
      const target = ev.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setOpen(false);
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        setActiveIdx((idx) =>
          filteredOptions.length === 0 ? -1 : (idx + 1) % filteredOptions.length,
        );
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActiveIdx((idx) =>
          filteredOptions.length === 0
            ? -1
            : (idx - 1 + filteredOptions.length) % filteredOptions.length,
        );
      } else if (
        ev.key === 'Enter' &&
        activeIdx >= 0 &&
        filteredOptions[activeIdx] &&
        !filteredOptions[activeIdx].disabled
      ) {
        ev.preventDefault();
        onChange(filteredOptions[activeIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, activeIdx, filteredOptions, onChange]);

  const sizeStyles =
    size === 'xs'
      ? 'px-2 py-1 text-[0.6875rem] rounded-md gap-1'
      : size === 'md'
        ? 'px-3 py-1.5 text-sm rounded-lg gap-2'
        : 'px-2.5 py-1.5 text-xs rounded-lg gap-1.5';

  const effectivePlacement = coords?.placement ?? placement;
  const animClass =
    effectivePlacement === 'top'
      ? open
        ? 'mwai-anim-pop-up-in'
        : 'mwai-anim-pop-up-out pointer-events-none'
      : open
        ? 'mwai-anim-pop-down-in'
        : 'mwai-anim-pop-down-out pointer-events-none';

  // Group consecutive/matching items cleanly while preserving order
  const groupedSections = useMemo(() => {
    const hasGroups = filteredOptions.some((o) => Boolean(o.group));
    if (!hasGroups) {
      return [{ group: null as string | null, items: filteredOptions.map((opt, idx) => ({ opt, idx })) }];
    }
    const sections: Array<{ group: string | null; items: Array<{ opt: AnimatedSelectOption<T>; idx: number }> }> = [];
    const byName = new Map<string, { group: string | null; items: Array<{ opt: AnimatedSelectOption<T>; idx: number }> }>();
    filteredOptions.forEach((opt, idx) => {
      const key = opt.group ?? '__ungrouped__';
      let sec = byName.get(key);
      if (!sec) {
        sec = { group: opt.group ?? null, items: [] };
        byName.set(key, sec);
        sections.push(sec);
      }
      sec.items.push({ opt, idx });
    });
    return sections;
  }, [filteredOptions]);

  const listMaxHeight = coords
    ? Math.max(72, coords.maxHeight - (searchable ? 46 : 10))
    : 240;

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel ?? title}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={`w-full inline-flex items-center border transition-colors ${
          compactIconOnly
            ? 'justify-center px-1.5 py-1 text-xs rounded-lg gap-1'
            : `justify-between ${sizeStyles}`
        } ${
          mono ? 'font-mono' : ''
        } ${
          disabled
            ? 'opacity-50 cursor-not-allowed bg-slate-200/40 dark:bg-slate-900/40 border-slate-300/60 dark:border-slate-800 text-slate-500'
            : triggerClassName
              ? triggerClassName
              : open
                ? 'bg-white/95 dark:bg-slate-900/95 border-[var(--mwai-accent)] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'bg-white/85 dark:bg-slate-900/85 border-slate-300/85 dark:border-slate-700/85 text-slate-800 dark:text-slate-100 hover:border-[var(--mwai-accent)]'
        }`}
      >
        <span
          className={`inline-flex items-center ${
            compactIconOnly ? 'shrink-0' : 'gap-1.5 min-w-0 truncate'
          }`}
        >
          {prefix && <span className="inline-flex shrink-0 items-center">{prefix}</span>}
          {!compactIconOnly && (
            <span className="truncate font-medium">
              {selectedOption?.label ?? placeholder ?? value}
            </span>
          )}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            triggerClassName
              ? 'opacity-80'
              : open
                ? 'rotate-180 text-[var(--mwai-accent-text)]'
                : 'text-slate-400'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {rendered &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel ?? title ?? 'Список выбора'}
            data-testid={testId ? `${testId}-menu` : undefined}
            style={{
              top: coords ? `${coords.top}px` : '-9999px',
              left: coords ? `${coords.left}px` : '-9999px',
              minWidth: coords ? `${coords.minWidth}px` : '180px',
              maxWidth: coords ? `${coords.maxWidth}px` : 'calc(100vw - 16px)',
              maxHeight: coords ? `${coords.maxHeight}px` : '320px',
            }}
            className={`fixed z-[9995] flex flex-col overflow-hidden rounded-xl border border-slate-300/95 dark:border-slate-700/95 bg-[#f6f8fc] dark:bg-[#0b1220] shadow-2xl shadow-slate-950/40 ${animClass} ${menuClassName}`}
          >
            {searchable && (
              <div className="shrink-0 border-b border-slate-200/80 dark:border-slate-800/90 p-1.5">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIdx(0);
                    }}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    data-testid={testId ? `${testId}-search` : undefined}
                    className="w-full rounded-lg border border-slate-300/80 bg-slate-100/90 py-1 pl-7 pr-6 text-xs text-slate-900 outline-none focus:border-[var(--mwai-accent)] dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-100"
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="Очистить поиск"
                      onClick={() => {
                        setQuery('');
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              style={{ maxHeight: `${listMaxHeight}px` }}
              className="overflow-y-auto overscroll-contain p-1 space-y-0.5"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Ничего не найдено
                </div>
              ) : (
                groupedSections.map((sec) => (
                  <div key={sec.group ?? '__default__'} className="space-y-0.5">
                    {sec.group && (
                      <div className="px-2 pt-1.5 pb-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                        {sec.group}
                      </div>
                    )}
                    {sec.items.map(({ opt, idx }) => {
                      const isSelected = opt.value === value;
                      const isActive = idx === activeIdx;
                      return (
                        <button
                          key={`${opt.value}-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => {
                            if (opt.disabled) return;
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                            opt.disabled
                              ? 'opacity-45 cursor-not-allowed text-slate-400'
                              : isSelected
                                ? 'mwai-accent-soft font-medium'
                                : isActive
                                  ? 'bg-slate-200/75 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className={`truncate ${mono ? 'font-mono text-[0.71875rem]' : ''}`}>
                              {opt.label}
                            </div>
                            {opt.hint && (
                              <div className="text-[0.625rem] text-slate-400 dark:text-slate-500 truncate">
                                {opt.hint}
                              </div>
                            )}
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0 mwai-accent-text" />}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
