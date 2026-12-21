import type { AgentPolicy, ProjectTaskPlan } from '../types/mwai';
import { summarizePlanProgress } from './agentPlan';

export type GuardrailId =
  | 'truncated_tool_call'
  | 'intent_nudge'
  | 'unfinished_plan_guard'
  | 'self_check_guard'
  | 'hallucination_guard'
  | 'reasoning_loop_detector'
  | 'stream_error_retry';

export interface SupervisorHistoryEntry {
  stepNumber: number;
  toolSignatures: string[];
  hadMutatingFileEdit: boolean;
  hadVerificationCommand: boolean;
  hadError: boolean;
  errorSignature?: string;
}

export interface SupervisorNudgeDecision {
  shouldContinue: boolean;
  guardrail?: GuardrailId;
  issueLabel?: string;
  summary?: string;
  nudgePrompt?: string;
  escalatedStop?: boolean;
}

const INTENT_PROMISE_RE =
  /(?:сейчас|далее|теперь|приступаю|начну с|прочитаю|проверю|исправлю|обновлю|создам|запущу|открою|изучу|let me|i will now|next i'll|i'll check|going to inspect)/i;

const CLAIMED_MUTATION_RE =
  /(?:файл[а-я]*\s+(?:изменён|обновлён|исправлен|создан|перезаписан)|внёс\s+правки|изменения\s+внесены|коммит\s+создан|релиз\s+отправлен|пуш\s+выполнен|updated the file|fixed the bug in)/i;

const VERIFICATION_CMD_RE =
  /\b(test|check|build|lint|clippy|pytest|vitest|jest|tsc|cargo|npm|pnpm|yarn|flutter\s+test|flutter\s+analyze|go\s+test|dotnet\s+test)\b/i;

export function buildToolCallSignature(name: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) {
    normalized[k] = args[k];
  }
  return `${name.trim()}:${JSON.stringify(normalized).slice(0, 260)}`;
}

export function isVerificationToolCall(name: string, args: Record<string, unknown>): boolean {
  if (name === 'project_run_command') {
    const cmd = String(args.command ?? args.cmd ?? args.script ?? '');
    return VERIFICATION_CMD_RE.test(cmd);
  }
  return false;
}

export function detectRepeatedToolLoop(
  history: SupervisorHistoryEntry[],
  currentSignatures: string[],
  currentErrorSig?: string,
): { isLoop: boolean; reason: string } {
  if (currentSignatures.length === 0) {
    return { isLoop: false, reason: '' };
  }
  const currentKey = currentSignatures.join(' | ');
  let identicalCount = 0;
  for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
    if (history[i].toolSignatures.join(' | ') === currentKey) {
      identicalCount += 1;
    }
  }
  if (identicalCount >= 2) {
    return {
      isLoop: true,
      reason: `Повторение одного и того же набора инструментов (${currentSignatures[0].split(':')[0]}) 3 раза подряд`,
    };
  }

  if (currentErrorSig) {
    let sameErr = 0;
    for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
      if (history[i].hadError && history[i].errorSignature === currentErrorSig) {
        sameErr += 1;
      }
    }
    if (sameErr >= 2) {
      return {
        isLoop: true,
        reason: `Одна и та же ошибка повторяется 3 шага подряд (${currentErrorSig.slice(0, 90)})`,
      };
    }
  }

  return { isLoop: false, reason: '' };
}

export function detectReasoningTextLoop(reasoning?: string | null): boolean {
  if (!reasoning || reasoning.length < 400) return false;
  const lines = reasoning
    .split(/\n+/)
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l.length > 28);
  if (lines.length < 6) return false;
  const freq = new Map<string, number>();
  for (const line of lines) {
    const count = (freq.get(line) ?? 0) + 1;
    if (count >= 4) return true;
    freq.set(line, count);
  }
  return false;
}

export interface StreamCompletenessDecision {
  isIncomplete: boolean;
  reason?: 'length' | 'stream_eof' | 'unclosed_think' | 'mid_word_cutoff';
  summary?: string;
  nudgePrompt?: string;
}

