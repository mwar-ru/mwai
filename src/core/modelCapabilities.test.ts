import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchableModelList,
  clampReasoningEffortForModel,
  inferModelCapabilityHeuristic,
  inferModelModalitiesHeuristic,
  isDefaultModel,
  isOcrCapableModel,
  isOcrOnlyModel,
  isSttCapableModel,
  isSttOnlyModel,
  learnCapabilityFromResponse,
  learnSupportedReasoningLevelsFromError,
  makeModelKey,
  mergeDiscoveredCapabilities,
  parseSupportedReasoningLevelsFromError,
  pickMiddleReasoningEffort,
  pruneProviderCapabilities,
  recordRecentModel,
  resolveDefaultModel,
  resolveModelModalities,
  toggleDefaultModel,
  toggleFavoriteModelKey,
} from './modelCapabilities';
import { SEED_PROVIDERS } from '../data/seedData';
import { parseModelsPayloadDetailed } from './llmClient';

test('inferModelCapabilityHeuristic distinguishes thinking, always-thinking, non-thinking, and unknown models', () => {
  const r1 = inferModelCapabilityHeuristic('local', 'deepseek-r1-distill-32b');
  assert.equal(r1.supportsThinking, true);
  assert.ok(!r1.supportedLevels.includes('none'));

  const qwen3 = inferModelCapabilityHeuristic('local', 'qwen3-coder-30b-a3b');
  assert.equal(qwen3.supportsThinking, true);
  assert.ok(qwen3.supportedLevels.includes('none'));
  assert.ok(qwen3.supportedLevels.includes('high'));

  const gpt41 = inferModelCapabilityHeuristic('openai', 'gpt-4.1');
  assert.equal(gpt41.supportsThinking, false);
  assert.deepEqual(gpt41.supportedLevels, ['none']);

  const custom = inferModelCapabilityHeuristic('local', 'my-custom-finetune-7b');
  assert.equal(custom.supportsThinking, null);
});

test('mergeDiscoveredCapabilities applies API metadata while preserving observed runtime evidence', () => {
  let cache = mergeDiscoveredCapabilities({}, 'openrouter', [
    { id: 'google/gemini-2.5-flash', supports_thinking: true, supported_levels: ['none', 'low', 'medium', 'high'], context_length: 1000000 },
    { id: 'meta/llama-3.3-70b', supports_thinking: false, supported_levels: ['none'], context_length: 131072 },
  ]);

  assert.equal(cache[makeModelKey('openrouter', 'google/gemini-2.5-flash')].supportsThinking, true);
  assert.equal(cache[makeModelKey('openrouter', 'google/gemini-2.5-flash')].source, 'api_metadata');
  assert.equal(cache[makeModelKey('openrouter', 'meta/llama-3.3-70b')].supportsThinking, false);

  // Runtime learning upgrades a model that actually emits thinking tokens
  cache = learnCapabilityFromResponse(cache, {
    providerId: 'local',
    modelId: 'my-custom-7b',
    requestedEffort: 'medium',
    observedThinkingText: 'Let me step through this...',
    status: 'done',
  });
  const learned = cache[makeModelKey('local', 'my-custom-7b')];
  assert.equal(learned.supportsThinking, true);
  assert.equal(learned.source, 'observed');

  // If unknown model finishes cleanly with effort='high' and zero thinking, learn supportsThinking=false
  cache = learnCapabilityFromResponse(cache, {
    providerId: 'local',
    modelId: 'plain-instruct-8b',
    requestedEffort: 'high',
    observedThinkingText: '',
    observedReasoningTokens: 0,
    status: 'done',
  });
  const learnedFalse = cache[makeModelKey('local', 'plain-instruct-8b')];
  assert.equal(learnedFalse.supportsThinking, false);
  assert.deepEqual(learnedFalse.supportedLevels, ['none']);
});

