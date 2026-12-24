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
  | {
      kind: 'shell';
      command: string;
      script: string;
      executionMode?: 'background' | 'terminal';
    }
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
  ignoreCommand?: string,
): string | null {
  const normalized = normalizeSlashCommandName(draft.command);
  if (!normalized || normalized.length < 2) {
    return 'Введите имя команды, например /check';
  }
  if (!/^\/[a-z0-9_-]+$/i.test(normalized)) {
    return 'Имя команды может содержать только латиницу, цифры, «-» и «_»';
  }
  const ignoreLower = ignoreCommand?.trim().toLowerCase();
  if (
    existing.some((c) => {
      const lower = c.command.toLowerCase();
      return lower === normalized && lower !== ignoreLower;
    })
  ) {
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
    return {
      kind: 'shell',
      command: match.command,
      script: shellCmd,
      executionMode: match.executionMode === 'terminal' ? 'terminal' : 'background',
    };
  }

  // Legacy mwai_godot convention: shell commands without explicit sh: prefix
  if (
    /^(?:cargo|npm|npx|pnpm|yarn|git|python|python3|node|pytest|go|make|powershell|bash|sh)\b/i.test(
      expanded,
    )
  ) {
    return {
      kind: 'shell',
      command: match.command,
      script: expanded,
      executionMode: match.executionMode === 'terminal' ? 'terminal' : 'background',
    };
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
  knownServerIds?: readonly string[],
): { serverId: string; mcpToolName: string } | null {
  const clean = toolName.trim();
  if (clean.startsWith('mcp::')) {
    const rest = clean.slice('mcp::'.length);
    const idx = rest.indexOf('::');
    if (idx <= 0 || idx === rest.length - 2) return null;
    return {
      serverId: rest.slice(0, idx),
      mcpToolName: rest.slice(idx + 2),
    };
  }
  const sep = clean.indexOf('::');
  if (sep > 0 && sep < clean.length - 2) {
    const serverId = clean.slice(0, sep);
    const mcpToolName = clean.slice(sep + 2);
    if (!mcpToolName.includes('::')) {
      const isKnown = knownServerIds?.includes(serverId) ?? false;
      if (isKnown || /^mcp-/i.test(serverId)) {
        return { serverId, mcpToolName };
      }
    }
  }
  return null;
}

export interface McpExampleInfo {
  isExample: boolean;
  purpose: string;
  requirement: string;
}

export function getMcpExampleInfo(server: McpServerConfig): McpExampleInfo | null {
  const id = server.id.toLowerCase();
  const target = server.target.toLowerCase();
  if (
    id === 'mcp-1' ||
    id === 'mcp-docs' ||
    target.includes('127.0.0.1:8787')
  ) {
    return {
      isExample: true,
      purpose: 'Пример внешнего HTTP/SSE сервера поиска по локальной документации.',
      requirement: 'Не встроен в mwai: должен быть запущен отдельно на порту 8787 (или измените адрес/удалите запись).',
    };
  }
  if (
    id === 'mcp-2' ||
    id === 'mcp-fs' ||
    target.includes('@modelcontextprotocol/server-filesystem')
  ) {
    return {
      isExample: true,
      purpose: 'Пример внешнего stdio MCP-сервера для анализа файловой системы проекта.',
      requirement: 'Не встроен в mwai: работает только на ПК и требует установленный Node.js (npx) в PATH.',
    };
  }
  return null;
}

function formatMcpToolParamsHint(schema?: Record<string, unknown>): string {
  if (!schema || typeof schema !== 'object') return '{}';
  const props = schema.properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) return '{}';
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.map((r) => String(r)) : [],
  );
  const entries = Object.entries(props as Record<string, unknown>).slice(0, 8);
  if (entries.length === 0) return '{}';
  const parts = entries.map(([key, val]) => {
    const rec = val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
    const typeLabel = typeof rec.type === 'string' ? rec.type : 'any';
    return `${key}${required.has(key) ? '*' : ''}: ${typeLabel}`;
  });
  return `{ ${parts.join(', ')} }`;
}

