# mwai v0.1.3

Обход вызова `npm run tauri` внутри Gradle при сборке Android APK (`:app:rustBuildArm64Release`).

## Изменения
- В `.github/workflows/release.yml` генерация и сборка переведены на прямой запуск `node node_modules/@tauri-apps/cli/tauri.js` (минуя `npx`/`npm`), чтобы `BuildTask.kt` напрямую вызывал `node ../node_modules/@tauri-apps/cli/tauri.js android android-studio-script`.
- Добавлена автоматическая проверка и фиксация `executable = "node"` в `BuildTask.kt` перед запуском сборки APK, а также вывод версий Node/npm и найденного скрипта `tauri` в лог CI.
