import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  computeScopeContextUsage,
  computeTaskRunStats,
  formatElapsedCompact,
  formatTokenCountCompact,
  resolveEffectiveContextLength,
} from './telemetryAnalytics';

test('computeScopeContextUsage uses latest post-compaction API inputTokens plus tail delta', () => {
  const messages: MessageItem[] = [
    {
      id: 'compact-100',
      role: 'assistant',
      content: '### Сводка 3-этапной компактификации',
      createdAt: '10:00',
      inContext: true,
      temporaryContext: false,
      stepIssueLabel: 'компактификация: сжато 12 сообщ.',
    },
    {
      id: 'u-1',
      role: 'user',
      content: 'Проверь updater.dart',
      createdAt: '10:01',
      inContext: true,
      temporaryContext: false,
    },
    {
      id: 'a-1',
      role: 'assistant',
      content: 'Читаю updater.dart',
      createdAt: '10:01',
      inContext: true,
      temporaryContext: false,
      usage: {
        inputTokens: 70000,
        outputTokens: 500,
        totalTokens: 70500,
      },
    },
  ];

  const stats = computeScopeContextUsage({
    messages,
    contextLength: 100000,
    autoCompactThresholdPct: 78,
  });

  assert.equal(stats.source, 'api');
  assert.equal(stats.usedTokens, 70500);
  assert.equal(stats.usedPct, 71);
  assert.equal(stats.compactAtTokens, 78000);
  assert.equal(stats.tokensUntilCompact, 7500);
  assert.equal(stats.remainingTokens, 29500);
  assert.equal(stats.status, 'warn');
});

test('computeScopeContextUsage falls back to estimation when compaction summary is newer than old API usage', () => {
  const messages: MessageItem[] = [
    {
      id: 'a-old',
      role: 'assistant',
      content: 'Старый ответ',
      createdAt: '10:00',
      inContext: false,
      temporaryContext: false,
      usage: { inputTokens: 85000, outputTokens: 200 },
    },
    {
      id: 'compact-200',
      role: 'assistant',
      content: 'Краткая сводка',
      createdAt: '10:02',
      inContext: true,
      temporaryContext: false,
      stepIssueLabel: 'компактификация: сжато 8 сообщ.',
    },
  ];

  const stats = computeScopeContextUsage({
    messages,
    contextLength: 100000,
    autoCompactThresholdPct: 78,
  });
  assert.equal(stats.source, 'estimated');
  assert.ok(stats.usedTokens < 5000);
});

test('computeTaskRunStats aggregates steps, tools, tokens, speed, and live elapsed time from last user task', () => {
  const messages: MessageItem[] = [
    {
      id: 'u-old',
      role: 'user',
      content: 'Старая задача',
      createdAt: '09:00',
      inContext: true,
      temporaryContext: false,
    },
    {
      id: 'a-old',
      role: 'assistant',
      content: 'Старый ответ',
      createdAt: '09:01',
      inContext: true,
      temporaryContext: false,
      usage: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500, totalDurationMs: 2000 },
    },
    {
      id: 'u-curr',
      role: 'user',
      content: 'Почини автообновление',
      createdAt: '10:00',
      inContext: true,
      temporaryContext: false,
    },
    {
      id: 'a-1',
      role: 'assistant',
      content: 'Шаг 1',
      createdAt: '10:00',
      inContext: true,
      temporaryContext: false,
      toolCalls: [
        {
          id: 'tc-1',
          toolName: 'project_read_file',
          timestamp: '10:00:01',
          status: 'ok',
          summary: 'ok',
          argsPreview: '{}',
        },
        {
          id: 'tc-2',
          toolName: 'project_edit_file',
          timestamp: '10:00:02',
          status: 'ok',
          summary: 'ok',
          argsPreview: '{}',
        },
      ],
      usage: {
        inputTokens: 12000,
        outputTokens: 300,
        totalTokens: 12300,
        generationMs: 3000,
        totalDurationMs: 3500,
        tokPerSec: 100,
      },
    },
    {
      id: 'sys-1',
      role: 'assistant',
      content: 'System nudge',
      createdAt: '10:00',
      inContext: false,
      temporaryContext: false,
      isSystemTrigger: true,
    },
    {
      id: 'a-2',
      role: 'assistant',
      content: 'Шаг 2',
      createdAt: '10:01',
      inContext: true,
      temporaryContext: false,
      usage: {
        inputTokens: 14000,
        outputTokens: 200,
        totalTokens: 14200,
        generationMs: 2000,
        totalDurationMs: 2500,
        tokPerSec: 100,
      },
    },
  ];

  const stats = computeTaskRunStats(messages);
  assert.equal(stats.hasTask, true);
  assert.equal(stats.stepsCount, 2);
  assert.equal(stats.toolCallsCount, 2);
  assert.equal(stats.outputTokens, 500);
  assert.equal(stats.totalProcessedTokens, 26500);
  assert.equal(stats.peakPromptTokens, 14000);
  assert.equal(stats.elapsedMs, 6000);
  assert.equal(stats.avgTokPerSec, 100);

  const liveStats = computeTaskRunStats(messages, {
    activeTaskStartedAtMs: 1000,
    nowMs: 11250,
  });
  assert.equal(liveStats.elapsedMs, 10250);

  assert.equal(formatTokenCountCompact(70729), '70.7k');
  assert.equal(formatElapsedCompact(65400), '1м 05с');
});

test('resolveEffectiveContextLength respects per-model overrides and caps model spec by provider allocation', () => {
  // Provider allocated 32k even though model YAML declares 512k -> cap at 32k
  assert.equal(
    resolveEffectiveContextLength({
      capabilityContextLength: 524288,
      providerContextLength: 32768,
    }),
    32768,
  );
  // Model itself only supports 16k on a 64k provider -> cap at 16k
  assert.equal(
    resolveEffectiveContextLength({
      capabilityContextLength: 16384,
      providerContextLength: 65536,
    }),
    16384,
  );
  // Explicit per-model override always wins (whether smaller or larger than defaults)
  assert.equal(
    resolveEffectiveContextLength({
      modelOverride: 24576,
      capabilityContextLength: 524288,
      providerContextLength: 65536,
    }),
    24576,
  );
  assert.equal(
    resolveEffectiveContextLength({
      modelOverride: 131072,
      capabilityContextLength: 65536,
      providerContextLength: 65536,
    }),
    131072,
  );
  // Fallback when neither is set
  assert.equal(resolveEffectiveContextLength({}), 32768);
});

