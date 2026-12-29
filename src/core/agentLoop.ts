import type {
  AgentPolicy,
  CrossProjectAccessConfig,
  LocalShellToolMode,
  ProjectAccessPermissions,
  ProjectSession,
  ProjectTaskPlan,
  SelfLearningRule,
} from '../types/mwai';
import { formatPlanForPrompt } from './agentPlan';
import { formatCrossAccessForPrompt, normalizeCrossAccessConfig } from './crossAccess';
import { formatProjectPermissionsForPrompt } from './projectPermissions';
import {
  DEFAULT_AGENT_BASE_TEMPLATE,
  DEFAULT_TOOL_FORMAT_HEADER,
  formatPolicyRulesForPrompt,
  formatSelfLearningRulesForPrompt,
  renderPromptTemplate,
} from './promptMemory';
import {
  extractBareJsonToolCalls,
  extractBulletToolCalls,
  extractUnclosedTagJsonToolCalls,
  parseAssistantPayload,
  stripThinkBlocks,
  stripToolCallMarkup,
} from './parser';
import {
  DEFAULT_INLINE_OUTPUT_LIMIT,
  ToolOutputBuffer,
  buildToolOutputQueryPromptLine,
  formatBufferedToolOutputPreview,
} from './toolOutputBuffer';

export interface AgentToolCallSpec {
  name: string;
  args: Record<string, unknown>;
}

export interface AgentStepParseResult {
  thinking: string | null;
  visibleText: string;
  toolCalls: AgentToolCallSpec[];
  hasTruncatedToolCall: boolean;
}

export interface AgentToolExecutionResult {
  status: 'ok' | 'blocked' | 'error';
  tool_name: string;
  summary: string;
  output: string;
}

export const DEFAULT_MAX_AGENT_STEPS = 40;
export const MAX_AGENT_LOOP_STEPS = DEFAULT_MAX_AGENT_STEPS;
export const UNLIMITED_AGENT_HARD_CEILING = 500;
export const MAX_TRUNCATED_RETRIES = 2;

export function clampAgentMaxSteps(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_MAX_AGENT_STEPS;
  return Math.max(10, Math.min(200, Math.round(raw)));
}

export function resolveAgentStepBudget(maxAgentSteps?: number, unlimited?: boolean): number {
  if (unlimited) return UNLIMITED_AGENT_HARD_CEILING;
  return clampAgentMaxSteps(maxAgentSteps);
}

const MUTATING_FILE_TOOLS = new Set([
  'project_write_file',
  'project_edit_file',
  'project_multi_edit',
  'project_delete_file',
  'project_delete_directory',
  'project_generate_document',
  'project_edit_document',
  'edit_file',
  'edit_document',
  'git_init',
  'git_remote',
  'git_branch',
  'git_pull',
  'git_commit',
  'git_tag',
  'git_push',
  'git_restore',
  'git_repair_state',
  'github_repo_create',
  'github_repo_manage',
]);

const READ_ONLY_AGENT_TOOLS = new Set([
  'workspace_list_projects',
  'project_list_files',
  'project_glob',
  'project_read_file',
  'project_read_document',
  'read_document',
  'reference_list_files',
  'reference_read_file',
  'project_grep',
  'project_search_text',
  'git_status',
  'git_diff',
  'git_log',
  'git_repo_stats',
  'git_ci_status',
  'github_repo_find',
  'remote_repo_list_user_repos',
  'remote_repo_list_files',
  'remote_repo_read_file',
  'remote_repo_search_code',
  'web_search',
  'tool_output_query',
  'project_attach_file',
]);

export function isReadOnlyAgentTool(name: string): boolean {
  return READ_ONLY_AGENT_TOOLS.has(name.trim());
}

export function hasMutatingFileTool(calls: Array<{ toolName: string; status: string }>): boolean {
  return calls.some(
    (c) =>
      c.status === 'ok' &&
      (MUTATING_FILE_TOOLS.has(c.toolName) || isAssetGeneratorTool(c.toolName)),
  );
}

