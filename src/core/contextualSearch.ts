import type { ChatSession, ProjectFileNode, ProjectSession } from '../types/mwai';

export type SearchZone = 'feed' | 'files' | 'terminal' | 'preview' | 'git' | 'sidebar';

export interface ContextualSearchZoneInput {
  sidebarMobileOpen: boolean;
  filesVisible: boolean;
  terminalVisible?: boolean;
  previewVisible?: boolean;
  gitVisible?: boolean;
  sidebarVisible: boolean;
  activeElementZone: SearchZone | null;
  lastPointerZone: SearchZone | null;
  pointerNewerThanFocus?: boolean;
}

/**
 * Resolves which searchable surface should respond to Ctrl+F or the single top-bar search button.
 * Priority: mobile drawer -> currently focused DOM element (unless a newer pointer click targeted another visible zone) -> last interacted visible zone -> feed.
 */
export function resolveContextualSearchZone(input: ContextualSearchZoneInput): SearchZone {
  if (input.sidebarMobileOpen) return 'sidebar';

  const isZoneVisible = (zone: SearchZone | null): boolean => {
    if (!zone) return false;
    if (zone === 'feed') return true;
    if (zone === 'files') return input.filesVisible;
    if (zone === 'terminal') return Boolean(input.terminalVisible);
    if (zone === 'preview') return Boolean(input.previewVisible);
    if (zone === 'git') return Boolean(input.gitVisible);
    if (zone === 'sidebar') return input.sidebarVisible;
    return false;
  };

  if (
    !input.pointerNewerThanFocus &&
    input.activeElementZone &&
    isZoneVisible(input.activeElementZone)
  ) {
    return input.activeElementZone;
  }
  if (input.lastPointerZone && isZoneVisible(input.lastPointerZone)) {
    return input.lastPointerZone;
  }
  if (input.activeElementZone && isZoneVisible(input.activeElementZone)) {
    return input.activeElementZone;
  }

  return 'feed';
}

export function getSearchZoneLabel(zone: SearchZone, desktop: boolean): string {
  const hint = desktop ? ' (Ctrl+F)' : '';
  if (zone === 'files') return `Поиск по файлам${hint}`;
  if (zone === 'terminal') return `Поиск по терминалу${hint}`;
  if (zone === 'preview') return `Поиск по HTML-демо${hint}`;
  if (zone === 'git') return `Поиск по истории Git${hint}`;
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
  if (
    val === 'feed' ||
    val === 'files' ||
    val === 'terminal' ||
    val === 'preview' ||
    val === 'git' ||
    val === 'sidebar'
  ) {
    return val;
  }
  return null;
}
