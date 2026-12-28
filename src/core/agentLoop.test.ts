import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentSystemPrompt,
  buildAgentToolsSpec,
  clampAgentMaxSteps,
  DEFAULT_MAX_AGENT_STEPS,
  detectTruncatedToolCall,
  extractAgentToolCalls,
  formatCanonicalAssistantToolTurn,
  formatToolResultMessage,
  hasMutatingFileTool,
} from './agentLoop';

test('extractAgentToolCalls parses <tool_call> with args and strips <think>', () => {
  const raw = `<think>Прочитаю конфиг проекта.</think>
Читаю файл конфигурации.
<tool_call>{"name": "project_read_file", "args": {"path": "src-tauri/tauri.conf.json"}}</tool_call>`;

  const res = extractAgentToolCalls(raw);
  assert.equal(res.hasTruncatedToolCall, false);
  assert.equal(res.thinking, 'Прочитаю конфиг проекта.');
  assert.equal(res.toolCalls.length, 1);
  assert.equal(res.toolCalls[0].name, 'project_read_file');
  assert.deepEqual(res.toolCalls[0].args, { path: 'src-tauri/tauri.conf.json' });
  assert.ok(res.visibleText.includes('Читаю файл конфигурации.'));
});

test('extractAgentToolCalls supports arguments key and detects truncated calls', () => {
  const okRaw = `<tool_call>{"name": "project_search_text", "arguments": {"query": "mwai"}}</tool_call>`;
  const ok = extractAgentToolCalls(okRaw);
  assert.equal(ok.toolCalls.length, 1);
  assert.deepEqual(ok.toolCalls[0].args, { query: 'mwai' });

  const broken = `Проверяю файл:\n<tool_call>{"name": "project_read_file", "args": {"path": "src/Ap`;
  assert.equal(detectTruncatedToolCall(broken), true);
  assert.equal(extractAgentToolCalls(broken).hasTruncatedToolCall, true);
  assert.equal(extractAgentToolCalls(broken).visibleText, 'Проверяю файл:');

  const brokenFn = `Создаю план:\n<function=plan_create><parameter=title>Тест`;
  assert.equal(detectTruncatedToolCall(brokenFn), true);
  assert.equal(extractAgentToolCalls(brokenFn).visibleText, 'Создаю план:');

  const brokenInvoke = `Вызываю:\n<invoke name="git_status"><parameter=short>true`;
  assert.equal(detectTruncatedToolCall(brokenInvoke), true);

  // Mixed valid call + trailing truncated call (</par): extracts valid call AND flags truncation
  const mixedReal = `Принял — проверю состояние.<tool_call>\n<function=git_status>\n</function>\n</tool_call><tool_call>\n<function=git_log>\n<parameter=limit>\n3\n</par`;
  const mixedRes = extractAgentToolCalls(mixedReal);
  assert.equal(mixedRes.hasTruncatedToolCall, true);
  assert.equal(mixedRes.toolCalls.length, 1);
  assert.equal(mixedRes.toolCalls[0].name, 'git_status');
  assert.equal(mixedRes.visibleText, 'Принял — проверю состояние.');

  // Incomplete tag inside <think> or code fence must NOT false-trigger truncation
  const safeCode = 'Пример:\n```xml\n<tool_call><function=demo\n```\nВсё ок.';
  assert.equal(detectTruncatedToolCall(safeCode), false);
  assert.equal(detectTruncatedToolCall('<think>думаю про <tool_call>...</think>Готово'), false);
});

test('buildAgentSystemPrompt reflects Plan vs Build policy and multi-tool rules', () => {
  const plan = buildAgentSystemPrompt({
    projectName: 'mwai',
    rootPath: 'C:\\Projects\\mwai',
    policy: 'plan',
    filesSummary: ['src/App.tsx', 'package.json'],
  });
  assert.ok(plan.includes('PLAN'));
  assert.ok(plan.includes('src/App.tsx'));
  assert.ok(plan.includes('<tool_call>'));

  const build = buildAgentSystemPrompt({
    projectName: 'mwai',
    rootPath: 'C:\\Projects\\mwai',
    policy: 'build',
    filesSummary: [],
  });
  assert.ok(build.includes('BUILD'));
  assert.ok(build.includes('project_list_files'));
});

test('clampAgentMaxSteps validates bounds cleanly', () => {
  assert.equal(DEFAULT_MAX_AGENT_STEPS, 40);
  assert.equal(clampAgentMaxSteps(undefined), 40);
  assert.equal(clampAgentMaxSteps(2), 10);
  assert.equal(clampAgentMaxSteps(500), 200);
  assert.equal(clampAgentMaxSteps(65), 65);
});

test('formatToolResultMessage truncates long output and hasMutatingFileTool detects writes', () => {
  const formatted = formatToolResultMessage({
    status: 'ok',
    tool_name: 'project_read_file',
    summary: 'ok',
    output: 'x'.repeat(7000),
  });
  assert.ok(formatted.includes('<tool_result name="project_read_file" status="ok">'));
  assert.ok(formatted.includes('обрезано'));

  assert.equal(hasMutatingFileTool([{ toolName: 'project_read_file', status: 'ok' }]), false);
  assert.equal(hasMutatingFileTool([{ toolName: 'project_write_file', status: 'blocked' }]), false);
  assert.equal(hasMutatingFileTool([{ toolName: 'project_edit_file', status: 'ok' }]), true);
});