export function queryLikelyTargetsMcp(
  query: string,
  servers: McpServerConfig[],
  toolsByServer: Record<string, McpToolInfo[]>,
): boolean {
  const qLower = query.trim().toLowerCase();
  if (!qLower) return false;
  const enabled = servers.filter((s) => s.enabled);
  if (enabled.length === 0) return false;

  const personalTaskHints = [
    'моя задача',
    'мои задачи',
    'последняя задача',
    'в тасках',
    'в задачах',
    'таск-трекер',
    'таск-менеджер',
    'tasky',
    'тикет',
    'доск',
    'спринт',
    'бэклог',
    'backlog',
    'my task',
    'last task',
    'our tasks',
    'команды',
    'организац',
  ];
  if (personalTaskHints.some((h) => qLower.includes(h))) {
    return true;
  }

  for (const srv of enabled) {
    const nameLower = srv.name.trim().toLowerCase();
    if (nameLower.length >= 3 && qLower.includes(nameLower)) return true;

    const noteTokens = (srv.learnedNotes || '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}_-]+/u)
      .filter((t) => t.length >= 5);
    let matches = 0;
    for (const tok of noteTokens) {
      const stem = tok.slice(0, Math.min(tok.length, 5));
      if (stem.length >= 4 && qLower.includes(stem)) {
        matches += 1;
        if (matches >= 2) return true;
      }
    }

    const tools = toolsByServer[srv.id] || [];
    for (const tool of tools) {
      const tLower = tool.name.toLowerCase().replace(/_/g, ' ');
      if (tLower.length >= 5 && qLower.includes(tLower)) return true;
    }
  }
  return false;
}

export function buildMcpPromptSection(
  servers: McpServerConfig[],
  toolsByServer: Record<string, McpToolInfo[]>,
  options?: { includeCallFormat?: boolean },
): string {
  const enabled = servers.filter((s) => s.enabled);
  if (enabled.length === 0) return '';

  const lines: string[] = [
    'Подключённые MCP-серверы (обязательно используй их, если вопрос касается описанных ниже данных/сервисов — НЕ утверждай, что у тебя нет доступа, и НЕ подменяй их веб-поиском!):',
  ];
  if (options?.includeCallFormat) {
    lines.push(
      'Формат вызова инструмента: <tool_call>{"name": "ИМЯ_ИНСТРУМЕНТА", "args": {...}}</tool_call>',
    );
  }
  for (const srv of enabled) {
    const tools = toolsByServer[srv.id] || [];
    const authLabel = srv.authToken?.trim() ? ', auth: Bearer' : '';
    lines.push(`- ${srv.name} (id=${srv.id}, ${srv.transport}${authLabel})`);
    if (srv.learnedNotes?.trim()) {
      lines.push(`  Описание и правила использования: ${srv.learnedNotes.trim()}`);
    }
    if (tools.length === 0) {
      lines.push('  (Инструменты ещё не загружены или сервер не ответил на tools/list.)');
    } else {
      for (const tool of tools.slice(0, 24)) {
        const paramsHint = formatMcpToolParamsHint(tool.input_schema);
        lines.push(
          `  - mcp::${srv.id}::${tool.name} ${paramsHint} — ${tool.description || 'MCP инструмент'}`,
        );
      }
    }
  }
  return lines.join('\n');
}

export function buildCustomCommandsPromptSection(
  commands: SlashCommandConfig[],
): string {
  const available = commands.filter(
    (c) => c.category === 'custom' && c.agentAvailable && c.script?.trim(),
  );
  if (available.length === 0) return '';

  const lines: string[] = ['Пользовательские команды, доступные агенту:'];
  for (const cmd of available) {
    const resolved = resolveCustomSlashCommand(cmd.command, commands);
    if (!resolved) continue;
    if (resolved.kind === 'shell') {
      lines.push(
        `- ${cmd.command} (shell): ${cmd.description} — выполняй через project_run_command: \`${resolved.script}\``,
      );
    } else {
      lines.push(
        `- ${cmd.command} (шаблон): ${cmd.description} — инструкция: ${resolved.prompt.slice(0, 160)}`,
      );
    }
  }
  return lines.length > 1 ? lines.join('\n') : '';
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
            description: 'Поиск по локальной документации и спецификациям проекта (превью MCP)',
            input_schema: {
              type: 'object',
              properties: {
                query: { type: 'string', description: 'Поисковый запрос на русском или английском' },
                limit: { type: 'integer', description: 'Максимум результатов (по умолчанию 5)' },
                section: { type: 'string', description: 'Необязательный фильтр по разделу' },
              },
              required: ['query'],
            },
          },
          {
            name: 'fetch_schema',
            description: 'Получить JSON-схему модуля или API-контракта (превью MCP)',
            input_schema: {
              type: 'object',
              properties: {
                module: { type: 'string', description: 'Имя модуля, например auth или billing' },
                includeExamples: { type: 'boolean', description: 'Включить примеры запросов' },
              },
              required: ['module'],
            },
          },
        ]
      : [
          {
            name: 'inspect_tree',
            description: 'Анализ структуры каталога через локальный stdio MCP (превью)',
            input_schema: {
              type: 'object',
              properties: {
                path: { type: 'string', description: 'Путь к директории относительно корня' },
                maxDepth: { type: 'integer', description: 'Глубина обхода каталогов' },
              },
              required: ['path'],
            },
          },
          {
            name: 'read_multiple_files',
            description: 'Пакетное чтение нескольких файлов за один вызов',
            input_schema: {
              type: 'object',
              properties: {
                paths: { type: 'array', description: 'Список путей к файлам' },
              },
              required: ['paths'],
            },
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
