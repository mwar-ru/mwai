export type CiRunPhase = 'pending' | 'success' | 'failure' | 'error' | 'unknown';

export const CI_WAIT_POST_PUSH_GRACE_MS = 7000;
export const CI_WAIT_MIN_INITIAL_DELAY_MS = 4500;
export const CI_WAIT_MAX_INITIAL_DELAY_MS = 30_000;
export const CI_WAIT_CLOCK_SKEW_BUFFER_MS = 5000;
export const CI_WAIT_STALE_RUN_GRACE_MS = 90_000;
export const CI_AUTO_RERUN_MAX_ATTEMPTS = 8;
export const CI_AUTO_RERUN_COOLDOWN_MS = 45_000;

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
  autoRerunAttempts?: number;
  lastAutoRerunAt?: number;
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
  const urlMatches = combined.match(/https?:\/\/[^\s)]+/g) ?? [];
  const cleanUrlToken = (raw: string) => raw.replace(/[.,;:!?]+$/, '');
  const isApiEndpointUrl = (raw: string) =>
    /^https?:\/\/api\.github\.com\//i.test(raw) || /\/api\/v[134]\//i.test(raw);
  const pickedUrl =
    urlMatches.map(cleanUrlToken).find((u) => !isApiEndpointUrl(u)) ??
    (urlMatches[0] ? normalizeGitWebUrl(cleanUrlToken(urlMatches[0])) : undefined);
  const webUrl = pickedUrl || undefined;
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

export interface TransientCiRunnerFailureResult {
  isTransientRunnerFailure: boolean;
  reason?: string;
  matchedJobs: string[];
  matchedPatterns: string[];
}

const TRANSIENT_CI_RUNNER_PATTERNS: Array<{ id: string; re: RegExp; label: string }> = [
  {
    id: 'runner_not_acquired_hosted',
    re: /The job was not acquired by Runner of type hosted/i,
    label: 'GitHub Actions не смог выделить hosted-раннер',
  },
  {
    id: 'runner_not_acquired',
    re: /was not acquired by Runner(?:\s+of\s+type\s+\w+)?/i,
    label: 'Джоба не была получена раннером',
  },
  {
    id: 'runner_lost_comm',
    re: /The (?:hosted|self-hosted) runner:[^\n]*lost communication with the server/i,
    label: 'Потеряна связь с раннером GitHub Actions',
  },
  {
    id: 'runner_shutdown_signal',
    re: /The runner has received a shutdown signal/i,
    label: 'Раннер получил сигнал завершения (shutdown signal)',
  },
  {
    id: 'runner_waiting_timeout',
    re: /(?:timed out waiting for a runner|waiting for a runner to pick up this job)/i,
    label: 'Таймаут ожидания свободного раннера',
  },
  {
    id: 'runner_infra_provision',
    re: /(?:unable to acquire|failed to acquire|could not acquire)\s+(?:a\s+)?(?:hosted\s+)?runner/i,
    label: 'Сбой выделения раннера',
  },
];

const REAL_CI_BUILD_ERROR_RE =
  /(?:^|\n)\s*(?:error\[E\d+\]|error TS\d+|npm ERR!|ERR_PNPM_|SyntaxError:|ReferenceError:|TypeError:|AssertionError|FAILED\s+tests\/|FAIL\s+\S+|cargo:\s+error|rustc\b.*\berror\b|Traceback \(most recent call last\)|Process completed with exit code [1-9]\d*|Exited with code [1-9]\d*|Compilation failed|Build failed)/im;

/**
 * Detects whether a failed GitHub Actions CI run failed *exclusively* due to a transient
 * runner acquisition / infrastructure issue (e.g. "The job was not acquired by Runner of type hosted
 * even after multiple attempts"), rather than a real code/build/test failure.
 *
 * When multiple jobs failed and at least one failed for a non-runner reason, returns false so we
 * stop auto-retrying and report the real error to the user/agent.
 */
