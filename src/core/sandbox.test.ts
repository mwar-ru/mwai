import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSandboxContainerName,
  detectSandboxPresetFromFiles,
  normalizeProjectSandboxConfig,
  validateEphemeralVolumeDir,
  validateSandboxImageName,
} from './sandbox';

test('validateSandboxImageName and validateEphemeralVolumeDir reject unsafe inputs', () => {
  assert.equal(validateSandboxImageName('node:22-bookworm-slim').valid, true);
  assert.equal(validateSandboxImageName('ghcr.io/acme/python:3.12-slim').valid, true);
  assert.equal(validateSandboxImageName('--privileged').valid, false);
  assert.equal(validateSandboxImageName('python:3.12; rm -rf /').valid, false);
  assert.equal(validateSandboxImageName('').valid, false);

  assert.equal(validateEphemeralVolumeDir('node_modules').valid, true);
  assert.equal(validateEphemeralVolumeDir('/.venv/').value, '.venv');
  assert.equal(validateEphemeralVolumeDir('../etc').valid, false);
  assert.equal(validateEphemeralVolumeDir('a:b').valid, false);
});

test('detectSandboxPresetFromFiles selects matching container image for Node, Python, Rust, and fallback', () => {
  assert.equal(detectSandboxPresetFromFiles(['README.md', 'package.json']).id, 'node');
  assert.equal(detectSandboxPresetFromFiles(['PyScripts/log_search.py']).id, 'python');
  assert.equal(detectSandboxPresetFromFiles(['src/main.rs', 'Cargo.toml']).id, 'rust');
  assert.equal(detectSandboxPresetFromFiles(['docs/guide.md']).id, 'universal');
});

test('normalizeProjectSandboxConfig sanitizes invalid image/dirs and builds safe container name', () => {
  const cfg = normalizeProjectSandboxConfig(
    {
      runtime: 'podman',
      image: '--bad-image',
      mountMode: 'isolated_copy',
      ephemeralDirs: ['node_modules', '../escape', '.venv'],
      setupCommand: '  pytest --version  ',
      networkDisabled: true,
    },
    ['requirements.txt'],
  );
  assert.equal(cfg.runtime, 'podman');
  assert.equal(cfg.image, 'python:3.12-slim');
  assert.equal(cfg.mountMode, 'isolated_copy');
  assert.deepEqual(cfg.ephemeralDirs, ['node_modules', '.venv']);
  assert.equal(cfg.setupCommand, 'pytest --version');
  assert.equal(cfg.networkDisabled, true);

  assert.equal(buildSandboxContainerName('Proj_My App!', 'ab12cd'), 'mwai-sbx-proj-my-app-ab12cd');
});