test('clampReasoningEffortForModel keeps valid effort and resets non-thinking models to none', () => {
  const nonThink = inferModelCapabilityHeuristic('openai', 'gpt-4.1');
  assert.equal(clampReasoningEffortForModel('high', nonThink), 'none');

  const o3 = inferModelCapabilityHeuristic('openai', 'o3-mini');
  assert.equal(clampReasoningEffortForModel('none', o3), 'medium');
  assert.equal(clampReasoningEffortForModel('high', o3), 'high');
});

test('favorites, recents, and unified search filter across providers and models', () => {
  const favs = toggleFavoriteModelKey([], 'gemini', 'gemini-2.5-flash');
  assert.ok(favs.includes(makeModelKey('gemini', 'gemini-2.5-flash')));

  const recents = recordRecentModel([], 'openai', 'o3-mini');
  assert.equal(recents[0].modelId, 'o3-mini');

  const searchResults = buildSearchableModelList(SEED_PROVIDERS, {}, favs, recents, 'gemini', 'all');
  assert.ok(searchResults.length >= 2);
  assert.ok(searchResults.every((r) => r.modelId.toLowerCase().includes('gemini') || r.provider.name.toLowerCase().includes('gemini')));

  const favOnly = buildSearchableModelList(SEED_PROVIDERS, {}, favs, recents, '', 'favorites');
  assert.ok(favOnly.some((r) => r.modelId === 'gemini-2.5-flash'));

  const recentOnly = buildSearchableModelList(SEED_PROVIDERS, {}, favs, recents, '', 'recent');
  assert.equal(recentOnly.length, 1);
  assert.equal(recentOnly[0].modelId, 'o3-mini');

  const thinkingOnly = buildSearchableModelList(SEED_PROVIDERS, {}, favs, recents, '', 'thinking');
  assert.ok(thinkingOnly.every((r) => r.capability.supportsThinking === true));
});

test('parseSupportedReasoningLevelsFromError, pickMiddleReasoningEffort, and learnSupportedReasoningLevelsFromError', () => {
  const exactErr =
    'reasoning_effort "medium" is not supported by the chat template, supported levels: low, high, xhigh';
  assert.deepEqual(parseSupportedReasoningLevelsFromError(exactErr), ['low', 'high', 'xhigh']);

  assert.deepEqual(
    parseSupportedReasoningLevelsFromError(
      'Invalid reasoning effort: allowed values are ["xhigh", "low", "none"]',
    ),
    ['none', 'low', 'xhigh'],
  );
  assert.equal(parseSupportedReasoningLevelsFromError('log levels: debug, info, warn'), null);

  assert.equal(pickMiddleReasoningEffort(['low', 'high', 'xhigh']), 'high');
  assert.equal(pickMiddleReasoningEffort(['low', 'high']), 'high');
  assert.equal(pickMiddleReasoningEffort(['none', 'low', 'medium', 'high']), 'medium');
  assert.equal(pickMiddleReasoningEffort(['none', 'low', 'high', 'xhigh']), 'high');
  assert.equal(pickMiddleReasoningEffort(['none']), 'none');

  const learned = learnSupportedReasoningLevelsFromError({}, {
    providerId: 'local',
    modelId: 'glm-4.5',
    errorText: exactErr,
  });
  assert.ok(learned);
  assert.equal(learned.fallbackEffort, 'high');
  assert.deepEqual(learned.levels, ['low', 'high', 'xhigh']);

  const rec = learned.nextCache[makeModelKey('local', 'glm-4.5')];
  assert.equal(rec.source, 'observed');
  assert.equal(rec.supportsThinking, true);
  assert.deepEqual(rec.supportedLevels, ['low', 'high', 'xhigh']);
  assert.equal(clampReasoningEffortForModel('medium', rec), 'high');
});

