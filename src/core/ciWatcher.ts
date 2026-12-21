export type CiRunPhase = 'pending' | 'success' | 'failure' | 'unknown';

export interface ProjectCiWatch {
  id: string;
  projectId: string;
  repo?: string;
  branch?: string;
  runId?: number;
  service?: string;
  statusText: string;
  phase: CiRunPhase;
  pollIntervalSec: number;
  pollCount: number;
  startedAt: number;
  lastCheckedAt: number;
  lastSummary: string;
  lastOutput: string;
  webUrl?: string;
  providerId?: string;
  model?: string;
}

export interface ParsedCiCheckOutcome {
  phase: CiRunPhase;
  runId?: number;
  branch?: string;
  webUrl?: string;
  statusLabel: string;
}

const PENDING_RE = /\b(queued|in_progress|waiting|requested|pending|running|created|preparing|scheduled|building)\b/i;
const FAILED_RE = /\b(failure|failed|timed_out|cancelled|canceled|action_required|stopped)\b/i;
const SUCCESS_RE = /\b(success|passed|completed\/success|successful)\b/i;

export function parseCiToolOutcome(summary: string, output: string, toolStatus?: string): ParsedCiCheckOutcome {
  const combined = `${summary}\n${output}`;
  const runIdMatch = combined.match(/#(\d{3,})/) ?? combined.match(/run_id["'\s:=]+(\d{3,})/i);
  const runId = runIdMatch ? Number(runIdMatch[1]) : undefined;
  const urlMatch = combined.match(/https?:\/\/[^\s)]+/);
  const webUrl = urlMatch ? urlMatch[0] : undefined;
  const branchMatch = combined.match(/\(([^)\s]+)\)/);
  const branch = branchMatch && !/^\d/.test(branchMatch[1]) && !branchMatch[1].includes('/') ? branchMatch[1] : undefined;

  // Explicit structured tag emitted by Rust backend takes highest precedence.
  const tagMatch = output.match(/\[CI_STATE:(pending|success|failure)\]/i);
  if (tagMatch) {
    const phase = tagMatch[1].toLowerCase() as CiRunPhase;
    return {
      phase,
      runId,
      branch,
      webUrl,
      statusLabel:
        phase === 'pending'
          ? 'В очереди / выполняется'
          : phase === 'success'
            ? 'Успешно'
            : 'Ошибка сборки',
    };
  }

  // Inspect first line / summary before older runs in history list.
  const firstLine = `${summary}\n${output.split(/\r?\n/)[0] ?? ''}`;
  if (toolStatus === 'error' && FAILED_RE.test(combined)) {
    return { phase: 'failure', runId, branch, webUrl, statusLabel: 'Ошибка сборки' };
  }
  if (PENDING_RE.test(firstLine)) {
    return { phase: 'pending', runId, branch, webUrl, statusLabel: 'В очереди / выполняется' };
  }
  if (FAILED_RE.test(firstLine)) {
    return { phase: 'failure', runId, branch, webUrl, statusLabel: 'Ошибка сборки' };
  }
  if (SUCCESS_RE.test(firstLine)) {
    return { phase: 'success', runId, branch, webUrl, statusLabel: 'Успешно' };
  }
  if (toolStatus === 'error') {
    return { phase: 'failure', runId, branch, webUrl, statusLabel: 'Ошибка проверки CI' };
  }
  return { phase: 'unknown', runId, branch, webUrl, statusLabel: 'Неизвестно' };
}

export function buildCiResumePrompt(params: {
  phase: 'success' | 'failure';
  runId?: number;
  branch?: string;
  summary: string;
  output: string;
}): string {
  const { phase, runId, branch, summary, output } = params;
  const runLabel = runId ? `#${runId}` : 'последний запуск';
  const branchLabel = branch ? ` (${branch})` : '';
  const cleanOutput = output.replace(/\[CI_STATE:(pending|success|failure)\]\s*/gi, '').trim();

  if (phase === 'failure') {
    return [
      `[Фоновый мониторинг CI] Сборка ${runLabel}${branchLabel} завершилась с ОШИБКОЙ.`,
      `Сводка: ${summary}`,
      cleanOutput ? `Детали CI:\n${cleanOutput.slice(0, 4500)}` : '',
      `Продолжай работу: проанализируй упавшие джобы и шаги, исправь причину ошибки в коде, обнови план, сделай commit/push (если разрешено) и снова запусти git_ci_wait для ожидания зелёной сборки.`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    `[Фоновый мониторинг CI] Сборка ${runLabel}${branchLabel} УСПЕШНО завершена (success).`,
    `Сводка: ${summary}`,
    cleanOutput ? `Детали CI:\n${cleanOutput.slice(0, 2500)}` : '',
    `Продолжай работу: отметь соответствующие шаги плана выполненными и заверши оставшиеся пункты задачи (или дай краткий итог пользователю, если всё готово).`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