export function buildAgentToolsSpec(params: {
  policy: AgentPolicy;
  allowLocalShellTool?: boolean;
  localShellToolMode?: LocalShellToolMode;
  allowRecursiveDirDelete?: boolean;
  sandboxActive?: boolean;
  sandboxImage?: string;
  officeDocumentToolsEnabled?: boolean;
  webSearchEnabled?: boolean;
  trustedAutoRelease?: boolean;
  permissions?: ProjectAccessPermissions;
  watchAutoRerunTransientCi?: boolean;
  crossAccess?: CrossProjectAccessConfig;
  autoSelfLearn?: boolean;
  mcpPromptSection?: string;
  customCommandsPromptSection?: string;
  toolFormatHeader?: string;
  referenceFolders?: string[];
  authorizedOriginalFiles?: string[];
}): string {
  const {
    policy,
    allowLocalShellTool,
    localShellToolMode,
    allowRecursiveDirDelete = false,
    sandboxActive = false,
    sandboxImage,
    officeDocumentToolsEnabled = true,
    webSearchEnabled,
    trustedAutoRelease,
    permissions,
    watchAutoRerunTransientCi = false,
    crossAccess,
    autoSelfLearn = true,
    mcpPromptSection,
    customCommandsPromptSection,
    toolFormatHeader,
    referenceFolders = [],
    authorizedOriginalFiles = [],
  } = params;
  const normalizedCross = normalizeCrossAccessConfig(crossAccess);

  const isReadOnly = policy === 'plan' || policy === 'watch';
  const effectiveShellMode: LocalShellToolMode =
    sandboxActive && localShellToolMode === 'off'
      ? 'auto'
      : (localShellToolMode ?? (allowLocalShellTool ? 'ask' : 'off'));
  const shellDisabledGlobally = effectiveShellMode === 'off' && !sandboxActive;
  const shellCanBeUsed =
    !isReadOnly &&
    !shellDisabledGlobally &&
    (sandboxActive ||
      Boolean(allowLocalShellTool) ||
      localShellToolMode === 'ask' ||
      localShellToolMode === 'auto' ||
      permissions?.shellCommands !== 'deny' ||
      permissions?.localBuildAndTest !== 'deny' ||
      permissions?.installDependencies !== 'deny');

  const shellLine = shellCanBeUsed
    ? sandboxActive
      ? `- project_run_command: {"command": "команда", "timeout_secs": 90} — выполнить shell-команду ВНУТРИ изолированной эфемерной песочницы (${sandboxImage || 'container'}, /workspace) без засорения основной ОС`
      : effectiveShellMode === 'ask'
        ? `- project_run_command: {"command": "команда", "timeout_secs": 90} — предложить shell-команду в корне проекта (режим «С подтверждением»: пользователь одобрит запуск перед выполнением)`
        : `- project_run_command: {"command": "команда", "timeout_secs": 90} — выполнить shell-команду в корне проекта автоматически (сборка, тесты, скрипты, установка зависимостей — при отсутствии запретов проекта и опасных паттернов)`
    : policy === 'plan'
      ? `- project_run_command: отключён в режиме PLAN (только планирование — НЕ вызывай shell и НЕ предлагай пользователю выполнять команды вручную; после утверждения плана пользователь переключит режим в Build/Auto)`
      : policy === 'watch'
        ? `- project_run_command: отключён в режиме Watch (только чтение и наблюдение)`
        : `- project_run_command: ПОЛНОСТЬЮ ОТКЛЮЧЁН в настройках (режим «Отключено», даже если в проекте нет GitHub Actions). НЕ вызывай shell и НЕ останавливайся посреди работы для ручных проверок: максимально напиши весь код и доведи задачи по плану до конца. Все требуемые тесты, сборки, линтеры и прочие команды явно опиши в ИТОГОВОМ отчёте — приложи точные команды и кратко поясни, что и для чего нужно запустить. (Исключение: пользовательские /-команды с режимом «Всегда как инструмент», если они есть ниже, можно вызывать через project_run_slash_command.)`;

  const searchLine = webSearchEnabled
    ? `- web_search: {"query": "поисковый запрос", "max_results": 5} — выполнить живой поиск в интернете`
    : `- web_search: выключен в переключателе «Веб-поиск»`;

  const gitPushHint =
    policy === 'watch'
      ? 'ЗАБЛОКИРОВАНО в режиме Watch'
      : permissions?.githubWrite === 'deny'
        ? 'ЗАПРЕЩЕНО правами проекта'
        : permissions?.githubWrite === 'allow' || trustedAutoRelease
          ? 'автономно разрешён правами проекта'
          : 'требует подтверждения пользователя';

  const watchToolsBlock =
    policy === 'watch'
      ? [
          ``,
          `Режим Watch (Слежение и база знаний проекта):`,
          `- watch_update_digest: {"overview": "архитектура/факты", "recent_changes": "новые изменения", "alerts": "риски/ошибки CI", "ci_status": "статус CI", "file": "OVERVIEW.md"} — обновить структурированную .md-сводку проекта в папке знаний (не изменяя сам проект)`,
          `- watch_emit_trigger: {"kind": "watch_alert|ci_failed|ci_passed", "title": "краткий заголовок", "summary": "суть события", "details_md": "опциональная .md-выжимка для вложения в Telegram"} — отправить триггер-уведомление пользователю`,
          ...(watchAutoRerunTransientCi
            ? [
                `- git_ci_rerun_failed: {"repo": "owner/name (опц.)", "run_id": 0, "branch": "main (опц.)"} — исключение Watch: перезапустить ТОЛЬКО упавшие джобы GitHub Actions и ТОЛЬКО если падение вызвано сбоем раннера/инфраструктуры Actions (например, "The job was not acquired by Runner of type hosted"), но НЕ ошибкой компиляции/тестов в коде`,
              ]
            : []),
        ]
      : [];

  const memoryLines = autoSelfLearn
    ? [
        `- memory_learn_project: {"rule": "краткое правило", "category": "build|git|workflow|tools|style"} — сохранить важный проектный урок в самообучение`,
        `- memory_learn_global: {"rule": "краткое правило", "category": "workflow|git|tools|build|style"} — сохранить универсальный урок агента`,
      ]
    : [];

  const resolvedFormatHeader = (toolFormatHeader?.trim() || DEFAULT_TOOL_FORMAT_HEADER).trim();

  return [
    resolvedFormatHeader,
    ``,
    `Планирование и контроль задачи:`,
    policy === 'plan'
      ? `- plan_create: {"title": "Название", "goal": "Цель", "is_global": false, "parent_step_id": "опц. step-1 (вложить подплан в этап глобального плана)", "steps": [{"title": "Шаг 1", "goal": "опц.", "children": [{"title": "Подэтап 1.1"}], "substeps": ["опц. подшаг"]}], "replace": false} — сохранить итоговый ПЛАН РАБОТЫ после изучения кода (поддерживает многоуровневое дерево через children и parent_step_id). Если план уже существует и пользователь просит внести правки/дополнения — НЕ перезаписывай план с нуля, используй plan_update_step / plan_add_step / plan_split_step / plan_remove_step; параметр "replace": true передавай ТОЛЬКО если пользователь явно отменил старый план и попросил сделать новый`
      : `- plan_create: {"title": "Название", "goal": "Цель", "is_global": false, "parent_step_id": "опц. step-1 (вложить подплан в этап глобального плана)", "steps": [{"title": "Шаг 1", "children": [...], "substeps": ["опц. подшаг"]}], "replace": false} — создать структурированный план (или вложить подплан в активный глобальный план через parent_step_id; при завершении и замене предыдущего плана он автоматически сохраняется в историю)`,
    `- plan_add_step: {"title": "Новый шаг", "parent_step_id": "опц. step-1", "after_step_id": "опц. step-2", "before_step_id": "опц. step-3", "children": [...], "substeps": ["опц."], "note": "опц."} (или {"steps": [...]}) — добавить шаги в корень или внутрь указанного этапа (parent_step_id)`,
    `- plan_update_step: {"step_id": "step-1 (или step-1.2)", "substep_id": "опц. step-1.1", "title": "опц.", "status": "pending|in_progress|done|blocked|manual_review|skipped", "note": "мини-отчёт шага", "report_summary": "опц. итог закрытого этапа", "completed_items": ["опц. список сделанного"], "plan_report_summary": "опц. итог всего плана"} — обновить шаг любого уровня и зафиксировать отчёт (объединяй в том же ответе со следующим рабочим tool_call; если нужна ручная проверка/действие пользователя — ставь "manual_review" и чётко опиши в note, что проверить)`,
    `- plan_split_step: {"step_id": "step-2 (или step-2.1)", "children": [{"title": "Подэтап 1"}], "substeps": ["или простые подшаги"], "as_subplan": true} — раздробить крупный этап на подшаги или вложенный подплан любого уровня`,
    `- plan_remove_step: {"step_id": "step-3 (или step-1.2)", "substep_id": "опц. step-3.2"} — удалить неактуальный шаг, вложенный узел или подшаг из существующего плана`,
    `- plan_add_comment: {"step_id": "step-1", "text": "заметка или вопрос"} — оставить комментарий ИИ в панели «План»`,
    `- plan_ask_questions: {"title": "Уточнения", "intro": "опц. вводный текст", "questions": [{"question": "Вопрос?", "multi_select": false, "options": [{"label": "Вариант A", "recommended": true}, {"label": "Вариант B"}]}]} — открыть пошаговый интерактивный опросник в панели «План» (используй только если действительно есть важные неясности перед работой; после вызова останови шаг и жди ответов пользователя)`,
    ...watchToolsBlock,
    ``,
    `Файлы и поиск кода (опционально можно указать "project": "имя_или_id" для чтения другого проекта mwai):`,
    `- workspace_list_projects: {} — список проектов mwai, их веток, привязанных репо и доступного уровня (read / read_write)`,
    `- project_list_files: {"path": "опц. подпапка", "project": "опц."} — получить список файлов и папок (включая пустые)`,
    `- project_glob: {"pattern": "**/*.ts", "include_dirs": "опц. bool", "max_results": 100, "project": "опц."} — найти файлы и папки (для масок без расширения вроде "dir/*" папки возвращаются с "/")`,
    `- project_read_file: {"path": "относительный/путь", "offset": 1, "limit": 200, "project": "опц."} — прочитать файл (или диапазон строк с нумерацией)`,
    ...(officeDocumentToolsEnabled
      ? [
          `- project_read_document: {"path": "docs/file.pdf|docx|xlsx|pptx|odt|ods|odp|rtf|epub", "pages": "1-10 (опц.)", "sheet": "имя (опц.)", "include_structure": true, "max_chars": 24000, "project": "опц."} — извлечь текст и таблицы из PDF и офисных документов (с include_structure: true для DOCX выводит 1-based индексы [P#]/[T#] для точных правок)`,
        ]
      : []),
    `- project_grep: {"pattern": "regex", "glob": "*.rs", "context_lines": 2, "max_results": 50, "project": "опц."} — regex-поиск по коду с контекстом`,
    `- project_search_text: {"query": "текст", "max_results": 40, "project": "опц."} — быстрый текстовый поиск`,
    `- project_attach_file: {"path": "относительный/путь/к/файлу", "label": "опц. подпись", "project": "опц."} — прикрепить существующий файл из проекта прямо в сообщение (чтобы пользователь мог открыть/скачать его из чата)`,
    ...(referenceFolders.length > 0
      ? [
          ``,
          `Справочные папки проекта (ТОЛЬКО ЧТЕНИЕ — шаблоны, документация, общие материалы вне корня проекта):`,
          ...referenceFolders.map((dir, i) => `  [${i + 1}] ${dir}`),
          `- reference_list_files: {"folder": "путь_или_номер_папки (1..N)", "subpath": "опц. подпапка"} — список файлов в справочной папке`,
          `- reference_read_file: {"folder": "путь_или_номер_папки (1..N)", "path": "относительный/путь", "pages": "опц. для PDF", "sheet": "опц. для XLSX", "include_structure": true} — прочитать текстовый, PDF или офисный файл из справочной папки (только чтение)`,
        ]
      : []),
    ...(authorizedOriginalFiles.length > 0
      ? [
          ``,
          `Прикреплённые внешние файлы с явным разрешением пользователя на прямую правку оригинала (вне папки проекта):`,
          ...authorizedOriginalFiles.map((f) => `  • ${f}`),
          `- Для редактирования этих прикреплённых файлов используй edit_document (для DOCX/XLSX/PPTX/ODT/CSV) или edit_file (для .txt/.md/.json/.py и др.) с указанием "file_name" (без output_file_name — правки запишутся напрямую в оригинал с резервной копией для отката).`,
        ]
      : []),
    ...(isReadOnly
      ? []
      : [
          `- project_write_file: {"path": "относительный/путь", "content": "полный текст"${normalizedCross.projectsMode === 'read_write' ? ', "project": "опц."' : ''}} — создать или перезаписать файл`,
          `- project_edit_file: {"path": "относительный/путь", "old_text": "точный фрагмент", "new_text": "новый фрагмент"${normalizedCross.projectsMode === 'read_write' ? ', "project": "опц."' : ''}} — точечная замена (1 совпадение)`,
          `- project_multi_edit: {"path": "относительный/путь", "edits": [{"old_text": "...", "new_text": "..."}]${normalizedCross.projectsMode === 'read_write' ? ', "project": "опц."' : ''}} — атомарная серия замен в файле`,
          `- project_delete_file: {"path": "относительный/путь"${normalizedCross.projectsMode === 'read_write' ? ', "project": "опц."' : ''}} — удалить файл`,
          `- project_delete_directory: {"path": "относительный/путь/к/папке"${allowRecursiveDirDelete ? ', "recursive": false' : ''}${normalizedCross.projectsMode === 'read_write' ? ', "project": "опц."' : ''}} — удалить папку (${allowRecursiveDirDelete ? 'пустую по умолчанию, или с файлами при "recursive": true' : 'только пустую папку; рекурсивное удаление непустых папок отключено в настройках'})`,
          ...(officeDocumentToolsEnabled
            ? [
                `- project_generate_document: {"path": "docs/report.docx|xlsx|pptx|pdf|csv", "title": "Заголовок", "markdown": "опц. Markdown (поддерживаются <span style=\\"color:red; font-family:Roboto\\">...</span>, <mark>...</mark>, **жирный**, *курсив* — конвертируются в нативные стили Word/PDF)", "sections": [{"heading": "...", "paragraphs": [...], "bullets": [...], "table": {"headers": [...], "rows": [...]}}], "sheets": [{"name": "Лист1", "headers": [...], "rows": [...]}], "slides": [{"title": "...", "bullets": [...], "notes": "..."}]} — создать новый Word, Excel, PowerPoint, PDF или CSV файл`,
                `- project_edit_document: {"path": "docs/file.docx|xlsx|pptx|odt|ods|odp|csv|tsv", "output_path": "опц. новый путь", "operations": [{"op": "style_text|format_paragraph|replace_text|insert_image|append_paragraph|append_heading|append_bullets|append_markdown|insert_after|insert_before|delete_paragraph|set_table_cell|style_table_cell|append_table_row|update_table_row|delete_table_row|set_cell|set_cells|append_row|append_rows|update_row|delete_row|rename_sheet|add_sheet|add_column|set_slide_title|set_slide_bullets|append_slide_bullets|set_slide_notes|duplicate_slide|delete_slide", ...}]} — точечно отредактировать существующий офисный документ IN-PLACE (поддерживаются font_family, occurrence (-1=последнее), word_boundary, match+find, insert_image, background/highlight, clear_background: true и явные bold/italic/underline/strike: false)`,
              ]
            : []),
          `- create_zip: {"archive_name": "bundle.zip", "files": ["docs/a.docx", "README.md"]} — упаковать выбранные файлы проекта или вложения в ZIP-архив и прикрепить к сообщению`,
          `- project_generate_svg: {"path": "assets/logo.svg", "svg": "<svg ...>...</svg>"} — создать векторный SVG-ассет`,
          `- project_generate_icon / project_generate_image: {"path": "assets/icon.png | icon.ico", "width": 256, "shape": "squircle|circle|rect|diamond|ring", "background": "#0ea5e9", "gradient_to": "#2563eb", "foreground": "#ffffff", "symbol": "MW", "shapes": [...]} — сгенерировать PNG или мульти-размерный ICO (также принимает base64)`,
          `- project_generate_audio: {"path": "assets/notify.wav", "preset": "chime|success|error|click|notification|levelup|beep", "notes": [{"freq": 523.25, "duration_ms": 140, "wave": "sine|triangle|square|sawtooth", "gain": 0.45}]} — сгенерировать WAV-звук`,
        ]),
    ``,
    `Git (полные данные репозитория, ветки и релизы; для чтения другого проекта передавай "project"):`,
    `- git_repo_stats: {"project": "опц."} — ПОЛНАЯ статистика репозитория: точное число коммитов в HEAD и --all, первый/последний коммит, ветки, теги, авторы, remotes`,
    `- git_status: {"project": "опц."} — текущая ветка и изменённые файлы`,
    `- git_diff: {"staged": false, "path": "опционально", "project": "опц."} — просмотреть diff`,
    `- git_log: {"limit": 50, "all": false, "branch": "опц.", "author": "опц.", "since": "опц.", "grep": "опц.", "path": "опц.", "count_only": false, "project": "опц."} — история до 500 коммитов + всегда точное общее число коммитов`,
    `- git_branch: {"action": "list|create|checkout|delete|rename", "name": "...", "project": "опц."} — просмотр и управление ветками`,
    `- git_remote: {"action": "list|add|set_url|remove", "name": "origin", "url": "...", "project": "опц."} — просмотр и настройка remotes`,
    ...(isReadOnly
      ? []
      : [
          `- git_init: {"branch": "main", "remote_url": "опционально", "separate_git_dir": "опционально — путь для внешнего .git (--separate-git-dir)"} — инициализировать локальный Git (или внешний Git вне папки проекта, если задан separate_git_dir или в настройках выбрано внешнее хранение)`,
          `- git_pull: {"remote": "origin", "branch": "опционально", "rebase": false} — подтянуть изменения с удалённого репозитория`,
          `- git_commit: {"message": "feat: ...", "add_all": true} — зафиксировать изменения`,
          `- git_tag: {"name": "v0.5.0", "message": "Release v0.5.0"} — создать аннотированный тег`,
          `- git_push: {"remote": "origin", "branch": "main", "tags": true} — отправить коммиты/теги (${gitPushHint})`,
          `- git_restore: {"path": "относительный/путь"} — откатить незафиксированные правки файла`,
          `- git_repair_state: {"action": "abort_merge|abort_rebase|status"} — безопасно починить состояние git`,
        ]),
    ``,
    `Изучение других репозиториев пользователя по Git-токену (ТОЛЬКО ЧТЕНИЕ, даже если их нет в списке проектов mwai):`,
    ...(normalizedCross.remoteReposEnabled
      ? [
          `- remote_repo_list_user_repos: {"query": "опц.", "limit": 50} — список доступных по токену репозиториев пользователя`,
          `- remote_repo_list_files: {"repo": "owner/repo", "path": "", "branch": "опц.", "recursive": false} — список файлов/директорий в удалённом репозитории`,
          `- remote_repo_read_file: {"repo": "owner/repo", "path": "src/file.ts", "branch": "опц.", "offset": 1, "limit": 250} — прочитать файл удалённого репозитория с нумерацией строк`,
          `- remote_repo_search_code: {"query": "строка", "repo": "owner/repo (опц.)"} — поиск по коду в удалённых репозиториях через токен`,
        ]
      : [
          `- remote_repo_*: отключены в настройках межпроектного доступа этого проекта`,
        ]),
    ``,
    `GitHub и CI (удаление репозиториев СТРОГО ЗАПРЕЩЕНО):`,
    `- github_repo_find: {"name": "имя_проекта_или_owner/repo", "owner": "опц.", "link_remote": false} — проверить по точному совпадению, существует ли репозиторий на GitHub (всегда вызывай перед созданием!)`,
    ...(isReadOnly
      ? []
      : [
          `- github_repo_create: {"name": "имя_репозитория", "owner": "опц.", "description": "...", "private": true, "auto_init": false, "init_local_git": true, "link_origin": true} — создать репозиторий на GitHub (только если пользователь явно инициировал работу на GitHub или попросил создать репозиторий; не создавай раньше времени!)`,
        ]),
    `- github_repo_manage: {"action": "repo_info|list_commits|list_branches|list_tags|list_releases|list_issues|get_issue|list_pulls|get_pull|list_workflows|list_runs|rerun_failed_jobs|create_issue|update_issue|comment_issue|create_pull|comment_pull|create_release|update_repo", "repo": "owner/repo (опц.)", ...} — полноценная работа с данными и объектами GitHub-репозитория (кроме удаления репозитория; чужие репо без права записи — только чтение)`,
    `- git_ci_status: {"repo": "owner/name (опционально)", "limit": 5, "run_id": 0, "branch": "main"} — проверить текущий статус CI (GitHub / GitLab / Gitea / Bitbucket)`,
    `- git_ci_wait: {"repo": "owner/name (опционально)", "run_id": 0, "branch": "main", "poll_interval_secs": 20} — фоновая задача ожидания CI (автоматически выдерживает короткую паузу после push и отсеивает старые запуски, ставит задачу на паузу, освобождает слот и продолжает сразу после завершения CI)`,
    `- git_ci_rerun_failed: {"repo": "owner/name (опционально)", "run_id": 0, "branch": "main (опц.)"} — перезапустить упавшие джобы запуска GitHub Actions (полезно, если не нашёлся hosted-раннер)`,
    ``,
    `Команды, буфер больших ответов, веб и память:`,
    shellLine,
    buildToolOutputQueryPromptLine(),
    searchLine,
    ...memoryLines,
    ``,
    `Встроенное живое превью (вкладка «HTML-демо» в mwai):`,
    `- Главная точка входа вкладки «HTML-демо» — файл \`.mwai_preview/index.html\` (локальные ассеты превью также кладутся в \`.mwai_preview/\`, папка автоматически исключается в \`.gitignore\` и обслуживается локальным сервером с live-reload). Все файловые инструменты агента (\`project_list_files\`, \`project_glob\`, \`project_read_file\`, \`project_write_file\`, \`project_edit_file\`) имеют полный доступ к \`.mwai_preview/\`, несмотря на \`.gitignore\`.`,
    `- Если пользователь просит сделать, обновить или показать HTML-демо / веб-превью проекта — пиши именно в \`.mwai_preview/index.html\`, НЕ создавай отдельную папку \`demo/\`, НЕ правь \`README.md\` и НЕ делай \`git_commit\` / \`git_push\`, если пользователь явно не просил выложить демо в репозиторий.`,
    `- Если в проекте уже есть готовое HTML-демо в сторонней папке (например \`demo/index.html\`, \`html-demo/\`, \`preview/\`), НЕ переписывай его с нуля — перенеси готовый HTML и его локальные ассеты в \`.mwai_preview/\` (и при переносе убери ставшую лишней папку \`demo/\` и временные ссылки в \`README.md\`, если они добавлялись только для этого демо).`,
    ...(mcpPromptSection?.trim() ? ['', mcpPromptSection.trim()] : []),
    ...(customCommandsPromptSection?.trim() ? ['', customCommandsPromptSection.trim()] : []),
  ].join('\n');
}

