import type {
  NotificationChannelConfig,
  SettingsState,
  TelegramTriggerConfig,
  TriggerEventKind,
} from '../types/mwai';
import {
  buildTelegramDeviceTag,
  createDefaultTelegramTriggerConfig,
  normalizeTelegramDeviceName,
  type TriggerEventPayload,
  type TriggerReleaseAttachment,
} from './triggersTelegram';

export interface UnifiedNotificationEnvelope {
  format: 'mwai-event-v1';
  eventId: string;
  kind: TriggerEventKind;
  timestamp: string;
  deviceName: string;
  deviceTag: string;
  projectId?: string;
  projectName: string;
  title: string;
  summary: string;
  actionRequired?: string;
  url?: string;
  repoUrl?: string;
  detailsMarkdown?: string;
  rawDetailsMarkdown?: string;
  release?: TriggerReleaseAttachment;
  availableActions: string[];
}

export interface ParsedWebhookReply {
  hasReply: boolean;
  text: string;
  action?: 'prompt' | 'stop' | 'build' | 'plan' | 'watch' | 'auto' | 'check' | 'ci' | 'compact' | 'status';
  targetDeviceTag?: string | null;
}

export function createDefaultNotificationEvents(): Record<TriggerEventKind, boolean> {
  return { ...createDefaultTelegramTriggerConfig().events };
}

export function createDefaultTelegramChannel(
  cfg?: Partial<TelegramTriggerConfig>,
  overrides?: Partial<NotificationChannelConfig>,
): NotificationChannelConfig {
  const firstChatId = (cfg?.targetChatId || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)[0] ?? '';
  return {
    id: overrides?.id || `ch-tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: overrides?.name || 'Telegram ЛС',
    type: 'telegram',
    enabled: overrides?.enabled ?? Boolean(cfg?.enabled),
    projectScope: overrides?.projectScope ?? 'all',
    events: overrides?.events ?? { ...(cfg?.events ?? createDefaultNotificationEvents()) },
    includeDeviceSignature: overrides?.includeDeviceSignature ?? true,
    attachMarkdownDigest: overrides?.attachMarkdownDigest ?? Boolean(cfg?.attachMarkdownDigest ?? true),
    includeReleaseNotes: overrides?.includeReleaseNotes ?? (cfg?.includeReleaseNotes ?? true),
    telegramChatId: overrides?.telegramChatId ?? firstChatId,
    telegramLabel: overrides?.telegramLabel,
  };
}

export function createDefaultWebhookChannel(
  overrides?: Partial<NotificationChannelConfig>,
): NotificationChannelConfig {
  return {
    id: overrides?.id || `ch-wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: overrides?.name || 'Webhook уведомления',
    type: 'webhook',
    enabled: overrides?.enabled ?? true,
    projectScope: overrides?.projectScope ?? 'all',
    events: overrides?.events ?? createDefaultNotificationEvents(),
    includeDeviceSignature: overrides?.includeDeviceSignature ?? true,
    attachMarkdownDigest: overrides?.attachMarkdownDigest ?? false,
    includeReleaseNotes: overrides?.includeReleaseNotes ?? true,
    webhookUrl: overrides?.webhookUrl ?? '',
    webhookMethod: overrides?.webhookMethod ?? 'POST',
    webhookAuthHeaderName: overrides?.webhookAuthHeaderName ?? 'Authorization',
    webhookAuthHeaderValue: overrides?.webhookAuthHeaderValue ?? '',
    webhookTimeoutSec: overrides?.webhookTimeoutSec ?? 15,
    webhookWaitForReply: overrides?.webhookWaitForReply ?? true,
    webhookReplyPollUrl: overrides?.webhookReplyPollUrl ?? '',
    webhookReplyPollIntervalSec: overrides?.webhookReplyPollIntervalSec ?? 10,
  };
}

/**
 * Returns explicit notification channels if configured, otherwise synthesizes
 * a virtual default Telegram channel mirroring legacy `settings.telegramConfig`
 * so existing installations continue working without migration friction.
 */
export function resolveEffectiveNotificationChannels(
  settings: Pick<SettingsState, 'telegramConfig' | 'notificationChannels'>,
): NotificationChannelConfig[] {
  if (Array.isArray(settings.notificationChannels) && settings.notificationChannels.length > 0) {
    return settings.notificationChannels;
  }
  const tg = settings.telegramConfig;
  if (!tg || !tg.enabled || !tg.botToken?.trim() || !tg.targetChatId?.trim()) {
    return [];
  }
  return [
    createDefaultTelegramChannel(tg, {
      id: '__legacy_telegram_default__',
      name: tg.botUsername ? `Telegram (@${tg.botUsername.replace(/^@/, '')})` : 'Telegram (основной)',
      enabled: true,
      projectScope: 'all',
    }),
  ];
}

