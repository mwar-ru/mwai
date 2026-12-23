import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Copy,
  ExternalLink,
  Eye,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
  RefreshCw,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import type { RustGitSyncStatus } from '../../core/persistence';
import { normalizeRemoteRepoInput } from '../../core/watchKnowledge';
import type { AgentPolicy, ProjectSession, ProjectWatchConfig } from '../../types/mwai';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { PathPickerInput } from '../ui/PathPickerInput';

interface ProjectSettingsModalProps {
  project: ProjectSession | null;
  onClose: () => void;
  onSave: (
    projectId: string,
    patch: {
      name: string;
      description?: string;
      rootPath: string;
      gitDirOverride?: string;
      remoteRepo?: string;
      policy: AgentPolicy;
      trustedAutoRelease: boolean;
      watchConfig: ProjectWatchConfig;
    },
  ) => Promise<void> | void;
  onOpenFolderInExplorer?: (project: ProjectSession) => void;
  onOpenExternalUrl?: (url: string) => void;
  onInspectGitSync?: (params: {
    projectId: string;
    rootPath: string;
    gitDirOverride?: string;
    fetchRemote?: boolean;
  }) => Promise<RustGitSyncStatus | null>;
  onSyncGitPull?: (params: {
    projectId: string;
    rootPath: string;
    gitDirOverride?: string;
    mode?: 'ff_only' | 'rebase_autostash';
  }) => Promise<RustGitSyncStatus | null>;
}

function buildRemoteRepoUrl(raw?: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
    return `https://github.com/${trimmed}`;
  }
  return null;
}

