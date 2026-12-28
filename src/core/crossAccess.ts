import type {
  CrossAccessMode,
  CrossProjectAccessConfig,
  CrossProjectScope,
  ProjectSession,
  RemoteGitRepoSummary,
} from '../types/mwai';
import { normalizeRemoteRepoInput } from './watchKnowledge';

export function normalizeRemoteRepoSlug(raw?: string | null): string {
  return normalizeRemoteRepoInput(raw ?? '').trim();
}

export function normalizeRemoteRepoKey(raw?: string | null): string {
  return normalizeRemoteRepoSlug(raw).toLowerCase();
}

export function createDefaultCrossAccessConfig(): CrossProjectAccessConfig {
  return {
    isManagerMode: false,
    projectsScope: 'all',
    allowedProjectIds: [],
    projectsMode: 'read',
    remoteReposEnabled: true,
    remoteReposScope: 'all',
    allowedRemoteRepos: [],
    remoteReposMode: 'read',
  };
}

export function createProjectManagerCrossAccessConfig(
  overrides?: Partial<CrossProjectAccessConfig> | null,
): CrossProjectAccessConfig {
  return normalizeCrossAccessConfig({
    isManagerMode: true,
    projectsScope: 'all',
    projectsMode: 'read',
    remoteReposEnabled: true,
    remoteReposScope: 'all',
    remoteReposMode: 'read',
    ...(overrides ?? {}),
  });
}

function sanitizeProjectScope(raw: unknown, fallback: CrossProjectScope): CrossProjectScope {
  return raw === 'none' || raw === 'selected' || raw === 'all' ? raw : fallback;
}

function sanitizeAccessMode(raw: unknown, fallback: CrossAccessMode): CrossAccessMode {
  return raw === 'read' || raw === 'read_write' ? raw : fallback;
}

export function normalizeCrossAccessConfig(
  raw?: Partial<CrossProjectAccessConfig> | null,
): CrossProjectAccessConfig {
  const base = createDefaultCrossAccessConfig();
  if (!raw || typeof raw !== 'object') return base;

  const allowedProjectIds = Array.isArray(raw.allowedProjectIds)
    ? Array.from(
        new Set(
          raw.allowedProjectIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter(Boolean),
        ),
      )
    : [];

  const allowedRemoteRepos = Array.isArray(raw.allowedRemoteRepos)
    ? Array.from(
        new Map(
          raw.allowedRemoteRepos
            .map((r) => normalizeRemoteRepoSlug(typeof r === 'string' ? r : ''))
            .filter(Boolean)
            .map((slug) => [slug.toLowerCase(), slug]),
        ).values(),
      )
    : [];

  return {
    isManagerMode: Boolean(raw.isManagerMode),
    projectsScope: sanitizeProjectScope(raw.projectsScope, base.projectsScope),
    allowedProjectIds,
    projectsMode: sanitizeAccessMode(raw.projectsMode, base.projectsMode),
    remoteReposEnabled:
      typeof raw.remoteReposEnabled === 'boolean'
        ? raw.remoteReposEnabled
        : base.remoteReposEnabled,
    remoteReposScope: raw.remoteReposScope === 'selected' ? 'selected' : 'all',
    allowedRemoteRepos,
    remoteReposMode: sanitizeAccessMode(raw.remoteReposMode, base.remoteReposMode),
  };
}

export function isCrossProjectManagerMode(
  raw?: Partial<CrossProjectAccessConfig> | null,
): boolean {
  const cfg = normalizeCrossAccessConfig(raw);
  return (
    Boolean(cfg.isManagerMode) ||
    cfg.projectsMode === 'read_write' ||
    cfg.remoteReposMode === 'read_write'
  );
}

export interface AccessibleCrossProjectInfo {
  project: ProjectSession;
  effectiveMode: CrossAccessMode;
}

