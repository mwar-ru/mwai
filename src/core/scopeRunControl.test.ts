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

test('settleRunningToolCallsOnMessage settles only running cards and preserves completed ones', async () => {
  const { settleRunningToolCallsOnMessage } = await import('./scopeRunControl');
  const msg = {
    id: 'step-48',
    role: 'assistant' as const,
    content: 'Повторяю чтения',
    createdAt: '2026-12-27T17:12:56.000Z',
    inContext: true,
    temporaryContext: false,
    toolCalls: [
      {
        id: 'tc-1',
        toolName: 'project_read_file',
        timestamp: '17:12:56',
        status: 'ok' as const,
        summary: 'Прочитан README.md',
        argsPreview: '{}',
        outputText: 'ok content',
      },
      {
        id: 'tc-2',
        toolName: 'project_read_file',
        timestamp: '17:12:56',
        status: 'running' as const,
        summary: 'Выполняется project_read_file…',
        argsPreview: '{}',
      },
      {
        id: 'tc-3',
        toolName: 'project_read_file',
        timestamp: '17:12:56',
        status: 'running' as const,
        summary: 'Выполняется project_read_file…',
        argsPreview: '{}',
        outputText: 'partial output',
      },
    ],
  };

  const settled = settleRunningToolCallsOnMessage(msg, {
    reason: 'Остановлено пользователем',
  });
  assert.notEqual(settled, msg);
  assert.equal(settled.toolCalls?.[0].status, 'ok');
  assert.equal(settled.toolCalls?.[0].outputText, 'ok content');
  assert.equal(settled.toolCalls?.[1].status, 'blocked');
  assert.equal(settled.toolCalls?.[1].summary, 'Остановлено пользователем');
  assert.equal(settled.toolCalls?.[1].outputText, 'Остановлено пользователем');
  assert.equal(settled.toolCalls?.[2].status, 'blocked');
  assert.equal(settled.toolCalls?.[2].outputText, 'partial output');

  // Calling again when nothing is running returns the exact same reference
  assert.equal(
    settleRunningToolCallsOnMessage(settled, { reason: 'Остановлено пользователем' }),
    settled,
  );
});

test('reconcileOrphanedRunningToolCalls heals stuck step 48 while preserving active step and ok step 49', async () => {
  const { reconcileOrphanedRunningToolCalls, computeToolCallsStatusSignature } = await import(
    './scopeRunControl'
  );
  const messages = [
    {
      id: 'step-48',
      role: 'assistant' as const,
      content: 'Повторяю чтения в корректном формате',
      createdAt: '2026-12-27T17:12:56.000Z',
      inContext: true,
      temporaryContext: false,
      toolCalls: [
        {
          id: 'tc-48-1',
          toolName: 'project_read_file',
          timestamp: '17:12:56',
          status: 'running' as const,
          summary: 'Выполняется project_read_file…',
          argsPreview: '{"path":"Tests/test_get_chatter_channels.py"}',
        },
        {
          id: 'tc-48-2',
          toolName: 'project_read_file',
          timestamp: '17:12:56',
          status: 'running' as const,
          summary: 'Выполняется project_read_file…',
          argsPreview: '{}',
        },
      ],
    },
    {
      id: 'step-49',
      role: 'assistant' as const,
      content: '',
      createdAt: '2026-12-27T17:13:10.000Z',
      inContext: true,
      temporaryContext: false,
      toolCalls: [
        {
          id: 'tc-49-1',
          toolName: 'plan_update_step',
          timestamp: '17:13:10',
          status: 'ok' as const,
          summary: 'Шаг step-1 -> done',
          argsPreview: '{}',
        },
        {
          id: 'tc-49-2',
          toolName: 'project_read_file',
          timestamp: '17:13:10',
          status: 'running' as const,
          summary: 'Выполняется project_read_file…',
          argsPreview: '{}',
        },
      ],
    },
  ];

  const sigBefore = computeToolCallsStatusSignature(messages);
  const reconciled = reconcileOrphanedRunningToolCalls(messages, {
    activeMessageId: 'step-49',
    reason: 'Не завершено: шаг прерван или заменён новым',
  });
  const sigAfter = computeToolCallsStatusSignature(reconciled);

  assert.notEqual(sigBefore, sigAfter);
  assert.equal(sigBefore, 'r3b0e0o1');
  assert.equal(sigAfter, 'r1b2e0o1');
  assert.equal(reconciled[0].toolCalls?.[0].status, 'blocked');
  assert.equal(reconciled[0].toolCalls?.[1].status, 'blocked');
  assert.equal(reconciled[1].toolCalls?.[0].status, 'ok');
  assert.equal(reconciled[1].toolCalls?.[1].status, 'running');

  // When no activeMessageId is given (startup/stop), step 49 running call settles too
  const fullySettled = reconcileOrphanedRunningToolCalls(reconciled, {
    reason: 'Не завершено (прошлая сессия)',
  });
  assert.equal(fullySettled[1].toolCalls?.[1].status, 'blocked');
  assert.equal(computeToolCallsStatusSignature(fullySettled), 'r0b3e0o1');
  assert.equal(reconcileOrphanedRunningToolCalls(fullySettled), fullySettled);
});

test('resolveToolCallStatusDisplay avoids showing spinning label for stale non-live steps', async () => {
  const { resolveToolCallStatusDisplay } = await import('./scopeRunControl');
  assert.deepEqual(
    resolveToolCallStatusDisplay('running', 'Выполняется project_read_file…', true),
    { label: 'Выполняется…', tone: 'running' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('running', 'Выполняется project_read_file…', false),
    { label: 'Не завершено', tone: 'interrupted' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('blocked', 'Остановлено пользователем', false),
    { label: 'Прервано', tone: 'interrupted' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('blocked', 'Отложено: вклинено новое сообщение пользователя', false),
    { label: 'Отложено', tone: 'interrupted' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('blocked', 'Не завершено (прошлая сессия)', false),
    { label: 'Не завершено', tone: 'interrupted' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('blocked', 'Заблокировано политикой Plan', false),
    { label: 'Заблокировано (Plan)', tone: 'blocked' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('ok', 'Прочитан файл', false),
    { label: 'Выполнено', tone: 'ok' },
  );
  assert.deepEqual(
    resolveToolCallStatusDisplay('error', 'Ошибка чтения', false),
    { label: 'Ошибка', tone: 'error' },
  );
});
