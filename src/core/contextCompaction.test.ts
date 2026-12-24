import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  buildCompactionSummaryPrompt,
  estimateContextTokens,
  extractCompactionCandidates,
  mergeArchivedWithActiveMessages,
  mergeCompactedMessagesPreservingNewer,
  partitionCompactedMessagesForArchive,
  resolvePostCompactionTurn,
  runThreeStageCompaction,
  shouldTriggerAutoCompact,
} from './contextCompaction';
import { createProjectPlan } from './agentPlan';
import {
  buildWorkspaceBackupJson,
  exportChatToMarkdown,
  parseWorkspaceBackupJson,
} from './workspaceExport';
import { SEED_CHATS, SEED_MCP_SERVERS, SEED_PROJECTS, SEED_PROVIDERS, SEED_SETTINGS, SEED_SLASH_COMMANDS } from '../data/seedData';
import { SEED_SELF_LEARNING_RULES } from './promptMemory';

function makeMsg(i: number): MessageItem {
  return {
    id: `m-${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `Сообщение #${i} `.repeat(30),
    createdAt: '10:00',
    inContext: true,
    temporaryContext: false,
    toolCalls:
      i % 2 === 1
        ? [
            {
              id: `tc-${i}`,
              toolName: 'project_read_file',
              timestamp: '10:00:01',
              status: 'ok',
              summary: `Прочитан файл src/mod${i}.ts`,
              argsPreview: `{"path":"src/mod${i}.ts"}`,
              outputText: 'x'.repeat(1200),
            },
          ]
        : undefined,
  };
}

test('3-stage compaction prunes old turns, pins plan anchor, and reduces token footprint', () => {
  const msgs = Array.from({ length: 14 }, (_, i) => makeMsg(i + 1));
  const plan = createProjectPlan({ title: 'Релиз', steps: ['Правки', 'Тесты'] });
  const res = runThreeStageCompaction({
    messages: msgs,
    keepRecent: 4,
    plan,
    nowTime: '11:00',
  });
  assert.ok(res.summaryMessage);
  assert.equal(res.stats.summarizedMessages, 10);
  assert.equal(res.stats.prunedToolOutputs, 5);
  assert.equal(res.stats.afterInContext, 5); // 4 kept + 1 summary
  assert.ok(res.stats.estimatedTokensAfter < res.stats.estimatedTokensBefore);
  assert.match(res.summaryMessage!.content, /Якорь плана|якорь плана/i);

  assert.equal(
    shouldTriggerAutoCompact({
      messages: msgs,
      contextLength: 4096,
      thresholdPct: 60,
    }),
    estimateContextTokens(msgs, 2500) >= Math.round(4096 * 0.6),
  );
});

