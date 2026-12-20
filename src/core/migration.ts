import type {
  GodotImportReport,
  McpServerConfig,
  ProjectSession,
  ProviderConfig,
  SlashCommandConfig,
} from '../types/mwai';

export interface MigrationResult {
  providers: ProviderConfig[];
  projects: ProjectSession[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  report: GodotImportReport;
}

export function maskSecretKey(rawKey?: string): string | undefined {
  if (!rawKey) return undefined;
  const trimmed = rawKey.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/**
 * Imports supported local settings from a legacy `mwai_godot` JSON configuration
 * while strictly discarding deprecated quest/RPG/sandbox sections.
 */
export function parseMwaiGodotMigration(
  rawJson: string,
  existing: {
    providers: ProviderConfig[];
    projects: ProjectSession[];
    mcpServers: McpServerConfig[];
    slashCommands: SlashCommandConfig[];
  },
): MigrationResult {
  let parsed: Record<string, unknown>;
  try {
    const val = JSON.parse(rawJson);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error('Ожидается JSON-объект настроек mwai_godot.');
    }
    parsed = val as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      err instanceof Error ? `Ошибка разбора JSON: ${err.message}` : 'Некорректный JSON файл.',
    );
  }

  const warnings: string[] = [];
  if ('quest' in parsed || 'sandbox' in parsed || 'map_view' in parsed) {
    warnings.push(
      'Устаревшие игровые разделы (quest / sandbox / map_view) пропущены — в mwai используются режимы Чат и Агент + HTML-демо.',
    );
  }

  const nextProviders = [...existing.providers];
  const nextProjects = [...existing.projects];
  const nextMcp = [...existing.mcpServers];
  const nextSlash = [...existing.slashCommands];

  let providersImported = 0;
  let projectsImported = 0;
  let mcpImported = 0;
  let slashImported = 0;

  const rawVendors = Array.isArray(parsed.vendors)
    ? parsed.vendors
    : Array.isArray(parsed.providers)
      ? parsed.providers
      : [];

  for (const item of rawVendors) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const baseUrl = String(rec.base_url ?? rec.url ?? '').trim();
    const name = String(rec.name ?? '').trim();
    if (!baseUrl || !name) continue;

    const already = nextProviders.some(
      (p) => p.baseUrl.toLowerCase() === baseUrl.toLowerCase() && p.name.toLowerCase() === name.toLowerCase(),
    );
    if (already) continue;

    const isOnline = !/^(https?:\/\/)?(127\.0\.0\.1|localhost|192\.168\.|10\.)/i.test(baseUrl);
    const models = Array.isArray(rec.models)
      ? rec.models.map((m) => String(m)).filter(Boolean)
      : ['default-model'];

