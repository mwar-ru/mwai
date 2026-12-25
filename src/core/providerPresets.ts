import type {
  ProviderAuthHeader,
  ProviderConfig,
  ProviderProtocolId,
  ReasoningEffort,
} from '../types/mwai';

export type ProviderKind =
  | 'gemini_openai'
  | 'gemini_native'
  | 'anthropic'
  | 'ollama'
  | 'f5ai_v2'
  | 'openai_compat';

export interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  baseUrl: string;
  isOnline: boolean;
  allowParallel: boolean;
  maxConcurrent: number;
  models: string[];
  contextLength: number;
  reasoningEfforts: ReasoningEffort[];
  keyPlaceholder: string;
  protocol?: ProviderProtocolId;
  authHeader?: ProviderAuthHeader;
  note?: string;
}

export const PROVIDER_PROTOCOL_OPTIONS: Array<{ value: ProviderProtocolId; label: string }> = [
  { value: 'auto', label: 'Авто (по URL)' },
  { value: 'openai_compat', label: 'OpenAI (/chat/completions)' },
  { value: 'f5ai_v2', label: 'F5AI.ru v2 (/responses)' },
  { value: 'gemini_openai', label: 'Gemini (OpenAI)' },
  { value: 'gemini_native', label: 'Gemini (Native)' },
  { value: 'anthropic', label: 'Anthropic (/messages)' },
  { value: 'ollama', label: 'Ollama' },
];

export const PROVIDER_AUTH_HEADER_OPTIONS: Array<{ value: ProviderAuthHeader; label: string }> = [
  { value: 'auto', label: 'Авто (по протоколу)' },
  { value: 'bearer', label: 'Authorization: Bearer' },
  { value: 'x-auth-token', label: 'X-Auth-Token (F5AI)' },
  { value: 'x-api-key', label: 'x-api-key (Anthropic)' },
  { value: 'x-goog-api-key', label: 'x-goog-api-key (Gemini)' },
  { value: 'none', label: 'Без авторизации' },
];

