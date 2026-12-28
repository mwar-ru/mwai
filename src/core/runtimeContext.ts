import type { AppMode, LocalShellToolMode, McpServerConfig, PlatformKind } from '../types/mwai';
import type { McpToolInfo } from './mcpSlash';

export interface RuntimeContextInput {
  now?: Date;
  platform: PlatformKind;
  isTauri: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  mode: AppMode;
  appVersion?: string;
  webSearchEnabled: boolean;
  allowLocalShellTool: boolean;
  localShellToolMode?: LocalShellToolMode;
  mcpServers: McpServerConfig[];
  toolsByServer: Record<string, McpToolInfo[]>;
  activeProjectName?: string;
}

export interface RuntimeContextSummary {
  currentDate: string;
  currentDateTime: string;
  deviceInfo: string;
  envCapabilities: string;
}

const RU_WEEKDAYS = [
  'воскресенье',
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcOffset(offsetMinutes: number): string {
  // JS getTimezoneOffset() returns minutes behind UTC (e.g. -180 for UTC+03:00).
  const total = -offsetMinutes;
  const sign = total >= 0 ? '+' : '-';
  const abs = Math.abs(total);
  return `UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function formatPlatformLabel(platform: PlatformKind): string {
  switch (platform) {
    case 'windows':
      return 'Windows (Desktop)';
    case 'macos':
      return 'macOS (Desktop)';
    case 'linux':
      return 'Linux (Desktop)';
    case 'android':
      return 'Android (Mobile)';
    case 'web':
      return 'Web (Browser / PWA)';
  }
}

export function buildRuntimeContextSummary(
  input: RuntimeContextInput,
): RuntimeContextSummary {
  const now = input.now ?? new Date();
  const datePart = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const timePart = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const weekday = RU_WEEKDAYS[now.getDay()] ?? '';
  let tzName = '';
  try {
    tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tzName = '';
  }
  const offset = formatUtcOffset(now.getTimezoneOffset());
  const tzLabel = tzName ? `${offset}, ${tzName}` : offset;

  const currentDate = datePart;
  const currentDateTime = weekday
    ? `${datePart} (${weekday}), ${timePart} (${tzLabel})`
    : `${datePart}, ${timePart} (${tzLabel})`;

  const runtimeLabel = input.isTauri
    ? input.platform === 'android'
      ? 'нативное приложение Tauri v2 (Android APK)'
      : 'нативное десктопное приложение Tauri v2'
    : 'веб-клиент / PWA в браузере';

  const vp =
    input.viewportWidth && input.viewportHeight
      ? `, экран ${Math.round(input.viewportWidth)}×${Math.round(input.viewportHeight)}`
      : '';
  const ver = input.appVersion?.trim() ? `, mwai v${input.appVersion.trim()}` : '';
  const deviceInfo = `${formatPlatformLabel(input.platform)}, ${runtimeLabel}${vp}${ver}`;

  const caps: string[] = [];
  caps.push(`режим: ${input.mode === 'agent' ? 'Агент' : 'Чат'}`);
  if (input.activeProjectName && input.mode === 'agent') {
    caps.push(`проект: ${input.activeProjectName}`);
  }
  caps.push(`веб-поиск: ${input.webSearchEnabled ? 'включён' : 'выключен'}`);

  if (input.platform === 'android') {
    caps.push('локальный shell/PTY: недоступен на Android');
  } else {
    const mode = input.localShellToolMode ?? (input.allowLocalShellTool ? 'ask' : 'off');
    const modeLabel =
      mode === 'off'
        ? 'отключён (только код и команды в итоговом отчёте)'
        : mode === 'ask'
          ? 'с подтверждением пользователя'
          : 'автоматически (в пределах безопасности проекта)';
    caps.push(`локальный shell (project_run_command): ${modeLabel}`);
  }

  const enabledMcp = input.mcpServers.filter((s) => s.enabled);
  if (enabledMcp.length > 0) {
    const mcpList = enabledMcp.map((s) => {
      const count = (input.toolsByServer[s.id] || []).length;
      return count > 0 ? `${s.name} (${count} инстр.)` : s.name;
    });
    caps.push(`активные MCP: ${mcpList.join(', ')}`);
  } else {
    caps.push('активные MCP: нет');
  }

  return {
    currentDate,
    currentDateTime,
    deviceInfo,
    envCapabilities: caps.join('; '),
  };
}
