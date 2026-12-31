import type {
  AgentPolicy,
  TelegramTriggerConfig,
  TriggerEventKind,
} from '../types/mwai';
import {
  DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE,
  renderTemplateString,
} from './templateVariables';
import { normalizeGitWebUrl } from './ciWatcher';

export interface TriggerReleaseAttachment {
  tagName: string;
  name?: string;
  url?: string;
  publishedAt?: string;
  notes?: string;
  assetsCount?: number;
  mergedWithCi?: boolean;
}

export interface TriggerEventPayload {
  kind: TriggerEventKind;
  projectId?: string;
  projectName: string;
  title: string;
  summary: string;
  actionRequired?: string;
  detailsMarkdown?: string;
  attachmentFilename?: string;
  rawDetailsMarkdown?: string;
  rawAttachmentFilename?: string;
  url?: string;
  repoUrl?: string;
  timestampIso?: string;
  deviceName?: string;
  aiAnalyzed?: boolean;
  release?: TriggerReleaseAttachment;
  includeReleaseNotes?: boolean;
}

export function normalizeTelegramDeviceName(raw?: string | null): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic short callback-safe routing tag (5 lowercase base36 chars)
 * derived from the device display label so inline button callbacks stay <= 64 bytes.
 */
export function buildTelegramDeviceTag(deviceName?: string | null): string {
  const clean = normalizeTelegramDeviceName(deviceName).toLowerCase();
  if (!clean) return '';
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).slice(0, 5).padStart(5, '0');
}

function utf8ByteLength(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).length;
  }
  return input.length;
}

/**
 * Encodes inline keyboard callback_data with an optional device tag:
 * `mw:mode:build` -> `mw@<tag>:mode:build`, strictly capped at 64 UTF-8 bytes.
 */
export function encodeTelegramCallbackData(rawData: string, deviceTag?: string | null): string {
  const tag = (deviceTag ?? '').trim().toLowerCase();
  const base = rawData.trim();
  const encoded =
    tag && base.startsWith('mw:')
      ? `mw@${tag}:${base.slice(3)}`
      : base;
  if (utf8ByteLength(encoded) <= 64) return encoded;
  const prefixLen = tag && base.startsWith('mw:') ? `mw@${tag}:`.length : 0;
  let clipped = encoded;
  while (clipped.length > prefixLen && utf8ByteLength(clipped) > 64) {
    clipped = clipped.slice(0, -1);
  }
  return clipped;
}

export function decodeTelegramCallbackData(rawData: string): {
  targetDeviceTag: string | null;
  data: string;
} {
  const trimmed = rawData.trim();
  const match = /^mw@([a-z0-9]{3,12}):(.*)$/i.exec(trimmed);
  if (match) {
    return {
      targetDeviceTag: match[1].toLowerCase(),
      data: `mw:${match[2]}`,
    };
  }
  return {
    targetDeviceTag: null,
    data: trimmed,
  };
}

export function formatTelegramDeviceLine(deviceName?: string | null): string {
  const clean = normalizeTelegramDeviceName(deviceName);
  return clean ? `💻 Устройство: ${clean}` : '';
}

/**
 * Appends/inserts the device signature line into a plain bot message if missing.
 */
export function withTelegramDeviceSignature(text: string, deviceName?: string | null): string {
  const line = formatTelegramDeviceLine(deviceName);
  if (!line) return text;
  if (/Устройство:/i.test(text)) return text;
  const parts = text.split('\n');
  if (parts.length <= 1) {
    return `${text}\n${line}`;
  }
  return [parts[0], line, ...parts.slice(1)].join('\n');
}

export function extractTargetDeviceFromText(text?: string | null): string | null {
  if (!text) return null;
  const match = /(?:💻\s*)?Устройство:\s*([^\n\r]+)/i.exec(text);
  if (!match) return null;
  const cleaned = normalizeTelegramDeviceName(match[1]);
  return cleaned || null;
}

export type TelegramRoutingReason =
  | 'callback_tag_match'
  | 'callback_tag_other'
  | 'explicit_target_match'
  | 'explicit_target_other'
  | 'reply_match'
  | 'reply_other'
  | 'untargeted';

export interface TelegramRoutingDecision {
  targetedToThisDevice: boolean;
  targetLabel: string | null;
  targetTag: string | null;
  reason: TelegramRoutingReason;
  effectiveText?: string;
}

export interface ExplicitTelegramDevicePrefix {
  targetQuery: string;
  restText: string;
}

/**
 * Parses explicit device addressing prefixes such as:
 * - `/to MWAR-T1 /status` or `/to "MWAR-T1 (Windows)" проверь логи`
 * - `/dev laptop /menu` or `/device #k9x2a`
 * - `#k9x2a /check`
 */
export function parseExplicitTelegramDevicePrefix(
  rawText?: string | null,
): ExplicitTelegramDevicePrefix | null {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return null;

  const cmdMatch = /^\/(?:to|dev|device)(?:@[a-z0-9_]+)?(?:\s+|$)([\s\S]*)$/i.exec(trimmed);
  if (cmdMatch) {
    const tail = cmdMatch[1].trim();
    if (!tail) return null;
    const quoted = /^["«']([^"»']+)["»'](?:\s+([\s\S]*))?$/.exec(tail);
    if (quoted) {
      const targetQuery = normalizeTelegramDeviceName(quoted[1]);
      if (!targetQuery) return null;
      return {
        targetQuery,
        restText: (quoted[2] ?? '').trim() || '/menu',
      };
    }
    const beforeSlash = /^([^\n/]+?)\s+(\/[\s\S]+)$/.exec(tail);
    if (beforeSlash) {
      const targetQuery = normalizeTelegramDeviceName(beforeSlash[1]);
      if (!targetQuery) return null;
      return {
        targetQuery,
        restText: beforeSlash[2].trim(),
      };
    }
    const sp = tail.search(/\s/);
    if (sp === -1) {
      const targetQuery = normalizeTelegramDeviceName(tail);
      return targetQuery ? { targetQuery, restText: '/menu' } : null;
    }
    const targetQuery = normalizeTelegramDeviceName(tail.slice(0, sp));
    return targetQuery
      ? {
          targetQuery,
          restText: tail.slice(sp + 1).trim() || '/menu',
        }
      : null;
  }

  const tagMatch = /^#([a-z0-9]{4,8})(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (tagMatch) {
    return {
      targetQuery: `#${tagMatch[1].toLowerCase()}`,
      restText: (tagMatch[2] ?? '').trim() || '/menu',
    };
  }

  return null;
}

export function matchesTelegramDeviceQuery(
  query: string,
  ownDeviceName?: string | null,
): boolean {
  const ownName = normalizeTelegramDeviceName(ownDeviceName);
  const ownTag = buildTelegramDeviceTag(ownName);
  const cleanQuery = normalizeTelegramDeviceName(query).toLowerCase();
  if (!cleanQuery) return false;
  if (cleanQuery.startsWith('#')) {
    const tagQ = cleanQuery.slice(1).trim();
    return Boolean(ownTag && tagQ.length >= 4 && ownTag === tagQ);
  }
  const ownLower = ownName.toLowerCase();
  if (!ownLower) return false;
  if (ownLower === cleanQuery) return true;
  if (ownTag && cleanQuery === ownTag) return true;
  return cleanQuery.length >= 3 && ownLower.includes(cleanQuery);
}

/**
 * Determines whether an incoming Telegram update should be handled by this device.
 * Priority: callback device tag -> explicit `/to` or `#tag` prefix -> replied-to / callback message signature -> untargeted.
 */
export function evaluateTelegramUpdateTarget(input: {
  ownDeviceName?: string | null;
  callbackData?: string | null;
  messageText?: string | null;
  isCallback?: boolean;
  replyToText?: string | null;
  callbackMessageText?: string | null;
}): TelegramRoutingDecision {
  const ownName = normalizeTelegramDeviceName(input.ownDeviceName);
  const ownTag = buildTelegramDeviceTag(ownName);

  if (input.isCallback && input.callbackData) {
    const decoded = decodeTelegramCallbackData(input.callbackData);
    if (decoded.targetDeviceTag) {
      const matches = Boolean(ownTag && decoded.targetDeviceTag === ownTag);
      return {
        targetedToThisDevice: matches,
        targetLabel: matches ? ownName || `#${decoded.targetDeviceTag}` : `#${decoded.targetDeviceTag}`,
        targetTag: decoded.targetDeviceTag,
        reason: matches ? 'callback_tag_match' : 'callback_tag_other',
      };
    }
  }

  if (!input.isCallback) {
    const explicit = parseExplicitTelegramDevicePrefix(
      input.messageText ?? input.callbackData,
    );
    if (explicit) {
      const matches = matchesTelegramDeviceQuery(explicit.targetQuery, ownName);
      const qLower = explicit.targetQuery.toLowerCase();
      return {
        targetedToThisDevice: matches,
        targetLabel: matches ? ownName || explicit.targetQuery : explicit.targetQuery,
        targetTag: matches
          ? ownTag || null
          : qLower.startsWith('#')
            ? qLower.slice(1)
            : buildTelegramDeviceTag(explicit.targetQuery) || null,
        reason: matches ? 'explicit_target_match' : 'explicit_target_other',
        effectiveText: explicit.restText,
      };
    }
  }

  const refText = input.isCallback ? input.callbackMessageText : input.replyToText;
  const refDevice = extractTargetDeviceFromText(refText);
  if (refDevice) {
    const refTag = buildTelegramDeviceTag(refDevice);
    const matches =
      (ownName.length > 0 && refDevice.toLowerCase() === ownName.toLowerCase()) ||
      (ownTag.length > 0 && refTag === ownTag);
    return {
      targetedToThisDevice: matches,
      targetLabel: refDevice,
      targetTag: refTag || null,
      reason: matches ? 'reply_match' : 'reply_other',
    };
  }

  return {
    targetedToThisDevice: true,
    targetLabel: null,
    targetTag: null,
    reason: 'untargeted',
  };
}

export interface TriggerEventDescriptor {
  kind: TriggerEventKind;
  label: string;
  description: string;
}

export interface TelegramBotCommandSpec {
  command: string;
  description: string;
}

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineButton[][];
}

