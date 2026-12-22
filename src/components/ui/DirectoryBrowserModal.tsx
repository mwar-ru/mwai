import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUp,
  Check,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  createDirectoryAbs,
  FsBrowseEntry,
  getPlatformStorageRoots,
  listFilesystemEntries,
  StorageRootInfo,
} from '../../api/dialogs';

interface DirectoryBrowserModalProps {
  open: boolean;
  mode: 'directory' | 'file' | 'save_file';
  title?: string;
  initialPath?: string;
  defaultFileName?: string;
  extensions?: string[];
  onClose: () => void;
  onSelect: (pickedPath: string) => void;
}

function joinPath(dir: string, leaf: string): string {
  const cleanDir = dir.replace(/[\\/]+$/, '');
  const cleanLeaf = leaf.replace(/^[\\/]+/, '');
  if (!cleanDir) return cleanLeaf;
  const sep = cleanDir.includes('\\') && !cleanDir.includes('/') ? '\\' : '/';
  return `${cleanDir}${sep}${cleanLeaf}`;
}

function extractFileName(fullPath: string): string {
  const clean = fullPath.trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}

export function DirectoryBrowserModal({
  open,
  mode,
  title,
  initialPath,
  defaultFileName,
  extensions,
  onClose,
  onSelect,
}: DirectoryBrowserModalProps) {
  const [roots, setRoots] = useState<StorageRootInfo[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<FsBrowseEntry[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileName, setFileName] = useState(defaultFileName || 'mwai-settings.json');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const loadDir = useCallback(
    async (targetPath?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listFilesystemEntries({
          path: targetPath,
          includeFiles: mode !== 'directory',
          extensions,
        });
        setCurrentPath(res.current_path);
        setParentPath(res.parent_path ?? null);
        setEntries(res.entries);
        setSelectedFilePath(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [extensions, mode],
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowNewFolder(false);
    setNewFolderName('');
    if (mode === 'save_file') {
      const existingName = initialPath ? extractFileName(initialPath) : '';
      const hasExt = existingName.includes('.');
      setFileName(hasExt ? existingName : defaultFileName || 'mwai-settings.json');
    }
    let cancelled = false;
    void (async () => {
      try {
        const loadedRoots = await getPlatformStorageRoots();
        if (!cancelled) {
          setRoots(loadedRoots);
        }
      } catch {
        if (!cancelled) setRoots([]);
      }
      if (!cancelled) {
        await loadDir(initialPath || undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [defaultFileName, initialPath, loadDir, mode, open]);

  if (!open) return null;

  const handleCreateFolder = async () => {
    const clean = newFolderName.trim();
    if (!clean || !currentPath) return;
    setError(null);
    try {
      const created = await createDirectoryAbs(joinPath(currentPath, clean));
      setNewFolderName('');
      setShowNewFolder(false);
      await loadDir(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirm = () => {
    if (mode === 'directory') {
      if (!currentPath.trim()) return;
      onSelect(currentPath.trim());
      onClose();
      return;
    }
    if (mode === 'file') {
      if (!selectedFilePath) return;
      onSelect(selectedFilePath);
      onClose();
      return;
    }
    const cleanName = fileName.trim();
    if (!currentPath.trim() || !cleanName) return;
    onSelect(joinPath(currentPath.trim(), cleanName));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Выбор пути'}
      data-testid="directory-browser-modal"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title || (mode === 'directory' ? 'Выбрать папку' : mode === 'save_file' ? 'Сохранить файл' : 'Выбрать файл')}
            </h3>
            <p className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
              {currentPath || 'Загрузка…'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Закрыть выбор пути"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick storage roots */}
        {roots.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
            {roots.map((root) => {
              const active = currentPath === root.path;
              return (
                <button
                  key={root.path}
                  type="button"
                  onClick={() => void loadDir(root.path)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[0.6875rem] font-medium transition ${
                    active
                      ? 'mwai-accent-chip border-transparent'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <HardDrive className="h-3 w-3 shrink-0" />
                  <span className="max-w-[140px] truncate">{root.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Toolbar */}
        <div className="flex items-center gap-1.5 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
          <button
            type="button"
            disabled={!parentPath || loading}
            onClick={() => parentPath && void loadDir(parentPath)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            Вверх
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDir(currentPath || undefined)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Обновить список"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowNewFolder((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FolderPlus className="h-3.5 w-3.5 mwai-accent-text" />
            Новая папка
          </button>
        </div>

        {showNewFolder && (
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateFolder();
                }
              }}
              placeholder="Имя новой папки (например, mwai-sync)"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleCreateFolder()}
              className="mwai-accent-btn rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              Создать
            </button>
          </div>
        )}

        {error && (
          <div className="border-b border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
            {error}
          </div>
        )}

        {/* Entries list */}
        <div className="min-h-[220px] flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Чтение каталога…
            </div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Папка пуста (или нет подходящих файлов).
            </div>
          ) : (
            <div className="space-y-1">
              {entries.map((entry) => {
                const isSelected = !entry.is_dir && selectedFilePath === entry.path;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => {
                      if (entry.is_dir) {
                        void loadDir(entry.path);
                      } else if (mode === 'save_file') {
                        setFileName(entry.name);
                      } else {
                        setSelectedFilePath(entry.path);
                      }
                    }}
                    onDoubleClick={() => {
                      if (!entry.is_dir && mode === 'file') {
                        onSelect(entry.path);
                        onClose();
                      }
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                      isSelected
                        ? 'mwai-accent-chip border-transparent font-medium'
                        : 'border-transparent text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    {entry.is_dir ? (
                      <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-sky-500" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    {!entry.is_dir && typeof entry.size_bytes === 'number' && (
                      <span className="shrink-0 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        {entry.size_bytes < 1024
                          ? `${entry.size_bytes} Б`
                          : `${Math.round(entry.size_bytes / 1024)} КБ`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="space-y-2 border-t border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          {mode === 'save_file' && (
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs text-slate-600 dark:text-slate-300">Имя файла:</span>
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder="mwai-settings.json"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={
                (mode === 'file' && !selectedFilePath) ||
                (mode === 'directory' && !currentPath.trim()) ||
                (mode === 'save_file' && (!currentPath.trim() || !fileName.trim()))
              }
              className="mwai-accent-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {mode === 'directory'
                ? 'Выбрать эту папку'
                : mode === 'save_file'
                  ? 'Сохранить сюда'
                  : 'Выбрать файл'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
