import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  History,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import {
  buildDemoGitHistory,
  clampGitDescriptionHeight,
  collectUniqueCommitPaths,
  extractDiffForFile,
  filterGitHistoryByFile,
  isNotGitRepositoryError,
  normalizeGitRelativePath,
  parseUnifiedDiff,
  type GitHistoryCommit,
} from '../../core/gitHistory';
import { findLineSearchMatches } from '../../core/textSearch';
import type { ProjectSession } from '../../types/mwai';
import { PaneSearchBar } from '../ui/PaneSearchBar';
import { SearchableListPopover, type SearchableListItem } from '../ui/SearchableListPopover';
import { GitCommitFilesBar } from './GitCommitFilesBar';
import { GitDiffSectionView, renderGitHighlightedLine } from './GitDiffSectionView';

interface GitHistoryPanelProps {
  project: ProjectSession;
  fileFilter?: string | null;
  onChangeFileFilter?: (nextPath: string | null) => void;
  onLoadHistory?: (projectId: string, filePath: string | null) => Promise<GitHistoryCommit[]>;
  onLoadCommitDiff?: (projectId: string, hash: string, filePath: string | null) => Promise<string>;
  searchOpen?: boolean;
  searchQuery?: string;
  searchFocusNonce?: number;
  onToggleSearch?: (open: boolean) => void;
  onSearchQueryChange?: (q: string) => void;
  onOpenFileInTree?: (relPath: string) => void;
  filesPaneVisible?: boolean;
  activePreviewFile?: string | null;
  activePreviewCommitHash?: string | null;
  onOpenDiffInFilesPreview?: (relPath: string, commitHash: string | null) => void;
  isDesktop?: boolean;
}

const DESC_HEIGHT_STORAGE_KEY = 'mwai_git_desc_height_px';

function loadSavedDescHeight(): number {
  try {
    const raw = window.localStorage.getItem(DESC_HEIGHT_STORAGE_KEY);
    const num = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(num) && num >= 68 && num <= 600) return num;
  } catch {
    // ignore storage errors
  }
  return 116;
}

