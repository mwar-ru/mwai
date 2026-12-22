import type {
  GitServiceKind,
  McpServerConfig,
  PlatformKind,
  PlatformPathsConfig,
  ProviderConfig,
  SelfLearningRule,
  SettingsState,
  SettingsSyncHistoryEntry,
  SlashCommandConfig,
} from '../types/mwai';

export const POLLINATIONS_PROVIDER_ID = 'pollinations';
export const POLLINATIONS_DEFAULT_MODEL = 'openai-fast';
export const POLLINATIONS_BASE_URL = 'https://text.pollinations.ai/openai';
export const MAX_SETTINGS_SYNC_HISTORY = 20;

export const GIT_SERVICE_PRESETS: Array<{
  id: GitServiceKind;
  label: string;
  defaultUrl: string;
  tokenHint: string;
}> = [
  {
    id: 'github',
    label: 'GitHub',
    defaultUrl: 'https://github.com',
    tokenHint: 'ghp_… или github_pat_… (repo, workflow)',
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    defaultUrl: 'https://gitlab.com',
    tokenHint: 'glpat-… (write_repository, read_api)',
  },
  {
    id: 'gitea',
    label: 'Gitea / Forgejo',
    defaultUrl: 'https://gitea.example.com',
    tokenHint: 'Персональный токен доступа',
  },
  {
    id: 'bitbucket',
    label: 'Bitbucket',
    defaultUrl: 'https://bitbucket.org',
    tokenHint: 'App Password (Repositories: Write)',
  },
  {
    id: 'custom',
    label: 'Другой Git-сервис',
    defaultUrl: 'https://git.example.com',
    tokenHint: 'Токен доступа / PAT',
  },
];

export interface PortableSettingsPayload {
  format: 'mwai-settings-v2';
  exportedAt: string;
  appVersion: string;
  sourcePlatform?: PlatformKind;
  exportedByDevice?: string;
  platformPaths?: Partial<Record<PlatformKind, PlatformPathsConfig>>;
  changeHistory?: SettingsSyncHistoryEntry[];
  settings: Partial<SettingsState>;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
}

export function isPortablePlaceholderPath(rawPath?: string | null): boolean {
  const trimmed = (rawPath ?? '').trim();
  if (!trimmed) return true;
  return trimmed.startsWith('<AppData>') || trimmed.startsWith('~/') || trimmed.startsWith('~\\');
}

export function detectPathStylePlatform(rawPath?: string | null): PlatformKind | 'portable' | 'posix' {
  const trimmed = (rawPath ?? '').trim();
  if (!trimmed || isPortablePlaceholderPath(trimmed)) return 'portable';
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\')) {
    return 'windows';
  }
  if (
    trimmed.startsWith('/storage/') ||
    trimmed.startsWith('/sdcard/') ||
    trimmed.startsWith('/data/user/') ||
    trimmed.startsWith('/data/data/') ||
    trimmed.startsWith('content://')
  ) {
    return 'android';
  }
  if (
    trimmed.startsWith('/Users/') ||
    trimmed.startsWith('/Volumes/') ||
    trimmed.startsWith('/Applications/')
  ) {
    return 'macos';
  }
  if (
    trimmed.startsWith('/home/') ||
    trimmed.startsWith('/mnt/') ||
    trimmed.startsWith('/var/') ||
    trimmed.startsWith('/opt/') ||
    trimmed.startsWith('/etc/')
  ) {
    return 'linux';
  }
  if (trimmed.startsWith('/')) {
    return 'posix';
  }
  return 'portable';
}

/**
 * Checks whether an OS-specific filesystem path can safely be applied on `targetPlatform`.
 * Portable tokens (`<AppData>/...`) and empty strings are always compatible.
 * Desktop paths (`C:\...`, `/Users/...`, `/home/...`) are never applied on Android and vice versa.
 */
