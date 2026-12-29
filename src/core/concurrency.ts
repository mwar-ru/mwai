import type {
  ActiveRequestSlot,
  AgentPolicy,
  KeepAwakeMode,
  PlatformKind,
  ProjectSession,
  ProviderConfig,
} from '../types/mwai';

export interface ConcurrencyCheckResult {
  allowed: boolean;
  activeCount: number;
  limit: number;
  reason?: string;
}

export function getEffectiveConcurrencyLimit(provider: ProviderConfig): number {
  if (!provider.allowParallel) {
    return 1;
  }
  return Math.max(1, Math.floor(provider.maxConcurrent || 1));
}

export function countActiveForProvider(
  providerId: string,
  activeSlots: ActiveRequestSlot[],
): number {
  return activeSlots.filter((slot) => slot.providerId === providerId).length;
}

export function canAcquireProviderSlot(
  provider: ProviderConfig,
  activeSlots: ActiveRequestSlot[],
): ConcurrencyCheckResult {
  if (provider.status === 'unavailable') {
    return {
      allowed: false,
      activeCount: countActiveForProvider(provider.id, activeSlots),
      limit: getEffectiveConcurrencyLimit(provider),
      reason: `Провайдер «${provider.name}» недоступен.`,
    };
  }

  const activeCount = countActiveForProvider(provider.id, activeSlots);
  const limit = getEffectiveConcurrencyLimit(provider);

  if (activeCount >= limit) {
    return {
      allowed: false,
      activeCount,
      limit,
      reason: `Провайдер «${provider.name}» занят (${activeCount}/${limit}). У провайдера включено ограничение параллельности — дождитесь завершения ответа или переключитесь на другого провайдера.`,
    };
  }

  return {
    allowed: true,
    activeCount,
    limit,
  };
}

export function isProviderLocked(
  provider: ProviderConfig,
  activeSlots: ActiveRequestSlot[],
): boolean {
  return !canAcquireProviderSlot(provider, activeSlots).allowed;
}

export const KEEP_AWAKE_MODES: ReadonlyArray<{
  value: KeepAwakeMode;
  label: string;
  hint: string;
}> = [
  {
    value: 'off',
    label: 'Не запрещать',
    hint: 'Система управляет выключением экрана и сном ПК как обычно.',
  },
  {
    value: 'model',
    label: 'При работе модели',
    hint: 'Экран не гаснет, пока активен хотя бы один запрос к модели в чате или проекте.',
  },
  {
    value: 'model_and_watch',
    label: 'Модель и Watch',
    hint: 'Экран не гаснет во время запросов к модели и пока Watch запущен хотя бы в одном проекте.',
  },
  {
    value: 'always',
    label: 'Всегда',
    hint: 'Экран не гаснет и ПК не уходит в сон всё время, пока открыто приложение mwai.',
  },
];

export type KeepAwakeTrigger = 'model' | 'watch' | 'always';

export interface KeepAwakeEvaluation {
  active: boolean;
  mode: KeepAwakeMode;
  activeRequestCount: number;
  activeWatchProjectIds: string[];
  activeTriggers: KeepAwakeTrigger[];
}

export const KEEP_AWAKE_STORAGE_KEY = 'mwai_keep_awake_mode_v1';

export function parseStoredKeepAwakeMode(raw?: string | null): KeepAwakeMode | null {
  const trimmed = (raw ?? '').trim();
  if (
    trimmed === 'off' ||
    trimmed === 'model' ||
    trimmed === 'model_and_watch' ||
    trimmed === 'always'
  ) {
    return trimmed;
  }
  return null;
}

export function normalizeKeepAwakeMode(
  mode?: KeepAwakeMode | string | null,
  legacyEnabled?: boolean,
): KeepAwakeMode {
  const parsed = parseStoredKeepAwakeMode(typeof mode === 'string' ? mode : null);
  if (parsed) return parsed;
  return legacyEnabled === false ? 'off' : 'model';
}

export function resolveHydratedKeepAwakeMode(input: {
  dedicatedLocalMode?: KeepAwakeMode | string | null;
  workspaceLocalMode?: KeepAwakeMode | string | null;
  workspaceLegacyEnabled?: boolean;
  backendSavedMode?: KeepAwakeMode | string | null;
}): KeepAwakeMode {
  const backend = parseStoredKeepAwakeMode(
    typeof input.backendSavedMode === 'string' ? input.backendSavedMode : null,
  );
  if (backend) return backend;
  const dedicated = parseStoredKeepAwakeMode(
    typeof input.dedicatedLocalMode === 'string' ? input.dedicatedLocalMode : null,
  );
  if (dedicated) return dedicated;
  return normalizeKeepAwakeMode(input.workspaceLocalMode, input.workspaceLegacyEnabled);
}

export function getActiveWatchProjectIds(projects: readonly ProjectSession[]): string[] {
  const unique = new Set<string>();
  for (const project of projects) {
    if (project.policy === 'watch' && Boolean(project.watchState?.running)) {
      const trimmed = project.id.trim();
      if (trimmed) unique.add(trimmed);
    }
  }
  return Array.from(unique).sort();
}

