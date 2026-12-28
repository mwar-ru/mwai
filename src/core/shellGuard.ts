import type { AgentPolicy, LocalShellToolMode, ProjectAccessPermissions, ProjectSession } from '../types/mwai';
import {
  classifyShellCommandCapability,
  isForbiddenRepoDeletionCommand,
  PERMISSION_CAPABILITY_LABELS,
} from './projectPermissions';

export type ShellDecision = 'allow' | 'approval' | 'block';

export function resolveLocalShellToolMode(
  settings?: {
    allowLocalShellTool?: boolean;
    localShellToolMode?: LocalShellToolMode;
  } | null,
): LocalShellToolMode {
  if (!settings) return 'off';
  const mode = settings.localShellToolMode;
  if (mode === 'off' || mode === 'ask' || mode === 'auto') {
    return mode;
  }
  return settings.allowLocalShellTool ? 'ask' : 'off';
}

export interface ShellCommandAssessment {
  decision: ShellDecision;
  severity: 'amber' | 'danger';
  title: string;
  reason: string;
  normalizedCommand: string;
  workaroundHint?: string;
}

const DANGER_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\brm\s+--recursive\s+--force/i,
    reason: 'Рекурсивное принудительное удаление файлов (rm -rf)',
  },
  {
    re: /\b(rmdir|rd)\s+\/s|\bdel\s+\/[sfq]/i,
    reason: 'Принудительное удаление каталогов или файлов Windows',
  },
  {
    re: /\bgit\s+push\b[^\n]*(--force|-f\b|--force-with-lease)/i,
    reason: 'Перезапись истории в удалённом Git-репозитории (--force)',
  },
  {
    re: /\bgit\s+reset\s+--hard\b/i,
    reason: 'Необратимый сброс рабочих изменений (git reset --hard)',
  },
  {
    re: /\bgit\s+clean\s+-[a-z]*f[a-z]*d|\bgit\s+clean\s+-[a-z]*d[a-z]*f/i,
    reason: 'Удаление всех неотслеживаемых файлов и папок (git clean -fd)',
  },
  {
    re: /\bgit\s+remote\s+set-url\b/i,
    reason: 'Изменение URL удалённого репозитория (RepoBoundaryLock)',
  },
  {
    re: /\bgit\s+branch\s+-D\b/,
    reason: 'Принудительное удаление ветки Git (-D)',
  },
  {
    re: /\b(mkfs|format\s+[a-z]:|dd\s+if=|shutdown\b|reboot\b|sudo\s+|chmod\s+777\b)/i,
    reason: 'Системная или привилегированная команда вне безопасной песочницы',
  },
  {
    re: /\b(curl|wget)\b[^|\n]+\|\s*(sh|bash|zsh|pwsh|powershell)\b/i,
    reason: 'Загрузка и немедленное выполнение удалённого скрипта',
  },
];

const BOUNDARY_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\bgit\s+push\b/i,
    reason: 'Публикация коммитов в удалённый репозиторий (RepoBoundaryLock)',
  },
  {
    re: /\b(npm|pnpm|yarn|cargo)\s+publish\b/i,
    reason: 'Публикация пакета во внешний реестр',
  },
];

const AGENT_MUTATING_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\bgit\s+(commit|merge|rebase|checkout|switch|restore|cherry-pick|tag)\b/i,
    reason: 'Изменение состояния Git-репозитория',
  },
  {
    re: /\b(rm|mv|cp|mkdir|touch|rmdir|del|move|copy|ren)\s+/i,
    reason: 'Файловая операция через shell',
  },
  {
    re: /(?:^|[^2])>>?\s*\S/,
    reason: 'Перенаправление вывода в файл',
  },
  {
    re: /\b(npm|pnpm|yarn)\s+(install|i|add|remove|uninstall)\b|\bcargo\s+(add|remove)\b|\bpip\s+install\b/i,
    reason: 'Изменение зависимостей проекта',
  },
];

/**
 * Strips ANSI CSI/OSC escape sequences and normalizes carriage returns for clean PTY output.
 */
export function stripAnsiCodes(input: string): string {
  if (!input) return '';
  return input
    // OSC sequences: ESC ] ... BEL or ESC \
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    // CSI sequences: ESC [ ... final byte
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    // Single-char escapes
    .replace(/\u001b[@-Z\\-_]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '');
}

/**
 * Filters non-interactive PowerShell profile PSReadLine errors (e.g.
 * `Set-PSReadLineOption ... Неверный дескриптор.`) while preserving real stdout/stderr.
 */
