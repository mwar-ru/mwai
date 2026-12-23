import type {
  ModelCapabilityRecord,
  ProviderConfig,
  ReasoningEffort,
  RecentModelEntry,
} from '../types/mwai';
import type { DiscoveredModelMeta } from './llmClient';

export const MODEL_CAPABILITIES_STORAGE_KEY = 'mwai_model_capabilities_v1';
export const RECENT_MODELS_STORAGE_KEY = 'mwai_recent_models_v1';
export const FAVORITE_MODELS_STORAGE_KEY = 'mwai_favorite_models_v1';
export const DEFAULT_MODEL_STORAGE_KEY = 'mwai_default_model_v1';

export interface DefaultModelRef {
  providerId: string;
  modelId: string;
}

export const ALL_REASONING_EFFORTS: ReasoningEffort[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];

export const REASONING_EFFORT_LABELS: Record<ReasoningEffort, string> = {
  none: 'Выкл',
  minimal: 'Мин',
  low: 'Низкий',
  medium: 'Средний',
  high: 'Высокий',
  xhigh: 'Макс',
};

export function makeModelKey(providerId: string, modelId: string): string {
  return `${providerId}::${modelId}`;
}

export function normalizeReasoningLevels(levels?: string[] | null): ReasoningEffort[] {
  if (!levels || levels.length === 0) return [];
  const validSet = new Set<string>(ALL_REASONING_EFFORTS);
  const out: ReasoningEffort[] = [];
  for (const raw of levels) {
    const clean = raw.trim().toLowerCase();
    if (validSet.has(clean) && !out.includes(clean as ReasoningEffort)) {
      out.push(clean as ReasoningEffort);
    }
  }
  return out;
}

/**
 * Infers thinking capability & supported effort levels from well-known model families
 * when explicit API metadata or runtime observations are not yet available.
 */
export function inferModelCapabilityHeuristic(
  providerId: string,
  modelId: string,
  provider?: Pick<ProviderConfig, 'baseUrl' | 'reasoningEfforts'>,
): ModelCapabilityRecord {
  const lower = modelId.toLowerCase();
  const now = new Date().toISOString();
  const key = makeModelKey(providerId, modelId);

  // Explicit non-thinking / embedding / audio / image / classic chat models
  const isKnownNonThinking =
    /embedding|whisper|tts|dall-e|imagen|moderation|rerank/i.test(lower) ||
    /(^|\/)(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-3\.5|chatgpt-4o)/i.test(lower) ||
    /(^|\/)(qwen2\.5|qwen2-|llama-?3(?:\.[0-3])?(?!.*think)|gemma-?[23](?!.*think)|mistral-7b|mixtral|codestral|devstral|phi-3|starcoder|command-r)/i.test(
      lower,
    ) ||
    (/(^|\/)(gemini-1\.5|gemini-2\.0-flash)/i.test(lower) && !lower.includes('thinking')) ||
    /(^|\/)(claude-3-5|claude-3\.5|claude-3-haiku|claude-3-opus|claude-3-sonnet)/i.test(lower) ||
    (/(^|\/)deepseek-(chat|coder|v3)(?!(\.1|\.2|.*reason|.*think))/i.test(lower));

  if (isKnownNonThinking) {
    return {
      key,
      providerId,
      modelId,
      supportsThinking: false,
      supportedLevels: ['none'],
      source: 'heuristic',
      updatedAt: now,
    };
  }

  // Always-reasoning families (cannot usually be turned off with 'none')
  if (/(^|\/)(o1|o3|o4-mini)\b/i.test(lower)) {
    return {
      key,
      providerId,
      modelId,
      supportsThinking: true,
      supportedLevels: ['low', 'medium', 'high'],
      source: 'heuristic',
      updatedAt: now,
    };
  }

  if (
    /(deepseek-r1|deepseek-reasoner|qwq|kimi-k2-thinking|glm-z1|marco-o1|skywork-o1|magistral|thinking)/i.test(
      lower,
    )
  ) {
    return {
      key,
      providerId,
      modelId,
      supportsThinking: true,
      supportedLevels: ['low', 'medium', 'high'],
      source: 'heuristic',
      updatedAt: now,
    };
  }

  // Hybrid toggleable thinking families (support 'none' + effort levels)
  if (/gemini-2\.5-pro/i.test(lower)) {
    return {
      key,
      providerId,
      modelId,
      supportsThinking: true,
      supportedLevels: ['low', 'medium', 'high'],
      source: 'heuristic',
      updatedAt: now,
    };
  }

  if (
    /(glimmer|muse-glimmer|gemini-2\.5-flash|gemini-3|qwen3|qwen4|claude-3\.7|claude-sonnet-4|claude-opus-4|claude-haiku-4\.5|gpt-5|gpt-oss|grok-3-mini|grok-4|deepseek-v3\.[12]|cogito|nemotron.*think|phi-4-reasoning)/i.test(
      lower,
    )
  ) {
    const providerLevels = normalizeReasoningLevels(provider?.reasoningEfforts);
    const levels: ReasoningEffort[] =
      /(glimmer|muse-glimmer)/i.test(lower)
        ? ['none', 'low', 'medium', 'high']
        : providerLevels.length > 1
          ? providerLevels
          : ['none', 'low', 'medium', 'high'];
    return {
      key,
      providerId,
      modelId,
      supportsThinking: true,
      supportedLevels: levels,
      source: 'heuristic',
      updatedAt: now,
    };
  }

  // Unknown custom / local model: mark supportsThinking = null (auto-detect on first response)
  // while still letting the user pass effort if desired or keeping standard toggleable options.
  const providerLevels = normalizeReasoningLevels(provider?.reasoningEfforts);
  return {
    key,
    providerId,
    modelId,
    supportsThinking: null,
    supportedLevels:
      providerLevels.length > 0 ? providerLevels : ['none', 'low', 'medium', 'high'],
    source: 'heuristic',
    updatedAt: now,
  };
}