export const PROVIDER_PRESETS: ProviderPreset[] = [
  // Local servers
  {
    id: 'llama-swap',
    label: 'llama-swap',
    name: 'llama-swap (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['qwen3-coder-30b-a3b', 'deepseek-r1-distill-32b', 'gemma-3-27b-it'],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'Не требуется для локального сервера',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['qwen2.5-coder:14b', 'llama3.3:70b', 'gemma3:27b'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'medium'],
    keyPlaceholder: 'Не требуется для Ollama',
    protocol: 'ollama',
    authHeader: 'auto',
  },
  {
    id: 'lm-studio',
    label: 'LM Studio',
    name: 'LM Studio (Local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['local-model'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'medium', 'high'],
    keyPlaceholder: 'Опционально (по умолчанию не нужен)',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'llama-cpp',
    label: 'llama.cpp',
    name: 'llama.cpp server (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['default'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'Опционально (--api-key)',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'vllm',
    label: 'vLLM',
    name: 'vLLM (Local)',
    baseUrl: 'http://127.0.0.1:8000/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['Qwen/Qwen2.5-Coder-32B-Instruct'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'medium'],
    keyPlaceholder: 'Опционально',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'jan',
    label: 'Jan',
    name: 'Jan (Local)',
    baseUrl: 'http://127.0.0.1:1337/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['default'],
    contextLength: 16384,
    reasoningEfforts: ['none', 'medium'],
    keyPlaceholder: 'Опционально',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'koboldcpp',
    label: 'KoboldCpp',
    name: 'KoboldCpp (Local)',
    baseUrl: 'http://127.0.0.1:5001/v1',
    isOnline: false,
    allowParallel: false,
    maxConcurrent: 1,
    models: ['koboldcpp'],
    contextLength: 16384,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'Опционально',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },
  {
    id: 'tabbyapi',
    label: 'TabbyAPI',
    name: 'TabbyAPI (Local)',
    baseUrl: 'http://127.0.0.1:5000/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['default'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'medium'],
    keyPlaceholder: 'API-ключ (если задан в config.yml)',
    protocol: 'openai_compat',
    authHeader: 'auto',
  },

  // Online APIs
  {
    id: 'pollinations',
    label: 'Pollinations (Free)',
    name: 'Pollinations AI (Free)',
    baseUrl: 'https://text.pollinations.ai/openai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['openai-fast', 'openai'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'low', 'medium'],
    keyPlaceholder: 'Не требуется для Classic API (или sk_… с enter.pollinations.ai)',
    protocol: 'openai_compat',
    authHeader: 'auto',
    note: 'Бесплатный keyless-доступ для старта (1 запрос / 45 с на сеть). Без лимитов — ключ на enter.pollinations.ai и URL https://gen.pollinations.ai/v1',
  },
  {
    id: 'f5ai',
    label: 'F5AI.ru',
    name: 'F5AI.ru',
    baseUrl: 'https://api.f5ai.ru/v2',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['gpt-5-mini', 'gpt-4.1-mini', 'claude-sonnet-4'],
    contextLength: 128000,
    reasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high'],
    keyPlaceholder: 'eyJ0… (JWT-токен из ЛК F5AI)',
    protocol: 'f5ai_v2',
    authHeader: 'x-auth-token',
    note: 'Единый российский шлюз F5AI (/v2/models и /v2/responses) с авторизацией X-Auth-Token.',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    contextLength: 1048576,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'AIza… (Google AI Studio API key)',
    protocol: 'gemini_openai',
    authHeader: 'bearer',
    note: 'Поддерживаются оба адреса: /v1beta/openai и нативный /v1beta',
  },
  {
    id: 'gemini-native',
    label: 'Gemini Native',
    name: 'Google Gemini (Native)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    contextLength: 1048576,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'AIza… (Google AI Studio API key)',
    protocol: 'gemini_native',
    authHeader: 'x-goog-api-key',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'o3-mini'],
    contextLength: 128000,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'sk-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    isOnline: true,
    allowParallel: false,
    maxConcurrent: 1,
    models: ['google/gemini-2.5-flash', 'anthropic/claude-sonnet-4', 'openai/gpt-4.1'],
    contextLength: 200000,
    reasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high'],
    keyPlaceholder: 'sk-or-v1-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'anthropic',
    label: 'Claude',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
    contextLength: 200000,
    reasoningEfforts: ['none', 'medium', 'high'],
    keyPlaceholder: 'sk-ant-…',
    protocol: 'anthropic',
    authHeader: 'x-api-key',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    contextLength: 128000,
    reasoningEfforts: ['none', 'medium', 'high'],
    keyPlaceholder: 'sk-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['llama-3.3-70b-versatile', 'deepseek-r1-distill-llama-70b'],
    contextLength: 131072,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    keyPlaceholder: 'gsk_…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['mistral-large-latest', 'codestral-latest'],
    contextLength: 128000,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'Mistral API key',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['grok-3', 'grok-3-mini'],
    contextLength: 131072,
    reasoningEfforts: ['none', 'low', 'high'],
    keyPlaceholder: 'xai-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'together',
    label: 'Together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo'],
    contextLength: 131072,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'Together API key',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['llama-3.3-70b'],
    contextLength: 128000,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'csk-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['accounts/fireworks/models/deepseek-r1'],
    contextLength: 131072,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'fw_…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    name: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['sonar-pro', 'sonar'],
    contextLength: 128000,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'pplx-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['Qwen/Qwen2.5-Coder-32B-Instruct'],
    contextLength: 131072,
    reasoningEfforts: ['none'],
    keyPlaceholder: 'sk-…',
    protocol: 'openai_compat',
    authHeader: 'bearer',
  },
];

export function normalizeProviderEndpoint(rawUrl: string): string {
  let url = rawUrl.trim().replace(/\/+$/, '');
  if (!url) return '';

  // Strip common pasted full endpoint suffixes so users can paste any docs URL
  url = url
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/responses$/i, '')
    .replace(/\/conversations$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/models(?:\?.*)?$/i, '')
    .replace(/\/api\/tags$/i, '')
    .replace(/\/v1\/v1$/i, '/v1')
    .replace(/\/+$/, '');

  // Bare Google Gemini host defaults to OpenAI-compatible v1beta/openai
  if (/^https?:\/\/generativelanguage\.googleapis\.com$/i.test(url)) {
    return `${url}/v1beta/openai`;
  }

  // Bare F5AI host defaults to v2
  if (/^https?:\/\/api\.f5ai\.ru$/i.test(url)) {
    return `${url}/v2`;
  }

  return url;
}

