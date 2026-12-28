import type {
  GitServiceConnection,
  GitServiceKind,
  ProjectRemoteTarget,
  ProjectSession,
  SettingsState,
} from '../types/mwai';

export interface GitServiceMeta {
  id: GitServiceKind;
  label: string;
  shortLabel: string;
  defaultUrl: string;
  tokenHint: string;
  defaultRemoteName: string;
}

export const GIT_SERVICE_META_LIST: GitServiceMeta[] = [
  {
    id: 'github',
    label: 'GitHub',
    shortLabel: 'GitHub',
    defaultUrl: 'https://github.com',
    tokenHint: 'ghp_… / github_pat_…',
    defaultRemoteName: 'github',
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    shortLabel: 'GitLab',
    defaultUrl: 'https://gitlab.com',
    tokenHint: 'glpat-…',
    defaultRemoteName: 'gitlab',
  },
  {
    id: 'gitea',
    label: 'Gitea / Forgejo',
    shortLabel: 'Gitea',
    defaultUrl: 'https://codeberg.org',
    tokenHint: 'Personal Access Token',
    defaultRemoteName: 'gitea',
  },
  {
    id: 'bitbucket',
    label: 'Bitbucket',
    shortLabel: 'Bitbucket',
    defaultUrl: 'https://bitbucket.org',
    tokenHint: 'App Password / Access Token',
    defaultRemoteName: 'bitbucket',
  },
  {
    id: 'custom',
    label: 'Свой Git-сервер',
    shortLabel: 'Custom Git',
    defaultUrl: '',
    tokenHint: 'Токен или SSH-ключ',
    defaultRemoteName: 'mirror',
  },
];

export const DEFAULT_MIGRATED_GIT_CONNECTION_ID = 'git-conn-default';

export function getGitServiceMeta(service?: string | null): GitServiceMeta {
  const lower = (service ?? '').trim().toLowerCase();
  return (
    GIT_SERVICE_META_LIST.find((m) => m.id === lower) ?? GIT_SERVICE_META_LIST[0]
  );
}

export function normalizeGitServiceKind(raw?: string | null): GitServiceKind {
  const lower = (raw ?? '').trim().toLowerCase();
  if (
    lower === 'github' ||
    lower === 'gitlab' ||
    lower === 'gitea' ||
    lower === 'bitbucket' ||
    lower === 'custom'
  ) {
    return lower;
  }
  if (lower === 'forgejo') return 'gitea';
  return 'github';
}

export function normalizeGitServiceBaseUrl(
  service: GitServiceKind,
  rawUrl?: string | null,
): string {
  const trimmed = (rawUrl ?? '').trim().replace(/\/+$/, '');
  if (trimmed) return trimmed;
  return getGitServiceMeta(service).defaultUrl;
}

export function sanitizeGitOwner(raw?: string | null): string {
  const trimmed = (raw ?? '').trim().replace(/^@+/, '').replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  // Reject values that look like arbitrary sentences or spaces (e.g. full names with spaces)
  if (/\s/.test(trimmed)) return '';
  return trimmed.slice(0, 100);
}

/**
 * Extracts authenticated username/owner from an `apply_git_identity` summary string such as
 * `"Подключение к github подтверждено: mwar-ru"`.
 */
export function extractOwnerFromGitVerifySummary(summary?: string | null): string {
  const text = (summary ?? '').trim();
  if (!text) return '';
  const match = text.match(/подтверждено:\s*([^\s·,;()]+)/i);
  if (!match?.[1]) return '';
  const candidate = sanitizeGitOwner(match[1]);
  if (!candidate || candidate.toLowerCase() === 'аккаунт') return '';
  return candidate;
}

export function formatGitConnectionDisplayName(
  conn: Pick<GitServiceConnection, 'service' | 'owner' | 'label' | 'url'>,
): string {
  const meta = getGitServiceMeta(conn.service);
  const cleanOwner = sanitizeGitOwner(conn.owner);
  const customLabel = (conn.label ?? '').trim();
  if (customLabel) {
    return cleanOwner && !customLabel.toLowerCase().includes(cleanOwner.toLowerCase())
      ? `${customLabel} (${meta.shortLabel}/${cleanOwner})`
      : customLabel;
  }
  if (cleanOwner) {
    return `${meta.shortLabel}/${cleanOwner}`;
  }
  const host = extractHostLabel(conn.url);
  if (host && host !== extractHostLabel(meta.defaultUrl)) {
    return `${meta.shortLabel} (${host})`;
  }
  return meta.shortLabel;
}

function extractHostLabel(url?: string | null): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).host;
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  }
}

