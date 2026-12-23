import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';

interface AutoGrowTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  minRows?: number;
  maxHeightPx?: number;
}

/**
 * Textarea that grows smoothly with its content (including wrapped lines and
 * multi-line scripts) up to `maxHeightPx`, after which it scrolls vertically.
 */
export const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, AutoGrowTextareaProps>(
  function AutoGrowTextarea(
    { minRows = 1, maxHeightPx = 240, value, className = '', style, onChange, ...rest },
    forwardedRef,
  ) {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    useImperativeHandle(forwardedRef, () => innerRef.current as HTMLTextAreaElement, []);

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      const nextHeight = Math.min(el.scrollHeight, maxHeightPx);
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = el.scrollHeight > maxHeightPx ? 'auto' : 'hidden';
    }, [value, maxHeightPx]);

    return (
      <textarea
        ref={innerRef}
        rows={minRows}
        value={value}
        onChange={onChange}
        className={`resize-none leading-relaxed ${className}`}
        style={{ maxHeight: `${maxHeightPx}px`, ...style }}
        {...rest}
      />
    );
  },
);

