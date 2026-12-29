import type {
  AgentPolicy,
  LocalShellToolMode,
  PermissionDecisionLevel,
  ProjectAccessPermissions,
  ProjectPermissionPreset,
} from '../types/mwai';

export type ProjectPermissionCapability = keyof ProjectAccessPermissions;

export interface ToolPermissionEvaluation {
  decision: PermissionDecisionLevel;
  capability: ProjectPermissionCapability | 'readonly' | 'forbidden';
  title: string;
  reason: string;
  severity: 'amber' | 'danger';
  workaroundHint?: string;
}

const VALID_LEVELS = new Set<PermissionDecisionLevel>(['deny', 'ask', 'allow']);

function sanitizeLevel(
  raw: unknown,
  fallback: PermissionDecisionLevel,
): PermissionDecisionLevel {
  return typeof raw === 'string' && VALID_LEVELS.has(raw as PermissionDecisionLevel)
    ? (raw as PermissionDecisionLevel)
    : fallback;
}

export function createDefaultProjectPermissions(
  trustedAutoRelease = false,
): ProjectAccessPermissions {
  return {
    githubRead: 'allow',
    githubWrite: trustedAutoRelease ? 'allow' : 'ask',
    gitLocalWrite: trustedAutoRelease ? 'allow' : 'ask',
    localBuildAndTest: 'ask',
    shellCommands: 'ask',
    installDependencies: 'ask',
  };
}

export function applyProjectPermissionPreset(
  preset: Exclude<ProjectPermissionPreset, 'custom'>,
): ProjectAccessPermissions {
  if (preset === 'restricted') {
    return {
      githubRead: 'allow',
      githubWrite: 'deny',
      gitLocalWrite: 'deny',
      localBuildAndTest: 'deny',
      shellCommands: 'deny',
      installDependencies: 'deny',
    };
  }
  if (preset === 'full_control') {
    return {
      githubRead: 'allow',
      githubWrite: 'allow',
      gitLocalWrite: 'allow',
      localBuildAndTest: 'allow',
      shellCommands: 'allow',
      installDependencies: 'allow',
    };
  }
  return createDefaultProjectPermissions(false);
}

export function normalizeProjectPermissions(
  raw?: Partial<ProjectAccessPermissions> | null,
  trustedAutoRelease = false,
): ProjectAccessPermissions {
  const base = createDefaultProjectPermissions(trustedAutoRelease);
  if (!raw || typeof raw !== 'object') return base;
  return {
    githubRead: sanitizeLevel(raw.githubRead, base.githubRead),
    githubWrite: sanitizeLevel(raw.githubWrite, base.githubWrite),
    gitLocalWrite: sanitizeLevel(raw.gitLocalWrite, base.gitLocalWrite),
    localBuildAndTest: sanitizeLevel(raw.localBuildAndTest, base.localBuildAndTest),
    shellCommands: sanitizeLevel(raw.shellCommands, base.shellCommands),
    installDependencies: sanitizeLevel(raw.installDependencies, base.installDependencies),
  };
}

export function detectProjectPermissionPreset(
  perms: ProjectAccessPermissions,
): ProjectPermissionPreset {
  const presets: Array<Exclude<ProjectPermissionPreset, 'custom'>> = [
    'restricted',
    'ask_default',
    'full_control',
  ];
  for (const preset of presets) {
    const target = applyProjectPermissionPreset(preset);
    if (
      perms.githubRead === target.githubRead &&
      perms.githubWrite === target.githubWrite &&
      perms.gitLocalWrite === target.gitLocalWrite &&
      perms.localBuildAndTest === target.localBuildAndTest &&
      perms.shellCommands === target.shellCommands &&
      perms.installDependencies === target.installDependencies
    ) {
      return preset;
    }
  }
  return 'custom';
}

