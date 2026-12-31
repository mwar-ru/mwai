import type {
  AgentPolicy,
  ChatSession,
  MessageItem,
  ProjectFileNode,
  ProjectSession,
  SystemEventKind,
  SystemEventTone,
  ToolCallTrace,
} from '../types/mwai';
import { reconcileOrphanedRunningToolCalls } from './scopeRunControl';

export interface RustToolCallTrace {
  id: string;
  tool_name: string;
  timestamp: string;
  status: string;
  summary: string;
  args_preview: string;
  args_text?: string | null;
  output_text?: string | null;
  duration_ms?: number | null;
}

export interface RustAttachmentItem {
  id: string;
  name: string;
  size_bytes: number;
  kind: string;
  mime_type?: string | null;
  preview_text?: string | null;
  text_content?: string | null;
  duration_sec?: number | null;
  media_cache_key?: string | null;
  disk_path?: string | null;
  source_disk_path?: string | null;
  allow_original_edit?: boolean;
  edited_in_place?: boolean;
  original_backup_media_id?: string | null;
  change_summary?: string | null;
  diff_text?: string | null;
  skip_binary_for_llm?: boolean;
}

export interface RustSystemEventEntry {
  id: string;
  timestamp: string;
  summary: string;
  content: string;
  tone?: string | null;
  kind?: string | null;
  run_id?: string | null;
  version_tag?: string | null;
  checked_count?: number | null;
  last_checked_at?: string | null;
}

export interface RustChatMessage {
  id: string;
  role: string;
  content: string;
  raw_content?: string | null;
  thinking: string | null;
  in_context: boolean;
  temporary_context: boolean;
  is_system_trigger: boolean;
  step_number: number | null;
  step_issue_label: string | null;
  created_at: string;
  model?: string | null;
  provider_id?: string | null;
  tokens_used?: number | null;
  tok_per_sec?: number | null;
  system_trigger_summary?: string | null;
  system_events?: RustSystemEventEntry[] | null;
  system_event_group_key?: string | null;
  system_event_tone?: string | null;
  source_device?: string | null;
  tool_calls?: RustToolCallTrace[] | null;
  attachments?: RustAttachmentItem[] | null;
}

export interface RustChatSession {
  id: string;
  title: string;
  auto_titled: boolean;
  system_prompt: string;
  storage_file: string;
  created_at: string;
  updated_at: string;
  messages: RustChatMessage[];
}

export interface RustProjectEntry {
  id: string;
  name: string;
  root_path: string;
  git_dir_override: string | null;
  remote_repo?: string | null;
  git_connection_id?: string | null;
  extra_remote_targets?: import('../types/mwai').ProjectRemoteTarget[] | null;
  description?: string | null;
  policy: AgentPolicy;
  has_agents_md: boolean;
  preview_running: boolean;
  cross_access?: import('../types/mwai').CrossProjectAccessConfig | null;
  messages?: RustChatMessage[];
}

export interface RustProjectFileEntry {
  path: string;
  name: string;
  kind: 'file' | 'dir' | string;
  size_bytes: number;
}

export interface RustGitStatusSummary {
  branch: string;
  clean: boolean;
  lines: string[];
  raw: string;
}

