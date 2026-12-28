import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildToolCallSignature,
  computeRetryDelayMs,
  detectReasoningTextLoop,
  detectRepeatedToolLoop,
  evaluateChatNoToolResponse,
  evaluateNoToolResponse,
  hasUnparsedToolMarkup,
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

test('evaluateStreamCompleteness detects stream_eof, length, and mid-word cutoff while respecting clean stops', async () => {
  const { evaluateStreamCompleteness } = await import('./agentSupervisor');

  const eofRes = evaluateStreamCompleteness({
    content: 'Шаг 3 закрыт. Вношу исправления — сначала чистая функция выб',
    finishReason: 'stream_eof',
    hasToolCalls: false,
  });
  assert.equal(eofRes.isIncomplete, true);
  assert.equal(eofRes.reason, 'stream_eof');

  const midWordRes = evaluateStreamCompleteness({
    content: 'Вношу исправления в updater.dart — выбираю самый свежий тег вместо н',
    finishReason: undefined,
    hasToolCalls: false,
  });
  assert.equal(midWordRes.isIncomplete, true);
  assert.equal(midWordRes.reason, 'mid_word_cutoff');

  const cleanStop = evaluateStreamCompleteness({
    content: 'Готово',
    finishReason: 'stop',
    hasToolCalls: false,
  });
  assert.equal(cleanStop.isIncomplete, false);

  const highTotalBudgetOk = evaluateNoToolResponse({
    visibleText: 'Продолжаю работу над открытым планом.',
    policy: 'auto',
    plan: createProjectPlan({ title: 'Релиз', steps: ['Правки', 'Тесты'] }),
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 1,
    maxNudges: 4,
    totalNudgesUsed: 8,
    maxTotalNudges: 24,
  });
  assert.equal(highTotalBudgetOk.shouldContinue, true);

  // glimmer15 regression: abrupt mid-word cutoff right before planned tool call even with finish_reason="stop"
  const glimmerCutoff = evaluateStreamCompleteness({
    content:
      'План уже закрыт (5/5) — сверю фактическое состояние git и CI, чтобы подтвердить, что релиз действительно опубликован, а не только помечен выполнен',
    reasoning: 'Do git_status + git_ci_status parallel.',
    finishReason: 'stop',
    hasToolCalls: false,
  });
  assert.equal(glimmerCutoff.isIncomplete, true);
  assert.equal(glimmerCutoff.reason, 'mid_word_cutoff');
});

