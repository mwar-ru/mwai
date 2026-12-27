import type { ComposerSendShortcut, PlatformKind } from '../types/mwai';
import { getSendShortcutLabel } from './hotkeys';

export function isDesktopPlatform(platform: PlatformKind): boolean {
  return platform !== 'android';
}

export function normalizeRuntimePlatform(rawOs?: string | null): PlatformKind | null {
  if (!rawOs) return null;
  const lower = rawOs.trim().toLowerCase();
  if (lower.includes('mac') || lower.includes('darwin')) return 'macos';
  if (lower.includes('android')) return 'android';
  if (lower.includes('linux')) return 'linux';
  if (lower === 'windows' || lower.startsWith('win')) return 'windows';
  return null;
}

export interface UpdateUiCopy {
  showManualModeToggle: boolean;
  supportsShiftManual: boolean;
  installButtonLabel: string;
  manualInstallButtonLabel: string;
  installButtonTitle: string;
  manualModeTitle: string;
  manualModeHint: string;
  platformHint: string | null;
}

export function getUpdateUiCopy(platform: PlatformKind): UpdateUiCopy {
  if (platform === 'android') {
    return {
      showManualModeToggle: false,
      supportsShiftManual: false,
      installButtonLabel: 'Скачать и установить APK',
      manualInstallButtonLabel: 'Скачать и установить APK',
      installButtonTitle: 'Скачать APK и открыть системный установщик Android',
      manualModeTitle: '',
      manualModeHint: '',
      platformHint:
        'После загрузки откроется системный установщик Android. При первом обновлении разрешите установку из этого источника.',
    };
  }

  if (platform === 'windows') {
    return {
      showManualModeToggle: true,
      supportsShiftManual: true,
      installButtonLabel: 'Скачать и установить',
      manualInstallButtonLabel: 'Скачать и открыть мастер установки',
      installButtonTitle:
        'Обычный клик: тихое обновление и перезапуск. Shift+клик: открыть мастер установки.',
      manualModeTitle: 'Ручной режим (открыть мастер установки).',
      manualModeHint:
        'По умолчанию на Windows обновление ставится тихо и само перезапускает mwai; также можно зажать Shift при клике.',
      platformHint: null,
    };
  }

  if (platform === 'linux') {
    return {
      showManualModeToggle: false,
      supportsShiftManual: false,
      installButtonLabel: 'Скачать и обновить',
      manualInstallButtonLabel: 'Скачать и обновить',
      installButtonTitle: 'Скачать обновление для Linux и запустить установку',
      manualModeTitle: '',
      manualModeHint: '',
      platformHint: 'После загрузки будет обновлён пакет AppImage или запущен установщик пакета.',
    };
  }

  if (platform === 'macos') {
    return {
      showManualModeToggle: false,
      supportsShiftManual: false,
      installButtonLabel: 'Скачать обновление',
      manualInstallButtonLabel: 'Скачать обновление',
      installButtonTitle: 'Скачать пакет обновления для macOS',
      manualModeTitle: '',
      manualModeHint: '',
      platformHint: 'После загрузки откроется пакет обновления для macOS.',
    };
  }

  return {
    showManualModeToggle: false,
    supportsShiftManual: false,
    installButtonLabel: 'Скачать обновление',
    manualInstallButtonLabel: 'Скачать обновление',
    installButtonTitle: 'Скачать пакет обновления для текущей платформы',
    manualModeTitle: '',
    manualModeHint: '',
    platformHint: null,
  };
}

export interface SettingsPowerCopy {
  hubTitle: string;
  hubSubtitle: string;
  autostartTitle: string;
  autostartDescription: string;
  keepAwakeTitle: string;
  keepAwakeDescription: string;
  quitButtonLabel: string;
}

export function getSettingsPowerCopy(
  platform: PlatformKind,
  prefs: { minimizeToTray: boolean; autostartEnabled: boolean },
): SettingsPowerCopy {
  if (platform === 'android') {
    return {
      hubTitle: 'Система',
      hubSubtitle: 'Основные пути · звуки и уведомления Android',
      autostartTitle: '',
      autostartDescription: '',
      keepAwakeTitle: '',
      keepAwakeDescription: '',
      quitButtonLabel: '',
    };
  }

  const trayText = prefs.minimizeToTray ? 'трей' : 'обычное закрытие';
  const autostartText = prefs.autostartEnabled ? 'автозапуск вкл.' : 'автозапуск выкл.';
  const autostartDescription =
    platform === 'windows'
      ? 'Добавляет mwai в автозагрузку текущего пользователя Windows (HKCU\\…\\Run) без прав администратора.'
      : platform === 'linux'
        ? 'Создаёт файл ~/.config/autostart/mwai.desktop для запуска при входе в систему.'
        : platform === 'macos'
          ? 'Создаёт LaunchAgent в ~/Library/LaunchAgents для запуска при входе в систему.'
          : 'Запускает mwai автоматически при входе в систему на ПК.';

  return {
    hubTitle: 'Система',
    hubSubtitle: `Пути хранения · ${autostartText} · ${trayText} · хоткеи`,
    autostartTitle: 'Запускать mwai вместе с устройством (при входе в систему)',
    autostartDescription,
    keepAwakeTitle: 'Не выключать экран и не уводить ПК в сон',
    keepAwakeDescription:
      'Работает только на ПК (Windows / Linux / macOS). Несколько активных источников (параллельные запросы и Watch-проекты) объединяются без конфликтов.',
    quitButtonLabel: 'Закрыть полностью (Ctrl+Q)',
  };
}

export function getComposerPlaceholder(
  modeLabel: string,
  platform: PlatformKind,
  availableWidthPx?: number,
  isInterruptMode = false,
  sendShortcut: ComposerSendShortcut = 'enter',
): string {
  const width = typeof availableWidthPx === 'number' && Number.isFinite(availableWidthPx)
    ? availableWidthPx
    : 640;
  const sendKeyLabel = getSendShortcutLabel(sendShortcut, platform);

  if (isInterruptMode) {
    if (width < 220) return 'Вклиниться…';
    if (width < 380) return 'Вклиниться в задачу…';
    if (width < 540 || platform === 'android') return 'Новое сообщение вклинится в задачу…';
    return `Новое сообщение вклинится в текущую задачу (${sendKeyLabel} — вклиниться)…`;
  }

  if (width < 200) {
    return 'Сообщение…';
  }
  if (width < 320) {
    return `Сообщение (${modeLabel})…`;
  }
  if (width < 480 || platform === 'android') {
    return `Сообщение · ${modeLabel} (/ — команды)…`;
  }
  return `Сообщение для режима «${modeLabel}» (${sendKeyLabel} — отправить, / — команды)…`;
}

export function getFeedSearchAriaLabel(platform: PlatformKind): string {
  return platform === 'android' ? 'Поиск по ленте' : 'Поиск по ленте (Ctrl+F)';
}

export function getQuitToastMessage(platform: PlatformKind): string {
  if (platform === 'android') {
    return 'Для выхода на Android используйте системный жест «Назад» с корневого экрана «Чат».';
  }
  return 'Горячая клавиша Ctrl+Q полностью завершает mwai в десктоп-версии.';
}

export function getPlatformDisplayLabel(platform: PlatformKind): string {
  switch (platform) {
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'macos':
      return 'macOS';
    case 'android':
      return 'Android';
    default:
      return 'Web';
  }
}
