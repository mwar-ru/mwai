# Changelog

Все заметные изменения в проекте `mwai` фиксируются в этом файле.

## [0.1.9] - 2026-12-20

### Добавлено и улучшено
- **Тихое автообновление Windows без мастера установки**: добавлен `installMode: "currentUser"` для NSIS и фоновый скрипт перезапуска (ожидает выхода процесса, запускает `/S`, перезапускает `mwai.exe`). Ручной запуск мастера установки доступен через галочку **«Ручной режим»** или **Shift+клик**.
- **Установка APK на Android**: добавлены разрешение `REQUEST_INSTALL_PACKAGES`, `FileProvider` для кэша обновлений (`mwai-updates/`), нативный мост запуска системного установщика и кнопка **«Повторить установку APK»** после выдачи разрешения.
- **Полноэкранные Patch Notes с Markdown**: новый полноэкранный просмотр заметок релиза и полной истории всех обновлений (живые данные GitHub Releases, объединённые с `CHANGELOG.md`). После обновления автоматически показываются все пропущенные версии `(lastSeen, current]`.
- **Фирменная иконка Android**: добавлена базовая иконка `src-tauri/icons/icon.png`; генерация `tauri icon` в CI теперь выполняется после `tauri android init --ci`.
- **Безопасные отступы и читаемая системная шторка Android**: добавлен `viewport-fit=cover`, отступы `systemBars() | displayCutout()` и динамическая тема иконок системных панелей под светлую/тёмную тему.

### Исправлено
- Исправлен горизонтальный скролл на Android в **Системном журнале** (`SystemLogView`) и добавлен глобальный `overflow-x: hidden`.
- Улучшена видимость и контраст векторных обоев `grid`, `dots` и `topo` в **светлой теме**.

## [0.1.8] - 2026-12-20

### Добавлено
- В **Настройки → Обновления, Patch Notes и Системный лог** описания обновлений теперь видны всегда: отображаются live-заметки GitHub Releases даже при актуальной версии, а также встроенные карточки истории изменений (`src/core/patchNotes.ts`).
- Реальное сохранение чатов на диск (`save_chat_session`) с безопасной проверкой пути внутри `chats_dir` и сохранение списка проектов в `projects.json` (`add_project`, `remove_project`).
- Песочница работы с проектами в Rust (`list_project_files`, `read_project_file`, `write_project_file` с защитой от path traversal) и реальный `get_project_git_status` с поддержкой `--git-dir` / `--work-tree`.
- Интеграция реальной гидратации чатов, проектов, дерева файлов и `git status` в интерфейсе при запуске под Tauri v2 (`src/core/persistence.ts`).

## [0.1.7] - 2026-12-20

### Исправлено
- `reqwest` переведён на `rustls-tls-webpki-roots` для надёжной работы HTTPS на Android, Linux и Windows.
- Добавлен fallback проверки обновлений через `releases/latest/download/release-manifest.json` на случай rate limit или недоступности GitHub API.
- Реальные строковые ошибки Tauri v2 теперь отображаются без потери через `formatError` во всех разделах (обновления, LLM-стрим, `/models`, миграция).
- Отключена пустая кнопка сохранения API-ключа в настройках провайдеров.

## [0.1.6] - 2026-12-20

### Добавлено
- Настоящий потоковый SSE-клиент LLM в Rust (`src-tauri/src/llm/client.rs` + `stream_registry.rs`) для OpenAI-compatible серверов (llama-swap, Ollama, OpenRouter, Gemini, OpenAI) с поддержкой `reasoning_content`, отмены генерации, подсчёта токенов/`tok/s`, блокировки конкурентности и Desktop Keep-Awake.
- Раздельное хранение API-ключей в `<AppData>/mwai/secrets.json` (с маскированием в интерфейсе) и сохранение `providers.json` и `chats/*.json` на диск.
- В **Настройки → Провайдеры** добавлено редактирование Base URL, сохранение/очистка API-ключа, автообнаружение моделей `/models` + `/props` и удаление провайдеров.
- Добавлены чистые утилиты `src/core/llmClient.ts` и юнит-тесты для Rust и TypeScript.

## [0.1.5] - 2026-12-20