export interface RustGitSyncStatus {
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty_count: number;
  clean: boolean;
  last_commit: string | null;
  has_git: boolean;
  message: string;
  output: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Extracts a plausible epoch ISO timestamp embedded in generated message IDs
 * (e.g. `u-1766570400000`, `a-1766570400000-0`, `sys-1766570400000-abc`, `compact-1766570400000`).
 * Returns null if no realistic timestamp (2020..now+1d) is found.
 */
export function extractTimestampFromMessageId(id?: string | null): string | null {
  if (!id) return null;
  const match = id.match(/(?:^|[-_])(1[5-9]\d{11})(?:$|[-_])/);
  if (!match) return null;
  const ms = Number(match[1]);
  const minMs = Date.UTC(2020, 0, 1);
  const maxMs = Date.now() + 86_400_000;
  if (!Number.isFinite(ms) || ms < minMs || ms > maxMs) return null;
  return new Date(ms).toISOString();
}

/**
 * Ensures a valid ISO-8601 timestamp string while preserving real historical dates verbatim.
 * If the stored value is a legacy bare `HH:MM` or invalid string, attempts recovery from `fallbackId`
 * before falling back to `nowIso`.
 */
export function ensureIsoTimestamp(
  raw?: string | null,
  fallbackId?: string | null,
  nowIso: string = new Date().toISOString(),
): string {
  const trimmed = (raw ?? '').trim();
  if (trimmed && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  const recovered = extractTimestampFromMessageId(fallbackId);
  if (recovered) {
    return recovered;
  }
  if (trimmed && !Number.isNaN(Date.parse(trimmed))) {
    return new Date(trimmed).toISOString();
  }
  return nowIso;
}

/**
 * Compact display timestamp for message feed headers:
 * - Same local day: `HH:MM`
 * - Same year, earlier day: `DD.MM HH:MM`
 * - Previous year: `DD.MM.YY HH:MM`
 * - Legacy bare `HH:MM`: preserved as-is.
 */
export function formatMessageTimestampLabel(
  raw?: string | null,
  now: Date = new Date(),
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed;
  const d = new Date(ms);
  const hh = pad2(d.getHours());
  const min = pad2(d.getMinutes());
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${min}`;
  const dd = pad2(d.getDate());
  const mm = pad2(d.getMonth() + 1);
  if (d.getFullYear() === now.getFullYear()) {
    return `${dd}.${mm} ${hh}:${min}`;
  }
  return `${dd}.${mm}.${String(d.getFullYear()).slice(-2)} ${hh}:${min}`;
}

/** Full local date & time string for tooltips, raw copies, and markdown exports. */
export function formatMessageTimestampFull(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed;
  const d = new Date(ms);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function normalizeToolStatus(raw: string): ToolCallTrace['status'] {
  if (raw === 'ok' || raw === 'blocked' || raw === 'error' || raw === 'running') {
    return raw;
  }
  return 'ok';
}

function normalizeAttachmentKind(
  raw: string,
): import('../types/mwai').AttachmentItem['kind'] {
  if (
    raw === 'image' ||
    raw === 'audio' ||
    raw === 'video' ||
    raw === 'pdf' ||
    raw === 'code' ||
    raw === 'document'
  ) {
    return raw;
  }
  return 'document';
}

export function mapRustMessagesToUi(messages?: RustChatMessage[] | null): MessageItem[] {
  const mapped: MessageItem[] = (messages ?? []).map((m) => ({
    id: m.id,
    role: m.role === 'user' ? 'user' : 'assistant',
    content: m.content,
    rawContent: m.raw_content ?? undefined,
    thinking: m.thinking ?? undefined,
    createdAt: ensureIsoTimestamp(m.created_at, m.id),
    model: m.model ?? undefined,
    providerId: m.provider_id ?? undefined,
    tokensUsed: typeof m.tokens_used === 'number' ? m.tokens_used : undefined,
    tokPerSec: typeof m.tok_per_sec === 'number' ? m.tok_per_sec : undefined,
    inContext: Boolean(m.in_context),
    temporaryContext: Boolean(m.temporary_context),
    isSystemTrigger: m.is_system_trigger || undefined,
    systemTriggerSummary: m.system_trigger_summary ?? undefined,
    systemEventGroupKey: m.system_event_group_key ?? undefined,
    systemEventTone: (m.system_event_tone as SystemEventTone | null | undefined) ?? undefined,
    systemEvents:
      Array.isArray(m.system_events) && m.system_events.length > 0
        ? m.system_events.map((ev) => ({
            id: ev.id,
            timestamp: ev.timestamp,
            summary: ev.summary,
            content: ev.content,
            tone: (ev.tone as SystemEventTone | null | undefined) ?? undefined,
            kind: (ev.kind as SystemEventKind | null | undefined) ?? undefined,
            runId: ev.run_id ?? undefined,
            versionTag: ev.version_tag ?? undefined,
            checkedCount: typeof ev.checked_count === 'number' ? ev.checked_count : undefined,
            lastCheckedAt: ev.last_checked_at ?? undefined,
          }))
        : undefined,
    stepNumber: m.step_number ?? undefined,
    stepIssueLabel: m.step_issue_label ?? undefined,
    sourceDevice: m.source_device ?? undefined,
    toolCalls: Array.isArray(m.tool_calls)
      ? m.tool_calls.map((tc) => ({
          id: tc.id,
          toolName: tc.tool_name,
          timestamp: tc.timestamp,
          status: normalizeToolStatus(tc.status),
          summary: tc.summary,
          argsPreview: tc.args_preview,
          argsText: tc.args_text ?? undefined,
          outputText: tc.output_text ?? undefined,
          durationMs: typeof tc.duration_ms === 'number' ? tc.duration_ms : undefined,
        }))
      : undefined,
    attachments:
      Array.isArray(m.attachments) && m.attachments.length > 0
        ? m.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            sizeBytes: Number(att.size_bytes) || 0,
            kind: normalizeAttachmentKind(att.kind),
            mimeType: att.mime_type ?? undefined,
            previewText: att.preview_text ?? undefined,
            textContent: att.text_content ?? undefined,
            durationSec: typeof att.duration_sec === 'number' ? att.duration_sec : undefined,
            mediaCacheKey: att.media_cache_key ?? undefined,
            diskPath: att.disk_path ?? undefined,
            sourceDiskPath: att.source_disk_path ?? undefined,
            allowOriginalEdit: att.allow_original_edit ? true : undefined,
            editedInPlace: att.edited_in_place ? true : undefined,
            originalBackupMediaId: att.original_backup_media_id ?? undefined,
            changeSummary: att.change_summary ?? undefined,
            diffText: att.diff_text ?? undefined,
            skipBinaryForLlm: att.skip_binary_for_llm ? true : undefined,
          }))
        : undefined,
  }));
  // Persisted messages loaded from disk can never still have an actively executing tool call.
  return reconcileOrphanedRunningToolCalls(mapped, {
    reason: 'Не завершено (прошлая сессия)',
  });
}

export function mapUiMessagesToRust(messages: MessageItem[]): RustChatMessage[] {
  const nowIso = new Date().toISOString();
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    raw_content: m.rawContent ?? null,
    thinking: m.thinking ?? null,
    in_context: Boolean(m.inContext),
    temporary_context: Boolean(m.temporaryContext),
    is_system_trigger: Boolean(m.isSystemTrigger),
    step_number: typeof m.stepNumber === 'number' ? m.stepNumber : null,
    step_issue_label: m.stepIssueLabel ?? null,
    created_at: ensureIsoTimestamp(m.createdAt, m.id, nowIso),
    model: m.model ?? null,
    provider_id: m.providerId ?? null,
    tokens_used: typeof m.tokensUsed === 'number' ? Math.round(m.tokensUsed) : null,
    tok_per_sec: typeof m.tokPerSec === 'number' ? m.tokPerSec : null,
    system_trigger_summary: m.systemTriggerSummary ?? null,
    system_events:
      m.systemEvents && m.systemEvents.length > 0
        ? m.systemEvents.map((ev) => ({
            id: ev.id,
            timestamp: ev.timestamp,
            summary: ev.summary,
            content: ev.content,
            tone: ev.tone ?? null,
            kind: ev.kind ?? null,
            run_id: ev.runId ?? null,
            version_tag: ev.versionTag ?? null,
            checked_count: typeof ev.checkedCount === 'number' ? ev.checkedCount : null,
            last_checked_at: ev.lastCheckedAt ?? null,
          }))
        : null,
    system_event_group_key: m.systemEventGroupKey ?? null,
    system_event_tone: m.systemEventTone ?? null,
    source_device: m.sourceDevice ?? null,
    tool_calls: m.toolCalls
      ? m.toolCalls.map((tc) => ({
          id: tc.id,
          tool_name: tc.toolName,
          timestamp: tc.timestamp,
          status: tc.status,
          summary: tc.summary,
          args_preview: tc.argsPreview,
          args_text: tc.argsText ?? null,
          output_text: tc.outputText ?? null,
          duration_ms: typeof tc.durationMs === 'number' ? tc.durationMs : null,
        }))
      : null,
    attachments:
      m.attachments && m.attachments.length > 0
        ? m.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            size_bytes: Math.max(0, Math.round(att.sizeBytes || 0)),
            kind: att.kind,
            mime_type: att.mimeType ?? null,
            preview_text: att.previewText ?? null,
            text_content: att.textContent ?? null,
            duration_sec: typeof att.durationSec === 'number' ? att.durationSec : null,
            media_cache_key: att.mediaCacheKey ?? null,
            disk_path: att.diskPath ?? null,
            source_disk_path: att.sourceDiskPath ?? null,
            allow_original_edit: Boolean(att.allowOriginalEdit),
            edited_in_place: Boolean(att.editedInPlace),
            original_backup_media_id: att.originalBackupMediaId ?? null,
            change_summary: att.changeSummary ?? null,
            diff_text: att.diffText ?? null,
            skip_binary_for_llm: Boolean(att.skipBinaryForLlm),
          }))
        : null,
  }));
}

export function mapRustChatToUi(rust: RustChatSession): ChatSession {
  const messages = mapRustMessagesToUi(rust.messages);
  const latestMsgTs = messages.reduce<string | undefined>((best, m) => {
    const ms = Date.parse(m.createdAt);
    if (Number.isNaN(ms)) return best;
    if (!best || ms > Date.parse(best)) return m.createdAt;
    return best;
  }, undefined);
  return {
    id: rust.id,
    title: rust.title,
    autoTitled: Boolean(rust.auto_titled),
    systemPrompt: rust.system_prompt ?? '',
    storageFile: rust.storage_file ?? '',
    createdAt: ensureIsoTimestamp(rust.created_at, rust.id),
    updatedAt: ensureIsoTimestamp(rust.updated_at || latestMsgTs, rust.id),
    messages,
  };
}

export function mapUiChatToRust(chat: ChatSession): RustChatSession {
  const nowIso = new Date().toISOString();
  const safeStorage =
    chat.storageFile && !chat.storageFile.includes('<AppData>') ? chat.storageFile : '';
  const rustMessages = mapUiMessagesToRust(chat.messages);
  const earliestMsgTs = rustMessages.reduce<string | undefined>((best, m) => {
    const ms = Date.parse(m.created_at);
    if (Number.isNaN(ms)) return best;
    if (!best || ms < Date.parse(best)) return m.created_at;
    return best;
  }, undefined);
  const latestMsgTs = rustMessages.reduce<string | undefined>((best, m) => {
    const ms = Date.parse(m.created_at);
    if (Number.isNaN(ms)) return best;
    if (!best || ms > Date.parse(best)) return m.created_at;
    return best;
  }, undefined);
  const rawCreated = chat.createdAt ? ensureIsoTimestamp(chat.createdAt, chat.id, nowIso) : undefined;
  const resolvedCreated =
    rawCreated && earliestMsgTs && Date.parse(earliestMsgTs) < Date.parse(rawCreated)
      ? earliestMsgTs
      : (rawCreated ?? earliestMsgTs ?? nowIso);
  const resolvedUpdated = ensureIsoTimestamp(chat.updatedAt || latestMsgTs, chat.id, latestMsgTs ?? nowIso);

  return {
    id: chat.id,
    title: chat.title,
    auto_titled: Boolean(chat.autoTitled),
    system_prompt: chat.systemPrompt ?? '',
    storage_file: safeStorage,
    created_at: resolvedCreated,
    updated_at: resolvedUpdated,
    messages: rustMessages,
  };
}

export function inferLanguageFromPath(filePath: string): string | undefined {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.toml')) return 'toml';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  return undefined;
}

export function mapRustProjectToUi(rust: RustProjectEntry): ProjectSession {
  const hasRoot = Boolean(rust.root_path && rust.root_path.trim().length > 0);
  return {
    id: rust.id,
    name: rust.name,
    description: rust.description ?? undefined,
    rootPath: rust.root_path,
    remoteRepo: rust.remote_repo ?? undefined,
    gitConnectionId: rust.git_connection_id ?? undefined,
    extraRemoteTargets:
      Array.isArray(rust.extra_remote_targets) && rust.extra_remote_targets.length > 0
        ? rust.extra_remote_targets
        : undefined,
    gitBranch: 'main',
    gitDirOverride: rust.git_dir_override ?? undefined,
    policy: rust.policy || (hasRoot ? 'auto' : 'watch'),
    crossAccess: rust.cross_access ?? undefined,
    hasAgentsMd: Boolean(rust.has_agents_md),
    agentsFilesCount: rust.has_agents_md ? 1 : 0,
    previewRunning: Boolean(rust.preview_running),
    previewHtml: `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0;"><h2>${escapeHtml(rust.name)}</h2><p>HTML-демо (.mwai_preview/) готово к запуску.</p></body></html>`,
    files: [],
    messages: mapRustMessagesToUi(rust.messages),
    approvals: [],
    ptyLines: hasRoot
      ? [`$ cd "${rust.root_path}"`, 'Подключена реальная папка проекта (Tauri)']
      : [
          `Watch-проект без локальной папки${rust.remote_repo ? ` (${rust.remote_repo})` : ''}`,
          'Режим «Только чтение»: локальные правки и shell отключены.',
        ],
  };
}

/**
 * Merges project list received from the Tauri snapshot with locally cached project state
 * so existing local project feeds, files, or PTY output are never overwritten with empty arrays.
 */
export function mergeProjectsOnHydration(
  remoteProjects: ProjectSession[],
  localProjects: ProjectSession[],
): ProjectSession[] {
  return remoteProjects.map((remote) => {
    const localMatch = localProjects.find(
      (lp) => lp.id === remote.id || (lp.rootPath && lp.rootPath === remote.rootPath),
    );
    if (!localMatch) return remote;
    return {
      ...remote,
      description: remote.description ?? localMatch.description,
      remoteRepo: remote.remoteRepo ?? localMatch.remoteRepo,
      gitConnectionId: remote.gitConnectionId ?? localMatch.gitConnectionId,
      extraRemoteTargets: remote.extraRemoteTargets ?? localMatch.extraRemoteTargets,
      portablePolicy: remote.portablePolicy ?? localMatch.portablePolicy,
      remoteWatchDevices: localMatch.remoteWatchDevices ?? remote.remoteWatchDevices,
      platformPaths: remote.platformPaths ?? localMatch.platformPaths,
      watchConfig: localMatch.watchConfig,
      watchState: localMatch.watchState,
      messages: remote.messages.length > 0 ? remote.messages : localMatch.messages,
      files: remote.files.length > 0 ? remote.files : localMatch.files,
      approvals: localMatch.approvals.length > 0 ? localMatch.approvals : remote.approvals,
      ptyLines: localMatch.ptyLines.length > 2 ? localMatch.ptyLines : remote.ptyLines,
      plan: remote.plan ?? localMatch.plan ?? null,
      planHistory:
        remote.planHistory && remote.planHistory.length > 0
          ? remote.planHistory
          : localMatch.planHistory ?? [],
      trustedAutoRelease: remote.trustedAutoRelease ?? localMatch.trustedAutoRelease ?? false,
      permissions: remote.permissions ?? localMatch.permissions,
      crossAccess: remote.crossAccess ?? localMatch.crossAccess,
      agentsMdContent: remote.agentsMdContent ?? localMatch.agentsMdContent,
      previewUrl: remote.previewUrl ?? localMatch.previewUrl ?? null,
      gitBranch:
        remote.gitBranch !== 'main'
          ? remote.gitBranch
          : localMatch.gitBranch || remote.gitBranch,
    };
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildProjectFileTree(entries: RustProjectFileEntry[]): ProjectFileNode[] {
  const roots: ProjectFileNode[] = [];
  const dirMap = new Map<string, ProjectFileNode>();

  const ensureDir = (dirPath: string): ProjectFileNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/');
    const name = parts[parts.length - 1] || dirPath;
    const node: ProjectFileNode = {
      path: dirPath,
      name,
      kind: 'dir',
      children: [],
    };
    dirMap.set(dirPath, node);
    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureDir(parentPath);
      parent.children = parent.children || [];
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    return node;
  };

  for (const entry of entries) {
    const norm = entry.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) continue;
    if (entry.kind === 'dir') {
      ensureDir(norm);
    } else {
      const parts = norm.split('/');
      const name = entry.name || parts[parts.length - 1] || norm;
      const node: ProjectFileNode = {
        path: norm,
        name,
        kind: 'file',
        language: inferLanguageFromPath(norm),
        sizeBytes: entry.size_bytes,
      };
      if (parts.length > 1) {
        const parent = ensureDir(parts.slice(0, -1).join('/'));
        parent.children = parent.children || [];
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
  }

  const sortNodes = (nodes: ProjectFileNode[]) => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    for (const node of nodes) {
      if (node.children) sortNodes(node.children);
    }
  };
  sortNodes(roots);
  return roots;
}
