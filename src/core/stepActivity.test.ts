import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeAgentStepActivity,
  describeSingleToolCall,
  describeStreamingBanner,
} from './stepActivity';
import type { MessageItem, ProjectTaskPlan } from '../types/mwai';

const SAMPLE_PLAN: ProjectTaskPlan = {
  id: 'plan-1',
  title: 'Рефакторинг шапки',
  goal: 'Исправить верстку шапки и счетчика',
  createdAt: '2026-12-25T00:00:00Z',
  updatedAt: '2026-12-25T00:00:00Z',
  comments: [],
  steps: [
    { id: 'step-1', title: 'Изучить TopBar', status: 'done' },
    {
      id: 'step-2',
      title: 'Перенести счётчик в вкладку Диалог',
      status: 'in_progress',
      substeps: [
        { id: 'step-2.1', title: 'Убрать пилюлю из TopBar', status: 'done' },
        { id: 'step-2.2', title: 'Зафиксировать ширину цифр', status: 'in_progress' },
      ],
    },
  ],
};

test('describeSingleToolCall formats file read, grep, shell, and plan calls cleanly', () => {
  assert.equal(
    describeSingleToolCall({
      id: '1',
      toolName: 'project_read_file',
      timestamp: '01:04',
      status: 'running',
      summary: 'reading',
      argsPreview: 'path=src/components/TopBar.tsx',
      argsText: JSON.stringify({ path: 'src/components/TopBar.tsx' }),
    }),
    'Модель изучает файл src/components/TopBar.tsx',
  );

  assert.equal(
    describeSingleToolCall({
      id: '2',
      toolName: 'project_grep',
      timestamp: '01:04',
      status: 'ok',
      summary: 'ok',
      argsPreview: 'query=ScopeAnalyticsControl',
      argsText: JSON.stringify({ query: 'ScopeAnalyticsControl' }),
    }),
    'Модель выполнила поиск по коду «ScopeAnalyticsControl»',
  );

  assert.equal(
    describeSingleToolCall({
      id: '3',
      toolName: 'plan_ask_questions',
      timestamp: '01:04',
      status: 'ok',
      summary: 'ok',
      argsPreview: '',
      argsText: '{}',
    }),
    'Модель подготовила уточняющие вопросы в панели «План»',
  );
});

test('describeAgentStepActivity keeps live card concise (phase only) while banner carries task/plan context', () => {
  const emptyStreamingMsg: MessageItem = {
    id: 'm1',
    role: 'assistant',
    content: '',
    createdAt: '2026-12-25T01:04:00Z',
    inContext: true,
    temporaryContext: false,
    stepNumber: 1139,
  };

  const withPlan = describeAgentStepActivity({
    message: emptyStreamingMsg,
    isStreaming: true,
    isLatestMessage: true,
    activePlan: SAMPLE_PLAN,
  });
  assert.ok(withPlan);
  assert.equal(withPlan.phase, 'running');
  assert.equal(withPlan.text, 'Модель выполняет шаг…');

  const thinkStep1 = describeAgentStepActivity({
    message: {
      ...emptyStreamingMsg,
      thinking: 'Wait examine getCapabilities buffer:\nLet me check struct size first.',
    },
    isStreaming: true,
    isLatestMessage: true,
    activePlan: SAMPLE_PLAN,
  });
  const thinkStep2 = describeAgentStepActivity({
    message: {
      ...emptyStreamingMsg,
      thinking:
        'Wait examine getCapabilities buffer:\nLet me check struct size first.\nNow inspect xinput_test.rs line 88.',
    },
    isStreaming: true,
    isLatestMessage: true,
    activePlan: SAMPLE_PLAN,
  });
  assert.ok(thinkStep1 && thinkStep2);
  assert.equal(thinkStep1.text, 'Модель размышляет…');
  assert.equal(thinkStep2.text, thinkStep1.text);
  assert.doesNotMatch(thinkStep1.text, /getCapabilities/i);

  const userTask = 'Изучи проект. Там кстати новый скрипт PS появился, который еще не документировался';
  const thinkWithoutPlan = describeAgentStepActivity({
    message: {
      ...emptyStreamingMsg,
      thinking: 'Wait examine Get-ChatterChannels.ps1:',
    },
    isStreaming: true,
    isLatestMessage: true,
    activePlan: null,
    taskTopic: userTask,
    projectPolicy: 'plan',
  });
  const offPlanBanner = describeStreamingBanner({
    isChatMode: false,
    activePlan: null,
    latestMessage: {
      ...emptyStreamingMsg,
      thinking: 'Wait examine Get-ChatterChannels.ps1:',
    },
    taskTopic: userTask,
    projectPolicy: 'plan',
  });
  assert.ok(thinkWithoutPlan);
  assert.equal(thinkWithoutPlan.text, 'Модель размышляет…');
  assert.equal(
    offPlanBanner.primary,
    'Задача: Изучи проект. Там кстати новый скрипт PS появился, который еще не документировался',
  );
  assert.match(offPlanBanner.secondary || '', /Вне активного плана/);
  assert.notEqual(thinkWithoutPlan.text, offPlanBanner.primary);
});

