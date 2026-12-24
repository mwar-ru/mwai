import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileJson,
  History,
  Laptop,
  RefreshCw,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import type { SyncBackupMeta } from '../../api/dialogs';
import type { ActiveSyncConfigMeta } from '../../core/settingsSync';
import { formatSyncMetaTimestampFull } from '../../core/settingsSync';
import type { SettingsSyncHistoryEntry } from '../../types/mwai';

interface SyncConfigHistoryModalProps {
  open: boolean;
  meta: ActiveSyncConfigMeta | null;
  currentAppVersion: string;
  backups: SyncBackupMeta[];
  history: SettingsSyncHistoryEntry[];
  onClose: () => void;
  onRefreshBackups: () => Promise<void> | void;
  onRestoreBackup: (backupPath: string) => Promise<{ ok: boolean; summary: string }>;
  onOpenFullSyncSettings: () => void;
  onOpenAppVersionHistory?: () => void;
}

export function SyncConfigHistoryModal({
  open,
  meta,
  currentAppVersion,
  backups,
  history,
  onClose,
  onRefreshBackups,
  onRestoreBackup,
  onOpenFullSyncSettings,
  onOpenAppVersionHistory,
}: SyncConfigHistoryModalProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [restoringPath, setRestoringPath] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) {
      setNotice(null);
      setRestoringPath(null);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !meta) return null;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshBackups();
    } finally {
      setRefreshing(false);
    }
  };

  const handleRestore = async (bk: SyncBackupMeta) => {
    setRestoringPath(bk.path);
    setNotice(null);
    try {
      const res = await onRestoreBackup(bk.path);
      setNotice({ ok: res.ok, text: res.summary });
      if (res.ok) {
        await onRefreshBackups();
      }
    } finally {
      setRestoringPath(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-config-history-title"
      data-testid="sync-config-history-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-700 dark:text-teal-300">
              <FileJson className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="sync-config-history-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Версии общего конфига
              </h2>
              <p
                className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400"
                title={meta.filePath}
              >
                {meta.fileName || meta.filePath}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно версий конфига"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 sm:px-5 text-xs">
          {/* Active version card */}
          <div
            className={`rounded-xl border p-3 ${
              meta.isNewerAppVersion
                ? 'border-amber-400/60 bg-amber-50/70 dark:border-amber-500/40 dark:bg-amber-950/30'
                : 'border-teal-400/45 bg-teal-50/50 dark:border-teal-500/30 dark:bg-teal-950/25'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Используется сейчас
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold ${
                    meta.isNewerAppVersion
                      ? 'bg-amber-500/20 text-amber-900 dark:text-amber-200'
                      : 'bg-teal-500/20 text-teal-900 dark:text-teal-200'
                  }`}
                >
                  {meta.appVersion ? `v${meta.appVersion}` : 'версия не указана'}
                </span>
                {!meta.enabled && (
                  <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Автосинхр. выключена
                  </span>
                )}
              </div>
              <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                Приложение: v{currentAppVersion}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.71875rem] text-slate-700 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Clock className="h-3.5 w-3.5 opacity-70" />
                <span>{meta.fullTimestamp || 'Дата не зафиксирована'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Laptop className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">
                  {meta.deviceName || 'Устройство не указано'}
                  {meta.platform ? ` · ${meta.platform}` : ''}
                </span>
              </span>
            </div>

            {meta.isNewerAppVersion && (
              <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-2.5 py-1.5 text-[0.6875rem] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Файл создан более новой версией mwai (v{meta.appVersion}). Автоперезапись
                  заблокирована — обновите приложение или переключитесь на резервную копию.
                </span>
              </div>
            )}
          </div>

          {notice && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[0.71875rem] ${
                notice.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200'
              }`}
            >
              {notice.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          {/* Rollback backups */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <RotateCcw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Резервные версии (.backups) для отката и переключения</span>
              </div>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Обновить</span>
              </button>
            </div>

            {backups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 px-3.5 py-4 text-center text-[0.71875rem] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Резервных версий пока нет. Они автоматически сохраняются в соседнюю папку{' '}
                <code className="font-mono">.backups</code> при каждом обновлении общего конфига.
              </div>
            ) : (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                {backups.map((bk) => (
                  <div
                    key={bk.path}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {bk.device_name}
                        </span>
                        <span className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[0.625rem] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {bk.platform}
                        </span>
                        <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                          {bk.saved_at ? formatSyncMetaTimestampFull(bk.saved_at) : bk.file_name}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 truncate text-[0.6875rem] text-slate-600 dark:text-slate-300"
                        title={bk.summary}
                      >
                        {bk.summary}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={restoringPath !== null}
                      data-testid={`modal-restore-sync-backup-${bk.file_name}`}
                      onClick={() => void handleRestore(bk)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-500/45 bg-teal-500/10 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-teal-800 hover:bg-teal-500/20 disabled:opacity-50 dark:text-teal-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{restoringPath === bk.path ? 'Откат…' : 'Откатить'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Change log history */}
          {history.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <History className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>История изменений файла</span>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                {history.slice(0, 12).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-200/80 bg-white/70 px-3 py-1.5 text-[0.6875rem] dark:border-slate-800/80 dark:bg-slate-950/40"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {entry.deviceName}
                      </span>
                      <span className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[0.59375rem] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        {entry.platform}
                      </span>
                      <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatSyncMetaTimestampFull(entry.timestamp)}
                      </span>
                    </div>
                    {entry.changes?.length > 0 && (
                      <div className="mt-0.5 text-slate-600 dark:text-slate-400">
                        {entry.changes.join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="sync-history-open-settings-btn"
              onClick={onOpenFullSyncSettings}
              className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Настройки синхронизации и версий</span>
            </button>
            {onOpenAppVersionHistory && (
              <button
                type="button"
                data-testid="sync-history-open-app-releases-btn"
                onClick={onOpenAppVersionHistory}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <History className="h-3.5 w-3.5" />
                <span>Релизы v{currentAppVersion}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
