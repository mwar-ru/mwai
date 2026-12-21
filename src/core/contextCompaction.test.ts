import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  estimateContextTokens,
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
