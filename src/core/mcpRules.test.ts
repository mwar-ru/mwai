import assert from 'node:assert/strict';
import test from 'node:test';
import type { McpRuleItem, McpServerConfig } from '../types/mwai';
import {
  buildMcpReflectionPrompt,
  deleteMcpRule,
  formatMcpRulesForPrompt,
  mergeMcpRulesThreeWay,
  normalizeMcpRules,
  parseMcpReflectionActions,
  resolveMcpServerByRef,
  updateMcpRule,
  upsertMcpRule,
} from './mcpRules';

test('upsertMcpRule, updateMcpRule, and deleteMcpRule preserve createdAt and update updatedAt', () => {
  const t1 = '2026-12-28T10:00:00.000Z';
  const t2 = '2026-12-28T11:30:00.000Z';
  const t3 = '2026-12-28T12:15:00.000Z';

  const res1 = upsertMcpRule([], {
    title: 'Сначала проверяй права',
    content: 'Перед аналитикой всегда вызывай whoami, чтобы понять права текущего пользователя.',
    kind: 'workflow',
    toolName: 'whoami',
    source: 'auto',
    nowIso: t1,
  });
  assert.equal(res1.action, 'created');
  assert.ok(res1.rule);
  assert.equal(res1.rule.createdAt, t1);
  assert.equal(res1.rule.updatedAt, t1);
  assert.equal(res1.rule.kind, 'workflow');
  assert.equal(res1.rule.toolName, 'whoami');

  // Deduplicating identical content preserves createdAt, bumps hitCount and updatedAt
  const resDup = upsertMcpRule(res1.rules, {
    content: 'Перед аналитикой всегда вызывай whoami, чтобы понять права текущего пользователя.',
    source: 'auto',
    nowIso: t2,
  });
  assert.equal(resDup.action, 'updated');
  assert.equal(resDup.rules.length, 1);
  assert.equal(resDup.rule?.createdAt, t1);
  assert.equal(resDup.rule?.updatedAt, t2);
  assert.equal(resDup.rule?.hitCount, 2);

  // Manual edit via updateMcpRule keeps createdAt intact and updates updatedAt
  const edited = updateMcpRule(
    resDup.rules,
    res1.rule.id,
    {
      title: 'Обязательно whoami первым шагом',
      content: 'Всегда вызывай whoami до analytics_query и recent_deals.',
      kind: 'truth',
      pinned: true,
    },
    t3,
  );
  assert.equal(edited.rule?.createdAt, t1);
  assert.equal(edited.rule?.updatedAt, t3);
  assert.equal(edited.rule?.kind, 'truth');
  assert.equal(edited.rule?.pinned, true);

  // Delete removes the rule cleanly
  const removed = deleteMcpRule(edited.rules, res1.rule.id);
  assert.equal(removed.deleted?.id, res1.rule.id);
  assert.equal(removed.rules.length, 0);
});

test('resolveMcpServerByRef and formatMcpRulesForPrompt resolve servers and format structured prompt', () => {
  const servers: McpServerConfig[] = [
    {
      id: 'mcp-crm-1',
      name: 'Atlas CRM',
      transport: 'http_sse',
      target: 'http://127.0.0.1:9001/mcp',
      enabled: true,
      rules: [
        {
          id: 'r-disabled',
          title: 'Отключённое правило',
          content: 'Не должно попасть в промпт.',
          kind: 'avoid',
          source: 'manual',
          enabled: false,
          createdAt: '2026-12-28T09:00:00Z',
          updatedAt: '2026-12-28T09:00:00Z',
        },
        {
          id: 'r-pin',
          title: 'Таблица сделок',
          content: 'Свежие сделки сортируй по created_at DESC в api.leads.',
          kind: 'truth',
          source: 'manual',
          enabled: true,
          pinned: true,
          toolName: 'analytics_query',
          createdAt: '2026-12-28T09:10:00Z',
          updatedAt: '2026-12-28T09:10:00Z',
        },
        {
          id: 'r-auto',
          title: 'Не использовать recent_deals для даты создания',
          content: 'recent_deals фильтрует по дате изменения, а не создания.',
          kind: 'avoid',
          source: 'auto',
          enabled: true,
          createdAt: '2026-12-28T09:20:00Z',
          updatedAt: '2026-12-28T09:20:00Z',
        },
      ],
    },
  ];

  assert.equal(resolveMcpServerByRef(servers, 'mcp-crm-1')?.id, 'mcp-crm-1');
  assert.equal(resolveMcpServerByRef(servers, 'atlas crm')?.id, 'mcp-crm-1');
  assert.equal(resolveMcpServerByRef(servers, 'Atlas')?.id, 'mcp-crm-1');
  assert.equal(resolveMcpServerByRef(servers, 'unknown'), null);

  const formatted = formatMcpRulesForPrompt(servers[0]);
  assert.match(formatted, /ИСТОЧНИК ПРАВДЫ ★/);
  assert.match(formatted, /\(инструмент: analytics_query\)/);
  assert.match(formatted, /\[rule_id=r-pin\]/);
  assert.match(formatted, /\[ИЗБЕГАТЬ\]/);
  assert.ok(!formatted.includes('Отключённое правило'));
  // Pinned rule comes before non-pinned rule
  assert.ok(formatted.indexOf('r-pin') < formatted.indexOf('r-auto'));
});

