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
  resolveActivePlanStepSummary,
  splitPlanStep,
  summarizePlanProgress,
  updatePlanStep,
  updatePlanSubStep,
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

test('plan supports sub-steps creation, plan_split_step, substep status sync, and active banner summary', () => {
  const created = applyPlanAgentToolCall(null, 'plan_create', {
    title: 'Релиз v0.7.5',
    steps: [
      { title: 'Сборка ядра', status: 'done' },
      {
        title: 'Интерфейс плана',
        status: 'in_progress',
        substeps: [
          { title: 'Компактные шаги', status: 'done' },
          { title: 'Баннер активного шага', status: 'in_progress' },
        ],
      },
      { title: 'Финальные тесты' },
    ],
  });
  assert.equal(created.status, 'ok');
  assert.ok(created.nextPlan);

  const summary1 = resolveActivePlanStepSummary(created.nextPlan);
  assert.ok(summary1);
  assert.equal(summary1.stepIndex, 2);
  assert.equal(summary1.totalSteps, 3);
  assert.equal(summary1.title, 'Интерфейс плана');
  assert.equal(summary1.activeSubStep?.index, 2);
  assert.equal(summary1.activeSubStep?.total, 2);
  assert.equal(summary1.activeSubStep?.title, 'Баннер активного шага');

  // Completing the last substep automatically marks the parent step done
  const subDone = applyPlanAgentToolCall(created.nextPlan, 'plan_update_step', {
    step_id: 'step-2',
    substep_id: 'step-2.2',
    status: 'done',
    note: 'Готово',
  });
  assert.equal(subDone.status, 'ok');
  assert.equal(subDone.nextPlan?.steps[1].status, 'done');

  // Next active summary falls back to pending step-3
  const summary2 = resolveActivePlanStepSummary(subDone.nextPlan);
  assert.ok(summary2);
  assert.equal(summary2.stepId, 'step-3');
  assert.equal(summary2.stepIndex, 3);

  // Split step-3 into sub-steps via agent tool
  const splitOut = applyPlanAgentToolCall(subDone.nextPlan, 'plan_split_step', {
    step_id: 'step-3',
    substeps: ['Unit-тесты', 'Проверка в браузере'],
  });
  assert.equal(splitOut.status, 'ok');
  assert.equal(splitOut.nextPlan?.steps[2].substeps?.length, 2);
  assert.match(formatPlanForPrompt(splitOut.nextPlan), /step-3\.1/);

  // Manual splitPlanStep & updatePlanSubStep helpers
  const manual = splitPlanStep(splitOut.nextPlan!, 'step-3', [
    'Unit-тесты',
    'Проверка в браузере',
    'Добавить проверку консоли',
  ]);
  assert.equal(manual.steps[2].substeps?.length, 3);
  const afterDone = updatePlanSubStep(
    updatePlanSubStep(
      updatePlanSubStep(manual, 'step-3', 'step-3.1', { status: 'done' }),
      'step-3',
      'step-3.2',
      { status: 'done' },
    ),
    'step-3',
    'step-3.3',
    { status: 'done' },
  );
  assert.equal(afterDone.steps[2].status, 'done');
  assert.equal(resolveActivePlanStepSummary(afterDone), null);
});

