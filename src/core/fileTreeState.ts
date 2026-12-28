import type { ProjectFileNode } from '../types/mwai';

export const FILE_TREE_STATE_STORAGE_KEY = 'mwai_file_tree_state_v1';

export interface ProjectFileTreeUiState {
  expandedDirs: string[];
  selectedFilePath: string | null;
}

export type FileTreeUiStateMap = Record<string, ProjectFileTreeUiState>;

const MAX_PERSISTED_PROJECTS = 40;
const MAX_EXPANDED_DIRS_PER_PROJECT = 500;

export function createDefaultProjectFileTreeState(): ProjectFileTreeUiState {
  return {
    expandedDirs: [],
    selectedFilePath: null,
  };
}

export function normalizeTreePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function toggleExpandedDirPath(expandedDirs: string[], dirPath: string): string[] {
  const clean = normalizeTreePath(dirPath);
  if (!clean) return expandedDirs;
  const set = new Set(expandedDirs.map(normalizeTreePath).filter(Boolean));
  if (set.has(clean)) {
    set.delete(clean);
  } else {
    set.add(clean);
  }
  return Array.from(set).slice(0, MAX_EXPANDED_DIRS_PER_PROJECT);
}

export function collectAllDirPaths(nodes: ProjectFileNode[]): string[] {
  const result = new Set<string>();
  const visit = (list: ProjectFileNode[]) => {
    for (const node of list) {
      if (node.kind === 'dir') {
        const clean = normalizeTreePath(node.path);
        if (clean) result.add(clean);
        if (result.size >= MAX_EXPANDED_DIRS_PER_PROJECT) return;
        if (node.children?.length) {
          visit(node.children);
          if (result.size >= MAX_EXPANDED_DIRS_PER_PROJECT) return;
        }
      }
    }
  };
  visit(nodes);
  return Array.from(result);
}

export function findFileNodeByPath(
  nodes: ProjectFileNode[],
  targetPath: string | null | undefined,
): ProjectFileNode | null {
  if (!targetPath) return null;
  const cleanTarget = normalizeTreePath(targetPath);
  if (!cleanTarget) return null;

  const visit = (list: ProjectFileNode[]): ProjectFileNode | null => {
    for (const node of list) {
      if (node.kind === 'file' && normalizeTreePath(node.path) === cleanTarget) {
        return node;
      }
      if (node.kind === 'dir' && node.children?.length) {
        const found = visit(node.children);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(nodes);
}

export function parseFileTreeStateMap(raw: string | null | undefined): FileTreeUiStateMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: FileTreeUiStateMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!key || !val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      const dirs = Array.isArray(entry.expandedDirs)
        ? Array.from(
            new Set(
              entry.expandedDirs
                .filter((d): d is string => typeof d === 'string')
                .map(normalizeTreePath)
                .filter(Boolean),
            ),
          ).slice(0, MAX_EXPANDED_DIRS_PER_PROJECT)
        : [];
      const selectedFilePath =
        typeof entry.selectedFilePath === 'string' && entry.selectedFilePath.trim()
          ? normalizeTreePath(entry.selectedFilePath)
          : null;
      result[key] = { expandedDirs: dirs, selectedFilePath };
    }
    return result;
  } catch {
    return {};
  }
}

export function loadProjectFileTreeState(
  projectKey: string,
  storage?: Pick<Storage, 'getItem'> | null,
): ProjectFileTreeUiState {
  if (!projectKey) return createDefaultProjectFileTreeState();
  const store =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return createDefaultProjectFileTreeState();
  try {
    const map = parseFileTreeStateMap(store.getItem(FILE_TREE_STATE_STORAGE_KEY));
    return map[projectKey] ?? createDefaultProjectFileTreeState();
  } catch {
    return createDefaultProjectFileTreeState();
  }
}

export function saveProjectFileTreeState(
  projectKey: string,
  state: ProjectFileTreeUiState,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): void {
  if (!projectKey) return;
  const store =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    const map = parseFileTreeStateMap(store.getItem(FILE_TREE_STATE_STORAGE_KEY));
    map[projectKey] = {
      expandedDirs: Array.from(
        new Set(state.expandedDirs.map(normalizeTreePath).filter(Boolean)),
      ).slice(0, MAX_EXPANDED_DIRS_PER_PROJECT),
      selectedFilePath: state.selectedFilePath
        ? normalizeTreePath(state.selectedFilePath)
        : null,
    };
    const keys = Object.keys(map);
    if (keys.length > MAX_PERSISTED_PROJECTS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_PERSISTED_PROJECTS)) {
        if (oldKey !== projectKey) delete map[oldKey];
      }
    }
    store.setItem(FILE_TREE_STATE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / security errors
  }
}
