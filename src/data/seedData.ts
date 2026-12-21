import type {
  ChatSession,
  McpServerConfig,
  ProjectSession,
  ProviderConfig,
  SettingsState,
  SlashCommandConfig,
  SystemLogEntry,
} from '../types/mwai';

export const SEED_PROVIDERS: ProviderConfig[] = [
  {
    id: 'pollinations',
    name: 'Pollinations AI (Free)',
    baseUrl: 'https://text.pollinations.ai/openai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['openai-fast', 'openai', 'mistral', 'deepseek'],
    favoriteModels: ['openai-fast'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'low', 'medium'],
    status: 'ok',
    timeoutSec: 180,
  },
  {
    id: 'llama-swap',
    name: 'llama-swap (Local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['qwen3-coder-30b-a3b', 'deepseek-r1-distill-32b', 'gemma-3-27b-it'],
    favoriteModels: ['qwen3-coder-30b-a3b'],
    contextLength: 65536,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 600,
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    isOnline: false,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['qwen2.5-coder:14b', 'llama3.3:70b'],
    favoriteModels: ['qwen2.5-coder:14b'],
    contextLength: 32768,
    reasoningEfforts: ['none', 'medium'],
    status: 'ok',
    timeoutSec: 480,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (1 слот)',
    baseUrl: 'https://openrouter.ai/api/v1',
    isOnline: true,
    allowParallel: false,
    maxConcurrent: 1,
    models: ['anthropic/claude-sonnet-4', 'openai/gpt-4.1', 'google/gemini-2.5-pro'],
    favoriteModels: ['anthropic/claude-sonnet-4'],
    contextLength: 200000,
    reasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 300,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 4,
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    favoriteModels: ['gemini-2.5-pro'],
    contextLength: 1048576,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 300,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['gpt-4.1', 'o3-mini'],
    favoriteModels: [],
    contextLength: 128000,
    reasoningEfforts: ['low', 'medium', 'high'],
    status: 'ok',
    timeoutSec: 300,
  },
];

export const SEED_CHATS: ChatSession[] = [
  {
    id: 'chat-arch',
    title: 'Архитектура параллельных запросов mwai',
    autoTitled: false,
    systemPrompt:
      'Отвечай лаконично и структурно на русском языке. Приводи таблицы сравнения и фрагменты Rust/TypeScript.',
    storageFile: '<AppData>/mwai/chats/chat-arch.json',
    updatedAt: '09:42',
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        content: 'Сравни локальный и облачный режимы параллельных запросов в mwai и покажи diff для `ConcurrencyManager`.',
        createdAt: '09:40',
        inContext: true,
        temporaryContext: false,
      },
      {
        id: 'msg-2',
        role: 'assistant',
        model: 'qwen3-coder-30b-a3b',
        providerId: 'llama-swap',
        createdAt: '09:41',
        tokensUsed: 642,
        tokPerSec: 68.4,
        usage: {
          inputTokens: 214,
          outputTokens: 312,
          reasoningTokens: 116,
          cachedInputTokens: 64,
          totalTokens: 642,
          prefillMs: 310,
          prefillTokPerSec: 690.3,
          generationMs: 6257,
          tokPerSec: 68.4,
          totalDurationMs: 6567,
          finishReason: 'stop',
          providerName: 'llama-swap (Local)',
          modelId: 'qwen3-coder-30b-a3b',
        },
        inContext: true,
        temporaryContext: false,
        thinking:
          'Сравню поведение локальных серверов (llama-swap / Ollama) и облачных провайдеров с ограничением 1 одновременного запроса. Нужно подчеркнуть, что переключение чатов и проектов всегда неблокирующее.',
        content: `### Политика параллельности провайдеров

Локальные провайдеры (\`llama-swap\`, \`Ollama\`) по умолчанию разрешают параллельные запросы между чатами и проектами. Если у провайдера снята галочка параллельности (\`max_concurrent = 1\`), блокируются **только модели этого провайдера** на время активного стрима.

| Провайдер | Тип | Параллельность по умолчанию | Поведение при 2-м запросе |
| --- | --- | --- | --- |
| llama-swap (Local) | Локальный | Разрешена (до 4 слотов) | Свободный запуск в другом чате или проекте |
| Ollama (Local) | Локальный | Разрешена (до 3 слотов) | Очередь на стороне локального сервера |
| OpenRouter (1 слот) | Облачный | Запрещена (1 слот) | Мягкая блокировка только моделей OpenRouter |

\`\`\`diff src-tauri/src/llm/concurrency.rs
@@ -18,6 +18,9 @@
-    pub fn can_acquire(&self, provider: &ProviderConfig) -> bool {
-        self.active.is_empty()
+    pub fn can_acquire(&self, provider: &ProviderConfig) -> Result<(), String> {
+        let current = self.active_for_provider(&provider.id);
+        let limit = if !provider.allow_parallel { 1 } else { provider.max_concurrent.max(1) };
+        if current >= limit { return Err("Provider busy".into()); }
+        Ok(())
     }
\`\`\`

\`\`\`typescript
const canStartParallel = (provider: ProviderConfig, activeCount: number): boolean =>
  provider.allowParallel ? activeCount < Math.max(1, provider.maxConcurrent) : activeCount === 0;
\`\`\`

Подробная документация Tauri v2 доступна на [tauri.app](https://v2.tauri.app/).`,
      },
    ],
  },
  {
    id: 'chat-keepawake',
    title: 'Desktop Keep-Awake и Android',
    autoTitled: true,
    systemPrompt: '',
    storageFile: '<AppData>/mwai/chats/chat-keepawake.json',
    updatedAt: '08:15',
    messages: [
      {
        id: 'msg-3',
        role: 'user',
        content: 'Как устроена блокировка сна на Windows/Linux без влияния на Android?',
        createdAt: '08:14',
        inContext: true,
        temporaryContext: false,
      },
      {
        id: 'msg-4',
        role: 'assistant',
        model: 'gemini-2.5-pro',
        providerId: 'gemini',
        createdAt: '08:15',
        tokensUsed: 318,
        tokPerSec: 94.2,
        usage: {
          inputTokens: 128,
          outputTokens: 190,
          totalTokens: 318,
          prefillMs: 420,
          prefillTokPerSec: 304.8,
          generationMs: 2017,
          tokPerSec: 94.2,
          totalDurationMs: 2437,
          finishReason: 'stop',
          providerName: 'Google Gemini',
          modelId: 'gemini-2.5-pro',
        },
        inContext: true,
        temporaryContext: false,
        content:
          'В `src-tauri/Cargo.toml` зависимость `keepawake` подключена строго под `[target.\'cfg(not(target_os = "android"))\'.dependencies]`. Когда число активных запросов в `ConcurrencyManager` > 0 и включена настройка **Не выключать экран на ПК**, Rust удерживает системный wake-lock и автоматически освобождает его сразу после завершения последней генерации.',
      },
    ],
  },
];