export function ProjectSettingsModal({
  project,
  onClose,
  onSave,
  onOpenFolderInExplorer,
  onOpenExternalUrl,
  onInspectGitSync,
  onSyncGitPull,
}: ProjectSettingsModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [gitDirOverride, setGitDirOverride] = useState('');
  const [remoteRepo, setRemoteRepo] = useState('');
  const [policy, setPolicy] = useState<AgentPolicy>('auto');
  const [trustedAutoRelease, setTrustedAutoRelease] = useState(false);
  const [watchIntervalSec, setWatchIntervalSec] = useState(60);
  const [watchCi, setWatchCi] = useState(true);
  const [watchGit, setWatchGit] = useState(true);
  const [watchFiles, setWatchFiles] = useState(true);
  const [watchAutoDigest, setWatchAutoDigest] = useState(true);
  const [watchCustomFocus, setWatchCustomFocus] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [gitSyncStatus, setGitSyncStatus] = useState<RustGitSyncStatus | null>(null);
  const [gitSyncBusy, setGitSyncBusy] = useState(false);
  const [gitSyncError, setGitSyncError] = useState<string | null>(null);
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (!project) return;
    setName(project.name);
    setDescription(project.description ?? '');
    setRootPath(project.rootPath ?? '');
    setGitDirOverride(project.gitDirOverride ?? '');
    setRemoteRepo(project.remoteRepo ?? '');
    setPolicy(project.policy);
    setTrustedAutoRelease(Boolean(project.trustedAutoRelease));
    setWatchIntervalSec(project.watchConfig?.intervalSec ?? 60);
    setWatchCi(project.watchConfig?.watchCi ?? true);
    setWatchGit(project.watchConfig?.watchGit ?? true);
    setWatchFiles(project.watchConfig?.watchFiles ?? true);
    setWatchAutoDigest(project.watchConfig?.autoUpdateDigest ?? true);
    setWatchCustomFocus(project.watchConfig?.customFocus ?? '');
    setCopiedKey(null);
    setGitSyncStatus(null);
    setGitSyncError(null);

    if (onInspectGitSync && project.rootPath.trim()) {
      let cancelled = false;
      void onInspectGitSync({
        projectId: project.id,
        rootPath: project.rootPath.trim(),
        gitDirOverride: project.gitDirOverride?.trim() || undefined,
        fetchRemote: false,
      })
        .then((res) => {
          if (!cancelled && res) setGitSyncStatus(res);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
    return undefined;
  }, [project, onInspectGitSync]);

  if (!project) return null;

  const remoteUrl = buildRemoteRepoUrl(remoteRepo);

  const handleCopy = (key: string, value: string) => {
    if (!value.trim()) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  };

  const handleInspectGit = async (fetchRemote: boolean) => {
    if (!onInspectGitSync || !rootPath.trim()) return;
    setGitSyncBusy(true);
    setGitSyncError(null);
    try {
      const res = await onInspectGitSync({
        projectId: project.id,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        fetchRemote,
      });
      if (res) setGitSyncStatus(res);
    } catch (err) {
      setGitSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setGitSyncBusy(false);
    }
  };

  const handlePullGit = async (mode: 'ff_only' | 'rebase_autostash' = 'ff_only') => {
    if (!onSyncGitPull || !rootPath.trim()) return;
    setGitSyncBusy(true);
    setGitSyncError(null);
    try {
      const res = await onSyncGitPull({
        projectId: project.id,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        mode,
      });
      if (res) setGitSyncStatus(res);
    } catch (err) {
      setGitSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setGitSyncBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const switchedToWatch = project.policy !== 'watch' && policy === 'watch';
      const watchEnabled =
        policy === 'watch'
          ? switchedToWatch
            ? true
            : (project.watchConfig?.enabled ?? true)
          : Boolean(project.watchConfig?.enabled);
      await onSave(project.id, {
        name: name.trim(),
        description: description.trim() || undefined,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        remoteRepo: remoteRepo.trim() ? normalizeRemoteRepoInput(remoteRepo) || remoteRepo.trim() : undefined,
        policy,
        trustedAutoRelease,
        watchConfig: {
          enabled: watchEnabled,
          intervalSec: Math.max(15, Math.min(3600, Number(watchIntervalSec) || 60)),
          watchCi,
          watchGit,
          watchFiles,
          autoUpdateDigest: watchAutoDigest,
          customFocus: watchCustomFocus.trim() || undefined,
        },
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Настройки проекта ${project.name}`}
      data-testid="project-settings-modal"
      {...backdropClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs mwai-anim-backdrop-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex mwai-modal-max-h w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <FolderGit2 className="h-4 w-4 shrink-0 mwai-accent-text" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Настройки проекта «{project.name}»
              </h3>
              <p className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {gitSyncStatus?.has_git ? gitSyncStatus.branch : project.gitBranch} · {project.hasAgentsMd ? 'AGENTS.md найден' : 'без AGENTS.md'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки проекта"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Basic info */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="proj-settings-name"
                className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Название проекта
              </label>
              <input
                id="proj-settings-name"
                data-testid="project-settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="proj-settings-desc"
                className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Описание и заметки для агента (добавляется в системный контекст проекта)
              </label>
              <textarea
                id="proj-settings-desc"
                data-testid="project-settings-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Например: Flutter/Tauri-приложение, релизы через GitHub Actions, не трогать ветку prod…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Paths & Git */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <GitBranch className="h-3.5 w-3.5 mwai-accent-text" />
                Пути, Git и удалённый репозиторий
              </div>
              <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                ветка: {project.gitBranch}
              </span>
            </div>

            <div className="space-y-1.5">
              <PathPickerInput
                id="proj-settings-root"
                mode="directory"
                label="Локальная папка проекта"
                value={rootPath}
                onChange={setRootPath}
                placeholder="C:\Dev\my-app или /storage/emulated/0/Documents/my-app"
                dialogTitle="Выберите папку проекта"
                testId="project-settings-root-path"
              />
              {rootPath.trim() && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('root', rootPath)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedKey === 'root' ? 'Скопировано' : 'Скопировать путь'}
                  </button>
                  {onOpenFolderInExplorer && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenFolderInExplorer({
                          ...project,
                          rootPath: rootPath.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Открыть папку
                    </button>
                  )}
                </div>
              )}
            </div>

            <PathPickerInput
              id="proj-settings-gitdir"
              mode="directory"
              label="Внешний --git-dir (если .git вынесен за пределы рабочей папки)"
              value={gitDirOverride}
              onChange={setGitDirOverride}
              placeholder="Оставьте пустым для стандартного .git"
              dialogTitle="Выберите каталог .git"
              testId="project-settings-git-dir"
            />

            <div className="space-y-1.5">
              <label
                htmlFor="proj-settings-remote"
                className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Удалённый репозиторий (GitHub / GitLab / Gitea)
              </label>
              <div className="flex items-stretch gap-1.5">
                <div className="relative flex-1">
                  <Globe className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    id="proj-settings-remote"
                    data-testid="project-settings-remote-repo"
                    type="text"
                    value={remoteRepo}
                    onChange={(e) => setRemoteRepo(e.target.value)}
                    placeholder="owner/repo или https://github.com/owner/repo"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                {remoteRepo.trim() && (
                  <button
                    type="button"
                    onClick={() => handleCopy('remote', remoteRepo)}
                    title="Скопировать адрес репозитория"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}
                {remoteUrl && onOpenExternalUrl && (
                  <button
                    type="button"
                    onClick={() => onOpenExternalUrl(remoteUrl)}
                    title={`Открыть ${remoteUrl}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {rootPath.trim() && (onInspectGitSync || onSyncGitPull) && (
              <div
                data-testid="project-git-sync-box"
                className="space-y-2 rounded-lg border border-slate-200 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-[0.6875rem]">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      Состояние локального Git
                    </div>
                    <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                      {gitSyncStatus ? (
                        <>
                          <span>{gitSyncStatus.message}</span>
                          {gitSyncStatus.has_git && (
                            <span className="mt-0.5 block font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                              {gitSyncStatus.branch}
                              {gitSyncStatus.upstream ? ` → ${gitSyncStatus.upstream}` : ''}
                              {` · отстаёт: ${gitSyncStatus.behind} · впереди: ${gitSyncStatus.ahead}`}
                              {!gitSyncStatus.clean ? ` · изм. файлов: ${gitSyncStatus.dirty_count}` : ' · дерево чистое'}
                            </span>
                          )}
                          {gitSyncStatus.last_commit && (
                            <span className="mt-0.5 block truncate font-mono text-[0.625rem] text-slate-400 dark:text-slate-500">
                              {gitSyncStatus.last_commit}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Нажмите «Проверить (fetch)», чтобы сверить локальную ветку с удалённой.
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onInspectGitSync && (
                      <button
                        type="button"
                        data-testid="project-git-fetch-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handleInspectGit(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RefreshCw className={`h-3 w-3 ${gitSyncBusy ? 'animate-spin' : ''}`} />
                        Проверить (fetch)
                      </button>
                    )}
                    {onSyncGitPull && (
                      <button
                        type="button"
                        data-testid="project-git-pull-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handlePullGit('ff_only')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.6875rem] font-semibold disabled:opacity-50 whitespace-nowrap ${
                          (gitSyncStatus?.behind ?? 0) > 0
                            ? 'mwai-accent-btn'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <ArrowDownToLine className="h-3 w-3" />
                        {(gitSyncStatus?.behind ?? 0) > 0
                          ? `Актуализировать (-${gitSyncStatus?.behind})`
                          : 'Актуализировать (pull)'}
                      </button>
                    )}
                  </div>
                </div>

                {gitSyncStatus?.output && (
                  <pre className="max-h-20 overflow-auto rounded bg-slate-100 px-2 py-1 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {gitSyncStatus.output}
                  </pre>
                )}

                {gitSyncError && (
                  <div className="space-y-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[0.6875rem] text-amber-800 dark:text-amber-200">
                    <div>{gitSyncError}</div>
                    {onSyncGitPull && (
                      <button
                        type="button"
                        data-testid="project-git-rebase-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handlePullGit('rebase_autostash')}
                        className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-white/80 px-2 py-0.5 text-[0.65625rem] font-medium text-amber-900 hover:bg-white dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-slate-800"
                      >
                        Повторить с rebase --autostash
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Policy & safety */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-3.5 w-3.5 mwai-accent-text" />
              Политика доступа и релизы
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(['auto', 'plan', 'build', 'watch'] as AgentPolicy[]).map((pol) => (
                <button
                  key={pol}
                  type="button"
                  onClick={() => setPolicy(pol)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                    policy === pol
                      ? 'mwai-accent-soft'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {pol === 'watch' ? 'Watch' : pol}
                </button>
              ))}
            </div>

            <label className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={trustedAutoRelease}
                onChange={(e) => setTrustedAutoRelease(e.target.checked)}
                className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
              />
              <span>
                <span className="font-medium">Доверенный авто-релиз Git</span>
                <span className="block text-[0.65625rem] text-slate-500 dark:text-slate-400">
                  Разрешает агенту делать commit / tag / push в этот проект без ручного подтверждения каждого шага.
                </span>
              </span>
            </label>
          </div>

          {/* Watch configuration */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Eye className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Параметры наблюдения (Watch)
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[0.65625rem] text-slate-500">Интервал:</span>
                <AnimatedSelect
                  size="xs"
                  align="right"
                  ariaLabel="Интервал проверки Watch"
                  searchPlaceholder="Интервал…"
                  className="w-[104px]"
                  value={String(watchIntervalSec)}
                  onChange={(val) => setWatchIntervalSec(Number(val))}
                  options={[
                    { value: '30', label: '30 сек' },
                    { value: '60', label: '1 мин' },
                    { value: '180', label: '3 мин' },
                    { value: '300', label: '5 мин' },
                    { value: '600', label: '10 мин' },
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-[0.6875rem] text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchCi}
                  onChange={(e) => setWatchCi(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                CI / Actions
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchGit}
                  onChange={(e) => setWatchGit(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Git-статус
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchFiles}
                  onChange={(e) => setWatchFiles(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Изменения файлов
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchAutoDigest}
                  onChange={(e) => setWatchAutoDigest(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Авто-сводка (.md)
              </label>
            </div>

            <input
              type="text"
              value={watchCustomFocus}
              onChange={(e) => setWatchCustomFocus(e.target.value)}
              placeholder="Фокус Watch (например: следи за падениями Android-сборки и тегами)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            data-testid="project-settings-save"
            className="mwai-accent-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </div>
  );
}
