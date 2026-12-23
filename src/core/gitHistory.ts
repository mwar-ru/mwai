import type { ProjectSession } from '../types/mwai';

export type GitFileChangeStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U';

export interface GitCommitFileChange {
  path: string;
  status: GitFileChangeStatus;
  oldPath?: string;
  additions: number;
  deletions: number;
}

export interface GitHistoryCommit {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  relativeDate: string;
  subject: string;
  body?: string;
  refs: string[];
  parents: string[];
  files: GitCommitFileChange[];
  /** Optional inline diff for demo/cached mode (real desktop mode fetches on demand via Tauri). */
  diff?: string;
}

export type GitDiffLineKind = 'meta' | 'hunk' | 'context' | 'add' | 'del';

export interface GitParsedDiffLine {
  kind: GitDiffLineKind;
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface GitParsedDiffFile {
  path: string;
  oldPath?: string;
  additions: number;
  deletions: number;
  lines: GitParsedDiffLine[];
}

export interface GitParsedDiff {
  files: GitParsedDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
}

/**
 * Parses a standard unified git diff string into per-file sections with line numbers
 * and exact addition/deletion counters.
 */
export function parseUnifiedDiff(raw: string): GitParsedDiff {
  if (!raw || !raw.trim()) {
    return { files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const normalized = raw.replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');
  const files: GitParsedDiffFile[] = [];
  let current: GitParsedDiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  const ensureFile = (fallbackPath = 'diff'): GitParsedDiffFile => {
    if (!current) {
      current = {
        path: fallbackPath,
        additions: 0,
        deletions: 0,
        lines: [],
      };
      files.push(current);
    }
    return current;
  };

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      inHunk = false;
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      const oldPath = m?.[1];
      const newPath = m?.[2] ?? 'file';
      current = {
        path: newPath,
        oldPath: oldPath && oldPath !== newPath ? oldPath : undefined,
        additions: 0,
        deletions: 0,
        lines: [{ kind: 'meta', text: line }],
      };
      files.push(current);
      continue;
    }

    if (line.startsWith('@@ ')) {
      const f = ensureFile();
      const hunkMatch = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      oldLine = hunkMatch ? Number.parseInt(hunkMatch[1], 10) : 1;
      newLine = hunkMatch ? Number.parseInt(hunkMatch[2], 10) : 1;
      inHunk = true;
      f.lines.push({ kind: 'hunk', text: line });
      continue;
    }

    if (
      !inHunk &&
      (line.startsWith('index ') ||
        line.startsWith('new file mode ') ||
        line.startsWith('deleted file mode ') ||
        line.startsWith('similarity index ') ||
        line.startsWith('rename from ') ||
        line.startsWith('rename to ') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('Binary files '))
    ) {
      const f = ensureFile();
      if (line.startsWith('+++ b/')) {
        f.path = line.slice(6).trim();
      } else if (line.startsWith('--- a/') && f.path === 'diff') {
        f.path = line.slice(6).trim();
      }
      f.lines.push({ kind: 'meta', text: line });
      continue;
    }

    if (inHunk) {
      const f = ensureFile();
      if (line.startsWith('+')) {
        f.additions += 1;
        f.lines.push({ kind: 'add', text: line.slice(1), newLine });
        newLine += 1;
      } else if (line.startsWith('-')) {
        f.deletions += 1;
        f.lines.push({ kind: 'del', text: line.slice(1), oldLine });
        oldLine += 1;
      } else if (line.startsWith('\\')) {
        f.lines.push({ kind: 'meta', text: line });
      } else {
        const text = line.startsWith(' ') ? line.slice(1) : line;
        f.lines.push({ kind: 'context', text, oldLine, newLine });
        oldLine += 1;
        newLine += 1;
      }
    } else if (line.trim().length > 0) {
      const f = ensureFile();
      f.lines.push({ kind: 'meta', text: line });
    }
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const f of files) {
    totalAdditions += f.additions;
    totalDeletions += f.deletions;
  }

  return { files, totalAdditions, totalDeletions };
}

export function normalizeGitRelativePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').trim();
}

export function filterGitHistoryByFile(
  commits: GitHistoryCommit[],
  filePath?: string | null,
): GitHistoryCommit[] {
  const norm = filePath ? normalizeGitRelativePath(filePath).toLowerCase() : '';
  if (!norm) return commits;
  return commits.filter((c) =>
    c.files.some((f) => {
      const p = normalizeGitRelativePath(f.path).toLowerCase();
      const op = f.oldPath ? normalizeGitRelativePath(f.oldPath).toLowerCase() : '';
      return p === norm || op === norm;
    }),
  );
}

