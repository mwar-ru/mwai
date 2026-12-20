import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentSystemPrompt,
  clampAgentMaxSteps,
  DEFAULT_MAX_AGENT_STEPS,
  detectTruncatedToolCall,
  extractAgentToolCalls,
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
  assert.ok(plan.includes('несколько <tool_call>'));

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
  assert.equal(clampAgentMaxSteps(500), 120);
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
