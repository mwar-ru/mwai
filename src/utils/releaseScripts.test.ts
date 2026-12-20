import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPwshRunCommand,
  DEFAULT_RELEASE_SCRIPT_OPTIONS,
  generateCheckGitIdentityPs1,
  generateReleasePs1,
  generateSetupDevicePs1,
} from './releaseScripts';

test('generated PowerShell 7 scripts start with UTF-8 BOM, use CRLF, and preserve .git', () => {
  const release = generateReleasePs1(DEFAULT_RELEASE_SCRIPT_OPTIONS);
  assert.equal(release.charCodeAt(0), 0xfeff);
  assert.ok(release.includes('\r\n'));
  assert.ok(release.includes("if ($_.Name -eq '.git') { return }"));
  assert.ok(release.includes('--separate-git-dir'));
  assert.ok(release.includes('[R] Повторить / [D] Удалить скрипт / [Enter] Выйти'));

  const setup = generateSetupDevicePs1(DEFAULT_RELEASE_SCRIPT_OPTIONS);
  assert.equal(setup.charCodeAt(0), 0xfeff);
  assert.ok(setup.includes('core.autocrlf false'));
  assert.ok(setup.includes('core.longpaths true'));

  const identity = generateCheckGitIdentityPs1(DEFAULT_RELEASE_SCRIPT_OPTIONS);
  assert.equal(identity.charCodeAt(0), 0xfeff);
  assert.ok(identity.includes('git config user.email'));
});

test('buildPwshRunCommand formats exact PowerShell 7 launch command', () => {
  assert.equal(
    buildPwshRunCommand('mwai-setup-device.ps1'),
    'pwsh -ExecutionPolicy Bypass -File "$env:USERPROFILE\\Downloads\\mwai-setup-device.ps1"',
  );
  assert.equal(
    buildPwshRunCommand('mwai-release-v0.1.0.ps1'),
    'pwsh -ExecutionPolicy Bypass -File "$env:USERPROFILE\\Downloads\\mwai-release-v0.1.0.ps1"',
  );
});
