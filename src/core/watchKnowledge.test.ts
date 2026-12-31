import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  buildWatchAiAnalysisPrompt,
  composeWatchAiReportMarkdown,
  computeWatchCountdown,
  createDefaultWatchAiAnalysisConfig,
  extractRelevantCiLogExcerpt,
  extractShortAiSummaryForChat,
  formatPlanMarkdown,
  formatWatchIntervalShort,
  formatWatchRemainingShort,
  isReadOnlyAgentPolicy,
  normalizeRemoteRepoInput,
  renderWatchDigestMarkdown,
  resolveWatchAiTarget,
  sanitizeProjectSlug,
  shouldRunWatchAiAnalysis,
} from './watchKnowledge';
import type { ProviderConfig } from '../types/mwai';

test('isReadOnlyAgentPolicy blocks mutations for both plan and watch', () => {
  assert.equal(isReadOnlyAgentPolicy('plan'), true);
  assert.equal(isReadOnlyAgentPolicy('watch'), true);
  assert.equal(isReadOnlyAgentPolicy('auto'), false);
  assert.equal(isReadOnlyAgentPolicy('build'), false);
});

test('normalizeRemoteRepoInput parses GitHub/GitLab HTTPS, SSH, and owner/repo formats', () => {
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwarr/mwai.git'), 'mwarr/mwai');
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwar-ru/mwai'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwar-ru/mwai/actions'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('https://token@github.com/mwar-ru/mwai.git'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('ssh://git@github.com/mwar-ru/mwai.git'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('github.com/mwar-ru/mwai'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('git@github.com:mwarr/mwai.git'), 'mwarr/mwai');
  assert.equal(normalizeRemoteRepoInput('https://gitlab.com/team/app/issues'), 'team/app');
  assert.equal(normalizeRemoteRepoInput('https://gitlab.com/org/sub/app/-/pipelines'), 'org/sub/app');
  assert.equal(normalizeRemoteRepoInput('  mwarr/mwttt  '), 'mwarr/mwttt');
});

test('renderWatchDigestMarkdown applies custom and default templates cleanly', () => {
  const md = renderWatchDigestMarkdown({
    template: DEFAULT_WATCH_DIGEST_TEMPLATE,
    project: {
      name: 'mwttt',
      rootPath: '',
      remoteRepo: 'mwarr/mwttt',
      gitBranch: 'main',
      plan: null,
    },
    updatedAt: '2026-05-01T12:00:00Z',
    ciStatus: 'failed (#42)',
    alerts: 'Build failed on Windows runner',
  });
  assert.match(md, /# mwttt — Сводка наблюдения \(Watch\)/);
  assert.match(md, /mwarr\/mwttt/);
  assert.match(md, /только удалённый репозиторий/);
  assert.match(md, /failed \(#42\)/);
  assert.match(md, /Build failed on Windows runner/);
});

test('formatPlanMarkdown exports structured checklist and comments', () => {
  const md = formatPlanMarkdown('mwai', {
    id: 'p1',
    title: 'Релиз 0.3.0',
    goal: 'Watch mode + Telegram',
    createdAt: '2026-05-01',
    updatedAt: '2026-05-01',
    steps: [
      { id: 'step-1', title: 'Добавить Watch', status: 'done', aiNote: 'Готово' },
      { id: 'step-2', title: 'Настроить Telegram', status: 'in_progress' },
    ],
    comments: [{ id: 'c1', author: 'user', text: 'Без сервера', createdAt: '10:00' }],
  });
  assert.match(md, /- \[x\] \*\*step-1\*\*: Добавить Watch/);
  assert.match(md, /- \[-\] \*\*step-2\*\*: Настроить Telegram/);
  assert.match(md, /Без сервера/);
});

test('sanitizeProjectSlug strips unsafe path characters', () => {
  assert.equal(sanitizeProjectSlug('../My Project / v0.3!'), 'my-project-v0-3');
});

test('Watch AI analysis defaults to error events and auto_local without calling cloud providers', () => {
  const def = createDefaultWatchAiAnalysisConfig();
  assert.equal(def.enabled, true);
  assert.equal(def.modelMode, 'auto_local');
  assert.equal(shouldRunWatchAiAnalysis(def, 'ci_failed'), true);
  assert.equal(shouldRunWatchAiAnalysis(def, 'agent_error'), true);
  assert.equal(shouldRunWatchAiAnalysis(def, 'ci_passed'), false);
  assert.equal(shouldRunWatchAiAnalysis(def, 'watch_alert'), false);

  const cloudProvider: ProviderConfig = {
    id: 'prov-cloud',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    isOnline: true,
    allowParallel: false,
    maxConcurrent: 1,
    models: ['anthropic/claude-3.5-sonnet'],
    favoriteModels: [],
    contextLength: 128000,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 60,
  };
  const localProvider: ProviderConfig = {
    id: 'prov-local',
    name: 'llama-swap (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['qwen3-coder-30b-a3b', 'gemma-3-27b'],
    favoriteModels: [],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 120,
  };

  // Cloud-only setup: auto_local must refuse rather than silently spending cloud quota
  const cloudOnly = resolveWatchAiTarget({
    config: def,
    providers: [cloudProvider],
    selectedProviderId: 'prov-cloud',
    selectedModel: 'anthropic/claude-3.5-sonnet',
  });
  assert.equal(cloudOnly.ok, false);

  // With local available: auto_local picks local provider & favorite/first model
  const autoPicked = resolveWatchAiTarget({
    config: def,
    providers: [cloudProvider, localProvider],
    favoriteModelKeys: ['prov-local::gemma-3-27b'],
  });
  assert.equal(autoPicked.ok, true);
  if (autoPicked.ok) {
    assert.equal(autoPicked.provider.id, 'prov-local');
    assert.equal(autoPicked.model, 'gemma-3-27b');
    assert.equal(autoPicked.source, 'auto_local');
  }

  // Device default model is picked automatically when Watch has no manual override
  const deviceDefaultPicked = resolveWatchAiTarget({
    config: def,
    providers: [cloudProvider, localProvider],
    defaultModel: { providerId: 'prov-local', modelId: 'qwen3-coder-30b-a3b' },
    favoriteModelKeys: ['prov-local::gemma-3-27b'],
  });
  assert.equal(deviceDefaultPicked.ok, true);
  if (deviceDefaultPicked.ok) {
    assert.equal(deviceDefaultPicked.provider.id, 'prov-local');
    assert.equal(deviceDefaultPicked.model, 'qwen3-coder-30b-a3b');
    assert.equal(deviceDefaultPicked.source, 'device_default');
  }

  // Manual mode overrides even when a device default model is configured
  const manualPicked = resolveWatchAiTarget({
    config: {
      ...def,
      modelMode: 'manual',
      providerId: 'prov-cloud',
      model: 'anthropic/claude-3.5-sonnet',
    },
    providers: [cloudProvider, localProvider],
    defaultModel: { providerId: 'prov-local', modelId: 'qwen3-coder-30b-a3b' },
  });
  assert.equal(manualPicked.ok, true);
  if (manualPicked.ok) {
    assert.equal(manualPicked.provider.id, 'prov-cloud');
    assert.equal(manualPicked.model, 'anthropic/claude-3.5-sonnet');
    assert.equal(manualPicked.source, 'manual');
  }
});

test('buildWatchAiAnalysisPrompt and composeWatchAiReportMarkdown strip <think> and attach raw logs cleanly', () => {
  const prompt = buildWatchAiAnalysisPrompt({
    projectName: 'mwai',
    remoteRepo: 'mwar-ru/mwai',
    branch: 'main',
    eventKind: 'ci_failed',
    eventTitle: 'Watch обнаружил падение CI',
    summary: 'Build Android failed',
    rawDetails: 'error[E0425]: cannot find value `foo` in src-tauri/src/lib.rs:120',
    customInstructions: 'Сделай упор на ошибки Rust.',
  });
  assert.match(prompt, /mwar-ru\/mwai/);
  assert.match(prompt, /Сделай упор на ошибки Rust/);
  assert.match(prompt, /error\[E0425\]/);

  const report = composeWatchAiReportMarkdown({
    projectName: 'mwai',
    eventKind: 'ci_failed',
    eventTitle: 'Падение сборки CI',
    modelLabel: 'qwen3-coder-30b-a3b · llama-swap (Local)',
    branch: 'main',
    runId: 999,
    webUrl: 'https://github.com/mwar-ru/mwai/actions/runs/999',
    updatedAt: '2026-12-22T12:00:00Z',
    aiAnalysisMarkdown:
      '<think>internal reasoning</think>\n```markdown\n## Краткий вывод\nУпала компиляция Rust из-за foo.\n```',
    rawDigestMarkdown: 'error[E0425]: cannot find value `foo`',
  });
  assert.ok(!report.includes('internal reasoning'));
  assert.match(report, /# Watch AI-отчёт — mwai/);
  assert.match(report, /Упала компиляция Rust из-за foo/);
  assert.match(report, /<details>/);
  assert.match(report, /error\[E0425\]/);

  const short = extractShortAiSummaryForChat('<think>hidden</think>\n## Краткий вывод\nВсё ок.');
  assert.equal(short, '## Краткий вывод\nВсё ок.');
});

test('Watch AI busy-provider policy defaults to wait, clamps timeout, and detects busy errors', async () => {
  const {
    DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
    MAX_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
    MIN_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
    isProviderBusyErrorMessage,
    normalizeWatchAiAnalysisConfig,
    waitForWatchAiProviderSlot,
  } = await import('./watchKnowledge');

  const def = createDefaultWatchAiAnalysisConfig();
  assert.equal(def.onProviderBusy, 'wait');
  assert.equal(def.busyWaitTimeoutSec, DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC);

  const normalizedSkip = normalizeWatchAiAnalysisConfig({
    onProviderBusy: 'skip',
    busyWaitTimeoutSec: 5,
  });
  assert.equal(normalizedSkip.onProviderBusy, 'skip');
  assert.equal(normalizedSkip.busyWaitTimeoutSec, MIN_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC);

  const normalizedMax = normalizeWatchAiAnalysisConfig({
    onProviderBusy: 'wait',
    busyWaitTimeoutSec: 99999,
  });
  assert.equal(normalizedMax.onProviderBusy, 'wait');
  assert.equal(normalizedMax.busyWaitTimeoutSec, MAX_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC);

  assert.equal(
    isProviderBusyErrorMessage(
      "Провайдер 'OpenRouter' занят (1/1) — дождитесь завершения активного ответа или выберите другого провайдера.",
    ),
    true,
  );
  assert.equal(isProviderBusyErrorMessage('Provider busy'), true);
  assert.equal(isProviderBusyErrorMessage('401 Unauthorized'), false);

  // Acquires immediately when free
  const immediate = await waitForWatchAiProviderSlot({
    isSlotAvailable: () => true,
    maxWaitMs: 5000,
  });
  assert.equal(immediate.acquired, true);
  assert.equal(immediate.waitedMs, 0);

  // Waits until slot frees up after 3 ticks
  let virtualNow = 1000;
  let checks = 0;
  const waited = await waitForWatchAiProviderSlot({
    isSlotAvailable: () => {
      checks += 1;
      return checks >= 4;
    },
    maxWaitMs: 2000,
    pollIntervalMs: 250,
    now: () => virtualNow,
    sleep: async (ms) => {
      virtualNow += ms;
    },
  });
  assert.equal(waited.acquired, true);
  assert.equal(waited.timedOut, false);
  assert.equal(waited.waitedMs, 750);

  // Times out cleanly when provider stays busy
  let tNow = 0;
  const timedOut = await waitForWatchAiProviderSlot({
    isSlotAvailable: () => false,
    maxWaitMs: 600,
    pollIntervalMs: 250,
    now: () => tNow,
    sleep: async (ms) => {
      tNow += ms;
    },
  });
  assert.equal(timedOut.acquired, false);
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.waitedMs, 600);
});

test('extractRelevantCiLogExcerpt preserves Playwright traceback and Call log while stripping cleanup boilerplate', () => {
  const sampleRawLog = [
    '##[group]Run python tests/ui_navigation.py',
    'Traceback (most recent call last):',
    '  File "/workspace/tests/ui_navigation.py", line 524, in test_entity_actions_visible',
    '    expect(actions).to_be_visible(timeout=5000)',
    'AssertionError: Locator expected to be visible',
    'Actual value: <element(s) not found>',
    'Call log:',
    '  - waiting for locator(".entity-actions") to be visible',
    '##[error]Process completed with exit code 1.',
    '##[group]Run actions/upload-artifact@v6',
    'Finalizing artifact upload',
    'SHA256 digest of uploaded artifact e94012c33833ddc0d9fe934bc141316738acda3eb9bb87a59daedad758fc3512',
    'Artifact mobile-ui-trace.zip successfully uploaded',
    '##[endgroup]',
    '##[group]Post job cleanup',
    '[command]/usr/bin/git config --local --name-only --get-regexp core\\.sshCommand',
    '##[command]/usr/bin/docker rm --force container123',
    'Cleaning up orphan processes',
    '##[endgroup]',
  ].join('\n');

  const cleaned = extractRelevantCiLogExcerpt(sampleRawLog, 6500);
  assert.match(cleaned, /Run python tests\/ui_navigation\.py/);
  assert.match(cleaned, /tests\/ui_navigation\.py", line 524/);
  assert.match(cleaned, /expect\(actions\)\.to_be_visible/);
  assert.match(cleaned, /AssertionError: Locator expected to be visible/);
  assert.match(cleaned, /Actual value: <element\(s\) not found>/);
  assert.match(cleaned, /waiting for locator\("\.entity-actions"\)/);

  assert.doesNotMatch(cleaned, /upload-artifact/);
  assert.doesNotMatch(cleaned, /SHA256 digest of uploaded artifact/);
  assert.doesNotMatch(cleaned, /Post job cleanup/);
  assert.doesNotMatch(cleaned, /docker rm/);
  assert.doesNotMatch(cleaned, /git config/);
  assert.doesNotMatch(cleaned, /Cleaning up orphan processes/);

  const prompt = buildWatchAiAnalysisPrompt({
    projectName: 'mwTasky',
    remoteRepo: 'mwar-ru/mwTasky',
    branch: 'main',
    eventKind: 'ci_failed',
    eventTitle: 'Watch обнаружил падение CI',
    summary: 'mobile-ui failed',
    rawDetails: sampleRawLog,
  });

  assert.match(prompt, /tests\/ui_navigation\.py", line 524/);
  assert.match(prompt, /waiting for locator\("\.entity-actions"\)/);
  assert.doesNotMatch(prompt, /SHA256 digest of uploaded artifact/);
  assert.doesNotMatch(prompt, /docker rm --force container123/);
  assert.match(prompt, /Обязательные правила точности/);
  assert.match(prompt, /селектор\/локатор/);
  assert.match(prompt, /Expected` vs `Actual/);
  assert.match(prompt, /Не выдумывай факты/);
});

test('Watch AI smartly reuses recently active local text model on same provider via live running/TTL or manual window', async () => {
  const {
    parseRunningLocalModelsPayload,
    recordRecentLocalTextUsage,
    resolveWatchAiTarget,
  } = await import('./watchKnowledge');

  const llamaSwap: ProviderConfig = {
    id: 'llama-swap',
    name: 'llama-swap (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['glimmer15-basalt', 'qwen3-coder-30b-a3b', 'whisper-large-v3', 'glm-ocr'],
    favoriteModels: [],
    contextLength: 32768,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 300,
  };
  const cloudProv: ProviderConfig = {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['claude-3.7-sonnet', 'gpt-4o'],
    favoriteModels: [],
    contextLength: 200000,
    reasoningEfforts: ['none', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 120,
  };

  const now = 1_760_000_000_000;
  // Whisper/OCR and cloud providers are ignored when recording recent local text activity
  let usages = recordRecentLocalTextUsage({}, llamaSwap, 'whisper-large-v3', undefined, now - 10_000);
  usages = recordRecentLocalTextUsage(usages, llamaSwap, 'glm-ocr', undefined, now - 10_000);
  usages = recordRecentLocalTextUsage(usages, cloudProv, 'gpt-4o', undefined, now - 10_000);
  assert.deepEqual(usages, {});

  usages = recordRecentLocalTextUsage(usages, llamaSwap, 'qwen3-coder-30b-a3b', undefined, now - 45_000);
  assert.equal(usages['llama-swap']?.model, 'qwen3-coder-30b-a3b');

  // 1. Live llama-swap /running confirms recent model is loaded -> reuse it
  const runningSnap = parseRunningLocalModelsPayload(
    { running: [{ model: 'qwen3-coder-30b-a3b', state: 'ready' }] },
    now,
  );
  assert.equal(runningSnap.supported, true);
  assert.equal(runningSnap.source, 'llama-swap');

  const resLive = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'auto_local', reuseRecentLocalModel: true },
    providers: [llamaSwap, cloudProv],
    defaultModel: { providerId: 'llama-swap', modelId: 'glimmer15-basalt' },
    recentLocalTextUsages: usages,
    liveRunningModelsByProvider: { 'llama-swap': runningSnap },
    nowMs: now,
  });
  assert.equal(resLive.ok, true);
  if (resLive.ok) {
    assert.equal(resLive.source, 'recent_local');
    assert.equal(resLive.model, 'qwen3-coder-30b-a3b');
    assert.equal(resLive.replacedModel, 'glimmer15-basalt');
  }

  // 2. If live /running says recent model is already unloaded -> fall back to configured Watch model
  const emptySnap = parseRunningLocalModelsPayload({ running: [] }, now);
  const resUnloaded = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'auto_local', reuseRecentLocalModel: true },
    providers: [llamaSwap],
    defaultModel: { providerId: 'llama-swap', modelId: 'glimmer15-basalt' },
    recentLocalTextUsages: usages,
    liveRunningModelsByProvider: { 'llama-swap': emptySnap },
    nowMs: now,
  });
  assert.equal(resUnloaded.ok, true);
  if (resUnloaded.ok) {
    assert.equal(resUnloaded.source, 'device_default');
    assert.equal(resUnloaded.model, 'glimmer15-basalt');
  }

  // 3. Ollama /api/ps with valid vs expired expires_at
  const ollamaLive = parseRunningLocalModelsPayload(
    { models: [{ name: 'qwen3-coder-30b-a3b', expires_at: new Date(now + 120_000).toISOString() }] },
    now,
  );
  assert.equal(ollamaLive.supported, true);
  assert.equal(ollamaLive.source, 'ollama');
  assert.equal(ollamaLive.models.length, 1);

  const ollamaExpired = parseRunningLocalModelsPayload(
    { models: [{ name: 'qwen3-coder-30b-a3b', expires_at: new Date(now - 5_000).toISOString() }] },
    now,
  );
  assert.equal(ollamaExpired.models.length, 0);

  // 4. Fallback to discovered model TTL when live snapshot is unavailable
  const resTtlOk = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'manual', providerId: 'llama-swap', model: 'glimmer15-basalt', recentLocalModelWindowSec: 20 },
    providers: [llamaSwap],
    recentLocalTextUsages: usages, // 45s ago
    capabilityCache: {
      'llama-swap::qwen3-coder-30b-a3b': {
        key: 'llama-swap::qwen3-coder-30b-a3b',
        providerId: 'llama-swap',
        modelId: 'qwen3-coder-30b-a3b',
        supportsThinking: true,
        supportedLevels: ['none', 'low', 'medium', 'high'],
        source: 'api_metadata',
        ttlSec: 120,
        updatedAt: new Date(now).toISOString(),
      },
    },
    nowMs: now,
  });
  assert.equal(resTtlOk.ok, true);
  if (resTtlOk.ok) {
    assert.equal(resTtlOk.source, 'recent_local');
    assert.equal(resTtlOk.model, 'qwen3-coder-30b-a3b');
  }

  // 5. Fallback to manual window when neither live probe nor TTL exists
  const resWindowIn = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'manual', providerId: 'llama-swap', model: 'glimmer15-basalt', recentLocalModelWindowSec: 60 },
    providers: [llamaSwap],
    recentLocalTextUsages: usages, // 45s ago <= 60s
    nowMs: now,
  });
  assert.equal(resWindowIn.ok, true);
  if (resWindowIn.ok) {
    assert.equal(resWindowIn.source, 'recent_local');
    assert.equal(resWindowIn.model, 'qwen3-coder-30b-a3b');
  }

  const resWindowExpired = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'manual', providerId: 'llama-swap', model: 'glimmer15-basalt', recentLocalModelWindowSec: 30 },
    providers: [llamaSwap],
    recentLocalTextUsages: usages, // 45s ago > 30s
    nowMs: now,
  });
  assert.equal(resWindowExpired.ok, true);
  if (resWindowExpired.ok) {
    assert.equal(resWindowExpired.source, 'manual');
    assert.equal(resWindowExpired.model, 'glimmer15-basalt');
  }

  // 6. Checkbox OFF disables reuse
  const resDisabled = resolveWatchAiTarget({
    config: { enabled: true, modelMode: 'manual', providerId: 'llama-swap', model: 'glimmer15-basalt', reuseRecentLocalModel: false },
    providers: [llamaSwap],
    recentLocalTextUsages: usages,
    liveRunningModelsByProvider: { 'llama-swap': runningSnap },
    nowMs: now,
  });
  assert.equal(resDisabled.ok, true);
  if (resDisabled.ok) {
    assert.equal(resDisabled.source, 'manual');
    assert.equal(resDisabled.model, 'glimmer15-basalt');
  }
});