test('soft refresh preserves existing capabilities, adds new models, and removes disappeared ones; hard reload clears provider cache', () => {
  const learned = learnSupportedReasoningLevelsFromError(
    {
      [makeModelKey('other', 'kept-other-model')]: {
        key: makeModelKey('other', 'kept-other-model'),
        providerId: 'other',
        modelId: 'kept-other-model',
        supportsThinking: true,
        supportedLevels: ['low', 'high'],
        source: 'observed',
        updatedAt: '2026-12-22T00:00:00.000Z',
      },
      [makeModelKey('local', 'removed-model')]: {
        key: makeModelKey('local', 'removed-model'),
        providerId: 'local',
        modelId: 'removed-model',
        supportsThinking: false,
        supportedLevels: ['none'],
        source: 'observed',
        updatedAt: '2026-12-22T00:00:00.000Z',
      },
    },
    {
      providerId: 'local',
      modelId: 'existing-model',
      errorText:
        'reasoning_effort "medium" is not supported by the chat template, supported levels: low, high, xhigh',
    },
  );
  assert.ok(learned);

  // Soft reload: API returns existing-model (with generic metadata) + new-model; removed-model disappeared
  const softMerged = mergeDiscoveredCapabilities(
    learned.nextCache,
    'local',
    [
      {
        id: 'existing-model',
        supports_thinking: true,
        supported_levels: ['none', 'low', 'medium', 'high'],
        context_length: 65536,
      },
      {
        id: 'new-model',
        supports_thinking: true,
        supported_levels: ['low', 'medium', 'high'],
        context_length: 131072,
      },
    ],
    undefined,
    { preserveExisting: true },
  );
  const softFinal = pruneProviderCapabilities(softMerged, 'local', ['existing-model', 'new-model']);

  // Existing model keeps observed levels untouched (only backfills contextLength)
  const existingAfterSoft = softFinal[makeModelKey('local', 'existing-model')];
  assert.equal(existingAfterSoft.source, 'observed');
  assert.deepEqual(existingAfterSoft.supportedLevels, ['low', 'high', 'xhigh']);
  assert.equal(existingAfterSoft.contextLength, 65536);

  // New model added, disappeared model removed, other provider untouched
  assert.ok(softFinal[makeModelKey('local', 'new-model')]);
  assert.equal(softFinal[makeModelKey('local', 'removed-model')], undefined);
  assert.ok(softFinal[makeModelKey('other', 'kept-other-model')]);

  // Hard reload: clears all cached entries for 'local' and rebuilds from API metadata
  const hardPruned = pruneProviderCapabilities(softFinal, 'local');
  assert.equal(hardPruned[makeModelKey('local', 'existing-model')], undefined);
  assert.equal(hardPruned[makeModelKey('local', 'new-model')], undefined);
  assert.ok(hardPruned[makeModelKey('other', 'kept-other-model')]);

  const hardFinal = mergeDiscoveredCapabilities(
    hardPruned,
    'local',
    [
      {
        id: 'existing-model',
        supports_thinking: true,
        supported_levels: ['none', 'low', 'medium', 'high'],
        context_length: 65536,
      },
    ],
    undefined,
    { preserveExisting: false },
  );
  const existingAfterHard = hardFinal[makeModelKey('local', 'existing-model')];
  assert.equal(existingAfterHard.source, 'api_metadata');
  assert.deepEqual(existingAfterHard.supportedLevels, ['none', 'low', 'medium', 'high']);
});

test('glimmer15 / muse-glimmer heuristic exposes llama.cpp-compatible hybrid reasoning levels', () => {
  const cap = inferModelCapabilityHeuristic('llama-swap', 'glimmer15');
  assert.equal(cap.supportsThinking, true);
  assert.deepEqual(cap.supportedLevels, ['none', 'low', 'medium', 'high']);
  assert.equal(clampReasoningEffortForModel('xhigh', cap), 'medium');
});

test('per-device default model toggle is strictly single-selection and resolves against local providers', () => {
  const first = toggleDefaultModel(null, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]);
  assert.deepEqual(first, {
    providerId: SEED_PROVIDERS[0].id,
    modelId: SEED_PROVIDERS[0].models[0],
  });
  assert.equal(isDefaultModel(first, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]), true);

  // Clicking another model replaces the single default rather than accumulating
  const second = toggleDefaultModel(first, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]);
  assert.equal(isDefaultModel(second, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]), false);
  assert.equal(isDefaultModel(second, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]), true);

  const resolved = resolveDefaultModel(second, SEED_PROVIDERS);
  assert.ok(resolved);
  assert.equal(resolved!.provider.id, SEED_PROVIDERS[1].id);
  assert.equal(resolved!.modelId, SEED_PROVIDERS[1].models[0]);

  // Clicking the active default clears it back to null
  assert.equal(toggleDefaultModel(second, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]), null);
  assert.equal(resolveDefaultModel({ providerId: 'missing-prov', modelId: 'x' }, SEED_PROVIDERS), null);
});

