import type {
  AgentPolicy,
  TelegramTriggerConfig,
  TriggerEventKind,
} from '../types/mwai';

export interface TriggerEventPayload {
  kind: TriggerEventKind;
  projectId?: string;
  projectName: string;
  title: string;
  summary: string;
  actionRequired?: string;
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
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();

  // Inline keyboard callback_data
  if (lower === 'mw:menu') return { type: 'menu', view: 'main' };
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

export function buildTriggerQuickActionsMarkup(): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: '🎛 Меню', callback_data: 'mw:menu' },
        { text: '👁 Watch', callback_data: 'mw:check' },
        { text: '📋 План', callback_data: 'mw:plan' },
      ],
    ],
  };
}

export function buildTelegramInteractiveMenu(params: {
  view?: 'main' | 'projects' | 'actions' | 'models' | 'providers' | 'chats';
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
          callback_data: `mw:proj:${idx}`,
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '💬 Чаты', callback_data: 'mw:chats' },
      { text: '⬅️ Назад в меню', callback_data: 'mw:menu' },
    ]);

    const lines = [
      '📁 Выбор активного проекта mwai',
      `Сейчас выбран: ${params.projectName} (${params.policy.toUpperCase()})`,
      '',
      ...params.projects.slice(0, 12).map(
        (p, idx) =>
          `${p.id === params.projectId ? '▶' : '•'} ${idx + 1}. ${p.name} [${p.policy.toUpperCase()}]`,
      ),
    ];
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
          callback_data: `mw:chat:${idx}`,
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '📁 Проекты', callback_data: 'mw:projects' },
      { text: '⬅️ Назад в меню', callback_data: 'mw:menu' },
    ]);

    const lines = [
      '💬 Обычные чаты mwai',
      chats.length > 0
        ? `Переключите чат кнопкой или командой /chat <номер|имя>, либо создайте /newchat.`
        : 'Чатов пока нет — создайте командой /newchat.',
      '',
      ...chats.slice(0, 12).map(
        (c, idx) => `${c.id === params.activeChatId ? '▶' : '•'} ${idx + 1}. ${c.title}`,
      ),
    ];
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
          callback_data: `mw:model:${idx}`,
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '🔌 Провайдеры', callback_data: 'mw:providers' },
      { text: '⬅️ Назад в меню', callback_data: 'mw:menu' },
    ]);

    const lines = [
      `🤖 Модели (${params.selectedProviderName || 'провайдер'})`,
      `Текущая модель: ${params.selectedModel || '—'}${params.reasoningEffort ? ` · размышления: ${params.reasoningEffort}` : ''}`,
      '',
      ...models.slice(0, 20).map(
        (m, idx) => `${m === params.selectedModel ? '▶' : '•'} ${idx + 1}. ${m}`,
      ),
      models.length > 20 ? `…и ещё ${models.length - 20} (доступны через /model <имя>)` : '',
    ].filter(Boolean);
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
          callback_data: `mw:prov:${idx}`,
        };
      });
      rows.push(pair);
    }
    rows.push([
      { text: '🤖 Модели', callback_data: 'mw:models' },
      { text: '⬅️ Назад в меню', callback_data: 'mw:menu' },
    ]);

    const lines = [
      '🔌 Провайдеры LLM',
      `Активный: ${params.selectedProviderName || '—'}`,
      '',
      ...providers.slice(0, 12).map(
        (p, idx) =>
          `${p.id === params.selectedProviderId ? '▶' : '•'} ${idx + 1}. ${p.name}${typeof p.modelsCount === 'number' ? ` (${p.modelsCount} мод.)` : ''}`,
      ),
    ];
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
        callback_data: `mw:act:${act.command.slice(0, 48)}`,
      }));
      rows.push(pair);
    }
    rows.push([
      { text: '🗜 Сжать контекст', callback_data: 'mw:compact' },
      { text: '🚀 Проверить CI', callback_data: 'mw:ci' },
    ]);
    rows.push([
      { text: '🔄 Обновить /команды', callback_data: 'mw:sync_cmds' },
      { text: '⬅️ Назад', callback_data: 'mw:menu' },
    ]);

    const lines = [
      `⚡ Действия для «${params.projectName}»`,
      params.actions.length > 0
        ? 'Нажмите кнопку или отправьте `/run /команда`:'
        : 'Пользовательских слэш-команд пока нет — используйте быстрые системные действия ниже.',
      ...params.actions
        .slice(0, 8)
        .map((a) => `• ${a.command} — ${a.description}`),
    ];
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
    params.selectedModel
      ? `Модель: ${params.selectedModel}${params.selectedProviderName ? ` (${params.selectedProviderName})` : ''}`
      : '',
    `Watch: ${params.watchRunning ? 'активен' : 'выкл'} · Активных задач: ${params.activeRequestsCount}`,
    'Напишите /help или /manual и я пришлю доступные команды с примерами. Обычный текст попадёт в активный чат/проект.',
  ].filter(Boolean);
  if (params.notice) {
    lines.push('', params.notice);
  }

  return {
    text: lines.join('\n').slice(0, 3800),
    replyMarkup: {
      inline_keyboard: [
        [
          { text: modeMark('auto', 'Auto'), callback_data: 'mw:mode:auto' },
          { text: modeMark('build', 'Build'), callback_data: 'mw:mode:build' },
          { text: modeMark('plan', 'Plan'), callback_data: 'mw:mode:plan' },
          { text: modeMark('watch', 'Watch'), callback_data: 'mw:mode:watch' },
        ],
        [
          { text: '👁 Проверить Watch', callback_data: 'mw:check' },
          {
            text: params.watchRunning ? '⏹ Остановить Watch' : '▶ Авто-Watch',
            callback_data: 'mw:watch_toggle',
          },
        ],
        [
          { text: '🚀 Статус CI', callback_data: 'mw:ci' },
          { text: '📋 План', callback_data: 'mw:plan' },
          { text: '🗜 Сжать', callback_data: 'mw:compact' },
        ],
        [
          { text: `📁 Проекты (${params.projects.length})`, callback_data: 'mw:projects' },
          { text: '💬 Чаты', callback_data: 'mw:chats' },
          { text: '🤖 Модели', callback_data: 'mw:models' },
        ],
        [
          { text: `⚡ Действия (${params.actions.length})`, callback_data: 'mw:actions' },
          { text: '📊 Статус', callback_data: 'mw:status' },
          { text: '📖 Справка', callback_data: 'mw:help' },
          { text: '⏹ Стоп', callback_data: 'mw:stop' },
        ],
      ],
    },
  };
}

