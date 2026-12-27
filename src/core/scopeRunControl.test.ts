import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginScopeRunEntry,
  updateScopeRunLabel,
  cancelScopeRunEntry,
  finishScopeRunEntry,
  isScopeRunStaleOrCancelled,
  shouldDiscardEmptyInterruptedStep,
  buildAgentSteeringPrompt,
  type ScopeRunMap,
} from './scopeRunControl';

test('beginScopeRunEntry resets cancelled state when a new run supersedes a cancelled run', () => {
  let state: ScopeRunMap = {};
  state = beginScopeRunEntry(state, 'agent:p1', 1, 'Шаг 48…');
  assert.equal(isScopeRunStaleOrCancelled(state, 'agent:p1', 1), false);

  // User interrupts run 1 -> run 1 becomes cancelled
  state = cancelScopeRunEntry(state, 'agent:p1');
  assert.equal(isScopeRunStaleOrCancelled(state, 'agent:p1', 1), true);

  // Run 2 starts immediately before run 1 unwinds
  state = beginScopeRunEntry(state, 'agent:p1', 2, 'Шаг 49…');
  assert.equal(isScopeRunStaleOrCancelled(state, 'agent:p1', 2), false);
  assert.equal(isScopeRunStaleOrCancelled(state, 'agent:p1', 1), true);
  assert.equal(state['agent:p1'].cancelled, false);
  assert.equal(state['agent:p1'].label, 'Шаг 49…');
});

test('finishScopeRunEntry and updateScopeRunLabel ignore stale runs from prior generations', () => {
  let state: ScopeRunMap = {};
  state = beginScopeRunEntry(state, 'chat:c1', 10, 'Старый поток');
  state = beginScopeRunEntry(state, 'chat:c1', 11, 'Новый поток');

  // Old run 10 tries to update label or clear in finally -> must be ignored
  state = updateScopeRunLabel(state, 'chat:c1', 10, 'Ошибочный лейбл');
  assert.equal(state['chat:c1']?.label, 'Новый поток');

  state = finishScopeRunEntry(state, 'chat:c1', 10);
  assert.ok(state['chat:c1'], 'Run 11 must remain active when run 10 finishes');
  assert.equal(state['chat:c1']?.runId, 11);

  // Active run 11 updates label and finishes cleanly
  state = updateScopeRunLabel(state, 'chat:c1', 11, 'Генерация ответа…');
  assert.equal(state['chat:c1']?.label, 'Генерация ответа…');

  state = finishScopeRunEntry(state, 'chat:c1', 11);
  assert.equal(state['chat:c1'], undefined);
});

test('updateScopeRunLabel does not revive a cancelled run', () => {
  let state: ScopeRunMap = {};
  state = beginScopeRunEntry(state, 'agent:p1', 5, 'Выполняется…');
  state = cancelScopeRunEntry(state, 'agent:p1');
  state = updateScopeRunLabel(state, 'agent:p1', 5, 'Продолжение…');
  assert.equal(state['agent:p1']?.cancelled, true);
  assert.equal(state['agent:p1']?.label, 'Остановка…');
});

test('shouldDiscardEmptyInterruptedStep detects empty placeholder steps only', () => {
  assert.equal(
    shouldDiscardEmptyInterruptedStep({ content: '', thinking: '', toolCalls: undefined }),
    true,
  );
  assert.equal(
    shouldDiscardEmptyInterruptedStep({ content: '   ', thinking: undefined, toolCalls: [] }),
    true,
  );
  assert.equal(
    shouldDiscardEmptyInterruptedStep({ content: 'Начал анализ', thinking: '', toolCalls: [] }),
    false,
  );
  assert.equal(
    shouldDiscardEmptyInterruptedStep({ content: '', thinking: 'Думаю...', toolCalls: [] }),
    false,
  );
  assert.equal(
    shouldDiscardEmptyInterruptedStep({
      content: '',
      thinking: '',
      toolCalls: [
        {
          id: 't1',
          toolName: 'project_read_file',
          timestamp: '15:05:00',
          status: 'ok',
          summary: 'ok',
          argsPreview: '{}',
        },
      ],
    }),
    false,
  );
});

test('buildAgentSteeringPrompt formats single, multiple, partial-stream, and skipped-tool steering turns', () => {
  const simple = buildAgentSteeringPrompt({
    messages: [
      {
        id: 'u1',
        text: 'также не сохраняется история запросов',
        attachments: [],
        noContext: false,
        tempContext: false,
      },
    ],
  });
  assert.match(simple, /ВКЛИНЕННОЕ СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ/);
  assert.match(simple, /также не сохраняется история запросов/);
  assert.match(simple, /plan_add_step/);

  const withPartial = buildAgentSteeringPrompt({
    messages: [
      {
        id: 'u2',
        text: 'поменяй формат на JSON',
        attachments: [],
        noContext: false,
        tempContext: false,
      },
    ],
    partialAssistantContent: 'Сначала я сохраню конфиг в YAML',
  });
  assert.match(withPartial, /прерван на фрагменте/);
  assert.match(withPartial, /Сначала я сохраню конфиг в YAML/);
  assert.match(withPartial, /поменяй формат на JSON/);

  const withSkipped = buildAgentSteeringPrompt({
    messages: [
      {
        id: 'u3',
        text: 'проверь также подробности',
        attachments: [],
        noContext: false,
        tempContext: false,
      },
      {
        id: 'u4',
        text: 'и добавь тесты',
        attachments: [],
        noContext: false,
        tempContext: false,
      },
    ],
    skippedToolNames: ['project_edit_file', 'project_exec'],
  });
  assert.match(withSkipped, /project_edit_file, project_exec/);
  assert.match(withSkipped, /Сообщение пользователя #1/);
  assert.match(withSkipped, /Сообщение пользователя #2/);
});

test('appendOrMergeSteeringUserTurn merges consecutive user turns to preserve role alternation', async () => {
  const { appendOrMergeSteeringUserTurn } = await import('./scopeRunControl');
  const conv: Array<{ role: 'system' | 'user' | 'assistant'; content: string; attachments?: unknown[] }> = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'tool result obs' },
  ];
  appendOrMergeSteeringUserTurn(conv, {
    role: 'user',
    content: 'Новое уточнение пользователя',
    attachments: [{ name: 'screen.png' }],
  });
  assert.equal(conv.length, 2);
  assert.equal(conv[1].role, 'user');
  assert.match(conv[1].content, /tool result obs/);
  assert.match(conv[1].content, /Новое уточнение пользователя/);
  assert.equal(conv[1].attachments?.length, 1);

  conv.push({ role: 'assistant', content: 'Ок, проверяю' });
  appendOrMergeSteeringUserTurn(conv, {
    role: 'user',
    content: 'Ещё один пункт',
  });
  assert.equal(conv.length, 4);
  assert.equal(conv[3].content, 'Ещё один пункт');
});