test('detectTruncatedToolCall catches truncated bare JSON tool calls and ignores normal partial JSON', () => {
  assert.equal(
    detectTruncatedToolCall('Изучаю...\n{"name": "project_read_file", "args": {"path": "lib/upd'),
    true,
  );
  assert.equal(detectTruncatedToolCall('Изучаю...\n{"name": "project_read'), true);
  assert.equal(detectTruncatedToolCall('{"user": "alice"'), false);
  assert.equal(detectTruncatedToolCall('{"name": "mwai", "version": "0.5.7"}'), false);
});

test('formatCanonicalAssistantToolTurn preserves XML turns verbatim and canonicalizes bare JSON turns', () => {
  const xmlRaw =
    'Читаю файл.\n<tool_call>{"name": "project_read_file", "args": {"path": "a.ts"}}</tool_call>';
  assert.equal(
    formatCanonicalAssistantToolTurn('Читаю файл.', xmlRaw, [
      { name: 'project_read_file', args: { path: 'a.ts' } },
    ]),
    xmlRaw,
  );

  const bareRaw =
    'Читаю оба файла.{"name": "git_status", "args": {}}{"name": "project_read_file", "args": {"path": "a.ts"}}';
  assert.equal(
    formatCanonicalAssistantToolTurn('Читаю оба файла.', bareRaw, [
      { name: 'git_status', args: {} },
      { name: 'project_read_file', args: { path: 'a.ts' } },
    ]),
    'Читаю оба файла.\n\n<tool_call>{"name":"git_status","args":{}}</tool_call>\n<tool_call>{"name":"project_read_file","args":{"path":"a.ts"}}</tool_call>',
  );

  // Namespaced <atem:function_calls> is also canonicalized back to <tool_call> and checked for truncation
  const atemRaw =
    'Читаю файл.<atem:function_calls><atem:invoke name="tool_call"><atem:parameter name="name">project_read_file</atem:parameter><atem:parameter name="args">{"path":"lib/main.dart"}</atem:parameter></atem:invoke></atem:function_calls>';
  assert.equal(detectTruncatedToolCall(atemRaw), false);
  assert.equal(
    detectTruncatedToolCall('Читаю файл.<atem:function_calls><atem:invoke name="tool_call">'),
    true,
  );
  assert.equal(
    formatCanonicalAssistantToolTurn('Читаю файл.', atemRaw, [
      { name: 'project_read_file', args: { path: 'lib/main.dart' } },
    ]),
    'Читаю файл.\n\n<tool_call>{"name":"project_read_file","args":{"path":"lib/main.dart"}}</tool_call>',
  );
});

test('buildAgentSystemPrompt and isReadOnlyAgentTool include cross-project and token-backed remote repo tools', async () => {
  const { buildAgentToolsSpec, isReadOnlyAgentTool } = await import('./agentLoop');
  for (const name of [
    'workspace_list_projects',
    'remote_repo_list_user_repos',
    'remote_repo_list_files',
    'remote_repo_read_file',
    'remote_repo_search_code',
  ]) {
    assert.equal(isReadOnlyAgentTool(name), true);
  }

  const toolsSpec = buildAgentToolsSpec({ policy: 'auto', allowLocalShellTool: false });
  assert.match(toolsSpec, /workspace_list_projects/);
  assert.match(toolsSpec, /remote_repo_read_file/);
  assert.match(toolsSpec, /"project"/);

  const prompt = buildAgentSystemPrompt({
    projectName: 'active-app',
    rootPath: 'C:\\Dev\\active-app',
    policy: 'auto',
    filesSummary: ['src/main.ts'],
    gitTokenConfigured: true,
    allProjects: [
      {
        id: 'p1',
        name: 'active-app',
        rootPath: 'C:\\Dev\\active-app',
        gitBranch: 'main',
        policy: 'auto',
        hasAgentsMd: false,
        agentsFilesCount: 0,
        previewRunning: false,
        previewHtml: '',
        files: [],
        approvals: [],
        ptyLines: [],
        messages: [],
      },
      {
        id: 'p2',
        name: 'legacy-tool',
        rootPath: 'C:\\Dev\\legacy-tool',
        remoteRepo: 'mwar-ru/legacy-tool',
        gitBranch: 'main',
        policy: 'auto',
        hasAgentsMd: false,
        agentsFilesCount: 0,
        previewRunning: false,
        previewHtml: '',
        files: [],
        approvals: [],
        ptyLines: [],
        messages: [],
      },
    ],
  });
  assert.match(prompt, /legacy-tool/);
  assert.match(prompt, /ТОЛЬКО ЧТЕНИЕ/);
  assert.match(prompt, /remote_repo_list_user_repos/);
});

test('localShellToolMode shapes agent prompt for off (code-first + final report), ask, and auto', () => {
  const offSpec = buildAgentToolsSpec({
    policy: 'build',
    allowLocalShellTool: false,
    localShellToolMode: 'off',
  });
  assert.match(offSpec, /ПОЛНОСТЬЮ ОТКЛЮЧЁН/);
  assert.match(offSpec, /даже если в проекте нет GitHub Actions/i);
  assert.match(offSpec, /ИТОГОВОМ отчёте/);

  const askSpec = buildAgentToolsSpec({
    policy: 'build',
    allowLocalShellTool: true,
    localShellToolMode: 'ask',
  });
  assert.match(askSpec, /С подтверждением/i);

  const autoSpec = buildAgentToolsSpec({
    policy: 'build',
    allowLocalShellTool: true,
    localShellToolMode: 'auto',
  });
  assert.match(autoSpec, /автоматически/i);
});
