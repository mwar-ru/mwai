import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatSystemPromptFromTemplate,
  buildSelfLearningReflectionPrompt,
  DEFAULT_AGENT_BASE_TEMPLATE,
  DEFAULT_CHAT_BASE_TEMPLATE,
  formatSelfLearningRulesForPrompt,
  getDefaultPromptTemplates,
  isAgentTemplateModified,
  parseReflectionRules,
  renderPromptTemplate,
  upsertSelfLearningRule,
} from './promptMemory';
import { buildAgentSystemPrompt } from './agentLoop';

test('editable base templates render variables and reset cleanly to built-in standard', () => {
  const defaults = getDefaultPromptTemplates();
  assert.equal(isAgentTemplateModified(defaults), false);
  assert.equal(defaults.agentBaseTemplate, DEFAULT_AGENT_BASE_TEMPLATE);
  assert.equal(defaults.chatBaseTemplate, DEFAULT_CHAT_BASE_TEMPLATE);

  const customAgent = 'Проект: {{project_name}} | Политика: {{policy_rules}} | План: {{active_plan}}';
  assert.equal(isAgentTemplateModified({ ...defaults, agentBaseTemplate: customAgent }), true);

  const rendered = buildAgentSystemPrompt({
    projectName: 'mwai',
    rootPath: '/repo',
    policy: 'build',
    filesSummary: ['src/App.tsx'],
    baseTemplate: customAgent,
    trustedAutoRelease: true,
  });
  assert.match(rendered, /Проект: mwai/);
  assert.match(rendered, /Доверенный авто-релиз/);

  const chatPrompt = buildChatSystemPromptFromTemplate({
    chatSystemPrompt: 'Пиши максимально кратко.',
    currentDate: '2026-12-21',
  });
  assert.match(chatPrompt, /2026-12-21/);
  assert.match(chatPrompt, /Пиши максимально кратко/);
  assert.equal(renderPromptTemplate('A {{x}} B', { x: '1' }), 'A 1 B');
});

test('self-learning rules support global and project scopes with deduplication', () => {
  const first = upsertSelfLearningRule([], {
    scope: 'global',
    category: 'git',
    ruleText: 'Всегда проверяй git_diff перед коммитом',
    source: 'auto',
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.rules.length, 1);

  const dup = upsertSelfLearningRule(first.rules, {
    scope: 'global',
    category: 'git',
    ruleText: '  всегда проверяй   git_diff перед коммитом ',
    source: 'auto',
  });
  assert.equal(dup.deduplicated, true);
  assert.equal(dup.rules.length, 1);
  assert.equal(dup.rule?.hitCount, 2);

  const withProj = upsertSelfLearningRule(dup.rules, {
    scope: 'project',
    projectId: 'p1',
    category: 'build',
    ruleText: 'Запускай cargo check после правок Rust',
    source: 'manual',
    pinned: true,
  });
  assert.match(formatSelfLearningRulesForPrompt(withProj.rules, 'project', 'p1'), /cargo check/);
  assert.doesNotMatch(formatSelfLearningRulesForPrompt(withProj.rules, 'project', 'p2'), /cargo check/);
});

test('self-learning reflection prompt and parser handle fenced JSON, caps at 2, and filter noise', () => {
  const prompt = buildSelfLearningReflectionPrompt({
    projectName: 'mwai',
    taskGoal: 'Собрать Android APK в CI',
    toolOutcomes: ['git_ci_status(ok): run #42 failed'],
    errorsOrGuardrails: ['error: prefix active is unknown'],
    finalAnswer: 'Исправил raw string delimiter на r##"..."##.',
  });
  assert.match(prompt, /mwai/);
  assert.match(prompt, /git_ci_status/);

  const parsed = parseReflectionRules([
    '```json',
    '[',
    '  {"scope":"project","category":"build","ruleText":"Для HTML с # в Rust используй r##\\"...\\"##."},',
    '  {"scope":"global","category":"INVALID","ruleText":"Всегда проверяй CI статус после push релизного тега."},',
    '  {"scope":"project","category":"tools","ruleText":"коротко"},',
    '  {"scope":"global","category":"git","ruleText":"Третье правило должно отсеяться лимитом."}',
    ']',
    '```',
  ].join('\n'));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].scope, 'project');
  assert.equal(parsed[0].category, 'build');
  assert.equal(parsed[1].scope, 'global');
  assert.equal(parsed[1].category, 'workflow');
  assert.deepEqual(parseReflectionRules('невалидный ответ без массива'), []);
});