/**
 * Builds the normalized list of configured Git service connections.
 *
 * On upgrade from <= v0.8.12 (where `settings.gitConnections` does not exist yet),
 * automatically migrates the existing `gitService` / `gitServiceUrl` / `gitServiceToken`
 * into the default connection (`git-conn-default`) so every existing project continues
 * using that exact service seamlessly.
 */
export function ensureGitConnections(
  settings?: Pick<
    SettingsState,
    'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'
  > | null,
): GitServiceConnection[] {
  const rawList = Array.isArray(settings?.gitConnections) ? settings!.gitConnections : [];
  const seenIds = new Set<string>();
  const normalized: GitServiceConnection[] = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const service = normalizeGitServiceKind(item.service);
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `git-conn-${i + 1}`;
    while (seenIds.has(id)) {
      id = `${id}-${i + 1}`;
    }
    seenIds.add(id);
    const url = normalizeGitServiceBaseUrl(service, item.url);
    const owner = sanitizeGitOwner(item.owner) || undefined;
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 80) : undefined;
    const token = typeof item.token === 'string' && item.token.trim() ? item.token.trim() : undefined;
    const verifiedAt =
      typeof item.verifiedAt === 'string' && item.verifiedAt.trim()
        ? item.verifiedAt.trim()
        : undefined;
    normalized.push({
      id,
      service,
      url,
      ...(owner ? { owner } : {}),
      ...(label ? { label } : {}),
      ...(token ? { token } : {}),
      isDefault: Boolean(item.isDefault),
      ...(verifiedAt ? { verifiedAt } : {}),
    });
  }

  if (normalized.length === 0) {
    const legacyService = normalizeGitServiceKind(settings?.gitService);
    const legacyUrl = normalizeGitServiceBaseUrl(legacyService, settings?.gitServiceUrl);
    const legacyToken = (settings?.gitServiceToken ?? '').trim() || undefined;
    return [
      {
        id: DEFAULT_MIGRATED_GIT_CONNECTION_ID,
        service: legacyService,
        url: legacyUrl,
        ...(legacyToken ? { token: legacyToken } : {}),
        isDefault: true,
      },
    ];
  }

  // Ensure exactly one default connection
  const defaultIdx = normalized.findIndex((c) => c.isDefault);
  const resolvedDefaultIdx = defaultIdx >= 0 ? defaultIdx : 0;
  return normalized.map((c, idx) => ({
    ...c,
    isDefault: idx === resolvedDefaultIdx,
  }));
}

export function getDefaultGitConnection(
  settings?: Pick<
    SettingsState,
    'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'
  > | null,
): GitServiceConnection {
  const list = ensureGitConnections(settings);
  return list.find((c) => c.isDefault) ?? list[0];
}

/**
 * Mirrors the default connection back onto legacy `gitService` / `gitServiceUrl` / `gitServiceToken`
 * fields so older app versions and legacy code paths stay 100% consistent.
 */
export function syncLegacyGitFieldsFromConnections(
  connections: GitServiceConnection[],
): Pick<SettingsState, 'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'> {
  const normalized = ensureGitConnections({ gitConnections: connections });
  const def = normalized.find((c) => c.isDefault) ?? normalized[0];
  return {
    gitConnections: normalized,
    gitService: def.service,
    gitServiceUrl: def.url,
    gitServiceToken: def.token ?? '',
  };
}

/**
 * Resolves the active primary Git connection for a project.
 *
 * When a project has no `gitConnectionId` (for example, all pre-0.8.13 projects on upgrade),
 * resolves to the default connection migrated from the user's global Git settings.
 */
export function resolveProjectGitConnection(
  project?: Pick<ProjectSession, 'gitConnectionId' | 'remoteRepo'> | null,
  settings?: Pick<
    SettingsState,
    'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'
  > | null,
): GitServiceConnection {
  const list = ensureGitConnections(settings);
  const requestedId = (project?.gitConnectionId ?? '').trim();
  if (requestedId) {
    const exact = list.find((c) => c.id === requestedId);
    if (exact) return exact;
  }
  return list.find((c) => c.isDefault) ?? list[0];
}

export function resolveGitConnectionById(
  connectionId: string | undefined | null,
  settings?: Pick<
    SettingsState,
    'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'
  > | null,
): GitServiceConnection {
  const list = ensureGitConnections(settings);
  const id = (connectionId ?? '').trim();
  if (id) {
    const found = list.find((c) => c.id === id);
    if (found) return found;
  }
  return list.find((c) => c.isDefault) ?? list[0];
}

/**
 * Builds a realistic placeholder for the remote repository input using the real connected owner
 * (e.g. `mwar-ru/mwai` or `mwar-ru/repo`) instead of generic `owner/repo` whenever an owner is known.
 */