test('plan_ask_questions creates multi-step questionnaire, submits answers, and formats results', async () => {
  const {
    submitPlanQuestionnaireAnswers,
    shouldShowStartPlanExecutionButton,
  } = await import('./agentPlan');

  const basePlan = applyPlanAgentToolCall(
    null,
    'plan_create',
    {
      title: 'Интеграция платежей',
      steps: [{ title: 'Настроить провайдера' }, { title: 'Добавить вебхуки' }],
    },
    1,
    'plan',
    'u-1',
  );
  assert.ok(basePlan.nextPlan);
  assert.equal(basePlan.nextPlan.createdAfterMessageId, 'u-1');

  // Start button is visible right after plan creation with no subsequent user message
  assert.equal(
    shouldShowStartPlanExecutionButton({
      plan: basePlan.nextPlan,
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Сделай план',
          createdAt: '2026-12-25T00:00:00Z',
          inContext: true,
          temporaryContext: false,
        },
        {
          id: 'a-1',
          role: 'assistant',
          content: 'План готов',
          createdAt: '2026-12-25T00:00:05Z',
          inContext: true,
          temporaryContext: false,
        },
      ],
      isStreaming: false,
      policy: 'plan',
    }),
    true,
  );

  // Opening a pending questionnaire hides the start button until answered
  const asked = applyPlanAgentToolCall(basePlan.nextPlan, 'plan_ask_questions', {
    title: 'Уточнение параметров',
    questions: [
      {
        question: 'Какую валюту поддержать первой?',
        options: [
          { label: 'RUB', recommended: true },
          { label: 'USD' },
        ],
      },
      {
        question: 'Нужны ли подписки?',
        multi_select: true,
        options: [{ label: 'Разовые платежи' }, { label: 'Подписки' }],
      },
    ],
  });
  assert.equal(asked.status, 'ok');
  assert.equal(asked.pauseForQuestionnaire, true);
  assert.equal(asked.nextPlan?.questionnaire?.status, 'pending');
  assert.equal(asked.nextPlan?.questionnaire?.questions.length, 2);
  assert.equal(asked.nextPlan?.questionnaire?.questions[0].options[0].recommended, true);

  assert.equal(
    shouldShowStartPlanExecutionButton({
      plan: asked.nextPlan,
      messages: [],
      isStreaming: false,
      policy: 'plan',
    }),
    false,
  );

  const submitted = submitPlanQuestionnaireAnswers(asked.nextPlan!, [
    {
      questionId: 'q-1',
      selectedOptionIds: ['q-1-opt-1'],
      customText: 'плюс EUR позже',
    },
    {
      questionId: 'q-2',
      selectedOptionIds: ['q-2-opt-1', 'q-2-opt-2'],
    },
  ]);
  assert.equal(submitted.plan.questionnaire?.status, 'submitted');
  assert.match(submitted.summaryMarkdown, /RUB · плюс EUR позже/);
  assert.match(submitted.summaryMarkdown, /Разовые платежи, Подписки/);
  assert.match(formatPlanForPrompt(submitted.plan), /Ответы на уточнения/);

  // Sending any new user message after u-1 hides the Start Execution button
  assert.equal(
    shouldShowStartPlanExecutionButton({
      plan: submitted.plan,
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Сделай план',
          createdAt: '2026-12-25T00:00:00Z',
          inContext: true,
          temporaryContext: false,
        },
        {
          id: 'u-2',
          role: 'user',
          content: 'Подожди, поменяем шаг 2',
          createdAt: '2026-12-25T00:01:00Z',
          inContext: true,
          temporaryContext: false,
        },
      ],
      isStreaming: false,
      policy: 'plan',
    }),
    false,
  );
});