const INSTALL_CMD_RE =
  /\b(npm|pnpm|yarn)\s+(install|i|ci|add|remove|uninstall|update)\b|\b(npx|bunx)\b|\bcargo\s+(install|add|remove|update)\b|\b(pip|pip3|uv\s+pip|poetry|conda)\s+(install|add|uninstall)\b|\b(winget|choco|scoop|brew|apt|apt-get|dnf|pacman|apk)\s+(install|add|upgrade)\b|\b(rustup|flutter\s+pub\s+get|dotnet\s+add)\b/i;

const BUILD_TEST_CMD_RE =
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|build|lint|check|typecheck|format|release|dev|preview|tauri)\b|\bcargo\s+(test|build|check|clippy|fmt|run|tauri)\b|\b(pytest|vitest|jest|mocha|go\s+test|go\s+build|dotnet\s+(build|test|publish)|flutter\s+(test|build|analyze)|gradle|gradlew|mvn\s+(test|package|install)|make\b|cmake\b|tsc\b|vite\s+build|tsx\s+--test)\b/i;

const GITHUB_REMOTE_CMD_RE =
  /\bgit\s+push\b|\bgh\s+(repo\s+create|pr\s+create|issue\s+create|release\s+create)\b|\b(npm|pnpm|yarn|cargo)\s+publish\b/i;

const GIT_LOCAL_WRITE_CMD_RE =
  /\bgit\s+(init|commit|tag|branch|checkout|switch|merge|rebase|cherry-pick|restore|reset|clean|remote\s+(add|set-url|remove)|stash)\b/i;

const REPO_DELETE_FORBIDDEN_RE =
  /\bgh\s+repo\s+delete\b|curl[^\n]*-X\s*DELETE[^\n]*api\.github\.com\/repos\//i;

export function isForbiddenRepoDeletionCommand(cmd: string): boolean {
  return REPO_DELETE_FORBIDDEN_RE.test(cmd);
}

export function classifyShellCommandCapability(
  rawCommand: string,
): ProjectPermissionCapability {
  const cmd = rawCommand.trim();
  if (GITHUB_REMOTE_CMD_RE.test(cmd)) return 'githubWrite';
  if (INSTALL_CMD_RE.test(cmd)) return 'installDependencies';
  if (GIT_LOCAL_WRITE_CMD_RE.test(cmd)) return 'gitLocalWrite';
  if (BUILD_TEST_CMD_RE.test(cmd)) return 'localBuildAndTest';
  return 'shellCommands';
}

const GITHUB_MANAGE_READ_ACTIONS = new Set([
  'repo_info',
  'list_commits',
  'list_branches',
  'list_tags',
  'list_releases',
  'list_issues',
  'get_issue',
  'list_pulls',
  'get_pull',
  'list_workflows',
  'list_runs',
  'list_user_repos',
  'list_files',
  'read_file',
  'search_code',
]);

const GITHUB_MANAGE_WRITE_ACTIONS = new Set([
  'create_issue',
  'update_issue',
  'comment_issue',
  'create_pull',
  'comment_pull',
  'create_release',
  'update_repo',
]);

export const PERMISSION_CAPABILITY_LABELS: Record<ProjectPermissionCapability, string> = {
  githubRead: 'Чтение GitHub / Git-сервиса',
  githubWrite: 'Запись и создание на GitHub',
  gitLocalWrite: 'Локальные операции Git',
  localBuildAndTest: 'Локальные тесты, билды и релизы',
  shellCommands: 'Команды терминала (shell)',
  installDependencies: 'Установка пакетов и зависимостей',
};

export const PERMISSION_CAPABILITY_HINTS: Record<ProjectPermissionCapability, string> = {
  githubRead: 'Поиск репо, список коммитов, веток, тегов, релизов, PR, Issues и CI-статусов',
  githubWrite: 'git push, создание репозиториев, PR, Issues и релизов (удаление репо всегда запрещено)',
  gitLocalWrite: 'git init, commit, tag, branch, checkout, remote, restore и pull',
  localBuildAndTest: 'npm/cargo/pytest/gradle тесты, линтеры, сборки и локальные релизные скрипты',
  shellCommands: 'Выполнение произвольных команд в терминале проекта',
  installDependencies: 'npm/pip/cargo/winget/brew установка зависимостей и инструментов на устройство',
};