export function isPathCompatibleWithPlatform(
  rawPath: string | undefined | null,
  targetPlatform: PlatformKind,
): boolean {
  const style = detectPathStylePlatform(rawPath);
  if (style === 'portable') return true;
  if (style === 'windows') return targetPlatform === 'windows';
  if (style === 'android') return targetPlatform === 'android';
  if (style === 'macos') return targetPlatform === 'macos';
  if (style === 'linux') return targetPlatform === 'linux';
  if (style === 'posix') {
    return targetPlatform === 'linux' || targetPlatform === 'macos' || targetPlatform === 'android';
  }
  return true;
}

export function extractPlatformPathsFromSettings(settings: Partial<SettingsState>): PlatformPathsConfig {
  const out: PlatformPathsConfig = {};
  if (typeof settings.chatsFolder === 'string' && settings.chatsFolder.trim()) {
    out.chatsFolder = settings.chatsFolder.trim();
  }
  if (typeof settings.projectsContextFolder === 'string' && settings.projectsContextFolder.trim()) {
    out.projectsContextFolder = settings.projectsContextFolder.trim();
  }
  if (typeof settings.watchKnowledgeFolder === 'string' && settings.watchKnowledgeFolder.trim()) {
    out.watchKnowledgeFolder = settings.watchKnowledgeFolder.trim();
  }
  return out;
}

export function sanitizePlatformPathsForTarget(
  paths: PlatformPathsConfig | undefined,
  targetPlatform: PlatformKind,
): PlatformPathsConfig {
  if (!paths) return {};
  const out: PlatformPathsConfig = {};
  if (paths.chatsFolder && isPathCompatibleWithPlatform(paths.chatsFolder, targetPlatform)) {
    out.chatsFolder = paths.chatsFolder;
  }
  if (
    paths.projectsContextFolder &&
    isPathCompatibleWithPlatform(paths.projectsContextFolder, targetPlatform)
  ) {
    out.projectsContextFolder = paths.projectsContextFolder;
  }
  if (
    paths.watchKnowledgeFolder &&
    isPathCompatibleWithPlatform(paths.watchKnowledgeFolder, targetPlatform)
  ) {
    out.watchKnowledgeFolder = paths.watchKnowledgeFolder;
  }
  return out;
}

export function appendSettingsSyncHistory(
  existing: SettingsSyncHistoryEntry[] | undefined,
  entry: SettingsSyncHistoryEntry,
  maxEntries = MAX_SETTINGS_SYNC_HISTORY,
): SettingsSyncHistoryEntry[] {
  const cleanExisting = Array.isArray(existing) ? existing : [];
  const deduped = cleanExisting.filter((item) => item && item.id !== entry.id);
  return [entry, ...deduped].slice(0, Math.max(1, maxEntries));
}

/**
 * Pure mirror of the Rust backup pruning policy:
 * always keeps at least 1 newest backup per unique device + platform,
 * then fills up to `maxTotal` with the newest snapshots overall.
 */
export function selectBackupsToKeep<
  T extends { path: string; deviceName: string; platform: string; savedAt: string },
>(backups: T[], maxTotal = 12): T[] {
  const sorted = [...backups].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  if (sorted.length <= maxTotal) return sorted;

  const keptPaths = new Set<string>();
  const seenDevices = new Set<string>();

  for (const item of sorted) {
    const key = `${item.deviceName.trim().toLowerCase()}::${item.platform.trim().toLowerCase()}`;
    if (!seenDevices.has(key)) {
      seenDevices.add(key);
      keptPaths.add(item.path);
    }
  }
  for (const item of sorted) {
    if (keptPaths.size >= maxTotal) break;
    keptPaths.add(item.path);
  }
  return sorted.filter((item) => keptPaths.has(item.path));
}

function stableJson(val: unknown): string {
  try {
    return JSON.stringify(val ?? null);
  } catch {
    return '';
  }
}

/**
 * Computes a short, human-readable list of changed settings between two portable snapshots
 * for display inside the "Живой файл синхронизации настроек" history log.
 */
