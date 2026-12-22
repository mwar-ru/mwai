import React, { useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Monitor,
  Radio,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { SettingsState, TelegramTriggerConfig, TriggerEventKind } from '../../types/mwai';
import {
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  DEFAULT_WATCH_KNOWLEDGE_FOLDER,
} from '../../core/watchKnowledge';
import {
  buildTelegramDeviceTag,
  createDefaultTelegramTriggerConfig,
  filterTelegramHookLogs,
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_HOOK_CATEGORY_LABELS,
  TRIGGER_EVENT_DESCRIPTORS,
  type TelegramHookEventCategory,
  type TelegramHookLogEntry,
} from '../../core/triggersTelegram';
import { formatError, invokeBackend, isTauriRuntime } from '../../api/transport';
import { AutoGrowTextarea } from '../ui/AutoGrowTextarea';
import { PathPickerInput } from '../ui/PathPickerInput';

interface WatchTelegramSettingsPanelProps {
  settings: SettingsState;
  onUpdateSettings: (patch: Partial<SettingsState>) => void;
  onTestTelegramTrigger?: () => Promise<string>;
  onSyncTelegramCommands?: (tokenOverride?: string) => Promise<string>;
  deviceLabel?: string;
  hookLogs?: TelegramHookLogEntry[];
  onClearHookLogs?: () => void;
}

const HOOK_FILTER_ORDER: Array<'all' | TelegramHookEventCategory> = [
  'all',
  'bot_start',
  'message',
  'button_click',
  'command',
  'outgoing',
  'other_device',
  'unauthorized',
  'error',
];

const HOOK_CATEGORY_BADGE_CLASS: Record<TelegramHookEventCategory, string> = {
  bot_start: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  message: 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  button_click: 'border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-300',
  command: 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
  outgoing: 'border-teal-500/35 bg-teal-500/12 text-teal-700 dark:text-teal-300',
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
  onUpdateSettings,
  onTestTelegramTrigger,
  onSyncTelegramCommands,
  deviceLabel,
  hookLogs = [],
  onClearHookLogs,
}: WatchTelegramSettingsPanelProps) {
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

  const [showToken, setShowToken] = useState(false);
  const [busyAction, setBusyAction] = useState<'verify' | 'test' | 'profile' | 'commands' | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [copiedUserpicCmd, setCopiedUserpicCmd] = useState(false);
  const [hookFilter, setHookFilter] = useState<'all' | TelegramHookEventCategory>('all');
  const [hookQuery, setHookQuery] = useState('');
  const [expandedHookIds, setExpandedHookIds] = useState<Record<string, boolean>>({});

  const effectiveDeviceName =
    deviceLabel?.trim() ||
    settings.remoteClientDeviceName?.trim() ||
    `${settings.platform.toUpperCase()} устройство`;
  const effectiveDeviceTag = buildTelegramDeviceTag(effectiveDeviceName);

  const filteredHookLogs = useMemo(
    () => filterTelegramHookLogs(hookLogs, { category: hookFilter, query: hookQuery }),
    [hookLogs, hookFilter, hookQuery],
  );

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

        <div>
          <label
            htmlFor="watch-knowledge-folder-input"
            className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
          >
            Папка базы знаний и планов проектов
          </label>
          <PathPickerInput
            id="watch-knowledge-folder-input"
            mode="directory"
            value={settings.watchKnowledgeFolder ?? DEFAULT_WATCH_KNOWLEDGE_FOLDER}
            onChange={(next) =>
              onUpdateSettings({
                watchKnowledgeFolder: next || DEFAULT_WATCH_KNOWLEDGE_FOLDER,
              })
            }
            dialogTitle="Выберите папку для сводок Watch и локальных планов"
            placeholder={DEFAULT_WATCH_KNOWLEDGE_FOLDER}
            ariaLabel="Папка базы знаний и планов проектов"
            testId="watch-knowledge-folder-input"
          />
          <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
            Структура: <code>{'<папка>/<проект>/OVERVIEW.md'}</code>, <code>EVENTS.md</code>,{' '}
            <code>PLAN.json</code>, <code>PLAN.md</code>.
          </p>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          <div>
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Дублировать планы проектов в папку знаний (PLAN.json + PLAN.md)
            </div>
            <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Каждый созданный или обновлённый план автоматически сохраняется в читаемом Markdown.
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="sync-plans-knowledge-toggle"
            checked={settings.syncPlansToKnowledgeFolder ?? true}
            onChange={(e) => onUpdateSettings({ syncPlansToKnowledgeFolder: e.target.checked })}
            className="h-4 w-4 accent-teal-600 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/50">
          <div>
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Дублировать события Watch (сбой / восстановление CI) в чат проекта
            </div>
            <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Показывает краткое системное уведомление прямо в ленте проекта, даже если Telegram-бот не подключён.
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

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor="watch-digest-template-input"
              className="font-medium text-slate-700 dark:text-slate-300"
            >
              Шаблон Markdown-сводки Watch (по умолчанию)
            </label>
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
          <AutoGrowTextarea
            id="watch-digest-template-input"
            data-testid="watch-digest-template-input"
            value={settings.watchDigestTemplate ?? DEFAULT_WATCH_DIGEST_TEMPLATE}
            onChange={(e) => onUpdateSettings({ watchDigestTemplate: e.target.value })}
            minRows={6}
            maxHeightPx={320}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[0.71875rem] leading-relaxed text-slate-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
          <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
            Переменные: <code>{'{{project_name}}'}</code>, <code>{'{{updated_at}}'}</code>,{' '}
            <code>{'{{remote_repo}}'}</code>, <code>{'{{root_path}}'}</code>,{' '}
            <code>{'{{branch}}'}</code>, <code>{'{{ci_status}}'}</code>,{' '}
            <code>{'{{overview}}'}</code>, <code>{'{{recent_changes}}'}</code>,{' '}
            <code>{'{{alerts}}'}</code>, <code>{'{{plan_summary}}'}</code>.
          </p>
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
              Ответы из Telegram принимаются строго от указанных ID (защита доступа).
            </p>
          </div>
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

        {/* Structured Telegram Hook Log Viewer */}
        <div
          data-testid="tg-hook-log-section"
          className="space-y-3 border-t border-slate-200/80 pt-3 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  Лог хуков и событий Telegram ({hookLogs.length})
                </div>
                <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Локальная история входящих и исходящих событий бота с фильтрацией и сырым JSON.
                </div>
              </div>
            </div>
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
    </div>
  );
}
