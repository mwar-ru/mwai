import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildToolCallSignature,
  computeRetryDelayMs,
  detectReasoningTextLoop,
  detectRepeatedToolLoop,
  evaluateNoToolResponse,
  isRetryableStreamError,
} from './agentSupervisor';
import { createProjectPlan, updatePlanStep } from './agentPlan';

test('IntentNudge catches promised action without tool calls', () => {
  const decision = evaluateNoToolResponse({
    visibleText: 'Сейчас я прочитаю Cargo.toml и проверю зависимости.',
    policy: 'auto',
    plan: null,
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 0,
  });
  assert.equal(decision.shouldContinue, true);
  assert.equal(decision.guardrail, 'intent_nudge');
});

test('HallucinationGuard catches claimed file edits with zero mutating tools', () => {
  const decision = evaluateNoToolResponse({
    visibleText: 'Готово! Файл изменён и все изменения внесены корректно.',
    policy: 'auto',
    plan: null,
    history: [{ stepNumber: 1, toolSignatures: ['project_read_file:{"path":"a.ts"}'], hadMutatingFileEdit: false, hadVerificationCommand: false, hadError: false }],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(decision.shouldContinue, true);
  assert.equal(decision.guardrail, 'hallucination_guard');
});

test('UnfinishedPlanGuard blocks premature stop when plan steps remain open', () => {
  const plan = createProjectPlan({ title: 'Задача', steps: ['Шаг 1', 'Шаг 2'] });
  const decision = evaluateNoToolResponse({
    visibleText: 'Я изучил проект и нашёл причину проблемы.',
    policy: 'auto',
    plan,
    history: [{ stepNumber: 1, toolSignatures: ['project_read_file:{"path":"a.ts"}'], hadMutatingFileEdit: false, hadVerificationCommand: false, hadError: false }],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(decision.shouldContinue, true);
  assert.equal(decision.guardrail, 'unfinished_plan_guard');
});

test('SelfCheckGuard nudges to verify after mutating edits when shell is enabled', () => {
  let plan = createProjectPlan({ title: 'Фикс', steps: ['Правка'] });
  plan = updatePlanStep(plan, 1, { status: 'done' });
  const decision = evaluateNoToolResponse({
    visibleText: 'Правка завершена.',
    policy: 'build',
    plan,
    history: [{ stepNumber: 1, toolSignatures: ['project_edit_file:{"path":"a.ts"}'], hadMutatingFileEdit: true, hadVerificationCommand: false, hadError: false }],
    allowLocalShellTool: true,
    nudgesUsed: 0,
  });
  assert.equal(decision.shouldContinue, true);
  assert.equal(decision.guardrail, 'self_check_guard');
});

test('detectRepeatedToolLoop and detectReasoningTextLoop identify stuck loops', () => {
  const sig = buildToolCallSignature('project_read_file', { path: 'src/App.tsx' });
  const loop = detectRepeatedToolLoop(
    [
      { stepNumber: 1, toolSignatures: [sig], hadMutatingFileEdit: false, hadVerificationCommand: false, hadError: false },
      { stepNumber: 2, toolSignatures: [sig], hadMutatingFileEdit: false, hadVerificationCommand: false, hadError: false },
    ],
    [sig],
  );
  assert.equal(loop.isLoop, true);

  const repeatedThink = Array(6).fill('Let me re-read the exact same file again to check why this failed.').join('\n');
  assert.equal(detectReasoningTextLoop(repeatedThink), true);
  assert.equal(isRetryableStreamError('Ошибка LLM HTTP 429 rate limit'), true);
  assert.equal(isRetryableStreamError('Invalid API key 401'), false);
  assert.equal(computeRetryDelayMs(2), 2400);
});
