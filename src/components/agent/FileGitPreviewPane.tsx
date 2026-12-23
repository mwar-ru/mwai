import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitCommitHorizontal,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  buildDemoGitHistory,
  extractDiffForFile,
  filterGitHistoryByFile,
  isNotGitRepositoryError,
  normalizeGitRelativePath,
  parseUnifiedDiff,
  type GitHistoryCommit,
} from '../../core/gitHistory';
import type { ProjectSession } from '../../types/mwai';
import { SearchableListPopover, type SearchableListItem } from '../ui/SearchableListPopover';
import { GitDiffSectionView } from './GitDiffSectionView';

interface FileGitPreviewPaneProps {
  project: ProjectSession;
  filePath: string;
  selectedCommitHash: string | null;
  onSelectCommitHash: (hash: string | null) => void;
  onLoadHistory?: (projectId: string, filePath: string | null) => Promise<GitHistoryCommit[]>;
  onLoadCommitDiff?: (projectId: string, hash: string, filePath: string | null) => Promise<string>;
  onOpenFullGitHistory?: (filePath: string) => void;
}

export function FileGitPreviewPane({
  project,
  filePath,
  selectedCommitHash,
  onSelectCommitHash,
  onLoadHistory,
  onLoadCommitDiff,
  onOpenFullGitHistory,
}: FileGitPreviewPaneProps) {
  const [commits, setCommits] = useState<GitHistoryCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [repoMissing, setRepoMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [diffText, setDiffText] = useState('');
  const [diffLoading, setDiffLoading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const pickerBtnRef = useRef<HTMLButtonElement | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;
  const onLoadHistoryRef = useRef(onLoadHistory);
  onLoadHistoryRef.current = onLoadHistory;
  const onLoadCommitDiffRef = useRef(onLoadCommitDiff);
  onLoadCommitDiffRef.current = onLoadCommitDiff;
  const onSelectCommitHashRef = useRef(onSelectCommitHash);
  onSelectCommitHashRef.current = onSelectCommitHash;

  const normalizedPath = normalizeGitRelativePath(filePath);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRepoMissing(false);
    setLoadError(null);

    const load = async () => {
      const currentProject = projectRef.current;
      const loader = onLoadHistoryRef.current;
      try {
        if (loader && currentProject.rootPath?.trim()) {
          const rows = await loader(currentProject.id, normalizedPath);
          if (cancelled) return;
          setCommits(rows);
          if (rows.length > 0 && (!selectedCommitHash || !rows.some((r) => r.hash === selectedCommitHash))) {
            onSelectCommitHashRef.current(rows[0].hash);
          }
          return;
        }
      } catch (err) {
        if (cancelled) return;
        if (isNotGitRepositoryError(err)) {
          setRepoMissing(true);
          setLoadError(null);
        } else {
          setRepoMissing(false);
          setLoadError(err instanceof Error ? err.message : String(err));
        }
        setCommits([]);
        onSelectCommitHashRef.current(null);
        return;
      }

      const demoAll = buildDemoGitHistory(currentProject);
      const filtered = filterGitHistoryByFile(demoAll, normalizedPath);
      if (cancelled) return;
      setCommits(filtered);
      if (filtered.length > 0 && (!selectedCommitHash || !filtered.some((r) => r.hash === selectedCommitHash))) {
        onSelectCommitHashRef.current(filtered[0].hash);
      }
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
    normalizedPath,
    refreshTick,
  ]);

  const activeIndex = useMemo(() => {
    if (commits.length === 0) return -1;
    const found = selectedCommitHash ? commits.findIndex((c) => c.hash === selectedCommitHash) : -1;
    return found >= 0 ? found : 0;
  }, [commits, selectedCommitHash]);

  const activeCommit = activeIndex >= 0 ? commits[activeIndex] : null;

  useEffect(() => {
    let cancelled = false;
    if (!activeCommit) {
      setDiffText('');
      return;
    }

    if (activeCommit.diff !== undefined) {
      setDiffText(extractDiffForFile(activeCommit.diff, normalizedPath));
      setDiffLoading(false);
      return;
    }

    const diffLoader = onLoadCommitDiffRef.current;
    if (!diffLoader) {
      setDiffText('');
      return;
    }

    setDiffLoading(true);
    void diffLoader(project.id, activeCommit.hash, normalizedPath)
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
  }, [project.id, activeCommit?.hash, activeCommit?.diff, normalizedPath]);

  const parsedDiff = useMemo(() => parseUnifiedDiff(diffText), [diffText]);

  const commitItems = useMemo<SearchableListItem<string>[]>(
    () =>
      commits.map((c, idx) => {
        const fStats = c.files.find(
          (f) => normalizeGitRelativePath(f.path).toLowerCase() === normalizedPath.toLowerCase(),
        );
        return {
          id: c.hash,
          value: c.hash,
          searchText: `${c.shortHash} ${c.subject} ${c.author} ${c.relativeDate}`,
          active: idx === activeIndex,
          label: (
            <span className="flex min-w-0 items-center gap-1.5">
              <code className="shrink-0 font-mono text-[0.625rem] text-teal-700 dark:text-teal-300">
                {c.shortHash}
              </code>
              <span className="truncate">{c.subject}</span>
            </span>
          ),
          sublabel: `${c.author} · ${c.relativeDate}`,
          trailing: fStats ? (
            <span className="font-mono text-[0.59375rem]">
              <span className="text-emerald-600 dark:text-emerald-400">+{fStats.additions}</span>{' '}
              <span className="text-rose-600 dark:text-rose-400">-{fStats.deletions}</span>
            </span>
          ) : undefined,
        };
      }),
    [commits, activeIndex, normalizedPath],
  );

  // Commits are newest-first: Prev = newer (index - 1), Next = older (index + 1)
  const canGoNewer = activeIndex > 0;
  const canGoOlder = activeIndex >= 0 && activeIndex < commits.length - 1;

  return (
    <div
      data-testid="files-preview-git-pane"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* Compact version jump bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 rounded-lg border border-slate-300/75 bg-slate-100/70 px-1.5 py-1 text-[0.65625rem] dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button
            type="button"
            data-testid="files-preview-git-newer"
            disabled={!canGoNewer}
            onClick={() => canGoNewer && onSelectCommitHash(commits[activeIndex - 1].hash)}
            title="Более новая версия"
            aria-label="Более новая версия"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300/80 bg-white/80 text-slate-700 hover:bg-slate-200/70 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            data-testid="files-preview-git-older"
            disabled={!canGoOlder}
            onClick={() => canGoOlder && onSelectCommitHash(commits[activeIndex + 1].hash)}
            title="Более старая версия"
            aria-label="Более старая версия"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300/80 bg-white/80 text-slate-700 hover:bg-slate-200/70 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
          >
            <ChevronRight className="h-3 w-3" />
          </button>

          <button
            ref={pickerBtnRef}
            type="button"
            data-testid="files-preview-git-commit-btn"
            disabled={commits.length === 0}
            aria-haspopup="listbox"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((v) => !v)}
            className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded border border-slate-300/80 bg-white/85 px-1.5 py-0.5 text-left text-slate-800 hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:hover:bg-slate-900"
          >
            <span className="flex min-w-0 items-center gap-1">
              <GitCommitHorizontal className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
              {activeCommit ? (
                <>
                  <code className="shrink-0 font-mono text-[0.625rem] text-teal-700 dark:text-teal-300">
                    {activeCommit.shortHash}
                  </code>
                  <span className="truncate">{activeCommit.subject}</span>
                </>
              ) : (
                <span className="text-slate-500">
                  {loading
                    ? 'Загрузка истории…'
                    : repoMissing
                      ? 'Репозиторий не подключён'
                      : 'Нет коммитов'}
                </span>
              )}
            </span>
            {commits.length > 0 && (
              <span className="flex shrink-0 items-center gap-0.5 font-mono text-[0.59375rem] text-slate-500">
                {activeIndex + 1}/{commits.length}
                <ChevronDown className="h-2.5 w-2.5" />
              </span>
            )}
          </button>

          <SearchableListPopover
            open={pickerOpen}
            anchorEl={pickerBtnRef.current}
            onClose={() => setPickerOpen(false)}
            items={commitItems}
            onSelect={(item) => {
              onSelectCommitHash(item.value);
              setPickerOpen(false);
            }}
            placeholder="Поиск версии… (↑↓, Enter)"
            emptyText="Коммиты не найдены"
            align="left"
            minWidth={260}
            maxWidth={380}
            testId="files-preview-git-commit-menu"
            searchInputTestId="files-preview-git-commit-search"
            header={
              <div className="flex items-center justify-between px-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Версии файла ({commits.length})
                </span>
                <span>↑↓ · Enter</span>
              </div>
            }
          />
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onOpenFullGitHistory && (
            <button
              type="button"
              data-testid="files-preview-open-full-git"
              onClick={() => onOpenFullGitHistory(normalizedPath)}
              title="Открыть полную вкладку История Git для этого файла"
              className="rounded border border-slate-300/80 bg-white/80 px-1.5 py-0.5 text-[0.625rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
            >
              Вкладка Git
            </button>
          )}
          <button
            type="button"
            onClick={() => setRefreshTick((n) => n + 1)}
            title="Обновить версии файла"
            aria-label="Обновить версии файла"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Scrollable diff for the selected file version */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && commits.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">Загрузка версий Git…</div>
        ) : repoMissing ? (
          <div
            data-testid="files-git-not-repo-placeholder"
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300/80 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
          >
            <History className="h-5 w-5 opacity-60" />
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Git-репозиторий не подключён
            </span>
            <span>Для этого проекта история версий пока недоступна.</span>
          </div>
        ) : loadError ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
            {loadError}
          </div>
        ) : !activeCommit ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300/80 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <History className="h-5 w-5 opacity-60" />
            <span>Для этого файла коммиты не найдены (возможно, он не отслеживается Git).</span>
          </div>
        ) : diffLoading ? (
          <div className="p-4 text-center text-xs text-slate-500">Загрузка diff…</div>
        ) : parsedDiff.files.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            В этом коммите нет текстового diff для файла.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-1 text-[0.65625rem] text-slate-500 dark:text-slate-400">
              <span>{activeCommit.author}</span>
              <span>{activeCommit.relativeDate}</span>
              <span className="font-mono">
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{parsedDiff.totalAdditions}
                </span>{' '}
                <span className="text-rose-600 dark:text-rose-400">
                  -{parsedDiff.totalDeletions}
                </span>
              </span>
            </div>
            {parsedDiff.files.map((file, idx) => (
              <GitDiffSectionView key={`${file.path}-${idx}`} file={file} hideHeader />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