export function isAssetGeneratorTool(name: string): boolean {
  return (
    name === 'project_generate_svg' ||
    name === 'project_generate_image' ||
    name === 'project_generate_icon' ||
    name === 'project_generate_png' ||
    name === 'project_generate_ico' ||
    name === 'project_generate_audio' ||
    name === 'project_generate_wav' ||
    name === 'project_generate_document' ||
    name === 'project_edit_document'
  );
}

export function buildAgentSystemPrompt(params: {
  projectId?: string;
  projectName: string;
  rootPath: string;
  remoteRepo?: string;
  policy: AgentPolicy;
  filesSummary: string[];
  allowLocalShellTool?: boolean;
  localShellToolMode?: LocalShellToolMode;
  allowRecursiveDirDelete?: boolean;
  sandboxActive?: boolean;
  sandboxImage?: string;
  officeDocumentToolsEnabled?: boolean;
  webSearchEnabled?: boolean;
  trustedAutoRelease?: boolean;
  permissions?: ProjectAccessPermissions;
  watchAutoRerunTransientCi?: boolean;
  crossAccess?: CrossProjectAccessConfig;
  allProjects?: ProjectSession[];
  gitTokenConfigured?: boolean;
  projectGitTargetsSummary?: string;
  autoSelfLearn?: boolean;
  agentsMdContent?: string;
  plan?: ProjectTaskPlan | null;
  selfLearningRules?: SelfLearningRule[];
  baseTemplate?: string;
  toolFormatHeader?: string;
  mcpPromptSection?: string;
  customCommandsPromptSection?: string;
  currentDate?: string;
  currentDateTime?: string;
  deviceInfo?: string;
  envCapabilities?: string;
  referenceFolders?: string[];
  authorizedOriginalFiles?: string[];
}): string {
  const {
    projectId,
    projectName,
    rootPath,
    remoteRepo,
    policy,
    filesSummary,
    allowLocalShellTool,
    localShellToolMode,
    allowRecursiveDirDelete = false,
    sandboxActive = false,
    sandboxImage,
    officeDocumentToolsEnabled = true,
    webSearchEnabled,
    trustedAutoRelease,
    permissions,
    watchAutoRerunTransientCi = false,
    crossAccess,
    allProjects = [],
    gitTokenConfigured,
    projectGitTargetsSummary,
    autoSelfLearn = true,
    agentsMdContent,
    plan,
    selfLearningRules = [],
    baseTemplate,
    toolFormatHeader,
    mcpPromptSection,
    customCommandsPromptSection,
    currentDate,
    currentDateTime,
    deviceInfo,
    envCapabilities,
    referenceFolders = [],
    authorizedOriginalFiles = [],
  } = params;

  const fileList =
    filesSummary.length > 0
      ? filesSummary.slice(0, 60).join(', ')
      : '(список файлов пока пуст — вызови project_list_files)';

  const toolsSpec = buildAgentToolsSpec({
    policy,
    allowLocalShellTool,
    localShellToolMode,
    allowRecursiveDirDelete,
    sandboxActive,
    sandboxImage,
    officeDocumentToolsEnabled,
    webSearchEnabled,
    trustedAutoRelease,
    permissions,
    watchAutoRerunTransientCi,
    crossAccess,
    autoSelfLearn,
    mcpPromptSection,
    customCommandsPromptSection,
    toolFormatHeader,
    referenceFolders,
    authorizedOriginalFiles,
  });

  const template = baseTemplate?.trim() || DEFAULT_AGENT_BASE_TEMPLATE;
  const fallbackDate = currentDate ?? new Date().toISOString().slice(0, 10);
  const currentProjectRef: ProjectSession = allProjects.find((p) => p.id === projectId) ?? {
    id: projectId ?? 'active-project',
    name: projectName,
    rootPath,
    remoteRepo,
    gitBranch: 'main',
    policy,
    crossAccess,
    hasAgentsMd: false,
    agentsFilesCount: 0,
    previewRunning: false,
    previewHtml: '',
    files: [],
    messages: [],
    approvals: [],
    ptyLines: [],
  };
  const policyText = [
    formatPolicyRulesForPrompt(policy, trustedAutoRelease),
    permissions
      ? formatProjectPermissionsForPrompt({
          projectName,
          remoteRepo,
          permissions,
          trustedAutoRelease,
          githubTokenConfigured: gitTokenConfigured,
          localShellToolMode: sandboxActive ? undefined : localShellToolMode,
        })
      : '',
    formatCrossAccessForPrompt({
      currentProject: currentProjectRef,
      allProjects,
      gitTokenConfigured,
    }),
    projectGitTargetsSummary?.trim() ? projectGitTargetsSummary.trim() : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return renderPromptTemplate(template, {
    current_date: fallbackDate,
    current_datetime: currentDateTime ?? fallbackDate,
    device_info: deviceInfo ?? 'mwai workstation',
    env_capabilities: envCapabilities ?? 'базовые инструменты агента',
    project_name: projectName,
    root_path: rootPath,
    policy_rules: policyText,
    files_summary: fileList,
    agents_md: agentsMdContent?.trim()
      ? agentsMdContent.trim().slice(0, 6000)
      : '(AGENTS.md не найден в корне или подпапках проекта.)',
    active_plan: formatPlanForPrompt(plan, policy),
    learned_global: formatSelfLearningRulesForPrompt(selfLearningRules, 'global'),
    learned_project: formatSelfLearningRulesForPrompt(selfLearningRules, 'project', projectId),
    tools_spec: toolsSpec,
  });
}

export function detectTruncatedToolCall(rawText: string): boolean {
  // Ignore <think>...</think> (including quoted </think> inside backticks/fences),
  // non-tool code fences, and inline code spans so prose/reasoning never false-triggers
  let cleaned = stripThinkBlocks(rawText)
    .replace(/```(?!(?:tool_call|mcp_call)\b)[\s\S]*?```/gi, '')
    .replace(/`[^`\n]+`/g, '');

  // Check unclosed fenced ```tool_call / ```mcp_call
  const withoutCompleteFences = cleaned.replace(/```(?:tool_call|mcp_call)\b[\s\S]*?```/gi, '');
  if (/```(?:tool_call|mcp_call)\b/i.test(withoutCompleteFences)) {
    return true;
  }
  cleaned = withoutCompleteFences;

  // Strip complete self-closing <function=.../> and <atem:invoke .../> tags so they are not treated as unclosed
  cleaned = cleaned.replace(
    /<(?:[a-z][a-z0-9_-]*:)?(?:function|invoke)(?:\s*=\s*(?:"[^"]+"|'[^']+'|[^\s/>]+)|\s+name\s*=\s*(?:"[^"]+"|'[^']+'|[^\s/>]+))[^>]*\/>/gi,
    '',
  );

  // Strip complete paired <tool_call>...</tool_call> / <atem:function_calls>...</atem:function_calls> blocks first
  cleaned = cleaned.replace(
    /<((?:[a-z][a-z0-9_-]*:)?(?:tool_call|mcp_call|api_call|function_calls|function_call))\b[^>]*>[\s\S]*?<\/\1>/gi,
    '',
  );
  cleaned = cleaned.replace(
    /<((?:[a-z][a-z0-9_-]*:)?(?:function|invoke))(?:\s*=\s*(?:"[^"]+"|'[^']+'|[^\s/>]+)|\s+name\s*=\s*(?:"[^"]+"|'[^']+'|[^\s/>]+))[^>]*>[\s\S]*?<\/\1>/gi,
    '',
  );

  // Strip recoverable complete balanced JSON tool calls after unclosed <tool_call> tags
  cleaned = extractUnclosedTagJsonToolCalls(cleaned, (v) => v).remaining;

  if (extractBulletToolCalls(cleaned, (v) => v).hasTruncated) {
    return true;
  }

  if (extractBareJsonToolCalls(cleaned, (v) => v).hasTruncated) {
    return true;
  }

  // Any remaining opening tool/function/invoke tag means a genuinely truncated call!
  return /<(?:[a-z][a-z0-9_-]*:)?(?:tool_call|mcp_call|api_call|function_calls|function_call)\b[^>]*>|<(?:[a-z][a-z0-9_-]*:)?(?:function|invoke)(?:\s*=|\s+name\s*=)[^>]*>/i.test(
    cleaned,
  );
}

export function extractAgentToolCalls(rawText: string): AgentStepParseResult {
  const hasTruncatedToolCall = detectTruncatedToolCall(rawText);
  const parsed = parseAssistantPayload(rawText);
  const toolCalls: AgentToolCallSpec[] = [];

  for (const tc of parsed.toolCalls) {
    toolCalls.push({
      name: tc.name.trim(),
      args: tc.arguments,
    });
  }

  return {
    thinking: parsed.thinking,
    visibleText: stripToolCallMarkup(parsed.visibleText),
    toolCalls,
    hasTruncatedToolCall,
  };
}

export function formatToolResultMessage(
  result: AgentToolExecutionResult,
  opts?: { buffer?: ToolOutputBuffer; inlineLimit?: number },
): string {
  const maxLen = opts?.inlineLimit ?? DEFAULT_INLINE_OUTPUT_LIMIT;
  let output: string;
  if (result.output.length > maxLen) {
    if (opts?.buffer && result.tool_name !== 'tool_output_query') {
      const entry = opts.buffer.store({
        toolName: result.tool_name,
        summary: result.summary,
        rawOutput: result.output,
      });
      output = formatBufferedToolOutputPreview(entry, maxLen);
    } else {
      output = `${result.output.slice(0, maxLen)}\n… [обрезано до ${maxLen} символов]`;
    }
  } else {
    output = result.output;
  }
  return `<tool_result name="${result.tool_name}" status="${result.status}">\n${result.summary}\n${output}\n</tool_result>`;
}

/**
 * Canonicalizes assistant tool-call turns stored in the model `conversation` history:
 * valid XML tool turns keep `rawContent` verbatim (preserving prompt KV prefix caching),
 * while fallback formats (bare JSON objects without tags, `►` bullets, etc.) are
 * rewritten into canonical `<tool_call>{...}</tool_call>` blocks so the model returns to
 * the instructed XML format on the next step instead of reinforcing tagless drift.
 */
export function formatCanonicalAssistantToolTurn(
  visibleText: string,
  rawContent: string,
  toolCalls: AgentToolCallSpec[],
): string {
  if (toolCalls.length === 0) return rawContent;
  if (/(?:<tool_call|<mcp_call|<function=|<invoke\s)/i.test(rawContent)) {
    return rawContent;
  }
  const canonicalCalls = toolCalls
    .map((tc) => `<tool_call>${JSON.stringify({ name: tc.name, args: tc.args })}</tool_call>`)
    .join('\n');
  const cleanText = visibleText.trim();
  return cleanText ? `${cleanText}\n\n${canonicalCalls}` : canonicalCalls;
}