export const TELEGRAM_BOT_COMMANDS: TelegramBotCommandSpec[] = [
  { command: 'menu', description: 'Интерактивное меню управления (проекты, модели, режимы)' },
  { command: 'devices', description: 'Список активных устройств и кнопки управления каждым' },
  { command: 'to', description: 'Адресная команда/сообщение устройству (/to ПК /status)' },
  { command: 'manual', description: 'Справка и .md-руководство со всеми командами и примерами' },
  { command: 'help', description: 'Краткая справка и .md-список всех команд' },
  { command: 'status', description: 'Статус активного чата/проекта, модели, Watch и CI' },
  { command: 'models', description: 'Список моделей и быстрый выбор (/model <номер|имя>)' },
  { command: 'providers', description: 'Список провайдеров (/provider <номер|имя>)' },
  { command: 'projects', description: 'Список проектов (/project <номер|имя>)' },
  { command: 'chats', description: 'Список чатов (/chat <номер|имя>, /newchat)' },
  { command: 'auto', description: 'Режим агента: Auto' },
  { command: 'build', description: 'Режим агента: Build' },
  { command: 'plan', description: 'Режим Plan и показ плана проекта' },
  { command: 'watch', description: 'Режим Watch (/watch on|off для авто-проверок)' },
  { command: 'check', description: 'Разовая проверка Watch прямо сейчас' },
  { command: 'ci', description: 'Проверить статус сборки CI' },
  { command: 'actions', description: 'Пользовательские слэш-команды (/run <команда>)' },
  { command: 'effort', description: 'Уровень размышлений (none, low, medium, high, xhigh)' },
  { command: 'compact', description: 'Сжать контекст текущего чата/проекта' },
  { command: 'stop', description: 'Остановить активную задачу и Watch' },
];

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
    kind: 'release_published',
    label: 'Новый релиз',
    description: 'Уведомлять при публикации нового релиза (если не объединён с успешным CI)',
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
    includeReleaseNotes: true,
    interactivePollingEnabled: true,
    pollIntervalSec: 4,
    events: {
      ci_failed: true,
      ci_passed: false,
      release_published: true,
      watch_alert: true,
      agent_finished: true,
      agent_approval_needed: true,
      agent_error: true,
    },
    profile: {
      name: 'mwai Assistant',
      shortDescription: 'Уведомления и управление проектами mwai',
      description: 'Бот рабочей станции mwai: следит за CI, событиями режима Watch и позволяет управлять режимами, действиями и агентом прямо из Telegram.',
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
  | { type: 'menu'; view?: 'main' | 'projects' | 'actions' | 'models' | 'providers' | 'chats' }
  | { type: 'list_devices' }
  | { type: 'help' }
  | { type: 'status' }
  | { type: 'stop' }
  | { type: 'watch_check' }
  | { type: 'watch_toggle' }
  | { type: 'watch_set'; running: boolean }
  | { type: 'ci_check' }
  | { type: 'compact' }
  | { type: 'plan'; switchPolicy?: boolean }
  | { type: 'set_policy'; policy: AgentPolicy }
  | { type: 'set_app_mode'; mode: 'chat' | 'agent' }
  | { type: 'set_effort'; effort: string }
  | { type: 'list_projects' }
  | { type: 'select_project'; query: string }
  | { type: 'list_chats' }
  | { type: 'select_chat'; query: string }
  | { type: 'new_chat'; title?: string }
  | { type: 'list_providers' }
  | { type: 'select_provider'; query: string }
  | { type: 'list_models' }
  | { type: 'select_model'; query: string }
  | { type: 'list_actions' }
  | { type: 'run_action'; command: string }
  | { type: 'sync_menu_commands' }
  | { type: 'prompt'; text: string };

function parsePolicyToken(raw: string): AgentPolicy | null {
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'auto' || cleaned === 'авто') return 'auto';
  if (cleaned === 'build' || cleaned === 'билд') return 'build';
  if (cleaned === 'plan' || cleaned === 'план') return 'plan';
  if (cleaned === 'watch' || cleaned === 'слежение') return 'watch';
  return null;
}

/**
 * Parses both Telegram bot slash commands (including `@bot_username` suffixes)
 * and inline-keyboard `callback_data` payloads into typed control actions.
 */
export function parseIncomingTelegramReply(rawText: string): ParsedTelegramReply {
  const decoded = decodeTelegramCallbackData(rawText);
  const trimmed = decoded.data.trim();
  const lower = trimmed.toLowerCase();

  // Inline keyboard callback_data
  if (lower === 'mw:menu') return { type: 'menu', view: 'main' };
  if (lower === 'mw:devices') return { type: 'list_devices' };
  if (lower === 'mw:projects') return { type: 'menu', view: 'projects' };
  if (lower === 'mw:actions') return { type: 'menu', view: 'actions' };
  if (lower === 'mw:models') return { type: 'menu', view: 'models' };
  if (lower === 'mw:providers') return { type: 'menu', view: 'providers' };
  if (lower === 'mw:chats') return { type: 'menu', view: 'chats' };
  if (lower === 'mw:status') return { type: 'status' };
  if (lower === 'mw:stop') return { type: 'stop' };
  if (lower === 'mw:check') return { type: 'watch_check' };
  if (lower === 'mw:watch_toggle') return { type: 'watch_toggle' };
  if (lower === 'mw:ci') return { type: 'ci_check' };
  if (lower === 'mw:compact') return { type: 'compact' };
  if (lower === 'mw:plan') return { type: 'plan' };
  if (lower === 'mw:help') return { type: 'help' };
  if (lower === 'mw:sync_cmds') return { type: 'sync_menu_commands' };
  if (lower.startsWith('mw:mode:')) {
    const pol = parsePolicyToken(lower.slice('mw:mode:'.length));
    if (pol) return { type: 'set_policy', policy: pol };
  }
  if (lower === 'mw:appmode:chat') return { type: 'set_app_mode', mode: 'chat' };
  if (lower === 'mw:appmode:agent') return { type: 'set_app_mode', mode: 'agent' };
  if (lower.startsWith('mw:proj:')) {
    return { type: 'select_project', query: trimmed.slice('mw:proj:'.length).trim() };
  }
  if (lower.startsWith('mw:chat:')) {
    return { type: 'select_chat', query: trimmed.slice('mw:chat:'.length).trim() };
  }
  if (lower.startsWith('mw:prov:')) {
    return { type: 'select_provider', query: trimmed.slice('mw:prov:'.length).trim() };
  }
  if (lower.startsWith('mw:model:')) {
    return { type: 'select_model', query: trimmed.slice('mw:model:'.length).trim() };
  }
  if (lower.startsWith('mw:act:')) {
    return { type: 'run_action', command: trimmed.slice('mw:act:'.length).trim() };
  }

  // Shorthand aliases without slash
  if (lower === 'меню' || lower === 'кнопки') return { type: 'menu', view: 'main' };
  if (lower === 'устройства') return { type: 'list_devices' };
  if (lower === 'статус') return { type: 'status' };
  if (lower === 'стоп') return { type: 'stop' };
  if (lower === 'проверить') return { type: 'watch_check' };
  if (lower === 'план') return { type: 'plan' };
  if (lower === 'модели') return { type: 'list_models' };
  if (lower === 'провайдеры') return { type: 'list_providers' };
  if (lower === 'чаты') return { type: 'list_chats' };
  if (lower === 'помощь' || lower === 'мануал' || lower === 'справка' || lower === 'команды' || lower === '?') {
    return { type: 'help' };
  }

  if (trimmed.startsWith('/')) {
    const firstSpace = trimmed.search(/\s/);
    const rawCmd = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
    const arg = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();
    const baseCmd = rawCmd.split('@')[0];

    if (baseCmd === '/menu' || baseCmd === '/start') return { type: 'menu', view: 'main' };
    if (baseCmd === '/devices' || baseCmd === '/устройства') return { type: 'list_devices' };
    if (baseCmd === '/help' || baseCmd === '/manual' || baseCmd === '/?') return { type: 'help' };
    if (baseCmd === '/status') return { type: 'status' };
    if (baseCmd === '/stop') return { type: 'stop' };
    if (baseCmd === '/check' || baseCmd === '/watch_check') return { type: 'watch_check' };
    if (baseCmd === '/watch_on') return { type: 'watch_set', running: true };
    if (baseCmd === '/watch_off') return { type: 'watch_set', running: false };
    if (baseCmd === '/ci') return { type: 'ci_check' };
    if (baseCmd === '/compact') return { type: 'compact' };
    if (baseCmd === '/auto') return { type: 'set_policy', policy: 'auto' };
    if (baseCmd === '/build') return { type: 'set_policy', policy: 'build' };
    if (baseCmd === '/watch') {
      const lowArg = arg.toLowerCase();
      if (lowArg === 'on' || lowArg === 'start' || lowArg === 'вкл') {
        return { type: 'watch_set', running: true };
      }
      if (lowArg === 'off' || lowArg === 'stop' || lowArg === 'выкл') {
        return { type: 'watch_set', running: false };
      }
      return { type: 'set_policy', policy: 'watch' };
    }
    if (baseCmd === '/plan') {
      return arg.toLowerCase() === 'show' || arg.toLowerCase() === 'показать'
        ? { type: 'plan' }
        : { type: 'plan', switchPolicy: true };
    }
    if (baseCmd === '/mode' || baseCmd === '/policy' || baseCmd === '/режим') {
      const pol = parsePolicyToken(arg);
      return pol ? { type: 'set_policy', policy: pol } : { type: 'menu', view: 'main' };
    }
    if (baseCmd === '/appmode' || baseCmd === '/workspace') {
      const lowArg = arg.toLowerCase();
      if (lowArg === 'chat' || lowArg === 'чат') return { type: 'set_app_mode', mode: 'chat' };
      if (lowArg === 'agent' || lowArg === 'агент' || lowArg === 'project' || lowArg === 'проект') {
        return { type: 'set_app_mode', mode: 'agent' };
      }
      return { type: 'status' };
    }
    if (baseCmd === '/effort' || baseCmd === '/think' || baseCmd === '/thinking') {
      return { type: 'set_effort', effort: arg };
    }
    if (baseCmd === '/projects') return { type: 'list_projects' };
    if (baseCmd === '/project') {
      return arg ? { type: 'select_project', query: arg } : { type: 'list_projects' };
    }
    if (baseCmd === '/chats') return { type: 'list_chats' };
    if (baseCmd === '/chat') {
      return arg ? { type: 'select_chat', query: arg } : { type: 'list_chats' };
    }
    if (baseCmd === '/newchat') {
      return { type: 'new_chat', title: arg || undefined };
    }
    if (baseCmd === '/providers') return { type: 'list_providers' };
    if (baseCmd === '/provider') {
      return arg ? { type: 'select_provider', query: arg } : { type: 'list_providers' };
    }
    if (baseCmd === '/models') return { type: 'list_models' };
    if (baseCmd === '/model') {
      return arg ? { type: 'select_model', query: arg } : { type: 'list_models' };
    }
    if (baseCmd === '/actions') return { type: 'list_actions' };
    if (baseCmd === '/run') {
      return arg ? { type: 'run_action', command: arg } : { type: 'list_actions' };
    }
  }

  return { type: 'prompt', text: trimmed };
}

