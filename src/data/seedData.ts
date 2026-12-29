import type {
  ChatSession,
  McpServerConfig,
  PlatformKind,
  ProjectSession,
  ProviderConfig,
  SettingsState,
  SlashCommandConfig,
  SystemLogEntry,
} from '../types/mwai';
import {
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  DEFAULT_WATCH_KNOWLEDGE_FOLDER,
  createDefaultWatchAiAnalysisConfig,
} from '../core/watchKnowledge';
import { createDefaultTelegramTriggerConfig } from '../core/triggersTelegram';

export const SEED_PROVIDERS: ProviderConfig[] = [
  {
    id: 'pollinations',
    name: 'Pollinations AI (Free)',
    baseUrl: 'https://text.pollinations.ai/openai',
    isOnline: true,
    allowParallel: true,
    maxConcurrent: 3,
    models: ['openai-fast', 'openai'],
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
        path: 'assets',
        name: 'assets',
        kind: 'dir',
        children: [
          {
            path: 'assets/mwai-logo.svg',
            name: 'mwai-logo.svg',
            kind: 'file',
            language: 'xml',
            sizeBytes: 428,
            content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">\n  <defs>\n    <linearGradient id="mwai-g" x1="0" y1="0" x2="1" y2="1">\n      <stop offset="0%" stop-color="#0ea5e9" />\n      <stop offset="100%" stop-color="#6366f1" />\n    </linearGradient>\n  </defs>\n  <rect x="8" y="8" width="112" height="112" rx="28" fill="url(#mwai-g)" />\n  <path d="M34 90V38h13l17 24 17-24h13v52H81V58L64 81 47 58v32H34z" fill="#f8fafc" />\n</svg>`,
          },
          {
            path: 'assets/mwai-icon.png',
            name: 'mwai-icon.png',
            kind: 'file',
            sizeBytes: 678,
            content:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACbUlEQVR42uWZ2U4UURCGeQlFBFcWRURUEBAVQUVEcUMBfQhZBUEFZHEDFwRBUJHnm+4GvTSGpOxJ54Si5nTTVUNgSiv5b6ZTyfd1zlKdycr6n2rPkgM53x3Y+82BXD95Xx3Ytxhk/4IDB744cNDPoXkHDs85kD/nQsFnFwpngxTNuHDkkwtH/RRPu3DMT8lHF45/CFL63oMT7zzYUujdPxKQvZSA7YIv83NyyoNTkx6cnkxDZtdyAnYavvytBxVvgqiGP/Pag8pXMSUyFb7KT/XLFVANf3ZiBWomIiQ0wJ8bDxHQAn9+LEiKgCb4C6MWAU3wtS+IgDb4i37qRpCERvj6YSSgEf4SFtAIf3lodV1AAv/7z9qGcOFpPxf+ynMkIHnzFADD02cm+M3TZ1z4FAHusrEJmDcfJWCWDX3GhW94hgQka54CbAZvYtY8/Z0LfxULSDYsBTBrfjMBs2FtAhz4xqdIQHLaUIA48HjD0t+48NcGkYDkqIwDGrZhbeHCN2EByTkfBypsw9rChb8+gAQkl1Rc+LA1T8OFv/EECUhuWA68uaSierjwGwQk40Gco5KOB1E9XPjmfiLAnW248OacD+vjwt/s+7kuIBnM4i6bsBuW9nPhb2EByVTJffP0nLcJcOBvP0YCkpE47IaNO1XSfi78nV4kIJnnKQB3nqf9XPi7WEDyMZLuPE/7ufAtPUhA8iWV7jxP+7nw97qRwHZ+BkpOGxt8ioA2+PtdSEAjfGsnEtAI34YFkqUaPlma4Ns7LAKa4B88+mX/j0A1vBHIdPiHUQLJUg1vSjW8KdXwuDJ2w0pqxy6pf7n+ApOQmCzEbRf4AAAAAElFTkSuQmCC',
          },
          {
            path: 'assets/notify-chime.wav',
            name: 'notify-chime.wav',
            kind: 'file',
            sizeBytes: 2924,
            content:
              'data:audio/wav;base64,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',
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
            outputText: '{\n  "productName": "mwai",\n  "version": "0.3.0",\n  "identifier": "mwar.ru.mwai"\n}',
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
          substeps: [
            {
              id: 'step-3.1',
              title: 'Собрать TypeScript и Vite-бандл',
              status: 'done',
              aiNote: 'Сборка прошла без ошибок.',
            },
            {
              id: 'step-3.2',
              title: 'Прогнать unit-тесты ядра',
              status: 'in_progress',
            },
          ],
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
    autoLearn: true,
    learnedNotes: 'Пример HTTP/SSE MCP-сервера поиска по локальной документации (требуется запущенный внешний сервер на порту 8787).',
    rules: [
      {
        id: 'mcpr-seed-1',
        title: 'Сначала проверяй индекс разделов',
        content: 'Перед точным полнотекстовым поиском запроси список разделов документации, чтобы не пропустить переименованные модули.',
        kind: 'workflow',
        source: 'manual',
        enabled: true,
        pinned: true,
        toolName: 'docs_list_sections',
        createdAt: '2026-12-27T10:15:00.000Z',
        updatedAt: '2026-12-28T11:30:00.000Z',
      },
      {
        id: 'mcpr-seed-2',
        title: 'Цитируй путь документа в ответе',
        content: 'Всегда указывай точный путь файла из ответа MCP как источник правды, если цитируешь спецификацию API.',
        kind: 'truth',
        source: 'auto',
        enabled: true,
        pinned: false,
        createdAt: '2026-12-28T09:05:00.000Z',
        updatedAt: '2026-12-28T09:05:00.000Z',
      },
    ],
  },
  {
    id: 'mcp-2',
    name: 'Filesystem Analyzer (stdio)',
    transport: 'stdio',
    target: 'npx -y @modelcontextprotocol/server-filesystem',
    enabled: false,
    autoLearn: true,
    learnedNotes: 'Пример stdio MCP-сервера для анализа файлов (работает на ПК и требует Node.js / npx).',
    rules: [],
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
  { command: '/watch', description: 'Режим агента Watch (перманентное слежение, только чтение)', category: 'builtin' },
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
    agentAccessMode: 'off',
    script: 'llama-swap --config config.yaml --listen 127.0.0.1:8080',
  },
  {
    command: '/git-check',
    description: 'Быстрый статус ветки и изменений',
    category: 'custom',
    runOnStartup: false,
    agentAvailable: true,
    agentAccessMode: 'always',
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
  saveChatMediaToHistoryFolder: false,
  saveProjectMediaToHistoryFolder: false,
  gitAuthorName: 'mwar_ru',
  gitAuthorEmail: '',
  gitService: 'github',
  gitServiceUrl: 'https://github.com',
  gitServiceToken: '',
  gitConnections: [
    {
      id: 'git-conn-default',
      service: 'github',
      url: 'https://github.com',
      owner: 'mwar-ru',
      isDefault: true,
    },
  ],
  settingsSyncEnabled: false,
  settingsSyncFilePath: '',
  telegramHookLogSyncMode: 'local_only',
  telegramHookLogFilePath: '',
  keepAwakeDesktop: true,
  keepAwakeMode: 'model',
  minimizeToTray: true,
  autostartEnabled: false,
  allowLocalShellTool: false,
  localShellToolMode: 'off',
  allowRecursiveDirDelete: false,
  officeDocumentToolsEnabled: true,
  maxAgentSteps: 40,
  unlimitedAgentSteps: false,
  autonomousPlanExecution: false,
  autonomousPlanDelaySec: 60,
  autoSelfLearn: true,
  autoCompactThresholdPct: 78,
  modelContextOverrides: {},
  generationParams: {
    temperature: null,
    topP: null,
    maxTokens: null,
  },
  webSearchEnabled: true,
  sendShortcut: 'enter',
  soundsEnabled: true,
  notificationsEnabled: true,
  remoteHostEnabled: false,
  remoteHostAutoStart: false,
  remoteHostPort: 18480,
  remoteHostToken: '',
  remoteHostAllowRememberToken: true,
  remoteClientDeviceName: '',
  remoteConnectedHost: null,
  platform: 'windows',
  autoCheckUpdates: true,
  updateRepo: 'mwar-ru/mwai',
  watchKnowledgeFolder: DEFAULT_WATCH_KNOWLEDGE_FOLDER,
  watchDigestTemplate: DEFAULT_WATCH_DIGEST_TEMPLATE,
  watchAiAnalysis: createDefaultWatchAiAnalysisConfig(),
  showReleaseNotesInFeed: true,
  syncPlansToKnowledgeFolder: true,
  telegramConfig: createDefaultTelegramTriggerConfig(),
};

export const SEED_LOGS: SystemLogEntry[] = [
  {
    id: 'log-1',
    timestamp: '09:38:04',
    level: 'info',
    module: 'core::boot',
    message: 'mwai v0.8.16 запущен (identifier: mwar.ru.mwai, chats_dir: <AppData>/mwai/chats)',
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

export function sanitizeSeedProjectsForPlatform(
  projects: ProjectSession[],
  platform: PlatformKind,
): ProjectSession[] {
  if (platform === 'windows' || platform === 'web') return projects;
  const baseDir =
    platform === 'android' ? '/storage/emulated/0/Documents' : '~/Projects';
  return projects.map((proj) => {
    const isSeedId = proj.id === 'proj-mwai' || proj.id === 'proj-docs-tool';
    if (!isSeedId) return proj;
    const slug = proj.id === 'proj-docs-tool' ? 'llama-swap-configs' : 'mwai';
    const nextRoot = /^[a-zA-Z]:[\\/]/.test(proj.rootPath || '')
      ? `${baseDir}/${slug}`
      : proj.rootPath;
    const nextGitOverride =
      proj.gitDirOverride && /^[a-zA-Z]:[\\/]/.test(proj.gitDirOverride)
        ? undefined
        : proj.gitDirOverride;
    return {
      ...proj,
      rootPath: nextRoot,
      gitDirOverride: nextGitOverride,
    };
  });
}
