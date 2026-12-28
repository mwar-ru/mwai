import type {
  ApprovalRequest,
  McpRuleItem,
  ProjectSession,
  SelfLearningRule,
} from '../types/mwai';
import type {
  RustChatSession,
  RustProjectEntry,
} from './persistence';
import type { RustProviderConfig } from './llmClient';

export interface RemoteMcpServerConfig {
  id: string;
  name: string;
  transport: 'http_sse' | 'stdio';
  target: string;
  enabled: boolean;
  learned_notes?: string | null;
  auth_token?: string | null;
  auto_learn?: boolean | null;
  rules?: McpRuleItem[] | null;
}

export interface RemoteSlashCommandDef {
  command: string;
  description: string;
  category: 'builtin' | 'custom';
  run_on_startup: boolean;
  agent_available?: boolean;
  agent_access_mode?: 'off' | 'ask' | 'always' | null;
  execution_mode?: 'background' | 'terminal';
  script?: string | null;
}

export interface RemoteWorkspaceSnapshot {
  mode?: 'chat' | 'agent';
  chats_dir?: string;
  chats?: RustChatSession[];
  projects?: RustProjectEntry[];
  providers?: RustProviderConfig[];
  mcp_servers?: RemoteMcpServerConfig[];
  slash_commands?: RemoteSlashCommandDef[];
  project_plans?: Record<string, ProjectSession['plan']>;
  self_learning_rules?: SelfLearningRule[];
  pending_approvals?: Record<string, ApprovalRequest[]>;
  pty_tails?: Record<string, string[]>;
}

export interface RemoteWorkspaceCounts {
  chatsCount: number;
  projectsCount: number;
  providersCount: number;
  modelsCount: number;
}

export interface RemoteSyncState {
  endpoint: string;
  appVersion: string | null;
  chatsCount: number;
  projectsCount: number;
  providersCount: number;
  modelsCount: number;
  lastSyncedAt: string;
  syncing: boolean;
  wsConnected: boolean;
  error: string | null;
}

export function normalizeRemoteEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export function buildRemoteWsUrl(endpoint: string, token?: string | null): string {
  const normalized = normalizeRemoteEndpoint(endpoint);
  if (!normalized) return '';
  const wsBase = normalized.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  const trimmedTok = token?.trim();
  const qs = trimmedTok ? `?token=${encodeURIComponent(trimmedTok)}` : '';
  return `${wsBase}/ws${qs}`;
}

export function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

/**
 * Filters out loopback, link-local, unspecified, multicast/reserved,
 * and benchmark/fake-ip ranges (notably 198.18.0.0/15 used by Mihomo / Clash TUN).
 */
export function isFakeOrVirtualIpv4(ip: string): boolean {
  const oct = parseIpv4Octets(ip);
  if (!oct) return true;
  const [a, b, , d] = oct;
  if (a === 0 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  // RFC 2544 fake-ip / Mihomo / Clash TUN virtual subnet
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  if (d === 0 || d === 255) return true;
  return false;
}

export function rankLanIpv4(ip: string): number {
  const oct = parseIpv4Octets(ip);
  if (!oct || isFakeOrVirtualIpv4(ip)) return 99;
  const [a, b] = oct;
  if (a === 192 && b === 168) return 1;
  if (a === 10) return 2;
  if (a === 172 && b >= 16 && b <= 31) return 3;
  // Tailscale / CGNAT
  if (a === 100 && b >= 64 && b <= 127) return 4;
  return 5;
}

export function selectPreferredLanUrls(ips: string[], port: number): string[] {
  const safePort = Math.max(1, Math.min(65535, Math.round(port || 18480)));
  const unique = new Map<string, number>();
  for (const raw of ips) {
    const clean = raw.trim();
    if (isFakeOrVirtualIpv4(clean)) continue;
    if (!unique.has(clean)) {
      unique.set(clean, rankLanIpv4(clean));
    }
  }
  const sorted = [...unique.entries()]
    .sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0].localeCompare(b[0])))
    .map(([ip]) => `http://${ip}:${safePort}`);
  sorted.push(`http://127.0.0.1:${safePort}`);
  return sorted;
}

export function extractRemoteWorkspaceCounts(
  snapshot: RemoteWorkspaceSnapshot | null | undefined,
): RemoteWorkspaceCounts {
  if (!snapshot) {
    return { chatsCount: 0, projectsCount: 0, providersCount: 0, modelsCount: 0 };
  }
  const chatsCount = Array.isArray(snapshot.chats) ? snapshot.chats.length : 0;
  const projectsCount = Array.isArray(snapshot.projects) ? snapshot.projects.length : 0;
  const providers = Array.isArray(snapshot.providers) ? snapshot.providers : [];
  const providersCount = providers.length;
  const modelsCount = providers.reduce(
    (sum, p) => sum + (Array.isArray(p.models) ? p.models.length : 0),
    0,
  );
  return { chatsCount, projectsCount, providersCount, modelsCount };
}