test('inferModelModalitiesHeuristic and resolveModelModalities handle auto-detection and manual overrides', () => {
  const gemini = inferModelModalitiesHeuristic('gemini-2.5-flash');
  assert.equal(gemini.supportsVision, true);
  assert.equal(gemini.supportsAudio, true);
  assert.equal(gemini.supportsVideo, true);
  assert.equal(gemini.supportsPdf, true);

  const claude = inferModelModalitiesHeuristic('claude-sonnet-4');
  assert.equal(claude.supportsVision, true);
  assert.equal(claude.supportsPdf, true);
  assert.equal(claude.supportsAudio, false);

  const qwenOmni = inferModelModalitiesHeuristic('qwen2.5-omni-7b');
  assert.equal(qwenOmni.supportsVision, true);
  assert.equal(qwenOmni.supportsAudio, true);
  assert.equal(qwenOmni.supportsVideo, true);

  const customLocal = inferModelCapabilityHeuristic('llama-swap', 'my-custom-local-gguf');
  assert.equal(customLocal.supportsAudio, null);
  const autoResolved = resolveModelModalities(customLocal, null);
  assert.equal(autoResolved.audio, false);
  assert.equal(autoResolved.sources.audio, 'unknown');

  const manuallyEnabled = resolveModelModalities(customLocal, { audio: true, vision: false });
  assert.equal(manuallyEnabled.audio, true);
  assert.equal(manuallyEnabled.sources.audio, 'manual');
  assert.equal(manuallyEnabled.vision, false);
  assert.equal(manuallyEnabled.sources.vision, 'manual');

  // API metadata overrides heuristic when merging
  const merged = mergeDiscoveredCapabilities({}, 'llama-swap', [
    {
      id: 'my-custom-local-gguf',
      supports_vision: true,
      supports_audio: true,
      supports_video: false,
      supports_pdf: false,
    },
  ]);
  const rec = merged[makeModelKey('llama-swap', 'my-custom-local-gguf')];
  assert.equal(rec.supportsVision, true);
  assert.equal(rec.supportsAudio, true);
  assert.equal(resolveModelModalities(rec, { audio: false }).audio, false);
});

test('parseModelsPayloadDetailed reads nested llama-swap metadata.architecture.input_modalities and meta.llamaswap', () => {
  const payload = {
    data: [
      {
        id: 'gemma4-e4b',
        meta: {
          llamaswap: {
            context_length: 32768,
            reasoning_mode: 'none',
            architecture: {
              input_modalities: ['text', 'image', 'audio'],
              output_modalities: ['text'],
            },
          },
        },
      },
      {
        id: 'custom-meta-model',
        metadata: {
          reasoning_mode: 'none',
          architecture: {
            input_modalities: ['text', 'audio'],
          },
        },
      },
    ],
  };

  const parsed = parseModelsPayloadDetailed(payload);
  const g4 = parsed.modelDetails.find((m) => m.id === 'gemma4-e4b');
  assert.ok(g4);
  assert.equal(g4!.supports_thinking, false);
  assert.equal(g4!.supports_vision, true);
  assert.equal(g4!.supports_audio, true);
  assert.equal(g4!.supports_video, false);
  assert.equal(g4!.supports_pdf, false);

  const cm = parsed.modelDetails.find((m) => m.id === 'custom-meta-model');
  assert.ok(cm);
  assert.equal(cm!.supports_thinking, false);
  assert.equal(cm!.supports_vision, false);
  assert.equal(cm!.supports_audio, true);
});