export function computePortableSettingsDiff(
  prev: Partial<PortableSettingsPayload> | null | undefined,
  next: {
    settings: Partial<SettingsState>;
    providers: ProviderConfig[];
    mcpServers: McpServerConfig[];
    slashCommands: SlashCommandConfig[];
    selfLearningRules: SelfLearningRule[];
    platform?: PlatformKind;
  },
): string[] {
  if (!prev || !prev.settings) {
    return ['Первичное сохранение конфигурации'];
  }
  const ps = prev.settings;
  const ns = next.settings;
  const changes: string[] = [];

  if (ps.theme !== ns.theme && ns.theme) {
    changes.push(`Тема: ${ps.theme ?? '—'} → ${ns.theme}`);
  }
  if (
    ps.accentColor !== ns.accentColor ||
    ps.wallpaper !== ns.wallpaper ||
    ps.bubbleSurfaceMode !== ns.bubbleSurfaceMode ||
    ps.uiScaleLandscape !== ns.uiScaleLandscape ||
    ps.uiScalePortrait !== ns.uiScalePortrait
  ) {
    changes.push('Оформление / масштаб');
  }
  if (
    ps.gitAuthorName !== ns.gitAuthorName ||
    ps.gitAuthorEmail !== ns.gitAuthorEmail ||
    ps.gitService !== ns.gitService ||
    ps.gitServiceUrl !== ns.gitServiceUrl
  ) {
    changes.push('Профиль Git');
  }
  if (stableJson(ps.telegramConfig) !== stableJson(ns.telegramConfig)) {
    changes.push('Telegram-триггеры');
  }
  if (
    ps.allowLocalShellTool !== ns.allowLocalShellTool ||
    ps.maxAgentSteps !== ns.maxAgentSteps ||
    ps.unlimitedAgentSteps !== ns.unlimitedAgentSteps ||
    ps.autoSelfLearn !== ns.autoSelfLearn ||
    ps.autoCompactThresholdPct !== ns.autoCompactThresholdPct ||
    ps.webSearchEnabled !== ns.webSearchEnabled
  ) {
    changes.push('Параметры агента');
  }
  if (stableJson(ps.promptTemplates) !== stableJson(ns.promptTemplates)) {
    changes.push('Шаблоны системных промптов');
  }
  if (stableJson(ps.generationParams) !== stableJson(ns.generationParams)) {
    changes.push('Параметры генерации');
  }
  if (stableJson(ps.modelContextOverrides) !== stableJson(ns.modelContextOverrides)) {
    changes.push('Контекст моделей (n_ctx)');
  }
  if (stableJson(ps.modelReasoningOverrides) !== stableJson(ns.modelReasoningOverrides)) {
    changes.push('Форсирование рассуждения моделей');
  }

  const prevPlat = next.platform ?? ns.platform;
  const prevPlatPaths = prevPlat ? prev.platformPaths?.[prevPlat] : undefined;
  const nextPlatPaths = extractPlatformPathsFromSettings(ns);
  if (prevPlat && stableJson(prevPlatPaths ?? {}) !== stableJson(nextPlatPaths)) {
    changes.push(`Пути (${prevPlat})`);
  }

  const prevProv = Array.isArray(prev.providers) ? prev.providers : [];
  const nextProv = next.providers;
  if (stableJson(stripSecretsFromProviders(prevProv)) !== stableJson(stripSecretsFromProviders(nextProv))) {
    if (prevProv.length !== nextProv.length) {
      changes.push(`Провайдеры: ${prevProv.length} → ${nextProv.length}`);
    } else {
      const favChanged = prevProv.some(
        (p, idx) => stableJson(p.favoriteModels) !== stableJson(nextProv[idx]?.favoriteModels),
      );
      changes.push(favChanged ? 'Провайдеры и избранные модели' : 'Провайдеры и список моделей');
    }
  }

  const prevMcp = Array.isArray(prev.mcpServers) ? prev.mcpServers : [];
  if (stableJson(stripSecretsFromMcp(prevMcp)) !== stableJson(stripSecretsFromMcp(next.mcpServers))) {
    changes.push(`MCP-серверы (${next.mcpServers.length})`);
  }

  const prevCmds = Array.isArray(prev.slashCommands) ? prev.slashCommands : [];
  if (stableJson(prevCmds) !== stableJson(next.slashCommands)) {
    changes.push(`Slash-команды (${next.slashCommands.length})`);
  }

  const prevRules = Array.isArray(prev.selfLearningRules) ? prev.selfLearningRules : [];
  if (stableJson(prevRules) !== stableJson(next.selfLearningRules)) {
    changes.push(`Правила памяти (${next.selfLearningRules.length})`);
  }

  return changes.slice(0, 6);
}

