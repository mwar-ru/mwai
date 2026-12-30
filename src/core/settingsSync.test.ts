import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_PROVIDER_ID,
  analyzeSyncConflict,
  analyzeSyncWriteGuard,
  buildActiveSyncConfigMeta,
  buildConflictSectionDiffs,
  buildPortableSettingsJson,
  computePortableSettingsDiff,
  ensurePollinationsProvider,
  extractRemoteActiveWatchDevices,
  extractSyncConfigFileName,
  findMissingOsPathAliases,
  formatSyncMetaTimestampCompact,
  formatSyncMetaTimestampFull,
  hasWatchPresenceDifference,
  haveSamePortableContent,
  parseAndMergePortableSettings,
  resolveSyncConflictSelections,
  threeWayMergePortablePayloads,
  type PortableSettingsPayload,
  type SyncBaseSnapshot,
} from './settingsSync';
import { SEED_PROJECTS, SEED_SETTINGS } from '../data/seedData';
import type {
  McpServerConfig,
  ProjectSession,
  ProviderConfig,
  SelfLearningRule,
  SlashCommandConfig,
} from '../types/mwai';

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

test('analyzeSyncWriteGuard prevents PC #2 from overwriting new slash commands added on PC #1', () => {
  const initialCommands: SlashCommandConfig[] = [
    { command: '/help', description: 'Help', category: 'builtin' },
  ];
  const basePayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-1',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: initialCommands,
      selfLearningRules: [],
    }),
  );
  basePayload.exportedAt = '2026-12-22T09:00:00.000Z';

  // PC #1 adds two new custom slash commands and syncs to OneDrive
  const pc1Commands: SlashCommandConfig[] = [
    ...initialCommands,
    { command: '/deploy', description: 'Deploy app', category: 'custom', script: 'sh:npm run build' },
    { command: '/check', description: 'Run lint', category: 'custom', script: 'sh:npm run lint' },
  ];
  const diskPayloadFromPc1 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-1',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: pc1Commands,
      selfLearningRules: [],
      previousPayload: basePayload,
    }),
  );
  diskPayloadFromPc1.exportedAt = '2026-12-22T10:00:00.000Z';

  // PC #2 launches later with its stale local state (still only /help)
  const stalePc2Local = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-2',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: initialCommands,
      selfLearningRules: [],
    }),
  );
  stalePc2Local.exportedAt = '2026-12-22T10:30:00.000Z';

  // 1) Guard MUST refuse to overwrite disk and MUST ask to pull PC #1's commands instead
  const guardStale = analyzeSyncWriteGuard({
    basePayload,
    localPayload: stalePc2Local,
    diskPayload: diskPayloadFromPc1,
    localUpdatedAt: stalePc2Local.exportedAt,
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardStale.action, 'pull_only');

  // 2) Fresh PC #2 with NO base snapshot pointing at existing OneDrive file must also pull_only
  const guardNoBase = analyzeSyncWriteGuard({
    basePayload: null,
    localPayload: stalePc2Local,
    diskPayload: diskPayloadFromPc1,
    localUpdatedAt: '',
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardNoBase.action, 'pull_only');

  // 3) After PC #2 pulls PC #1's file, portable content is equal -> guard MUST return noop (no clobber / no device-stamp flip!)
  const syncedPc2Local = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-2',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: pc1Commands,
      selfLearningRules: [],
    }),
  );
  assert.equal(haveSamePortableContent(syncedPc2Local, diskPayloadFromPc1), true);
  const guardSynced = analyzeSyncWriteGuard({
    basePayload: diskPayloadFromPc1,
    localPayload: syncedPc2Local,
    diskPayload: diskPayloadFromPc1,
    localUpdatedAt: diskPayloadFromPc1.exportedAt,
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardSynced.action, 'noop');

  // 4) If PC #2 changed theme (appearance) while PC #1 added commands (disjoint edits) -> auto-merges cleanly without losing either!
  const editedPc2Local = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-2',
      settings: { ...SEED_SETTINGS, platform: 'windows', theme: 'light' },
      providers: [],
      mcpServers: [],
      slashCommands: initialCommands,
      selfLearningRules: [],
    }),
  );
  const guardDisjoint = analyzeSyncWriteGuard({
    basePayload,
    localPayload: editedPc2Local,
    diskPayload: diskPayloadFromPc1,
    localUpdatedAt: '2026-12-22T10:25:00.000Z',
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardDisjoint.action, 'merge_and_write');
  if (guardDisjoint.action === 'merge_and_write') {
    const mergedObj = JSON.parse(guardDisjoint.mergedJson);
    assert.equal(mergedObj.settings.theme, 'light');
    assert.ok(mergedObj.slashCommands.some((c: SlashCommandConfig) => c.command === '/deploy'));
  }

  // 4b) If BOTH PC #1 and PC #2 modified the SAME setting (theme: system vs light) -> conflict modal!
  const diskAlsoChangedTheme = {
    ...diskPayloadFromPc1,
    settings: { ...diskPayloadFromPc1.settings, theme: 'system' as const },
  };
  const guardOverlap = analyzeSyncWriteGuard({
    basePayload,
    localPayload: editedPc2Local,
    diskPayload: diskAlsoChangedTheme,
    localUpdatedAt: '2026-12-22T10:25:00.000Z',
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardOverlap.action, 'conflict');

  // 5) When disk matches base (no remote edits) and PC #2 adds a command -> safe to write
  const pc2AddedCmdLocal = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.2',
      deviceName: 'PC-2',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: [
        ...initialCommands,
        { command: '/new', description: 'New', category: 'custom', script: 'sh:echo ok' },
      ],
      selfLearningRules: [],
    }),
  );
  const guardWrite = analyzeSyncWriteGuard({
    basePayload,
    localPayload: pc2AddedCmdLocal,
    diskPayload: basePayload,
    localUpdatedAt: '2026-12-22T10:35:00.000Z',
    currentDeviceName: 'PC-2',
    targetPlatform: 'windows',
  });
  assert.equal(guardWrite.action, 'write');
});

test('threeWayMergePortablePayloads preserves concurrent delayed OneDrive delivery even after local write', () => {
  const baseProj: ProjectSession = {
    id: 'proj-core',
    name: 'mwai',
    rootPath: 'C:\\Dev\\mwai',
    gitBranch: 'main',
    policy: 'auto',
    hasAgentsMd: true,
    agentsFilesCount: 1,
    previewRunning: false,
    previewHtml: '',
    files: [],
    messages: [],
    approvals: [],
    ptyLines: [],
    plan: null,
  };
  const baseCmds: SlashCommandConfig[] = [
    { command: '/help', description: 'Help', category: 'builtin' },
  ];

  // S0 at 09:00 (agreed on both PCs)
  const s0 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.3',
      deviceName: 'PC-1',
      settings: { ...SEED_SETTINGS, platform: 'windows', theme: 'dark' },
      providers: [],
      mcpServers: [],
      slashCommands: baseCmds,
      selfLearningRules: [],
      projects: [baseProj],
    }),
  );
  s0.exportedAt = '2026-12-22T09:00:00.000Z';

  // PC #1 at 10:00 adds /deploy + new project proj-tasky
  const taskyProj: ProjectSession = { ...baseProj, id: 'proj-tasky', name: 'Tasky', rootPath: 'C:\\Dev\\tasky' };
  const sPc1 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.3',
      deviceName: 'PC-1',
      settings: { ...SEED_SETTINGS, platform: 'windows', theme: 'dark' },
      providers: [],
      mcpServers: [],
      slashCommands: [
        ...baseCmds,
        { command: '/deploy', description: 'Deploy', category: 'custom', script: 'sh:npm run build' },
      ],
      selfLearningRules: [],
      projects: [baseProj, taskyProj],
      previousPayload: s0,
    }),
  );
  sPc1.exportedAt = '2026-12-22T10:00:00.000Z';

  // PC #2 boots BEFORE OneDrive downloads sPc1, changes theme + adds /local-cmd + adds proj-notes, and writes S_B locally!
  const notesProj: ProjectSession = { ...baseProj, id: 'proj-notes', name: 'Notes', rootPath: 'C:\\Dev\\notes' };
  const sPc2 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.4.3',
      deviceName: 'PC-2',
      settings: { ...SEED_SETTINGS, platform: 'windows', theme: 'light' },
      providers: [],
      mcpServers: [],
      slashCommands: [
        ...baseCmds,
        { command: '/local-cmd', description: 'Local', category: 'custom', script: 'sh:echo hi' },
      ],
      selfLearningRules: [],
      projects: [baseProj, notesProj],
      previousPayload: s0,
    }),
  );
  sPc2.exportedAt = '2026-12-22T12:00:05.000Z';

  const knownBases: SyncBaseSnapshot[] = [
    { syncedAt: sPc2.exportedAt, localModifiedAt: sPc2.exportedAt, payload: sPc2 },
    { syncedAt: s0.exportedAt, localModifiedAt: s0.exportedAt, payload: s0 },
  ];

  // Now OneDrive delivers sPc1 *after* PC #2 already wrote sPc2 (so primaryBase is sPc2)!
  const merged = threeWayMergePortablePayloads({
    basePayload: sPc2,
    knownBases,
    localPayload: sPc2,
    incomingPayload: sPc1,
    localUpdatedAt: sPc2.exportedAt,
    targetPlatform: 'windows',
  });

  assert.equal(merged.status, 'merged');
  assert.equal(merged.needsApplyLocally, true);
  assert.equal(merged.needsWriteBackToDisk, true);
  assert.equal(merged.mergedPayload.settings.theme, 'light');
  assert.deepEqual(
    merged.mergedPayload.slashCommands.map((c) => c.command).sort(),
    ['/deploy', '/help', '/local-cmd'],
  );
  assert.deepEqual(
    (merged.mergedPayload.projects ?? []).map((p) => p.id).sort(),
    ['proj-core', 'proj-notes', 'proj-tasky'],
  );

  // Also ensure a stale ancestor s0 delivered later NEVER reverts sPc2
  const stale = threeWayMergePortablePayloads({
    basePayload: sPc2,
    knownBases,
    localPayload: sPc2,
    incomingPayload: s0,
    localUpdatedAt: sPc2.exportedAt,
    targetPlatform: 'windows',
  });
  assert.equal(stale.status, 'stale_incoming');
  assert.equal(stale.needsApplyLocally, false);
  assert.equal(stale.needsWriteBackToDisk, true);
});

