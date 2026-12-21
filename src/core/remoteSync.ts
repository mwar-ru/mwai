import type {
  ApprovalRequest,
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
}

export interface RemoteSlashCommandDef {
  command: string;
  description: string;
  category: 'builtin' | 'custom';
  run_on_startup: boolean;
  agent_available?: boolean;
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