export function evaluateStreamCompleteness(params: {
  content: string;
  reasoning?: string | null;
  finishReason?: string | null;
  hasToolCalls: boolean;
}): StreamCompletenessDecision {
  if (params.hasToolCalls) {
    return { isIncomplete: false };
  }
  const fr = (params.finishReason ?? '').trim().toLowerCase();
  const trimmed = params.content.trim();

  if (fr === 'length' || fr === 'max_tokens') {
    return {
      isIncomplete: true,
      reason: 'length',
      summary: '⚙️ Система: Ответ модели оборвался по лимиту max_tokens — запрошено продолжение',
      nudgePrompt:
        'Системный супервизор (StreamContinuation): твой предыдущий вывод оборвался по лимиту токенов. Продолжи строго с места обрыва, заверши мысль или вызови нужный <tool_call>.',
    };
  }

  if (fr === 'stream_eof') {
    return {
      isIncomplete: true,
      reason: 'stream_eof',
      summary: '⚙️ Система: Поток LLM оборвался без завершающего маркера — запрошено продолжение',
      nudgePrompt:
        'Системный супервизор (StreamContinuation): поток ответа внезапно прервался на сервере модели. Продолжи строго с места обрыва и выполни следующий шаг через <tool_call>.',
    };
  }

  if (/<think>/i.test(trimmed) && !/<\/think>/i.test(trimmed)) {
    return {
      isIncomplete: true,
      reason: 'unclosed_think',
      summary: '⚙️ Система: Блок рассуждений <think> не был закрыт — запрошено завершение шага',
      nudgePrompt:
        'Системный супервизор (StreamContinuation): блок размышлений не завершился действием. Закрой рассуждения и сразу выполни следующий шаг через <tool_call>.',
    };
  }

  // If no explicit stop/end_turn reason was reported and output ends mid-word / mid-phrase
  const isCleanStopReason = fr === 'stop' || fr === 'end_turn' || fr === 'stop_sequence';
  if (!isCleanStopReason && trimmed.length >= 12) {
    const endsWithPunctuation = /[.!?…)"'»\]`*}>:;\n]$/.test(trimmed);
    const endsWithAlphaOrComma = /[а-яёa-z0-9,\-—–(«\[]$/i.test(trimmed);
    if (!endsWithPunctuation && endsWithAlphaOrComma) {
      return {
        isIncomplete: true,
        reason: 'mid_word_cutoff',
        summary: '⚙️ Система: Обнаружен обрыв ответа на полуслове — запрошено продолжение',
        nudgePrompt:
          'Системный супервизор (StreamContinuation): ответ оборвался на полуслове без завершающей пунктуации или вызова инструмента. Продолжи ровно с места обрыва и вызови нужный <tool_call>.',
      };
    }
  }

  return { isIncomplete: false };
}

export function evaluateNoToolResponse(params: {
  visibleText: string;
  reasoning?: string | null;
  policy: AgentPolicy;
  plan?: ProjectTaskPlan | null;
  history: SupervisorHistoryEntry[];
  allowLocalShellTool: boolean;
  nudgesUsed: number;
  maxNudges?: number;
  totalNudgesUsed?: number;
  maxTotalNudges?: number;
}): SupervisorNudgeDecision {
  const {
    visibleText,
    reasoning,
    policy,
    plan,
    history,
    allowLocalShellTool,
    nudgesUsed,
    maxNudges = 6,
    totalNudgesUsed = 0,
    maxTotalNudges = 24,
  } = params;

  const trimmed = visibleText.trim();
  const anyMutatingEdit = history.some((h) => h.hadMutatingFileEdit);
  const anyVerification = history.some((h) => h.hadVerificationCommand);
  const planSummary = summarizePlanProgress(plan);

  if (nudgesUsed >= maxNudges || totalNudgesUsed >= maxTotalNudges) {
    return {
      shouldContinue: false,
      escalatedStop: true,
    };
  }

  // Guardrail #5: Reasoning text loop without actionable output
  if (detectReasoningTextLoop(reasoning)) {
    return {
      shouldContinue: true,
      guardrail: 'reasoning_loop_detector',
      issueLabel: 'reasoning loop — смена стратегии',
      summary: '⚙️ Система: Обнаружено зацикливание рассуждений — запрошен конкретный следующий шаг',
      nudgePrompt:
        'Системный супервизор (ReasoningLoopDetector): в рассуждениях обнаружены повторы без прогресса. Прекрати повторять анализ, выбери один конкретный минимальный инструмент (<tool_call>) или обнови план с новой стратегией.',
    };
  }

  // Guardrail #3: Hallucination guard — claims file edits when no mutating tool succeeded
  if (policy !== 'plan' && !anyMutatingEdit && CLAIMED_MUTATION_RE.test(trimmed)) {
    return {
      shouldContinue: true,
      guardrail: 'hallucination_guard',
      issueLabel: 'hallucination guard — правки не применены',
      summary: '⚙️ Система: Заявлены изменения файлов, но ни один инструмент записи не вызывался',
      nudgePrompt:
        'Системный супервизор (HallucinationGuard): ты сообщил об изменениях/коммите, но в этом прогоне не было выполнено ни одного успешного инструмента редактирования или Git-записи. Немедленно примени правки реально через <tool_call> (project_edit_file / project_multi_edit / project_write_file).',
    };
  }

  // Guardrail #2: Intent Nudge — promises action without calling a tool
  if (
    (!trimmed && history.length === 0) ||
    (trimmed.length < 650 && INTENT_PROMISE_RE.test(trimmed))
  ) {
    return {
      shouldContinue: true,
      guardrail: 'intent_nudge',
      issueLabel: 'intent nudge — переход к действию',
      summary: '⚙️ Система: Обнаружено намерение без вызова инструмента — агент возвращён к выполнению',
      nudgePrompt:
        'Системный супервизор (IntentNudge): ты описал намерение, но не вызвал ни одного инструмента. Немедленно выполни нужное действие через <tool_call>{"name": "...", "args": {...}}</tool_call> и доведи задачу до конца.',
    };
  }

  // Guardrail #2b: Unfinished Plan Guard — active task plan still has open steps
  if (policy !== 'plan' && plan && planSummary.openCount > 0) {
    const openTitles = plan.steps
      .filter((s) => s.status === 'pending' || s.status === 'in_progress' || s.status === 'blocked')
      .slice(0, 4)
      .map((s) => `${s.id} («${s.title}»)`)
      .join(', ');
    return {
      shouldContinue: true,
      guardrail: 'unfinished_plan_guard',
      issueLabel: `незакрытый план (${planSummary.done}/${planSummary.total})`,
      summary: `⚙️ Система: В плане остались незавершённые шаги (${planSummary.openCount}) — продолжение работы`,
      nudgePrompt: `Системный супервизор (PlanGuard): задача ещё не завершена — в плане остались открытые шаги: ${openTitles}. Продолжай выполнение через <tool_call>, либо отметь выполненные шаги через plan_update_step (done/skipped) перед финальным отчётом.`,
    };
  }

  // Guardrail #4: Self-Check Guard — edited code without running verification when shell is enabled
  if (policy !== 'plan' && allowLocalShellTool && anyMutatingEdit && !anyVerification) {
    return {
      shouldContinue: true,
      guardrail: 'self_check_guard',
      issueLabel: 'self-check — требуется проверка сборкой/тестами',
      summary: '⚙️ Система: Внесены правки кода без проверки — запрошен прогон тестов/сборки',
      nudgePrompt:
        'Системный супервизор (SelfCheckGuard): файлы проекта были изменены, но проверка (сборка, линтер или тесты) ещё не запускалась. Запусти подходящую команду проверки через project_run_command (и проверь git_status), убедись в отсутствии ошибок и только затем заверши задачу.',
    };
  }

  return { shouldContinue: false };
}

export function isRetryableStreamError(errorMessage?: string | null): boolean {
  if (!errorMessage) return false;
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('обрыв sse') ||
    lower.includes('connection reset') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('overloaded')
  );
}

export function computeRetryDelayMs(attempt: number): number {
  const clamped = Math.max(1, Math.min(4, attempt));
  return clamped * 1200;
}
