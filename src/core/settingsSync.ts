import type {
  GitServiceKind,
  McpServerConfig,
  PlatformKind,
  PlatformPathsConfig,
  PortableProjectSyncEntry,
  ProjectPlatformPathsConfig,
  ProjectSession,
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
  projects?: PortableProjectSyncEntry[];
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

export function sanitizeProjectPlatformPathsForTarget(
  paths: ProjectPlatformPathsConfig | undefined,
  targetPlatform: PlatformKind,
): ProjectPlatformPathsConfig {
  if (!paths) return {};
  const out: ProjectPlatformPathsConfig = {};
  if (paths.rootPath?.trim() && isPathCompatibleWithPlatform(paths.rootPath, targetPlatform)) {
    out.rootPath = paths.rootPath.trim();
  }
  if (
    paths.gitDirOverride?.trim() &&
    isPathCompatibleWithPlatform(paths.gitDirOverride, targetPlatform)
  ) {
    out.gitDirOverride = paths.gitDirOverride.trim();
  }
  return out;
}

export function extractProjectPlatformPaths(
  project: Pick<ProjectSession, 'rootPath' | 'gitDirOverride' | 'platformPaths'>,
  currentPlatform: PlatformKind,
  previousPlatformPaths?: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>>,
): Partial<Record<PlatformKind, ProjectPlatformPathsConfig>> {
  const merged: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>> = {
    ...(previousPlatformPaths ?? {}),
    ...(project.platformPaths ?? {}),
  };
  const own = sanitizeProjectPlatformPathsForTarget(
    {
      rootPath: project.rootPath,
      gitDirOverride: project.gitDirOverride,
    },
    currentPlatform,
  );
  if (own.rootPath || own.gitDirOverride) {
    merged[currentPlatform] = {
      ...(merged[currentPlatform] ?? {}),
      ...own,
    };
  }
  return merged;
}

function normalizeRepoMatchKey(repo?: string): string {
  return (repo ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+\//, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');
}

export function buildPortableProjectsList(
  projects: ProjectSession[],
  currentPlatform: PlatformKind,
  previousProjects?: PortableProjectSyncEntry[],
): PortableProjectSyncEntry[] {
  const prevById = new Map((previousProjects ?? []).map((p) => [p.id, p]));
  return projects.map((proj) => {
    const prev = prevById.get(proj.id);
    const platformPaths = extractProjectPlatformPaths(
      proj,
      currentPlatform,
      prev?.platformPaths,
    );
    return {
      id: proj.id,
      name: proj.name,
      description: proj.description,
      remoteRepo: proj.remoteRepo,
      policy: proj.policy,
      trustedAutoRelease: proj.trustedAutoRelease,
      watchConfig: proj.watchConfig ? { ...proj.watchConfig } : undefined,
      platformPaths: Object.keys(platformPaths).length > 0 ? platformPaths : undefined,
    };
  });
}

export function mergePortableProjects(
  incomingProjects: PortableProjectSyncEntry[] | undefined,
  currentProjects: ProjectSession[],
  targetPlatform: PlatformKind,
): ProjectSession[] {
  if (!Array.isArray(incomingProjects) || incomingProjects.length === 0) {
    return currentProjects;
  }
  const matchedCurrentIds = new Set<string>();
  const findExisting = (entry: PortableProjectSyncEntry): ProjectSession | undefined => {
    const byId = currentProjects.find((p) => p.id === entry.id);
    if (byId) return byId;
    const normRepo = normalizeRepoMatchKey(entry.remoteRepo);
    if (normRepo) {
      const byRepo = currentProjects.find(
        (p) => !matchedCurrentIds.has(p.id) && normalizeRepoMatchKey(p.remoteRepo) === normRepo,
      );
      if (byRepo) return byRepo;
    }
    const normName = entry.name.trim().toLowerCase();
    return currentProjects.find(
      (p) => !matchedCurrentIds.has(p.id) && p.name.trim().toLowerCase() === normName,
    );
  };

  const mergedList: ProjectSession[] = incomingProjects.map((entry) => {
    const existing = findExisting(entry);
    if (existing) matchedCurrentIds.add(existing.id);

    const combinedPlatformPaths: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>> = {
      ...(existing?.platformPaths ?? {}),
      ...(entry.platformPaths ?? {}),
    };
    const existingOwn = existing
      ? sanitizeProjectPlatformPathsForTarget(
          { rootPath: existing.rootPath, gitDirOverride: existing.gitDirOverride },
          targetPlatform,
        )
      : {};
    const targetFromIncoming = sanitizeProjectPlatformPathsForTarget(
      entry.platformPaths?.[targetPlatform],
      targetPlatform,
    );
    const resolvedRootPath =
      targetFromIncoming.rootPath ?? existingOwn.rootPath ?? '';
    const resolvedGitDir =
      targetFromIncoming.gitDirOverride ?? existingOwn.gitDirOverride;

    if (resolvedRootPath || resolvedGitDir) {
      combinedPlatformPaths[targetPlatform] = {
        ...(resolvedRootPath ? { rootPath: resolvedRootPath } : {}),
        ...(resolvedGitDir ? { gitDirOverride: resolvedGitDir } : {}),
      };
    }

    return {
      id: existing?.id ?? entry.id,
      name: entry.name || existing?.name || 'project',
      description: entry.description ?? existing?.description,
      rootPath: resolvedRootPath,
      remoteRepo: entry.remoteRepo ?? existing?.remoteRepo,
      gitBranch: existing?.gitBranch ?? 'main',
      gitDirOverride: resolvedGitDir,
      platformPaths:
        Object.keys(combinedPlatformPaths).length > 0 ? combinedPlatformPaths : undefined,
      policy: entry.policy ?? existing?.policy ?? 'auto',
      trustedAutoRelease: entry.trustedAutoRelease ?? existing?.trustedAutoRelease,
      hasAgentsMd: existing?.hasAgentsMd ?? false,
      agentsFilesCount: existing?.agentsFilesCount ?? 0,
      agentsMdContent: existing?.agentsMdContent,
      previewRunning: existing?.previewRunning ?? false,
      previewUrl: existing?.previewUrl ?? null,
      previewHtml: existing?.previewHtml ?? '',
      files: existing?.files ?? [],
      messages: existing?.messages ?? [],
      approvals: existing?.approvals ?? [],
      ptyLines: existing?.ptyLines ?? [],
      plan: existing?.plan ?? null,
      ciWatch: existing?.ciWatch ?? null,
      watchConfig: entry.watchConfig ?? existing?.watchConfig,
      watchState: existing?.watchState,
    };
  });

  // Keep any strictly local projects not present in the incoming file
  for (const existing of currentProjects) {
    if (!matchedCurrentIds.has(existing.id)) {
      mergedList.push(existing);
    }
  }
  return mergedList;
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
    projects?: PortableProjectSyncEntry[];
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
  if (stableJson(stripProviderSyncMetadata(prevProv)) !== stableJson(stripProviderSyncMetadata(nextProv))) {
    if (prevProv.length !== nextProv.length) {
      changes.push(`Провайдеры: ${prevProv.length} → ${nextProv.length}`);
    } else {
      changes.push('Настройки провайдеров');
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

  if (next.projects && Array.isArray(prev.projects)) {
    if (stableJson(prev.projects) !== stableJson(next.projects)) {
      changes.push(`Проекты и алиасы путей (${next.projects.length})`);
    }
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
      relayAuthToken: undefined,
    };
  }
  if (Array.isArray(copy.notificationChannels)) {
    copy.notificationChannels = copy.notificationChannels.map((ch) => ({
      ...ch,
      webhookAuthHeaderValue: undefined,
    }));
  }
  return copy;
}

function normalizeProviderBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Strips secrets, runtime status, per-device model lists, and favorites
 * so sync diffs and conflict detection ignore device-local model differences.
 */
export function stripProviderSyncMetadata(providers: ProviderConfig[]): Array<Partial<ProviderConfig>> {
  return providers.map((p) => ({
    ...p,
    apiKeyMasked: undefined,
    models: undefined,
    favoriteModels: undefined,
    status: undefined,
  }));
}

export function stripSecretsFromProviders(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.map((p) => ({
    ...p,
    apiKeyMasked: undefined,
    favoriteModels: [],
    models: p.isOnline ? p.models : [],
  }));
}

/**
 * Merges synced providers into the current device's provider list while keeping
 * each device's `models`, `favoriteModels`, `apiKeyMasked`, and runtime `status` local.
 * - Existing providers (matched by `id` or normalized `baseUrl`): update shared config only.
 * - New providers from sync: add with `favoriteModels: []` (online keeps incoming `models`
 *   as an initial seed; local starts with `models: []`).
 * - Local-only providers missing from incoming: preserve unchanged.
 */
export function mergeSyncedProviders(
  incomingProviders: ProviderConfig[],
  currentProviders: ProviderConfig[],
): ProviderConfig[] {
  if (!Array.isArray(incomingProviders) || incomingProviders.length === 0) {
    return currentProviders;
  }

  const localById = new Map<string, ProviderConfig>();
  const localByUrl = new Map<string, ProviderConfig>();
  for (const p of currentProviders) {
    localById.set(p.id, p);
    const normUrl = normalizeProviderBaseUrl(p.baseUrl || '');
    if (normUrl) localByUrl.set(normUrl, p);
  }

  const matchedLocalIds = new Set<string>();
  const merged: ProviderConfig[] = [];

  for (const incoming of incomingProviders) {
    const normUrl = normalizeProviderBaseUrl(incoming.baseUrl || '');
    const byId = localById.get(incoming.id);
    const byUrl = normUrl ? localByUrl.get(normUrl) : undefined;
    const existing =
      byId && !matchedLocalIds.has(byId.id)
        ? byId
        : byUrl && !matchedLocalIds.has(byUrl.id)
          ? byUrl
          : undefined;

    if (existing) {
      matchedLocalIds.add(existing.id);
      merged.push({
        ...incoming,
        id: existing.id,
        apiKeyMasked: existing.apiKeyMasked,
        models: existing.models,
        favoriteModels: existing.favoriteModels,
        status: existing.status,
      });
    } else {
      merged.push({
        ...incoming,
        apiKeyMasked: undefined,
        models: incoming.isOnline ? incoming.models : [],
        favoriteModels: [],
      });
    }
  }

  for (const local of currentProviders) {
    if (!matchedLocalIds.has(local.id)) {
      merged.push(local);
    }
  }

  return merged;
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
  projects?: ProjectSession[];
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
  const portableProjects = input.projects
    ? buildPortableProjectsList(input.projects, sourcePlatform, input.previousPayload?.projects)
    : input.previousPayload?.projects;

  // Preserve OS-specific paths for every platform in the shared sync file without overwriting other OSes
  const mergedPlatformPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(input.settings.platformPaths ?? {}),
    ...(input.previousPayload?.platformPaths ?? {}),
  };
  const currentOwnPaths = sanitizePlatformPathsForTarget(
    extractPlatformPathsFromSettings(input.settings),
    sourcePlatform,
  );
  if (Object.keys(currentOwnPaths).length > 0) {
    mergedPlatformPaths[sourcePlatform] = {
      ...(mergedPlatformPaths[sourcePlatform] ?? {}),
      ...currentOwnPaths,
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
          projects: portableProjects,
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
    ...(portableProjects ? { projects: portableProjects } : {}),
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
  projects?: ProjectSession[];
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
    projects?: ProjectSession[];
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
          relayAuthToken: current.settings.telegramConfig?.relayAuthToken,
        }
      : undefined;

  const localWebhookSecretById = new Map<string, string | undefined>();
  for (const ch of current.settings.notificationChannels ?? []) {
    if (ch.webhookAuthHeaderValue) {
      localWebhookSecretById.set(ch.id, ch.webhookAuthHeaderValue);
    }
  }
  const mergedChannels = Array.isArray(incomingSettings.notificationChannels)
    ? incomingSettings.notificationChannels.map((ch) => ({
        ...ch,
        webhookAuthHeaderValue: localWebhookSecretById.get(ch.id) ?? undefined,
      }))
    : current.settings.notificationChannels;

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
    ...(mergedChannels ? { notificationChannels: mergedChannels } : {}),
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

  // Merge providers while keeping local keys, models, favorites, status, and local-only providers intact
  const mergedProviders = Array.isArray(obj.providers) && obj.providers.length > 0
    ? mergeSyncedProviders(obj.providers, current.providers)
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

  const mergedProjects = current.projects
    ? mergePortableProjects(obj.projects, current.projects, targetPlatform)
    : undefined;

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
    ...(Array.isArray(obj.projects) ? { projects: obj.projects } : {}),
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
    ...(mergedProjects ? { projects: mergedProjects } : {}),
    summary: `Импортировано: ${mergedProviders.length} провайдеров, ${mergedMcp.length} MCP, ${mergedCommands.length} команд, ${mergedRules.length} правил памяти${mergedProjects ? `, ${mergedProjects.length} проектов` : ''} (локальные токены сохранены${skippedNote}).`,
  };
}

export interface MissingCorePathAlias {
  field: keyof PlatformPathsConfig;
  label: string;
  description: string;
  currentPath: string;
  otherOsExamples: Array<{ platform: PlatformKind; path: string }>;
}

export interface MissingProjectPathAlias {
  projectId: string;
  projectName: string;
  remoteRepo?: string;
  otherOsExamples: Array<{ platform: PlatformKind; rootPath: string; gitDirOverride?: string }>;
}

export interface MissingOsPathAliasesResult {
  corePaths: MissingCorePathAlias[];
  projectPaths: MissingProjectPathAlias[];
}

const CORE_PATH_META: Array<{
  field: keyof PlatformPathsConfig;
  label: string;
  description: string;
}> = [
  {
    field: 'chatsFolder',
    label: 'Фиксированная папка чатов',
    description:
      'Если указать здесь папку из OneDrive / Syncthing на этом устройстве, история чатов будет общей между устройствами.',
  },
  {
    field: 'projectsContextFolder',
    label: 'Общая папка контекстов проектов',
    description: 'Локальный алиас для общих файлов контекста проектов.',
  },
  {
    field: 'watchKnowledgeFolder',
    label: 'Папка базы знаний Watch',
    description: 'Папка для сохранения сводок наблюдения (.md) и отчётов CI.',
  },
];

const ALL_PLATFORMS: PlatformKind[] = ['windows', 'linux', 'macos', 'android'];

/**
 * Finds core folders and imported projects that already have concrete paths configured
 * for at least one other OS, but lack a dedicated compatible path on `targetPlatform`.
 */
export function findMissingOsPathAliases(input: {
  settings: Pick<
    SettingsState,
    'platform' | 'chatsFolder' | 'projectsContextFolder' | 'watchKnowledgeFolder' | 'platformPaths'
  >;
  projects: ProjectSession[];
  incomingPayload?: Partial<PortableSettingsPayload> | null;
}): MissingOsPathAliasesResult {
  const target = input.settings.platform;
  const platformPaths = {
    ...(input.settings.platformPaths ?? {}),
    ...(input.incomingPayload?.platformPaths ?? {}),
  };

  const corePaths: MissingCorePathAlias[] = [];
  for (const meta of CORE_PATH_META) {
    const dedicated = platformPaths[target]?.[meta.field];
    const currentRaw = (input.settings[meta.field] ?? '').trim();
    const hasConfiguredDedicated =
      Boolean(dedicated && dedicated.trim() && !isPortablePlaceholderPath(dedicated)) &&
      isPathCompatibleWithPlatform(dedicated, target);
    const hasConcreteCurrent =
      Boolean(currentRaw && !isPortablePlaceholderPath(currentRaw)) &&
      isPathCompatibleWithPlatform(currentRaw, target);

    if (hasConfiguredDedicated || hasConcreteCurrent) continue;

    const otherOsExamples: Array<{ platform: PlatformKind; path: string }> = [];
    for (const plat of ALL_PLATFORMS) {
      if (plat === target) continue;
      const p = platformPaths[plat]?.[meta.field]?.trim();
      if (p && !isPortablePlaceholderPath(p)) {
        otherOsExamples.push({ platform: plat, path: p });
      }
    }
    const rawIncoming = input.incomingPayload?.settings?.[meta.field];
    const srcPlat = input.incomingPayload?.sourcePlatform;
    if (
      srcPlat &&
      srcPlat !== target &&
      typeof rawIncoming === 'string' &&
      rawIncoming.trim() &&
      !isPortablePlaceholderPath(rawIncoming) &&
      !otherOsExamples.some((ex) => ex.platform === srcPlat)
    ) {
      otherOsExamples.push({ platform: srcPlat, path: rawIncoming.trim() });
    }

    if (otherOsExamples.length > 0) {
      corePaths.push({
        field: meta.field,
        label: meta.label,
        description: meta.description,
        currentPath: currentRaw,
        otherOsExamples,
      });
    }
  }

  const projectPaths: MissingProjectPathAlias[] = [];
  for (const proj of input.projects) {
    const dedicated = proj.platformPaths?.[target]?.rootPath?.trim();
    const currentRoot = (proj.rootPath ?? '').trim();
    const hasTargetRoot =
      (Boolean(dedicated && !isPortablePlaceholderPath(dedicated)) &&
        isPathCompatibleWithPlatform(dedicated, target)) ||
      (Boolean(currentRoot && !isPortablePlaceholderPath(currentRoot)) &&
        isPathCompatibleWithPlatform(currentRoot, target));
    if (hasTargetRoot) continue;

    const otherOsExamples: Array<{
      platform: PlatformKind;
      rootPath: string;
      gitDirOverride?: string;
    }> = [];
    for (const plat of ALL_PLATFORMS) {
      if (plat === target) continue;
      const pp = proj.platformPaths?.[plat];
      if (pp?.rootPath?.trim() && !isPortablePlaceholderPath(pp.rootPath)) {
        otherOsExamples.push({
          platform: plat,
          rootPath: pp.rootPath.trim(),
          gitDirOverride: pp.gitDirOverride?.trim() || undefined,
        });
      }
    }
    if (
      otherOsExamples.length === 0 &&
      currentRoot &&
      !isPortablePlaceholderPath(currentRoot) &&
      !isPathCompatibleWithPlatform(currentRoot, target)
    ) {
      const guessed = detectPathStylePlatform(currentRoot);
      const plat: PlatformKind =
        guessed === 'windows' || guessed === 'android' || guessed === 'macos' || guessed === 'linux'
          ? guessed
          : 'windows';
      otherOsExamples.push({
        platform: plat,
        rootPath: currentRoot,
        gitDirOverride: proj.gitDirOverride?.trim() || undefined,
      });
    }

    if (otherOsExamples.length > 0) {
      projectPaths.push({
        projectId: proj.id,
        projectName: proj.name,
        remoteRepo: proj.remoteRepo,
        otherOsExamples,
      });
    }
  }

  return { corePaths, projectPaths };
}

export type SyncConflictSectionId =
  | 'appearance'
  | 'agent'
  | 'git'
  | 'prompts'
  | 'telegram'
  | 'providers'
  | 'overrides'
  | 'mcp'
  | 'commands'
  | 'rules'
  | 'projects';

export interface SyncConflictItem {
  id: SyncConflictSectionId;
  title: string;
  localSummary: string;
  incomingSummary: string;
  defaultChoice: 'local' | 'incoming';
}

export interface SyncConflictAnalysis {
  hasConflict: boolean;
  localUpdatedAt: string;
  incomingUpdatedAt: string;
  incomingDevice: string;
  incomingPlatform?: PlatformKind;
  items: SyncConflictItem[];
}

function extractSectionValue(
  payload: Partial<PortableSettingsPayload> | null | undefined,
  id: SyncConflictSectionId,
): unknown {
  const s = payload?.settings ?? {};
  switch (id) {
    case 'appearance':
      return {
        theme: s.theme,
        wallpaper: s.wallpaper,
        wallpaperSeed: s.wallpaperSeed,
        accentColor: s.accentColor,
        accentIntensity: s.accentIntensity,
        wallpaperIntensity: s.wallpaperIntensity,
        bubbleSurfaceMode: s.bubbleSurfaceMode,
        bubbleOpacity: s.bubbleOpacity,
        gradientEnabled: s.gradientEnabled,
        uiScaleLandscape: s.uiScaleLandscape,
        uiScalePortrait: s.uiScalePortrait,
      };
    case 'agent':
      return {
        maxAgentSteps: s.maxAgentSteps,
        unlimitedAgentSteps: s.unlimitedAgentSteps,
        allowLocalShellTool: s.allowLocalShellTool,
        autoSelfLearn: s.autoSelfLearn,
        autoCompactThresholdPct: s.autoCompactThresholdPct,
        generationParams: s.generationParams,
        webSearchEnabled: s.webSearchEnabled,
        syncPlansToKnowledgeFolder: s.syncPlansToKnowledgeFolder,
        watchDigestTemplate: s.watchDigestTemplate,
      };
    case 'git':
      return {
        gitAuthorName: s.gitAuthorName ?? '',
        gitAuthorEmail: s.gitAuthorEmail ?? '',
        gitService: s.gitService ?? 'github',
        gitServiceUrl: s.gitServiceUrl ?? '',
      };
    case 'prompts':
      return s.promptTemplates ?? null;
    case 'telegram':
      return s.telegramConfig
        ? { ...s.telegramConfig, botToken: undefined }
        : null;
    case 'providers':
      return stripProviderSyncMetadata(payload?.providers ?? []);
    case 'overrides':
      return {
        modelContextOverrides: s.modelContextOverrides ?? {},
        modelReasoningOverrides: s.modelReasoningOverrides ?? {},
      };
    case 'mcp':
      return stripSecretsFromMcp(payload?.mcpServers ?? []);
    case 'commands':
      return payload?.slashCommands ?? [];
    case 'rules':
      return payload?.selfLearningRules ?? [];
    case 'projects':
      return (payload?.projects ?? []).map((p) => ({
        ...p,
        // Ignore OS-specific paths when checking conflict so different OS aliases don't trigger false conflicts
        platformPaths: undefined,
      }));
  }
}

function summarizeConflictSection(
  payload: Partial<PortableSettingsPayload> | null | undefined,
  id: SyncConflictSectionId,
): string {
  const s = payload?.settings ?? {};
  switch (id) {
    case 'appearance':
      return `Тема: ${s.theme ?? '—'}, акцент ${s.accentColor ?? '—'}, обои: ${s.wallpaper ?? '—'}`;
    case 'agent':
      return `Шаги: ${s.unlimitedAgentSteps ? 'без лимита' : (s.maxAgentSteps ?? 40)}, поиск: ${s.webSearchEnabled ? 'вкл' : 'выкл'}, сжатие: ${s.autoCompactThresholdPct ?? 78}%`;
    case 'git':
      return `${s.gitAuthorName || 'без имени'} <${s.gitAuthorEmail || '—'}> · ${s.gitService ?? 'github'}`;
    case 'prompts': {
      const pt = s.promptTemplates;
      const protocolCount = [
        pt?.toolFormatHeader,
        pt?.truncatedToolRetryPrompt,
        pt?.streamContinuationPrompt,
        pt?.intentNudgePrompt,
        pt?.planGuardPrompt,
        pt?.selfCheckGuardPrompt,
        pt?.hallucinationGuardPrompt,
        pt?.reasoningLoopPrompt,
      ].filter((v) => typeof v === 'string' && v.trim().length > 0).length;
      const extra = protocolCount > 0 ? `, протокол: ${protocolCount} изм.` : '';
      return `Агент: ${(pt?.agentBaseTemplate ?? '').length} симв., Чат: ${(pt?.chatBaseTemplate ?? '').length} симв.${extra}`;
    }
    case 'telegram':
      return s.telegramConfig?.enabled
        ? `Вкл (${s.telegramConfig.botUsername || s.telegramConfig.targetChatId || 'бот'})`
        : 'Выкл';
    case 'providers': {
      const provs = payload?.providers ?? [];
      return `Провайдеров: ${provs.length}`;
    }
    case 'overrides': {
      const ctxN = Object.keys(s.modelContextOverrides ?? {}).length;
      const reasN = Object.keys(s.modelReasoningOverrides ?? {}).length;
      return `Лимитов n_ctx: ${ctxN}, рассуждений: ${reasN}`;
    }
    case 'mcp':
      return `MCP-серверов: ${(payload?.mcpServers ?? []).length}`;
    case 'commands':
      return `Команд: ${(payload?.slashCommands ?? []).length}`;
    case 'rules':
      return `Правил памяти: ${(payload?.selfLearningRules ?? []).length}`;
    case 'projects':
      return `Проектов: ${(payload?.projects ?? []).length}`;
  }
}

const CONFLICT_SECTION_TITLES: Record<SyncConflictSectionId, string> = {
  appearance: 'Оформление, тема и обои',
  agent: 'Параметры агента и генерации',
  git: 'Профиль Git и хостинг',
  prompts: 'Системные инструкции (Агент / Чат)',
  telegram: 'Настройки и триггеры Telegram',
  providers: 'Список и настройки провайдеров',
  overrides: 'Лимиты контекста и уровни размышления',
  mcp: 'MCP-серверы',
  commands: 'Пользовательские /-команды',
  rules: 'Правила самообучения',
  projects: 'Список проектов и политики',
};

/**
 * 3-way sync divergence check:
 * Compares agreed `basePayload` (e.g. 11:43) against current device `localPayload` (e.g. 11:45)
 * and `incomingPayload` (e.g. 11:55 from another device).
 * Returns conflict items only when BOTH sides have diverged and differ from each other,
 * pre-selecting the newer timestamp by default.
 */
export function analyzeSyncConflict(input: {
  basePayload: PortableSettingsPayload | null;
  localPayload: PortableSettingsPayload;
  incomingPayload: PortableSettingsPayload;
  localUpdatedAt?: string | null;
}): SyncConflictAnalysis {
  const incomingUpdatedAt = input.incomingPayload.exportedAt || new Date().toISOString();
  const localUpdatedAt = input.localUpdatedAt || input.localPayload.exportedAt || '';
  const incomingDevice =
    input.incomingPayload.exportedByDevice ||
    (input.incomingPayload.sourcePlatform
      ? `${input.incomingPayload.sourcePlatform.toUpperCase()} устройство`
      : 'Другое устройство');

  const sectionIds: SyncConflictSectionId[] = [
    'appearance',
    'agent',
    'git',
    'prompts',
    'telegram',
    'providers',
    'overrides',
    'mcp',
    'commands',
    'rules',
    'projects',
  ];

  // If no base snapshot exists, treat as conflict ONLY when local has recorded user edits after setup
  const hasBase = Boolean(input.basePayload && input.basePayload.settings);
  const localHasLocalModifications = hasBase
    ? sectionIds.some(
        (id) =>
          stableJson(extractSectionValue(input.basePayload, id)) !==
          stableJson(extractSectionValue(input.localPayload, id)),
      )
    : Boolean(input.localUpdatedAt);

  const incomingHasChangesSinceBase = hasBase
    ? sectionIds.some(
        (id) =>
          stableJson(extractSectionValue(input.basePayload, id)) !==
          stableJson(extractSectionValue(input.incomingPayload, id)),
      ) || input.basePayload?.exportedAt !== input.incomingPayload.exportedAt
    : true;

  if (!localHasLocalModifications || !incomingHasChangesSinceBase) {
    return {
      hasConflict: false,
      localUpdatedAt,
      incomingUpdatedAt,
      incomingDevice,
      incomingPlatform: input.incomingPayload.sourcePlatform,
      items: [],
    };
  }

  const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : 0;
  const incomingMs = Date.parse(incomingUpdatedAt) || 0;
  const defaultNewerChoice: 'local' | 'incoming' = incomingMs >= localMs ? 'incoming' : 'local';

  const items: SyncConflictItem[] = [];
  for (const id of sectionIds) {
    const localVal = extractSectionValue(input.localPayload, id);
    const incomingVal = extractSectionValue(input.incomingPayload, id);
    if (stableJson(localVal) === stableJson(incomingVal)) continue;

    // If base exists and ONLY one side changed this specific section relative to base,
    // wait: include any section where both changed OR local modified while incoming differs,
    // so the user can quickly review any real divergence between 11:45 local and 11:55 incoming!
    if (hasBase) {
      const baseVal = extractSectionValue(input.basePayload, id);
      const localChanged = stableJson(baseVal) !== stableJson(localVal);
      const incomingChanged = stableJson(baseVal) !== stableJson(incomingVal);
      if (!localChanged && !incomingChanged) continue;
      // If only incoming changed and local stayed untouched for this section, auto-pick incoming cleanly
      // ONLY if we only want true conflicts, OR surface it with defaultChoice='incoming' when local diverged.
      // Showing only sections where local changed OR both diverged keeps the merge list minimal & laser-focused;
      // if only incoming changed for a non-conflicting section, it auto-merges silently!
      if (!localChanged) continue;
    }

    items.push({
      id,
      title: CONFLICT_SECTION_TITLES[id],
      localSummary: summarizeConflictSection(input.localPayload, id),
      incomingSummary: summarizeConflictSection(input.incomingPayload, id),
      defaultChoice: defaultNewerChoice,
    });
  }

  return {
    hasConflict: items.length > 0,
    localUpdatedAt,
    incomingUpdatedAt,
    incomingDevice,
    incomingPlatform: input.incomingPayload.sourcePlatform,
    items,
  };
}

/**
 * Merges `localPayload` and `incomingPayload` according to user's per-section conflict choices
 * (sections not in `choices` automatically take the incoming update since local didn't diverge on them).
 * Always preserves union of per-OS `platformPaths` and merges change history chronologically.
 */
export function resolveSyncConflictSelections(input: {
  localPayload: PortableSettingsPayload;
  incomingPayload: PortableSettingsPayload;
  choices: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>>;
  targetPlatform: PlatformKind;
}): PortableSettingsPayload {
  const pick = (id: SyncConflictSectionId): 'local' | 'incoming' =>
    input.choices[id] ?? 'incoming';

  const ls = input.localPayload.settings ?? {};
  const is = input.incomingPayload.settings ?? {};
  const mergedSettings: Partial<SettingsState> = { ...is };

  if (pick('appearance') === 'local') {
    Object.assign(mergedSettings, {
      theme: ls.theme,
      wallpaper: ls.wallpaper,
      wallpaperSeed: ls.wallpaperSeed,
      accentColor: ls.accentColor,
      accentIntensity: ls.accentIntensity,
      wallpaperIntensity: ls.wallpaperIntensity,
      bubbleSurfaceMode: ls.bubbleSurfaceMode,
      bubbleOpacity: ls.bubbleOpacity,
      gradientEnabled: ls.gradientEnabled,
      uiScaleLandscape: ls.uiScaleLandscape,
      uiScalePortrait: ls.uiScalePortrait,
    });
  }
  if (pick('agent') === 'local') {
    Object.assign(mergedSettings, {
      maxAgentSteps: ls.maxAgentSteps,
      unlimitedAgentSteps: ls.unlimitedAgentSteps,
      allowLocalShellTool: ls.allowLocalShellTool,
      autoSelfLearn: ls.autoSelfLearn,
      autoCompactThresholdPct: ls.autoCompactThresholdPct,
      generationParams: ls.generationParams,
      webSearchEnabled: ls.webSearchEnabled,
      syncPlansToKnowledgeFolder: ls.syncPlansToKnowledgeFolder,
      watchDigestTemplate: ls.watchDigestTemplate,
    });
  }
  if (pick('git') === 'local') {
    Object.assign(mergedSettings, {
      gitAuthorName: ls.gitAuthorName,
      gitAuthorEmail: ls.gitAuthorEmail,
      gitService: ls.gitService,
      gitServiceUrl: ls.gitServiceUrl,
    });
  }
  if (pick('prompts') === 'local') {
    mergedSettings.promptTemplates = ls.promptTemplates;
  }
  if (pick('telegram') === 'local') {
    mergedSettings.telegramConfig = ls.telegramConfig;
  }
  if (pick('overrides') === 'local') {
    mergedSettings.modelContextOverrides = ls.modelContextOverrides;
    mergedSettings.modelReasoningOverrides = ls.modelReasoningOverrides;
  }

  // Merge platformPaths without dropping any OS
  const mergedPlatformPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(input.incomingPayload.platformPaths ?? {}),
    ...(input.localPayload.platformPaths ?? {}),
  };
  if (input.incomingPayload.platformPaths?.[input.targetPlatform] && !mergedPlatformPaths[input.targetPlatform]) {
    mergedPlatformPaths[input.targetPlatform] = input.incomingPayload.platformPaths[input.targetPlatform];
  }
  mergedSettings.platformPaths = mergedPlatformPaths;

  // Merge projects keeping per-OS platformPaths union from both sides
  const chooseLocalProjects = pick('projects') === 'local';
  const baseProjList = chooseLocalProjects
    ? (input.localPayload.projects ?? input.incomingPayload.projects)
    : (input.incomingPayload.projects ?? input.localPayload.projects);
  const otherProjList = chooseLocalProjects
    ? (input.incomingPayload.projects ?? [])
    : (input.localPayload.projects ?? []);
  const otherById = new Map(otherProjList.map((p) => [p.id, p]));
  const mergedProjects = baseProjList?.map((p) => {
    const other = otherById.get(p.id);
    if (!other) return p;
    return {
      ...p,
      platformPaths: {
        ...(other.platformPaths ?? {}),
        ...(p.platformPaths ?? {}),
      },
    };
  });

  // Merge changeHistory chronologically (deduped by id)
  const historyMap = new Map<string, SettingsSyncHistoryEntry>();
  for (const h of [
    ...(input.localPayload.changeHistory ?? []),
    ...(input.incomingPayload.changeHistory ?? []),
  ]) {
    if (h?.id && !historyMap.has(h.id)) historyMap.set(h.id, h);
  }
  const mergedHistory = Array.from(historyMap.values())
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, MAX_SETTINGS_SYNC_HISTORY);

  return {
    format: 'mwai-settings-v2',
    exportedAt: input.incomingPayload.exportedAt || new Date().toISOString(),
    appVersion: input.incomingPayload.appVersion || input.localPayload.appVersion,
    sourcePlatform: input.incomingPayload.sourcePlatform,
    exportedByDevice: input.incomingPayload.exportedByDevice,
    platformPaths: mergedPlatformPaths,
    changeHistory: mergedHistory,
    settings: mergedSettings,
    providers:
      pick('providers') === 'local'
        ? input.localPayload.providers
        : mergeSyncedProviders(input.incomingPayload.providers, input.localPayload.providers),
    mcpServers: pick('mcp') === 'local' ? input.localPayload.mcpServers : input.incomingPayload.mcpServers,
    slashCommands:
      pick('commands') === 'local' ? input.localPayload.slashCommands : input.incomingPayload.slashCommands,
    selfLearningRules:
      pick('rules') === 'local'
        ? input.localPayload.selfLearningRules
        : input.incomingPayload.selfLearningRules,
    ...(mergedProjects ? { projects: mergedProjects } : {}),
  };
}