export function detectTransientCiRunnerFailure(
  output: string,
  summary = '',
): TransientCiRunnerFailureResult {
  const combined = `${summary}\n${output}`.trim();
  if (!combined) {
    return { isTransientRunnerFailure: false, matchedJobs: [], matchedPatterns: [] };
  }

  const globalMatches = TRANSIENT_CI_RUNNER_PATTERNS.filter((p) => p.re.test(combined));
  if (globalMatches.length === 0) {
    return { isTransientRunnerFailure: false, matchedJobs: [], matchedPatterns: [] };
  }

  // Split individual failed job blocks when Rust git_ci_status renders "Упавшие джобы:"
  const failedJobsIdx = output.search(/Упавшие джобы:/i);
  if (failedJobsIdx >= 0) {
    const afterHeader = output.slice(failedJobsIdx);
    const jobBlockMatches = [...afterHeader.matchAll(/(?:^|\n)\s*✗\s+Джоба\s+«([^»]+)»[^\n]*/g)];
    if (jobBlockMatches.length > 0) {
      const matchedJobs: string[] = [];
      for (let i = 0; i < jobBlockMatches.length; i += 1) {
        const start = jobBlockMatches[i].index ?? 0;
        const end =
          i + 1 < jobBlockMatches.length
            ? (jobBlockMatches[i + 1].index ?? afterHeader.length)
            : afterHeader.length;
        const block = afterHeader.slice(start, end);
        const jobName = (jobBlockMatches[i][1] ?? '').trim() || `job-${i + 1}`;
        const hasTransientInJob = TRANSIENT_CI_RUNNER_PATTERNS.some((p) => p.re.test(block));
        const hasRealStepError =
          REAL_CI_BUILD_ERROR_RE.test(block) ||
          (/Упавшие шаги:/i.test(block) && !/Set up job|Complete job/i.test(block));
        if (!hasTransientInJob || hasRealStepError) {
          return {
            isTransientRunnerFailure: false,
            reason: `Джоба «${jobName}» упала с реальной ошибкой сборки/шага — авто-перезапуск не применяется.`,
            matchedJobs: [],
            matchedPatterns: [],
          };
        }
        matchedJobs.push(jobName);
      }
      return {
        isTransientRunnerFailure: true,
        reason: globalMatches[0].label,
        matchedJobs,
        matchedPatterns: globalMatches.map((m) => m.id),
      };
    }
  }

  // Fallback when output has no structured "Упавшие джобы:" sections
  if (REAL_CI_BUILD_ERROR_RE.test(output)) {
    return {
      isTransientRunnerFailure: false,
      reason: 'В логах обнаружена реальная ошибка сборки/тестов — авто-перезапуск не применяется.',
      matchedJobs: [],
      matchedPatterns: [],
    };
  }

  return {
    isTransientRunnerFailure: true,
    reason: globalMatches[0].label,
    matchedJobs: [],
    matchedPatterns: globalMatches.map((m) => m.id),
  };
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
    if (parsed.hostname.toLowerCase() === 'api.github.com') {
      return 'https://github.com';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

/**
 * Converts Git REST API repository URLs (e.g. `https://api.github.com/repos/owner/repo/...`,
 * GHE `/api/v3/repos/owner/repo`, Gitea `/api/v1/repos/owner/repo`) into clean human web URLs.
 */
export function normalizeGitWebUrl(raw?: string | null): string | undefined {
  const candidate = (raw ?? '').trim().replace(/[.,;:!?]+$/, '');
  if (!/^https?:\/\//i.test(candidate)) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    const hostLower = parsed.hostname.toLowerCase();
    const rawPath = parsed.pathname.replace(/\/+$/, '').replace(/\.git$/i, '');

    if (hostLower === 'api.github.com') {
      const m = /^\/repos\/([^/]+)\/([^/]+)(?:\/(.*))?$/i.exec(rawPath);
      if (m) {
        const tail = m[3] ? `/${m[3]}` : '';
        return `https://github.com/${m[1]}/${m[2]}${tail}`;
      }
      return 'https://github.com';
    }

    const gheOrGitea = /^\/api\/v[13]\/repos\/([^/]+)\/([^/]+)(?:\/(.*))?$/i.exec(rawPath);
    if (gheOrGitea) {
      const tail = gheOrGitea[3] ? `/${gheOrGitea[3]}` : '';
      return `${parsed.origin}/${gheOrGitea[1]}/${gheOrGitea[2]}${tail}`;
    }

    const gitlabApi = /^\/api\/v4\/projects\/([^/]+)(?:\/(.*))?$/i.exec(rawPath);
    if (gitlabApi) {
      let decodedSlug = gitlabApi[1];
      try {
        decodedSlug = decodeURIComponent(gitlabApi[1]);
      } catch {
        // keep raw slug if invalid percent-encoding
      }
      return `${parsed.origin}/${decodedSlug.replace(/^\/+|\/+$/g, '')}`;
    }

    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return undefined;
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
    const normalized = normalizeGitWebUrl(raw);
    if (!normalized) return undefined;
    try {
      const parsed = new URL(normalized);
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

