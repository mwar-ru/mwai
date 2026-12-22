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

  const metaObj =
    rec.metadata && typeof rec.metadata === 'object' && !Array.isArray(rec.metadata)
      ? (rec.metadata as Record<string, unknown>)
      : null;
  const llamaMetaObj =
    rec.meta && typeof rec.meta === 'object' && !Array.isArray(rec.meta)
      ? (rec.meta as Record<string, unknown>)
      : null;

  const pickPositiveNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

  const ctx =
    pickPositiveNum(rec.context_length) ??
    pickPositiveNum(rec.inputTokenLimit) ??
    pickPositiveNum(rec.max_context_length) ??
    pickPositiveNum(rec.n_ctx_train) ??
    pickPositiveNum(metaObj?.context_length) ??
    pickPositiveNum(metaObj?.max_context_length) ??
    pickPositiveNum(llamaMetaObj?.n_ctx_train) ??
    pickPositiveNum(llamaMetaObj?.context_length);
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

  // llama-swap metadata reasoning_mode / reasoning_effort
  const rawReasoningMode = typeof metaObj?.reasoning_mode === 'string' ? metaObj.reasoning_mode.toLowerCase() : '';
  if (rawReasoningMode === 'always') {
    supportsThinking = true;
    supportedLevels = ['low', 'medium', 'high'];
  } else if (rawReasoningMode === 'optional' || rawReasoningMode === 'enabled') {
    supportsThinking = true;
    supportedLevels = ['none', 'low', 'medium', 'high'];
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
    const toolTraceIndices: number[] = [];
    for (let i = 0; i < history.length; i++) {
      const m = history[i];
      if (!m.isSystemTrigger && (m.inContext || m.temporaryContext) && m.role === 'assistant' && m.toolCalls?.length) {
        toolTraceIndices.push(i);
      }
    }
    const recentToolTraceSet = new Set(toolTraceIndices.slice(-3));

    const compactToolArgs = (raw: string): string => {
      const trimmedArgs = raw.trim();
      if (!trimmedArgs) return '{}';
      if (trimmedArgs.length <= 420) return trimmedArgs;
      try {
        const parsed = JSON.parse(trimmedArgs);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const keepKeys = ['path', 'offset', 'limit', 'query', 'pattern', 'glob', 'command', 'step_id', 'status', 'repo', 'branch', 'run_id', 'name', 'message'];
          const slim: Record<string, unknown> = {};
          for (const k of keepKeys) {
            if (k in parsed) {
              const v = (parsed as Record<string, unknown>)[k];
              slim[k] = typeof v === 'string' && v.length > 140 ? `${v.slice(0, 140)}…` : v;
            }
          }
          if (Object.keys(slim).length > 0) {
            return JSON.stringify(slim);
          }
        }
      } catch {
        // Fallback below
      }
      return JSON.stringify({ preview: `${trimmedArgs.slice(0, 160)}…` });
    };

    for (let idx = 0; idx < history.length; idx++) {
      const msg = history[idx];
      if (msg.isSystemTrigger) continue;
      if (!msg.inContext && !msg.temporaryContext) continue;
      if (msg.role === 'user' || msg.role === 'assistant') {
        const trimmed = msg.content.trim();
        const atts = mapAttachmentsToLlmPayloads(msg.attachments);
        const hasToolTrace =
          msg.role === 'assistant' && Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0;
        if (hasToolTrace && msg.toolCalls) {
          const alreadyHasMarkup = /<(?:tool_call|mcp_call|function=|invoke\s)/i.test(trimmed);
          const recentCalls = msg.toolCalls.slice(0, 6);
          const isRecentTrace = recentToolTraceSet.has(idx);
          const callLines = recentCalls.map((tc) => {
            const rawArgs = tc.argsText || tc.argsPreview || '{}';
            return `<tool_call>{"name": ${JSON.stringify(tc.toolName)}, "args": ${compactToolArgs(rawArgs)}}</tool_call>`;
          });
          const assistantContent = alreadyHasMarkup
            ? trimmed
            : [trimmed, callLines.join('\n')].filter(Boolean).join('\n\n');
          if (assistantContent || atts.length > 0) {
            result.push({
              role: 'assistant',
              content: assistantContent,
              ...(atts.length > 0 ? { attachments: atts } : {}),
            });
            const obsLines = recentCalls.map((tc) => {
              const summaryLine = tc.summary.slice(0, 220);
              const detail =
                isRecentTrace && tc.outputText?.trim()
                  ? `\n${tc.outputText.trim().slice(0, 650)}${tc.outputText.trim().length > 650 ? '…' : ''}`
                  : '';
              return `<tool_result name="${tc.toolName}" status="${tc.status}">\n${summaryLine}${detail}\n</tool_result>`;
            });
            result.push({
              role: 'user',
              content: obsLines.join('\n'),
            });
          }
          continue;
        }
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

