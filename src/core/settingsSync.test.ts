import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_PROVIDER_ID,
  analyzeSyncConflict,
  buildPortableSettingsJson,
  ensurePollinationsProvider,
  findMissingOsPathAliases,
  parseAndMergePortableSettings,
  resolveSyncConflictSelections,
} from './settingsSync';
import { SEED_PROJECTS, SEED_SETTINGS } from '../data/seedData';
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

test('OS-aware sync skips Windows desktop paths on Android and preserves both OS paths in platformPaths', () => {
  const winSettings = {
    ...SEED_SETTINGS,
    platform: 'windows' as const,
    chatsFolder: 'C:\\Users\\mwarr\\OneDrive\\mwai\\chats',
    projectsContextFolder: 'C:\\Users\\mwarr\\OneDrive\\mwai\\context',
    watchKnowledgeFolder: 'C:\\Users\\mwarr\\OneDrive\\mwai\\knowledge',
    modelReasoningOverrides: { 'gemini::gemini-2.5-pro': 'high' as const },
  };
  const winExport = buildPortableSettingsJson({
    appVersion: '0.3.3',
    deviceName: 'Windows ПК',
    settings: winSettings,
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });

  const androidSettings = {
    ...SEED_SETTINGS,
    platform: 'android' as const,
    chatsFolder: '/storage/emulated/0/Documents/mwai/chats',
    projectsContextFolder: '/storage/emulated/0/Documents/mwai/context',
    watchKnowledgeFolder: '/storage/emulated/0/Documents/mwai/knowledge',
  };

  const mergedOnAndroid = parseAndMergePortableSettings(winExport, {
    settings: androidSettings,
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });

  // Android MUST NOT inherit C:\... paths from Windows!
  assert.equal(mergedOnAndroid.settings.chatsFolder, '/storage/emulated/0/Documents/mwai/chats');
  assert.equal(mergedOnAndroid.settings.projectsContextFolder, '/storage/emulated/0/Documents/mwai/context');
  assert.equal(mergedOnAndroid.settings.watchKnowledgeFolder, '/storage/emulated/0/Documents/mwai/knowledge');
  assert.equal(mergedOnAndroid.skippedIncompatiblePaths.length, 3);
  // Per-model forced reasoning effort is portable and MUST be merged
  assert.equal(mergedOnAndroid.settings.modelReasoningOverrides?.['gemini::gemini-2.5-pro'], 'high');
  // Windows paths stay preserved under platformPaths.windows
  assert.equal(
    mergedOnAndroid.settings.platformPaths?.windows?.chatsFolder,
    'C:\\Users\\mwarr\\OneDrive\\mwai\\chats',
  );

  // Saving back from Android preserves Windows paths in platformPaths.windows AND records changeHistory!
  const androidReExport = buildPortableSettingsJson({
    appVersion: '0.3.3',
    deviceName: 'Android 14 Pixel',
    settings: { ...mergedOnAndroid.settings, theme: 'light' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    previousPayload: mergedOnAndroid.rawPayload,
  });
  const parsedAgain = JSON.parse(androidReExport);
  assert.equal(parsedAgain.platformPaths.windows.chatsFolder, 'C:\\Users\\mwarr\\OneDrive\\mwai\\chats');
  assert.equal(parsedAgain.platformPaths.android.chatsFolder, '/storage/emulated/0/Documents/mwai/chats');
  assert.ok(Array.isArray(parsedAgain.changeHistory));
  assert.equal(parsedAgain.changeHistory[0].deviceName, 'Android 14 Pixel');
  assert.ok(parsedAgain.changeHistory[0].changes.some((c: string) => c.includes('Тема')));
});

test('selectBackupsToKeep always retains at least 1 newest backup per unique device', async () => {
  const { selectBackupsToKeep } = await import('./settingsSync');
  const backups = [
    // 14 recent backups from PC
    ...Array.from({ length: 14 }, (_, i) => ({
      path: `/b/pc-${i}.json`,
      deviceName: 'Windows ПК',
      platform: 'windows',
      savedAt: `2026-12-22T10:${String(i).padStart(2, '0')}:00.000Z`,
    })),
    // 1 older backup from Android phone and 1 from Linux laptop
    {
      path: '/b/android-old.json',
      deviceName: 'Android 14',
      platform: 'android',
      savedAt: '2026-12-20T08:00:00.000Z',
    },
    {
      path: '/b/linux-old.json',
      deviceName: 'Linux Laptop',
      platform: 'linux',
      savedAt: '2026-12-19T08:00:00.000Z',
    },
  ];
  const kept = selectBackupsToKeep(backups, 12);
  assert.equal(kept.length, 12);
  assert.ok(kept.some((b) => b.path === '/b/android-old.json'));
  assert.ok(kept.some((b) => b.path === '/b/linux-old.json'));
  assert.ok(kept.some((b) => b.path === '/b/pc-13.json'));
});

test('Remote Host and OS autostart settings remain strictly local across portable sync export and import', () => {
  const hostSettings = {
    ...SEED_SETTINGS,
    platform: 'windows' as const,
    remoteHostEnabled: true,
    remoteHostAutoStart: true,
    remoteHostPort: 19444,
    remoteHostToken: 'mwai-host-secret',
    remoteHostAllowRememberToken: false,
    remoteConnectedHost: 'http://192.168.1.50:18480',
    remoteClientDeviceName: 'HOME-PC',
    minimizeToTray: false,
    autostartEnabled: true,
  };

  const exportedJson = buildPortableSettingsJson({
    appVersion: '0.3.4',
    deviceName: 'Windows 11 · HOME-PC',
    settings: hostSettings,
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });
  const exportedObj = JSON.parse(exportedJson);

  assert.equal(exportedObj.settings.remoteHostEnabled, undefined);
  assert.equal(exportedObj.settings.remoteHostAutoStart, undefined);
  assert.equal(exportedObj.settings.remoteHostPort, undefined);
  assert.equal(exportedObj.settings.remoteHostToken, undefined);
  assert.equal(exportedObj.settings.remoteHostAllowRememberToken, undefined);
  assert.equal(exportedObj.settings.remoteConnectedHost, undefined);
  assert.equal(exportedObj.settings.remoteClientDeviceName, undefined);
  assert.equal(exportedObj.settings.minimizeToTray, undefined);
  assert.equal(exportedObj.settings.autostartEnabled, undefined);

  // Even if a legacy config file manually contains remoteHostEnabled/remoteHostAutoStart, import must keep local values
  const legacyPayload = JSON.stringify({
    ...exportedObj,
    settings: {
      ...exportedObj.settings,
      remoteHostEnabled: true,
      remoteHostAutoStart: true,
      remoteHostPort: 22222,
      remoteHostAllowRememberToken: false,
      minimizeToTray: false,
      autostartEnabled: true,
      theme: 'light',
    },
  });

  const targetLocalSettings = {
    ...SEED_SETTINGS,
    platform: 'linux' as const,
    remoteHostEnabled: false,
    remoteHostAutoStart: false,
    remoteHostPort: 18480,
    remoteHostToken: 'mwai-local-keep',
    remoteHostAllowRememberToken: true,
    remoteConnectedHost: null,
    remoteClientDeviceName: 'Workstation-Arch',
    minimizeToTray: true,
    autostartEnabled: false,
  };

  const merged = parseAndMergePortableSettings(legacyPayload, {
    settings: targetLocalSettings,
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });

  assert.equal(merged.settings.theme, 'light');
  assert.equal(merged.settings.remoteHostEnabled, false);
  assert.equal(merged.settings.remoteHostAutoStart, false);
  assert.equal(merged.settings.remoteHostPort, 18480);
  assert.equal(merged.settings.remoteHostToken, 'mwai-local-keep');
  assert.equal(merged.settings.remoteHostAllowRememberToken, true);
  assert.equal(merged.settings.remoteConnectedHost, null);
  assert.equal(merged.settings.remoteClientDeviceName, 'Workstation-Arch');
  assert.equal(merged.settings.minimizeToTray, true);
  assert.equal(merged.settings.autostartEnabled, false);
});

test('sanitizeSeedProjectsForPlatform strips Windows C:\\ paths on Linux, macOS, and Android', async () => {
  const { SEED_PROJECTS, sanitizeSeedProjectsForPlatform } = await import('../data/seedData.ts');
  const linuxProjects = sanitizeSeedProjectsForPlatform(SEED_PROJECTS, 'linux');
  assert.equal(linuxProjects[0].rootPath, '~/Projects/mwai');
  assert.equal(linuxProjects[0].gitDirOverride, undefined);
  assert.equal(linuxProjects[1].rootPath, '~/Projects/llama-swap-configs');

  const androidProjects = sanitizeSeedProjectsForPlatform(SEED_PROJECTS, 'android');
  assert.equal(androidProjects[0].rootPath, '/storage/emulated/0/Documents/mwai');
  assert.equal(androidProjects[0].gitDirOverride, undefined);

  const winProjects = sanitizeSeedProjectsForPlatform(SEED_PROJECTS, 'windows');
  assert.equal(winProjects[0].rootPath, 'C:\\Projects\\mwai');
  assert.equal(winProjects[0].gitDirOverride, undefined);
});

test('portable sync preserves per-OS project platformPaths without leaking incompatible OS paths', () => {
  const winProject = {
    ...SEED_PROJECTS[0],
    id: 'proj-cross',
    name: 'mwai',
    rootPath: 'C:\\Users\\mwarr\\Dev\\mwai',
    gitDirOverride: 'C:\\GitRepos\\mwai.git',
    remoteRepo: 'mwarrc/mwai',
    platformPaths: {
      windows: {
        rootPath: 'C:\\Users\\mwarr\\Dev\\mwai',
        gitDirOverride: 'C:\\GitRepos\\mwai.git',
      },
      android: {
        rootPath: '/storage/emulated/0/Documents/mwai',
      },
    },
  };

  const winExport = buildPortableSettingsJson({
    appVersion: '0.3.5',
    deviceName: 'Windows PC',
    settings: {
      ...SEED_SETTINGS,
      platform: 'windows',
      chatsFolder: 'C:\\Users\\mwarr\\OneDrive\\mwai\\chats',
      watchKnowledgeFolder: 'C:\\Users\\mwarr\\OneDrive\\mwai\\knowledge',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [winProject],
  });

  // Import on Linux (no linux alias mapped yet)
  const linuxMerged = parseAndMergePortableSettings(winExport, {
    settings: {
      ...SEED_SETTINGS,
      platform: 'linux',
      chatsFolder: '/home/alice/mwai/chats',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [],
  });

  assert.equal(linuxMerged.projects?.length, 1);
  assert.equal(linuxMerged.projects?.[0].rootPath, '');
  assert.equal(linuxMerged.projects?.[0].gitDirOverride, undefined);
  assert.equal(linuxMerged.projects?.[0].platformPaths?.windows?.rootPath, 'C:\\Users\\mwarr\\Dev\\mwai');
  assert.equal(linuxMerged.projects?.[0].platformPaths?.android?.rootPath, '/storage/emulated/0/Documents/mwai');

  // Missing OS alias detection flags Linux gaps cleanly
  const missing = findMissingOsPathAliases({
    settings: {
      platform: 'linux',
      chatsFolder: '/home/alice/mwai/chats',
      projectsContextFolder: '<AppData>/mwai/projects_context',
      watchKnowledgeFolder: '<AppData>/mwai/knowledge',
      platformPaths: linuxMerged.settings.platformPaths,
    },
    projects: linuxMerged.projects ?? [],
    incomingPayload: linuxMerged.rawPayload,
  });

  assert.ok(missing.corePaths.some((c) => c.field === 'watchKnowledgeFolder'));
  assert.equal(missing.corePaths.some((c) => c.field === 'chatsFolder'), false);
  assert.equal(missing.projectPaths.length, 1);
  assert.equal(missing.projectPaths[0].projectName, 'mwai');
  assert.equal(missing.projectPaths[0].otherOsExamples[0].rootPath, 'C:\\Users\\mwarr\\Dev\\mwai');
});

test('analyzeSyncConflict detects 11:43 base / 11:45 local / 11:55 remote divergence and resolves per-section choices', () => {
  const baseJson = buildPortableSettingsJson({
    appVersion: '0.3.5',
    deviceName: 'PC-1',
    settings: {
      ...SEED_SETTINGS,
      platform: 'windows',
      theme: 'dark',
      maxAgentSteps: 20,
      gitAuthorName: 'Alice',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });
  const basePayload = JSON.parse(baseJson);
  basePayload.exportedAt = '2026-12-22T11:43:00.000Z';

  // Device 1 offline edit at 11:45 (changed theme + maxAgentSteps)
  const localPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.3.5',
      deviceName: 'PC-1',
      settings: {
        ...SEED_SETTINGS,
        platform: 'windows',
        theme: 'light',
        maxAgentSteps: 40,
        gitAuthorName: 'Alice',
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
    }),
  );
  localPayload.exportedAt = '2026-12-22T11:45:00.000Z';

  // Device 2 synced edit at 11:55 (changed theme to system + gitAuthorName to Bob, kept maxAgentSteps 20)
  const incomingPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.3.5',
      deviceName: 'Android',
      settings: {
        ...SEED_SETTINGS,
        platform: 'android',
        theme: 'system',
        maxAgentSteps: 20,
        gitAuthorName: 'Bob',
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
    }),
  );
  incomingPayload.exportedAt = '2026-12-22T11:55:00.000Z';

  const analysis = analyzeSyncConflict({
    basePayload,
    localPayload,
    incomingPayload,
    localUpdatedAt: '2026-12-22T11:45:00.000Z',
  });

  assert.equal(analysis.hasConflict, true);
  assert.ok(analysis.items.some((item) => item.id === 'appearance' && item.defaultChoice === 'incoming'));
  assert.ok(analysis.items.some((item) => item.id === 'agent' && item.defaultChoice === 'incoming'));
  // gitAuthorName wasn't changed locally -> auto-accepts incoming cleanly without cluttering conflict list
  assert.equal(analysis.items.some((item) => item.id === 'git'), false);

  const resolved = resolveSyncConflictSelections({
    localPayload,
    incomingPayload,
    choices: {
      appearance: 'incoming', // newer system theme
      agent: 'local', // keep 40 steps
    },
    targetPlatform: 'windows',
  });

  assert.equal(resolved.settings.theme, 'system');
  assert.equal(resolved.settings.maxAgentSteps, 40);
  assert.equal(resolved.settings.gitAuthorName, 'Bob');
});

