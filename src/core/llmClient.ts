import type {
  AttachmentItem,
  MessageItem,
  MessageUsageDetails,
  ProviderConfig,
  ReasoningEffort,
} from '../types/mwai';
import { mapAttachmentsToLlmPayloads, type LlmAttachmentPayload } from './attachmentsSearch';
import {
  buildModelsRequestCandidates,
  formatProviderConnectionError,
  normalizeProviderEndpoint,
  stripModelPrefix,
} from './providerPresets';

export interface LlmMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
  attachments?: LlmAttachmentPayload[];
}

export interface RustStreamUsageDetails {
  input_tokens?: number | null;
  output_tokens?: number | null;
  reasoning_tokens?: number | null;
  cached_input_tokens?: number | null;
  total_tokens?: number | null;
  prefill_ms?: number | null;
  prefill_tok_per_sec?: number | null;
  generation_ms?: number | null;
  tok_per_sec?: number | null;
  total_duration_ms?: number | null;
  finish_reason?: string | null;
}

export interface StreamSnapshot {
  request_id: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  content: string;
  reasoning: string;
  error: string | null;
  tokens_used: number;
  tok_per_sec: number;
  usage?: RustStreamUsageDetails | null;
}

export interface DiscoveredModelMeta {
  id: string;
  supports_thinking?: boolean | null;
  supported_levels?: string[];
  context_length?: number | null;
}

export interface StartStreamResponse {
  request_id: string;
  active_requests: number;
  keep_awake_active: boolean;
}

export interface RustProviderConfig {
  id: string;
  name: string;
  base_url: string;
  is_online: boolean;
  allow_parallel: boolean;
  max_concurrent: number;
  api_key_masked: string | null;
  models: string[];
  context_length: number;
  reasoning_efforts: string[];
  status: 'ok' | 'limit' | 'unavailable';
}

export function mapRustUsageToUi(
  usage?: RustStreamUsageDetails | null,
  fallback?: {
    tokensUsed?: number;
    tokPerSec?: number;
    providerName?: string;
    modelId?: string;
  },
): MessageUsageDetails | undefined {
  if (!usage && !fallback?.tokensUsed && !fallback?.tokPerSec) return undefined;
  const out: MessageUsageDetails = {
    inputTokens: typeof usage?.input_tokens === 'number' ? usage.input_tokens : undefined,
    outputTokens: typeof usage?.output_tokens === 'number' ? usage.output_tokens : undefined,
    reasoningTokens: typeof usage?.reasoning_tokens === 'number' ? usage.reasoning_tokens : undefined,
    cachedInputTokens: typeof usage?.cached_input_tokens === 'number' ? usage.cached_input_tokens : undefined,
    totalTokens:
      typeof usage?.total_tokens === 'number'
        ? usage.total_tokens
        : fallback?.tokensUsed,
    prefillMs: typeof usage?.prefill_ms === 'number' ? usage.prefill_ms : undefined,
    prefillTokPerSec:
      typeof usage?.prefill_tok_per_sec === 'number' ? usage.prefill_tok_per_sec : undefined,
    generationMs: typeof usage?.generation_ms === 'number' ? usage.generation_ms : undefined,
    tokPerSec:
      typeof usage?.tok_per_sec === 'number'
        ? usage.tok_per_sec
        : fallback?.tokPerSec,
    totalDurationMs:
      typeof usage?.total_duration_ms === 'number' ? usage.total_duration_ms : undefined,
    finishReason: usage?.finish_reason ?? undefined,
    providerName: fallback?.providerName,
    modelId: fallback?.modelId,
  };
  const hasAny = Object.values(out).some((v) => v !== undefined);
  return hasAny ? out : undefined;
}

export function normalizeBaseUrl(raw: string): string {
  return normalizeProviderEndpoint(raw);
}

