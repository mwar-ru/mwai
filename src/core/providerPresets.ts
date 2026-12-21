import type { ReasoningEffort } from '../types/mwai';

export type ProviderKind =
  | 'gemini_openai'
  | 'gemini_native'
  | 'anthropic'
  | 'ollama'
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
  note?: string;
}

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
    note: 'Бесплатный keyless-доступ для старта (1 запрос / 45 с на сеть). Без лимитов — ключ на enter.pollinations.ai и URL https://gen.pollinations.ai/v1',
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
  },
];

export function normalizeProviderEndpoint(rawUrl: string): string {
  let url = rawUrl.trim().replace(/\/+$/, '');
  if (!url) return '';

  // Strip common pasted full endpoint suffixes so users can paste any docs URL
  url = url
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/api\/tags$/i, '')
    .replace(/\/v1\/v1$/i, '/v1')
    .replace(/\/+$/, '');

  // Bare Google Gemini host defaults to OpenAI-compatible v1beta/openai
  if (/^https?:\/\/generativelanguage\.googleapis\.com$/i.test(url)) {
    return `${url}/v1beta/openai`;
  }

  return url;
}

export function detectProviderKind(rawUrl: string): ProviderKind {
  const lower = normalizeProviderEndpoint(rawUrl).toLowerCase();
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
): Array<{ url: string; headers: Record<string, string>; kind: ProviderKind }> {
  const normalized = normalizeProviderEndpoint(rawUrl);
  const kind = detectProviderKind(normalized);
  const key = apiKey?.trim() || '';
  const candidates: Array<{ url: string; headers: Record<string, string>; kind: ProviderKind }> = [];

  if (kind === 'gemini_native') {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (key) headers['x-goog-api-key'] = key;
    candidates.push({ url: `${normalized}/models`, headers, kind: 'gemini_native' });
    return candidates;
  }

  if (kind === 'gemini_openai') {
    const openAiHeaders: Record<string, string> = { Accept: 'application/json' };
    if (key) openAiHeaders.Authorization = `Bearer ${key}`;
    candidates.push({ url: `${normalized}/models`, headers: openAiHeaders, kind: 'gemini_openai' });

    // Fallback to native Gemini /v1beta/models with x-goog-api-key
    const nativeBase = normalized.replace(/\/openai$/i, '');
    const nativeHeaders: Record<string, string> = { Accept: 'application/json' };
    if (key) nativeHeaders['x-goog-api-key'] = key;
    candidates.push({ url: `${nativeBase}/models`, headers: nativeHeaders, kind: 'gemini_native' });
    return candidates;
  }

  if (kind === 'anthropic') {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    if (key) headers['x-api-key'] = key;
    candidates.push({ url: `${normalized}/models`, headers, kind: 'anthropic' });
    return candidates;
  }

  const baseHeaders: Record<string, string> = { Accept: 'application/json' };
  if (key) baseHeaders.Authorization = `Bearer ${key}`;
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
): string {
  const lower = rawError.toLowerCase();
  const isLocal = isLocalProviderUrl(baseUrl);
  const kind = detectProviderKind(baseUrl);

  if ((lower.includes('401') || lower.includes('403') || lower.includes('unauthorized') || lower.includes('api_key')) && !hasApiKey) {
    return kind.startsWith('gemini')
      ? 'Не указан API-ключ Gemini. Вставьте ключ (AIza…) и повторите запрос.'
      : 'Сервер требует API-ключ (HTTP 401/403). Введите ключ и повторите.';
  }
  if (lower.includes('401') || lower.includes('403')) {
    return kind.startsWith('gemini')
      ? `Ключ Gemini отклонён или недоступен для региона/проекта (${rawError}). Проверьте ключ в Google AI Studio.`
      : `Доступ отклонён (${rawError}). Проверьте корректность API-ключа.`;
  }
  if (lower.includes('404')) {
    return kind.startsWith('gemini')
      ? 'Не найден путь API (404). Используйте https://generativelanguage.googleapis.com/v1beta/openai или .../v1beta.'
      : `Не найден endpoint /models (404). Проверьте Base URL (обычно оканчивается на /v1).`;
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
