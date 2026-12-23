import type { MessageItem } from '../types/mwai';
import { estimateContextTokens, estimateTextTokens } from './contextCompaction';

export interface ScopeContextUsage {
  usedTokens: number;
  estimatedTokens: number;
  contextLimit: number;
  usedPct: number;
  compactThresholdPct: number;
  compactAtTokens: number;
  tokensUntilCompact: number;
  remainingTokens: number;
  activeMessagesCount: number;
  totalMessagesCount: number;
  source: 'api' | 'estimated';
  status: 'ok' | 'warn' | 'danger';
}

export interface TaskRunStats {
  hasTask: boolean;
  elapsedMs: number;
  stepsCount: number;
  toolCallsCount: number;
  outputTokens: number;
  totalProcessedTokens: number;
  peakPromptTokens: number;
  avgTokPerSec: number;
}

export function formatTokenCountCompact(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  if (safe < 1000) return String(safe);
  if (safe < 100_000) return `${(safe / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(safe / 1000)}k`;
}

export function formatElapsedCompact(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  if (safe < 1000) return `${safe} мс`;
  const totalSec = safe / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)} с`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  if (mins < 60) {
    return `${mins}м ${String(secs).padStart(2, '0')}с`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}ч ${String(remMins).padStart(2, '0')}м`;
}

export function computeScopeContextUsage(params: {
  messages: MessageItem[];
  contextLength: number;
  autoCompactThresholdPct?: number;
  extraSystemChars?: number;
}): ScopeContextUsage {
  const { messages, extraSystemChars = 2500 } = params;
  const contextLimit = Math.max(2048, Math.round(params.contextLength || 32768));
  const compactThresholdPct = Math.max(50, Math.min(95, Math.round(params.autoCompactThresholdPct ?? 78)));
  const compactAtTokens = Math.round((contextLimit * compactThresholdPct) / 100);

  const inContextMessages = messages.filter((m) => m.inContext || m.temporaryContext);
  const estimatedTokens = estimateContextTokens(messages, extraSystemChars);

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

  let usedTokens = estimatedTokens;
  let source: 'api' | 'estimated' = 'estimated';

  if (lastApiIdx !== -1) {
    const anchor = inContextMessages[lastApiIdx];
    const basePrompt = anchor.usage?.inputTokens ?? 0;
    const anchorOut = anchor.usage?.outputTokens ?? estimateTextTokens(anchor.content);
    const tail = inContextMessages.slice(lastApiIdx + 1);
    const tailDelta = estimateContextTokens(tail, 0);
    usedTokens = basePrompt + anchorOut + tailDelta;
    source = 'api';
  }

  const usedPct = Math.min(100, Math.max(0, Math.round((usedTokens / contextLimit) * 100)));
  const tokensUntilCompact = Math.max(0, compactAtTokens - usedTokens);
  const remainingTokens = Math.max(0, contextLimit - usedTokens);
  const status: 'ok' | 'warn' | 'danger' =
    usedPct >= compactThresholdPct
      ? 'danger'
      : usedPct >= Math.max(45, compactThresholdPct - 15)
        ? 'warn'
        : 'ok';

  return {
    usedTokens,
    estimatedTokens,
    contextLimit,
    usedPct,
    compactThresholdPct,
    compactAtTokens,
    tokensUntilCompact,
    remainingTokens,
    activeMessagesCount: inContextMessages.length,
    totalMessagesCount: messages.length,
    source,
    status,
  };
}

