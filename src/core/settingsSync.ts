import type {
  GitServiceKind,
  McpServerConfig,
  PlatformKind,
  PlatformPathsConfig,
  PortableProjectSyncEntry,
  ProjectPlatformPathsConfig,
  ProjectSession,
  ProjectWatchConfig,
  ProviderConfig,
  ReasoningEffort,
  RemoteWatchDeviceInfo,
  SelfLearningRule,
  SettingsState,
  SettingsSyncHistoryEntry,
  SlashCommandConfig,
  TriggerEventKind,
} from '../types/mwai';
import { resolveSlashCommandAgentAccess } from './mcpSlash';
import { mergeMcpRulesThreeWay, normalizeMcpRules } from './mcpRules';
import {
  formatGitConnectionDisplayName,
  mergePortableGitConnections,
  stripGitConnectionTokens,
} from './gitConnections';
import { compareSemver } from './updater';
import { normalizeWatchAiAnalysisConfig } from './watchKnowledge';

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
  [key: string]: unknown;
}

const LOCAL_ONLY_SETTINGS_KEYS = new Set<string>([
  'gitServiceToken',
  'settingsSyncFilePath',
  'settingsSyncEnabled',
  'settingsSyncLastSyncedAt',
  'settingsSyncHistory',
  'remoteHostEnabled',
  'remoteHostAutoStart',
  'remoteHostPort',
  'remoteHostToken',
  'remoteHostAllowRememberToken',
  'remoteConnectedHost',
  'remoteClientDeviceName',
  'minimizeToTray',
  'autostartEnabled',
  'keepAwakeMode',
  'keepAwakeDesktop',
  'autoCheckUpdates',
]);

const LOCAL_ONLY_PROJECT_KEYS = new Set<string>([
  'rootPath',
  'gitDirOverride',
  'watchState',
  'remoteWatchDevices',
  'messages',
  'files',
  'approvals',
  'ptyLines',
  'plan',
  'planHistory',
  'ciWatch',
]);

function isValidSemverLike(raw?: string | null): raw is string {
  if (typeof raw !== 'string') return false;
  return /^[vV]?\d+\.\d+/.test(raw.trim());
}

/**
 * Returns true when `candidateVersion` is strictly newer than `referenceVersion`.
 * Safely returns false if either value is missing or unparseable.
 */
export function isNewerAppVersion(
  candidateVersion?: string | null,
  referenceVersion?: string | null,
): boolean {
  if (!isValidSemverLike(candidateVersion) || !isValidSemverLike(referenceVersion)) {
    return false;
  }
  return compareSemver(candidateVersion, referenceVersion) === 1;
}

