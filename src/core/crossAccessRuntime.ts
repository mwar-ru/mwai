import type {
  GitServiceKind,
  ProjectFileNode,
  ProjectSession,
  RemoteGitRepoSummary,
} from '../types/mwai';
import type { AgentToolExecutionResult } from './agentLoop';
import {
  filterReposByCrossAccess,
  listAccessibleCrossProjects,
  normalizeCrossAccessConfig,
  normalizeRemoteRepoSlug,
} from './crossAccess';

function flattenProjectFiles(nodes: ProjectFileNode[]): ProjectFileNode[] {
  const out: ProjectFileNode[] = [];
  const visit = (list: ProjectFileNode[]) => {
    for (const n of list) {
      out.push(n);
      if (Array.isArray(n.children) && n.children.length > 0) {
        visit(n.children);
      }
    }
  };
  visit(nodes);
  return out;
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/\\/g, '/')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '(?:.*/)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]');
  return new RegExp(`^${escaped}$`, 'i');
}

export function shouldGlobIncludeDirs(pattern: string, includeDirs?: boolean): boolean {
  if (typeof includeDirs === 'boolean') return includeDirs;
  const norm = pattern.trim().replace(/\\/g, '/');
  if (norm.endsWith('/')) return true;
  const last = norm.split('/').pop() ?? norm;
  if (!last || last === '*' || last === '**') return true;
  return !last.includes('.');
}

export function executeWorkspaceListProjectsTool(params: {
  currentProject: ProjectSession;
  allProjects: ProjectSession[];
}): AgentToolExecutionResult {
  const accessible = listAccessibleCrossProjects(params.currentProject, params.allProjects);
  const cfg = normalizeCrossAccessConfig(params.currentProject.crossAccess);

  const lines: string[] = [
    `Активный проект: ${params.currentProject.name} [id=${params.currentProject.id}] · ветка: ${params.currentProject.gitBranch}${params.currentProject.remoteRepo ? ` · репо: ${params.currentProject.remoteRepo}` : ''}`,
    `Область межпроектного доступа: ${cfg.projectsScope} · режим: ${cfg.projectsMode === 'read_write' ? 'чтение и редактирование' : 'только чтение'} · удалённые репо через токен: ${cfg.remoteReposEnabled ? `${cfg.remoteReposScope} (${cfg.remoteReposMode === 'read_write' ? 'чтение и управление' : 'только чтение'})` : 'отключены'}`,
    '',
  ];

  if (accessible.length === 0) {
    lines.push('Других доступных локальных проектов mwai не найдено.');
  } else {
    lines.push(`Доступные другие проекты (${accessible.length}):`);
    for (const { project: p, effectiveMode } of accessible) {
      lines.push(
        `- ${p.name} [id=${p.id}] · доступ: ${effectiveMode === 'read_write' ? 'read_write' : 'read'} · политика: ${p.policy} · ветка: ${p.gitBranch}${p.remoteRepo ? ` · repo: ${p.remoteRepo}` : ''}${p.rootPath.trim() ? '' : ' · без локальной папки'}`,
      );
    }
  }

  return {
    status: 'ok',
    tool_name: 'workspace_list_projects',
    summary: `Доступно других проектов: ${accessible.length}`,
    output: lines.join('\n'),
  };
}