export function filterPsReadLineNoise(input: string): string {
  if (!input) return '';
  const cleaned = stripAnsiCodes(input);
  const lines = cleaned.split('\n');
  const out: string[] = [];
  let inPsReadLineBlock = false;
  let sawBlockBody = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(Set-PSReadLineOption|Set-PSReadLineKeyHandler)\s*:/i.test(trimmed)) {
      inPsReadLineBlock = true;
      sawBlockBody = false;
      continue;
    }
    if (inPsReadLineBlock) {
      if (
        /^Line\s*\|/i.test(trimmed) ||
        /^Строка\s*\|/i.test(trimmed) ||
        /^\d+\s*\|/.test(trimmed) ||
        /^\|/.test(trimmed) ||
        /^~\s*~*/.test(trimmed)
      ) {
        sawBlockBody = true;
        continue;
      }
      if (!trimmed) {
        if (sawBlockBody) {
          inPsReadLineBlock = false;
          sawBlockBody = false;
        }
        continue;
      }
      if (
        /PSReadLine/i.test(trimmed) ||
        /неверный дескриптор/i.test(trimmed) ||
        /invalid handle/i.test(trimmed) ||
        /predictionviewstyle/i.test(trimmed) ||
        /console is redirected/i.test(trimmed)
      ) {
        continue;
      }
      inPsReadLineBlock = false;
      sawBlockBody = false;
    }
    if (
      /^(Set-PSReadLineOption|Set-PSReadLineKeyHandler)\b/i.test(trimmed) &&
      (/psreadline/i.test(trimmed) || /predictionviewstyle/i.test(trimmed))
    ) {
      continue;
    }
    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Returns true when shell command output is large enough to be rendered inside
 * a collapsed-by-default accordion block inside the system message.
 */
export function shouldCollapseShellOutput(output: string): boolean {
  const clean = output.trim();
  if (!clean) return false;
  const lineCount = clean.split('\n').length;
  return lineCount > 3 || clean.length > 220;
}

const CATASTROPHIC_OS_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(mkfs|format\s+[a-z]:|dd\s+if=|shutdown\b|reboot\b|chmod\s+777\b)/i,
    reason: 'Системная или привилегированная команда вне безопасной песочницы',
  },
  {
    re: /\b(curl|wget)\b[^|\n]+\|\s*(sh|bash|zsh|pwsh|powershell)\b/i,
    reason: 'Загрузка и немедленное выполнение удалённого скрипта',
  },
  {
    re: /\bgit\s+push\b[^\n]*(--force|-f\b|--force-with-lease)/i,
    reason: 'Перезапись истории в удалённом Git-репозитории (--force)',
  },
  {
    re: /\brm\s+-[a-z]*r[a-z]*f\s+(\/|~|\$HOME|C:\\)/i,
    reason: 'Опасное рекурсивное удаление за пределами проекта',
  },
];

export function isCatastrophicShellCommand(rawCommand: string): { reason: string } | null {
  const normalized = rawCommand.trim();
  for (const rule of CATASTROPHIC_OS_PATTERNS) {
    if (rule.re.test(normalized)) {
      return { reason: rule.reason };
    }
  }
  return null;
}

/**
 * Evaluates whether a shell command should run directly, require explicit user approval
 * (RepoBoundaryLock), or be blocked by the active AgentPolicy / project permissions.
 */