test('Plan mode enforces unfinished_plan_guard once agent starts closing steps (prevents stuck step-1)', () => {
  let plan = createProjectPlan({
    title: 'Аудит mwttt',
    steps: ['Диагностика CI', 'Аудит геймпада', 'Аудит автообновления'],
  });
  // Before any step is done in Plan mode, presenting the proposed plan is allowed
  const initialPlanAllowed = evaluateNoToolResponse({
    visibleText: 'Предлагаю следующий план действий по проекту.',
    policy: 'plan',
    plan,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(initialPlanAllowed.shouldContinue, false);

  // Once later steps are done while step-1 is still in_progress, supervisor nudges to close step-1
  plan = updatePlanStep(plan, 'step-2', { status: 'done', aiNote: 'Проверено' });
  plan = updatePlanStep(plan, 'step-3', { status: 'done', aiNote: 'Проверено' });
  const stuckStep1 = evaluateNoToolResponse({
    visibleText: 'Полный аудит завершён, план исправлений готов.',
    policy: 'plan',
    plan,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(stuckStep1.shouldContinue, true);
  assert.equal(stuckStep1.guardrail, 'unfinished_plan_guard');
});

test('unparsed_tool_markup guardrail and present-tense intent_nudge catch stalled steps (glimmer15 step 1051)', () => {
  assert.equal(
    hasUnparsedToolMarkup('Читаю файл.<atem:function_calls><atem:invoke name="tool_call"></atem:invoke></atem:function_calls>'),
    true,
  );
  assert.equal(
    hasUnparsedToolMarkup('Пример в прозе: `<atem:function_calls>` и ```xml\n<invoke name="x"></invoke>\n```'),
    false,
  );

  const markupDecision = evaluateNoToolResponse({
    visibleText: 'Проверяю код.',
    rawContent: 'Проверяю код.<foo:function_calls><foo:invoke name="bar"></foo:invoke></foo:function_calls>',
    policy: 'plan',
    plan: null,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(markupDecision.shouldContinue, true);
  assert.equal(markupDecision.guardrail, 'unparsed_tool_markup');

  const presentIntent = evaluateNoToolResponse({
    visibleText:
      'Нашёл подозрительный участок в `main.dart` (строки 583–596). Читаю `_checkForUpdate` полностью и проверяю, как `_checker` создаётся и не перезаписывается ли `lastError`.',
    policy: 'plan',
    plan: null,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(presentIntent.shouldContinue, true);
  assert.equal(presentIntent.guardrail, 'intent_nudge');

  // Step 1075 regression: model dropped opening <atem:function_calls><atem:invoke> and emitted orphaned <atem:parameter>...</atem:invoke></atem:function_calls>
  const headlessStep1075 =
    'Да, по геймпаду правки нужны. Добираю последние детали и закрываю план диагностики.' +
    '<atem:parameter name="step_id">step-1</atem:parameter>\n' +
    '<atem:parameter name="status">done</atem:parameter>\n' +
    '</atem:invoke>\n</atem:function_calls>';
  assert.equal(hasUnparsedToolMarkup(headlessStep1075), true);
  const headlessDecision = evaluateNoToolResponse({
    visibleText: 'Да, по геймпаду правки нужны. Добираю последние детали и закрываю план диагностики.',
    rawContent: headlessStep1075,
    policy: 'plan',
    plan: null,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(headlessDecision.shouldContinue, true);
  assert.equal(headlessDecision.guardrail, 'unparsed_tool_markup');
});

test('Plan mode catches Step 1085 closing announcement and stale diagnostic plans while allowing finished work plans', () => {
  const diagnosticPlan = createProjectPlan({
    title: 'Диагностика геймпада',
    steps: [
      'Сопоставить лог с gamepad_source.dart',
      'Изучить обработку событий',
      'Проверить gamepad_test.dart',
      'Составить план исправления',
    ],
  });

  // Step 1085 regression: present-tense closing/finalizing announcement without tool calls
  const step1085Decision = evaluateNoToolResponse({
    visibleText:
      'Парсер и тесты корректны — баг именно в PluginGamepadSource. Закрываю план диагностики с планом фикса.Диагностика геймпада завершена. Закрываю шаги плана и фиксирую план исправления.',
    policy: 'plan',
    plan: diagnosticPlan,
    history: [
      {
        stepNumber: 1084,
        toolSignatures: ['project_read_file:{"path":"lib/gamepad.dart"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(step1085Decision.shouldContinue, true);
  assert.equal(step1085Decision.guardrail, 'intent_nudge');

  // Even without present-tense verbs, stopping after read-only investigation with 0/4 open diagnostic steps triggers unfinished_plan_guard
  const stalledAfterResearch = evaluateNoToolResponse({
    visibleText: 'Диагностика геймпада завершена. Причина бага найдена в PluginGamepadSource.',
    policy: 'plan',
    plan: diagnosticPlan,
    history: [
      {
        stepNumber: 1084,
        toolSignatures: ['project_read_file:{"path":"lib/gamepad.dart"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(stalledAfterResearch.shouldContinue, true);
  assert.equal(stalledAfterResearch.guardrail, 'unfinished_plan_guard');
  assert.match(stalledAfterResearch.nudgePrompt ?? '', /plan_create/);

  // Once the agent replaces the diagnostic plan via plan_create with the final actionable work plan, stopping cleanly is allowed
  const workPlan = createProjectPlan({
    title: 'План исправления PluginGamepadSource',
    steps: ['Исправить порядок dispose в prime()', 'Обновить gamepad_test.dart'],
    initialFirstStepStatus: 'pending',
  });
  const finishedWorkPlan = evaluateNoToolResponse({
    visibleText: 'Готов итоговый план исправления геймпада — можно переходить в Build.',
    policy: 'plan',
    plan: workPlan,
    history: [
      {
        stepNumber: 1084,
        toolSignatures: ['project_read_file:{"path":"lib/gamepad.dart"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
      {
        stepNumber: 1085,
        toolSignatures: ['plan_create:{"title":"План исправления PluginGamepadSource"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(finishedWorkPlan.shouldContinue, false);

  // Refining an existing ready plan in PLAN mode via plan_add_step / plan_update_step / plan_remove_step
  // must ALSO allow clean completion without forcing a destructive plan_create replacement
  const refinedWorkPlan = evaluateNoToolResponse({
    visibleText: 'Дополнил существующий план шагом проверки миграций и уточнил шаг 2.',
    policy: 'plan',
    plan: workPlan,
    history: [
      {
        stepNumber: 1086,
        toolSignatures: [
          'plan_add_step:{"title":"Проверить миграции"}',
          'plan_update_step:{"step_id":"step-2","title":"Обновить gamepad_test.dart и unit-тесты"}',
        ],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(refinedWorkPlan.shouldContinue, false);
});

test('Plan mode stops cleanly with requestModeSwitch when remaining steps are blocked (prevents PlanGuard infinite loop)', () => {
  let plan = createProjectPlan({
    title: 'Реорганизация PyScripts',
    steps: [
      'Зафиксировать решения и проверить зависимости',
      'Физически переместить существующие скрипты',
      'Поправить код после перемещения',
      'Привести документацию к новой структуре',
      'Проверка и закрытие',
    ],
  });
  plan = updatePlanStep(plan, 'step-1', { status: 'done', aiNote: 'Read-only проверка завершена' });
  plan = updatePlanStep(plan, 'step-2', { status: 'blocked', aiNote: 'Требуется Build/Auto' });
  plan = updatePlanStep(plan, 'step-3', { status: 'blocked', aiNote: 'Требуется Build/Auto' });
  plan = updatePlanStep(plan, 'step-4', { status: 'blocked', aiNote: 'Требуется Build/Auto' });
  plan = updatePlanStep(plan, 'step-5', { status: 'blocked', aiNote: 'Требуется Build/Auto' });

  const blockedInPlan = evaluateNoToolResponse({
    visibleText:
      'Шаги 2–5 остаются не выполненными — это ограничение режима PLAN: правки файлов, Git-запись и shell заблокированы. После переключения в Build/Auto выполню перенос.',
    policy: 'plan',
    plan,
    history: [
      {
        stepNumber: 72,
        toolSignatures: ['plan_update_step:{"step_id":"step-2","status":"blocked"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(blockedInPlan.shouldContinue, false);
  assert.equal(blockedInPlan.requestModeSwitch, true);

  let pendingPlan = createProjectPlan({
    title: 'Правки кода',
    steps: ['Анализ', 'Изменить код'],
  });
  pendingPlan = updatePlanStep(pendingPlan, 'step-1', { status: 'done' });
  const explainedLimit = evaluateNoToolResponse({
    visibleText: 'План готов, шаг 2 требует переключения в режим Build или Auto, так как в режиме PLAN правки файлов запрещены.',
    policy: 'plan',
    plan: pendingPlan,
    history: [
      {
        stepNumber: 10,
        toolSignatures: ['project_read_file:{"path":"a.py"}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(explainedLimit.shouldContinue, false);
  assert.equal(explainedLimit.requestModeSwitch, true);

  const buildBlocked = evaluateNoToolResponse({
    visibleText: 'Не могу продолжить без внешнего токена.',
    policy: 'build',
    plan,
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 1,
  });
  assert.equal(buildBlocked.shouldContinue, false);
  assert.equal(buildBlocked.escalatedStop, true);
});

test('UnfinishedPlanGuard scopes Build/Auto nudging strictly to the active local plan branch (1.1.1-1.1.3) and stops before 1.2/2.1', async () => {
  const {
    findNextAutonomousPlanStep,
    getLocalPlanScopeProgress,
    resolveLocalPlanScopeId,
  } = await import('./agentPlan');

  let plan = createProjectPlan({
    title: 'Глобальный план',
    steps: [
      {
        title: 'Этап 1',
        children: [
          {
            title: 'Подплан 1.1',
            children: [
              { title: 'Шаг 1.1.1', status: 'in_progress' },
              { title: 'Шаг 1.1.2', status: 'pending' },
              { title: 'Шаг 1.1.3', status: 'pending' },
            ],
          },
          {
            title: 'Подплан 1.2',
            children: [
              { title: 'Шаг 1.2.1', status: 'pending' },
              { title: 'Шаг 1.2.2', status: 'pending' },
            ],
          },
        ],
      },
      {
        title: 'Этап 2',
        children: [{ title: 'Шаг 2.1', status: 'pending' }],
      },
    ],
  });

  const lockedScopeId = resolveLocalPlanScopeId(plan);
  assert.equal(lockedScopeId, 'step-1.1');

  // While 1.1.1 is done and 1.1.2–1.1.3 remain open, PlanGuard nudges strictly within 1.1
  plan = updatePlanStep(plan, 'step-1.1.1', { status: 'done' });
  const midLocalDecision = evaluateNoToolResponse({
    visibleText: 'Шаг 1.1.1 выполнен.',
    policy: 'auto',
    plan,
    localPlanScopeId: lockedScopeId,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(midLocalDecision.shouldContinue, true);
  assert.equal(midLocalDecision.guardrail, 'unfinished_plan_guard');
  assert.match(midLocalDecision.nudgePrompt ?? '', /step-1\.1\.2/);
  assert.doesNotMatch(midLocalDecision.nudgePrompt ?? '', /step-1\.2/);
  assert.doesNotMatch(midLocalDecision.nudgePrompt ?? '', /step-2\.1/);

  // Once 1.1.1–1.1.3 are ALL done, PlanGuard MUST stop cleanly even though 1.2 and 2.1 are open globally
  plan = updatePlanStep(plan, 'step-1.1.2', { status: 'done' });
  plan = updatePlanStep(plan, 'step-1.1.3', { status: 'done' });
  const scopeAfter = getLocalPlanScopeProgress(plan, lockedScopeId);
  assert.equal(scopeAfter?.openCount, 0);
  assert.equal(scopeAfter?.scopePath, '1.1');

  const doneLocalDecision = evaluateNoToolResponse({
    visibleText: 'Подплан 1.1 полностью выполнен.',
    policy: 'auto',
    plan,
    localPlanScopeId: lockedScopeId,
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(doneLocalDecision.shouldContinue, false);
  assert.equal(doneLocalDecision.escalatedStop, undefined);

  // When Автопереход is enabled, findNextAutonomousPlanStep picks 1.2.1 cleanly
  const nextAuto = findNextAutonomousPlanStep(plan);
  assert.equal(nextAuto?.stepId, 'step-1.2.1');
  assert.equal(nextAuto?.pathLabel, '1.2.1');
});

test('manual_review status bubbles to parent, updates progress metrics, and pauses PlanGuard and Автопереход cleanly', async () => {
  const {
    findNextAutonomousPlanStep,
    normalizePlanStatus,
    resolveLocalPlanScopeId,
    summarizePlanProgress,
    summarizePlanProgressByDepth,
  } = await import('./agentPlan');

  assert.equal(normalizePlanStatus('manual'), 'manual_review');
  assert.equal(normalizePlanStatus('manual_review'), 'manual_review');
  assert.equal(normalizePlanStatus('human_review'), 'manual_review');

  let plan = createProjectPlan({
    title: 'Закрытие скрипта',
    steps: [
      {
        title: 'Закрытие get_chatter_channels',
        children: [
          { title: 'Автоматическая проверка', status: 'in_progress' },
          {
            title: 'Ручная проверка в Windows Terminal',
            children: [
              { title: 'interactive_loop двойным кликом', status: 'pending' },
              { title: 'Сброс секрета при 403', status: 'pending' },
            ],
          },
          { title: 'Статус и вынос', status: 'pending' },
        ],
      },
    ],
  });

  // Mark 1.2.1 & 1.2.2 as manual_review — parent 1.2 derives manual_review
  plan = updatePlanStep(plan, 'step-1.2.1', { status: 'manual_review' });
  plan = updatePlanStep(plan, 'step-1.2.2', { status: 'manual_review' });
  assert.equal(plan.steps[0].children?.[1].status, 'manual_review');

  // While 1.1 is still in_progress inside branch 1, PlanGuard keeps nudging 1.1
  const stillWorking11 = evaluateNoToolResponse({
    visibleText: 'Часть проверок ещё не выполнена.',
    policy: 'auto',
    plan,
    localPlanScopeId: 'step-1',
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(stillWorking11.shouldContinue, true);
  assert.match(stillWorking11.nudgePrompt ?? '', /step-1\.1/);

  // Once 1.1 is done, next open step in branch 1 is manual_review (1.2) -> PlanGuard AND Автопереход pause cleanly!
  plan = updatePlanStep(plan, 'step-1.1', { status: 'done' });
  const gateDecision = evaluateNoToolResponse({
    visibleText: 'Нужна ручная проверка в Windows Terminal.',
    policy: 'auto',
    plan,
    localPlanScopeId: 'step-1',
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 0,
  });
  assert.equal(gateDecision.shouldContinue, false);
  assert.equal(gateDecision.escalatedStop, undefined);

  // Locking directly on branch 1.2 also pauses cleanly
  assert.equal(resolveLocalPlanScopeId(plan), 'step-1.2');
  const subGateDecision = evaluateNoToolResponse({
    visibleText: 'Проверьте пункты в Windows Terminal и нажмите «Проверено».',
    policy: 'build',
    plan,
    localPlanScopeId: 'step-1.2',
    history: [],
    allowLocalShellTool: false,
    nudgesUsed: 0,
  });
  assert.equal(subGateDecision.shouldContinue, false);
  assert.equal(subGateDecision.escalatedStop, undefined);
  assert.equal(findNextAutonomousPlanStep(plan), null);

  // Progress counts manualReview accurately
  assert.equal(summarizePlanProgress(plan).manualReview, 1);
  const tiers = summarizePlanProgressByDepth(plan, 3);
  assert.equal(tiers[1]?.manualReview, 1);
  assert.equal(tiers[2]?.manualReview, 2);
});

test('unlimited agent runs ignore cumulative total nudge cap but still stop on consecutive no-tool loops', () => {
  const plan = createProjectPlan({
    title: 'Большая миграция',
    steps: ['High-скрипты', 'Тесты'],
  });

  // After 243 productive steps with 24 scattered past nudges, step 244 starts with nudgesUsed = 0
  const unlimitedOk = evaluateNoToolResponse({
    visibleText: 'Добираю хвосты обоих High-исходников и SDK Http, затем пишу cost_waba.py.',
    policy: 'build',
    plan,
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 0,
    maxNudges: 6,
    totalNudgesUsed: 42,
    maxTotalNudges: Number.POSITIVE_INFINITY,
  });
  assert.equal(unlimitedOk.shouldContinue, true);
  assert.equal(unlimitedOk.escalatedStop, undefined);

  // Consecutive loop guard (6 in a row without a tool call) still pauses cleanly with accurate label
  const consecutiveStop = evaluateNoToolResponse({
    visibleText: 'Сейчас продолжу.',
    policy: 'build',
    plan,
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 6,
    maxNudges: 6,
    totalNudgesUsed: 48,
    maxTotalNudges: Number.POSITIVE_INFINITY,
  });
  assert.equal(consecutiveStop.shouldContinue, false);
  assert.equal(consecutiveStop.escalatedStop, true);
  assert.match(consecutiveStop.issueLabel ?? '', /6 шагов подряд без инструментов/);

  // Finite budget still pauses with budget label
  const finiteBudgetStop = evaluateNoToolResponse({
    visibleText: 'Сейчас продолжу.',
    policy: 'build',
    plan,
    history: [],
    allowLocalShellTool: true,
    nudgesUsed: 0,
    maxNudges: 6,
    totalNudgesUsed: 24,
    maxTotalNudges: 24,
  });
  assert.equal(finiteBudgetStop.shouldContinue, false);
  assert.equal(finiteBudgetStop.escalatedStop, true);
  assert.match(finiteBudgetStop.issueLabel ?? '', /исчерпан бюджет подталкиваний \(24\/24\)/);
});

test('evaluateChatNoToolResponse protects chat mode from stalls, loops, markup leaks, and empty replies without nagging normal Q&A', () => {
  // 1. Exact glimmer15-basalt promise stub with tools available -> triggers intent_nudge
  const promiseDecision = evaluateChatNoToolResponse({
    visibleText: 'Проверю права доступа и найду самую свежую сделку по дате создания.',
    rawContent: 'Проверю права доступа и найду самую свежую сделку по дате создания.',
    hasAnyChatTool: true,
    history: [],
    nudgesUsed: 0,
  });
  assert.equal(promiseDecision.shouldContinue, true);
  assert.equal(promiseDecision.guardrail, 'intent_nudge');

  // 2. Normal substantive answer passes through untouched
  const normalAnswer = evaluateChatNoToolResponse({
    visibleText: 'Самая новая сделка в CRM — #4521 «Поставка оборудования», создана 28.12.2026.',
    hasAnyChatTool: true,
    history: [
      {
        stepNumber: 1,
        toolSignatures: ['mcp::srv::whoami:{}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    nudgesUsed: 0,
  });
  assert.equal(normalAnswer.shouldContinue, false);

  // 3. Clarifying question ending in '?' does not trigger intent_nudge
  const clarifyingQuestion = evaluateChatNoToolResponse({
    visibleText: 'Уточните, пожалуйста, проверить все воронки или только основную?',
    hasAnyChatTool: true,
    history: [],
    nudgesUsed: 0,
  });
  assert.equal(clarifyingQuestion.shouldContinue, false);

  // 4. Unparsed/broken tool markup triggers unparsed_tool_markup retry
  const brokenMarkup = evaluateChatNoToolResponse({
    visibleText: 'Проверяю.',
    rawContent: 'Проверяю.<atem:parameter name="id">1</atem:parameter></atem:invoke>',
    hasAnyChatTool: true,
    history: [],
    nudgesUsed: 0,
  });
  assert.equal(brokenMarkup.shouldContinue, true);
  assert.equal(brokenMarkup.guardrail, 'unparsed_tool_markup');

  // 5. Empty response after tool results forces synthesis
  const emptyAfterTool = evaluateChatNoToolResponse({
    visibleText: '   ',
    hasAnyChatTool: true,
    history: [
      {
        stepNumber: 1,
        toolSignatures: ['mcp::srv::whoami:{}'],
        hadMutatingFileEdit: false,
        hadVerificationCommand: false,
        hadError: false,
      },
    ],
    nudgesUsed: 0,
  });
  assert.equal(emptyAfterTool.shouldContinue, true);
  assert.equal(emptyAfterTool.guardrail, 'empty_after_tool');

  // 6. Reasoning loop triggers even without tools
  const repeatedLine = 'Мне нужно ещё раз внимательно подумать о том же самом вопросе.';
  const reasoningLoop = evaluateChatNoToolResponse({
    visibleText: 'Думаю…',
    reasoning: Array.from({ length: 8 }, () => repeatedLine).join('\n'),
    hasAnyChatTool: false,
    history: [],
    nudgesUsed: 0,
  });
  assert.equal(reasoningLoop.shouldContinue, true);
  assert.equal(reasoningLoop.guardrail, 'reasoning_loop_detector');

  // 7. Reaching maxNudges escalates cleanly and stops
  const escalated = evaluateChatNoToolResponse({
    visibleText: 'Проверю сейчас.',
    hasAnyChatTool: true,
    history: [],
    nudgesUsed: 3,
    maxNudges: 3,
  });
  assert.equal(escalated.shouldContinue, false);
  assert.equal(escalated.escalatedStop, true);
});

