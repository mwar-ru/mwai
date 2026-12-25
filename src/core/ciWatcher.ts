export type CiRunPhase = 'pending' | 'success' | 'failure' | 'error' | 'unknown';

export const CI_WAIT_POST_PUSH_GRACE_MS = 7000;
export const CI_WAIT_MIN_INITIAL_DELAY_MS = 4500;
export const CI_WAIT_MAX_INITIAL_DELAY_MS = 30_000;
export const CI_WAIT_CLOCK_SKEW_BUFFER_MS = 5000;
export const CI_WAIT_STALE_RUN_GRACE_MS = 90_000;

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
  minCreatedAtMs?: number;
  expectedHeadSha?: string;
}

export function isPushShellCommand(command?: string | null): boolean {
  const raw = (command ?? '').trim();
  if (!raw) return false;
  return /(?:^|[;&|\n]\s*)(?:git\s+(?:[^\n;&|]*\s+)?push\b|gh\s+release\s+create\b)/i.test(raw);
}

export function resolveCiWaitPreDelayMs(params: {
  hasExplicitRunId?: boolean;
  recentPushAtMs?: number | null;
  nowMs?: number;
  skipInitialDelay?: boolean;
  overrideDelayMs?: number | null;
}): number {
  if (params.skipInitialDelay || params.hasExplicitRunId) {
    return 0;
  }
  if (
    typeof params.overrideDelayMs === 'number' &&
    Number.isFinite(params.overrideDelayMs)
  ) {
    return Math.max(0, Math.min(CI_WAIT_MAX_INITIAL_DELAY_MS, Math.round(params.overrideDelayMs)));
  }

  const now = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  if (typeof params.recentPushAtMs === 'number' && Number.isFinite(params.recentPushAtMs) && params.recentPushAtMs > 0) {
    const elapsedSincePush = Math.max(0, now - params.recentPushAtMs);
    if (elapsedSincePush >= CI_WAIT_POST_PUSH_GRACE_MS) {
      return 0;
    }
    return Math.max(0, CI_WAIT_POST_PUSH_GRACE_MS - elapsedSincePush);
  }

  return CI_WAIT_MIN_INITIAL_DELAY_MS;
}

export function resolveCiMinCreatedAtMs(params: {
  recentPushAtMs?: number | null;
  explicitMinCreatedAtMs?: number | null;
  clockSkewBufferMs?: number;
}): number | undefined {
  if (
    typeof params.explicitMinCreatedAtMs === 'number' &&
    Number.isFinite(params.explicitMinCreatedAtMs) &&
    params.explicitMinCreatedAtMs > 0
  ) {
    return Math.round(params.explicitMinCreatedAtMs);
  }
  if (
    typeof params.recentPushAtMs === 'number' &&
    Number.isFinite(params.recentPushAtMs) &&
    params.recentPushAtMs > 0
  ) {
    const skew =
      typeof params.clockSkewBufferMs === 'number' && Number.isFinite(params.clockSkewBufferMs)
        ? Math.max(0, params.clockSkewBufferMs)
        : CI_WAIT_CLOCK_SKEW_BUFFER_MS;
    return Math.max(1, Math.round(params.recentPushAtMs - skew));
  }
  return undefined;
}

export function isCiRunFresh(params: {
  runCreatedAtMs?: number | null;
  minCreatedAtMs?: number | null;
  runHeadSha?: string | null;
  expectedHeadSha?: string | null;
}): boolean {
  const expectedSha = (params.expectedHeadSha ?? '').trim().toLowerCase();
  const actualSha = (params.runHeadSha ?? '').trim().toLowerCase();
  if (expectedSha && actualSha) {
    return actualSha.startsWith(expectedSha) || expectedSha.startsWith(actualSha);
  }
  if (
    typeof params.minCreatedAtMs === 'number' &&
    Number.isFinite(params.minCreatedAtMs) &&
    typeof params.runCreatedAtMs === 'number' &&
    Number.isFinite(params.runCreatedAtMs)
  ) {
    return params.runCreatedAtMs >= params.minCreatedAtMs;
  }
  return true;
}