export function computeTaskRunStats(
  messages: MessageItem[],
  opts?: { activeTaskStartedAtMs?: number; nowMs?: number },
): TaskRunStats {
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && !m.isSystemTrigger) {
      lastUserIdx = i;
      break;
    }
  }

  if (lastUserIdx === -1) {
    return {
      hasTask: false,
      elapsedMs: 0,
      stepsCount: 0,
      toolCallsCount: 0,
      outputTokens: 0,
      totalProcessedTokens: 0,
      peakPromptTokens: 0,
      avgTokPerSec: 0,
    };
  }

  const slice = messages.slice(lastUserIdx + 1);
  let stepsCount = 0;
  let toolCallsCount = 0;
  let outputTokens = 0;
  let totalProcessedTokens = 0;
  let peakPromptTokens = 0;
  let recordedDurationMs = 0;
  let tpsSum = 0;
  let tpsSamples = 0;
  let genDurationForTpsMs = 0;
  let genTokensForTps = 0;

  for (const m of slice) {
    if (m.role !== 'assistant' || m.isSystemTrigger) continue;
    stepsCount += 1;
    toolCallsCount += m.toolCalls?.length ?? 0;

    const inTok = m.usage?.inputTokens ?? 0;
    const outTok = m.usage?.outputTokens ?? (m.content ? estimateTextTokens(m.content) : 0);
    const msgTotal =
      m.usage?.totalTokens ?? (inTok + outTok > 0 ? inTok + outTok : (m.tokensUsed ?? 0));

    if (inTok > peakPromptTokens) peakPromptTokens = inTok;
    outputTokens += outTok;
    totalProcessedTokens += msgTotal;

    const msgDur =
      m.usage?.totalDurationMs ??
      ((m.usage?.prefillMs ?? 0) + (m.usage?.generationMs ?? 0));
    recordedDurationMs += msgDur;

    if ((m.usage?.generationMs ?? 0) > 10 && outTok > 0) {
      genDurationForTpsMs += m.usage!.generationMs!;
      genTokensForTps += outTok;
    }

    const tps = m.usage?.tokPerSec ?? m.tokPerSec;
    if (typeof tps === 'number' && Number.isFinite(tps) && tps > 0) {
      tpsSum += tps;
      tpsSamples += 1;
    }
  }

  const liveElapsedMs =
    opts?.activeTaskStartedAtMs && opts?.nowMs
      ? Math.max(0, opts.nowMs - opts.activeTaskStartedAtMs)
      : 0;
  const elapsedMs = Math.max(liveElapsedMs, recordedDurationMs);

  let avgTokPerSec = 0;
  if (genDurationForTpsMs > 50 && genTokensForTps > 0) {
    avgTokPerSec = Math.round((genTokensForTps / (genDurationForTpsMs / 1000)) * 10) / 10;
  } else if (tpsSamples > 0) {
    avgTokPerSec = Math.round((tpsSum / tpsSamples) * 10) / 10;
  }

  return {
    hasTask: true,
    elapsedMs,
    stepsCount,
    toolCallsCount,
    outputTokens,
    totalProcessedTokens,
    peakPromptTokens,
    avgTokPerSec,
  };
}

export const CONTEXT_WINDOW_PRESETS: Array<{ value: number; label: string }> = [
  { value: 8192, label: '8k' },
  { value: 16384, label: '16k' },
  { value: 32768, label: '32k' },
  { value: 65536, label: '64k' },
  { value: 131072, label: '128k' },
  { value: 262144, label: '256k' },
  { value: 524288, label: '512k' },
  { value: 1048576, label: '1024k' },
];

/**
 * Resolves the effective context window for the active provider+model pair:
 * 1. Explicit per-model override (`modelOverride`), when configured by the user.
 * 2. Otherwise, the tighter of `providerContextLength` and `capabilityContextLength`,
 *    because a provider may allocate less context to a specific model than its max spec.
 */
export function resolveEffectiveContextLength(params: {
  modelOverride?: number | null;
  capabilityContextLength?: number | null;
  providerContextLength?: number | null;
}): number {
  const valid = (v?: number | null): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= 1024 ? Math.round(v) : null;

  const override = valid(params.modelOverride);
  if (override !== null) return override;

  const cap = valid(params.capabilityContextLength);
  const prov = valid(params.providerContextLength);

  if (cap !== null && prov !== null) {
    return Math.min(prov, cap);
  }
  return prov ?? cap ?? 32768;
}

