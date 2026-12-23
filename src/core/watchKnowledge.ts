import type {
  AgentPolicy,
  ProjectSession,
  ProjectTaskPlan,
  ProjectWatchConfig,
  ProjectWatchState,
  ProviderConfig,
  TriggerEventKind,
  WatchAiAnalysisConfig,
  WatchAiBusyBehavior,
} from '../types/mwai';
import { isLocalProviderUrl } from './providerPresets';
import { resolveDefaultModel, type DefaultModelRef } from './modelCapabilities';

export const DEFAULT_WATCH_KNOWLEDGE_FOLDER = '<AppData>/mwai/projects-knowledge';

export const DEFAULT_WATCH_AI_INSTRUCTIONS =
  'Подготовь краткую, релевантную и сразу готовую к пересылке другому ИИ или разработчику Markdown-выжимку: 1) суть события или главная причина сбоя, 2) точные файлы, строки, ошибки/замечания без лишнего шума, 3) что проверить или исправить в первую очередь.';

export const DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC = 180;
export const MIN_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC = 15;
export const MAX_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC = 900;

export function createDefaultWatchAiAnalysisConfig(): WatchAiAnalysisConfig {
  return {
    enabled: true,
    events: {
      ci_failed: true,
      agent_error: true,
      ci_passed: false,
      watch_alert: false,
      agent_finished: false,
      agent_approval_needed: false,
    },
    modelMode: 'auto_local',
    providerId: '',
    model: '',
    customInstructions: '',
    onProviderBusy: 'wait',
    busyWaitTimeoutSec: DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
  };
}

export function normalizeWatchAiBusyBehavior(raw: unknown): WatchAiBusyBehavior {
  return raw === 'skip' ? 'skip' : 'wait';
}

export function normalizeWatchAiBusyWaitTimeoutSec(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC;
  return Math.max(
    MIN_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
    Math.min(MAX_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC, Math.round(num)),
  );
}

export function normalizeWatchAiAnalysisConfig(
  raw?: Partial<WatchAiAnalysisConfig> | null,
): WatchAiAnalysisConfig {
  const base = createDefaultWatchAiAnalysisConfig();
  if (!raw || typeof raw !== 'object') return base;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    events: {
      ...base.events,
      ...(raw.events && typeof raw.events === 'object' ? raw.events : {}),
    },
    modelMode: raw.modelMode === 'manual' ? 'manual' : 'auto_local',
    providerId: typeof raw.providerId === 'string' ? raw.providerId.trim() : '',
    model: typeof raw.model === 'string' ? raw.model.trim() : '',
    customInstructions:
      typeof raw.customInstructions === 'string' ? raw.customInstructions : '',
    onProviderBusy: normalizeWatchAiBusyBehavior(raw.onProviderBusy),
    busyWaitTimeoutSec: normalizeWatchAiBusyWaitTimeoutSec(raw.busyWaitTimeoutSec),
  };
}

export function shouldRunWatchAiAnalysis(
  config: Partial<WatchAiAnalysisConfig> | undefined | null,
  kind: TriggerEventKind,
): boolean {
  const cfg = normalizeWatchAiAnalysisConfig(config);
  return cfg.enabled && Boolean(cfg.events[kind]);
}

const PROVIDER_BUSY_ERROR_RE =
  /провайдер[^.\n]*занят|provider\s+busy|concurrency\s+limit|дождитесь\s+завершения\s+активного\s+ответа/i;

export function isProviderBusyErrorMessage(rawError: string): boolean {
  return PROVIDER_BUSY_ERROR_RE.test(rawError || '');
}

export interface WaitForProviderSlotResult {
  acquired: boolean;
  waitedMs: number;
  timedOut: boolean;
  aborted: boolean;
}

/**
 * Waits until a provider concurrency slot becomes available, polling at `pollIntervalMs`,
 * up to `maxWaitMs`. Pure and deterministic when custom `now`/`sleep` are supplied in tests.
 */