export function buildRemoteRepoPlaceholder(params: {
  connection?: Pick<GitServiceConnection, 'service' | 'owner' | 'url'> | null;
  projectName?: string;
  includeUrlHint?: boolean;
  includeLocalHint?: boolean;
}): string {
  const owner = sanitizeGitOwner(params.connection?.owner) || 'owner';
  const rawName = (params.projectName ?? '').trim();
  const repoSlug =
    rawName
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'repo';
  const slug = `${owner}/${repoSlug}`;
  if (params.includeUrlHint) {
    const base = normalizeGitServiceBaseUrl(
      normalizeGitServiceKind(params.connection?.service),
      params.connection?.url,
    );
    return base ? `${slug} или ${base}/${slug}` : slug;
  }
  if (params.includeLocalHint) {
    return `${slug} или оставьте пустым для локальной работы`;
  }
  return slug;
}

/**
 * Builds a clickable web URL for a `remoteRepo` using the selected Git connection's host URL.
 */
export function buildRemoteRepoWebUrlForConnection(
  remoteRepo?: string | null,
  connection?: Pick<GitServiceConnection, 'service' | 'url'> | null,
): string | null {
  const trimmed = (remoteRepo ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+(?:\/[\w.-]+)+$/.test(trimmed)) {
    const base = normalizeGitServiceBaseUrl(
      normalizeGitServiceKind(connection?.service),
      connection?.url,
    );
    if (base) {
      return `${base.replace(/\/+$/, '')}/${trimmed.replace(/\.git$/i, '')}`;
    }
    return `https://github.com/${trimmed.replace(/\.git$/i, '')}`;
  }
  return null;
}

