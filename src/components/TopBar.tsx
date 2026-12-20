import React from 'react';
import {
  ArrowDownToLine,
  Bot,
  Download,
  Globe,
  Menu,
  MessageSquare,
  Settings,
  Sun,
} from 'lucide-react';
import type { AppMode } from '../types/mwai';

interface TopBarProps {
  mode: AppMode;
  activeRequestCount: number;
  keepAwakeActive: boolean;
  remoteConnectedHost: string | null;
  availableUpdateVersion: string | null;
  onChangeMode: (mode: AppMode) => void;
  onToggleSidebar: () => void;
  onOpenMigration: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onDisconnectRemote: () => void;
}

export function TopBar({
  mode,
  activeRequestCount,
  keepAwakeActive,
  remoteConnectedHost,
  availableUpdateVersion,
  onChangeMode,
  onToggleSidebar,
  onOpenMigration,
  onOpenSettings,
  onOpenUpdates,
  onDisconnectRemote,
}: TopBarProps) {
  return (
    <div className="shrink-0">
      {remoteConnectedHost && (
        <div className="flex items-center justify-between gap-3 border-b border-sky-200 bg-sky-50 px-4 py-1.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/60 dark:text-sky-200">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              Подключено к хосту: <strong className="font-mono">{remoteConnectedHost}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={onDisconnectRemote}
            className="text-sky-700 underline hover:text-sky-900 dark:text-sky-300 whitespace-nowrap shrink-0"
          >
            Отключиться
          </button>
        </div>
      )}

      <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-3 sm:px-5 dark:border-slate-800 dark:bg-slate-950">
        {/* Zone 1: Menu + single wordmark */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Открыть или скрыть боковую панель"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
            mwai
          </span>
        </div>

        {/* Zone 2: Explicit top-level mode switcher [Чат | Агент] */}
        <nav
          aria-label="Режим работы"
          className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900 shrink-0"
        >
          <button
            type="button"
            onClick={() => onChangeMode('chat')}
            aria-pressed={mode === 'chat'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'chat'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Чат
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('agent')}
            aria-pressed={mode === 'agent'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'agent'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Агент
          </button>
        </nav>

        {/* Zone 3: Real utility actions + live active-stream indicator */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {keepAwakeActive && (
            <span
              title="Экран ПК удерживается от сна во время активного ответа"
              className="hidden md:inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap"
            >
              <Sun className="h-3.5 w-3.5" />
              Экран активен
            </span>
          )}
          {activeRequestCount > 0 && (
            <span
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-sky-600 dark:text-sky-400 whitespace-nowrap"
              title="Активные параллельные запросы"
            >
              <span className="h-2 w-2 rounded-full bg-sky-500 animate-pulse" />
              {activeRequestCount} акт.
            </span>
          )}

          {availableUpdateVersion && (
            <button
              type="button"
              onClick={onOpenUpdates}
              aria-label={`Доступно обновление v${availableUpdateVersion}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">v{availableUpdateVersion}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMigration}
            aria-label="Импорт настроек из mwai_godot"
            className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Импорт
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Открыть настройки"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Настройки</span>
          </button>
        </div>
      </header>
    </div>
  );
}
