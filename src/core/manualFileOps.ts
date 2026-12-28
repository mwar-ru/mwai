import type { ProjectFileNode } from '../types/mwai';

export type ManualFileOperationKind =
  | 'create_file'
  | 'create_dir'
  | 'rename'
  | 'move'
  | 'copy'
  | 'delete_file'
  | 'delete_dir';

export interface ManualFileOperationEntry {
  id: string;
  kind: ManualFileOperationKind;
  path: string;
  targetPath?: string;
  itemKind: 'file' | 'dir';
  timestamp: string;
}

export interface FileTreeClipboardItem {
  mode: 'copy' | 'cut';
  path: string;
  name: string;
  kind: 'file' | 'dir';
  projectId: string;
}

const INVALID_NAME_CHARS_RE = /[<>:"|?*\x00-\x1f]/;
const MAX_PENDING_MANUAL_OPS = 40;
export const MANUAL_FILE_OPS_STORAGE_KEY = 'mwai_manual_file_ops_v1';

export function normalizeRelPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .trim();
}

export function getParentDirPath(rawPath: string): string {
  const norm = normalizeRelPath(rawPath);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? '' : norm.slice(0, idx);
}

export function getBaseName(rawPath: string): string {
  const norm = normalizeRelPath(rawPath);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? norm : norm.slice(idx + 1);
}

export function joinRelPath(dirPath: string, name: string): string {
  const dir = normalizeRelPath(dirPath);
  const leaf = normalizeRelPath(name);
  if (!dir) return leaf;
  if (!leaf) return dir;
  return `${dir}/${leaf}`;
}

export function validateEntryName(
  rawName: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: 'Введите имя файла или папки.' };
  }
  if (name === '.' || name === '..') {
    return { ok: false, error: 'Недопустимое имя.' };
  }
  if (name.includes('/') || name.includes('\\')) {
    return { ok: false, error: 'Имя не должно содержать слеши (/ или \\).' };
  }
  if (INVALID_NAME_CHARS_RE.test(name)) {
    return { ok: false, error: 'Имя содержит недопустимые символы (< > : " | ? *).' };
  }
  if (name.toLowerCase() === '.git') {
    return { ok: false, error: 'Служебное имя .git запрещено.' };
  }
  if (/[. ]$/.test(name) && name !== '.env') {
    // Trailing dots/spaces break Windows paths; allow exact dotfiles
    if (name.endsWith('.') || name.endsWith(' ')) {
      return { ok: false, error: 'Имя не должно заканчиваться точкой или пробелом.' };
    }
  }
  return { ok: true, name };
}

export function validateRelativeCreationPath(
  rawPath: string,
): { ok: true; path: string } | { ok: false; error: string } {
  const norm = normalizeRelPath(rawPath);
  if (!norm) {
    return { ok: false, error: 'Введите имя файла или папки.' };
  }
  const segments = norm.split('/');
  for (const seg of segments) {
    const res = validateEntryName(seg);
    if (!res.ok) return res;
  }
  return { ok: true, path: segments.join('/') };
}

export function isDescendantOrSamePath(parentPath: string, candidatePath: string): boolean {
  const parent = normalizeRelPath(parentPath);
  const candidate = normalizeRelPath(candidatePath);
  if (!parent) return false;
  return candidate === parent || candidate.startsWith(`${parent}/`);
}

function splitNameForCopy(name: string, kind: 'file' | 'dir'): { stem: string; ext: string } {
  if (kind === 'dir') {
    return { stem: name, ext: '' };
  }
  // Keep dotfiles like `.env` or `.gitignore` intact as stem
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0) {
    return { stem: name, ext: '' };
  }
  return { stem: name.slice(0, dotIdx), ext: name.slice(dotIdx) };
}

