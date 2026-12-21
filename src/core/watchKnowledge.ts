import type {
  AgentPolicy,
  ProjectSession,
  ProjectTaskPlan,
  ProjectWatchConfig,
  ProjectWatchState,
} from '../types/mwai';

export const DEFAULT_WATCH_KNOWLEDGE_FOLDER = '<AppData>/mwai/projects-knowledge';

export const DEFAULT_WATCH_DIGEST_TEMPLATE = `# {{project_name}} — Сводка наблюдения (Watch)

- **Обновлено:** {{updated_at}}
- **Репозиторий:** {{remote_repo}}
- **Локальная папка:** {{root_path}}
- **Ветка:** {{branch}}
- **Статус CI:** {{ci_status}}

## Архитектура и ключевые факты
{{overview}}

## Последние изменения (Git / Файлы / Релизы)
{{recent_changes}}

## Риски, сбои CI и открытые вопросы
{{alerts}}

## Текущий план
{{plan_summary}}
`;

export function createDefaultWatchConfig(): ProjectWatchConfig {
  return {
    enabled: false,
    intervalSec: 60,
    watchCi: true,
    watchGit: true,
    watchFiles: true,
    autoUpdateDigest: true,
    customFocus: '',
  };
}

export function createDefaultWatchState(): ProjectWatchState {
  return {
    running: false,
    checkCount: 0,
    lastError: null,
  };
}

export function isReadOnlyAgentPolicy(policy: AgentPolicy): boolean {
  return policy === 'plan' || policy === 'watch';
}

export function sanitizeProjectSlug(nameOrId: string): string {
  const cleaned = nameOrId
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'project';
}

/**
 * Normalizes a remote repository input (GitHub/GitLab/Gitea/Bitbucket URL or `owner/repo`)
 * into a clean `owner/repo` slug when possible, or trims the raw URL.
 */
export function normalizeRemoteRepoInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // https://github.com/owner/repo(.git) -> owner/repo
  const httpsMatch = trimmed.match(
    /^https?:\/\/[^/]+\/([^/\s]+\/[^/\s#?]+?)(?:\.git)?(?:\/.*)?$/i,
  );
  if (httpsMatch) return httpsMatch[1];
  // git@github.com:owner/repo.git -> owner/repo
  const sshMatch = trimmed.match(/^[^@\s]+@[^:\s]+:([^/\s]+\/[^/\s#?]+?)(?:\.git)?$/i);
  if (sshMatch) return sshMatch[1];
  return trimmed.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
}

export function formatPlanMarkdown(projectName: string, plan: ProjectTaskPlan | null | undefined): string {
  if (!plan) {
    return `# План проекта ${projectName}\n\n_Активный план пока не создан._\n`;
  }
  const lines: string[] = [
    `# ${plan.title || `План: ${projectName}`}`,
    '',
    `- **Цель:** ${plan.goal || '—'}`,
    `- **Обновлён:** ${plan.updatedAt}`,
    '',
    '## Шаги',
  ];
  for (const step of plan.steps) {
    const box =
      step.status === 'done'
        ? '[x]'
        : step.status === 'in_progress'
          ? '[-]'
          : step.status === 'blocked'
            ? '[!]'
            : '[ ]';
    const note = step.aiNote ? ` — _${step.aiNote}_` : '';
    lines.push(`- ${box} **${step.id}**: ${step.title} (\`${step.status}\`)${note}`);
  }
  if (plan.comments.length > 0) {
    lines.push('', '## Комментарии');
    for (const c of plan.comments) {
      const who = c.author === 'ai' ? 'ИИ' : 'Пользователь';
      const stepRef = c.stepId ? ` [${c.stepId}]` : '';
      lines.push(`- **${who}**${stepRef} (${c.createdAt}): ${c.text}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function renderWatchDigestMarkdown(params: {
  template?: string;
  project: Pick<ProjectSession, 'name' | 'rootPath' | 'remoteRepo' | 'gitBranch' | 'plan'>;
  updatedAt?: string;
  ciStatus?: string;
  overview?: string;
  recentChanges?: string;
  alerts?: string;
}): string {
  const tpl = params.template?.trim() || DEFAULT_WATCH_DIGEST_TEMPLATE;
  const plan = params.project.plan;
  const planSummary = plan
    ? `${plan.title} (${plan.steps.filter((s) => s.status === 'done').length}/${plan.steps.length} шагов выполнено)`
    : 'План не задан';

  const vars: Record<string, string> = {
    project_name: params.project.name || 'Проект',
    updated_at: params.updatedAt || new Date().toISOString(),
    remote_repo: params.project.remoteRepo?.trim() || 'не указан',
    root_path: params.project.rootPath?.trim() || '(только удалённый репозиторий)',
    branch: params.project.gitBranch || 'main',
    ci_status: params.ciStatus?.trim() || 'нет данных',
    overview: params.overview?.trim() || 'Проект подключён в режиме слежения (только чтение).',
    recent_changes: params.recentChanges?.trim() || 'Изменений пока не зафиксировано.',
    alerts: params.alerts?.trim() || 'Критических сбоев не обнаружено.',
    plan_summary: planSummary,
  };

  return tpl.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, key: string) => {
    return vars[key.toLowerCase()] ?? '';
  });
}

export const WATCH_KNOWLEDGE_STORAGE_KEY = 'mwai_watch_knowledge_docs_v1';

export interface KnowledgeDocEntry {
  projectSlug: string;
  relativeFile: string;
  content: string;
  updatedAt: string;
}

export function saveKnowledgeDocLocalMirror(
  projectSlug: string,
  relativeFile: string,
  content: string,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(WATCH_KNOWLEDGE_STORAGE_KEY);
    const map: Record<string, KnowledgeDocEntry> = raw ? JSON.parse(raw) : {};
    const key = `${projectSlug}/${relativeFile}`;
    map[key] = {
      projectSlug,
      relativeFile,
      content,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(WATCH_KNOWLEDGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function readKnowledgeDocLocalMirror(
  projectSlug: string,
  relativeFile: string,
): KnowledgeDocEntry | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(WATCH_KNOWLEDGE_STORAGE_KEY);
    if (!raw) return null;
    const map: Record<string, KnowledgeDocEntry> = JSON.parse(raw);
    return map[`${projectSlug}/${relativeFile}`] ?? null;
  } catch {
    return null;
  }
}
