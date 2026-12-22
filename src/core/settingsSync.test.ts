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
  assert.equal(winProjects[0].gitDirOverride, 'C:\\GitRepos\\mwai.git');
});


