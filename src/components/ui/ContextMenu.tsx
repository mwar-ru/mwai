import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Clipboard, Copy, Scissors, Search, TextSelect, Trash2 } from 'lucide-react';
import {
  extractSearchZoneFromElement,
  getSearchZoneLabel,
  type SearchZone,
} from '../../core/contextualSearch';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

interface ActiveContextMenu {
  x: number;
  y: number;
  title?: string;
  items: ContextMenuItem[];
}

interface ContextMenuContextValue {
  openContextMenu: (
    coords: { x: number; y: number },
    items: ContextMenuItem[],
    title?: string,
  ) => void;
  closeContextMenu: () => void;
}

const ContextMenuContext = createContext<ContextMenuContextValue>({
  openContextMenu: () => {},
  closeContextMenu: () => {},
});

export function useContextMenu(): ContextMenuContextValue {
  return useContext(ContextMenuContext);
}

/**
 * Returns unified desktop right-click + mobile long-press (~480ms) event handlers
 * that open the custom mwai context menu without interfering with normal taps or scrolling.
 */
export function useContextMenuTrigger(
  getItems: () => { items: ContextMenuItem[]; title?: string } | ContextMenuItem[] | null,
) {
  const { openContextMenu } = useContextMenu();
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const invoke = useCallback(
    (x: number, y: number) => {
      const resolved = getItems();
      if (!resolved) return false;
      const items = Array.isArray(resolved) ? resolved : resolved.items;
      const title = Array.isArray(resolved) ? undefined : resolved.title;
      if (!items || items.length === 0) return false;
      openContextMenu({ x, y }, items, title);
      return true;
    },
    [getItems, openContextMenu],
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      const opened = invoke(e.clientX, e.clientY);
      if (opened) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [invoke],
  );

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1) {
        clearTimer();
        return;
      }
      const touch = e.touches[0];
      startPointRef.current = { x: touch.clientX, y: touch.clientY };
      timerRef.current = window.setTimeout(() => {
        const pt = startPointRef.current;
        timerRef.current = null;
        if (!pt) return;
        const opened = invoke(pt.x, pt.y);
        if (opened && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(12);
          } catch {
            // ignore unsupported vibration
          }
        }
      }, 480);
    },
    [clearTimer, invoke],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const pt = startPointRef.current;
      const touch = e.touches[0];
      if (!pt || !touch) return;
      if (Math.hypot(touch.clientX - pt.x, touch.clientY - pt.y) > 10) {
        clearTimer();
      }
    },
    [clearTimer],
  );

  return {
    onContextMenu,
    onTouchStart,
    onTouchMove,
    onTouchEnd: clearTimer,
    onTouchCancel: clearTimer,
  };
}

/**
 * Factory hook safe to use for elements rendered inside `.map()` loops:
 * call `const bindMenu = useContextMenuBinder()` once in the component,
 * then spread `{...bindMenu(() => ({ title, items }))}` on any item element.
 */
export function useContextMenuBinder() {
  const { openContextMenu } = useContextMenu();
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  return useCallback(
    (
      getItems: () =>
        | { items: ContextMenuItem[]; title?: string }
        | ContextMenuItem[]
        | null,
    ) => {
      const invoke = (x: number, y: number) => {
        const resolved = getItems();
        if (!resolved) return false;
        const items = Array.isArray(resolved) ? resolved : resolved.items;
        const title = Array.isArray(resolved) ? undefined : resolved.title;
        if (!items || items.length === 0) return false;
        openContextMenu({ x, y }, items, title);
        return true;
      };

      return {
        onContextMenu: (e: React.MouseEvent) => {
          if (invoke(e.clientX, e.clientY)) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        onTouchStart: (e: React.TouchEvent) => {
          if (e.touches.length !== 1) {
            clearTimer();
            return;
          }
          const touch = e.touches[0];
          startPointRef.current = { x: touch.clientX, y: touch.clientY };
          timerRef.current = window.setTimeout(() => {
            const pt = startPointRef.current;
            timerRef.current = null;
            if (!pt) return;
            if (invoke(pt.x, pt.y) && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
              try {
                navigator.vibrate(12);
              } catch {
                // ignore unsupported vibration
              }
            }
          }, 480);
        },
        onTouchMove: (e: React.TouchEvent) => {
          const pt = startPointRef.current;
          const touch = e.touches[0];
          if (!pt || !touch) return;
          if (Math.hypot(touch.clientX - pt.x, touch.clientY - pt.y) > 10) {
            clearTimer();
          }
        },
        onTouchEnd: clearTimer,
        onTouchCancel: clearTimer,
      };
    },
    [clearTimer, openContextMenu],
  );
}

function isEditableElement(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    const textLike = [
      'text',
      'search',
      'url',
      'email',
      'password',
      'number',
      'tel',
    ].includes(type);
    return textLike && !el.readOnly && !el.disabled;
  }
  return false;
}

