import type {
  ModelCapabilityRecord,
  ModelModality,
  ModelModalityOverrides,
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

export function inferModelModalitiesHeuristic(modelId: string): {
  supportsVision: boolean | null;
  supportsAudio: boolean | null;
  supportsVideo: boolean | null;
  supportsPdf: boolean | null;
} {
  const lower = modelId.toLowerCase();

  // Audio-only / embedding / image-gen models
  if (/embedding|rerank|moderation|dall-e|imagen/i.test(lower)) {
    return {
      supportsVision: false,
      supportsAudio: false,
      supportsVideo: false,
      supportsPdf: false,
    };
  }
  if (/whisper|voxtral|ultravox|kimi-audio|audio-flamingo/i.test(lower)) {
    return {
      supportsVision: false,
      supportsAudio: true,
      supportsVideo: false,
      supportsPdf: false,
    };
  }

  // Gemini 1.5 / 2.x / 3.x (excluding embedding/tts/imagen)
  if (/gemini-(1\.5|2\.|3\.|flash|pro|exp)/i.test(lower) && !/tts|embedding|imagen/i.test(lower)) {
    return {
      supportsVision: true,
      supportsAudio: true,
      supportsVideo: true,
      supportsPdf: true,
    };
  }

  // Omni / full multimodal families (local & cloud)
  if (
    /(qwen2\.5-omni|qwen3-omni|gemma-?3n|gemma-?4[-_]?e[24]b|minicpm-?o|phi-4-multimodal|baichuan-omni|gpt-4o-audio|gpt-4o-mini-audio|gpt-audio)/i.test(
      lower,
    )
  ) {
    const hasVideo = /(qwen2\.5-omni|qwen3-omni|minicpm-?o)/i.test(lower);
    return {
      supportsVision: true,
      supportsAudio: true,
      supportsVideo: hasVideo ? true : null,
      supportsPdf: false,
    };
  }

  // Claude 3.5 / 3.7 / 4 (vision + PDF documents)
  if (/claude-(3\.5|3-5|3\.7|3-7|sonnet-4|opus-4|haiku-4|4)/i.test(lower)) {
    return {
      supportsVision: true,
      supportsAudio: false,
      supportsVideo: false,
      supportsPdf: true,
    };
  }

  // GPT-4o / GPT-4.1 / GPT-5 / o3 / o4 (vision + PDF via Responses/Chat file)
  if (/(^|\/)(gpt-4o|chatgpt-4o|gpt-4\.1|gpt-5|o3|o4)\b/i.test(lower)) {
    return {
      supportsVision: true,
      supportsAudio: false,
      supportsVideo: false,
      supportsPdf: true,
    };
  }

  // Vision-focused cloud & local families
  if (
    /(qwen.*-vl|qwen2\.5-vl|qwen3-vl|llava|pixtral|internvl|gemma-?3(?!n)|llama-?3\.2-.*vision|llama-?4|deepseek-vl|mistral-small-3\.1|grok-4|grok-2-vision|vision|vl-)/i.test(
      lower,
    )
  ) {
    return {
      supportsVision: true,
      supportsAudio: false,
      supportsVideo: null,
      supportsPdf: null,
    };
  }

  // Unknown local / custom model: leave null so manual toggles in Settings clearly control them
  return {
    supportsVision: null,
    supportsAudio: null,
    supportsVideo: null,
    supportsPdf: null,
  };
}

/**
 * Infers thinking & multimodal capabilities from well-known model families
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
  const modalities = inferModelModalitiesHeuristic(modelId);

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
      ...modalities,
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
      ...modalities,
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
      ...modalities,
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
      ...modalities,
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
      ...modalities,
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
    ...modalities,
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
    const hasMetaModalities =
      typeof meta.supports_vision === 'boolean' ||
      typeof meta.supports_audio === 'boolean' ||
      typeof meta.supports_video === 'boolean' ||
      typeof meta.supports_pdf === 'boolean' ||
      typeof meta.supports_text === 'boolean';

    const mergeModalities = (base?: ModelCapabilityRecord) => {
      const heuristic = inferModelModalitiesHeuristic(meta.id);
      return {
        supportsVision:
          typeof meta.supports_vision === 'boolean'
            ? meta.supports_vision
            : base?.supportsVision != null
              ? base.supportsVision
              : heuristic.supportsVision,
        supportsAudio:
          typeof meta.supports_audio === 'boolean'
            ? meta.supports_audio
            : base?.supportsAudio != null
              ? base.supportsAudio
              : heuristic.supportsAudio,
        supportsVideo:
          typeof meta.supports_video === 'boolean'
            ? meta.supports_video
            : base?.supportsVideo != null
              ? base.supportsVideo
              : heuristic.supportsVideo,
        supportsPdf:
          typeof meta.supports_pdf === 'boolean'
            ? meta.supports_pdf
            : base?.supportsPdf != null
              ? base.supportsPdf
              : heuristic.supportsPdf,
        supportsText:
          typeof meta.supports_text === 'boolean'
            ? meta.supports_text
            : base?.supportsText != null
              ? base.supportsText
              : undefined,
      };
    };

    const discoveredTtlSec =
      typeof meta.ttl_sec === 'number' && Number.isFinite(meta.ttl_sec) && meta.ttl_sec > 0
        ? Math.round(meta.ttl_sec)
        : undefined;

    if (prev && preserveExisting) {
      const needsCtx = Boolean(meta.context_length && !prev.contextLength);
      const needsTtl = Boolean(discoveredTtlSec && prev.ttlSec !== discoveredTtlSec);
      const needsMod =
        (typeof meta.supports_vision === 'boolean' && prev.supportsVision !== meta.supports_vision) ||
        (typeof meta.supports_audio === 'boolean' && prev.supportsAudio !== meta.supports_audio) ||
        (typeof meta.supports_video === 'boolean' && prev.supportsVideo !== meta.supports_video) ||
        (typeof meta.supports_pdf === 'boolean' && prev.supportsPdf !== meta.supports_pdf) ||
        (typeof meta.supports_text === 'boolean' && prev.supportsText !== meta.supports_text);
      if (needsCtx || needsTtl || needsMod) {
        next[key] = {
          ...prev,
          ...(needsCtx ? { contextLength: meta.context_length ?? undefined } : {}),
          ...(needsTtl ? { ttlSec: discoveredTtlSec } : {}),
          ...(needsMod ? mergeModalities(prev) : {}),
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
        ttlSec: discoveredTtlSec ?? prev?.ttlSec,
        ...mergeModalities(prev),
        updatedAt: now,
      };
    } else if (!prev) {
      const inferred = inferModelCapabilityHeuristic(providerId, meta.id, provider);
      next[key] = {
        ...inferred,
        contextLength: meta.context_length ?? inferred.contextLength,
        ttlSec: discoveredTtlSec ?? inferred.ttlSec,
        ...mergeModalities(inferred),
      };
    } else if (
      (meta.context_length && meta.context_length !== prev.contextLength) ||
      (discoveredTtlSec && discoveredTtlSec !== prev.ttlSec) ||
      hasMetaModalities
    ) {
      next[key] = {
        ...prev,
        contextLength: meta.context_length ?? prev.contextLength,
        ttlSec: discoveredTtlSec ?? prev.ttlSec,
        ...(hasMetaModalities ? mergeModalities(prev) : {}),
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
        ttlSec: prev?.ttlSec,
        supportsVision: prev?.supportsVision,
        supportsAudio: prev?.supportsAudio,
        supportsVideo: prev?.supportsVideo,
        supportsPdf: prev?.supportsPdf,
        supportsText: prev?.supportsText,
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
        ttlSec: prev?.ttlSec,
        supportsVision: prev?.supportsVision,
        supportsAudio: prev?.supportsAudio,
        supportsVideo: prev?.supportsVideo,
        supportsPdf: prev?.supportsPdf,
        supportsText: prev?.supportsText,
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

export interface ResolvedModelModalities {
  vision: boolean;
  audio: boolean;
  video: boolean;
  pdf: boolean;
  sources: Record<ModelModality, 'manual' | 'auto' | 'unknown'>;
}

export const MODEL_MODALITY_LABELS: Record<ModelModality, string> = {
  vision: 'Изображения',
  audio: 'Аудио и голос',
  video: 'Видео',
  pdf: 'PDF-документы',
};

/**
 * Resolves effective multimodal capabilities for a model:
 * manual override (boolean) always wins over cached API/heuristic values;
 * unknown (`null`/`undefined`) defaults to `false`.
 */
export function resolveModelModalities(
  cap: Partial<ModelCapabilityRecord> | null | undefined,
  overrides?: ModelModalityOverrides | null,
): ResolvedModelModalities {
  const pick = (
    mod: ModelModality,
    autoVal: boolean | null | undefined,
  ): { value: boolean; source: 'manual' | 'auto' | 'unknown' } => {
    const manual = overrides?.[mod];
    if (typeof manual === 'boolean') {
      return { value: manual, source: 'manual' };
    }
    if (typeof autoVal === 'boolean') {
      return { value: autoVal, source: 'auto' };
    }
    return { value: false, source: 'unknown' };
  };

  const heuristic = cap?.modelId ? inferModelModalitiesHeuristic(cap.modelId) : null;
  const v = pick('vision', cap?.supportsVision ?? heuristic?.supportsVision);
  const a = pick('audio', cap?.supportsAudio ?? heuristic?.supportsAudio);
  const vid = pick('video', cap?.supportsVideo ?? heuristic?.supportsVideo);
  const p = pick('pdf', cap?.supportsPdf ?? heuristic?.supportsPdf);

  return {
    vision: v.value,
    audio: a.value,
    video: vid.value,
    pdf: p.value,
    sources: {
      vision: v.source,
      audio: a.source,
      video: vid.source,
      pdf: p.source,
    },
  };
}

export function attachmentKindToModality(kind: string): ModelModality | null {
  if (kind === 'image') return 'vision';
  if (kind === 'audio') return 'audio';
  if (kind === 'video') return 'video';
  if (kind === 'pdf') return 'pdf';
  return null;
}

const STT_ONLY_MODEL_RE =
  /(^|[\/\-_])(whisper|faster[-_]?whisper|distil[-_]?whisper|parakeet|sensevoice|stt|transcrib(e|er|ing)|asr)([\/\-_:]|$)|gpt-4o(-mini)?-transcribe|voxtral.*transcribe/i;

/**
 * Identifies dedicated speech-to-text / transcription models (e.g. whisper, parakeet,
 * or any model explicitly reporting input_modalities=["audio"] without "text").
 * These models should be hidden from normal chat/default-model pickers and reasoning controls.
 */
export function isSttOnlyModel(
  modelId: string,
  cap?: Partial<ModelCapabilityRecord> | null,
): boolean {
  if (STT_ONLY_MODEL_RE.test(modelId.toLowerCase())) {
    return true;
  }
  if (
    cap &&
    cap.supportsAudio === true &&
    cap.supportsText === false &&
    cap.supportsVision !== true &&
    cap.supportsVideo !== true &&
    cap.supportsPdf !== true
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if a model is eligible for selection as the device-local STT transcription model:
 * either it is a dedicated STT-only model, or it supports audio input (auto or manual override).
 */
export function isSttCapableModel(
  modelId: string,
  cap?: Partial<ModelCapabilityRecord> | null,
  overrides?: ModelModalityOverrides | null,
): boolean {
  if (isSttOnlyModel(modelId, cap)) return true;
  return resolveModelModalities(cap, overrides).audio;
}

const OCR_ONLY_MODEL_RE =
  /(^|[\/\-_])(glm[-_]?ocr|deepseek[-_]?ocr|got[-_]?ocr|paddleocr|olmocr|dots\.?ocr|chandra[-_]?ocr|nanonets[-_]?ocr|qwen[\w.\-]*ocr|mineru|surya|trocr|ocr)([\/\-_:]|$)/i;

/**
 * Identifies dedicated OCR / document-extraction models (e.g. glm-ocr, deepseek-ocr, got-ocr).
 * These models are specialized for text/table/formula extraction from images rather than general chat,
 * so they are hidden from normal chat/default-model pickers and reasoning controls.
 */
export function isOcrOnlyModel(
  modelId: string,
  _cap?: Partial<ModelCapabilityRecord> | null,
): boolean {
  return OCR_ONLY_MODEL_RE.test(modelId.toLowerCase());
}

/**
 * Returns true if a model is eligible for selection as the device-local OCR model:
 * either it is a dedicated OCR-only model, or it supports vision input (auto or manual override).
 */
export function isOcrCapableModel(
  modelId: string,
  cap?: Partial<ModelCapabilityRecord> | null,
  overrides?: ModelModalityOverrides | null,
): boolean {
  if (isOcrOnlyModel(modelId, cap)) return true;
  return resolveModelModalities(cap, overrides).vision;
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
      ttlSec: prev?.ttlSec,
      supportsVision: prev?.supportsVision,
      supportsAudio: prev?.supportsAudio,
      supportsVideo: prev?.supportsVideo,
      supportsPdf: prev?.supportsPdf,
      supportsText: prev?.supportsText,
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
  options?: { includeSttOnly?: boolean; includeOcrOnly?: boolean },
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

      if (!options?.includeSttOnly && isSttOnlyModel(modelId, capability)) continue;
      if (!options?.includeOcrOnly && isOcrOnlyModel(modelId, capability)) continue;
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