export const SEED_PROJECTS: ProjectSession[] = [
  {
    id: 'proj-mwai',
    name: 'mwai',
    rootPath: 'C:\\Projects\\mwai',
    gitBranch: 'main',
    gitDirOverride: 'C:\\GitRepos\\mwai.git',
    policy: 'auto',
    hasAgentsMd: true,
    agentsFilesCount: 2,
    previewRunning: true,
    previewHtml: `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; padding: 24px; }
  .card { border: 1px solid #1e293b; background: #111827; border-radius: 10px; padding: 18px; max-width: 520px; }
  h2 { margin: 0 0 8px; font-size: 16px; color: #38bdf8; }
  p { margin: 0 0 12px; font-size: 13px; color: #94a3b8; line-height: 1.5; }
  code { background: #1e293b; padding: 2px 6px; border-radius: 4px; font-size: 12px; color: #f8fafc; }
</style>
</head>
<body>
  <div class="card">
    <h2>.mwai_preview/ — Live HTML Demo</h2>
    <p>Встроенный локальный HTTP-сервер (<code>127.0.0.1</code>) с live-reload. Папка автоматически исключена через <code>.gitignore</code>.</p>
    <p>Активный проект: <code>mwai</code> · Ветка: <code>main</code></p>
  </div>
</body>
</html>`,
    files: [
      {
        path: 'src-tauri',
        name: 'src-tauri',
        kind: 'dir',
        children: [
          {
            path: 'src-tauri/Cargo.toml',
            name: 'Cargo.toml',
            kind: 'file',
            language: 'toml',
            sizeBytes: 1120,
            content: `[package]\nname = "mwai"\nversion = "0.1.0"\nedition = "2021"\n\n[target.'cfg(not(target_os = "android"))'.dependencies]\nportable-pty = "0.8"\nkeepawake = "0.5"`,
          },
          {
            path: 'src-tauri/tauri.conf.json',
            name: 'tauri.conf.json',
            kind: 'file',
            language: 'json',
            sizeBytes: 640,
            content: `{\n  "productName": "mwai",\n  "version": "0.1.0",\n  "identifier": "mwar.ru.mwai"\n}`,
          },
          {
            path: 'src-tauri/src/llm/concurrency.rs',
            name: 'concurrency.rs',
            kind: 'file',
            language: 'rust',
            sizeBytes: 1840,
            content: `pub fn can_acquire(&self, provider: &ProviderConfig) -> Result<(), String> {\n    let current = self.active_for_provider(&provider.id);\n    let limit = if !provider.allow_parallel { 1 } else { provider.max_concurrent.max(1) };\n    if current >= limit { return Err("Provider busy".into()); }\n    Ok(())\n}`,
          },
        ],
      },
      {
        path: 'src',
        name: 'src',
        kind: 'dir',
        children: [
          {
            path: 'src/App.tsx',
            name: 'App.tsx',
            kind: 'file',
            language: 'tsx',
            sizeBytes: 5400,
            content: `// React 19 UI shell consuming unified Transport (Tauri invoke / Remote WS)`,
          },
        ],
      },
      {
        path: '.github/workflows/release.yml',
        name: '.github/workflows/release.yml',
        kind: 'file',
        language: 'yaml',
        sizeBytes: 4210,
        content: `name: Release mwai\non:\n  push:\n    tags:\n      - 'v*'`,
      },
      {
        path: 'AGENTS.md',
        name: 'AGENTS.md',
        kind: 'file',
        language: 'markdown',
        sizeBytes: 14800,
        content: `# AGENTS.md (локально, в .gitignore)\nАрхитектура Rust + Tauri v2 + React 19 + TS`,
      },
    ],
    messages: [
      {
        id: 'ag-1',
        role: 'user',
        content: 'Проверь `tauri.conf.json` и убедись, что `identifier` соответствует `mwar.ru.mwai`, а `.mwai_preview/` добавлен в `.gitignore`.',
        createdAt: '09:50',
        inContext: true,
        temporaryContext: false,
      },
      {
        id: 'ag-2',
        role: 'assistant',
        model: 'qwen3-coder-30b-a3b',
        providerId: 'llama-swap',
        createdAt: '09:50',
        stepNumber: 1,
        stepIssueLabel: 'truncated tool call — сохранено для прозрачности',
        inContext: false,
        temporaryContext: false,
        thinking: 'Пробую прочитать tauri.conf.json, но поток оборвался до закрытия JSON аргумента.',
        content: 'Попытка вызова `project_read_file` прервалась на неполном JSON.',
        toolCalls: [
          {
            id: 'tc-1',
            toolName: 'project_read_file',
            timestamp: '09:50:12',
            status: 'error',
            summary: 'Неполный JSON в вызове инструмента (сработала защита #1)',
            argsPreview: '{"path": "src-tauri/tauri.conf.j',
            argsText: '{"path": "src-tauri/tauri.conf.j',
            outputText: 'Unexpected end of JSON input while closing <tool_call> tag.',
            durationMs: 14,
          },
        ],
      },
      {
        id: 'ag-3',
        role: 'user',
        isSystemTrigger: true,
        systemTriggerSummary: '⚙️ Система: Обнаружен оборванный вызов инструмента — запрошен повторный валидный вызов',
        content:
          'Системный триггер #1 (truncated tool call): предыдущий вызов инструмента был оборван. Повтори вызов `project_read_file` с корректным JSON и проверь `.gitignore`.',
        createdAt: '09:50',
        inContext: false,
        temporaryContext: false,
      },
      {
        id: 'ag-4',
        role: 'assistant',
        model: 'qwen3-coder-30b-a3b',
        providerId: 'llama-swap',
        createdAt: '09:51',
        stepNumber: 2,
        tokensUsed: 412,
        tokPerSec: 71.8,
        usage: {
          inputTokens: 268,
          outputTokens: 144,
          totalTokens: 412,
          prefillMs: 245,
          prefillTokPerSec: 1093.9,
          generationMs: 2005,
          tokPerSec: 71.8,
          totalDurationMs: 2250,
          finishReason: 'stop',
          providerName: 'llama-swap (Local)',
          modelId: 'qwen3-coder-30b-a3b',
        },
        inContext: true,
        temporaryContext: false,
        toolCalls: [
          {
            id: 'tc-2',
            toolName: 'project_read_file',
            timestamp: '09:51:02',
            status: 'ok',
            summary: 'Прочитан src-tauri/tauri.conf.json (identifier: mwar.ru.mwai)',
            argsPreview: '{"path": "src-tauri/tauri.conf.json"}',
            argsText: '{\n  "path": "src-tauri/tauri.conf.json"\n}',
            outputText: '{\n  "productName": "mwai",\n  "version": "0.2.3",\n  "identifier": "mwar.ru.mwai"\n}',
            durationMs: 11,
          },
          {
            id: 'tc-3',
            toolName: 'project_search_text',
            timestamp: '09:51:03',
            status: 'ok',
            summary: 'Найдено правило .mwai_preview/ в .gitignore',
            argsPreview: '{"query": ".mwai_preview/"}',
            argsText: '{\n  "query": ".mwai_preview/",\n  "max_results": 30\n}',
            outputText: '.gitignore:18: .mwai_preview/\n.gitignore:19: .mwai_project_*/',
            durationMs: 19,
          },
        ],
        content:
          'Проверка завершена: `src-tauri/tauri.conf.json` содержит корректный `identifier: "mwar.ru.mwai"`, а папка `.mwai_preview/` исключена в `.gitignore` и не попадёт в коммиты.',
      },
    ],
    approvals: [
      {
        id: 'appr-1',
        severity: 'amber',
        title: 'Подтверждение операции Git (RepoBoundaryLock)',
        command: 'git push origin v0.1.0',
        reason: 'Операция отправляет новый тег в удалённый репозиторий mwar-ru/mwai и запускает CI-сборку релиза.',
        status: 'pending',
      },
    ],
    ptyLines: [
      '$ git status -sb',
      '## main...origin/main',
      '$ cargo check --manifest-path src-tauri/Cargo.toml',
      '    Finished `dev` profile [unoptimized + debuginfo] target(s) in 1.42s',
    ],
    trustedAutoRelease: false,
    plan: {
      id: 'plan-seed-mwai',
      title: 'Проверка конфигурации Tauri и .gitignore',
      goal: 'Убедиться в корректности identifier mwar.ru.mwai, исключении .mwai_preview/ и прохождении тестов.',
      createdAt: '2026-12-20T09:50:00Z',
      updatedAt: '2026-12-20T09:51:05Z',
      steps: [
        {
          id: 'step-1',
          title: 'Проверить identifier в tauri.conf.json',
          status: 'done',
          aiNote: 'Подтверждён identifier mwar.ru.mwai.',
          linkedStepNumbers: [2],
        },
        {
          id: 'step-2',
          title: 'Проверить исключение .mwai_preview/ в .gitignore',
          status: 'done',
          aiNote: 'Правило присутствует на строке 18.',
          linkedStepNumbers: [2],
        },
        {
          id: 'step-3',
          title: 'Прогнать локальную проверку сборки и unit-тесты',
          status: 'in_progress',
          aiNote: 'Ожидает финального прогона после правок.',
        },
        {
          id: 'step-4',
          title: 'Подготовить git_commit и тег релиза при необходимости',
          status: 'pending',
        },
      ],
      comments: [
        {
          id: 'pc-seed-1',
          author: 'ai',
          stepId: 'step-1',
          text: 'На шаге 1 сработала защита #1 (оборванный JSON), вызов был автоматически повторён и успешно выполнен.',
          createdAt: '09:51',
          acknowledged: true,
        },
      ],
    },
  },
  {
    id: 'proj-docs-tool',
    name: 'llama-swap-configs',
    rootPath: 'C:\\Projects\\llama-swap-configs',
    gitBranch: 'main',
    policy: 'plan',
    trustedAutoRelease: false,
    hasAgentsMd: false,
    agentsFilesCount: 0,
    previewRunning: false,
    previewHtml: '<!doctype html><html><body style="font-family:sans-serif;padding:24px;"><h3>llama-swap-configs preview</h3></body></html>',
    files: [
      {
        path: 'config.yaml',
        name: 'config.yaml',
        kind: 'file',
        language: 'yaml',
        sizeBytes: 890,
        content: `models:\n  qwen3-coder-30b-a3b:\n    cmd: llama-server -m qwen3.gguf --ctx-size 65536 --parallel 4`,
      },
    ],
    messages: [],
    approvals: [],
    ptyLines: ['$ ls -la', 'config.yaml'],
    plan: null,
  },
];