/**
 * Merges discovered API metadata from /models or /props into the persistent capability cache.
 * - Soft mode (default, `preserveExisting: true`): keeps all existing cached records untouched
 *   (only backfilling `contextLength` if missing) and adds records only for newly discovered models.
 * - Hard mode (`preserveExisting: false`): rebuilds metadata from API discovery while still
 *   respecting explicit `api_metadata` values.
 */
export function mergeDiscoveredCapabilities(
  existing: Record<string, ModelCapabilityRecord>,
  providerId: string,
  details: DiscoveredModelMeta[],
  provider?: Pick<ProviderConfig, 'baseUrl' | 'reasoningEfforts'>,
  options?: { preserveExisting?: boolean },
): Record<string, ModelCapabilityRecord> {
  if (!details || details.length === 0) return existing;
  const preserveExisting = options?.preserveExisting ?? true;
  const next = { ...existing };
  const now = new Date().toISOString();

  for (const meta of details) {
    const key = makeModelKey(providerId, meta.id);
    const prev = next[key];

    if (prev && preserveExisting) {
      if (meta.context_length && !prev.contextLength) {
        next[key] = {
          ...prev,
          contextLength: meta.context_length,
          updatedAt: now,
        };
      }
      continue;
    }

    if (typeof meta.supports_thinking === 'boolean') {
      const apiLevels = normalizeReasoningLevels(meta.supported_levels);
      const fallbackLevels: ReasoningEffort[] = meta.supports_thinking
        ? ['none', 'low', 'medium', 'high']
        : ['none'];

      // If runtime previously observed real thinking tokens/tags, keep supportsThinking=true
      const observedThinking =
        preserveExisting && prev?.source === 'observed' && prev.supportsThinking === true;
      const supportsThinking = observedThinking ? true : meta.supports_thinking;
      const supportedLevels: ReasoningEffort[] =
        apiLevels.length > 0
          ? supportsThinking && !apiLevels.some((l) => l !== 'none')
            ? ['none', 'low', 'medium', 'high']
            : apiLevels
          : prev?.supportedLevels.length && observedThinking
            ? prev.supportedLevels
            : fallbackLevels;

      next[key] = {
        key,
        providerId,
        modelId: meta.id,
        supportsThinking,
        supportedLevels,
        source: observedThinking ? 'observed' : 'api_metadata',
        contextLength: meta.context_length ?? prev?.contextLength,
        updatedAt: now,
      };
    } else if (!prev) {
      const inferred = inferModelCapabilityHeuristic(providerId, meta.id, provider);
      next[key] = {
        ...inferred,
        contextLength: meta.context_length ?? inferred.contextLength,
      };
    } else if (meta.context_length && meta.context_length !== prev.contextLength) {
      next[key] = {
        ...prev,
        contextLength: meta.context_length,
        updatedAt: now,
      };
    }
  }

  return next;
}

