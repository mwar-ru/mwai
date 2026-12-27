import type { AttachmentItem, MessageItem, ReasoningEffort } from '../types/mwai';

export interface ScopeRunEntry {
  runId: number;
  cancelled: boolean;
  label: string;
}

export type ScopeRunMap = Record<string, ScopeRunEntry>;

export interface PendingAgentUserMessage {
  id: string;
  text: string;
  attachments: AttachmentItem[];
  noContext: boolean;
  tempContext: boolean;
  providerId?: string;
  modelId?: string;
  effort?: ReasoningEffort;
}

/**
 * Starts a brand-new run for `key` with a fresh monotonically increasing `runId`
 * and `cancelled: false`. Any prior run for `key` (even if still unwinding) is
 * immediately superseded because its `runId` no longer matches `state[key].runId`.
 */
export function beginScopeRunEntry(
  state: ScopeRunMap,
  key: string,
  runId: number,
  label: string,
): ScopeRunMap {
  return {
    ...state,
    [key]: {
      runId,
      cancelled: false,
      label,
    },
  };
}

/**
 * Updates the status label of an active run ONLY if it is still the active `runId`
 * and has not been cancelled. Prevents a stale/unwinding run from overwriting
 * a newer run's status label or reviving a cancelled run.
 */
export function updateScopeRunLabel(
  state: ScopeRunMap,
  key: string,
  runId: number | undefined,
  label: string,
): ScopeRunMap {
  const existing = state[key];
  if (runId !== undefined) {
    if (!existing || existing.runId !== runId || existing.cancelled) {
      return state;
    }
    if (existing.label === label) return state;
    return {
      ...state,
      [key]: { ...existing, label },
    };
  }
  if (!existing) {
    return {
      ...state,
      [key]: { runId: 0, cancelled: false, label },
    };
  }
  if (existing.cancelled || existing.label === label) return state;
  return {
    ...state,
    [key]: { ...existing, label },
  };
}

/**
 * Marks the currently active run for `key` as cancelled (user clicked Stop or
 * interrupted a non-steerable scope run).
 */
export function cancelScopeRunEntry(state: ScopeRunMap, key: string): ScopeRunMap {
  const existing = state[key];
  if (!existing) return state;
  return {
    ...state,
    [key]: {
      ...existing,
      cancelled: true,
      label: 'Остановка…',
    },
  };
}

/**
 * Clears `state[key]` ONLY when `runId` matches the currently active run (or when
 * `runId` is omitted for forced cleanup). Prevents an older run's `finally` block
 * from wiping out a newer run that has already replaced it.
 */
export function finishScopeRunEntry(
  state: ScopeRunMap,
  key: string,
  runId?: number,
): ScopeRunMap {
  const existing = state[key];
  if (!existing) return state;
  if (runId !== undefined && existing.runId !== runId) {
    return state;
  }
  const copy = { ...state };
  delete copy[key];
  return copy;
}

/**
 * Returns true if the given `runId` was cancelled or superseded by a newer run.
 * When `runId` is omitted, checks whether the current entry for `key` is cancelled.
 */
export function isScopeRunStaleOrCancelled(
  state: ScopeRunMap,
  key: string,
  runId?: number,
): boolean {
  const existing = state[key];
  if (runId !== undefined) {
    if (!existing) return true;
    if (existing.runId !== runId) return true;
    return existing.cancelled;
  }
  return Boolean(existing?.cancelled);
}

/**
 * Returns true when an assistant step was interrupted for mid-run user steering
 * before producing any visible text, reasoning, or tool calls — meaning the empty
 * placeholder card can be cleanly removed so the feed does not show a broken step.
 */
export function shouldDiscardEmptyInterruptedStep(
  msg: Pick<MessageItem, 'content' | 'thinking' | 'toolCalls'> | undefined,
): boolean {
  if (!msg) return false;
  const hasContent = Boolean(msg.content?.trim());
  const hasThinking = Boolean(msg.thinking?.trim());
  const hasTools = Boolean(msg.toolCalls && msg.toolCalls.length > 0);
  return !hasContent && !hasThinking && !hasTools;
}

/**
 * Formats one or more user messages sent while the agent was actively working
 * into a clear steering instruction so the agent immediately incorporates them
 * into context without dropping its current task or plan.
 */
export function buildAgentSteeringPrompt(params: {
  messages: PendingAgentUserMessage[];
  partialAssistantContent?: string;
  skippedToolNames?: string[];
}): string {
  const { messages, partialAssistantContent, skippedToolNames } = params;
  const parts: string[] = [];

  const trimmedPartial = partialAssistantContent?.trim() ?? '';
  if (trimmedPartial) {
    const snippet =
      trimmedPartial.length > 500 ? `…${trimmedPartial.slice(-500)}` : trimmedPartial;
    parts.push(
      `[ВКЛИНЕННОЕ СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ ВО ВРЕМЯ ВЫПОЛНЕНИЯ]: Твой текущий шаг был прерван на фрагменте «${snippet}», чтобы немедленно учесть новое уточнение пользователя.`,
    );
  } else if (skippedToolNames && skippedToolNames.length > 0) {
    parts.push(
      `[ВКЛИНЕННОЕ СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ ВО ВРЕМЯ ВЫПОЛНЕНИЯ]: Оставшиеся инструменты шага (${skippedToolNames.join(', ')}) отложены, чтобы немедленно учесть новое сообщение пользователя.`,
    );
  } else {
    parts.push(
      '[ВКЛИНЕННОЕ СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ ВО ВРЕМЯ ВЫПОЛНЕНИЯ]: Пользователь отправил дополнительное уточнение прямо во время работы агента. Учти его немедленно в контексте текущей задачи и плана (при необходимости дополни план через plan_add_step / plan_update_step) и продолжай выполнение без остановки.',
    );
  }

  const combinedUserTexts = messages
    .map((m, idx) => {
      const body = m.text.trim();
      const attHint =
        m.attachments.length > 0
          ? ` [вложения: ${m.attachments.map((a) => a.name).join(', ')}]`
          : '';
      if (messages.length === 1) {
        return `Сообщение пользователя:\n${body || '(без текста)'}${attHint}`;
      }
      return `Сообщение пользователя #${idx + 1}:\n${body || '(без текста)'}${attHint}`;
    })
    .join('\n\n');

  parts.push(combinedUserTexts);

  return parts.join('\n\n');
}

export interface SteeringConversationMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  attachments?: unknown[];
}

/**
 * Appends a steering user turn to `conversation`, or merges it into the trailing
 * `user` message if `conversation` already ends with `role: 'user'` (prevents HTTP 400
 * role-alternation errors on strict Jinja templates such as llama-swap/Gemma/Qwen).
 */
export function appendOrMergeSteeringUserTurn<T extends SteeringConversationMessage>(
  conversation: T[],
  nextTurn: T,
): void {
  const last = conversation[conversation.length - 1];
  if (last && last.role === 'user' && nextTurn.role === 'user') {
    const mergedAttachments = [
      ...(Array.isArray(last.attachments) ? last.attachments : []),
      ...(Array.isArray(nextTurn.attachments) ? nextTurn.attachments : []),
    ];
    conversation[conversation.length - 1] = {
      ...last,
      content: last.content.trim()
        ? `${last.content.trim()}\n\n${nextTurn.content}`
        : nextTurn.content,
      ...(mergedAttachments.length > 0 ? { attachments: mergedAttachments } : {}),
    };
    return;
  }
  conversation.push(nextTurn);
}

