import type {
  GitServiceKind,
  McpServerConfig,
  ProviderConfig,
  SelfLearningRule,
  SettingsState,
  SlashCommandConfig,
} from '../types/mwai';

export const POLLINATIONS_PROVIDER_ID = 'pollinations';
export const POLLINATIONS_DEFAULT_MODEL = 'openai-fast';
export const POLLINATIONS_BASE_URL = 'https://text.pollinations.ai/openai';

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
  settings: Partial<SettingsState>;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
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
  delete copy.remoteConnectedHost;
  delete copy.remoteHostToken;
  delete copy.remoteClientDeviceName;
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
}): string {
  const payload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: new Date().toISOString(),
    appVersion: input.appVersion,
    settings: stripSecretsFromSettings(input.settings),
    providers: stripSecretsFromProviders(input.providers),
    mcpServers: stripSecretsFromMcp(input.mcpServers),
    slashCommands: input.slashCommands.map((c) => ({ ...c })),
    selfLearningRules: input.selfLearningRules.map((r) => ({ ...r })),
  };
  return JSON.stringify(payload, null, 2);
}

export interface MergedPortableSettingsResult {
  appVersion: string;
  exportedAt: string;
  settings: SettingsState;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  summary: string;
}

/**
 * Parses a portable `mwai-settings-v2` (or full `mwai-backup-v2`) JSON payload
 * and merges all non-secret settings while preserving device-local tokens and
 * sync-file bindings.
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

  const incomingSettings =
    obj.settings && typeof obj.settings === 'object' ? obj.settings : {};

  const mergedTelegram =
    incomingSettings.telegramConfig || current.settings.telegramConfig
      ? {
          ...(current.settings.telegramConfig ?? incomingSettings.telegramConfig!),
          ...(incomingSettings.telegramConfig ?? {}),
          botToken: current.settings.telegramConfig?.botToken,
        }
      : undefined;

  // Merge settings while strictly preserving device-local tokens and sync config
  const mergedSettings: SettingsState = {
    ...current.settings,
    ...incomingSettings,
    ...(mergedTelegram ? { telegramConfig: mergedTelegram } : {}),
    gitServiceToken: current.settings.gitServiceToken,
    settingsSyncEnabled: current.settings.settingsSyncEnabled,
    settingsSyncFilePath: current.settings.settingsSyncFilePath,
    settingsSyncLastSyncedAt: new Date().toISOString(),
    remoteConnectedHost: current.settings.remoteConnectedHost,
    remoteHostToken: current.settings.remoteHostToken,
    remoteClientDeviceName: current.settings.remoteClientDeviceName,
    modelContextOverrides: {
      ...(current.settings.modelContextOverrides ?? {}),
      ...(incomingSettings.modelContextOverrides ?? {}),
    },
    platform: current.settings.platform,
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

  return {
    appVersion: obj.appVersion || '0.0.0',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    settings: mergedSettings,
    providers: mergedProviders,
    mcpServers: mergedMcp,
    slashCommands: mergedCommands,
    selfLearningRules: mergedRules,
    summary: `Импортировано: ${mergedProviders.length} провайдеров, ${mergedMcp.length} MCP, ${mergedCommands.length} команд, ${mergedRules.length} правил памяти (локальные токены сохранены).`,
  };
}