test('provider sync shares provider list and config while keeping models and favorites device-local', () => {
  const localProviders: ProviderConfig[] = [
    {
      id: 'local-llama',
      name: 'Local llama-swap',
      baseUrl: 'http://127.0.0.1:8080/v1',
      apiKeyMasked: 'local-key',
      isOnline: false,
      allowParallel: false,
      maxConcurrent: 1,
      models: ['qwen3-laptop-4b', 'gemma-local'],
      favoriteModels: ['qwen3-laptop-4b'],
      contextLength: 16384,
      reasoningEfforts: ['none', 'low'],
      status: 'ok',
      timeoutSec: 120,
    },
    {
      id: 'only-local',
      name: 'Device-Only Provider',
      baseUrl: 'http://127.0.0.1:11434/v1',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 1,
      models: ['ollama-dev-model'],
      favoriteModels: ['ollama-dev-model'],
      contextLength: 8192,
      reasoningEfforts: ['none'],
      status: 'ok',
      timeoutSec: 90,
    },
  ];

  const desktopProviders: ProviderConfig[] = [
    {
      id: 'local-llama-desktop',
      name: 'Local llama-swap (Shared)',
      baseUrl: 'http://127.0.0.1:8080/v1/',
      apiKeyMasked: 'desktop-secret',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 4,
      models: ['qwen3-72b-rtx', 'deepseek-v3-local'],
      favoriteModels: ['qwen3-72b-rtx'],
      contextLength: 65536,
      reasoningEfforts: ['none', 'low', 'high'],
      status: 'unavailable',
      timeoutSec: 300,
    },
    {
      id: 'new-local-pc',
      name: 'Second Local Server',
      baseUrl: 'http://127.0.0.1:9090/v1',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 2,
      models: ['desktop-only-gguf'],
      favoriteModels: ['desktop-only-gguf'],
      contextLength: 32768,
      reasoningEfforts: ['none'],
      status: 'ok',
      timeoutSec: 180,
    },
    {
      id: 'new-online-api',
      name: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      isOnline: true,
      allowParallel: true,
      maxConcurrent: 4,
      models: ['openai/gpt-4.1', 'anthropic/claude-sonnet-4'],
      favoriteModels: ['openai/gpt-4.1'],
      contextLength: 128000,
      reasoningEfforts: ['low', 'medium', 'high'],
      status: 'ok',
      timeoutSec: 120,
    },
  ];

  const exportedJson = buildPortableSettingsJson({
    appVersion: '0.3.10',
    deviceName: 'Desktop',
    settings: { ...SEED_SETTINGS, platform: 'windows' },
    providers: desktopProviders,
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });
  const exportedObj = JSON.parse(exportedJson);
  const exportedLocal = exportedObj.providers.find((p: ProviderConfig) => p.id === 'local-llama-desktop');
  const exportedOnline = exportedObj.providers.find((p: ProviderConfig) => p.id === 'new-online-api');
  assert.deepEqual(exportedLocal.models, []);
  assert.deepEqual(exportedLocal.favoriteModels, []);
  assert.deepEqual(exportedOnline.favoriteModels, []);
  assert.deepEqual(exportedOnline.models, ['openai/gpt-4.1', 'anthropic/claude-sonnet-4']);

  // Simulate legacy incoming payload that still contains foreign local models and favorites
  const legacyIncomingJson = JSON.stringify({
    ...exportedObj,
    providers: desktopProviders,
  });

  const merged = parseAndMergePortableSettings(legacyIncomingJson, {
    settings: { ...SEED_SETTINGS, platform: 'linux' },
    providers: localProviders,
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });

  // Existing local provider matched by normalized baseUrl updates shared config, keeps local models/favorites/key/status
  const matched = merged.providers.find((p) => p.id === 'local-llama');
  assert.ok(matched);
  assert.equal(matched.name, 'Local llama-swap (Shared)');
  assert.equal(matched.allowParallel, true);
  assert.equal(matched.maxConcurrent, 4);
  assert.equal(matched.timeoutSec, 300);
  assert.equal(matched.apiKeyMasked, 'local-key');
  assert.equal(matched.status, 'ok');
  assert.deepEqual(matched.models, ['qwen3-laptop-4b', 'gemma-local']);
  assert.deepEqual(matched.favoriteModels, ['qwen3-laptop-4b']);

  // Newly synced local provider starts empty without leaking foreign models/favorites
  const addedLocal = merged.providers.find((p) => p.id === 'new-local-pc');
  assert.ok(addedLocal);
  assert.deepEqual(addedLocal.models, []);
  assert.deepEqual(addedLocal.favoriteModels, []);

  // Newly synced online provider keeps initial model seed, but clears favorites
  const addedOnline = merged.providers.find((p) => p.id === 'new-online-api');
  assert.ok(addedOnline);
  assert.deepEqual(addedOnline.models, ['openai/gpt-4.1', 'anthropic/claude-sonnet-4']);
  assert.deepEqual(addedOnline.favoriteModels, []);

  // Local-only provider missing from incoming is preserved unchanged
  const keptLocalOnly = merged.providers.find((p) => p.id === 'only-local');
  assert.ok(keptLocalOnly);
  assert.deepEqual(keptLocalOnly.models, ['ollama-dev-model']);
  assert.deepEqual(keptLocalOnly.favoriteModels, ['ollama-dev-model']);

  // Differing only in models / favoriteModels / status must NOT trigger a sync conflict
  const basePayload = {
    ...exportedObj,
    exportedAt: '2026-12-22T12:00:00.000Z',
    providers: [
      { ...localProviders[0], models: ['base-model'], favoriteModels: [], status: 'limit' as const },
    ],
  };
  const localPayload = {
    ...basePayload,
    exportedAt: '2026-12-22T12:05:00.000Z',
    providers: [
      { ...localProviders[0], models: ['laptop-model-a'], favoriteModels: ['laptop-model-a'], status: 'ok' as const },
    ],
  };
  const incomingPayload = {
    ...basePayload,
    exportedAt: '2026-12-22T12:10:00.000Z',
    providers: [
      { ...localProviders[0], models: ['pc-model-z'], favoriteModels: ['pc-model-z'], status: 'unavailable' as const },
    ],
  };
  const analysis = analyzeSyncConflict({
    basePayload,
    localPayload,
    incomingPayload,
    localUpdatedAt: '2026-12-22T12:05:00.000Z',
  });
  assert.equal(analysis.hasConflict, false);
  assert.equal(analysis.items.length, 0);
});