/**
 * Removes cached capabilities for a provider:
 * - When `keepModelIds` is omitted: clears ALL cached entries for `providerId` (hard reload / delete provider).
 * - When `keepModelIds` is provided: removes only entries for models that disappeared (soft reload).
 */
export function pruneProviderCapabilities(
  existing: Record<string, ModelCapabilityRecord>,
  providerId: string,
  keepModelIds?: string[],
): Record<string, ModelCapabilityRecord> {
  const prefix = `${providerId}::`;
  const keepSet = keepModelIds ? new Set(keepModelIds) : null;
  let changed = false;
  const next: Record<string, ModelCapabilityRecord> = {};

  for (const [key, value] of Object.entries(existing)) {
    if (!key.startsWith(prefix)) {
      next[key] = value;
      continue;
    }
    if (!keepSet) {
      changed = true;
      continue;
    }
    const modelId = value?.modelId ?? key.slice(prefix.length);
    if (keepSet.has(modelId)) {
      next[key] = value;
    } else {
      changed = true;
    }
  }

  return changed ? next : existing;
}

/**
 * Learns or updates a model's thinking capability directly from a real model response.
 * - If reasoning text or reasoningTokens > 0 was returned => marks supportsThinking = true.
 * - If requestedEffort !== 'none' and the response finished cleanly with NO reasoning text
 *   and NO reasoningTokens, and capability was unknown (`null`), marks supportsThinking = false.
 */
export function learnCapabilityFromResponse(
  existing: Record<string, ModelCapabilityRecord>,
  input: {
    providerId: string;
    modelId: string;
    requestedEffort: ReasoningEffort;
    observedThinkingText?: string;
    observedReasoningTokens?: number;
    status: 'done' | 'stopped' | 'error';
  },
): Record<string, ModelCapabilityRecord> {
  if (input.status === 'error') return existing;

  const key = makeModelKey(input.providerId, input.modelId);
  const prev = existing[key];
  const now = new Date().toISOString();
  const hasThinkingEvidence =
    Boolean(input.observedThinkingText && input.observedThinkingText.trim().length > 0) ||
    (typeof input.observedReasoningTokens === 'number' && input.observedReasoningTokens > 0);

  if (hasThinkingEvidence) {
    const baseLevels =
      prev?.supportedLevels && prev.supportedLevels.some((l) => l !== 'none')
        ? prev.supportedLevels
        : (['none', 'low', 'medium', 'high'] as ReasoningEffort[]);
    const levels: ReasoningEffort[] =
      input.requestedEffort !== 'none' && !baseLevels.includes(input.requestedEffort)
        ? [...baseLevels, input.requestedEffort]
        : baseLevels;

    // If model thought even when requestedEffort === 'none', it might be always-thinking,
    // keep 'none' only if previously present from hybrid family.
    if (
      prev?.source === 'observed' &&
      prev.supportsThinking === true &&
      prev.supportedLevels.join(',') === levels.join(',')
    ) {
      return existing;
    }

    return {
      ...existing,
      [key]: {
        key,
        providerId: input.providerId,
        modelId: input.modelId,
        supportsThinking: true,
        supportedLevels: levels,
        source: 'observed',
        contextLength: prev?.contextLength,
        updatedAt: now,
      },
    };
  }

  // No reasoning evidence on a completed response where thinking was explicitly requested
  if (
    input.status === 'done' &&
    input.requestedEffort !== 'none' &&
    (!prev || prev.supportsThinking === null || prev.source === 'heuristic')
  ) {
    return {
      ...existing,
      [key]: {
        key,
        providerId: input.providerId,
        modelId: input.modelId,
        supportsThinking: false,
        supportedLevels: ['none'],
        source: 'observed',
        contextLength: prev?.contextLength,
        updatedAt: now,
      },
    };
  }

  return existing;
}

