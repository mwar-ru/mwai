import type { AgentPolicy, ProjectTaskPlan, PromptTemplatesConfig } from '../types/mwai';
import { summarizePlanProgress } from './agentPlan';
import { stripThinkBlocks } from './parser';
import { renderPromptTemplate, resolvePromptTemplate } from './promptMemory';

export type GuardrailId =
  | 'truncated_tool_call'
  | 'unparsed_tool_markup'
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
  /(?:сейчас|далее|теперь|приступаю|начну с|прочитаю|проверю|исправлю|обновлю|создам|запущу|открою|изучу|let me|i will now|next i'll|i'll check|going to inspect)|(?:^|[\s.,;:!?—–(«\[])(?:читаю|проверяю|изучаю|смотрю|открываю|ищу|запускаю|исправляю|обновлю|обновляю|создаю|выполняю|продолжаю|перехожу|закрываю|фиксирую|завершаю|отмечаю|добавляю|добираю|дополняю|записываю|составляю|reading|checking|inspecting|searching|opening|running|updating|editing|analyzing|closing|finalizing|recording|marking)(?=$|[\s.,;:!?—–)»\]])/i;

const UNPARSED_TOOL_MARKUP_RE =
  /(?:<(?:[a-z][a-z0-9_-]*:)?(?:function_calls|function_call|tool_call|mcp_call|api_call|invoke|function\s*=)\b|<(?:[a-z][a-z0-9_-]*:)?parameter(?:\s*=|\s+name\s*=)|<\/(?:[a-z][a-z0-9_-]*:)?(?:function_calls|function_call|tool_call|mcp_call|api_call|invoke|function|parameter)>|\[(?:tool_call|mcp_call)\])/i;

