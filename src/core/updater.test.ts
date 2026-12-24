import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectReleaseAsset,
  compareSemver,
  formatBytes,
  isTransientUpdaterError,
  isTrustedDownloadUrl,
  parseChangelogHistoryFromRaw,
  parseGitHubReleaseCheck,
  parseReleaseManifestCheck,
  runUpdaterCheckWithRetry,
  sanitizeRepo,
  selectAssetForPlatform,
} from './updater';

test('compareSemver orders release tags and pre-releases accurately', () => {
  assert.equal(compareSemver('v0.1.5', '0.1.4'), 1);
  assert.equal(compareSemver('0.1.4', 'v0.1.4'), 0);
  assert.equal(compareSemver('0.1.5-beta.1', '0.1.5'), -1);
  assert.equal(compareSemver('0.2.0', '0.1.99'), 1);
});

test('selectAssetForPlatform picks exact binary per OS/arch', () => {
  const assets = [
    {
      name: 'mwai-v0.1.6-windows-x64.exe',
      size: 12_000_000,
      sha256: 'aaa',
      download_url: 'https://github.com/mwar-ru/mwai/releases/download/v0.1.6/mwai-v0.1.6-windows-x64.exe',
    },
    {
      name: 'mwai-v0.1.6-linux-x64.AppImage',
      size: 14_000_000,
      sha256: 'bbb',
      download_url: 'https://github.com/mwar-ru/mwai/releases/download/v0.1.6/mwai-v0.1.6-linux-x64.AppImage',
    },
    {
      name: 'mwai-v0.1.6-android-arm64.apk',
      size: 9_000_000,
      sha256: 'ccc',
      download_url: 'https://github.com/mwar-ru/mwai/releases/download/v0.1.6/mwai-v0.1.6-android-arm64.apk',
    },
  ];
  assert.equal(selectAssetForPlatform(assets, 'windows-x64')?.name, 'mwai-v0.1.6-windows-x64.exe');
  assert.equal(selectAssetForPlatform(assets, 'linux-x64')?.name, 'mwai-v0.1.6-linux-x64.AppImage');
  assert.equal(selectAssetForPlatform(assets, 'android-arm64')?.name, 'mwai-v0.1.6-android-arm64.apk');
});

test('parseGitHubReleaseCheck merges SHA-256 checksums from manifest', () => {
  const result = parseGitHubReleaseCheck(
    {
      tag_name: 'v0.2.0',
      html_url: 'https://github.com/mwar-ru/mwai/releases/tag/v0.2.0',
      published_at: '2026-12-20T10:00:00Z',
      body: 'New features',
      assets: [
        {
          name: 'mwai-v0.2.0-windows-x64.exe',
          size: 5_242_880,
          browser_download_url:
            'https://github.com/mwar-ru/mwai/releases/download/v0.2.0/mwai-v0.2.0-windows-x64.exe',
        },
        {
          name: 'release-manifest.json',
          size: 512,
          browser_download_url:
            'https://github.com/mwar-ru/mwai/releases/download/v0.2.0/release-manifest.json',
        },
      ],
    },
    '0.1.5',
    'windows-x64',
    {
      assets: [{ name: 'mwai-v0.2.0-windows-x64.exe', sha256: 'deadbeef' }],
    },
  );
  assert.equal(result.has_update, true);
  assert.equal(result.latest_version, '0.2.0');
  assert.equal(result.matched_asset?.sha256, 'deadbeef');
  assert.equal(formatBytes(5_242_880), '5.0 МБ');
  assert.equal(isTrustedDownloadUrl(result.matched_asset!.download_url), true);
  assert.equal(isTrustedDownloadUrl('https://evil.example/x.exe'), false);
  assert.equal(sanitizeRepo('invalid repo path'), 'mwar-ru/mwai');
});

test('API-free manifest and raw CHANGELOG parsers resolve latest update and history cleanly', () => {
  const check = parseReleaseManifestCheck(
    {
      version: '0.1.16',
      tag: 'v0.1.16',
      published_at: '2026-12-20T12:00:00Z',
      assets: [
        { name: 'mwai-v0.1.16-windows-x64.exe', size: 10_000_000, sha256: 'abc123' },
        { name: 'mwai-v0.1.16-android-arm64.apk', size: 8_000_000, sha256: 'def456' },
      ],
    },
    'mwar-ru/mwai',
    '0.1.15',
    'android-arm64',
    '### Что нового\n- Потоковый рендер',
  );
  assert.equal(check.has_update, true);
  assert.equal(check.matched_asset?.name, 'mwai-v0.1.16-android-arm64.apk');
  assert.equal(
    check.matched_asset?.download_url,
    'https://github.com/mwar-ru/mwai/releases/download/v0.1.16/mwai-v0.1.16-android-arm64.apk',
  );

  const hist = parseChangelogHistoryFromRaw(
    '# Changelog\n\n## [0.1.16] - 2026-12-20\n- Realtime\n\n## [0.1.15] - 2026-12-19\n- Scale\n',
    'mwar-ru/mwai',
  );
  assert.equal(hist.length, 2);
  assert.equal(hist[0].version, '0.1.16');
  assert.equal(hist[0].html_url, 'https://github.com/mwar-ru/mwai/releases/tag/v0.1.16');
});

test('isTransientUpdaterError and runUpdaterCheckWithRetry handle cold-start manifest glitches', async () => {
  assert.equal(isTransientUpdaterError(new Error('GitHub CDN manifest unreachable: dns error')), true);
  assert.equal(isTransientUpdaterError(new Error('GitHub CDN manifest HTTP 503')), true);
  assert.equal(isTransientUpdaterError(new Error('GitHub API HTTP 404')), false);

  let attempts = 0;
  const sleeps: number[] = [];
  const res = await runUpdaterCheckWithRetry(
    async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('GitHub CDN manifest unreachable: connection reset');
      return 'ok';
    },
    {
      maxAttempts: 2,
      delayMs: 500,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  );
  assert.equal(res, 'ok');
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [500]);

  let nonTransientAttempts = 0;
  await assert.rejects(
    () =>
      runUpdaterCheckWithRetry(
        async () => {
          nonTransientAttempts += 1;
          throw new Error('GitHub API HTTP 404');
        },
        { maxAttempts: 3, delayMs: 100, sleep: async () => {} },
      ),
    /404/,
  );
  assert.equal(nonTransientAttempts, 1);
});

test('buildDirectReleaseAsset derives direct GitHub Releases CDN links from patch notes version', () => {
  const win = buildDirectReleaseAsset('mwar-ru/mwai', 'v0.7.2', '0.7.2', 'windows-x64');
  assert.equal(win?.name, 'mwai-v0.7.2-windows-x64.exe');
  assert.equal(
    win?.download_url,
    'https://github.com/mwar-ru/mwai/releases/download/v0.7.2/mwai-v0.7.2-windows-x64.exe',
  );
  assert.equal(isTrustedDownloadUrl(win!.download_url), true);

  const lin = buildDirectReleaseAsset('mwar-ru/mwai', 'v0.7.2', '0.7.2', 'linux-x64');
  assert.equal(lin?.name, 'mwai-v0.7.2-linux-x64.AppImage');

  const apk = buildDirectReleaseAsset('mwar-ru/mwai', 'v0.7.2', '0.7.2', 'android-arm64');
  assert.equal(apk?.name, 'mwai-v0.7.2-android-arm64.apk');

  assert.equal(buildDirectReleaseAsset('mwar-ru/mwai', 'v0.7.2', '0.7.2', 'macos-arm64'), null);
});
