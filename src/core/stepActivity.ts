import type {
  AgentPolicy,
  MessageItem,
  ProjectTaskPlan,
  ToolCallTrace,
} from '../types/mwai';
import { resolveActivePlanStepSummary } from './agentPlan';

export interface StepActivityDescription {
  text: string;
  phase: 'running' | 'done';
}

export interface StreamingBannerContent {
  primary: string;
  secondary?: string;
  isPlan: boolean;
  isQueued?: boolean;
}

function parseArgsObject(tc: ToolCallTrace): Record<string, unknown> {
  const raw = tc.argsText || tc.argsPreview || '';
  if (!raw.trim()) return {};
  try {
    const firstJson = raw.includes('\n→') ? raw.split('\n→')[0] : raw;
    const parsed = JSON.parse(firstJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore malformed preview
  }
  return {};
}

function shortValue(raw: unknown, maxLen = 48): string {
  const clean = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function describeSingleToolCall(tc: ToolCallTrace): string {
  const args = parseArgsObject(tc);
  const running = tc.status === 'running';
  const name = tc.toolName.trim();

  const filePath = shortValue(
    args.path ?? args.relative_path ?? args.file ?? args.target ?? args.filename,
    52,
  );
  const query = shortValue(args.query ?? args.pattern ?? args.search ?? args.text, 44);
  const cmd = shortValue(args.command ?? args.cmd ?? args.script, 48);

  if (name === 'project_read_file' || name === 'remote_repo_read_file') {
    if (filePath) {
      return running ? `Модель изучает файл ${filePath}` : `Модель изучила файл ${filePath}`;
    }
    return running ? 'Модель читает файл проекта' : 'Модель прочитала файл проекта';
  }
  if (name === 'project_read_document') {
    if (filePath) {
      return running ? `Модель читает документ ${filePath}` : `Модель прочитала документ ${filePath}`;
    }
    return running ? 'Модель читает офисный документ' : 'Модель прочитала офисный документ';
  }
  if (name === 'project_list_files' || name === 'project_glob' || name === 'remote_repo_list_files') {
    const scope = filePath || query;
    if (scope) {
      return running
        ? `Модель просматривает структуру файлов (${scope})`
        : `Модель просмотрела структуру файлов (${scope})`;
    }
    return running ? 'Модель изучает структуру проекта' : 'Модель изучила структуру проекта';
  }
  if (name === 'project_grep' || name === 'project_search_text' || name === 'remote_repo_search_code') {
    if (query) {
      return running ? `Модель ищет по коду «${query}»` : `Модель выполнила поиск по коду «${query}»`;
    }
    return running ? 'Модель ищет фрагменты в проекте' : 'Модель завершила поиск по проекту';
  }
  if (name === 'project_edit_file' || name === 'project_multi_edit' || name === 'project_write_file') {
    if (filePath) {
      return running ? `Модель вносит правки в ${filePath}` : `Модель обновила файл ${filePath}`;
    }
    return running ? 'Модель редактирует файлы проекта' : 'Модель обновила файлы проекта';
  }
  if (name === 'project_delete_file') {
    return filePath
      ? running
        ? `Модель удаляет файл ${filePath}`
        : `Модель удалила файл ${filePath}`
      : running
        ? 'Модель удаляет файл проекта'
        : 'Модель удалила файл проекта';
  }
  if (name === 'project_delete_directory') {
    return filePath
      ? running
        ? `Модель удаляет каталог ${filePath}`
        : `Модель удалила каталог ${filePath}`
      : running
        ? 'Модель удаляет каталог проекта'
        : 'Модель удалила каталог проекта';
  }
  if (
    name === 'project_generate_document' ||
    name === 'generate_document' ||
    name.startsWith('project_generate_')
  ) {
    const docName = filePath || shortValue(args.file_name ?? args.fileName, 52);
    return docName
      ? running
        ? `Модель генерирует файл ${docName}`
        : `Модель сгенерировала файл ${docName}`
      : running
        ? 'Модель генерирует файл'
        : 'Модель сгенерировала файл';
  }
  if (name === 'project_edit_document' || name === 'edit_document' || name === 'update_document') {
    const docName = filePath || shortValue(args.file_name ?? args.fileName, 52);
    return docName
      ? running
        ? `Модель редактирует документ ${docName}`
        : `Модель обновила документ ${docName}`
      : running
        ? 'Модель редактирует офисный документ'
        : 'Модель обновила офисный документ';
  }
  if (name === 'project_attach_file') {
    return filePath
      ? running
        ? `Модель прикрепляет файл ${filePath}`
        : `Модель прикрепила файл ${filePath}`
      : running
        ? 'Модель прикрепляет файл проекта'
        : 'Модель прикрепила файл проекта';
  }
  if (name === 'project_run_command') {
    return cmd
      ? running
        ? `Модель запускает команду «${cmd}»`
        : `Модель выполнила команду «${cmd}»`
      : running
        ? 'Модель выполняет команду в терминале'
        : 'Модель выполнила команду в терминале';
  }
  if (name === 'git_status' || name === 'git_diff' || name === 'git_log' || name === 'git_repo_stats') {
    return running ? 'Модель проверяет состояние Git' : 'Модель проверила состояние Git';
  }
  if (name === 'git_ci_status' || name === 'git_ci_wait') {
    return running ? 'Модель проверяет статус сборки CI' : 'Модель проверила статус сборки CI';
  }
  if (name === 'git_ci_rerun_failed') {
    return running
      ? 'Модель перезапускает упавшие джобы GitHub Actions'
      : 'Модель перезапустила упавшие джобы GitHub Actions';
  }
  if (name.startsWith('git_') || name.startsWith('github_repo_')) {
    return running ? `Модель работает с Git/GitHub (${name})` : `Модель выполнила ${name}`;
  }
  if (name === 'plan_create') {
    return running ? 'Модель составляет пошаговый план задачи' : 'Модель обновила пошаговый план задачи';
  }
  if (
    name === 'plan_add_step' ||
    name === 'plan_remove_step' ||
    name === 'plan_update_step' ||
    name === 'plan_split_step' ||
    name === 'plan_add_comment'
  ) {
    return running ? 'Модель корректирует план задачи' : 'Модель обновила план задачи';
  }
  if (name === 'plan_ask_questions') {
    return running
      ? 'Модель готовит уточняющие вопросы по плану'
      : 'Модель подготовила уточняющие вопросы в панели «План»';
  }
  if (name === 'web_search') {
    return query
      ? running
        ? `Модель ищет в интернете «${query}»`
        : `Модель выполнила веб-поиск «${query}»`
      : running
        ? 'Модель выполняет веб-поиск'
        : 'Модель выполнила веб-поиск';
  }
  if (name === 'mcp_rule_upsert') {
    const title = shortValue(args.title ?? args.content ?? args.rule, 42);
    return title
      ? running
        ? `Модель сохраняет правило MCP «${title}»`
        : `Модель сохранила правило MCP «${title}»`
      : running
        ? 'Модель обновляет правила работы с MCP'
        : 'Модель обновила правила работы с MCP';
  }
  if (name === 'mcp_rule_delete') {
    return running ? 'Модель удаляет устаревшее правило MCP' : 'Модель удалила устаревшее правило MCP';
  }
  if (name === 'tool_output_query') {
    const outId = shortValue(args.output_id, 24);
    const mode = shortValue(args.mode, 20);
    return running
      ? `Модель анализирует полный буфер ответа${outId ? ` ${outId}` : ''}${mode ? ` (${mode})` : ''}`
      : `Модель извлекла данные из буфера${outId ? ` ${outId}` : ''}${mode ? ` (${mode})` : ''}`;
  }
  if (name.startsWith('mcp__') || name.startsWith('mcp::')) {
    const shortMcp = name.startsWith('mcp::')
      ? name.replace(/^mcp::/, '').replace(/::/g, ' / ')
      : name.replace(/^mcp__/, '').replace(/__/g, ' / ');
    return running
      ? `Модель обращается к MCP (${shortMcp})`
      : `Модель получила ответ от MCP (${shortMcp})`;
  }
  return running ? `Модель выполняет инструмент ${name}` : `Модель выполнила инструмент ${name}`;
}

function normalizeStableTopic(raw?: string | null, maxLen = 78): string | null {
  if (!raw) return null;
  const firstLine = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-*#>\d.\s]+/, '').trim())
    .find((line) => line.length >= 4);
  if (!firstLine) return null;
  const compact = firstLine.replace(/\s+/g, ' ').trim();
  if (!compact) return null;
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
}

export function describeOffPlanDefault(params: {
  phase: 'running' | 'done';
  hasThinking: boolean;
  policy?: AgentPolicy;
  topic?: string | null;
  planCompleted?: boolean;
}): string {
  const { phase, hasThinking, policy, topic, planCompleted = false } = params;
  if (phase === 'running') {
    if (hasThinking) {
      if (topic) return `Модель размышляет: ${topic}`;
      if (policy === 'plan') return 'Модель анализирует проект и формирует план…';
      if (policy === 'build') return 'Модель продумывает реализацию и правки…';
      if (policy === 'watch') return 'Модель анализирует изменения в режиме Watch…';
      return 'Модель размышляет над задачей…';
    }
    if (topic) return `Модель работает по задаче: ${topic}`;
    if (planCompleted) {
      return policy === 'build'
        ? 'Основной план выполнен — модель готовит дополнительную правку…'
        : 'Основной план выполнен — модель выполняет внеплановый шаг…';
    }
    if (policy === 'plan') return 'Режим Plan: изучение проекта и подготовка плана…';
    if (policy === 'build') return 'Режим Build: анализ файлов и подготовка правок…';
    if (policy === 'watch') return 'Режим Watch: проверка состояния проекта и CI…';
    return 'Модель изучает контекст проекта и готовит шаг…';
  }

  if (hasThinking) {
    if (topic) return `Размышление модели: ${topic}`;
    if (planCompleted) return 'Дополнительный анализ модели вне плана завершён';
    return 'Модель завершила размышление над задачей';
  }
  if (topic) return `Промежуточный шаг анализа: ${topic}`;
  if (planCompleted) return 'Дополнительный шаг после завершения плана выполнен';
  if (policy === 'plan') return 'Промежуточный шаг исследования в режиме Plan выполнен';
  if (policy === 'build') return 'Промежуточный шаг подготовки правок в режиме Build выполнен';
  if (policy === 'watch') return 'Промежуточный шаг проверки в режиме Watch выполнен';
  return 'Промежуточный шаг анализа модели завершён';
}

export function describeLiveCardPhase(params: {
  hasThinking: boolean;
  policy?: AgentPolicy;
  hasActivePlanStep?: boolean;
}): string {
  const { hasThinking, policy, hasActivePlanStep = false } = params;
  if (hasThinking) return 'Модель размышляет…';
  if (hasActivePlanStep) return 'Модель выполняет шаг…';
  if (policy === 'plan') return 'Модель анализирует проект…';
  if (policy === 'build') return 'Модель готовит правки…';
  if (policy === 'watch') return 'Модель проверяет проект и CI…';
  return 'Модель готовит ответ…';
}

export function describeAgentStepActivity(params: {
  message: MessageItem;
  isStreaming: boolean;
  isLatestMessage: boolean;
  activePlan?: ProjectTaskPlan | null;
  busyLabel?: string | null;
  taskTopic?: string | null;
  projectPolicy?: AgentPolicy;
}): StepActivityDescription | null {
  const {
    message,
    isStreaming,
    isLatestMessage,
    activePlan,
    busyLabel,
    taskTopic,
    projectPolicy,
  } = params;
  if (message.role !== 'assistant' || message.isSystemTrigger) return null;

  const isLiveCard = isStreaming && isLatestMessage;
  const toolCalls = message.toolCalls ?? [];

  if (toolCalls.length > 0) {
    const runningTool = toolCalls.find((tc) => tc.status === 'running');
    if (runningTool) {
      return {
        text: `${describeSingleToolCall(runningTool)}…`,
        phase: 'running',
      };
    }
    const lastTool = toolCalls[toolCalls.length - 1];
    const baseDesc = describeSingleToolCall(lastTool);
    if (toolCalls.length > 1) {
      return {
        text: `${baseDesc} (всего действий на шаге: ${toolCalls.length})`,
        phase: isLiveCard ? 'running' : 'done',
      };
    }
    return {
      text: baseDesc,
      phase: isLiveCard ? 'running' : 'done',
    };
  }

  if (message.activityHint?.trim()) {
    return {
      text: message.activityHint.trim(),
      phase: isLiveCard ? 'running' : 'done',
    };
  }

  const activePlanStep = resolveActivePlanStepSummary(activePlan);
  const planCompleted = Boolean(activePlan && activePlan.steps.length > 0 && !activePlanStep);
  const stableTopic = normalizeStableTopic(taskTopic, 82);
  const hasThinking = Boolean(message.thinking && message.thinking.trim().length > 0);

  // While streaming on the active card, keep the card line strictly to the live micro-phase
  // ("Модель размышляет…", "Модель готовит ответ…") — the current task / plan step is shown
  // once in the bottom streaming banner so the two blocks never duplicate the same text.
  if (isLiveCard) {
    if (busyLabel && /очеред/i.test(busyLabel)) {
      return { text: busyLabel, phase: 'running' };
    }
    if (hasThinking) {
      return {
        text: describeLiveCardPhase({
          hasThinking: true,
          policy: projectPolicy,
          hasActivePlanStep: Boolean(activePlanStep),
        }),
        phase: 'running',
      };
    }
    if (busyLabel?.trim()) {
      return { text: busyLabel.trim(), phase: 'running' };
    }
    return {
      text: describeLiveCardPhase({
        hasThinking: false,
        policy: projectPolicy,
        hasActivePlanStep: Boolean(activePlanStep),
      }),
      phase: 'running',
    };
  }

  if (activePlanStep?.activeSubStep) {
    return {
      text: hasThinking
        ? `Размышление по подшагу: ${activePlanStep.activeSubStep.title}`
        : `Промежуточный шаг по подшагу: ${activePlanStep.activeSubStep.title}`,
      phase: 'done',
    };
  }

  if (activePlanStep) {
    return {
      text: hasThinking
        ? `Размышление по шагу: ${activePlanStep.title}`
        : `Промежуточный шаг по шагу: ${activePlanStep.title}`,
      phase: 'done',
    };
  }

  return {
    text: describeOffPlanDefault({
      phase: 'done',
      hasThinking,
      policy: projectPolicy,
      topic: stableTopic,
      planCompleted,
    }),
    phase: 'done',
  };
}

export function describeStreamingBanner(params: {
  isChatMode: boolean;
  activePlan?: ProjectTaskPlan | null;
  latestMessage?: MessageItem | null;
  busyLabel?: string | null;
  queuePosition?: number;
  taskTopic?: string | null;
  projectPolicy?: AgentPolicy;
}): StreamingBannerContent {
  const {
    isChatMode,
    activePlan,
    latestMessage,
    busyLabel,
    queuePosition = 0,
    taskTopic,
    projectPolicy,
  } = params;

  if (queuePosition > 0) {
    return {
      primary: `Очередь провайдера (позиция #${queuePosition}) — запрос запустится автоматически сразу после освобождения слота`,
      isPlan: false,
      isQueued: true,
    };
  }

  const stableTopic = normalizeStableTopic(taskTopic, 86);

  if (!isChatMode) {
    const activePlanStep = resolveActivePlanStepSummary(activePlan);
    if (activePlanStep) {
      const liveTool = latestMessage?.toolCalls?.find((tc) => tc.status === 'running');
      const hasVisibleText = Boolean(latestMessage?.content && latestMessage.content.trim().length > 0);
      const secondary = activePlanStep.activeSubStep
        ? `↳ Подшаг ${activePlanStep.activeSubStep.index}/${activePlanStep.activeSubStep.total}: ${activePlanStep.activeSubStep.title}`
        : liveTool && hasVisibleText
          ? describeSingleToolCall(liveTool)
          : 'Можно свободно переключаться между чатами и проектами';
      return {
        primary: `План · Шаг ${activePlanStep.stepIndex}/${activePlanStep.totalSteps}: ${activePlanStep.title}`,
        secondary,
        isPlan: true,
      };
    }

    const planCompleted = Boolean(activePlan && activePlan.steps.length > 0 && !activePlanStep);
    const secondaryOffPlan = planCompleted
      ? 'Основной план завершён — можно свободно переключаться между чатами и проектами'
      : 'Вне активного плана — можно свободно переключаться между чатами и проектами';

    if (stableTopic) {
      return {
        primary: `Задача: ${stableTopic}`,
        secondary: secondaryOffPlan,
        isPlan: false,
      };
    }

    if (busyLabel?.trim()) {
      return {
        primary: busyLabel.trim(),
        secondary: secondaryOffPlan,
        isPlan: false,
      };
    }

    return {
      primary: describeOffPlanDefault({
        phase: 'running',
        hasThinking: false,
        policy: projectPolicy,
        topic: null,
        planCompleted,
      }),
      secondary: 'Можно свободно переключаться между чатами и проектами',
      isPlan: false,
    };
  }

  if (stableTopic) {
    return {
      primary: `Запрос: ${stableTopic}`,
      secondary: busyLabel?.trim() || undefined,
      isPlan: false,
    };
  }

  if (busyLabel?.trim()) {
    return {
      primary: busyLabel.trim(),
      isPlan: false,
    };
  }

  return {
    primary: 'Модель формирует ответ…',
    isPlan: false,
  };
}
