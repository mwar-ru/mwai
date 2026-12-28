import type {
  AgentPolicy,
  LocalShellToolMode,
  McpServerConfig,
  ProjectAccessPermissions,
  ReasoningEffort,
  SlashCommandAgentAccess,
  SlashCommandConfig,
} from '../types/mwai';
import { isForbiddenRepoDeletionCommand } from './projectPermissions';
import { assessShellCommand, isCatastrophicShellCommand } from './shellGuard';
import { formatMcpRulesForPrompt, isMcpAutoLearnEnabled } from './mcpRules';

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

export interface CustomCommandExample {
  id: string;
  label: string;
  command: string;
  description: string;
  kind: 'shell' | 'prompt';
  agentAccessMode: SlashCommandAgentAccess;
  scriptBody: string;
  usageHint: string;
}

export const BUILTIN_CUSTOM_COMMAND_EXAMPLES: CustomCommandExample[] = [
  {
    id: 'ext-read-ps',
    label: 'Чтение папки (PowerShell)',
    command: '/ext-read',
    description:
      'Чтение файлов из внешней папки C:\\Example\\SharedDocs (без аргументов — список относительных путей, с аргументом — относительный или абсолютный путь внутри папки)',
    kind: 'shell',
    agentAccessMode: 'always',
    usageHint: 'После вставки замените C:\\Example\\SharedDocs на свою папку. Проверка: /ext-read и /ext-read docs\\notes.txt',
    scriptBody: [
      "$root = [System.IO.Path]::GetFullPath('C:\\Example\\SharedDocs').TrimEnd('\\')",
      "$arg = ({{args_ps}}).Trim().Trim('\"').Trim(\"'\")",
      "if (-not (Test-Path -LiteralPath $root -PathType Container)) { Write-Error \"Папка не найдена: $root\"; exit 1 }",
      "if (-not $arg) {",
      "  Get-ChildItem -LiteralPath $root -File -Recurse | ForEach-Object { $_.FullName.Substring($root.Length + 1) }",
      "  exit 0",
      "}",
      "$target = if ([System.IO.Path]::IsPathRooted($arg)) { $arg } else { Join-Path $root $arg }",
      "$full = [System.IO.Path]::GetFullPath($target).TrimEnd('\\')",
      "$prefix = $root + '\\'",
      "if (-not $full.Equals($root, [System.StringComparison]::OrdinalIgnoreCase) -and -not $full.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {",
      "  Write-Error \"Доступ запрещён: путь вне $root\"; exit 1",
      "}",
      "if (Test-Path -LiteralPath $full -PathType Container) {",
      "  Get-ChildItem -LiteralPath $full -File -Recurse | ForEach-Object { $_.FullName.Substring($root.Length + 1) }",
      "  exit 0",
      "}",
      "if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { Write-Error \"Файл не найден: $full\"; exit 1 }",
      "Get-Content -LiteralPath $full -Raw -Encoding UTF8",
    ].join('\n'),
  },
  {
    id: 'ext-read-sh',
    label: 'Чтение папки (Bash / sh)',
    command: '/ext-read-sh',
    description:
      'Чтение файлов из внешней папки /path/to/shared (без аргументов — список относительных путей, с аргументом — относительный или абсолютный путь внутри папки)',
    kind: 'shell',
    agentAccessMode: 'always',
    usageHint: 'После вставки замените /path/to/shared на свою папку. Проверка: /ext-read-sh и /ext-read-sh docs/notes.txt',
    scriptBody: [
      "ROOT=\"$(cd '/path/to/shared' 2>/dev/null && pwd -P)\" || { echo \"Папка не найдена: /path/to/shared\" >&2; exit 1; }",
      "ARG={{args_sh}}",
      "ARG=\"${ARG#\\\"}\"",
      "ARG=\"${ARG%\\\"}\"",
      "if [ -z \"$ARG\" ]; then",
      "  (cd \"$ROOT\" && find . -type f | sed 's|^\\./||' | sort)",
      "  exit 0",
      "fi",
      "case \"$ARG\" in",
      "  /*) TARGET=\"$ARG\" ;;",
      "  *) TARGET=\"$ROOT/$ARG\" ;;",
      "esac",
      "FULL=\"$(realpath -m \"$TARGET\" 2>/dev/null || printf '%s' \"$TARGET\")\"",
      "case \"$FULL\" in",
      "  \"$ROOT\"|\"$ROOT\"/*) ;;",
      "  *) echo \"Доступ запрещён: путь вне $ROOT\" >&2; exit 1 ;;",
      "esac",
      "if [ -d \"$FULL\" ]; then",
      "  (cd \"$ROOT\" && find \"$FULL\" -type f | sed \"s|^$ROOT/||\" | sort)",
      "elif [ -f \"$FULL\" ]; then",
      "  cat \"$FULL\"",
      "else",
      "  echo \"Файл не найден: $FULL\" >&2; exit 1",
      "fi",
    ].join('\n'),
  },
];