export function buildPollinationsProvider(): ProviderConfig {
  return {
    id: POLLINATIONS_PROVIDER_ID,
    name: 'Pollinations AI (Free)',
    baseUrl: POLLINATIONS_BASE_URL,
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: [POLLINATIONS_DEFAULT_MODEL, 'openai'],
    favoriteModels: [POLLINATIONS_DEFAULT_MODEL],
    contextLength: 32768,
    reasoningEfforts: ['none', 'low', 'medium'],
    status: 'ok',
    timeoutSec: 180,
  };
}

/**
 * Ensures Pollinations AI is available out of the box so first launch works
 * without entering any API key. If the user already has providers configured,
 * adds `openai-fast` to Pollinations' favoriteModels non-destructively.
 */
export function ensurePollinationsProvider(providers: ProviderConfig[]): {
  providers: ProviderConfig[];
  added: boolean;
  favorited: boolean;
} {
  const existingIdx = providers.findIndex(
    (p) =>
      p.id === POLLINATIONS_PROVIDER_ID ||
      p.baseUrl.toLowerCase().includes('text.pollinations.ai'),
  );
  if (existingIdx === -1) {
    return {
      providers: [buildPollinationsProvider(), ...providers],
      added: true,
      favorited: true,
    };
  }
  const existing = providers[existingIdx];
  const hasModel = existing.models.includes(POLLINATIONS_DEFAULT_MODEL);
  const hasFav = existing.favoriteModels.includes(POLLINATIONS_DEFAULT_MODEL);
  if (hasModel && hasFav) {
    return { providers, added: false, favorited: false };
  }
  const next = providers.slice();
  next[existingIdx] = {
    ...existing,
    models: hasModel
      ? existing.models
      : [POLLINATIONS_DEFAULT_MODEL, ...existing.models],
    favoriteModels: hasFav
      ? existing.favoriteModels
      : [POLLINATIONS_DEFAULT_MODEL, ...existing.favoriteModels],
  };
  return { providers: next, added: false, favorited: !hasFav };
}

/**
 * Strips all secret tokens and masked keys before writing portable settings
 * exports or cross-device sync files (e.g. OneDrive/Dropbox/Syncthing).
 */
export function stripSecretsFromSettings(settings: SettingsState): Partial<SettingsState> {
  const copy: Partial<SettingsState> = { ...settings };
  delete copy.gitServiceToken;
  delete copy.settingsSyncFilePath;
  delete copy.settingsSyncEnabled;
  delete copy.settingsSyncLastSyncedAt;
  delete copy.settingsSyncHistory;
  // Remote Host / Remote Client and host OS startup settings are strictly device-local
  delete copy.remoteHostEnabled;
  delete copy.remoteHostAutoStart;
  delete copy.remoteHostPort;
  delete copy.remoteHostToken;
  delete copy.remoteHostAllowRememberToken;
  delete copy.remoteConnectedHost;
  delete copy.remoteClientDeviceName;
  delete copy.minimizeToTray;
  delete copy.autostartEnabled;
  if (copy.telegramConfig) {
    copy.telegramConfig = {
      ...copy.telegramConfig,
      botToken: undefined,
    };
  }
  return copy;
}

export function stripSecretsFromProviders(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.map((p) => ({
    ...p,
    apiKeyMasked: undefined,
  }));
}

export function stripSecretsFromMcp(servers: McpServerConfig[]): McpServerConfig[] {
  return servers.map((s) => ({
    ...s,
    authToken: undefined,
  }));
}

