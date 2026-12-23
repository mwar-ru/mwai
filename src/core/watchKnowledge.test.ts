import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  buildWatchAiAnalysisPrompt,
  composeWatchAiReportMarkdown,
  createDefaultWatchAiAnalysisConfig,
  extractShortAiSummaryForChat,
  formatPlanMarkdown,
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