export function getMatchingNotificationChannels(
  channels: NotificationChannelConfig[],
  kind: TriggerEventKind,
  projectId?: string,
): NotificationChannelConfig[] {
  return channels.filter((ch) => {
    if (!ch.enabled) return false;
    if (!ch.events?.[kind]) return false;
    if (ch.projectScope !== 'all') {
      if (!projectId || !ch.projectScope.includes(projectId)) return false;
    }
    if (ch.type === 'telegram') {
      return Boolean(ch.telegramChatId?.trim());
    }
    if (ch.type === 'webhook') {
      return validateWebhookUrl(ch.webhookUrl || '').ok;
    }
    return false;
  });
}

export function validateWebhookUrl(rawUrl: string): { ok: boolean; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'Укажите URL вебхука (https://... или http://...).' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Поддерживаются только протоколы http:// и https://.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Некорректный формат URL вебхука.' };
  }
}

export function buildUnifiedNotificationEnvelope(
  payload: TriggerEventPayload,
  deviceName?: string | null,
  includeDeviceSignature = true,
): UnifiedNotificationEnvelope {
  const cleanDevice = includeDeviceSignature
    ? normalizeTelegramDeviceName(deviceName || payload.deviceName)
    : '';
  const wantsNotes = payload.includeReleaseNotes !== false;
  const release = payload.release
    ? wantsNotes
      ? payload.release
      : (() => {
          const { notes: _omitNotes, ...rest } = payload.release;
          return rest;
        })()
    : undefined;
  return {
    format: 'mwai-event-v1',
    eventId: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: payload.kind,
    timestamp: payload.timestampIso || new Date().toISOString(),
    deviceName: cleanDevice,
    deviceTag: buildTelegramDeviceTag(cleanDevice),
    projectId: payload.projectId,
    projectName: payload.projectName,
    title: payload.title,
    summary: payload.summary,
    actionRequired: payload.actionRequired,
    url: payload.url,
    repoUrl: payload.repoUrl,
    detailsMarkdown: payload.detailsMarkdown,
    rawDetailsMarkdown: payload.rawDetailsMarkdown,
    ...(release ? { release } : {}),
    availableActions: ['status', 'check', 'ci', 'plan', 'build', 'auto', 'watch', 'compact', 'stop', 'prompt'],
  };
}

/**
 * Parses an HTTP response body returned by a webhook endpoint (or reply-poll endpoint)
 * so external services can send back commands/replies analogously to Telegram.
 */
export function parseWebhookReplyBody(rawBody: string): ParsedWebhookReply {
  const trimmed = (rawBody ?? '').trim();
  if (!trimmed) return { hasReply: false, text: '' };

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      const actionRaw = typeof parsed.action === 'string' ? parsed.action.trim().toLowerCase() : '';
      const replyText =
        (typeof parsed.reply === 'string' && parsed.reply.trim()) ||
        (typeof parsed.text === 'string' && parsed.text.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        '';
      const targetDeviceTag =
        typeof parsed.targetDeviceTag === 'string'
          ? parsed.targetDeviceTag.trim().toLowerCase()
          : typeof parsed.deviceTag === 'string'
            ? parsed.deviceTag.trim().toLowerCase()
            : null;
      const validActions = new Set([
        'prompt',
        'stop',
        'build',
        'plan',
        'watch',
        'auto',
        'check',
        'ci',
        'compact',
        'status',
      ]);
      if (actionRaw && validActions.has(actionRaw)) {
        return {
          hasReply: true,
          action: actionRaw as ParsedWebhookReply['action'],
          text: replyText,
          targetDeviceTag,
        };
      }
      if (replyText) {
        return {
          hasReply: true,
          action: 'prompt',
          text: replyText,
          targetDeviceTag,
        };
      }
      // Generic {"ok": true} acknowledgment is not a user reply command
      return { hasReply: false, text: '' };
    }
  } catch {
    // Plain-text response fallback
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'ok' || lower === 'accepted' || lower === 'queued' || trimmed.length > 1000) {
    return { hasReply: false, text: '' };
  }
  return { hasReply: true, action: 'prompt', text: trimmed };
}
