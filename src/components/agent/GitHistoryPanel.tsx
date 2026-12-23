import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  FileCode2,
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
  collectUniqueCommitPaths,
  extractDiffForFile,
  filterGitHistoryByFile,
  formatGitChangeBadgeLabel,
  normalizeGitRelativePath,
  parseUnifiedDiff,
  type GitHistoryCommit,
} from '../../core/gitHistory';
import { findLineSearchMatches } from '../../core/textSearch';
import { splitTextBySearchQuery } from '../../core/feedSearch';
import type { ProjectSession } from '../../types/mwai';
import { PaneSearchBar } from '../ui/PaneSearchBar';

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
  isDesktop?: boolean;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  A: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  D: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  R: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  C: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  M: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

function renderHighlightedLine(text: string, query: string, activeOffset?: number) {
  if (!query.trim()) return text;
  const { segments: parts } = splitTextBySearchQuery(text, query);
  let cursor = 0;
  return parts.map((part, idx) => {
    const start = cursor;
    cursor += part.text.length;
    if (!part.isMatch) return <React.Fragment key={idx}>{part.text}</React.Fragment>;
    const isActive = activeOffset !== undefined && start === activeOffset;
    return (
      <mark
        key={idx}
        data-active-match={isActive ? 'true' : undefined}
        className={
          isActive
            ? 'rounded-[2px] bg-amber-400 px-0.5 text-slate-950 ring-1 ring-amber-600/60'
            : 'rounded-[2px] bg-amber-300/60 px-0.5 text-slate-950 dark:bg-amber-400/35 dark:text-amber-50'
        }
      >
        {part.text}
      </mark>
    );
  });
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
  isDesktop = true,
}: GitHistoryPanelProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const diffScrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(640);
  const [commits, setCommits] = useState<GitHistoryCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingDemoData, setUsingDemoData] = useState(false);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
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

  const isAutoSingle = containerWidth < 520;
  const normalizedFilter = fileFilter ? normalizeGitRelativePath(fileFilter) : null;

  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        if (onLoadHistory && project.rootPath?.trim()) {
          const rows = await onLoadHistory(project.id, normalizedFilter);
          if (cancelled) return;
          setCommits(rows);
          setUsingDemoData(false);
          setSelectedHash((prev) =>
            prev && rows.some((r) => r.hash === prev) ? prev : (rows[0]?.hash ?? null),
          );
          return;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }

      const demoAll = buildDemoGitHistory(project);
      const filtered = filterGitHistoryByFile(demoAll, normalizedFilter);
      if (cancelled) return;
      setCommits(filtered);
      setUsingDemoData(true);
      setSelectedHash((prev) =>
        prev && filtered.some((r) => r.hash === prev) ? prev : (filtered[0]?.hash ?? null),
      );
    };

    void load().finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [project.id, project.rootPath, project.gitBranch, project.gitDirOverride, normalizedFilter, onLoadHistory, refreshTick]);

  const selectedCommit = useMemo(
    () => commits.find((c) => c.hash === selectedHash) ?? commits[0] ?? null,
    [commits, selectedHash],
  );

  useEffect(() => {
    setSelectedDiffFile(normalizedFilter);
  }, [normalizedFilter, selectedCommit?.hash]);

  useEffect(() => {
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

    if (!onLoadCommitDiff) {
      setDiffText('');
      return;
    }

    setDiffLoading(true);
    void onLoadCommitDiff(project.id, selectedCommit.hash, activeFile)
      .then((raw) => {
        if (!cancelled) setDiffText(raw);
      })
      .catch((err) => {
        if (!cancelled) setDiffText(`Ошибка загрузки diff: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [project.id, selectedCommit, selectedDiffFile, onLoadCommitDiff]);

  const parsedDiff = useMemo(() => parseUnifiedDiff(diffText), [diffText]);
  const allFilePaths = useMemo(() => collectUniqueCommitPaths(commits), [commits]);

  const flatSearchableLines = useMemo(() => {
    const out: string[] = [];
    for (const c of commits) {
      out.push(`${c.shortHash} ${c.subject} ${c.author}`);
    }
    for (const f of parsedDiff.files) {
      out.push(f.path);
      for (const l of f.lines) out.push(l.text);
    }
    return out;
  }, [commits, parsedDiff]);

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

  const commitOffsetBase = 0;
  const diffFileOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = commits.length;
    for (const f of parsedDiff.files) {
      offsets.push(cursor);
      cursor += 1 + f.lines.length;
    }
    return offsets;
  }, [commits.length, parsedDiff.files]);

  const showList = !isAutoSingle || narrowView === 'list';
  const showDetail = !isAutoSingle || narrowView === 'detail';

  const handleSelectCommit = (hash: string) => {
    setSelectedHash(hash);
    if (isAutoSingle) setNarrowView('detail');
  };

  return (
    <div
      ref={rootRef}
      data-testid="git-history-panel"
      data-search-zone="git"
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
          ) : (
            <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
              Вся история ({commits.length})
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
            <select
              aria-label="Фильтр истории по файлу"
              data-testid="git-file-filter-select"
              value=""
              onChange={(e) => {
                if (e.target.value) onChangeFileFilter(e.target.value);
              }}
              className="h-6 max-w-[128px] rounded border border-slate-300/80 bg-white/80 px-1 text-[0.65625rem] text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="">По файлу...</option>
              {allFilePaths.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            data-testid="git-search-toggle-btn"
            onClick={() => {
              if (!searchOpen) {
                setSearchOpen(true);
              }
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

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showList && (
          <div
            data-testid="git-commit-list"
            className={`${
              isAutoSingle ? 'w-full' : 'w-[38%] min-w-[210px] max-w-[340px] border-r border-slate-300/60 dark:border-slate-800'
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
                const lineIndex = commitOffsetBase + cIdx;
                const activeOff =
                  activeMatch && activeMatch.lineIndex === lineIndex ? activeMatch.startIndex : undefined;
                const totalAdd = commit.files.reduce((s, f) => s + f.additions, 0);
                const totalDel = commit.files.reduce((s, f) => s + f.deletions, 0);
                return (
                  <button
                    key={commit.hash}
                    type="button"
                    data-testid={`git-commit-item-${commit.shortHash}`}
                    onClick={() => handleSelectCommit(commit.hash)}
                    className={`w-full border-b border-slate-200/75 px-2.5 py-2 text-left transition-colors dark:border-slate-800/80 ${
                      isSelected
                        ? 'bg-sky-500/12 text-slate-950 dark:bg-sky-500/15 dark:text-slate-50'
                        : 'hover:bg-slate-200/45 dark:hover:bg-slate-800/45'
                    }`}
                  >
                    <div className="flex items-start gap-1.5">
                      <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-[0.75rem] font-medium leading-snug">
                          {renderHighlightedLine(commit.subject, searchQuery, activeOff)}
                        </div>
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
                              <span className="text-emerald-600 dark:text-emerald-400">+{totalAdd}</span>
                              {' / '}
                              <span className="text-rose-600 dark:text-rose-400">-{totalDel}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {showDetail && (
          <div
            ref={diffScrollRef}
            data-testid="git-diff-viewer"
            className="flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            {!selectedCommit ? (
              <div className="flex flex-1 items-center justify-center p-4 text-xs text-slate-500 dark:text-slate-400">
                Выберите коммит слева, чтобы посмотреть изменения и diff.
              </div>
            ) : (
              <>
                <div className="shrink-0 space-y-2 border-b border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
                      {selectedCommit.subject}
                    </h3>
                    <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      {selectedCommit.shortHash}
                    </span>
                  </div>
                  {selectedCommit.body && (
                    <p className="text-[0.71875rem] text-slate-600 dark:text-slate-300">
                      {selectedCommit.body}
                    </p>
                  )}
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

                  {selectedCommit.files.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setSelectedDiffFile(null)}
                        className={`rounded border px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors ${
                          !selectedDiffFile
                            ? 'border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200'
                            : 'border-slate-300/70 bg-white/70 text-slate-600 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                        }`}
                      >
                        Все файлы ({selectedCommit.files.length})
                      </button>
                      {selectedCommit.files.map((f) => {
                        const active = selectedDiffFile === f.path;
                        return (
                          <button
                            key={f.path}
                            type="button"
                            data-testid={`git-diff-file-chip-${f.path}`}
                            onClick={() => setSelectedDiffFile(active ? null : f.path)}
                            title={`${formatGitChangeBadgeLabel(f.status)}: ${f.path}`}
                            className={`inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[0.65625rem] transition-colors ${
                              active
                                ? 'border-sky-500/40 bg-sky-500/15 text-sky-900 dark:text-sky-100'
                                : 'border-slate-300/70 bg-white/70 text-slate-700 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                            }`}
                          >
                            <span
                              className={`rounded border px-1 font-mono text-[0.5625rem] leading-tight ${
                                STATUS_BADGE_CLASS[f.status] ?? STATUS_BADGE_CLASS.M
                              }`}
                            >
                              {f.status}
                            </span>
                            <span className="truncate">{f.path}</span>
                            <span className="font-mono text-[0.59375rem] text-emerald-600 dark:text-emerald-400">
                              +{f.additions}
                            </span>
                            <span className="font-mono text-[0.59375rem] text-rose-600 dark:text-rose-400">
                              -{f.deletions}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="min-h-0 flex-1 space-y-3 p-2 font-mono text-[0.71875rem]">
                  {diffLoading ? (
                    <div className="p-4 text-center font-sans text-xs text-slate-500">
                      Загрузка diff...
                    </div>
                  ) : parsedDiff.files.length === 0 ? (
                    <div className="p-4 text-center font-sans text-xs text-slate-500">
                      Нет текстовых изменений для отображения.
                    </div>
                  ) : (
                    parsedDiff.files.map((file, fIdx) => {
                      const baseOffset = diffFileOffsets[fIdx] ?? commits.length;
                      const headerActiveOff =
                        activeMatch && activeMatch.lineIndex === baseOffset
                          ? activeMatch.startIndex
                          : undefined;
                      return (
                        <div
                          key={`${file.path}-${fIdx}`}
                          data-testid={`git-diff-section-${file.path}`}
                          className="overflow-hidden rounded-lg border border-slate-300/75 bg-white/80 dark:border-slate-800 dark:bg-slate-950/70"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-[0.6875rem] dark:border-slate-800 dark:bg-slate-900/90">
                            <div className="flex min-w-0 items-center gap-1.5 font-sans font-medium text-slate-800 dark:text-slate-200">
                              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                              <span className="truncate">
                                {renderHighlightedLine(file.path, searchQuery, headerActiveOff)}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-mono text-[0.625rem]">
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  +{file.additions}
                                </span>{' '}
                                <span className="text-rose-600 dark:text-rose-400">
                                  -{file.deletions}
                                </span>
                              </span>
                              {onChangeFileFilter && normalizedFilter !== file.path && (
                                <button
                                  type="button"
                                  onClick={() => onChangeFileFilter(file.path)}
                                  title="Показать историю только этого файла"
                                  className="rounded border border-slate-300/80 px-1.5 py-0.5 font-sans text-[0.625rem] text-slate-600 hover:bg-slate-200/80 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  История
                                </button>
                              )}
                              {onOpenFileInTree && (
                                <button
                                  type="button"
                                  onClick={() => onOpenFileInTree(file.path)}
                                  title="Открыть файл в дереве проекта"
                                  className="rounded border border-slate-300/80 px-1.5 py-0.5 font-sans text-[0.625rem] text-slate-600 hover:bg-slate-200/80 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  Открыть
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-[0.6875rem] leading-[1.45]">
                              <tbody>
                                {file.lines.map((line, lIdx) => {
                                  if (line.kind === 'meta') return null;
                                  const globalLineIdx = baseOffset + 1 + lIdx;
                                  const lineActiveOff =
                                    activeMatch && activeMatch.lineIndex === globalLineIdx
                                      ? activeMatch.startIndex
                                      : undefined;

                                  if (line.kind === 'hunk') {
                                    return (
                                      <tr
                                        key={lIdx}
                                        className="bg-sky-500/10 text-sky-800 dark:bg-sky-500/12 dark:text-sky-300"
                                      >
                                        <td
                                          colSpan={3}
                                          className="whitespace-pre px-2 py-0.5 font-mono text-[0.65625rem]"
                                        >
                                          {renderHighlightedLine(
                                            line.text,
                                            searchQuery,
                                            lineActiveOff,
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  }

                                  const rowBg =
                                    line.kind === 'add'
                                      ? 'bg-emerald-500/12 text-emerald-950 dark:bg-emerald-500/15 dark:text-emerald-100'
                                      : line.kind === 'del'
                                        ? 'bg-rose-500/12 text-rose-950 dark:bg-rose-500/15 dark:text-rose-100'
                                        : 'text-slate-700 dark:text-slate-300';
                                  const gutterChar =
                                    line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';

                                  return (
                                    <tr key={lIdx} className={rowBg}>
                                      <td className="w-9 select-none border-r border-slate-200/60 px-1.5 text-right text-[0.625rem] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
                                        {line.oldLine ?? ''}
                                      </td>
                                      <td className="w-9 select-none border-r border-slate-200/60 px-1.5 text-right text-[0.625rem] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
                                        {line.newLine ?? ''}
                                      </td>
                                      <td className="whitespace-pre px-2 py-0">
                                        <span className="mr-1.5 inline-block w-2 select-none opacity-65">
                                          {gutterChar}
                                        </span>
                                        {renderHighlightedLine(
                                          line.text,
                                          searchQuery,
                                          lineActiveOff,
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