export function detectProviderKind(
  rawUrl: string,
  explicitProtocol?: ProviderProtocolId | null,
): ProviderKind {
  if (explicitProtocol && explicitProtocol !== 'auto') {
    return explicitProtocol;
  }
  const lower = normalizeProviderEndpoint(rawUrl).toLowerCase();
  if (lower.includes('api.f5ai.ru')) {
    return 'f5ai_v2';
  }
  if (lower.includes('generativelanguage.googleapis.com')) {
    return lower.includes('/openai') ? 'gemini_openai' : 'gemini_native';
  }
  if (lower.includes('api.anthropic.com')) {
    return 'anthropic';
  }
  if (lower.includes(':11434') || lower.includes('/api/tags')) {
    return 'ollama';
  }
  return 'openai_compat';
}

export function resolveProviderAuthHeader(
  kind: ProviderKind,
  explicitAuthHeader?: ProviderAuthHeader | null,
): Exclude<ProviderAuthHeader, 'auto'> {
  if (explicitAuthHeader && explicitAuthHeader !== 'auto') {
    return explicitAuthHeader;
  }
  switch (kind) {
    case 'f5ai_v2':
      return 'x-auth-token';
    case 'gemini_native':
      return 'x-goog-api-key';
    case 'anthropic':
      return 'x-api-key';
    default:
      return 'bearer';
  }
}

function applyAuthHeaderToRecord(
  headers: Record<string, string>,
  authHeader: Exclude<ProviderAuthHeader, 'auto'>,
  apiKey: string,
): Record<string, string> {
  if (!apiKey || authHeader === 'none') return headers;
  switch (authHeader) {
    case 'x-auth-token':
      headers['X-Auth-Token'] = apiKey;
      break;
    case 'x-api-key':
      headers['x-api-key'] = apiKey;
      break;
    case 'x-goog-api-key':
      headers['x-goog-api-key'] = apiKey;
      break;
    case 'bearer':
    default:
      headers.Authorization = `Bearer ${apiKey}`;
      break;
  }
  return headers;
}

export function stripModelPrefix(modelId: string): string {
  return modelId.trim().replace(/^models\//i, '');
}

export function isLocalProviderUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return (
    lower.includes('127.0.0.1') ||
    lower.includes('localhost') ||
    lower.includes('0.0.0.0') ||
    lower.includes('192.168.') ||
    lower.includes('10.') ||
    /\/\/172\.(1[6-9]|2\d|3[0-1])\./.test(lower) ||
    lower.includes('.local')
  );
}