export function GitHistoryPanel({
  project,
  fileFilter = null,
  onChangeFileFilter,
  onLoadHistory,
  onLoadCommitDiff,
  searchOpen: controlledSearchOpen,
  searchQuery: controlledSearchQuery,
  searchFocusNonce = 0,
  onToggleSearch,
  onSearchQueryChange,
  onOpenFileInTree,
  filesPaneVisible = false,
  activePreviewFile = null,
  activePreviewCommitHash = null,
  onOpenDiffInFilesPreview,
  isDesktop = true,
}: GitHistoryPanelProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const detailColRef = useRef<HTMLDivElement | null>(null);
  const fileFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(640);
  const [detailHeight, setDetailHeight] = useState(460);
  const [descHeightPx, setDescHeightPx] = useState<number>(loadSavedDescHeight);
  const [fileFilterOpen, setFileFilterOpen] = useState(false);

  const [commits, setCommits] = useState<GitHistoryCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repoMissing, setRepoMissing] = useState(false);
  const [usingDemoData, setUsingDemoData] = useState(false);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [newCommitHashes, setNewCommitHashes] = useState<ReadonlySet<string>>(() => new Set());
  const seenCommitScopeRef = useRef<string>('');
  const knownCommitHashesRef = useRef<Set<string>>(new Set());
  const newCommitFlashTimerRef = useRef<number | null>(null);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState('');
  const [diffLoading, setDiffLoading] = useState(false);
  const [narrowView, setNarrowView] = useState<'list' | 'detail'>('list');

  const [localSearchOpen, setLocalSearchOpen] = useState(false);
  const [localSearchQuery, setLocalSearchQuery] = useState('');
  const [localFocusNonce, setLocalFocusNonce] = useState(0);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const searchOpen = controlledSearchOpen ?? localSearchOpen;
  const searchQuery = controlledSearchQuery ?? localSearchQuery;
  const effectiveFocusNonce = searchFocusNonce + localFocusNonce;

  const setSearchOpen = (next: boolean) => {
    if (onToggleSearch) onToggleSearch(next);
    else setLocalSearchOpen(next);
  };
  const setSearchQuery = (next: string) => {
    if (onSearchQueryChange) onSearchQueryChange(next);
    else setLocalSearchQuery(next);
  };

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setContainerWidth(w);
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect?.width ?? 0);
      if (w > 0) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = detailColRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) setDetailHeight(h);
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const h = Math.round(entries[0]?.contentRect?.height ?? 0);
      if (h > 0) setDetailHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [filesPaneVisible, narrowView, containerWidth]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DESC_HEIGHT_STORAGE_KEY, String(Math.round(descHeightPx)));
    } catch {
      // ignore storage errors
    }
  }, [descHeightPx]);

  const routePreviewToFiles = Boolean(filesPaneVisible && onOpenDiffInFilesPreview);
  const isAutoSingle = !routePreviewToFiles && containerWidth < 520;
  const normalizedFilter = fileFilter ? normalizeGitRelativePath(fileFilter) : null;

  const [refreshTick, setRefreshTick] = useState(0);
  const projectRef = useRef(project);
  projectRef.current = project;
  const onLoadHistoryRef = useRef(onLoadHistory);
  onLoadHistoryRef.current = onLoadHistory;
  const onLoadCommitDiffRef = useRef(onLoadCommitDiff);
  onLoadCommitDiffRef.current = onLoadCommitDiff;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRepoMissing(false);

    const scopeKey = `${project.id}::${project.gitBranch ?? ''}::${normalizedFilter ?? ''}`;
    const applyLoadedCommits = (rows: GitHistoryCommit[], isDemo: boolean) => {
      if (cancelled) return;
      const scopeChanged = seenCommitScopeRef.current !== scopeKey;
      const prevKnown = knownCommitHashesRef.current;

      if (!scopeChanged && prevKnown.size > 0) {
        const added = rows.filter((r) => !prevKnown.has(r.hash)).map((r) => r.hash);
        if (added.length > 0) {
          setNewCommitHashes(new Set(added));
          if (newCommitFlashTimerRef.current !== null) {
            window.clearTimeout(newCommitFlashTimerRef.current);
          }
          newCommitFlashTimerRef.current = window.setTimeout(() => {
            setNewCommitHashes(new Set());
            newCommitFlashTimerRef.current = null;
          }, 1800);
        }
      } else {
        setNewCommitHashes(new Set());
      }

      seenCommitScopeRef.current = scopeKey;
      knownCommitHashesRef.current = new Set(rows.map((r) => r.hash));

      setCommits((prev) => {
        if (
          !scopeChanged &&
          prev.length === rows.length &&
          prev.every((p, idx) => p.hash === rows[idx]?.hash && p.subject === rows[idx]?.subject)
        ) {
          return prev;
        }
        return rows;
      });
      setUsingDemoData(isDemo);
      setSelectedHash((prev) =>
        prev && rows.some((r) => r.hash === prev) ? prev : (rows[0]?.hash ?? null),
      );
    };

    const load = async () => {
      const currentProject = projectRef.current;
      const loader = onLoadHistoryRef.current;
      try {
        if (loader && currentProject.rootPath?.trim()) {
          const rows = await loader(currentProject.id, normalizedFilter);
          applyLoadedCommits(rows, false);
          return;
        }
      } catch (err) {
        if (!cancelled) {
          if (isNotGitRepositoryError(err)) {
            setRepoMissing(true);
            setError(null);
          } else {
            setRepoMissing(false);
            setError(err instanceof Error ? err.message : String(err));
          }
          setCommits([]);
          setSelectedHash(null);
          setUsingDemoData(false);
        }
        return;
      }

      const demoAll = buildDemoGitHistory(currentProject);
      const filtered = filterGitHistoryByFile(demoAll, normalizedFilter);
      applyLoadedCommits(filtered, true);
    };

    void load().finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    project.id,
    project.rootPath,
    project.gitBranch,
    project.gitDirOverride,
    normalizedFilter,
    refreshTick,
  ]);

  useEffect(() => {
    return () => {
      if (newCommitFlashTimerRef.current !== null) {
        window.clearTimeout(newCommitFlashTimerRef.current);
      }
    };
  }, []);

  const selectedCommit = useMemo(
    () => commits.find((c) => c.hash === selectedHash) ?? commits[0] ?? null,
    [commits, selectedHash],
  );

  useEffect(() => {
    setSelectedDiffFile(normalizedFilter);
  }, [normalizedFilter, selectedCommit?.hash]);

  useEffect(() => {
    if (routePreviewToFiles) {
      setDiffText('');
      setDiffLoading(false);
      return;
    }

    let cancelled = false;
    if (!selectedCommit) {
      setDiffText('');
      return;
    }

    const activeFile = selectedDiffFile || null;

    if (selectedCommit.diff !== undefined) {
      setDiffText(
        activeFile ? extractDiffForFile(selectedCommit.diff, activeFile) : selectedCommit.diff,
      );
      setDiffLoading(false);
      return;
    }

    const diffLoader = onLoadCommitDiffRef.current;
    if (!diffLoader) {
      setDiffText('');
      return;
    }

    setDiffLoading(true);
    void diffLoader(project.id, selectedCommit.hash, activeFile)
      .then((raw) => {
        if (!cancelled) setDiffText(raw);
      })
      .catch((err) => {
        if (!cancelled) {
          setDiffText(`Ошибка загрузки diff: ${err instanceof Error ? err.message : String(err)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [project.id, selectedCommit?.hash, selectedCommit?.diff, selectedDiffFile, routePreviewToFiles]);

  const parsedDiff = useMemo(() => parseUnifiedDiff(diffText), [diffText]);
  const allFilePaths = useMemo(() => collectUniqueCommitPaths(commits), [commits]);

  const fileFilterItems = useMemo<SearchableListItem<string | null>[]>(() => {
    return allFilePaths.map((p) => ({
      id: p,
      value: p,
      searchText: p,
      active: normalizedFilter === p,
      label: <span className="font-mono text-[0.6875rem]">{p}</span>,
    }));
  }, [allFilePaths, normalizedFilter]);

  const flatSearchableLines = useMemo(() => {
    const out: string[] = [];
    for (const c of commits) {
      out.push(`${c.shortHash} ${c.subject} ${c.author}`);
    }
    if (!routePreviewToFiles) {
      for (const f of parsedDiff.files) {
        out.push(f.path);
        for (const l of f.lines) out.push(l.text);
      }
    }
    return out;
  }, [commits, parsedDiff, routePreviewToFiles]);

  const matches = useMemo(
    () => findLineSearchMatches(flatSearchableLines, searchQuery),
    [flatSearchableLines, searchQuery],
  );

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  const activeMatch = matches.length > 0 ? matches[activeMatchIdx % matches.length] : null;

  useEffect(() => {
    if (!searchQuery.trim() || matches.length === 0) return;
    const activeEl = rootRef.current?.querySelector('mark[data-active-match="true"]');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeMatchIdx, matches.length, searchQuery]);

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return;
    setActiveMatchIdx((prev) => (prev + delta + matches.length) % matches.length);
  };

  const diffFileOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = commits.length;
    for (const f of parsedDiff.files) {
      offsets.push(cursor);
      cursor += 1 + f.lines.length;
    }
    return offsets;
  }, [commits.length, parsedDiff.files]);

  const showList = routePreviewToFiles || !isAutoSingle || narrowView === 'list';
  const showDetail = !routePreviewToFiles && (!isAutoSingle || narrowView === 'detail');
  const clampedDescHeight = clampGitDescriptionHeight(descHeightPx, detailHeight);

  const handleSelectCommit = (hash: string) => {
    setSelectedHash(hash);
    if (routePreviewToFiles && onOpenDiffInFilesPreview) {
      const target = commits.find((c) => c.hash === hash);
      if (target) {
        const preferredFile =
          (normalizedFilter &&
            target.files.some(
              (f) => normalizeGitRelativePath(f.path).toLowerCase() === normalizedFilter.toLowerCase(),
            ) &&
            normalizedFilter) ||
          (activePreviewFile &&
            target.files.some(
              (f) => normalizeGitRelativePath(f.path).toLowerCase() === activePreviewFile.toLowerCase(),
            ) &&
            activePreviewFile) ||
          target.files[0]?.path ||
          null;
        if (preferredFile) {
          onOpenDiffInFilesPreview(preferredFile, hash);
        }
      }
      return;
    }
    if (isAutoSingle) setNarrowView('detail');
  };

  const handleStartDescResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = clampedDescHeight;

    const onMove = (ev: PointerEvent) => {
      const next = clampGitDescriptionHeight(startH + (ev.clientY - startY), detailHeight);
      setDescHeightPx(next);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    const onUp = () => cleanup();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      ref={rootRef}
      data-testid="git-history-panel"
      data-search-zone="git"
      data-git-preview-mode={routePreviewToFiles ? 'linked-files' : 'standalone'}
      className="flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-white/50 text-slate-800 dark:bg-slate-950/35 dark:text-slate-100"
    >
      {/* Compact single toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-300/70 bg-slate-100/60 px-2 py-1.5 text-[0.71875rem] dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {isAutoSingle && narrowView === 'detail' && (
            <button
              type="button"
              data-testid="git-back-to-commits-btn"
              onClick={() => setNarrowView('list')}
              className="inline-flex items-center gap-1 rounded border border-slate-300/80 bg-white/80 px-1.5 py-0.5 text-[0.65625rem] font-medium hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3 w-3" />
              Коммиты
            </button>
          )}
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
            <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>{project.gitBranch || 'main'}</span>
          </span>
          {normalizedFilter ? (
            <button
              type="button"
              data-testid="git-clear-file-filter"
              onClick={() => onChangeFileFilter?.(null)}
              title="Показать историю всего дерева проекта"
              className="inline-flex max-w-[190px] items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 text-[0.65625rem] font-medium text-sky-800 hover:bg-sky-500/20 dark:text-sky-200"
            >
              <FileCode2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{normalizedFilter}</span>
              <X className="h-3 w-3 shrink-0" />
            </button>
          ) : repoMissing ? (
            <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
              Репозиторий не найден
            </span>
          ) : (
            <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
              Вся история ({commits.length})
            </span>
          )}
          {routePreviewToFiles && (
            <span
              data-testid="git-linked-files-badge"
              title="Панель «Файлы» открыта — diff и версии отображаются прямо в ней"
              className="inline-flex items-center gap-1 rounded border border-teal-500/35 bg-teal-500/10 px-1.5 py-0.5 text-[0.625rem] font-medium text-teal-800 dark:text-teal-300"
            >
              <FolderOpen className="h-2.5 w-2.5" />
              <span>Diff → Файлы</span>
            </span>
          )}
          {usingDemoData && (
            <span
              title="Отображается демо-история для браузерного предпросмотра"
              className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[0.625rem] text-amber-800 dark:text-amber-300"
            >
              превью
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!normalizedFilter && allFilePaths.length > 0 && onChangeFileFilter && (
            <>
              <button
                ref={fileFilterBtnRef}
                type="button"
                data-testid="git-file-filter-btn"
                aria-haspopup="listbox"
                aria-expanded={fileFilterOpen}
                onClick={() => setFileFilterOpen((v) => !v)}
                className="inline-flex h-6 items-center gap-1 rounded border border-slate-300/80 bg-white/80 px-1.5 text-[0.65625rem] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>По файлу</span>
                <ChevronDown className="h-2.5 w-2.5 opacity-65" />
              </button>
              <SearchableListPopover
                open={fileFilterOpen}
                anchorEl={fileFilterBtnRef.current}
                onClose={() => setFileFilterOpen(false)}
                items={fileFilterItems}
                onSelect={(item) => {
                  onChangeFileFilter(item.value);
                  setFileFilterOpen(false);
                }}
                placeholder="Найти файл… (↑↓, Enter)"
                emptyText="Файлы не найдены"
                align="right"
                testId="git-file-filter-menu"
                searchInputTestId="git-file-filter-search"
              />
            </>
          )}
          <button
            type="button"
            data-testid="git-search-toggle-btn"
            onClick={() => {
              if (!searchOpen) setSearchOpen(true);
              setLocalFocusNonce((n) => n + 1);
            }}
            title={isDesktop ? 'Поиск по коммитам и diff (Ctrl+F)' : 'Поиск по коммитам и diff'}
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
              searchOpen
                ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                : 'text-slate-600 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="git-refresh-btn"
            onClick={() => setRefreshTick((n) => n + 1)}
            title="Обновить историю Git"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 transition-colors hover:bg-slate-200/80 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <PaneSearchBar
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery('');
          }}
          totalMatches={matches.length}
          activeMatchIndex={activeMatchIdx}
          onStep={(dir) => stepMatch(dir === 'next' ? 1 : -1)}
          placeholder="Найти коммит, файл или строку diff..."
          focusNonce={effectiveFocusNonce}
          testIdPrefix="git-search"
        />
      )}

      {error && (
        <div className="shrink-0 border-b border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[0.6875rem] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {repoMissing && !loading ? (
        <div
          data-testid="git-not-repo-placeholder"
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-300/70 bg-slate-100/80 text-slate-500 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-400">
            <GitBranch className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-sm">
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Git-репозиторий не подключён
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Для этого проекта пока нет инициализированного Git-репозитория.
            </p>
            {project.gitDirOverride?.trim() && (
              <p className="break-all rounded-md border border-slate-200/80 bg-slate-100/70 px-2 py-1 font-mono text-[0.65625rem] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                {project.gitDirOverride.trim()}
              </p>
            )}
          </div>
          <button
            type="button"
            data-testid="git-not-repo-retry-btn"
            onClick={() => setRefreshTick((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Проверить снова
          </button>
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showList && (
          <div
            data-testid="git-commit-list"
            className={`${
              routePreviewToFiles || isAutoSingle
                ? 'w-full'
                : 'w-[38%] min-w-[210px] max-w-[340px] border-r border-slate-300/60 dark:border-slate-800'
            } flex min-h-0 flex-col overflow-y-auto`}
          >
            {commits.length === 0 && !loading ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                <History className="h-5 w-5 opacity-60" />
                <span>Коммиты не найдены</span>
              </div>
            ) : (
              commits.map((commit, cIdx) => {
                const isSelected = selectedCommit?.hash === commit.hash;
                const isNewCommit = newCommitHashes.has(commit.hash);
                const activeOff =
                  activeMatch && activeMatch.lineIndex === cIdx ? activeMatch.startIndex : undefined;
                const totalAdd = commit.files.reduce((s, f) => s + f.additions, 0);
                const totalDel = commit.files.reduce((s, f) => s + f.deletions, 0);
                return (
                  <div
                    key={commit.hash}
                    data-testid={`git-commit-item-${commit.shortHash}`}
                    data-new-commit={isNewCommit ? 'true' : undefined}
                    className={`w-full border-b border-slate-200/75 px-2.5 py-2 text-left transition-colors duration-700 dark:border-slate-800/80 ${
                      isNewCommit
                        ? 'bg-emerald-500/20 text-slate-950 ring-1 ring-inset ring-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-50'
                        : isSelected
                          ? 'bg-sky-500/12 text-slate-950 dark:bg-sky-500/15 dark:text-slate-50'
                          : 'hover:bg-slate-200/45 dark:hover:bg-slate-800/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectCommit(commit.hash)}
                      className="flex w-full items-start gap-1.5 text-left"
                    >
                      <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-[0.75rem] font-medium leading-snug">
                          {renderGitHighlightedLine(commit.subject, searchQuery, activeOff)}
                        </div>
                        {routePreviewToFiles && isSelected && commit.body && (
                          <div className="mt-1 line-clamp-2 text-[0.6875rem] text-slate-600 dark:text-slate-300">
                            {commit.body}
                          </div>
                        )}
                        {commit.refs.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {commit.refs.map((ref) => (
                              <span
                                key={ref}
                                className={`inline-flex items-center gap-0.5 rounded border px-1 py-0 text-[0.59375rem] font-medium ${
                                  ref.startsWith('tag:')
                                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                    : 'border-teal-500/35 bg-teal-500/10 text-teal-800 dark:text-teal-300'
                                }`}
                              >
                                {ref.startsWith('tag:') ? (
                                  <Tag className="h-2.5 w-2.5" />
                                ) : (
                                  <GitBranch className="h-2.5 w-2.5" />
                                )}
                                {ref.replace(/^tag:\s*/, '')}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                          <code className="font-mono text-[0.625rem] text-slate-600 dark:text-slate-300">
                            {commit.shortHash}
                          </code>
                          <span className="truncate">{commit.author}</span>
                          <span>{commit.relativeDate}</span>
                          {(totalAdd > 0 || totalDel > 0) && (
                            <span className="ml-auto font-mono text-[0.625rem]">
                              <span className="text-emerald-600 dark:text-emerald-400">
                                +{totalAdd}
                              </span>
                              {' / '}
                              <span className="text-rose-600 dark:text-rose-400">-{totalDel}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {routePreviewToFiles && commit.files.length > 0 && (
                      <div className="mt-1.5 pl-5">
                        <GitCommitFilesBar
                          files={commit.files}
                          showAllOption={false}
                          selectedFile={
                            activePreviewCommitHash === commit.hash ? activePreviewFile : null
                          }
                          onSelectFile={(path) => {
                            if (path && onOpenDiffInFilesPreview) {
                              setSelectedHash(commit.hash);
                              onOpenDiffInFilesPreview(path, commit.hash);
                            }
                          }}
                          testIdPrefix={`git-linked-files-${commit.shortHash}`}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {showDetail && (
          <div
            ref={detailColRef}
            data-testid="git-diff-viewer"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {!selectedCommit ? (
              <div className="flex flex-1 items-center justify-center p-4 text-xs text-slate-500 dark:text-slate-400">
                Выберите коммит слева, чтобы посмотреть изменения и diff.
              </div>
            ) : (
              <>
                {/* 1. Resizable commit description zone */}
                <div
                  data-testid="git-commit-description-zone"
                  style={{ height: `${clampedDescHeight}px` }}
                  className="shrink-0 overflow-y-auto bg-slate-50/70 p-2.5 dark:bg-slate-900/40"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
                        {selectedCommit.subject}
                      </h3>
                      <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        {selectedCommit.shortHash}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      <span>{selectedCommit.author}</span>
                      <span>{selectedCommit.date}</span>
                      <span className="font-mono">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{parsedDiff.totalAdditions}
                        </span>{' '}
                        <span className="text-rose-600 dark:text-rose-400">
                          -{parsedDiff.totalDeletions}
                        </span>
                      </span>
                    </div>
                    {selectedCommit.body && (
                      <p className="whitespace-pre-wrap text-[0.71875rem] leading-relaxed text-slate-600 dark:text-slate-300">
                        {selectedCommit.body}
                      </p>
                    )}
                  </div>
                </div>

                {/* 2. Height splitter handle */}
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Изменить высоту описания коммита"
                  tabIndex={0}
                  data-testid="git-desc-resize-handle"
                  onPointerDown={handleStartDescResize}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setDescHeightPx((prev) => clampGitDescriptionHeight(prev - 18, detailHeight));
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setDescHeightPx((prev) => clampGitDescriptionHeight(prev + 18, detailHeight));
                    }
                  }}
                  title="Потяните, чтобы изменить высоту описания коммита"
                  className="group relative flex h-1.5 shrink-0 cursor-row-resize items-center justify-center border-y border-slate-300/70 bg-slate-200/60 transition-colors hover:bg-sky-500/25 focus:outline-none dark:border-slate-800 dark:bg-slate-900/80 dark:hover:bg-sky-500/25"
                >
                  <span className="h-0.5 w-10 rounded-full bg-slate-400/70 transition-colors group-hover:bg-sky-500 dark:bg-slate-600" />
                </div>

                {/* 3. Single-line changed-files selector with searchable dropdown */}
                {selectedCommit.files.length > 0 && (
                  <div className="shrink-0 border-b border-slate-200/80 bg-slate-100/50 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <GitCommitFilesBar
                      files={selectedCommit.files}
                      selectedFile={selectedDiffFile}
                      showAllOption
                      onSelectFile={setSelectedDiffFile}
                      testIdPrefix="git-files"
                    />
                  </div>
                )}

                {/* 4. Guaranteed-visible diff area */}
                <div className="min-h-[120px] flex-1 space-y-3 overflow-y-auto p-2 font-mono text-[0.71875rem]">
                  {diffLoading ? (
                    <div className="p-4 text-center font-sans text-xs text-slate-500">
                      Загрузка diff...
                    </div>
                  ) : parsedDiff.files.length === 0 ? (
                    <div className="p-4 text-center font-sans text-xs text-slate-500">
                      Нет текстовых изменений для отображения.
                    </div>
                  ) : (
                    parsedDiff.files.map((file, fIdx) => (
                      <GitDiffSectionView
                        key={`${file.path}-${fIdx}`}
                        file={file}
                        searchQuery={searchQuery}
                        baseOffset={diffFileOffsets[fIdx] ?? commits.length}
                        activeMatch={activeMatch}
                        onFilterByFile={
                          onChangeFileFilter && normalizedFilter !== file.path
                            ? onChangeFileFilter
                            : undefined
                        }
                        onOpenInTree={onOpenFileInTree}
                      />
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
