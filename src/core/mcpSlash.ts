import type { McpServerConfig, ReasoningEffort, SlashCommandConfig } from '../types/mwai';

export interface McpToolInfo {
  name: string;
  description: string;
  input_schema?: Record<string, unknown>;
}

export interface McpProbeResult {
  server_id: string;
  ok: boolean;
  server_name: string | null;
  protocol_version: string | null;
  tools: McpToolInfo[];
  error: string | null;
}

export interface McpCallResult {
  ok: boolean;
  output: string;
  is_error: boolean;
}

export type ParsedCustomSlashAction =
  | { kind: 'shell'; command: string; script: string }
  | { kind: 'prompt'; command: string; prompt: string };

export function normalizeSlashCommandName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '-');
  if (!cleaned) return '';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function validateMcpServerDraft(draft: {
  name: string;
  transport: 'http_sse' | 'stdio';
  target: string;
}): string | null {
  if (!draft.name.trim()) return 'Укажите название MCP-сервера';
  const target = draft.target.trim();
  if (!target) return 'Укажите URL или команду запуска';
  if (draft.transport === 'http_sse' && !/^https?:\/\//i.test(target)) {
    return 'Для HTTP/SSE нужен адрес, начинающийся с http:// или https://';
  }
  return null;
}

export function validateSlashCommandDraft(
  draft: { command: string; description: string; script: string },
  existing: SlashCommandConfig[],
): string | null {
  const normalized = normalizeSlashCommandName(draft.command);
  if (!normalized || normalized.length < 2) {
    return 'Введите имя команды, например /check';
  }
  if (!/^\/[a-z0-9_-]+$/i.test(normalized)) {
    return 'Имя команды может содержать только латиницу, цифры, «-» и «_»';
  }
  if (existing.some((c) => c.command.toLowerCase() === normalized)) {
    return `Команда ${normalized} уже существует`;
  }
  if (!draft.script.trim()) {
    return 'Укажите shell-команду (с префиксом sh:) или шаблон промпта';
  }
  return null;
}

export function resolveCustomSlashCommand(
  rawText: string,
  commands: SlashCommandConfig[],
): ParsedCustomSlashAction | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('/')) return null;
  const firstSpace = trimmed.indexOf(' ');
  const cmdName = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  const argText = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();

  const match = commands.find(
    (c) => c.category === 'custom' && c.command.toLowerCase() === cmdName,
  );
  if (!match || !match.script?.trim()) return null;

  const expanded = match.script
    .trim()
    .replace(/\{\{\s*(?:args|input)\s*\}\}/gi, argText);

  if (/^(?:sh|shell|cmd):/i.test(expanded)) {
    const shellCmd = expanded.replace(/^(?:sh|shell|cmd):/i, '').trim();
    return { kind: 'shell', command: match.command, script: shellCmd };
  }

  // Legacy mwai_godot convention: single-line shell commands without spaces-only prompt prose
  if (
    /^(?:cargo|npm|npx|pnpm|yarn|git|python|python3|node|pytest|go|make|powershell|bash|sh)\b/i.test(
      expanded,
    )
  ) {
    return { kind: 'shell', command: match.command, script: expanded };
  }

  const finalPrompt =
    argText && !match.script.includes('{{') ? `${expanded}\n\n${argText}` : expanded;
  return { kind: 'prompt', command: match.command, prompt: finalPrompt };
}

export function parseReasoningEffortArg(raw: string): ReasoningEffort | null {
  const v = raw.trim().toLowerCase();
  if (
    v === 'none' ||
    v === 'minimal' ||
    v === 'low' ||
    v === 'medium' ||
    v === 'high' ||
    v === 'xhigh'
  ) {
    return v;
  }
  return null;
}

export function parseMcpAgentToolName(
  toolName: string,
): { serverId: string; mcpToolName: string } | null {
  if (!toolName.startsWith('mcp::')) return null;
  const rest = toolName.slice('mcp::'.length);
  const idx = rest.indexOf('::');
  if (idx <= 0 || idx === rest.length - 2) return null;
  return {
    serverId: rest.slice(0, idx),
    mcpToolName: rest.slice(idx + 2),
  };
}

export function buildMcpPromptSection(
  servers: McpServerConfig[],
  toolsByServer: Record<string, McpToolInfo[]>,
): string {
  const enabled = servers.filter((s) => s.enabled);
  if (enabled.length === 0) return '';

  const lines: string[] = ['', 'Подключённые MCP-серверы:'];
  for (const srv of enabled) {
    const tools = toolsByServer[srv.id] || [];
    lines.push(`- ${srv.name} (id=${srv.id}, ${srv.transport})`);
    if (srv.learnedNotes?.trim()) {
      lines.push(`  Заметка: ${srv.learnedNotes.trim()}`);
    }
    for (const tool of tools.slice(0, 12)) {
      lines.push(
        `  - mcp::${srv.id}::${tool.name} — ${tool.description || 'MCP инструмент'}`,
      );
    }
  }
  return lines.join('\n');
}

export function simulatePreviewMcpProbe(server: McpServerConfig): McpProbeResult {
  if (server.transport === 'http_sse' && !/^https?:\/\//i.test(server.target.trim())) {
    return {
      server_id: server.id,
      ok: false,
      server_name: null,
      protocol_version: null,
      tools: [],
      error: 'Некорректный URL HTTP/SSE MCP',
    };
  }
  const tools: McpToolInfo[] =
    server.transport === 'http_sse'
      ? [
          {
            name: 'search_docs',
            description: 'Поиск по локальной документации проекта (превью MCP)',
          },
          {
            name: 'fetch_schema',
            description: 'Получить JSON-схему модуля (превью MCP)',
          },
        ]
      : [
          {
            name: 'inspect_tree',
            description: 'Анализ структуры каталога через локальный stdio MCP (превью)',
          },
        ];
  return {
    server_id: server.id,
    ok: true,
    server_name: server.name,
    protocol_version: '2024-11-05',
    tools,
    error: null,
  };
}
