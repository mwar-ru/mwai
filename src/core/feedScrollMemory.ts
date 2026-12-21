export const FEED_SCROLL_STORAGE_KEY = 'mwai_feed_scroll_v1';
const MAX_STORED_SCOPES = 160;

export interface SavedFeedScrollPosition {
  scrollTop: number;
  atBottom: boolean;
  anchorMessageId?: string;
  anchorOffsetPx?: number;
  updatedAt: number;
}

export type FeedScrollMap = Record<string, SavedFeedScrollPosition>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildFeedScopeKey(mode: 'chat' | 'agent', id: string): string {
  return `${mode}:${id.trim() || 'default'}`;
}

export function loadFeedScrollMap(storage: StorageLike | null = defaultStorage()): FeedScrollMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(FEED_SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: FeedScrollMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const rec = val as Partial<SavedFeedScrollPosition>;
      const scrollTop = typeof rec.scrollTop === 'number' && Number.isFinite(rec.scrollTop) ? Math.max(0, rec.scrollTop) : 0;
      const atBottom = Boolean(rec.atBottom);
      const updatedAt = typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0;
      out[key] = {
        scrollTop,
        atBottom,
        ...(typeof rec.anchorMessageId === 'string' && rec.anchorMessageId ? { anchorMessageId: rec.anchorMessageId } : {}),
        ...(typeof rec.anchorOffsetPx === 'number' && Number.isFinite(rec.anchorOffsetPx)
          ? { anchorOffsetPx: rec.anchorOffsetPx }
          : {}),
        updatedAt,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function pruneFeedScrollMap(map: FeedScrollMap, maxEntries = MAX_STORED_SCOPES): FeedScrollMap {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return map;
  entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  return Object.fromEntries(entries.slice(0, maxEntries));
}

export function saveFeedScrollPosition(
  scopeKey: string,
  position: Omit<SavedFeedScrollPosition, 'updatedAt'> & { updatedAt?: number },
  storage: StorageLike | null = defaultStorage(),
): FeedScrollMap {
  const key = scopeKey.trim();
  if (!key) return {};
  const map = loadFeedScrollMap(storage);
  map[key] = {
    scrollTop: Math.max(0, Math.round(position.scrollTop)),
    atBottom: Boolean(position.atBottom),
    ...(position.anchorMessageId ? { anchorMessageId: position.anchorMessageId } : {}),
    ...(typeof position.anchorOffsetPx === 'number' && Number.isFinite(position.anchorOffsetPx)
      ? { anchorOffsetPx: Math.round(position.anchorOffsetPx) }
      : {}),
    updatedAt: position.updatedAt ?? Date.now(),
  };
  const pruned = pruneFeedScrollMap(map);
  if (storage) {
    try {
      storage.setItem(FEED_SCROLL_STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      // ignore storage quota errors
    }
  }
  return pruned;
}

export function getFeedScrollPosition(
  scopeKey: string,
  storage: StorageLike | null = defaultStorage(),
): SavedFeedScrollPosition | null {
  const key = scopeKey.trim();
  if (!key) return null;
  const map = loadFeedScrollMap(storage);
  return map[key] ?? null;
}

/**
 * Computes the best target `scrollTop` for restoring a feed's scroll state.
 * - If `saved` is null or `saved.atBottom` is true -> scrolls to the bottom (`maxScrollTop`).
 * - If an anchor message element exists with a measured `anchorTopPx` -> aligns to `anchorTopPx - anchorOffsetPx`.
 * - Otherwise clamps `saved.scrollTop` to `[0, maxScrollTop]`.
 */
export function resolveRestoredScrollTop(params: {
  saved: SavedFeedScrollPosition | null;
  scrollHeight: number;
  clientHeight: number;
  anchorTopPx?: number | null;
}): { scrollTop: number; pinnedToBottom: boolean } {
  const maxScrollTop = Math.max(0, params.scrollHeight - params.clientHeight);
  if (!params.saved || params.saved.atBottom) {
    return { scrollTop: maxScrollTop, pinnedToBottom: true };
  }
  let targetTop = params.saved.scrollTop;
  if (
    typeof params.anchorTopPx === 'number' &&
    Number.isFinite(params.anchorTopPx) &&
    typeof params.saved.anchorOffsetPx === 'number' &&
    Number.isFinite(params.saved.anchorOffsetPx)
  ) {
    targetTop = params.anchorTopPx - params.saved.anchorOffsetPx;
  }
  const clamped = Math.max(0, Math.min(maxScrollTop, targetTop));
  const pinnedToBottom = maxScrollTop - clamped <= 24;
  return { scrollTop: clamped, pinnedToBottom };
}
