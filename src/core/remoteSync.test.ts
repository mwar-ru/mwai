import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemoteWsUrl,
  detectClientDeviceLabel,
  extractRemoteWorkspaceCounts,
  findSavedRemoteHost,
  formatRemoteSyncSummary,
  generateStableRemoteHostToken,
  isFakeOrVirtualIpv4,
  isRemoteFakeIpWarningUrl,
  loadSavedRemoteHosts,
  normalizeRemoteEndpoint,
  rankLanIpv4,
  removeSavedRemoteHost,
  selectPreferredLanUrls,
  upsertSavedRemoteHost,
} from './remoteSync.ts';

test('normalizeRemoteEndpoint handles bare host:port and trailing slashes', () => {
  assert.equal(normalizeRemoteEndpoint('192.168.1.42:18480/'), 'http://192.168.1.42:18480');
  assert.equal(normalizeRemoteEndpoint('https://pc.tail.ts.net:18480///'), 'https://pc.tail.ts.net:18480');
  assert.equal(normalizeRemoteEndpoint('   '), '');
});

test('buildRemoteWsUrl upgrades scheme and encodes token', () => {
  assert.equal(
    buildRemoteWsUrl('192.168.1.42:18480', 'mwai-a b'),
    'ws://192.168.1.42:18480/ws?token=mwai-a%20b',
  );
  assert.equal(
    buildRemoteWsUrl('https://host.local:18480'),
    'wss://host.local:18480/ws',
  );
});

test('isFakeOrVirtualIpv4 rejects Mihomo 198.18.0.0/15 and non-LAN utility addresses', () => {
  assert.equal(isFakeOrVirtualIpv4('198.18.0.1'), true);
  assert.equal(isFakeOrVirtualIpv4('198.19.255.10'), true);
  assert.equal(isFakeOrVirtualIpv4('127.0.0.1'), true);
  assert.equal(isFakeOrVirtualIpv4('169.254.12.5'), true);
  assert.equal(isFakeOrVirtualIpv4('0.0.0.0'), true);
  assert.equal(isFakeOrVirtualIpv4('224.0.0.1'), true);
  assert.equal(isFakeOrVirtualIpv4('192.168.1.255'), true);
  assert.equal(isFakeOrVirtualIpv4('192.168.1.0'), true);

  assert.equal(isFakeOrVirtualIpv4('192.168.1.42'), false);
  assert.equal(isFakeOrVirtualIpv4('10.0.0.15'), false);
  assert.equal(isFakeOrVirtualIpv4('172.16.4.12'), false);
  assert.equal(isFakeOrVirtualIpv4('100.90.12.34'), false);
});

test('selectPreferredLanUrls drops Mihomo fake-ip and prioritizes 192.168.x.x first', () => {
  const urls = selectPreferredLanUrls(
    ['198.18.0.1', '100.88.1.2', '10.0.0.7', '172.17.0.1', '192.168.1.42', '192.168.1.42'],
    18480,
  );
  assert.deepEqual(urls, [
    'http://192.168.1.42:18480',
    'http://10.0.0.7:18480',
    'http://172.17.0.1:18480',
    'http://100.88.1.2:18480',
    'http://127.0.0.1:18480',
  ]);
  assert.equal(rankLanIpv4('192.168.0.10') < rankLanIpv4('10.0.0.5'), true);
  assert.equal(isRemoteFakeIpWarningUrl('http://198.18.0.1:18480'), true);
  assert.equal(isRemoteFakeIpWarningUrl('http://192.168.1.42:18480'), false);
});

test('extractRemoteWorkspaceCounts tallies chats, projects, providers, and models', () => {
  const counts = extractRemoteWorkspaceCounts({
    chats: [{ id: 'c1', title: 'A', auto_titled: false, system_prompt: '', storage_file: '', created_at: '', updated_at: '', messages: [] }],
    projects: [],
    providers: [
      {
        id: 'p1',
        name: 'Host OpenAI',
        base_url: 'http://localhost',
        is_online: true,
        allow_parallel: true,
        max_concurrent: 2,
        api_key_masked: null,
        models: ['m1', 'm2', 'm3'],
        context_length: 128000,
        reasoning_efforts: [],
        status: 'ok',
      },
      {
        id: 'p2',
        name: 'Host Pollinations',
        base_url: 'https://text.pollinations.ai/openai',
        is_online: true,
        allow_parallel: true,
        max_concurrent: 2,
        api_key_masked: null,
        models: ['openai-fast'],
        context_length: 64000,
        reasoning_efforts: [],
        status: 'ok',
      },
    ],
  });
  assert.deepEqual(counts, {
    chatsCount: 1,
    projectsCount: 0,
    providersCount: 2,
    modelsCount: 4,
  });
  assert.equal(
    formatRemoteSyncSummary(counts),
    'чатов: 1, проектов: 0, провайдеров: 2 (моделей: 4)',
  );
});

test('generateStableRemoteHostToken creates mwai-prefixed 12-hex token', () => {
  const tok = generateStableRemoteHostToken();
  assert.match(tok, /^mwai-[0-9a-f]{12}$/);
});