test('mergePortableProjects replaces untouched SEED_PROJECTS cleanly with synced projects from another PC', () => {
  const realProj: ProjectSession = {
    ...SEED_PROJECTS[0],
    id: 'proj-real-work',
    name: 'mwai-prod',
    rootPath: 'C:\\Users\\alice\\Code\\mwai',
  };
  const jsonFromPc1 = buildPortableSettingsJson({
    appVersion: '0.4.3',
    deviceName: 'PC-1',
    settings: { ...SEED_SETTINGS, platform: 'windows' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [realProj],
  });

  // Fresh PC #2 starts with SEED_PROJECTS and receives realProj from OneDrive
  const imported = parseAndMergePortableSettings(jsonFromPc1, {
    settings: { ...SEED_SETTINGS, platform: 'windows' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: SEED_PROJECTS,
  });

  assert.equal(imported.projects?.length, 1);
  assert.equal(imported.projects?.[0].id, 'proj-real-work');
  assert.equal(imported.projects?.[0].name, 'mwai-prod');
});

test('local provider contextLength, reasoningEfforts, and local model overrides stay strictly device-local while online providers sync', () => {
  const desktopProviders: ProviderConfig[] = [
    {
      id: 'llama-swap',
      name: 'llama-swap (Desktop 5080)',
      baseUrl: 'http://127.0.0.1:8080/v1',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 2,
      models: ['qwen4', 'gemma4-e4b'],
      favoriteModels: ['qwen4'],
      contextLength: 524288,
      reasoningEfforts: ['none', 'low', 'medium', 'high'],
      status: 'ok',
      timeoutSec: 300,
    },
    {
      id: 'custom-rtx-node',
      name: 'Custom Local vLLM',
      baseUrl: 'http://127.0.0.1:9000/v1',
      isOnline: false,
      allowParallel: true,
      maxConcurrent: 2,
      models: ['qwen4-awq'],
      favoriteModels: ['qwen4-awq'],
      contextLength: 262144,
      reasoningEfforts: ['none', 'high'],
      status: 'ok',
      timeoutSec: 300,
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      isOnline: true,
      allowParallel: true,
      maxConcurrent: 4,
      models: ['gemini-2.5-pro'],
      favoriteModels: ['gemini-2.5-pro'],
      contextLength: 1048576,
      reasoningEfforts: ['none', 'low', 'medium', 'high'],
      status: 'ok',
      timeoutSec: 180,
    },
  ];

  const desktopSettings = {
    ...SEED_SETTINGS,
    platform: 'windows' as const,
    modelContextOverrides: {
      'llama-swap::qwen4': 524288,
      'custom-rtx-node::qwen4-awq': 262144,
      'gemini::gemini-2.5-pro': 1048576,
    },
    modelReasoningOverrides: {
      'llama-swap::qwen4': 'high' as const,
      'custom-rtx-node::qwen4-awq': 'high' as const,
      'gemini::gemini-2.5-pro': 'medium' as const,
    },
  };

  // 1. Export from Desktop MUST strip local model overrides and hardware-specific local context/reasoning
  const exportedJson = buildPortableSettingsJson({
    appVersion: '0.5.6',
    deviceName: 'Desktop RTX 5080',
    settings: desktopSettings,
    providers: desktopProviders,
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });
  const exportedPayload = JSON.parse(exportedJson);
  assert.equal(exportedPayload.settings.modelContextOverrides['llama-swap::qwen4'], undefined);
  assert.equal(exportedPayload.settings.modelContextOverrides['custom-rtx-node::qwen4-awq'], undefined);
  assert.equal(exportedPayload.settings.modelContextOverrides['gemini::gemini-2.5-pro'], 1048576);
  assert.equal(exportedPayload.settings.modelReasoningOverrides['llama-swap::qwen4'], undefined);
  assert.equal(exportedPayload.settings.modelReasoningOverrides['custom-rtx-node::qwen4-awq'], undefined);
  assert.equal(exportedPayload.settings.modelReasoningOverrides['gemini::gemini-2.5-pro'], 'medium');

  const exportedLocalProv = exportedPayload.providers.find((p: ProviderConfig) => p.id === 'llama-swap');
  const exportedOnlineProv = exportedPayload.providers.find((p: ProviderConfig) => p.id === 'gemini');
  assert.notEqual(exportedLocalProv.contextLength, 524288);
  assert.equal(exportedOnlineProv.contextLength, 1048576);
  assert.deepEqual(exportedOnlineProv.reasoningEfforts, ['none', 'low', 'medium', 'high']);

  // 2. Importing a LEGACY sync file from Laptop that STILL contains 64k overrides for qwen4
  //    MUST NOT overwrite Desktop's 512k context or 'high' reasoning, while STILL syncing Gemini!
  const legacyLaptopPayload = {
    format: 'mwai-settings-v2',
    exportedAt: '2026-12-23T15:30:00.000Z',
    appVersion: '0.5.4',
    sourcePlatform: 'windows',
    exportedByDevice: 'Laptop 16GB',
    settings: {
      ...SEED_SETTINGS,
      theme: 'light',
      modelContextOverrides: {
        'llama-swap::qwen4': 65536,
        'custom-rtx-node::qwen4-awq': 32768,
        'gemini::gemini-2.5-pro': 256000,
      },
      modelReasoningOverrides: {
        'llama-swap::qwen4': 'low',
        'custom-rtx-node::qwen4-awq': 'none',
        'gemini::gemini-2.5-pro': 'high',
      },
    },
    providers: [
      {
        id: 'llama-swap',
        name: 'llama-swap (Shared Name)',
        baseUrl: 'http://127.0.0.1:8080/v1',
        isOnline: false,
        allowParallel: false,
        maxConcurrent: 1,
        models: ['qwen4'],
        favoriteModels: ['qwen4'],
        contextLength: 65536,
        reasoningEfforts: ['none', 'low'],
        status: 'ok',
        timeoutSec: 240,
      },
      {
        id: 'custom-rtx-node',
        name: 'Custom Local vLLM',
        baseUrl: 'http://127.0.0.1:9000/v1',
        isOnline: false,
        allowParallel: true,
        maxConcurrent: 2,
        models: ['qwen4-awq'],
        favoriteModels: [],
        contextLength: 32768,
        reasoningEfforts: ['none'],
        status: 'ok',
        timeoutSec: 300,
      },
      {
        id: 'gemini',
        name: 'Google Gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        isOnline: true,
        allowParallel: true,
        maxConcurrent: 6,
        models: ['gemini-2.5-pro'],
        favoriteModels: ['gemini-2.5-pro'],
        contextLength: 2000000,
        reasoningEfforts: ['none', 'medium', 'high'],
        status: 'ok',
        timeoutSec: 180,
      },
    ],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  };

  const mergedOnDesktop = parseAndMergePortableSettings(JSON.stringify(legacyLaptopPayload), {
    settings: desktopSettings,
    providers: desktopProviders,
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
  });

  // Desktop's RTX 5080 local provider & model limits MUST stay 512k / 256k / high!
  const desktopLlama = mergedOnDesktop.providers.find((p) => p.id === 'llama-swap')!;
  const desktopCustom = mergedOnDesktop.providers.find((p) => p.id === 'custom-rtx-node')!;
  const desktopGemini = mergedOnDesktop.providers.find((p) => p.id === 'gemini')!;
  assert.equal(desktopLlama.contextLength, 524288);
  assert.deepEqual(desktopLlama.reasoningEfforts, ['none', 'low', 'medium', 'high']);
  // Shared non-hardware provider fields still sync
  assert.equal(desktopLlama.name, 'llama-swap (Shared Name)');
  assert.equal(desktopLlama.timeoutSec, 240);
  assert.equal(desktopCustom.contextLength, 262144);
  assert.deepEqual(desktopCustom.reasoningEfforts, ['none', 'high']);

  assert.equal(mergedOnDesktop.settings.modelContextOverrides?.['llama-swap::qwen4'], 524288);
  assert.equal(mergedOnDesktop.settings.modelContextOverrides?.['custom-rtx-node::qwen4-awq'], 262144);
  assert.equal(mergedOnDesktop.settings.modelReasoningOverrides?.['llama-swap::qwen4'], 'high');
  assert.equal(mergedOnDesktop.settings.modelReasoningOverrides?.['custom-rtx-node::qwen4-awq'], 'high');

  // Online provider settings & overrides MUST sync from laptop!
  assert.equal(desktopGemini.contextLength, 2000000);
  assert.deepEqual(desktopGemini.reasoningEfforts, ['none', 'medium', 'high']);
  assert.equal(mergedOnDesktop.settings.modelContextOverrides?.['gemini::gemini-2.5-pro'], 256000);
  assert.equal(mergedOnDesktop.settings.modelReasoningOverrides?.['gemini::gemini-2.5-pro'], 'high');
  assert.equal(mergedOnDesktop.settings.theme, 'light');
});

test('changing local provider n_ctx / reasoningEfforts or local model overrides triggers zero sync diff, conflict, or disk writes', () => {
  const makePayload = (
    localCtx: number,
    localEfforts: ProviderConfig['reasoningEfforts'],
    qwenCtx: number,
    qwenEffort: 'low' | 'high',
    theme: 'dark' | 'light' = 'dark',
    extraCmd?: SlashCommandConfig,
  ) =>
    JSON.parse(
      buildPortableSettingsJson({
        appVersion: '0.5.6',
        deviceName: 'PC',
        settings: {
          ...SEED_SETTINGS,
          platform: 'windows',
          theme,
          modelContextOverrides: {
            'llama-swap::qwen4': qwenCtx,
            'gemini::gemini-2.5-pro': 1048576,
          },
          modelReasoningOverrides: {
            'llama-swap::qwen4': qwenEffort,
            'gemini::gemini-2.5-pro': 'medium',
          },
        },
        providers: [
          {
            id: 'llama-swap',
            name: 'llama-swap',
            baseUrl: 'http://127.0.0.1:8080/v1',
            isOnline: false,
            allowParallel: true,
            maxConcurrent: 2,
            models: ['qwen4'],
            favoriteModels: ['qwen4'],
            contextLength: localCtx,
            reasoningEfforts: localEfforts,
            status: 'ok',
            timeoutSec: 300,
          },
        ],
        mcpServers: [],
        slashCommands: extraCmd ? [extraCmd] : [],
        selfLearningRules: [],
      }),
    );

  const laptopSnapshot = makePayload(65536, ['none', 'low'], 65536, 'low');
  const desktopSnapshot = makePayload(524288, ['none', 'low', 'medium', 'high'], 524288, 'high');

  assert.equal(haveSamePortableContent(laptopSnapshot, desktopSnapshot), true);
  assert.deepEqual(
    computePortableSettingsDiff(laptopSnapshot, {
      settings: desktopSnapshot.settings,
      providers: desktopSnapshot.providers,
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      platform: 'windows',
    }),
    [],
  );

  const conflict = analyzeSyncConflict({
    basePayload: laptopSnapshot,
    localPayload: desktopSnapshot,
    incomingPayload: laptopSnapshot,
    localUpdatedAt: '2026-12-23T16:00:00.000Z',
  });
  assert.equal(conflict.hasConflict, false);

  const guard = analyzeSyncWriteGuard({
    basePayload: laptopSnapshot,
    localPayload: desktopSnapshot,
    diskPayload: laptopSnapshot,
    localUpdatedAt: '2026-12-23T16:00:00.000Z',
    currentDeviceName: 'Desktop 5080',
    targetPlatform: 'windows',
  });
  assert.equal(guard.action, 'noop');

  // Even against a LEGACY unstripped disk payload with 64k on llama-swap::qwen4,
  // concurrent disjoint edits (Desktop changes theme, Laptop adds a slash command)
  // auto-merge cleanly with ZERO conflict and strip local overrides from the merged output!
  const legacyDiskWithCmd = {
    ...makePayload(65536, ['none', 'low'], 65536, 'low', 'dark', {
      command: '/deploy',
      description: 'Run deploy checks',
      category: 'custom',
      script: 'Run deploy checks',
    }),
    settings: {
      ...laptopSnapshot.settings,
      modelContextOverrides: {
        'llama-swap::qwen4': 65536,
        'gemini::gemini-2.5-pro': 1048576,
      },
      modelReasoningOverrides: {
        'llama-swap::qwen4': 'low',
        'gemini::gemini-2.5-pro': 'medium',
      },
    },
    providers: [
      {
        ...laptopSnapshot.providers[0],
        contextLength: 65536,
        reasoningEfforts: ['none', 'low'],
      },
    ],
  };

  const desktopLight = makePayload(524288, ['none', 'low', 'medium', 'high'], 524288, 'high', 'light');
  const mergeRes = threeWayMergePortablePayloads({
    basePayload: laptopSnapshot,
    localPayload: desktopLight,
    incomingPayload: legacyDiskWithCmd,
    localUpdatedAt: '2026-12-23T16:05:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(mergeRes.status, 'merged');
  assert.equal(mergeRes.analysis.hasConflict, false);
  assert.equal(mergeRes.mergedPayload.settings.theme, 'light');
  assert.equal(mergeRes.mergedPayload.slashCommands.length, 1);
  assert.equal(mergeRes.mergedPayload.settings.modelContextOverrides?.['llama-swap::qwen4'], undefined);
  assert.equal(mergeRes.mergedPayload.settings.modelReasoningOverrides?.['llama-swap::qwen4'], undefined);
  assert.equal(mergeRes.mergedPayload.settings.modelContextOverrides?.['gemini::gemini-2.5-pro'], 1048576);
});

test('selfLearningRules hitCount/updatedAt bumps and auto-rule updates silently merge without conflict modal', () => {
  const makeRules = (hitA: number, tsA: string, extraText?: string, extraTs = tsA): SelfLearningRule[] => {
    const list: SelfLearningRule[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `mem-global-${idx + 1}`,
      scope: 'global' as const,
      category: 'workflow' as const,
      ruleText: `Rule #${idx + 1}`,
      source: 'auto' as const,
      enabled: true,
      hitCount: idx === 0 ? hitA : 1,
      updatedAt: idx === 0 ? tsA : '2026-12-23T22:00:00.000Z',
    }));
    list.push({
      id: 'mem-auto-61',
      scope: 'global',
      category: 'build',
      ruleText: extraText ?? 'Always run npm run build before tag',
      source: 'auto',
      enabled: true,
      hitCount: 1,
      updatedAt: extraTs,
    });
    return list;
  };

  const makePayloadWithRules = (deviceName: string, exportedAt: string, rules: SelfLearningRule[]) => {
    const p = JSON.parse(
      buildPortableSettingsJson({
        appVersion: '0.6.1',
        deviceName,
        settings: { ...SEED_SETTINGS, platform: 'windows' },
        providers: [],
        mcpServers: [],
        slashCommands: [],
        selfLearningRules: rules,
      }),
    );
    p.exportedAt = exportedAt;
    return p;
  };

  const base = makePayloadWithRules(
    'Laptop',
    '2026-12-24T01:10:00.000Z',
    makeRules(1, '2026-12-24T01:10:00.000Z'),
  );
  // Local device only bumped hitCount/updatedAt at 01:14, incoming added/updated an auto rule at 01:37 (still 61 rules)
  const localHitOnly = makePayloadWithRules(
    'Laptop',
    '2026-12-24T01:14:00.000Z',
    makeRules(2, '2026-12-24T01:14:00.000Z'),
  );
  const incomingSameHit = makePayloadWithRules(
    'MWAR-T1',
    '2026-12-24T01:37:00.000Z',
    makeRules(4, '2026-12-24T01:37:00.000Z'),
  );

  // Pure hitCount/updatedAt bumps must be treated as identical content -> zero dialog!
  assert.equal(haveSamePortableContent(localHitOnly, incomingSameHit), true);
  const identicalMerge = threeWayMergePortablePayloads({
    basePayload: base,
    localPayload: localHitOnly,
    incomingPayload: incomingSameHit,
    localUpdatedAt: '2026-12-24T01:14:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(identicalMerge.status, 'identical');
  assert.equal(identicalMerge.analysis.hasConflict, false);

  // Even if incoming also updated an auto rule on MWAR-T1 (01:37) while local bumped hitCount (01:14) -> pull_incoming silently!
  const incomingAutoUpdated = makePayloadWithRules(
    'MWAR-T1',
    '2026-12-24T01:37:00.000Z',
    makeRules(3, '2026-12-24T01:37:00.000Z', 'Always run npm run build and tsx tests', '2026-12-24T01:37:00.000Z'),
  );
  const pullRes = threeWayMergePortablePayloads({
    basePayload: base,
    localPayload: localHitOnly,
    incomingPayload: incomingAutoUpdated,
    localUpdatedAt: '2026-12-24T01:14:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(pullRes.status, 'pull_incoming');
  assert.equal(pullRes.analysis.hasConflict, false);

  // Even if BOTH sides updated an unpinned auto rule with same ID without common base -> silently pick newer (01:37)!
  const localAutoChanged = makePayloadWithRules(
    'Laptop',
    '2026-12-24T01:14:00.000Z',
    makeRules(2, '2026-12-24T01:14:00.000Z', 'Laptop auto-note', '2026-12-24T01:14:00.000Z'),
  );
  const autoConcurrent = threeWayMergePortablePayloads({
    basePayload: null,
    localPayload: localAutoChanged,
    incomingPayload: incomingAutoUpdated,
    localUpdatedAt: '2026-12-24T01:14:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(autoConcurrent.analysis.hasConflict, false);
  const finalAuto61 = autoConcurrent.mergedPayload.selfLearningRules.find((r) => r.id === 'mem-auto-61');
  assert.equal(finalAuto61?.ruleText, 'Always run npm run build and tsx tests');
});

test('real sync conflicts populate concrete per-field and per-item diffs for UI inspection', () => {
  const baseRule: SelfLearningRule = {
    id: 'rule-manual-1',
    scope: 'global',
    category: 'workflow',
    ruleText: 'Use strict TypeScript checks',
    source: 'manual',
    enabled: true,
    pinned: true,
    updatedAt: '2026-12-24T01:00:00.000Z',
  };
  const makeSnap = (
    theme: 'dark' | 'light' | 'system',
    ruleText: string,
    agentPrompt: string,
    exportedAt: string,
  ) => {
    const p = JSON.parse(
      buildPortableSettingsJson({
        appVersion: '0.6.1',
        deviceName: 'PC',
        settings: {
          ...SEED_SETTINGS,
          platform: 'windows',
          theme,
          promptTemplates: {
            ...(SEED_SETTINGS.promptTemplates ?? {}),
            chatBaseTemplate: SEED_SETTINGS.promptTemplates?.chatBaseTemplate ?? 'Chat base template',
            agentBaseTemplate: agentPrompt,
          },
        },
        providers: [],
        mcpServers: [],
        slashCommands: [],
        selfLearningRules: [{ ...baseRule, ruleText }],
      }),
    );
    p.exportedAt = exportedAt;
    return p;
  };

  const base = makeSnap('dark', 'Use strict TypeScript checks', 'Base prompt body line', '2026-12-24T01:00:00.000Z');
  const local = makeSnap('light', 'Local manual rule text', 'Local prompt body line', '2026-12-24T01:14:00.000Z');
  const incoming = makeSnap('system', 'Incoming manual rule text', 'Incoming prompt body line', '2026-12-24T01:37:00.000Z');

  const mergeRes = threeWayMergePortablePayloads({
    basePayload: base,
    localPayload: local,
    incomingPayload: incoming,
    localUpdatedAt: '2026-12-24T01:14:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(mergeRes.status, 'conflict');

  const appearanceItem = mergeRes.analysis.items.find((i) => i.id === 'appearance');
  assert.ok(appearanceItem?.diffs?.some((d) => d.label === 'Тема' && d.localValue === 'light' && d.incomingValue === 'system'));

  const promptsItem = mergeRes.analysis.items.find((i) => i.id === 'prompts');
  assert.ok(promptsItem?.diffs?.some((d) => d.label === 'Инструкция Агента' && d.localValue.includes('Local') && d.incomingValue.includes('Incoming')));

  const rulesItem = mergeRes.analysis.items.find((i) => i.id === 'rules');
  assert.ok(rulesItem?.diffs?.some((d) => d.localValue.includes('Local manual rule text') && d.incomingValue.includes('Incoming manual rule text')));
});

test('portable project sync preserves crossAccess settings and surfaces project diffs cleanly', () => {
  const mkProj = (projectsMode: 'read' | 'read_write', allowedRemoteRepos: string[]) => ({
    id: 'proj-mgr',
    name: 'Manager',
    rootPath: '',
    gitBranch: 'main',
    policy: 'auto' as const,
    hasAgentsMd: false,
    agentsFilesCount: 0,
    previewRunning: false,
    previewHtml: '',
    files: [],
    approvals: [],
    ptyLines: [],
    messages: [],
    crossAccess: {
      isManagerMode: true,
      projectsScope: 'selected' as const,
      allowedProjectIds: ['proj-a'],
      projectsMode,
      remoteReposEnabled: true,
      remoteReposScope: 'selected' as const,
      allowedRemoteRepos,
      remoteReposMode: 'read' as const,
    },
  });

  const makeSnap = (
    projectsMode: 'read' | 'read_write',
    allowedRemoteRepos: string[],
    exportedAt: string,
  ) => {
    const p = JSON.parse(
      buildPortableSettingsJson({
        appVersion: '0.6.2',
        deviceName: 'PC',
        settings: { ...SEED_SETTINGS, platform: 'windows' },
        providers: [],
        mcpServers: [],
        slashCommands: [],
        selfLearningRules: [],
        projects: [mkProj(projectsMode, allowedRemoteRepos)],
      }),
    );
    p.exportedAt = exportedAt;
    return p;
  };

  const base = makeSnap('read', ['mwar-ru/one'], '2026-12-24T02:00:00.000Z');
  const incoming = makeSnap('read_write', ['mwar-ru/one', 'mwar-ru/two'], '2026-12-24T02:10:00.000Z');

  // Fast-forward cleanly preserves incoming crossAccess
  const pullRes = threeWayMergePortablePayloads({
    basePayload: base,
    localPayload: base,
    incomingPayload: incoming,
    localUpdatedAt: '2026-12-24T02:00:00.000Z',
    targetPlatform: 'windows',
  });
  assert.equal(pullRes.status, 'pull_incoming');
  const mergedProj = pullRes.mergedPayload.projects?.[0];
  assert.ok(mergedProj);
  assert.equal(mergedProj.crossAccess?.isManagerMode, true);
  assert.equal(mergedProj.crossAccess?.projectsMode, 'read_write');
  assert.deepEqual(mergedProj.crossAccess?.allowedRemoteRepos, [
    'mwar-ru/one',
    'mwar-ru/two',
  ]);
});

test('device-local settings (keepAwakeMode, autoCheckUpdates, incompatible hook log path) never overwrite other devices', () => {
  const pcExportRaw = buildPortableSettingsJson({
    appVersion: '0.6.3',
    deviceName: 'MainPC',
    settings: {
      ...SEED_SETTINGS,
      platform: 'windows',
      theme: 'light',
      keepAwakeMode: 'always',
      keepAwakeDesktop: true,
      autoCheckUpdates: false,
      minimizeToTray: true,
      autostartEnabled: true,
      telegramHookLogFilePath: 'C:\\Users\\user\\OneDrive\\tg-events.json',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [],
  });
  const pcExported = JSON.parse(pcExportRaw);
  assert.equal(pcExported.settings.keepAwakeMode, undefined);
  assert.equal(pcExported.settings.keepAwakeDesktop, undefined);
  assert.equal(pcExported.settings.autoCheckUpdates, undefined);
  assert.equal(pcExported.settings.minimizeToTray, undefined);
  assert.equal(pcExported.settings.autostartEnabled, undefined);

  // Even importing a legacy sync file that still includes keepAwakeMode/autoCheckUpdates
  // must preserve the receiving device's own power/tray/update preferences and reject Windows paths on Android
  const legacyPayload = JSON.stringify({
    format: 'mwai-settings-v2',
    exportedAt: '2026-12-24T03:05:00.000Z',
    exportedByDevice: 'LegacyPC',
    sourcePlatform: 'windows',
    appVersion: '0.6.2',
    settings: {
      ...SEED_SETTINGS,
      platform: 'windows',
      theme: 'light',
      keepAwakeDesktop: false,
      keepAwakeMode: 'off',
      autoCheckUpdates: false,
      telegramHookLogFilePath: 'C:\\Users\\user\\OneDrive\\tg-events.json',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    projects: [],
  });

  const mergedOnAndroid = parseAndMergePortableSettings(legacyPayload, {
    settings: {
      ...SEED_SETTINGS,
      platform: 'android',
      keepAwakeMode: 'model_and_watch',
      keepAwakeDesktop: true,
      autoCheckUpdates: true,
      telegramHookLogFilePath: '/storage/emulated/0/mwai/tg.json',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [],
    deviceName: 'Pixel 9',
  });
  // Shared setting synced, device-local settings preserved, Windows path skipped on Android
  assert.equal(mergedOnAndroid.settings.theme, 'light');
  assert.equal(mergedOnAndroid.settings.keepAwakeMode, 'model_and_watch');
  assert.equal(mergedOnAndroid.settings.keepAwakeDesktop, true);
  assert.equal(mergedOnAndroid.settings.autoCheckUpdates, true);
  assert.equal(mergedOnAndroid.settings.telegramHookLogFilePath, '/storage/emulated/0/mwai/tg.json');
  assert.ok(mergedOnAndroid.skippedIncompatiblePaths.some((p) => p.includes('telegramHookLogFilePath')));
});

test('per-project Watch activation stays strictly local while sharing non-conflicting remoteWatchDevices presence', () => {
  const baseProjPc1: ProjectSession = {
    ...SEED_PROJECTS[0],
    id: 'proj-app',
    name: 'App',
    rootPath: 'C:\\Dev\\App',
    policy: 'watch',
    portablePolicy: 'build',
    watchConfig: {
      enabled: true,
      intervalSec: 60,
      watchCi: true,
      watchGit: true,
      watchFiles: false,
      autoUpdateDigest: true,
    },
    watchState: {
      running: true,
      checkCount: 5,
    },
  };

  // Device 1 (MainPC) has Watch active; export must NEVER export policy='watch' or watchConfig.enabled=true
  const pc1Json = buildPortableSettingsJson({
    appVersion: '0.6.3',
    deviceName: 'MainPC (Windows)',
    settings: { ...SEED_SETTINGS, platform: 'windows' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [baseProjPc1],
  });
  const pc1Payload = JSON.parse(pc1Json);
  assert.equal(pc1Payload.projects[0].policy, 'build');
  assert.equal(pc1Payload.projects[0].watchConfig.enabled, undefined);
  assert.equal(pc1Payload.projects[0].watchDevices?.length, 1);
  assert.equal(pc1Payload.projects[0].watchDevices?.[0]?.deviceName, 'MainPC (Windows)');
  assert.equal(pc1Payload.projects[0].watchDevices?.[0]?.active, true);

  // Device 2 (Laptop) imports MainPC config while keeping Watch OFF locally
  const laptopProj: ProjectSession = {
    ...baseProjPc1,
    policy: 'auto',
    portablePolicy: 'auto',
    watchConfig: { ...baseProjPc1.watchConfig!, enabled: false },
    watchState: { running: false, checkCount: 0 },
  };
  const laptopMerged = parseAndMergePortableSettings(pc1Json, {
    settings: { ...SEED_SETTINGS, platform: 'linux', remoteClientDeviceName: 'Laptop' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [laptopProj],
    deviceName: 'Laptop',
  });
  const laptopResultProj = laptopMerged.projects![0];
  assert.equal(laptopResultProj.policy, 'build');
  assert.equal(laptopResultProj.watchConfig?.enabled, false);
  assert.equal(laptopResultProj.watchState?.running, false);
  assert.equal(laptopResultProj.remoteWatchDevices?.length, 1);
  assert.equal(laptopResultProj.remoteWatchDevices?.[0]?.deviceName, 'MainPC (Windows)');

  // Legacy payload that literally stored policy:'watch' still must NOT auto-enable Watch on Laptop
  const legacyWatchJson = JSON.stringify({
    ...pc1Payload,
    projects: [
      {
        ...pc1Payload.projects[0],
        policy: 'watch',
        watchConfig: { ...pc1Payload.projects[0].watchConfig, enabled: true },
      },
    ],
  });
  const fromLegacyNewProj = parseAndMergePortableSettings(legacyWatchJson, {
    settings: { ...SEED_SETTINGS, platform: 'linux' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [],
    deviceName: 'Laptop',
  });
  assert.equal(fromLegacyNewProj.projects?.[0]?.policy, 'auto');
  assert.equal(fromLegacyNewProj.projects?.[0]?.watchConfig?.enabled, false);
  assert.equal(fromLegacyNewProj.projects?.[0]?.watchState?.running, false);

  // Toggling Watch on MainPC must produce ZERO portable diff and trigger lightweight presence update via analyzeSyncWriteGuard
  const pc1OffJson = buildPortableSettingsJson({
    appVersion: '0.6.3',
    deviceName: 'MainPC (Windows)',
    settings: { ...SEED_SETTINGS, platform: 'windows' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [
      {
        ...baseProjPc1,
        policy: 'build',
        watchConfig: { ...baseProjPc1.watchConfig!, enabled: false },
        watchState: { running: false, checkCount: 5 },
      },
    ],
    previousPayload: pc1Payload,
  });
  const pc1OffPayload = JSON.parse(pc1OffJson);
  assert.equal(haveSamePortableContent(pc1Payload, pc1OffPayload), true);
  assert.equal(hasWatchPresenceDifference(pc1OffPayload, pc1Payload, 'MainPC (Windows)'), true);
  assert.deepEqual(extractRemoteActiveWatchDevices(pc1Payload.projects[0].watchDevices, 'MainPC (Windows)'), []);

  const guard = analyzeSyncWriteGuard({
    basePayload: pc1Payload,
    localPayload: pc1OffPayload,
    diskPayload: pc1Payload,
    currentDeviceName: 'MainPC (Windows)',
    targetPlatform: 'windows',
  });
  assert.equal(guard.action, 'merge_and_write');
});

test('older app version never overwrites newer shared config, unknown fields, or watchDevices', () => {
  const newerDiskPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.6.4',
      deviceName: 'MainPC (Windows)',
      settings: { ...SEED_SETTINGS, platform: 'windows', theme: 'light' },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [
        {
          ...SEED_PROJECTS[0],
          id: 'proj-mwai',
          name: 'mwai',
          remoteRepo: 'mwar-ru/mwai',
          rootPath: 'C:\\Projects\\mwai',
          policy: 'watch',
          portablePolicy: 'auto',
          watchState: { running: true, checkCount: 3 },
        },
      ],
    }),
  );
  // Simulate future schema fields added by a newer version
  newerDiskPayload.futureTopLevelFlag = { v: 2 };
  newerDiskPayload.settings.futureSetting = 'keep-me';
  newerDiskPayload.projects[0].futureProjectOption = true;
  newerDiskPayload.exportedAt = '2026-12-24T10:00:00.000Z';

  // Simulate an older device (e.g. 0.5.5) that thinks its local config is newer or changed OS path aliases
  const olderLocalPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.5.5',
      deviceName: 'Laptop (Linux)',
      settings: {
        ...SEED_SETTINGS,
        platform: 'linux',
        theme: 'dark',
        chatsFolder: '/home/user/mwai-chats',
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [
        {
          ...SEED_PROJECTS[0],
          id: 'proj-mwai',
          name: 'mwai',
          remoteRepo: 'mwar-ru/mwai',
          rootPath: '/home/user/mwai',
          policy: 'auto',
          watchState: { running: false, checkCount: 0 },
        },
      ],
    }),
  );
  olderLocalPayload.exportedAt = '2026-12-24T12:00:00.000Z';

  const guard = analyzeSyncWriteGuard({
    basePayload: null,
    localPayload: olderLocalPayload,
    diskPayload: newerDiskPayload,
    localUpdatedAt: '2026-12-24T12:00:00.000Z',
    currentDeviceName: 'Laptop (Linux)',
    targetPlatform: 'linux',
  });
  assert.equal(guard.action, 'pull_only');
  assert.equal(guard.blockedByNewerAppVersion, true);

  const mergeRes = threeWayMergePortablePayloads({
    basePayload: olderLocalPayload,
    localPayload: olderLocalPayload,
    incomingPayload: newerDiskPayload,
    localUpdatedAt: '2026-12-24T12:00:00.000Z',
    targetPlatform: 'linux',
  });
  assert.equal(mergeRes.status, 'pull_incoming');
  assert.equal(mergeRes.needsWriteBackToDisk, false);
  assert.equal(mergeRes.incomingIsNewerAppVersion, true);
  assert.equal(mergeRes.mergedPayload.appVersion, '0.6.4');
  assert.deepEqual(mergeRes.mergedPayload.futureTopLevelFlag, { v: 2 });
  assert.equal((mergeRes.mergedPayload.settings as Record<string, unknown>).futureSetting, 'keep-me');
  assert.equal(mergeRes.mergedPayload.projects?.[0]?.watchDevices?.[0]?.deviceName, 'MainPC (Windows)');
  assert.equal(mergeRes.mergedPayload.projects?.[0]?.watchDevices?.[0]?.active, true);
  assert.equal(mergeRes.mergedPayload.platformPaths?.linux?.chatsFolder, '/home/user/mwai-chats');

  // Rebuilding JSON with previousPayload preserves unknown fields & remote watchDevices
  // even when the local device has empty remoteWatchDevices (e.g. right after OS path alias setup)
  const parsed = parseAndMergePortableSettings(JSON.stringify(newerDiskPayload), {
    settings: { ...SEED_SETTINGS, platform: 'linux', chatsFolder: '/home/user/mwai-chats' },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [
      {
        ...SEED_PROJECTS[0],
        id: 'proj-mwai',
        name: 'mwai',
        remoteRepo: 'mwar-ru/mwai',
        rootPath: '/home/user/mwai',
        policy: 'auto',
      },
    ],
    deviceName: 'Laptop (Linux)',
  });
  assert.equal((parsed.rawPayload.settings as Record<string, unknown>).futureSetting, 'keep-me');
  assert.deepEqual(parsed.rawPayload.futureTopLevelFlag, { v: 2 });

  const rebuilt = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.6.4',
      deviceName: 'Laptop (Linux)',
      settings: parsed.settings,
      providers: parsed.providers,
      mcpServers: parsed.mcpServers,
      slashCommands: parsed.slashCommands,
      selfLearningRules: parsed.selfLearningRules,
      projects: parsed.projects?.map((p) => ({ ...p, remoteWatchDevices: undefined })),
      previousPayload: parsed.rawPayload,
    }),
  );
  assert.deepEqual(rebuilt.futureTopLevelFlag, { v: 2 });
  assert.equal(rebuilt.settings.futureSetting, 'keep-me');
  assert.equal(rebuilt.projects[0].futureProjectOption, true);
  assert.equal(rebuilt.projects[0].watchDevices?.[0]?.deviceName, 'MainPC (Windows)');
  assert.equal(rebuilt.projects[0].watchDevices?.[0]?.active, true);
  // Device-local keys must never leak back through preserveUnknownFields
  assert.equal(rebuilt.settings.keepAwakeMode, undefined);
  assert.equal(rebuilt.settings.autoCheckUpdates, undefined);
});

test('buildActiveSyncConfigMeta extracts version, timestamp, device, newer-version flag, and filename cleanly', () => {
  assert.equal(
    buildActiveSyncConfigMeta({ filePath: '', currentAppVersion: '0.6.4' }),
    null,
  );
  assert.equal(
    extractSyncConfigFileName('C:\\Users\\me\\OneDrive\\mwai-settings.json'),
    'mwai-settings.json',
  );
  assert.equal(
    extractSyncConfigFileName('content://com.android.externalstorage/document/primary%3Amwai%2Fsettings.json'),
    'settings.json',
  );

  const now = new Date(2026, 11, 24, 15, 0, 0);
  const sameDayIso = new Date(2026, 11, 24, 12, 19, 5).toISOString();
  const earlierDayIso = new Date(2026, 10, 3, 9, 4, 7).toISOString();

  assert.equal(formatSyncMetaTimestampCompact(sameDayIso, now), '12:19');
  assert.equal(formatSyncMetaTimestampCompact(earlierDayIso, now), '03.11 09:04');
  assert.equal(formatSyncMetaTimestampFull(earlierDayIso), '03.11.2026 09:04:07');

  const meta = buildActiveSyncConfigMeta({
    filePath: '/shared/mwai-settings.json',
    enabled: true,
    currentAppVersion: '0.6.4',
    snapshot: {
      appVersion: '0.6.5',
      exportedAt: earlierDayIso,
      deviceName: 'Workstation-Win',
      platform: 'windows',
    },
    now,
  });
  assert.ok(meta);
  assert.equal(meta.fileName, 'mwai-settings.json');
  assert.equal(meta.appVersion, '0.6.5');
  assert.equal(meta.deviceName, 'Workstation-Win');
  assert.equal(meta.platform, 'windows');
  assert.equal(meta.isNewerAppVersion, true);
  assert.equal(meta.compactTimestamp, '03.11 09:04');
  assert.equal(meta.fullTimestamp, '03.11.2026 09:04:07');

  const fallbackMeta = buildActiveSyncConfigMeta({
    filePath: '/shared/mwai.json',
    enabled: false,
    currentAppVersion: '0.6.4',
    fallbackHistory: [
      {
        id: 'h1',
        timestamp: sameDayIso,
        deviceName: 'Phone-Android',
        platform: 'android',
        changes: ['Тема'],
      },
    ],
    now,
  });
  assert.ok(fallbackMeta);
  assert.equal(fallbackMeta.deviceName, 'Phone-Android');
  assert.equal(fallbackMeta.compactTimestamp, '12:19');
  assert.equal(fallbackMeta.isNewerAppVersion, false);
});

test('remote Watch device turns stale/offline after missed checks (1m -> ~3.5m, 5m -> ~13.5m) and updates heartbeat cleanly', async () => {
  const {
    getRemoteWatchStaleAfterMs,
    isRemoteWatchDeviceStale,
    partitionRemoteWatchDevices,
  } = await import('./settingsSync');

  // Threshold scaling: 1 min check -> ~3.5 min; 5 min check -> ~13.5 min
  assert.equal(getRemoteWatchStaleAfterMs(60), 210_000);
  assert.equal(getRemoteWatchStaleAfterMs(300), 810_000);

  const nowMs = Date.parse('2026-12-24T12:20:00.000Z');
  const dev1mFresh = {
    deviceName: 'HomePC (Windows)',
    platform: 'windows' as const,
    active: true,
    intervalSec: 60,
    updatedAt: new Date(nowMs - 2 * 60_000).toISOString(), // 2m ago -> still live
  };
  const dev1mStale = {
    deviceName: 'Laptop (Linux)',
    platform: 'linux' as const,
    active: true,
    intervalSec: 60,
    updatedAt: new Date(nowMs - 4 * 60_000).toISOString(), // 4m ago (> 3.5m) -> stale/offline
  };
  const dev5mWait = {
    deviceName: 'Server (Linux)',
    platform: 'linux' as const,
    active: true,
    intervalSec: 300,
    updatedAt: new Date(nowMs - 9 * 60_000).toISOString(), // 9m ago (< 13.5m for 5m interval) -> still live
  };
  const dev5mStale = {
    deviceName: 'OldPC (Windows)',
    platform: 'windows' as const,
    active: true,
    intervalSec: 300,
    updatedAt: new Date(nowMs - 15 * 60_000).toISOString(), // 15m ago (>= 13.5m) -> stale/offline
  };

  assert.equal(isRemoteWatchDeviceStale(dev1mFresh, { nowMs }), false);
  assert.equal(isRemoteWatchDeviceStale(dev1mStale, { nowMs }), true);
  assert.equal(isRemoteWatchDeviceStale(dev5mWait, { nowMs }), false);
  assert.equal(isRemoteWatchDeviceStale(dev5mStale, { nowMs }), true);

  const part = partitionRemoteWatchDevices(
    [dev1mFresh, dev1mStale, dev5mWait, dev5mStale],
    { nowMs },
  );
  assert.equal(part.allActive.length, 4);
  assert.deepEqual(
    part.live.map((d) => d.deviceName),
    ['HomePC (Windows)', 'Server (Linux)'],
  );
  assert.deepEqual(
    part.stale.map((d) => d.deviceName),
    ['Laptop (Linux)', 'OldPC (Windows)'],
  );

  // Heartbeat advances updatedAt on subsequent check without triggering portable conflict or backup noise
  const t0 = '2026-12-24T12:00:00.000Z';
  const t1 = '2026-12-24T12:01:05.000Z';
  const projBase: ProjectSession = {
    ...SEED_PROJECTS[0],
    id: 'proj-watch-hb',
    name: 'WatchHB',
    rootPath: 'C:\\Dev\\WatchHB',
    policy: 'watch',
    portablePolicy: 'auto',
    watchConfig: {
      enabled: true,
      intervalSec: 60,
      watchCi: true,
      watchGit: true,
      watchFiles: false,
      autoUpdateDigest: true,
    },
    watchState: {
      running: true,
      checkCount: 1,
      lastCheckAt: t0,
    },
  };
  const payload0 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.7.3',
      deviceName: 'HomePC (Windows)',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [projBase],
    }),
  );
  assert.equal(payload0.projects[0].watchDevices?.[0]?.updatedAt, t0);
  assert.equal(payload0.projects[0].watchDevices?.[0]?.intervalSec, 60);

  const payload1 = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.7.3',
      deviceName: 'HomePC (Windows)',
      settings: { ...SEED_SETTINGS, platform: 'windows' },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [
        {
          ...projBase,
          watchState: {
            running: true,
            checkCount: 2,
            lastCheckAt: t1,
          },
        },
      ],
      previousPayload: payload0,
    }),
  );
  assert.equal(payload1.projects[0].watchDevices?.[0]?.updatedAt, t1);
  assert.equal(haveSamePortableContent(payload0, payload1), true);
  assert.equal(hasWatchPresenceDifference(payload1, payload0, 'HomePC (Windows)'), true);

  const hbGuard = analyzeSyncWriteGuard({
    basePayload: payload0,
    localPayload: payload1,
    diskPayload: payload0,
    currentDeviceName: 'HomePC (Windows)',
    targetPlatform: 'windows',
  });
  assert.equal(hbGuard.action, 'merge_and_write');
  if (hbGuard.action === 'merge_and_write') {
    assert.equal(hbGuard.isPureWatchPresenceUpdate, true);
  }
});

test('watchAiAnalysis and officeDocumentToolsEnabled normalize defaults in sync and show readable per-field diffs', () => {
  const legacyWatchAi = {
    enabled: true,
    events: {
      ci_failed: true,
      agent_error: true,
      ci_passed: false,
      release_published: false,
      watch_alert: false,
      agent_finished: true,
      agent_approval_needed: false,
    },
    modelMode: 'auto_local' as const,
    providerId: '',
    model: '',
    customInstructions: '',
    onProviderBusy: 'wait' as const,
    busyWaitTimeoutSec: 180,
  };
  const modernWatchAi = {
    ...legacyWatchAi,
    reuseRecentLocalModel: true,
    recentLocalModelWindowSec: 300,
  };

  const legacyPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.7.2',
      deviceName: 'PC-Old (Windows)',
      settings: {
        ...SEED_SETTINGS,
        officeDocumentToolsEnabled: undefined,
        watchAiAnalysis: legacyWatchAi,
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [],
    }),
  );
  const modernPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.7.5',
      deviceName: 'PC-New (Windows)',
      settings: {
        ...SEED_SETTINGS,
        officeDocumentToolsEnabled: true,
        watchAiAnalysis: modernWatchAi,
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [],
    }),
  );

  // Equivalent defaults across versions must produce ZERO false-positive diffs
  assert.equal(haveSamePortableContent(legacyPayload, modernPayload), true);
  const emptyDiffs = buildConflictSectionDiffs({
    id: 'agent',
    localPayload: legacyPayload,
    incomingPayload: modernPayload,
  });
  assert.equal(emptyDiffs.length, 0);

  // Actual Watch AI change produces a readable per-field diff, never a truncated JSON blob
  const modifiedPayload = JSON.parse(
    buildPortableSettingsJson({
      appVersion: '0.7.5',
      deviceName: 'PC-New (Windows)',
      settings: {
        ...SEED_SETTINGS,
        watchAiAnalysis: {
          ...modernWatchAi,
          recentLocalModelWindowSec: 600,
          events: { ...modernWatchAi.events, ci_passed: true },
        },
      },
      providers: [],
      mcpServers: [],
      slashCommands: [],
      selfLearningRules: [],
      projects: [],
    }),
  );
  const realDiffs = buildConflictSectionDiffs({
    id: 'agent',
    localPayload: modernPayload,
    incomingPayload: modifiedPayload,
  });
  assert.equal(realDiffs.length, 2);
  assert.ok(realDiffs.some((d) => d.key === 'watchAiAnalysis.recentLocalModelWindowSec' && d.localValue === '300' && d.incomingValue === '600'));
  assert.ok(realDiffs.some((d) => d.key === 'watchAiAnalysis.events.ci_passed' && d.label.includes('Успех CI')));
});