export function extractDiffForFile(rawDiff: string, filePath?: string | null): string {
  const norm = filePath ? normalizeGitRelativePath(filePath).toLowerCase() : '';
  if (!norm || !rawDiff.trim()) return rawDiff;
  const parsed = parseUnifiedDiff(rawDiff);
  const matching = parsed.files.filter(
    (f) =>
      normalizeGitRelativePath(f.path).toLowerCase() === norm ||
      (f.oldPath && normalizeGitRelativePath(f.oldPath).toLowerCase() === norm),
  );
  if (matching.length === 0) return '';
  return matching
    .map((f) =>
      f.lines
        .map((l) => {
          if (l.kind === 'add') return `+${l.text}`;
          if (l.kind === 'del') return `-${l.text}`;
          if (l.kind === 'context') return ` ${l.text}`;
          return l.text;
        })
        .join('\n'),
    )
    .join('\n');
}

export function collectUniqueCommitPaths(commits: GitHistoryCommit[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of commits) {
    for (const f of c.files) {
      const p = normalizeGitRelativePath(f.path);
      if (p && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function formatGitChangeBadgeLabel(status: GitFileChangeStatus): string {
  switch (status) {
    case 'A':
      return 'Добавлен';
    case 'D':
      return 'Удалён';
    case 'R':
      return 'Переименован';
    case 'C':
      return 'Скопирован';
    case 'M':
    default:
      return 'Изменён';
  }
}

export interface GitExternalPreviewRequest {
  relPath: string;
  commitHash?: string | null;
  mode: 'git' | 'file';
  nonce: number;
}

/**
 * Case-insensitive filter for dropdown menus (Git files, commits, Terminal shell commands).
 */
export function filterSearchableListItems<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items.slice();
  return items.filter((item) => getText(item).toLowerCase().includes(needle));
}

/**
 * Moves the keyboard-selected index inside a dropdown menu, wrapping cleanly at edges.
 */
export function stepDropdownActiveIndex(
  current: number,
  total: number,
  key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End',
): number {
  if (total <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  const safe = current >= 0 && current < total ? current : key === 'ArrowDown' ? -1 : 0;
  if (key === 'ArrowDown') return (safe + 1) % total;
  return (safe - 1 + total) % total;
}

export const MIN_GIT_DESC_HEIGHT_PX = 68;
export const MIN_GIT_DIFF_AREA_HEIGHT_PX = 140;

/**
 * Clamps the commit description area height so the changed-files bar and diff viewer
 * always remain clearly visible regardless of how long the commit message is.
 */
export function clampGitDescriptionHeight(
  requestedHeightPx: number,
  containerHeightPx: number,
): number {
  const safeReq = Number.isFinite(requestedHeightPx) ? requestedHeightPx : 128;
  const safeContainer = Number.isFinite(containerHeightPx) && containerHeightPx > 0 ? containerHeightPx : 420;
  const maxAllowed = Math.max(
    MIN_GIT_DESC_HEIGHT_PX,
    Math.min(Math.round(safeContainer * 0.55), Math.round(safeContainer - MIN_GIT_DIFF_AREA_HEIGHT_PX)),
  );
  return Math.max(MIN_GIT_DESC_HEIGHT_PX, Math.min(maxAllowed, Math.round(safeReq)));
}

/**
 * Calculates how many chips fit on a single horizontal line before overflowing items
 * should move into a dropdown button.
 */
export function computeSingleLineFitCount(
  itemWidths: readonly number[],
  availableWidthPx: number,
  gapPx = 4,
  reservedOverflowWidthPx = 88,
): number {
  if (itemWidths.length === 0) return 0;
  const safeAvail = Number.isFinite(availableWidthPx) ? availableWidthPx : 0;
  if (safeAvail <= 0) return 0;

  let totalAll = 0;
  for (let i = 0; i < itemWidths.length; i += 1) {
    totalAll += Math.max(0, itemWidths[i]) + (i > 0 ? gapPx : 0);
  }
  if (totalAll <= safeAvail) return itemWidths.length;

  const budget = Math.max(0, safeAvail - reservedOverflowWidthPx - gapPx);
  let used = 0;
  let fit = 0;
  for (let i = 0; i < itemWidths.length; i += 1) {
    const nextW = Math.max(0, itemWidths[i]) + (i > 0 ? gapPx : 0);
    if (used + nextW > budget) break;
    used += nextW;
    fit += 1;
  }
  return fit;
}

/**
 * Generates realistic fallback Git history and unified diffs for browser preview mode
 * when the desktop Tauri Rust backend is unavailable.
 */
export function buildDemoGitHistory(project: ProjectSession | undefined): GitHistoryCommit[] {
  const branch = project?.gitBranch?.trim() || 'main';
  const name = project?.name?.trim() || 'project';
  const hasSeparateGit = Boolean(project?.gitDirOverride?.trim());

  const allPaths: string[] = [];
  const walk = (nodes: ProjectSession['files'] | undefined) => {
    if (!nodes) return;
    for (const n of nodes) {
      if (n.kind === 'file') allPaths.push(normalizeGitRelativePath(n.path));
      else if (n.children) walk(n.children);
    }
  };
  walk(project?.files);

  const primaryFile = allPaths[0] || 'src/App.tsx';
  const secondaryFile = allPaths[1] || 'src/main.ts';
  const tertiaryFile = allPaths[2] || 'README.md';

  const sampleRefsHead = ['HEAD -> ' + branch, 'tag: v0.5.5'];

  const commits: GitHistoryCommit[] = [
    {
      hash: 'a94c2f18b7e3d409c12b65a7e8d9f01234567890',
      shortHash: 'a94c2f1',
      author: 'Developer',
      email: 'dev@mwai.local',
      date: '2026-12-23 06:35:00 +0300',
      relativeDate: '7 мин. назад',
      subject: 'feat: гибкая раскладка панелей и история Git с diff',
      body: hasSeparateGit
        ? 'Добавлена поддержка внешнего --separate-git-dir и просмотр истории коммитов.'
        : 'Улучшен переключатель блоков рабочего пространства и добавлен просмотр diff.',
      refs: sampleRefsHead,
      parents: ['7e12d04a56b78901c2d3e4f5a6b7c8d9e0f1a2b3'],
      files: [
        { path: primaryFile, status: 'M', additions: 14, deletions: 4 },
        { path: tertiaryFile, status: 'M', additions: 6, deletions: 1 },
      ],
      diff: [
        `diff --git a/${primaryFile} b/${primaryFile}`,
        `index 1f3a9d2..8c4e7b1 100644`,
        `--- a/${primaryFile}`,
        `+++ b/${primaryFile}`,
        `@@ -18,10 +18,16 @@ export function WorkspaceView() {`,
        `   const [activeTier, setActiveTier] = useState('cols2');`,
        `-  const lockFeedPane = true;`,
        `-  const showGitHistory = false;`,
        `+  const lockFeedPane = false;`,
        `+  const showGitHistory = true;`,
        `+  const storageMode = 'separate_dir';`,
        ` `,
        `   return (`,
        `-    <div className="layout-fixed">`,
        `+    <div className="layout-flexible" data-tier={activeTier}>`,
        `+      <PaneHeaderSwitcher allowFeedSwitch={true} />`,
        `+      {showGitHistory && <GitHistoryPanel project="${name}" />}`,
        `     </div>`,
        `   );`,
        ` }`,
        `diff --git a/${tertiaryFile} b/${tertiaryFile}`,
        `index 2a4b6c8..9d8e7f6 100644`,
        `--- a/${tertiaryFile}`,
        `+++ b/${tertiaryFile}`,
        `@@ -1,6 +1,11 @@`,
        ` # ${name}`,
        ` `,
        `-Версия: 0.5.4`,
        `+Версия: 0.5.5`,
        `+`,
        `+## История изменений`,
        `+- Универсальный переключатель блоков (включая Диалог)`,
        `+- Пресеты раскладки по порогам ширины окна`,
        `+- Просмотр истории Git и unified diff по дереву и по файлам`,
      ].join('\n'),
    },
    {
      hash: '7e12d04a56b78901c2d3e4f5a6b7c8d9e0f1a2b3',
      shortHash: '7e12d04',
      author: 'Developer',
      email: 'dev@mwai.local',
      date: '2026-12-22 22:18:00 +0300',
      relativeDate: '8 ч. назад',
      subject: 'feat(ui): компактный терминал, поиск по месту и контекстные меню',
      refs: ['tag: v0.5.2'],
      parents: ['4b98a11c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f70'],
      files: [
        { path: secondaryFile, status: 'M', additions: 9, deletions: 3 },
        { path: primaryFile, status: 'M', additions: 5, deletions: 2 },
      ],
      diff: [
        `diff --git a/${secondaryFile} b/${secondaryFile}`,
        `index 7c12e45..b30a9f2 100644`,
        `--- a/${secondaryFile}`,
        `+++ b/${secondaryFile}`,
        `@@ -42,8 +42,14 @@ export function handleSearch(query: string) {`,
        `-  return lines.filter((line) => line.includes(query));`,
        `+  const matches = findTextMatches(lines, query);`,
        `+  return {`,
        `+    lines,`,
        `+    matches,`,
        `+    activeIndex: matches.length > 0 ? 0 : -1,`,
        `+  };`,
        ` }`,
        `diff --git a/${primaryFile} b/${primaryFile}`,
        `index 4a5b6c7..1f3a9d2 100644`,
        `--- a/${primaryFile}`,
        `+++ b/${primaryFile}`,
        `@@ -10,6 +10,9 @@ export function TerminalHeader() {`,
        `   const [commandsOpen, setCommandsOpen] = useState(false);`,
        `-  return <LegacyShellCommandStrip />;`,
        `+  const onPickCommand = (cmd: string, ctrlKey: boolean) =>`,
        `+    ctrlKey ? insertIntoInput(cmd) : executeShell(cmd);`,
        `+  return <DropdownCommandsButton open={commandsOpen} onPick={onPickCommand} />;`,
        ` }`,
      ].join('\n'),
    },
    {
      hash: '4b98a11c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f70',
      shortHash: '4b98a11',
      author: 'Developer',
      email: 'dev@mwai.local',
      date: '2026-12-21 15:40:00 +0300',
      relativeDate: '2 дн. назад',
      subject: 'chore: первичная инициализация структуры проекта',
      refs: [],
      parents: [],
      files: [
        { path: primaryFile, status: 'A', additions: 12, deletions: 0 },
        { path: secondaryFile, status: 'A', additions: 8, deletions: 0 },
        { path: tertiaryFile, status: 'A', additions: 4, deletions: 0 },
      ],
      diff: [
        `diff --git a/${primaryFile} b/${primaryFile}`,
        `new file mode 100644`,
        `index 0000000..4a5b6c7`,
        `--- /dev/null`,
        `+++ b/${primaryFile}`,
        `@@ -0,0 +1,6 @@`,
        `+import React from 'react';`,
        `+`,
        `+export function WorkspaceView() {`,
        `+  return <div>${name}</div>;`,
        `+}`,
        `diff --git a/${secondaryFile} b/${secondaryFile}`,
        `new file mode 100644`,
        `index 0000000..7c12e45`,
        `--- /dev/null`,
        `+++ b/${secondaryFile}`,
        `@@ -0,0 +1,4 @@`,
        `+export function handleSearch(query: string) {`,
        `+  return query.trim();`,
        `+}`,
        `diff --git a/${tertiaryFile} b/${tertiaryFile}`,
        `new file mode 100644`,
        `index 0000000..2a4b6c8`,
        `--- /dev/null`,
        `+++ b/${tertiaryFile}`,
        `@@ -0,0 +1,3 @@`,
        `+# ${name}`,
        `+`,
        `+Версия: 0.5.0`,
      ].join('\n'),
    },
  ];
  return commits.map((commit) => {
    const parsed = parseUnifiedDiff(commit.diff ?? '');
    return {
      ...commit,
      files: commit.files.map((f) => {
        const match = parsed.files.find(
          (pf) =>
            normalizeGitRelativePath(pf.path).toLowerCase() ===
            normalizeGitRelativePath(f.path).toLowerCase(),
        );
        return match
          ? { ...f, additions: match.additions, deletions: match.deletions }
          : f;
      }),
    };
  });
}

/**
 * Detects Git errors indicating that the project folder or configured external
 * `gitDirOverride` does not contain an initialized repository yet.
 */
export function isNotGitRepositoryError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('not a git repository') ||
    msg.includes('не является git-репозиторием') ||
    msg.includes('не найден git-репозиторий') ||
    msg.includes('does not have any commits yet')
  );
}