test('resolveWatchAiTarget does not hard-skip configured defaultModel or local provider on stale unavailable status', () => {
  const def = createDefaultWatchAiAnalysisConfig();
  const staleLlamaSwap: ProviderConfig = {
    id: 'llama-swap',
    name: 'llama-swap (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 2,
    models: ['glimmer15-basalt'],
    favoriteModels: [],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'unavailable',
    timeoutSec: 300,
  };

  const withDefault = resolveWatchAiTarget({
    config: def,
    providers: [staleLlamaSwap],
    defaultModel: { providerId: 'llama-swap', modelId: 'glimmer15-basalt' },
  });
  assert.equal(withDefault.ok, true);
  if (withDefault.ok) {
    assert.equal(withDefault.source, 'device_default');
    assert.equal(withDefault.model, 'glimmer15-basalt');
  }

  const autoFallback = resolveWatchAiTarget({
    config: def,
    providers: [staleLlamaSwap],
  });
  assert.equal(autoFallback.ok, true);
  if (autoFallback.ok) {
    assert.equal(autoFallback.source, 'auto_local');
    assert.equal(autoFallback.model, 'glimmer15-basalt');
  }
});

test('updateWatchMessageInPlace updates latest Watch card without duplicating messages or stacking notes', async () => {
  const { updateWatchMessageInPlace } = await import('./watchKnowledge');

  const initial = [
    {
      id: 'watch-pending-100',
      role: 'assistant' as const,
      isSystemTrigger: true,
      systemTriggerSummary: 'Watch: выполняется CI — #52',
      content: '**Watch [mwTasky]**: запущен новый Actions/CI — #52',
      createdAt: '2026-12-28T12:10:00.000Z',
      inContext: false,
      temporaryContext: false,
    },
    {
      id: 'watch-pending-ai-101',
      role: 'assistant' as const,
      isSystemTrigger: true,
      systemTriggerSummary: 'Watch: отложенные замечания наблюдателя',
      content: 'AI note',
      createdAt: '2026-12-28T12:11:00.000Z',
      inContext: false,
      temporaryContext: false,
    },
  ];

  const first = updateWatchMessageInPlace({
    messages: initial,
    kindPrefix: 'watch-pending-',
    ciSummary: '#52 running',
    checkedTimeLabel: '12:15',
    updatedAtIso: '2026-12-28T12:15:00.000Z',
  });
  assert.equal(first.updated, true);
  assert.equal(first.updatedMessageId, 'watch-pending-100');
  assert.equal(first.messages.length, 2);
  assert.equal(first.messages[0].updatedPulseAt, '2026-12-28T12:15:00.000Z');
  assert.match(first.messages[0].systemTriggerSummary ?? '', /12:15/);
  assert.match(first.messages[0].content, /Проверено вручную в 12:15 — статус без изменений/);

  const second = updateWatchMessageInPlace({
    messages: first.messages,
    kindPrefix: 'watch-pending-',
    ciSummary: '#52 running',
    checkedTimeLabel: '12:18',
    updatedAtIso: '2026-12-28T12:18:00.000Z',
  });
  assert.equal(second.updated, true);
  assert.equal(second.messages.length, 2);
  assert.match(second.messages[0].content, /Проверено вручную в 12:18/);
  assert.ok(!second.messages[0].content.includes('12:15'));
  assert.equal((second.messages[0].content.match(/Проверено вручную/g) ?? []).length, 1);

  const missing = updateWatchMessageInPlace({
    messages: initial,
    kindPrefix: 'watch-alert-',
    ciSummary: '#52 failed',
    checkedTimeLabel: '12:20',
    updatedAtIso: '2026-12-28T12:20:00.000Z',
  });
  assert.equal(missing.updated, false);
});

