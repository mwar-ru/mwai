import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpenAiMessages,
  maskApiKey,
  normalizeBaseUrl,
  parseModelsPayload,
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
