import type { AgentPolicy, ProjectTaskPlan, PromptTemplatesConfig } from '../types/mwai';
import { getLocalPlanScopeProgress, summarizePlanProgress } from './agentPlan';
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
  | 'empty_after_tool'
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
  requestModeSwitch?: boolean;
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
      /\b(?:git_[a-z_]+|project_[a-z_]+|plan_[a-z_]+|mcp__[a-z0-9_.-]+|mcp::[a-z0-9_.-]+::[a-z0-9_.:-]+|tool_call|web_search)\b/i.test(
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
  localPlanScopeId?: string | null;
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
    localPlanScopeId,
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

  if (
    nudgesUsed >= maxNudges ||
    (Number.isFinite(maxTotalNudges) && totalNudgesUsed >= maxTotalNudges)
  ) {
    return {
      shouldContinue: false,
      escalatedStop: true,
      issueLabel:
        nudgesUsed >= maxNudges
          ? `пауза супервизора: ${nudgesUsed} шагов подряд без инструментов`
          : `пауза супервизора: исчерпан бюджет подталкиваний (${totalNudgesUsed}/${maxTotalNudges})`,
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
  // In Plan mode, NEVER fire the Build/Auto execution loop on blocked/mutation steps:
  // - If all remaining open steps are `blocked` (e.g. awaiting Build/Auto switch), stop cleanly and request switching mode.
  // - If the last step created or refined the plan, stop cleanly and request switching mode.
  // - Only nudge in Plan mode if the agent has open non-blocked steps after research or left an earlier step stuck in_progress
  //   while closing later steps, and ALWAYS use a Plan-specific prompt (never telling it to execute mutations or suggest manual commands).
  // In Build/Auto mode, strictly scope auto-nudging to the active local plan branch (`localPlanScopeId`)
  // so finishing a sub-plan (e.g. 1.1.1-1.1.3) stops cleanly instead of auto-running sibling stages (1.2, 2.1, ...).
  // Moving across stages is handled separately by `Автопереход` (`scheduleAutonomousPlanContinuation`).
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
  const openTopSteps = plan
    ? plan.steps.filter(
        (s) =>
          s.status === 'pending' ||
          s.status === 'in_progress' ||
          s.status === 'blocked' ||
          s.status === 'manual_review',
      )
    : [];
  const allOpenStepsBlocked =
    openTopSteps.length > 0 && openTopSteps.every((s) => s.status === 'blocked');
  const allOpenStepsManualReview =
    openTopSteps.length > 0 && openTopSteps.every((s) => s.status === 'manual_review');
  const hasLaterDoneWithEarlierOpen = Boolean(
    plan &&
      (() => {
        let seenOpen = false;
        for (const s of plan.steps) {
          if (s.status === 'pending' || s.status === 'in_progress') {
            seenOpen = true;
          } else if (seenOpen && (s.status === 'done' || s.status === 'skipped')) {
            return true;
          }
        }
        return false;
      })(),
  );
  const planModeExplainsModeLimit =
    policy === 'plan' &&
    /(?:режим[аеу]?\s+plan|переключ\w*\s+(?:режим\w*\s+)?(?:в|на)\s+(?:build|auto)|требу(?:ет|ют)\s+режим\w*\s+(?:build|auto)|заблокирован[аыо]?\s+в\s+режиме\s+plan)/i.test(
      trimmed,
    );
  const hasPostPlanWorkInRun = history.length > 0 && !lastStepOnlyEditedPlan;

  if (plan && planSummary.openCount > 0) {
    if (policy === 'plan') {
      if (allOpenStepsManualReview) {
        return { shouldContinue: false };
      }
      if (allOpenStepsBlocked || lastStepOnlyEditedPlan || planModeExplainsModeLimit) {
        return {
          shouldContinue: false,
          requestModeSwitch: true,
        };
      }
      if (hasLaterDoneWithEarlierOpen || (planSummary.done === 0 && hasPostPlanWorkInRun)) {
        const openTitles = openTopSteps
          .slice(0, 4)
          .map((s) => `${s.id} («${s.title}»)`)
          .join(', ');
        return {
          shouldContinue: true,
          guardrail: 'unfinished_plan_guard',
          issueLabel: `финализация плана (${planSummary.done}/${planSummary.total})`,
          summary: `⚙️ Система: В режиме Plan требуется финализировать план (${planSummary.openCount} откр.)`,
          nudgePrompt: `Системный супервизор (PlanGuard · режим PLAN): в плане остались незакрытые шаги: ${openTitles}. В режиме PLAN НЕ пытайся выполнять правки файлов/Git/shell и НЕ предлагай пользователю запускать команды вручную. Если ты завершил исследование — оформи итоговый план будущей работы через plan_create (с "replace": true, если это замена старого/диагностического плана) или обнови текущий план через plan_update_step / plan_add_step / plan_split_step / plan_remove_step, после чего остановись и предложи пользователю переключиться в Build или Auto.`,
        };
      }
      return {
        shouldContinue: false,
        requestModeSwitch: true,
      };
    }

    if (policy === 'watch') {
      return { shouldContinue: false };
    }

    const localScope = getLocalPlanScopeProgress(plan, localPlanScopeId);
    if (localScope && localScope.openCount > 0) {
      // Explicit human verification gate (`manual_review`): stop cleanly and wait for user — never nudge past it.
      if (localScope.allOpenManualReview || localScope.nextOpenIsManualReview) {
        return {
          shouldContinue: false,
        };
      }

      // Build / Auto mode: if all remaining open steps inside this local branch are blocked, allow stopping once the model already explained the blocker
      if (localScope.allOpenBlocked && nudgesUsed >= 1) {
        return {
          shouldContinue: false,
          escalatedStop: true,
        };
      }

      const nudgeCandidates = localScope.openSteps.filter((s) => s.status !== 'manual_review');
      if (nudgeCandidates.length > 0) {
        const openTitles = nudgeCandidates
          .slice(0, 4)
          .map((s) => `${s.id} («${s.title}»)`)
          .join(', ');
        const isNestedBranch = localScope.scopePath.length > 0;
        const issueLabel = isNestedBranch
          ? `незакрытый подплан ${localScope.scopePath} (${localScope.done}/${localScope.total})`
          : `незакрытый план (${localScope.done}/${localScope.total})`;
        const summary = isNestedBranch
          ? `⚙️ Система: В локальном плане ${localScope.scopePath} («${localScope.scopeTitle}») остались незавершённые шаги (${nudgeCandidates.length}) — продолжение работы`
          : `⚙️ Система: В плане остались незавершённые шаги (${nudgeCandidates.length}) — продолжение работы`;
        return {
          shouldContinue: true,
          guardrail: 'unfinished_plan_guard',
          issueLabel,
          summary,
          nudgePrompt: renderPromptTemplate(
            resolvePromptTemplate(promptTemplates, 'planGuardPrompt'),
            { open_steps: openTitles },
          ),
        };
      }
    }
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

export function evaluateChatNoToolResponse(params: {
  visibleText: string;
  rawContent?: string | null;
  reasoning?: string | null;
  hasAnyChatTool: boolean;
  history: SupervisorHistoryEntry[];
  nudgesUsed: number;
  maxNudges?: number;
  promptTemplates?: PromptTemplatesConfig;
}): SupervisorNudgeDecision {
  const {
    visibleText,
    rawContent,
    reasoning,
    hasAnyChatTool,
    history,
    nudgesUsed,
    maxNudges = 3,
    promptTemplates,
  } = params;

  const trimmed = visibleText.trim();

  if (nudgesUsed >= maxNudges) {
    return {
      shouldContinue: false,
      escalatedStop: true,
      issueLabel: `пауза супервизора чата: ${nudgesUsed} попыток без результата`,
    };
  }

  // Guard 1: Reasoning text loop inside <think> without an actionable answer or tool call
  if (detectReasoningTextLoop(reasoning)) {
    return {
      shouldContinue: true,
      guardrail: 'reasoning_loop_detector',
      issueLabel: 'reasoning loop — смена стратегии',
      summary:
        '⚙️ Система: Обнаружено зацикливание рассуждений — запрошено конкретное действие или ответ',
      nudgePrompt: hasAnyChatTool
        ? resolvePromptTemplate(promptTemplates, 'reasoningLoopPrompt')
        : 'Системный супервизор (ReasoningLoopDetector): в рассуждениях обнаружены повторы без прогресса. Прекрати повторять анализ и дай чёткий, прямой ответ на вопрос пользователя по существу.',
    };
  }

  // Guard 2: Unparsed or headless tool markup (only when tools are active in chat)
  if (hasAnyChatTool && hasUnparsedToolMarkup(rawContent)) {
    return {
      shouldContinue: true,
      guardrail: 'unparsed_tool_markup',
      issueLabel: 'неподдерживаемый формат tool_call — повтор',
      summary:
        '⚙️ Система: Обнаружен вызов инструмента в неверной или неполной разметке — запрошен повтор в <tool_call>',
      nudgePrompt:
        'В твоём предыдущем ответе был вызов инструмента в неподдерживаемой или неполной разметке (без открывающего тега или корректного имени) — он НЕ выполнился. Повтори нужный вызов строго в формате <tool_call>{"name": "имя_инструмента", "args": {...}}</tool_call> без других XML-обёрток и префиксов.',
    };
  }

  // Guard 3: Empty answer after tool execution — force synthesis instead of blank turn
  if (history.length > 0 && !trimmed) {
    return {
      shouldContinue: true,
      guardrail: 'empty_after_tool',
      issueLabel: 'пустой ответ после инструмента — повтор',
      summary:
        '⚙️ Система: После вызова инструментов модель вернула пустой ответ — запрошен итог',
      nudgePrompt: hasAnyChatTool
        ? 'Системный супервизор: предыдущий ответ после выполнения инструментов оказался пустым. Если данных недостаточно — вызови следующий нужный <tool_call>; иначе сформулируй точный, понятный ответ пользователю на русском языке на основе уже полученных данных.'
        : 'Системный супервизор: предыдущий ответ оказался пустым. Сформулируй понятный и точный ответ на вопрос пользователя.',
    };
  }

  // Guard 4: Intent Nudge in chat when tools are available (promises action without calling a tool).
  // Skip clarifying questions ending in '?' so normal follow-up questions are never harassed.
  if (
    hasAnyChatTool &&
    ((!trimmed && history.length === 0) ||
      (trimmed.length < 650 && !trimmed.endsWith('?') && INTENT_PROMISE_RE.test(trimmed)))
  ) {
    return {
      shouldContinue: true,
      guardrail: 'intent_nudge',
      issueLabel: 'intent nudge — переход к действию',
      summary:
        '⚙️ Система: Модель пообещала действие без вызова инструмента — запрошено реальное выполнение',
      nudgePrompt: resolvePromptTemplate(promptTemplates, 'intentNudgePrompt'),
    };
  }

  return { shouldContinue: false };
}

/**
 * Decides whether the current assistant message card in Chat mode must be sealed
 * and preserved (with a new assistant card spawned for the next loop step) rather
 * than overwritten in-place.
 *
 * Preserving whenever real visible prose was produced guarantees that intermediate
 * assistant commentary never disappears when an internal guardrail (such as
 * `intent_nudge`, `stream_resume`, `truncated tool call`) or a tool-call step
 * triggers a follow-up turn. Meanwhile, silent tool-call steps with no visible prose
 * remain compactly grouped in a single message card.
 */
export function shouldPreserveChatStepBeforeContinuing(params: {
  visibleText: string;
  toolCallCount?: number;
  hasIssueLabel?: boolean;
}): boolean {
  if (params.visibleText.trim().length > 0) return true;
  if (params.hasIssueLabel && (params.toolCallCount ?? 0) > 0) return true;
  return false;
}