test('parseMcpReflectionActions and normalizeMcpRules handle valid and malformed payloads safely', () => {
  const srv: McpServerConfig = {
    id: 'mcp-crm',
    name: 'Atlas CRM',
    transport: 'http_sse',
    target: 'http://localhost:8000',
    enabled: true,
    rules: [],
  };
  const prompt = buildMcpReflectionPrompt({
    servers: [srv],
    userRequest: 'Какая самая новая сделка?',
    mcpCallOutcomes: ['[ok] mcp::mcp-crm::whoami', '[ok] mcp::mcp-crm::analytics_query'],
  });
  assert.match(prompt, /server_id="mcp-crm"/);

  const parsed = parseMcpReflectionActions(
    '```json\n[{"action":"upsert","server_id":"mcp-crm","kind":"truth","title":"Схема leads","content":"Дата создания хранится в поле api.leads.created_at","tool":"analytics_query"},{"action":"delete","server_id":"mcp-crm","rule_id":"old-1"}]\n```',
    ['mcp-crm'],
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].action, 'upsert');
  assert.equal(parsed[0].kind, 'truth');
  assert.equal(parsed[0].toolName, 'analytics_query');
  assert.equal(parsed[1].action, 'delete');
  assert.equal(parsed[1].ruleId, 'old-1');

  const sanitized = normalizeMcpRules([
    { id: 'x1', content: 'Правило без createdAt', kind: 'schema', updatedAt: '2026-12-28T10:00:00Z' },
    { id: 'bad', content: '   ' },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].kind, 'truth');
  assert.equal(sanitized[0].createdAt, '2026-12-28T10:00:00Z');
});

test('mergeMcpRulesThreeWay merges concurrent additions without conflict and detects manual edit conflicts', () => {
  const baseRule: McpRuleItem = {
    id: 'r-1',
    title: 'База',
    content: 'Всегда начинай с whoami.',
    kind: 'workflow',
    source: 'manual',
    enabled: true,
    createdAt: '2026-12-27T10:00:00Z',
    updatedAt: '2026-12-27T10:00:00Z',
  };
  const addedLocal: McpRuleItem = {
    id: 'r-local',
    title: 'Локальное правило',
    content: 'Используй limit 20 в analytics_query.',
    kind: 'practice',
    source: 'manual',
    enabled: true,
    createdAt: '2026-12-28T10:00:00Z',
    updatedAt: '2026-12-28T10:00:00Z',
  };
  const addedRemote: McpRuleItem = {
    id: 'r-remote',
    title: 'Удалённое правило',
    content: 'Поле stage_id ссылается на api.stages.',
    kind: 'truth',
    source: 'auto',
    enabled: true,
    createdAt: '2026-12-28T10:05:00Z',
    updatedAt: '2026-12-28T10:05:00Z',
  };

  // Concurrent distinct additions -> zero conflict, both kept
  const merged = mergeMcpRulesThreeWay({
    baseRules: [baseRule],
    localRules: [baseRule, addedLocal],
    incomingRules: [baseRule, addedRemote],
  });
  assert.equal(merged.hasConflict, false);
  assert.equal(merged.rules.length, 3);
  assert.ok(merged.rules.some((r) => r.id === 'r-local'));
  assert.ok(merged.rules.some((r) => r.id === 'r-remote'));

  // Concurrent different manual edits to the same rule -> raises conflict
  const conflict = mergeMcpRulesThreeWay({
    baseRules: [baseRule],
    localRules: [{ ...baseRule, content: 'Версия ПК', updatedAt: '2026-12-28T11:00:00Z' }],
    incomingRules: [{ ...baseRule, content: 'Версия Ноутбука', updatedAt: '2026-12-28T11:05:00Z' }],
  });
  assert.equal(conflict.hasConflict, true);
  assert.equal(conflict.rules[0].content, 'Версия Ноутбука');
});