test('upsertSavedRemoteHost respects host allowRememberToken policy and clears forbidden tokens', () => {
  let list = upsertSavedRemoteHost([], {
    endpoint: '192.168.1.42:18480/',
    token: 'mwai-secret123456',
    allowRememberToken: true,
    requirePassword: true,
    appVersion: '0.3.1',
  });
  const saved = findSavedRemoteHost(list, 'http://192.168.1.42:18480');
  assert.equal(saved?.token, 'mwai-secret123456');
  assert.equal(saved?.allowRememberToken, true);

  // When host turns off client token persistence, any previously stored token must be removed
  list = upsertSavedRemoteHost(list, {
    endpoint: 'http://192.168.1.42:18480',
    token: 'mwai-secret123456',
    allowRememberToken: false,
    requirePassword: true,
    appVersion: '0.3.1',
  });
  const forbidden = findSavedRemoteHost(list, '192.168.1.42:18480');
  assert.equal(forbidden?.allowRememberToken, false);
  assert.equal(forbidden?.token, undefined);

  // Direct deserialization from storage also strips token if allowRememberToken is false
  const deserialized = loadSavedRemoteHosts(
    JSON.stringify([
      {
        endpoint: '10.0.0.5:18480',
        token: 'should-not-persist',
        allowRememberToken: false,
        requirePassword: true,
      },
    ]),
  );
  assert.equal(deserialized[0]?.token, undefined);

  list = removeSavedRemoteHost(list, 'http://192.168.1.42:18480');
  assert.equal(list.length, 0);
});

test('detectClientDeviceLabel formats Android OS + device model (e.g. Android 12.0 HD1900) and desktop platforms', () => {
  assert.equal(
    detectClientDeviceLabel({
      userAgent: 'Mozilla/5.0 (Linux; Android 12; HD1900 Build/SKQ1.210216.001; wv) AppleWebKit/537.36',
      platform: 'android',
    }),
    'Android 12.0 HD1900',
  );
  assert.equal(
    detectClientDeviceLabel({
      userAgent: 'Mozilla/5.0 (Linux; Android 14.1; Pixel 8 Pro) AppleWebKit/537.36',
      platform: 'android',
    }),
    'Android 14.1 Pixel 8 Pro',
  );
  assert.equal(
    detectClientDeviceLabel({
      customName: 'OnePlus 7T (дом)',
      nativeDeviceName: 'OnePlus 7T (HD1900) · Android 12',
      userAgent: 'Mozilla/5.0 (Linux; Android 12; HD1900)',
    }),
    'OnePlus 7T (дом)',
  );
  assert.equal(
    detectClientDeviceLabel({
      nativeDeviceName: 'OnePlus 7T (HD1900) · Android 12',
      platform: 'android',
    }),
    'OnePlus 7T (HD1900) · Android 12',
  );
  assert.equal(
    detectClientDeviceLabel({
      nativeDeviceName: 'Windows 11 Pro (24H2) · WORKSTATION',
      platform: 'windows',
    }),
    'Windows 11 Pro (24H2) · WORKSTATION',
  );
  assert.equal(
    detectClientDeviceLabel({ platform: 'windows', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64)' }),
    'Windows ПК',
  );
});

test('local workspace backup before Remote Host round-trips cleanly and rejects invalid payloads', async () => {
  const {
    serializeLocalWorkspaceBeforeRemote,
    parseLocalWorkspaceBeforeRemote,
  } = await import('./remoteSync.ts');

  const raw = serializeLocalWorkspaceBeforeRemote({
    savedAt: '2026-12-22T12:00:00.000Z',
    mode: 'chat',
    chats: [
      {
        id: 'local-chat-1',
        title: 'Локальный чат на Android',
        autoTitled: false,
        systemPrompt: '',
        storageFile: '/data/local.json',
        updatedAt: '12:00',
        messages: [],
      },
    ],
    projects: [],
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKeyMasked: 'AIza••••1234',
        isOnline: true,
        allowParallel: true,
        maxConcurrent: 3,
        models: ['gemini-2.5-pro'],
        favoriteModels: ['gemini-2.5-pro'],
        contextLength: 1048576,
        reasoningEfforts: ['none', 'low', 'medium', 'high'],
        status: 'ok',
        timeoutSec: 180,
      },
    ],
    mcpServers: [],
    slashCommands: [],
    selfLearningRules: [],
    activeChatId: 'local-chat-1',
    activeProjectId: '',
    selectedProviderId: 'gemini',
    selectedModel: 'gemini-2.5-pro',
    selectedEffort: 'high',
  });

  const restored = parseLocalWorkspaceBeforeRemote(raw);
  assert.ok(restored);
  assert.equal(restored.chats[0].id, 'local-chat-1');
  assert.equal(restored.providers[0].id, 'gemini');
  assert.equal(restored.selectedModel, 'gemini-2.5-pro');
  assert.equal(restored.selectedEffort, 'high');
  assert.equal(parseLocalWorkspaceBeforeRemote('not-json'), null);
  assert.equal(parseLocalWorkspaceBeforeRemote('{}'), null);
});



