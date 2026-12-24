import type { MessageItem, ProjectTaskPlan } from '../types/mwai';
import { formatPlanForPrompt } from './agentPlan';

export interface CompactionStats {
  beforeMessages: number;
  afterInContext: number;
  prunedToolOutputs: number;
  summarizedMessages: number;
  estimatedTokensBefore: number;
  estimatedTokensAfter: number;
}

export interface CompactionResult {
  messages: MessageItem[];
  summaryMessage?: MessageItem;
  stats: CompactionStats;
}

export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.4));
}

export function estimateContextTokens(messages: MessageItem[], extraSystemChars = 0): number {
  let total = Math.ceil(extraSystemChars / 3.4);
  for (const m of messages) {
    if (!m.inContext && !m.temporaryContext) continue;
    total += estimateTextTokens(m.content);
    if (m.thinking) {
      total += Math.round(estimateTextTokens(m.thinking) * 0.4);
    }
    if (m.toolCalls?.length) {
      for (const tc of m.toolCalls) {
        total += estimateTextTokens(tc.summary);
        const detailChars = (tc.argsText?.length ?? tc.argsPreview.length) + (tc.outputText?.length ?? 0);
        if (detailChars > 0) {
          total += Math.min(2200, Math.ceil(detailChars / 3.4));
        }
      }
    }
  }
  return total;
}

export function estimateConversationTokens(
  conversation: Array<{ role: string; content: string }>,
): number {
  let total = 0;
  for (const entry of conversation) {
    total += estimateTextTokens(entry.content) + 8;
  }
  return total;
}

export function estimateApiAnchoredContextTokens(
  messages: MessageItem[],
  extraSystemChars = 2500,
): number {
  const inContextMessages = messages.filter((m) => m.inContext || m.temporaryContext);
  const estimated = estimateContextTokens(messages, extraSystemChars);

  let lastCompactIdx = -1;
  for (let i = inContextMessages.length - 1; i >= 0; i--) {
    const m = inContextMessages[i];
    if (m.id.startsWith('compact-') || m.stepIssueLabel?.startsWith('компактификация:')) {
      lastCompactIdx = i;
      break;
    }
  }

  let lastApiIdx = -1;
  for (let i = inContextMessages.length - 1; i > lastCompactIdx; i--) {
    const m = inContextMessages[i];
    if (m.role === 'assistant' && typeof m.usage?.inputTokens === 'number' && m.usage.inputTokens > 0) {
      lastApiIdx = i;
      break;
    }
  }

  if (lastApiIdx === -1) return estimated;
  const anchor = inContextMessages[lastApiIdx];
  const basePrompt = anchor.usage?.inputTokens ?? 0;
  const anchorOut = anchor.usage?.outputTokens ?? estimateTextTokens(anchor.content);
  const tail = inContextMessages.slice(lastApiIdx + 1);
  const tailDelta = estimateContextTokens(tail, 0);
  return Math.max(estimated, basePrompt + anchorOut + tailDelta);
}

export function shouldTriggerAutoCompact(params: {
  messages: MessageItem[];
  contextLength: number;
  thresholdPct?: number;
  extraSystemChars?: number;
  observedPromptTokens?: number;
  conversationTokensEstimate?: number;
}): boolean {
  const ctxLimit = Math.max(2048, params.contextLength || 32768);
  const pct = Math.max(50, Math.min(95, params.thresholdPct ?? 78));
  const thresholdTokens = Math.round((ctxLimit * pct) / 100);
  const extraChars = params.extraSystemChars ?? 2500;
  const estimated = estimateContextTokens(params.messages, extraChars);
  const apiAnchored = estimateApiAnchoredContextTokens(params.messages, extraChars);
  const observed = Math.max(0, params.observedPromptTokens ?? 0);
  const convEst = Math.max(0, params.conversationTokensEstimate ?? 0);
  const used = Math.max(estimated, apiAnchored, observed, convEst);
  const activeCount = params.messages.filter((m) => m.inContext || m.temporaryContext).length;
  const hasRealTelemetryOver = apiAnchored >= thresholdTokens || observed >= thresholdTokens || convEst >= thresholdTokens;
  const minMessages = hasRealTelemetryOver ? 3 : 6;
  return activeCount >= minMessages && used >= thresholdTokens;
}

