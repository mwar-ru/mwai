import React, { useEffect, useState } from 'react';
import { Eye, FolderGit2, Layers, RefreshCw, X } from 'lucide-react';
import {
  createProjectManagerCrossAccessConfig,
  normalizeCrossAccessConfig,
  normalizeRemoteRepoKey,
  normalizeRemoteRepoSlug,
} from '../../core/crossAccess';
import {
  buildRemoteRepoPlaceholder,
  ensureGitConnections,
  formatGitConnectionDisplayName,
  getDefaultGitConnection,
  resolveGitConnectionById,
} from '../../core/gitConnections';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { normalizeRemoteRepoInput } from '../../core/watchKnowledge';
import type {
  AgentPolicy,
  CrossAccessMode,
  CrossProjectAccessConfig,
  CrossProjectScope,
  GitServiceConnection,
  ProjectSession,
  RemoteGitRepoSummary,
} from '../../types/mwai';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { PathPickerInput } from '../ui/PathPickerInput';

interface ProjectPickerModalProps {
  open: boolean;
  allProjects?: ProjectSession[];
  gitConnections?: GitServiceConnection[];
  onClose: () => void;
  onListRemoteUserRepos?: (opts?: {
    query?: string;
    limit?: number;
    connectionId?: string;
  }) => Promise<RemoteGitRepoSummary[]>;
  onCreateProject: (data: {
    name: string;
    rootPath: string;
    gitDirOverride?: string;
    remoteRepo?: string;
    gitConnectionId?: string;
    initialPolicy?: AgentPolicy;
    crossAccess?: CrossProjectAccessConfig;
  }) => void;
}