export function normalizeProjectExtraRemoteTargets(
  targets?: ProjectRemoteTarget[] | null,
  primaryConnectionId?: string,
): ProjectRemoteTarget[] {
  if (!Array.isArray(targets)) return [];
  const seen = new Set<string>();
  const out: ProjectRemoteTarget[] = [];
  for (const item of targets) {
    if (!item || typeof item !== 'object') continue;
    const connectionId = String(item.connectionId ?? '').trim();
    const remoteRepo = String(item.remoteRepo ?? '').trim();
    const remoteName = String(item.remoteName ?? '').trim() || undefined;
    if (!connectionId) continue;
    if (primaryConnectionId && connectionId === primaryConnectionId && !remoteRepo) continue;
    const dedupKey = `${connectionId}::${remoteRepo.toLowerCase()}::${(remoteName ?? '').toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({
      connectionId,
      remoteRepo,
      ...(remoteName ? { remoteName } : {}),
    });
  }
  return out;
}

export function stripGitConnectionTokens(
  connections?: GitServiceConnection[] | null,
): GitServiceConnection[] {
  if (!Array.isArray(connections)) return [];
  return connections.map((c) => {
    const copy: GitServiceConnection = {
      id: c.id,
      service: normalizeGitServiceKind(c.service),
      url: normalizeGitServiceBaseUrl(normalizeGitServiceKind(c.service), c.url),
      ...(sanitizeGitOwner(c.owner) ? { owner: sanitizeGitOwner(c.owner) } : {}),
      ...(c.label?.trim() ? { label: c.label.trim() } : {}),
      isDefault: Boolean(c.isDefault),
      ...(c.verifiedAt?.trim() ? { verifiedAt: c.verifiedAt.trim() } : {}),
    };
    return copy;
  });
}

function connectionMatchKey(c: Pick<GitServiceConnection, 'service' | 'url' | 'owner'>): string {
  return `${normalizeGitServiceKind(c.service)}|${normalizeGitServiceBaseUrl(normalizeGitServiceKind(c.service), c.url).toLowerCase()}|${sanitizeGitOwner(c.owner).toLowerCase()}`;
}

/**
 * Merges incoming secret-free portable `gitConnections` with current device-local tokens
 * so cloud sync shares the list of services/owners without ever overwriting or leaking local PATs.
 */
export function mergePortableGitConnections(
  incoming?: GitServiceConnection[] | null,
  local?: GitServiceConnection[] | null,
): GitServiceConnection[] {
  const localList = Array.isArray(local) ? local : [];
  const incomingList = Array.isArray(incoming) ? incoming : [];
  if (incomingList.length === 0) {
    return localList;
  }
  const byId = new Map(localList.map((c) => [c.id, c]));
  const byKey = new Map(localList.map((c) => [connectionMatchKey(c), c]));

  const merged = incomingList.map((inc) => {
    const localMatch =
      byId.get(inc.id) ??
      byKey.get(connectionMatchKey(inc)) ??
      (inc.isDefault ? localList.find((l) => l.isDefault && l.service === inc.service) : undefined);
    const localToken = localMatch?.token?.trim() || undefined;
    const owner = sanitizeGitOwner(inc.owner) || sanitizeGitOwner(localMatch?.owner) || undefined;
    return {
      ...inc,
      service: normalizeGitServiceKind(inc.service),
      url: normalizeGitServiceBaseUrl(normalizeGitServiceKind(inc.service), inc.url),
      ...(owner ? { owner } : {}),
      ...(localToken ? { token: localToken } : {}),
    };
  });

  return ensureGitConnections({ gitConnections: merged });
}

/**
 * Formats project Git service targets (primary + any mirrors) for injection into the Agent prompt.
 */
export function formatProjectGitTargetsForPrompt(
  project: Pick<ProjectSession, 'gitConnectionId' | 'remoteRepo' | 'extraRemoteTargets'>,
  settings: Pick<
    SettingsState,
    'gitConnections' | 'gitService' | 'gitServiceUrl' | 'gitServiceToken'
  >,
): string {
  const primary = resolveProjectGitConnection(project, settings);
  const allConns = ensureGitConnections(settings);
  const primaryLabel = formatGitConnectionDisplayName(primary);
  const lines: string[] = [
    `Основной Git-сервис проекта: ${primaryLabel} (${primary.url || primary.service})${project.remoteRepo ? ` · репо: ${project.remoteRepo}` : ''}`,
  ];
  const extras = normalizeProjectExtraRemoteTargets(project.extraRemoteTargets, primary.id);
  if (extras.length > 0) {
    lines.push('Дополнительные сервисы / зеркала для публикации этого проекта:');
    for (const target of extras) {
      const conn = allConns.find((c) => c.id === target.connectionId);
      const label = conn ? formatGitConnectionDisplayName(conn) : target.connectionId;
      const host = conn?.url ? ` (${conn.url})` : '';
      const remotePart = target.remoteName ? ` · git remote «${target.remoteName}»` : '';
      lines.push(
        `  - ${label}${host}${target.remoteRepo ? ` · репо: ${target.remoteRepo}` : ''}${remotePart}`,
      );
    }
  }
  return lines.join('\n');
}

/**
 * Probes the Git hosting `/user` API directly in browser / web preview to resolve the authenticated
 * login/owner (used as a fallback when Tauri backend is not running).
 */
export async function probeGitConnectionOwnerViaFetch(params: {
  service: GitServiceKind;
  url?: string;
  token?: string;
}): Promise<{ ok: boolean; owner?: string; summary: string }> {
  const token = (params.token ?? '').trim();
  if (!token) {
    return { ok: false, summary: 'Укажите токен доступа для проверки подключения.' };
  }
  const service = normalizeGitServiceKind(params.service);
  const baseUrl = normalizeGitServiceBaseUrl(service, params.url);
  let apiUrl = '';
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (service === 'gitlab') {
    apiUrl = `${baseUrl || 'https://gitlab.com'}/api/v4/user`;
    headers['PRIVATE-TOKEN'] = token;
  } else if (service === 'gitea') {
    apiUrl = `${baseUrl || 'https://codeberg.org'}/api/v1/user`;
    headers.Authorization = `token ${token}`;
  } else if (service === 'bitbucket') {
    const apiBase = baseUrl.includes('api.bitbucket.org') ? baseUrl : 'https://api.bitbucket.org';
    apiUrl = `${apiBase}/2.0/user`;
    headers.Authorization = `Bearer ${token}`;
  } else {
    const apiBase =
      !baseUrl || baseUrl === 'https://github.com' || baseUrl === 'http://github.com'
        ? 'https://api.github.com'
        : baseUrl.includes('api.github.com')
          ? baseUrl
          : `${baseUrl}/api/v3`;
    apiUrl = `${apiBase}/user`;
    headers.Accept = 'application/vnd.github+json';
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const resp = await fetch(apiUrl, { headers });
    if (!resp.ok) {
      return {
        ok: false,
        summary: `Проверка токена ${service} завершилась ошибкой HTTP ${resp.status}.`,
      };
    }
    const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const rawLogin =
      (typeof json.login === 'string' && json.login) ||
      (typeof json.username === 'string' && json.username) ||
      (typeof json.display_name === 'string' && json.display_name) ||
      '';
    const owner = sanitizeGitOwner(rawLogin);
    return {
      ok: true,
      ...(owner ? { owner } : {}),
      summary: owner
        ? `Подключение к ${service} подтверждено: ${owner}`
        : `Подключение к ${service} подтверждено`,
    };
  } catch (err) {
    return {
      ok: false,
      summary: `Не удалось подключиться к ${service}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
