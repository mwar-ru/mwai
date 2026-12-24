import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchableModelList,
  clampReasoningEffortForModel,
  inferModelCapabilityHeuristic,
  inferModelModalitiesHeuristic,
  isDefaultModel,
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


