import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProviderConfig } from '../types/mwai';
import {
  DEFAULT_LOCAL_OCR_CONFIG,
  applyBrowserOcrUninstall,
  isDefaultOcrModel,
  isLocalTesseractCliConfigured,
  normalizeOcrChatEndpoint,
  resolveDefaultOcrModel,
  resolveImageInputStrategy,
  stripOcrThinkingTags,
  toggleDefaultOcrModel,
} from './ocr';

const SAMPLE_PROV: ProviderConfig = {
  id: 'llama-swap',
  name: 'llama-swap',
  baseUrl: 'http://127.0.0.1:8080/v1',
  isOnline: false,
  models: ['qwen4-fast', 'qwen4', 'gemma4-e4b', 'whisper', 'glm-ocr'],
  contextLength: 65536,
  reasoningEfforts: ['none', 'low', 'medium', 'high'],
  status: 'ok',
  allowParallel: false,
  maxConcurrent: 1,
  favoriteModels: [],
  timeoutSec: 120,
};

test('toggleDefaultOcrModel and resolveDefaultOcrModel keep single device-local ref', () => {
  const first = toggleDefaultOcrModel(null, 'llama-swap', 'glm-ocr');
  assert.deepEqual(first, { providerId: 'llama-swap', modelId: 'glm-ocr' });
  assert.equal(isDefaultOcrModel(first, 'llama-swap', 'glm-ocr'), true);
  assert.equal(isDefaultOcrModel(first, 'llama-swap', 'gemma4-e4b'), false);

  const toggledOff = toggleDefaultOcrModel(first, 'llama-swap', 'glm-ocr');
  assert.equal(toggledOff, null);

  const resolved = resolveDefaultOcrModel(first, [SAMPLE_PROV]);
  assert.equal(resolved?.modelId, 'glm-ocr');
  assert.equal(resolved?.provider.id, 'llama-swap');

  assert.equal(
    resolveDefaultOcrModel({ providerId: 'llama-swap', modelId: 'missing-ocr' }, [SAMPLE_PROV]),
    null,
  );
});

test('resolveImageInputStrategy prioritizes native vision -> OCR API -> local CLI -> browser pack', () => {
  const ocrRef = { providerId: 'llama-swap', modelId: 'glm-ocr' };
  const cliCfg = {
    ...DEFAULT_LOCAL_OCR_CONFIG,
    enabled: true,
    engine: 'tesseract_cli' as const,
    enginePath: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
  };
  const browserCfg = {
    ...DEFAULT_LOCAL_OCR_CONFIG,
    enabled: true,
    engine: 'browser_tesseract' as const,
    language: 'rus+eng',
    browserPackInstalled: true,
  };

  assert.equal(
    resolveImageInputStrategy({
      activeModelSupportsVision: true,
      defaultOcrModel: ocrRef,
      localOcrConfig: cliCfg,
      providers: [SAMPLE_PROV],
    }).mode,
    'native',
  );

  const viaApi = resolveImageInputStrategy({
    activeModelSupportsVision: false,
    defaultOcrModel: ocrRef,
    localOcrConfig: cliCfg,
    providers: [SAMPLE_PROV],
  });
  assert.equal(viaApi.mode, 'ocr_api');
  assert.equal(viaApi.modelId, 'glm-ocr');

  assert.equal(
    resolveImageInputStrategy({
      activeModelSupportsVision: false,
      defaultOcrModel: null,
      localOcrConfig: cliCfg,
      providers: [SAMPLE_PROV],
    }).mode,
    'ocr_local_cli',
  );

  assert.equal(isLocalTesseractCliConfigured(cliCfg), true);
  assert.equal(
    isLocalTesseractCliConfigured({ ...cliCfg, enginePath: '   ' }),
    false,
  );

  const viaBrowser = resolveImageInputStrategy({
    activeModelSupportsVision: false,
    defaultOcrModel: null,
    localOcrConfig: browserCfg,
    providers: [SAMPLE_PROV],
  });
  assert.equal(viaBrowser.mode, 'ocr_browser');
  assert.match(viaBrowser.label, /rus\+eng/);

  assert.equal(
    resolveImageInputStrategy({
      activeModelSupportsVision: false,
      defaultOcrModel: null,
      localOcrConfig: { ...browserCfg, browserPackInstalled: false },
      providers: [SAMPLE_PROV],
    }).mode,
    'none',
  );
});

test('normalizeOcrChatEndpoint and stripOcrThinkingTags normalize VLM OCR payloads', () => {
  assert.equal(
    normalizeOcrChatEndpoint('http://127.0.0.1:8080'),
    'http://127.0.0.1:8080/v1/chat/completions',
  );
  assert.equal(
    normalizeOcrChatEndpoint('http://127.0.0.1:8080/v1/'),
    'http://127.0.0.1:8080/v1/chat/completions',
  );
  assert.equal(
    normalizeOcrChatEndpoint('http://127.0.0.1:8080/v1/chat/completions'),
    'http://127.0.0.1:8080/v1/chat/completions',
  );
  assert.equal(
    stripOcrThinkingTags('<think>reading image...</think>\nПривет, мир!'),
    'Привет, мир!',
  );
});

test('applyBrowserOcrUninstall disables browser_tesseract and clears browserPackInstalled without breaking CLI', () => {
  const browserActive = {
    ...DEFAULT_LOCAL_OCR_CONFIG,
    enabled: true,
    engine: 'browser_tesseract' as const,
    browserPackInstalled: true,
  };
  const afterUninstall = applyBrowserOcrUninstall(browserActive);
  assert.equal(afterUninstall.browserPackInstalled, false);
  assert.equal(afterUninstall.enabled, false);

  const cliActive = {
    ...DEFAULT_LOCAL_OCR_CONFIG,
    enabled: true,
    engine: 'tesseract_cli' as const,
    enginePath: 'tesseract',
    browserPackInstalled: true,
  };
  const afterUninstallCli = applyBrowserOcrUninstall(cliActive);
  assert.equal(afterUninstallCli.browserPackInstalled, false);
  assert.equal(afterUninstallCli.enabled, true);
  assert.equal(afterUninstallCli.engine, 'tesseract_cli');
});
