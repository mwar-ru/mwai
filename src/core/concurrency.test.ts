import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoGenerateChatTitle,
  canAcquireProviderSlot,
  isAgentToolAllowed,
  isProviderLocked,
  shouldKeepAwake,
} from './concurrency';
import type { ActiveRequestSlot, ProviderConfig } from '../types/mwai';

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
