import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoGenerateChatTitle,
  canAcquireProviderSlot,
  describeKeepAwakeState,
  evaluateKeepAwake,
  getActiveWatchProjectIds,
  isAgentToolAllowed,
  isProviderLocked,
  normalizeKeepAwakeMode,
  parseStoredKeepAwakeMode,
  resolveHydratedKeepAwakeMode,
  shouldKeepAwake,
} from './concurrency';
import type { ActiveRequestSlot, ProjectSession, ProviderConfig } from '../types/mwai';

const localProvider: ProviderConfig = {
  id: 'llama-swap',
  name: 'llama-swap (Local)',
  baseUrl: 'http://127.0.0.1:8080/v1',
  isOnline: false,
  allowParallel: true,
  maxConcurrent: 3,
  models: ['qwen3-coder'],
  favoriteModels: [],
  contextLength: 65536,
  reasoningEfforts: ['none', 'high'],
  status: 'ok',
  timeoutSec: 600,
};

const exclusiveProvider: ProviderConfig = {
  id: 'openrouter',
  name: 'OpenRouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  isOnline: true,
  allowParallel: false,
  maxConcurrent: 1,
  models: ['claude-sonnet-4'],
  favoriteModels: [],
  contextLength: 200000,
  reasoningEfforts: ['none', 'high'],
  status: 'ok',
  timeoutSec: 300,
};

test('local provider allows parallel requests across chat and project', () => {
  const slots: ActiveRequestSlot[] = [
    {
      requestId: 'r1',
      providerId: 'llama-swap',
      model: 'qwen3-coder',
      scopeType: 'chat',
      scopeId: 'chat-1',
      scopeTitle: 'Chat 1',
      startedAt: Date.now(),
    },
  ];

  const check = canAcquireProviderSlot(localProvider, slots);
  assert.equal(check.allowed, true);
  assert.equal(check.activeCount, 1);
  assert.equal(check.limit, 3);
  assert.equal(isProviderLocked(localProvider, slots), false);
});

test('single-concurrency provider locks only itself while other providers remain usable', () => {
  const slots: ActiveRequestSlot[] = [
    {
      requestId: 'r1',
      providerId: 'openrouter',
      model: 'claude-sonnet-4',
      scopeType: 'chat',
      scopeId: 'chat-1',
      scopeTitle: 'Chat 1',
      startedAt: Date.now(),
    },
  ];

  const lockedCheck = canAcquireProviderSlot(exclusiveProvider, slots);
  assert.equal(lockedCheck.allowed, false);
  assert.equal(isProviderLocked(exclusiveProvider, slots), true);
  assert.equal(isProviderLocked(localProvider, slots), false);
});

test('desktop keep-awake engages on desktop when active requests exist and stays off on android', () => {
  const active: ActiveRequestSlot[] = [
    {
      requestId: 'r1',
      providerId: 'llama-swap',
      model: 'qwen3-coder',
      scopeType: 'agent',
      scopeId: 'proj-1',
      scopeTitle: 'mwai',
      startedAt: Date.now(),
    },
  ];

  assert.equal(shouldKeepAwake(true, 'windows', active), true);
  assert.equal(shouldKeepAwake(true, 'linux', active), true);
  assert.equal(shouldKeepAwake(true, 'macos', active), true);
  assert.equal(shouldKeepAwake(true, 'android', active), false);
  assert.equal(shouldKeepAwake(false, 'windows', active), false);
  assert.equal(shouldKeepAwake(true, 'windows', []), false);
});

test('multi-trigger keep-awake reconciles 4 modes and multiple running Watch projects without conflicts', () => {
  const reqSlot: ActiveRequestSlot = {
    requestId: 'r1',
    providerId: 'llama-swap',
    model: 'qwen3-coder',
    scopeType: 'chat',
    scopeId: 'chat-1',
    scopeTitle: 'Chat 1',
    startedAt: Date.now(),
  };

  assert.equal(normalizeKeepAwakeMode(undefined, true), 'model');
  assert.equal(normalizeKeepAwakeMode(undefined, false), 'off');
  assert.equal(normalizeKeepAwakeMode('model_and_watch', false), 'model_and_watch');

  // 'off' stays inactive even with active model requests and multiple Watch projects
  const offEval = evaluateKeepAwake({
    mode: 'off',
    platform: 'windows',
    activeSlots: [reqSlot],
    activeWatchProjectIds: ['p1', 'p2'],
  });
  assert.equal(offEval.active, false);
  assert.deepEqual(offEval.activeTriggers, []);

  // 'model' ignores running Watch projects when no model request is active
  const modelIdleWithWatch = evaluateKeepAwake({
    mode: 'model',
    platform: 'windows',
    activeSlots: [],
    activeWatchProjectIds: ['p1', 'p2'],
  });
  assert.equal(modelIdleWithWatch.active, false);

  // 'model_and_watch' stays active across multiple Watch projects even if one stops or model finishes
  const twoWatchesAndModel = evaluateKeepAwake({
    mode: 'model_and_watch',
    platform: 'linux',
    activeSlots: [reqSlot],
    activeWatchProjectIds: ['p1', 'p2', 'p1'],
  });
  assert.equal(twoWatchesAndModel.active, true);
  assert.deepEqual(twoWatchesAndModel.activeWatchProjectIds, ['p1', 'p2']);
  assert.deepEqual(twoWatchesAndModel.activeTriggers, ['model', 'watch']);

  const modelFinishedOneWatchLeft = evaluateKeepAwake({
    mode: 'model_and_watch',
    platform: 'linux',
    activeSlots: [],
    activeWatchProjectIds: ['p2'],
  });
  assert.equal(modelFinishedOneWatchLeft.active, true);
  assert.deepEqual(modelFinishedOneWatchLeft.activeTriggers, ['watch']);
  assert.match(describeKeepAwakeState(modelFinishedOneWatchLeft).statusLabel, /Watch-проекты: 1/);

  const allWatchStopped = evaluateKeepAwake({
    mode: 'model_and_watch',
    platform: 'linux',
    activeSlots: [],
    activeWatchProjectIds: [],
  });
  assert.equal(allWatchStopped.active, false);

  // 'always' stays active with 0 triggers on desktop, never on Android
  const alwaysDesktop = evaluateKeepAwake({
    mode: 'always',
    platform: 'macos',
    activeSlots: [],
    activeWatchProjectIds: [],
  });
  assert.equal(alwaysDesktop.active, true);
  assert.deepEqual(alwaysDesktop.activeTriggers, ['always']);

  const alwaysAndroid = evaluateKeepAwake({
    mode: 'always',
    platform: 'android',
    activeSlots: [reqSlot],
    activeWatchProjectIds: ['p1', 'p2'],
  });
  assert.equal(alwaysAndroid.active, false);
});

