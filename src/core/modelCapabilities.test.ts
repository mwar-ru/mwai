import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchableModelList,
  clampReasoningEffortForModel,
  inferModelCapabilityHeuristic,
  learnCapabilityFromResponse,
  makeModelKey,
  mergeDiscoveredCapabilities,
  recordRecentModel,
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