function preserveUnknownFields<T extends Record<string, unknown>>(
  target: T,
  previous?: Record<string, unknown> | null,
  excludedKeys?: ReadonlySet<string>,
): T {
  if (!previous || typeof previous !== 'object') return target;
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) continue;
    if (excludedKeys?.has(key)) continue;
    if (!(key in target) || target[key] === undefined) {
      (target as Record<string, unknown>)[key] = value;
    }
  }
  return target;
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
  if (typeof settings.defaultProjectsDir === 'string' && settings.defaultProjectsDir.trim()) {
    out.defaultProjectsDir = settings.defaultProjectsDir.trim();
  }
  if (typeof settings.defaultSeparateGitDir === 'string' && settings.defaultSeparateGitDir.trim()) {
    out.defaultSeparateGitDir = settings.defaultSeparateGitDir.trim();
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
  if (
    paths.defaultProjectsDir &&
    isPathCompatibleWithPlatform(paths.defaultProjectsDir, targetPlatform)
  ) {
    out.defaultProjectsDir = paths.defaultProjectsDir;
  }
  if (
    paths.defaultSeparateGitDir &&
    isPathCompatibleWithPlatform(paths.defaultSeparateGitDir, targetPlatform)
  ) {
    out.defaultSeparateGitDir = paths.defaultSeparateGitDir;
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

function normalizeWatchDeviceKey(name?: string | null): string {
  return (name ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function stripPortableWatchConfig(
  cfg?: (Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean }) | null,
): (Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean }) | undefined {
  if (!cfg) return undefined;
  return {
    intervalSec: cfg.intervalSec,
    watchCi: Boolean(cfg.watchCi),
    watchGit: Boolean(cfg.watchGit),
    watchFiles: Boolean(cfg.watchFiles),
    autoUpdateDigest: Boolean(cfg.autoUpdateDigest),
    ...(typeof cfg.watchReleases === 'boolean' ? { watchReleases: cfg.watchReleases } : {}),
    ...(typeof cfg.showReleaseNotesInFeed === 'boolean'
      ? { showReleaseNotesInFeed: cfg.showReleaseNotesInFeed }
      : {}),
    ...(typeof cfg.mergeReleaseWithCi === 'boolean'
      ? { mergeReleaseWithCi: cfg.mergeReleaseWithCi }
      : {}),
    ...(typeof cfg.autoRerunTransientCiFailures === 'boolean'
      ? { autoRerunTransientCiFailures: cfg.autoRerunTransientCiFailures }
      : {}),
    ...(cfg.customFocus?.trim() ? { customFocus: cfg.customFocus.trim() } : {}),
  };
}

export function mergeWatchDevicesLists(
  a?: readonly RemoteWatchDeviceInfo[] | null,
  b?: readonly RemoteWatchDeviceInfo[] | null,
): RemoteWatchDeviceInfo[] {
  const byKey = new Map<string, RemoteWatchDeviceInfo>();
  for (const item of [...(a ?? []), ...(b ?? [])]) {
    const cleanName = (item?.deviceName ?? '').replace(/\s+/g, ' ').trim();
    if (!cleanName) continue;
    const key = normalizeWatchDeviceKey(cleanName);
    const prev = byKey.get(key);
    const itemTs = item.updatedAt || '';
    if (!prev || itemTs >= (prev.updatedAt || '')) {
      const interval =
        typeof item.intervalSec === 'number' && Number.isFinite(item.intervalSec) && item.intervalSec > 0
          ? Math.round(item.intervalSec)
          : prev?.intervalSec;
      byKey.set(key, {
        deviceName: cleanName,
        platform: item.platform,
        active: Boolean(item.active),
        updatedAt: itemTs || new Date().toISOString(),
        ...(interval ? { intervalSec: interval } : {}),
      });
    }
  }
  return Array.from(byKey.values()).sort((x, y) =>
    (y.updatedAt || '').localeCompare(x.updatedAt || ''),
  );
}

export function extractRemoteActiveWatchDevices(
  watchDevices?: readonly RemoteWatchDeviceInfo[] | null,
  ownDeviceName?: string | null,
): RemoteWatchDeviceInfo[] {
  const ownKey = normalizeWatchDeviceKey(ownDeviceName);
  return mergeWatchDevicesLists(watchDevices)
    .filter((d) => d.active && (!ownKey || normalizeWatchDeviceKey(d.deviceName) !== ownKey));
}

export function getWatchHeartbeatIntervalMs(intervalSec?: number | null): number {
  const sec =
    typeof intervalSec === 'number' && Number.isFinite(intervalSec) && intervalSec > 0
      ? intervalSec
      : 60;
  return Math.max(60_000, Math.round(sec * 1000));
}

/**
 * Computes when a remote active Watch entry is treated as stale/offline
 * because multiple consecutive checks/heartbeats were missed:
 * - 1 min interval -> ~3.5 min
 * - 5 min interval -> ~13.5 min
 */
export function getRemoteWatchStaleAfterMs(
  intervalSec?: number | null,
  projectWatchIntervalSec?: number | null,
): number {
  const effectiveSec =
    typeof intervalSec === 'number' && Number.isFinite(intervalSec) && intervalSec > 0
      ? intervalSec
      : typeof projectWatchIntervalSec === 'number' &&
          Number.isFinite(projectWatchIntervalSec) &&
          projectWatchIntervalSec > 0
        ? projectWatchIntervalSec
        : 60;
  const beatMs = getWatchHeartbeatIntervalMs(effectiveSec);
  return Math.max(180_000, Math.round(beatMs * 2.5 + 60_000));
}

export function isRemoteWatchDeviceStale(
  device: Pick<RemoteWatchDeviceInfo, 'active' | 'updatedAt' | 'intervalSec'>,
  options?: {
    projectIntervalSec?: number | null;
    nowMs?: number;
  },
): boolean {
  if (!device?.active) return false;
  const updatedMs = Date.parse(device.updatedAt || '');
  if (!Number.isFinite(updatedMs)) return false;
  const nowMs = options?.nowMs ?? Date.now();
  const ageMs = nowMs - updatedMs;
  if (ageMs <= 0) return false;
  return ageMs >= getRemoteWatchStaleAfterMs(device.intervalSec, options?.projectIntervalSec);
}

export function partitionRemoteWatchDevices(
  devices?: readonly RemoteWatchDeviceInfo[] | null,
  options?: {
    projectIntervalSec?: number | null;
    nowMs?: number;
  },
): {
  allActive: RemoteWatchDeviceInfo[];
  live: RemoteWatchDeviceInfo[];
  stale: RemoteWatchDeviceInfo[];
} {
  const allActive = (devices ?? []).filter((d) => d.active);
  const live: RemoteWatchDeviceInfo[] = [];
  const stale: RemoteWatchDeviceInfo[] = [];
  for (const d of allActive) {
    if (isRemoteWatchDeviceStale(d, options)) {
      stale.push(d);
    } else {
      live.push(d);
    }
  }
  return { allActive, live, stale };
}

function normalizePortableProjectForCompare(p: PortableProjectSyncEntry): Record<string, unknown> {
  return {
    ...p,
    platformPaths: undefined,
    watchDevices: undefined,
    watchConfig: p.watchConfig ? stripPortableWatchConfig(p.watchConfig) : undefined,
  };
}

function projectWatchDevicesDifferForDevice(
  a: PortableProjectSyncEntry | undefined,
  b: PortableProjectSyncEntry | undefined,
  deviceName?: string | null,
): boolean {
  const key = normalizeWatchDeviceKey(deviceName);
  if (!key) return false;
  const entryA = (a?.watchDevices ?? []).find((d) => normalizeWatchDeviceKey(d.deviceName) === key);
  const entryB = (b?.watchDevices ?? []).find((d) => normalizeWatchDeviceKey(d.deviceName) === key);
  if (Boolean(entryA?.active) !== Boolean(entryB?.active)) return true;
  if (!entryA?.active || !entryB?.active) return false;
  if ((entryA.intervalSec ?? 0) !== (entryB.intervalSec ?? 0)) return true;
  const tsA = Date.parse(entryA.updatedAt || '');
  const tsB = Date.parse(entryB.updatedAt || '');
  if (Number.isFinite(tsA) && Number.isFinite(tsB) && Math.abs(tsA - tsB) >= 30_000) {
    return true;
  }
  return false;
}

export function hasWatchPresenceDifference(
  a: Partial<PortableSettingsPayload> | null | undefined,
  b: Partial<PortableSettingsPayload> | null | undefined,
  deviceName?: string | null,
): boolean {
  const ap = a?.projects ?? [];
  const bp = b?.projects ?? [];
  const bById = new Map(bp.map((p) => [p.id, p]));
  for (const proj of ap) {
    const other = bById.get(proj.id);
    if (deviceName) {
      if (projectWatchDevicesDifferForDevice(proj, other, deviceName)) return true;
    } else if (
      stableJson(mergeWatchDevicesLists(proj.watchDevices)) !==
      stableJson(mergeWatchDevicesLists(other?.watchDevices))
    ) {
      return true;
    }
  }
  return false;
}

export function buildPortableProjectsList(
  projects: ProjectSession[],
  currentPlatform: PlatformKind,
  previousProjects?: PortableProjectSyncEntry[],
  currentDeviceName?: string | null,
): PortableProjectSyncEntry[] {
  const prevById = new Map((previousProjects ?? []).map((p) => [p.id, p]));
  const prevByRepo = new Map<string, PortableProjectSyncEntry>();
  for (const pp of previousProjects ?? []) {
    const repoKey = normalizeRepoMatchKey(pp.remoteRepo);
    if (repoKey && !prevByRepo.has(repoKey)) {
      prevByRepo.set(repoKey, pp);
    }
  }
  const cleanOwnName = (currentDeviceName ?? '').replace(/\s+/g, ' ').trim();
  const ownKey = normalizeWatchDeviceKey(cleanOwnName);
  const nowIso = new Date().toISOString();

  return projects.map((proj) => {
    const repoKey = normalizeRepoMatchKey(proj.remoteRepo);
    const prev = prevById.get(proj.id) ?? (repoKey ? prevByRepo.get(repoKey) : undefined);
    const platformPaths = extractProjectPlatformPaths(
      proj,
      currentPlatform,
      prev?.platformPaths,
    );
    const exportedPolicy =
      proj.policy === 'watch'
        ? proj.portablePolicy
          ? proj.portablePolicy
          : prev?.policy && prev.policy !== 'watch'
            ? prev.policy
            : 'auto'
        : proj.policy;

    const mergedDevices = mergeWatchDevicesLists(prev?.watchDevices, proj.remoteWatchDevices);
    const isOwnWatchActive = proj.policy === 'watch' && Boolean(proj.watchState?.running);
    const ownIntervalSec = Math.max(15, Math.round(proj.watchConfig?.intervalSec ?? 60));
    if (ownKey) {
      const existingOwn = mergedDevices.find(
        (d) => normalizeWatchDeviceKey(d.deviceName) === ownKey,
      );
      if (isOwnWatchActive) {
        let nextUpdatedAt = existingOwn?.active
          ? existingOwn.updatedAt
          : (proj.watchState?.lastCheckAt || nowIso);
        if (existingOwn?.active && proj.watchState?.lastCheckAt) {
          const prevMs = Date.parse(existingOwn.updatedAt || '');
          const checkMs = Date.parse(proj.watchState.lastCheckAt);
          const minStepMs = Math.max(45_000, getWatchHeartbeatIntervalMs(ownIntervalSec) - 10_000);
          if (Number.isFinite(checkMs) && (!Number.isFinite(prevMs) || checkMs - prevMs >= minStepMs)) {
            nextUpdatedAt = proj.watchState.lastCheckAt;
          }
        }
        const updatedOwn: RemoteWatchDeviceInfo = {
          deviceName: cleanOwnName,
          platform: currentPlatform,
          active: true,
          updatedAt: nextUpdatedAt,
          intervalSec: ownIntervalSec,
        };
        const rest = mergedDevices.filter(
          (d) => normalizeWatchDeviceKey(d.deviceName) !== ownKey,
        );
        mergedDevices.splice(0, mergedDevices.length, ...mergeWatchDevicesLists(rest, [updatedOwn]));
      } else if (existingOwn?.active) {
        const updatedOwn: RemoteWatchDeviceInfo = {
          deviceName: cleanOwnName,
          platform: currentPlatform,
          active: false,
          updatedAt: nowIso,
          intervalSec: ownIntervalSec,
        };
        const rest = mergedDevices.filter(
          (d) => normalizeWatchDeviceKey(d.deviceName) !== ownKey,
        );
        mergedDevices.splice(0, mergedDevices.length, ...mergeWatchDevicesLists(rest, [updatedOwn]));
      }
    }

    const entry: PortableProjectSyncEntry = {
      id: proj.id,
      name: proj.name,
      description: proj.description,
      remoteRepo: proj.remoteRepo,
      ...(proj.gitConnectionId ? { gitConnectionId: proj.gitConnectionId } : {}),
      ...(proj.extraRemoteTargets && proj.extraRemoteTargets.length > 0
        ? { extraRemoteTargets: proj.extraRemoteTargets.map((t) => ({ ...t })) }
        : {}),
      policy: exportedPolicy,
      trustedAutoRelease: proj.trustedAutoRelease,
      permissions: proj.permissions ? { ...proj.permissions } : undefined,
      crossAccess: proj.crossAccess ? { ...proj.crossAccess } : undefined,
      watchConfig: stripPortableWatchConfig(proj.watchConfig),
      ...(proj.sandboxConfig ? { sandboxConfig: { ...proj.sandboxConfig } } : {}),
      platformPaths: Object.keys(platformPaths).length > 0 ? platformPaths : undefined,
      ...(proj.referenceFolders && proj.referenceFolders.length > 0
        ? { referenceFolders: proj.referenceFolders.map((f) => f.trim()).filter(Boolean) }
        : {}),
      ...(mergedDevices.length > 0 ? { watchDevices: mergedDevices } : {}),
    };

    return preserveUnknownFields(
      entry as unknown as Record<string, unknown>,
      prev as unknown as Record<string, unknown> | undefined,
      LOCAL_ONLY_PROJECT_KEYS,
    ) as unknown as PortableProjectSyncEntry;
  });
}

export function isUntouchedSeedProject(
  project: Pick<ProjectSession, 'id' | 'rootPath'>,
): boolean {
  const root = (project.rootPath ?? '').trim();
  return (
    (project.id === 'proj-mwai' && root === 'C:\\Projects\\mwai') ||
    (project.id === 'proj-docs-tool' && root === 'C:\\Projects\\llama-swap-configs')
  );
}

export function mergePortableProjects(
  incomingProjects: PortableProjectSyncEntry[] | undefined,
  currentProjects: ProjectSession[],
  targetPlatform: PlatformKind,
  currentDeviceName?: string | null,
): ProjectSession[] {
  if (!Array.isArray(incomingProjects) || incomingProjects.length === 0) {
    return currentProjects;
  }
  const allCurrentAreSeeds =
    currentProjects.length > 0 && currentProjects.every((p) => isUntouchedSeedProject(p));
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

    const existingIsSeed = existing ? isUntouchedSeedProject(existing) : false;
    const incomingNonWatchPolicy =
      entry.policy && entry.policy !== 'watch' ? entry.policy : undefined;
    const resolvedPortablePolicy =
      incomingNonWatchPolicy ?? existing?.portablePolicy ?? (existing?.policy && existing.policy !== 'watch' ? existing.policy : undefined);

    // Watch mode activation & running state are strictly device-local!
    // Even if a legacy sync file contains policy === 'watch' or watchConfig.enabled === true,
    // never turn Watch ON automatically on this device.
    const resolvedPolicy = existing
      ? existing.policy === 'watch'
        ? 'watch'
        : (incomingNonWatchPolicy ?? existing.policy)
      : entry.policy && entry.policy !== 'watch'
        ? entry.policy
        : 'auto';

    const localWatchEnabled = existing ? Boolean(existing.watchConfig?.enabled) : false;
    const baseWatchCfg = entry.watchConfig ?? existing?.watchConfig;
    const mergedWatchConfig: ProjectWatchConfig | undefined = baseWatchCfg
      ? {
          intervalSec: baseWatchCfg.intervalSec,
          watchCi: Boolean(baseWatchCfg.watchCi),
          watchGit: Boolean(baseWatchCfg.watchGit),
          watchFiles: Boolean(baseWatchCfg.watchFiles),
          autoUpdateDigest: Boolean(baseWatchCfg.autoUpdateDigest),
          ...(typeof baseWatchCfg.watchReleases === 'boolean'
            ? { watchReleases: baseWatchCfg.watchReleases }
            : typeof existing?.watchConfig?.watchReleases === 'boolean'
              ? { watchReleases: existing.watchConfig.watchReleases }
              : {}),
          ...(typeof baseWatchCfg.showReleaseNotesInFeed === 'boolean'
            ? { showReleaseNotesInFeed: baseWatchCfg.showReleaseNotesInFeed }
            : typeof existing?.watchConfig?.showReleaseNotesInFeed === 'boolean'
              ? { showReleaseNotesInFeed: existing.watchConfig.showReleaseNotesInFeed }
              : {}),
          ...(typeof baseWatchCfg.mergeReleaseWithCi === 'boolean'
            ? { mergeReleaseWithCi: baseWatchCfg.mergeReleaseWithCi }
            : typeof existing?.watchConfig?.mergeReleaseWithCi === 'boolean'
              ? { mergeReleaseWithCi: existing.watchConfig.mergeReleaseWithCi }
              : {}),
          ...(typeof baseWatchCfg.autoRerunTransientCiFailures === 'boolean'
            ? { autoRerunTransientCiFailures: baseWatchCfg.autoRerunTransientCiFailures }
            : typeof existing?.watchConfig?.autoRerunTransientCiFailures === 'boolean'
              ? {
                  autoRerunTransientCiFailures:
                    existing.watchConfig.autoRerunTransientCiFailures,
                }
              : {}),
          ...(baseWatchCfg.customFocus?.trim()
            ? { customFocus: baseWatchCfg.customFocus.trim() }
            : {}),
          enabled: localWatchEnabled,
        }
      : existing?.watchConfig;

    const remoteWatchDevices = extractRemoteActiveWatchDevices(
      entry.watchDevices,
      currentDeviceName,
    );

    return {
      id: existingIsSeed ? entry.id : (existing?.id ?? entry.id),
      name: entry.name || existing?.name || 'project',
      description: entry.description ?? existing?.description,
      rootPath: resolvedRootPath,
      remoteRepo: entry.remoteRepo ?? existing?.remoteRepo,
      gitConnectionId: entry.gitConnectionId ?? existing?.gitConnectionId,
      extraRemoteTargets:
        entry.extraRemoteTargets !== undefined
          ? entry.extraRemoteTargets
          : existing?.extraRemoteTargets,
      gitBranch: existing?.gitBranch ?? 'main',
      gitDirOverride: resolvedGitDir,
      platformPaths:
        Object.keys(combinedPlatformPaths).length > 0 ? combinedPlatformPaths : undefined,
      referenceFolders:
        entry.referenceFolders !== undefined
          ? entry.referenceFolders
          : existing?.referenceFolders,
      policy: resolvedPolicy,
      ...(resolvedPortablePolicy ? { portablePolicy: resolvedPortablePolicy } : {}),
      trustedAutoRelease: entry.trustedAutoRelease ?? existing?.trustedAutoRelease,
      permissions: entry.permissions ?? existing?.permissions,
      crossAccess: entry.crossAccess ?? existing?.crossAccess,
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
      planHistory: existing?.planHistory ?? [],
      ciWatch: existing?.ciWatch ?? null,
      watchConfig: mergedWatchConfig,
      ...(entry.sandboxConfig ?? existing?.sandboxConfig
        ? { sandboxConfig: { ...(entry.sandboxConfig ?? existing?.sandboxConfig)! } }
        : {}),
      watchState: existing?.watchState ?? { running: false, checkCount: 0 },
      ...(remoteWatchDevices.length > 0 ? { remoteWatchDevices } : {}),
    };
  });

  // Keep any strictly local non-seed projects not present in the incoming file
  if (!allCurrentAreSeeds) {
    for (const existing of currentProjects) {
      if (!matchedCurrentIds.has(existing.id) && !isUntouchedSeedProject(existing)) {
        mergedList.push(existing);
      }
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
  if ((ps.sendShortcut ?? 'enter') !== (ns.sendShortcut ?? 'enter')) {
    changes.push(
      `Отправка сообщений: ${(ns.sendShortcut ?? 'enter') === 'ctrl_enter' ? 'Ctrl+Enter' : 'Enter'}`,
    );
  }
  if (
    ps.gitAuthorName !== ns.gitAuthorName ||
    ps.gitAuthorEmail !== ns.gitAuthorEmail ||
    ps.gitService !== ns.gitService ||
    ps.gitServiceUrl !== ns.gitServiceUrl ||
    stableJson(stripGitConnectionTokens(ps.gitConnections)) !==
      stableJson(stripGitConnectionTokens(ns.gitConnections))
  ) {
    changes.push('Профиль Git и подключения');
  }
  const stripTgSecrets = (s: Partial<SettingsState>) => ({
    telegram: s.telegramConfig
      ? { ...s.telegramConfig, botToken: undefined, relayAuthToken: undefined }
      : null,
    channels: Array.isArray(s.notificationChannels)
      ? s.notificationChannels.map((ch) => ({ ...ch, webhookAuthHeaderValue: undefined }))
      : [],
  });
  if (stableJson(stripTgSecrets(ps)) !== stableJson(stripTgSecrets(ns))) {
    changes.push('Telegram / каналы уведомлений');
  }
  if (
    ps.allowLocalShellTool !== ns.allowLocalShellTool ||
    ps.localShellToolMode !== ns.localShellToolMode ||
    Boolean(ps.allowRecursiveDirDelete) !== Boolean(ns.allowRecursiveDirDelete) ||
    (ps.officeDocumentToolsEnabled !== false) !== (ns.officeDocumentToolsEnabled !== false) ||
    (ps.showReleaseNotesInFeed !== false) !== (ns.showReleaseNotesInFeed !== false) ||
    ps.maxAgentSteps !== ns.maxAgentSteps ||
    ps.unlimitedAgentSteps !== ns.unlimitedAgentSteps ||
    ps.autoSelfLearn !== ns.autoSelfLearn ||
    ps.autoCompactThresholdPct !== ns.autoCompactThresholdPct ||
    ps.webSearchEnabled !== ns.webSearchEnabled
  ) {
    changes.push('Параметры агента');
  }
  if (
    stableJson(normalizeWatchAiAnalysisConfig(ps.watchAiAnalysis)) !==
    stableJson(normalizeWatchAiAnalysisConfig(ns.watchAiAnalysis))
  ) {
    changes.push('ИИ-анализ событий Watch');
  }
  if (stableJson(ps.promptTemplates) !== stableJson(ns.promptTemplates)) {
    changes.push('Шаблоны системных промптов');
  }
  if (stableJson(ps.generationParams) !== stableJson(ns.generationParams)) {
    changes.push('Параметры генерации');
  }
  const prevCtxOverrides = filterPortableModelOverrides(
    ps.modelContextOverrides,
    prev.providers,
    next.providers,
  );
  const nextCtxOverrides = filterPortableModelOverrides(
    ns.modelContextOverrides,
    next.providers,
    prev.providers,
  );
  if (stableJson(prevCtxOverrides) !== stableJson(nextCtxOverrides)) {
    changes.push('Контекст моделей (n_ctx)');
  }
  const prevReasOverrides = filterPortableModelOverrides(
    ps.modelReasoningOverrides,
    prev.providers,
    next.providers,
  );
  const nextReasOverrides = filterPortableModelOverrides(
    ns.modelReasoningOverrides,
    next.providers,
    prev.providers,
  );
  if (stableJson(prevReasOverrides) !== stableJson(nextReasOverrides)) {
    changes.push('Форсирование рассуждения моделей');
  }
  const prevModOverrides = filterPortableModelOverrides(
    ps.modelModalityOverrides,
    prev.providers,
    next.providers,
  );
  const nextModOverrides = filterPortableModelOverrides(
    ns.modelModalityOverrides,
    next.providers,
    prev.providers,
  );
  if (stableJson(prevModOverrides) !== stableJson(nextModOverrides)) {
    changes.push('Модальности моделей (аудио/фото/видео/PDF)');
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
  if (
    stableJson(prevRules.map(normalizeRuleForSyncCompare)) !==
    stableJson(next.selfLearningRules.map(normalizeRuleForSyncCompare))
  ) {
    changes.push(`Правила памяти (${next.selfLearningRules.length})`);
  }

  if (next.projects && Array.isArray(prev.projects)) {
    if (
      stableJson(prev.projects.map(normalizePortableProjectForCompare)) !==
      stableJson(next.projects.map(normalizePortableProjectForCompare))
    ) {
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

const DEFAULT_LOCAL_PROVIDER_CONTEXT_LENGTH = 32768;
const DEFAULT_LOCAL_PROVIDER_REASONING_EFFORTS: ReasoningEffort[] = ['none', 'low', 'medium'];

const KNOWN_LOCAL_PROVIDER_ID_SET = new Set([
  'llama-swap',
  'ollama',
  'lm-studio',
  'lmstudio',
  'vllm',
  'koboldcpp',
  'local',
  'llamacpp',
  'llama-cpp',
  'text-generation-webui',
]);

/**
 * Returns true if a per-model override key (`${providerId}::${modelId}`) belongs to a
 * local provider (`!provider.isOnline`). Local model context windows and reasoning levels
 * depend on each machine's GPU/VRAM and loaded model configs, so they must stay device-local.
 */
export function isLocalProviderOverrideKey(
  key: string,
  ...providerLists: Array<readonly ProviderConfig[] | undefined | null>
): boolean {
  const sepIdx = key.indexOf('::');
  if (sepIdx <= 0) return false;
  const providerId = key.slice(0, sepIdx).trim();
  if (!providerId) return false;

  let matchedAnyProvider = false;
  for (const list of providerLists) {
    if (!Array.isArray(list)) continue;
    const found = list.find((p) => p.id === providerId);
    if (found) {
      matchedAnyProvider = true;
      if (!found.isOnline) return true;
    }
  }
  if (matchedAnyProvider) return false;

  const normalized = providerId.toLowerCase();
  if (KNOWN_LOCAL_PROVIDER_ID_SET.has(normalized)) return true;
  if (/^local[-_]/i.test(normalized)) return true;
  return false;
}

/**
 * Returns only portable (cloud/online) per-model overrides, stripping entries belonging
 * to local providers so hardware-specific context windows and reasoning levels never sync.
 */
export function filterPortableModelOverrides<T>(
  overrides: Record<string, T> | undefined,
  ...providerLists: Array<readonly ProviderConfig[] | undefined | null>
): Record<string, T> {
  if (!overrides || typeof overrides !== 'object') return {};
  const result: Record<string, T> = {};
  for (const [key, val] of Object.entries(overrides)) {
    if (isLocalProviderOverrideKey(key, ...providerLists)) continue;
    result[key] = val;
  }
  return result;
}

/**
 * Merges incoming portable per-model overrides into the current device's map while
 * strictly preserving every local-provider override on this device and ignoring any
 * local-provider overrides from incoming (or legacy) sync files.
 */
export function mergePortableModelOverrides<T>(
  currentOverrides: Record<string, T> | undefined,
  incomingOverrides: Record<string, T> | undefined,
  currentProviders?: readonly ProviderConfig[] | null,
  incomingProviders?: readonly ProviderConfig[] | null,
): Record<string, T> {
  const merged: Record<string, T> = {};
  if (currentOverrides && typeof currentOverrides === 'object') {
    for (const [key, val] of Object.entries(currentOverrides)) {
      merged[key] = val;
    }
  }
  if (incomingOverrides && typeof incomingOverrides === 'object') {
    for (const [key, val] of Object.entries(incomingOverrides)) {
      if (isLocalProviderOverrideKey(key, currentProviders, incomingProviders)) continue;
      merged[key] = val;
    }
  }
  return merged;
}

/**
 * Strips all secret tokens, masked keys, and device-local model overrides before writing
 * portable settings exports or cross-device sync files (e.g. OneDrive/Dropbox/Syncthing).
 */
export function stripSecretsFromSettings(
  settings: SettingsState,
  providers?: readonly ProviderConfig[],
): Partial<SettingsState> {
  const copy: Partial<SettingsState> = { ...settings };
  delete copy.gitServiceToken;
  if (Array.isArray(copy.gitConnections)) {
    copy.gitConnections = stripGitConnectionTokens(copy.gitConnections);
  }
  delete copy.settingsSyncFilePath;
  delete copy.settingsSyncEnabled;
  delete copy.settingsSyncLastSyncedAt;
  delete copy.settingsSyncHistory;
  // Remote Host / Remote Client, host OS power/startup, and update check settings are strictly device-local
  delete copy.remoteHostEnabled;
  delete copy.remoteHostAutoStart;
  delete copy.remoteHostPort;
  delete copy.remoteHostToken;
  delete copy.remoteHostAllowRememberToken;
  delete copy.remoteConnectedHost;
  delete copy.remoteClientDeviceName;
  delete copy.minimizeToTray;
  delete copy.autostartEnabled;
  delete copy.keepAwakeMode;
  delete copy.keepAwakeDesktop;
  delete copy.autoCheckUpdates;
  if (copy.modelContextOverrides) {
    copy.modelContextOverrides = filterPortableModelOverrides(
      copy.modelContextOverrides,
      providers,
    );
  }
  if (copy.modelReasoningOverrides) {
    copy.modelReasoningOverrides = filterPortableModelOverrides(
      copy.modelReasoningOverrides,
      providers,
    );
  }
  if (copy.modelModalityOverrides) {
    copy.modelModalityOverrides = filterPortableModelOverrides(
      copy.modelModalityOverrides,
      providers,
    );
  }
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
 * Strips secrets, runtime status, per-device model lists, favorites, and (for local
 * providers) hardware-dependent `contextLength` & `reasoningEfforts` so sync diffs
 * and conflict detection ignore device-local model/VRAM differences.
 */
export function stripProviderSyncMetadata(providers: ProviderConfig[]): Array<Partial<ProviderConfig>> {
  return providers.map((p) => ({
    ...p,
    apiKeyMasked: undefined,
    models: undefined,
    favoriteModels: undefined,
    status: undefined,
    ...(p.isOnline
      ? {}
      : {
          contextLength: undefined,
          reasoningEfforts: undefined,
        }),
  }));
}

export function stripSecretsFromProviders(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.map((p) => ({
    ...p,
    apiKeyMasked: undefined,
    favoriteModels: [],
    models: p.isOnline ? p.models : [],
    ...(p.isOnline
      ? {}
      : {
          contextLength: DEFAULT_LOCAL_PROVIDER_CONTEXT_LENGTH,
          reasoningEfforts: [...DEFAULT_LOCAL_PROVIDER_REASONING_EFFORTS],
        }),
  }));
}

/**
 * Merges synced providers into the current device's provider list while keeping
 * each device's `models`, `favoriteModels`, `apiKeyMasked`, runtime `status`, and
 * (for local providers) `contextLength` and `reasoningEfforts` strictly local.
 * - Existing providers (matched by `id` or normalized `baseUrl`): update shared config only.
 * - New providers from sync: add with `favoriteModels: []` (online keeps incoming `models`,
 *   `contextLength`, and `reasoningEfforts`; local starts with `models: []` and neutral defaults).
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
      const isLocal = !existing.isOnline;
      merged.push({
        ...incoming,
        id: existing.id,
        apiKeyMasked: existing.apiKeyMasked,
        models: existing.models,
        favoriteModels: existing.favoriteModels,
        status: existing.status,
        ...(isLocal
          ? {
              contextLength: existing.contextLength,
              reasoningEfforts: existing.reasoningEfforts,
            }
          : {}),
      });
    } else {
      merged.push({
        ...incoming,
        apiKeyMasked: undefined,
        models: incoming.isOnline ? incoming.models : [],
        favoriteModels: [],
        ...(!incoming.isOnline
          ? {
              contextLength: DEFAULT_LOCAL_PROVIDER_CONTEXT_LENGTH,
              reasoningEfforts: [...DEFAULT_LOCAL_PROVIDER_REASONING_EFFORTS],
            }
          : {}),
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
  return servers.map((s) => {
    const rules = Array.isArray(s.rules) ? normalizeMcpRules(s.rules) : [];
    return {
      ...s,
      authToken: undefined,
      ...(s.autoLearn !== undefined ? { autoLearn: s.autoLearn } : {}),
      ...(rules.length > 0 ? { rules } : { rules: undefined }),
    };
  });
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

  const strippedSettings = stripSecretsFromSettings(input.settings, input.providers);
  const strippedProviders = stripSecretsFromProviders(input.providers);
  const strippedMcp = stripSecretsFromMcp(input.mcpServers);
  const clonedCommands = input.slashCommands.map((c) => ({ ...c }));
  const clonedRules = input.selfLearningRules.map((r) => ({ ...r }));
  const portableProjects = input.projects
    ? buildPortableProjectsList(
        input.projects,
        sourcePlatform,
        input.previousPayload?.projects,
        deviceName,
      )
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

  // Preserve any unknown fields added by newer app versions inside settings / top-level payload
  preserveUnknownFields(
    strippedSettings as unknown as Record<string, unknown>,
    input.previousPayload?.settings as unknown as Record<string, unknown> | undefined,
    LOCAL_ONLY_SETTINGS_KEYS,
  );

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
  preserveUnknownFields(
    payload as unknown as Record<string, unknown>,
    input.previousPayload as unknown as Record<string, unknown> | undefined,
  );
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
    deviceName?: string;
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
  const resolvedDefaultProjectsDir = resolveOsPath(
    'defaultProjectsDir',
    current.settings.defaultProjectsDir,
  );
  const resolvedDefaultSeparateGitDir = resolveOsPath(
    'defaultSeparateGitDir',
    current.settings.defaultSeparateGitDir,
  );

  // Also ensure mergedPlatformPaths[targetPlatform] reflects the resolved paths for this OS
  mergedPlatformPaths[targetPlatform] = sanitizePlatformPathsForTarget(
    {
      chatsFolder: resolvedChatsFolder,
      projectsContextFolder: resolvedProjectsContextFolder,
      watchKnowledgeFolder: resolvedWatchKnowledgeFolder,
      defaultProjectsDir: resolvedDefaultProjectsDir,
      defaultSeparateGitDir: resolvedDefaultSeparateGitDir,
    },
    targetPlatform,
  );

  const normalizeEvents = (
    primary?: Partial<Record<TriggerEventKind, boolean>>,
    secondary?: Partial<Record<TriggerEventKind, boolean>>,
  ): Record<TriggerEventKind, boolean> => ({
    ci_failed: primary?.ci_failed ?? secondary?.ci_failed ?? true,
    ci_passed: primary?.ci_passed ?? secondary?.ci_passed ?? false,
    release_published: primary?.release_published ?? secondary?.release_published ?? true,
    watch_alert: primary?.watch_alert ?? secondary?.watch_alert ?? true,
    agent_finished: primary?.agent_finished ?? secondary?.agent_finished ?? true,
    agent_approval_needed: primary?.agent_approval_needed ?? secondary?.agent_approval_needed ?? true,
    agent_error: primary?.agent_error ?? secondary?.agent_error ?? true,
  });

  const mergedTelegram =
    incomingSettings.telegramConfig || current.settings.telegramConfig
      ? {
          ...(current.settings.telegramConfig ?? incomingSettings.telegramConfig!),
          ...(incomingSettings.telegramConfig ?? {}),
          events: normalizeEvents(
            incomingSettings.telegramConfig?.events,
            current.settings.telegramConfig?.events,
          ),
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
        events: normalizeEvents(ch.events),
        webhookAuthHeaderValue: localWebhookSecretById.get(ch.id) ?? undefined,
      }))
    : current.settings.notificationChannels;

  const mergedHistory: SettingsSyncHistoryEntry[] = Array.isArray(obj.changeHistory)
    ? obj.changeHistory.slice(0, MAX_SETTINGS_SYNC_HISTORY)
    : (current.settings.settingsSyncHistory ?? []).slice(0, MAX_SETTINGS_SYNC_HISTORY);

  // Keep telegramHookLogFilePath OS-compatible so Windows/Linux/Android paths don't leak across OSes
  const resolvedTelegramHookLogFilePath = (() => {
    const rawHookPath = incomingSettings.telegramHookLogFilePath;
    if (typeof rawHookPath === 'string' && rawHookPath.trim()) {
      const compatible = isPathCompatibleWithPlatform(rawHookPath, targetPlatform);
      const sameOsOrPortable =
        !sourcePlatform ||
        sourcePlatform === targetPlatform ||
        isPortablePlaceholderPath(rawHookPath);
      if (compatible && sameOsOrPortable) {
        return rawHookPath.trim();
      }
      skippedIncompatiblePaths.push(`telegramHookLogFilePath: ${rawHookPath}`);
    }
    return current.settings.telegramHookLogFilePath;
  })();

  // Merge settings while strictly preserving device-local tokens, sync config, power mode, autostart, and OS-safe paths
  const mergedSettings: SettingsState = {
    ...current.settings,
    ...incomingSettings,
    chatsFolder: resolvedChatsFolder,
    projectsContextFolder: resolvedProjectsContextFolder,
    watchKnowledgeFolder: resolvedWatchKnowledgeFolder,
    defaultProjectsDir: resolvedDefaultProjectsDir,
    defaultSeparateGitDir: resolvedDefaultSeparateGitDir,
    telegramHookLogFilePath: resolvedTelegramHookLogFilePath,
    platformPaths: mergedPlatformPaths,
    settingsSyncHistory: mergedHistory,
    ...(mergedTelegram ? { telegramConfig: mergedTelegram } : {}),
    ...(mergedChannels ? { notificationChannels: mergedChannels } : {}),
    gitServiceToken: current.settings.gitServiceToken,
    ...(Array.isArray(incomingSettings.gitConnections) && incomingSettings.gitConnections.length > 0
      ? {
          gitConnections: mergePortableGitConnections(
            incomingSettings.gitConnections,
            current.settings.gitConnections,
          ),
        }
      : current.settings.gitConnections
        ? { gitConnections: current.settings.gitConnections }
        : {}),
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
    keepAwakeMode: current.settings.keepAwakeMode,
    keepAwakeDesktop: current.settings.keepAwakeDesktop,
    autoCheckUpdates: current.settings.autoCheckUpdates,
    modelContextOverrides: mergePortableModelOverrides(
      current.settings.modelContextOverrides,
      incomingSettings.modelContextOverrides,
      current.providers,
      obj.providers,
    ),
    modelReasoningOverrides: mergePortableModelOverrides(
      current.settings.modelReasoningOverrides,
      incomingSettings.modelReasoningOverrides,
      current.providers,
      obj.providers,
    ),
    modelModalityOverrides: mergePortableModelOverrides(
      current.settings.modelModalityOverrides,
      incomingSettings.modelModalityOverrides,
      current.providers,
      obj.providers,
    ),
    platform: targetPlatform,
  };

  // Merge providers while keeping local keys, models, favorites, status, local context/reasoning, and local-only providers intact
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
    ? obj.mcpServers.map((s) => {
        const rules = Array.isArray(s.rules) ? normalizeMcpRules(s.rules) : [];
        return {
          ...s,
          ...(rules.length > 0 ? { rules } : { rules: undefined }),
          authToken:
            localMcpTokenById.get(s.id) ??
            localMcpTokenByTarget.get(`${s.transport}:${(s.target || '').trim().toLowerCase()}`) ??
            undefined,
        };
      })
    : current.mcpServers;

  const mergedCommands = Array.isArray(obj.slashCommands) && obj.slashCommands.length > 0
    ? obj.slashCommands
    : current.slashCommands;

  const mergedRules = Array.isArray(obj.selfLearningRules)
    ? obj.selfLearningRules
    : current.selfLearningRules;

  const mergedProjects = current.projects
    ? mergePortableProjects(obj.projects, current.projects, targetPlatform, current.deviceName)
    : undefined;

  const skippedNote =
    skippedIncompatiblePaths.length > 0
      ? ` · пути другой ОС пропущены (${skippedIncompatiblePaths.length})`
      : '';

  const sanitizedIncomingSettings: Partial<SettingsState> = { ...incomingSettings };
  delete sanitizedIncomingSettings.keepAwakeMode;
  delete sanitizedIncomingSettings.keepAwakeDesktop;
  delete sanitizedIncomingSettings.autoCheckUpdates;
  delete sanitizedIncomingSettings.minimizeToTray;
  delete sanitizedIncomingSettings.autostartEnabled;
  delete sanitizedIncomingSettings.gitServiceToken;
  if (Array.isArray(sanitizedIncomingSettings.gitConnections)) {
    sanitizedIncomingSettings.gitConnections = stripGitConnectionTokens(
      sanitizedIncomingSettings.gitConnections,
    );
  }
  delete sanitizedIncomingSettings.settingsSyncFilePath;
  delete sanitizedIncomingSettings.settingsSyncEnabled;
  delete sanitizedIncomingSettings.settingsSyncLastSyncedAt;
  delete sanitizedIncomingSettings.settingsSyncHistory;
  delete sanitizedIncomingSettings.remoteHostEnabled;
  delete sanitizedIncomingSettings.remoteHostAutoStart;
  delete sanitizedIncomingSettings.remoteHostPort;
  delete sanitizedIncomingSettings.remoteHostToken;
  delete sanitizedIncomingSettings.remoteHostAllowRememberToken;
  delete sanitizedIncomingSettings.remoteConnectedHost;
  delete sanitizedIncomingSettings.remoteClientDeviceName;

  const normalizedPayload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    appVersion: obj.appVersion || '0.0.0',
    sourcePlatform,
    exportedByDevice: obj.exportedByDevice,
    platformPaths: mergedPlatformPaths,
    changeHistory: mergedHistory,
    settings: {
      ...sanitizedIncomingSettings,
      ...(incomingSettings.modelContextOverrides
        ? {
            modelContextOverrides: filterPortableModelOverrides(
              incomingSettings.modelContextOverrides,
              current.providers,
              obj.providers,
            ),
          }
        : {}),
      ...(incomingSettings.modelReasoningOverrides
        ? {
            modelReasoningOverrides: filterPortableModelOverrides(
              incomingSettings.modelReasoningOverrides,
              current.providers,
              obj.providers,
            ),
          }
        : {}),
      ...(incomingSettings.modelModalityOverrides
        ? {
            modelModalityOverrides: filterPortableModelOverrides(
              incomingSettings.modelModalityOverrides,
              current.providers,
              obj.providers,
            ),
          }
        : {}),
    },
    providers: mergedProviders,
    mcpServers: mergedMcp,
    slashCommands: mergedCommands,
    selfLearningRules: mergedRules,
    ...(Array.isArray(obj.projects) ? { projects: obj.projects } : {}),
  };
  preserveUnknownFields(
    normalizedPayload.settings as unknown as Record<string, unknown>,
    incomingSettings as unknown as Record<string, unknown>,
    LOCAL_ONLY_SETTINGS_KEYS,
  );
  preserveUnknownFields(
    normalizedPayload as unknown as Record<string, unknown>,
    obj as unknown as Record<string, unknown>,
  );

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
  {
    field: 'defaultProjectsDir',
    label: 'Папка проектов (исходный код)',
    description: 'Папка по умолчанию, где хранятся рабочие директории проектов.',
  },
  {
    field: 'defaultSeparateGitDir',
    label: 'Папка внешних Git-репозиториев',
    description: 'Папка по умолчанию для хранения внешних каталогов .git (--separate-git-dir).',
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
    | 'platform'
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'watchKnowledgeFolder'
    | 'defaultProjectsDir'
    | 'defaultSeparateGitDir'
    | 'platformPaths'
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

export interface SyncConflictDiffEntry {
  key: string;
  label: string;
  kind: 'changed' | 'added_local' | 'added_incoming' | 'removed_local' | 'removed_incoming';
  localValue: string;
  incomingValue: string;
}

export interface SyncConflictItem {
  id: SyncConflictSectionId;
  title: string;
  localSummary: string;
  incomingSummary: string;
  diffs?: SyncConflictDiffEntry[];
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

function normalizeRuleTextForSync(raw: string | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeRuleForSyncCompare(rule: SelfLearningRule): Omit<SelfLearningRule, 'hitCount' | 'updatedAt'> {
  return {
    id: rule.id,
    scope: rule.scope,
    ...(rule.scope === 'project' && rule.projectId ? { projectId: rule.projectId } : {}),
    category: rule.category,
    ruleText: normalizeRuleTextForSync(rule.ruleText),
    source: rule.source,
    enabled: Boolean(rule.enabled),
    ...(rule.pinned ? { pinned: true } : {}),
  };
}

function deduplicateSelfLearningRulesForSync(rules: SelfLearningRule[]): SelfLearningRule[] {
  const seen = new Map<string, number>();
  const out: SelfLearningRule[] = [];
  for (const rule of rules) {
    const dedupKey = `${rule.scope}::${rule.scope === 'project' ? (rule.projectId ?? '') : ''}::${normalizeRuleTextForSync(rule.ruleText).toLowerCase()}`;
    const existingIdx = seen.get(dedupKey);
    if (existingIdx === undefined) {
      seen.set(dedupKey, out.length);
      out.push(rule);
      continue;
    }
    const existing = out[existingIdx];
    const preferIncoming =
      (Boolean(rule.pinned) && !existing.pinned) ||
      (Boolean(rule.pinned) === Boolean(existing.pinned) &&
        (rule.updatedAt || '') > (existing.updatedAt || ''));
    const chosen = preferIncoming ? rule : existing;
    out[existingIdx] = {
      ...chosen,
      hitCount: Math.max(existing.hitCount ?? 1, rule.hitCount ?? 1),
      updatedAt:
        (rule.updatedAt || '') >= (existing.updatedAt || '')
          ? rule.updatedAt
          : existing.updatedAt,
    };
  }
  return out;
}

function extractSectionValue(
  payload: Partial<PortableSettingsPayload> | null | undefined,
  id: SyncConflictSectionId,
  extraProviders?: readonly ProviderConfig[],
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
        autonomousPlanExecution: Boolean(s.autonomousPlanExecution),
        autonomousPlanDelaySec: s.autonomousPlanDelaySec ?? 60,
        allowLocalShellTool: s.allowLocalShellTool,
        localShellToolMode: s.localShellToolMode ?? (s.allowLocalShellTool ? 'ask' : 'off'),
        officeDocumentToolsEnabled: s.officeDocumentToolsEnabled !== false,
        autoSelfLearn: s.autoSelfLearn,
        autoCompactThresholdPct: s.autoCompactThresholdPct,
        generationParams: s.generationParams,
        webSearchEnabled: s.webSearchEnabled,
        syncPlansToKnowledgeFolder: s.syncPlansToKnowledgeFolder,
        saveChatMediaToHistoryFolder: s.saveChatMediaToHistoryFolder,
        saveProjectMediaToHistoryFolder: s.saveProjectMediaToHistoryFolder,
        showReleaseNotesInFeed: s.showReleaseNotesInFeed !== false,
        watchDigestTemplate: s.watchDigestTemplate,
        watchAiAnalysis: normalizeWatchAiAnalysisConfig(s.watchAiAnalysis),
      };
    case 'git':
      return {
        gitAuthorName: s.gitAuthorName ?? '',
        gitAuthorEmail: s.gitAuthorEmail ?? '',
        gitService: s.gitService ?? 'github',
        gitServiceUrl: s.gitServiceUrl ?? '',
        gitConnections: stripGitConnectionTokens(s.gitConnections),
      };
    case 'prompts':
      return s.promptTemplates ?? null;
    case 'telegram':
      return {
        telegramConfig: s.telegramConfig
          ? { ...s.telegramConfig, botToken: undefined, relayAuthToken: undefined }
          : null,
        notificationChannels: Array.isArray(s.notificationChannels)
          ? s.notificationChannels.map((ch) => ({ ...ch, webhookAuthHeaderValue: undefined }))
          : [],
      };
    case 'providers':
      return stripProviderSyncMetadata(payload?.providers ?? []);
    case 'overrides':
      return {
        modelContextOverrides: filterPortableModelOverrides(
          s.modelContextOverrides,
          payload?.providers,
          extraProviders,
        ),
        modelReasoningOverrides: filterPortableModelOverrides(
          s.modelReasoningOverrides,
          payload?.providers,
          extraProviders,
        ),
        modelModalityOverrides: filterPortableModelOverrides(
          s.modelModalityOverrides,
          payload?.providers,
          extraProviders,
        ),
      };
    case 'mcp':
      return stripSecretsFromMcp(payload?.mcpServers ?? []);
    case 'commands':
      return payload?.slashCommands ?? [];
    case 'rules':
      return (payload?.selfLearningRules ?? []).map(normalizeRuleForSyncCompare);
    case 'projects':
      return (payload?.projects ?? []).map(normalizePortableProjectForCompare);
  }
}

export const ALL_SYNC_SECTION_IDS: SyncConflictSectionId[] = [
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

export function haveSamePortableContent(
  a: Partial<PortableSettingsPayload> | null | undefined,
  b: Partial<PortableSettingsPayload> | null | undefined,
): boolean {
  if (!a || !b) return false;
  return ALL_SYNC_SECTION_IDS.every(
    (id) =>
      stableJson(extractSectionValue(a, id, b.providers)) ===
      stableJson(extractSectionValue(b, id, a.providers)),
  );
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
    case 'telegram': {
      const tgLabel = s.telegramConfig?.enabled
        ? `TG вкл (${s.telegramConfig.botUsername || s.telegramConfig.targetChatId || 'бот'})`
        : 'TG выкл';
      const chCount = Array.isArray(s.notificationChannels) ? s.notificationChannels.length : 0;
      return chCount > 0 ? `${tgLabel} · каналов: ${chCount}` : tgLabel;
    }
    case 'providers': {
      const provs = payload?.providers ?? [];
      return `Провайдеров: ${provs.length}`;
    }
    case 'overrides': {
      const ctxN = Object.keys(
        filterPortableModelOverrides(s.modelContextOverrides, payload?.providers),
      ).length;
      const reasN = Object.keys(
        filterPortableModelOverrides(s.modelReasoningOverrides, payload?.providers),
      ).length;
      const modN = Object.keys(
        filterPortableModelOverrides(s.modelModalityOverrides, payload?.providers),
      ).length;
      return `Лимитов n_ctx: ${ctxN}, рассуждений: ${reasN}${modN > 0 ? `, модальностей: ${modN}` : ''}`;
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

function formatSyncDiffValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return 'не задано';
  if (typeof val === 'boolean') return val ? 'вкл' : 'выкл';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    const clean = val.replace(/\s+/g, ' ').trim();
    return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
  }
  const serialized = stableJson(val);
  return serialized.length > 140 ? `${serialized.slice(0, 137)}…` : serialized;
}

function formatStringDiffExcerpts(
  localRaw: string | undefined,
  incomingRaw: string | undefined,
): { localValue: string; incomingValue: string } {
  const a = localRaw ?? '';
  const b = incomingRaw ?? '';
  if (!a && !b) return { localValue: 'пусто', incomingValue: 'пусто' };
  if (!a) return { localValue: 'не задано (по умолчанию)', incomingValue: formatSyncDiffValue(b) };
  if (!b) return { localValue: formatSyncDiffValue(a), incomingValue: 'не задано (по умолчанию)' };

  let prefix = 0;
  const maxCommon = Math.min(a.length, b.length);
  while (prefix < maxCommon && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  const snippetStart = Math.max(0, prefix - 24);
  const clip = (str: string): string => {
    const slice = str.slice(snippetStart, snippetStart + 120).replace(/\s+/g, ' ').trim();
    const head = snippetStart > 0 ? '…' : '';
    const tail = snippetStart + 120 < str.length ? '…' : '';
    return `${head}${slice}${tail} (${str.length} симв.)`;
  };
  return {
    localValue: clip(a),
    incomingValue: clip(b),
  };
}

function formatRuleDiffSummary(rule: SelfLearningRule): string {
  const flags = [
    rule.enabled ? 'вкл' : 'выкл',
    rule.pinned ? 'закреплено' : null,
    rule.source === 'manual' ? 'вручную' : 'авто',
  ]
    .filter(Boolean)
    .join(', ');
  return `[${flags}] ${normalizeRuleTextForSync(rule.ruleText)}`;
}

export function buildConflictSectionDiffs(input: {
  id: SyncConflictSectionId;
  localPayload: Partial<PortableSettingsPayload> | null | undefined;
  incomingPayload: Partial<PortableSettingsPayload> | null | undefined;
  basePayload?: Partial<PortableSettingsPayload> | null | undefined;
  allKnownProviders?: readonly ProviderConfig[];
}): SyncConflictDiffEntry[] {
  const diffs: SyncConflictDiffEntry[] = [];
  const ls = input.localPayload?.settings ?? {};
  const is = input.incomingPayload?.settings ?? {};
  const knownProviders = input.allKnownProviders ?? [
    ...(input.basePayload?.providers ?? []),
    ...(input.localPayload?.providers ?? []),
    ...(input.incomingPayload?.providers ?? []),
  ];

  const pushFieldDiff = (key: string, label: string, localVal: unknown, incomingVal: unknown) => {
    if (stableJson(localVal ?? null) === stableJson(incomingVal ?? null)) return;
    diffs.push({
      key,
      label,
      kind: 'changed',
      localValue: formatSyncDiffValue(localVal),
      incomingValue: formatSyncDiffValue(incomingVal),
    });
  };

  switch (input.id) {
    case 'appearance': {
      const fields: Array<[keyof SettingsState, string]> = [
        ['theme', 'Тема'],
        ['wallpaper', 'Обои'],
        ['wallpaperSeed', 'Вариант узора'],
        ['accentColor', 'Акцентный цвет'],
        ['accentIntensity', 'Насыщенность акцента'],
        ['wallpaperIntensity', 'Интенсивность обоев'],
        ['bubbleSurfaceMode', 'Стиль сообщений'],
        ['bubbleOpacity', 'Прозрачность сообщений'],
        ['gradientEnabled', 'Градиент'],
        ['uiScaleLandscape', 'Масштаб (гориз.)'],
        ['uiScalePortrait', 'Масштаб (верт.)'],
      ];
      for (const [f, label] of fields) pushFieldDiff(String(f), label, ls[f], is[f]);
      break;
    }
    case 'agent': {
      const fields: Array<[keyof SettingsState, string]> = [
        ['maxAgentSteps', 'Макс. шагов агента'],
        ['unlimitedAgentSteps', 'Без лимита шагов'],
        ['autonomousPlanExecution', 'Автономное выполнение плана'],
        ['autonomousPlanDelaySec', 'Пауза между этапами плана (сек)'],
        ['allowLocalShellTool', 'Локальный shell'],
        ['localShellToolMode', 'Режим команд shell агента'],
        ['autoSelfLearn', 'Авто-самообучение'],
        ['autoCompactThresholdPct', 'Порог сжатия (%)'],
        ['webSearchEnabled', 'Веб-поиск'],
        ['syncPlansToKnowledgeFolder', 'Синк планов в Знания'],
        ['saveChatMediaToHistoryFolder', 'Кэш медиа в папку чатов'],
        ['saveProjectMediaToHistoryFolder', 'Кэш медиа в папку проектов'],
        ['generationParams', 'Параметры генерации'],
      ];
      for (const [f, label] of fields) pushFieldDiff(String(f), label, ls[f], is[f]);
      pushFieldDiff(
        'officeDocumentToolsEnabled',
        'Инструменты PDF/Office',
        ls.officeDocumentToolsEnabled !== false,
        is.officeDocumentToolsEnabled !== false,
      );

      pushFieldDiff(
        'showReleaseNotesInFeed',
        'Описание релиза в ленте проекта',
        ls.showReleaseNotesInFeed !== false,
        is.showReleaseNotesInFeed !== false,
      );

      // Human-readable per-field diff for normalized Watch AI analysis config
      const lw = normalizeWatchAiAnalysisConfig(ls.watchAiAnalysis);
      const iw = normalizeWatchAiAnalysisConfig(is.watchAiAnalysis);
      pushFieldDiff('watchAiAnalysis.enabled', 'ИИ-анализ Watch: включён', lw.enabled, iw.enabled);
      pushFieldDiff(
        'watchAiAnalysis.modelMode',
        'ИИ-анализ Watch: режим модели',
        lw.modelMode === 'manual' ? 'Вручную' : 'По умолчанию (локальная)',
        iw.modelMode === 'manual' ? 'Вручную' : 'По умолчанию (локальная)',
      );
      if ((lw.providerId ?? '') !== (iw.providerId ?? '') || (lw.model ?? '') !== (iw.model ?? '')) {
        const fmtModel = (pId?: string, mId?: string) =>
          [mId, pId].filter(Boolean).join(' · ') || 'по умолчанию устройства';
        pushFieldDiff(
          'watchAiAnalysis.model',
          'ИИ-анализ Watch: модель',
          fmtModel(lw.providerId, lw.model),
          fmtModel(iw.providerId, iw.model),
        );
      }
      pushFieldDiff(
        'watchAiAnalysis.reuseRecentLocalModel',
        'ИИ-анализ Watch: не выгружать недавнюю локальную модель',
        lw.reuseRecentLocalModel !== false,
        iw.reuseRecentLocalModel !== false,
      );
      pushFieldDiff(
        'watchAiAnalysis.recentLocalModelWindowSec',
        'ИИ-анализ Watch: окно локальной модели (с)',
        lw.recentLocalModelWindowSec,
        iw.recentLocalModelWindowSec,
      );
      pushFieldDiff(
        'watchAiAnalysis.onProviderBusy',
        'ИИ-анализ Watch: если провайдер занят',
        lw.onProviderBusy === 'skip' ? 'Пропустить' : 'Дождаться слота',
        iw.onProviderBusy === 'skip' ? 'Пропустить' : 'Дождаться слота',
      );
      pushFieldDiff(
        'watchAiAnalysis.busyWaitTimeoutSec',
        'ИИ-анализ Watch: ожидание слота (с)',
        lw.busyWaitTimeoutSec,
        iw.busyWaitTimeoutSec,
      );
      const eventLabels: Array<[keyof typeof lw.events, string]> = [
        ['ci_failed', 'Падение CI'],
        ['ci_passed', 'Успех CI'],
        ['release_published', 'Новый релиз'],
        ['agent_error', 'Ошибка агента'],
        ['agent_finished', 'Завершение агента'],
        ['agent_approval_needed', 'Запрос подтверждения'],
        ['watch_alert', 'Событие Watch'],
      ];
      for (const [evKey, evLabel] of eventLabels) {
        pushFieldDiff(
          `watchAiAnalysis.events.${evKey}`,
          `ИИ-анализ Watch: ${evLabel}`,
          Boolean(lw.events[evKey]),
          Boolean(iw.events[evKey]),
        );
      }
      if ((lw.customInstructions ?? '').trim() !== (iw.customInstructions ?? '').trim()) {
        const ex = formatStringDiffExcerpts(lw.customInstructions, iw.customInstructions);
        diffs.push({
          key: 'watchAiAnalysis.customInstructions',
          label: 'ИИ-анализ Watch: доп. инструкции',
          kind: 'changed',
          localValue: ex.localValue,
          incomingValue: ex.incomingValue,
        });
      }

      if ((ls.watchDigestTemplate ?? '') !== (is.watchDigestTemplate ?? '')) {
        const ex = formatStringDiffExcerpts(ls.watchDigestTemplate, is.watchDigestTemplate);
        diffs.push({
          key: 'watchDigestTemplate',
          label: 'Шаблон сводки Watch',
          kind: 'changed',
          localValue: ex.localValue,
          incomingValue: ex.incomingValue,
        });
      }
      break;
    }
    case 'git': {
      pushFieldDiff('gitAuthorName', 'Имя автора Git', ls.gitAuthorName ?? '', is.gitAuthorName ?? '');
      pushFieldDiff('gitAuthorEmail', 'Email автора Git', ls.gitAuthorEmail ?? '', is.gitAuthorEmail ?? '');
      pushFieldDiff('gitService', 'Git-хостинг', ls.gitService ?? 'github', is.gitService ?? 'github');
      pushFieldDiff('gitServiceUrl', 'URL Git-сервиса', ls.gitServiceUrl ?? '', is.gitServiceUrl ?? '');
      const localConns = stripGitConnectionTokens(ls.gitConnections)
        .map((c) => `${formatGitConnectionDisplayName(c)}${c.isDefault ? ' ★' : ''}`)
        .join(', ');
      const incomingConns = stripGitConnectionTokens(is.gitConnections)
        .map((c) => `${formatGitConnectionDisplayName(c)}${c.isDefault ? ' ★' : ''}`)
        .join(', ');
      pushFieldDiff('gitConnections', 'Подключения Git', localConns, incomingConns);
      break;
    }
    case 'prompts': {
      const lpt = (ls.promptTemplates ?? {}) as Partial<Record<string, string>>;
      const ipt = (is.promptTemplates ?? {}) as Partial<Record<string, string>>;
      const labels: Array<[string, string]> = [
        ['agentBaseTemplate', 'Инструкция Агента'],
        ['chatBaseTemplate', 'Инструкция Чата'],
        ['toolFormatHeader', 'Формат инструментов'],
        ['truncatedToolRetryPrompt', 'Обрыв tool-вызова'],
        ['streamContinuationPrompt', 'Продолжение потока'],
        ['intentNudgePrompt', 'Переход к действию'],
        ['planGuardPrompt', 'Контроль плана'],
        ['selfCheckGuardPrompt', 'Самопроверка'],
        ['hallucinationGuardPrompt', 'Защита от выдумок'],
        ['reasoningLoopPrompt', 'Контроль зацикливания'],
      ];
      for (const [key, label] of labels) {
        if ((lpt[key] ?? '') !== (ipt[key] ?? '')) {
          const ex = formatStringDiffExcerpts(lpt[key], ipt[key]);
          diffs.push({
            key,
            label,
            kind: 'changed',
            localValue: ex.localValue,
            incomingValue: ex.incomingValue,
          });
        }
      }
      break;
    }
    case 'telegram': {
      const ltg = ls.telegramConfig ? { ...ls.telegramConfig, botToken: undefined, relayAuthToken: undefined } : null;
      const itg = is.telegramConfig ? { ...is.telegramConfig, botToken: undefined, relayAuthToken: undefined } : null;
      if (stableJson(ltg) !== stableJson(itg)) {
        const lObj = (ltg ?? {}) as Record<string, unknown>;
        const iObj = (itg ?? {}) as Record<string, unknown>;
        const tgKeys = new Set([...Object.keys(lObj), ...Object.keys(iObj)]);
        for (const k of tgKeys) {
          pushFieldDiff(`tg.${k}`, `Telegram: ${k}`, lObj[k], iObj[k]);
        }
      }
      const lChs = (ls.notificationChannels ?? []).map((c) => ({ ...c, webhookAuthHeaderValue: undefined }));
      const iChs = (is.notificationChannels ?? []).map((c) => ({ ...c, webhookAuthHeaderValue: undefined }));
      const lMap = new Map(lChs.map((c) => [c.id, c]));
      const iMap = new Map(iChs.map((c) => [c.id, c]));
      for (const id of new Set([...lMap.keys(), ...iMap.keys()])) {
        const lc = lMap.get(id);
        const ic = iMap.get(id);
        if (lc && !ic) {
          diffs.push({
            key: `ch:${id}`,
            label: `Канал уведомлений «${lc.name || id}»`,
            kind: 'added_local',
            localValue: `${lc.type} (${lc.enabled ? 'вкл' : 'выкл'})`,
            incomingValue: 'отсутствует в файле',
          });
        } else if (!lc && ic) {
          diffs.push({
            key: `ch:${id}`,
            label: `Канал уведомлений «${ic.name || id}»`,
            kind: 'added_incoming',
            localValue: 'отсутствует на устройстве',
            incomingValue: `${ic.type} (${ic.enabled ? 'вкл' : 'выкл'})`,
          });
        } else if (lc && ic && stableJson(lc) !== stableJson(ic)) {
          diffs.push({
            key: `ch:${id}`,
            label: `Канал «${ic.name || lc.name || id}»`,
            kind: 'changed',
            localValue: `${lc.type}, ${lc.enabled ? 'вкл' : 'выкл'}`,
            incomingValue: `${ic.type}, ${ic.enabled ? 'вкл' : 'выкл'}`,
          });
        }
      }
      break;
    }
    case 'providers': {
      const normKey = (p: ProviderConfig) => normalizeProviderBaseUrl(p.baseUrl || '') || p.id;
      const normVal = (p: ProviderConfig) => stripProviderSyncMetadata([p])[0];
      const lMap = new Map((input.localPayload?.providers ?? []).map((p) => [normKey(p), p]));
      const iMap = new Map((input.incomingPayload?.providers ?? []).map((p) => [normKey(p), p]));
      for (const k of new Set([...lMap.keys(), ...iMap.keys()])) {
        const lp = lMap.get(k);
        const ip = iMap.get(k);
        if (lp && !ip) {
          diffs.push({
            key: k,
            label: `Провайдер «${lp.name}»`,
            kind: 'added_local',
            localValue: `${lp.baseUrl} (${lp.isOnline ? 'облако' : 'локальный'})`,
            incomingValue: 'отсутствует в файле',
          });
        } else if (!lp && ip) {
          diffs.push({
            key: k,
            label: `Провайдер «${ip.name}»`,
            kind: 'added_incoming',
            localValue: 'отсутствует на устройстве',
            incomingValue: `${ip.baseUrl} (${ip.isOnline ? 'облако' : 'локальный'})`,
          });
        } else if (lp && ip && stableJson(normVal(lp)) !== stableJson(normVal(ip))) {
          const describeProv = (p: ProviderConfig) =>
            `${p.name}, паралл.: ${p.allowParallel ? `да (${p.maxConcurrent})` : 'нет'}, таймаут ${p.timeoutSec}с${p.isOnline ? `, n_ctx ${p.contextLength}` : ''}`;
          diffs.push({
            key: k,
            label: `Провайдер «${ip.name || lp.name}»`,
            kind: 'changed',
            localValue: describeProv(lp),
            incomingValue: describeProv(ip),
          });
        }
      }
      break;
    }
    case 'overrides': {
      const lCtx = filterPortableModelOverrides(ls.modelContextOverrides, knownProviders);
      const iCtx = filterPortableModelOverrides(is.modelContextOverrides, knownProviders);
      for (const k of new Set([...Object.keys(lCtx), ...Object.keys(iCtx)])) {
        pushFieldDiff(`ctx:${k}`, `${k} (n_ctx)`, lCtx[k], iCtx[k]);
      }
      const lReas = filterPortableModelOverrides(ls.modelReasoningOverrides, knownProviders);
      const iReas = filterPortableModelOverrides(is.modelReasoningOverrides, knownProviders);
      for (const k of new Set([...Object.keys(lReas), ...Object.keys(iReas)])) {
        pushFieldDiff(`reas:${k}`, `${k} (рассуждения)`, lReas[k], iReas[k]);
      }
      const lMod = filterPortableModelOverrides(ls.modelModalityOverrides, knownProviders);
      const iMod = filterPortableModelOverrides(is.modelModalityOverrides, knownProviders);
      for (const k of new Set([...Object.keys(lMod), ...Object.keys(iMod)])) {
        pushFieldDiff(`mod:${k}`, `${k} (модальности)`, lMod[k], iMod[k]);
      }
      break;
    }
    case 'mcp': {
      const keyOf = (s: McpServerConfig) => s.id || `${s.transport}:${(s.target || '').trim().toLowerCase()}`;
      const normMcp = (s: McpServerConfig) => ({ ...s, authToken: undefined });
      const lMap = new Map((input.localPayload?.mcpServers ?? []).map((s) => [keyOf(s), s]));
      const iMap = new Map((input.incomingPayload?.mcpServers ?? []).map((s) => [keyOf(s), s]));
      for (const k of new Set([...lMap.keys(), ...iMap.keys()])) {
        const lsrv = lMap.get(k);
        const isrv = iMap.get(k);
        if (lsrv && !isrv) {
          diffs.push({
            key: k,
            label: `MCP «${lsrv.name || lsrv.target}»`,
            kind: 'added_local',
            localValue: `${lsrv.transport}: ${lsrv.target}`,
            incomingValue: 'отсутствует в файле',
          });
        } else if (!lsrv && isrv) {
          diffs.push({
            key: k,
            label: `MCP «${isrv.name || isrv.target}»`,
            kind: 'added_incoming',
            localValue: 'отсутствует на устройстве',
            incomingValue: `${isrv.transport}: ${isrv.target}`,
          });
        } else if (lsrv && isrv && stableJson(normMcp(lsrv)) !== stableJson(normMcp(isrv))) {
          const lRulesCount = Array.isArray(lsrv.rules) ? lsrv.rules.length : 0;
          const iRulesCount = Array.isArray(isrv.rules) ? isrv.rules.length : 0;
          diffs.push({
            key: k,
            label: `MCP «${isrv.name || lsrv.name}»`,
            kind: 'changed',
            localValue: `${lsrv.enabled ? 'вкл' : 'выкл'} · ${lsrv.target}${lRulesCount > 0 ? ` · правил: ${lRulesCount}` : ''}`,
            incomingValue: `${isrv.enabled ? 'вкл' : 'выкл'} · ${isrv.target}${iRulesCount > 0 ? ` · правил: ${iRulesCount}` : ''}`,
          });
        }
      }
      break;
    }
    case 'commands': {
      const keyOf = (c: SlashCommandConfig) => c.command.trim().toLowerCase();
      const lMap = new Map((input.localPayload?.slashCommands ?? []).map((c) => [keyOf(c), c]));
      const iMap = new Map((input.incomingPayload?.slashCommands ?? []).map((c) => [keyOf(c), c]));
      for (const k of new Set([...lMap.keys(), ...iMap.keys()])) {
        const lc = lMap.get(k);
        const ic = iMap.get(k);
        if (lc && !ic) {
          diffs.push({
            key: k,
            label: `Команда ${lc.command}`,
            kind: 'added_local',
            localValue: `${lc.description || 'без описания'}${lc.script ? ` · ${lc.script}` : ''}`,
            incomingValue: 'отсутствует в файле',
          });
        } else if (!lc && ic) {
          diffs.push({
            key: k,
            label: `Команда ${ic.command}`,
            kind: 'added_incoming',
            localValue: 'отсутствует на устройстве',
            incomingValue: `${ic.description || 'без описания'}${ic.script ? ` · ${ic.script}` : ''}`,
          });
        } else if (lc && ic && stableJson(lc) !== stableJson(ic)) {
          const describeCmd = (c: SlashCommandConfig) => {
            const access = resolveSlashCommandAgentAccess(c);
            const accessLabel =
              access === 'always'
                ? 'инструмент всегда'
                : access === 'ask'
                  ? 'с разрешения'
                  : 'вручную';
            return `${c.description || '—'}${c.script ? ` · ${c.script}` : ''} (${c.executionMode || 'background'}, агент: ${accessLabel})`;
          };
          diffs.push({
            key: k,
            label: `Команда ${ic.command || lc.command}`,
            kind: 'changed',
            localValue: describeCmd(lc),
            incomingValue: describeCmd(ic),
          });
        }
      }
      break;
    }
    case 'rules': {
      const lRules = input.localPayload?.selfLearningRules ?? [];
      const iRules = input.incomingPayload?.selfLearningRules ?? [];
      const lById = new Map(lRules.map((r) => [r.id, r]));
      const iById = new Map(iRules.map((r) => [r.id, r]));
      const matchedLocalIds = new Set<string>();
      const matchedIncomingIds = new Set<string>();

      for (const [id, lr] of lById.entries()) {
        const ir = iById.get(id);
        if (!ir) continue;
        matchedLocalIds.add(id);
        matchedIncomingIds.add(id);
        if (stableJson(normalizeRuleForSyncCompare(lr)) !== stableJson(normalizeRuleForSyncCompare(ir))) {
          diffs.push({
            key: id,
            label: `Правило · ${ir.scope === 'project' ? `проект ${ir.projectId || ''}` : 'глобально'} · ${ir.category}`,
            kind: 'changed',
            localValue: formatRuleDiffSummary(lr),
            incomingValue: formatRuleDiffSummary(ir),
          });
        }
      }

      const textKey = (r: SelfLearningRule) =>
        `${r.scope}::${r.scope === 'project' ? (r.projectId ?? '') : ''}::${normalizeRuleTextForSync(r.ruleText).toLowerCase()}`;
      const unmatchedIncoming = iRules.filter((r) => !matchedIncomingIds.has(r.id));
      const incByText = new Map(unmatchedIncoming.map((r) => [textKey(r), r]));

      for (const lr of lRules) {
        if (matchedLocalIds.has(lr.id)) continue;
        const matchedByText = incByText.get(textKey(lr));
        if (matchedByText) {
          matchedLocalIds.add(lr.id);
          matchedIncomingIds.add(matchedByText.id);
          incByText.delete(textKey(lr));
          if (
            stableJson({ ...normalizeRuleForSyncCompare(lr), id: '' }) !==
            stableJson({ ...normalizeRuleForSyncCompare(matchedByText), id: '' })
          ) {
            diffs.push({
              key: lr.id,
              label: `Правило · ${lr.scope === 'project' ? `проект ${lr.projectId || ''}` : 'глобально'} · ${lr.category}`,
              kind: 'changed',
              localValue: formatRuleDiffSummary(lr),
              incomingValue: formatRuleDiffSummary(matchedByText),
            });
          }
          continue;
        }
        diffs.push({
          key: lr.id,
          label: `Правило · ${lr.scope === 'project' ? `проект ${lr.projectId || ''}` : 'глобально'} · ${lr.category}`,
          kind: 'added_local',
          localValue: formatRuleDiffSummary(lr),
          incomingValue: 'отсутствует в файле',
        });
      }

      for (const ir of iRules) {
        if (matchedIncomingIds.has(ir.id)) continue;
        diffs.push({
          key: ir.id,
          label: `Правило · ${ir.scope === 'project' ? `проект ${ir.projectId || ''}` : 'глобально'} · ${ir.category}`,
          kind: 'added_incoming',
          localValue: 'отсутствует на устройстве',
          incomingValue: formatRuleDiffSummary(ir),
        });
      }
      break;
    }
    case 'projects': {
      const keyOf = (p: PortableProjectSyncEntry) =>
        p.id || normalizeRepoMatchKey(p.remoteRepo) || p.name.trim().toLowerCase();
      const normProj = normalizePortableProjectForCompare;
      const lMap = new Map((input.localPayload?.projects ?? []).map((p) => [keyOf(p), p]));
      const iMap = new Map((input.incomingPayload?.projects ?? []).map((p) => [keyOf(p), p]));
      for (const k of new Set([...lMap.keys(), ...iMap.keys()])) {
        const lp = lMap.get(k);
        const ip = iMap.get(k);
        if (lp && !ip) {
          diffs.push({
            key: k,
            label: `Проект «${lp.name}»`,
            kind: 'added_local',
            localValue: `${lp.policy}${lp.remoteRepo ? ` · ${lp.remoteRepo}` : ''}`,
            incomingValue: 'отсутствует в файле',
          });
        } else if (!lp && ip) {
          diffs.push({
            key: k,
            label: `Проект «${ip.name}»`,
            kind: 'added_incoming',
            localValue: 'отсутствует на устройстве',
            incomingValue: `${ip.policy}${ip.remoteRepo ? ` · ${ip.remoteRepo}` : ''}`,
          });
        } else if (lp && ip && stableJson(normProj(lp)) !== stableJson(normProj(ip))) {
          const describeProj = (p: PortableProjectSyncEntry) =>
            `политика: ${p.policy}${p.trustedAutoRelease ? ', авто-релиз' : ''}${p.crossAccess?.isManagerMode ? ', менеджер проектов' : ''}${p.remoteRepo ? `, ${p.remoteRepo}` : ''}${p.description ? `, ${p.description}` : ''}`;
          diffs.push({
            key: k,
            label: `Проект «${ip.name || lp.name}»`,
            kind: 'changed',
            localValue: describeProj(lp),
            incomingValue: describeProj(ip),
          });
        }
      }
      break;
    }
  }

  return diffs;
}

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

  const sectionIds = ALL_SYNC_SECTION_IDS;

  const allKnownProviders: ProviderConfig[] = [
    ...(input.basePayload?.providers ?? []),
    ...(input.localPayload.providers ?? []),
    ...(input.incomingPayload.providers ?? []),
  ];

  // If no base snapshot exists, treat as conflict ONLY when local has recorded user edits after setup
  const hasBase = Boolean(input.basePayload && input.basePayload.settings);
  const localHasLocalModifications = hasBase
    ? sectionIds.some(
        (id) =>
          stableJson(extractSectionValue(input.basePayload, id, allKnownProviders)) !==
          stableJson(extractSectionValue(input.localPayload, id, allKnownProviders)),
      )
    : Boolean(input.localUpdatedAt);

  const incomingHasChangesSinceBase = hasBase
    ? sectionIds.some(
        (id) =>
          stableJson(extractSectionValue(input.basePayload, id, allKnownProviders)) !==
          stableJson(extractSectionValue(input.incomingPayload, id, allKnownProviders)),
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
    const localVal = extractSectionValue(input.localPayload, id, allKnownProviders);
    const incomingVal = extractSectionValue(input.incomingPayload, id, allKnownProviders);
    if (stableJson(localVal) === stableJson(incomingVal)) continue;

    // If base exists and ONLY one side changed this specific section relative to base,
    // wait: include any section where both changed OR local modified while incoming differs,
    // so the user can quickly review any real divergence between 11:45 local and 11:55 incoming!
    if (hasBase) {
      const baseVal = extractSectionValue(input.basePayload, id, allKnownProviders);
      const localChanged = stableJson(baseVal) !== stableJson(localVal);
      const incomingChanged = stableJson(baseVal) !== stableJson(incomingVal);
      if (!localChanged && !incomingChanged) continue;
      // If only incoming changed and local stayed untouched for this section, auto-pick incoming cleanly
      // ONLY if we only want true conflicts, OR surface it with defaultChoice='incoming' when local diverged.
      // Showing only sections where local changed OR both diverged keeps the merge list minimal & laser-focused;
      // if only incoming changed for a non-conflicting section, it auto-merges silently!
      if (!localChanged) continue;
    }

    const diffs = buildConflictSectionDiffs({
      id,
      localPayload: input.localPayload,
      incomingPayload: input.incomingPayload,
      basePayload: input.basePayload,
      allKnownProviders,
    });

    items.push({
      id,
      title: CONFLICT_SECTION_TITLES[id],
      localSummary: summarizeConflictSection(input.localPayload, id),
      incomingSummary: summarizeConflictSection(input.incomingPayload, id),
      ...(diffs.length > 0 ? { diffs } : {}),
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
      autonomousPlanExecution: ls.autonomousPlanExecution,
      autonomousPlanDelaySec: ls.autonomousPlanDelaySec,
      allowLocalShellTool: ls.allowLocalShellTool,
      localShellToolMode: ls.localShellToolMode,
      officeDocumentToolsEnabled: ls.officeDocumentToolsEnabled,
      autoSelfLearn: ls.autoSelfLearn,
      autoCompactThresholdPct: ls.autoCompactThresholdPct,
      generationParams: ls.generationParams,
      webSearchEnabled: ls.webSearchEnabled,
      syncPlansToKnowledgeFolder: ls.syncPlansToKnowledgeFolder,
      saveChatMediaToHistoryFolder: ls.saveChatMediaToHistoryFolder,
      saveProjectMediaToHistoryFolder: ls.saveProjectMediaToHistoryFolder,
      watchDigestTemplate: ls.watchDigestTemplate,
      watchAiAnalysis: ls.watchAiAnalysis,
    });
  }
  if (pick('git') === 'local') {
    Object.assign(mergedSettings, {
      gitAuthorName: ls.gitAuthorName,
      gitAuthorEmail: ls.gitAuthorEmail,
      gitService: ls.gitService,
      gitServiceUrl: ls.gitServiceUrl,
      gitConnections: ls.gitConnections,
    });
  }
  if (pick('prompts') === 'local') {
    mergedSettings.promptTemplates = ls.promptTemplates;
  }
  if (pick('telegram') === 'local') {
    mergedSettings.telegramConfig = ls.telegramConfig;
    mergedSettings.notificationChannels = ls.notificationChannels;
  }
  const chosenOverrideSource = pick('overrides') === 'local' ? ls : is;
  mergedSettings.modelContextOverrides = filterPortableModelOverrides(
    chosenOverrideSource.modelContextOverrides,
    input.localPayload.providers,
    input.incomingPayload.providers,
  );
  mergedSettings.modelReasoningOverrides = filterPortableModelOverrides(
    chosenOverrideSource.modelReasoningOverrides,
    input.localPayload.providers,
    input.incomingPayload.providers,
  );
  mergedSettings.modelModalityOverrides = filterPortableModelOverrides(
    chosenOverrideSource.modelModalityOverrides,
    input.localPayload.providers,
    input.incomingPayload.providers,
  );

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
    const mergedDevices = mergeWatchDevicesLists(other.watchDevices, p.watchDevices);
    return {
      ...p,
      platformPaths: {
        ...(other.platformPaths ?? {}),
        ...(p.platformPaths ?? {}),
      },
      ...(mergedDevices.length > 0 ? { watchDevices: mergedDevices } : {}),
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

export interface SyncBaseSnapshot {
  syncedAt: string;
  localModifiedAt: string;
  payload: PortableSettingsPayload;
}

function getHistoryIdSet(payload: Partial<PortableSettingsPayload> | null | undefined): Set<string> {
  const ids = new Set<string>();
  for (const item of payload?.changeHistory ?? []) {
    if (item?.id) ids.add(item.id);
  }
  return ids;
}

function mergeSyncHistoriesChronologically(
  a: SettingsSyncHistoryEntry[] | undefined,
  b: SettingsSyncHistoryEntry[] | undefined,
): SettingsSyncHistoryEntry[] {
  const historyMap = new Map<string, SettingsSyncHistoryEntry>();
  for (const h of [...(a ?? []), ...(b ?? [])]) {
    if (h?.id && !historyMap.has(h.id)) historyMap.set(h.id, h);
  }
  return Array.from(historyMap.values())
    .sort((x, y) => y.timestamp.localeCompare(x.timestamp))
    .slice(0, MAX_SETTINGS_SYNC_HISTORY);
}

function mergePlatformPathsUnion(
  incomingPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> | undefined,
  localPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> | undefined,
  targetPlatform: PlatformKind,
): Partial<Record<PlatformKind, PlatformPathsConfig>> {
  const merged: Partial<Record<PlatformKind, PlatformPathsConfig>> = {
    ...(incomingPaths ?? {}),
    ...(localPaths ?? {}),
  };
  for (const plat of ALL_PLATFORMS) {
    const incP = incomingPaths?.[plat];
    const locP = localPaths?.[plat];
    if (incP || locP) {
      merged[plat] = {
        ...(incP ?? {}),
        ...(locP ?? {}),
      };
    }
  }
  if (incomingPaths?.[targetPlatform] && !merged[targetPlatform]) {
    merged[targetPlatform] = incomingPaths[targetPlatform];
  }
  return merged;
}

/**
 * Finds the best common ancestor base snapshot across `primaryBase` and `knownBases`
 * so concurrent edits written locally while OneDrive hadn't finished syncing yet
 * never overwrite or get wiped out by delayed remote delivery.
 */
export function findCommonAncestorSyncBase(input: {
  primaryBase: SyncBaseSnapshot | null;
  knownBases?: SyncBaseSnapshot[];
  localPayload: PortableSettingsPayload;
  incomingPayload: PortableSettingsPayload;
}): {
  basePayload: PortableSettingsPayload | null;
  incomingIsStaleAncestor: boolean;
} {
  const candidates: SyncBaseSnapshot[] = [];
  const seenKeys = new Set<string>();
  const pushCandidate = (snap: SyncBaseSnapshot | null | undefined) => {
    if (!snap?.payload?.settings) return;
    const head = snap.payload.changeHistory?.[0]?.id ?? '';
    const key = `${head}::${snap.syncedAt}::${snap.payload.exportedAt ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push(snap);
  };
  pushCandidate(input.primaryBase);
  for (const b of input.knownBases ?? []) {
    pushCandidate(b);
  }
  candidates.sort((a, b) => (b.syncedAt || '').localeCompare(a.syncedAt || ''));

  const localHist = getHistoryIdSet(input.localPayload);
  const incHist = getHistoryIdSet(input.incomingPayload);
  const incHeadId = input.incomingPayload.changeHistory?.[0]?.id ?? '';
  const localHeadId = input.localPayload.changeHistory?.[0]?.id ?? '';

  // Detect stale/reverted incoming file: incoming head is strictly contained in local history,
  // every incoming history entry is already in local, and local is strictly ahead in portable content.
  if (
    incHeadId &&
    localHist.has(incHeadId) &&
    incHeadId !== localHeadId &&
    Array.from(incHist).every((id) => localHist.has(id)) &&
    !haveSamePortableContent(input.localPayload, input.incomingPayload)
  ) {
    const matchingBase = candidates.find(
      (c) =>
        c.payload.changeHistory?.[0]?.id === incHeadId ||
        haveSamePortableContent(c.payload, input.incomingPayload),
    );
    if (matchingBase) {
      return {
        basePayload: matchingBase.payload,
        incomingIsStaleAncestor: true,
      };
    }
  }

  // Prefer the newest candidate base whose head is an ancestor of BOTH local and incoming
  for (const cand of candidates) {
    const head = cand.payload.changeHistory?.[0]?.id ?? '';
    if (head && incHist.has(head) && (localHist.size === 0 || localHist.has(head))) {
      return {
        basePayload: cand.payload,
        incomingIsStaleAncestor: false,
      };
    }
  }

  // Next, pick any candidate base whose head is present in incoming's changeHistory (handles local unpushed branch)
  for (const cand of candidates) {
    const head = cand.payload.changeHistory?.[0]?.id ?? '';
    if (head && incHist.has(head)) {
      return {
        basePayload: cand.payload,
        incomingIsStaleAncestor: false,
      };
    }
  }

  // Next, pick any candidate base whose portable content matches incoming or local cleanly
  for (const cand of candidates) {
    if (
      haveSamePortableContent(cand.payload, input.incomingPayload) ||
      haveSamePortableContent(cand.payload, input.localPayload)
    ) {
      return {
        basePayload: cand.payload,
        incomingIsStaleAncestor: false,
      };
    }
  }

  return {
    basePayload: input.primaryBase?.payload ?? candidates[0]?.payload ?? null,
    incomingIsStaleAncestor: false,
  };
}

function threeWayMergeKeyedItems<T>(input: {
  baseItems: T[] | null | undefined;
  localItems: T[];
  incomingItems: T[];
  getKey: (item: T) => string;
  normalizeForCompare?: (item: T) => unknown;
  mergeTwo?: (preferred: T, secondary: T) => T;
  isIgnoredSeed?: (item: T) => boolean;
  autoResolveConflict?: (args: {
    key: string;
    base?: T;
    local?: T;
    incoming?: T;
  }) => { handled: boolean; resolved?: T };
}): { items: T[]; hasConflict: boolean } {
  const norm = input.normalizeForCompare ?? ((item: T) => item);
  const mergePair = input.mergeTwo ?? ((preferred: T) => preferred);
  const isSeed = input.isIgnoredSeed ?? (() => false);

  const hasBase = Array.isArray(input.baseItems);
  const baseMap = new Map<string, T>();
  for (const item of input.baseItems ?? []) {
    const k = input.getKey(item);
    if (k) baseMap.set(k, item);
  }
  const localMap = new Map<string, T>();
  for (const item of input.localItems) {
    const k = input.getKey(item);
    if (k) localMap.set(k, item);
  }
  const incMap = new Map<string, T>();
  for (const item of input.incomingItems) {
    const k = input.getKey(item);
    if (k) incMap.set(k, item);
  }

  const orderedKeys: string[] = [];
  const pushKey = (k: string) => {
    if (k && !orderedKeys.includes(k)) orderedKeys.push(k);
  };
  for (const item of input.incomingItems) pushKey(input.getKey(item));
  for (const item of input.localItems) pushKey(input.getKey(item));

  const out: T[] = [];
  let hasConflict = false;

  for (const key of orderedKeys) {
    const b = baseMap.get(key);
    const l = localMap.get(key);
    const r = incMap.get(key);

    if (l && r) {
      const lStr = stableJson(norm(l));
      const rStr = stableJson(norm(r));
      if (lStr === rStr) {
        out.push(mergePair(r, l));
        continue;
      }
      if (hasBase && b) {
        const bStr = stableJson(norm(b));
        if (lStr === bStr) {
          out.push(mergePair(r, l));
          continue;
        }
        if (rStr === bStr) {
          out.push(mergePair(l, r));
          continue;
        }
      }
      const autoRes = input.autoResolveConflict?.({ key, base: b, local: l, incoming: r });
      if (autoRes?.handled) {
        if (autoRes.resolved !== undefined) out.push(autoRes.resolved);
        continue;
      }
      // Both sides added or modified the exact same key differently
      hasConflict = true;
      out.push(mergePair(r, l));
      continue;
    }

    if (l && !r) {
      if (isSeed(l) && input.incomingItems.length > 0) {
        continue;
      }
      if (hasBase && b) {
        const bStr = stableJson(norm(b));
        const lStr = stableJson(norm(l));
        if (lStr === bStr) {
          // Remote deleted an untouched item
          continue;
        }
        const autoRes = input.autoResolveConflict?.({ key, base: b, local: l });
        if (autoRes?.handled) {
          if (autoRes.resolved !== undefined) out.push(autoRes.resolved);
          continue;
        }
        // Local edited while remote deleted
        hasConflict = true;
        out.push(l);
      } else {
        // Added locally -> keep it!
        out.push(l);
      }
      continue;
    }

    if (r && !l) {
      if (hasBase && b) {
        const bStr = stableJson(norm(b));
        const rStr = stableJson(norm(r));
        if (rStr === bStr) {
          // Local deleted an untouched item
          continue;
        }
        const autoRes = input.autoResolveConflict?.({ key, base: b, incoming: r });
        if (autoRes?.handled) {
          if (autoRes.resolved !== undefined) out.push(autoRes.resolved);
          continue;
        }
        // Remote edited while local deleted
        hasConflict = true;
        out.push(r);
      } else {
        // Added remotely -> keep it!
        out.push(r);
      }
    }
  }

  return { items: out, hasConflict };
}

function mergeTwoProjectsPreservingPaths(
  preferred: PortableProjectSyncEntry,
  secondary: PortableProjectSyncEntry,
): PortableProjectSyncEntry {
  const combinedPaths: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>> = {
    ...(secondary.platformPaths ?? {}),
    ...(preferred.platformPaths ?? {}),
  };
  const mergedDevices = mergeWatchDevicesLists(secondary.watchDevices, preferred.watchDevices);
  return {
    ...preferred,
    watchConfig: stripPortableWatchConfig(preferred.watchConfig),
    platformPaths: Object.keys(combinedPaths).length > 0 ? combinedPaths : undefined,
    ...(mergedDevices.length > 0 ? { watchDevices: mergedDevices } : {}),
  };
}

export interface ThreeWayMergeResult {
  status: 'identical' | 'pull_incoming' | 'keep_local' | 'stale_incoming' | 'merged' | 'conflict';
  mergedPayload: PortableSettingsPayload;
  needsApplyLocally: boolean;
  needsWriteBackToDisk: boolean;
  incomingIsNewerAppVersion?: boolean;
  analysis: SyncConflictAnalysis;
  baseUsed: PortableSettingsPayload | null;
}

/**
 * Lossless 3-way merge across local state, incoming/disk file, and known ancestor bases:
 * - Item-level merge for `slashCommands`, `mcpServers`, `selfLearningRules`, `projects`, and `providers`
 *   so concurrent additions on two PCs (e.g. PC #1 adds `/deploy` & Project A, PC #2 adds `/check` & Project B)
 *   combine seamlessly with zero data loss.
 * - Disjoint scalar sections auto-merge cleanly without overwriting local edits or popping unnecessary modals.
 * - Escalates to `'conflict'` only when BOTH sides modified the exact same scalar section or exact same item differently.
 */
export function threeWayMergePortablePayloads(input: {
  basePayload: PortableSettingsPayload | null;
  knownBases?: SyncBaseSnapshot[];
  localPayload: PortableSettingsPayload;
  incomingPayload: PortableSettingsPayload;
  localUpdatedAt?: string | null;
  targetPlatform: PlatformKind;
}): ThreeWayMergeResult {
  const ancestor = findCommonAncestorSyncBase({
    primaryBase: input.basePayload
      ? {
          syncedAt: input.basePayload.exportedAt || '',
          localModifiedAt: input.basePayload.exportedAt || '',
          payload: input.basePayload,
        }
      : null,
    knownBases: input.knownBases,
    localPayload: input.localPayload,
    incomingPayload: input.incomingPayload,
  });
  const basePayload = ancestor.basePayload;
  const incomingUpdatedAt = input.incomingPayload.exportedAt || new Date().toISOString();
  const localUpdatedAt = input.localUpdatedAt || input.localPayload.exportedAt || '';
  const incomingDevice =
    input.incomingPayload.exportedByDevice ||
    (input.incomingPayload.sourcePlatform
      ? `${input.incomingPayload.sourcePlatform.toUpperCase()} устройство`
      : 'Другое устройство');
  const emptyAnalysis: SyncConflictAnalysis = {
    hasConflict: false,
    localUpdatedAt,
    incomingUpdatedAt,
    incomingDevice,
    incomingPlatform: input.incomingPayload.sourcePlatform,
    items: [],
  };

  const incomingIsNewerAppVersion = isNewerAppVersion(
    input.incomingPayload.appVersion,
    input.localPayload.appVersion,
  );

  // If the shared file was written by a strictly newer app version, NEVER overwrite or downgrade it.
  // Only pull compatible fields locally while preserving all incoming metadata, unknown fields, and watchDevices.
  if (incomingIsNewerAppVersion) {
    const mergedPlatformPaths = mergePlatformPathsUnion(
      input.incomingPayload.platformPaths,
      input.localPayload.platformPaths,
      input.targetPlatform,
    );
    const mergedHistory = mergeSyncHistoriesChronologically(
      input.localPayload.changeHistory,
      input.incomingPayload.changeHistory,
    );
    const localProjById = new Map((input.localPayload.projects ?? []).map((p) => [p.id, p]));
    const mergedProjectsWatch = input.incomingPayload.projects?.map((incProj) => {
      const locProj = localProjById.get(incProj.id);
      if (!locProj) return incProj;
      const mergedDevices = mergeWatchDevicesLists(incProj.watchDevices, locProj.watchDevices);
      return mergedDevices.length > 0
        ? { ...incProj, watchDevices: mergedDevices }
        : incProj;
    });
    const pulled: PortableSettingsPayload = {
      ...input.incomingPayload,
      platformPaths: mergedPlatformPaths,
      changeHistory: mergedHistory,
      settings: {
        ...input.incomingPayload.settings,
        platformPaths: mergedPlatformPaths,
      },
      ...(mergedProjectsWatch ? { projects: mergedProjectsWatch } : {}),
    };
    const isSameContent = haveSamePortableContent(input.localPayload, input.incomingPayload);
    return {
      status: isSameContent ? 'identical' : 'pull_incoming',
      mergedPayload: pulled,
      needsApplyLocally: !isSameContent,
      needsWriteBackToDisk: false,
      incomingIsNewerAppVersion: true,
      analysis: emptyAnalysis,
      baseUsed: basePayload,
    };
  }

  if (ancestor.incomingIsStaleAncestor) {
    return {
      status: 'stale_incoming',
      mergedPayload: input.localPayload,
      needsApplyLocally: false,
      needsWriteBackToDisk: true,
      analysis: emptyAnalysis,
      baseUsed: basePayload,
    };
  }

  if (haveSamePortableContent(input.localPayload, input.incomingPayload)) {
    const mergedPlatformPaths = mergePlatformPathsUnion(
      input.incomingPayload.platformPaths,
      input.localPayload.platformPaths,
      input.targetPlatform,
    );
    const mergedHistory = mergeSyncHistoriesChronologically(
      input.localPayload.changeHistory,
      input.incomingPayload.changeHistory,
    );
    const localProjById = new Map((input.localPayload.projects ?? []).map((p) => [p.id, p]));
    const mergedProjectsWatch = input.incomingPayload.projects?.map((incProj) => {
      const locProj = localProjById.get(incProj.id);
      if (!locProj) return incProj;
      const mergedDevices = mergeWatchDevicesLists(incProj.watchDevices, locProj.watchDevices);
      return mergedDevices.length > 0
        ? { ...incProj, watchDevices: mergedDevices }
        : incProj;
    });
    const unified: PortableSettingsPayload = {
      ...input.incomingPayload,
      platformPaths: mergedPlatformPaths,
      changeHistory: mergedHistory,
      settings: {
        ...input.incomingPayload.settings,
        platformPaths: mergedPlatformPaths,
      },
      ...(mergedProjectsWatch ? { projects: mergedProjectsWatch } : {}),
    };
    return {
      status: 'identical',
      mergedPayload: unified,
      needsApplyLocally: false,
      needsWriteBackToDisk: false,
      analysis: emptyAnalysis,
      baseUsed: basePayload,
    };
  }

  const hasBase = Boolean(basePayload && basePayload.settings);
  if (!hasBase && !input.localUpdatedAt) {
    const cleanedProjects =
      input.incomingPayload.projects &&
      input.localPayload.projects &&
      input.localPayload.projects.every((p) =>
        isUntouchedSeedProject({ id: p.id, rootPath: p.platformPaths?.windows?.rootPath ?? '' }),
      )
        ? input.incomingPayload.projects
        : input.incomingPayload.projects;
    const mergedPlatformPaths = mergePlatformPathsUnion(
      input.incomingPayload.platformPaths,
      input.localPayload.platformPaths,
      input.targetPlatform,
    );
    const mergedHistory = mergeSyncHistoriesChronologically(
      input.localPayload.changeHistory,
      input.incomingPayload.changeHistory,
    );
    const pulled: PortableSettingsPayload = {
      ...input.incomingPayload,
      platformPaths: mergedPlatformPaths,
      changeHistory: mergedHistory,
      settings: {
        ...input.incomingPayload.settings,
        platformPaths: mergedPlatformPaths,
      },
      ...(cleanedProjects ? { projects: cleanedProjects } : {}),
    };
    return {
      status: 'pull_incoming',
      mergedPayload: pulled,
      needsApplyLocally: true,
      needsWriteBackToDisk: false,
      analysis: emptyAnalysis,
      baseUsed: null,
    };
  }

  if (hasBase) {
    const localChangedVsBase = !haveSamePortableContent(basePayload, input.localPayload);
    const diskChangedVsBase = !haveSamePortableContent(basePayload, input.incomingPayload);
    if (!localChangedVsBase && diskChangedVsBase) {
      return {
        status: 'pull_incoming',
        mergedPayload: input.incomingPayload,
        needsApplyLocally: true,
        needsWriteBackToDisk: false,
        analysis: emptyAnalysis,
        baseUsed: basePayload,
      };
    }
    if (localChangedVsBase && !diskChangedVsBase) {
      return {
        status: 'keep_local',
        mergedPayload: input.localPayload,
        needsApplyLocally: false,
        needsWriteBackToDisk: true,
        analysis: emptyAnalysis,
        baseUsed: basePayload,
      };
    }
  }

  // Concurrent edits on both sides (or offline edits before first sync): 3-way merge per scalar section & per collection item
  const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : 0;
  const incomingMs = Date.parse(incomingUpdatedAt) || 0;
  const defaultNewerChoice: 'local' | 'incoming' = incomingMs >= localMs ? 'incoming' : 'local';

  const conflictItems: SyncConflictItem[] = [];
  const scalarSections: SyncConflictSectionId[] = [
    'appearance',
    'agent',
    'git',
    'prompts',
    'telegram',
    'overrides',
  ];
  const scalarChoices: Partial<Record<SyncConflictSectionId, 'local' | 'incoming'>> = {};

  const allKnownProviders: ProviderConfig[] = [
    ...(basePayload?.providers ?? []),
    ...(input.localPayload.providers ?? []),
    ...(input.incomingPayload.providers ?? []),
  ];

  const pushConflictItem = (id: SyncConflictSectionId) => {
    const diffs = buildConflictSectionDiffs({
      id,
      localPayload: input.localPayload,
      incomingPayload: input.incomingPayload,
      basePayload,
      allKnownProviders,
    });
    conflictItems.push({
      id,
      title: CONFLICT_SECTION_TITLES[id],
      localSummary: summarizeConflictSection(input.localPayload, id),
      incomingSummary: summarizeConflictSection(input.incomingPayload, id),
      ...(diffs.length > 0 ? { diffs } : {}),
      defaultChoice: defaultNewerChoice,
    });
  };

  for (const id of scalarSections) {
    const lVal = stableJson(extractSectionValue(input.localPayload, id, allKnownProviders));
    const rVal = stableJson(extractSectionValue(input.incomingPayload, id, allKnownProviders));
    if (lVal === rVal) {
      scalarChoices[id] = 'incoming';
      continue;
    }
    if (hasBase) {
      const bVal = stableJson(extractSectionValue(basePayload, id, allKnownProviders));
      const localChanged = lVal !== bVal;
      const incomingChanged = rVal !== bVal;
      if (localChanged && !incomingChanged) {
        scalarChoices[id] = 'local';
        continue;
      }
      if (!localChanged && incomingChanged) {
        scalarChoices[id] = 'incoming';
        continue;
      }
    }
    // Both changed differently (or diverged with no common base and explicit localUpdatedAt)
    scalarChoices[id] = defaultNewerChoice;
    pushConflictItem(id);
  }

  // Item-level 3-way merge for collections
  const mergedCommands = threeWayMergeKeyedItems<SlashCommandConfig>({
    baseItems: hasBase ? (basePayload?.slashCommands ?? []) : null,
    localItems: input.localPayload.slashCommands ?? [],
    incomingItems: input.incomingPayload.slashCommands ?? [],
    getKey: (c) => c.command.trim().toLowerCase(),
  });
  if (mergedCommands.hasConflict) {
    pushConflictItem('commands');
  }

  const mergedMcp = threeWayMergeKeyedItems<McpServerConfig>({
    baseItems: hasBase ? stripSecretsFromMcp(basePayload?.mcpServers ?? []) : null,
    localItems: stripSecretsFromMcp(input.localPayload.mcpServers ?? []),
    incomingItems: stripSecretsFromMcp(input.incomingPayload.mcpServers ?? []),
    getKey: (s) => s.id || `${s.transport}:${(s.target || '').trim().toLowerCase()}`,
    autoResolveConflict: ({ base, local, incoming }) => {
      if (!local || !incoming) return { handled: false };
      const stripMeta = (s: McpServerConfig) => ({ ...s, authToken: undefined, rules: undefined });
      const lMeta = stableJson(stripMeta(local));
      const iMeta = stableJson(stripMeta(incoming));
      const bMeta = base ? stableJson(stripMeta(base)) : null;

      let chosenMeta: McpServerConfig | null = null;
      if (lMeta === iMeta) {
        chosenMeta = defaultNewerChoice === 'incoming' ? incoming : local;
      } else if (bMeta !== null && lMeta === bMeta) {
        chosenMeta = incoming;
      } else if (bMeta !== null && iMeta === bMeta) {
        chosenMeta = local;
      }
      if (!chosenMeta) return { handled: false };

      const mergedRules = mergeMcpRulesThreeWay({
        baseRules: base ? normalizeMcpRules(base.rules) : null,
        localRules: normalizeMcpRules(local.rules),
        incomingRules: normalizeMcpRules(incoming.rules),
        defaultNewerChoice,
      });
      if (mergedRules.hasConflict) return { handled: false };

      return {
        handled: true,
        resolved: {
          ...chosenMeta,
          ...(mergedRules.rules.length > 0 ? { rules: mergedRules.rules } : { rules: undefined }),
        },
      };
    },
  });
  if (mergedMcp.hasConflict) {
    pushConflictItem('mcp');
  }

  const mergedRulesRaw = threeWayMergeKeyedItems<SelfLearningRule>({
    baseItems: hasBase ? (basePayload?.selfLearningRules ?? []) : null,
    localItems: input.localPayload.selfLearningRules ?? [],
    incomingItems: input.incomingPayload.selfLearningRules ?? [],
    getKey: (r) => r.id,
    normalizeForCompare: normalizeRuleForSyncCompare,
    mergeTwo: (preferred, secondary) => {
      const prefTs = Date.parse(preferred.updatedAt || '') || 0;
      const secTs = Date.parse(secondary.updatedAt || '') || 0;
      return {
        ...preferred,
        hitCount: Math.max(preferred.hitCount ?? 1, secondary.hitCount ?? 1),
        updatedAt: prefTs >= secTs ? preferred.updatedAt : secondary.updatedAt,
      };
    },
    autoResolveConflict: ({ local, incoming }) => {
      const lAuto = local ? local.source === 'auto' && !local.pinned : true;
      const rAuto = incoming ? incoming.source === 'auto' && !incoming.pinned : true;
      if (!lAuto || !rAuto) return { handled: false };
      if (local && incoming) {
        const lTs = Date.parse(local.updatedAt || '') || localMs;
        const rTs = Date.parse(incoming.updatedAt || '') || incomingMs;
        const preferIncoming = rTs !== lTs ? rTs > lTs : defaultNewerChoice === 'incoming';
        const chosen = preferIncoming ? incoming : local;
        return {
          handled: true,
          resolved: {
            ...chosen,
            hitCount: Math.max(local.hitCount ?? 1, incoming.hitCount ?? 1),
          },
        };
      }
      if (local && !incoming) {
        // Evicted/removed on incoming (e.g. auto-rule 30-item cap); prefer fresher side
        return {
          handled: true,
          resolved: defaultNewerChoice === 'incoming' ? undefined : local,
        };
      }
      if (incoming && !local) {
        return {
          handled: true,
          resolved: defaultNewerChoice === 'incoming' ? incoming : undefined,
        };
      }
      return { handled: false };
    },
  });
  const mergedRulesItems = deduplicateSelfLearningRulesForSync(mergedRulesRaw.items);
  if (mergedRulesRaw.hasConflict) {
    pushConflictItem('rules');
  }

  const getProjKey = (p: PortableProjectSyncEntry): string =>
    p.id || normalizeRepoMatchKey(p.remoteRepo) || p.name.trim().toLowerCase();
  const mergedProjectsRes = threeWayMergeKeyedItems<PortableProjectSyncEntry>({
    baseItems: hasBase ? (basePayload?.projects ?? []) : null,
    localItems: input.localPayload.projects ?? [],
    incomingItems: input.incomingPayload.projects ?? [],
    getKey: getProjKey,
    normalizeForCompare: normalizePortableProjectForCompare,
    mergeTwo: mergeTwoProjectsPreservingPaths,
    isIgnoredSeed: (p) =>
      p.id === 'proj-docs-tool' ||
      (p.id === 'proj-mwai' && p.platformPaths?.windows?.rootPath === 'C:\\Projects\\mwai'),
  });
  if (mergedProjectsRes.hasConflict) {
    pushConflictItem('projects');
  }

  const getProvKey = (p: ProviderConfig): string =>
    normalizeProviderBaseUrl(p.baseUrl || '') || p.id;
  const localProvidersByKey = new Map<string, ProviderConfig>();
  for (const lp of input.localPayload.providers ?? []) {
    const k = getProvKey(lp);
    if (k) localProvidersByKey.set(k, lp);
  }
  const mergedProvidersRes = threeWayMergeKeyedItems<ProviderConfig>({
    baseItems: hasBase ? (basePayload?.providers ?? []) : null,
    localItems: input.localPayload.providers ?? [],
    incomingItems: input.incomingPayload.providers ?? [],
    getKey: getProvKey,
    normalizeForCompare: (p) => ({
      ...p,
      id: undefined,
      apiKeyMasked: undefined,
      models: undefined,
      favoriteModels: undefined,
      status: undefined,
      contextLength: p.isOnline ? p.contextLength : undefined,
      reasoningEfforts: p.isOnline ? p.reasoningEfforts : undefined,
    }),
    mergeTwo: (preferred, secondary) => {
      const localMatch =
        localProvidersByKey.get(getProvKey(preferred)) ??
        localProvidersByKey.get(getProvKey(secondary));
      const isLocalProv = !(localMatch?.isOnline ?? preferred.isOnline);
      return {
        ...preferred,
        id: localMatch?.id || secondary.id || preferred.id,
        apiKeyMasked: localMatch?.apiKeyMasked,
        models: localMatch
          ? localMatch.models
          : preferred.isOnline
            ? preferred.models
            : [],
        favoriteModels: localMatch?.favoriteModels ?? [],
        status: localMatch?.status ?? preferred.status,
        ...(isLocalProv
          ? {
              contextLength:
                localMatch?.contextLength ?? DEFAULT_LOCAL_PROVIDER_CONTEXT_LENGTH,
              reasoningEfforts:
                localMatch?.reasoningEfforts ?? [...DEFAULT_LOCAL_PROVIDER_REASONING_EFFORTS],
            }
          : {}),
      };
    },
  });
  if (mergedProvidersRes.hasConflict) {
    pushConflictItem('providers');
  }

  // Build base merged payload using scalar choices + item-merged collections
  const resolvedBase = resolveSyncConflictSelections({
    localPayload: input.localPayload,
    incomingPayload: input.incomingPayload,
    choices: scalarChoices,
    targetPlatform: input.targetPlatform,
  });
  const mergedPayload: PortableSettingsPayload = {
    ...resolvedBase,
    providers: mergedProvidersRes.items,
    mcpServers: mergedMcp.items,
    slashCommands: mergedCommands.items,
    selfLearningRules: mergedRulesItems,
    projects: mergedProjectsRes.items,
  };

  const needsApplyLocally = !haveSamePortableContent(mergedPayload, input.localPayload);
  const needsWriteBackToDisk = !haveSamePortableContent(mergedPayload, input.incomingPayload);

  if (conflictItems.length > 0) {
    return {
      status: 'conflict',
      mergedPayload,
      needsApplyLocally,
      needsWriteBackToDisk,
      analysis: {
        hasConflict: true,
        localUpdatedAt,
        incomingUpdatedAt,
        incomingDevice,
        incomingPlatform: input.incomingPayload.sourcePlatform,
        items: conflictItems,
      },
      baseUsed: basePayload,
    };
  }

  return {
    status: 'merged',
    mergedPayload,
    needsApplyLocally,
    needsWriteBackToDisk,
    analysis: emptyAnalysis,
    baseUsed: basePayload,
  };
}

export type SyncWriteGuardAction =
  | { action: 'write'; reason: string }
  | { action: 'noop'; reason: string }
  | { action: 'pull_only'; reason: string; blockedByNewerAppVersion?: boolean }
  | { action: 'merge_and_write'; mergedJson: string; reason: string; isPureWatchPresenceUpdate?: boolean }
  | { action: 'conflict'; analysis: SyncConflictAnalysis; reason: string };

/**
 * Decides whether a pending write to the shared sync file (`mwai-settings.json`) is safe:
 * - Never overwrites or downgrades a shared file created by a strictly newer app version (`pull_only`).
 * - Never overwrites newer changes made by another device when local has no edits (`pull_only`).
 * - Never performs redundant writes + backups when portable content is already identical (`noop`).
 * - Resolves concurrent additions & disjoint changes via 3-way merge (`merge_and_write`) or escalates overlapping edits (`conflict`).
 */
export function analyzeSyncWriteGuard(input: {
  basePayload: PortableSettingsPayload | null;
  knownBases?: SyncBaseSnapshot[];
  localPayload: PortableSettingsPayload;
  diskPayload: PortableSettingsPayload | null;
  localUpdatedAt?: string | null;
  currentDeviceName: string;
  targetPlatform: PlatformKind;
}): SyncWriteGuardAction {
  if (!input.diskPayload || !input.diskPayload.settings) {
    return { action: 'write', reason: 'Файл синхронизации на диске ещё отсутствует.' };
  }

  // Hard downgrade protection: older app versions may only pull compatible settings locally
  // and must never overwrite a newer app version's shared config, watchDevices, or schema fields.
  if (isNewerAppVersion(input.diskPayload.appVersion, input.localPayload.appVersion)) {
    return {
      action: 'pull_only',
      blockedByNewerAppVersion: true,
      reason: `Файл синхронизации создан более новой версией mwai v${input.diskPayload.appVersion} (текущая v${input.localPayload.appVersion}). Перезапись заблокирована — совместимые настройки подтянуты локально; обновите приложение для отправки изменений.`,
    };
  }

  if (haveSamePortableContent(input.localPayload, input.diskPayload)) {
    if (hasWatchPresenceDifference(input.localPayload, input.diskPayload, input.currentDeviceName)) {
      const diskById = new Map((input.diskPayload.projects ?? []).map((p) => [p.id, p]));
      const mergedProjects = (input.localPayload.projects ?? []).map((lp) => {
        const dp = diskById.get(lp.id);
        if (!dp) return lp;
        const mergedDevices = mergeWatchDevicesLists(dp.watchDevices, lp.watchDevices);
        return {
          ...dp,
          watchConfig: stripPortableWatchConfig(dp.watchConfig ?? lp.watchConfig),
          ...(mergedDevices.length > 0 ? { watchDevices: mergedDevices } : {}),
        };
      });
      const updatedPayload: PortableSettingsPayload = {
        ...input.diskPayload,
        projects: mergedProjects,
      };
      return {
        action: 'merge_and_write',
        mergedJson: JSON.stringify(updatedPayload),
        reason: 'Обновлён статус Watch этого устройства без перезаписи настроек.',
        isPureWatchPresenceUpdate: true,
      };
    }
    return { action: 'noop', reason: 'Локальные настройки уже совпадают с файлом на диске.' };
  }

  const mergeRes = threeWayMergePortablePayloads({
    basePayload: input.basePayload,
    knownBases: input.knownBases,
    localPayload: input.localPayload,
    incomingPayload: input.diskPayload,
    localUpdatedAt: input.localUpdatedAt,
    targetPlatform: input.targetPlatform,
  });

  if (mergeRes.status === 'identical') {
    return { action: 'noop', reason: 'Переносимые настройки не изменились.' };
  }
  if (mergeRes.status === 'keep_local' || mergeRes.status === 'stale_incoming') {
    return { action: 'write', reason: 'Локальные настройки изменены и актуальнее версии на диске.' };
  }
  if (mergeRes.status === 'pull_incoming') {
    return {
      action: 'pull_only',
      reason: 'На диске появились новые изменения с другого устройства, а локальных правок нет — подтягиваем обновление вместо перезаписи.',
    };
  }
  if (mergeRes.status === 'conflict') {
    return {
      action: 'conflict',
      analysis: mergeRes.analysis,
      reason: 'Файл на диске и локальные настройки изменились по одним и тем же полям — требуется выбор в окне сверки.',
    };
  }

  // mergeRes.status === 'merged'
  if (!mergeRes.needsWriteBackToDisk) {
    return {
      action: 'pull_only',
      reason: 'Локальная база объединена с версией на диске без необходимости перезаписи.',
    };
  }
  return {
    action: 'merge_and_write',
    mergedJson: JSON.stringify(mergeRes.mergedPayload),
    reason: 'Выполнено 3-стороннее объединение изменений с диска и локальных правок без потери данных.',
  };
}

export interface ActiveSyncConfigMeta {
  filePath: string;
  fileName: string;
  enabled: boolean;
  appVersion: string;
  exportedAt: string;
  deviceName: string;
  platform?: PlatformKind;
  isNewerAppVersion: boolean;
  compactTimestamp: string;
  fullTimestamp: string;
}

function pad2Sync(n: number): string {
  return String(n).padStart(2, '0');
}

export function extractSyncConfigFileName(filePath: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('content://')) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    const parts = decoded.split(/[/:]/).filter(Boolean);
    return parts[parts.length - 1] || trimmed;
  }
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || trimmed;
}

export function formatSyncMetaTimestampCompact(
  raw?: string | null,
  now: Date = new Date(),
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed;
  const d = new Date(ms);
  const hh = pad2Sync(d.getHours());
  const min = pad2Sync(d.getMinutes());
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${min}`;
  const dd = pad2Sync(d.getDate());
  const mm = pad2Sync(d.getMonth() + 1);
  if (d.getFullYear() === now.getFullYear()) {
    return `${dd}.${mm} ${hh}:${min}`;
  }
  return `${dd}.${mm}.${String(d.getFullYear()).slice(-2)} ${hh}:${min}`;
}

export function formatSyncMetaTimestampFull(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed;
  const d = new Date(ms);
  return `${pad2Sync(d.getDate())}.${pad2Sync(d.getMonth() + 1)}.${d.getFullYear()} ${pad2Sync(d.getHours())}:${pad2Sync(d.getMinutes())}:${pad2Sync(d.getSeconds())}`;
}

export function buildActiveSyncConfigMeta(input: {
  filePath?: string | null;
  enabled?: boolean;
  currentAppVersion: string;
  snapshot?: {
    appVersion?: string | null;
    exportedAt?: string | null;
    deviceName?: string | null;
    platform?: PlatformKind;
  } | null;
  fallbackExportedAt?: string | null;
  fallbackHistory?: SettingsSyncHistoryEntry[] | null;
  now?: Date;
}): ActiveSyncConfigMeta | null {
  const filePath = (input.filePath ?? '').trim();
  if (!filePath) return null;
  const latestHist = input.fallbackHistory?.[0];
  const appVersion = (input.snapshot?.appVersion ?? '').trim();
  const exportedAt = (
    input.snapshot?.exportedAt ||
    input.fallbackExportedAt ||
    latestHist?.timestamp ||
    ''
  ).trim();
  const deviceName = (input.snapshot?.deviceName || latestHist?.deviceName || '').trim();
  const platform = input.snapshot?.platform || latestHist?.platform;
  return {
    filePath,
    fileName: extractSyncConfigFileName(filePath),
    enabled: Boolean(input.enabled),
    appVersion,
    exportedAt,
    deviceName,
    platform,
    isNewerAppVersion: Boolean(appVersion && isNewerAppVersion(appVersion, input.currentAppVersion)),
    compactTimestamp: formatSyncMetaTimestampCompact(exportedAt, input.now),
    fullTimestamp: formatSyncMetaTimestampFull(exportedAt),
  };
}
