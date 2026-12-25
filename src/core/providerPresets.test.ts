import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelsRequestCandidates,
  buildProviderPatchFromPreset,
  detectMatchingPresetId,
  detectProviderKind,
  formatProviderConnectionError,
  normalizeProviderEndpoint,
  PROVIDER_PRESETS,
  resolveProviderAuthHeader,
  stripModelPrefix,
  summarizeProviderTransport,
} from './providerPresets';

test('normalizeProviderEndpoint strips full paths and upgrades bare Gemini and F5AI URLs', () => {
  assert.equal(
    normalizeProviderEndpoint('https://generativelanguage.googleapis.com/'),
    'https://generativelanguage.googleapis.com/v1beta/openai',
  );
  assert.equal(
    normalizeProviderEndpoint('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'),
    'https://generativelanguage.googleapis.com/v1beta/openai',
  );
  assert.equal(
    normalizeProviderEndpoint('https://api.openai.com/v1/models/'),
    'https://api.openai.com/v1',
  );
  assert.equal(
    normalizeProviderEndpoint('http://127.0.0.1:11434/api/tags'),
    'http://127.0.0.1:11434',
  );
  assert.equal(
    normalizeProviderEndpoint('https://api.anthropic.com/v1/messages'),
    'https://api.anthropic.com/v1',
  );
  assert.equal(
    normalizeProviderEndpoint('https://api.f5ai.ru/'),
    'https://api.f5ai.ru/v2',
  );
  assert.equal(
    normalizeProviderEndpoint('https://api.f5ai.ru/v2/models?type=llm'),
    'https://api.f5ai.ru/v2',
  );
  assert.equal(
    normalizeProviderEndpoint('https://api.f5ai.ru/v2/responses'),
    'https://api.f5ai.ru/v2',
  );
});

test('detectProviderKind classifies F5AI, Gemini OpenAI, Gemini Native, Anthropic, Ollama, and explicit overrides', () => {
  assert.equal(detectProviderKind('https://api.f5ai.ru/v2'), 'f5ai_v2');
  assert.equal(detectProviderKind('https://custom-gateway.local/v2', 'f5ai_v2'), 'f5ai_v2');
  assert.equal(detectProviderKind('https://api.f5ai.ru/v2', 'openai_compat'), 'openai_compat');
  assert.equal(detectProviderKind('https://generativelanguage.googleapis.com/v1beta/openai'), 'gemini_openai');
  assert.equal(detectProviderKind('https://generativelanguage.googleapis.com/v1beta'), 'gemini_native');
  assert.equal(detectProviderKind('https://api.anthropic.com/v1'), 'anthropic');
  assert.equal(detectProviderKind('http://127.0.0.1:11434/v1'), 'ollama');
  assert.equal(detectProviderKind('https://api.deepseek.com/v1'), 'openai_compat');
});

test('buildModelsRequestCandidates produces proper headers, F5AI X-Auth-Token, and overrides', () => {
  const f5ai = buildModelsRequestCandidates('https://api.f5ai.ru/v2', 'eyJ0-jwt-token');
  assert.equal(f5ai.length, 2);
  assert.equal(f5ai[0].kind, 'f5ai_v2');
  assert.equal(f5ai[0].url, 'https://api.f5ai.ru/v2/models?type=llm');
  assert.equal(f5ai[0].headers['X-Auth-Token'], 'eyJ0-jwt-token');
  assert.equal(f5ai[0].headers.Authorization, undefined);
  assert.equal(f5ai[1].url, 'https://api.f5ai.ru/v2/models');

  const forcedHeader = buildModelsRequestCandidates('https://proxy.local/v2', 'my-jwt', {
    protocol: 'openai_compat',
    authHeader: 'x-auth-token',
  });
  assert.equal(forcedHeader[0].headers['X-Auth-Token'], 'my-jwt');
  assert.equal(forcedHeader[0].headers.Authorization, undefined);
  assert.equal(resolveProviderAuthHeader('f5ai_v2', 'auto'), 'x-auth-token');

  const geminiOpenAi = buildModelsRequestCandidates(
    'https://generativelanguage.googleapis.com/v1beta/openai',
    'AIzaTest1234',
  );
  assert.equal(geminiOpenAi.length, 2);
  assert.equal(geminiOpenAi[0].headers.Authorization, 'Bearer AIzaTest1234');
  assert.equal(geminiOpenAi[1].headers['x-goog-api-key'], 'AIzaTest1234');
  assert.equal(geminiOpenAi[1].url, 'https://generativelanguage.googleapis.com/v1beta/models');

  const anthropic = buildModelsRequestCandidates('https://api.anthropic.com/v1', 'sk-ant-test');
  assert.equal(anthropic[0].headers['x-api-key'], 'sk-ant-test');
  assert.equal(anthropic[0].headers['anthropic-version'], '2023-06-01');

  const ollama = buildModelsRequestCandidates('http://127.0.0.1:11434/v1');
  assert.equal(ollama[0].url, 'http://127.0.0.1:11434/v1/models');
  assert.equal(ollama[1].url, 'http://127.0.0.1:11434/api/tags');
});

