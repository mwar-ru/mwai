import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpenAiMessages,
  mapRustProviderToUi,
  mapUiProviderToRust,
  maskApiKey,
  normalizeBaseUrl,
  parseModelsPayload,
  parseModelsPayloadDetailed,
} from './llmClient';
import type { MessageItem } from '../types/mwai';

test('normalizeBaseUrl strips trailing slashes and whitespace', () => {
  assert.equal(normalizeBaseUrl('  http://127.0.0.1:8080/v1/// '), 'http://127.0.0.1:8080/v1');
});

test('maskApiKey masks secrets without exposing full key', () => {
  assert.equal(maskApiKey(''), undefined);
  assert.equal(maskApiKey('short'), '••••••••');
  assert.equal(maskApiKey('sk-1234567890abcd'), 'sk-1••••abcd');
});

test('parseModelsPayload handles OpenAI /v1/models and Ollama /api/tags', () => {
  assert.deepEqual(
    parseModelsPayload({ data: [{ id: 'qwen3-coder' }, { id: 'qwen3-coder' }, { id: 'deepseek-r1' }] }),
    ['qwen3-coder', 'deepseek-r1'],
  );
  assert.deepEqual(
    parseModelsPayload({ models: [{ name: 'llama3.3:70b' }] }),
    ['llama3.3:70b'],
  );
  assert.deepEqual(parseModelsPayload({}), []);
});

test('buildOpenAiMessages includes system prompt, respects context flags, and skips system triggers', () => {
  const history: MessageItem[] = [
    {
      id: 'm1',
      role: 'user',
      content: 'included message',
      createdAt: '10:00',
      inContext: true,
      temporaryContext: false,
    },
    {
      id: 'm2',
      role: 'assistant',
      content: 'excluded message',
      createdAt: '10:01',
      inContext: false,
      temporaryContext: false,
    },
    {
      id: 'm3',
      role: 'user',
      content: 'temp message',
      createdAt: '10:02',
      inContext: false,
      temporaryContext: true,
    },
    {
      id: 'm4',
      role: 'user',
      isSystemTrigger: true,
      content: 'trigger',
      createdAt: '10:03',
      inContext: true,
      temporaryContext: false,
    },
  ];

  const withCtx = buildOpenAiMessages(history, 'final prompt', 'Be concise');
  assert.deepEqual(withCtx, [
    { role: 'system', content: 'Be concise' },
    { role: 'user', content: 'included message' },
    { role: 'user', content: 'temp message' },
    { role: 'user', content: 'final prompt' },
  ]);

  const noCtx = buildOpenAiMessages(history, 'isolated', 'Be concise', { noContext: true });
  assert.deepEqual(noCtx, [
    { role: 'system', content: 'Be concise' },
    { role: 'user', content: 'isolated' },
  ]);
});

test('parseModelsPayloadDetailed reads llama-swap metadata context_length and reasoning_mode', () => {
  const res = parseModelsPayloadDetailed({
    data: [
      {
        id: 'qwen4',
        metadata: {
          context_length: 524288,
          max_output_tokens: 32768,
          reasoning_mode: 'always',
        },
      },
    ],
  });
  assert.equal(res.contextLength, 524288);
  assert.equal(res.modelDetails[0].context_length, 524288);
  assert.equal(res.modelDetails[0].supports_thinking, true);
  assert.deepEqual(res.modelDetails[0].supported_levels, ['low', 'medium', 'high']);
});

test('buildOpenAiMessages preserves compact tool_call/tool_result examples across compaction & resume', () => {
  const history: MessageItem[] = [
    {
      id: 'a1',
      role: 'assistant',
      content: 'Шаг 5. Проверяю версию.',
      createdAt: '21:14',
      inContext: true,
      temporaryContext: false,
      toolCalls: [
        {
          id: 'tc1',
          toolName: 'project_grep',
          timestamp: '21:14:18',
          status: 'ok',
          summary: 'Regex «^version:»: найдено 1',
          argsPreview: '{"pattern":"^version:"}',
          argsText: '{\n  "pattern": "^version:"\n}',
        },
      ],
    },
  ];
  const msgs = buildOpenAiMessages(history, 'Продолжай шаг 6', 'sys');
  assert.equal(msgs.length, 4);
  assert.equal(msgs[1].role, 'assistant');
  assert.ok(msgs[1].content.includes('<tool_call>{"name": "project_grep"'));
  assert.equal(msgs[2].role, 'user');
  assert.ok(msgs[2].content.includes('<tool_result name="project_grep" status="ok">'));
  assert.equal(msgs[3].content, 'Продолжай шаг 6');
});

