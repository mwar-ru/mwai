import type { ActiveRequestSlot, AgentPolicy, PlatformKind, ProviderConfig } from '../types/mwai';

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

/**
 * Desktop Keep-Awake rule: prevents screen off / OS sleep ONLY on desktop platforms
 * while keepAwakeDesktop is enabled and at least one model request is running.
 * Always returns false on Android.
 */
export function shouldKeepAwake(
  keepAwakeEnabled: boolean,
  platform: PlatformKind,
  activeSlots: ActiveRequestSlot[],
): boolean {
  if (!keepAwakeEnabled) return false;
  if (platform === 'android') return false;
  return activeSlots.length > 0;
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
    'project_delete_file',
    'project_generate_svg',
    'project_generate_image',
    'project_generate_icon',
    'project_generate_audio',
    'project_run_command',
    'git_commit',
    'git_push',
    'git_restore',
    'git_repair_state',
  ]);
  return !mutatingTools.has(toolName);
}
