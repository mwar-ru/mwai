import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemoteWsUrl,
  extractRemoteWorkspaceCounts,
  formatRemoteSyncSummary,
  isFakeOrVirtualIpv4,
  isRemoteFakeIpWarningUrl,
  normalizeRemoteEndpoint,
  rankLanIpv4,
  selectPreferredLanUrls,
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