test('getActiveWatchProjectIds extracts unique running Watch project IDs only', () => {
  const mkProj = (id: string, policy: ProjectSession['policy'], running: boolean): ProjectSession => ({
    id,
    name: id,
    rootPath: '',
    gitBranch: 'main',
    policy,
    hasAgentsMd: false,
    agentsFilesCount: 0,
    previewRunning: false,
    previewHtml: '',
    files: [],
    messages: [],
    approvals: [],
    ptyLines: [],
    plan: null,
    watchState: {
      running,
      lastCheckAt: undefined,
      checkCount: 0,
    },
  });

  const ids = getActiveWatchProjectIds([
    mkProj('proj-b', 'watch', true),
    mkProj('proj-a', 'watch', true),
    mkProj('proj-paused', 'watch', false),
    mkProj('proj-auto-stale', 'auto', true),
    mkProj('proj-b', 'watch', true),
  ]);
  assert.deepEqual(ids, ['proj-a', 'proj-b']);
});

test('autoGenerateChatTitle creates concise clean title', () => {
  assert.equal(autoGenerateChatTitle('   '), 'Новый чат');
  assert.equal(autoGenerateChatTitle('Настрой CI/CD для Rust'), 'Настрой CI/CD для Rust');
  const longTitle = autoGenerateChatTitle(
    'Помоги перенести старый проект mwai_godot на новый стек Rust и Tauri v2 с параллельными запросами',
  );
  assert.ok(longTitle.endsWith('…'));
  assert.ok(longTitle.length <= 44);
});

test('agent Plan policy strictly blocks mutating tools', () => {
  assert.equal(isAgentToolAllowed('plan', 'project_read_file'), true);
  assert.equal(isAgentToolAllowed('plan', 'project_write_file'), false);
  assert.equal(isAgentToolAllowed('plan', 'git_push'), false);
  assert.equal(isAgentToolAllowed('build', 'project_write_file'), true);
  assert.equal(isAgentToolAllowed('auto', 'git_push'), true);
});

test('keep-awake hydration prefers saved backend and dedicated local mode over stale workspace fallback', () => {
  assert.equal(parseStoredKeepAwakeMode('model_and_watch'), 'model_and_watch');
  assert.equal(parseStoredKeepAwakeMode(' always '), 'always');
  assert.equal(parseStoredKeepAwakeMode('invalid'), null);
  assert.equal(parseStoredKeepAwakeMode(null), null);

  // Backend saved model_and_watch wins over stale workspace 'model'
  assert.equal(
    resolveHydratedKeepAwakeMode({
      backendSavedMode: 'model_and_watch',
      dedicatedLocalMode: 'model',
      workspaceLocalMode: 'model',
      workspaceLegacyEnabled: true,
    }),
    'model_and_watch',
  );

  // Dedicated local key wins over stale workspace 'model' when backend snapshot has none
  assert.equal(
    resolveHydratedKeepAwakeMode({
      backendSavedMode: null,
      dedicatedLocalMode: 'model_and_watch',
      workspaceLocalMode: 'model',
      workspaceLegacyEnabled: true,
    }),
    'model_and_watch',
  );

  // Falls back cleanly to workspace mode or legacy boolean
  assert.equal(
    resolveHydratedKeepAwakeMode({
      backendSavedMode: null,
      dedicatedLocalMode: null,
      workspaceLocalMode: 'always',
      workspaceLegacyEnabled: false,
    }),
    'always',
  );
  assert.equal(
    resolveHydratedKeepAwakeMode({
      backendSavedMode: null,
      dedicatedLocalMode: null,
      workspaceLocalMode: undefined,
      workspaceLegacyEnabled: false,
    }),
    'off',
  );
});