export function executePreviewCrossProjectTool(params: {
  targetProject: ProjectSession;
  toolName: string;
  args?: Record<string, unknown>;
}): AgentToolExecutionResult {
  const tool = params.toolName.trim();
  const args = params.args ?? {};
  const nodes = flattenProjectFiles(params.targetProject.files ?? []);
  const fileNodes = nodes.filter((n) => n.kind === 'file');

  if (tool === 'project_list_files') {
    const rawSubdir = String(args.path ?? args.relative_path ?? args.dir ?? args.directory ?? '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const hasSubdir = Boolean(rawSubdir && rawSubdir !== '.');
    let scopedNodes = nodes;
    if (hasSubdir) {
      const lowerPrefix = `${rawSubdir.toLowerCase()}/`;
      const exactDir = nodes.find(
        (n) => n.kind === 'dir' && n.path.replace(/\\/g, '/').toLowerCase() === rawSubdir.toLowerCase(),
      );
      scopedNodes = nodes.filter((n) => n.path.replace(/\\/g, '/').toLowerCase().startsWith(lowerPrefix));
      if (!exactDir && scopedNodes.length === 0) {
        return {
          status: 'error',
          tool_name: tool,
          summary: `Каталог «${rawSubdir}» не найден в «${params.targetProject.name}»`,
          output: `Каталог «${rawSubdir}» отсутствует в индексе проекта.`,
        };
      }
      if (exactDir && scopedNodes.length === 0) {
        return {
          status: 'ok',
          tool_name: tool,
          summary: `Каталог «${rawSubdir}» в «${params.targetProject.name}»: пусто`,
          output: `Каталог «${rawSubdir}» существует, но пуст.`,
        };
      }
    }
    const previewLimit = 300;
    const lines = scopedNodes
      .slice(0, previewLimit)
      .map((n) => `${n.kind === 'dir' ? '[dir]' : '[file]'} ${n.path}`);
    if (scopedNodes.length > previewLimit) {
      lines.push(
        `... показаны первые ${previewLimit} из ${scopedNodes.length}; укажите {"path": "подпапка"} для просмотра конкретного каталога.`,
      );
    }
    const out = lines.length > 0 ? lines.join('\n') : '(список файлов пуст)';
    return {
      status: 'ok',
      tool_name: tool,
      summary: hasSubdir
        ? `Каталог «${rawSubdir}» в «${params.targetProject.name}»: ${scopedNodes.length} записей`
        : `Проект «${params.targetProject.name}»: ${scopedNodes.length} записей`,
      output: out,
    };
  }

  if (tool === 'project_glob') {
    const rawPattern = String(args.pattern ?? args.glob ?? '**/*').trim().replace(/\\/g, '/') || '**/*';
    const maxResults = Math.max(1, Math.min(300, Number(args.max_results ?? 100) || 100));
    const includeDirs = typeof args.include_dirs === 'boolean' ? args.include_dirs : undefined;
    const showDirs = shouldGlobIncludeDirs(rawPattern, includeDirs);
    const dirNorm = rawPattern.endsWith('/') ? `${rawPattern}*` : rawPattern;
    const effective = dirNorm.includes('/') || dirNorm.startsWith('**') ? dirNorm : `**/${dirNorm}`;
    const rx = globToRegExp(effective);
    const candidates = showDirs ? nodes : fileNodes;
    const hits = candidates
      .filter((n) => rx.test(n.path.replace(/\\/g, '/')))
      .slice(0, maxResults)
      .map((n) => (n.kind === 'dir' ? `${n.path.replace(/\\/g, '/')}/` : n.path));
    return {
      status: 'ok',
      tool_name: tool,
      summary: `Glob «${rawPattern}» в «${params.targetProject.name}»: найдено ${hits.length}`,
      output: hits.length > 0 ? hits.join('\n') : 'Совпадений не найдено.',
    };
  }

  if (tool === 'project_read_file') {
    const reqPath = String(args.path ?? args.relative_path ?? args.file ?? '').trim();
    if (!reqPath) {
      return {
        status: 'error',
        tool_name: tool,
        summary: 'Не указан параметр path',
        output: 'Передайте {"path": "..."}',
      };
    }
    const cleanPath = reqPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const found = fileNodes.find(
      (f) => f.path.replace(/\\/g, '/') === cleanPath || f.name === cleanPath,
    );
    if (!found) {
      return {
        status: 'error',
        tool_name: tool,
        summary: `Файл ${reqPath} не найден в «${params.targetProject.name}»`,
        output: `Файл ${reqPath} отсутствует в индексе проекта.`,
      };
    }
    const allLines = (found.content ?? '').split(/\r?\n/);
    const offset = Math.max(1, Number(args.offset ?? args.start_line ?? 1) || 1);
    const limit = Math.max(1, Math.min(1000, Number(args.limit ?? args.line_count ?? 250) || 250));
    const slice = allLines.slice(offset - 1, offset - 1 + limit);
    const numbered = slice.map((line, i) => `${offset + i}: ${line}`).join('\n');
    return {
      status: 'ok',
      tool_name: tool,
      summary: `Прочитан ${found.path} в «${params.targetProject.name}» (строки ${offset}–${offset + slice.length - 1} из ${allLines.length})`,
      output: numbered,
    };
  }

  if (tool === 'project_grep' || tool === 'project_search_text') {
    const rawQuery = String(args.pattern ?? args.regex ?? args.query ?? '').trim();
    if (!rawQuery) {
      return {
        status: 'error',
        tool_name: tool,
        summary: 'Не указан поисковый запрос',
        output: 'Передайте pattern/query',
      };
    }
    const maxResults = Math.max(1, Math.min(150, Number(args.max_results ?? 40) || 40));
    let rx: RegExp;
    try {
      rx =
        tool === 'project_grep'
          ? new RegExp(rawQuery, 'i')
          : new RegExp(rawQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    } catch (err) {
      return {
        status: 'error',
        tool_name: tool,
        summary: 'Некорректное регулярное выражение',
        output: err instanceof Error ? err.message : String(err),
      };
    }
    const hits: string[] = [];
    for (const f of fileNodes) {
      if (!f.content) continue;
      const lines = f.content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          hits.push(`${f.path}:${i + 1}: ${lines[i].trimEnd()}`);
          if (hits.length >= maxResults) break;
        }
      }
      if (hits.length >= maxResults) break;
    }
    return {
      status: 'ok',
      tool_name: tool,
      summary: `Поиск в «${params.targetProject.name}»: ${hits.length} совпадений`,
      output: hits.length > 0 ? hits.join('\n') : 'Совпадений не найдено.',
    };
  }

  return {
    status: 'error',
    tool_name: tool,
    summary: `Инструмент ${tool} в веб-предпросмотре поддерживается только в desktop-версии`,
    output: 'Откройте настольную версию mwai для выполнения Git/файловых операций на диске.',
  };
}