export function computeUniqueCopyPath(
  targetDir: string,
  sourceName: string,
  itemKind: 'file' | 'dir',
  existingPaths: ReadonlySet<string>,
): string {
  const normalizedExisting = new Set<string>();
  for (const p of existingPaths) {
    normalizedExisting.add(normalizeRelPath(p).toLowerCase());
  }
  const direct = joinRelPath(targetDir, sourceName);
  if (!normalizedExisting.has(direct.toLowerCase())) {
    return direct;
  }
  const { stem, ext } = splitNameForCopy(sourceName, itemKind);
  for (let i = 1; i < 500; i++) {
    const suffix = i === 1 ? ' (копия)' : ` (копия ${i})`;
    const candidate = joinRelPath(targetDir, `${stem}${suffix}${ext}`);
    if (!normalizedExisting.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return joinRelPath(targetDir, `${stem}-${Date.now()}${ext}`);
}

export function collectAllTreePaths(nodes: ProjectFileNode[]): Set<string> {
  const out = new Set<string>();
  const walk = (list: ProjectFileNode[]) => {
    for (const node of list) {
      out.add(normalizeRelPath(node.path));
      if (node.kind === 'dir' && node.children?.length) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}

export function findTreeNode(
  nodes: ProjectFileNode[],
  targetPath: string,
): ProjectFileNode | null {
  const target = normalizeRelPath(targetPath);
  for (const node of nodes) {
    if (normalizeRelPath(node.path) === target) return node;
    if (node.kind === 'dir' && node.children?.length) {
      const found = findTreeNode(node.children, target);
      if (found) return found;
    }
  }
  return null;
}

export function sortFileTreeNodes(nodes: ProjectFileNode[]): ProjectFileNode[] {
  return [...nodes]
    .map((n) =>
      n.kind === 'dir' && n.children
        ? { ...n, children: sortFileTreeNodes(n.children) }
        : n,
    )
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
}

function insertNodeAtPath(
  nodes: ProjectFileNode[],
  segments: string[],
  prefix: string,
  newNode: ProjectFileNode,
): ProjectFileNode[] {
  if (segments.length === 1) {
    const targetLower = newNode.path.toLowerCase();
    if (nodes.some((n) => normalizeRelPath(n.path).toLowerCase() === targetLower)) {
      return nodes;
    }
    return sortFileTreeNodes([...nodes, newNode]);
  }
  const [head, ...rest] = segments;
  const dirPath = prefix ? `${prefix}/${head}` : head;
  let found = false;
  const next = nodes.map((n) => {
    if (n.kind === 'dir' && normalizeRelPath(n.path).toLowerCase() === dirPath.toLowerCase()) {
      found = true;
      return {
        ...n,
        children: insertNodeAtPath(n.children ?? [], rest, dirPath, newNode),
      };
    }
    return n;
  });
  if (!found) {
    const createdDir: ProjectFileNode = {
      path: dirPath,
      name: head,
      kind: 'dir',
      children: insertNodeAtPath([], rest, dirPath, newNode),
    };
    next.push(createdDir);
  }
  return sortFileTreeNodes(next);
}

export function applyTreeCreateFile(
  nodes: ProjectFileNode[],
  relPath: string,
  content = '',
): ProjectFileNode[] {
  const norm = normalizeRelPath(relPath);
  if (!norm) return nodes;
  const segments = norm.split('/');
  const name = segments[segments.length - 1];
  const extMatch = /\.([a-z0-9]+)$/i.exec(name);
  const newNode: ProjectFileNode = {
    path: norm,
    name,
    kind: 'file',
    language: extMatch ? extMatch[1].toLowerCase() : 'text',
    sizeBytes: content.length,
    content,
  };
  return insertNodeAtPath(nodes, segments, '', newNode);
}

export function applyTreeCreateDir(
  nodes: ProjectFileNode[],
  relPath: string,
): ProjectFileNode[] {
  const norm = normalizeRelPath(relPath);
  if (!norm) return nodes;
  const segments = norm.split('/');
  const name = segments[segments.length - 1];
  const newNode: ProjectFileNode = {
    path: norm,
    name,
    kind: 'dir',
    children: [],
  };
  return insertNodeAtPath(nodes, segments, '', newNode);
}

export function applyTreeDelete(
  nodes: ProjectFileNode[],
  relPath: string,
): ProjectFileNode[] {
  const target = normalizeRelPath(relPath);
  return nodes
    .filter((n) => normalizeRelPath(n.path) !== target)
    .map((n) =>
      n.kind === 'dir' && n.children
        ? { ...n, children: applyTreeDelete(n.children, target) }
        : n,
    );
}

function cloneNodeWithNewPath(node: ProjectFileNode, newPath: string): ProjectFileNode {
  const normNew = normalizeRelPath(newPath);
  const name = getBaseName(normNew);
  if (node.kind === 'dir') {
    return {
      ...node,
      path: normNew,
      name,
      children: (node.children ?? []).map((child) =>
        cloneNodeWithNewPath(child, joinRelPath(normNew, child.name)),
      ),
    };
  }
  return {
    ...node,
    path: normNew,
    name,
  };
}

export function applyTreeCopy(
  nodes: ProjectFileNode[],
  fromPath: string,
  toPath: string,
): ProjectFileNode[] {
  const source = findTreeNode(nodes, fromPath);
  const target = normalizeRelPath(toPath);
  if (!source || !target) return nodes;
  if (source.kind === 'dir' && isDescendantOrSamePath(source.path, target)) {
    return nodes;
  }
  const cloned = cloneNodeWithNewPath(source, target);
  return insertNodeAtPath(nodes, target.split('/'), '', cloned);
}

export function applyTreeRenameOrMove(
  nodes: ProjectFileNode[],
  fromPath: string,
  toPath: string,
): ProjectFileNode[] {
  const source = findTreeNode(nodes, fromPath);
  const fromNorm = normalizeRelPath(fromPath);
  const toNorm = normalizeRelPath(toPath);
  if (!source || !toNorm || fromNorm === toNorm) return nodes;
  if (source.kind === 'dir' && isDescendantOrSamePath(fromNorm, toNorm)) {
    return nodes;
  }
  const cloned = cloneNodeWithNewPath(source, toNorm);
  const withoutOld = applyTreeDelete(nodes, fromNorm);
  return insertNodeAtPath(withoutOld, toNorm.split('/'), '', cloned);
}

export function flattenVisibleTreePaths(
  nodes: ProjectFileNode[],
  expandedDirs: ReadonlySet<string>,
  forceOpen = false,
): Array<{ path: string; kind: 'file' | 'dir'; parentPath: string }> {
  const out: Array<{ path: string; kind: 'file' | 'dir'; parentPath: string }> = [];
  const walk = (list: ProjectFileNode[], parentPath: string) => {
    for (const node of list) {
      const norm = normalizeRelPath(node.path);
      out.push({ path: norm, kind: node.kind, parentPath });
      if (node.kind === 'dir' && (forceOpen || expandedDirs.has(norm)) && node.children?.length) {
        walk(node.children, norm);
      }
    }
  };
  walk(nodes, '');
  return out;
}

export function appendManualFileOp(
  existing: ManualFileOperationEntry[],
  next: Omit<ManualFileOperationEntry, 'id'>,
): ManualFileOperationEntry[] {
  const id = `mfo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const entry: ManualFileOperationEntry = {
    ...next,
    id,
    path: normalizeRelPath(next.path),
    targetPath: next.targetPath ? normalizeRelPath(next.targetPath) : undefined,
  };
  const updated = [...existing, entry];
  return updated.length > MAX_PENDING_MANUAL_OPS
    ? updated.slice(updated.length - MAX_PENDING_MANUAL_OPS)
    : updated;
}

export function formatManualFileOpsContext(ops: ManualFileOperationEntry[]): string {
  if (!ops || ops.length === 0) return '';
  const lines = ops.map((op) => {
    const typeLabel = op.itemKind === 'dir' ? 'папка' : 'файл';
    switch (op.kind) {
      case 'create_file':
        return `- Создан файл: \`${op.path}\``;
      case 'create_dir':
        return `- Создана папка: \`${op.path}\``;
      case 'rename':
        return `- Переименован${op.itemKind === 'dir' ? 'а' : ''} ${typeLabel}: \`${op.path}\` → \`${op.targetPath ?? ''}\``;
      case 'move':
        return `- ${op.itemKind === 'dir' ? 'Перемещена папка' : 'Перемещён файл'}: \`${op.path}\` → \`${op.targetPath ?? ''}\``;
      case 'copy':
        return `- Скопирован${op.itemKind === 'dir' ? 'а' : ''} ${typeLabel}: \`${op.path}\` → \`${op.targetPath ?? ''}\``;
      case 'delete_file':
        return `- Удалён файл: \`${op.path}\``;
      case 'delete_dir':
        return `- Удалена папка: \`${op.path}\``;
    }
  });
  return [
    '[РУЧНЫЕ ИЗМЕНЕНИЯ ПОЛЬЗОВАТЕЛЯ В ДЕРЕВЕ ФАЙЛОВ]',
    'Пользователь вручную выполнил следующие действия с файлами/папками проекта перед этим запросом:',
    ...lines,
    'Учитывай эти изменения сразу — не трать лишние шаги на повторный поиск того, что именно поменялось.',
  ].join('\n');
}

export function loadManualFileOpsMap(): Record<string, ManualFileOperationEntry[]> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(MANUAL_FILE_OPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, ManualFileOperationEntry[]>;
  } catch {
    return {};
  }
}

export function saveManualFileOpsMap(map: Record<string, ManualFileOperationEntry[]>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MANUAL_FILE_OPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}
