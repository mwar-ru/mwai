# mwai v0.1.1

Исправление пайплайна GitHub Actions CI/CD для сборок Windows, Linux и Android + компактная выжимка ошибок в Actions Summary.

## Изменения
- Исправлен конфликт зависимостей `npm ERESOLVE` (`esbuild` обновлён до `^0.28.0` для совместимости с Vite 8).
- Задан явный `shell: bash` для всех джобов CI (исправляет `ParserError` на `windows-latest`).
- Убран устаревший `android-actions/setup-android@v3` (ошибка `Failed to find package 'tools'`): Android SDK/NDK настраиваются напрямую через `sdkmanager`, сборка APK подписывается через `zipalign` + `apksigner`.
- Добавлена автоматическая генерация иконок Tauri из корневого `icon.png` и потокобезопасный воркер `KeepAwakeCoordinator` для Windows/Linux.
- В GitHub Actions добавлен шаг **CI Error Digest (Copy-Paste Summary)**, формирующий короткую выжимку ошибок прямо в Summary запуска.
