export interface TemplateVariableDef {
  token: string;
  key: string;
  label: string;
  example: string;
}

export type TemplateContextKey =
  | 'telegram_notification'
  | 'watch_digest';

export const DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE = [
  '{{emoji}} mwai · {{project_name}}',
  '{{device_line}}',
  '{{title}}',
  '{{summary_line}}',
  '{{action_line}}',
  '{{url_line}}',
  '{{repo_url_line}}',
  '💡 Напишите /help (или /manual), и я пришлю доступные команды с примерами.',
].join('\n');

export const TEMPLATE_VARIABLE_SETS: Record<TemplateContextKey, {
  title: string;
  description: string;
  variables: TemplateVariableDef[];
}> = {
  telegram_notification: {
    title: 'Переменные уведомлений Telegram',
    description: 'Пустые необязательные строки автоматически убираются при отправке.',
    variables: [
      { token: '{{emoji}}', key: 'emoji', label: 'Эмодзи типа события', example: '🚨' },
      { token: '{{project_name}}', key: 'project_name', label: 'Название проекта (ссылка на репозиторий в Telegram)', example: 'mwai' },
      { token: '{{event_kind}}', key: 'event_kind', label: 'Код события', example: 'ci_failed' },
      { token: '{{title}}', key: 'title', label: 'Заголовок события', example: 'Сборка CI #508 упала' },
      { token: '{{summary}}', key: 'summary', label: 'Краткий итог (без префикса)', example: 'Job build-windows failed' },
      { token: '{{summary_line}}', key: 'summary_line', label: 'Строка «Итог: …» (если есть итог)', example: 'Итог: Job build-windows failed' },
      { token: '{{action_required}}', key: 'action_required', label: 'Ожидаемое действие (без префикса)', example: 'проверьте ошибки во вложении' },
      { token: '{{action_line}}', key: 'action_line', label: 'Строка «Ожидается от вас: …» (если есть)', example: 'Ожидается от вас: проверьте ошибки' },
      { token: '{{device_name}}', key: 'device_name', label: 'Имя устройства', example: 'Windows 11 · HOME-PC' },
      { token: '{{device_line}}', key: 'device_line', label: 'Строка «💻 Устройство: …» (если есть)', example: '💻 Устройство: Windows 11 · HOME-PC' },
      { token: '{{url}}', key: 'url', label: 'Ссылка на событие / CI run', example: 'https://github.com/...' },
      { token: '{{url_line}}', key: 'url_line', label: 'Строка со ссылкой на событие / CI run', example: '🔗 https://github.com/...' },
      { token: '{{repo_url}}', key: 'repo_url', label: 'Прямая ссылка на репозиторий', example: 'https://github.com/mwar-ru/mwai' },
      { token: '{{repo_url_line}}', key: 'repo_url_line', label: 'Строка с прямой ссылкой на репозиторий', example: '📦 Репозиторий: https://github.com/mwar-ru/mwai' },
      { token: '{{release_line}}', key: 'release_line', label: 'Заголовок и ссылка нового релиза (если есть)', example: '📦 Релиз v0.7.12 · https://github.com/.../releases/tag/v0.7.12' },
      { token: '{{release_notes}}', key: 'release_notes', label: 'Описание обновления (release notes, если включено)', example: '• Объединение CI + релиз...' },
      { token: '{{timestamp}}', key: 'timestamp', label: 'Время отправки (ЧЧ:ММ:СС)', example: '15:42:10' },
    ],
  },
  watch_digest: {
    title: 'Переменные Markdown-сводки Watch',
    description: 'Подставляются при создании и обновлении файла сводки проекта.',
    variables: [
      { token: '{{project_name}}', key: 'project_name', label: 'Название проекта', example: 'mwai' },
      { token: '{{updated_at}}', key: 'updated_at', label: 'Дата и время обновления (ISO)', example: '2026-12-23T15:00:00Z' },
      { token: '{{remote_repo}}', key: 'remote_repo', label: 'Удалённый репозиторий (owner/repo)', example: 'mwar-ru/mwai' },
      { token: '{{root_path}}', key: 'root_path', label: 'Локальная папка проекта', example: 'C:\\Projects\\mwai' },
      { token: '{{branch}}', key: 'branch', label: 'Активная ветка Git', example: 'main' },
      { token: '{{ci_status}}', key: 'ci_status', label: 'Текущий статус CI', example: 'failed (#508)' },
      { token: '{{overview}}', key: 'overview', label: 'Архитектура и ключевые факты', example: 'Tauri + React + Rust' },
      { token: '{{recent_changes}}', key: 'recent_changes', label: 'Последние изменения (Git / файлы)', example: 'feat: v0.5.5' },
      { token: '{{alerts}}', key: 'alerts', label: 'Риски, сбои CI и открытые вопросы', example: 'Критических сбоев нет' },
      { token: '{{plan_summary}}', key: 'plan_summary', label: 'Сводка текущего плана', example: 'План: 2/4 шагов выполнено' },
    ],
  },
};

/**
 * Replaces `{{var}}` placeholders safely and drops empty-only lines left behind
 * when optional variables (such as `{{url_line}}` or `{{device_line}}`) resolve to empty strings.
 */
export function renderTemplateString(
  template: string,
  values: Record<string, string | undefined | null>,
  options?: { dropEmptyTokenLines?: boolean },
): string {
  const dropEmpty = options?.dropEmptyTokenLines ?? false;
  const tokenOnlyRe = /^\s*\{\{\s*([a-z0-9_]+)\s*\}\}\s*$/i;
  const placeholderRe = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;

  const rawLines = template.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];

  for (const line of rawLines) {
    if (dropEmpty) {
      const m = tokenOnlyRe.exec(line);
      if (m) {
        const val = (values[m[1].toLowerCase()] ?? '').trim();
        if (!val) continue;
        outLines.push(val);
        continue;
      }
    }
    const replaced = line.replace(placeholderRe, (_all, key: string) => {
      return values[key.toLowerCase()] ?? '';
    });
    outLines.push(replaced);
  }

  return outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