export const SEED_MCP_SERVERS: McpServerConfig[] = [
  {
    id: 'mcp-1',
    name: 'Local Docs MCP',
    transport: 'http_sse',
    target: 'http://127.0.0.1:8787/mcp',
    enabled: false,
    learnedNotes: 'Пример HTTP/SSE MCP-сервера поиска по локальной документации (требуется запущенный внешний сервер на порту 8787).',
  },
  {
    id: 'mcp-2',
    name: 'Filesystem Analyzer (stdio)',
    transport: 'stdio',
    target: 'npx -y @modelcontextprotocol/server-filesystem',
    enabled: false,
    learnedNotes: 'Пример stdio MCP-сервера для анализа файлов (работает на ПК и требует Node.js / npx).',
  },
];

export const SEED_SLASH_COMMANDS: SlashCommandConfig[] = [
  { command: '/help', description: 'Список встроенных и пользовательских команд', category: 'builtin' },
  { command: '/compact', description: '3-этапная компактификация контекста', category: 'builtin' },
  { command: '/clear', description: 'Очистить текущую ленту сообщений', category: 'builtin' },
  { command: '/status', description: 'Провайдеры, параллельные слоты и Keep-Awake', category: 'builtin' },
  { command: '/model', description: 'Выбрать модель для следующего ответа', category: 'builtin' },
  { command: '/think', description: 'Изменить reasoning_effort (none..xhigh)', category: 'builtin' },
  { command: '/auto', description: 'Режим агента Auto', category: 'builtin' },
  { command: '/plan', description: 'Режим агента Plan (запрет правок файлов)', category: 'builtin' },
  { command: '/build', description: 'Режим агента Build (полные права)', category: 'builtin' },
  { command: '/project', description: 'Переключить или открыть папку проекта', category: 'builtin' },
  { command: '/search', description: 'Живой веб-поиск без API-ключей', category: 'builtin' },
  { command: '/mcp', description: 'Показать подключённые MCP-серверы и инструменты', category: 'builtin' },
  { command: '/remote', description: 'Панель Remote Host / Client (LAN / Tailscale)', category: 'builtin' },
  {
    command: '/llama-up',
    description: 'Автозапуск локального llama-swap при старте',
    category: 'custom',
    runOnStartup: true,
    agentAvailable: false,
    script: 'llama-swap --config config.yaml --listen 127.0.0.1:8080',
  },
  {
    command: '/git-check',
    description: 'Быстрый статус ветки и изменений',
    category: 'custom',
    runOnStartup: false,
    agentAvailable: true,
    script: 'sh:git status -sb',
  },
];