export async function waitForWatchAiProviderSlot(params: {
  isSlotAvailable: () => boolean;
  maxWaitMs: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onWaitTick?: (elapsedMs: number) => void;
}): Promise<WaitForProviderSlotResult> {
  const now = params.now ?? (() => Date.now());
  const sleep =
    params.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }));
  const pollIntervalMs = Math.max(50, Math.floor(params.pollIntervalMs ?? 500));
  const maxWaitMs = Math.max(0, Math.floor(params.maxWaitMs));

  if (params.signal?.aborted) {
    return { acquired: false, waitedMs: 0, timedOut: false, aborted: true };
  }
  if (params.isSlotAvailable()) {
    return { acquired: true, waitedMs: 0, timedOut: false, aborted: false };
  }
  if (maxWaitMs === 0) {
    return { acquired: false, waitedMs: 0, timedOut: true, aborted: false };
  }

  const startedAt = now();
  while (true) {
    if (params.signal?.aborted) {
      return {
        acquired: false,
        waitedMs: Math.max(0, now() - startedAt),
        timedOut: false,
        aborted: true,
      };
    }
    const elapsed = Math.max(0, now() - startedAt);
    if (elapsed >= maxWaitMs) {
      return {
        acquired: false,
        waitedMs: elapsed,
        timedOut: true,
        aborted: false,
      };
    }
    const stepMs = Math.min(pollIntervalMs, maxWaitMs - elapsed);
    await sleep(stepMs);
    const nextElapsed = Math.max(0, now() - startedAt);
    params.onWaitTick?.(nextElapsed);
    if (params.signal?.aborted) {
      return {
        acquired: false,
        waitedMs: nextElapsed,
        timedOut: false,
        aborted: true,
      };
    }
    if (params.isSlotAvailable()) {
      return {
        acquired: true,
        waitedMs: nextElapsed,
        timedOut: false,
        aborted: false,
      };
    }
  }
}

export type WatchAiTargetResolution =
  | {
      ok: true;
      provider: ProviderConfig;
      model: string;
      source: 'manual' | 'device_default' | 'auto_local';
      label: string;
    }
  | {
      ok: false;
      provider: null;
      model: null;
      reason: string;
    };

export function resolveWatchAiTarget(params: {
  config?: Partial<WatchAiAnalysisConfig> | null;
  providers: ProviderConfig[];
  selectedProviderId?: string;
  selectedModel?: string;
  favoriteModelKeys?: string[];
  defaultModel?: DefaultModelRef | null;
}): WatchAiTargetResolution {
  const cfg = normalizeWatchAiAnalysisConfig(params.config);
  const providers = Array.isArray(params.providers) ? params.providers : [];
  const favSet = new Set(params.favoriteModelKeys ?? []);

  const pickModelForProvider = (
    prov: ProviderConfig,
    preferredModel?: string,
  ): string | null => {
    const models = Array.isArray(prov.models)
      ? prov.models.map((m) => m.trim()).filter(Boolean)
      : [];
    if (models.length === 0) return null;
    if (preferredModel && models.includes(preferredModel)) return preferredModel;
    const provFavs = new Set(
      Array.isArray(prov.favoriteModels) ? prov.favoriteModels : [],
    );
    const fav = models.find(
      (m) => provFavs.has(m) || favSet.has(`${prov.id}::${m}`),
    );
    return fav ?? models[0];
  };

  if (cfg.modelMode === 'manual') {
    if (!cfg.providerId) {
      return {
        ok: false,
        provider: null,
        model: null,
        reason: 'Не выбран провайдер для ручного ИИ-анализа.',
      };
    }
    const prov = providers.find((p) => p.id === cfg.providerId);
    if (!prov) {
      return {
        ok: false,
        provider: null,
        model: null,
        reason: 'Выбранный вручную провайдер не найден на этом устройстве.',
      };
    }
    const chosenModel = cfg.model || pickModelForProvider(prov);
    if (!chosenModel) {
      return {
        ok: false,
        provider: null,
        model: null,
        reason: `У провайдера «${prov.name}» не выбрана модель.`,
      };
    }
    return {
      ok: true,
      provider: prov,
      model: chosenModel,
      source: 'manual',
      label: `${chosenModel} · ${prov.name}`,
    };
  }

  // Prefer the device's configured Default Model when Watch has not overridden it manually
  const resolvedDefault = resolveDefaultModel(params.defaultModel, providers);
  if (resolvedDefault && resolvedDefault.provider.status !== 'unavailable') {
    return {
      ok: true,
      provider: resolvedDefault.provider,
      model: resolvedDefault.modelId,
      source: 'device_default',
      label: `${resolvedDefault.modelId} · ${resolvedDefault.provider.name}`,
    };
  }

  // Fallback auto_local: strictly local providers only, never silently calls cloud/paid APIs
  const localProvidersWithModels = providers.filter(
    (p) =>
      (!p.isOnline || isLocalProviderUrl(p.baseUrl)) &&
      Array.isArray(p.models) &&
      p.models.some((m) => m.trim().length > 0),
  );

  if (localProvidersWithModels.length === 0) {
    return {
      ok: false,
      provider: null,
      model: null,
      reason: 'Нет доступной локальной модели (авто-режим использует только локальные провайдеры).',
    };
  }

  const availableLocal = localProvidersWithModels.filter((p) => p.status !== 'unavailable');
  if (availableLocal.length === 0) {
    return {
      ok: false,
      provider: null,
      model: null,
      reason: 'Локальные провайдеры сейчас недоступны.',
    };
  }

  const ranked = [...availableLocal].sort((a, b) => {
    const score = (p: ProviderConfig) => {
      let s = 0;
      if (p.status === 'ok') s += 4;
      if (params.selectedProviderId && p.id === params.selectedProviderId) s += 2;
      return s;
    };
    return score(b) - score(a);
  });

  const chosenProvider = ranked[0];
  const preferredModel =
    params.selectedProviderId === chosenProvider.id ? params.selectedModel : undefined;
  const chosenModel = pickModelForProvider(chosenProvider, preferredModel);
  if (!chosenModel) {
    return {
      ok: false,
      provider: null,
      model: null,
      reason: 'У доступных локальных провайдеров пустой список моделей.',
    };
  }

  return {
    ok: true,
    provider: chosenProvider,
    model: chosenModel,
    source: 'auto_local',
    label: `${chosenModel} · ${chosenProvider.name}`,
  };
}

