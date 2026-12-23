import React, { useEffect, useState } from 'react';
import { Eye, FolderGit2, X } from 'lucide-react';
import type { AgentPolicy } from '../../types/mwai';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { normalizeRemoteRepoInput } from '../../core/watchKnowledge';
import { PathPickerInput } from '../ui/PathPickerInput';

interface ProjectPickerModalProps {
  open: boolean;
  onClose: () => void;
  onCreateProject: (data: {
    name: string;
    rootPath: string;
    gitDirOverride?: string;
    remoteRepo?: string;
    initialPolicy?: AgentPolicy;
  }) => void;
}

export function ProjectPickerModal({
  open,
  onClose,
  onCreateProject,
}: ProjectPickerModalProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [remoteRepo, setRemoteRepo] = useState('');
  const [gitDirOverride, setGitDirOverride] = useState('');
  const [watchOnlyMode, setWatchOnlyMode] = useState(false);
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

  const normalizedRemote = normalizeRemoteRepoInput(remoteRepo);
  const canSubmit =
    name.trim().length > 0 && (rootPath.trim().length > 0 || normalizedRemote.length > 0);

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
              gitDirOverride: gitDirOverride.trim() || undefined,
              initialPolicy: watchOnlyMode || !cleanRoot ? 'watch' : 'auto',
            });
            setName('');
            setRootPath('');
            setRemoteRepo('');
            setGitDirOverride('');
            setWatchOnlyMode(false);
            onClose();
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-3.5 p-5 text-xs"
        >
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
              onChange={(e) => setWatchOnlyMode(e.target.checked)}
              className="h-4 w-4 accent-teal-600 shrink-0"
            />
          </div>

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
              placeholder="Например: my-tauri-service"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="proj-path-input"
              className="mb-1 block font-medium text-slate-700 dark:text-slate-300"
            >
              Путь к рабочей папке проекта{' '}
              {(watchOnlyMode || normalizedRemote.length > 0) && (
                <span className="font-normal text-slate-400">(опционально для Watch)</span>
              )}
            </label>
            <PathPickerInput
              id="proj-path-input"
              mode="directory"
              required={!watchOnlyMode && normalizedRemote.length === 0}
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
              placeholder="owner/repo или https://github.com/owner/repo"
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
              {watchOnlyMode || !rootPath.trim() ? 'Добавить в Watch' : 'Добавить проект'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