export function evaluateKeepAwake(input: {
  mode?: KeepAwakeMode | string | null;
  legacyEnabled?: boolean;
  platform: PlatformKind;
  activeSlots: readonly ActiveRequestSlot[];
  activeWatchProjectIds?: readonly string[];
}): KeepAwakeEvaluation {
  const mode = normalizeKeepAwakeMode(input.mode, input.legacyEnabled);
  const watchIdsSet = new Set<string>();
  for (const rawId of input.activeWatchProjectIds ?? []) {
    const trimmed = typeof rawId === 'string' ? rawId.trim() : '';
    if (trimmed) watchIdsSet.add(trimmed);
  }
  const activeWatchProjectIds = Array.from(watchIdsSet).sort();
  const activeRequestCount = input.activeSlots.length;

  if (input.platform === 'android' || mode === 'off') {
    return {
      active: false,
      mode,
      activeRequestCount,
      activeWatchProjectIds,
      activeTriggers: [],
    };
  }

  const activeTriggers: KeepAwakeTrigger[] = [];
  if (activeRequestCount > 0) {
    activeTriggers.push('model');
  }
  if ((mode === 'model_and_watch' || mode === 'always') && activeWatchProjectIds.length > 0) {
    activeTriggers.push('watch');
  }
  if (mode === 'always') {
    activeTriggers.push('always');
  }

  return {
    active: activeTriggers.length > 0,
    mode,
    activeRequestCount,
    activeWatchProjectIds,
    activeTriggers,
  };
}

export function describeKeepAwakeState(evaluation: KeepAwakeEvaluation): {
  statusLabel: string;
  tooltip: string;
} {
  if (evaluation.mode === 'off') {
    return {
      statusLabel: 'Отключён',
      tooltip: 'Удержание экрана отключено (ОС управляет сном как обычно)',
    };
  }

  if (evaluation.active) {
    const parts: string[] = [];
    if (evaluation.activeTriggers.includes('model')) {
      parts.push(`запросы к модели: ${evaluation.activeRequestCount}`);
    }
    if (evaluation.activeTriggers.includes('watch')) {
      parts.push(`Watch-проекты: ${evaluation.activeWatchProjectIds.length}`);
    }
    if (evaluation.activeTriggers.includes('always') && parts.length === 0) {
      parts.push('режим «Всегда пока открыто приложение»');
    } else if (evaluation.activeTriggers.includes('always')) {
      parts.push('режим «Всегда»');
    }
    const details = parts.join(', ');
    return {
      statusLabel: `Активен (${details})`,
      tooltip: `Экран ПК удерживается от сна (${details})`,
    };
  }

  if (evaluation.mode === 'model_and_watch') {
    return {
      statusLabel: 'Ожидание (модель или Watch)',
      tooltip: 'Ожидание: экран не погаснет при запуске запроса к модели или режима Watch',
    };
  }

  return {
    statusLabel: 'Ожидание (при работе модели)',
    tooltip: 'Ожидание: экран не погаснет при запуске запроса к модели',
  };
}

/**
 * Desktop Keep-Awake rule: prevents screen off / OS sleep ONLY on desktop platforms
 * while keep-awake mode allows it and at least one configured trigger is active.
 * Always returns false on Android.
 */
export function shouldKeepAwake(
  keepAwakeSetting: boolean | KeepAwakeMode | undefined,
  platform: PlatformKind,
  activeSlots: readonly ActiveRequestSlot[],
  activeWatchProjectIds: readonly string[] = [],
): boolean {
  const mode =
    typeof keepAwakeSetting === 'boolean'
      ? keepAwakeSetting
        ? 'model'
        : 'off'
      : normalizeKeepAwakeMode(keepAwakeSetting, true);
  return evaluateKeepAwake({
    mode,
    platform,
    activeSlots,
    activeWatchProjectIds,
  }).active;
}

/**
 * Automatically creates a clean, concise chat title from the user's opening prompt.
 */
export function autoGenerateChatTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#*_`>\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return 'Новый чат';
  }
  if (cleaned.length <= 42) {
    return cleaned;
  }
  const cut = cleaned.slice(0, 42);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > 18 ? cut.slice(0, lastSpace) : cut;
  return `${base.trim()}…`;
}

export function isAgentToolAllowed(policy: AgentPolicy, toolName: string): boolean {
  if (policy !== 'plan' && policy !== 'watch') return true;
  const mutatingTools = new Set([
    'project_write_file',
    'project_edit_file',
    'project_multi_edit',
    'project_delete_file',
    'project_delete_directory',
    'project_generate_svg',
    'project_generate_image',
    'project_generate_icon',
    'project_generate_audio',
    'project_generate_document',
    'project_edit_document',
    'project_run_command',
    'git_commit',
    'git_push',
    'git_restore',
    'git_repair_state',
  ]);
  return !mutatingTools.has(toolName);
}