function isContentEditableElement(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable;
}

function setNativeEditableValue(el: HTMLInputElement | HTMLTextAreaElement, nextValue: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export interface ContextMenuProviderProps {
  children: React.ReactNode;
  onOpenSearchForZone?: (zone: SearchZone, initialQuery?: string) => void;
  isSearchZoneAvailable?: (zone: SearchZone) => boolean;
}

export function ContextMenuProvider({
  children,
  onOpenSearchForZone,
  isSearchZoneAvailable,
}: ContextMenuProviderProps) {
  const [menu, setMenu] = useState<ActiveContextMenu | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number }>({
    left: 0,
    top: 0,
    maxHeight: 360,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeContextMenu = useCallback(() => {
    setMenu(null);
  }, []);

  const openContextMenu = useCallback(
    (coords: { x: number; y: number }, items: ContextMenuItem[], title?: string) => {
      if (items.length === 0) return;
      setPos({ left: coords.x, top: coords.y, maxHeight: 360 });
      setMenu({ x: coords.x, y: coords.y, items, title });
    },
    [],
  );

  // Clamp menu position inside live visualViewport bounds after measuring rendered size
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 10;
    const vv = window.visualViewport;
    const vpLeft = vv?.offsetLeft ?? 0;
    const vpTop = vv?.offsetTop ?? 0;
    const vw = vv?.width || window.innerWidth;
    const vh = vv?.height || window.innerHeight;
    const maxHeight = Math.max(120, Math.floor(vh - pad * 2));
    const renderedH = Math.min(rect.height, maxHeight);
    let left = menu.x;
    let top = menu.y;
    if (left + rect.width + pad > vpLeft + vw) {
      left = Math.max(vpLeft + pad, vpLeft + vw - rect.width - pad);
    }
    if (left < vpLeft + pad) left = vpLeft + pad;
    if (top + renderedH + pad > vpTop + vh) {
      top = Math.max(vpTop + pad, vpTop + vh - renderedH - pad);
    }
    if (top < vpTop + pad) top = vpTop + pad;
    setPos({ left: Math.round(left), top: Math.round(top), maxHeight });
  }, [menu]);

  // Global suppression of native browser context menu + full custom text editing & search menu
  useEffect(() => {
    const buildSearchItem = (
      target: EventTarget | null,
      selectedText: string,
      hasPrevItems: boolean,
    ): ContextMenuItem | null => {
      if (!onOpenSearchForZone) return null;
      const zone = extractSearchZoneFromElement(target);
      if (!zone) return null;
      if (isSearchZoneAvailable && !isSearchZoneAvailable(zone)) return null;
      const trimmed = selectedText.trim();
      const shortSel = trimmed.length > 22 ? `${trimmed.slice(0, 22)}…` : trimmed;
      const label = trimmed
        ? `Найти «${shortSel}»`
        : getSearchZoneLabel(zone, false);
      return {
        id: 'sys-search-zone',
        label,
        icon: <Search className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+F',
        dividerBefore: hasPrevItems,
        onSelect: () => {
          onOpenSearchForZone(zone, trimmed || undefined);
        },
      };
    };

    const buildEditableItems = (
      editable: HTMLInputElement | HTMLTextAreaElement,
      target: EventTarget | null,
    ): ContextMenuItem[] => {
      const start = editable.selectionStart ?? 0;
      const end = editable.selectionEnd ?? 0;
      const selectedText = editable.value.slice(start, end);
      const hasSelection = selectedText.length > 0;
      const hasValue = editable.value.length > 0;
      const items: ContextMenuItem[] = [];

      items.push({
        id: 'sys-cut',
        label: 'Вырезать',
        icon: <Scissors className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+X',
        disabled: !hasSelection,
        onSelect: () => {
          if (!hasSelection) return;
          navigator.clipboard?.writeText(selectedText).catch(() => {});
          const next = editable.value.slice(0, start) + editable.value.slice(end);
          setNativeEditableValue(editable, next);
          editable.focus();
          editable.setSelectionRange(start, start);
        },
      });
      items.push({
        id: 'sys-copy',
        label: 'Копировать',
        icon: <Copy className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+C',
        disabled: !hasSelection,
        onSelect: () => {
          if (!hasSelection) return;
          navigator.clipboard?.writeText(selectedText).catch(() => {});
        },
      });
      items.push({
        id: 'sys-paste',
        label: 'Вставить',
        icon: <Clipboard className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+V',
        onSelect: () => {
          const insStart = editable.selectionStart ?? editable.value.length;
          const insEnd = editable.selectionEnd ?? insStart;
          navigator.clipboard
            ?.readText()
            .then((clip) => {
              if (!clip) return;
              const next =
                editable.value.slice(0, insStart) + clip + editable.value.slice(insEnd);
              setNativeEditableValue(editable, next);
              editable.focus();
              const caret = insStart + clip.length;
              editable.setSelectionRange(caret, caret);
            })
            .catch(() => {
              editable.focus();
            });
        },
      });
      items.push({
        id: 'sys-select-all',
        label: 'Выделить всё',
        icon: <TextSelect className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+A',
        disabled: !hasValue,
        dividerBefore: true,
        onSelect: () => {
          editable.focus();
          editable.select();
        },
      });
      items.push({
        id: 'sys-clear',
        label: 'Очистить',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        disabled: !hasValue,
        onSelect: () => {
          setNativeEditableValue(editable, '');
          editable.focus();
        },
      });

      const searchItem = buildSearchItem(target, selectedText, true);
      if (searchItem) items.push(searchItem);
      return items;
    };

    // Capture phase ensures inputs/textareas ALWAYS get editing actions even inside containers with bindContextMenu
    const onCaptureContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (isEditableElement(target)) {
        e.preventDefault();
        e.stopPropagation();
        openContextMenu({ x: e.clientX, y: e.clientY }, buildEditableItems(target, target));
        return;
      }
      if (isContentEditableElement(target)) {
        e.preventDefault();
        e.stopPropagation();
        const sel = window.getSelection()?.toString() ?? '';
        const hasSel = sel.length > 0;
        const hasContent = (target.textContent ?? '').length > 0;
        const items: ContextMenuItem[] = [
          {
            id: 'ce-cut',
            label: 'Вырезать',
            icon: <Scissors className="h-3.5 w-3.5" />,
            shortcut: 'Ctrl+X',
            disabled: !hasSel,
            onSelect: () => {
              navigator.clipboard?.writeText(sel).catch(() => {});
              document.execCommand?.('delete');
            },
          },
          {
            id: 'ce-copy',
            label: 'Копировать',
            icon: <Copy className="h-3.5 w-3.5" />,
            shortcut: 'Ctrl+C',
            disabled: !hasSel,
            onSelect: () => {
              navigator.clipboard?.writeText(sel).catch(() => {});
            },
          },
          {
            id: 'ce-paste',
            label: 'Вставить',
            icon: <Clipboard className="h-3.5 w-3.5" />,
            shortcut: 'Ctrl+V',
            onSelect: () => {
              navigator.clipboard
                ?.readText()
                .then((clip) => {
                  if (!clip) return;
                  target.focus();
                  document.execCommand?.('insertText', false, clip);
                })
                .catch(() => {
                  target.focus();
                });
            },
          },
          {
            id: 'ce-select-all',
            label: 'Выделить всё',
            icon: <TextSelect className="h-3.5 w-3.5" />,
            shortcut: 'Ctrl+A',
            disabled: !hasContent,
            dividerBefore: true,
            onSelect: () => {
              target.focus();
              const range = document.createRange();
              range.selectNodeContents(target);
              const selection = window.getSelection();
              selection?.removeAllRanges();
              selection?.addRange(range);
            },
          },
          {
            id: 'ce-clear',
            label: 'Очистить',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            disabled: !hasContent,
            onSelect: () => {
              target.textContent = '';
              target.dispatchEvent(new Event('input', { bubbles: true }));
              target.focus();
            },
          },
        ];
        const searchItem = buildSearchItem(target, sel, true);
        if (searchItem) items.push(searchItem);
        openContextMenu({ x: e.clientX, y: e.clientY }, items);
      }
    };

    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      e.preventDefault();

      const target = e.target;
      const selectedText = window.getSelection()?.toString() ?? '';
      const hasSelection = selectedText.trim().length > 0;
      const items: ContextMenuItem[] = [];

      if (hasSelection) {
        items.push({
          id: 'sys-copy',
          label: 'Копировать',
          icon: <Copy className="h-3.5 w-3.5" />,
          shortcut: 'Ctrl+C',
          onSelect: () => {
            navigator.clipboard?.writeText(selectedText).catch(() => {});
          },
        });
      }

      const searchItem = buildSearchItem(target, selectedText, items.length > 0);
      if (searchItem) items.push(searchItem);

      if (items.length > 0) {
        openContextMenu({ x: e.clientX, y: e.clientY }, items);
      } else {
        closeContextMenu();
      }
    };

    window.addEventListener('contextmenu', onCaptureContextMenu, true);
    window.addEventListener('contextmenu', onGlobalContextMenu);
    return () => {
      window.removeEventListener('contextmenu', onCaptureContextMenu, true);
      window.removeEventListener('contextmenu', onGlobalContextMenu);
    };
  }, [openContextMenu, closeContextMenu, onOpenSearchForZone, isSearchZoneAvailable]);

  // Dismiss on outside click, Escape, scroll, or blur
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenu(null);
      }
    };
    const onDismiss = () => setMenu(null);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onDismiss);
    window.addEventListener('resize', onDismiss);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onDismiss);
      window.removeEventListener('resize', onDismiss);
    };
  }, [menu]);

  return (
    <ContextMenuContext.Provider value={{ openContextMenu, closeContextMenu }}>
      {children}
      {menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={menu.title || 'Контекстное меню'}
            data-testid="app-context-menu"
            style={{
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              maxHeight: `${pos.maxHeight}px`,
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className="fixed z-[9999] min-w-[200px] max-w-[min(290px,calc(100vw-20px))] overflow-y-auto overscroll-contain rounded-xl border border-slate-300/90 bg-white/95 p-1.5 text-xs text-slate-800 shadow-2xl backdrop-blur-xl dark:border-slate-700/90 dark:bg-slate-900/95 dark:text-slate-100 mwai-anim-pop-down-in select-none"
          >
            {menu.title && (
              <div className="mb-1 border-b border-slate-200/80 px-2.5 py-1 text-[0.65625rem] font-semibold text-slate-500 truncate dark:border-slate-800 dark:text-slate-400">
                {menu.title}
              </div>
            )}
            {menu.items.map((item) => (
              <React.Fragment key={item.id}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-slate-200/80 dark:border-slate-800" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    setMenu(null);
                    item.onSelect();
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    item.danger
                      ? 'text-rose-600 hover:bg-rose-500/12 dark:text-rose-400'
                      : 'text-slate-700 hover:bg-slate-200/75 dark:text-slate-200 dark:hover:bg-slate-800/85'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  {item.shortcut && (
                    <span className="shrink-0 font-mono text-[0.625rem] text-slate-400 dark:text-slate-500">
                      {item.shortcut}
                    </span>
                  )}
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body,
        )}
    </ContextMenuContext.Provider>
  );
}