test('stripModelPrefix removes Gemini models/ prefix', () => {
  assert.equal(stripModelPrefix('models/gemini-2.5-flash'), 'gemini-2.5-flash');
  assert.equal(stripModelPrefix('gpt-4.1'), 'gpt-4.1');
});

test('formatProviderConnectionError gives actionable Russian guidance for Gemini, F5AI, and CORS', () => {
  const missingGeminiKey = formatProviderConnectionError(
    'HTTP 401',
    'https://generativelanguage.googleapis.com/v1beta/openai',
    false,
    false,
  );
  assert.ok(missingGeminiKey.includes('Gemini'));
  const f5ai401 = formatProviderConnectionError(
    'HTTP 401',
    'https://api.f5ai.ru/v2',
    true,
    false,
  );
  assert.ok(f5ai401.includes('X-Auth-Token'));
  const cors = formatProviderConnectionError(
    'Failed to fetch',
    'http://127.0.0.1:11434/v1',
    false,
    true,
  );
  assert.ok(cors.includes('Desktop/Android'));
});

test('PROVIDER_PRESETS includes key online (including F5AI) and local providers', () => {
  const ids = new Set(PROVIDER_PRESETS.map((p) => p.id));
  for (const required of ['f5ai', 'gemini', 'gemini-native', 'openai', 'openrouter', 'anthropic', 'deepseek', 'groq', 'ollama', 'lm-studio', 'llama-swap', 'vllm']) {
    assert.ok(ids.has(required), `missing preset: ${required}`);
  }
});

test('detectMatchingPresetId and buildProviderPatchFromPreset support fixing misconfigured providers without recreating', () => {
  const f5aiPreset = PROVIDER_PRESETS.find((p) => p.id === 'f5ai')!;
  const openaiPreset = PROVIDER_PRESETS.find((p) => p.id === 'openai')!;

  assert.equal(
    detectMatchingPresetId({ baseUrl: 'https://api.f5ai.ru/v2', protocol: 'auto', authHeader: 'auto' }),
    'f5ai',
  );
  assert.equal(
    detectMatchingPresetId({ baseUrl: 'https://api.f5ai.ru/v2', protocol: 'openai_compat', authHeader: 'bearer' }),
    '',
  );
  assert.equal(
    detectMatchingPresetId({ baseUrl: 'https://my-custom-relay.example/v1', protocol: 'f5ai_v2' }),
    'f5ai',
  );
  assert.equal(
    summarizeProviderTransport({ baseUrl: 'https://api.f5ai.ru/v2', protocol: 'f5ai_v2', authHeader: 'x-auth-token' }),
    'F5AI.ru · F5AI v2 · X-Auth-Token',
  );

  // User picked OpenAI preset by mistake and entered F5AI URL: switching preset fixes protocol/authHeader/name/models without deleting key
  const brokenProvider = {
    id: 'custom-123',
    name: openaiPreset.name,
    baseUrl: 'https://api.f5ai.ru/v2',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    apiKeyMasked: 'eyJ0••••YPTo',
    models: openaiPreset.models,
    favoriteModels: [],
    contextLength: 128000,
    reasoningEfforts: openaiPreset.reasoningEfforts,
    status: 'ok' as const,
    timeoutSec: 300,
    protocol: 'openai_compat' as const,
    authHeader: 'bearer' as const,
  };
  const patch = buildProviderPatchFromPreset(brokenProvider, f5aiPreset);
  assert.equal(patch.protocol, 'f5ai_v2');
  assert.equal(patch.authHeader, 'x-auth-token');
  assert.equal(patch.name, 'F5AI.ru');
  assert.equal(patch.baseUrl, 'https://api.f5ai.ru/v2');
  assert.deepEqual(patch.models, f5aiPreset.models);

  // Custom URL & custom name are preserved when switching protocol template
  const customGateway = {
    ...brokenProvider,
    name: 'Мой корпоративный шлюз',
    baseUrl: 'https://llm.corp.internal/v2',
    models: ['corp-model-1'],
  };
  const customPatch = buildProviderPatchFromPreset(customGateway, f5aiPreset);
  assert.equal(customPatch.protocol, 'f5ai_v2');
  assert.equal(customPatch.authHeader, 'x-auth-token');
  assert.equal(customPatch.name, undefined);
  assert.equal(customPatch.baseUrl, undefined);
  assert.equal(customPatch.models, undefined);
});
