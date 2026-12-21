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
