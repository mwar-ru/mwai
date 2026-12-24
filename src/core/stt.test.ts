import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDefaultSttModel,
  isLocalWhisperConfigured,
  LLAMA_SWAP_CONFIG_EXAMPLE_YAML,
  mergeVoiceTranscriptIntoDraft,
  normalizeTranscriptionsEndpoint,
  resolveAudioInputStrategy,
  resolveDefaultSttModel,
  stripWhisperTimestamps,
  toggleDefaultSttModel,
} from './stt';
import { SEED_PROVIDERS } from '../data/seedData';

test('toggleDefaultSttModel is strictly single-selection and resolves against providers', () => {
  const first = toggleDefaultSttModel(null, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]);
  assert.deepEqual(first, {
    providerId: SEED_PROVIDERS[0].id,
    modelId: SEED_PROVIDERS[0].models[0],
  });
  assert.equal(
    isDefaultSttModel(first, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]),
    true,
  );
  const second = toggleDefaultSttModel(first, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]);
  assert.equal(
    isDefaultSttModel(second, SEED_PROVIDERS[0].id, SEED_PROVIDERS[0].models[0]),
    false,
  );
  assert.equal(
    isDefaultSttModel(second, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]),
    true,
  );
  assert.ok(resolveDefaultSttModel(second, SEED_PROVIDERS));
  assert.equal(
    toggleDefaultSttModel(second, SEED_PROVIDERS[1].id, SEED_PROVIDERS[1].models[0]),
    null,
  );
  assert.equal(resolveDefaultSttModel({ providerId: 'missing', modelId: 'whisper' }, SEED_PROVIDERS), null);
});

test('resolveAudioInputStrategy prefers native audio, then STT API, then local whisper binary', () => {
  const prov = {
    ...SEED_PROVIDERS[0],
    models: [...SEED_PROVIDERS[0].models, 'whisper'],
  };
  const providers = [prov];
  const sttRef = { providerId: prov.id, modelId: 'whisper' };
  const localCfg = {
    enabled: true,
    enginePath: 'C:\\whisper\\whisper-cli.exe',
    modelPath: 'C:\\whisper\\ggml-large-v3-turbo-q5_0.bin',
    language: 'auto',
  };

  assert.equal(
    resolveAudioInputStrategy({
      activeModelSupportsAudio: true,
      defaultSttModel: sttRef,
      localWhisperConfig: localCfg,
      providers,
    }).mode,
    'native',
  );

  const apiStrategy = resolveAudioInputStrategy({
    activeModelSupportsAudio: false,
    defaultSttModel: sttRef,
    localWhisperConfig: localCfg,
    providers,
  });
  assert.equal(apiStrategy.mode, 'stt_api');
  assert.equal(apiStrategy.modelId, 'whisper');

  const localStrategy = resolveAudioInputStrategy({
    activeModelSupportsAudio: false,
    defaultSttModel: null,
    localWhisperConfig: localCfg,
    providers,
  });
  assert.equal(localStrategy.mode, 'stt_local');

  assert.equal(
    isLocalWhisperConfigured({ ...localCfg, enginePath: '   ' }),
    false,
  );
  assert.equal(
    resolveAudioInputStrategy({
      activeModelSupportsAudio: false,
      defaultSttModel: null,
      localWhisperConfig: { ...localCfg, enabled: false },
      providers,
    }).mode,
    'none',
  );
});

test('normalizeTranscriptionsEndpoint and stripWhisperTimestamps handle common formats', () => {
  assert.equal(
    normalizeTranscriptionsEndpoint('http://127.0.0.1:8080/v1'),
    'http://127.0.0.1:8080/v1/audio/transcriptions',
  );
  assert.equal(
    normalizeTranscriptionsEndpoint('http://127.0.0.1:8080'),
    'http://127.0.0.1:8080/v1/audio/transcriptions',
  );
  assert.equal(
    normalizeTranscriptionsEndpoint('http://127.0.0.1:8080/v1/audio/transcriptions'),
    'http://127.0.0.1:8080/v1/audio/transcriptions',
  );
  assert.equal(
    stripWhisperTimestamps(
      '[00:00:00.000 --> 00:00:02.100]   Привет, мир!\n[00:00:02.100 --> 00:00:04.000]  Как дела?',
    ),
    'Привет, мир! Как дела?',
  );
  assert.match(LLAMA_SWAP_CONFIG_EXAMPLE_YAML, /persistent:\s*true/);
  assert.match(LLAMA_SWAP_CONFIG_EXAMPLE_YAML, /\/v1\/audio\/transcriptions/);
});

test('mergeVoiceTranscriptIntoDraft appends sequential voice transcripts cleanly', () => {
  assert.equal(mergeVoiceTranscriptIntoDraft('', 'Первое голосовое.'), 'Первое голосовое.');
  assert.equal(
    mergeVoiceTranscriptIntoDraft('Первое голосовое.', 'Второе голосовое.'),
    'Первое голосовое. Второе голосовое.',
  );
  assert.equal(
    mergeVoiceTranscriptIntoDraft('Заголовок:\n', 'Детали задачи'),
    'Заголовок:\nДетали задачи',
  );
  assert.equal(mergeVoiceTranscriptIntoDraft('Черновик ', 'продолжение'), 'Черновик продолжение');
  assert.equal(mergeVoiceTranscriptIntoDraft('Черновик', '   '), 'Черновик');
});