export function buildPortableSettingsJson(input: {
  appVersion: string;
  settings: SettingsState;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  deviceName?: string;
  previousPayload?: Partial<PortableSettingsPayload> | null;
  existingHistory?: SettingsSyncHistoryEntry[];
  changeSummaryOverride?: string[];
}): string {
  const nowIso = new Date().toISOString();
  const sourcePlatform = input.settings.platform;
  const deviceName =
    input.deviceName?.trim() ||
    input.settings.remoteClientDeviceName?.trim() ||
    `${sourcePlatform.toUpperCase()} устройство`;

  const strippedSettings = stripSecretsFromSettings(input.settings);
  const strippedProviders = stripSecretsFromProviders(input.providers);
  const strippedMcp = stripSecretsFromMcp(input.mcpServers);
  const clonedCommands = input.slashCommands.map((c) => ({ ...c }));
  const clonedRules = input.selfLearningRules.map((r) => ({ ...r }));

  // Preserve OS-specific paths for every platform in the shared sync file without overwriting other OSes
  const mergedPlatformPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(input.settings.platformPaths ?? {}),
    ...(input.previousPayload?.platformPaths ?? {}),
  };
  const currentOsPaths = sanitizePlatformPathsForTarget(
    extractPlatformPathsFromSettings(input.settings),
    sourcePlatform,
  );
  if (Object.keys(currentOsPaths).length > 0) {
    mergedPlatformPaths[sourcePlatform] = {
      ...(mergedPlatformPaths[sourcePlatform] ?? {}),
      ...currentOsPaths,
    };
  }

  const baseHistory =
    input.previousPayload?.changeHistory ??
    input.existingHistory ??
    input.settings.settingsSyncHistory ??
    [];

  const diffItems =
    input.changeSummaryOverride && input.changeSummaryOverride.length > 0
      ? input.changeSummaryOverride
      : computePortableSettingsDiff(input.previousPayload, {
          settings: strippedSettings,
          providers: strippedProviders,
          mcpServers: strippedMcp,
          slashCommands: clonedCommands,
          selfLearningRules: clonedRules,
          platform: sourcePlatform,
        });

  const nextHistory =
    diffItems.length > 0
      ? appendSettingsSyncHistory(baseHistory, {
          id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: nowIso,
          deviceName,
          platform: sourcePlatform,
          changes: diffItems,
        })
      : baseHistory.slice(0, MAX_SETTINGS_SYNC_HISTORY);

  // Also keep strippedSettings.platformPaths in sync so older readers preserve it
  strippedSettings.platformPaths = mergedPlatformPaths;

  const payload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: nowIso,
    appVersion: input.appVersion,
    sourcePlatform,
    exportedByDevice: deviceName,
    platformPaths: mergedPlatformPaths,
    changeHistory: nextHistory,
    settings: strippedSettings,
    providers: strippedProviders,
    mcpServers: strippedMcp,
    slashCommands: clonedCommands,
    selfLearningRules: clonedRules,
  };
  return JSON.stringify(payload, null, 2);
}

export interface MergedPortableSettingsResult {
  appVersion: string;
  exportedAt: string;
  sourcePlatform?: PlatformKind;
  exportedByDevice?: string;
  changeHistory: SettingsSyncHistoryEntry[];
  skippedIncompatiblePaths: string[];
  rawPayload: PortableSettingsPayload;
  settings: SettingsState;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  summary: string;
}

/**
 * Parses a portable `mwai-settings-v2` (or full `mwai-backup-v2`) JSON payload
 * and merges all non-secret settings while preserving device-local tokens,
 * sync-file bindings, and OS-specific paths.
 */