export function buildTriggerQuickActionsMarkup(deviceName?: string): TelegramInlineKeyboardMarkup {
  const tag = buildTelegramDeviceTag(deviceName);
  const cb = (data: string) => encodeTelegramCallbackData(data, tag);
  return {
    inline_keyboard: [
      [
        { text: '🎛 Меню', callback_data: cb('mw:menu') },
        { text: '👁 Watch', callback_data: cb('mw:check') },
        { text: '📋 План', callback_data: cb('mw:plan') },
      ],
    ],
  };
}

export function buildTelegramInteractiveMenu(params: {
  view?: 'main' | 'projects' | 'actions' | 'models' | 'providers' | 'chats';
  deviceName?: string;
  projectName: string;
  projectId: string;
  policy: AgentPolicy;
  watchRunning: boolean;
  activeRequestsCount: number;
  projects: Array<{ id: string; name: string; policy: AgentPolicy }>;
  actions: Array<{ command: string; description: string }>;
  appMode?: 'chat' | 'agent';
  activeChatId?: string;
  activeChatTitle?: string;
  chats?: Array<{ id: string; title: string }>;
  providers?: Array<{ id: string; name: string; modelsCount?: number }>;
  selectedProviderId?: string;
  selectedProviderName?: string;
  models?: string[];
  selectedModel?: string;
  reasoningEffort?: string;
  notice?: string;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const view = params.view ?? 'main';
  const deviceTag = buildTelegramDeviceTag(params.deviceName);
  const deviceLine = formatTelegramDeviceLine(params.deviceName);
  const cb = (data: string) => encodeTelegramCallbackData(data, deviceTag);
  const modeMark = (p: AgentPolicy, label: string) =>
    params.policy === p ? `✓ ${label}` : label;

  if (view === 'projects') {
    const rows: TelegramInlineButton[][] = [];
    for (let i = 0; i < Math.min(params.projects.length, 12); i += 2) {
      const pair = params.projects.slice(i, i + 2).map((proj, j) => {
        const idx = i + j + 1;
        const active = proj.id === params.projectId && params.appMode !== 'chat' ? '✓ ' : '';
        return {
          text: `${active}${idx}. ${proj.name}`.slice(0, 32),
          callback_data: cb(`mw:proj:${idx}`),
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '💬 Чаты', callback_data: cb('mw:chats') },
      { text: '⬅️ Назад в меню', callback_data: cb('mw:menu') },
    ]);

    const lines = [
      '📁 Выбор активного проекта mwai',
      deviceLine,
      `Сейчас выбран: ${params.projectName} (${params.policy.toUpperCase()})`,
      '',
      ...params.projects.slice(0, 12).map(
        (p, idx) =>
          `${p.id === params.projectId ? '▶' : '•'} ${idx + 1}. ${p.name} [${p.policy.toUpperCase()}]`,
      ),
    ].filter((l, i) => l !== '' || i > 1);
    if (params.notice) lines.push('', params.notice);
    return {
      text: lines.join('\n').slice(0, 3800),
      replyMarkup: { inline_keyboard: rows },
    };
  }

  if (view === 'chats') {
    const chats = params.chats ?? [];
    const rows: TelegramInlineButton[][] = [];
    for (let i = 0; i < Math.min(chats.length, 12); i += 2) {
      const pair = chats.slice(i, i + 2).map((ch, j) => {
        const idx = i + j + 1;
        const active = ch.id === params.activeChatId && params.appMode === 'chat' ? '✓ ' : '';
        return {
          text: `${active}${idx}. ${ch.title}`.slice(0, 32),
          callback_data: cb(`mw:chat:${idx}`),
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '📁 Проекты', callback_data: cb('mw:projects') },
      { text: '⬅️ Назад в меню', callback_data: cb('mw:menu') },
    ]);

    const lines = [
      '💬 Обычные чаты mwai',
      deviceLine,
      chats.length > 0
        ? `Переключите чат кнопкой или командой /chat <номер|имя>, либо создайте /newchat.`
        : 'Чатов пока нет — создайте командой /newchat.',
      '',
      ...chats.slice(0, 12).map(
        (c, idx) => `${c.id === params.activeChatId ? '▶' : '•'} ${idx + 1}. ${c.title}`,
      ),
    ].filter((l, i) => l !== '' || i > 1);
    if (params.notice) lines.push('', params.notice);
    return {
      text: lines.join('\n').slice(0, 3800),
      replyMarkup: { inline_keyboard: rows },
    };
  }

  if (view === 'models') {
    const models = params.models ?? [];
    const rows: TelegramInlineButton[][] = [];
    for (let i = 0; i < Math.min(models.length, 16); i += 2) {
      const pair = models.slice(i, i + 2).map((m, j) => {
        const idx = i + j + 1;
        const active = m === params.selectedModel ? '✓ ' : '';
        return {
          text: `${active}${idx}. ${m}`.slice(0, 32),
          callback_data: cb(`mw:model:${idx}`),
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '🔌 Провайдеры', callback_data: cb('mw:providers') },
      { text: '⬅️ Назад в меню', callback_data: cb('mw:menu') },
    ]);

    const lines = [
      `🤖 Модели (${params.selectedProviderName || 'провайдер'})`,
      deviceLine,
      `Текущая модель: ${params.selectedModel || '—'}${params.reasoningEffort ? ` · размышления: ${params.reasoningEffort}` : ''}`,
      '',
      ...models.slice(0, 20).map(
        (m, idx) => `${m === params.selectedModel ? '▶' : '•'} ${idx + 1}. ${m}`,
      ),
      models.length > 20 ? `…и ещё ${models.length - 20} (доступны через /model <имя>)` : '',
    ].filter((l, i) => l !== '' || (i > 1 && i < 4));
    if (params.notice) lines.push('', params.notice);
    return {
      text: lines.join('\n').slice(0, 3800),
      replyMarkup: { inline_keyboard: rows },
    };
  }

  if (view === 'providers') {
    const providers = params.providers ?? [];
    const rows: TelegramInlineButton[][] = [];
    for (let i = 0; i < Math.min(providers.length, 12); i += 2) {
      const pair = providers.slice(i, i + 2).map((p, j) => {
        const idx = i + j + 1;
        const active = p.id === params.selectedProviderId ? '✓ ' : '';
        return {
          text: `${active}${idx}. ${p.name}`.slice(0, 32),
          callback_data: cb(`mw:prov:${idx}`),
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '🤖 Модели', callback_data: cb('mw:models') },
      { text: '⬅️ Назад в меню', callback_data: cb('mw:menu') },
    ]);

    const lines = [
      '🔌 Провайдеры LLM',
      deviceLine,
      `Активный: ${params.selectedProviderName || '—'}`,
      '',
      ...providers.slice(0, 12).map(
        (p, idx) =>
          `${p.id === params.selectedProviderId ? '▶' : '•'} ${idx + 1}. ${p.name}${typeof p.modelsCount === 'number' ? ` (${p.modelsCount} мод.)` : ''}`,
      ),
    ].filter((l, i) => l !== '' || i > 1);
    if (params.notice) lines.push('', params.notice);
    return {
      text: lines.join('\n').slice(0, 3800),
      replyMarkup: { inline_keyboard: rows },
    };
  }

  if (view === 'actions') {
    const rows: TelegramInlineButton[][] = [];
    for (let i = 0; i < Math.min(params.actions.length, 8); i += 2) {
      const pair = params.actions.slice(i, i + 2).map((act) => ({
        text: `⚡ ${act.command}`.slice(0, 28),
        callback_data: cb(`mw:act:${act.command.slice(0, 40)}`),
      }));
      rows.push(pair);
    }
    rows.push([
      { text: '🗜 Сжать контекст', callback_data: cb('mw:compact') },
      { text: '🚀 Проверить CI', callback_data: cb('mw:ci') },
    ]);
    rows.push([
      { text: '🔄 Обновить /команды', callback_data: cb('mw:sync_cmds') },
      { text: '⬅️ Назад', callback_data: cb('mw:menu') },
    ]);

    const lines = [
      `⚡ Действия для «${params.projectName}»`,
      deviceLine,
      params.actions.length > 0
        ? 'Нажмите кнопку или отправьте `/run /команда`:'
        : 'Пользовательских слэш-команд пока нет — используйте быстрые системные действия ниже.',
      ...params.actions
        .slice(0, 8)
        .map((a) => `• ${a.command} — ${a.description}`),
    ].filter(Boolean);
    if (params.notice) lines.push('', params.notice);
    return {
      text: lines.join('\n').slice(0, 3800),
      replyMarkup: { inline_keyboard: rows },
    };
  }

  const scopeHeader =
    params.appMode === 'chat'
      ? `💬 Чат: ${params.activeChatTitle || 'Чат'}`
      : `📁 Проект: ${params.projectName} (${params.policy.toUpperCase()})`;
  const lines = [
    `🎛 mwai · ${scopeHeader}`,
    deviceLine,
    params.selectedModel
      ? `Модель: ${params.selectedModel}${params.selectedProviderName ? ` (${params.selectedProviderName})` : ''}`
      : '',
    `Watch: ${params.watchRunning ? 'активен' : 'выкл'} · Активных задач: ${params.activeRequestsCount}`,
    `Команды: /devices · /to ${deviceTag ? `#${deviceTag}` : '<ПК>'} <текст> · /help`,
  ].filter(Boolean);
  if (params.notice) {
    lines.push('', params.notice);
  }

  return {
    text: lines.join('\n').slice(0, 3800),
    replyMarkup: {
      inline_keyboard: [
        [
          { text: modeMark('auto', 'Auto'), callback_data: cb('mw:mode:auto') },
          { text: modeMark('build', 'Build'), callback_data: cb('mw:mode:build') },
          { text: modeMark('plan', 'Plan'), callback_data: cb('mw:mode:plan') },
          { text: modeMark('watch', 'Watch'), callback_data: cb('mw:mode:watch') },
        ],
        [
          { text: '👁 Проверить Watch', callback_data: cb('mw:check') },
          {
            text: params.watchRunning ? '⏹ Остановить Watch' : '▶ Авто-Watch',
            callback_data: cb('mw:watch_toggle'),
          },
        ],
        [
          { text: '🚀 Статус CI', callback_data: cb('mw:ci') },
          { text: '📋 План', callback_data: cb('mw:plan') },
          { text: '🗜 Сжать', callback_data: cb('mw:compact') },
        ],
        [
          { text: `📁 Проекты (${params.projects.length})`, callback_data: cb('mw:projects') },
          { text: '💬 Чаты', callback_data: cb('mw:chats') },
          { text: '🤖 Модели', callback_data: cb('mw:models') },
        ],
        [
          { text: `⚡ Действия (${params.actions.length})`, callback_data: cb('mw:actions') },
          { text: '📊 Статус', callback_data: cb('mw:status') },
          { text: '📖 Справка', callback_data: cb('mw:help') },
          { text: '⏹ Стоп', callback_data: cb('mw:stop') },
        ],
      ],
    },
  };
}

export function buildTelegramDeviceCard(params: {
  deviceName: string;
  appMode: 'chat' | 'agent';
  activeProjectName?: string;
  activePolicy?: AgentPolicy;
  activeChatTitle?: string;
  watchRunning?: boolean;
  activeWatchCount?: number;
  activeRequestsCount: number;
  selectedModel?: string;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const cleanName = normalizeTelegramDeviceName(params.deviceName) || 'Устройство';
  const tag = buildTelegramDeviceTag(cleanName);
  const cb = (data: string) => encodeTelegramCallbackData(data, tag);
  const focus =
    params.appMode === 'chat'
      ? `Чат «${params.activeChatTitle || '—'}»`
      : `Проект «${params.activeProjectName || '—'}» (${(params.activePolicy || 'auto').toUpperCase()})`;
  const watchLabel =
    typeof params.activeWatchCount === 'number' && params.activeWatchCount > 0
      ? `активен (${params.activeWatchCount} проект.)`
      : params.watchRunning
        ? 'активен'
        : 'выкл';
  const lines = [
    `💻 Устройство: ${cleanName}${tag ? ` (#${tag})` : ''}`,
    `Фокус: ${focus}`,
    params.selectedModel ? `Модель: ${params.selectedModel}` : '',
    `Watch: ${watchLabel} · Активных задач: ${params.activeRequestsCount}`,
    tag
      ? `Адресный вызов: ответьте на это сообщение или напишите /to #${tag} <сообщение>`
      : 'Адресный вызов: ответьте (Reply) на это сообщение',
  ].filter(Boolean);

  return {
    text: lines.join('\n'),
    replyMarkup: {
      inline_keyboard: [
        [
          { text: `🎛 Меню`, callback_data: cb('mw:menu') },
          { text: '📊 Статус', callback_data: cb('mw:status') },
          { text: '📁 Проекты', callback_data: cb('mw:projects') },
        ],
      ],
    },
  };
}

export interface TelegramManualContext {
  deviceName?: string;
  appMode?: 'chat' | 'agent';
  activeProjectName?: string;
  activePolicy?: AgentPolicy;
  activeChatTitle?: string;
  selectedProviderName?: string;
  selectedModel?: string;
  reasoningEffort?: string;
  projects?: Array<{ name: string; policy: AgentPolicy }>;
  chats?: Array<{ title: string }>;
  providers?: Array<{ name: string }>;
  models?: string[];
  customActions?: Array<{ command: string; kind: 'prompt' | 'shell'; description: string }>;
}

export function buildTelegramManual(ctx: TelegramManualContext = {}): {
  shortText: string;
  markdown: string;
} {
  const scopeLabel =
    ctx.appMode === 'chat'
      ? `Чат «${ctx.activeChatTitle || '—'}»`
      : `Проект «${ctx.activeProjectName || '—'}» (${(ctx.activePolicy || 'auto').toUpperCase()})`;
  const modelLabel = ctx.selectedModel
    ? `${ctx.selectedModel}${ctx.selectedProviderName ? ` (${ctx.selectedProviderName})` : ''}`
    : '—';
  const deviceLine = formatTelegramDeviceLine(ctx.deviceName);

  const shortText = [
    `📖 Команды Telegram для mwai (работают вне контекста чата)`,
    deviceLine,
    `Сейчас: ${scopeLabel} · ${modelLabel}`,
    '',
    'Несколько устройств (1 общий бот):',
    '• /devices — какие устройства онлайн и кнопки меню каждого',
    '• /to <устройство|#тег> <команда или текст> — обращение к конкретному ПК/телефону',
    '• Ответ (Reply) на уведомление или кнопка под ним тоже идут только на нужное устройство',
    '',
    'Управление контекстом и проектами:',
    '• /project <номер|имя> — выбрать проект (список: /projects)',
    '• /chat <номер|имя> · /newchat [имя] — чат (список: /chats)',
    '• /model <номер|имя> · /provider <номер|имя> — модель/провайдер (/models, /providers)',
    '• /effort <none|low|medium|high|xhigh> — глубина размышлений',
    '',
    'Режимы, CI и задачи:',
    '• /auto · /build · /plan · /watch — политика агента (/watch on|off)',
    '• /ci · /check — статус CI и проверка Watch',
    '• /run <команда> — запуск слэш-действия (/actions)',
    '• /compact · /stop · /status · /menu — сжатие, стоп, статус, кнопки',
    '',
    '📎 Полный справочник со всеми примерами, списками и кастомными командами — в прикреплённом .md файле.',
  ]
    .filter((l, i) => l !== '' || i > 1)
    .join('\n');

  const mdLines: string[] = [
    '# Справочник управления mwai из Telegram (/manual)',
    '',
    'Все команды ниже выполняются напрямую в приложении **без засорения контекста** текущего чата или проекта.',
    '',
    '## Текущее состояние',
    ...(ctx.deviceName ? [`- **Устройство:** ${normalizeTelegramDeviceName(ctx.deviceName)}`] : []),
    `- **Активный фокус:** ${scopeLabel}`,
    `- **Провайдер / модель:** ${modelLabel}`,
    `- **Размышления (effort):** ${ctx.reasoningEffort || 'medium'}`,
    '',
    '## 1. Проекты, чаты и режим работы',
    '| Команда | Пример | Что делает |',
    '|---|---|---|',
    '| `/projects` | `/projects` | Показать список проектов с кнопками |',
    '| `/project <номер\|имя>` | `/project 1` или `/project mwai` | Переключиться на проект (включает режим Агента) |',
    '| `/chats` | `/chats` | Показать обычные чаты |',
    '| `/chat <номер\|имя>` | `/chat 2` | Переключиться на чат (включает режим Чата) |',
    '| `/newchat [название]` | `/newchat Идеи по UI` | Создать новый чат и сразу перейти в него |',
    '| `/appmode <chat\|agent>` | `/appmode chat` | Переключить интерфейс между Чатом и Проектом |',
    '',
    '## 2. Провайдеры, модели и размышления',
    '| Команда | Пример | Что делает |',
    '|---|---|---|',
    '| `/providers` | `/providers` | Список настроенных провайдеров |',
    '| `/provider <номер\|имя>` | `/provider llama` | Выбрать активный провайдер |',
    '| `/models` | `/models` | Список моделей активного провайдера |',
    '| `/model <номер\|имя>` | `/model glimmer15` или `/model 2` | Выбрать модель (ищет и по всем провайдерам) |',
    '| `/effort <уровень>` | `/effort high` | Уровень размышлений (`none`, `low`, `medium`, `high`, `xhigh`) |',
    '',
    '## 3. Политика агента, Watch, CI и управление',
    '| Команда | Пример | Что делает |',
    '|---|---|---|',
    '| `/auto` `/build` `/plan` `/watch` | `/build` | Переключить политику проекта |',
    '| `/watch on` / `/watch off` | `/watch on` | Включить или остановить фоновый мониторинг Watch |',
    '| `/check` | `/check` | Разовая проверка Git + CI и обновление `OVERVIEW.md` |',
    '| `/ci` | `/ci` | Статус последнего CI (при падении пришлёт `.md` с ошибками) |',
    '| `/plan [show]` | `/plan show` | Показать текущий план проекта (без смены режима с `show`) |',
    '| `/compact` | `/compact` | Сжать контекст активного чата или проекта |',
    '| `/stop` | `/stop` | Остановить генерацию / агента и Watch |',
    '| `/devices` | `/devices` | Карточки всех подключённых устройств |',
    '| `/to <устройство> <текст>` | `/to MainPC /status` | Отправить команду или сообщение конкретному устройству |',
    '| `/status` `/menu` `/manual` | `/manual` | Статус, интерактивные кнопки или эта справка (`/?`, `/help`) |',
    '',
  ];

  if (ctx.projects && ctx.projects.length > 0) {
    mdLines.push('## Доступные проекты');
    ctx.projects.forEach((p, idx) => {
      mdLines.push(`${idx + 1}. **${p.name}** [${p.policy.toUpperCase()}] — \`/project ${idx + 1}\``);
    });
    mdLines.push('');
  }

  if (ctx.chats && ctx.chats.length > 0) {
    mdLines.push('## Доступные чаты');
    ctx.chats.slice(0, 20).forEach((c, idx) => {
      mdLines.push(`${idx + 1}. **${c.title}** — \`/chat ${idx + 1}\``);
    });
    mdLines.push('');
  }

  if (ctx.providers && ctx.providers.length > 0) {
    mdLines.push('## Провайдеры');
    ctx.providers.forEach((p, idx) => {
      mdLines.push(`${idx + 1}. **${p.name}** — \`/provider ${idx + 1}\``);
    });
    mdLines.push('');
  }

  if (ctx.models && ctx.models.length > 0) {
    mdLines.push(`## Модели (${ctx.selectedProviderName || 'активный провайдер'})`);
    ctx.models.slice(0, 40).forEach((m, idx) => {
      mdLines.push(`${idx + 1}. \`${m}\` — \`/model ${idx + 1}\``);
    });
    mdLines.push('');
  }

  mdLines.push('## Пользовательские слэш-команды (`/actions`, `/run <команда>`)');
  if (ctx.customActions && ctx.customActions.length > 0) {
    for (const act of ctx.customActions) {
      const cmd = act.command.startsWith('/') ? act.command : `/${act.command}`;
      mdLines.push(
        `- \`${cmd}\` (${act.kind}) — ${act.description || 'без описания'}. Запуск: \`/run ${cmd}\``,
      );
    }
  } else {
    mdLines.push('_Пользовательских команд пока нет — добавьте их в Настройках → Команды._');
  }
  mdLines.push('');
  mdLines.push('---');
  mdLines.push('Обычное текстовое сообщение без `/` отправляется напрямую в текущий выбранный чат или проект.');

  return {
    shortText,
    markdown: mdLines.join('\n'),
  };
}

export function formatTelegramHelpText(): string {
  return buildTelegramManual().shortText;
}

const TELEGRAM_OFFSET_STORAGE_PREFIX = 'mwai_tg_offset_v1_';

export function buildTelegramOffsetStorageKey(botToken: string): string {
  const clean = botToken.trim();
  const botIdPart = clean.split(':')[0] || 'bot';
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${TELEGRAM_OFFSET_STORAGE_PREFIX}${botIdPart}_${(hash >>> 0).toString(16)}`;
}

export function loadSavedTelegramOffset(botToken: string): number | null {
  try {
    if (typeof localStorage === 'undefined' || !botToken.trim()) return null;
    const raw = localStorage.getItem(buildTelegramOffsetStorageKey(botToken));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSavedTelegramOffset(botToken: string, offset: number): void {
  try {
    if (typeof localStorage === 'undefined' || !botToken.trim()) return;
    if (Number.isInteger(offset) && offset > 0) {
      localStorage.setItem(buildTelegramOffsetStorageKey(botToken), String(offset));
    }
  } catch {
    // ignore storage errors
  }
}

const KIND_EMOJI: Record<TriggerEventKind, string> = {
  ci_failed: '❌',
  ci_passed: '✅',
  release_published: '🚀',
  watch_alert: '👁️',
  agent_finished: '🤖',
  agent_approval_needed: '⚠️',
  agent_error: '🚨',
};

/**
 * Condenses arbitrary markdown/agent text into a crisp, essential Telegram summary
 * (strips code fences/headings, keeps meaningful first lines up to maxChars).
 */
export function summarizeForTelegramMessage(raw: string, maxChars = 420): string {
  const withoutFences = raw.replace(/```[\s\S]*?```/g, '').trim();
  const lines = withoutFences
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^\s*\|[-:\s|]+\|\s*$/, '')
        .replace(/^\s*[-*•]\s+/, '• ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trim(),
    )
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith('http://') &&
        !line.startsWith('https://') &&
        !/^\|.*\|$/.test(line),
    );

  const picked: string[] = [];
  let total = 0;

  const clipCleanly = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    // Prefer complete sentence inside limit
    const head = text.slice(0, limit);
    const sentenceMatches = [...head.matchAll(/[.!?…](?=\s|$)/g)];
    if (sentenceMatches.length > 0) {
      const lastEnd = (sentenceMatches[sentenceMatches.length - 1].index ?? 0) + 1;
      if (lastEnd >= Math.min(40, limit * 0.4)) {
        return head.slice(0, lastEnd).trimEnd();
      }
    }
    const lastSpace = head.lastIndexOf(' ');
    if (lastSpace > 24) {
      return `${head.slice(0, lastSpace).trimEnd()}…`;
    }
    return `${head.slice(0, Math.max(20, limit - 1)).trimEnd()}…`;
  };

  for (const line of lines) {
    if (picked.length >= 4) break;
    const remaining = maxChars - total;
    if (remaining <= 28) break;
    if (line.length > remaining) {
      if (picked.length === 0) {
        picked.push(clipCleanly(line, remaining));
      } else {
        const fitted = clipCleanly(line, remaining);
        if (!fitted.endsWith('…')) {
          picked.push(fitted);
        }
      }
      break;
    }
    picked.push(line);
    total += line.length + 1;
  }

  const joined = picked.join('\n').trim();
  if (joined) return joined;
  const fallback = raw.replace(/\s+/g, ' ').trim();
  return clipCleanly(fallback, maxChars);
}

const DEFAULT_EXPECTED_ACTION: Partial<Record<TriggerEventKind, string>> = {
  agent_approval_needed: 'подтвердите или отклоните команду в mwai.',
  ci_failed: 'проверьте ошибки во вложении или отправьте команду на исправление.',
  agent_error: 'уточните задачу или проверьте провайдера/доступ.',
};

function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeHttpLink(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  const normalized = normalizeGitWebUrl(trimmed) ?? trimmed;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function extractRepoDisplayLabel(repoUrl: string): string {
  try {
    const normalized = normalizeGitWebUrl(repoUrl) ?? repoUrl;
    const parsed = new URL(normalized);
    const cleaned = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
    return cleaned || normalized;
  } catch {
    return repoUrl;
  }
}

function summarizeReleaseNotesForTelegram(raw?: string | null, maxChars = 1600): string {
  const cleanedLines = (raw ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .map((line) =>
      line
        .replace(/^#{1,6}\s*/, '')
        .replace(/^\s*[-*•]\s+/, '• ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trimEnd(),
    )
    .filter((line) => line.trim().length > 0);
  if (cleanedLines.length === 0) return '';
  const out: string[] = [];
  let len = 0;
  let truncated = false;
  for (const line of cleanedLines) {
    const trimmed = line.trim();
    const nextLen = len + (out.length > 0 ? 1 : 0) + trimmed.length;
    if (nextLen > maxChars) {
      truncated = true;
      const rem = maxChars - len - (out.length > 0 ? 1 : 0);
      if (rem > 28) {
        out.push(`${trimmed.slice(0, rem - 1).trimEnd()}…`);
      } else if (out.length === 0) {
        out.push(`${trimmed.slice(0, Math.max(20, maxChars - 1)).trimEnd()}…`);
      }
      break;
    }
    out.push(trimmed);
    len = nextLen;
  }
  const joined = out.join('\n').trim();
  if (truncated && joined) {
    return `${joined}\n… (полный список изменений — в .md и на странице релиза)`;
  }
  return joined;
}

export function formatTelegramTriggerMessage(
  payload: TriggerEventPayload,
  customTemplate?: string | null,
): string {
  const emoji = KIND_EMOJI[payload.kind] || '🔔';
  const shortSummary = summarizeForTelegramMessage(payload.summary, 420);
  const expected =
    payload.actionRequired !== undefined
      ? payload.actionRequired.trim()
      : DEFAULT_EXPECTED_ACTION[payload.kind] || '';

  const deviceName = (payload.deviceName || '').trim();
  const deviceLine = formatTelegramDeviceLine(payload.deviceName);
  const url = sanitizeHttpLink(payload.url);
  const repoUrl = sanitizeHttpLink(payload.repoUrl);
  const effectiveRepoLine =
    repoUrl && repoUrl !== url ? `📦 Репозиторий: ${repoUrl}` : '';
  const rel = payload.release;
  const relUrl = sanitizeHttpLink(rel?.url);
  const relTag = (rel?.tagName || '').trim();
  const relTitlePart = rel?.name?.trim() && rel.name.trim() !== relTag ? ` — ${rel.name.trim()}` : '';
  const releaseLine = relTag
    ? `🚀 Релиз: ${relTag}${relTitlePart}${relUrl && relUrl !== url ? ` (${relUrl})` : ''}`
    : '';
  const wantsNotes = payload.includeReleaseNotes !== false;
  const releaseNotes = rel && wantsNotes ? summarizeReleaseNotesForTelegram(rel.notes, 1100) : '';
  const title = payload.title.trim();
  const nowTime = new Date().toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const template = customTemplate?.trim() || DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE;
  const hasReleaseLineToken = /\{\{\s*release_line\s*\}\}/i.test(template);
  const hasReleaseNotesToken = /\{\{\s*release_notes\s*\}\}/i.test(template);
  let rendered = renderTemplateString(
    template,
    {
      emoji,
      project_name: payload.projectName,
      event_kind: payload.kind,
      title,
      summary: shortSummary,
      summary_line: shortSummary ? `Итог: ${shortSummary}` : '',
      action_required: expected,
      action_line: expected ? `Ожидается от вас: ${expected}` : '',
      device_name: deviceName,
      device_line: deviceLine,
      url,
      url_line: url ? `🔗 ${url}` : '',
      repo_url: repoUrl,
      repo_url_line: effectiveRepoLine,
      release_line: releaseLine,
      release_notes: releaseNotes ? `Описание обновления:\n${releaseNotes}` : '',
      timestamp: nowTime,
    },
    { dropEmptyTokenLines: true },
  );
  const extraParts: string[] = [];
  if (releaseLine && !hasReleaseLineToken && !rendered.includes(relTag)) {
    extraParts.push(releaseLine);
  }
  if (releaseNotes && !hasReleaseNotesToken) {
    extraParts.push(`Описание обновления (${relTag}):\n${releaseNotes}`);
  }
  if (extraParts.length > 0) {
    rendered = `${rendered}\n\n${extraParts.join('\n')}`;
  }
  return rendered.slice(0, 2200);
}

/**
 * Formats a trigger notification using Telegram Bot API HTML parse_mode so the project name
 * links directly to the repository (when `repoUrl` is known) and CI / repository links are clickable.
 */
export function formatTelegramTriggerMessageHtml(
  payload: TriggerEventPayload,
  customTemplate?: string | null,
): string {
  const emoji = KIND_EMOJI[payload.kind] || '🔔';
  const shortSummary = summarizeForTelegramMessage(payload.summary, 420);
  const expected =
    payload.actionRequired !== undefined
      ? payload.actionRequired.trim()
      : DEFAULT_EXPECTED_ACTION[payload.kind] || '';

  const deviceName = (payload.deviceName || '').trim();
  const deviceLine = formatTelegramDeviceLine(payload.deviceName);
  const url = sanitizeHttpLink(payload.url);
  const repoUrl = sanitizeHttpLink(payload.repoUrl);
  const title = payload.title.trim();
  const nowTime = new Date().toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const escapedProject = escapeTelegramHtml(payload.projectName);
  const linkedProject = repoUrl
    ? `<a href="${escapeTelegramHtml(repoUrl)}">${escapedProject}</a>`
    : escapedProject;

  const isGitLabUrl = /gitlab/i.test(url) || /\/-\/pipelines/i.test(url);
  const isReleaseUrl = /\/releases\/(?:tag\/)?/i.test(url) && !/\/actions\/|\/pipelines/i.test(url);
  const urlLinkLabel =
    repoUrl && url === repoUrl
      ? 'Открыть репозиторий'
      : isReleaseUrl
        ? 'Открыть релиз'
        : /\/actions\/|\/pipelines/i.test(url)
          ? isGitLabUrl
            ? 'Открыть пайплайн в GitLab'
            : 'Открыть запуск на GitHub'
          : 'Открыть событие';

  const urlLineHtml = url
    ? `🔗 <a href="${escapeTelegramHtml(url)}">${escapeTelegramHtml(urlLinkLabel)}</a>`
    : '';
  const repoLineHtml =
    repoUrl && repoUrl !== url
      ? `📦 Репозиторий: <a href="${escapeTelegramHtml(repoUrl)}">${escapeTelegramHtml(extractRepoDisplayLabel(repoUrl))}</a>`
      : '';

  const rel = payload.release;
  const relTag = (rel?.tagName || '').trim();
  const relUrl = sanitizeHttpLink(rel?.url);
  const relLabel = rel?.name?.trim() && rel.name.trim() !== relTag
    ? `${relTag} — ${rel.name.trim()}`
    : relTag;
  const releaseLineHtml = relTag
    ? relUrl
      ? `🚀 Релиз: <a href="${escapeTelegramHtml(relUrl)}">${escapeTelegramHtml(relLabel)}</a>`
      : `🚀 Релиз: <b>${escapeTelegramHtml(relLabel)}</b>`
    : '';
  const wantsNotes = payload.includeReleaseNotes !== false;
  const cleanReleaseNotes = rel && wantsNotes ? summarizeReleaseNotesForTelegram(rel.notes, 2000) : '';
  const releaseNotesHtml = cleanReleaseNotes
    ? `<b>Описание обновления (${escapeTelegramHtml(relTag)}):</b>\n<blockquote expandable>${escapeTelegramHtml(cleanReleaseNotes)}</blockquote>`
    : '';

  // Escape literal HTML in template first while preserving {{token}} placeholders
  const rawTemplate = customTemplate?.trim() || DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE;
  const hasReleaseLineToken = /\{\{\s*release_line\s*\}\}/i.test(rawTemplate);
  const hasReleaseNotesToken = /\{\{\s*release_notes\s*\}\}/i.test(rawTemplate);
  const escapedTemplate = rawTemplate
    .split(/(\{\{\s*[a-z0-9_]+\s*\}\})/gi)
    .map((part, idx) => (idx % 2 === 1 ? part : escapeTelegramHtml(part)))
    .join('');

  let rendered = renderTemplateString(
    escapedTemplate,
    {
      emoji: escapeTelegramHtml(emoji),
      project_name: linkedProject,
      event_kind: escapeTelegramHtml(payload.kind),
      title: escapeTelegramHtml(title),
      summary: escapeTelegramHtml(shortSummary),
      summary_line: shortSummary ? `Итог: ${escapeTelegramHtml(shortSummary)}` : '',
      action_required: escapeTelegramHtml(expected),
      action_line: expected ? `Ожидается от вас: ${escapeTelegramHtml(expected)}` : '',
      device_name: escapeTelegramHtml(deviceName),
      device_line: escapeTelegramHtml(deviceLine),
      url: url ? escapeTelegramHtml(url) : '',
      url_line: urlLineHtml,
      repo_url: repoUrl ? escapeTelegramHtml(repoUrl) : '',
      repo_url_line: repoLineHtml,
      release_line: releaseLineHtml,
      release_notes: releaseNotesHtml,
      timestamp: escapeTelegramHtml(nowTime),
    },
    { dropEmptyTokenLines: true },
  );

  const appendHtml: string[] = [];
  if (releaseLineHtml && !hasReleaseLineToken && !rendered.includes(escapeTelegramHtml(relTag))) {
    appendHtml.push(releaseLineHtml);
  }
  if (releaseNotesHtml && !hasReleaseNotesToken) {
    appendHtml.push(releaseNotesHtml);
  }
  if (appendHtml.length > 0) {
    const candidate = `${rendered}\n\n${appendHtml.join('\n')}`;
    if (candidate.length <= 3800) {
      rendered = candidate;
    } else if (releaseLineHtml && `${rendered}\n\n${releaseLineHtml}`.length <= 3800) {
      rendered = `${rendered}\n\n${releaseLineHtml}`;
    }
  }
  return rendered.length <= 3800 ? rendered : rendered.slice(0, 3800);
}

export function buildCiFailureDigestMarkdown(params: {
  projectName: string;
  summary: string;
  rawOutput: string;
  runId?: number | string | null;
  branch?: string | null;
  webUrl?: string | null;
}): string {
  const rawLines = params.rawOutput.split(/\r?\n/);
  const failedSectionIdx = rawLines.findIndex((l) => /Упавшие джобы:/i.test(l));
  const failedSection =
    failedSectionIdx >= 0
      ? rawLines.slice(failedSectionIdx).join('\n').trim()
      : rawLines
          .filter(
            (l) =>
              !/^\[CI_STATE:/i.test(l.trim()) &&
              !/^-\s*\[completed\/success\]/i.test(l.trim()),
          )
          .join('\n')
          .trim();

  const headerLines = [
    `# CI Error Digest — ${params.projectName}`,
    '',
    `- **Итог:** ${params.summary}`,
    ...(params.branch ? [`- **Ветка:** ${params.branch}`] : []),
    ...(params.runId ? [`- **Run ID:** ${params.runId}`] : []),
    ...(params.webUrl ? [`- **Ссылка:** ${params.webUrl}`] : []),
    '',
    '## Ошибки CI (готово для пересылки в ИИ)',
    '',
    '```text',
    (failedSection || params.rawOutput.trim() || params.summary).slice(0, 15000),
    '```',
    '',
  ];
  return headerLines.join('\n');
}

export function buildCiSuccessDigestMarkdown(params: {
  projectName: string;
  title?: string | null;
  summary: string;
  rawOutput?: string | null;
  gitSummary?: string | null;
  runId?: number | string | null;
  branch?: string | null;
  webUrl?: string | null;
  repoUrl?: string | null;
}): string {
  const safeWebUrl = sanitizeHttpLink(params.webUrl);
  const safeRepoUrl = sanitizeHttpLink(params.repoUrl);
  const cleanOutput = (params.rawOutput ?? '')
    .replace(/\[CI_STATE:(pending|success|failure)\]\s*/gi, '')
    .trim();
  const headerLines = [
    `# ${params.title?.trim() || 'CI Passed'} — ${params.projectName}`,
    '',
    `- **Итог:** ${params.summary}`,
    ...(params.branch ? [`- **Ветка / тег:** \`${params.branch}\``] : []),
    ...(params.runId ? [`- **Run ID:** \`${params.runId}\``] : []),
    ...(safeWebUrl ? [`- **Запуск CI:** ${safeWebUrl}`] : []),
    ...(safeRepoUrl ? [`- **Репозиторий:** ${safeRepoUrl}`] : []),
    ...(params.gitSummary?.trim() ? ['', '## Git', '', params.gitSummary.trim().slice(0, 2000)] : []),
    ...(cleanOutput ? ['', '## Детали запуска CI', '', '```text', cleanOutput.slice(0, 12000), '```'] : []),
    '',
  ];
  return headerLines.join('\n');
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
  const deviceMeta = payload.deviceName
    ? `- **Устройство:** ${normalizeTelegramDeviceName(payload.deviceName)}\n`
    : '';
  const body =
    payload.detailsMarkdown?.trim() ||
    `# ${payload.title}\n\n- **Проект:** ${payload.projectName}\n${deviceMeta}- **Событие:** \`${payload.kind}\`\n- **Время:** ${ts}\n\n## Сводка\n${payload.summary}\n`;
  return { filename, content: body };
}

export function buildTriggerDigestAttachments(payload: TriggerEventPayload): Array<{
  filename: string;
  content: string;
  kind: 'raw' | 'ai' | 'digest';
}> {
  const safeProj =
    payload.projectName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/gi, '-')
      .replace(/^-+|-+$/g, '') || 'project';
  const rawMd = payload.rawDetailsMarkdown?.trim() || '';
  const aiMd = payload.detailsMarkdown?.trim() || '';

  if (rawMd && aiMd && rawMd !== aiMd) {
    const rawFilename = payload.rawAttachmentFilename?.trim() || `${safeProj}-${payload.kind}-raw.md`;
    const aiFilename = payload.attachmentFilename?.trim() || `${safeProj}-${payload.kind}-ai.md`;
    return [
      { filename: rawFilename, content: rawMd, kind: 'raw' },
      { filename: aiFilename, content: aiMd, kind: 'ai' },
    ];
  }

  const single = buildTriggerDigestAttachment(payload);
  return [{ ...single, kind: payload.aiAnalyzed ? 'ai' : 'digest' }];
}

export type TelegramHookEventCategory =
  | 'bot_start'
  | 'external_start'
  | 'button_click'
  | 'command'
  | 'message'
  | 'outgoing'
  | 'other_device'
  | 'unauthorized'
  | 'webhook'
  | 'error';

export type TelegramHookEventStatus = 'handled' | 'sent' | 'skipped' | 'blocked' | 'error';

export interface TelegramHookLogEntry {
  id: string;
  timestamp: string;
  updateId?: number;
  category: TelegramHookEventCategory;
  status: TelegramHookEventStatus;
  direction: 'in' | 'out' | 'sys';
  deviceName: string;
  targetDevice?: string | null;
  chatId?: string;
  fromName?: string | null;
  fromId?: string | null;
  action?: string;
  summary: string;
  rawPreview?: string;
}

export const TELEGRAM_HOOK_LOG_STORAGE_KEY = 'mwai_tg_hook_log_v1';
export const MAX_TELEGRAM_HOOK_LOGS = 250;

export const TELEGRAM_HOOK_CATEGORY_LABELS: Record<'all' | TelegramHookEventCategory, string> = {
  all: 'Все',
  bot_start: 'Старт бота',
  external_start: 'Чужой /start',
  message: 'Сообщения',
  button_click: 'Кнопки',
  command: 'Команды',
  outgoing: 'Исходящие',
  other_device: 'Другое устройство',
  unauthorized: 'Чужой чат',
  webhook: 'Вебхуки',
  error: 'Ошибки',
};

export function classifyTelegramHookCategory(input: {
  text?: string;
  isCallback?: boolean;
  authorized?: boolean;
  targetedToThisDevice?: boolean;
  isError?: boolean;
  isWebhook?: boolean;
}): TelegramHookEventCategory {
  if (input.isError) return 'error';
  if (input.isWebhook) return 'webhook';
  const raw = (input.text ?? '').trim();
  const firstToken = raw.split(/\s+/)[0]?.toLowerCase().split('@')[0] ?? '';
  if (input.authorized === false) {
    return firstToken === '/start' ? 'external_start' : 'unauthorized';
  }
  if (input.targetedToThisDevice === false) return 'other_device';
  if (input.isCallback) return 'button_click';
  if (firstToken === '/start') return 'bot_start';
  const parsed = parseIncomingTelegramReply(raw);
  if (parsed.type !== 'prompt') return 'command';
  return 'message';
}

export function loadTelegramHookLogs(): TelegramHookLogEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(TELEGRAM_HOOK_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_TELEGRAM_HOOK_LOGS) : [];
  } catch {
    return [];
  }
}

export function saveTelegramHookLogs(entries: TelegramHookLogEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      TELEGRAM_HOOK_LOG_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_TELEGRAM_HOOK_LOGS)),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function appendTelegramHookLog(
  existing: TelegramHookLogEntry[],
  entry: Omit<TelegramHookLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
  maxEntries = MAX_TELEGRAM_HOOK_LOGS,
): TelegramHookLogEntry[] {
  const nextEntry: TelegramHookLogEntry = {
    ...entry,
    id: entry.id || `tgh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
  };
  return [nextEntry, ...existing].slice(0, maxEntries);
}

export const TELEGRAM_HOOK_LOG_SHARED_PREVIEW_KEY = 'mwai_tg_hook_log_shared_preview_v1';

export interface TelegramHookLogSidecarPayload {
  format: 'mwai-telegram-events-v1';
  updatedAt: string;
  updatedByDevice?: string;
  clearedAt?: string;
  entries: TelegramHookLogEntry[];
}

/**
 * Derives the companion event-log file path next to the settings sync config file.
 * Returns null for empty paths or Android SAF `content://` single-document URIs.
 */
export function deriveTelegramHookLogSidecarPath(settingsSyncFilePath?: string | null): string | null {
  const trimmed = (settingsSyncFilePath ?? '').trim();
  if (!trimmed || /^content:\/\//i.test(trimmed)) return null;
  const sepIdx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const dir = sepIdx >= 0 ? trimmed.slice(0, sepIdx + 1) : '';
  const base = sepIdx >= 0 ? trimmed.slice(sepIdx + 1) : trimmed;
  if (!base) return null;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return `${dir}${stem}.telegram-events.json`;
}

/**
 * Resolves the effective path for the shared Telegram/webhook event log file.
 * If `overridePath` is non-empty, returns it directly; otherwise derives the
 * default companion file path next to `settingsSyncFilePath`.
 */
export function resolveTelegramHookLogFilePath(
  settingsSyncFilePath?: string | null,
  overridePath?: string | null,
): string | null {
  const custom = (overridePath ?? '').trim();
  if (custom) return custom;
  return deriveTelegramHookLogSidecarPath(settingsSyncFilePath);
}

function hookStatusPriority(status: TelegramHookEventStatus): number {
  switch (status) {
    case 'error':
      return 5;
    case 'blocked':
      return 4;
    case 'handled':
    case 'sent':
      return 3;
    case 'skipped':
    default:
      return 1;
  }
}

function preferHookEntry(a: TelegramHookLogEntry, b: TelegramHookLogEntry): TelegramHookLogEntry {
  const pa = hookStatusPriority(a.status);
  const pb = hookStatusPriority(b.status);
  const primary = pb > pa ? b : pa > pb ? a : b.timestamp.localeCompare(a.timestamp) >= 0 ? b : a;
  const secondary = primary === a ? b : a;
  return {
    ...secondary,
    ...primary,
    targetDevice: primary.targetDevice || secondary.targetDevice,
    fromName: primary.fromName || secondary.fromName,
    fromId: primary.fromId || secondary.fromId,
    rawPreview: primary.rawPreview || secondary.rawPreview,
  };
}

/**
 * Merges local and remote/incoming Telegram & webhook hook log entries.
 * - Deduplicates by exact `id`.
 * - Deduplicates Telegram updates sharing the same `updateId` + `direction` (`in`/`out`/`sys`),
 *   keeping the richer/higher-priority record (e.g. `handled` beats another device's `skipped`).
 * - Drops entries strictly older than `clearedAt` when present.
 * - Returns newest-first up to `maxEntries`.
 */
export function mergeTelegramHookLogs(
  local: TelegramHookLogEntry[],
  incoming: TelegramHookLogEntry[],
  options?: { maxEntries?: number; clearedAt?: string },
): TelegramHookLogEntry[] {
  const maxEntries = options?.maxEntries ?? MAX_TELEGRAM_HOOK_LOGS;
  const clearedMs = options?.clearedAt ? Date.parse(options.clearedAt) : NaN;

  const byKey = new Map<string, TelegramHookLogEntry>();
  const combined = [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(local) ? local : [])];

  for (const raw of combined) {
    if (!raw || typeof raw !== 'object' || !raw.id || !raw.timestamp) continue;
    if (!Number.isNaN(clearedMs)) {
      const tsMs = Date.parse(raw.timestamp);
      if (!Number.isNaN(tsMs) && tsMs <= clearedMs) continue;
    }
    const dedupeKey =
      typeof raw.updateId === 'number' && Number.isFinite(raw.updateId) && raw.direction === 'in'
        ? `upd:${raw.updateId}:${raw.chatId ?? ''}`
        : `id:${raw.id}`;
    const existing = byKey.get(dedupeKey);
    byKey.set(dedupeKey, existing ? preferHookEntry(existing, raw) : raw);
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      const cmp = b.timestamp.localeCompare(a.timestamp);
      if (cmp !== 0) return cmp;
      return b.id.localeCompare(a.id);
    })
    .slice(0, Math.max(1, maxEntries));
}

export function serializeTelegramHookLogsSidecar(
  entries: TelegramHookLogEntry[],
  meta?: { deviceName?: string; updatedAt?: string; clearedAt?: string },
): string {
  const payload: TelegramHookLogSidecarPayload = {
    format: 'mwai-telegram-events-v1',
    updatedAt: meta?.updatedAt ?? new Date().toISOString(),
    ...(meta?.deviceName ? { updatedByDevice: meta.deviceName } : {}),
    ...(meta?.clearedAt ? { clearedAt: meta.clearedAt } : {}),
    entries: entries.slice(0, MAX_TELEGRAM_HOOK_LOGS),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseTelegramHookLogsSidecar(rawJson: string): TelegramHookLogSidecarPayload | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<TelegramHookLogSidecarPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.entries)) return null;
    return {
      format: 'mwai-telegram-events-v1',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      updatedByDevice:
        typeof parsed.updatedByDevice === 'string' ? parsed.updatedByDevice : undefined,
      clearedAt: typeof parsed.clearedAt === 'string' ? parsed.clearedAt : undefined,
      entries: parsed.entries.slice(0, MAX_TELEGRAM_HOOK_LOGS),
    };
  } catch {
    return null;
  }
}

export type TelegramHookSortMode = 'newest' | 'oldest' | 'device';

export function filterTelegramHookLogs(
  entries: TelegramHookLogEntry[],
  filter: {
    category: 'all' | TelegramHookEventCategory;
    query?: string;
    targetDevice?: string;
    ownDeviceName?: string;
    sortBy?: TelegramHookSortMode;
  },
): TelegramHookLogEntry[] {
  const q = (filter.query ?? '').trim().toLowerCase();
  const deviceFilter = (filter.targetDevice ?? 'all').trim();
  const ownName = normalizeTelegramDeviceName(filter.ownDeviceName).toLowerCase();
  const ownTag = buildTelegramDeviceTag(filter.ownDeviceName);

  const filtered = entries.filter((item) => {
    if (filter.category !== 'all' && item.category !== filter.category) {
      return false;
    }
    if (deviceFilter && deviceFilter !== 'all') {
      const target = normalizeTelegramDeviceName(item.targetDevice).toLowerCase();
      if (deviceFilter === 'untargeted') {
        if (target) return false;
      } else if (deviceFilter === 'this_device') {
        const matchesOwn =
          (ownName && target === ownName) ||
          (ownTag && target === `#${ownTag}`) ||
          item.deviceName.toLowerCase() === ownName;
        if (!matchesOwn) return false;
      } else if (target !== deviceFilter.toLowerCase() && item.deviceName.toLowerCase() !== deviceFilter.toLowerCase()) {
        return false;
      }
    }
    if (!q) return true;
    const haystack = [
      item.summary,
      item.action ?? '',
      item.fromName ?? '',
      item.fromId ?? '',
      item.chatId ?? '',
      item.deviceName,
      item.targetDevice ?? '',
      item.rawPreview ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const sortBy = filter.sortBy ?? 'newest';
  if (sortBy === 'oldest') {
    return [...filtered].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }
  if (sortBy === 'device') {
    return [...filtered].sort((a, b) => {
      const da = normalizeTelegramDeviceName(a.targetDevice || a.deviceName || 'zzz').toLowerCase();
      const db = normalizeTelegramDeviceName(b.targetDevice || b.deviceName || 'zzz').toLowerCase();
      const cmp = da.localeCompare(db, 'ru');
      return cmp !== 0 ? cmp : b.timestamp.localeCompare(a.timestamp);
    });
  }
  return [...filtered].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export interface TelegramUserContact {
  key: string; // `${chatId}:${fromId || chatId}`
  chatId: string;
  fromId?: string | null;
  fromName?: string | null;
  alias?: string;
  saved: boolean;
  isAuthorized: boolean;
  lastAction?: string;
  lastCategory?: TelegramHookEventCategory;
  lastSeenAt: string;
  interactionsCount: number;
}

export const TELEGRAM_USERS_STORAGE_KEY = 'mwai_tg_users_v1';
const MAX_RECENT_TELEGRAM_USERS = 80;

export function buildTelegramUserKey(chatId: string, fromId?: string | null): string {
  const c = chatId.trim();
  const f = (fromId ?? '').trim();
  return `${c}:${f || c}`;
}

export function loadTelegramUsers(): TelegramUserContact[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(TELEGRAM_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_TELEGRAM_USERS) : [];
  } catch {
    return [];
  }
}

export function saveTelegramUsers(users: TelegramUserContact[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      TELEGRAM_USERS_STORAGE_KEY,
      JSON.stringify(users.slice(0, MAX_RECENT_TELEGRAM_USERS)),
    );
  } catch {
    // ignore storage errors
  }
}

export function recordTelegramUserContact(
  existing: TelegramUserContact[],
  input: {
    chatId: string;
    fromId?: string | null;
    fromName?: string | null;
    action?: string;
    category?: TelegramHookEventCategory;
    isAuthorized: boolean;
    timestamp?: string;
  },
): TelegramUserContact[] {
  const chatId = input.chatId.trim();
  if (!chatId) return existing;
  const key = buildTelegramUserKey(chatId, input.fromId);
  const nowIso = input.timestamp || new Date().toISOString();
  const idx = existing.findIndex((u) => u.key === key);
  let next: TelegramUserContact[];
  if (idx >= 0) {
    const prev = existing[idx];
    const updated: TelegramUserContact = {
      ...prev,
      fromId: input.fromId ?? prev.fromId,
      fromName: input.fromName || prev.fromName,
      isAuthorized: input.isAuthorized,
      lastAction: input.action ?? prev.lastAction,
      lastCategory: input.category ?? prev.lastCategory,
      lastSeenAt: nowIso,
      interactionsCount: prev.interactionsCount + 1,
    };
    next = [updated, ...existing.slice(0, idx), ...existing.slice(idx + 1)];
  } else {
    const created: TelegramUserContact = {
      key,
      chatId,
      fromId: input.fromId ?? null,
      fromName: input.fromName ?? null,
      saved: false,
      isAuthorized: input.isAuthorized,
      lastAction: input.action,
      lastCategory: input.category,
      lastSeenAt: nowIso,
      interactionsCount: 1,
    };
    next = [created, ...existing];
  }
  // Always keep ALL saved users; prune only oldest unsaved entries beyond cap
  const savedUsers = next.filter((u) => u.saved);
  const unsavedUsers = next.filter((u) => !u.saved).slice(0, Math.max(20, MAX_RECENT_TELEGRAM_USERS - savedUsers.length));
  return [...savedUsers, ...unsavedUsers].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

export function toggleSaveTelegramUser(
  users: TelegramUserContact[],
  key: string,
  alias?: string,
): TelegramUserContact[] {
  return users.map((u) =>
    u.key === key
      ? {
          ...u,
          saved: !u.saved,
          alias: alias !== undefined ? alias.trim() || undefined : u.alias,
        }
      : u,
  );
}

export function updateTelegramUserAlias(
  users: TelegramUserContact[],
  key: string,
  alias: string,
): TelegramUserContact[] {
  return users.map((u) => (u.key === key ? { ...u, alias: alias.trim() || undefined } : u));
}

export function forgetTelegramUser(users: TelegramUserContact[], key: string): TelegramUserContact[] {
  return users.filter((u) => u.key !== key);
}

export function generateTelegramRelaySecret(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `mwai-relay-${hex}`;
}

const TELEGRAM_RELAY_OFFSET_PREFIX = 'mwai_tg_relay_offset_v1_';

export function buildRelayOffsetStorageKey(relayUrl: string, deviceTag?: string | null): string {
  const clean = `${relayUrl.trim().toLowerCase()}::${(deviceTag ?? '').trim().toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${TELEGRAM_RELAY_OFFSET_PREFIX}${(hash >>> 0).toString(16)}`;
}

export function loadSavedRelayOffset(relayUrl: string, deviceTag?: string | null): number | null {
  try {
    if (typeof localStorage === 'undefined' || !relayUrl.trim()) return null;
    const raw = localStorage.getItem(buildRelayOffsetStorageKey(relayUrl, deviceTag));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSavedRelayOffset(
  relayUrl: string,
  offset: number,
  deviceTag?: string | null,
): void {
  try {
    if (typeof localStorage === 'undefined' || !relayUrl.trim()) return;
    if (Number.isInteger(offset) && offset > 0) {
      localStorage.setItem(buildRelayOffsetStorageKey(relayUrl, deviceTag), String(offset));
    }
  } catch {
    // ignore storage errors
  }
}

export interface NormalizedTelegramUpdateItem {
  update_id: number;
  message_id: number;
  chat_id: string;
  from_id: string | null;
  from_name: string | null;
  text: string;
  date_unix: number;
  callback_query_id?: string | null;
  is_callback?: boolean;
  update_kind?: string;
  reply_to_message_id?: number | null;
  reply_to_text?: string | null;
  callback_message_text?: string | null;
  raw_json?: string | null;
  voice_file_id?: string | null;
  voice_mime_type?: string | null;
  voice_duration_secs?: number | null;
  voice_file_name?: string | null;
}

/**
 * Combines an optional Telegram voice caption with its STT transcript so the
 * resulting text flows directly into Telegram command / prompt handling.
 */
export function buildTelegramVoicePromptText(caption: string, transcript: string): string {
  const cleanCaption = caption.trim();
  const cleanTranscript = transcript.trim();
  if (cleanCaption && cleanTranscript) {
    return `${cleanCaption}\n\n${cleanTranscript}`;
  }
  return cleanTranscript || cleanCaption;
}

/**
 * Parses a JSON response from a `tgcloud` / HTTP relay endpoint into the same
 * normalized update structure returned by native `telegram_poll_updates`.
 */
export function parseRelayPollResponse(bodyText: string): {
  next_offset: number;
  messages: NormalizedTelegramUpdateItem[];
} {
  const parsed = JSON.parse(bodyText) as {
    next_offset?: number;
    nextOffset?: number;
    cursor?: number;
    messages?: NormalizedTelegramUpdateItem[];
    events?: Array<Record<string, unknown>>;
  };
  const nextOffset =
    typeof parsed.next_offset === 'number'
      ? parsed.next_offset
      : typeof parsed.nextOffset === 'number'
        ? parsed.nextOffset
        : typeof parsed.cursor === 'number'
          ? parsed.cursor
          : 0;

  if (Array.isArray(parsed.messages)) {
    return { next_offset: nextOffset, messages: parsed.messages };
  }

  const events = Array.isArray(parsed.events) ? parsed.events : [];
  const messages: NormalizedTelegramUpdateItem[] = [];
  for (const ev of events) {
    const updateId = Number(ev.update_id ?? ev.updateId ?? 0);
    const chatId = String(ev.chat_id ?? ev.chatId ?? '').trim();
    if (!chatId) continue;
    const voiceFileId =
      typeof ev.voice_file_id === 'string'
        ? ev.voice_file_id
        : typeof ev.voiceFileId === 'string'
          ? ev.voiceFileId
          : null;
    const voiceMimeType =
      typeof ev.voice_mime_type === 'string'
        ? ev.voice_mime_type
        : typeof ev.voiceMimeType === 'string'
          ? ev.voiceMimeType
          : null;
    const voiceDurationRaw = ev.voice_duration_secs ?? ev.voiceDurationSecs;
    const voiceDurationSecs =
      typeof voiceDurationRaw === 'number' && Number.isFinite(voiceDurationRaw)
        ? voiceDurationRaw
        : null;
    const voiceFileName =
      typeof ev.voice_file_name === 'string'
        ? ev.voice_file_name
        : typeof ev.voiceFileName === 'string'
          ? ev.voiceFileName
          : null;
    messages.push({
      update_id: Number.isFinite(updateId) ? updateId : 0,
      message_id: Number(ev.message_id ?? ev.messageId ?? 0) || 0,
      chat_id: chatId,
      from_id: ev.from_id != null ? String(ev.from_id) : ev.fromId != null ? String(ev.fromId) : null,
      from_name: typeof ev.from_name === 'string' ? ev.from_name : typeof ev.fromName === 'string' ? ev.fromName : null,
      text: typeof ev.text === 'string' ? ev.text : '',
      date_unix: Number(ev.date_unix ?? ev.dateUnix ?? 0) || 0,
      callback_query_id:
        typeof ev.callback_query_id === 'string'
          ? ev.callback_query_id
          : typeof ev.callbackQueryId === 'string'
            ? ev.callbackQueryId
            : null,
      is_callback: Boolean(ev.is_callback ?? ev.isCallback),
      update_kind: typeof ev.update_kind === 'string' ? ev.update_kind : undefined,
      reply_to_message_id:
        ev.reply_to_message_id != null ? Number(ev.reply_to_message_id) : null,
      reply_to_text: typeof ev.reply_to_text === 'string' ? ev.reply_to_text : null,
      callback_message_text:
        typeof ev.callback_message_text === 'string' ? ev.callback_message_text : null,
      raw_json:
        typeof ev.raw_json === 'string'
          ? ev.raw_json
          : JSON.stringify(ev, null, 2).slice(0, 4000),
      voice_file_id: voiceFileId,
      voice_mime_type: voiceMimeType,
      voice_duration_secs: voiceDurationSecs,
      voice_file_name: voiceFileName,
    });
  }
  return { next_offset: nextOffset, messages };
}


