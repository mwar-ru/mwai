import type { ChatSession, ProjectFileNode, ProjectSession } from '../types/mwai';

export type SearchZone = 'feed' | 'files' | 'sidebar';

export interface ContextualSearchZoneInput {
  sidebarMobileOpen: boolean;
  filesVisible: boolean;
  sidebarVisible: boolean;
  activeElementZone: SearchZone | null;
  lastPointerZone: SearchZone | null;
}

/**
 * Resolves which searchable surface should respond to Ctrl+F or the single top-bar search button.
 * Priority: mobile drawer -> currently focused DOM element -> last interacted visible zone -> feed.
 */
export function resolveContextualSearchZone(input: ContextualSearchZoneInput): SearchZone {
  if (input.sidebarMobileOpen) return 'sidebar';

  if (input.activeElementZone === 'files' && input.filesVisible) return 'files';
  if (input.activeElementZone === 'sidebar' && input.sidebarVisible) return 'sidebar';
  if (input.activeElementZone === 'feed') return 'feed';

  if (input.lastPointerZone === 'files' && input.filesVisible) return 'files';
  if (input.lastPointerZone === 'sidebar' && input.sidebarVisible) return 'sidebar';

  return 'feed';
}

export function getSearchZoneLabel(zone: SearchZone, desktop: boolean): string {
  const hint = desktop ? ' (Ctrl+F)' : '';
  if (zone === 'files') return `Поиск по файлам${hint}`;
  if (zone === 'sidebar') return `Поиск по чатам и проектам${hint}`;
  return `Поиск по сообщениям${hint}`;
}

/**
 * Recursively filters a project file tree by case-insensitive substring match against
 * file/folder names and relative paths while keeping matching parent directories intact.
 */
export function filterProjectFileTree(
  nodes: ProjectFileNode[],
  rawQuery: string,
): { nodes: ProjectFileNode[]; matchCount: number } {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return { nodes, matchCount: 0 };
  }

  let matchCount = 0;

  const visit = (list: ProjectFileNode[]): ProjectFileNode[] => {
    const out: ProjectFileNode[] = [];
    for (const node of list) {
      const nameMatch = node.name.toLowerCase().includes(q);
      const pathMatch = node.path.toLowerCase().includes(q);

      if (node.kind === 'dir') {
        const filteredChildren = node.children ? visit(node.children) : [];
        if (nameMatch || pathMatch || filteredChildren.length > 0) {
          if (nameMatch || pathMatch) {
            matchCount += 1;
          }
          out.push({
            ...node,
            // If folder name/path itself matched with no narrower child match, keep all children visible
            children: filteredChildren.length > 0 ? filteredChildren : nameMatch || pathMatch ? node.children : [],
          });
        }
      } else if (nameMatch || pathMatch) {
        matchCount += 1;
        out.push(node);
      }
    }
    return out;
  };

  return { nodes: visit(nodes), matchCount };
}

export function filterChatsByQuery(chats: ChatSession[], rawQuery: string): ChatSession[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return chats;
  return chats.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      (c.systemPrompt ? c.systemPrompt.toLowerCase().includes(q) : false),
  );
}

export function filterProjectsByQuery(
  projects: ProjectSession[],
  rawQuery: string,
): ProjectSession[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return projects;
  return projects.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.gitBranch ? p.gitBranch.toLowerCase().includes(q) : false) ||
      (p.remoteRepo ? p.remoteRepo.toLowerCase().includes(q) : false) ||
      (p.rootPath ? p.rootPath.toLowerCase().includes(q) : false),
  );
}

/**
 * Reads the closest `[data-search-zone]` attribute from a DOM event target or focused element.
 */
export function extractSearchZoneFromElement(target: EventTarget | null): SearchZone | null {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  const host = (target as Element).closest('[data-search-zone]');
  const val = host?.getAttribute('data-search-zone');
  if (val === 'feed' || val === 'files' || val === 'sidebar') return val;
  return null;
}