export function maskApiKey(key: string): string | undefined {
  const trimmed = key.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function extractModelMetaFromEntry(rec: Record<string, unknown>, id: string): DiscoveredModelMeta {
  let supportsThinking: boolean | null = null;
  let supportedLevels: string[] = [];
  let contextLength: number | null = null;

  const ctx =
    (typeof rec.context_length === 'number' && rec.context_length > 0 ? rec.context_length : null) ??
    (typeof rec.inputTokenLimit === 'number' && rec.inputTokenLimit > 0 ? rec.inputTokenLimit : null) ??
    (typeof rec.max_context_length === 'number' && rec.max_context_length > 0 ? rec.max_context_length : null);
  if (ctx) contextLength = ctx;

  // OpenRouter supported_parameters
  if (Array.isArray(rec.supported_parameters)) {
    const params = rec.supported_parameters.map((p) => String(p).toLowerCase());
    if (
      params.includes('reasoning') ||
      params.includes('include_reasoning') ||
      params.includes('reasoning_effort')
    ) {
      supportsThinking = true;
      supportedLevels = ['none', 'low', 'medium', 'high'];
    } else if (params.length > 0) {
      supportsThinking = false;
      supportedLevels = ['none'];
    }
  }

  // Gemini Native thinking boolean
  if (typeof rec.thinking === 'boolean') {
    supportsThinking = rec.thinking;
    supportedLevels = rec.thinking ? ['none', 'low', 'medium', 'high'] : ['none'];
  }

  // Ollama / generic capabilities array
  if (Array.isArray(rec.capabilities)) {
    const caps = rec.capabilities.map((c) => String(c).toLowerCase());
    if (caps.some((c) => c === 'thinking' || c === 'reasoning')) {
      supportsThinking = true;
      supportedLevels = ['none', 'low', 'medium', 'high'];
    }
  }

  // Custom explicit reasoning_efforts
  if (Array.isArray(rec.reasoning_efforts) && rec.reasoning_efforts.length > 0) {
    const levels = rec.reasoning_efforts.map((l) => String(l).toLowerCase());
    supportedLevels = levels;
    supportsThinking = levels.some((l) => l !== 'none');
  }

  return {
    id,
    supports_thinking: supportsThinking,
    supported_levels: supportedLevels,
    context_length: contextLength,
  };
}

export function parseModelsPayloadDetailed(payload: unknown): {
  models: string[];
  modelDetails: DiscoveredModelMeta[];
  contextLength?: number;
} {
  if (!payload || typeof payload !== 'object') {
    return { models: [], modelDetails: [] };
  }
  const obj = payload as Record<string, unknown>;
  const models: string[] = [];
  const modelDetails: DiscoveredModelMeta[] = [];
  let maxContext = 0;

  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === 'string') {
          const id = stripModelPrefix(rec.id);
          if (id && !models.includes(id)) {
            models.push(id);
            const meta = extractModelMetaFromEntry(rec, id);
            modelDetails.push(meta);
            if (meta.context_length && meta.context_length > maxContext) {
              maxContext = meta.context_length;
            }
          }
        }
      }
    }
  }

  if (models.length === 0 && Array.isArray(obj.models)) {
    for (const item of obj.models) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const raw =
          typeof rec.name === 'string' ? rec.name : typeof rec.id === 'string' ? rec.id : '';
        const clean = stripModelPrefix(raw);
        if (clean && !models.includes(clean)) {
          models.push(clean);
          const meta = extractModelMetaFromEntry(rec, clean);
          modelDetails.push(meta);
          if (meta.context_length && meta.context_length > maxContext) {
            maxContext = meta.context_length;
          }
        }
      }
    }
  }

  return {
    models,
    modelDetails,
    contextLength: maxContext > 0 ? maxContext : undefined,
  };
}

export function parseModelsPayload(payload: unknown): string[] {
  return parseModelsPayloadDetailed(payload).models;
}