test('buildOpenAiMessages keeps key args on large tool calls and retains outputText only for last 3 tool traces', () => {
  const makeToolTurn = (id: string, path: string, output: string, bigArg = false): MessageItem => ({
    id,
    role: 'assistant',
    content: '',
    createdAt: '10:00',
    inContext: true,
    temporaryContext: false,
    toolCalls: [
      {
        id: `tc-${id}`,
        toolName: 'project_edit_file',
        timestamp: '10:00:01',
        status: 'ok',
        summary: `Отредактирован ${path}`,
        argsPreview: `{"path":"${path}"}`,
        argsText: bigArg
          ? JSON.stringify({ path, old_text: 'a'.repeat(500), new_text: 'b'.repeat(500) })
          : JSON.stringify({ path }),
        outputText: output,
      },
    ],
  });

  const history: MessageItem[] = [
    makeToolTurn('a1', 'src/old.ts', 'OLD_OUTPUT_MARKER'),
    makeToolTurn('a2', 'src/r2.ts', 'RECENT_2_MARKER', true),
    makeToolTurn('a3', 'src/r3.ts', 'RECENT_3_MARKER'),
    makeToolTurn('a4', 'src/r4.ts', 'RECENT_4_MARKER'),
  ];

  const msgs = buildOpenAiMessages(history, 'next', 'sys');
  // a1 is older than last 3 traces -> output omitted
  assert.doesNotMatch(msgs[2].content, /OLD_OUTPUT_MARKER/);
  // a2 had >420 char args -> key arg `path` preserved instead of `{}`
  assert.match(msgs[3].content, /"path":"src\/r2\.ts"/);
  assert.match(msgs[4].content, /RECENT_2_MARKER/);
  assert.match(msgs[6].content, /RECENT_3_MARKER/);
  assert.match(msgs[8].content, /RECENT_4_MARKER/);
});

test('parseModelsPayloadDetailed parses F5AI top-level array with code, available, context_window, and vision', () => {
  const res = parseModelsPayloadDetailed([
    {
      code: 'gpt-5-mini',
      name: 'GPT-5 Mini',
      available: true,
      vision: true,
      context_window: 400000,
    },
    {
      code: 'unavailable-model',
      name: 'Disabled',
      available: false,
      context_window: 128000,
    },
    {
      code: 'claude-sonnet-4',
      name: 'Claude Sonnet 4',
      available: true,
      vision: false,
      context_window: 200000,
    },
  ]);
  assert.deepEqual(res.models, ['gpt-5-mini', 'claude-sonnet-4']);
  assert.equal(res.contextLength, 400000);
  assert.equal(res.modelDetails[0].supports_vision, true);
  assert.equal(res.modelDetails[1].supports_vision, false);
});

test('mapUiProviderToRust and mapRustProviderToUi preserve protocol and authHeader fields', () => {
  const rust = mapUiProviderToRust({
    id: 'f5ai-1',
    name: 'F5AI.ru',
    baseUrl: 'https://api.f5ai.ru/v2',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['gpt-5-mini'],
    favoriteModels: [],
    contextLength: 128000,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 300,
    protocol: 'f5ai_v2',
    authHeader: 'x-auth-token',
  });
  assert.equal(rust.protocol, 'f5ai_v2');
  assert.equal(rust.auth_header, 'x-auth-token');

  const ui = mapRustProviderToUi(rust);
  assert.equal(ui.protocol, 'f5ai_v2');
  assert.equal(ui.authHeader, 'x-auth-token');
});
