import type { MessageItem, ProjectTaskPlan, ToolCallTrace } from '../types/mwai';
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
  if (name === 'project_generate_document' || name.startsWith('project_generate_')) {
    return filePath
      ? running
        ? `Модель генерирует файл ${filePath}`
        : `Модель сгенерировала файл ${filePath}`
      : running
        ? 'Модель генерирует файл'
        : 'Модель сгенерировала файл';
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
  if (name.startsWith('git_') || name.startsWith('github_repo_')) {
    return running ? `Модель работает с Git/GitHub (${name})` : `Модель выполнила ${name}`;
  }
  if (name === 'plan_create') {
    return running ? 'Модель составляет пошаговый план задачи' : 'Модель составила пошаговый план задачи';
  }
  if (name === 'plan_update_step' || name === 'plan_split_step' || name === 'plan_add_comment') {
    return running ? 'Модель обновляет прогресс по плану' : 'Модель обновила план задачи';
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
  if (name.startsWith('mcp__')) {
    const shortMcp = name.replace(/^mcp__/, '').replace(/__/g, ' / ');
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

export function describeAgentStepActivity(params: {
  message: MessageItem;
  isStreaming: boolean;
  isLatestMessage: boolean;
  activePlan?: ProjectTaskPlan | null;
  busyLabel?: string | null;
  taskTopic?: string | null;
}): StepActivityDescription | null {
  const { message, isStreaming, isLatestMessage, activePlan, busyLabel, taskTopic } = params;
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
  const stableSubject =
    normalizeStableTopic(activePlanStep?.activeSubStep?.title, 82) ??
    normalizeStableTopic(activePlanStep?.title, 82) ??
    normalizeStableTopic(activePlan?.title, 82) ??
    normalizeStableTopic(taskTopic, 82);
  const hasThinking = Boolean(message.thinking && message.thinking.trim().length > 0);

  if (isLiveCard) {
    if (busyLabel && /очеред/i.test(busyLabel)) {
      return { text: busyLabel, phase: 'running' };
    }
    if (hasThinking) {
      return {
        text: stableSubject
          ? `Модель размышляет: ${stableSubject}`
          : 'Модель размышляет над задачей…',
        phase: 'running',
      };
    }
    if (activePlanStep?.activeSubStep) {
      return {
        text: `Модель работает над подшагом: ${activePlanStep.activeSubStep.title}`,
        phase: 'running',
      };
    }
    if (activePlanStep) {
      return {
        text: `Модель работает над шагом: ${activePlanStep.title}`,
        phase: 'running',
      };
    }
    if (stableSubject) {
      return {
        text: `Модель готовит шаг: ${stableSubject}`,
        phase: 'running',
      };
    }
    if (busyLabel?.trim()) {
      return { text: `Модель: ${busyLabel.trim()}`, phase: 'running' };
    }
    return {
      text: 'Модель изучает контекст и готовит следующий шаг…',
      phase: 'running',
    };
  }

  if (activePlanStep?.activeSubStep) {
    return {
      text: hasThinking
        ? `Размышление по подшагу: ${activePlanStep.activeSubStep.title}`
        : `Служебный шаг по подшагу: ${activePlanStep.activeSubStep.title}`,
      phase: 'done',
    };
  }

  if (activePlanStep) {
    return {
      text: hasThinking
        ? `Размышление по шагу: ${activePlanStep.title}`
        : `Служебный шаг по шагу: ${activePlanStep.title}`,
      phase: 'done',
    };
  }

  if (hasThinking) {
    return {
      text: stableSubject
        ? `Размышление модели: ${stableSubject}`
        : 'Модель завершила размышление (раскройте блок размышлений для подробностей).',
      phase: 'done',
    };
  }

  return {
    text: 'Служебный шаг модели завершён (раскройте детали при наличии).',
    phase: 'done',
  };
}

export function describeStreamingBanner(params: {
  isChatMode: boolean;
  activePlan?: ProjectTaskPlan | null;
  latestMessage?: MessageItem | null;
  busyLabel?: string | null;
  queuePosition?: number;
}): StreamingBannerContent {
  const { isChatMode, activePlan, latestMessage, busyLabel, queuePosition = 0 } = params;

  if (queuePosition > 0) {
    return {
      primary: `Очередь провайдера (позиция #${queuePosition}) — запрос запустится автоматически сразу после освобождения слота`,
      isPlan: false,
      isQueued: true,
    };
  }

  if (!isChatMode) {
    const activePlanStep = resolveActivePlanStepSummary(activePlan);
    if (activePlanStep) {
      const liveTool = latestMessage?.toolCalls?.find((tc) => tc.status === 'running');
      const secondary = activePlanStep.activeSubStep
        ? `↳ Подшаг ${activePlanStep.activeSubStep.index}/${activePlanStep.activeSubStep.total}: ${activePlanStep.activeSubStep.title}`
        : liveTool
          ? describeSingleToolCall(liveTool)
          : undefined;
      return {
        primary: `План · Шаг ${activePlanStep.stepIndex}/${activePlanStep.totalSteps}: ${activePlanStep.title}`,
        secondary,
        isPlan: true,
      };
    }

    if (latestMessage && latestMessage.role === 'assistant') {
      const liveActivity = describeAgentStepActivity({
        message: latestMessage,
        isStreaming: true,
        isLatestMessage: true,
        activePlan,
        busyLabel,
      });
      if (liveActivity) {
        return {
          primary: liveActivity.text,
          isPlan: false,
        };
      }
    }
  }

  if (busyLabel?.trim()) {
    return {
      primary: busyLabel.trim(),
      isPlan: false,
    };
  }

  return {
    primary: isChatMode
      ? 'Модель формирует ответ…'
      : 'Агент выполняет задачу — можно свободно переключаться между чатами и проектами.',
    isPlan: false,
  };
}