export function buildOpenAiMessages(
  history: MessageItem[],
  userText: string,
  systemPrompt?: string,
  options?: {
    noContext?: boolean;
    tempContext?: boolean;
    attachments?: AttachmentItem[];
    webSearchContext?: string;
  },
): LlmMessageInput[] {
  const result: LlmMessageInput[] = [];
  const cleanSystem = systemPrompt?.trim();
  if (cleanSystem) {
    result.push({ role: 'system', content: cleanSystem });
  }
  const cleanSearch = options?.webSearchContext?.trim();
  if (cleanSearch) {
    result.push({ role: 'system', content: cleanSearch });
  }

  if (!options?.noContext) {
    for (const msg of history) {
      if (msg.isSystemTrigger) continue;
      if (!msg.inContext && !msg.temporaryContext) continue;
      if (msg.role === 'user' || msg.role === 'assistant') {
        const trimmed = msg.content.trim();
        const atts = mapAttachmentsToLlmPayloads(msg.attachments);
        if (trimmed || atts.length > 0) {
          result.push({
            role: msg.role,
            content: trimmed,
            ...(atts.length > 0 ? { attachments: atts } : {}),
          });
        }
      }
    }
  }

  const userAttachments = mapAttachmentsToLlmPayloads(options?.attachments);
  result.push({
    role: 'user',
    content: userText,
    ...(userAttachments.length > 0 ? { attachments: userAttachments } : {}),
  });
  return result;
}

export function mapRustProviderToUi(rp: RustProviderConfig): ProviderConfig {
  return {
    id: rp.id,
    name: rp.name,
    baseUrl: rp.base_url,
    isOnline: rp.is_online,
    allowParallel: rp.allow_parallel,
    maxConcurrent: rp.max_concurrent,
    apiKeyMasked: rp.api_key_masked ?? undefined,
    models: rp.models.length > 0 ? rp.models : ['default-model'],
    favoriteModels: [],
    contextLength: rp.context_length,
    reasoningEfforts: (rp.reasoning_efforts.length > 0
      ? rp.reasoning_efforts
      : ['none', 'medium', 'high']) as ReasoningEffort[],
    status: rp.status,
    timeoutSec: 300,
  };
}

export function mapUiProviderToRust(p: ProviderConfig): RustProviderConfig {
  return {
    id: p.id,
    name: p.name,
    base_url: normalizeBaseUrl(p.baseUrl),
    is_online: p.isOnline,
    allow_parallel: p.allowParallel,
    max_concurrent: Math.max(1, p.maxConcurrent),
    api_key_masked: p.apiKeyMasked ?? null,
    models: p.models,
    context_length: p.contextLength,
    reasoning_efforts: p.reasoningEfforts,
    status: p.status,
  };
}

export async function fetchProviderModelsWeb(
  baseUrl: string,
  apiKey?: string,
): Promise<{
  models: string[];
  modelDetails?: DiscoveredModelMeta[];
  contextLength?: number;
  resolvedUrl?: string;
}> {
  const normalized = normalizeProviderEndpoint(baseUrl);
  if (!/^https?:\/\//i.test(normalized)) {
    throw new Error('Некорректный Base URL (ожидается http:// или https://)');
  }
  const hasKey = Boolean(apiKey?.trim());
  const candidates = buildModelsRequestCandidates(normalized, apiKey);
  let lastError = 'Не удалось загрузить список моделей';

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, { headers: candidate.headers });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const snippet = errBody.replace(/\s+/g, ' ').trim().slice(0, 140);
        lastError = snippet ? `HTTP ${res.status}: ${snippet}` : `HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      const detailed = parseModelsPayloadDetailed(data);
      if (detailed.models.length === 0) {
        lastError = 'Сервер ответил успешно, но список моделей пуст';
        continue;
      }
      const resolvedUrl = candidate.url
        .replace(/\/api\/tags$/i, '/v1')
        .replace(/\/models$/i, '');
      return {
        models: detailed.models,
        modelDetails: detailed.modelDetails,
        contextLength: detailed.contextLength,
        resolvedUrl,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(formatProviderConnectionError(lastError, normalized, hasKey, true));
}