function isCiNoiseLineTs(line: string): boolean {
  const low = line.trim().toLowerCase();
  return (
    low.startsWith('post job cleanup') ||
    low.startsWith('cleaning up orphan processes') ||
    low.startsWith('stop and remove container:') ||
    low.startsWith('remove container network:') ||
    low.startsWith('temporarily overriding home=') ||
    low.startsWith('adding repository directory to the temporary git global config') ||
    low.startsWith('sha256 digest of uploaded artifact') ||
    low.startsWith('finalizing artifact upload') ||
    (low.startsWith('artifact ') && low.includes('successfully uploaded')) ||
    (low.startsWith('artifact ') && low.includes('successfully finalized')) ||
    low.startsWith('artifact download url:') ||
    low.startsWith('##[command]/usr/bin/docker ') ||
    low.startsWith('[command]/usr/bin/git config ') ||
    low.startsWith('[command]/usr/bin/git submodule foreach') ||
    low.startsWith('[command]/usr/bin/git version') ||
    low.startsWith('git version ') ||
    low.startsWith('github_network_')
  );
}

/**
 * Strips GitHub Actions upload-artifact / Post job cleanup noise while keeping failing
 * `Run ...` commands, full tracebacks, `file:line`, assertions, and Playwright `Call log:` selectors.
 */