export function listAccessibleCrossProjects(
  currentProject: Pick<ProjectSession, 'id' | 'policy' | 'crossAccess'>,
  allProjects: ProjectSession[],
): AccessibleCrossProjectInfo[] {
  const cfg = normalizeCrossAccessConfig(currentProject.crossAccess);
  if (cfg.projectsScope === 'none') return [];

  const allowedSet = new Set(cfg.allowedProjectIds ?? []);
  const isReadOnlyPolicy = currentProject.policy === 'plan' || currentProject.policy === 'watch';
  const effectiveMode: CrossAccessMode =
    !isReadOnlyPolicy && cfg.projectsMode === 'read_write' ? 'read_write' : 'read';

  return allProjects
    .filter((p) => p.id !== currentProject.id)
    .filter((p) => cfg.projectsScope === 'all' || allowedSet.has(p.id))
    .map((project) => ({ project, effectiveMode }));
}

export interface ResolvedTargetProject {
  targetProject: ProjectSession | null;
  isCrossProject: boolean;
  requestedRef: string | null;
  error?: string;
}

export function resolveTargetProjectFromArgs(params: {
  args?: Record<string, unknown>;
  currentProject: ProjectSession;
  allProjects: ProjectSession[];
}): ResolvedTargetProject {
  const args = params.args ?? {};
  const rawRef = [
    args.project,
    args.project_id,
    args.projectId,
    args.project_name,
    args.projectName,
  ].find((v) => typeof v === 'string' && v.trim().length > 0);

  if (typeof rawRef !== 'string' || !rawRef.trim()) {
    return {
      targetProject: params.currentProject,
      isCrossProject: false,
      requestedRef: null,
    };
  }

  const ref = rawRef.trim();
  const refLower = ref.toLowerCase();
  const refSlug = normalizeRemoteRepoKey(ref);

  const byId = params.allProjects.find((p) => p.id === ref);
  if (byId) {
    return {
      targetProject: byId,
      isCrossProject: byId.id !== params.currentProject.id,
      requestedRef: ref,
    };
  }

  const byExactName = params.allProjects.find((p) => p.name.trim().toLowerCase() === refLower);
  if (byExactName) {
    return {
      targetProject: byExactName,
      isCrossProject: byExactName.id !== params.currentProject.id,
      requestedRef: ref,
    };
  }

  if (refSlug) {
    const byRepo = params.allProjects.find(
      (p) => normalizeRemoteRepoKey(p.remoteRepo) === refSlug,
    );
    if (byRepo) {
      return {
        targetProject: byRepo,
        isCrossProject: byRepo.id !== params.currentProject.id,
        requestedRef: ref,
      };
    }
  }

  const partialMatches = params.allProjects.filter((p) =>
    p.name.trim().toLowerCase().includes(refLower),
  );
  if (partialMatches.length === 1) {
    const matched = partialMatches[0];
    return {
      targetProject: matched,
      isCrossProject: matched.id !== params.currentProject.id,
      requestedRef: ref,
    };
  }

  return {
    targetProject: null,
    isCrossProject: true,
    requestedRef: ref,
    error:
      partialMatches.length > 1
        ? `Найдено несколько проектов по запросу «${ref}» (${partialMatches.map((p) => p.name).join(', ')}). Уточните id или точное имя через workspace_list_projects.`
        : `Проект «${ref}» не найден в списке проектов mwai. Вызовите workspace_list_projects для точного имени или remote_repo_* для чтения репозитория по Git-токену.`,
  };
}

const READ_ONLY_LOCAL_PROJECT_TOOLS = new Set([
  'workspace_list_projects',
  'project_list_files',
  'project_glob',
  'project_read_file',
  'project_read_document',
  'project_grep',
  'project_search_text',
  'git_status',
  'git_diff',
  'git_log',
  'git_repo_stats',
]);

export function isCrossProjectToolMutating(
  toolName: string,
  args?: Record<string, unknown>,
): boolean {
  const tool = toolName.trim();
  if (READ_ONLY_LOCAL_PROJECT_TOOLS.has(tool)) return false;
  if (tool === 'git_branch' || tool === 'git_remote') {
    const action = String(args?.action ?? 'list').trim().toLowerCase();
    return action !== 'list';
  }
  return true;
}

