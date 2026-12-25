import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Brain,
  Check,
  ChevronDown,
  Clock,
  Cloud,
  Cpu,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  ActiveRequestSlot,
  ModelCapabilityRecord,
  ProviderConfig,
  RecentModelEntry,
} from '../../types/mwai';
import {
  buildSearchableModelList,
  makeModelKey,
  type PickerFilterTab,
} from '../../core/modelCapabilities';
import { computePopoverPosition, getVisualViewportBounds } from '../../core/viewport';

interface ModelProviderPickerProps {
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  activeRequests: ActiveRequestSlot[];
  capabilityCache: Record<string, ModelCapabilityRecord>;
  favoriteModelKeys: string[];
  recentModels: RecentModelEntry[];
  onSelectProviderAndModel: (providerId: string, modelId: string) => void;
  onToggleFavoriteModel: (providerId: string, modelId: string) => void;
  onRefreshProviderModels?: (
    providerId: string,
    options?: { hard?: boolean },
  ) => Promise<void> | void;
  showProviderInline?: boolean;
}

export const ModelProviderPicker: React.FC<ModelProviderPickerProps> = ({
  providers,
  selectedProviderId,
  selectedModel,
  activeRequests,
  capabilityCache,
  favoriteModelKeys,
  recentModels,
  onSelectProviderAndModel,
  onToggleFavoriteModel,
  onRefreshProviderModels,
  showProviderInline = true,
}) => {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<PickerFilterTab>('all');
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedProvider =
    providers.find((p) => p.id === selectedProviderId) ?? providers[0];

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const anchor = trigger.getBoundingClientRect();
    const vp = getVisualViewportBounds();
    const targetWidth = Math.min(420, Math.max(240, vp.width - 16));
    const measuredH = popoverRef.current
      ? Math.min(410, Math.ceil(popoverRef.current.scrollHeight))
      : 380;
    const pos = computePopoverPosition({
      anchor,
      menuWidth: targetWidth,
      menuHeight: measuredH,
      viewport: vp,
      preferredPlacement: 'top',
      preferredAlign: 'left',
      gap: 8,
      padding: 8,
      minHeight: 160,
    });
    setPopoverCoords({
      top: pos.top,
      left: pos.left,
      width: Math.min(targetWidth, pos.maxWidth),
      maxHeight: Math.min(410, pos.maxHeight),
      placement: pos.placement,
    });
  }, []);

  useEffect(() => {
    if (open) {
      setRendered(true);
      if (
        typeof window !== 'undefined' &&
        window.matchMedia?.('(pointer: fine)').matches
      ) {
        const t = window.setTimeout(() => searchInputRef.current?.focus(), 40);
        return () => window.clearTimeout(t);
      }
      return;
    }
    const t = window.setTimeout(() => {
      setRendered(false);
      setQuery('');
    }, 150);
    return () => window.clearTimeout(t);
  }, [open]);

  useLayoutEffect(() => {
    if (!rendered || !open) return;
    updatePopoverPosition();
  }, [rendered, open, query, tab, providers.length, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updatePopoverPosition();
    const vv = window.visualViewport;
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    vv?.addEventListener('resize', onResizeOrScroll);
    vv?.addEventListener('scroll', onResizeOrScroll);
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      vv?.removeEventListener('resize', onResizeOrScroll);
      vv?.removeEventListener('scroll', onResizeOrScroll);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, updatePopoverPosition]);

  const busyCountByProvider = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of activeRequests) {
      map.set(r.providerId, (map.get(r.providerId) ?? 0) + 1);
    }
    return map;
  }, [activeRequests]);

  const allEntries = useMemo(
    () =>
      buildSearchableModelList(
        providers,
        capabilityCache,
        favoriteModelKeys,
        recentModels,
        '',
        'all',
      ),
    [providers, capabilityCache, favoriteModelKeys, recentModels],
  );

  const counts = useMemo(() => {
    let fav = 0;
    let rec = 0;
    let think = 0;
    for (const e of allEntries) {
      if (e.isFavorite) fav += 1;
      if (e.recentIndex !== -1) rec += 1;
      if (e.capability.supportsThinking === true) think += 1;
    }
    return { all: allEntries.length, favorites: fav, recent: rec, thinking: think };
  }, [allEntries]);

  const filteredEntries = useMemo(
    () =>
      buildSearchableModelList(
        providers,
        capabilityCache,
        favoriteModelKeys,
        recentModels,
        query,
        tab,
      ),
    [providers, capabilityCache, favoriteModelKeys, recentModels, query, tab],
  );

  // Group by provider when browsing 'all' without search query; flat ranked list when searching or viewing recents/favorites
  const groupedByProvider = useMemo(() => {
    if (query.trim() || tab === 'recent' || tab === 'favorites') return null;
    const groups: { provider: ProviderConfig; entries: typeof filteredEntries }[] = [];
    const byId = new Map<string, typeof filteredEntries>();
    for (const entry of filteredEntries) {
      const list = byId.get(entry.provider.id) ?? [];
      list.push(entry);
      byId.set(entry.provider.id, list);
    }
    for (const p of providers) {
      const list = byId.get(p.id);
      if (list && list.length > 0) {
        groups.push({ provider: p, entries: list });
      }
    }
    return groups;
  }, [filteredEntries, providers, query, tab]);

  const selectedKey = makeModelKey(selectedProvider?.id ?? '', selectedModel);
  const selectedCap = allEntries.find((e) => e.key === selectedKey)?.capability;

  const handleRefresh = async (e: React.MouseEvent, providerId: string) => {
    e.stopPropagation();
    if (!onRefreshProviderModels || refreshingId) return;
    const hard = e.ctrlKey || e.metaKey;
    setRefreshingId(providerId);
    try {
      await onRefreshProviderModels(providerId, { hard });
    } finally {
      setRefreshingId(null);
    }
  };

  const renderEntryRow = (entry: (typeof filteredEntries)[number], showProviderName: boolean) => {
    const isSelected =
      entry.provider.id === selectedProvider?.id && entry.modelId === selectedModel;
    const busyCount = busyCountByProvider.get(entry.provider.id) ?? 0;
    const limit = entry.provider.allowParallel ? Math.max(1, entry.provider.maxConcurrent) : 1;
    const isProviderBusy = busyCount >= limit;

    return (
      <div
        key={entry.key}
        onClick={() => {
          onSelectProviderAndModel(entry.provider.id, entry.modelId);
          setOpen(false);
        }}
        role="option"
        aria-selected={isSelected}
        className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
          isSelected
            ? 'mwai-accent-soft'
            : 'hover:bg-slate-100/90 dark:hover:bg-slate-800/75 text-slate-800 dark:text-slate-200'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-medium font-mono truncate">{entry.modelId}</span>
            {entry.capability.supportsThinking === true && (
              <span
                title={
                  entry.capability.source === 'observed'
                    ? 'Подтверждена поддержка размышлений (по ответу модели)'
                    : entry.capability.source === 'api_metadata'
                      ? 'Поддержка размышлений (из метаданных API)'
                      : 'Поддерживает размышления'
                }
                className="shrink-0 inline-flex items-center text-[var(--mwai-accent-text)]"
              >
                <Brain className="w-3 h-3" />
              </span>
            )}
          </div>
          {showProviderName && (
            <div className="flex items-center gap-1.5 text-[0.625rem] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {entry.provider.isOnline ? (
                <Cloud className="w-2.5 h-2.5 shrink-0" />
              ) : (
                <Cpu className="w-2.5 h-2.5 shrink-0" />
              )}
              <span className="truncate">{entry.provider.name}</span>
              {isProviderBusy && (
                <span className="text-amber-500 shrink-0 tabular-nums">
                  · {busyCount}/{limit}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title={entry.isFavorite ? 'Убрать из избранного' : 'В избранное'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavoriteModel(entry.provider.id, entry.modelId);
            }}
            className={`p-1 rounded transition-colors ${
              entry.isFavorite
                ? 'text-amber-400 hover:text-amber-300'
                : 'text-slate-400 opacity-50 group-hover:opacity-100 hover:text-amber-400'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${entry.isFavorite ? 'fill-current' : ''}`} />
          </button>
          {isSelected && <Check className="w-3.5 h-3.5 mwai-accent-text" />}
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative min-w-0 max-w-full shrink">
      <button
        ref={triggerRef}
        type="button"
        data-testid="model-provider-picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-w-0 max-w-full overflow-hidden items-center gap-1.5 px-2 py-1 rounded-lg border text-xs transition-colors ${
          showProviderInline ? 'max-w-[290px]' : 'max-w-[210px]'
        } ${
          open
            ? 'bg-white/95 dark:bg-slate-900/95 border-[var(--mwai-accent)] text-slate-900 dark:text-slate-100 shadow-sm'
            : 'bg-white/80 dark:bg-slate-900/80 border-slate-300/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:border-[var(--mwai-accent)]'
        }`}
        title={`${selectedProvider?.name ?? 'Провайдер'} · ${selectedModel}`}
      >
        {selectedProvider?.isOnline ? (
          <Cloud className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        ) : (
          <Cpu className="w-3.5 h-3.5 shrink-0 mwai-accent-text" />
        )}
        <span className="truncate font-medium font-mono">{selectedModel || 'Выбрать модель'}</span>
        {showProviderInline && selectedProvider?.name && (
          <>
            <span className="shrink-0 text-slate-400 dark:text-slate-500">·</span>
            <span className="truncate text-[0.6875rem] text-slate-500 dark:text-slate-400 max-w-[105px]">
              {selectedProvider.name}
            </span>
          </>
        )}
        {selectedCap?.supportsThinking === true && showProviderInline && (
          <Brain className="w-3 h-3 shrink-0 mwai-accent-text" />
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--mwai-accent-text)]' : ''
          }`}
        />
      </button>

      {rendered &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Выбор провайдера и модели"
            data-testid="model-provider-picker-popover"
            style={{
              top: popoverCoords ? `${popoverCoords.top}px` : '-9999px',
              left: popoverCoords ? `${popoverCoords.left}px` : '-9999px',
              width: popoverCoords ? `${popoverCoords.width}px` : 'min(92vw, 420px)',
              maxHeight: popoverCoords ? `${popoverCoords.maxHeight}px` : '410px',
            }}
            className={`fixed z-[9995] flex flex-col rounded-xl border border-slate-300/95 dark:border-slate-700/95 bg-[#f6f8fc] dark:bg-[#0b1220] shadow-2xl shadow-slate-950/40 overflow-hidden ${
              popoverCoords?.placement === 'bottom'
                ? open
                  ? 'mwai-anim-pop-down-in'
                  : 'mwai-anim-pop-down-out pointer-events-none'
                : open
                  ? 'mwai-anim-pop-up-in'
                  : 'mwai-anim-pop-up-out pointer-events-none'
            }`}
          >
            {/* Search input */}
            <div className="shrink-0 p-2.5 border-b border-slate-200/80 dark:border-slate-800/90 space-y-2">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="model-picker-search"
                placeholder="Поиск модели или провайдера..."
                className="w-full pl-8 pr-7 py-1.5 rounded-lg text-xs bg-slate-100/90 dark:bg-slate-900/90 border border-slate-300/80 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--mwai-accent)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={() => setQuery('')}
                  className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter tabs */}
            <div className="flex items-center gap-1 text-[0.6875rem] overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Все', count: counts.all },
                  { id: 'favorites', label: 'Избранные', count: counts.favorites, icon: Star },
                  { id: 'recent', label: 'Недавние', count: counts.recent, icon: Clock },
                  { id: 'thinking', label: 'Думающие', count: counts.thinking, icon: Brain },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                const Icon = 'icon' in item ? item.icon : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`model-picker-tab-${item.id}`}
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md whitespace-nowrap transition-colors ${
                      active
                        ? 'mwai-accent-soft font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    {Icon && <Icon className="w-3 h-3" />}
                    <span>{item.label}</span>
                    <span className="opacity-65 tabular-nums">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Model list */}
          <div
            style={{
              maxHeight: popoverCoords
                ? `${Math.max(88, popoverCoords.maxHeight - 96)}px`
                : '300px',
            }}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 space-y-1.5"
          >
            {filteredEntries.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {tab === 'favorites'
                  ? 'Нет избранных моделей — нажмите ★ рядом с нужной моделью.'
                  : tab === 'recent'
                    ? 'Недавних моделей пока нет — они появятся после выбора или отправки.'
                    : 'Ничего не найдено по вашему запросу.'}
              </div>
            ) : groupedByProvider ? (
              groupedByProvider.map(({ provider, entries }) => {
                const busyCount = busyCountByProvider.get(provider.id) ?? 0;
                const limit = provider.allowParallel ? Math.max(1, provider.maxConcurrent) : 1;
                return (
                  <div key={provider.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 px-2 py-1 text-[0.625rem] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {provider.isOnline ? (
                          <Cloud className="w-3 h-3 shrink-0" />
                        ) : (
                          <Cpu className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">{provider.name}</span>
                        {busyCount > 0 && (
                          <span className="text-amber-500 tabular-nums shrink-0">
                            {busyCount}/{limit}
                          </span>
                        )}
                      </div>
                      {onRefreshProviderModels && (
                        <button
                          type="button"
                          title={`Обновить модели ${provider.name} (Ctrl+ЛКМ — полный сброс кэша)`}
                          onClick={(e) => void handleRefresh(e, provider.id)}
                          className="p-0.5 rounded hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              refreshingId === provider.id ? 'animate-spin' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>
                    {entries.map((entry) => renderEntryRow(entry, false))}
                  </div>
                );
              })
            ) : (
              <div className="space-y-0.5">
                {filteredEntries.map((entry) => renderEntryRow(entry, true))}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