test('formatWatchIntervalShort and formatWatchRemainingShort format compact Russian durations', () => {
  assert.equal(formatWatchIntervalShort(undefined), '1м');
  assert.equal(formatWatchIntervalShort(10), '15с');
  assert.equal(formatWatchIntervalShort(30), '30с');
  assert.equal(formatWatchIntervalShort(60), '1м');
  assert.equal(formatWatchIntervalShort(90), '1м 30с');
  assert.equal(formatWatchIntervalShort(180), '3м');
  assert.equal(formatWatchIntervalShort(300), '5м');
  assert.equal(formatWatchIntervalShort(3600), '1ч');

  assert.equal(formatWatchRemainingShort(0), 'сейчас');
  assert.equal(formatWatchRemainingShort(12), '12с');
  assert.equal(formatWatchRemainingShort(60), '1:00');
  assert.equal(formatWatchRemainingShort(102), '1:42');
  assert.equal(formatWatchRemainingShort(3660), '1ч 01м');
});

test('computeWatchCountdown calculates progress, remaining time, paused and due states', () => {
  const paused = computeWatchCountdown({
    intervalSec: 180,
    lastCheckAt: '2026-12-31T12:00:00.000Z',
    running: false,
    nowMs: Date.parse('2026-12-31T12:01:30.000Z'),
  });
  assert.equal(paused.running, false);
  assert.equal(paused.intervalLabel, '3м');
  assert.equal(paused.remainingSec, null);
  assert.equal(paused.remainingLabel, null);
  assert.equal(paused.progressRatio, 0);
  assert.equal(paused.progressPct, 0);

  const half = computeWatchCountdown({
    intervalSec: 60,
    lastCheckAt: '2026-12-31T12:00:00.000Z',
    running: true,
    nowMs: Date.parse('2026-12-31T12:00:30.000Z'),
  });
  assert.equal(half.running, true);
  assert.equal(half.intervalLabel, '1м');
  assert.equal(half.remainingSec, 30);
  assert.equal(half.remainingLabel, '30с');
  assert.equal(half.progressRatio, 0.5);
  assert.equal(half.progressPct, 50);
  assert.equal(half.isDueNow, false);
  assert.ok(half.nextCheckTimeLabel && /^\d{2}:\d{2}:\d{2}$/.test(half.nextCheckTimeLabel));

  const freshlyChecked = computeWatchCountdown({
    intervalSec: 180,
    lastCheckAt: '2026-12-31T12:00:00.000Z',
    running: true,
    nowMs: Date.parse('2026-12-31T12:00:00.000Z'),
  });
  assert.equal(freshlyChecked.progressPct, 0);
  assert.equal(freshlyChecked.remainingSec, 180);
  assert.equal(freshlyChecked.remainingLabel, '3:00');

  const overdue = computeWatchCountdown({
    intervalSec: 60,
    lastCheckAt: '2026-12-31T12:00:00.000Z',
    running: true,
    nowMs: Date.parse('2026-12-31T12:01:05.000Z'),
  });
  assert.equal(overdue.progressPct, 100);
  assert.equal(overdue.remainingSec, 0);
  assert.equal(overdue.remainingLabel, 'сейчас');
  assert.equal(overdue.isDueNow, true);

  const neverChecked = computeWatchCountdown({
    intervalSec: 60,
    lastCheckAt: undefined,
    running: true,
    nowMs: Date.parse('2026-12-31T12:00:00.000Z'),
  });
  assert.equal(neverChecked.progressPct, 100);
  assert.equal(neverChecked.remainingLabel, 'сейчас');
  assert.equal(neverChecked.isDueNow, true);
});