export interface TelegramManualContext {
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

  const shortText = [
    `📖 Команды Telegram для mwai (работают вне контекста чата)`,
    `Сейчас: ${scopeLabel} · ${modelLabel}`,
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
  ].join('\n');

  const mdLines: string[] = [
    '# Справочник управления mwai из Telegram (/manual)',
    '',
    'Все команды ниже выполняются напрямую в приложении **без засорения контекста** текущего чата или проекта.',
    '',
    '## Текущее состояние',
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

export function formatTelegramTriggerMessage(payload: TriggerEventPayload): string {
  const emoji = KIND_EMOJI[payload.kind] || '🔔';
  const shortSummary = summarizeForTelegramMessage(payload.summary, 420);
  const expected =
    payload.actionRequired !== undefined
      ? payload.actionRequired.trim()
      : DEFAULT_EXPECTED_ACTION[payload.kind] || '';

  const lines = [
    `${emoji} mwai · ${payload.projectName}`,
    payload.title.trim(),
  ];
  if (shortSummary) {
    lines.push(`Итог: ${shortSummary}`);
  }
  if (expected) {
    lines.push(`Ожидается от вас: ${expected}`);
  }
  if (payload.url) {
    lines.push(`🔗 ${payload.url}`);
  }
  lines.push('💡 Напишите /help (или /manual), и я пришлю доступные команды с примерами.');
  return lines.join('\n').slice(0, 1500);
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

