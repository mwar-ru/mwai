import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_CUSTOM_COMMAND_EXAMPLES,
  buildCustomCommandsPromptSection,
  buildMcpPromptSection,
  escapePosixSingleQuoted,
  escapePowerShellSingleQuoted,
  evaluateAgentSlashCommand,
  getMcpExampleInfo,
  normalizeSlashCommandName,
  parseMcpAgentToolName,
  parseReasoningEffortArg,
  pickCustomCommandExampleForPlatform,
  queryLikelyTargetsMcp,
  resolveCustomSlashCommand,
  resolveSlashCommandAgentAccess,
  simulatePreviewMcpProbe,
  slashCommandHasArgsPlaceholder,
  validateMcpServerDraft,
  validateSlashCommandDraft,
} from './mcpSlash';
import type { McpServerConfig, SlashCommandConfig } from '../types/mwai';

test('normalizeSlashCommandName prefixes slash and lowercases', () => {
  assert.equal(normalizeSlashCommandName('Build Check'), '/build-check');
  assert.equal(normalizeSlashCommandName('/Test_Run'), '/test_run');
  assert.equal(normalizeSlashCommandName('   '), '');
});

test('validateMcpServerDraft validates HTTP URL and required fields', () => {
  assert.ok(validateMcpServerDraft({ name: '', transport: 'http_sse', target: 'http://localhost:8787' }));
  assert.ok(validateMcpServerDraft({ name: 'Docs', transport: 'http_sse', target: 'localhost:8787' }));
  assert.equal(validateMcpServerDraft({ name: 'Docs', transport: 'http_sse', target: 'http://127.0.0.1:8787/mcp' }), null);
  assert.equal(validateMcpServerDraft({ name: 'FS', transport: 'stdio', target: 'npx server-fs' }), null);
});

test('validateSlashCommandDraft rejects duplicates and invalid chars', () => {
  const existing: SlashCommandConfig[] = [
    { command: '/help', description: 'Help', category: 'builtin' },
  ];
  assert.ok(validateSlashCommandDraft({ command: '/help', description: 'Dup', script: 'echo 1' }, existing));
  assert.ok(validateSlashCommandDraft({ command: '/bad cmd!', description: 'Bad', script: 'echo 1' }, existing));
  assert.equal(validateSlashCommandDraft({ command: 'audit', description: 'Audit', script: 'Проверь код' }, existing), null);
});

test('resolveCustomSlashCommand distinguishes shell scripts, PTY mode, and prompt templates', () => {
  const cmds: SlashCommandConfig[] = [
    { command: '/check', description: 'Cargo check', category: 'custom', script: 'cargo check {{args}}' },
    { command: '/review', description: 'Code review', category: 'custom', script: 'Проведи ревью: {{input}}' },
    { command: '/shrun', description: 'Custom shell', category: 'custom', script: 'sh: ls -la', executionMode: 'terminal' },
  ];

  assert.deepEqual(resolveCustomSlashCommand('/check --all', cmds), {
    kind: 'shell',
    command: '/check',
    script: 'cargo check --all',
    executionMode: 'background',
  });

  assert.deepEqual(resolveCustomSlashCommand('/review src/App.tsx', cmds), {
    kind: 'prompt',
    command: '/review',
    prompt: 'Проведи ревью: src/App.tsx',
  });

  assert.deepEqual(resolveCustomSlashCommand('/shrun', cmds), {
    kind: 'shell',
    command: '/shrun',
    script: 'ls -la',
    executionMode: 'terminal',
  });
});

test('parseMcpAgentToolName and buildMcpPromptSection wire MCP tools for agent', () => {
  assert.deepEqual(parseMcpAgentToolName('mcp::mcp-1::search_docs'), {
    serverId: 'mcp-1',
    mcpToolName: 'search_docs',
  });
  assert.deepEqual(parseMcpAgentToolName('mcp-1797852356664::list_tasks'), {
    serverId: 'mcp-1797852356664',
    mcpToolName: 'list_tasks',
  });
  assert.deepEqual(parseMcpAgentToolName('tasky::list_tasks', ['tasky']), {
    serverId: 'tasky',
    mcpToolName: 'list_tasks',
  });
  assert.equal(parseMcpAgentToolName('unknown::list_tasks', ['tasky']), null);
  assert.equal(parseMcpAgentToolName('project_read_file'), null);

  const servers: McpServerConfig[] = [
    { id: 'mcp-1', name: 'Docs', transport: 'http_sse', target: 'http://127.0.0.1:8787/mcp', enabled: true, learnedNotes: 'Use carefully' },
    { id: 'mcp-2', name: 'Off', transport: 'stdio', target: 'npx test', enabled: false },
  ];
  const probe = simulatePreviewMcpProbe(servers[0]);
  assert.equal(probe.ok, true);
  const prompt = buildMcpPromptSection(servers, { 'mcp-1': probe.tools });
  assert.ok(prompt.includes('mcp::mcp-1::search_docs'));
  assert.ok(prompt.includes('Use carefully'));
  assert.ok(!prompt.includes('mcp-2'));
});

