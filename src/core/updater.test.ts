import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSemver,
  formatBytes,
  isTrustedDownloadUrl,
  parseGitHubReleaseCheck,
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