const CAPABILITY_LABELS = PERMISSION_CAPABILITY_LABELS;

export function evaluateAgentToolPermission(params: {
  toolName: string;
  args?: Record<string, unknown>;
  permissions?: Partial<ProjectAccessPermissions> | null;
  trustedAutoRelease?: boolean;
  /** Watch-only toggle: allows Watch mode to rerun failed GitHub Actions jobs on transient runner errors. Has NO effect on Build/Auto/Plan. */
  watchAutoRerunTransientCi?: boolean;
  policy: AgentPolicy;
}): ToolPermissionEvaluation {
  const tool = params.toolName.trim();
  const args = params.args ?? {};
  const perms = normalizeProjectPermissions(params.permissions, Boolean(params.trustedAutoRelease));
  const isReadOnlyPolicy = params.policy === 'plan' || params.policy === 'watch';

  // Hard invariant: deleting remote repositories is NEVER allowed.
  if (
    tool === 'github_repo_delete' ||
    (tool === 'github_repo_manage' &&
      String(args.action ?? '').trim().toLowerCase().includes('delete_repo'))
  ) {
    return {
      decision: 'deny',
      capability: 'forbidden',
      severity: 'danger',
      title: 'Удаление репозиториев запрещено',
      reason: 'Удаление репозиториев на GitHub/Git-сервисах полностью запрещено политикой безопасности mwai.',
      workaroundHint:
        'Удаление репозитория пользователь может выполнить только вручную в веб-интерфейсе GitHub.',
    };
  }

  // Cross-project workspace listing is always read-only
  if (tool === 'workspace_list_projects') {
    return {
      decision: 'allow',
      capability: 'readonly',
      severity: 'amber',
      title: 'Список проектов рабочей области',
      reason: 'Чтение списка проектов mwai разрешено в режиме только чтения.',
    };
  }

  // GitHub / token-backed remote repo read tools
  if (
    tool === 'github_repo_find' ||
    tool === 'git_ci_status' ||
    tool === 'git_ci_wait' ||
    tool === 'remote_repo_list_user_repos' ||
    tool === 'remote_repo_list_files' ||
    tool === 'remote_repo_read_file' ||
    tool === 'remote_repo_search_code'
  ) {
    const level = perms.githubRead;
    if (level === 'deny') {
      return {
        decision: 'deny',
        capability: 'githubRead',
        severity: 'amber',
        title: 'Доступ к GitHub запрещён настройками проекта',
        reason: `В настройках проекта установлен полный запрет на ${CAPABILITY_LABELS.githubRead}.`,
        workaroundHint:
          'Реши задачу локально или напиши пользователю короткую инструкцию/скрипт для проверки на GitHub.',
      };
    }
    if (level === 'ask') {
      return {
        decision: 'ask',
        capability: 'githubRead',
        severity: 'amber',
        title: 'Запрос доступа к GitHub (чтение)',
        reason: `Инструмент ${tool} требует подтверждения пользователя по настройкам проекта.`,
      };
    }
    return {
      decision: 'allow',
      capability: 'githubRead',
      severity: 'amber',
      title: 'Разрешено настройками проекта',
      reason: 'Чтение данных GitHub разрешено.',
    };
  }

  // Restart failed GitHub Actions jobs:
  // - In `plan`: always blocked.
  // - In `watch`: blocked by default; allowed ONLY when the Watch-only option `watchAutoRerunTransientCi` is enabled
  //   (and strictly for transient GitHub Actions runner/infra failures, never code errors).
  // - In `build`/`auto`: completely unaffected by the Watch toggle — uses normal `githubWrite` permission as before.
  if (
    tool === 'git_ci_rerun_failed' ||
    (tool === 'github_repo_manage' &&
      String(args.action ?? '').trim().toLowerCase() === 'rerun_failed_jobs')
  ) {
    if (params.policy === 'plan') {
      return {
        decision: 'deny',
        capability: 'githubWrite',
        severity: 'amber',
        title: 'Заблокировано режимом plan',
        reason: 'Режим plan (только планирование) не перезапускает джобы GitHub Actions.',
      };
    }
    if (params.policy === 'watch') {
      if (params.watchAutoRerunTransientCi) {
        return {
          decision: 'allow',
          capability: 'githubWrite',
          severity: 'amber',
          title: 'Перезапуск упавших джоб CI разрешён в Watch (только при сбое раннера)',
          reason:
            'В настройках Watch включено исключение на перезапуск упавших джоб GitHub Actions при сбое раннера (не при ошибке в коде).',
        };
      }
      return {
        decision: 'deny',
        capability: 'githubWrite',
        severity: 'amber',
        title: 'Заблокировано режимом watch',
        reason:
          'Режим watch (только чтение) не перезапускает джобы GitHub Actions. При необходимости включите отдельную опцию перезапуска при сбое раннера в настройках Watch.',
        workaroundHint:
          'Не перезапускай джобу — сообщи пользователю ссылку на запуск GitHub Actions для ручного Re-run failed jobs.',
      };
    }
    const level = perms.githubWrite;
    return {
      decision: level,
      capability: 'githubWrite',
      severity: 'amber',
      title:
        level === 'deny'
          ? 'Перезапуск джоб GitHub Actions запрещён настройками проекта'
          : level === 'ask'
            ? 'Подтверждение перезапуска упавших джоб GitHub Actions'
            : 'Перезапуск упавших джоб CI разрешён автономно',
      reason:
        level === 'deny'
          ? 'В настройках проекта установлен запрет на запись в GitHub.'
          : level === 'ask'
            ? 'Перезапуск упавших джоб GitHub Actions требует подтверждения пользователя.'
            : 'Автономная запись в GitHub разрешена настройками проекта.',
      workaroundHint:
        level === 'deny'
          ? 'Не перезапускай джобу — сообщи пользователю ссылку на запуск GitHub Actions для ручного Re-run failed jobs.'
          : undefined,
    };
  }

  // GitHub repo manage (read vs write)
  if (tool === 'github_repo_manage') {
    const action = String(args.action ?? 'repo_info').trim().toLowerCase();
    if (GITHUB_MANAGE_READ_ACTIONS.has(action)) {
      const level = perms.githubRead;
      return {
        decision: level,
        capability: 'githubRead',
        severity: 'amber',
        title:
          level === 'deny'
            ? 'Чтение GitHub запрещено'
            : level === 'ask'
              ? `Подтверждение запроса GitHub (${action})`
              : 'Чтение GitHub разрешено',
        reason:
          level === 'deny'
            ? `Действие ${action} запрещено настройками проекта.`
            : level === 'ask'
              ? `Запрос ${action} на GitHub требует подтверждения пользователя.`
              : 'Чтение данных репозитория разрешено.',
        workaroundHint:
          level === 'deny'
            ? 'Подготовь локальный анализ или скрипт/команду для пользователя вместо прямого запроса к GitHub.'
            : undefined,
      };
    }
    if (isReadOnlyPolicy) {
      return {
        decision: 'deny',
        capability: 'githubWrite',
        severity: 'danger',
        title: `Заблокировано режимом ${params.policy}`,
        reason: `Режим ${params.policy} (только чтение) запрещает изменение данных на GitHub (${action}).`,
      };
    }
    const level = GITHUB_MANAGE_WRITE_ACTIONS.has(action) ? perms.githubWrite : 'ask';
    return {
      decision: level,
      capability: 'githubWrite',
      severity: 'danger',
      title:
        level === 'deny'
          ? 'Запись на GitHub запрещена настройками проекта'
          : level === 'ask'
            ? `Подтверждение действия на GitHub: ${action}`
            : 'Запись на GitHub разрешена',
      reason:
        level === 'deny'
          ? `Изменение репозитория на GitHub (${action}) полностью запрещено для этого проекта.`
          : level === 'ask'
            ? `Действие ${action} изменяет состояние репозитория на GitHub — требуется подтверждение пользователя.`
            : 'Автономная работа с GitHub разрешена для этого проекта.',
      workaroundHint:
        level === 'deny'
          ? 'Не пытайся выполнить действие напрямую — сгенерируй готовый скрипт или текст (PR/Issue/релиза) для ручного запуска пользователем.'
          : undefined,
    };
  }

  // GitHub create repo & git push
  if (tool === 'github_repo_create' || tool === 'git_push') {
    if (isReadOnlyPolicy) {
      return {
        decision: 'deny',
        capability: 'githubWrite',
        severity: 'danger',
        title: `Заблокировано режимом ${params.policy}`,
        reason: `Режим ${params.policy} (только чтение) запрещает ${tool}.`,
      };
    }
    const level = perms.githubWrite;
    return {
      decision: level,
      capability: 'githubWrite',
      severity: 'danger',
      title:
        level === 'deny'
          ? `${tool}: полный запрет в настройках проекта`
          : level === 'ask'
            ? tool === 'github_repo_create'
              ? 'Подтверждение создания репозитория на GitHub'
              : 'RepoBoundaryLock: подтверждение git push'
            : `${tool}: разрешено автономно`,
      reason:
        level === 'deny'
          ? `Операция ${tool} запрещена политикой проекта («Полный запрет» на запись в GitHub).`
          : level === 'ask'
            ? tool === 'github_repo_create'
              ? `Агент запрашивает создание нового репозитория «${String(args.name ?? '')}» на GitHub.`
              : 'Отправка коммитов/тегов на удалённый репозиторий требует подтверждения пользователя.'
            : 'Автономная публикация и управление GitHub разрешены в проекте.',
      workaroundHint:
        level === 'deny'
          ? 'Вместо выполнения создай готовый скрипт (PowerShell/Bash) и пошаговую инструкцию, чтобы пользователь мог запустить публикацию сам.'
          : undefined,
    };
  }

  // Local git write tools
  if (
    tool === 'git_init' ||
    tool === 'git_remote' ||
    tool === 'git_branch' ||
    tool === 'git_commit' ||
    tool === 'git_tag' ||
    tool === 'git_restore' ||
    tool === 'git_repair_state' ||
    tool === 'git_pull'
  ) {
    // Reading branch/remote list is read-only
    const action = String(args.action ?? 'list').trim().toLowerCase();
    if ((tool === 'git_remote' || tool === 'git_branch') && action === 'list') {
      return {
        decision: 'allow',
        capability: 'readonly',
        severity: 'amber',
        title: 'Чтение локального Git',
        reason: 'Список веток/remote доступен только для чтения.',
      };
    }
    if (isReadOnlyPolicy) {
      return {
        decision: 'deny',
        capability: 'gitLocalWrite',
        severity: 'amber',
        title: `Заблокировано режимом ${params.policy}`,
        reason: `Режим ${params.policy} запрещает изменять локальный Git (${tool}).`,
      };
    }
    const level = perms.gitLocalWrite;
    return {
      decision: level,
      capability: 'gitLocalWrite',
      severity: 'amber',
      title:
        level === 'deny'
          ? `${tool}: запрещено настройками проекта`
          : level === 'ask'
            ? `Подтверждение локальной операции Git (${tool})`
            : `${tool}: разрешено`,
      reason:
        level === 'deny'
          ? `Локальные изменения Git (${tool}) запрещены для этого проекта.`
          : level === 'ask'
            ? `Операция ${tool} изменяет локальный Git — требуется подтверждение пользователя.`
            : 'Локальные операции Git разрешены автономно.',
      workaroundHint:
        level === 'deny'
          ? 'Подготовь готовые git-команды или скрипт для пользователя вместо прямого выполнения.'
          : undefined,
    };
  }

  return {
    decision: 'allow',
    capability: 'readonly',
    severity: 'amber',
    title: 'Разрешено',
    reason: 'Стандартный инструмент проекта.',
  };
}