export function buildModelsRequestCandidates(
  rawUrl: string,
  apiKey?: string,
  options?: {
    protocol?: ProviderProtocolId | null;
    authHeader?: ProviderAuthHeader | null;
  },
): Array<{ url: string; headers: Record<string, string>; kind: ProviderKind }> {
  const normalized = normalizeProviderEndpoint(rawUrl);
  const kind = detectProviderKind(normalized, options?.protocol);
  const resolvedAuth = resolveProviderAuthHeader(kind, options?.authHeader);
  const key = apiKey?.trim() || '';
  const candidates: Array<{ url: string; headers: Record<string, string>; kind: ProviderKind }> = [];

  if (kind === 'f5ai_v2') {
    const headers = applyAuthHeaderToRecord({ Accept: 'application/json' }, resolvedAuth, key);
    candidates.push({ url: `${normalized}/models?type=llm`, headers, kind: 'f5ai_v2' });
    candidates.push({ url: `${normalized}/models`, headers: { ...headers }, kind: 'f5ai_v2' });
    return candidates;
  }

  if (kind === 'gemini_native') {
    const headers = applyAuthHeaderToRecord({ Accept: 'application/json' }, resolvedAuth, key);
    candidates.push({ url: `${normalized}/models`, headers, kind: 'gemini_native' });
    return candidates;
  }

  if (kind === 'gemini_openai') {
    const openAiHeaders = applyAuthHeaderToRecord({ Accept: 'application/json' }, resolvedAuth, key);
    candidates.push({ url: `${normalized}/models`, headers: openAiHeaders, kind: 'gemini_openai' });

    if (!options?.authHeader || options.authHeader === 'auto') {
      // Fallback to native Gemini /v1beta/models with x-goog-api-key
      const nativeBase = normalized.replace(/\/openai$/i, '');
      const nativeHeaders: Record<string, string> = { Accept: 'application/json' };
      if (key) nativeHeaders['x-goog-api-key'] = key;
      candidates.push({ url: `${nativeBase}/models`, headers: nativeHeaders, kind: 'gemini_native' });
    }
    return candidates;
  }

  if (kind === 'anthropic') {
    const headers = applyAuthHeaderToRecord(
      {
        Accept: 'application/json',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      resolvedAuth,
      key,
    );
    candidates.push({ url: `${normalized}/models`, headers, kind: 'anthropic' });
    return candidates;
  }

  const baseHeaders = applyAuthHeaderToRecord({ Accept: 'application/json' }, resolvedAuth, key);
  candidates.push({ url: `${normalized}/models`, headers: baseHeaders, kind });

  if (kind === 'ollama') {
    const root = normalized.replace(/\/v1$/i, '');
    candidates.push({ url: `${root}/api/tags`, headers: { Accept: 'application/json' }, kind: 'ollama' });
  } else if (!/\/v\d/i.test(normalized) && !normalized.includes('perplexity.ai')) {
    candidates.push({ url: `${normalized}/v1/models`, headers: baseHeaders, kind: 'openai_compat' });
  }

  return candidates;
}

export function formatProviderConnectionError(
  rawError: string,
  baseUrl: string,
  hasApiKey: boolean,
  isWebPreview: boolean,
  protocolOverride?: ProviderProtocolId | null,
): string {
  const lower = rawError.toLowerCase();
  const isLocal = isLocalProviderUrl(baseUrl);
  const kind = detectProviderKind(baseUrl, protocolOverride);

  if (
    (lower.includes('401') ||
      lower.includes('403') ||
      lower.includes('unauthorized') ||
      lower.includes('api_key') ||
      lower.includes('api key is missing')) &&
    !hasApiKey
  ) {
    if (kind === 'f5ai_v2') {
      return 'Не указан JWT-токен F5AI. Вставьте токен из личного кабинета F5AI (передаётся в заголовке X-Auth-Token).';
    }
    return kind.startsWith('gemini')
      ? 'Не указан API-ключ Gemini. Вставьте ключ (AIza…) и повторите запрос.'
      : 'Сервер требует API-ключ (HTTP 401/403). Введите ключ и повторите.';
  }
  if (lower.includes('401') || lower.includes('403')) {
    if (kind === 'f5ai_v2') {
      return `F5AI отклонил авторизацию (${rawError}). Проверьте, что используется JWT-токен F5AI (не sk-f5ai-...) и выбран протокол F5AI.ru v2 / заголовок X-Auth-Token.`;
    }
    return kind.startsWith('gemini')
      ? `Ключ Gemini отклонён или недоступен для региона/проекта (${rawError}). Проверьте ключ в Google AI Studio.`
      : `Доступ отклонён (${rawError}). Проверьте корректность API-ключа и заголовка авторизации.`;
  }
  if (lower.includes('404')) {
    return kind.startsWith('gemini')
      ? 'Не найден путь API (404). Используйте https://generativelanguage.googleapis.com/v1beta/openai или .../v1beta.'
      : `Не найден endpoint /models (404). Проверьте Base URL (обычно оканчивается на /v1 или /v2).`;
  }
  if (isWebPreview && (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('cors'))) {
    return isLocal
      ? 'В браузерном превью локальный сервер недоступен (CORS или адрес 127.0.0.1). В приложении mwai (Desktop/Android) подключение работает напрямую.'
      : 'Браузерное превью заблокировало прямой запрос (CORS/сеть). В приложении mwai (Desktop/Android) запросы идут напрямую через Rust.';
  }
  return rawError;
}

export function findPresetsForProvider(providerId: string, baseUrl: string): ProviderPreset[] {
  const lowerId = providerId.toLowerCase();
  const kind = detectProviderKind(baseUrl);
  if (lowerId.includes('gemini') || kind.startsWith('gemini')) {
    return PROVIDER_PRESETS.filter((p) => p.id.startsWith('gemini'));
  }
  if (lowerId.includes('ollama') || kind === 'ollama') {
    return PROVIDER_PRESETS.filter((p) => p.id === 'ollama' || p.id === 'lm-studio' || p.id === 'llama-swap');
  }
  return [];
}

/**
 * Finds the best matching preset ID for an existing provider config (for template dropdown state).
 * Returns '' (custom) if the provider explicitly overrides protocol or authHeader to something
 * incompatible with the matched preset so the user can re-apply the preset cleanly.
 */
export function detectMatchingPresetId(
  provider: Pick<ProviderConfig, 'baseUrl' | 'protocol' | 'authHeader'>,
): string {
  const normUrl = normalizeProviderEndpoint(provider.baseUrl || '').toLowerCase();
  const isCompatibleWithPreset = (preset: ProviderPreset): boolean => {
    if (
      provider.protocol &&
      provider.protocol !== 'auto' &&
      preset.protocol &&
      preset.protocol !== 'auto' &&
      provider.protocol !== preset.protocol
    ) {
      return false;
    }
    if (
      provider.authHeader &&
      provider.authHeader !== 'auto' &&
      preset.authHeader &&
      preset.authHeader !== 'auto' &&
      provider.authHeader !== preset.authHeader
    ) {
      return false;
    }
    return true;
  };

  if (normUrl) {
    const matchedByUrl = PROVIDER_PRESETS.filter(
      (preset) => normalizeProviderEndpoint(preset.baseUrl).toLowerCase() === normUrl,
    );
    if (matchedByUrl.length > 0) {
      const compatible = matchedByUrl.find(isCompatibleWithPreset);
      return compatible ? compatible.id : '';
    }
  }

  if (provider.protocol && provider.protocol !== 'auto') {
    const byProto = PROVIDER_PRESETS.find(
      (preset) => preset.protocol === provider.protocol && isCompatibleWithPreset(preset),
    );
    if (byProto) return byProto.id;
  }

  return '';
}

/**
 * Formats a compact, unboxed summary string for a provider's template, effective protocol,
 * and effective HTTP auth header (used on the collapsed connection bar inside provider cards).
 */
export function summarizeProviderTransport(
  provider: Pick<ProviderConfig, 'baseUrl' | 'protocol' | 'authHeader'>,
): string {
  const presetId = detectMatchingPresetId(provider);
  const presetLabel = PROVIDER_PRESETS.find((p) => p.id === presetId)?.label ?? 'Свой';
  const kind = detectProviderKind(provider.baseUrl || '', provider.protocol);
  const auth = resolveProviderAuthHeader(kind, provider.authHeader);

  const shortProto: Record<ProviderKind, string> = {
    openai_compat: 'OpenAI',
    f5ai_v2: 'F5AI v2',
    gemini_openai: 'Gemini OpenAI',
    gemini_native: 'Gemini Native',
    anthropic: 'Anthropic',
    ollama: 'Ollama',
  };
  const shortAuth: Record<Exclude<ProviderAuthHeader, 'auto'>, string> = {
    bearer: 'Bearer',
    'x-auth-token': 'X-Auth-Token',
    'x-api-key': 'x-api-key',
    'x-goog-api-key': 'x-goog-api-key',
    none: 'без ключа',
  };

  return `${presetLabel} · ${shortProto[kind]} · ${shortAuth[auth]}`;
}

/**
 * Builds a non-destructive patch when switching an existing provider's template/preset
 * without forcing the user to delete and recreate the provider (preserving ID, API key, and
 * custom URL/models unless they were untouched defaults from another template).
 */
export function buildProviderPatchFromPreset(
  current: ProviderConfig,
  preset: ProviderPreset,
): Partial<ProviderConfig> {
  const normCurrentUrl = normalizeProviderEndpoint(current.baseUrl || '').toLowerCase();
  const isDefaultUrlOfSomePreset =
    !normCurrentUrl ||
    PROVIDER_PRESETS.some(
      (p) => normalizeProviderEndpoint(p.baseUrl).toLowerCase() === normCurrentUrl,
    );

  const trimmedName = (current.name || '').trim();
  const isDefaultNameOfSomePreset =
    !trimmedName || PROVIDER_PRESETS.some((p) => p.name.toLowerCase() === trimmedName.toLowerCase());

  const currentModelsKey = current.models.join('\0');
  const isDefaultModelsOfSomePreset =
    current.models.length === 0 ||
    (current.models.length === 1 && current.models[0] === 'default-model') ||
    PROVIDER_PRESETS.some((p) => p.models.join('\0') === currentModelsKey);

  const patch: Partial<ProviderConfig> = {
    isOnline: preset.isOnline,
    protocol: preset.protocol ?? 'auto',
    authHeader: preset.authHeader ?? 'auto',
    reasoningEfforts: [...preset.reasoningEfforts],
  };

  if (isDefaultUrlOfSomePreset) {
    patch.baseUrl = preset.baseUrl;
  }
  if (isDefaultNameOfSomePreset) {
    patch.name = preset.name;
  }
  if (isDefaultModelsOfSomePreset) {
    patch.models = [...preset.models];
  }
  if (current.contextLength === 32768 || PROVIDER_PRESETS.some((p) => p.contextLength === current.contextLength)) {
    patch.contextLength = preset.contextLength;
  }

  return patch;
}

