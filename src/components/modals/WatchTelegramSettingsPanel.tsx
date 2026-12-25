import React, { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  KeyRound,
  Monitor,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react';
import type {
  ModelCapabilityRecord,
  NotificationChannelConfig,
  ProjectSession,
  ProviderConfig,
  SettingsState,
  TelegramTriggerConfig,
  TelegramUpdateTransport,
  TriggerEventKind,
  WatchAiAnalysisConfig,
} from '../../types/mwai';
import {
  DEFAULT_WATCH_AI_INSTRUCTIONS,
  DEFAULT_WATCH_AI_RECENT_LOCAL_WINDOW_SEC,
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  DEFAULT_WATCH_KNOWLEDGE_FOLDER,
  MAX_WATCH_AI_RECENT_LOCAL_WINDOW_SEC,
  MIN_WATCH_AI_RECENT_LOCAL_WINDOW_SEC,
  isLocalProviderConfig,
  normalizeWatchAiAnalysisConfig,
  normalizeWatchAiRecentLocalWindowSec,
  resolveWatchAiTarget,
  type RecentLocalTextUsage,
} from '../../core/watchKnowledge';
import { isLocalProviderUrl } from '../../core/providerPresets';
import { makeModelKey, resolveDefaultModel, type DefaultModelRef } from '../../core/modelCapabilities';
import {
  buildTelegramDeviceTag,
  createDefaultTelegramTriggerConfig,
  deriveTelegramHookLogSidecarPath,
  filterTelegramHookLogs,
  generateTelegramRelaySecret,
  resolveTelegramHookLogFilePath,
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_HOOK_CATEGORY_LABELS,
  TRIGGER_EVENT_DESCRIPTORS,
  type TelegramHookEventCategory,
  type TelegramHookLogEntry,
  type TelegramHookSortMode,
  type TelegramUserContact,
} from '../../core/triggersTelegram';
import {
  createDefaultTelegramChannel,
  createDefaultWebhookChannel,
  validateWebhookUrl,
} from '../../core/notificationChannels';
import {
  DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE,
  TEMPLATE_VARIABLE_SETS,
} from '../../core/templateVariables';
import { formatError, invokeBackend, isTauriRuntime } from '../../api/transport';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { AutoGrowTextarea } from '../ui/AutoGrowTextarea';
import { PathPickerInput } from '../ui/PathPickerInput';
import { TemplateVariablesPicker } from '../ui/TemplateVariablesPicker';

interface WatchTelegramSettingsPanelProps {
  settings: SettingsState;
  providers?: ProviderConfig[];
  selectedProviderId?: string;
  selectedModel?: string;
  favoriteModelKeys?: string[];
  defaultModel?: DefaultModelRef | null;
  capabilityCache?: Record<string, ModelCapabilityRecord>;
  recentLocalTextUsages?: Record<string, RecentLocalTextUsage>;
  onUpdateSettings: (patch: Partial<SettingsState>) => void;
  onTestTelegramTrigger?: () => Promise<string>;
  onSyncTelegramCommands?: (tokenOverride?: string) => Promise<string>;
  deviceLabel?: string;
  hookLogs?: TelegramHookLogEntry[];
  onClearHookLogs?: () => void;
  onSyncHookLogsNow?: () => Promise<void> | void;
  projects?: ProjectSession[];
  telegramUsers?: TelegramUserContact[];
  onToggleSaveTelegramUser?: (key: string, alias?: string) => void;
  onUpdateTelegramUserAlias?: (key: string, alias: string) => void;
  onForgetTelegramUser?: (key: string) => void;
  onTestNotificationChannel?: (channel: NotificationChannelConfig) => Promise<string>;
  onOpenSystemSettings?: () => void;
  onOpenProvidersSettings?: () => void;
  resetKey?: string;
}

const HOOK_FILTER_ORDER: Array<'all' | TelegramHookEventCategory> = [
  'all',
  'bot_start',
  'external_start',
  'message',
  'button_click',
  'command',
  'outgoing',
  'webhook',
  'other_device',
  'unauthorized',
  'error',
];

const HOOK_CATEGORY_BADGE_CLASS: Record<TelegramHookEventCategory, string> = {
  bot_start: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  external_start: 'border-orange-500/40 bg-orange-500/12 text-orange-700 dark:text-orange-300',
  message: 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  button_click: 'border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-300',
  command: 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
  outgoing: 'border-teal-500/35 bg-teal-500/12 text-teal-700 dark:text-teal-300',
  webhook: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
  other_device: 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  unauthorized: 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  error: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

const HOOK_STATUS_LABEL: Record<TelegramHookLogEntry['status'], string> = {
  handled: 'Обработано',
  sent: 'Отправлено',
  skipped: 'Пропущено',
  blocked: 'Отклонено',
  error: 'Ошибка',
};

function formatHookTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || '—';
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function WatchTelegramSettingsPanel({
  settings,
  providers = [],
  selectedProviderId,
  selectedModel,
  favoriteModelKeys = [],
  defaultModel = null,
  capabilityCache = {},
  recentLocalTextUsages = {},
  onUpdateSettings,
  onTestTelegramTrigger,
  onSyncTelegramCommands,
  deviceLabel,
  hookLogs = [],
  onClearHookLogs,
  onSyncHookLogsNow,
  projects = [],
  telegramUsers = [],
  onToggleSaveTelegramUser,
  onUpdateTelegramUserAlias,
  onForgetTelegramUser,
  onTestNotificationChannel,
  onOpenSystemSettings,
  onOpenProvidersSettings,
  resetKey,
}: WatchTelegramSettingsPanelProps) {
  const watchDigestInputRef = useRef<HTMLTextAreaElement | null>(null);
  const tgTemplateInputRef = useRef<HTMLTextAreaElement | null>(null);

  const insertTokenIntoTextarea = (
    el: HTMLTextAreaElement | null,
    currentValue: string,
    token: string,
    commit: (next: string) => void,
  ) => {
    if (!el) {
      commit(currentValue ? `${currentValue}\n${token}` : token);
      return;
    }
    const start = el.selectionStart ?? currentValue.length;
    const end = el.selectionEnd ?? start;
    const next = currentValue.slice(0, start) + token + currentValue.slice(end);
    commit(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };
  const tg: TelegramTriggerConfig = {
    ...createDefaultTelegramTriggerConfig(),
    ...(settings.telegramConfig ?? {}),
    events: {
      ...createDefaultTelegramTriggerConfig().events,
      ...(settings.telegramConfig?.events ?? {}),
    },
    profile: {
      ...createDefaultTelegramTriggerConfig().profile!,
      ...(settings.telegramConfig?.profile ?? {}),
    },
  };

  const watchAi: WatchAiAnalysisConfig = useMemo(
    () => normalizeWatchAiAnalysisConfig(settings.watchAiAnalysis),
    [settings.watchAiAnalysis],
  );

  const resolvedDeviceDefault = useMemo(
    () => resolveDefaultModel(defaultModel, providers),
    [defaultModel, providers],
  );

  const resolvedWatchAiTarget = useMemo(
    () =>
      resolveWatchAiTarget({
        config: watchAi,
        providers,
        selectedProviderId,
        selectedModel,
        favoriteModelKeys,
        defaultModel,
      }),
    [watchAi, providers, selectedProviderId, selectedModel, favoriteModelKeys, defaultModel],
  );

  const resolvedEffectiveWatchAiTarget = useMemo(
    () =>
      resolveWatchAiTarget({
        config: watchAi,
        providers,
        selectedProviderId,
        selectedModel,
        favoriteModelKeys,
        defaultModel,
        recentLocalTextUsages,
        capabilityCache,
      }),
    [
      watchAi,
      providers,
      selectedProviderId,
      selectedModel,
      favoriteModelKeys,
      defaultModel,
      recentLocalTextUsages,
      capabilityCache,
    ],
  );

  const targetModelTtlSec = useMemo(() => {
    if (!resolvedWatchAiTarget.ok) return null;
    const recentUsage = recentLocalTextUsages[resolvedWatchAiTarget.provider.id];
    const recentModelId = recentUsage?.model?.trim();
    if (!recentModelId) return null;
    return capabilityCache[makeModelKey(resolvedWatchAiTarget.provider.id, recentModelId)]?.ttlSec ?? null;
  }, [resolvedWatchAiTarget, recentLocalTextUsages, capabilityCache]);

  const patchWatchAi = (patch: Partial<WatchAiAnalysisConfig>) => {
    const next: WatchAiAnalysisConfig = {
      ...watchAi,
      ...patch,
      events: {
        ...watchAi.events,
        ...(patch.events ?? {}),
      },
    };
    onUpdateSettings({ watchAiAnalysis: next });
  };

  const selectedManualProvider = useMemo(
    () => providers.find((p) => p.id === watchAi.providerId) ?? null,
    [providers, watchAi.providerId],
  );

  const channels = settings.notificationChannels ?? [];

  const [showToken, setShowToken] = useState(false);
  const [showRelaySecret, setShowRelaySecret] = useState(false);
  const [busyAction, setBusyAction] = useState<'verify' | 'test' | 'profile' | 'commands' | null>(null);
  const [busyChannelId, setBusyChannelId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [channelFeedback, setChannelFeedback] = useState<
    Record<string, { kind: 'ok' | 'error'; text: string }>
  >({});
  const [copiedUserpicCmd, setCopiedUserpicCmd] = useState(false);
  const [copiedRelayKey, setCopiedRelayKey] = useState<string | null>(null);
  const [showRelayGuide, setShowRelayGuide] = useState(false);
  const [hookFilter, setHookFilter] = useState<'all' | TelegramHookEventCategory>('all');
  const [hookQuery, setHookQuery] = useState('');
  const [hookDeviceFilter, setHookDeviceFilter] = useState<string>('all');
  const [hookSortBy, setHookSortBy] = useState<TelegramHookSortMode>('newest');
  const [expandedHookIds, setExpandedHookIds] = useState<Record<string, boolean>>({});
  const [showOnlySavedUsers, setShowOnlySavedUsers] = useState(false);
  const [editingAliasKey, setEditingAliasKey] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState('');
  const [revealedWebhookSecrets, setRevealedWebhookSecrets] = useState<Record<string, boolean>>({});

  const effectiveDeviceName =
    deviceLabel?.trim() ||
    settings.remoteClientDeviceName?.trim() ||
    `${settings.platform.toUpperCase()} устройство`;
  const effectiveDeviceTag = buildTelegramDeviceTag(effectiveDeviceName);

  const availableDevices = useMemo(() => {
    const set = new Set<string>();
    for (const entry of hookLogs) {
      if (entry.targetDevice?.trim()) set.add(entry.targetDevice.trim());
      if (entry.deviceName?.trim()) set.add(entry.deviceName.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [hookLogs]);

  const filteredHookLogs = useMemo(
    () =>
      filterTelegramHookLogs(hookLogs, {
        category: hookFilter,
        query: hookQuery,
        targetDevice: hookDeviceFilter,
        ownDeviceName: effectiveDeviceName,
        sortBy: hookSortBy,
      }),
    [hookLogs, hookFilter, hookQuery, hookDeviceFilter, effectiveDeviceName, hookSortBy],
  );

  const visibleUsers = useMemo(
    () => (showOnlySavedUsers ? telegramUsers.filter((u) => u.saved) : telegramUsers),
    [telegramUsers, showOnlySavedUsers],
  );

  const savedUsers = useMemo(() => telegramUsers.filter((u) => u.saved), [telegramUsers]);

  const updateChannels = (next: NotificationChannelConfig[]) => {
    onUpdateSettings({ notificationChannels: next });
  };

  const patchChannel = (id: string, patch: Partial<NotificationChannelConfig>) => {
    updateChannels(channels.map((ch) => (ch.id === id ? { ...ch, ...patch } : ch)));
  };

  const toggleChannelEvent = (id: string, kind: TriggerEventKind, checked: boolean) => {
    updateChannels(
      channels.map((ch) =>
        ch.id === id ? { ...ch, events: { ...ch.events, [kind]: checked } } : ch,
      ),
    );
  };

  const toggleChannelProject = (id: string, projectId: string, checked: boolean) => {
    updateChannels(
      channels.map((ch) => {
        if (ch.id !== id) return ch;
        const base = ch.projectScope === 'all' ? projects.map((p) => p.id) : ch.projectScope;
        const nextScope = checked
          ? Array.from(new Set([...base, projectId]))
          : base.filter((pid) => pid !== projectId);
        return { ...ch, projectScope: nextScope };
      }),
    );
  };

  const handleAddTelegramChannel = (presetChatId?: string, presetName?: string) => {
    const next = createDefaultTelegramChannel(tg, {
      name: presetName || `Telegram канал ${channels.filter((c) => c.type === 'telegram').length + 1}`,
      enabled: true,
      telegramChatId: presetChatId ?? '',
    });
    updateChannels([...channels, next]);
  };

  const handleAddWebhookChannel = () => {
    const next = createDefaultWebhookChannel({
      name: `Webhook ${channels.filter((c) => c.type === 'webhook').length + 1}`,
      enabled: true,
    });
    updateChannels([...channels, next]);
  };

  const handleAppendChatIdToAllowed = (chatId: string) => {
    const existing = tg.targetChatId
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!existing.includes(chatId)) {
      patchTelegram({ targetChatId: [...existing, chatId].join(', ') });
      setStatusFeedback({
        kind: 'ok',
        text: `ID ${chatId} добавлен в список разрешённых получателей Telegram.`,
      });
    }
  };

  const handleTestChannel = async (ch: NotificationChannelConfig) => {
    if (!onTestNotificationChannel) return;
    setBusyChannelId(ch.id);
    setChannelFeedback((prev) => {
      const copy = { ...prev };
      delete copy[ch.id];
      return copy;
    });
    try {
      const msg = await onTestNotificationChannel(ch);
      setChannelFeedback((prev) => ({ ...prev, [ch.id]: { kind: 'ok', text: msg } }));
    } catch (err) {
      setChannelFeedback((prev) => ({
        ...prev,
        [ch.id]: { kind: 'error', text: formatError(err, 'Ошибка теста канала') },
      }));
    } finally {
      setBusyChannelId(null);
    }
  };

  const toggleHookExpand = (id: string) => {
    setExpandedHookIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const patchTelegram = (patch: Partial<TelegramTriggerConfig>) => {
    onUpdateSettings({
      telegramConfig: {
        ...tg,
        ...patch,
      },
    });
  };

  const toggleEvent = (kind: TriggerEventKind, checked: boolean) => {
    patchTelegram({
      events: {
        ...tg.events,
        [kind]: checked,
      },
    });
  };

  const handleVerifyBot = async () => {
    const token = (tg.botToken || '').trim();
    if (!token) {
      setStatusFeedback({ kind: 'error', text: 'Введите токен бота, полученный у @BotFather.' });
      return;
    }
    setBusyAction('verify');
    setStatusFeedback(null);
    try {
      if (isTauriRuntime()) {
        const info = await invokeBackend<{ id: number; username: string; first_name: string }>(
          'telegram_get_me',
          { botToken: token },
        );
        if (!info) {
          throw new Error('Telegram API не вернул данные бота.');
        }
        patchTelegram({ botUsername: info.username || info.first_name });
        setStatusFeedback({
          kind: 'ok',
          text: `Бот подключён: @${info.username || info.first_name} (ID ${info.id}).`,
        });
      } else {
        setStatusFeedback({
          kind: 'ok',
          text: 'Токен сохранён локально. Полная сетевая проверка Telegram API работает в нативном приложении mwai.',
        });
      }
    } catch (err) {
      setStatusFeedback({ kind: 'error', text: formatError(err, 'Ошибка проверки Telegram-бота') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyProfile = async () => {
    const token = (tg.botToken || '').trim();
    if (!token) {
      setStatusFeedback({ kind: 'error', text: 'Сначала укажите токен Telegram-бота.' });
      return;
    }
    setBusyAction('profile');
    setStatusFeedback(null);
    try {
      if (isTauriRuntime()) {
        const msg = await invokeBackend<string>('telegram_update_profile', {
          botToken: token,
          name: tg.profile?.name?.trim() || null,
          shortDescription: tg.profile?.shortDescription?.trim() ?? null,
          description: tg.profile?.description?.trim() ?? null,
        });
        setStatusFeedback({ kind: 'ok', text: msg || 'Профиль бота обновлён.' });
      } else {
        setStatusFeedback({
          kind: 'ok',
          text: 'Черновик профиля бота сохранён. Применение имени и описания через Bot API выполняется в десктопном/мобильном mwai.',
        });
      }
    } catch (err) {
      setStatusFeedback({ kind: 'error', text: formatError(err, 'Ошибка обновления профиля бота') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendTest = async () => {
    setBusyAction('test');
    setStatusFeedback(null);
    try {
      if (onTestTelegramTrigger) {
        const msg = await onTestTelegramTrigger();
        setStatusFeedback({ kind: 'ok', text: msg });
      } else {
        setStatusFeedback({
          kind: 'ok',
          text: 'Тестовый триггер сформирован.',
        });
      }
    } catch (err) {
      setStatusFeedback({ kind: 'error', text: formatError(err, 'Ошибка отправки теста в Telegram') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncCommands = async () => {
    setBusyAction('commands');
    setStatusFeedback(null);
    try {
      if (onSyncTelegramCommands) {
        const msg = await onSyncTelegramCommands(tg.botToken);
        setStatusFeedback({ kind: 'ok', text: msg });
      } else {
        setStatusFeedback({
          kind: 'ok',
          text: `Готово ${TELEGRAM_BOT_COMMANDS.length} команд Telegram-меню.`,
        });
      }
    } catch (err) {
      setStatusFeedback({ kind: 'error', text: formatError(err, 'Ошибка регистрации команд бота') });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div data-testid="settings-watch-telegram-panel" className="space-y-5 text-xs">
      {/* Watch Knowledge Folder & Local Plan Storage */}
      <section className="rounded-xl border border-slate-300/60 bg-white/75 p-4 space-y-3.5 dark:border-slate-800 dark:bg-slate-900/65">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-700 dark:text-teal-300">
            <FolderOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Режим Watch (Слежение), база знаний и хранение планов
            </h3>
            <p className="mt-0.5 text-[0.71875rem] text-slate-500 dark:text-slate-400">
              Агент в режиме <strong>Watch</strong> работает строго в режиме чтения внутри проектов, но
              ведет структурированные <code>.md</code>-сводки, журналы событий и локальные планы проектов в
              выделенной папке знаний.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="min-w-0 flex-1">
            <div className="text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
              Папка базы знаний и планов:
            </div>
            <div className="truncate font-mono text-[0.6875rem] text-slate-600 dark:text-slate-400">
              {settings.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER}
            </div>
          </div>
          {onOpenSystemSettings && (
            <button
              type="button"
              onClick={onOpenSystemSettings}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Изменить в «Система»
            </button>
          )}
        </div>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/50">
          <div>
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Дублировать события Watch (запуск / успех / сбой CI) в чат проекта
            </div>
            <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Пишет системный комментарий прямо в ленте проекта при старте нового Actions, успешном завершении и сбоях — работает независимо от Telegram.
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="watch-post-to-chat-toggle"
            checked={settings.watchPostToChat ?? true}
            onChange={(e) => onUpdateSettings({ watchPostToChat: e.target.checked })}
            className="h-4 w-4 accent-teal-600 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/50">
          <div>
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Показывать описание обновления при новых релизах в ленте проекта (Watch / Build)
            </div>
            <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Публикует текст релиза (changelog) прямо в карточке ленты при новом релизе или в объединённом сообщении об успешном CI, который выпустил релиз.
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="watch-release-notes-feed-toggle"
            checked={settings.showReleaseNotesInFeed ?? true}
            onChange={(e) => onUpdateSettings({ showReleaseNotesInFeed: e.target.checked })}
            className="h-4 w-4 accent-teal-600 shrink-0"
          />
        </label>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="watch-digest-template-input"
              className="font-medium text-slate-700 dark:text-slate-300"
            >
              Шаблон Markdown-сводки Watch (по умолчанию)
            </label>
            <div className="flex items-center gap-1.5">
              <TemplateVariablesPicker
                title={TEMPLATE_VARIABLE_SETS.watch_digest.title}
                description={TEMPLATE_VARIABLE_SETS.watch_digest.description}
                variables={TEMPLATE_VARIABLE_SETS.watch_digest.variables}
                onInsert={(token) =>
                  insertTokenIntoTextarea(
                    watchDigestInputRef.current,
                    settings.watchDigestTemplate ?? DEFAULT_WATCH_DIGEST_TEMPLATE,
                    token,
                    (next) => onUpdateSettings({ watchDigestTemplate: next }),
                  )
                }
                resetKey={`${resetKey ?? ''}:watch_digest`}
                testId="watch-digest-vars"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ watchDigestTemplate: DEFAULT_WATCH_DIGEST_TEMPLATE })
                }
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[0.6875rem] text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                Сбросить шаблон
              </button>
            </div>
          </div>
          <AutoGrowTextarea
            ref={watchDigestInputRef}
            id="watch-digest-template-input"
            data-testid="watch-digest-template-input"
            value={settings.watchDigestTemplate ?? DEFAULT_WATCH_DIGEST_TEMPLATE}
            onChange={(e) => onUpdateSettings({ watchDigestTemplate: e.target.value })}
            minRows={6}
            maxHeightPx={320}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[0.71875rem] leading-relaxed text-slate-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
        </div>
      </section>

      {/* Primary AI Triage & Ready-to-Share .md Report for Watched Events */}
      <section
        data-testid="watch-ai-analysis-section"
        className="rounded-xl border border-slate-300/60 bg-white/75 p-4 space-y-3.5 dark:border-slate-800 dark:bg-slate-900/65"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Первичный ИИ-анализ событий и готовый .md-отчёт
              </h3>
              <p className="mt-0.5 text-[0.71875rem] text-slate-500 dark:text-slate-400">
                Агент-наблюдатель автоматически разбирает выбранные события (по умолчанию — сбои CI и ошибки агента) и формирует чистую <code>.md</code>-выжимку, которую можно сразу переслать в другой чат или разработчику без ручного разбора логов.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300/80 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 shrink-0">
            <input
              type="checkbox"
              data-testid="watch-ai-enabled-toggle"
              checked={watchAi.enabled}
              onChange={(e) => patchWatchAi({ enabled: e.target.checked })}
              className="h-4 w-4 accent-violet-600"
            />
            Включить ИИ-разбор
          </label>
        </div>

        <div className={watchAi.enabled ? 'space-y-3.5' : 'space-y-3.5 opacity-60 pointer-events-none'}>
          {/* Model selection mode */}
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Модель для первичного анализа
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  watchAi.modelMode === 'auto_local'
                    ? 'border-violet-500/60 bg-violet-500/10 text-slate-900 dark:text-slate-50'
                    : 'border-slate-200/80 bg-white/70 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="watch-ai-model-mode"
                  data-testid="watch-ai-mode-auto-local"
                  checked={watchAi.modelMode === 'auto_local'}
                  onChange={() => patchWatchAi({ modelMode: 'auto_local' })}
                  className="mt-0.5 accent-violet-600"
                />
                <div className="min-w-0">
                  <div className="font-medium">По умолчанию (модель устройства / локальная)</div>
                  <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    {resolvedDeviceDefault
                      ? `Подставляется модель по умолчанию этого устройства (${resolvedDeviceDefault.modelId} · ${resolvedDeviceDefault.provider.name}). Если её сбросить — используется любая доступная локальная модель.`
                      : 'Если в «Провайдеры и модели» задана модель по умолчанию для устройства — используется она; иначе берётся любая доступная локальная модель.'}
                  </div>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  watchAi.modelMode === 'manual'
                    ? 'border-violet-500/60 bg-violet-500/10 text-slate-900 dark:text-slate-50'
                    : 'border-slate-200/80 bg-white/70 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="watch-ai-model-mode"
                  data-testid="watch-ai-mode-manual"
                  checked={watchAi.modelMode === 'manual'}
                  onChange={() => {
                    const fallbackProv =
                      providers.find((p) => p.id === watchAi.providerId) ||
                      providers.find((p) => p.id === selectedProviderId) ||
                      providers[0];
                    const fallbackModel =
                      watchAi.model ||
                      (fallbackProv && selectedProviderId === fallbackProv.id && selectedModel
                        ? selectedModel
                        : fallbackProv?.models?.[0] || '');
                    patchWatchAi({
                      modelMode: 'manual',
                      providerId: fallbackProv?.id ?? '',
                      model: fallbackModel,
                    });
                  }}
                  className="mt-0.5 accent-violet-600"
                />
                <div className="min-w-0">
                  <div className="font-medium">Выбрать модель вручную</div>
                  <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Любой провайдер и модель (локальная или облачная) на ваш выбор.
                  </div>
                </div>
              </label>
            </div>

            {watchAi.modelMode === 'manual' && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                <div>
                  <label
                    htmlFor="watch-ai-provider-select"
                    className="mb-1 block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300"
                  >
                    Провайдер
                  </label>
                  <AnimatedSelect
                    testId="watch-ai-provider-select"
                    ariaLabel="Провайдер для анализа Watch"
                    placeholder="— Выберите провайдера —"
                    searchPlaceholder="Поиск провайдера…"
                    className="w-full"
                    value={watchAi.providerId ?? ''}
                    onChange={(nextProvId) => {
                      const nextProv = providers.find((p) => p.id === nextProvId);
                      const nextModel =
                        nextProv?.favoriteModels?.[0] || nextProv?.models?.[0] || '';
                      patchWatchAi({ providerId: nextProvId, model: nextModel });
                    }}
                    options={[
                      { value: '', label: '— Выберите провайдера —' },
                      ...providers.map((p) => {
                        const isLoc = !p.isOnline || isLocalProviderUrl(p.baseUrl);
                        return {
                          value: p.id,
                          label: `${p.name} (${isLoc ? 'локальный' : 'облачный'})`,
                          hint: p.baseUrl,
                        };
                      }),
                    ]}
                  />
                </div>

                <div>
                  <label
                    htmlFor="watch-ai-model-select"
                    className="mb-1 block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300"
                  >
                    Модель
                  </label>
                  {selectedManualProvider && selectedManualProvider.models.length > 0 ? (
                    <AnimatedSelect
                      testId="watch-ai-model-select"
                      ariaLabel="Модель для анализа Watch"
                      mono
                      placeholder="Выберите модель…"
                      searchPlaceholder="Поиск модели…"
                      className="w-full"
                      value={watchAi.model ?? ''}
                      onChange={(val) => patchWatchAi({ model: val })}
                      options={[
                        ...(!selectedManualProvider.models.includes(watchAi.model ?? '') &&
                        watchAi.model
                          ? [{ value: watchAi.model, label: watchAi.model, hint: 'текущая' }]
                          : []),
                        ...selectedManualProvider.models.map((m) => ({
                          value: m,
                          label: m,
                        })),
                      ]}
                    />
                  ) : (
                    <input
                      id="watch-ai-model-select"
                      data-testid="watch-ai-model-input"
                      type="text"
                      value={watchAi.model ?? ''}
                      onChange={(e) => patchWatchAi({ model: e.target.value })}
                      placeholder="Введите ID модели…"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-slate-200/80 bg-white/75 px-2.5 py-2 space-y-2 dark:border-slate-800 dark:bg-slate-900/60">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  data-testid="watch-ai-reuse-recent-local-toggle"
                  checked={watchAi.reuseRecentLocalModel !== false}
                  onChange={(e) => patchWatchAi({ reuseRecentLocalModel: e.target.checked })}
                  className="mt-0.5 accent-violet-600"
                />
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 dark:text-slate-100">
                    Не выгружать недавнюю локальную текстовую модель у этого же провайдера
                  </div>
                  <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Если выбрана локальная модель и недавно на этом устройстве выполнялись
                    текстовые задачи у того же провайдера, отчёт пойдёт через последнюю загруженную
                    текстовую модель (Whisper / OCR-only пропускаются). Сначала проверяется живой
                    статус/TTL модели на сервере (<span className="font-mono">/running</span>,{' '}
                    <span className="font-mono">/api/ps</span>); если он недоступен — действует
                    ручное окно времени.
                  </div>
                </div>
              </label>

              {watchAi.reuseRecentLocalModel !== false && (
                <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-0.5 text-[0.6875rem] text-slate-600 dark:text-slate-300">
                  <label
                    htmlFor="watch-ai-recent-window-input"
                    className="min-w-0 text-[0.6875rem] text-slate-600 dark:text-slate-300"
                  >
                    Ручное окно (если сервер не отдал TTL / список активных моделей):
                  </label>
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <input
                      id="watch-ai-recent-window-input"
                      data-testid="watch-ai-recent-window-input"
                      type="number"
                      min={MIN_WATCH_AI_RECENT_LOCAL_WINDOW_SEC}
                      max={MAX_WATCH_AI_RECENT_LOCAL_WINDOW_SEC}
                      step={15}
                      value={
                        watchAi.recentLocalModelWindowSec ??
                        DEFAULT_WATCH_AI_RECENT_LOCAL_WINDOW_SEC
                      }
                      onChange={(e) => {
                        const rawVal = Number(e.target.value);
                        if (!Number.isFinite(rawVal)) return;
                        patchWatchAi({
                          recentLocalModelWindowSec: normalizeWatchAiRecentLocalWindowSec(rawVal),
                        });
                      }}
                      className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      сек (≈{' '}
                      {Math.max(
                        1,
                        Math.round(
                          (watchAi.recentLocalModelWindowSec ??
                            DEFAULT_WATCH_AI_RECENT_LOCAL_WINDOW_SEC) / 60,
                        ),
                      )}{' '}
                      мин)
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div
              data-testid="watch-ai-resolved-status"
              className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[0.6875rem] ${
                resolvedWatchAiTarget.ok
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div>
                  {resolvedWatchAiTarget.ok ? (
                    <>
                      {resolvedWatchAiTarget.source === 'device_default'
                        ? 'Модель по умолчанию устройства: '
                        : resolvedWatchAiTarget.source === 'manual'
                          ? 'Переопределено для Watch: '
                          : 'Авто (локальная модель): '}
                      <strong className="font-mono">{resolvedWatchAiTarget.label}</strong>
                    </>
                  ) : (
                    <>
                      {resolvedWatchAiTarget.reason} При срабатывании будет отправлена обычная
                      техническая выжимка без ИИ.
                    </>
                  )}
                </div>
                {resolvedEffectiveWatchAiTarget.ok &&
                  resolvedEffectiveWatchAiTarget.source === 'recent_local' && (
                    <div
                      data-testid="watch-ai-recent-active-hint"
                      className="text-[0.65625rem] opacity-90"
                    >
                      Сейчас вместо переключения будет переиспользована{' '}
                      <strong className="font-mono">{resolvedEffectiveWatchAiTarget.model}</strong>{' '}
                      ({resolvedEffectiveWatchAiTarget.recentReason}
                      {targetModelTtlSec ? `, TTL ${targetModelTtlSec} с` : ''}).
                    </div>
                  )}
                {resolvedWatchAiTarget.ok &&
                  !isLocalProviderConfig(resolvedWatchAiTarget.provider) && (
                    <div className="text-[0.65625rem] opacity-85">
                      Выбран облачный провайдер — опция удержания локальной модели не применяется.
                    </div>
                  )}
              </div>
              {onOpenProvidersSettings && (
                <button
                  type="button"
                  onClick={onOpenProvidersSettings}
                  className="shrink-0 rounded border border-current/25 bg-white/60 px-2 py-0.5 text-[0.65625rem] font-medium hover:bg-white dark:bg-slate-900/50 dark:hover:bg-slate-900"
                >
                  Модель по умолчанию
                </button>
              )}
            </div>
          </div>

          {/* Busy provider behavior */}
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium text-slate-800 dark:text-slate-100">
                Если провайдер занят другой задачей
              </div>
              {(watchAi.onProviderBusy ?? 'wait') === 'wait' && (
                <div className="inline-flex items-center gap-1.5 text-[0.6875rem] text-slate-600 dark:text-slate-300">
                  <span>Ждать до:</span>
                  <AnimatedSelect
                    testId="watch-ai-busy-timeout-select"
                    ariaLabel="Максимальное время ожидания свободного слота провайдера"
                    className="min-w-[92px]"
                    value={String(watchAi.busyWaitTimeoutSec ?? 180)}
                    onChange={(val) =>
                      patchWatchAi({ busyWaitTimeoutSec: Number(val) || 180 })
                    }
                    options={[
                      { value: '60', label: '1 мин' },
                      { value: '180', label: '3 мин' },
                      { value: '300', label: '5 мин' },
                      { value: '600', label: '10 мин' },
                      { value: '900', label: '15 мин' },
                    ]}
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  (watchAi.onProviderBusy ?? 'wait') === 'wait'
                    ? 'border-violet-500/60 bg-violet-500/10 text-slate-900 dark:text-slate-50'
                    : 'border-slate-200/80 bg-white/70 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="watch-ai-busy-policy"
                  data-testid="watch-ai-busy-wait"
                  checked={(watchAi.onProviderBusy ?? 'wait') === 'wait'}
                  onChange={() => patchWatchAi({ onProviderBusy: 'wait' })}
                  className="mt-0.5 accent-violet-600"
                />
                <div className="min-w-0">
                  <div className="font-medium">Дождаться и прислать выжимку позже</div>
                  <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Сразу отправляется техническое уведомление, а ИИ-разбор ждёт завершения текущего запроса и приходит отдельным сообщением.
                  </div>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  watchAi.onProviderBusy === 'skip'
                    ? 'border-violet-500/60 bg-violet-500/10 text-slate-900 dark:text-slate-50'
                    : 'border-slate-200/80 bg-white/70 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="watch-ai-busy-policy"
                  data-testid="watch-ai-busy-skip"
                  checked={watchAi.onProviderBusy === 'skip'}
                  onChange={() => patchWatchAi({ onProviderBusy: 'skip' })}
                  className="mt-0.5 accent-violet-600"
                />
                <div className="min-w-0">
                  <div className="font-medium">Не ждать — пропустить ИИ-разбор</div>
                  <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Если все слоты провайдера заняты, отправляется только обычная техническая сводка без ИИ-выжимки.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Events matrix */}
          <div className="space-y-1.5">
            <div className="font-medium text-slate-700 dark:text-slate-300">
              Для каких событий запускать первичный ИИ-разбор
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {TRIGGER_EVENT_DESCRIPTORS.map((ev) => (
                <label
                  key={ev.kind}
                  className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 py-2 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:bg-slate-800/60"
                >
                  <input
                    type="checkbox"
                    data-testid={`watch-ai-event-${ev.kind}`}
                    checked={Boolean(watchAi.events[ev.kind])}
                    onChange={(e) =>
                      patchWatchAi({
                        events: {
                          ...watchAi.events,
                          [ev.kind]: e.target.checked,
                        },
                      })
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-violet-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-100">
                      {ev.label}
                    </div>
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      {ev.description}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Custom focus instructions */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="watch-ai-instructions-input"
                className="font-medium text-slate-700 dark:text-slate-300"
              >
                Что включать в готовый .md-отчёт (опционально)
              </label>
              {watchAi.customInstructions?.trim() && (
                <button
                  type="button"
                  onClick={() => patchWatchAi({ customInstructions: '' })}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[0.6875rem] text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  По умолчанию
                </button>
              )}
            </div>
            <AutoGrowTextarea
              id="watch-ai-instructions-input"
              data-testid="watch-ai-instructions-input"
              value={watchAi.customInstructions ?? ''}
              onChange={(e) => patchWatchAi({ customInstructions: e.target.value })}
              placeholder={DEFAULT_WATCH_AI_INSTRUCTIONS}
              minRows={2}
              maxHeightPx={160}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[0.71875rem] leading-relaxed text-slate-800 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
          </div>
        </div>
      </section>

      {/* Telegram Bot & Serverless Interactive Replies */}
      <section className="rounded-xl border border-slate-300/60 bg-white/75 p-4 space-y-4 dark:border-slate-800 dark:bg-slate-900/65">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Telegram-бот, триггеры и ответы без сервера
              </h3>
              <p className="mt-0.5 text-[0.71875rem] text-slate-500 dark:text-slate-400">
                Отправляет уведомления и <code>.md</code>-выжимки при сбоях CI и событиях Watch, а
                также принимает ваши ответы прямо из Telegram через исходящий{' '}
                <code>getUpdates</code> long-polling — собственный сервер или белый IP не требуются.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300/80 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 shrink-0">
            <input
              type="checkbox"
              data-testid="telegram-enabled-toggle"
              checked={tg.enabled}
              onChange={(e) => patchTelegram({ enabled: e.target.checked })}
              className="h-4 w-4 accent-sky-600"
            />
            Включить бота
          </label>
        </div>

        <div
          data-testid="tg-device-signature-box"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/25 bg-sky-50/60 px-3 py-2 text-[0.71875rem] dark:border-sky-500/25 dark:bg-sky-950/25"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span className="text-slate-700 dark:text-slate-200 truncate">
              Подпись этого устройства в боте:{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-50">
                {effectiveDeviceName}
              </strong>
            </span>
            {effectiveDeviceTag && (
              <code className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[0.65625rem] text-sky-700 dark:text-sky-300">
                #{effectiveDeviceTag}
              </code>
            )}
          </div>
          <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
            Кнопки и ответы на сообщения подписываются этим устройством — чужие устройства их пропускают.
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="tg-bot-token-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Токен бота (@BotFather)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="tg-bot-token-input"
                data-testid="tg-bot-token-input"
                type={showToken ? 'text' : 'password'}
                value={tg.botToken ?? ''}
                onChange={(e) => patchTelegram({ botToken: e.target.value })}
                placeholder="123456789:AAH..."
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? 'Скрыть токен бота' : 'Показать токен бота'}
                className="rounded-lg border border-slate-300 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Хранится только на этом устройстве и не попадает в файлы синхронизации настроек.
            </p>
          </div>

          <div>
            <label
              htmlFor="tg-chat-id-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Ваш Telegram Chat ID / User ID
            </label>
            <input
              id="tg-chat-id-input"
              data-testid="tg-chat-id-input"
              type="text"
              value={tg.targetChatId}
              onChange={(e) => patchTelegram({ targetChatId: e.target.value })}
              placeholder="Например: 123456789 (узнать у @userinfobot)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Ответы из Telegram принимаются строго от указанных ID (можно через запятую).
            </p>
          </div>
        </div>

        {/* Transport selector: Direct getUpdates vs Telegram Serverless (tgcloud) Relay */}
        <div
          data-testid="tg-transport-section"
          className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/45"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              Режим получения обновлений Telegram
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              {([
                { id: 'direct', label: 'Прямой getUpdates' },
                { id: 'relay', label: 'Relay / tgcloud (все устройства)' },
              ] as Array<{ id: TelegramUpdateTransport; label: string }>).map((opt) => {
                const active = (tg.updateTransport || 'direct') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`tg-transport-${opt.id}`}
                    onClick={() => patchTelegram({ updateTransport: opt.id })}
                    className={`rounded-md px-2.5 py-1 text-[0.6875rem] font-medium transition ${
                      active
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(tg.updateTransport || 'direct') === 'relay' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tg-relay-url-input"
                    className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
                  >
                    URL endpoint релея (из <code>tgcloud push</code>)
                  </label>
                  <input
                    id="tg-relay-url-input"
                    data-testid="tg-relay-url-input"
                    type="url"
                    value={tg.relayUrl ?? ''}
                    onChange={(e) => patchTelegram({ relayUrl: e.target.value })}
                    placeholder="https://.../api/events"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[0.71875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tg-relay-secret-input"
                    className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Секрет релея (<code>MWAI_RELAY_SECRET</code>)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="tg-relay-secret-input"
                      data-testid="tg-relay-secret-input"
                      type={showRelaySecret ? 'text' : 'password'}
                      value={tg.relayAuthToken ?? ''}
                      onChange={(e) => patchTelegram({ relayAuthToken: e.target.value })}
                      placeholder="Секрет (Bearer token)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[0.71875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      data-testid="tg-relay-generate-secret-btn"
                      title="Сгенерировать новый MWAI_RELAY_SECRET"
                      onClick={() => {
                        const generated = generateTelegramRelaySecret();
                        patchTelegram({ relayAuthToken: generated });
                        setShowRelaySecret(true);
                        setShowRelayGuide(true);
                        navigator.clipboard?.writeText(generated).catch(() => {});
                        setCopiedRelayKey('secret');
                        setTimeout(() => setCopiedRelayKey((k) => (k === 'secret' ? null : k)), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/10 px-2 py-1.5 text-[0.6875rem] font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {copiedRelayKey === 'secret' ? 'Скопирован' : 'Создать'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRelaySecret((v) => !v)}
                      aria-label={showRelaySecret ? 'Скрыть секрет релея' : 'Показать секрет релея'}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {showRelaySecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2.5 text-[0.6875rem] leading-relaxed text-slate-700 space-y-2 dark:text-slate-300">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Зачем нужен Relay:</strong> все события (включая чужие{' '}
                    <code>/start</code>) приходят на каждое устройство по своему offset без гонки{' '}
                    <code>getUpdates</code>. Секрет хранится только локально и не синхронизируется.
                  </span>
                  <button
                    type="button"
                    data-testid="tg-relay-guide-toggle"
                    onClick={() => setShowRelayGuide((v) => !v)}
                    className="inline-flex items-center gap-1 rounded border border-sky-400/50 bg-white px-2 py-0.5 font-medium text-sky-700 hover:bg-sky-50 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-slate-800"
                  >
                    {showRelayGuide ? (
                      <>
                        <ChevronDown className="h-3 w-3" />
                        Скрыть инструкцию
                      </>
                    ) : (
                      <>
                        <ChevronRight className="h-3 w-3" />
                        Пошаговая настройка
                      </>
                    )}
                  </button>
                </div>

                {showRelayGuide && (() => {
                  const copyCmd = (key: string, text: string) => {
                    navigator.clipboard?.writeText(text).catch(() => {});
                    setCopiedRelayKey(key);
                    setTimeout(() => setCopiedRelayKey((k) => (k === key ? null : k)), 1500);
                  };
                  const secretCmd = `tgcloud secret set MWAI_RELAY_SECRET=${tg.relayAuthToken?.trim() || '<сгенерируйте-секрет-выше>'}`;
                  const renderCmdRow = (key: string, label: string, cmd: string) => (
                    <div key={key} className="flex items-center gap-1.5">
                      <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400 shrink-0 w-16">
                        {label}
                      </span>
                      <code className="flex-1 min-w-0 truncate rounded bg-white/90 px-2 py-1 font-mono text-[0.65625rem] text-slate-800 border border-slate-200 dark:bg-slate-950 dark:text-slate-200 dark:border-slate-800">
                        {cmd}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyCmd(key, cmd)}
                        className="shrink-0 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-[0.625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Copy className="h-2.5 w-2.5" />
                        {copiedRelayKey === key ? 'ОК' : 'Копировать'}
                      </button>
                    </div>
                  );
                  return (
                    <div
                      data-testid="tg-relay-steps"
                      className="space-y-2 border-t border-sky-500/20 pt-2"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          Шаг 0. Если нет Node.js / npm (нужен только для <code>@tgcloud/cli</code>)
                        </div>
                        {renderCmdRow('win', 'Windows', 'winget install OpenJS.NodeJS.LTS')}
                        {renderCmdRow('mac', 'macOS', 'brew install node')}
                        {renderCmdRow('linux', 'Linux', 'sudo apt install -y nodejs npm')}
                        <p className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                          После установки Node.js (или с сайта <code>nodejs.org</code>) откройте новый терминал.
                        </p>
                      </div>

                      <div className="space-y-1">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          Шаг 1. В <code>@BotFather</code> включите Serverless
                        </div>
                        <p className="text-[0.65625rem] text-slate-600 dark:text-slate-400">
                          Откройте бота в <code>@BotFather</code> → <strong>Serverless</strong> →{' '}
                          <strong>CLI Access</strong> → <strong>Access Token</strong> (получите строку вида{' '}
                          <code>app&lt;id&gt;:&lt;secret&gt;</code>).
                        </p>
                      </div>

                      <div className="space-y-1">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          Шаг 2. Установите CLI и войдите
                        </div>
                        {renderCmdRow('install', 'Установка', 'npm install -g @tgcloud/cli')}
                        {renderCmdRow('login', 'Вход', 'tgcloud login')}
                      </div>

                      <div className="space-y-1">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          Шаг 3. Задайте секрет и задеплойте шаблон из репозитория
                        </div>
                        {renderCmdRow('cd', 'Папка', 'cd integrations/tgcloud-relay')}
                        {renderCmdRow('setsec', 'Секрет', secretCmd)}
                        {renderCmdRow('push', 'Деплой', 'tgcloud push')}
                      </div>

                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          Шаг 4. Подключите остальные устройства
                        </div>
                        <p className="text-[0.65625rem] text-slate-600 dark:text-slate-400">
                          Скопируйте выданный после <code>tgcloud push</code> адрес вида{' '}
                          <code>https://&lt;app&gt;.tgcloud.ai/api/events</code> и тот же{' '}
                          <code>MWAI_RELAY_SECRET</code> в поля выше на каждом устройстве.
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : (
            <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Без <code>tgcloud</code> всё продолжает работать напрямую через{' '}
              <code>getUpdates</code> (удобно для 1 устройства). Если на общем конфиге одновременно
              работают 2+ устройства с одним ботом: пуши приходят со всех устройств (с подписью имени),
              а для надёжных ответов на конкретное устройство (через Reply, кнопки,{' '}
              <code>/devices</code> или <code>/to &lt;имя&gt; &lt;текст&gt;</code>) включите{' '}
              <strong>Relay / tgcloud</strong>, чтобы устройства не перехватывали{' '}
              <code>getUpdates</code> друг у друга. Токен бота хранится локально на каждом устройстве.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="tg-verify-btn"
            disabled={busyAction !== null}
            onClick={() => void handleVerifyBot()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            {busyAction === 'verify' ? 'Проверка…' : 'Проверить бота'}
          </button>
          <button
            type="button"
            data-testid="tg-test-send-btn"
            disabled={busyAction !== null}
            onClick={() => void handleSendTest()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busyAction === 'test' ? 'Отправка…' : 'Отправить тест + .md'}
          </button>
          <button
            type="button"
            data-testid="tg-sync-commands-btn"
            disabled={busyAction !== null}
            onClick={() => void handleSyncCommands()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Terminal className="h-3.5 w-3.5 text-sky-500" />
            {busyAction === 'commands' ? 'Обновление…' : 'Обновить /команды в Telegram'}
          </button>
          {tg.botUsername && (
            <span className="font-mono text-[0.71875rem] text-emerald-700 dark:text-emerald-400">
              Активный бот: @{tg.botUsername.replace(/^@/, '')}
            </span>
          )}
        </div>

        {statusFeedback && (
          <div
            data-testid="tg-status-feedback"
            className={`rounded-lg border px-3 py-2 text-xs ${
              statusFeedback.kind === 'ok'
                ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                : 'border-rose-300 bg-rose-50/80 text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-200'
            }`}
          >
            {statusFeedback.text}
          </div>
        )}

        {/* Triggers & Attachments */}
        <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
          <div className="font-semibold text-slate-800 dark:text-slate-100">
            Триггер-события для уведомлений
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TRIGGER_EVENT_DESCRIPTORS.map((ev) => (
              <label
                key={ev.kind}
                className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/45"
              >
                <input
                  type="checkbox"
                  data-testid={`trigger-event-${ev.kind}`}
                  checked={Boolean(tg.events[ev.kind])}
                  onChange={(e) => toggleEvent(ev.kind, e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-sky-600 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-slate-800 dark:text-slate-100">
                    {ev.label}
                  </span>
                  <span className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {ev.description}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/45">
              <input
                type="checkbox"
                data-testid="tg-attach-md-toggle"
                checked={tg.attachMarkdownDigest}
                onChange={(e) => patchTelegram({ attachMarkdownDigest: e.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 accent-sky-600 shrink-0"
              />
              <span>
                <span className="flex items-center gap-1 font-medium text-slate-800 dark:text-slate-100">
                  <FileText className="h-3.5 w-3.5 text-sky-500" />
                  Прикреплять .md-выжимку
                </span>
                <span className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  При сбое CI или сводке Watch прикладывает Markdown-файл с деталями ошибки.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/45">
              <input
                type="checkbox"
                data-testid="tg-interactive-polling-toggle"
                checked={tg.interactivePollingEnabled}
                onChange={(e) => patchTelegram({ interactivePollingEnabled: e.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 accent-sky-600 shrink-0"
              />
              <span>
                <span className="flex items-center gap-1 font-medium text-slate-800 dark:text-slate-100">
                  <Radio className="h-3.5 w-3.5 text-emerald-500" />
                  Интерактивные ответы (без сервера)
                </span>
                <span className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Напишите боту <code className="font-mono">/help</code> или <code className="font-mono">/manual</code> — он пришлёт все доступные команды с примерами. Обычный текст попадёт напрямую в активный чат/проект.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 sm:col-span-2 dark:border-slate-800 dark:bg-slate-950/45">
              <input
                type="checkbox"
                data-testid="tg-include-release-notes-toggle"
                checked={tg.includeReleaseNotes ?? true}
                onChange={(e) => patchTelegram({ includeReleaseNotes: e.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 accent-sky-600 shrink-0"
              />
              <span>
                <span className="flex items-center gap-1 font-medium text-slate-800 dark:text-slate-100">
                  <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                  Показывать описание обновления при новых релизах
                </span>
                <span className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Добавляет сворачиваемый блок с текстом релиза в Telegram и объединяет его с отчётом об успешном CI, если этот CI выпустил сборку.
                </span>
              </span>
            </label>
          </div>

          {/* Customizable Telegram notification template */}
          <div className="pt-1">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="tg-notification-template-input"
                className="font-medium text-slate-700 dark:text-slate-300"
              >
                Шаблон уведомлений Telegram
              </label>
              <div className="flex items-center gap-1.5">
                <TemplateVariablesPicker
                  title={TEMPLATE_VARIABLE_SETS.telegram_notification.title}
                  description={TEMPLATE_VARIABLE_SETS.telegram_notification.description}
                  variables={TEMPLATE_VARIABLE_SETS.telegram_notification.variables}
                  onInsert={(token) =>
                    insertTokenIntoTextarea(
                      tgTemplateInputRef.current,
                      tg.notificationTemplate ?? DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE,
                      token,
                      (next) => patchTelegram({ notificationTemplate: next }),
                    )
                  }
                  resetKey={`${resetKey ?? ''}:telegram_notification`}
                  testId="tg-template-vars"
                />
                <button
                  type="button"
                  data-testid="tg-template-reset-btn"
                  onClick={() =>
                    patchTelegram({ notificationTemplate: DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE })
                  }
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[0.6875rem] text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Сбросить
                </button>
              </div>
            </div>
            <AutoGrowTextarea
              ref={tgTemplateInputRef}
              id="tg-notification-template-input"
              data-testid="tg-notification-template-input"
              value={tg.notificationTemplate ?? DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE}
              onChange={(e) => patchTelegram({ notificationTemplate: e.target.value })}
              minRows={5}
              maxHeightPx={260}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[0.71875rem] leading-relaxed text-slate-800 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
          </div>

          <div
            data-testid="tg-commands-guide"
            className="rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 space-y-1.5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Команды Telegram-бота (/menu) и формат сводок
              </span>
              <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                Краткий итог + «Ожидается от вас» + .md-вложение
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-[0.6875rem] text-slate-600 dark:text-slate-400">
              {TELEGRAM_BOT_COMMANDS.slice(0, 8).map((c) => (
                <div key={c.command} className="truncate">
                  <code className="font-mono text-sky-700 dark:text-sky-400">/{c.command}</code> —{' '}
                  {c.description}
                </div>
              ))}
            </div>
            <p className="text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
              <strong>Офлайн-очередь:</strong> если хост mwai выключен, Telegram хранит входящие сообщения боту на своих серверах до <strong>24 часов</strong> — при следующем запуске mwai последовательно обработает накопившиеся команды и сообщения по сохранённому offset.
            </p>
          </div>
        </div>

        {/* Bot Profile Setup */}
        <div className="space-y-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Профиль бота прямо из mwai
              </div>
              <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                Задайте имя, короткое описание и полное описание через Telegram Bot API.
              </div>
            </div>
            <button
              type="button"
              data-testid="tg-apply-profile-btn"
              disabled={busyAction !== null}
              onClick={() => void handleApplyProfile()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/60 bg-sky-500/10 px-3 py-1.5 font-semibold text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {busyAction === 'profile' ? 'Применение…' : 'Применить к боту'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tg-profile-name-input"
                className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
              >
                Имя бота (setMyName)
              </label>
              <input
                id="tg-profile-name-input"
                data-testid="tg-profile-name-input"
                type="text"
                value={tg.profile?.name ?? ''}
                onChange={(e) =>
                  patchTelegram({
                    profile: { ...tg.profile!, name: e.target.value },
                  })
                }
                placeholder="mwai Assistant"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="tg-profile-short-input"
                className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
              >
                Короткое описание (About)
              </label>
              <input
                id="tg-profile-short-input"
                type="text"
                value={tg.profile?.shortDescription ?? ''}
                onChange={(e) =>
                  patchTelegram({
                    profile: { ...tg.profile!, shortDescription: e.target.value },
                  })
                }
                placeholder="Уведомления и управление проектами mwai"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="tg-profile-desc-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Полное описание (что умеет бот)
            </label>
            <textarea
              id="tg-profile-desc-input"
              rows={2}
              value={tg.profile?.description ?? ''}
              onChange={(e) =>
                patchTelegram({
                  profile: { ...tg.profile!, description: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-[0.6875rem] text-slate-600 dark:border-slate-800 dark:bg-slate-950/55 dark:text-slate-400">
            <span>
              <strong>Аватарка бота:</strong> Telegram Bot API не позволяет загружать аватарку бота
              программно — задайте её один раз через <code>@BotFather</code> командой{' '}
              <code>/setuserpic</code>.
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText('/setuserpic').catch(() => {});
                setCopiedUserpicCmd(true);
                setTimeout(() => setCopiedUserpicCmd(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Copy className="h-3 w-3" />
              {copiedUserpicCmd ? 'Скопировано' : 'Копировать /setuserpic'}
            </button>
          </div>
        </div>

        {/* Recent & Saved Telegram Users Directory */}
        <div
          data-testid="tg-users-section"
          className="space-y-2.5 border-t border-slate-200/80 pt-3 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  Пользователи Telegram ({telegramUsers.length} · сохранённых: {savedUsers.length})
                </div>
                <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Все, кто обращался к боту (включая чужие /start). Можно запомнить контакт с именем и добавить в получатели пушей.
                </div>
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[0.6875rem] text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showOnlySavedUsers}
                onChange={(e) => setShowOnlySavedUsers(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-600"
              />
              Только сохранённые
            </label>
          </div>

          {visibleUsers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300/80 bg-slate-50/60 px-3 py-3 text-center text-[0.6875rem] text-slate-500 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400">
              {showOnlySavedUsers
                ? 'Сохранённых контактов пока нет — нажмите на закладку у нужного пользователя.'
                : 'Пока никто не писал боту.'}
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 rounded-lg border border-slate-200/80 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
              {visibleUsers.map((user) => {
                const isEditing = editingAliasKey === user.key;
                return (
                  <div
                    key={user.key}
                    data-testid="tg-user-row"
                    className="flex flex-wrap items-center gap-2 px-3 py-2 text-[0.71875rem]"
                  >
                    <button
                      type="button"
                      data-testid="tg-user-save-toggle"
                      title={user.saved ? 'Убрать из сохранённых' : 'Запомнить пользователя'}
                      onClick={() => onToggleSaveTelegramUser?.(user.key)}
                      className={`rounded p-1 transition ${
                        user.saved
                          ? 'text-amber-500 bg-amber-500/12'
                          : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <Bookmark className="h-3.5 w-3.5" fill={user.saved ? 'currentColor' : 'none'} />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {user.alias || user.fromName || user.chatId}
                        </span>
                        {user.alias && user.fromName && (
                          <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                            ({user.fromName})
                          </span>
                        )}
                        <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {user.chatId}
                        </code>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[0.625rem] font-medium ${
                            user.isAuthorized
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-orange-500/12 text-orange-700 dark:text-orange-300'
                          }`}
                        >
                          {user.isAuthorized ? 'Разрешён' : 'Внешний'}
                        </span>
                      </div>
                      <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        Событий: {user.interactionsCount} · {formatHookTime(user.lastSeenAt)}
                        {user.lastAction ? ` · «${user.lastAction}»` : ''}
                      </div>
                      {isEditing && (
                        <div className="mt-1 flex items-center gap-1">
                          <input
                            type="text"
                            value={aliasDraft}
                            onChange={(e) => setAliasDraft(e.target.value)}
                            placeholder="Заметка / имя (например: Личный TG)"
                            className="flex-1 min-w-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateTelegramUserAlias?.(user.key, aliasDraft);
                              setEditingAliasKey(null);
                            }}
                            className="rounded bg-sky-600 px-2 py-0.5 text-[0.65625rem] font-medium text-white hover:bg-sky-500"
                          >
                            ОК
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAliasKey(isEditing ? null : user.key);
                          setAliasDraft(user.alias || user.fromName || '');
                        }}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[0.625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Имя
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAppendChatIdToAllowed(user.chatId)}
                        className="rounded border border-sky-400/50 bg-sky-500/10 px-1.5 py-0.5 text-[0.625rem] font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                      >
                        В получатели
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddTelegramChannel(
                            user.chatId,
                            `TG: ${user.alias || user.fromName || user.chatId}`,
                          )
                        }
                        className="rounded border border-emerald-400/50 bg-emerald-500/10 px-1.5 py-0.5 text-[0.625rem] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        + Канал
                      </button>
                      <button
                        type="button"
                        title="Забыть контакт"
                        onClick={() => onForgetTelegramUser?.(user.key)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Structured Telegram & Webhook Event Log Viewer */}
        <div
          data-testid="tg-hook-log-section"
          className="space-y-3 border-t border-slate-200/80 pt-3 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  Лог хуков и событий Telegram / Webhook ({hookLogs.length})
                </div>
                <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Все входящие/исходящие события с фильтрацией по типу, целевому устройству и сортировкой.
                </div>
              </div>
            </div>
            {(() => {
              const hasSyncConfig = Boolean((settings.settingsSyncFilePath ?? '').trim());
              const effectiveMode = hasSyncConfig
                ? (settings.telegramHookLogSyncMode ?? 'local_only')
                : 'local_only';
              return (
                <div className="flex flex-wrap items-center gap-1.5">
                  <AnimatedSelect
                    size="xs"
                    align="right"
                    testId="tg-hook-log-sync-mode-select"
                    ariaLabel="Режим хранения событий Telegram и хуков"
                    searchPlaceholder="Режим хранения…"
                    className="w-[225px]"
                    value={effectiveMode}
                    onChange={(val) => {
                      if (val === 'shared_sidecar' && !hasSyncConfig) return;
                      onUpdateSettings({
                        telegramHookLogSyncMode: val as 'local_only' | 'shared_sidecar',
                      });
                    }}
                    options={[
                      {
                        value: 'local_only',
                        label: 'Только локально',
                        hint: 'Хранить только на этом устройстве',
                      },
                      {
                        value: 'shared_sidecar',
                        label: 'Общий файл рядом с конфигом',
                        hint: hasSyncConfig
                          ? 'Мержить события всех устройств'
                          : 'Сначала подключите файл конфига',
                        disabled: !hasSyncConfig,
                      },
                    ]}
                  />
                  {effectiveMode === 'shared_sidecar' && onSyncHookLogsNow && (
                    <button
                      type="button"
                      data-testid="tg-hook-log-sync-btn"
                      onClick={() => void onSyncHookLogsNow()}
                      title="Прочитать и объединить общий файл событий прямо сейчас"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Обновить
                    </button>
                  )}
                  {onClearHookLogs && hookLogs.length > 0 && (
                    <button
                      type="button"
                      data-testid="tg-hook-log-clear-btn"
                      onClick={onClearHookLogs}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Очистить
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          {(() => {
            const syncPath = (settings.settingsSyncFilePath ?? '').trim();
            const hasSyncConfig = Boolean(syncPath);
            const isShared = hasSyncConfig && settings.telegramHookLogSyncMode === 'shared_sidecar';
            if (!hasSyncConfig) {
              return (
                <div
                  data-testid="tg-hook-log-sync-disabled-hint"
                  className="rounded-lg border border-slate-300/70 bg-slate-50/70 px-2.5 py-1.5 text-[0.6875rem] text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400"
                >
                  Чтобы включить общий файл событий для всех устройств, сначала подключите файл
                  синхронизации конфига в разделе «Данные и синхронизация».
                </div>
              );
            }
            if (!isShared) return null;
            const defaultSidecar = deriveTelegramHookLogSidecarPath(syncPath) ?? '';
            const customPath = (settings.telegramHookLogFilePath ?? '').trim();
            const effectivePath = resolveTelegramHookLogFilePath(syncPath, customPath);
            const isContentUri = /^content:\/\//i.test(syncPath) && !customPath;
            return (
              <div
                data-testid="tg-hook-log-sync-hint"
                className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/[0.06] p-2.5 text-[0.6875rem] text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    Файл общего журнала событий (путь сохраняется в конфиге)
                  </span>
                  {customPath && defaultSidecar && (
                    <button
                      type="button"
                      data-testid="tg-hook-log-path-reset"
                      onClick={() => onUpdateSettings({ telegramHookLogFilePath: '' })}
                      className="text-[0.65625rem] font-medium underline hover:opacity-80"
                    >
                      Сбросить (рядом с конфигом)
                    </button>
                  )}
                </div>
                <PathPickerInput
                  mode="save_file"
                  value={customPath || defaultSidecar}
                  onChange={(nextVal) =>
                    onUpdateSettings({
                      telegramHookLogFilePath: nextVal.trim() === defaultSidecar ? '' : nextVal.trim(),
                    })
                  }
                  defaultName="mwai-settings.telegram-events.json"
                  filterName="JSON Events Log"
                  extensions={['json']}
                  dialogTitle="Выберите файл общего журнала событий Telegram"
                  placeholder={defaultSidecar || 'Выберите путь к .telegram-events.json'}
                  ariaLabel="Путь к общему файлу событий Telegram"
                  testId="tg-hook-log-file-path-input"
                />
                <div className="text-[0.65625rem] opacity-85">
                  {effectivePath ? (
                    <>
                      События автоматически объединяются между устройствами. Одинаковые Telegram{' '}
                      <span className="font-mono">update_id</span> дедуплицируются (выполненные
                      события имеют приоритет над пропущенными).
                    </>
                  ) : isContentUri ? (
                    <>
                      На Android файл конфига выбран как одиночный документ{' '}
                      <span className="font-mono">content://</span> — выберите отдельный файл для
                      журнала событий вручную кнопкой «Обзор».
                    </>
                  ) : (
                    <>
                      Укажите путь к файлу журнала событий, чтобы объединять их между устройствами.
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-1.5" data-testid="tg-hook-log-filters">
            {HOOK_FILTER_ORDER.map((cat) => {
              const count =
                cat === 'all'
                  ? hookLogs.length
                  : hookLogs.filter((l) => l.category === cat).length;
              const active = hookFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  data-testid={`tg-hook-filter-${cat}`}
                  onClick={() => setHookFilter(cat)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-medium transition ${
                    active
                      ? 'border-sky-500 bg-sky-600 text-white'
                      : 'border-slate-300/80 bg-white/80 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{TELEGRAM_HOOK_CATEGORY_LABELS[cat]}</span>
                  {count > 0 && (
                    <span className={active ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                data-testid="tg-hook-log-search"
                value={hookQuery}
                onChange={(e) => setHookQuery(e.target.value)}
                placeholder="Поиск по тексту, команде, отправителю, chat_id или устройству…"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <AnimatedSelect
              testId="tg-hook-device-filter"
              ariaLabel="Фильтр по целевому устройству"
              searchPlaceholder="Поиск устройства…"
              className="min-w-[165px]"
              value={hookDeviceFilter}
              onChange={(val) => setHookDeviceFilter(val)}
              options={[
                { value: 'all', label: 'Все устройства' },
                { value: 'this_device', label: `Это устройство (${effectiveDeviceName})` },
                { value: 'untargeted', label: 'Без адресата' },
                ...availableDevices.map((dev) => ({ value: dev, label: dev })),
              ]}
            />
            <AnimatedSelect
              testId="tg-hook-sort-select"
              ariaLabel="Сортировка событий"
              align="right"
              searchPlaceholder="Сортировка…"
              className="min-w-[155px]"
              value={hookSortBy}
              onChange={(val) => setHookSortBy(val as TelegramHookSortMode)}
              options={[
                { value: 'newest', label: 'Сначала новые' },
                { value: 'oldest', label: 'Сначала старые' },
                { value: 'device', label: 'По устройству' },
              ]}
            />
          </div>

          {filteredHookLogs.length === 0 ? (
            <div
              data-testid="tg-hook-log-empty"
              className="rounded-lg border border-dashed border-slate-300/80 bg-slate-50/60 px-3 py-5 text-center text-[0.71875rem] text-slate-500 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400"
            >
              {hookLogs.length === 0
                ? 'Событий пока нет — отправьте тест или напишите боту /start в Telegram.'
                : 'По выбранному фильтру событий не найдено.'}
            </div>
          ) : (
            <div
              data-testid="tg-hook-log-list"
              className="max-h-72 overflow-y-auto divide-y divide-slate-200/70 rounded-lg border border-slate-200/80 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50"
            >
              {filteredHookLogs.map((item) => {
                const isExpanded = Boolean(expandedHookIds[item.id]);
                return (
                  <div
                    key={item.id}
                    data-testid="tg-hook-log-item"
                    className="px-3 py-2 space-y-1 text-[0.71875rem]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        {formatHookTime(item.timestamp)}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-semibold ${HOOK_CATEGORY_BADGE_CLASS[item.category]}`}
                      >
                        {TELEGRAM_HOOK_CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                        {item.direction === 'out' ? '↑' : item.direction === 'in' ? '↓' : '•'}{' '}
                        {HOOK_STATUS_LABEL[item.status]}
                      </span>
                      {item.action && (
                        <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {item.action}
                        </code>
                      )}
                      {item.targetDevice && (
                        <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                          → {item.targetDevice}
                        </span>
                      )}
                      {(item.fromName || item.chatId) && (
                        <span className="ml-auto font-mono text-[0.625rem] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                          {item.fromName || ''}
                          {item.fromName && item.chatId ? ' · ' : ''}
                          {item.chatId || ''}
                        </span>
                      )}
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-slate-800 dark:text-slate-200 break-words leading-snug">
                        {item.summary}
                      </p>
                      {item.rawPreview && (
                        <button
                          type="button"
                          onClick={() => toggleHookExpand(item.id)}
                          className="shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[0.625rem] font-medium text-sky-700 hover:bg-sky-500/10 dark:text-sky-400"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronDown className="h-3 w-3" />
                              Скрыть
                            </>
                          ) : (
                            <>
                              <ChevronRight className="h-3 w-3" />
                              Детали
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    {isExpanded && item.rawPreview && (
                      <pre className="mt-1 max-h-40 overflow-auto rounded border border-slate-200/80 bg-white/90 p-2 font-mono text-[0.625rem] leading-relaxed text-slate-700 whitespace-pre-wrap break-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                        {item.rawPreview}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Unified Multi-Channel Notification Destinations (Telegram / Webhook) */}
      <section
        data-testid="notification-channels-section"
        className="rounded-xl border border-slate-300/60 bg-white/75 p-4 space-y-3.5 dark:border-slate-800 dark:bg-slate-900/65"
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
              <Webhook className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Каналы уведомлений (мульти-назначение)
              </h3>
              <p className="mt-0.5 text-[0.71875rem] text-slate-500 dark:text-slate-400">
                Настройте отдельные цели по проектам и событиям: например, один проект пушить в Telegram ЛС, другой — на HTTP Webhook (единый формат <code>mwai-event-v1</code> с поддержкой ответа). Если список пуст, используется основной Telegram-бот выше.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="add-telegram-channel-btn"
              onClick={() => handleAddTelegramChannel()}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/10 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Telegram
            </button>
            <button
              type="button"
              data-testid="add-webhook-channel-btn"
              onClick={handleAddWebhookChannel}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/60 bg-cyan-500/10 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Webhook
            </button>
          </div>
        </div>

        {channels.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300/80 bg-slate-50/60 px-3 py-4 text-center text-[0.71875rem] text-slate-500 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400">
            Отдельные каналы ещё не заданы — сейчас все уведомления идут через основной Telegram-бот. Добавьте канал Telegram или Webhook для гибкой маршрутизации по проектам.
          </div>
        ) : (
          <div className="space-y-3">
            {channels.map((ch) => {
              const fb = channelFeedback[ch.id];
              const webhookValid = ch.type === 'webhook' ? validateWebhookUrl(ch.webhookUrl || '') : { ok: true };
              const showSecret = Boolean(revealedWebhookSecrets[ch.id]);
              return (
                <div
                  key={ch.id}
                  data-testid={`notification-channel-${ch.type}`}
                  className="rounded-lg border border-slate-300/70 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-700/80 dark:bg-slate-950/50"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      checked={ch.enabled}
                      onChange={(e) => patchChannel(ch.id, { enabled: e.target.checked })}
                      className="h-4 w-4 accent-cyan-600 shrink-0"
                    />
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase ${
                        ch.type === 'telegram'
                          ? 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                          : 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                      }`}
                    >
                      {ch.type}
                    </span>
                    <input
                      type="text"
                      value={ch.name}
                      onChange={(e) => patchChannel(ch.id, { name: e.target.value })}
                      className="flex-1 min-w-[140px] rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busyChannelId === ch.id}
                      onClick={() => void handleTestChannel(ch)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Send className="h-3 w-3" />
                      {busyChannelId === ch.id ? 'Тест…' : 'Тест'}
                    </button>
                    <button
                      type="button"
                      title="Удалить канал"
                      onClick={() => updateChannels(channels.filter((x) => x.id !== ch.id))}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {ch.type === 'telegram' ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                      <input
                        type="text"
                        value={ch.telegramChatId ?? ''}
                        onChange={(e) => patchChannel(ch.id, { telegramChatId: e.target.value })}
                        placeholder="Telegram Chat ID получателя"
                        className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[0.71875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      {savedUsers.length > 0 && (
                        <AnimatedSelect
                          ariaLabel="Выбрать получателя из сохранённых"
                          align="right"
                          placeholder="Выбрать из сохранённых…"
                          searchPlaceholder="Поиск контакта…"
                          className="min-w-[200px]"
                          value=""
                          onChange={(val) => {
                            if (val) patchChannel(ch.id, { telegramChatId: val });
                          }}
                          options={savedUsers.map((u) => ({
                            value: u.chatId,
                            label: `${u.alias || u.fromName || u.chatId} (${u.chatId})`,
                            hint: u.chatId,
                          }))}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_90px]">
                        <AnimatedSelect
                          ariaLabel="HTTP-метод webhook"
                          mono
                          searchPlaceholder="Метод…"
                          className="w-[92px]"
                          value={ch.webhookMethod || 'POST'}
                          onChange={(val) =>
                            patchChannel(ch.id, { webhookMethod: val as 'POST' | 'PUT' })
                          }
                          options={[
                            { value: 'POST', label: 'POST' },
                            { value: 'PUT', label: 'PUT' },
                          ]}
                        />
                        <input
                          type="url"
                          value={ch.webhookUrl ?? ''}
                          onChange={(e) => patchChannel(ch.id, { webhookUrl: e.target.value })}
                          placeholder="https://example.com/mwai-webhook"
                          className={`rounded border bg-white px-2.5 py-1.5 font-mono text-[0.71875rem] text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100 ${
                            ch.webhookUrl && !webhookValid.ok
                              ? 'border-rose-500'
                              : 'border-slate-300 focus:border-cyan-500 dark:border-slate-700'
                          }`}
                        />
                        <input
                          type="number"
                          min={2}
                          max={60}
                          value={ch.webhookTimeoutSec ?? 15}
                          onChange={(e) =>
                            patchChannel(ch.id, { webhookTimeoutSec: Number(e.target.value) || 15 })
                          }
                          title="Таймаут ожидания ответа (сек)"
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-[0.71875rem] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={ch.webhookAuthHeaderName ?? ''}
                          onChange={(e) => patchChannel(ch.id, { webhookAuthHeaderName: e.target.value })}
                          placeholder="Заголовок авторизации (напр. Authorization)"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[0.6875rem] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <div className="flex items-center gap-1">
                          <input
                            type={showSecret ? 'text' : 'password'}
                            value={ch.webhookAuthHeaderValue ?? ''}
                            onChange={(e) =>
                              patchChannel(ch.id, { webhookAuthHeaderValue: e.target.value })
                            }
                            placeholder="Значение (напр. Bearer ... — локально)"
                            className="flex-1 min-w-0 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[0.6875rem] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedWebhookSecrets((p) => ({ ...p, [ch.id]: !p[ch.id] }))
                            }
                            className="rounded border border-slate-300 p-1 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            {showSecret ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px]">
                        <input
                          type="url"
                          value={ch.webhookReplyPollUrl ?? ''}
                          onChange={(e) => patchChannel(ch.id, { webhookReplyPollUrl: e.target.value })}
                          placeholder="URL опроса ответов (опц., аналог getUpdates)"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[0.6875rem] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={ch.webhookReplyPollIntervalSec ?? 10}
                          onChange={(e) =>
                            patchChannel(ch.id, {
                              webhookReplyPollIntervalSec: Number(e.target.value) || 10,
                            })
                          }
                          title="Интервал опроса ответов (сек)"
                          className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[0.6875rem] text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={Boolean(ch.webhookWaitForReply)}
                          onChange={(e) => patchChannel(ch.id, { webhookWaitForReply: e.target.checked })}
                          className="h-3.5 w-3.5 accent-cyan-600"
                        />
                        Ждать синхронный ответ (JSON <code>{`{ action, reply }`}</code> или текст)
                      </label>
                    </div>
                  )}

                  {/* Scope & options */}
                  <div className="flex flex-wrap items-center gap-3 border-t border-slate-200/70 pt-2 text-[0.6875rem] dark:border-slate-800">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ch.projectScope === 'all'}
                        onChange={(e) =>
                          patchChannel(ch.id, {
                            projectScope: e.target.checked ? 'all' : projects.map((p) => p.id),
                          })
                        }
                        className="h-3.5 w-3.5 accent-cyan-600"
                      />
                      Все проекты
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ch.includeDeviceSignature}
                        onChange={(e) =>
                          patchChannel(ch.id, { includeDeviceSignature: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-cyan-600"
                      />
                      Подпись устройства
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ch.attachMarkdownDigest}
                        onChange={(e) =>
                          patchChannel(ch.id, { attachMarkdownDigest: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-cyan-600"
                      />
                      .md-детали
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        data-testid="channel-include-release-notes-toggle"
                        checked={ch.includeReleaseNotes ?? true}
                        onChange={(e) =>
                          patchChannel(ch.id, { includeReleaseNotes: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-cyan-600"
                      />
                      Описание релиза
                    </label>
                  </div>

                  {ch.projectScope !== 'all' && projects.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {projects.map((p) => {
                        const checked = ch.projectScope !== 'all' && ch.projectScope.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[0.65625rem] ${
                              checked
                                ? 'border-cyan-500/50 bg-cyan-500/12 text-cyan-800 dark:text-cyan-200'
                                : 'border-slate-300/70 bg-white/70 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => toggleChannelProject(ch.id, p.id, e.target.checked)}
                              className="h-3 w-3 accent-cyan-600"
                            />
                            {p.name}
                          </label>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {TRIGGER_EVENT_DESCRIPTORS.map((ev) => (
                      <label
                        key={ev.kind}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[0.65625rem] ${
                          ch.events[ev.kind]
                            ? 'border-sky-500/45 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                            : 'border-slate-300/60 bg-white/60 text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(ch.events[ev.kind])}
                          onChange={(e) => toggleChannelEvent(ch.id, ev.kind, e.target.checked)}
                          className="h-3 w-3 accent-sky-600"
                        />
                        {ev.label}
                      </label>
                    ))}
                  </div>

                  {fb && (
                    <div
                      className={`rounded border px-2.5 py-1.5 text-[0.6875rem] ${
                        fb.kind === 'ok'
                          ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                          : 'border-rose-300 bg-rose-50/80 text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-200'
                      }`}
                    >
                      {fb.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