test('v0.8.17: eliminates phantom diffs from JSON key order, omitted project defaults, git verifiedAt, and array ordering', () => {
  const projA_Device1 = {
    id: 'proj-mwtasky',
    name: 'mwTasky',
    policy: 'auto' as const,
    remoteRepo: 'mwar-ru/mwTasky',
    description: '',
    trustedAutoRelease: false,
    referenceFolders: [],
    watchConfig: {
      intervalSec: 300,
      watchCi: true,
      watchGit: true,
      watchFiles: false,
      autoUpdateDigest: true,
      // legacy omitted booleans that default to true/false in createDefaultWatchConfig()
    },
    permissions: {
      githubRead: 'allow' as const,
      githubWrite: 'ask' as const,
      gitLocalWrite: 'ask' as const,
      localBuildAndTest: 'ask' as const,
      shellCommands: 'ask' as const,
      installDependencies: 'ask' as const,
    },
    platformPaths: { windows: { rootPath: 'C:\\Code\\mwTasky' } },
  };
  const projA_Device2 = {
    // Reordered keys + explicit defaults + different id on another PC!
    remoteRepo: 'https://github.com/mwar-ru/mwTasky.git',
    name: 'mwTasky',
    id: 'proj-device2-mwtasky',
    policy: 'auto' as const,
    watchConfig: {
      autoUpdateDigest: true,
      watchFiles: false,
      watchGit: true,
      watchCi: true,
      intervalSec: 300,
      watchReleases: true,
      showReleaseNotesInFeed: true,
      mergeReleaseWithCi: true,
      autoRerunTransientCiFailures: false,
    },
    crossAccess: {
      isManagerMode: false,
      projectsScope: 'all' as const,
      projectsMode: 'read' as const,
      remoteReposEnabled: true,
      remoteReposScope: 'all' as const,
      remoteReposMode: 'read' as const,
    },
    sandboxConfig: {
      runtime: 'auto' as const,
      image: 'node:22-bookworm-slim',
      mountMode: 'overlay_ephemeral' as const,
      ephemeralDirs: ['node_modules', '.venv', 'target', '__pycache__', '.pytest_cache', 'dist', 'build'],
      setupCommand: '',
      networkDisabled: false,
    },
    platformPaths: { linux: { rootPath: '/home/user/mwTasky' } },
  };
  const projB = {
    id: 'proj-mwai',
    name: 'mwai',
    policy: 'auto' as const,
    remoteRepo: 'mwar-ru/mwai',
  };

  const payload1 = {
    format: 'mwai-settings-v2' as const,
    exportedAt: '2026-12-29T20:39:00.000Z',
    appVersion: '0.8.17',
    sourcePlatform: 'windows' as const,
    exportedByDevice: 'PC-A',
    settings: {
      ...SEED_SETTINGS,
      gitConnections: [
        {
          id: 'gh-1',
          service: 'github' as const,
          label: 'GitHub',
          url: 'https://github.com',
          owner: 'mwar-ru',
          isDefault: true,
          verifiedAt: '2026-12-29T10:00:00.000Z',
        },
      ],
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [projA_Device1, projB],
  };

  const payload2 = {
    format: 'mwai-settings-v2' as const,
    exportedAt: '2026-12-30T11:41:00.000Z',
    appVersion: '0.8.17',
    sourcePlatform: 'windows' as const,
    exportedByDevice: 'PC-B',
    settings: {
      ...SEED_SETTINGS,
      gitConnections: [
        {
          id: 'gh-different-id',
          service: 'github' as const,
          label: 'GitHub',
          url: 'https://github.com/',
          owner: 'mwar-ru',
          isDefault: true,
          verifiedAt: '2026-12-30T11:40:00.000Z',
        },
      ],
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    // Reversed array order + different project IDs
    projects: [{ ...projB, id: 'proj-mwai-other-pc' }, projA_Device2],
  };

  assert.equal(haveSamePortableContent(payload1, payload2), true);
  assert.equal(
    buildConflictSectionDiffs({
      id: 'projects',
      localPayload: payload1,
      incomingPayload: payload2,
    }).length,
    0,
  );
  const mergeRes = threeWayMergePortablePayloads({
    basePayload: payload1,
    localPayload: payload1,
    incomingPayload: payload2,
    localUpdatedAt: payload1.exportedAt,
    targetPlatform: 'windows',
  });
  assert.equal(mergeRes.status, 'identical');
  assert.equal(mergeRes.analysis.hasConflict, false);
});

test('v0.8.17: matches same project across PCs with different IDs (no duplicate mwai) and never shows identical summaries on changed diffs', () => {
  const localPayload = {
    format: 'mwai-settings-v2' as const,
    exportedAt: '2026-12-29T20:39:00.000Z',
    appVersion: '0.8.17',
    sourcePlatform: 'windows' as const,
    settings: { ...SEED_SETTINGS },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [
      {
        id: 'proj-mwai-local',
        name: 'mwai',
        policy: 'auto' as const,
        remoteRepo: 'mwar-ru/mwai',
        watchConfig: {
          intervalSec: 300,
          watchCi: true,
          watchGit: true,
          watchFiles: false,
          autoUpdateDigest: true,
        },
      },
    ],
  };
  const incomingPayload = {
    ...localPayload,
    exportedAt: '2026-12-30T11:41:00.000Z',
    projects: [
      {
        id: 'proj-mwai-remote-999',
        name: 'mwai',
        policy: 'auto' as const,
        remoteRepo: 'mwar-ru/mwai',
        watchConfig: {
          intervalSec: 600,
          watchCi: true,
          watchGit: true,
          watchFiles: false,
          autoUpdateDigest: true,
        },
      },
    ],
  };

  // Must match as ONE single changed project (never duplicate added_local + added_incoming)
  const diffs = buildConflictSectionDiffs({
    id: 'projects',
    localPayload,
    incomingPayload,
  });
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].kind, 'changed');
  assert.notEqual(diffs[0].localValue, diffs[0].incomingValue);
  assert.ok(diffs[0].localValue.includes('300') && diffs[0].incomingValue.includes('600'));
});

