import type {
  TelegramTriggerConfig,
  TriggerEventKind,
} from '../types/mwai';

export interface TriggerEventPayload {
  kind: TriggerEventKind;
  projectId?: string;
  projectName: string;
  title: string;
  summary: string;
  detailsMarkdown?: string;
  attachmentFilename?: string;
  url?: string;
  timestampIso?: string;
}

export interface TriggerEventDescriptor {
  kind: TriggerEventKind;
  label: string;
  description: string;
}

export const TRIGGER_EVENT_DESCRIPTORS: TriggerEventDescriptor[] = [
  {
    kind: 'ci_failed',
    label: 'Падение сборки CI',
    description: 'Отправлять уведомление и .md-выжимку ошибки при падении workflow/CI',
  },
  {
    kind: 'ci_passed',
    label: 'Успешная сборка CI',
    description: 'Сообщать, когда отслеживаемая сборка CI успешно завершилась',
  },
  {
    kind: 'watch_alert',
    label: 'Событие режима Watch (Слежение)',
    description: 'Новые коммиты, расхождения, риски или обновлённая сводка проекта',
  },
  {
    kind: 'agent_finished',
    label: 'Агент завершил задачу',
    description: 'Финальный отчёт агента после завершения автономной серии шагов',
  },
  {
    kind: 'agent_approval_needed',
    label: 'Требуется подтверждение (RepoBoundaryLock)',
    description: 'Агент запросил разрешение на push или опасную команду',
  },
  {
    kind: 'agent_error',
    label: 'Ошибка выполнения агента',
    description: 'Сбой провайдера, сети или критическая ошибка инструмента',
  },
];

export function createDefaultTelegramTriggerConfig(): TelegramTriggerConfig {
  return {
    enabled: false,
    botToken: '',
    botUsername: '',
    targetChatId: '',
    attachMarkdownDigest: true,
    interactivePollingEnabled: true,
    pollIntervalSec: 4,
    events: {
      ci_failed: true,
      ci_passed: false,
      watch_alert: true,
      agent_finished: true,
      agent_approval_needed: true,
      agent_error: true,
    },
    profile: {
      name: 'mwai Assistant',
      shortDescription: 'Уведомления и управление проектами mwai',
      description: 'Бот рабочей станции mwai: следит за CI, событиями режима Watch и позволяет отвечать агенту напрямую из Telegram без внешнего сервера.',
    },
  };
}

export function isTriggerEnabled(
  config: TelegramTriggerConfig | undefined,
  kind: TriggerEventKind,
): boolean {
  if (!config || !config.enabled) return false;
  if (!config.botToken?.trim() || !config.targetChatId?.trim()) return false;
  return Boolean(config.events?.[kind]);
}

/**
 * Strictly checks whether an incoming Telegram message belongs to the configured
 * allowed user/chat ID (supports comma-separated IDs if user adds both private & group).
 */
export function isAuthorizedTelegramChat(
  allowedTargetIdsRaw: string,
  incomingChatId: string | number,
  incomingFromId?: string | number | null,
): boolean {
  const allowed = allowedTargetIdsRaw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length === 0) return false;
  const chatStr = String(incomingChatId).trim();
  const fromStr = incomingFromId !== undefined && incomingFromId !== null ? String(incomingFromId).trim() : '';
  return allowed.includes(chatStr) || (fromStr.length > 0 && allowed.includes(fromStr));
}

export type ParsedTelegramReply =
  | { type: 'status' }
  | { type: 'stop' }
  | { type: 'watch_check' }
  | { type: 'plan' }
  | { type: 'prompt'; text: string };

/**
 * Parses a reply sent by the user to their Telegram bot so mwai can either execute
 * a quick control command or steer the active agent/watch session in free form.
 */
export function parseIncomingTelegramReply(rawText: string): ParsedTelegramReply {
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();
  if (lower === '/status' || lower === 'статус') return { type: 'status' };
  if (lower === '/stop' || lower === 'стоп') return { type: 'stop' };
  if (lower === '/watch' || lower === '/check' || lower === 'проверить') {
    return { type: 'watch_check' };
  }
  if (lower === '/plan' || lower === 'план') return { type: 'plan' };
  return { type: 'prompt', text: trimmed };
}

const KIND_EMOJI: Record<TriggerEventKind, string> = {
  ci_failed: '❌',
  ci_passed: '✅',
  watch_alert: '👁️',
  agent_finished: '🤖',
  agent_approval_needed: '⚠️',
  agent_error: '🚨',
};

export function formatTelegramTriggerMessage(payload: TriggerEventPayload): string {
  const emoji = KIND_EMOJI[payload.kind] || '🔔';
  const lines = [
    `${emoji} mwai · ${payload.projectName}`,
    payload.title,
    '',
    payload.summary.trim(),
  ];
  if (payload.url) {
    lines.push('', `🔗 ${payload.url}`);
  }
  lines.push('', 'Ответьте на это сообщение в Telegram — ответ попадёт напрямую в mwai (или /status, /watch, /plan, /stop).');
  return lines.join('\n').slice(0, 3900);
}

export function buildTriggerDigestAttachment(payload: TriggerEventPayload): {
  filename: string;
  content: string;
} {
  const safeProj = payload.projectName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'project';
  const filename = payload.attachmentFilename || `${safeProj}-${payload.kind}.md`;
  const ts = payload.timestampIso || new Date().toISOString();
  const body =
    payload.detailsMarkdown?.trim() ||
    `# ${payload.title}\n\n- **Проект:** ${payload.projectName}\n- **Событие:** \`${payload.kind}\`\n- **Время:** ${ts}\n\n## Сводка\n${payload.summary}\n`;
  return { filename, content: body };
}