export interface CrossAccessEvaluation {
  allowed: boolean;
  isCrossProject: boolean;
  readOnlyEnforced: boolean;
  reason?: string;
}

export function evaluateCrossProjectToolAccess(params: {
  currentProject: Pick<ProjectSession, 'id' | 'name' | 'policy' | 'crossAccess'>;
  targetProject: Pick<ProjectSession, 'id' | 'name'>;
  toolName: string;
  args?: Record<string, unknown>;
}): CrossAccessEvaluation {
  if (params.targetProject.id === params.currentProject.id) {
    const readOnlyPolicy =
      params.currentProject.policy === 'plan' || params.currentProject.policy === 'watch';
    return {
      allowed: true,
      isCrossProject: false,
      readOnlyEnforced: readOnlyPolicy,
    };
  }

  const cfg = normalizeCrossAccessConfig(params.currentProject.crossAccess);
  if (cfg.projectsScope === 'none') {
    return {
      allowed: false,
      isCrossProject: true,
      readOnlyEnforced: true,
      reason: `Доступ к другим проектам отключён в настройках проекта «${params.currentProject.name}».`,
    };
  }

  if (cfg.projectsScope === 'selected') {
    const allowedIds = new Set(cfg.allowedProjectIds ?? []);
    if (!allowedIds.has(params.targetProject.id)) {
      return {
        allowed: false,
        isCrossProject: true,
        readOnlyEnforced: true,
        reason: `Проект «${params.targetProject.name}» не включён в список разрешённых проектов в настройках «${params.currentProject.name}».`,
      };
    }
  }

  const isReadOnlyPolicy =
    params.currentProject.policy === 'plan' || params.currentProject.policy === 'watch';
  const mutating = isCrossProjectToolMutating(params.toolName, params.args);

  if (mutating) {
    if (isReadOnlyPolicy) {
      return {
        allowed: false,
        isCrossProject: true,
        readOnlyEnforced: true,
        reason: `Режим ${params.currentProject.policy} (только чтение) запрещает изменять проект «${params.targetProject.name}».`,
      };
    }
    if (cfg.projectsMode !== 'read_write') {
      return {
        allowed: false,
        isCrossProject: true,
        readOnlyEnforced: true,
        reason: `По умолчанию другие проекты открыты ТОЛЬКО ДЛЯ ЧТЕНИЯ (независимо от режима ${params.currentProject.policy}). Чтобы редактировать проект «${params.targetProject.name}», включите право «Чтение и редактирование» в Настройках проекта → Межпроектный доступ.`,
      };
    }
  }

  return {
    allowed: true,
    isCrossProject: true,
    readOnlyEnforced: isReadOnlyPolicy || cfg.projectsMode !== 'read_write',
  };
}