test('parseReasoningEffortArg validates allowed levels', () => {
  assert.equal(parseReasoningEffortArg('HIGH'), 'high');
  assert.equal(parseReasoningEffortArg('none'), 'none');
  assert.equal(parseReasoningEffortArg('ultra'), null);
});

test('validateSlashCommandDraft supports editing existing command via ignoreCommand', () => {
  const existing: SlashCommandConfig[] = [
    { command: '/check', description: 'Check', category: 'custom', script: 'sh:npm test' },
    { command: '/help', description: 'Help', category: 'builtin' },
  ];
  assert.ok(validateSlashCommandDraft({ command: '/check', description: 'Check 2', script: 'sh:npm test' }, existing));
  assert.equal(validateSlashCommandDraft({ command: '/check', description: 'Check 2', script: 'sh:npm test' }, existing, '/check'), null);
  assert.ok(validateSlashCommandDraft({ command: '/help', description: 'Help', script: 'sh:echo 1' }, existing, '/check'));
});

test('getMcpExampleInfo explains seeded examples and buildMcpPromptSection never leaks Bearer token', () => {
  const srv: McpServerConfig = {
    id: 'mcp-1',
    name: 'Local Docs MCP',
    transport: 'http_sse',
    target: 'http://127.0.0.1:8787/mcp',
    enabled: true,
    authToken: 'super-secret-token-123',
  };
  const info = getMcpExampleInfo(srv);
  assert.ok(info?.isExample);
  assert.match(info!.requirement, /8787/);

  const prompt = buildMcpPromptSection([srv], {});
  assert.match(prompt, /auth: Bearer/);
  assert.ok(!prompt.includes('super-secret-token-123'));
});

test('buildCustomCommandsPromptSection separates always-on tool commands from ask-mode shell commands', () => {
  const cmds: SlashCommandConfig[] = [
    { command: '/git-check', description: 'Статус git', category: 'custom', agentAvailable: true, script: 'sh:git status -sb' },
    { command: '/deploy-local', description: 'Сборка с подтверждением', category: 'custom', agentAccessMode: 'ask', script: 'sh:npm run build' },
    { command: '/private', description: 'Приватный', category: 'custom', agentAvailable: false, script: 'sh:echo secret' },
    { command: '/help', description: 'Help', category: 'builtin', agentAvailable: true },
  ];
  const section = buildCustomCommandsPromptSection(cmds);
  assert.match(section, /команды-инструменты/i);
  assert.match(section, /\/git-check.*project_run_slash_command/);
  assert.match(section, /shell-команды.*требуют разрешения/i);
  assert.match(section, /\/deploy-local.*project_run_slash_command/);
  assert.ok(!section.includes('/private'));
});