export function hasUnparsedToolMarkup(rawContent?: string | null): boolean {
  if (!rawContent) return false;
  const withoutCode = stripThinkBlocks(rawContent)
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]+`/g, '');
  return UNPARSED_TOOL_MARKUP_RE.test(withoutCode);
}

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
  promptTemplates?: PromptTemplatesConfig;
}): StreamCompletenessDecision {
  if (params.hasToolCalls) {
    return { isIncomplete: false };
  }
  const fr = (params.finishReason ?? '').trim().toLowerCase();
  const trimmed = params.content.trim();
  const buildContinuation = (reasonDetail: string) =>
    renderPromptTemplate(
      resolvePromptTemplate(params.promptTemplates, 'streamContinuationPrompt'),
      { reason_detail: reasonDetail },
    );

  if (fr === 'length' || fr === 'max_tokens') {
    return {
      isIncomplete: true,
      reason: 'length',
      summary: '⚙️ Система: Ответ модели оборвался по лимиту max_tokens — запрошено продолжение',
      nudgePrompt: buildContinuation('твой предыдущий вывод оборвался по лимиту токенов'),
    };
  }

  if (fr === 'stream_eof') {
    return {
      isIncomplete: true,
      reason: 'stream_eof',
      summary: '⚙️ Система: Поток LLM оборвался без завершающего маркера — запрошено продолжение',
      nudgePrompt: buildContinuation('поток ответа внезапно прервался на сервере модели'),
    };
  }

  if (/<think>/i.test(trimmed) && !/<\/think>/i.test(trimmed)) {
    return {
      isIncomplete: true,
      reason: 'unclosed_think',
      summary: '⚙️ Система: Блок рассуждений <think> не был закрыт — запрошено завершение шага',
      nudgePrompt: buildContinuation('блок размышлений не завершился действием — закрой рассуждения'),
    };
  }

  // Detect mid-word / mid-phrase cutoff when finish_reason is missing/unknown OR when
  // a model (e.g. glimmer15 on llama.cpp) stops abruptly mid-sentence right before tool calling.
  const isCleanStopReason = fr === 'stop' || fr === 'end_turn' || fr === 'stop_sequence';
  const endsWithPunctuation = /[.!?…)"'»\]`*}>:;|\n]$/.test(trimmed);
  const endsWithAlphaOrComma = /[а-яёa-z0-9,\-—–(«\[]$/i.test(trimmed);
  const lastLine = trimmed.split('\n').pop()?.trim() ?? '';
  const looksLikeHeadingOrList = /^(?:#{1,6}\s|[-*+]\s|\d+\.\s|\|)/.test(lastLine);
  const reasoningMentionsTool = Boolean(
    params.reasoning &&
      /\b(?:git_[a-z_]+|project_[a-z_]+|plan_[a-z_]+|mcp__[a-z0-9_.-]+|tool_call|web_search)\b/i.test(
        params.reasoning,
      ),
  );
  const looksAbruptDespiteStop =
    isCleanStopReason &&
    trimmed.length >= 24 &&
    !looksLikeHeadingOrList &&
    (INTENT_PROMISE_RE.test(trimmed) || reasoningMentionsTool);

  if ((!isCleanStopReason && trimmed.length >= 12) || looksAbruptDespiteStop) {
    if (!endsWithPunctuation && endsWithAlphaOrComma) {
      return {
        isIncomplete: true,
        reason: 'mid_word_cutoff',
        summary: '⚙️ Система: Обнаружен обрыв ответа на полуслове — запрошено продолжение',
        nudgePrompt: buildContinuation(
          'ответ оборвался на полуслове без завершающей пунктуации или вызова инструмента',
        ),
      };
    }
  }

  return { isIncomplete: false };
}

export function evaluateNoToolResponse(params: {
  visibleText: string;
  rawContent?: string | null;
  reasoning?: string | null;
  policy: AgentPolicy;
  plan?: ProjectTaskPlan | null;
  history: SupervisorHistoryEntry[];
  allowLocalShellTool: boolean;
  nudgesUsed: number;
  maxNudges?: number;
  totalNudgesUsed?: number;
  maxTotalNudges?: number;
  promptTemplates?: PromptTemplatesConfig;
}): SupervisorNudgeDecision {
  const {
    visibleText,
    rawContent,
    reasoning,
    policy,
    plan,
    history,
    allowLocalShellTool,
    nudgesUsed,
    maxNudges = 6,
    totalNudgesUsed = 0,
    maxTotalNudges = 24,
    promptTemplates,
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
      nudgePrompt: resolvePromptTemplate(promptTemplates, 'reasoningLoopPrompt'),
    };
  }

  // Guardrail #3: Hallucination guard — claims file edits when no mutating tool succeeded
  if (policy !== 'plan' && !anyMutatingEdit && CLAIMED_MUTATION_RE.test(trimmed)) {
    return {
      shouldContinue: true,
      guardrail: 'hallucination_guard',
      issueLabel: 'hallucination guard — правки не применены',
      summary: '⚙️ Система: Заявлены изменения файлов, но ни один инструмент записи не вызывался',
      nudgePrompt: resolvePromptTemplate(promptTemplates, 'hallucinationGuardPrompt'),
    };
  }

  // Guardrail #1b: Unparsed tool-call markup — model emitted tool XML/BBCode in an unknown or headless format
  if (hasUnparsedToolMarkup(rawContent)) {
    return {
      shouldContinue: true,
      guardrail: 'unparsed_tool_markup',
      issueLabel: 'неподдерживаемый формат tool_call — повтор',
      summary:
        '⚙️ Система: Обнаружен вызов инструмента в неподдерживаемой или неполной разметке — запрошен повтор в <tool_call>',
      nudgePrompt:
        'В твоём предыдущем ответе был вызов инструмента в неподдерживаемой или неполной разметке (без открывающего тега или имени инструмента) — он НЕ выполнился. Повтори нужный вызов строго в формате <tool_call>{"name": "имя_инструмента", "args": {...}}</tool_call> без других XML-обёрток и префиксов.',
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
      nudgePrompt: resolvePromptTemplate(promptTemplates, 'intentNudgePrompt'),
    };
  }

  // Guardrail #2b: Unfinished Plan Guard — active task plan still has open steps.
  // In Plan mode, enforce when the agent either already started closing steps (done > 0)
  // OR executed investigation/work tools after creating/refining the plan, while still allowing
  // freshly proposed or freshly refined plans (empty history or last step was solely plan editing).
  const lastHistoryEntry = history.length > 0 ? history[history.length - 1] : null;
  const lastStepOnlyEditedPlan = Boolean(
    lastHistoryEntry &&
      lastHistoryEntry.toolSignatures.length > 0 &&
      lastHistoryEntry.toolSignatures.every(
        (sig) =>
          sig.startsWith('plan_create:') ||
          sig.startsWith('plan_add_step:') ||
          sig.startsWith('plan_update_step:') ||
          sig.startsWith('plan_split_step:') ||
          sig.startsWith('plan_remove_step:'),
      ),
  );
  const hasPostPlanWorkInRun = history.length > 0 && !lastStepOnlyEditedPlan;
  if (
    plan &&
    planSummary.openCount > 0 &&
    (policy !== 'plan' || planSummary.done > 0 || hasPostPlanWorkInRun)
  ) {
    const openTitles = plan.steps
      .filter((s) => s.status === 'pending' || s.status === 'in_progress' || s.status === 'blocked')
      .slice(0, 4)
      .map((s) => `${s.id} («${s.title}»)`)
      .join(', ');
    const nudgePrompt =
      policy === 'plan' && planSummary.done === 0
        ? `Системный супервизор (PlanGuard): в режиме PLAN в плане остались незакрытые шаги: ${openTitles}. Если ты дополняешь уже готовый план по правкам пользователя — примени изменения через plan_update_step / plan_add_step / plan_split_step / plan_remove_step (не перезаписывая существующий план целиком). Если же это был временный план исследования — замени его через plan_create (с "replace": true) на итоговый план работы, либо отметь выполненные шаги через plan_update_step (done/skipped).`
        : renderPromptTemplate(
            resolvePromptTemplate(promptTemplates, 'planGuardPrompt'),
            { open_steps: openTitles },
          );
    return {
      shouldContinue: true,
      guardrail: 'unfinished_plan_guard',
      issueLabel: `незакрытый план (${planSummary.done}/${planSummary.total})`,
      summary: `⚙️ Система: В плане остались незавершённые шаги (${planSummary.openCount}) — продолжение работы`,
      nudgePrompt,
    };
  }

  // Guardrail #4: Self-Check Guard — edited code without running verification when shell is enabled
  if (policy !== 'plan' && allowLocalShellTool && anyMutatingEdit && !anyVerification) {
    return {
      shouldContinue: true,
      guardrail: 'self_check_guard',
      issueLabel: 'self-check — требуется проверка сборкой/тестами',
      summary: '⚙️ Система: Внесены правки кода без проверки — запрошен прогон тестов/сборки',
      nudgePrompt: resolvePromptTemplate(promptTemplates, 'selfCheckGuardPrompt'),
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