    nextProviders.push({
      id: `godot-${Date.now()}-${providersImported}`,
      name,
      baseUrl,
      isOnline,
      allowParallel: !isOnline,
      maxConcurrent: isOnline ? 1 : 4,
      apiKeyMasked: maskSecretKey(typeof rec.api_key === 'string' ? rec.api_key : undefined),
      models,
      favoriteModels: models.slice(0, 1),
      contextLength: Number(rec.context_length) || 32768,
      reasoningEfforts: ['none', 'low', 'medium', 'high'],
      status: 'ok',
      timeoutSec: Number(rec.timeout_sec) || 300,
    });
    providersImported++;
  }

  const rawProjects = Array.isArray(parsed.recent_projects)
    ? parsed.recent_projects
    : Array.isArray(parsed.projects)
      ? parsed.projects
      : [];

  for (const item of rawProjects) {
    const rootPath =
      typeof item === 'string'
        ? item.trim()
        : item && typeof item === 'object'
          ? String((item as Record<string, unknown>).path ?? (item as Record<string, unknown>).root_path ?? '').trim()
          : '';
    if (!rootPath) continue;
    if (nextProjects.some((p) => p.rootPath.toLowerCase() === rootPath.toLowerCase())) continue;

    const normalized = rootPath.replace(/\\/g, '/');
    const folderName = normalized.split('/').filter(Boolean).pop() || 'Imported Project';
    const gitOverride =
      item && typeof item === 'object' && typeof (item as Record<string, unknown>).git_dir === 'string'
        ? String((item as Record<string, unknown>).git_dir)
        : undefined;

    nextProjects.push({
      id: `proj-godot-${Date.now()}-${projectsImported}`,
      name: folderName,
      rootPath,
      gitBranch: 'main',
      gitDirOverride: gitOverride,
      policy: 'auto',
      hasAgentsMd: true,
      agentsFilesCount: 1,
      previewRunning: false,
      previewHtml: '<!doctype html><html><body style="font-family:sans-serif;padding:24px;"><h2>HTML-демо проекта</h2><p>Запустите задачу в режиме Агент для генерации превью в .mwai_preview/.</p></body></html>',
      files: [
        { path: 'README.md', name: 'README.md', kind: 'file', language: 'markdown', sizeBytes: 420, content: `# ${folderName}\n\nИмпортировано из mwai_godot.` },
      ],
      messages: [],
      approvals: [],
      ptyLines: [`$ cd "${rootPath}"`, `✓ Импортирован проект из mwai_godot`],
    });
    projectsImported++;
  }

  const rawMcp = Array.isArray(parsed.mcp_servers) ? parsed.mcp_servers : [];
  for (const item of rawMcp) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = String(rec.name ?? '').trim();
    const target = String(rec.url ?? rec.command ?? '').trim();
    if (!name || !target) continue;
    if (nextMcp.some((m) => m.name.toLowerCase() === name.toLowerCase())) continue;
    nextMcp.push({
      id: `mcp-godot-${Date.now()}-${mcpImported}`,
      name,
      transport: rec.transport === 'stdio' ? 'stdio' : 'http_sse',
      target,
      enabled: rec.enabled !== false,
    });
    mcpImported++;
  }

  const rawSlash = Array.isArray(parsed.slash_commands) ? parsed.slash_commands : [];
  for (const item of rawSlash) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawCmd = String(rec.command ?? '').trim();
    if (!rawCmd) continue;
    const command = rawCmd.startsWith('/') ? rawCmd : `/${rawCmd}`;
    if (nextSlash.some((s) => s.command.toLowerCase() === command.toLowerCase())) continue;
    nextSlash.push({
      command,
      description: String(rec.description ?? 'Импортированная команда mwai_godot'),
      category: 'custom',
      runOnStartup: Boolean(rec.run_on_startup),
      script: typeof rec.script === 'string' ? rec.script : undefined,
    });
    slashImported++;
  }

  return {
    providers: nextProviders,
    projects: nextProjects,
    mcpServers: nextMcp,
    slashCommands: nextSlash,
    report: {
      providersImported,
      projectsImported,
      mcpImported,
      slashImported,
      warnings,
    },
  };
}

export const SAMPLE_MWAI_GODOT_CONFIG = JSON.stringify(
  {
    app_version: '0.8.11',
    vendors: [
      {
        name: 'Local llama-swap Workstation',
        base_url: 'http://127.0.0.1:8085/v1',
        models: ['qwen3-32b-q4', 'gemma-3-27b'],
        context_length: 65536,
      },
      {
        name: 'F5AI Cloud',
        base_url: 'https://api.f5ai.ru/v1',
        api_key: 'sk-f5ai-demo-99887766',
        models: ['claude-sonnet-4', 'gpt-4.1-mini'],
        context_length: 128000,
      },
    ],
    recent_projects: [
      {
        path: 'C:\\Projects\\my-rust-cli',
        git_dir: 'C:\\GitRepos\\my-rust-cli.git',
      },
    ],
    mcp_servers: [
      {
        name: 'Context7 Docs',
        transport: 'http_sse',
        url: 'https://mcp.context7.com/sse',
        enabled: true,
      },
    ],
    slash_commands: [
      {
        command: '/start-llama',
        description: 'Запуск локального llama-swap при старте',
        run_on_startup: true,
        script: 'llama-swap --config config.yaml --listen 127.0.0.1:8080',
      },
    ],
    quest: { enabled: true, last_world: 'Eldoria' },
  },
  null,
  2,
);