test('resolveSlashCommandAgentAccess and evaluateAgentSlashCommand handle always, ask, and off modes', () => {
  const cmds: SlashCommandConfig[] = [
    { command: '/status-short', description: 'Быстрый статус', category: 'custom', agentAvailable: true, script: 'sh:git status -sb' },
    { command: '/run-tests', description: 'Тесты', category: 'custom', agentAccessMode: 'ask', script: 'sh:npm test' },
    { command: '/manual-only', description: 'Ручная', category: 'custom', agentAccessMode: 'off', script: 'sh:echo hi' },
    { command: '/wipe', description: 'Опасная', category: 'custom', agentAccessMode: 'always', script: 'sh:rm -rf /' },
    { command: '/rm-repo', description: 'Запрет', category: 'custom', agentAccessMode: 'always', script: 'sh:gh repo delete foo/bar' },
    { command: '/review-tpl', description: 'Шаблон', category: 'custom', agentAccessMode: 'always', script: 'Проверь {{args}}' },
  ];

  assert.equal(resolveSlashCommandAgentAccess(cmds[0]), 'always');
  assert.equal(resolveSlashCommandAgentAccess(cmds[1]), 'ask');
  assert.equal(resolveSlashCommandAgentAccess(cmds[2]), 'off');

  // Always-available command runs even when global shell is 'off'
  const alwaysRes = evaluateAgentSlashCommand({
    rawCommand: '/status-short',
    commands: cmds,
    policy: 'auto',
    localShellToolMode: 'off',
  });
  assert.equal(alwaysRes.decision, 'allow_shell');

  // Ask-mode command is equivalent to shell commands: blocked when global shell is 'off', approval when 'ask', allow when 'auto'
  const askOff = evaluateAgentSlashCommand({
    rawCommand: '/run-tests',
    commands: cmds,
    policy: 'auto',
    localShellToolMode: 'off',
  });
  assert.equal(askOff.decision, 'block');

  const askConfirm = evaluateAgentSlashCommand({
    rawCommand: '/run-tests',
    commands: cmds,
    policy: 'auto',
    localShellToolMode: 'ask',
  });
  assert.equal(askConfirm.decision, 'approval');

  const askAuto = evaluateAgentSlashCommand({
    rawCommand: '/run-tests',
    commands: cmds,
    policy: 'build',
    localShellToolMode: 'auto',
  });
  assert.equal(askAuto.decision, 'allow_shell');

  // Off command is always blocked
  const offRes = evaluateAgentSlashCommand({
    rawCommand: '/manual-only',
    commands: cmds,
    policy: 'build',
    localShellToolMode: 'auto',
  });
  assert.equal(offRes.decision, 'block');

  // Safety invariants still hold for 'always' commands
  const planBlocked = evaluateAgentSlashCommand({
    rawCommand: '/status-short',
    commands: cmds,
    policy: 'plan',
    localShellToolMode: 'auto',
  });
  assert.equal(planBlocked.decision, 'block');

  const repoDelBlocked = evaluateAgentSlashCommand({
    rawCommand: '/rm-repo',
    commands: cmds,
    policy: 'build',
    localShellToolMode: 'auto',
  });
  assert.equal(repoDelBlocked.decision, 'block');

  const catastrophicApproval = evaluateAgentSlashCommand({
    rawCommand: '/wipe',
    commands: cmds,
    policy: 'build',
    localShellToolMode: 'off',
  });
  assert.equal(catastrophicApproval.decision, 'approval');

  // Prompt template returns expanded text
  const promptRes = evaluateAgentSlashCommand({
    rawCommand: '/review-tpl',
    rawArgs: 'авторизацию',
    commands: cmds,
    policy: 'plan',
    localShellToolMode: 'off',
  });
  assert.equal(promptRes.decision, 'allow_prompt');
  if (promptRes.decision === 'allow_prompt') {
    assert.equal(promptRes.prompt, 'Проверь авторизацию');
  }
});