function resolveGitApiEndpoint(params: {
  gitService?: GitServiceKind | string;
  gitServiceUrl?: string;
}): { service: 'github' | 'gitlab' | 'gitea'; apiBase: string } {
  const rawUrl = (params.gitServiceUrl ?? '').trim().replace(/\/+$/, '');
  const svcLower = String(params.gitService ?? '').trim().toLowerCase();
  const combined = `${svcLower} ${rawUrl.toLowerCase()}`;

  if (combined.includes('gitlab')) {
    const base =
      !rawUrl || rawUrl === 'https://gitlab.com'
        ? 'https://gitlab.com/api/v4'
        : rawUrl.endsWith('/api/v4')
          ? rawUrl
          : `${rawUrl}/api/v4`;
    return { service: 'gitlab', apiBase: base };
  }

  if (
    svcLower === 'gitea' ||
    combined.includes('gitea') ||
    combined.includes('forgejo') ||
    combined.includes('codeberg.org')
  ) {
    const base = !rawUrl
      ? 'https://codeberg.org/api/v1'
      : rawUrl.endsWith('/api/v1')
        ? rawUrl
        : `${rawUrl}/api/v1`;
    return { service: 'gitea', apiBase: base };
  }

  const ghBase =
    !rawUrl ||
    rawUrl.toLowerCase() === 'https://github.com' ||
    rawUrl.toLowerCase() === 'http://github.com'
      ? 'https://api.github.com'
      : rawUrl.includes('api.github.com') || rawUrl.endsWith('/api/v3')
        ? rawUrl
        : `${rawUrl}/api/v3`;

  return { service: 'github', apiBase: ghBase };
}