export const SEED_SETTINGS: SettingsState = {
  theme: 'dark',
  wallpaper: 'doodles',
  wallpaperSeed: 133742,
  accentColor: '#0ea5e9',
  accentIntensity: 70,
  wallpaperIntensity: 60,
  bubbleSurfaceMode: 'blur',
  bubbleOpacity: 72,
  gradientEnabled: true,
  uiScaleLandscape: 100,
  uiScalePortrait: 100,
  chatsFolder: '<AppData>/mwai/chats',
  projectsContextFolder: '<Downloads>/mwai/.mwai_project_default',
  gitAuthorName: '',
  gitAuthorEmail: '',
  gitService: 'github',
  gitServiceUrl: 'https://github.com',
  gitServiceToken: '',
  settingsSyncEnabled: false,
  settingsSyncFilePath: '',
  keepAwakeDesktop: true,
  minimizeToTray: true,
  autostartEnabled: false,
  allowLocalShellTool: false,
  maxAgentSteps: 40,
  unlimitedAgentSteps: false,
  autoSelfLearn: true,
  autoCompactThresholdPct: 78,
  generationParams: {
    temperature: null,
    topP: null,
    maxTokens: null,
  },
  webSearchEnabled: true,
  soundsEnabled: true,
  notificationsEnabled: true,
  remoteHostEnabled: false,
  remoteHostPort: 18480,
  remoteConnectedHost: null,
  platform: 'windows',
  autoCheckUpdates: true,
  updateRepo: 'mwar-ru/mwai',
};

export const SEED_LOGS: SystemLogEntry[] = [
  {
    id: 'log-1',
    timestamp: '09:38:04',
    level: 'info',
    module: 'core::boot',
    message: 'mwai v0.2.3 запущен (identifier: mwar.ru.mwai, chats_dir: <AppData>/mwai/chats)',
  },
  {
    id: 'log-2',
    timestamp: '09:38:05',
    level: 'info',
    module: 'llm::props',
    message: 'llama-swap /props: обнаружены n_ctx=65536, reasoning_efforts=[none, low, medium, high]',
  },
  {
    id: 'log-3',
    timestamp: '09:50:12',
    level: 'warn',
    module: 'agent::guard',
    message: 'Сработала защита #1 (truncated tool call) на шаге 1 — попытка сохранена с in_context=false',
  },
];