const GITHUB_MANAGE_READ_ACTIONS_SET = new Set([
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

export function evaluateRemoteRepoAccess(params: {
  currentProject: Pick<ProjectSession, 'name' | 'policy' | 'remoteRepo' | 'crossAccess'>;
  requestedRepo?: string | null;
  toolName: string;
  args?: Record<string, unknown>;
}): {
  allowed: boolean;
  isCrossRepo: boolean;
  readOnlyEnforced: boolean;
  reason?: string;
} {
  const cfg = normalizeCrossAccessConfig(params.currentProject.crossAccess);
  const currentSlug = normalizeRemoteRepoKey(params.currentProject.remoteRepo);
  const targetSlug = normalizeRemoteRepoKey(params.requestedRepo);
  const tool = params.toolName.trim();
  const action = String(params.args?.action ?? 'repo_info').trim().toLowerCase();
  const isReadOnlyPolicy =
    params.currentProject.policy === 'plan' || params.currentProject.policy === 'watch';

  // Active project's own repository: always allowed by standard project permissions.
  if (targetSlug && currentSlug && targetSlug === currentSlug) {
    return {
      allowed: true,
      isCrossRepo: false,
      readOnlyEnforced: isReadOnlyPolicy || cfg.remoteReposMode !== 'read_write',
    };
  }

  // Creating a repository for the current project when no remoteRepo is bound yet: handled by project permissions.
  if (tool === 'github_repo_create' && !currentSlug && !targetSlug) {
    return {
      allowed: true,
      isCrossRepo: false,
      readOnlyEnforced: isReadOnlyPolicy,
    };
  }

  const isListingToolWithoutRepo =
    tool === 'remote_repo_list_user_repos' ||
    (tool === 'github_repo_manage' && action === 'list_user_repos') ||
    (tool === 'remote_repo_search_code' && !targetSlug);

  // If no remote repo specified on active-repo tools (e.g. git_ci_status without repo arg) and project has own remoteRepo
  if (!targetSlug && !isListingToolWithoutRepo) {
    if (
      tool === 'git_ci_status' ||
      tool === 'git_ci_wait' ||
      tool === 'git_ci_rerun_failed' ||
      tool === 'github_repo_find' ||
      tool === 'github_repo_manage' ||
      tool === 'git_push'
    ) {
      return {
        allowed: true,
        isCrossRepo: false,
        readOnlyEnforced: isReadOnlyPolicy,
      };
    }
  }

  if (!cfg.remoteReposEnabled) {
    return {
      allowed: false,
      isCrossRepo: true,
      readOnlyEnforced: true,
      reason: `Доступ к другим удалённым репозиториям через токен отключён в настройках проекта «${params.currentProject.name}».`,
    };
  }

  if (targetSlug && cfg.remoteReposScope === 'selected') {
    const allowedRepos = new Set(
      (cfg.allowedRemoteRepos ?? []).map((r) => normalizeRemoteRepoKey(r)).filter(Boolean),
    );
    if (currentSlug) allowedRepos.add(currentSlug);
    if (!allowedRepos.has(targetSlug)) {
      return {
        allowed: false,
        isCrossRepo: true,
        readOnlyEnforced: true,
        reason: `Репозиторий «${params.requestedRepo}» не входит в список разрешённых репозиториев в настройках проекта «${params.currentProject.name}».`,
      };
    }
  }

  const isReadTool =
    tool === 'remote_repo_list_user_repos' ||
    tool === 'remote_repo_list_files' ||
    tool === 'remote_repo_read_file' ||
    tool === 'remote_repo_search_code' ||
    tool === 'github_repo_find' ||
    tool === 'git_ci_status' ||
    tool === 'git_ci_wait' ||
    (tool === 'github_repo_manage' && GITHUB_MANAGE_READ_ACTIONS_SET.has(action));

  if (!isReadTool) {
    if (isReadOnlyPolicy) {
      return {
        allowed: false,
        isCrossRepo: true,
        readOnlyEnforced: true,
        reason: `Режим ${params.currentProject.policy} (только чтение) запрещает изменять сторонние репозитории.`,
      };
    }
    if (cfg.remoteReposMode !== 'read_write') {
      return {
        allowed: false,
        isCrossRepo: true,
        readOnlyEnforced: true,
        reason: `По умолчанию сторонние репозитории через токен открыты ТОЛЬКО ДЛЯ ЧТЕНИЯ (независимо от режима ${params.currentProject.policy}). Чтобы управлять чужим репозиторием (${params.requestedRepo || tool}), включите «Чтение и управление» в Настройках проекта.`,
      };
    }
  }

  return {
    allowed: true,
    isCrossRepo: true,
    readOnlyEnforced: isReadOnlyPolicy || cfg.remoteReposMode !== 'read_write',
  };
}

export function filterReposByCrossAccess(
  repos: RemoteGitRepoSummary[],
  project: Pick<ProjectSession, 'remoteRepo' | 'crossAccess'>,
): RemoteGitRepoSummary[] {
  const cfg = normalizeCrossAccessConfig(project.crossAccess);
  if (!cfg.remoteReposEnabled) return [];
  if (cfg.remoteReposScope === 'all') return repos;
  const allowed = new Set(
    (cfg.allowedRemoteRepos ?? []).map((r) => normalizeRemoteRepoKey(r)).filter(Boolean),
  );
  const own = normalizeRemoteRepoKey(project.remoteRepo);
  if (own) allowed.add(own);
  return repos.filter((r) => allowed.has(normalizeRemoteRepoKey(r.fullName)));
}

export function formatCrossAccessForPrompt(params: {
  currentProject: ProjectSession;
  allProjects: ProjectSession[];
  gitTokenConfigured?: boolean;
}): string {
  const cfg = normalizeCrossAccessConfig(params.currentProject.crossAccess);
  const accessible = listAccessibleCrossProjects(params.currentProject, params.allProjects);
  const lines: string[] = [];

  const isManager = isCrossProjectManagerMode(cfg);
  const isReadOnlyPolicy =
    params.currentProject.policy === 'plan' || params.currentProject.policy === 'watch';

  lines.push(
    `Межпроектный доступ и удалённые репозитории${isManager ? ' (режим Менеджера проектов)' : ''}:`,
  );

  if (cfg.projectsScope === 'none' || accessible.length === 0) {
    lines.push(
      cfg.projectsScope === 'none'
        ? '- Локальные проекты mwai: доступ к другим проектам отключён (только активный проект).'
        : '- Локальные проекты mwai: других доступных проектов пока нет.',
    );
  } else {
    const modeLabel =
      !isReadOnlyPolicy && cfg.projectsMode === 'read_write'
        ? 'ЧТЕНИЕ И РЕДАКТИРОВАНИЕ (по настройке проекта)'
        : 'ТОЛЬКО ЧТЕНИЕ (по умолчанию, независимо от Auto/Build)';
    lines.push(
      `- Доступ к другим локальным проектам mwai (${accessible.length} шт.): ${modeLabel}.`,
    );
    lines.push(
      `- Чтобы прочитать/найти файлы другого проекта, передай {"project": "<имя или id>"} в project_list_files / project_read_file / project_grep / project_glob / project_search_text / git_status / git_log / git_diff или вызови workspace_list_projects.`,
    );
    const previewList = accessible
      .slice(0, 18)
      .map(
        ({ project: p }) =>
          `«${p.name}»${p.remoteRepo ? ` (${p.remoteRepo})` : ''}`,
      )
      .join(', ');
    lines.push(
      `- Доступные проекты: ${previewList}${accessible.length > 18 ? ` и ещё ${accessible.length - 18}` : ''}.`,
    );
  }

  if (cfg.remoteReposEnabled) {
    const repoModeLabel =
      !isReadOnlyPolicy && cfg.remoteReposMode === 'read_write'
        ? 'чтение и управление (без удаления репо)'
        : 'ТОЛЬКО ЧТЕНИЕ (независимо от Auto/Build)';
    const scopeLabel =
      cfg.remoteReposScope === 'selected'
        ? `выбранные (${(cfg.allowedRemoteRepos ?? []).join(', ') || 'пока не выбраны'})`
        : 'все репозитории аккаунта по Git-токену';
    lines.push(
      `- Удалённые репозитории через Git-токен (${scopeLabel}): ${repoModeLabel}${params.gitTokenConfigured ? '' : ' [токен Git не задан — возможны только публичные репо]'}.`,
    );
    lines.push(
      `- Если нужного проекта нет в локальном списке mwai — НЕ используй web_search вместо кода, а изучай напрямую через токен инструментами remote_repo_list_user_repos, remote_repo_list_files, remote_repo_read_file, remote_repo_search_code.`,
    );
  } else {
    lines.push('- Удалённые репозитории вне активного проекта через токен: отключены.');
  }

  return lines.join('\n');
}