export function resolveModelCapability(
  cache: Record<string, ModelCapabilityRecord>,
  provider: Pick<ProviderConfig, 'id' | 'baseUrl' | 'reasoningEfforts'>,
  modelId: string,
): ModelCapabilityRecord {
  const key = makeModelKey(provider.id, modelId);
  const cached = cache[key];
  if (cached) return cached;
  return inferModelCapabilityHeuristic(provider.id, modelId, provider);
}

/**
 * Picks the middle thinking level from a supported levels list.
 * Prefers non-'none' levels when available:
 * - ['low', 'high', 'xhigh'] -> 'high'
 * - ['low', 'high'] -> 'high'
 * - ['none', 'low', 'medium', 'high'] -> 'medium'
 * - ['none'] -> 'none'
 */
export function pickMiddleReasoningEffort(levels: ReasoningEffort[]): ReasoningEffort {
  const ordered = normalizeReasoningLevels(levels).sort(
    (a, b) => ALL_REASONING_EFFORTS.indexOf(a) - ALL_REASONING_EFFORTS.indexOf(b),
  );
  if (ordered.length === 0) return 'medium';
  const nonNone = ordered.filter((l) => l !== 'none');
  const pool = nonNone.length > 0 ? nonNone : ordered;
  return pool[Math.floor(pool.length / 2)];
}

/**
 * Extracts supported `reasoning_effort` levels reported by a provider/template error, e.g.:
 * `reasoning_effort "medium" is not supported by the chat template, supported levels: low, high, xhigh`
 */