test('refining a ready plan preserves existing steps via plan_add_step, plan_remove_step, and safe plan_create merge/append', async () => {
  const { shouldShowStartPlanExecutionButton } = await import('./agentPlan');

  // Turn 1: agent creates initial ready plan in PLAN mode
  const initial = applyPlanAgentToolCall(
    null,
    'plan_create',
    {
      title: 'Документирование Get-ChatterChannels.ps1',
      goal: 'Описать скрипт и обновить реестры документации',
      steps: [
        { title: 'Создать индивидуальный отчёт Get-ChatterChannels.md' },
        { title: 'Обновить SCRIPT_CATALOG и PROGRESS' },
        { title: 'Проверить ссылки и инвентаризацию' },
      ],
    },
    1,
    'plan',
    'u-1',
  );
  assert.equal(initial.status, 'ok');
  assert.ok(initial.nextPlan);
  const originalId = initial.nextPlan.id;

  // Add a user comment on the existing plan
  const withComment = addPlanComment(initial.nextPlan, {
    author: 'user',
    stepId: 'step-1',
    text: 'Не включай секреты в отчёт',
  });

  // Prompt reminder tells model to amend/extend rather than overwrite
  assert.match(formatPlanForPrompt(withComment, 'plan'), /дополняй ЭТОТ план/);

  // Turn 2: user asks for an extra step — model uses plan_add_step
  const added = applyPlanAgentToolCall(
    withComment,
    'plan_add_step',
    {
      title: 'Подготовить таблицу рисков безопасности',
      after_step_id: 'step-2',
      substeps: ['Проверить переменные окружения', 'Проверить историю запросов'],
    },
    2,
    'plan',
    'u-2',
  );
  assert.equal(added.status, 'ok');
  assert.equal(added.nextPlan?.id, originalId);
  assert.equal(added.nextPlan?.steps.length, 4);
  assert.equal(added.nextPlan?.steps[2].title, 'Подготовить таблицу рисков безопасности');
  assert.equal(added.nextPlan?.steps[2].substeps?.length, 2);
  assert.equal(added.nextPlan?.comments.length, 1);
  // Start execution button becomes visible again after plan refinement for u-2
  assert.equal(
    shouldShowStartPlanExecutionButton({
      plan: added.nextPlan,
      messages: [
        { id: 'u-1', role: 'user', content: 'Сделай план', createdAt: '2026-12-27T00:00:00Z', inContext: true, temporaryContext: false },
        { id: 'u-2', role: 'user', content: 'Добавь шаг по безопасности', createdAt: '2026-12-27T00:01:00Z', inContext: true, temporaryContext: false },
      ],
      isStreaming: false,
      policy: 'plan',
    }),
    true,
  );

  // Turn 3: model mistakenly calls plan_create with ONLY 1 new requested step (without replace: true) -> must APPEND, never wipe prior 4 steps!
  const appendedViaCreate = applyPlanAgentToolCall(
    added.nextPlan,
    'plan_create',
    {
      title: 'Миграция на Python',
      steps: [{ title: 'Спроектировать Python-клиент и unit-тесты' }],
    },
    3,
    'plan',
    'u-3',
  );
  assert.equal(appendedViaCreate.status, 'ok');
  assert.equal(appendedViaCreate.nextPlan?.id, originalId);
  assert.equal(appendedViaCreate.nextPlan?.title, 'Документирование Get-ChatterChannels.ps1');
  assert.equal(appendedViaCreate.nextPlan?.steps.length, 5);
  assert.equal(appendedViaCreate.nextPlan?.steps[0].title, 'Создать индивидуальный отчёт Get-ChatterChannels.md');
  assert.equal(appendedViaCreate.nextPlan?.steps[4].title, 'Спроектировать Python-клиент и unit-тесты');
  assert.equal(appendedViaCreate.nextPlan?.comments.length, 1);

  // Turn 4: model calls plan_create with a full refined revision overlapping existing steps -> merges cleanly preserving id & comments
  const mergedRevision = applyPlanAgentToolCall(
    appendedViaCreate.nextPlan,
    'plan_create',
    {
      title: 'Документирование и миграция Get-ChatterChannels.ps1',
      steps: [
        { title: 'Создать индивидуальный отчёт Get-ChatterChannels.md (без секретов)' },
        { title: 'Обновить SCRIPT_CATALOG и PROGRESS' },
        { title: 'Подготовить таблицу рисков безопасности' },
        { title: 'Проверить ссылки и инвентаризацию' },
        { title: 'Спроектировать Python-клиент и unit-тесты' },
      ],
    },
    4,
    'plan',
    'u-4',
  );
  assert.equal(mergedRevision.status, 'ok');
  assert.equal(mergedRevision.nextPlan?.id, originalId);
  assert.equal(mergedRevision.nextPlan?.steps.length, 5);
  assert.equal(mergedRevision.nextPlan?.steps[2].substeps?.length, 2); // existing substeps preserved!
  assert.equal(mergedRevision.nextPlan?.comments.length, 1);

  // Remove a single substep and then a step via plan_remove_step
  const removedSub = applyPlanAgentToolCall(
    mergedRevision.nextPlan,
    'plan_remove_step',
    { step_id: mergedRevision.nextPlan!.steps[2].id, substep_id: 2 },
    5,
    'plan',
    'u-5',
  );
  assert.equal(removedSub.status, 'ok');
  assert.equal(removedSub.nextPlan?.steps[2].substeps?.length, 1);

  const removedStep = applyPlanAgentToolCall(
    removedSub.nextPlan,
    'plan_remove_step',
    { step_id: 5 },
    5,
    'plan',
    'u-5',
  );
  assert.equal(removedStep.status, 'ok');
  assert.equal(removedStep.nextPlan?.steps.length, 4);

  // Explicit replace: true (user cancelled previous plan and asked for a brand new one) replaces cleanly
  const replaced = applyPlanAgentToolCall(
    removedStep.nextPlan,
    'plan_create',
    {
      title: 'Совершенно новая задача',
      replace: true,
      steps: [{ title: 'Шаг А' }, { title: 'Шаг Б' }],
    },
    6,
    'plan',
    'u-6',
  );
  assert.equal(replaced.status, 'ok');
  assert.equal(replaced.nextPlan?.title, 'Совершенно новая задача');
  assert.equal(replaced.nextPlan?.steps.length, 2);
  assert.equal(replaced.nextPlan?.comments.length, 0);
});
