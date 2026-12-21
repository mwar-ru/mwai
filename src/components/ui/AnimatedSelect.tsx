import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface AnimatedSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface AnimatedSelectProps<T extends string = string> {
  value: T;
  options: AnimatedSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  placement?: 'top' | 'bottom';
  align?: 'left' | 'right';
  size?: 'xs' | 'sm' | 'md';
  prefix?: React.ReactNode;
  className?: string;
  menuClassName?: string;
  testId?: string;
}

export function AnimatedSelect<T extends string = string>({
  value,
  options,
  onChange,
  disabled = false,
  title,
  ariaLabel,
  placement = 'bottom',
  align = 'left',
  size = 'sm',
  prefix,
  className = '',
  menuClassName = '',
  testId,
}: AnimatedSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (open) {
      setRendered(true);
      const currentIdx = options.findIndex((o) => o.value === value);
      setActiveIdx(currentIdx >= 0 ? currentIdx : 0);
      return;
    }
    const t = window.setTimeout(() => setRendered(false), 145);
    return () => window.clearTimeout(t);
  }, [open, options, value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setOpen(false);
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        setActiveIdx((idx) => (idx + 1) % Math.max(1, options.length));
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActiveIdx((idx) => (idx - 1 + options.length) % Math.max(1, options.length));
      } else if (ev.key === 'Enter' && activeIdx >= 0 && options[activeIdx] && !options[activeIdx].disabled) {
        ev.preventDefault();
        onChange(options[activeIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, activeIdx, options, onChange]);

  const sizeStyles =
    size === 'xs'
      ? 'px-2 py-1 text-xs rounded-md gap-1.5'
      : size === 'md'
        ? 'px-3 py-1.5 text-sm rounded-lg gap-2'
        : 'px-2.5 py-1 text-xs rounded-lg gap-1.5';

  const animClass =
    placement === 'top'
      ? open
        ? 'mwai-anim-pop-up-in'
        : 'mwai-anim-pop-up-out pointer-events-none'
      : open
        ? 'mwai-anim-pop-down-in'
        : 'mwai-anim-pop-down-out pointer-events-none';

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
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
        className={`w-full inline-flex items-center justify-between border transition-colors ${sizeStyles} ${
          disabled
            ? 'opacity-50 cursor-not-allowed bg-slate-200/40 dark:bg-slate-900/40 border-slate-300/60 dark:border-slate-800 text-slate-500'
            : open
              ? 'bg-white/95 dark:bg-slate-900/95 border-[var(--mwai-accent)] text-slate-900 dark:text-slate-100 shadow-sm'
              : 'bg-white/80 dark:bg-slate-900/80 border-slate-300/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:border-[var(--mwai-accent)]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
          {prefix}
          <span className="truncate font-medium">{selectedOption?.label ?? value}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--mwai-accent-text)]' : ''
          }`}
        />
      </button>

      {rendered && (
        <div
          role="listbox"
          className={`absolute z-50 min-w-[156px] max-h-60 overflow-y-auto rounded-xl border border-slate-300/95 dark:border-slate-700/95 bg-[#f6f8fc] dark:bg-[#0b1220] shadow-xl shadow-slate-950/30 p-1 ${
            placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } ${align === 'right' ? 'right-0' : 'left-0'} ${animClass} ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIdx;
            return (
              <button
                key={opt.value}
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
                        ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{opt.label}</div>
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
      )}
    </div>
  );
}