function decodeBase64Utf8(rawBase64: string): string {
  const clean = rawBase64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export async function fetchUserRemoteReposApi(params: {
  gitService?: GitServiceKind | string;
  gitServiceUrl?: string;
  gitServiceToken?: string;
  query?: string;
  limit?: number;
}): Promise<RemoteGitRepoSummary[]> {
  const token = (params.gitServiceToken ?? '').trim();
  const limit = Math.max(1, Math.min(100, Number(params.limit ?? 50) || 50));
  const query = (params.query ?? '').trim().toLowerCase();
  const { service, apiBase } = resolveGitApiEndpoint(params);

  if (!token) {
    throw new Error('Токен Git-сервиса не задан. Укажите токен в Настройках → Git-хостинг.');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (service === 'gitlab') {
    headers['PRIVATE-TOKEN'] = token;
  } else if (service === 'gitea') {
    headers.Authorization = `token ${token}`;
  } else {
    headers.Accept = 'application/vnd.github+json';
    headers.Authorization = `Bearer ${token}`;
  }

  const url =
    service === 'gitlab'
      ? `${apiBase}/projects?membership=true&simple=false&order_by=last_activity_at&sort=desc&per_page=${limit}${query ? `&search=${encodeURIComponent(query)}` : ''}`
      : service === 'gitea'
        ? `${apiBase}/user/repos?limit=${limit}`
        : `${apiBase}/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=${limit}`;

  const resp = await fetch(url, { headers });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(
      `Git API (${service}) вернул HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 220)}` : ''}`,
    );
  }
  const data = (await resp.json()) as Array<Record<string, unknown>>;
  const mapped: RemoteGitRepoSummary[] = (Array.isArray(data) ? data : []).map((item) => {
    if (service === 'gitlab') {
      const fullName = String(item.path_with_namespace ?? item.name ?? '');
      const ns = (item.namespace as Record<string, unknown> | undefined)?.full_path;
      return {
        fullName,
        name: String(item.path ?? item.name ?? fullName),
        owner: String(ns ?? fullName.split('/')[0] ?? ''),
        htmlUrl: String(item.web_url ?? ''),
        description: typeof item.description === 'string' ? item.description : undefined,
        isPrivate: String(item.visibility ?? 'private') !== 'public',
        defaultBranch: String(item.default_branch ?? 'main'),
        updatedAt: typeof item.last_activity_at === 'string' ? item.last_activity_at : undefined,
      };
    }

    const ownerObj = item.owner as Record<string, unknown> | undefined;
    const owner = String(ownerObj?.login ?? ownerObj?.username ?? '');
    const name = String(item.name ?? '');
    const fullName = String(item.full_name ?? (owner && name ? `${owner}/${name}` : name));
    return {
      fullName,
      name,
      owner: owner || fullName.split('/')[0] || '',
      htmlUrl: String(item.html_url ?? ''),
      description: typeof item.description === 'string' ? item.description : undefined,
      isPrivate: Boolean(item.private),
      defaultBranch: String(item.default_branch ?? 'main'),
      updatedAt:
        typeof item.updated_at === 'string'
          ? item.updated_at
          : typeof item.pushed_at === 'string'
            ? item.pushed_at
            : undefined,
      language: typeof item.language === 'string' ? item.language : undefined,
    };
  });

  const filtered = query
    ? mapped.filter(
        (r) =>
          r.fullName.toLowerCase().includes(query) ||
          (r.description ?? '').toLowerCase().includes(query),
      )
    : mapped;

  return filtered.slice(0, limit);
}

export async function executeRemoteRepoToolWeb(params: {
  toolName: string;
  args?: Record<string, unknown>;
  currentProject: ProjectSession;
  gitService?: GitServiceKind | string;
  gitServiceUrl?: string;
  gitServiceToken?: string;
}): Promise<AgentToolExecutionResult> {
  const tool = params.toolName.trim();
  const args = params.args ?? {};
  const token = (params.gitServiceToken ?? '').trim();
  const { service, apiBase } = resolveGitApiEndpoint(params);

  const authHeaders = (rawAccept = 'application/vnd.github+json'): Record<string, string> => {
    const h: Record<string, string> = { Accept: rawAccept };
    if (!token) return h;
    if (service === 'gitlab') h['PRIVATE-TOKEN'] = token;
    else if (service === 'gitea') h.Authorization = `token ${token}`;
    else h.Authorization = `Bearer ${token}`;
    return h;
  };

  try {
    if (tool === 'remote_repo_list_user_repos') {
      const repos = await fetchUserRemoteReposApi({
        gitService: params.gitService,
        gitServiceUrl: params.gitServiceUrl,
        gitServiceToken: token,
        query: typeof args.query === 'string' ? args.query : undefined,
        limit: typeof args.limit === 'number' ? args.limit : 50,
      });
      const visible = filterReposByCrossAccess(repos, params.currentProject);
      const body =
        visible.length === 0
          ? 'Доступных репозиториев по текущим настройкам/запросу не найдено.'
          : visible
              .map(
                (r) =>
                  `- ${r.fullName} (${r.isPrivate ? 'private' : 'public'}, ветка: ${r.defaultBranch})${r.language ? ` · ${r.language}` : ''}${r.description ? ` — ${r.description.slice(0, 120)}` : ''}`,
              )
              .join('\n');
      return {
        status: 'ok',
        tool_name: tool,
        summary: `Найдено репозиториев пользователя: ${visible.length}`,
        output: body,
      };
    }

    if (tool === 'remote_repo_search_code') {
      const query = String(args.query ?? args.q ?? '').trim();
      if (!query) {
        return {
          status: 'error',
          tool_name: tool,
          summary: 'Не указан параметр query',
          output: 'Ожидается {"query": "строка поиска", "repo": "owner/repo (опц.)"}',
        };
      }
      if (service !== 'github') {
        return {
          status: 'error',
          tool_name: tool,
          summary: `Поиск по коду в браузерном режиме пока поддерживается только для GitHub (или используйте remote_repo_list_files + remote_repo_read_file)`,
          output: 'Откройте нужные файлы через remote_repo_list_files и remote_repo_read_file.',
        };
      }
      const repoSlug = normalizeRemoteRepoSlug(
        typeof args.repo === 'string' ? args.repo : '',
      );
      const qExpr = repoSlug ? `${query} repo:${repoSlug}` : query;
      const resp = await fetch(
        `${apiBase}/search/code?q=${encodeURIComponent(qExpr)}&per_page=20`,
        {
          headers: authHeaders('application/vnd.github.text-match+json'),
        },
      );
      if (!resp.ok) {
        const err = await resp.text().catch(() => '');
        return {
          status: 'error',
          tool_name: tool,
          summary: `Ошибка поиска кода HTTP ${resp.status}`,
          output: err.slice(0, 600),
        };
      }
      const data = (await resp.json()) as {
        total_count?: number;
        items?: Array<{
          name?: string;
          path?: string;
          repository?: { full_name?: string };
        }>;
      };
      const items = data.items ?? [];
      const out =
        items.length === 0
          ? `Совпадений по «${query}» не найдено.`
          : items
              .map((it) => `- ${it.repository?.full_name ?? repoSlug}: ${it.path ?? it.name}`)
              .join('\n');
      return {
        status: 'ok',
        tool_name: tool,
        summary: `Поиск кода по GitHub: найдено ${items.length} (всего ${data.total_count ?? items.length})`,
        output: out,
      };
    }

    const repoSlug = normalizeRemoteRepoSlug(
      typeof args.repo === 'string' && args.repo.trim()
        ? args.repo
        : params.currentProject.remoteRepo,
    );
    if (!repoSlug) {
      return {
        status: 'error',
        tool_name: tool,
        summary: 'Не указан параметр repo',
        output: 'Ожидается {"repo": "owner/repo", ...}',
      };
    }

    if (tool === 'remote_repo_list_files') {
      const path = String(args.path ?? '').trim().replace(/^\/+|\/+$/g, '');
      const branch = String(args.branch ?? args.ref ?? '').trim();
      const recursive = Boolean(args.recursive);

      if (service === 'gitlab') {
        const url = `${apiBase}/projects/${encodeURIComponent(repoSlug)}/repository/tree?per_page=100${path ? `&path=${encodeURIComponent(path)}` : ''}${branch ? `&ref=${encodeURIComponent(branch)}` : ''}${recursive ? '&recursive=true' : ''}`;
        const resp = await fetch(url, { headers: authHeaders() });
        if (!resp.ok) {
          return {
            status: 'error',
            tool_name: tool,
            summary: `GitLab tree HTTP ${resp.status}`,
            output: (await resp.text().catch(() => '')).slice(0, 600),
          };
        }
        const rows = (await resp.json()) as Array<{ type?: string; path?: string }>;
        return {
          status: 'ok',
          tool_name: tool,
          summary: `${repoSlug}: получено записей ${rows.length}`,
          output: rows
            .slice(0, 200)
            .map((r) => `${r.type === 'tree' ? '[dir]' : '[file]'} ${r.path ?? ''}`)
            .join('\n'),
        };
      }

      if (recursive && service === 'github') {
        let refName = branch;
        if (!refName) {
          const infoResp = await fetch(`${apiBase}/repos/${repoSlug}`, { headers: authHeaders() });
          if (infoResp.ok) {
            const info = (await infoResp.json()) as { default_branch?: string };
            refName = info.default_branch || 'main';
          } else {
            refName = 'main';
          }
        }
        const resp = await fetch(
          `${apiBase}/repos/${repoSlug}/git/trees/${encodeURIComponent(refName)}?recursive=1`,
          { headers: authHeaders() },
        );
        if (!resp.ok) {
          return {
            status: 'error',
            tool_name: tool,
            summary: `GitHub tree HTTP ${resp.status}`,
            output: (await resp.text().catch(() => '')).slice(0, 600),
          };
        }
        const treeData = (await resp.json()) as {
          tree?: Array<{ type?: string; path?: string }>;
        };
        const entries = (treeData.tree ?? []).filter((e) =>
          path ? (e.path ?? '').startsWith(path) : true,
        );
        return {
          status: 'ok',
          tool_name: tool,
          summary: `${repoSlug} (${refName}): записей ${entries.length}`,
          output: entries
            .slice(0, 240)
            .map((e) => `${e.type === 'tree' ? '[dir]' : '[file]'} ${e.path ?? ''}`)
            .join('\n'),
        };
      }

      const encodedPath = path
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/');
      const url = `${apiBase}/repos/${repoSlug}/contents${encodedPath ? `/${encodedPath}` : ''}${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`;
      const resp = await fetch(url, { headers: authHeaders() });
      if (!resp.ok) {
        return {
          status: 'error',
          tool_name: tool,
          summary: `HTTP ${resp.status} при чтении ${repoSlug}/${path}`,
          output: (await resp.text().catch(() => '')).slice(0, 600),
        };
      }
      const data = (await resp.json()) as
        | Array<{ type?: string; path?: string; size?: number }>
        | { type?: string; path?: string; size?: number };
      const items = Array.isArray(data) ? data : [data];
      return {
        status: 'ok',
        tool_name: tool,
        summary: `${repoSlug}/${path || '.'}: ${items.length} записей`,
        output: items
          .slice(0, 220)
          .map(
            (i) =>
              `${i.type === 'dir' ? '[dir]' : '[file]'} ${i.path ?? ''}${typeof i.size === 'number' && i.type !== 'dir' ? ` (${i.size} B)` : ''}`,
          )
          .join('\n'),
      };
    }

    if (tool === 'remote_repo_read_file') {
      const path = String(args.path ?? args.file ?? '').trim().replace(/^\/+/, '');
      if (!path) {
        return {
          status: 'error',
          tool_name: tool,
          summary: 'Не указан параметр path',
          output: 'Ожидается {"repo": "owner/repo", "path": "src/main.ts"}',
        };
      }
      const branch = String(args.branch ?? args.ref ?? '').trim();
      const offset = Math.max(1, Number(args.offset ?? 1) || 1);
      const limit = Math.max(1, Math.min(800, Number(args.limit ?? 250) || 250));

      let rawContent = '';
      if (service === 'gitlab') {
        const refParam = branch || 'HEAD';
        const url = `${apiBase}/projects/${encodeURIComponent(repoSlug)}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(refParam)}`;
        const resp = await fetch(url, { headers: authHeaders('text/plain') });
        if (!resp.ok) {
          return {
            status: 'error',
            tool_name: tool,
            summary: `GitLab read_file HTTP ${resp.status}`,
            output: (await resp.text().catch(() => '')).slice(0, 600),
          };
        }
        rawContent = await resp.text();
      } else {
        const encodedPath = path
          .split('/')
          .filter(Boolean)
          .map(encodeURIComponent)
          .join('/');
        const url = `${apiBase}/repos/${repoSlug}/contents/${encodedPath}${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`;
        const resp = await fetch(url, { headers: authHeaders() });
        if (!resp.ok) {
          return {
            status: 'error',
            tool_name: tool,
            summary: `HTTP ${resp.status} при чтении ${repoSlug}:${path}`,
            output: (await resp.text().catch(() => '')).slice(0, 600),
          };
        }
        const json = (await resp.json()) as {
          content?: string;
          encoding?: string;
          download_url?: string;
        };
        if (json.content && json.encoding === 'base64') {
          rawContent = decodeBase64Utf8(json.content);
        } else if (json.download_url) {
          const rawResp = await fetch(json.download_url);
          rawContent = await rawResp.text();
        } else {
          return {
            status: 'error',
            tool_name: tool,
            summary: `Не удалось декодировать файл ${path}`,
            output: 'API не вернул содержимое файла (возможно, это директория или слишком большой бинарный файл).',
          };
        }
      }

      const lines = rawContent.split(/\r?\n/);
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      const numbered = slice.map((l, idx) => `${offset + idx}: ${l}`).join('\n');
      return {
        status: 'ok',
        tool_name: tool,
        summary: `Прочитан ${repoSlug}:${path} (строки ${offset}–${offset + slice.length - 1} из ${lines.length})`,
        output: numbered,
      };
    }

    return {
      status: 'error',
      tool_name: tool,
      summary: `Неизвестный remote_repo инструмент: ${tool}`,
      output: 'Используйте remote_repo_list_user_repos, remote_repo_list_files, remote_repo_read_file или remote_repo_search_code.',
    };
  } catch (err) {
    return {
      status: 'error',
      tool_name: tool,
      summary: `Ошибка remote_repo (${tool})`,
      output: err instanceof Error ? err.message : String(err),
    };
  }
}