export function formatRemoteSyncSummary(counts: RemoteWorkspaceCounts): string {
  return `чатов: ${counts.chatsCount}, проектов: ${counts.projectsCount}, провайдеров: ${counts.providersCount} (моделей: ${counts.modelsCount})`;
}

export function isRemoteFakeIpWarningUrl(url: string): boolean {
  try {
    const parsed = new URL(normalizeRemoteEndpoint(url));
    const oct = parseIpv4Octets(parsed.hostname);
    return Boolean(oct && oct[0] === 198 && (oct[1] === 18 || oct[1] === 19));
  } catch {
    return false;
  }
}

export const SAVED_REMOTE_HOSTS_STORAGE_KEY = 'mwai_saved_remote_hosts_v1';

export interface SavedRemoteHostEntry {
  endpoint: string;
  token?: string;
  allowRememberToken: boolean;
  requirePassword: boolean;
  appVersion?: string | null;
  lastConnectedAt: string;
}

export function generateStableRemoteHostToken(): string {
  const bytes = new Uint8Array(6);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `mwai-${hex}`;
}

export function loadSavedRemoteHosts(rawJson?: string | null): SavedRemoteHostEntry[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: SavedRemoteHostEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const endpoint = normalizeRemoteEndpoint(String((item as SavedRemoteHostEntry).endpoint || ''));
      if (!endpoint || seen.has(endpoint)) continue;
      seen.add(endpoint);
      const allowRememberToken = (item as SavedRemoteHostEntry).allowRememberToken !== false;
      const rawTok = typeof (item as SavedRemoteHostEntry).token === 'string'
        ? (item as SavedRemoteHostEntry).token!.trim()
        : '';
      out.push({
        endpoint,
        token: allowRememberToken && rawTok ? rawTok : undefined,
        allowRememberToken,
        requirePassword: Boolean((item as SavedRemoteHostEntry).requirePassword),
        appVersion:
          typeof (item as SavedRemoteHostEntry).appVersion === 'string'
            ? (item as SavedRemoteHostEntry).appVersion
            : null,
        lastConnectedAt:
          typeof (item as SavedRemoteHostEntry).lastConnectedAt === 'string'
            ? (item as SavedRemoteHostEntry).lastConnectedAt
            : new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function loadSavedRemoteHostsFromStorage(): SavedRemoteHostEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    return loadSavedRemoteHosts(localStorage.getItem(SAVED_REMOTE_HOSTS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveSavedRemoteHostsToStorage(list: SavedRemoteHostEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SAVED_REMOTE_HOSTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function findSavedRemoteHost(
  list: SavedRemoteHostEntry[],
  targetUrl: string,
): SavedRemoteHostEntry | undefined {
  const endpoint = normalizeRemoteEndpoint(targetUrl);
  if (!endpoint) return undefined;
  return list.find((h) => normalizeRemoteEndpoint(h.endpoint) === endpoint);
}

export function upsertSavedRemoteHost(
  list: SavedRemoteHostEntry[],
  input: {
    endpoint: string;
    token?: string | null;
    allowRememberToken: boolean;
    requirePassword: boolean;
    appVersion?: string | null;
  },
): SavedRemoteHostEntry[] {
  const endpoint = normalizeRemoteEndpoint(input.endpoint);
  if (!endpoint) return list;
  const existing = findSavedRemoteHost(list, endpoint);
  const nextToken = input.allowRememberToken
    ? input.token !== undefined
      ? input.token?.trim() || undefined
      : existing?.token
    : undefined;

  const updated: SavedRemoteHostEntry = {
    endpoint,
    token: nextToken,
    allowRememberToken: input.allowRememberToken,
    requirePassword: input.requirePassword,
    appVersion: input.appVersion ?? existing?.appVersion ?? null,
    lastConnectedAt: new Date().toISOString(),
  };

  return [updated, ...list.filter((h) => normalizeRemoteEndpoint(h.endpoint) !== endpoint)].slice(0, 12);
}

export function removeSavedRemoteHost(
  list: SavedRemoteHostEntry[],
  targetUrl: string,
): SavedRemoteHostEntry[] {
  const endpoint = normalizeRemoteEndpoint(targetUrl);
  if (!endpoint) return list;
  return list.filter((h) => normalizeRemoteEndpoint(h.endpoint) !== endpoint);
}

/**
 * Formats a concise human-readable client device label such as
 * `"Android 12.0 HD1900"` or `"Windows ПК"` for tagging messages sent
 * from a remote client to the host workspace.
 */
export function detectClientDeviceLabel(opts?: {
  customName?: string | null;
  nativeDeviceName?: string | null;
  platform?: string | null;
  userAgent?: string | null;
}): string {
  const custom = opts?.customName?.trim();
  if (custom) return custom;

  const nativeName = opts?.nativeDeviceName?.trim();
  if (nativeName) return nativeName;

  const ua =
    opts?.userAgent ??
    (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '');

  const androidMatch = ua.match(/Android\s+([0-9]+(?:\.[0-9]+)*)(?:\s*;\s*([^;)]+))?/i);
  if (androidMatch) {
    const rawVer = androidMatch[1];
    const ver = rawVer.includes('.') ? rawVer : `${rawVer}.0`;
    let model = (androidMatch[2] || '')
      .replace(/\bBuild\/.*$/i, '')
      .replace(/\bwv\b/gi, '')
      .trim();
    if (model === 'K' || model.length < 2) {
      model = '';
    }
    return model ? `Android ${ver} ${model}` : `Android ${ver}`;
  }

  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';

  const plat = (opts?.platform || '').toLowerCase();
  if (plat === 'android') return 'Android';
  if (plat === 'windows' || /Windows/i.test(ua)) return 'Windows ПК';
  if (plat === 'macos' || /Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (plat === 'linux' || (/Linux/i.test(ua) && !/Android/i.test(ua))) return 'Linux ПК';

  return 'Веб-клиент';
}

export const LOCAL_WORKSPACE_BACKUP_BEFORE_REMOTE_KEY = 'mwai_local_workspace_before_remote_v1';

export interface LocalWorkspaceBeforeRemoteSnapshot {
  savedAt: string;
  mode: 'chat' | 'agent';
  chats: import('../types/mwai').ChatSession[];
  projects: ProjectSession[];
  providers: import('../types/mwai').ProviderConfig[];
  mcpServers: import('../types/mwai').McpServerConfig[];
  slashCommands: import('../types/mwai').SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  activeChatId: string;
  activeProjectId: string;
  selectedProviderId: string;
  selectedModel: string;
  selectedEffort: import('../types/mwai').ReasoningEffort;
}

export function serializeLocalWorkspaceBeforeRemote(
  snapshot: LocalWorkspaceBeforeRemoteSnapshot,
): string {
  return JSON.stringify(snapshot);
}

export function parseLocalWorkspaceBeforeRemote(
  rawJson?: string | null,
): LocalWorkspaceBeforeRemoteSnapshot | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<LocalWorkspaceBeforeRemoteSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.chats) || !Array.isArray(parsed.providers)) return null;
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      mode: parsed.mode === 'agent' ? 'agent' : 'chat',
      chats: parsed.chats,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      providers: parsed.providers,
      mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : [],
      slashCommands: Array.isArray(parsed.slashCommands) ? parsed.slashCommands : [],
      selfLearningRules: Array.isArray(parsed.selfLearningRules) ? parsed.selfLearningRules : [],
      activeChatId: typeof parsed.activeChatId === 'string' ? parsed.activeChatId : '',
      activeProjectId: typeof parsed.activeProjectId === 'string' ? parsed.activeProjectId : '',
      selectedProviderId:
        typeof parsed.selectedProviderId === 'string' ? parsed.selectedProviderId : '',
      selectedModel: typeof parsed.selectedModel === 'string' ? parsed.selectedModel : '',
      selectedEffort: parsed.selectedEffort ?? 'medium',
    };
  } catch {
    return null;
  }
}

export function saveLocalWorkspaceBeforeRemote(
  snapshot: LocalWorkspaceBeforeRemoteSnapshot,
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      LOCAL_WORKSPACE_BACKUP_BEFORE_REMOTE_KEY,
      serializeLocalWorkspaceBeforeRemote(snapshot),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalWorkspaceBeforeRemote(): LocalWorkspaceBeforeRemoteSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return parseLocalWorkspaceBeforeRemote(
      localStorage.getItem(LOCAL_WORKSPACE_BACKUP_BEFORE_REMOTE_KEY),
    );
  } catch {
    return null;
  }
}

export function clearLocalWorkspaceBeforeRemote(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(LOCAL_WORKSPACE_BACKUP_BEFORE_REMOTE_KEY);
  } catch {
    // ignore
  }
}

