import React from 'react';
import {
  ArrowDownToLine,
  Bot,
  Globe,
  Menu,
  MessageSquare,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import type { AppMode } from '../types/mwai';

interface TopBarProps {
  mode: AppMode;
  activeRequestCount: number;
  keepAwakeActive: boolean;
  remoteConnectedHost: string | null;
  remoteSyncSummary?: string | null;
  remoteSyncing?: boolean;
  availableUpdateVersion: string | null;
  analyticsSlot?: React.ReactNode;
  onChangeMode: (mode: AppMode) => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onSyncRemote?: () => void;
  onDisconnectRemote: () => void;
}

export function TopBar({
  mode,
  activeRequestCount,
  keepAwakeActive,
  remoteConnectedHost,
  remoteSyncSummary,
  remoteSyncing,
  availableUpdateVersion,
  analyticsSlot,
  onChangeMode,
  onToggleSidebar,
  onOpenSettings,
  onOpenUpdates,
  onSyncRemote,
  onDisconnectRemote,
}: TopBarProps) {
  return (
    <div className="relative z-40 shrink-0">
      {remoteConnectedHost && (
        <div
          data-testid="remote-connected-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/35 bg-sky-500/15 px-3 py-1 text-[0.71875rem] text-sky-900 backdrop-blur-md dark:border-sky-700/45 dark:bg-sky-950/60 dark:text-sky-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              Подключено к хосту: <strong className="font-mono">{remoteConnectedHost}</strong>
              {remoteSyncSummary ? <span className="opacity-80"> · {remoteSyncSummary}</span> : null}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onSyncRemote && (
              <button
                type="button"
                onClick={onSyncRemote}
                disabled={remoteSyncing}
                className="inline-flex items-center gap-1 text-sky-800 hover:text-sky-950 disabled:opacity-60 dark:text-sky-200 dark:hover:text-white whitespace-nowrap"
              >
                <RefreshCw className={`h-3 w-3 ${remoteSyncing ? 'animate-spin' : ''}`} />
                {remoteSyncing ? 'Синхронизация…' : 'Синхронизировать'}
              </button>
            )}
            <button
              type="button"
              onClick={onDisconnectRemote}
              className="text-sky-700 underline hover:text-sky-900 dark:text-sky-300 whitespace-nowrap"
            >
              Отключиться
            </button>
          </div>
        </div>
      )}

      <header className="relative z-40 flex h-10 items-center justify-between gap-2 border-b mwai-chrome px-2.5 sm:px-4">
        {/* Zone 1: Menu + single wordmark + mode switcher grouped cleanly on desktop */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Открыть или скрыть боковую панель"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="font-display text-[0.9375rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
              mwai
            </span>
          </div>

          <nav
            aria-label="Режим работы"
            className="flex items-center gap-0.5 rounded-lg bg-slate-300/40 p-0.5 backdrop-blur-sm dark:bg-slate-900/65 shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeMode('chat')}
              aria-pressed={mode === 'chat'}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'chat'
                  ? 'mwai-accent-soft shadow-xs'
                  : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Чат
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('agent')}
              aria-pressed={mode === 'agent'}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'agent'
                  ? 'mwai-accent-soft shadow-xs'
                  : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              Агент
            </button>
          </nav>
        </div>

        {/* Zone 2+3: Context & task telemetry + utility actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
          {analyticsSlot}

          {keepAwakeActive && (
            <span
              title="Экран ПК удерживается от сна во время активного ответа"
              className="hidden lg:inline-flex items-center gap-1 text-[0.71875rem] font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap"
            >
              <Sun className="h-3.5 w-3.5" />
              Экран
            </span>
          )}
          {activeRequestCount > 0 && (
            <span
              className="hidden md:inline-flex items-center gap-1 text-[0.71875rem] font-mono tabular-nums mwai-accent-text whitespace-nowrap"
              title="Активные параллельные запросы"
            >
              <span className="h-1.5 w-1.5 rounded-full mwai-accent-dot animate-pulse" />
              {activeRequestCount} акт.
            </span>
          )}

          {availableUpdateVersion && (
            <button
              type="button"
              onClick={onOpenUpdates}
              aria-label={`Доступно обновление v${availableUpdateVersion}`}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">v{availableUpdateVersion}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Открыть настройки"
            className="inline-flex h-7 items-center gap-1.5 rounded-lg mwai-accent-btn px-2 sm:px-2.5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Настройки</span>
          </button>
        </div>
      </header>
    </div>
  );
}
