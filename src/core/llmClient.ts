import type { AttachmentItem, MessageItem, ProviderConfig } from '../types/mwai';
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

export interface StreamSnapshot {
  request_id: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  content: string;
  reasoning: string;
  error: string | null;
  tokens_used: number;
  tok_per_sec: number;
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

export function normalizeBaseUrl(raw: string): string {
  return normalizeProviderEndpoint(raw);
}

export function maskApiKey(key: string): string | undefined {
  const trimmed = key.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function parseModelsPayload(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  const out: string[] = [];

  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') {
        const id = stripModelPrefix((item as Record<string, unknown>).id as string);
        if (id && !out.includes(id)) out.push(id);
      }
    }
  }

  if (out.length === 0 && Array.isArray(obj.models)) {
    for (const item of obj.models) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const raw = typeof rec.name === 'string' ? rec.name : typeof rec.id === 'string' ? rec.id : '';
        const clean = stripModelPrefix(raw);
        if (clean && !out.includes(clean)) out.push(clean);
      }
    }
  }

  return out;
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
      : ['none', 'medium', 'high']) as ProviderConfig['reasoningEfforts'],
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
): Promise<{ models: string[]; contextLength?: number; resolvedUrl?: string }> {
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
      const models = parseModelsPayload(data);
      if (models.length === 0) {
        lastError = 'Сервер ответил успешно, но список моделей пуст';
        continue;
      }
      const resolvedUrl = candidate.url
        .replace(/\/api\/tags$/i, '/v1')
        .replace(/\/models$/i, '');
      return { models, resolvedUrl };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(formatProviderConnectionError(lastError, normalized, hasKey, true));
}