function levelBadgeRu(level: PermissionDecisionLevel): string {
  if (level === 'allow') return 'АВТОНОМНО';
  if (level === 'deny') return 'ПОЛНЫЙ ЗАПРЕТ';
  return 'ЗАПРОС ПОЛЬЗОВАТЕЛЯ';
}

export function formatProjectPermissionsForPrompt(params: {
  projectName: string;
  remoteRepo?: string;
  permissions?: Partial<ProjectAccessPermissions> | null;
  trustedAutoRelease?: boolean;
  githubTokenConfigured?: boolean;
  localShellToolMode?: LocalShellToolMode;
}): string {
  const perms = normalizeProjectPermissions(
    params.permissions,
    Boolean(params.trustedAutoRelease),
  );
  const deniedCaps = (Object.keys(perms) as ProjectPermissionCapability[]).filter(
    (k) => perms[k] === 'deny',
  );
  const lines: string[] = [
    `Права и уровни автономности проекта «${params.projectName}»:`,
    `- Чтение GitHub/Git-сервиса: ${levelBadgeRu(perms.githubRead)}`,
    `- Запись/создание на GitHub (push, создание репо, PR/Issues/релизы; удаление репо ВСЕГДА запрещено): ${levelBadgeRu(perms.githubWrite)}`,
    `- Локальный Git (init, commit, tag, branch, remote): ${levelBadgeRu(perms.gitLocalWrite)}`,
    `- Локальные тесты, линтеры, билды и локальные релизы: ${levelBadgeRu(perms.localBuildAndTest)}`,
    `- Произвольные команды терминала: ${levelBadgeRu(perms.shellCommands)}`,
    `- Установка пакетов и зависимостей на устройство: ${levelBadgeRu(perms.installDependencies)}`,
  ];

  if (params.localShellToolMode === 'off') {
    lines.push(
      `- ГЛОБАЛЬНЫЙ РЕЖИМ SHELL: ОТКЛЮЧЕНО (перекрывает права проекта, даже если в проекте нет GitHub Actions). НЕ вызывай project_run_command: максимально напиши весь код и доведи задачи по плану до конца, а все требуемые проверки, тесты, сборки и команды с пояснением «что и для чего» вынеси в итоговый отчёт.`,
    );
  } else if (params.localShellToolMode === 'ask') {
    lines.push(
      `- ГЛОБАЛЬНЫЙ РЕЖИМ SHELL: С ПОДТВЕРЖДЕНИЕМ — каждая запускаемая shell-команда (project_run_command) предлагается пользователю на одобрение.`,
    );
  } else if (params.localShellToolMode === 'auto') {
    lines.push(
      `- ГЛОБАЛЬНЫЙ РЕЖИМ SHELL: АВТОМАТИЧЕСКИ — безопасные команды внутри проекта выполняются без запроса (при отсутствии запрета в правах проекта).`,
    );
  }

  if (!params.remoteRepo?.trim() && perms.githubRead !== 'deny') {
    lines.push(
      `- Удалённый репозиторий ещё не привязан к проекту. Если пользователь просит работать с GitHub, сначала проверь точное совпадение по имени проекта («${params.projectName}») через github_repo_find; если репозитория нет и пользователь явно инициировал работу на GitHub / создание — создай его через github_repo_create (с учётом прав проекта). Не создавай репозиторий заранее без запроса!`,
    );
  } else if (params.remoteRepo?.trim()) {
    lines.push(`- Привязанный удалённый репозиторий: ${params.remoteRepo.trim()}`);
  }
  if (!params.githubTokenConfigured) {
    lines.push(
      `- Внимание: токен Git-сервиса в Настройках → Git не задан (публичные чтения возможны, но приватные данные и создание/запись на GitHub потребуют токен).`,
    );
  }
  if (deniedCaps.length > 0) {
    lines.push(
      `- ПРАВИЛО ПРИ ПОЛНОМ ЗАПРЕТЕ: для запрещённых категорий (${deniedCaps.map((k) => CAPABILITY_LABELS[k]).join('; ')}) не пытайся обойти запрет — вместо запуска действий подготовь готовый скрипт (.ps1/.sh) или точную инструкцию, которую пользователь сможет выполнить самостоятельно.`,
    );
  }
  return lines.join('\n');
}