export function pickCustomCommandExampleForPlatform(
  platform?: string | null,
  userAgent?: string | null,
): CustomCommandExample {
  const norm = (platform ?? '').trim().toLowerCase();
  const isWindows =
    norm === 'windows' ||
    ((!norm || norm === 'web') && /win/i.test(userAgent ?? ''));
  const targetId = isWindows ? 'ext-read-ps' : 'ext-read-sh';
  return (
    BUILTIN_CUSTOM_COMMAND_EXAMPLES.find((ex) => ex.id === targetId) ??
    BUILTIN_CUSTOM_COMMAND_EXAMPLES[1]
  );
}

export function escapePowerShellSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function escapePosixSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function slashCommandHasArgsPlaceholder(script?: string | null): boolean {
  if (!script) return false;
  return /\{\{\s*(?:args|input|args_ps|args_sh)\s*\}\}/i.test(script);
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
    .replace(/\{\{\s*args_ps\s*\}\}/gi, () => escapePowerShellSingleQuoted(argText))
    .replace(/\{\{\s*args_sh\s*\}\}/gi, () => escapePosixSingleQuoted(argText))
    .replace(/\{\{\s*(?:args|input)\s*\}\}/gi, () => argText);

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

    const rulesText = (srv.rules ?? [])
      .filter((r) => r.enabled)
      .map((r) => `${r.title} ${r.content} ${r.toolName ?? ''}`)
      .join(' ');
    const noteTokens = `${srv.learnedNotes || ''} ${rulesText}`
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
  options?: { includeCallFormat?: boolean; allowRuleLearning?: boolean },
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
  let anyAutoLearn = false;
  for (const srv of enabled) {
    const tools = toolsByServer[srv.id] || [];
    const authLabel = srv.authToken?.trim() ? ', auth: Bearer' : '';
    const autoLearnEnabled = isMcpAutoLearnEnabled(srv);
    if (autoLearnEnabled) anyAutoLearn = true;
    lines.push(
      `- ${srv.name} (id=${srv.id}, ${srv.transport}${authLabel}${autoLearnEnabled ? '' : ', дообучение отключено'})`,
    );
    if (srv.learnedNotes?.trim()) {
      lines.push(`  Базовое описание: ${srv.learnedNotes.trim()}`);
    }
    const rulesBlock = formatMcpRulesForPrompt(srv);
    if (rulesBlock) {
      lines.push('  Правила работы и источники правды (обязательно соблюдай):');
      lines.push(rulesBlock);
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
  if (options?.allowRuleLearning && anyAutoLearn) {
    lines.push('');
    lines.push(
      'Дообучение по конкретным MCP (фиксируй проверенные источники правды, рабочие приёмы, ошибки/ограничения и замечания пользователя для конкретного MCP-сервера):',
    );
    lines.push(
      '- mcp_rule_upsert: {"server": "id или имя MCP", "rule_id": "опц. id существующего правила для обновления", "kind": "truth|practice|workflow|avoid", "title": "краткий заголовок", "content": "точное переиспользуемое правило", "tool": "опц. имя MCP-инструмента"} — добавить новое или обновить существующее правило для MCP',
    );
    lines.push(
      '- mcp_rule_delete: {"server": "id или имя MCP", "rule_id": "id правила"} — удалить устаревшее или опровергнутое правило MCP',
    );
  }
  return lines.join('\n');
}

export function resolveSlashCommandAgentAccess(
  cmd?: Pick<SlashCommandConfig, 'agentAvailable' | 'agentAccessMode'> | null,
): SlashCommandAgentAccess {
  if (!cmd) return 'off';
  const mode = cmd.agentAccessMode;
  if (mode === 'off' || mode === 'ask' || mode === 'always') {
    return mode;
  }
  return cmd.agentAvailable ? 'always' : 'off';
}

export function buildCustomCommandsPromptSection(
  commands: SlashCommandConfig[],
): string {
  const alwaysLines: string[] = [];
  const askLines: string[] = [];

  for (const cmd of commands) {
    if (cmd.category !== 'custom' || !cmd.script?.trim()) continue;
    const access = resolveSlashCommandAgentAccess(cmd);
    if (access === 'off') continue;
    const resolved = resolveCustomSlashCommand(cmd.command, commands);
    if (!resolved) continue;

    if (resolved.kind === 'prompt') {
      const target = access === 'always' ? alwaysLines : askLines;
      target.push(
        `- ${cmd.command} (шаблон): ${cmd.description} — инструкция: ${resolved.prompt.slice(0, 160)}`,
      );
      continue;
    }

    const hasArgs = slashCommandHasArgsPlaceholder(cmd.script);
    const argsCallHint = hasArgs
      ? `{"command": "${cmd.command}", "args": "опц. аргумент (или пустая строка)"}`
      : `{"command": "${cmd.command}"}`;

    if (access === 'always') {
      alwaysLines.push(
        `- ${cmd.command} (инструмент${hasArgs ? ', поддерживает args' : ''}): ${cmd.description} — вызывай через project_run_slash_command: ${argsCallHint} (доступен всегда, даже если команды shell отключены)`,
      );
    } else {
      askLines.push(
        `- ${cmd.command} (shell с разрешения${hasArgs ? ', поддерживает args' : ''}): ${cmd.description} — вызывай через project_run_slash_command: ${argsCallHint} (подчиняется настройке команд shell и правам проекта)`,
      );
    }
  }

  const sections: string[] = [];
  if (alwaysLines.length > 0) {
    sections.push(
      [
        'Пользовательские команды-инструменты (доступны агенту ВСЕГДА, даже если общие команды shell отключены):',
        ...alwaysLines,
      ].join('\n'),
    );
  }
  if (askLines.length > 0) {
    sections.push(
      [
        'Пользовательские shell-команды (требуют разрешения — приравниваются к командам shell и подчиняются их настройке):',
        ...askLines,
      ].join('\n'),
    );
  }
  return sections.join('\n\n');
}

export type AgentSlashCommandEvaluation =
  | {
      decision: 'allow_prompt';
      command: string;
      prompt: string;
      accessMode: SlashCommandAgentAccess;
    }
  | {
      decision: 'allow_shell';
      command: string;
      script: string;
      accessMode: SlashCommandAgentAccess;
      title: string;
      reason: string;
    }
  | {
      decision: 'approval';
      command: string;
      script: string;
      accessMode: SlashCommandAgentAccess;
      severity: 'amber' | 'danger';
      title: string;
      reason: string;
    }
  | {
      decision: 'block';
      command: string;
      title: string;
      reason: string;
      workaroundHint?: string;
    };

export function evaluateAgentSlashCommand(params: {
  rawCommand: string;
  rawArgs?: string;
  commands: SlashCommandConfig[];
  policy: AgentPolicy;
  localShellToolMode: LocalShellToolMode;
  permissions?: ProjectAccessPermissions;
  readOnlyCrossProject?: boolean;
}): AgentSlashCommandEvaluation {
  const cmdName = normalizeSlashCommandName(params.rawCommand.split(/\s+/)[0] || '');
  if (!cmdName) {
    return {
      decision: 'block',
      command: '',
      title: 'Не указано имя команды',
      reason: 'Укажите пользовательскую /-команду в поле "command".',
    };
  }
  const cmd = params.commands.find(
    (c) => c.category === 'custom' && c.command.toLowerCase() === cmdName,
  );
  if (!cmd) {
    return {
      decision: 'block',
      command: cmdName,
      title: `Команда ${cmdName} не найдена`,
      reason: `Пользовательская команда ${cmdName} не добавлена в «Настройки → Инструменты → Слэш-команды».`,
    };
  }

  const accessMode = resolveSlashCommandAgentAccess(cmd);
  if (accessMode === 'off') {
    return {
      decision: 'block',
      command: cmd.command,
      title: `Команда ${cmd.command} недоступна агенту`,
      reason: `Для команды ${cmd.command} выбран режим «Только вручную».`,
    };
  }

  const argsSuffix = params.rawArgs?.trim() ? ` ${params.rawArgs.trim()}` : '';
  const resolved = resolveCustomSlashCommand(`${cmd.command}${argsSuffix}`, params.commands);
  if (!resolved) {
    return {
      decision: 'block',
      command: cmd.command,
      title: `Команда ${cmd.command} пуста`,
      reason: `У команды ${cmd.command} не задан скрипт или шаблон промпта.`,
    };
  }

  if (resolved.kind === 'prompt') {
    return {
      decision: 'allow_prompt',
      command: cmd.command,
      prompt: resolved.prompt,
      accessMode,
    };
  }

  if (params.policy === 'plan' || params.policy === 'watch') {
    const modeName = params.policy === 'watch' ? 'Watch (Слежение)' : 'Plan';
    return {
      decision: 'block',
      command: cmd.command,
      title: `Заблокировано политикой ${modeName}`,
      reason: `Режим ${modeName} (только чтение) запрещает выполнение команд агентом.`,
    };
  }

  if (params.readOnlyCrossProject) {
    return {
      decision: 'block',
      command: cmd.command,
      title: 'Выполнение в чужом проекте запрещено',
      reason: 'Для целевого проекта разрешён только read-only доступ.',
    };
  }

  if (isForbiddenRepoDeletionCommand(resolved.script)) {
    return {
      decision: 'block',
      command: cmd.command,
      title: 'Удаление репозитория запрещено',
      reason: 'Удаление GitHub/Git-репозиториев жёстко запрещено политикой безопасности mwai.',
    };
  }

  const catastrophic = isCatastrophicShellCommand(resolved.script);
  if (catastrophic) {
    return {
      decision: 'approval',
      command: cmd.command,
      script: resolved.script,
      accessMode,
      severity: 'danger',
      title: `RepoBoundaryLock: опасная команда (${cmd.command})`,
      reason: catastrophic.reason,
    };
  }

  // Always-available custom command acts as a dedicated built-in tool even when global shell is 'off'
  if (accessMode === 'always') {
    return {
      decision: 'allow_shell',
      command: cmd.command,
      script: resolved.script,
      accessMode,
      title: `Инструмент ${cmd.command}`,
      reason: 'Команда отмечена как «Всегда (инструмент)» и доступна агенту независимо от режима shell.',
    };
  }

  // 'ask' mode treats the custom command as equivalent to a shell command
  const assessment = assessShellCommand(resolved.script, {
    policy: params.policy,
    allowLocalShellTool: params.localShellToolMode !== 'off',
    localShellToolMode: params.localShellToolMode,
    source: 'agent',
    permissions: params.permissions,
  });

  if (assessment.decision === 'block') {
    return {
      decision: 'block',
      command: cmd.command,
      title: `${cmd.command}: ${assessment.title}`,
      reason: assessment.reason,
      workaroundHint: assessment.workaroundHint,
    };
  }

  if (assessment.decision === 'approval') {
    return {
      decision: 'approval',
      command: cmd.command,
      script: resolved.script,
      accessMode,
      severity: assessment.severity,
      title: `${cmd.command}: ${assessment.title}`,
      reason: assessment.reason,
    };
  }

  return {
    decision: 'allow_shell',
    command: cmd.command,
    script: resolved.script,
    accessMode,
    title: `${cmd.command}: ${assessment.title}`,
    reason: assessment.reason,
  };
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