export function isNoFreshRunCiOutput(output?: string | null): boolean {
  return /\[CI_NO_FRESH_RUN\]/i.test(output ?? '');
}

export interface ParsedCiCheckOutcome {
  phase: CiRunPhase;
  runId?: number;
  branch?: string;
  webUrl?: string;
  workflowName?: string;
  runTitle?: string;
  statusLabel: string;
  isRateLimited?: boolean;
}

const PENDING_RE = /\b(queued|in_progress|waiting|requested|pending|running|created|preparing|scheduled|building)\b/i;
const FAILED_RE = /\b(failure|failed|timed_out|cancelled|canceled|action_required|stopped)\b/i;
const SUCCESS_RE = /\b(success|passed|completed\/success|successful)\b/i;
const RATE_LIMIT_RE = /\b(rate\s*limit|http\s*429|http\s*403\b.*(?:rate|limit|quota))\b/i;
const CHECK_ERROR_RE = /(?:http\s*[45]\d\d|сетевая ошибка|не удалось определить репозиторий|ошибка создания http|timeout|timed out)/i;

export function parseCiToolOutcome(summary: string, output: string, toolStatus?: string): ParsedCiCheckOutcome {
  const combined = `${summary}\n${output}`;
  const runIdMatch = combined.match(/#(\d{3,})/) ?? combined.match(/run_id["'\s:=]+(\d{3,})/i);
  const runId = runIdMatch ? Number(runIdMatch[1]) : undefined;
  const urlMatch = combined.match(/https?:\/\/[^\s)]+/);
  const webUrl = urlMatch ? urlMatch[0] : undefined;
  const branchMatch = combined.match(/\(([^)\s]+)\)/);
  const branch = branchMatch && !/^\d/.test(branchMatch[1]) && !branchMatch[1].includes('/') ? branchMatch[1] : undefined;
  const runLineMatch = output.match(
    /^-\s*\[[^\]]+\]\s*#\d+\s+([^(\n—]+?)(?:\s*\([^)]+\))?(?:\s*[—-]\s*([^\n]+))?$/m,
  );
  const workflowName = runLineMatch?.[1]?.trim() || undefined;
  const runTitle = runLineMatch?.[2]?.trim() || undefined;
  const isRateLimited = RATE_LIMIT_RE.test(combined);

  // Explicit structured tag emitted by Rust backend takes highest precedence.
  const tagMatch = output.match(/\[CI_STATE:(pending|success|failure)\]/i);
  if (tagMatch) {
    const phase = tagMatch[1].toLowerCase() as CiRunPhase;
    return {
      phase,
      runId,
      branch,
      webUrl,
      workflowName,
      runTitle,
      statusLabel:
        phase === 'pending'
          ? 'В очереди / выполняется'
          : phase === 'success'
            ? 'Успешно'
            : 'Ошибка сборки',
    };
  }

  // API / network / missing origin errors are NOT CI build failures.
  if (toolStatus === 'error' && (isRateLimited || CHECK_ERROR_RE.test(combined))) {
    return {
      phase: 'error',
      runId,
      branch,
      webUrl,
      isRateLimited,
      statusLabel: isRateLimited ? 'Лимит запросов GitHub API' : 'Ошибка проверки CI',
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
    return {
      phase: 'error',
      runId,
      branch,
      webUrl,
      isRateLimited,
      statusLabel: isRateLimited ? 'Лимит запросов GitHub API' : 'Ошибка проверки CI',
    };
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

function normalizeHttpOrigin(raw?: string | null): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function resolveProjectRepoWebUrl(params: {
  remoteRepo?: string | null;
  gitService?: string | null;
  gitServiceUrl?: string | null;
  ciRunUrl?: string | null;
  ciSummaryText?: string | null;
}): string | undefined {
  const extractFromHttpUrl = (raw?: string | null): string | undefined => {
    const candidate = (raw ?? '').trim();
    if (!/^https?:\/\//i.test(candidate)) return undefined;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
      let pathPart = parsed.pathname
        .replace(/\/+$/, '')
        .replace(/\.git$/i, '');
      pathPart = pathPart.replace(
        /\/(?:-\/(?:pipelines|jobs|issues|merge_requests|releases|commit|tree|blob)|actions|pipelines|runs|commit|commits|issues|pull|pulls|releases|tree|blob)(?:\/.*)?$/i,
        '',
      );
      const segments = pathPart.split('/').filter(Boolean);
      if (segments.length < 2) return undefined;
      return `${parsed.origin}/${segments.join('/')}`;
    } catch {
      return undefined;
    }
  };

  // 1. Direct URL in CI run (preserves exact host + owner/repo even for self-hosted GitLab/Gitea)
  const fromRunUrl = extractFromHttpUrl(params.ciRunUrl);
  if (fromRunUrl) return fromRunUrl;

  // 2. Direct HTTP URL in remoteRepo
  const remoteRaw = (params.remoteRepo ?? '').trim();
  const fromRemoteHttp = extractFromHttpUrl(remoteRaw);
  if (fromRemoteHttp) return fromRemoteHttp;

  // 3. Extract host + owner/repo from SSH / scp-style remote URL if present
  let sshHost = '';
  let slug = '';
  const scpMatch = /^(?:ssh:\/\/)?(?:[^@/\s]+@)?([a-zA-Z0-9.-]+)(?::\d+)?[:/]([a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)+?)(?:\.git)?$/i.exec(
    remoteRaw,
  );
  if (scpMatch) {
    sshHost = scpMatch[1].toLowerCase();
    slug = scpMatch[2]
      .replace(/\.git$/i, '')
      .replace(/\/(?:actions|pipelines|issues|pulls?)(?:\/.*)?$/i, '');
  } else if (/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)+$/.test(remoteRaw)) {
    slug = remoteRaw.replace(/\.git$/i, '');
  } else if (params.ciSummaryText) {
    const summarySlugMatch = /\(([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)\)/.exec(params.ciSummaryText);
    if (summarySlugMatch) {
      slug = summarySlugMatch[1];
    }
  }

  if (!slug) return undefined;

  const customOrigin = normalizeHttpOrigin(params.gitServiceUrl);
  const service = (params.gitService ?? '').trim().toLowerCase();
  let baseOrigin = '';
  if (customOrigin) {
    baseOrigin = customOrigin;
  } else if (sshHost && (sshHost === 'github.com' || sshHost === 'gitlab.com' || sshHost === 'bitbucket.org' || sshHost === 'codeberg.org')) {
    baseOrigin = `https://${sshHost}`;
  } else if (service === 'gitlab') {
    baseOrigin = 'https://gitlab.com';
  } else if (service === 'bitbucket') {
    baseOrigin = 'https://bitbucket.org';
  } else if (service === 'github' || !service) {
    baseOrigin = 'https://github.com';
  } else if (sshHost) {
    baseOrigin = `https://${sshHost}`;
  }

  if (!baseOrigin) return undefined;
  return `${baseOrigin}/${slug}`;
}

export function buildWatchCiNotificationMarkdown(params: {
  prefixLabel: string;
  projectName: string;
  summary: string;
  runUrl?: string | null;
  repoUrl?: string | null;
  aiChatBlock?: string | null;
}): string {
  const cleanProject = params.projectName.trim() || 'Проект';
  const runUrl = (params.runUrl ?? '').trim();
  const repoUrl = (params.repoUrl ?? '').trim();
  const headerProject = repoUrl ? `[${cleanProject}](${repoUrl})` : cleanProject;

  const links: string[] = [];
  if (runUrl) {
    const isGitLab = /gitlab/i.test(runUrl) || /\/-\/pipelines/i.test(runUrl);
    const runLabel = isGitLab ? 'Открыть пайплайн в GitLab' : 'Открыть запуск на GitHub';
    links.push(`[${runLabel}](${runUrl})`);
  }
  if (repoUrl && repoUrl !== runUrl) {
    links.push(`[Открыть репозиторий](${repoUrl})`);
  }

  const linksLine = links.length > 0 ? `\n\n${links.join(' · ')}` : '';
  const aiBlock = params.aiChatBlock ?? '';
  return `**${params.prefixLabel} [${headerProject}]**: ${params.summary}${linksLine}${aiBlock}`;
}

