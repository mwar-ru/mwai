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
  { command: 'menu', description: 'Интерактивное меню управления проектами и режимами' },
  { command: 'status', description: 'Статус активного проекта, Watch и задач' },
  { command: 'auto', description: 'Переключить политику проекта: Auto' },
  { command: 'build', description: 'Переключить политику проекта: Build' },
  { command: 'plan', description: 'Переключить политику Plan и показать план' },
  { command: 'watch', description: 'Переключить режим Watch (только чтение)' },
  { command: 'check', description: 'Запустить проверку Watch прямо сейчас' },
  { command: 'ci', description: 'Проверить статус сборки CI активного проекта' },
  { command: 'projects', description: 'Список проектов и быстрое переключение' },
  { command: 'actions', description: 'Пользовательские слэш-действия и команды' },
  { command: 'compact', description: 'Сжать контекст активного проекта' },
  { command: 'stop', description: 'Остановить активную задачу и Watch' },
  { command: 'help', description: 'Справка по командам бота mwai' },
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
  | { type: 'menu'; view?: 'main' | 'projects' | 'actions' }
  | { type: 'help' }
  | { type: 'status' }
  | { type: 'stop' }
  | { type: 'watch_check' }
  | { type: 'watch_toggle' }
  | { type: 'ci_check' }
  | { type: 'compact' }
  | { type: 'plan'; switchPolicy?: boolean }
  | { type: 'set_policy'; policy: AgentPolicy }
  | { type: 'list_projects' }
  | { type: 'select_project'; query: string }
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
  if (lower.startsWith('mw:proj:')) {
    return { type: 'select_project', query: trimmed.slice('mw:proj:'.length).trim() };
  }
  if (lower.startsWith('mw:act:')) {
    return { type: 'run_action', command: trimmed.slice('mw:act:'.length).trim() };
  }

  // Russian shorthand words without slash
  if (lower === 'меню' || lower === 'кнопки') return { type: 'menu', view: 'main' };
  if (lower === 'статус') return { type: 'status' };
  if (lower === 'стоп') return { type: 'stop' };
  if (lower === 'проверить') return { type: 'watch_check' };
  if (lower === 'план') return { type: 'plan' };
  if (lower === 'помощь') return { type: 'help' };

  if (trimmed.startsWith('/')) {
    const firstSpace = trimmed.search(/\s/);
    const rawCmd = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
    const arg = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();
    const baseCmd = rawCmd.split('@')[0];

    if (baseCmd === '/menu' || baseCmd === '/start') return { type: 'menu', view: 'main' };
    if (baseCmd === '/help') return { type: 'help' };
    if (baseCmd === '/status') return { type: 'status' };
    if (baseCmd === '/stop') return { type: 'stop' };
    if (baseCmd === '/check' || baseCmd === '/watch_check') return { type: 'watch_check' };
    if (baseCmd === '/ci') return { type: 'ci_check' };
    if (baseCmd === '/compact') return { type: 'compact' };
    if (baseCmd === '/auto') return { type: 'set_policy', policy: 'auto' };
    if (baseCmd === '/build') return { type: 'set_policy', policy: 'build' };
    if (baseCmd === '/watch') return { type: 'set_policy', policy: 'watch' };
    if (baseCmd === '/plan') {
      return arg.toLowerCase() === 'show' || arg.toLowerCase() === 'показать'
        ? { type: 'plan' }
        : { type: 'plan', switchPolicy: true };
    }
    if (baseCmd === '/mode' || baseCmd === '/policy' || baseCmd === '/режим') {
      const pol = parsePolicyToken(arg);
      return pol ? { type: 'set_policy', policy: pol } : { type: 'menu', view: 'main' };
    }
    if (baseCmd === '/projects') return { type: 'list_projects' };
    if (baseCmd === '/project') {
      return arg ? { type: 'select_project', query: arg } : { type: 'list_projects' };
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
  view?: 'main' | 'projects' | 'actions';
  projectName: string;
  projectId: string;
  policy: AgentPolicy;
  watchRunning: boolean;
  activeRequestsCount: number;
  projects: Array<{ id: string; name: string; policy: AgentPolicy }>;
  actions: Array<{ command: string; description: string }>;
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
        const active = proj.id === params.projectId ? '✓ ' : '';
        return {
          text: `${active}${idx}. ${proj.name}`.slice(0, 32),
          callback_data: `mw:proj:${idx}`,
        };
      });
      rows.push(pair);
    }
    rows.push([{ text: '⬅️ Назад в меню', callback_data: 'mw:menu' }]);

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

  const lines = [
    `🎛 mwai · ${params.projectName}`,
    `Режим: ${params.policy.toUpperCase()} · Watch: ${params.watchRunning ? 'активен' : 'выкл'} · Активных задач: ${params.activeRequestsCount}`,
    'Выберите режим, действие или отправьте обычное сообщение — оно попадёт сразу в активный чат/проект.',
  ];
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
          { text: `⚡ Действия (${params.actions.length})`, callback_data: 'mw:actions' },
        ],
        [
          { text: '📊 Статус', callback_data: 'mw:status' },
          { text: '⏹ Стоп', callback_data: 'mw:stop' },
        ],
      ],
    },
  };
}

export function formatTelegramHelpText(): string {
  const cmdLines = TELEGRAM_BOT_COMMANDS.map((c) => `/${c.command} — ${c.description}`);
  return [
    '🤖 Команды управления mwai из Telegram:',
    '',
    ...cmdLines,
    '/mode <auto|build|plan|watch> — переключить режим',
    '/project <номер или имя> — выбрать активный проект',
    '/run <команда> — выполнить пользовательскую команду',
    '',
    'Любой другой текст напрямую запускает или корректирует задачу в активном проекте.',
  ].join('\n');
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
export function summarizeForTelegramMessage(raw: string, maxChars = 260): string {
  const withoutFences = raw.replace(/```[\s\S]*?```/g, '').trim();
  const lines = withoutFences
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^\s*[-*•]\s+/, '• ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trim(),
    )
    .filter((line) => line.length > 0 && !line.startsWith('http://') && !line.startsWith('https://'));

  const picked: string[] = [];
  let total = 0;
  for (const line of lines) {
    if (picked.length >= 4) break;
    const remaining = maxChars - total;
    if (remaining <= 24) break;
    if (line.length > remaining) {
      picked.push(`${line.slice(0, Math.max(20, remaining - 1)).trimEnd()}…`);
      break;
    }
    picked.push(line);
    total += line.length + 1;
  }

  const joined = picked.join('\n').trim();
  if (joined) return joined;
  const fallback = raw.replace(/\s+/g, ' ').trim();
  return fallback.length > maxChars ? `${fallback.slice(0, maxChars - 1).trimEnd()}…` : fallback;
}

const DEFAULT_EXPECTED_ACTION: Partial<Record<TriggerEventKind, string>> = {
  agent_approval_needed: 'подтвердите или отклоните команду в mwai.',
  ci_failed: 'проверьте ошибку или отправьте команду на исправление.',
  agent_error: 'уточните задачу или проверьте провайдера/доступ.',
};

export function formatTelegramTriggerMessage(payload: TriggerEventPayload): string {
  const emoji = KIND_EMOJI[payload.kind] || '🔔';
  const shortSummary = summarizeForTelegramMessage(payload.summary, 280);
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
  return lines.join('\n').slice(0, 1200);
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