export function parseAndMergePortableSettings(
  rawJson: string,
  current: {
    settings: SettingsState;
    providers: ProviderConfig[];
    mcpServers: McpServerConfig[];
    slashCommands: SlashCommandConfig[];
    selfLearningRules: SelfLearningRule[];
  },
): MergedPortableSettingsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Некорректный JSON настроек: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Файл не содержит JSON-объект настроек mwai.');
  }

  const obj = parsed as Partial<PortableSettingsPayload> & { format?: string };
  if (
    obj.format !== 'mwai-settings-v2' &&
    obj.format !== 'mwai-backup-v2' &&
    !obj.settings &&
    !Array.isArray(obj.providers)
  ) {
    throw new Error('Неподдерживаемый формат файла настроек mwai.');
  }

  const targetPlatform = current.settings.platform;
  const incomingSettings =
    obj.settings && typeof obj.settings === 'object' ? obj.settings : {};
  const sourcePlatform: PlatformKind | undefined =
    obj.sourcePlatform ?? incomingSettings.platform;

  const incomingPlatformPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(incomingSettings.platformPaths ?? {}),
    ...(obj.platformPaths ?? {}),
  };

  // Preserve OS-specific paths for every platform without overwriting incompatible OSes
  const mergedPlatformPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(current.settings.platformPaths ?? {}),
    ...incomingPlatformPaths,
  };
  const currentOwnPaths = sanitizePlatformPathsForTarget(
    extractPlatformPathsFromSettings(current.settings),
    targetPlatform,
  );
  if (Object.keys(currentOwnPaths).length > 0 && !mergedPlatformPaths[targetPlatform]) {
    mergedPlatformPaths[targetPlatform] = currentOwnPaths;
  }

  const skippedIncompatiblePaths: string[] = [];
  const resolveOsPath = (
    field: keyof PlatformPathsConfig,
    currentVal: string | undefined,
  ): string | undefined => {
    const dedicated = incomingPlatformPaths[targetPlatform]?.[field];
    if (dedicated && isPathCompatibleWithPlatform(dedicated, targetPlatform)) {
      return dedicated;
    }
    const rawIncoming = incomingSettings[field];
    if (typeof rawIncoming === 'string' && rawIncoming.trim()) {
      const compatible = isPathCompatibleWithPlatform(rawIncoming, targetPlatform);
      const sameOsOrPortable =
        !sourcePlatform ||
        sourcePlatform === targetPlatform ||
        isPortablePlaceholderPath(rawIncoming);
      if (compatible && sameOsOrPortable) {
        return rawIncoming;
      }
      if (!compatible || !sameOsOrPortable) {
        skippedIncompatiblePaths.push(`${field}: ${rawIncoming}`);
      }
    }
    return currentVal;
  };

  const resolvedChatsFolder =
    resolveOsPath('chatsFolder', current.settings.chatsFolder) ?? current.settings.chatsFolder;
  const resolvedProjectsContextFolder =
    resolveOsPath('projectsContextFolder', current.settings.projectsContextFolder) ??
    current.settings.projectsContextFolder;
  const resolvedWatchKnowledgeFolder = resolveOsPath(
    'watchKnowledgeFolder',
    current.settings.watchKnowledgeFolder,
  );

  // Also ensure mergedPlatformPaths[targetPlatform] reflects the resolved paths for this OS
  mergedPlatformPaths[targetPlatform] = sanitizePlatformPathsForTarget(
    {
      chatsFolder: resolvedChatsFolder,
      projectsContextFolder: resolvedProjectsContextFolder,
      watchKnowledgeFolder: resolvedWatchKnowledgeFolder,
    },
    targetPlatform,
  );

  const mergedTelegram =
    incomingSettings.telegramConfig || current.settings.telegramConfig
      ? {
          ...(current.settings.telegramConfig ?? incomingSettings.telegramConfig!),
          ...(incomingSettings.telegramConfig ?? {}),
          botToken: current.settings.telegramConfig?.botToken,
        }
      : undefined;

  const mergedHistory: SettingsSyncHistoryEntry[] = Array.isArray(obj.changeHistory)
    ? obj.changeHistory.slice(0, MAX_SETTINGS_SYNC_HISTORY)
    : (current.settings.settingsSyncHistory ?? []).slice(0, MAX_SETTINGS_SYNC_HISTORY);

  // Merge settings while strictly preserving device-local tokens, sync config, and OS-safe paths
  const mergedSettings: SettingsState = {
    ...current.settings,
    ...incomingSettings,
    chatsFolder: resolvedChatsFolder,
    projectsContextFolder: resolvedProjectsContextFolder,
    watchKnowledgeFolder: resolvedWatchKnowledgeFolder,
    platformPaths: mergedPlatformPaths,
    settingsSyncHistory: mergedHistory,
    ...(mergedTelegram ? { telegramConfig: mergedTelegram } : {}),
    gitServiceToken: current.settings.gitServiceToken,
    settingsSyncEnabled: current.settings.settingsSyncEnabled,
    settingsSyncFilePath: current.settings.settingsSyncFilePath,
    settingsSyncLastSyncedAt: new Date().toISOString(),
    remoteHostEnabled: current.settings.remoteHostEnabled,
    remoteHostAutoStart: current.settings.remoteHostAutoStart,
    remoteHostPort: current.settings.remoteHostPort,
    remoteHostToken: current.settings.remoteHostToken,
    remoteHostAllowRememberToken: current.settings.remoteHostAllowRememberToken,
    remoteConnectedHost: current.settings.remoteConnectedHost,
    remoteClientDeviceName: current.settings.remoteClientDeviceName,
    minimizeToTray: current.settings.minimizeToTray,
    autostartEnabled: current.settings.autostartEnabled,
    modelContextOverrides: {
      ...(current.settings.modelContextOverrides ?? {}),
      ...(incomingSettings.modelContextOverrides ?? {}),
    },
    modelReasoningOverrides: {
      ...(current.settings.modelReasoningOverrides ?? {}),
      ...(incomingSettings.modelReasoningOverrides ?? {}),
    },
    platform: targetPlatform,
  };

  // Merge providers while keeping local masked keys intact
  const localMaskById = new Map<string, string | undefined>();
  for (const p of current.providers) {
    if (p.apiKeyMasked) localMaskById.set(p.id, p.apiKeyMasked);
  }
  const mergedProviders = Array.isArray(obj.providers) && obj.providers.length > 0
    ? obj.providers.map((p) => ({
        ...p,
        apiKeyMasked: localMaskById.get(p.id) ?? undefined,
      }))
    : current.providers;

  // Merge MCP servers while keeping device-local Bearer tokens matched by id or target
  const localMcpTokenById = new Map<string, string>();
  const localMcpTokenByTarget = new Map<string, string>();
  for (const s of current.mcpServers) {
    if (s.authToken?.trim()) {
      localMcpTokenById.set(s.id, s.authToken);
      localMcpTokenByTarget.set(`${s.transport}:${s.target.trim().toLowerCase()}`, s.authToken);
    }
  }
  const mergedMcp = Array.isArray(obj.mcpServers)
    ? obj.mcpServers.map((s) => ({
        ...s,
        authToken:
          localMcpTokenById.get(s.id) ??
          localMcpTokenByTarget.get(`${s.transport}:${(s.target || '').trim().toLowerCase()}`) ??
          undefined,
      }))
    : current.mcpServers;

  const mergedCommands = Array.isArray(obj.slashCommands) && obj.slashCommands.length > 0
    ? obj.slashCommands
    : current.slashCommands;

  const mergedRules = Array.isArray(obj.selfLearningRules)
    ? obj.selfLearningRules
    : current.selfLearningRules;

  const skippedNote =
    skippedIncompatiblePaths.length > 0
      ? ` · пути другой ОС пропущены (${skippedIncompatiblePaths.length})`
      : '';

  const normalizedPayload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    appVersion: obj.appVersion || '0.0.0',
    sourcePlatform,
    exportedByDevice: obj.exportedByDevice,
    platformPaths: mergedPlatformPaths,
    changeHistory: mergedHistory,
    settings: incomingSettings,
    providers: mergedProviders,
    mcpServers: mergedMcp,
    slashCommands: mergedCommands,
    selfLearningRules: mergedRules,
  };

  return {
    appVersion: obj.appVersion || '0.0.0',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    sourcePlatform,
    exportedByDevice: obj.exportedByDevice,
    changeHistory: mergedHistory,
    skippedIncompatiblePaths,
    rawPayload: normalizedPayload,
    settings: mergedSettings,
    providers: mergedProviders,
    mcpServers: mergedMcp,
    slashCommands: mergedCommands,
    selfLearningRules: mergedRules,
    summary: `Импортировано: ${mergedProviders.length} провайдеров, ${mergedMcp.length} MCP, ${mergedCommands.length} команд, ${mergedRules.length} правил памяти (локальные токены сохранены${skippedNote}).`,
  };
}