export function parseSupportedReasoningLevelsFromError(
  errorText?: string | null,
): ReasoningEffort[] | null {
  if (!errorText || !/reasoning[_\s-]?effort/i.test(errorText)) {
    return null;
  }

  const listMatch = errorText.match(
    /(?:supported\s+(?:levels?|values?|efforts?)|allowed\s+(?:levels?|values?|efforts?)|valid\s+(?:levels?|values?|efforts?)|available\s+(?:levels?|values?|efforts?)|must\s+be\s+one\s+of|expected\s+one\s+of|one\s+of)(?:\s+(?:are|is|include))?\s*[:=]?\s*(?:\[|\()?\s*([^\n.;\]\)]+)/i,
  );
  if (!listMatch) return null;

  const rawTokens = listMatch[1]
    .split(/[\s,|\/]+/)
    .map((t) => t.replace(/^["'`\[\(]+|["'`\]\)]+$/g, '').trim().toLowerCase())
    .filter(Boolean);

  const normalized = normalizeReasoningLevels(rawTokens);
  if (normalized.length === 0) return null;

  normalized.sort((a, b) => ALL_REASONING_EFFORTS.indexOf(a) - ALL_REASONING_EFFORTS.indexOf(b));
  return normalized;
}

/**
 * Learns exact supported `reasoning_effort` levels from an API error message,
 * persists them with `source: 'observed'`, and returns the middle fallback effort.
 */
export function learnSupportedReasoningLevelsFromError(
  existing: Record<string, ModelCapabilityRecord>,
  input: {
    providerId: string;
    modelId: string;
    errorText?: string | null;
  },
): {
  nextCache: Record<string, ModelCapabilityRecord>;
  levels: ReasoningEffort[];
  fallbackEffort: ReasoningEffort;
} | null {
  const levels = parseSupportedReasoningLevelsFromError(input.errorText);
  if (!levels || levels.length === 0) return null;

  const key = makeModelKey(input.providerId, input.modelId);
  const prev = existing[key];
  const fallbackEffort = pickMiddleReasoningEffort(levels);
  const now = new Date().toISOString();

  const nextCache: Record<string, ModelCapabilityRecord> = {
    ...existing,
    [key]: {
      key,
      providerId: input.providerId,
      modelId: input.modelId,
      supportsThinking: levels.some((l) => l !== 'none'),
      supportedLevels: levels,
      source: 'observed',
      contextLength: prev?.contextLength,
      updatedAt: now,
    },
  };

  return { nextCache, levels, fallbackEffort };
}

/**
 * Ensures the currently selected reasoning effort is valid for the active model's capability.
 */
export function clampReasoningEffortForModel(
  current: ReasoningEffort,
  capability: ModelCapabilityRecord,
): ReasoningEffort {
  if (capability.supportsThinking === false) return 'none';
  const levels = capability.supportedLevels;
  if (levels.length === 0) return current;
  if (levels.includes(current)) return current;
  return pickMiddleReasoningEffort(levels);
}

export function recordRecentModel(
  recents: RecentModelEntry[],
  providerId: string,
  modelId: string,
  maxItems = 12,
): RecentModelEntry[] {
  const cleanProvider = providerId.trim();
  const cleanModel = modelId.trim();
  if (!cleanProvider || !cleanModel) return recents;
  const now = new Date().toISOString();
  const filtered = recents.filter(
    (entry) => !(entry.providerId === cleanProvider && entry.modelId === cleanModel),
  );
  return [{ providerId: cleanProvider, modelId: cleanModel, usedAt: now }, ...filtered].slice(
    0,
    maxItems,
  );
}

export function toggleFavoriteModelKey(favorites: string[], providerId: string, modelId: string): string[] {
  const key = makeModelKey(providerId, modelId);
  if (favorites.includes(key)) {
    return favorites.filter((item) => item !== key);
  }
  return [key, ...favorites];
}

export interface SearchableModelEntry {
  key: string;
  provider: ProviderConfig;
  modelId: string;
  isFavorite: boolean;
  recentIndex: number; // -1 if not recent
  capability: ModelCapabilityRecord;
  score: number;
}

export type PickerFilterTab = 'all' | 'favorites' | 'recent' | 'thinking';

export function buildSearchableModelList(
  providers: ProviderConfig[],
  capabilityCache: Record<string, ModelCapabilityRecord>,
  favoriteKeys: string[],
  recents: RecentModelEntry[],
  query: string,
  filterTab: PickerFilterTab = 'all',
): SearchableModelEntry[] {
  const favSet = new Set(favoriteKeys);
  const recentIndexMap = new Map<string, number>();
  recents.forEach((r, idx) => {
    recentIndexMap.set(makeModelKey(r.providerId, r.modelId), idx);
  });

  const q = query.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const entries: SearchableModelEntry[] = [];

  for (const provider of providers) {
    const providerFavs = new Set(provider.favoriteModels ?? []);
    const seen = new Set<string>();
    for (const modelId of provider.models) {
      if (!modelId || seen.has(modelId)) continue;
      seen.add(modelId);
      const key = makeModelKey(provider.id, modelId);
      const isFavorite = favSet.has(key) || providerFavs.has(modelId);
      const recentIndex = recentIndexMap.has(key) ? recentIndexMap.get(key)! : -1;
      const capability = resolveModelCapability(capabilityCache, provider, modelId);

      if (filterTab === 'favorites' && !isFavorite) continue;
      if (filterTab === 'recent' && recentIndex === -1) continue;
      if (filterTab === 'thinking' && capability.supportsThinking !== true) continue;

      let score = 0;
      if (tokens.length > 0) {
        const hayModel = modelId.toLowerCase();
        const hayProvider = provider.name.toLowerCase();
        const hayUrl = provider.baseUrl.toLowerCase();
        const combined = `${hayModel} ${hayProvider} ${hayUrl}`;
        if (!tokens.every((t) => combined.includes(t))) {
          continue;
        }
        if (hayModel === q) score += 100;
        else if (hayModel.startsWith(q)) score += 60;
        else if (hayModel.includes(q)) score += 35;
        if (hayProvider.includes(q)) score += 20;
      }

      if (isFavorite) score += 15;
      if (recentIndex !== -1) score += Math.max(1, 12 - recentIndex);
      if (provider.status === 'ok') score += 3;

      entries.push({
        key,
        provider,
        modelId,
        isFavorite,
        recentIndex,
        capability,
        score,
      });
    }
  }

  entries.sort((a, b) => {
    if (filterTab === 'recent') {
      return a.recentIndex - b.recentIndex;
    }
    if (tokens.length > 0 && b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    if (a.recentIndex !== b.recentIndex) {
      if (a.recentIndex === -1) return 1;
      if (b.recentIndex === -1) return -1;
      return a.recentIndex - b.recentIndex;
    }
    const provCmp = a.provider.name.localeCompare(b.provider.name);
    if (provCmp !== 0) return provCmp;
    return a.modelId.localeCompare(b.modelId);
  });

  return entries;
}

export function loadCapabilityCache(): Record<string, ModelCapabilityRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MODEL_CAPABILITIES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ModelCapabilityRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCapabilityCache(cache: Record<string, ModelCapabilityRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODEL_CAPABILITIES_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

export function loadRecentModels(): RecentModelEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_MODELS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentModelEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentModels(recents: RecentModelEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_MODELS_STORAGE_KEY, JSON.stringify(recents));
  } catch {
    // ignore
  }
}

export function loadFavoriteModelKeys(seedProviders: ProviderConfig[]): string[] {
  const defaults: string[] = [];
  for (const p of seedProviders) {
    for (const m of p.favoriteModels ?? []) {
      const k = makeModelKey(p.id, m);
      if (!defaults.includes(k)) defaults.push(k);
    }
  }
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(FAVORITE_MODELS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : defaults;
  } catch {
    return defaults;
  }
}

export function saveFavoriteModelKeys(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAVORITE_MODELS_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

export function isDefaultModel(
  ref: DefaultModelRef | null | undefined,
  providerId: string,
  modelId: string,
): boolean {
  if (!ref) return false;
  return ref.providerId === providerId && ref.modelId === modelId;
}

export function toggleDefaultModel(
  current: DefaultModelRef | null | undefined,
  providerId: string,
  modelId: string,
): DefaultModelRef | null {
  const cleanProv = providerId.trim();
  const cleanModel = modelId.trim();
  if (!cleanProv || !cleanModel) return current ?? null;
  if (current && current.providerId === cleanProv && current.modelId === cleanModel) {
    return null;
  }
  return { providerId: cleanProv, modelId: cleanModel };
}

export function resolveDefaultModel(
  ref: DefaultModelRef | null | undefined,
  providers: ProviderConfig[],
): { provider: ProviderConfig; modelId: string } | null {
  if (!ref || !ref.providerId.trim() || !ref.modelId.trim()) return null;
  const prov = providers.find((p) => p.id === ref.providerId);
  if (!prov) return null;
  const modelId = ref.modelId.trim();
  if (Array.isArray(prov.models) && prov.models.length > 0 && !prov.models.includes(modelId)) {
    return null;
  }
  return { provider: prov, modelId };
}

export function loadDefaultModel(): DefaultModelRef | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEFAULT_MODEL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DefaultModelRef>;
    if (
      parsed &&
      typeof parsed.providerId === 'string' &&
      parsed.providerId.trim() &&
      typeof parsed.modelId === 'string' &&
      parsed.modelId.trim()
    ) {
      return {
        providerId: parsed.providerId.trim(),
        modelId: parsed.modelId.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveDefaultModel(ref: DefaultModelRef | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!ref || !ref.providerId.trim() || !ref.modelId.trim()) {
      window.localStorage.removeItem(DEFAULT_MODEL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        DEFAULT_MODEL_STORAGE_KEY,
        JSON.stringify({ providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }),
      );
    }
  } catch {
    // ignore
  }
}

