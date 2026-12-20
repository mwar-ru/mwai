import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import {
  downloadTextFile,
  fetchReleaseManifestFiles,
  getExportZipUrl,
  type ReleaseFilesResponse,
} from '../../api/transport';
import {
  buildPwshRunCommand,
  DEFAULT_RELEASE_SCRIPT_OPTIONS,
  generateCheckGitIdentityPs1,
  generateReleasePs1,
  generateSetupDevicePs1,
  type ReleaseScriptOptions,
} from '../../utils/releaseScripts';

interface ReleaseModalProps {
  open: boolean;
  onClose: () => void;
}

export function ReleaseModal({ open, onClose }: ReleaseModalProps) {
  const [opts, setOpts] = useState<ReleaseScriptOptions>(DEFAULT_RELEASE_SCRIPT_OPTIONS);
  const [manifest, setManifest] = useState<ReleaseFilesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeScript, setActiveScript] = useState<'release' | 'setup' | 'identity'>('release');
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const loadFiles = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchReleaseManifestFiles();
      setManifest(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось получить список файлов');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadFiles();
    }
  }, [open]);

  if (!open) return null;

  const currentScriptText =
    activeScript === 'release'
      ? generateReleasePs1(opts)
      : activeScript === 'setup'
        ? generateSetupDevicePs1(opts)
        : generateCheckGitIdentityPs1(opts);

  const currentScriptFilename =
    activeScript === 'release'
      ? `mwai-release-v${opts.version}.ps1`
      : activeScript === 'setup'
        ? 'mwai-setup-device.ps1'
        : 'mwai-check-git-identity.ps1';

  const runCommand = buildPwshRunCommand(currentScriptFilename);

  const handleCopyScript = () => {
    navigator.clipboard?.writeText(currentScriptText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleCopyCommand = () => {
    navigator.clipboard?.writeText(runCommand).catch(() => {});
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Экспорт релиза mwai"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Сборка релиза и PowerShell 7 скрипты
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Архив ZIP собирается напрямую из реальных файлов репозитория через /api/export-zip (без AGENTS.md, ключей и target/).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель релиза"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Primary ZIP download row */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <FileArchive className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>mwai-v{opts.version}.zip</span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {loading
                  ? 'Сканирую файлы репозитория…'
                  : error
                    ? `Ошибка: ${error}`
                    : manifest
                      ? `${manifest.fileCount} файлов · ${(manifest.totalBytes / 1024).toFixed(1)} КБ · identifier: ${manifest.identifier}`
                      : 'Готово к экспорту'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadFiles}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Обновить список
              </button>
              <a
                href={getExportZipUrl(opts.version)}
                download={`mwai-v${opts.version}.zip`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Скачать чистый ZIP
              </a>
            </div>
          </div>

          {/* Configurable paths for PowerShell 7 scripts */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Версия тега (SemVer)
              </label>
              <input
                type="text"
                value={opts.version}
                onChange={(e) => setOpts({ ...opts, version: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                GitHub Remote URL
              </label>
              <input
                type="text"
                value={opts.repoUrl}
                onChange={(e) => setOpts({ ...opts, repoUrl: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Рабочая папка (OneDrive)
              </label>
              <input
                type="text"
                value={opts.workingDir}
                onChange={(e) => setOpts({ ...opts, workingDir: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Внешняя база Git (--separate-git-dir)
              </label>
              <input
                type="text"
                value={opts.separateGitDir}
                onChange={(e) => setOpts({ ...opts, separateGitDir: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* PowerShell 7 scripts tabs */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setActiveScript('release')}
                  className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    activeScript === 'release'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  mwai-release.ps1
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScript('setup')}
                  className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    activeScript === 'setup'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  mwai-setup-device.ps1
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScript('identity')}
                  className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    activeScript === 'identity'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  mwai-check-git-identity.ps1
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Скрипт скопирован' : 'Копировать скрипт'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(currentScriptFilename, currentScriptText)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  Скачать {currentScriptFilename}
                </button>
              </div>
            </div>

            {/* Dedicated single-line launch command + independent Copy button */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-100/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                  Команда запуска:
                </span>
                <code
                  data-testid="pwsh-run-command"
                  className="truncate font-mono text-xs text-slate-900 dark:text-sky-300 select-all"
                  title={runCommand}
                >
                  {runCommand}
                </code>
              </div>
              <button
                type="button"
                onClick={handleCopyCommand}
                aria-label="Скопировать команду запуска скрипта"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCmd ? 'Скопировано' : 'Копировать команду'}
              </button>
            </div>

            <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11.5px] leading-relaxed text-slate-200 dark:border-slate-800">
              {currentScriptText.replace(/^\uFEFF/, '')}
            </pre>
          </div>

          {/* Live workspace file inventory */}
          {manifest && (
            <div>
              <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Состав архива ({manifest.fileCount} файлов из рабочего дерева)
              </h3>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {manifest.files.map((f) => (
                      <tr key={f.relativePath} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">
                          {f.relativePath}
                        </td>
                        <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">{f.category}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-slate-500 tabular-nums">
                          {(f.size / 1024).toFixed(1)} КБ
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