test('describeStreamingBanner shows active plan step + substep, task topic, or queue status when waiting', () => {
  const planBanner = describeStreamingBanner({
    isChatMode: false,
    activePlan: SAMPLE_PLAN,
    latestMessage: null,
  });
  assert.equal(planBanner.isPlan, true);
  assert.match(planBanner.primary, /Шаг 2\/2: Перенести счётчик/);
  assert.match(planBanner.secondary || '', /Подшаг 2\/2: Зафиксировать ширину цифр/);

  const queuedBanner = describeStreamingBanner({
    isChatMode: false,
    activePlan: SAMPLE_PLAN,
    queuePosition: 2,
  });
  assert.equal(queuedBanner.isQueued, true);
  assert.match(queuedBanner.primary, /#2/);

  const offPlanBuildBanner = describeStreamingBanner({
    isChatMode: false,
    activePlan: null,
    latestMessage: null,
    projectPolicy: 'build',
  });
  assert.equal(offPlanBuildBanner.isPlan, false);
  assert.match(offPlanBuildBanner.primary, /Режим Build/);
  assert.match(offPlanBuildBanner.secondary || '', /переключаться/);

  const chatTopicBanner = describeStreamingBanner({
    isChatMode: true,
    taskTopic: 'Сравни два алгоритма сжатия',
  });
  assert.equal(chatTopicBanner.isPlan, false);
  assert.equal(chatTopicBanner.primary, 'Запрос: Сравни два алгоритма сжатия');
});

test('describeAgentStepActivity uses policy-aware stubs on live cards and descriptive context on historical cards', () => {
  const finishedPlan: ProjectTaskPlan = {
    ...SAMPLE_PLAN,
    steps: SAMPLE_PLAN.steps.map((s) => ({
      ...s,
      status: 'done',
      substeps: s.substeps?.map((sub) => ({ ...sub, status: 'done' })),
    })),
  };

  const liveEmpty: MessageItem = {
    id: 'm-off-1',
    role: 'assistant',
    content: '',
    createdAt: '2026-12-25T02:00:00Z',
    inContext: true,
    temporaryContext: false,
    stepNumber: 12,
  };

  const buildStub = describeAgentStepActivity({
    message: liveEmpty,
    isStreaming: true,
    isLatestMessage: true,
    activePlan: null,
    projectPolicy: 'build',
  });
  assert.ok(buildStub);
  assert.equal(buildStub.phase, 'running');
  assert.equal(buildStub.text, 'Модель готовит правки…');

  const postPlanWithNewTopic = describeAgentStepActivity({
    message: { ...liveEmpty, thinking: 'Inspect package.json' },
    isStreaming: true,
    isLatestMessage: true,
    activePlan: finishedPlan,
    taskTopic: 'Создать интерактивное HTML-демо проекта',
    projectPolicy: 'build',
  });
  assert.ok(postPlanWithNewTopic);
  assert.equal(postPlanWithNewTopic.text, 'Модель размышляет…');

  const postPlanBanner = describeStreamingBanner({
    isChatMode: false,
    activePlan: finishedPlan,
    latestMessage: { ...liveEmpty, thinking: 'Inspect package.json' },
    taskTopic: 'Создать интерактивное HTML-демо проекта',
    projectPolicy: 'build',
  });
  assert.equal(postPlanBanner.primary, 'Задача: Создать интерактивное HTML-демо проекта');
  assert.match(postPlanBanner.secondary || '', /Основной план завершён/);

  const postPlanNoTopicDone = describeAgentStepActivity({
    message: liveEmpty,
    isStreaming: false,
    isLatestMessage: false,
    activePlan: finishedPlan,
    projectPolicy: 'auto',
  });
  assert.ok(postPlanNoTopicDone);
  assert.equal(postPlanNoTopicDone.phase, 'done');
  assert.match(postPlanNoTopicDone.text, /после завершения плана/i);
});