export function ProjectPickerModal({
  open,
  allProjects = [],
  gitConnections: gitConnectionsProp,
  onClose,
  onListRemoteUserRepos,
  onCreateProject,
}: ProjectPickerModalProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [remoteRepo, setRemoteRepo] = useState('');
  const [gitConnectionId, setGitConnectionId] = useState('');
  const [gitDirOverride, setGitDirOverride] = useState('');
  const [watchOnlyMode, setWatchOnlyMode] = useState(false);
  const [managerMode, setManagerMode] = useState(false);
  const [crossConfig, setCrossConfig] = useState<CrossProjectAccessConfig>(() =>
    createProjectManagerCrossAccessConfig(),
  );
  const [availableRemoteRepos, setAvailableRemoteRepos] = useState<RemoteGitRepoSummary[]>([]);
  const [remoteReposBusy, setRemoteReposBusy] = useState(false);
  const [remoteReposError, setRemoteReposError] = useState<string | null>(null);
  const [manualRemoteRepoInput, setManualRemoteRepoInput] = useState('');
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      const timer = window.setTimeout(() => {
        setMounted(false);
        setClosing(false);
      }, 155);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted]);

  if (!mounted) return null;

  const normalizedConnections = ensureGitConnections({ gitConnections: gitConnectionsProp });
  const defaultConnection = getDefaultGitConnection({ gitConnections: normalizedConnections });
  const selectedConnection = resolveGitConnectionById(gitConnectionId, {
    gitConnections: normalizedConnections,
  });
  const remotePlaceholder = buildRemoteRepoPlaceholder({
    connection: selectedConnection,
    projectName: name,
    includeUrlHint: true,
  });
  const manualRemotePlaceholder = `${selectedConnection.owner || 'owner'}/repo`;

  const normalizedRemote = normalizeRemoteRepoInput(remoteRepo);
  const canSubmit =
    name.trim().length > 0 &&
    (managerMode || rootPath.trim().length > 0 || normalizedRemote.length > 0);

  const selectedProjectIds = new Set(crossConfig.allowedProjectIds ?? []);
  const selectedRemoteKeys = new Set(
    (crossConfig.allowedRemoteRepos ?? []).map((r) => normalizeRemoteRepoKey(r)).filter(Boolean),
  );

  const toggleProject = (id: string) => {
    setCrossConfig((prev) => {
      const next = new Set(prev.allowedProjectIds ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, projectsScope: 'selected', allowedProjectIds: Array.from(next) };
    });
  };

  const toggleRemoteRepo = (slugRaw: string) => {
    const slug = normalizeRemoteRepoSlug(slugRaw);
    const key = normalizeRemoteRepoKey(slug);
    if (!slug || !key) return;
    setCrossConfig((prev) => {
      const list = prev.allowedRemoteRepos ?? [];
      const exists = list.some((item) => normalizeRemoteRepoKey(item) === key);
      return {
        ...prev,
        remoteReposEnabled: true,
        remoteReposScope: 'selected',
        allowedRemoteRepos: exists
          ? list.filter((item) => normalizeRemoteRepoKey(item) !== key)
          : [...list, slug],
      };
    });
  };

  const addManualRemoteRepo = () => {
    const slug = normalizeRemoteRepoSlug(manualRemoteRepoInput);
    if (!slug || !slug.includes('/')) {
      setRemoteReposError('Укажите репозиторий в формате owner/repo или URL.');
      return;
    }
    setRemoteReposError(null);
    const key = normalizeRemoteRepoKey(slug);
    setCrossConfig((prev) => {
      const list = prev.allowedRemoteRepos ?? [];
      if (list.some((item) => normalizeRemoteRepoKey(item) === key)) return prev;
      return {
        ...prev,
        remoteReposEnabled: true,
        remoteReposScope: 'selected',
        allowedRemoteRepos: [...list, slug],
      };
    });
    setManualRemoteRepoInput('');
  };

  const loadRemoteRepos = async () => {
    if (!onListRemoteUserRepos) return;
    setRemoteReposBusy(true);
    setRemoteReposError(null);
    try {
      const repos = await onListRemoteUserRepos({ limit: 80 });
      setAvailableRemoteRepos(repos);
      if (repos.length === 0) {
        setRemoteReposError('Репозитории по токену не найдены.');
      }
    } catch (err) {
      setRemoteReposError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoteReposBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Открыть папку проекта"
      {...backdropClose}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px] ${
        closing ? 'mwai-anim-backdrop-out' : 'mwai-anim-backdrop-in'
      }`}
    >
      <div
        className={`flex mwai-modal-max-h w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950 ${
          closing ? 'mwai-anim-modal-out' : 'mwai-anim-modal-in'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800/80">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Открыть или добавить проект
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть выбор папки проекта"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSubmit) return;
            const cleanRoot = rootPath.trim();
            onCreateProject({
              name: name.trim(),
              rootPath: cleanRoot,
              remoteRepo: normalizedRemote || undefined,
              gitConnectionId: gitConnectionId.trim() || undefined,
              gitDirOverride: gitDirOverride.trim() || undefined,
              initialPolicy: managerMode
                ? 'auto'
                : watchOnlyMode || !cleanRoot
                  ? 'watch'
                  : 'auto',
              crossAccess: managerMode
                ? normalizeCrossAccessConfig({ ...crossConfig, isManagerMode: true })
                : undefined,
            });
            setName('');
            setRootPath('');
            setRemoteRepo('');
            setGitConnectionId('');
            setGitDirOverride('');
            setWatchOnlyMode(false);
            setManagerMode(false);
            setCrossConfig(createProjectManagerCrossAccessConfig());
            setAvailableRemoteRepos([]);
            setRemoteReposError(null);
            setManualRemoteRepoInput('');
            onClose();
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-3.5 p-5 text-xs"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 dark:text-slate-100">
                    Менеджер проектов (доступ к нескольким проектам и репо)
                  </div>
                  <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Рабочая область без обязательной папки: управляет выбранными или всеми проектами и репо по токену
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="proj-manager-mode-toggle"
                aria-label="Создать проект в режиме Менеджер проектов"
                checked={managerMode}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setManagerMode(checked);
                  if (checked) {
                    setWatchOnlyMode(false);
                    setCrossConfig(createProjectManagerCrossAccessConfig());
                  }
                }}
                className="h-4 w-4 accent-sky-600 shrink-0"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 dark:text-slate-100">
                    Режим Watch / Слежение (только чтение)
                  </div>
                  <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Можно следить за удалённым Git/CI даже без локальной папки проекта
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="proj-watch-only-toggle"
                aria-label="Создать проект в режиме Watch"
                checked={watchOnlyMode}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setWatchOnlyMode(checked);
                  if (checked) setManagerMode(false);
                }}
                className="h-4 w-4 accent-teal-600 shrink-0"
              />
            </div>
          </div>

          {managerMode && (
            <div
              data-testid="proj-picker-manager-config"
              className="space-y-2.5 rounded-lg border border-sky-500/35 bg-sky-500/5 p-3 dark:border-sky-400/30 dark:bg-sky-500/10"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Настройка доступа Менеджера проектов
                </span>
                <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                  По умолчанию — только чтение
                </span>
              </div>

              {/* Local projects */}
              <div className="space-y-1.5 rounded-md border border-slate-200 bg-white/85 p-2 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Локальные проекты mwai
                  </span>
                  <div className="inline-flex gap-0.5 rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                    {(
                      [
                        { value: 'all', label: 'Все' },
                        { value: 'selected', label: 'Выбранные' },
                        { value: 'none', label: 'Без других' },
                      ] as Array<{ value: CrossProjectScope; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={crossConfig.projectsScope === opt.value}
                        onClick={() =>
                          setCrossConfig((prev) => ({ ...prev, projectsScope: opt.value }))
                        }
                        className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium ${
                          crossConfig.projectsScope === opt.value
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {crossConfig.projectsScope !== 'none' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        Режим работы с проектами:
                      </span>
                      <div className="inline-flex gap-0.5 rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                        {(
                          [
                            { value: 'read', label: 'Только чтение' },
                            { value: 'read_write', label: 'Чтение и редактирование' },
                          ] as Array<{ value: CrossAccessMode; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={crossConfig.projectsMode === opt.value}
                            onClick={() =>
                              setCrossConfig((prev) => ({ ...prev, projectsMode: opt.value }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium ${
                              crossConfig.projectsMode === opt.value
                                ? opt.value === 'read_write'
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-sky-600 text-white'
                                : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {crossConfig.projectsScope === 'selected' && (
                      <div className="max-h-28 space-y-1 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-1.5 dark:border-slate-800 dark:bg-slate-900/70">
                        {allProjects.length === 0 ? (
                          <div className="text-[0.65625rem] text-slate-500">
                            Сохранённых проектов пока нет.
                          </div>
                        ) : (
                          allProjects.map((p) => (
                            <label key={p.id} className="flex items-center gap-2 px-1 py-0.5">
                              <input
                                type="checkbox"
                                checked={selectedProjectIds.has(p.id)}
                                onChange={() => toggleProject(p.id)}
                                className="h-3.5 w-3.5 accent-sky-600"
                              />
                              <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                {p.name}
                              </span>
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Remote repositories */}
              <div className="space-y-1.5 rounded-md border border-slate-200 bg-white/85 p-2 dark:border-slate-800 dark:bg-slate-950/70">
                <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={crossConfig.remoteReposEnabled}
                    onChange={(e) =>
                      setCrossConfig((prev) => ({
                        ...prev,
                        remoteReposEnabled: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  Доступ к репозиториям аккаунта через Git-токен (даже без локальной папки)
                </label>

                {crossConfig.remoteReposEnabled && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="inline-flex gap-0.5 rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                        {(
                          [
                            { value: 'all', label: 'Все репозитории' },
                            { value: 'selected', label: 'Выбранные' },
                          ] as Array<{ value: 'all' | 'selected'; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={crossConfig.remoteReposScope === opt.value}
                            onClick={() =>
                              setCrossConfig((prev) => ({
                                ...prev,
                                remoteReposScope: opt.value,
                              }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium ${
                              crossConfig.remoteReposScope === opt.value
                                ? 'bg-sky-600 text-white'
                                : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="inline-flex gap-0.5 rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                        {(
                          [
                            { value: 'read', label: 'Только чтение' },
                            { value: 'read_write', label: 'Чтение и управление' },
                          ] as Array<{ value: CrossAccessMode; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={crossConfig.remoteReposMode === opt.value}
                            onClick={() =>
                              setCrossConfig((prev) => ({
                                ...prev,
                                remoteReposMode: opt.value,
                              }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium ${
                              crossConfig.remoteReposMode === opt.value
                                ? opt.value === 'read_write'
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-sky-600 text-white'
                                : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {crossConfig.remoteReposScope === 'selected' && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={manualRemoteRepoInput}
                            onChange={(e) => setManualRemoteRepoInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addManualRemoteRepo();
                              }
                            }}
                            placeholder={manualRemotePlaceholder}
                            className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={addManualRemoteRepo}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Добавить
                          </button>
                          {onListRemoteUserRepos && (
                            <button
                              type="button"
                              disabled={remoteReposBusy}
                              onClick={() => void loadRemoteRepos()}
                              className="inline-flex items-center gap-1 rounded border border-sky-500/45 bg-sky-500/10 px-2 py-1 text-[0.6875rem] font-medium text-sky-700 dark:text-sky-200"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${remoteReposBusy ? 'animate-spin' : ''}`}
                              />
                              Загрузить репо
                            </button>
                          )}
                        </div>
                        {remoteReposError && (
                          <div className="text-[0.65625rem] text-rose-600 dark:text-rose-300">
                            {remoteReposError}
                          </div>
                        )}
                        {(crossConfig.allowedRemoteRepos ?? []).length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {(crossConfig.allowedRemoteRepos ?? []).map((slug) => (
                              <span
                                key={slug}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[0.625rem] dark:border-slate-700 dark:bg-slate-900"
                              >
                                {slug}
                                <button
                                  type="button"
                                  aria-label={`Убрать ${slug}`}
                                  onClick={() => toggleRemoteRepo(slug)}
                                  className="text-slate-400 hover:text-rose-500"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        {availableRemoteRepos.length > 0 && (
                          <div className="max-h-28 space-y-1 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-1.5 dark:border-slate-800 dark:bg-slate-900">
                            {availableRemoteRepos.map((repo) => (
                              <label
                                key={repo.fullName}
                                className="flex items-center gap-2 px-1 py-0.5"
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedRemoteKeys.has(
                                    normalizeRemoteRepoKey(repo.fullName),
                                  )}
                                  onChange={() => toggleRemoteRepo(repo.fullName)}
                                  className="h-3.5 w-3.5 accent-sky-600"
                                />
                                <span className="truncate font-mono text-[0.65625rem]">
                                  {repo.fullName}
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="proj-name-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Название проекта
            </label>
            <input
              id="proj-name-input"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={managerMode ? 'Например: Workspace Manager' : 'Например: my-tauri-service'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="proj-path-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Путь к рабочей папке проекта{' '}
              {(watchOnlyMode || managerMode || normalizedRemote.length > 0) && (
                <span className="font-normal text-slate-400">
                  {managerMode ? '(опционально для Менеджера)' : '(опционально для Watch)'}
                </span>
              )}
            </label>
            <PathPickerInput
              id="proj-path-input"
              mode="directory"
              required={!watchOnlyMode && !managerMode && normalizedRemote.length === 0}
              value={rootPath}
              onChange={(nextPath) => {
                setRootPath(nextPath);
                if (!name.trim()) {
                  const parts = nextPath.replace(/[/\\]+$/, '').split(/[/\\]/);
                  const folderName = parts[parts.length - 1];
                  if (folderName) setName(folderName);
                }
              }}
              dialogTitle="Выберите рабочую папку проекта"
              placeholder="C:\Projects\my-tauri-service"
              ariaLabel="Путь к рабочей папке проекта"
              testId="proj-root-path-input"
            />
          </div>

          {normalizedConnections.length > 1 && (
            <div>
              <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Git-сервис проекта
              </span>
              <AnimatedSelect<string>
                value={gitConnectionId}
                onChange={setGitConnectionId}
                ariaLabel="Выбор Git-сервиса проекта"
                size="sm"
                options={[
                  {
                    value: '',
                    label: `По умолчанию · ${formatGitConnectionDisplayName(defaultConnection)}`,
                  },
                  ...normalizedConnections.map((c) => ({
                    value: c.id,
                    label: formatGitConnectionDisplayName(c),
                  })),
                ]}
              />
            </div>
          )}

          <div>
            <label
              htmlFor="proj-remote-repo-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Удалённый репозиторий (GitHub / GitLab / Gitea / Bitbucket — опционально)
            </label>
            <input
              id="proj-remote-repo-input"
              data-testid="proj-remote-repo-input"
              type="text"
              value={remoteRepo}
              onChange={(e) => {
                const val = e.target.value;
                setRemoteRepo(val);
                if (!name.trim()) {
                  const norm = normalizeRemoteRepoInput(val);
                  const repoShort = norm.split('/').pop();
                  if (repoShort) setName(repoShort);
                }
              }}
              placeholder={remotePlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {!watchOnlyMode && (
            <div>
              <label
                htmlFor="proj-gitdir-input"
                className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
              >
                Внешний --git-dir (опционально, для папок в OneDrive)
              </label>
              <PathPickerInput
                id="proj-gitdir-input"
                mode="directory"
                value={gitDirOverride}
                onChange={setGitDirOverride}
                dialogTitle="Выберите папку .git или bare-репозиторий"
                placeholder="C:\GitRepos\my-tauri-service.git"
                ariaLabel="Внешний git-dir"
                testId="proj-git-dir-input"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              data-testid="proj-submit-button"
              className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {managerMode
                ? 'Создать Менеджер проектов'
                : watchOnlyMode || !rootPath.trim()
                  ? 'Добавить в Watch'
                  : 'Добавить проект'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