### Добавлено
- Кроссплатформенное автообновление через GitHub Releases (`mwar-ru/mwai`) для Windows, Linux и Android с обязательной сверкой SHA-256 по `release-manifest.json`.
- Tauri-команды `get_app_version`, `check_for_updates`, `download_and_install_update`, `get_update_progress` и `open_external_url` с потоковым скачиванием и защитой от подмены URL.
- Индикатор новой версии в верхней панели и живой раздел автообновления в **Настройки → Обновления, Patch Notes и Системный лог** (ручная проверка, автопроверка при запуске, прогресс загрузки, установка).
- Юнит-тесты логики автообновления на Rust и TypeScript.

## [0.1.4] - 2026-12-20

### Изменено и очищено
- Раздел «Релиз» и генератор релизных PowerShell 7 скриптов вынесены из исходного кода приложения в изолированный каталог превью (не попадает в ZIP и Git).
- Из демо-данных, комментариев и юнит-тестов удалены все личные пути пользователя.
- Экспортируемый `package.json` содержит чистые команды `vite` / `vite preview` без вспомогательных файлов превью.

## [0.1.3] - 2026-12-20

### Исправлено
- В `.github/workflows/release.yml` все вызовы Tauri CLI (Desktop и Android) переведены на прямой запуск `node node_modules/@tauri-apps/cli/tauri.js`.
- Задача Gradle `:app:rustBuildArm64Release` теперь гарантированно запускает `node ../node_modules/@tauri-apps/cli/tauri.js` вместо `npm run -- tauri`, полностью исключая ошибку `Missing script: "tauri"`.

## [0.1.2] - 2026-12-20

### Исправлено
- Добавлен `@tauri-apps/cli` в `devDependencies` и скрипт `"tauri": "tauri"` в `package.json`, чтобы задача Gradle `:app:rustBuildArm64Release` корректно запускала сборку Rust под Android.
- В `.github/workflows/release.yml` все вызовы Tauri переведены на локальный `npx tauri` с флагом `--ci` и защитой от повторного запуска `android init`.

## [0.1.1] - 2026-12-20

### Исправлено и улучшено
- Исправлен конфликт зависимостей `npm ERESOLVE` (`esbuild` обновлён до `^0.28.0` для совместимости с Vite 8).
- В `.github/workflows/release.yml` задан единый `shell: bash` для Windows и Linux, убран устаревший `android-actions/setup-android@v3`, добавлена прямая настройка Android SDK/NDK + подпись APK через `zipalign`/`apksigner` и генерация иконок из `icon.png`.
- В GitHub Actions добавлен шаг **CI Error Digest (Copy-Paste Summary)** с краткой выжимкой ошибок прямо в Summary запуска.
- В Rust `KeepAwakeCoordinator` переведён на выделенный фоновый поток (`Send + Sync`), а в окне «Релиз» добавлена строка команды запуска `pwsh` с отдельной кнопкой копирования.

## [0.1.0] - 2026-12-20

### Добавлено
- Базовая архитектура **Rust + Tauri v2 + React 19 + TypeScript + Tailwind CSS** (`identifier: mwar.ru.mwai`).
- Явные верхнеуровневые режимы **`Чат`** и **`Агент`** вместо скрытых переходов и без игровых модулей.
- Движок **параллельных запросов** с per-provider лимитами конкурентности (`allow_parallel` / `max_concurrent`) и свободным переключением между чатами и проектами в реальном времени.
- Менеджер **независимых чатов** в фиксированной папке с авто-названием, переименованием, системным промптом на чат и удалением.
- Мастер **миграции из `mwai_godot`** (импорт провайдеров, проектов, MCP-серверов и слэш-команд).
- Опция **Desktop Keep-Awake** (предотвращение отключения экрана и сна ОС на ПК во время активных запросов моделей).
- Каркас ядра Rust (`src-tauri/src/`): `llm`, `agent`, `mcp`, `project`, `remote`, `system`, `migration`, `slash`, `logging`, `updater`.
- Интерактивный веб-интерфейс и базовая обвязка релиза для GitHub Actions.
- CI/CD пайплайн `.github/workflows/release.yml` (Node 24, Windows, Linux, Android APK с валидацией keystore, `release-manifest.json` с SHA-256).
