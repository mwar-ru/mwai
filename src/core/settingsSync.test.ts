import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_PROVIDER_ID,
  buildPortableSettingsJson,
  ensurePollinationsProvider,
  parseAndMergePortableSettings,
} from './settingsSync';
import { SEED_SETTINGS } from '../data/seedData';
import type { McpServerConfig, ProviderConfig, SelfLearningRule, SlashCommandConfig } from '../types/mwai';

test('ensurePollinationsProvider adds Pollinations AI on empty or existing list and favorites openai-fast', () => {
  const empty = ensurePollinationsProvider([]);
  assert.equal(empty.added, true);
  assert.equal(empty.providers[0].id, POLLINATIONS_PROVIDER_ID);
  assert.ok(empty.providers[0].favoriteModels.includes(POLLINATIONS_DEFAULT_MODEL));

  const existing: ProviderConfig[] = [
    {
      id: 'local',
      name: 'Local',
      baseUrl: 'http://127.0.0.1:8080/v1',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 2,
      models: ['qwen'],
      favoriteModels: [],
      contextLength: 32768,
      reasoningEfforts: ['none'],
      status: 'ok',
      timeoutSec: 120,
    },
  ];
  const merged = ensurePollinationsProvider(existing);
  assert.equal(merged.added, true);
  assert.equal(merged.providers.length, 2);
  assert.equal(merged.providers[0].id, POLLINATIONS_PROVIDER_ID);
  assert.equal(merged.providers[1].id, 'local');

  const alreadyWithoutFav = ensurePollinationsProvider([
    {
      ...merged.providers[0],
      favoriteModels: [],
      models: ['openai'],
    },
  ]);
  assert.equal(alreadyWithoutFav.added, false);
  assert.equal(alreadyWithoutFav.favorited, true);
  assert.ok(alreadyWithoutFav.providers[0].models.includes(POLLINATIONS_DEFAULT_MODEL));
  assert.ok(alreadyWithoutFav.providers[0].favoriteModels.includes(POLLINATIONS_DEFAULT_MODEL));
});

test('portable settings export strips ALL secrets and import preserves device-local tokens', () => {
  const providers: ProviderConfig[] = [
    {
      id: 'openai',
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKeyMasked: 'sk-••••9999',
      isOnline: true,
      allowParallel: true,
      maxConcurrent: 4,
      models: ['gpt-4o'],
      favoriteModels: ['gpt-4o'],
      contextLength: 128000,
      reasoningEfforts: ['low', 'medium', 'high'],
      status: 'ok',
      timeoutSec: 120,
    },
  ];
  const mcpServers: McpServerConfig[] = [
    {
      id: 'mcp-docs',
      name: 'Docs',
      transport: 'http_sse',
      target: 'https://docs.example.com/mcp',
      enabled: true,
      authToken: 'secret-mcp-bearer-token',
    },
  ];
  const slashCommands: SlashCommandConfig[] = [
    { command: '/test', description: 'Run tests', category: 'custom', script: 'sh:npm test' },
  ];
  const selfLearningRules: SelfLearningRule[] = [
    {
      id: 'r1',
      scope: 'global',
      category: 'workflow',
      ruleText: 'Use npm test',
      enabled: true,
      pinned: true,
      source: 'manual',
      updatedAt: '2026-12-21T00:00:00.000Z',
    },
  ];
  const sourceSettings = {
    ...SEED_SETTINGS,
    theme: 'light' as const,
    gitAuthorName: 'alice',
    gitAuthorEmail: 'alice@example.com',
    gitService: 'gitlab' as const,
    gitServiceUrl: 'https://gitlab.example.com',
    gitServiceToken: 'glpat-SUPER-SECRET-TOKEN',
    settingsSyncEnabled: true,
    settingsSyncFilePath: '/home/alice/Dropbox/mwai-settings.json',
  };

  const exported = buildPortableSettingsJson({
    appVersion: '0.2.2',
    settings: sourceSettings,
    providers,
    mcpServers,
    slashCommands,
    selfLearningRules,
  });

  // Zero secrets may appear in the serialized output
  assert.equal(exported.includes('glpat-SUPER-SECRET-TOKEN'), false);
  assert.equal(exported.includes('secret-mcp-bearer-token'), false);
  assert.equal(exported.includes('sk-••••9999'), false);
  assert.equal(exported.includes('settingsSyncFilePath'), false);

  // Import onto a second device that already has its own local tokens and sync path
  const targetSettings = {
    ...SEED_SETTINGS,
    theme: 'dark' as const,
    gitServiceToken: 'ghp-LOCAL-DEVICE-TOKEN',
    settingsSyncEnabled: false,
    settingsSyncFilePath: '/Users/bob/OneDrive/mwai-settings.json',
  };
  const targetProviders: ProviderConfig[] = [
    { ...providers[0], apiKeyMasked: 'sk-••••LOCAL' },
  ];
  const targetMcp: McpServerConfig[] = [
    { ...mcpServers[0], authToken: 'local-device-mcp-token' },
  ];

  const merged = parseAndMergePortableSettings(exported, {
    settings: targetSettings,
    providers: targetProviders,
    mcpServers: targetMcp,
    slashCommands: [],
    selfLearningRules: [],
  });

  assert.equal(merged.settings.theme, 'light');
  assert.equal(merged.settings.gitAuthorName, 'alice');
  assert.equal(merged.settings.gitAuthorEmail, 'alice@example.com');
  assert.equal(merged.settings.gitService, 'gitlab');
  assert.equal(merged.settings.gitServiceUrl, 'https://gitlab.example.com');
  // Device-local secrets and sync binding must be preserved
  assert.equal(merged.settings.gitServiceToken, 'ghp-LOCAL-DEVICE-TOKEN');
  assert.equal(merged.settings.settingsSyncFilePath, '/Users/bob/OneDrive/mwai-settings.json');
  assert.equal(merged.settings.settingsSyncEnabled, false);
  assert.equal(merged.providers[0].apiKeyMasked, 'sk-••••LOCAL');
  assert.equal(merged.mcpServers[0].authToken, 'local-device-mcp-token');
});