test('safe arg placeholders escape quotes/dollar signs and built-in examples resolve cleanly', () => {
  assert.equal(escapePowerShellSingleQuoted("docs\\O'Brien.txt"), "'docs\\O''Brien.txt'");
  assert.equal(escapePosixSingleQuoted("docs/O'Brien.txt"), "'docs/O'\\''Brien.txt'");
  assert.equal(slashCommandHasArgsPlaceholder('sh:echo {{args_ps}}'), true);
  assert.equal(slashCommandHasArgsPlaceholder('sh:echo hi'), false);

  const psEx = BUILTIN_CUSTOM_COMMAND_EXAMPLES.find((e) => e.id === 'ext-read-ps');
  const shEx = BUILTIN_CUSTOM_COMMAND_EXAMPLES.find((e) => e.id === 'ext-read-sh');
  assert.ok(psEx && shEx);
  assert.ok(!psEx.scriptBody.includes('T1-Share'));
  assert.ok(!psEx.description.includes('T1-Share'));

  const cmds: SlashCommandConfig[] = [
    {
      command: psEx.command,
      description: psEx.description,
      category: 'custom',
      agentAccessMode: psEx.agentAccessMode,
      script: `sh:${psEx.scriptBody}`,
    },
    {
      command: shEx.command,
      description: shEx.description,
      category: 'custom',
      agentAccessMode: shEx.agentAccessMode,
      script: `sh:${shEx.scriptBody}`,
    },
    {
      command: '/dollar-test',
      description: 'Проверка знака доллара',
      category: 'custom',
      agentAccessMode: 'always',
      script: 'sh:echo {{args}}',
    },
  ];

  // Ensure draft validation accepts both built-in examples
  assert.equal(
    validateSlashCommandDraft(
      { command: psEx.command, description: psEx.description, script: `sh:${psEx.scriptBody}` },
      [],
    ),
    null,
  );
  assert.equal(
    validateSlashCommandDraft(
      { command: shEx.command, description: shEx.description, script: `sh:${shEx.scriptBody}` },
      [],
    ),
    null,
  );

  // Prompt explicitly documents args support
  const prompt = buildCustomCommandsPromptSection(cmds);
  assert.match(prompt, /\/ext-read.*поддерживает args/);
  assert.match(prompt, /\/ext-read-sh.*поддерживает args/);

  // Empty args and nested path args expand safely for agent even when global shell is 'off'
  const emptyRes = evaluateAgentSlashCommand({
    rawCommand: '/ext-read',
    rawArgs: '',
    commands: cmds,
    policy: 'auto',
    localShellToolMode: 'off',
  });
  assert.equal(emptyRes.decision, 'allow_shell');
  if (emptyRes.decision === 'allow_shell') {
    assert.ok(emptyRes.script.includes("('')"));
  }

  const pathRes = evaluateAgentSlashCommand({
    rawCommand: '/ext-read',
    rawArgs: "docs\\O'Brien $1.txt",
    commands: cmds,
    policy: 'auto',
    localShellToolMode: 'off',
  });
  assert.equal(pathRes.decision, 'allow_shell');
  if (pathRes.decision === 'allow_shell') {
    assert.ok(pathRes.script.includes("('docs\\O''Brien $1.txt')"));
  }

  // Raw {{args}} does not treat $& or $1 as JS replacement tokens
  const dollarRes = resolveCustomSlashCommand('/dollar-test price=$& item=$1', cmds);
  assert.equal(dollarRes?.kind, 'shell');
  if (dollarRes?.kind === 'shell') {
    assert.equal(dollarRes.script, 'echo price=$& item=$1');
  }

  // OS detection picks PowerShell on Windows and Bash/sh on all other platforms
  assert.equal(pickCustomCommandExampleForPlatform('windows').id, 'ext-read-ps');
  assert.equal(pickCustomCommandExampleForPlatform('linux', 'Mozilla/5.0 (Windows NT 10.0)').id, 'ext-read-sh');
  assert.equal(pickCustomCommandExampleForPlatform('macos').id, 'ext-read-sh');
  assert.equal(pickCustomCommandExampleForPlatform('android').id, 'ext-read-sh');
  assert.equal(pickCustomCommandExampleForPlatform('web', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)').id, 'ext-read-ps');
  assert.equal(pickCustomCommandExampleForPlatform('web', 'Mozilla/5.0 (X11; Linux x86_64)').id, 'ext-read-sh');
});

test('buildMcpPromptSection includes parameter hints, description label, and call format when requested', () => {
  const srv: McpServerConfig = {
    id: 'tasky',
    name: 'Tasky',
    transport: 'http_sse',
    target: 'https://api.tasky.online/mcp',
    enabled: true,
    learnedNotes: 'MCP облачного таск-менеджера Команды F5',
  };
  const section = buildMcpPromptSection(
    [srv],
    {
      tasky: [
        {
          name: 'list_tasks',
          description: 'Получить список задач',
          input_schema: {
            type: 'object',
            properties: {
              project_id: { type: 'string' },
              limit: { type: 'number' },
            },
            required: ['project_id'],
          },
        },
      ],
    },
    { includeCallFormat: true },
  );
  assert.match(section, /Базовое описание: MCP облачного таск-менеджера Команды F5/);
  assert.match(section, /<tool_call>/);
  assert.match(section, /mcp::tasky::list_tasks \{ project_id\*: string, limit: number \}/);
  assert.match(section, /НЕ утверждай, что у тебя нет доступа/);

  const withRules = buildMcpPromptSection(
    [
      {
        ...srv,
        rules: [
          {
            id: 'r-1',
            title: 'Порядок проверки',
            content: 'Сначала проверяй project_id через список проектов',
            kind: 'workflow',
            source: 'manual',
            enabled: true,
            pinned: true,
            createdAt: '2026-12-28T10:00:00.000Z',
            updatedAt: '2026-12-28T10:00:00.000Z',
          },
        ],
      },
    ],
    {},
    { includeCallFormat: true, allowRuleLearning: true },
  );
  assert.match(withRules, /Правила работы и источники правды/);
  assert.match(withRules, /Порядок проверки/);
  assert.match(withRules, /mcp_rule_upsert/);
});

test('queryLikelyTargetsMcp detects Russian task queries and server name/notes matches', () => {
  const servers: McpServerConfig[] = [
    {
      id: 'tasky',
      name: 'Tasky',
      transport: 'http_sse',
      target: 'https://api.tasky.online/mcp',
      enabled: true,
      learnedNotes: 'MCP облачного таск-менеджера Команды F5',
    },
  ];
  assert.equal(queryLikelyTargetsMcp('какая у меня последняя задача в тасках была', servers, {}), true);
  assert.equal(queryLikelyTargetsMcp('покажи задачи через Tasky', servers, {}), true);
  assert.equal(queryLikelyTargetsMcp('какая столица Франции', servers, {}), false);
  assert.equal(queryLikelyTargetsMcp('какая у меня последняя задача', [{ ...servers[0], enabled: false }], {}), false);
});
