import type { AppMode } from '../types/mwai';

export const UNREAD_SCOPES_STORAGE_KEY = 'mwai_unread_scopes_v1';
export const LAST_REPLY_AT_STORAGE_KEY = 'mwai_last_reply_at_v1';

export interface ScopeUnreadEntry {
  count: number;
  hasError: boolean;
  lastEventAt: string;
}

export type ScopeUnreadMap = Record<string, ScopeUnreadEntry>;
export type ScopeLastReplyMap = Record<string, string>;

export function makeScopeActivityKey(scopeType: AppMode, scopeId: string): string {
  return `${scopeType}:${scopeId}`;
}

export function markScopeUnread(
  prev: ScopeUnreadMap,
  scopeType: AppMode,
  scopeId: string,
  kind: 'result' | 'error',
  nowIso = new Date().toISOString(),
): ScopeUnreadMap {
  if (!scopeId) return prev;
  const key = makeScopeActivityKey(scopeType, scopeId);
  const existing = prev[key];
  return {
    ...prev,
    [key]: {
      count: (existing?.count ?? 0) + 1,
      hasError: Boolean(existing?.hasError || kind === 'error'),
      lastEventAt: nowIso,
    },
  };
}

export function clearScopeUnread(
  prev: ScopeUnreadMap,
  scopeType: AppMode,
  scopeId: string,
): ScopeUnreadMap {
  const key = makeScopeActivityKey(scopeType, scopeId);
  if (!(key in prev)) return prev;
  const next = { ...prev };
  delete next[key];
  return next;
}

export function summarizeUnreadCounts(
  unreadMap: ScopeUnreadMap,
  scopeType: AppMode,
  scopeIds: string[],
): { totalCount: number; unreadScopes: number; hasError: boolean } {
  let totalCount = 0;
  let unreadScopes = 0;
  let hasError = false;
  for (const id of scopeIds) {
    const entry = unreadMap[makeScopeActivityKey(scopeType, id)];
    if (!entry || entry.count <= 0) continue;
    totalCount += entry.count;
    unreadScopes += 1;
    if (entry.hasError) hasError = true;
  }
  return { totalCount, unreadScopes, hasError };
}

/**
 * Aggregates unread activity across both chats and agent projects, returning
 * the number of distinct conversations (`unreadScopes`) with unread AI replies.
 */
export function summarizeAllUnreadScopes(
  unreadMap: ScopeUnreadMap,
  chatIds: string[],
  projectIds: string[],
): { totalCount: number; unreadScopes: number; hasError: boolean } {
  const chats = summarizeUnreadCounts(unreadMap, 'chat', chatIds);
  const projects = summarizeUnreadCounts(unreadMap, 'agent', projectIds);
  return {
    totalCount: chats.totalCount + projects.totalCount,
    unreadScopes: chats.unreadScopes + projects.unreadScopes,
    hasError: chats.hasError || projects.hasError,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface FormattedLastReply {
  /** Compact date + time shown in sidebar row (e.g. `23.12 14:25` or legacy `09:41`). */
  short: string;
  /** Full timestamp for title/tooltip (e.g. `23.12.2026 14:25:08`). */
  full: string;
}

/**
 * Formats a chat/project's last reply timestamp compactly with BOTH date and time
 * when an ISO/parseable timestamp is available, while gracefully supporting legacy
 * `HH:MM` strings from older records or seed data.
 */
export function formatLastReplyDateTime(
  rawIso?: string | null,
  fallbackText?: string | null,
  now: Date = new Date(),
): FormattedLastReply | null {
  const candidate = (rawIso ?? '').trim();
  if (candidate) {
    const parsed = new Date(candidate);
    if (!Number.isNaN(parsed.getTime())) {
      const dd = pad2(parsed.getDate());
      const mm = pad2(parsed.getMonth() + 1);
      const yyyy = parsed.getFullYear();
      const hh = pad2(parsed.getHours());
      const min = pad2(parsed.getMinutes());
      const sec = pad2(parsed.getSeconds());
      const sameYear = yyyy === now.getFullYear();
      const short = sameYear ? `${dd}.${mm} ${hh}:${min}` : `${dd}.${mm}.${String(yyyy).slice(-2)} ${hh}:${min}`;
      const full = `${dd}.${mm}.${yyyy} ${hh}:${min}:${sec}`;
      return { short, full };
    }
  }
  const fb = (fallbackText ?? '').trim();
  if (!fb) return null;
  // If fallback itself is ISO, format it too
  if (/^\d{4}-\d{2}-\d{2}T/.test(fb)) {
    return formatLastReplyDateTime(fb, null, now);
  }
  return { short: fb, full: fb };
}

export function loadScopeUnreadMap(): ScopeUnreadMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(UNREAD_SCOPES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveScopeUnreadMap(map: ScopeUnreadMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(UNREAD_SCOPES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function loadScopeLastReplyMap(): ScopeLastReplyMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LAST_REPLY_AT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveScopeLastReplyMap(map: ScopeLastReplyMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LAST_REPLY_AT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}