test('soft reload updates API modalities on pre-cached models and reasoning learning preserves modalities', () => {
  const preCached = {
    [makeModelKey('llama-swap', 'custom-gemma')]: {
      key: makeModelKey('llama-swap', 'custom-gemma'),
      providerId: 'llama-swap',
      modelId: 'custom-gemma',
      supportsThinking: true,
      supportedLevels: ['low', 'high'] as Array<'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'>,
      source: 'observed' as const,
      contextLength: 32768,
      supportsVision: null,
      supportsAudio: null,
      supportsVideo: null,
      supportsPdf: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  };

  const softMerged = mergeDiscoveredCapabilities(
    preCached,
    'llama-swap',
    [
      {
        id: 'custom-gemma',
        supports_thinking: false,
        supported_levels: ['none'],
        context_length: 8192,
        supports_vision: true,
        supports_audio: true,
        supports_video: false,
        supports_pdf: false,
      },
    ],
    undefined,
    { preserveExisting: true },
  );

  const afterSoft = softMerged[makeModelKey('llama-swap', 'custom-gemma')];
  assert.equal(afterSoft.source, 'observed');
  assert.deepEqual(afterSoft.supportedLevels, ['low', 'high']);
  assert.equal(afterSoft.contextLength, 32768);
  assert.equal(afterSoft.supportsVision, true);
  assert.equal(afterSoft.supportsAudio, true);
  assert.equal(afterSoft.supportsVideo, false);
  assert.equal(afterSoft.supportsPdf, false);

  const afterResponse = learnCapabilityFromResponse(softMerged, {
    providerId: 'llama-swap',
    modelId: 'custom-gemma',
    requestedEffort: 'high',
    observedThinkingText: 'thinking...',
    status: 'done',
  });
  const afterRespRec = afterResponse[makeModelKey('llama-swap', 'custom-gemma')];
  assert.equal(afterRespRec.supportsVision, true);
  assert.equal(afterRespRec.supportsAudio, true);

  const afterErr = learnSupportedReasoningLevelsFromError(afterResponse, {
    providerId: 'llama-swap',
    modelId: 'custom-gemma',
    errorText: 'reasoning_effort "medium" not supported; supported levels: low, high',
  });
  assert.ok(afterErr);
  const afterErrRec = afterErr.nextCache[makeModelKey('llama-swap', 'custom-gemma')];
  assert.equal(afterErrRec.supportsVision, true);
  assert.equal(afterErrRec.supportsAudio, true);
});

test('isSttOnlyModel and isSttCapableModel filter chat vs STT pickers cleanly', () => {
  const payload = {
    data: [
      {
        id: 'whisper',
        meta: {
          llamaswap: {
            architecture: { input_modalities: ['audio'], output_modalities: ['text'] },
          },
        },
      },
      {
        id: 'my-custom-asr',
        meta: {
          llamaswap: {
            architecture: { input_modalities: ['audio'], output_modalities: ['text'] },
          },
        },
      },
      {
        id: 'gemma4-e4b',
        meta: {
          llamaswap: {
            architecture: {
              input_modalities: ['text', 'image', 'audio'],
              output_modalities: ['text'],
            },
          },
        },
      },
      {
        id: 'qwen4-fast',
        meta: {
          llamaswap: {
            architecture: { input_modalities: ['text'], output_modalities: ['text'] },
          },
        },
      },
    ],
  };

  const parsed = parseModelsPayloadDetailed(payload);
  const cache = mergeDiscoveredCapabilities({}, 'llama-swap', parsed.modelDetails);
  const prov = {
    id: 'llama-swap',
    name: 'llama-swap',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    models: ['whisper', 'my-custom-asr', 'gemma4-e4b', 'qwen4-fast'],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'] as Array<'none' | 'low' | 'medium' | 'high'>,
    status: 'ok' as const,
    allowParallel: false,
    maxConcurrent: 1,
    favoriteModels: [] as string[],
    timeoutSec: 120,
  };

  // STT-only detection (by name and by audio-without-text metadata)
  assert.equal(isSttOnlyModel('whisper', cache['llama-swap::whisper']), true);
  assert.equal(isSttOnlyModel('my-custom-asr', cache['llama-swap::my-custom-asr']), true);
  assert.equal(isSttOnlyModel('gemma4-e4b', cache['llama-swap::gemma4-e4b']), false);
  assert.equal(isSttOnlyModel('qwen4-fast', cache['llama-swap::qwen4-fast']), false);

  // STT picker eligibility: STT-only + audio-capable multimodal models only
  assert.equal(isSttCapableModel('whisper', cache['llama-swap::whisper']), true);
  assert.equal(isSttCapableModel('my-custom-asr', cache['llama-swap::my-custom-asr']), true);
  assert.equal(isSttCapableModel('gemma4-e4b', cache['llama-swap::gemma4-e4b']), true);
  assert.equal(isSttCapableModel('qwen4-fast', cache['llama-swap::qwen4-fast']), false);
  assert.equal(isSttCapableModel('qwen4-fast', cache['llama-swap::qwen4-fast'], { audio: true }), true);

  // Chat picker excludes STT-only models by default
  const chatModels = buildSearchableModelList([prov], cache, [], [], '', 'all').map((e) => e.modelId);
  assert.deepEqual(chatModels, ['gemma4-e4b', 'qwen4-fast']);
});

test('isOcrOnlyModel and isOcrCapableModel filter chat vs OCR pickers cleanly', () => {
  const payload = {
    data: [
      {
        id: 'glm-ocr',
        metadata: {
          context_length: 8192,
          architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
        },
      },
      {
        id: 'gemma4-e4b',
        metadata: {
          context_length: 32768,
          architecture: { input_modalities: ['text', 'image', 'audio'], output_modalities: ['text'] },
        },
      },
      {
        id: 'qwen4-fast',
        metadata: {
          context_length: 65536,
          architecture: { input_modalities: ['text'], output_modalities: ['text'] },
        },
      },
      {
        id: 'whisper',
        metadata: {
          architecture: { input_modalities: ['audio'], output_modalities: ['text'] },
        },
      },
    ],
  };
  const parsed = parseModelsPayloadDetailed(payload);
  const cache = mergeDiscoveredCapabilities({}, 'llama-swap', parsed.modelDetails);
  const prov = {
    id: 'llama-swap',
    name: 'llama-swap',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    models: ['glm-ocr', 'gemma4-e4b', 'qwen4-fast', 'whisper'],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'] as Array<'none' | 'low' | 'medium' | 'high'>,
    status: 'ok' as const,
    allowParallel: false,
    maxConcurrent: 1,
    favoriteModels: [] as string[],
    timeoutSec: 120,
  };

  assert.equal(isOcrOnlyModel('glm-ocr', cache['llama-swap::glm-ocr']), true);
  assert.equal(isOcrOnlyModel('deepseek-ocr-v2', null), true);
  assert.equal(isOcrOnlyModel('gemma4-e4b', cache['llama-swap::gemma4-e4b']), false);
  assert.equal(isOcrOnlyModel('qwen4-fast', cache['llama-swap::qwen4-fast']), false);

  assert.equal(isOcrCapableModel('glm-ocr', cache['llama-swap::glm-ocr']), true);
  assert.equal(isOcrCapableModel('gemma4-e4b', cache['llama-swap::gemma4-e4b']), true);
  assert.equal(isOcrCapableModel('qwen4-fast', cache['llama-swap::qwen4-fast']), false);
  assert.equal(isOcrCapableModel('whisper', cache['llama-swap::whisper']), false);
  assert.equal(isOcrCapableModel('qwen4-fast', cache['llama-swap::qwen4-fast'], { vision: true }), true);

  // Chat picker excludes both STT-only and OCR-only models by default
  const chatModels = buildSearchableModelList([prov], cache, [], [], '', 'all').map((e) => e.modelId);
  assert.deepEqual(chatModels, ['gemma4-e4b', 'qwen4-fast']);
});