export function extractRelevantCiLogExcerpt(raw: string, maxChars = 6500): string {
  const lines = raw.split(/\r?\n/);
  if (lines.length === 0) return '';

  const skip = new Array<boolean>(lines.length).fill(false);
  let skippingGroup = false;
  let seenFailure = false;

  for (let i = 0; i < lines.length; i += 1) {
    const low = lines[i].toLowerCase();
    const trimmedLow = low.trimStart();
    if (
      low.includes('##[error]') ||
      low.includes('traceback (most recent call last)') ||
      low.includes('assertionerror') ||
      low.includes('panicked at') ||
      low.includes('process completed with exit code')
    ) {
      seenFailure = true;
    }
    if (trimmedLow.startsWith('##[group]')) {
      skippingGroup =
        trimmedLow.includes('actions/upload-artifact') ||
        trimmedLow.includes('post job cleanup') ||
        trimmedLow.includes('complete job') ||
        trimmedLow.includes('post run ');
    } else if (trimmedLow.startsWith('##[endgroup]')) {
      skip[i] = skippingGroup;
      skippingGroup = false;
      continue;
    } else if (seenFailure && trimmedLow.startsWith('post job cleanup')) {
      skippingGroup = true;
    }
    if (skippingGroup || isCiNoiseLineTs(lines[i])) {
      skip[i] = true;
    }
  }

  const kept = lines.filter((_, i) => !skip[i]);
  const collapsed: string[] = [];
  let prevEllipsis = false;
  for (const line of kept) {
    const isEllipsis = line.trim() === '…';
    if (isEllipsis && prevEllipsis) continue;
    collapsed.push(line);
    prevEllipsis = isEllipsis;
  }

  const joined = collapsed.join('\n').trim();
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars)}\n…(обрезано снизу)…`;
}

export function buildWatchAiAnalysisPrompt(params: {
  projectName: string;
  remoteRepo?: string;
  branch?: string;
  eventKind: TriggerEventKind;
  eventTitle: string;
  summary: string;
  rawDetails: string;
  customFocus?: string;
  customInstructions?: string;
}): string {
  const instructions =
    params.customInstructions?.trim() || DEFAULT_WATCH_AI_INSTRUCTIONS;
  const focusBlock = params.customFocus?.trim()
    ? `\nФокус наблюдения по проекту: ${params.customFocus.trim()}`
    : '';
  const cleanedRaw = extractRelevantCiLogExcerpt(params.rawDetails.trim(), 14000);

  return [
    'Ты — агент-наблюдатель (Watch) системы mwai. Твоя задача — сделать точный технический разбор события и подготовить готовую Markdown-выжимку, от которой разработчик или другой ИИ-агент сможет сразу перейти к исправлению без чтения сырых логов.',
    '',
    `Проект: ${params.projectName}`,
    ...(params.remoteRepo ? [`Репозиторий: ${params.remoteRepo}`] : []),
    ...(params.branch ? [`Ветка: ${params.branch}`] : []),
    `Событие: ${params.eventKind} — ${params.eventTitle}`,
    `Краткий статус: ${params.summary}`,
    focusBlock,
    '',
    `Требования к отчёту: ${instructions}`,
    '',
    'Обязательные правила точности (НЕ давай общих советов вместо фактов):',
    '- Всегда сохраняй из лога точную упавшую команду/шаг (`Run ...`), путь к файлу и номер строки (`file:line`), имя упавшей функции/теста, текст исключения и стектрейс.',
    '- Для UI/E2E/unit-тестов обязательно выписывай селектор/локатор, таймаут, `Expected` vs `Actual`, `Call log` и конкретную проверяемую строку кода.',
    '- Не пересказывай служебный шум CI (`upload-artifact`, `Post job cleanup`, `docker rm`, `git config`).',
    '- Не выдумывай факты. Если во входном логе отсутствует файл, строка или локатор — прямо напиши, каких данных не хватило в выжимке.',
    '',
    'Строгий формат ответа (чистый Markdown на русском языке, БЕЗ обёртки ```markdown и БЕЗ лишних вступлений):',
    '## Краткий вывод',
    '(2–3 конкретных предложения: какая джоба/команда упала, в каком файле и строке, и точная причина)',
    '',
    '## Ключевые ошибки и замечания',
    '- **Джоба / шаг / команда:** ...',
    '- **Место сбоя:** `путь:строка` и упавшая строка кода (если есть в логе)',
    '- **Причина / детали:** текст ошибки, `Expected` / `Actual`, селектор или `Call log` (дословно из лога)',
    '',
    '## Что делать дальше',
    '1. (конкретное действие с указанием файла/строки/селектора из лога)',
    '',
    'Входные данные события / логи:',
    '```text',
    cleanedRaw || params.summary,
    '```',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

function stripThinkingAndFences(raw: string): string {
  let out = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = out.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  if (fenced) {
    out = fenced[1].trim();
  }
  return out;
}

