import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, Clock, Minimize2, RotateCcw } from 'lucide-react';
import type { AppMode } from '../../types/mwai';
import {
  CONTEXT_WINDOW_PRESETS,
  formatElapsedCompact,
  formatTokenCountCompact,
  type ScopeContextUsage,
  type TaskRunStats,
} from '../../core/telemetryAnalytics';

interface ScopeAnalyticsControlProps {
  mode: AppMode;
  scopeTitle: string;
  contextUsage: ScopeContextUsage;
  taskStats: TaskRunStats;
  isStreaming: boolean;
  onRunCompact: () => void;
  compactDisabled?: boolean;
  contextLimitOverride?: number | null;
  providerContextLength?: number;
  modelCapabilityContextLength?: number;
  activeModelLabel?: string;
  onUpdateContextLimitOverride?: (limit: number | null) => void;
}

export function ScopeAnalyticsControl({
  mode,
  scopeTitle,
  contextUsage,
  taskStats,
  isStreaming,
  onRunCompact,
  compactDisabled = false,
  contextLimitOverride = null,
  providerContextLength,
  modelCapabilityContextLength,
  activeModelLabel,
  onUpdateContextLimitOverride,
}: ScopeAnalyticsControlProps) {
  const [open, setOpen] = useState(false);
  const [ctxDraft, setCtxDraft] = useState(() => String(contextUsage.contextLimit));
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCtxDraft(String(contextLimitOverride ?? contextUsage.contextLimit));
  }, [contextLimitOverride, contextUsage.contextLimit, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const statusBarClass =
    contextUsage.status === 'danger'
      ? 'bg-rose-500'
      : contextUsage.status === 'warn'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const statusTextClass =
    contextUsage.status === 'danger'
      ? 'text-rose-600 dark:text-rose-400'
      : contextUsage.status === 'warn'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-600 dark:text-emerald-400';

  const showElapsed = taskStats.hasTask && (isStreaming || taskStats.elapsedMs > 0);

  const commitCustomCtx = () => {
    if (!onUpdateContextLimitOverride) return;
    const parsed = Math.round(Number(ctxDraft.trim()));
    if (!Number.isFinite(parsed) || parsed < 1024) {
      setCtxDraft(String(contextUsage.contextLimit));
      return;
    }
    onUpdateContextLimitOverride(parsed);
  };

  return (
    <div ref={rootRef} className="relative flex items-center min-w-0">
      <button
        type="button"
        data-testid="scope-analytics-trigger"
        aria-expanded={open}
        aria-label="Статистика контекста и текущей задачи"
        title={`Контекст: ${contextUsage.usedTokens.toLocaleString('ru-RU')} / ${contextUsage.contextLimit.toLocaleString('ru-RU')} (${contextUsage.usedPct}%) · До сжатия: ${contextUsage.tokensUntilCompact.toLocaleString('ru-RU')} ток.`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 sm:h-7 shrink-0 items-center gap-1 rounded-lg border px-1.5 sm:px-2 text-[0.71875rem] transition-colors whitespace-nowrap ${
          open
            ? 'mwai-accent-soft'
            : 'border-slate-400/35 bg-white/30 text-slate-700 hover:bg-white/55 dark:border-slate-700/75 dark:bg-slate-900/55 dark:text-slate-200 dark:hover:bg-slate-800/75'
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            isStreaming ? 'mwai-accent-dot animate-pulse' : statusBarClass
          }`}
        />
        <span className="hidden lg:inline font-mono font-semibold tabular-nums">
          {formatTokenCountCompact(contextUsage.usedTokens)}/{formatTokenCountCompact(contextUsage.contextLimit)}
        </span>
        <span
          data-testid="scope-context-pct"
          className={`font-mono font-semibold tabular-nums ${statusTextClass}`}
        >
          {contextUsage.usedPct}%
        </span>
        <span className="hidden 2xl:inline text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          · до сжатия {formatTokenCountCompact(contextUsage.tokensUntilCompact)}
        </span>
        {showElapsed && (
          <span
            data-testid="scope-task-timer"
            className={`hidden md:inline-flex items-center gap-0.5 font-mono tabular-nums ${
              isStreaming
                ? 'mwai-accent-text font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span aria-hidden="true" className="opacity-60">
              ·
            </span>
            <Clock className="h-3 w-3 shrink-0" />
            <span>{formatElapsedCompact(taskStats.elapsedMs)}</span>
          </span>
        )}
        <ChevronDown
          className={`hidden sm:block h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          data-testid="scope-analytics-popover"
          role="dialog"
          aria-label="Сводка контекста и задачи"
          className="fixed inset-x-3 top-11 z-50 max-h-[calc(var(--mwai-vvh,100dvh)-3.5rem)] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-300/80 bg-white/95 p-3.5 text-xs text-slate-800 shadow-xl backdrop-blur-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-[376px] dark:border-slate-700/85 dark:bg-slate-900/95 dark:text-slate-100"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-50">
                <Activity className="h-3.5 w-3.5 mwai-accent-text shrink-0" />
                <span className="truncate">
                  {mode === 'agent' ? 'Проект' : 'Чат'}: {scopeTitle}
                </span>
              </div>
              <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                В контексте {contextUsage.activeMessagesCount} из {contextUsage.totalMessagesCount} сообщ. ·{' '}
                {contextUsage.source === 'api' ? 'по данным API' : 'оценка по символам'}
              </div>
            </div>
            <button
              type="button"
              data-testid="scope-analytics-compact-btn"
              disabled={compactDisabled || isStreaming}
              onClick={() => {
                onRunCompact();
                setOpen(false);
              }}
              title="Сжать историю контекста (/compact)"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 text-[0.6875rem] font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 shrink-0"
            >
              <Minimize2 className="h-3 w-3" />
              Сжать
            </button>
          </div>

          {/* Context Meter */}
          <div className="mb-3 space-y-2">
            <div className="flex items-center justify-between text-[0.6875rem]">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                Окно контекста
              </span>
              <span
                data-testid="scope-ctx-limit-display"
                className="font-mono font-semibold tabular-nums"
              >
                {contextUsage.usedTokens.toLocaleString('ru-RU')} /{' '}
                {contextUsage.contextLimit.toLocaleString('ru-RU')} ({contextUsage.usedPct}%)
              </span>
            </div>

            <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-200 ${statusBarClass}`}
                style={{ width: `${Math.max(2, contextUsage.usedPct)}%` }}
              />
              <div
                aria-hidden="true"
                title={`Порог авто-сжатия: ${contextUsage.compactThresholdPct}%`}
                className="absolute inset-y-0 w-0.5 bg-slate-900/65 dark:bg-white/75"
                style={{ left: `${contextUsage.compactThresholdPct}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200/80 bg-slate-100/65 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                  Использовано
                </div>
                <div className="font-mono font-semibold tabular-nums">
                  {formatTokenCountCompact(contextUsage.usedTokens)}
                </div>
              </div>
              <div>
                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                  До сжатия ({contextUsage.compactThresholdPct}%)
                </div>
                <div className={`font-mono font-semibold tabular-nums ${statusTextClass}`}>
                  {contextUsage.tokensUntilCompact === 0
                    ? 'порог!'
                    : formatTokenCountCompact(contextUsage.tokensUntilCompact)}
                </div>
              </div>
              <div>
                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                  Осталось всего
                </div>
                <div className="font-mono font-semibold tabular-nums">
                  {formatTokenCountCompact(contextUsage.remainingTokens)}
                </div>
              </div>
            </div>

            {onUpdateContextLimitOverride && (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 px-2.5 py-2 space-y-1.5 dark:border-slate-800 dark:bg-slate-950/45">
                <div className="flex items-center justify-between gap-2 text-[0.65625rem]">
                  <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                    Лимит n_ctx{activeModelLabel ? ` · ${activeModelLabel}` : ''}
                  </span>
                  {contextLimitOverride ? (
                    <button
                      type="button"
                      data-testid="scope-ctx-auto-btn"
                      onClick={() => onUpdateContextLimitOverride(null)}
                      title={`Сбросить к авто (провайдер: ${providerContextLength ?? '—'}${modelCapabilityContextLength ? `, модель: ${modelCapabilityContextLength}` : ''})`}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[0.625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 shrink-0"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      Авто
                    </button>
                  ) : (
                    <span className="text-[0.625rem] text-slate-500 dark:text-slate-400 shrink-0">
                      авто
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {CONTEXT_WINDOW_PRESETS.map((preset) => {
                    const isSelected = contextUsage.contextLimit === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        data-testid={`scope-ctx-preset-${preset.label}`}
                        onClick={() => onUpdateContextLimitOverride(preset.value)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[0.625rem] font-medium transition-colors ${
                          isSelected
                            ? 'mwai-accent-soft'
                            : 'border-slate-300/80 bg-white/80 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1024}
                    max={2097152}
                    step={1024}
                    data-testid="scope-ctx-limit-input"
                    aria-label="Окно контекста модели (токены)"
                    value={ctxDraft}
                    onChange={(e) => setCtxDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitCustomCtx();
                      }
                    }}
                    className="flex-1 min-w-0 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] tabular-nums dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    data-testid="scope-ctx-apply-btn"
                    onClick={commitCustomCtx}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Применить
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Cumulative Stats from Last User Task */}
          <div className="space-y-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
            <div className="flex items-center justify-between text-[0.6875rem]">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                От последней поставленной задачи
              </span>
              {isStreaming && (
                <span className="font-mono text-[0.65625rem] font-semibold mwai-accent-text">
                  выполняется
                </span>
              )}
            </div>

            {!taskStats.hasTask ? (
              <div className="rounded-lg border border-dashed border-slate-300/70 px-2.5 py-2 text-[0.6875rem] text-slate-500 dark:border-slate-700/70 dark:text-slate-400">
                Отправьте сообщение или задачу, чтобы отслеживать время, шаги и скорость ответа.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-100/65 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Общее время
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {taskStats.elapsedMs > 0 ? formatElapsedCompact(taskStats.elapsedMs) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Шаги · Инструменты
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {taskStats.stepsCount} · {taskStats.toolCallsCount}
                  </div>
                </div>
                <div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Ответ · Всего токенов
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {formatTokenCountCompact(taskStats.outputTokens)} ·{' '}
                    {formatTokenCountCompact(taskStats.totalProcessedTokens)}
                  </div>
                </div>
                <div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Скорость · Пик промпта
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {taskStats.avgTokPerSec > 0 ? `${taskStats.avgTokPerSec.toFixed(1)} t/s` : '—'} ·{' '}
                    {formatTokenCountCompact(taskStats.peakPromptTokens)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
