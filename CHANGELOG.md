# Changelog

Все заметные изменения в проекте `mwai` фиксируются в этом файле.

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
- Интерактивный веб-интерфейс и панель релиза с экспортом чистого ZIP напрямую из рабочего дерева (`/api/export-zip`) и генерацией PowerShell 7 скриптов.
- CI/CD пайплайн `.github/workflows/release.yml` (Node 24, Windows, Linux, Android APK с валидацией keystore, `release-manifest.json` с SHA-256).
