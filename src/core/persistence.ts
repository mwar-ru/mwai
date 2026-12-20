import type {
  AgentPolicy,
  ChatSession,
  MessageItem,
  ProjectFileNode,
  ProjectSession,
} from '../types/mwai';

export interface RustChatMessage {
  id: string;
  role: string;
  content: string;
  thinking: string | null;
  in_context: boolean;
  temporary_context: boolean;
  is_system_trigger: boolean;
  step_number: number | null;
  step_issue_label: string | null;
  created_at: string;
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
  policy: AgentPolicy;
  has_agents_md: boolean;
  preview_running: boolean;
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

function formatDisplayTime(isoOrShort: string): string {
  if (/^\d{2}:\d{2}$/.test(isoOrShort)) return isoOrShort;
  const parsed = Date.parse(isoOrShort);
  if (Number.isNaN(parsed)) return isoOrShort || '';
  return new Date(parsed).toTimeString().slice(0, 5);
}

export function ensureIsoTimestamp(raw?: string): string {
  if (raw && !Number.isNaN(Date.parse(raw))) {
    return new Date(raw).toISOString();
  }
  return new Date().toISOString();
}

export function mapRustChatToUi(rust: RustChatSession): ChatSession {
  const messages: MessageItem[] = (rust.messages ?? []).map((m) => ({
    id: m.id,
    role: m.role === 'user' ? 'user' : 'assistant',
    content: m.content,
    thinking: m.thinking ?? undefined,
    createdAt: formatDisplayTime(m.created_at),
    inContext: Boolean(m.in_context),
    temporaryContext: Boolean(m.temporary_context),
    isSystemTrigger: m.is_system_trigger || undefined,
    stepNumber: m.step_number ?? undefined,
    stepIssueLabel: m.step_issue_label ?? undefined,
  }));

  return {
    id: rust.id,
    title: rust.title,
    autoTitled: Boolean(rust.auto_titled),
    systemPrompt: rust.system_prompt ?? '',
    storageFile: rust.storage_file ?? '',
    updatedAt: formatDisplayTime(rust.updated_at),
    messages,
  };
}

export function mapUiChatToRust(chat: ChatSession): RustChatSession {
  const nowIso = new Date().toISOString();
  const safeStorage =
    chat.storageFile && !chat.storageFile.includes('<AppData>') ? chat.storageFile : '';

  return {
    id: chat.id,
    title: chat.title,
    auto_titled: Boolean(chat.autoTitled),
    system_prompt: chat.systemPrompt ?? '',
    storage_file: safeStorage,
    created_at: ensureIsoTimestamp(undefined),
    updated_at: ensureIsoTimestamp(chat.updatedAt || nowIso),
    messages: chat.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      thinking: m.thinking ?? null,
      in_context: Boolean(m.inContext),
      temporary_context: Boolean(m.temporaryContext),
      is_system_trigger: Boolean(m.isSystemTrigger),
      step_number: typeof m.stepNumber === 'number' ? m.stepNumber : null,
      step_issue_label: m.stepIssueLabel ?? null,
      created_at: ensureIsoTimestamp(m.createdAt || nowIso),
    })),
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
  return {
    id: rust.id,
    name: rust.name,
    rootPath: rust.root_path,
    gitBranch: 'main',
    gitDirOverride: rust.git_dir_override ?? undefined,
    policy: rust.policy || 'auto',
    hasAgentsMd: Boolean(rust.has_agents_md),
    agentsFilesCount: rust.has_agents_md ? 1 : 0,
    previewRunning: Boolean(rust.preview_running),
    previewHtml: `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0;"><h2>${escapeHtml(rust.name)}</h2><p>HTML-демо (.mwai_preview/) готово к запуску.</p></body></html>`,
    files: [],
    messages: [],
    approvals: [],
    ptyLines: [`$ cd "${rust.root_path}"`, 'Подключена реальная папка проекта (Tauri)'],
  };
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