test('v0.8.17: smart field-level 3-way auto-merge combines disjoint edits inside the SAME section and SAME project silently', () => {
  const basePayload = {
    format: 'mwai-settings-v2' as const,
    exportedAt: '2026-12-29T10:00:00.000Z',
    appVersion: '0.8.17',
    sourcePlatform: 'windows' as const,
    settings: {
      ...SEED_SETTINGS,
      theme: 'dark' as const,
      accentColor: '#7c3aed',
      maxAgentSteps: 40,
      webSearchEnabled: false,
    },
    providers: [],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    projects: [
      {
        id: 'proj-mwtasky',
        name: 'mwTasky',
        policy: 'plan' as const,
        remoteRepo: 'mwar-ru/mwTasky',
        trustedAutoRelease: false,
        watchConfig: {
          intervalSec: 300,
          watchCi: true,
          watchGit: true,
          watchFiles: false,
          autoUpdateDigest: true,
        },
        permissions: {
          githubRead: 'allow' as const,
          githubWrite: 'ask' as const,
          gitLocalWrite: 'ask' as const,
          localBuildAndTest: 'ask' as const,
          shellCommands: 'ask' as const,
          installDependencies: 'ask' as const,
        },
      },
    ],
  };

  // Device A edits theme, maxAgentSteps, and mwTasky.policy
  const localPayload = {
    ...basePayload,
    exportedAt: '2026-12-30T10:00:00.000Z',
    settings: {
      ...basePayload.settings,
      theme: 'light' as const,
      maxAgentSteps: 80,
    },
    projects: [
      {
        ...basePayload.projects[0],
        policy: 'auto' as const,
      },
    ],
  };

  // Device B edits accentColor, webSearchEnabled, mwTasky.watchConfig.intervalSec, and mwTasky.permissions.localBuildAndTest
  const incomingPayload = {
    ...basePayload,
    exportedAt: '2026-12-30T11:00:00.000Z',
    settings: {
      ...basePayload.settings,
      accentColor: '#10b981',
      webSearchEnabled: true,
    },
    projects: [
      {
        ...basePayload.projects[0],
        id: 'proj-mwtasky-other-pc', // different ID, same remoteRepo!
        watchConfig: {
          ...basePayload.projects[0].watchConfig,
          intervalSec: 900,
        },
        permissions: {
          ...basePayload.projects[0].permissions,
          localBuildAndTest: 'allow' as const,
        },
      },
    ],
  };

  const mergeRes = threeWayMergePortablePayloads({
    basePayload,
    localPayload,
    incomingPayload,
    localUpdatedAt: localPayload.exportedAt,
    targetPlatform: 'windows',
  });

  assert.equal(mergeRes.status, 'merged');
  assert.equal(mergeRes.analysis.hasConflict, false);
  assert.equal(mergeRes.mergedPayload.settings.theme, 'light');
  assert.equal(mergeRes.mergedPayload.settings.accentColor, '#10b981');
  assert.equal(mergeRes.mergedPayload.settings.maxAgentSteps, 80);
  assert.equal(mergeRes.mergedPayload.settings.webSearchEnabled, true);
  assert.equal(mergeRes.mergedPayload.projects?.length, 1);
  assert.equal(mergeRes.mergedPayload.projects?.[0].policy, 'auto');
  assert.equal(mergeRes.mergedPayload.projects?.[0].watchConfig?.intervalSec, 900);
  assert.equal(mergeRes.mergedPayload.projects?.[0].permissions?.localBuildAndTest, 'allow');
  assert.ok((mergeRes.autoMerged?.length ?? 0) >= 6);
});

