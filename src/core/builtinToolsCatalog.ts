import type { SettingsState } from '../types/mwai';
import { resolveLocalShellToolMode } from './shellGuard';

export type BuiltinToolAvailability = 'enabled' | 'disabled' | 'policy';

export interface BuiltinToolEntry {
  name: string;
  description: string;
  availability: BuiltinToolAvailability;
  availabilityHint?: string;
}

export interface BuiltinToolGroup {
  id: string;
  title: string;
  summary: string;
  tools: BuiltinToolEntry[];
}

export function buildBuiltinToolsCatalog(
  settings: Pick<
    SettingsState,
    | 'webSearchEnabled'
    | 'allowLocalShellTool'
    | 'localShellToolMode'
    | 'officeDocumentToolsEnabled'
    | 'autoSelfLearn'
    | 'allowRecursiveDirDelete'
  >,
): BuiltinToolGroup[] {
  const officeEnabled = settings.officeDocumentToolsEnabled !== false;
  const shellMode = resolveLocalShellToolMode(settings);
  const webEnabled = Boolean(settings.webSearchEnabled);
  const memoryEnabled = settings.autoSelfLearn !== false;
  const recursiveDirDelete = Boolean(settings.allowRecursiveDirDelete);

  return [
    {
      id: 'planning',
      title: 'Планирование задачи',
      summary: 'Многоуровневое дерево планов, подпланы, отчёты по этапам, история планов и двусторонние комментарии.',
      tools: [
        {
          name: 'plan_create',
          description: 'Создать глобальный или локальный план задачи, дополнить существующий или вложить подплан в этап через parent_step_id.',
          availability: 'enabled',
        },
        {
          name: 'plan_add_step',
          description: 'Добавить один или несколько шагов в корень плана или внутрь любого этапа (parent_step_id) без потери прежних шагов.',
          availability: 'enabled',
        },
        {
          name: 'plan_update_step',
          description: 'Обновить шаг/подшаг любого уровня, прикрепить мини-отчёт (note) и отчёт по этапу/плану (report_summary, completed_items).',
          availability: 'enabled',
        },
        {
          name: 'plan_split_step',
          description: 'Раздробить крупный этап на подшаги или вложенный подплан (children / substeps).',
          availability: 'enabled',
        },
        {
          name: 'plan_remove_step',
          description: 'Удалить отдельный шаг, вложенный узел или подшаг из существующего плана.',
          availability: 'enabled',
        },
        {
          name: 'plan_add_comment',
          description: 'Добавить заметку или вопрос ИИ к шагу или к плану в целом.',
          availability: 'enabled',
        },
        {
          name: 'plan_ask_questions',
          description: 'Открыть пошаговый опросник с вариантами ответов и свободным полем в панели «План».',
          availability: 'enabled',
        },
      ],
    },
    {
      id: 'files',
      title: 'Файлы, поиск кода и ассеты',
      summary: 'Чтение, поиск и безопасная правка файлов в песочнице проекта.',
      tools: [
        {
          name: 'workspace_list_projects',
          description: 'Список проектов mwai, веток и доступного кросс-проектного режима.',
          availability: 'enabled',
        },
        {
          name: 'project_list_files / project_glob',
          description: 'Дерево файлов проекта и поиск путей по glob-маске.',
          availability: 'enabled',
        },
        {
          name: 'project_read_file',
          description: 'Чтение исходного кода и текстовых файлов с нумерацией строк.',
          availability: 'enabled',
        },
        {
          name: 'project_grep / project_search_text',
          description: 'Regex- и текстовый поиск по проекту с контекстом строк.',
          availability: 'enabled',
        },
        {
          name: 'project_write_file / project_edit_file / project_multi_edit / project_delete_file',
          description: 'Создание, точечное редактирование и удаление файлов проекта.',
          availability: 'policy',
          availabilityHint: 'Auto / Build',
        },
        {
          name: 'project_delete_directory',
          description: recursiveDirDelete
            ? 'Удаление пустых и непустых каталогов внутри проекта (рекурсивное удаление разрешено).'
            : 'Безопасное удаление пустых каталогов внутри проекта (непустые защищены).',
          availability: 'policy',
          availabilityHint: recursiveDirDelete ? 'Auto / Build · рекурсивно' : 'Auto / Build · только пустые',
        },
        {
          name: 'project_generate_svg / project_generate_icon / project_generate_audio',
          description: 'Локальная генерация SVG, PNG/ICO-иконок и WAV-звуков без внешних API.',
          availability: 'policy',
          availabilityHint: 'Auto / Build',
        },
      ],
    },
    {
      id: 'office',
      title: 'PDF и офисные документы',
      summary: 'Локальное чтение и создание офисных файлов для любых моделей (ленивая подгрузка).',
      tools: [
        {
          name: 'project_read_document',
          description: 'Извлечь текст, листы и слайды из PDF, DOCX, XLSX, PPTX, ODT/ODS/ODP, RTF, EPUB.',
          availability: officeEnabled ? 'enabled' : 'disabled',
          availabilityHint: officeEnabled ? undefined : 'выкл. переключателем',
        },
        {
          name: 'project_generate_document',
          description: 'Сгенерировать DOCX, XLSX, PPTX, PDF или CSV файл прямо в папке проекта и прикрепить к сообщению (с поддержкой цветного форматирования и выделений).',
          availability: officeEnabled ? 'policy' : 'disabled',
          availabilityHint: officeEnabled ? 'Auto / Build' : 'выкл. переключателем',
        },
        {
          name: 'project_edit_document',
          description: 'Точечно редактировать существующие DOCX, XLSX, PPTX, ODT/ODS/ODP и CSV/TSV файлы на месте без переписывания с нуля (замена и окраска текста, таблицы, ячейки, формулы, слайды).',
          availability: officeEnabled ? 'policy' : 'disabled',
          availabilityHint: officeEnabled ? 'Auto / Build' : 'выкл. переключателем',
        },
        {
          name: 'project_attach_file',
          description: 'Прикрепить существующий файл из проекта прямо в сообщение ленты для открытия и сохранения.',
          availability: 'enabled',
        },
      ],
    },
    {
      id: 'git',
      title: 'Git и удалённые репозитории',
      summary: 'Анализ истории, веток, diff, коммитов и удалённых репо по Git-токену.',
      tools: [
        {
          name: 'git_repo_stats / git_status / git_diff / git_log',
          description: 'Полная статистика репозитория, текущие правки, diff и история коммитов.',
          availability: 'enabled',
        },
        {
          name: 'git_branch / git_remote',
          description: 'Просмотр и управление ветками и удалёнными репозиториями.',
          availability: 'enabled',
        },
        {
          name: 'git_init / git_pull / git_commit / git_tag / git_push / git_restore / git_repair_state',
          description: 'Запись в Git, теги, отправка изменений и восстановление состояния.',
          availability: 'policy',
          availabilityHint: 'по правам проекта',
        },
        {
          name: 'remote_repo_list_user_repos / remote_repo_list_files / remote_repo_read_file',
          description: 'Read-only обзор других репозиториев пользователя по токену GitHub/GitLab.',
          availability: 'policy',
          availabilityHint: 'если включено в проекте',
        },
      ],
    },
    {
      id: 'network_shell',
      title: 'Веб-поиск, терминал и команды',
      summary: 'Выход в сеть, пользовательские /-команды и опциональные shell-команды.',
      tools: [
        {
          name: 'web_search',
          description: 'Живой поиск в интернете для актуальной документации и фактов.',
          availability: webEnabled ? 'enabled' : 'disabled',
          availabilityHint: webEnabled ? undefined : 'выкл. переключателем',
        },
        {
          name: 'project_run_command',
          description: 'Запуск shell-команды в корне проекта (откл. / с подтверждением / авто).',
          availability:
            shellMode === 'off' ? 'disabled' : shellMode === 'auto' ? 'enabled' : 'policy',
          availabilityHint:
            shellMode === 'off'
              ? 'откл. (команды в отчёте)'
              : shellMode === 'auto'
                ? 'автоматически'
                : 'с подтверждением',
        },
        {
          name: 'project_run_slash_command',
          description: 'Запуск пользовательских /-команд: «всегда» — как инструмент (даже при откл. shell), «с разрешения» — по настройке команд shell.',
          availability: 'enabled',
          availabilityHint: 'всегда / с разрешения',
        },
        {
          name: 'tool_output_query',
          description: 'Локальный парсер и читалка полных буферизованных ответов MCP/инструментов (схема JSON, фильтры/проекция, grep, regex, постраничное чтение без потери данных).',
          availability: 'enabled',
        },
      ],
    },
    {
      id: 'watch_memory',
      title: 'Watch и самообучение',
      summary: 'Фоновая база знаний проекта, алерты CI и сохранение инженерных уроков.',
      tools: [
        {
          name: 'watch_update_digest / watch_emit_trigger',
          description: 'Обновление .md-сводки проекта и отправка триггеров в Telegram/Webhook.',
          availability: 'policy',
          availabilityHint: 'режим Watch',
        },
        {
          name: 'memory_learn_project / memory_learn_global',
          description: 'Сохранение проверенных проектных и общих правил в память агента.',
          availability: memoryEnabled ? 'enabled' : 'disabled',
          availabilityHint: memoryEnabled ? undefined : 'выкл. в «Промпты и память»',
        },
      ],
    },
  ];
}

export function countBuiltinTools(groups: readonly BuiltinToolGroup[]): {
  total: number;
  active: number;
} {
  let total = 0;
  let active = 0;
  for (const g of groups) {
    for (const t of g.tools) {
      total += 1;
      if (t.availability !== 'disabled') active += 1;
    }
  }
  return { total, active };
}