export function assessShellCommand(
  rawCommand: string,
  options: {
    policy: AgentPolicy;
    allowLocalShellTool: boolean;
    localShellToolMode?: LocalShellToolMode;
    source: 'pty' | 'agent';
    permissions?: ProjectAccessPermissions;
  },
): ShellCommandAssessment {
  const normalizedCommand = rawCommand.trim();
  if (!normalizedCommand) {
    return {
      decision: 'block',
      severity: 'amber',
      title: 'Пустая команда',
      reason: 'Введите непустую команду для выполнения.',
      normalizedCommand: '',
    };
  }

  // Hard invariant: deleting remote repositories is NEVER allowed in any mode
  if (isForbiddenRepoDeletionCommand(normalizedCommand)) {
    return {
      decision: 'block',
      severity: 'danger',
      title: 'Удаление репозитория запрещено',
      reason: 'Удаление GitHub/Git-репозиториев жёстко запрещено политикой безопасности mwai.',
      normalizedCommand,
      workaroundHint: 'Удаление репозитория пользователь может выполнить только вручную на сайте хостинга.',
    };
  }

  // Agent calls obey Plan/Watch read-only mode first
  if (options.source === 'agent') {
    if (options.policy === 'plan' || options.policy === 'watch') {
      const modeName = options.policy === 'watch' ? 'Watch (Слежение)' : 'Plan';
      return {
        decision: 'block',
        severity: 'amber',
        title: `Заблокировано политикой ${modeName}`,
        reason: `Режим ${modeName} (только чтение) запрещает выполнение shell-команд агентом.`,
        normalizedCommand,
      };
    }

    const explicitGlobalMode = options.localShellToolMode;

    // Global "Отключено" always blocks agent shell calls — even without GitHub Actions or if project defaults allow/ask
    if (explicitGlobalMode === 'off') {
      return {
        decision: 'block',
        severity: 'amber',
        title: 'Команды shell агента отключены',
        reason:
          'В настройках выбран режим «Отключено» для команд shell агента (даже если в проекте нет GitHub Actions).',
        normalizedCommand,
        workaroundHint:
          'Не вызывай project_run_command и не останавливайся ради ручных проверок посреди задачи. Максимально напиши весь код и иди по плану до конца, а все нужные команды (тесты, сборка, линтер и т. п.) вынеси в итоговый отчёт с пояснением, что и для чего выполнить.',
      };
    }

    // When per-project granular permissions are provided, enforce deny / ask / allow
    if (options.permissions) {
      const perms = options.permissions;
      // Catastrophic system-wide wipes or force-pushes always ask danger confirmation
      for (const rule of CATASTROPHIC_OS_PATTERNS) {
        if (rule.re.test(normalizedCommand)) {
          return {
            decision: 'approval',
            severity: 'danger',
            title: 'RepoBoundaryLock: критически опасная команда',
            reason: rule.reason,
            normalizedCommand,
          };
        }
      }

      const capability = classifyShellCommandCapability(normalizedCommand);
      const level = perms[capability];
      const capLabel = PERMISSION_CAPABILITY_LABELS[capability];

      if (level === 'deny') {
        return {
          decision: 'block',
          severity: 'amber',
          title: `Запрещено правами проекта: ${capLabel}`,
          reason: `Для этого проекта установлен полный запрет на «${capLabel}».`,
          normalizedCommand,
          workaroundHint:
            'Не пытайся выполнить команду повторно — реши задачу иначе: подготовь готовый скрипт (.ps1/.sh/.bat) или пошаговую инструкцию, которую пользователь запустит вручную.',
        };
      }

      if (explicitGlobalMode === 'ask') {
        const isDanger = DANGER_PATTERNS.some((r) => r.re.test(normalizedCommand));
        return {
          decision: 'approval',
          severity: isDanger ? 'danger' : 'amber',
          title: `Подтверждение команды: ${capLabel}`,
          reason: 'В настройках выбран режим «С подтверждением» для команд shell агента.',
          normalizedCommand,
        };
      }

      if (explicitGlobalMode === 'auto') {
        for (const rule of DANGER_PATTERNS) {
          if (rule.re.test(normalizedCommand)) {
            return {
              decision: 'approval',
              severity: 'danger',
              title: 'RepoBoundaryLock: опасная команда',
              reason: rule.reason,
              normalizedCommand,
            };
          }
        }
        for (const rule of BOUNDARY_PATTERNS) {
          if (rule.re.test(normalizedCommand)) {
            return {
              decision: 'approval',
              severity: 'amber',
              title: 'RepoBoundaryLock: внешний выход за пределы проекта',
              reason: rule.reason,
              normalizedCommand,
            };
          }
        }
        return {
          decision: 'allow',
          severity: 'amber',
          title: `Автоматически разрешено (${capLabel})`,
          reason: 'В настройках выбран автоматический режим команд shell внутри проекта.',
          normalizedCommand,
        };
      }

      if (level === 'ask') {
        const isDanger = DANGER_PATTERNS.some((r) => r.re.test(normalizedCommand));
        return {
          decision: 'approval',
          severity: isDanger ? 'danger' : 'amber',
          title: `Требуется разрешение: ${capLabel}`,
          reason: `В настройках проекта для «${capLabel}» выбран режим подтверждения пользователем.`,
          normalizedCommand,
        };
      }

      // level === 'allow' (autonomous execution inside project)
      return {
        decision: 'allow',
        severity: 'amber',
        title: `Разрешено правами проекта (${capLabel})`,
        reason: 'Автономное выполнение разрешено настройками проекта.',
        normalizedCommand,
      };
    }

    if (!options.allowLocalShellTool) {
      return {
        decision: 'block',
        severity: 'amber',
        title: 'Локальный shell отключён',
        reason:
          'В настройках выбран режим «Отключено» для команд shell агента.',
        normalizedCommand,
        workaroundHint:
          'Не вызывай project_run_command: доведи код и шаги плана до конца, а все нужные команды с пояснениями укажи в итоговом отчёте.',
      };
    }

    if (explicitGlobalMode === 'ask') {
      const isDanger = DANGER_PATTERNS.some((r) => r.re.test(normalizedCommand));
      return {
        decision: 'approval',
        severity: isDanger ? 'danger' : 'amber',
        title: 'Подтверждение shell-команды агента',
        reason: 'В настройках выбран режим «С подтверждением» для команд shell агента.',
        normalizedCommand,
      };
    }
  }

  // Dangerous RepoBoundaryLock patterns always require explicit confirmation
  for (const rule of DANGER_PATTERNS) {
    if (rule.re.test(normalizedCommand)) {
      return {
        decision: 'approval',
        severity: 'danger',
        title: 'RepoBoundaryLock: опасная команда',
        reason: rule.reason,
        normalizedCommand,
      };
    }
  }

  // External boundary actions (git push / publish) always ask approval
  for (const rule of BOUNDARY_PATTERNS) {
    if (rule.re.test(normalizedCommand)) {
      return {
        decision: 'approval',
        severity: 'amber',
        title: 'RepoBoundaryLock: внешний выход за пределы проекта',
        reason: rule.reason,
        normalizedCommand,
      };
    }
  }

  // In Agent Auto mode, mutating shell commands ask for approval; Build mode runs them inside project root
  if (options.source === 'agent' && options.policy === 'auto') {
    for (const rule of AGENT_MUTATING_PATTERNS) {
      if (rule.re.test(normalizedCommand)) {
        return {
          decision: 'approval',
          severity: 'amber',
          title: 'Подтверждение shell-команды агента',
          reason: rule.reason,
          normalizedCommand,
        };
      }
    }
  }

  return {
    decision: 'allow',
    severity: 'amber',
    title: 'Команда разрешена',
    reason: 'Выполнение в песочнице корня проекта.',
    normalizedCommand,
  };
}