export function composeWatchAiReportMarkdown(params: {
  projectName: string;
  eventKind: TriggerEventKind;
  eventTitle: string;
  modelLabel: string;
  branch?: string | null;
  runId?: number | string | null;
  webUrl?: string | null;
  updatedAt?: string;
  aiAnalysisMarkdown: string;
  rawDigestMarkdown?: string;
}): string {
  const cleanedAi = stripThinkingAndFences(params.aiAnalysisMarkdown);
  const ts = params.updatedAt || new Date().toISOString();
  const lines: string[] = [
    `# Watch AI-отчёт — ${params.projectName}`,
    '',
    `- **Событие:** \`${params.eventKind}\` — ${params.eventTitle}`,
    ...(params.branch ? [`- **Ветка:** \`${params.branch}\``] : []),
    ...(params.runId ? [`- **Run ID:** \`${params.runId}\``] : []),
    ...(params.webUrl ? [`- **Ссылка:** ${params.webUrl}`] : []),
    `- **Агент-анализатор:** \`${params.modelLabel}\``,
    `- **Сформировано:** ${ts}`,
    '',
    cleanedAi || '_Модель вернула пустой анализ._',
  ];

  const raw = params.rawDigestMarkdown?.trim();
  if (raw) {
    lines.push(
      '',
      '---',
      '',
      '<details>',
      '<summary>Исходная техническая выжимка (без ИИ)</summary>',
      '',
      raw.slice(0, 15000),
      '',
      '</details>',
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function extractShortAiSummaryForChat(
  aiAnalysisMarkdown: string,
  maxLen = 900,
): string {
  const cleaned = stripThinkingAndFences(aiAnalysisMarkdown);
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trimEnd()}…`;
}

export const DEFAULT_WATCH_DIGEST_TEMPLATE = `# {{project_name}} — Сводка наблюдения (Watch)

- **Обновлено:** {{updated_at}}
- **Репозиторий:** {{remote_repo}}
- **Локальная папка:** {{root_path}}
- **Ветка:** {{branch}}
- **Статус CI:** {{ci_status}}

## Архитектура и ключевые факты
{{overview}}

## Последние изменения (Git / Файлы / Релизы)
{{recent_changes}}

## Риски, сбои CI и открытые вопросы
{{alerts}}

## Текущий план
{{plan_summary}}
`;

export function createDefaultWatchConfig(): ProjectWatchConfig {
  return {
    enabled: false,
    intervalSec: 60,
    watchCi: true,
    watchGit: true,
    watchFiles: true,
    autoUpdateDigest: true,
    customFocus: '',
  };
}

export function createDefaultWatchState(): ProjectWatchState {
  return {
    running: false,
    checkCount: 0,
    lastError: null,
  };
}

export function isReadOnlyAgentPolicy(policy: AgentPolicy): boolean {
  return policy === 'plan' || policy === 'watch';
}

export function sanitizeProjectSlug(nameOrId: string): string {
  const cleaned = nameOrId
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'project';
}

/**
 * Normalizes a remote repository input (GitHub/GitLab/Gitea/Bitbucket URL or `owner/repo`)
 * into a clean `owner/repo` slug when possible, or trims the raw URL.
 */
export function normalizeRemoteRepoInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const cleanSlugPath = (path: string, multiSegmentGroup = false): string => {
    const noQuery = path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').replace(/\/+$/g, '');
    const parts = noQuery.split('/').filter(Boolean);
    if (parts.length < 2) return noQuery;
    if (!multiSegmentGroup && parts.length > 2) {
      return `${parts[0]}/${parts[1]}`;
    }
    if (multiSegmentGroup) {
      const dashIdx = parts.indexOf('-');
      if (dashIdx >= 2) {
        return parts.slice(0, dashIdx).join('/');
      }
      const trailingRoutes = new Set([
        'issues',
        'merge_requests',
        'pipelines',
        'jobs',
        'branches',
        'tags',
        'releases',
        'commits',
        'settings',
        'wiki',
      ]);
      if (parts.length > 2 && trailingRoutes.has(parts[parts.length - 1].toLowerCase())) {
        return parts.slice(0, -1).join('/');
      }
    }
    return parts.join('/');
  };

  // ssh://git@host/owner/repo.git
  const sshUrlMatch = trimmed.match(/^ssh:\/\/(?:[^@\s]+@)?([^/\s]+)\/([^\s#?]+)$/i);
  if (sshUrlMatch) {
    return cleanSlugPath(sshUrlMatch[2], sshUrlMatch[1].toLowerCase().includes('gitlab'));
  }

  // https://github.com/owner/repo(.git) -> owner/repo
  const httpsMatch = trimmed.match(
    /^https?:\/\/([^/\s]+)\/([^\s#?]+)(?:[?#].*)?$/i,
  );
  if (httpsMatch) {
    return cleanSlugPath(httpsMatch[2], httpsMatch[1].toLowerCase().includes('gitlab'));
  }

  // git@github.com:owner/repo.git -> owner/repo
  const sshMatch = trimmed.match(/^[^@\s]+@([^:\s]+):([^\s#?]+)$/i);
  if (sshMatch) {
    return cleanSlugPath(sshMatch[2], sshMatch[1].toLowerCase().includes('gitlab'));
  }

  // Bare known host without scheme: github.com/owner/repo
  const bareHostMatch = trimmed.match(
    /^(?:www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/([^\s#?]+)$/i,
  );
  if (bareHostMatch) {
    return cleanSlugPath(bareHostMatch[2], bareHostMatch[1].toLowerCase().includes('gitlab'));
  }

  return trimmed.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
}

export function formatPlanMarkdown(projectName: string, plan: ProjectTaskPlan | null | undefined): string {
  if (!plan) {
    return `# План проекта ${projectName}\n\n_Активный план пока не создан._\n`;
  }
  const lines: string[] = [
    `# ${plan.title || `План: ${projectName}`}`,
    '',
    `- **Цель:** ${plan.goal || '—'}`,
    `- **Обновлён:** ${plan.updatedAt}`,
    '',
    '## Шаги',
  ];
  for (const step of plan.steps) {
    const box =
      step.status === 'done'
        ? '[x]'
        : step.status === 'in_progress'
          ? '[-]'
          : step.status === 'blocked'
            ? '[!]'
            : '[ ]';
    const note = step.aiNote ? ` — _${step.aiNote}_` : '';
    lines.push(`- ${box} **${step.id}**: ${step.title} (\`${step.status}\`)${note}`);
  }
  if (plan.comments.length > 0) {
    lines.push('', '## Комментарии');
    for (const c of plan.comments) {
      const who = c.author === 'ai' ? 'ИИ' : 'Пользователь';
      const stepRef = c.stepId ? ` [${c.stepId}]` : '';
      lines.push(`- **${who}**${stepRef} (${c.createdAt}): ${c.text}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function renderWatchDigestMarkdown(params: {
  template?: string;
  project: Pick<ProjectSession, 'name' | 'rootPath' | 'remoteRepo' | 'gitBranch' | 'plan'>;
  updatedAt?: string;
  ciStatus?: string;
  overview?: string;
  recentChanges?: string;
  alerts?: string;
}): string {
  const tpl = params.template?.trim() || DEFAULT_WATCH_DIGEST_TEMPLATE;
  const plan = params.project.plan;
  const planSummary = plan
    ? `${plan.title} (${plan.steps.filter((s) => s.status === 'done').length}/${plan.steps.length} шагов выполнено)`
    : 'План не задан';

  const vars: Record<string, string> = {
    project_name: params.project.name || 'Проект',
    updated_at: params.updatedAt || new Date().toISOString(),
    remote_repo: params.project.remoteRepo?.trim() || 'не указан',
    root_path: params.project.rootPath?.trim() || '(только удалённый репозиторий)',
    branch: params.project.gitBranch || 'main',
    ci_status: params.ciStatus?.trim() || 'нет данных',
    overview: params.overview?.trim() || 'Проект подключён в режиме слежения (только чтение).',
    recent_changes: params.recentChanges?.trim() || 'Изменений пока не зафиксировано.',
    alerts: params.alerts?.trim() || 'Критических сбоев не обнаружено.',
    plan_summary: planSummary,
  };

  return tpl.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, key: string) => {
    return vars[key.toLowerCase()] ?? '';
  });
}

export const WATCH_KNOWLEDGE_STORAGE_KEY = 'mwai_watch_knowledge_docs_v1';

export interface KnowledgeDocEntry {
  projectSlug: string;
  relativeFile: string;
  content: string;
  updatedAt: string;
}

export function saveKnowledgeDocLocalMirror(
  projectSlug: string,
  relativeFile: string,
  content: string,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(WATCH_KNOWLEDGE_STORAGE_KEY);
    const map: Record<string, KnowledgeDocEntry> = raw ? JSON.parse(raw) : {};
    const key = `${projectSlug}/${relativeFile}`;
    map[key] = {
      projectSlug,
      relativeFile,
      content,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(WATCH_KNOWLEDGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function readKnowledgeDocLocalMirror(
  projectSlug: string,
  relativeFile: string,
): KnowledgeDocEntry | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(WATCH_KNOWLEDGE_STORAGE_KEY);
    if (!raw) return null;
    const map: Record<string, KnowledgeDocEntry> = JSON.parse(raw);
    return map[`${projectSlug}/${relativeFile}`] ?? null;
  } catch {
    return null;
  }
}
