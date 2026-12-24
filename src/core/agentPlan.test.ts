import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acknowledgeUserPlanComments,
  addPlanComment,
  applyPlanAgentToolCall,
  createProjectPlan,
  formatPlanForPrompt,
  formatUserCommentDirective,
  getUnreadUserPlanComments,
  reconcileStaleLeadingInProgressSteps,
  summarizePlanProgress,
  updatePlanStep,
} from './agentPlan';

test('createProjectPlan sets first step in_progress and tracks progress', () => {
  const plan = createProjectPlan({
    title: 'Релиз v0.2.0',
    goal: 'Исправить баги и выпустить релиз',
    steps: ['Изучить код', 'Исправить баги', 'Прогнать тесты'],
  });
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps[0].status, 'in_progress');
  assert.equal(plan.steps[1].status, 'pending');
  const prog = summarizePlanProgress(plan);
  assert.equal(prog.total, 3);
  assert.equal(prog.done, 0);
  assert.equal(prog.openCount, 3);
});

test('applyPlanAgentToolCall creates, updates, and comments on plan', () => {
  const created = applyPlanAgentToolCall(null, 'plan_create', {
    title: 'Рефакторинг',
    steps: [{ title: 'Чтение' }, { title: 'Правка' }],
  });
  assert.equal(created.status, 'ok');
  assert.ok(created.nextPlan);

  const updated = applyPlanAgentToolCall(created.nextPlan, 'plan_update_step', {
    step_id: 'step-1',
    status: 'done',
    note: 'Файлы прочитаны',
  }, 2);
  assert.equal(updated.status, 'ok');
  assert.equal(updated.nextPlan?.steps[0].status, 'done');
  assert.deepEqual(updated.nextPlan?.steps[0].linkedStepNumbers, [2]);

  const commented = applyPlanAgentToolCall(updated.nextPlan, 'plan_add_comment', {
    step_id: 'step-2',
    text: 'Нужен аккуратный патч без поломки API',
  });
  assert.equal(commented.status, 'ok');
  assert.equal(commented.nextPlan?.comments.length, 1);
  assert.equal(commented.nextPlan?.comments[0].author, 'ai');
});

test('user comments appear unread, generate priority directive, and acknowledge cleanly', () => {
  let plan = createProjectPlan({
    title: 'Фикс UI',
    steps: ['Обновить панель', 'Проверить мобильную вёрстку'],
  });
  plan = addPlanComment(plan, {
    author: 'user',
    stepId: 'step-1',
    text: 'Сделай шторку сверху вниз',
  });
  const unread = getUnreadUserPlanComments(plan);
  assert.equal(unread.length, 1);
  const directive = formatUserCommentDirective(plan, unread);
  assert.match(directive, /ПРИОРИТЕТНОЕ УКАЗАНИЕ/);
  assert.match(directive, /Сделай шторку сверху вниз/);
  assert.match(formatPlanForPrompt(plan), /НОВОЕ УКАЗАНИЕ/);

  const acked = acknowledgeUserPlanComments(plan);
  assert.equal(getUnreadUserPlanComments(acked).length, 0);
  const donePlan = updatePlanStep(updatePlanStep(acked, 1, { status: 'done' }), 2, { status: 'done' });
  assert.equal(summarizePlanProgress(donePlan).percent, 100);
});

test('stale leading step-1 in_progress is flagged in prompt and auto-reconciled when all later steps are done', () => {
  let plan = createProjectPlan({
    title: 'Аудит проекта',
    steps: ['Диагностика CI', 'Аудит геймпада', 'Аудит автообновления'],
  });
  // Agent completes steps 2 and 3 while forgetting untouched auto-initialized step-1
  plan = updatePlanStep(plan, 'step-2', { status: 'done', aiNote: 'Готово' }, '2026-12-22T23:00:00Z');
  plan = updatePlanStep(plan, 'step-3', { status: 'done', aiNote: 'Готово' }, '2026-12-22T23:01:00Z');

  assert.match(formatPlanForPrompt(plan), /step-1.*всё ещё в статусе in_progress/);

  const reconciled = reconcileStaleLeadingInProgressSteps(plan, '2026-12-22T23:02:00Z');
  assert.deepEqual(reconciled.reconciledIds, ['step-1']);
  assert.equal(reconciled.plan.steps[0].status, 'done');
  assert.equal(summarizePlanProgress(reconciled.plan).percent, 100);
});

test('Plan mode initializes work-plan steps as pending and prompts research-first planning', () => {
  assert.match(formatPlanForPrompt(null, 'plan'), /итоговым планом работы/);
  const created = applyPlanAgentToolCall(
    null,
    'plan_create',
    {
      title: 'План фикса геймпада',
      steps: [{ title: 'Исправить prime()' }, { title: 'Обновить тесты' }],
    },
    10,
    'plan',
  );
  assert.equal(created.status, 'ok');
  assert.equal(created.nextPlan?.steps[0].status, 'pending');
  assert.equal(created.nextPlan?.steps[1].status, 'pending');
  assert.equal(summarizePlanProgress(created.nextPlan).inProgress, 0);

  // Sequential batched updates (simulating synced projectsRef.current across multiple plan_* calls in one turn)
  let current: typeof created.nextPlan = created.nextPlan;
  for (const [tool, args] of [
    ['plan_update_step', { step_id: 'step-1', status: 'done', note: 'Ок' }],
    ['plan_update_step', { step_id: 'step-2', status: 'done', note: 'Ок' }],
    ['plan_add_comment', { text: 'Проверено' }],
  ] as const) {
    const out = applyPlanAgentToolCall(current, tool, { ...args }, 11, 'plan');
    assert.equal(out.status, 'ok');
    current = out.nextPlan;
  }
  assert.equal(summarizePlanProgress(current).done, 2);
  assert.equal(current?.comments.length, 1);
});
