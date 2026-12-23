import React, { useEffect, useState } from 'react';
import { FolderGit2, FolderSync, X } from 'lucide-react';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { getPlatformDisplayLabel } from '../../core/platformCopy';
import type { MissingOsPathAliasesResult } from '../../core/settingsSync';
import type { PlatformKind, PlatformPathsConfig } from '../../types/mwai';
import { PathPickerInput } from '../ui/PathPickerInput';

interface OsPathSetupModalProps {
  open: boolean;
  mode: 'batch' | 'single_project';
  platform: PlatformKind;
  missing: MissingOsPathAliasesResult;
  onClose: () => void;
  onSkipProject?: (projectId: string) => void;
  onApply: (data: {
    corePaths: Partial<Record<keyof PlatformPathsConfig, string>>;
    projectPaths: Record<string, { rootPath: string; gitDirOverride?: string }>;
  }) => Promise<void> | void;
}

export function OsPathSetupModal({
  open,
  mode,
  platform,
  missing,
  onClose,
  onSkipProject,
  onApply,
}: OsPathSetupModalProps) {
  const [coreDrafts, setCoreDrafts] = useState<Partial<Record<keyof PlatformPathsConfig, string>>>(
    {},
  );
  const [projectDrafts, setProjectDrafts] = useState<
    Record<string, { rootPath: string; gitDirOverride: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const backdropClose = useSafeBackdropClose(onClose);

  useEffect(() => {
    if (!open) return;
    const nextCore: Partial<Record<keyof PlatformPathsConfig, string>> = {};
    for (const item of missing.corePaths) {
      nextCore[item.field] = '';
    }
    setCoreDrafts(nextCore);

    const nextProjects: Record<string, { rootPath: string; gitDirOverride: string }> = {};
    for (const proj of missing.projectPaths) {
      nextProjects[proj.projectId] = { rootPath: '', gitDirOverride: '' };
    }
    setProjectDrafts(nextProjects);
  }, [open, missing]);

  if (!open || (missing.corePaths.length === 0 && missing.projectPaths.length === 0)) {
    return null;
  }

  const osLabel = getPlatformDisplayLabel(platform);

  const handleSkip = () => {
    if (mode === 'single_project' && onSkipProject) {
      for (const p of missing.projectPaths) {
        onSkipProject(p.projectId);
      }
    }
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanedCore: Partial<Record<keyof PlatformPathsConfig, string>> = {};
      for (const [k, v] of Object.entries(coreDrafts) as Array<
        [keyof PlatformPathsConfig, string | undefined]
      >) {
        if (v && v.trim()) cleanedCore[k] = v.trim();
      }
      const cleanedProjects: Record<string, { rootPath: string; gitDirOverride?: string }> = {};
      for (const [id, draft] of Object.entries(projectDrafts)) {
        if (draft.rootPath.trim() || draft.gitDirOverride.trim()) {
          cleanedProjects[id] = {
            rootPath: draft.rootPath.trim(),
            gitDirOverride: draft.gitDirOverride.trim() || undefined,
          };
        }
      }
      await onApply({
        corePaths: cleanedCore,
        projectPaths: cleanedProjects,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const singleProject = mode === 'single_project' ? missing.projectPaths[0] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройка локальных путей для этого устройства"
      data-testid="os-path-setup-modal"
      {...backdropClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs mwai-anim-backdrop-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex mwai-modal-max-h w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <FolderSync className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {singleProject
                  ? `Папка проекта «${singleProject.projectName}» для ${osLabel}`
                  : `Алиасы путей для ${osLabel}`}
              </h3>
              <p className="truncate text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {singleProject
                  ? 'Этот проект настроен на другом устройстве. Укажите его папку на текущей ОС.'
                  : 'Подтянутый конфиг использует папки с другого устройства — задайте соответствия на этой ОС.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            aria-label="Закрыть настройку путей"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
          {missing.corePaths.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Основные папки (OneDrive / Syncthing / локально)
              </div>
              {missing.corePaths.map((item) => (
                <div
                  key={item.field}
                  data-testid={`os-alias-core-${item.field}`}
                  className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/75 p-2.5 dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    {item.label}
                  </div>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {item.description}
                  </p>
                  <div className="space-y-0.5 rounded bg-white/80 px-2 py-1 font-mono text-[0.65625rem] text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                    {item.otherOsExamples.map((ex) => (
                      <div key={ex.platform} className="truncate">
                        {getPlatformDisplayLabel(ex.platform)}: {ex.path}
                      </div>
                    ))}
                  </div>
                  <PathPickerInput
                    mode="directory"
                    label={`Папка для ${osLabel}`}
                    value={coreDrafts[item.field] ?? ''}
                    onChange={(val) => setCoreDrafts((prev) => ({ ...prev, [item.field]: val }))}
                    placeholder={
                      platform === 'android'
                        ? '/storage/emulated/0/Documents/mwai'
                        : platform === 'windows'
                          ? 'C:\\Users\\...\\OneDrive\\mwai'
                          : '/home/user/mwai'
                    }
                    dialogTitle={item.label}
                    testId={`os-alias-input-${item.field}`}
                  />
                </div>
              ))}
            </div>
          )}

          {missing.projectPaths.length > 0 && (
            <div className="space-y-2.5">
              {mode === 'batch' && (
                <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Папки проектов ({missing.projectPaths.length})
                </div>
              )}
              {missing.projectPaths.map((proj) => {
                const draft = projectDrafts[proj.projectId] ?? {
                  rootPath: '',
                  gitDirOverride: '',
                };
                return (
                  <div
                    key={proj.projectId}
                    data-testid={`os-alias-project-${proj.projectId}`}
                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-2.5 dark:border-slate-800 dark:bg-slate-900/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                        <FolderGit2 className="h-3.5 w-3.5 mwai-accent-text" />
                        {proj.projectName}
                      </span>
                      {proj.remoteRepo && (
                        <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                          {proj.remoteRepo}
                        </span>
                      )}
                    </div>
                    <div className="space-y-0.5 rounded bg-white/80 px-2 py-1 font-mono text-[0.65625rem] text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                      {proj.otherOsExamples.map((ex) => (
                        <div key={ex.platform} className="truncate">
                          {getPlatformDisplayLabel(ex.platform)}: {ex.rootPath}
                        </div>
                      ))}
                    </div>
                    <PathPickerInput
                      mode="directory"
                      label={`Локальная папка на ${osLabel}`}
                      value={draft.rootPath}
                      onChange={(val) =>
                        setProjectDrafts((prev) => ({
                          ...prev,
                          [proj.projectId]: { ...draft, rootPath: val },
                        }))
                      }
                      placeholder={
                        platform === 'android'
                          ? '/storage/emulated/0/Documents/Projects/app'
                          : 'Путь к папке проекта на этом устройстве'
                      }
                      dialogTitle={`Папка проекта «${proj.projectName}»`}
                      testId={`os-alias-project-root-${proj.projectId}`}
                    />
                    <PathPickerInput
                      mode="directory"
                      label="Внешний --git-dir (необязательно)"
                      value={draft.gitDirOverride}
                      onChange={(val) =>
                        setProjectDrafts((prev) => ({
                          ...prev,
                          [proj.projectId]: { ...draft, gitDirOverride: val },
                        }))
                      }
                      placeholder="Оставьте пустым для обычного .git"
                      dialogTitle={`Внешний .git для «${proj.projectName}»`}
                      testId={`os-alias-project-gitdir-${proj.projectId}`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <button
            type="button"
            data-testid="os-path-setup-skip"
            onClick={handleSkip}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Настроить позже
          </button>
          <button
            type="submit"
            disabled={saving}
            data-testid="os-path-setup-apply"
            className="mwai-accent-btn rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Применение…' : 'Сохранить пути'}
          </button>
        </div>
      </form>
    </div>
  );
}