export function extractCompactionCandidates(
  messages: MessageItem[],
  keepRecent = 6,
): { older: MessageItem[]; kept: MessageItem[] } {
  const safeKeep = Math.max(2, Math.min(16, keepRecent));
  const inContext = messages.filter((m) => m.inContext || m.temporaryContext);
  if (inContext.length <= safeKeep) {
    return { older: [], kept: inContext };
  }
  const cutoff = inContext.length - safeKeep;
  return {
    older: inContext.slice(0, cutoff),
    kept: inContext.slice(cutoff),
  };
}

export function buildCompactionSummaryPrompt(
  olderMessages: MessageItem[],
  plan?: ProjectTaskPlan | null,
): string {
  const transcript = olderMessages
    .slice(-24)
    .map((m) => {
      const roleLabel = m.role === 'user' ? 'Пользователь' : 'Агент';
      const content = m.content.trim().slice(0, 600);
      const tools = m.toolCalls?.length
        ? `\nИнструменты: ${m.toolCalls
            .slice(0, 8)
            .map((tc) => `${tc.toolName}(${tc.status}): ${tc.summary.slice(0, 100)}`)
            .join('; ')}`
        : '';
      return `[${roleLabel}]: ${content}${tools}`;
    })
    .join('\n\n');

  const planBlock = plan ? `\n\nАктуальный план задачи:\n${formatPlanForPrompt(plan)}` : '';

  return [
    'Сожми приведённый фрагмент рабочей сессии в краткий структурированный чекпоинт на русском языке.',
    'Сохрани только ключевые факты: (1) цели пользователя, (2) изменённые/проверенные файлы, (3) важные решения, ошибки и результаты проверок, (4) что осталось сделать.',
    'Не добавляй лишних вступлений, воды и сырых логов. Уложись в 12–18 строк markdown.',
    planBlock,
    '\nФрагмент истории:\n' + transcript,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 3-stage deterministic + optional LLM summary context compaction:
 * Stage 1: Prune verbose old tool outputs and intermediate system triggers.
 * Stage 2: Distill older resolved messages into a compact structured checkpoint summary.
 * Stage 3: Pin active Task Plan anchor + last `keepRecent` messages in context.
 */
export function runThreeStageCompaction(params: {
  messages: MessageItem[];
  keepRecent?: number;
  plan?: ProjectTaskPlan | null;
  llmSummaryText?: string;
  nowTime?: string;
}): CompactionResult {
  const { messages, plan, llmSummaryText } = params;
  const keepRecent = Math.max(2, Math.min(16, params.keepRecent ?? 6));
  const nowTime = params.nowTime ?? new Date().toISOString();
  const estimatedTokensBefore = estimateContextTokens(messages);

  const inContextIndices = messages
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.inContext || m.temporaryContext);

  if (inContextIndices.length <= keepRecent) {
    return {
      messages,
      stats: {
        beforeMessages: inContextIndices.length,
        afterInContext: inContextIndices.length,
        prunedToolOutputs: 0,
        summarizedMessages: 0,
        estimatedTokensBefore,
        estimatedTokensAfter: estimatedTokensBefore,
      },
    };
  }

  const cutoffPos = inContextIndices.length - keepRecent;
  const olderEntries = inContextIndices.slice(0, cutoffPos);
  const olderIndexSet = new Set(olderEntries.map((e) => e.i));

  let prunedToolOutputs = 0;
  const touchedFiles = new Set<string>();
  const modifiedFiles = new Set<string>();
  const errorOutcomes: string[] = [];
  const keyUserGoals: string[] = [];
  const toolOutcomes: string[] = [];

  for (const { m } of olderEntries) {
    if (m.role === 'user' && !m.isSystemTrigger && m.content.trim()) {
      keyUserGoals.push(m.content.trim().slice(0, 180));
    }
    if (m.toolCalls?.length) {
      for (const tc of m.toolCalls) {
        if (tc.outputText && tc.outputText.length > 400) {
          prunedToolOutputs += 1;
        }
        const pathMatch = (tc.argsText || tc.argsPreview).match(/"path"\s*:\s*"([^"]+)"/);
        if (pathMatch?.[1]) {
          touchedFiles.add(pathMatch[1]);
          if (
            tc.status === 'ok' &&
            /^(?:project_write_file|project_edit_file|project_multi_edit|project_delete_file|project_generate_)/.test(
              tc.toolName,
            )
          ) {
            modifiedFiles.add(pathMatch[1]);
          }
        }
        if (tc.status === 'error' && errorOutcomes.length < 6) {
          errorOutcomes.push(`${tc.toolName}: ${tc.summary.slice(0, 120)}`);
        }
        if (toolOutcomes.length < 14) {
          toolOutcomes.push(`${tc.toolName} (${tc.status}): ${tc.summary.slice(0, 110)}`);
        }
      }
    }
  }

  // Stage 1 + Stage 2: mark older turns out of context and build compact engineering checkpoint
  const trimmedLlm = llmSummaryText?.trim();
  const planAnchor = plan ? `\n\n**Закреплённый якорь плана (этап 3):**\n${formatPlanForPrompt(plan)}` : '';
  const distilledBody = trimmedLlm
    ? [
        trimmedLlm.startsWith('###')
          ? trimmedLlm
          : `### ИИ-сводка 3-этапной компактификации\n\n${trimmedLlm}`,
        modifiedFiles.size > 0 && !/изменённые файлы/i.test(trimmedLlm)
          ? `**Изменённые файлы (${modifiedFiles.size}):** ${Array.from(modifiedFiles).slice(0, 16).map((f) => `\`${f}\``).join(', ')}`
          : null,
        errorOutcomes.length > 0 && !/ошибки/i.test(trimmedLlm)
          ? `**Ошибки / проверки для контроля:**\n${errorOutcomes.map((e) => `- ${e}`).join('\n')}`
          : null,
        plan && !/якорь плана/i.test(trimmedLlm) ? planAnchor.trim() : null,
      ]
        .filter(Boolean)
        .join('\n\n')
    : [
        '### Сводка 3-этапной компактификации контекста',
        keyUserGoals.length > 0
          ? `**Задачи пользователя:**\n${keyUserGoals.slice(-4).map((g) => `- ${g}`).join('\n')}`
          : null,
        modifiedFiles.size > 0
          ? `**Изменённые файлы (${modifiedFiles.size}):** ${Array.from(modifiedFiles).slice(0, 16).map((f) => `\`${f}\``).join(', ')}`
          : null,
        touchedFiles.size > 0
          ? `**Затронутые файлы (${touchedFiles.size}):** ${Array.from(touchedFiles).slice(0, 20).map((f) => `\`${f}\``).join(', ')}`
          : null,
        errorOutcomes.length > 0
          ? `**Ошибки / проверки для контроля:**\n${errorOutcomes.map((e) => `- ${e}`).join('\n')}`
          : null,
        toolOutcomes.length > 0
          ? `**Выполненные действия (${olderEntries.length} сообщ. сжато, обрезано длинных выводов: ${prunedToolOutputs}):**\n${toolOutcomes.slice(-8).map((t) => `- ${t}`).join('\n')}`
          : `**Сжато ранних сообщений:** ${olderEntries.length}`,
        plan ? `**Закреплённый якорь плана (этап 3):**\n${formatPlanForPrompt(plan)}` : null,
      ]
        .filter(Boolean)
        .join('\n\n');

  const summaryMessage: MessageItem = {
    id: `compact-${Date.now()}`,
    role: 'assistant',
    content: distilledBody,
    createdAt: nowTime,
    inContext: true,
    temporaryContext: false,
    stepIssueLabel: `компактификация: сжато ${olderEntries.length} сообщ.`,
  };

  const nextMessages: MessageItem[] = [];
  let insertedSummary = false;
  const firstKeptIdx = inContextIndices[cutoffPos]?.i ?? messages.length;

  // Never drop the very latest non-system user message out of context during compaction
  let latestUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && !m.isSystemTrigger && (m.inContext || m.temporaryContext)) {
      latestUserIdx = i;
      break;
    }
  }
  if (latestUserIdx !== -1 && olderIndexSet.has(latestUserIdx)) {
    olderIndexSet.delete(latestUserIdx);
  }

  for (let i = 0; i < messages.length; i++) {
    if (i === firstKeptIdx && !insertedSummary) {
      nextMessages.push(summaryMessage);
      insertedSummary = true;
    }
    const msg = messages[i];
    if (olderIndexSet.has(i)) {
      nextMessages.push({
        ...msg,
        inContext: false,
        temporaryContext: false,
      });
    } else {
      nextMessages.push(msg);
    }
  }
  if (!insertedSummary) {
    nextMessages.push(summaryMessage);
  }

  const estimatedTokensAfter = estimateContextTokens(nextMessages);
  const afterInContext = nextMessages.filter((m) => m.inContext || m.temporaryContext).length;

  return {
    messages: nextMessages,
    summaryMessage,
    stats: {
      beforeMessages: inContextIndices.length,
      afterInContext,
      prunedToolOutputs,
      summarizedMessages: olderEntries.length,
      estimatedTokensBefore,
      estimatedTokensAfter,
    },
  };
}

/**
 * Merges compacted messages back into live React state without clobbering any newer
 * user or assistant messages that arrived while async LLM summarization was in flight
 * (or right before `projectsRef.current` flushed on step 0).
 */
export function mergeCompactedMessagesPreservingNewer(
  currentMessages: MessageItem[],
  compactedMessages: MessageItem[],
  preCompactIds: ReadonlySet<string>,
): MessageItem[] {
  const compactedIds = new Set(compactedMessages.map((m) => m.id));
  const newerTrailing = currentMessages.filter(
    (m) => !preCompactIds.has(m.id) && !compactedIds.has(m.id),
  );
  if (newerTrailing.length === 0) {
    return compactedMessages;
  }
  return [...compactedMessages, ...newerTrailing];
}

/**
 * Splits compacted messages for `buildOpenAiMessages`: if the newest in-context message
 * is already an unanswered user prompt (e.g. compaction fired at step 0 right after the
 * user sent a message), returns `(messagesWithoutTailUser, actualUserPrompt)` so the LLM
 * sees the user's real request instead of a generic compaction resume placeholder.
 */
export function resolvePostCompactionTurn(
  messages: MessageItem[],
  fallbackResumeInstruction: string,
): { history: MessageItem[]; userPrompt: string; attachments: MessageItem['attachments'] } {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.isSystemTrigger) continue;
    if (!m.inContext && !m.temporaryContext) continue;
    if (m.role === 'user' && (m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0)) {
      return {
        history: [...messages.slice(0, i), ...messages.slice(i + 1)],
        userPrompt: m.content,
        attachments: m.attachments,
      };
    }
    break;
  }
  return {
    history: messages,
    userPrompt: fallbackResumeInstruction,
    attachments: undefined,
  };
}

/**
 * Splits a post-compaction message list into:
 * - `archived`: older out-of-context messages strictly before the latest compaction summary checkpoint
 *   (safe to offload into a separate archive file so active chat/project files stay slim).
 * - `active`: the compaction summary checkpoint and everything after it (plus any still-pinned
 *   in-context messages before it so nothing active is ever dropped).
 */
export function partitionCompactedMessagesForArchive(messages: MessageItem[]): {
  archived: MessageItem[];
  active: MessageItem[];
} {
  let latestCompactIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.id.startsWith('compact-') || m.stepIssueLabel?.startsWith('компактификация:')) {
      latestCompactIdx = i;
      break;
    }
  }
  if (latestCompactIdx <= 0) {
    return { archived: [], active: messages };
  }
  const archived: MessageItem[] = [];
  const active: MessageItem[] = [];
  for (let i = 0; i < latestCompactIdx; i++) {
    const m = messages[i];
    if (m.inContext || m.temporaryContext) {
      active.push(m);
    } else {
      archived.push(m);
    }
  }
  for (let i = latestCompactIdx; i < messages.length; i++) {
    active.push(messages[i]);
  }
  return { archived, active };
}

/**
 * Combines lazily loaded archived messages ahead of active messages with strict ID deduplication.
 * Preserves chronological archive order without mutating persisted active messages.
 */
export function mergeArchivedWithActiveMessages(
  archivedMessages: MessageItem[],
  activeMessages: MessageItem[],
): MessageItem[] {
  if (archivedMessages.length === 0) return activeMessages;
  const activeIds = new Set(activeMessages.map((m) => m.id));
  const seen = new Set<string>();
  const prefix: MessageItem[] = [];
  for (const m of archivedMessages) {
    if (activeIds.has(m.id) || seen.has(m.id)) continue;
    seen.add(m.id);
    prefix.push(m);
  }
  return prefix.length > 0 ? [...prefix, ...activeMessages] : activeMessages;
}

