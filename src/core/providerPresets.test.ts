import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelsRequestCandidates,
  detectProviderKind,
  formatProviderConnectionError,
  normalizeProviderEndpoint,
  PROVIDER_PRESETS,
  stripModelPrefix,
} from './providerPresets';

test('normalizeProviderEndpoint strips full paths and upgrades bare Gemini URL', () => {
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
});

test('detectProviderKind classifies Gemini OpenAI, Gemini Native, Anthropic, Ollama, and OpenAI-compat', () => {
  assert.equal(detectProviderKind('https://generativelanguage.googleapis.com/v1beta/openai'), 'gemini_openai');
  assert.equal(detectProviderKind('https://generativelanguage.googleapis.com/v1beta'), 'gemini_native');
  assert.equal(detectProviderKind('https://api.anthropic.com/v1'), 'anthropic');
  assert.equal(detectProviderKind('http://127.0.0.1:11434/v1'), 'ollama');
  assert.equal(detectProviderKind('https://api.deepseek.com/v1'), 'openai_compat');
});

test('buildModelsRequestCandidates produces proper headers and fallbacks', () => {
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

test('formatProviderConnectionError gives actionable Russian guidance', () => {
  const missingGeminiKey = formatProviderConnectionError(
    'HTTP 401',
    'https://generativelanguage.googleapis.com/v1beta/openai',
    false,
    false,
  );
  assert.ok(missingGeminiKey.includes('Gemini'));
  const cors = formatProviderConnectionError(
    'Failed to fetch',
    'http://127.0.0.1:11434/v1',
    false,
    true,
  );
  assert.ok(cors.includes('Desktop/Android'));
});

test('PROVIDER_PRESETS includes key online and local providers', () => {
  const ids = new Set(PROVIDER_PRESETS.map((p) => p.id));
  for (const required of ['gemini', 'gemini-native', 'openai', 'openrouter', 'anthropic', 'deepseek', 'groq', 'ollama', 'lm-studio', 'llama-swap', 'vllm']) {
    assert.ok(ids.has(required), `missing preset: ${required}`);
  }
});