test('v0.8.17: granular per-item conflict resolution allows mixed local/incoming choices within the same section while preserving all auto-merged fields & entities', () => {
  const basePayload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: '2026-12-29T10:00:00.000Z',
    appVersion: '0.8.17',
    sourcePlatform: 'windows',
    settings: {
      ...SEED_SETTINGS,
      theme: 'dark',
      accentColor: '#7c3aed',
      wallpaper: 'doodles',
    },
    providers: [],
    mcpServers: [],
    slashCommands: [
      { command: '/test', description: 'Run tests', category: 'custom', script: 'npm test', executionMode: 'background' },
    ],
    selfLearningRules: [],
    projects: [
      {
        id: 'proj-mwtasky',
        name: 'mwTasky',
        policy: 'plan',
        remoteRepo: 'mwar-ru/mwTasky',
        description: 'Base desc',
        trustedAutoRelease: false,
      },
      {
        id: 'proj-mwttt',
        name: 'mwttt',
        policy: 'build',
        remoteRepo: 'mwar-ru/mwTTT',
        trustedAutoRelease: false,
      },
    ],
  };

  const localPayload: PortableSettingsPayload = {
    ...basePayload,
    exportedAt: '2026-12-30T10:00:00.000Z',
    settings: {
      ...basePayload.settings,
      theme: 'light',
      accentColor: '#f59e0b',
      wallpaper: 'aurora',
    },
    projects: [
      { ...basePayload.projects![0], policy: 'auto', description: 'Local notes' },
      { ...basePayload.projects![1], policy: 'auto', trustedAutoRelease: true },
      { id: 'proj-mwnotes', name: 'mwNotes', policy: 'auto', remoteRepo: 'mwar-ru/mwNotes' },
    ],
  };

  const incomingPayload: PortableSettingsPayload = {
    ...basePayload,
    exportedAt: '2026-12-30T11:00:00.000Z',
    settings: {
      ...basePayload.settings,
      theme: 'system',
      accentColor: '#10b981',
    },
    slashCommands: [
      ...basePayload.slashCommands,
      { command: '/deploy', description: 'Deploy prod', category: 'custom', script: 'npm run deploy', executionMode: 'background' },
    ],
    projects: [
      { ...basePayload.projects![0], policy: 'build' },
      { ...basePayload.projects![1], policy: 'plan' },
    ],
  };

  const mergeRes = threeWayMergePortablePayloads({
    basePayload,
    localPayload,
    incomingPayload,
    localUpdatedAt: localPayload.exportedAt,
    targetPlatform: 'windows',
  });

  assert.equal(mergeRes.status, 'conflict');
  assert.equal(mergeRes.analysis.hasConflict, true);

  // Only appearance & projects should conflict; commands (/deploy) and wallpaper/description/mwNotes are auto-merged!
  const sectionIds = mergeRes.analysis.items.map((i) => i.id).sort();
  assert.deepEqual(sectionIds, ['appearance', 'projects']);

  const appItem = mergeRes.analysis.items.find((i) => i.id === 'appearance')!;
  assert.deepEqual(
    (appItem.diffs ?? []).map((d) => d.key).sort(),
    ['accentColor', 'theme'],
  );

  const projItem = mergeRes.analysis.items.find((i) => i.id === 'projects')!;
  const projDiffKeys = (projItem.diffs ?? []).map((d) => d.key).sort();
  assert.deepEqual(projDiffKeys, ['repo:mwar-ru/mwtasky::policy', 'repo:mwar-ru/mwttt::policy']);

  // Verify no changed diff has identical local/incoming values
  for (const item of mergeRes.analysis.items) {
    for (const d of item.diffs ?? []) {
      if (d.kind === 'changed') {
        assert.notEqual(d.localValue, d.incomingValue);
      }
    }
  }

  // Verify autoMerged list recorded the non-conflicting changes
  assert.ok((mergeRes.analysis.autoMerged?.length ?? 0) >= 4);

  // Now apply MIXED granular choices inside the SAME sections!
  const resolved = resolveSyncConflictSelections({
    localPayload,
    incomingPayload,
    choices: {},
    itemChoices: {
      'appearance::theme': 'local',
      'appearance::accentColor': 'incoming',
      'projects::repo:mwar-ru/mwtasky::policy': 'local',
      'projects::repo:mwar-ru/mwttt::policy': 'incoming',
    },
    preMergedPayload: mergeRes.mergedPayload,
    targetPlatform: 'windows',
  });

  // Exact mixed choices applied:
  assert.equal(resolved.settings.theme, 'light');
  assert.equal(resolved.settings.accentColor, '#10b981');
  // Auto-merged field inside the conflicted appearance section preserved:
  assert.equal(resolved.settings.wallpaper, 'aurora');
  // Auto-merged command preserved:
  assert.ok(resolved.slashCommands.some((c) => c.command === '/deploy'));
  // Projects: mixed policies + auto-merged description, trustedAutoRelease, and mwNotes all preserved!
  const resTasky = resolved.projects?.find((p) => p.name === 'mwTasky');
  const resTtt = resolved.projects?.find((p) => p.name === 'mwttt');
  const resNotes = resolved.projects?.find((p) => p.name === 'mwNotes');
  assert.equal(resTasky?.policy, 'auto');
  assert.equal(resTasky?.description, 'Local notes');
  assert.equal(resTtt?.policy, 'plan');
  assert.equal(resTtt?.trustedAutoRelease, true);
  assert.ok(resNotes, 'auto-merged local project mwNotes must survive granular resolution');
});