/**
 * Deterministic preview-mode shell responder so PTY terminal testing in web preview
 * produces realistic project-aware output without a native Rust PTY process.
 */
export function simulatePreviewShellCommand(
  rawCommand: string,
  project: ProjectSession,
): { lines: string[]; clear?: boolean } {
  const cmd = rawCommand.trim();
  const lower = cmd.toLowerCase();

  if (lower === 'clear' || lower === 'cls') {
    return { lines: [], clear: true };
  }
  if (lower === 'pwd') {
    return { lines: [project.rootPath] };
  }
  if (lower === 'whoami') {
    return { lines: ['mwai-preview-user'] };
  }
  if (lower === 'help') {
    return {
      lines: [
        'Доступные команды в веб-превью PTY: git status, git branch, git log, ls, pwd, cat <файл>, cargo check, npm test, echo <текст>, clear.',
        'Опасные команды (например, git push или git reset --hard) открывают баннер подтверждения RepoBoundaryLock.',
      ],
    };
  }
  if (lower === 'ls' || lower === 'dir' || lower.startsWith('ls ')) {
    const names = project.files.map((f) => (f.kind === 'dir' ? `${f.name}/` : f.name));
    return { lines: [names.length > 0 ? names.join('   ') : '(пустая папка)'] };
  }
  if (lower.startsWith('git status')) {
    return {
      lines: [
        `## ${project.gitBranch}...origin/${project.gitBranch}`,
        'working tree clean (превью)',
      ],
    };
  }
  if (lower.startsWith('git branch')) {
    return { lines: [`* ${project.gitBranch}`] };
  }
  if (lower.startsWith('git log')) {
    return {
      lines: [
        `a1b2c3d (HEAD -> ${project.gitBranch}) feat: live PTY terminal & shell approvals`,
        '9f8e7d6 fix: Gemini models discovery & theme engine',
      ],
    };
  }
  if (lower.startsWith('git push')) {
    return {
      lines: [
        `To origin/${project.gitBranch}`,
        `✓ Одобренная отправка ${project.gitBranch} завершена (превью).`,
      ],
    };
  }
  if (lower.startsWith('cargo check')) {
    return {
      lines: [
        '    Checking mwai v0.1.15',
        '    Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.84s',
      ],
    };
  }
  if (lower.startsWith('npm test') || lower.startsWith('cargo test')) {
    return {
      lines: ['✓ Все проверки прошли успешно (0 ошибок)'],
    };
  }
  if (lower.startsWith('echo ')) {
    return { lines: [cmd.slice(5).replace(/^["']|["']$/g, '')] };
  }
  if (lower.startsWith('cat ')) {
    const targetName = cmd.slice(4).trim();
    const flatFind = (nodes: ProjectSession['files']): string | null => {
      for (const node of nodes) {
        if (node.kind === 'file' && (node.path === targetName || node.name === targetName)) {
          return node.content ?? '// содержимое файла не загружено';
        }
        if (node.children) {
          const nested = flatFind(node.children);
          if (nested !== null) return nested;
        }
      }
      return null;
    };
    const found = flatFind(project.files);
    if (found !== null) {
      return { lines: found.split('\n').slice(0, 24) };
    }
    return { lines: [`cat: ${targetName}: файл не найден в дереве проекта`] };
  }

  return { lines: [`✓ Выполнено в ${project.rootPath}: ${cmd}`] };
}
