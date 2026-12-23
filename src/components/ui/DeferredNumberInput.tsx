import React, { useEffect, useRef, useState } from 'react';

interface DeferredNumberInputProps {
  value: number | undefined;
  min: number;
  max: number;
  step?: number;
  fallback: number;
  allowEmpty?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  className?: string;
  onCommit: (next: number | undefined) => void;
}

export function clampDeferredNumber(
  raw: string,
  min: number,
  max: number,
  fallback: number,
  allowEmpty = false,
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return allowEmpty ? undefined : fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return allowEmpty ? undefined : fallback;
  }
  return Math.max(min, Math.min(max, parsed));
}

/**
 * Number input that lets users erase and type freely without fighting min/max clamping
 * on every keystroke. Clamps and commits on blur, Enter, or native spinner arrow changes
 * (when the stepped value is valid and within bounds).
 */
export function DeferredNumberInput({
  value,
  min,
  max,
  step = 1,
  fallback,
  allowEmpty = false,
  placeholder,
  ariaLabel,
  testId,
  className = '',
  onCommit,
}: DeferredNumberInputProps) {
  const [draft, setDraft] = useState<string>(value === undefined ? '' : String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value === undefined ? '' : String(value));
    }
  }, [value]);

  const commitDraft = (raw: string) => {
    const resolved = clampDeferredNumber(raw, min, max, fallback, allowEmpty);
    setDraft(resolved === undefined ? '' : String(resolved));
    onCommit(resolved);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
        // Native spinner arrow clicks have no text inputType — commit immediately
        if (!inputType) {
          const parsed = Number(nextRaw);
          if (nextRaw.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
            onCommit(parsed);
          }
          return;
        }
        // During normal typing, only propagate live if already a complete in-range number
        if (allowEmpty && nextRaw.trim() === '') {
          return;
        }
        const parsed = Number(nextRaw);
        if (nextRaw.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        focusedRef.current = false;
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft(draft);
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(value === undefined ? '' : String(value));
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
}