test('workspace export markdown and full JSON backup round-trip cleanly', () => {
  const md = exportChatToMarkdown(SEED_CHATS[0]);
  assert.match(md, /# Архитектура параллельных запросов mwai/);

  const json = buildWorkspaceBackupJson({
    appVersion: '0.1.18',
    settings: SEED_SETTINGS,
    providers: SEED_PROVIDERS,
    mcpServers: SEED_MCP_SERVERS,
    slashCommands: SEED_SLASH_COMMANDS,
    selfLearningRules: SEED_SELF_LEARNING_RULES,
    chats: SEED_CHATS,
    projects: SEED_PROJECTS,
  });
  const parsed = parseWorkspaceBackupJson(json);
  assert.equal(parsed.format, 'mwai-backup-v2');
  assert.equal(parsed.selfLearningRules.length, SEED_SELF_LEARNING_RULES.length);
  assert.equal(parsed.projects[0].plan?.steps.length, 4);
});

test('Stage 2 LLM compaction prompt extracts older turns and preserves Stage 3 plan anchor', () => {
  const msgs = Array.from({ length: 10 }, (_, i) => makeMsg(i + 1));
  const { older, kept } = extractCompactionCandidates(msgs, 4);
  assert.equal(older.length, 6);
  assert.equal(kept.length, 4);

  const plan = createProjectPlan({ title: 'Полировка v0.2.1', steps: ['Сборка', 'Проверка CI'] });
  const prompt = buildCompactionSummaryPrompt(older, plan);
  assert.match(prompt, /Полировка v0\.2\.1/);
  assert.match(prompt, /project_read_file/);

  const compacted = runThreeStageCompaction({
    messages: msgs,
    keepRecent: 4,
    plan,
    llmSummaryText: '- Прочитаны модули mod2/mod4/mod6.\n- Осталось проверить CI.',
    nowTime: '12:15',
  });
  assert.ok(compacted.summaryMessage);
  assert.match(compacted.summaryMessage!.content, /ИИ-сводка 3-этапной компактификации/);
  assert.match(compacted.summaryMessage!.content, /Осталось проверить CI/);
  assert.match(compacted.summaryMessage!.content, /якорь плана/i);

  const smallMsgs = Array.from({ length: 5 }, (_, i) => ({
    ...makeMsg(i + 1),
    content: 'Короткий шаг',
  }));
  assert.equal(
    shouldTriggerAutoCompact({
      messages: smallMsgs,
      contextLength: 100000,
      thresholdPct: 70,
      observedPromptTokens: 70729,
    }),
    true,
  );

  // Even when a brand-new loop starts (observedPromptTokens=0), latest API usage.inputTokens triggers auto-compact
  const apiAnchoredMsgs: MessageItem[] = [
    { ...makeMsg(1), content: 'Задача' },
    {
      ...makeMsg(2),
      role: 'assistant',
      content: 'Промежуточный ответ',
      usage: { inputTokens: 52442, outputTokens: 25, totalTokens: 52467 },
    },
    { ...makeMsg(3), role: 'user', content: 'проверь сам логи' },
  ];
  assert.equal(
    shouldTriggerAutoCompact({
      messages: apiAnchoredMsgs,
      contextLength: 65536,
      thresholdPct: 78,
      observedPromptTokens: 0,
    }),
    true,
  );
});

test('3-stage compaction pins modified files and recent tool errors as explicit anchors', () => {
  const msgs: MessageItem[] = [
    ...Array.from({ length: 4 }, (_, i) => makeMsg(i + 1)),
    {
      id: 'm-edit',
      role: 'assistant',
      content: 'Правка файла',
      createdAt: '10:05',
      inContext: true,
      temporaryContext: false,
      toolCalls: [
        {
          id: 'tc-edit',
          toolName: 'project_edit_file',
          timestamp: '10:05:01',
          status: 'ok',
          summary: 'Обновлён файл',
          argsPreview: '{"path":"src/App.tsx"}',
        },
        {
          id: 'tc-fail',
          toolName: 'project_run_command',
          timestamp: '10:05:02',
          status: 'error',
          summary: 'cargo check failed',
          argsPreview: '{"command":"cargo check"}',
        },
      ],
    },
    ...Array.from({ length: 4 }, (_, i) => makeMsg(i + 10)),
  ];
  const res = runThreeStageCompaction({ messages: msgs, keepRecent: 4, nowTime: '10:10' });
  assert.ok(res.summaryMessage);
  assert.match(res.summaryMessage!.content, /Изменённые файлы/);
  assert.match(res.summaryMessage!.content, /src\/App\.tsx/);
  assert.match(res.summaryMessage!.content, /Ошибки \/ проверки для контроля/);
  assert.match(res.summaryMessage!.content, /cargo check failed/);
});

test('mergeCompactedMessagesPreservingNewer and resolvePostCompactionTurn never drop newly sent user prompts', () => {
  const olderHistory: MessageItem[] = Array.from({ length: 8 }, (_, i) => makeMsg(i + 1));
  const preCompactIds = new Set(olderHistory.map((m) => m.id));
  const freshUserMsg: MessageItem = {
    id: 'u-fresh-1',
    role: 'user',
    content: 'Проверь git status и CI по релизу 0.4.4',
    createdAt: '01:45',
    inContext: true,
    temporaryContext: false,
  };

  // Compaction ran on a snapshot taken before React flushed freshUserMsg
  const compactRes = runThreeStageCompaction({
    messages: olderHistory,
    keepRecent: 3,
    nowTime: '01:45',
  });
  const liveMessages = [...olderHistory, freshUserMsg];
  const merged = mergeCompactedMessagesPreservingNewer(
    liveMessages,
    compactRes.messages,
    preCompactIds,
  );
  assert.ok(merged.some((m) => m.id === 'u-fresh-1'), 'fresh user message must survive compaction');
  assert.equal(merged[merged.length - 1].id, 'u-fresh-1');

  // Post-compaction turn builder must preserve the real user prompt instead of a generic resume string
  const turn = resolvePostCompactionTurn(
    merged,
    'Продолжай выполнение активного плана после автоматической компактификации контекста.',
  );
  assert.equal(turn.userPrompt, 'Проверь git status и CI по релизу 0.4.4');
  assert.ok(!turn.history.some((m) => m.id === 'u-fresh-1'));
});

test('partitionCompactedMessagesForArchive offloads only old out-of-context messages and mergeArchivedWithActiveMessages deduplicates', () => {
  const olderHistory: MessageItem[] = Array.from({ length: 10 }, (_, i) => ({
    ...makeMsg(i + 1),
    createdAt: new Date(Date.UTC(2026, 11, 20, 10, i, 0)).toISOString(),
  }));
  const compactRes = runThreeStageCompaction({
    messages: olderHistory,
    keepRecent: 3,
    nowTime: '2026-12-20T10:30:00.000Z',
  });
  // Pin one old message back into context to ensure partition never drops pinned items
  const withPinned = compactRes.messages.map((m) =>
    m.id === 'm-2' ? { ...m, inContext: true } : m,
  );
  const { archived, active } = partitionCompactedMessagesForArchive(withPinned);
  assert.ok(archived.length >= 5);
  assert.ok(archived.every((m) => !m.inContext && !m.temporaryContext));
  assert.ok(active.some((m) => m.id === 'm-2'));
  assert.ok(active.some((m) => m.id.startsWith('compact-')));
  assert.ok(active.some((m) => m.id === 'm-10'));

  const mergedDisplay = mergeArchivedWithActiveMessages(
    [...archived, active[0]], // includes duplicate that is already active
    active,
  );
  const uniqueIds = new Set(mergedDisplay.map((m) => m.id));
  assert.equal(mergedDisplay.length, uniqueIds.size);
  assert.equal(mergedDisplay[0].id, archived[0].id);
  assert.equal(mergedDisplay[mergedDisplay.length - 1].id, 'm-10');
});
