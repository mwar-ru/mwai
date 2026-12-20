import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Globe,
  Paperclip,
  Send,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { canAcquireProviderSlot, countActiveForProvider, getEffectiveConcurrencyLimit } from '../../core/concurrency';
import { getComposerPlaceholder } from '../../core/platformCopy';
import type {
  ActiveRequestSlot,
  AttachmentItem,
  PlatformKind,
  ProviderConfig,
  ReasoningEffort,
  SlashCommandConfig,
} from '../../types/mwai';

interface ComposerProps {
  modeLabel: string;
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  activeSlots: ActiveRequestSlot[];
  isCurrentScopeStreaming: boolean;
  queuedCount: number;
  webSearchEnabled: boolean;
  slashCommands: SlashCommandConfig[];
  onSelectProviderModel: (providerId: string, model: string) => void;
  onSelectEffort: (effort: ReasoningEffort) => void;
  onToggleWebSearch: () => void;
  onSend: (payload: {
    text: string;
    noContext: boolean;
    tempContext: boolean;
    attachments: AttachmentItem[];
    interrupt?: boolean;
  }) => void;
  onStopCurrentScope: () => void;
  platform?: PlatformKind;
}

export function Composer({
  modeLabel,
  providers,
  selectedProviderId,
  selectedModel,
  reasoningEffort,
  activeSlots,
  isCurrentScopeStreaming,
  queuedCount,
  webSearchEnabled,
  slashCommands,
  onSelectProviderModel,
  onSelectEffort,
  onToggleWebSearch,
  onSend,
  onStopCurrentScope,
  platform = 'windows',
}: ComposerProps) {
  const [text, setText] = useState('');
  const [noContext, setNoContext] = useState(false);
  const [tempContext, setTempContext] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeProvider =
    providers.find((p) => p.id === selectedProviderId) || providers[0];
  const concurrencyCheck = activeProvider
    ? canAcquireProviderSlot(activeProvider, activeSlots)
    : { allowed: true, activeCount: 0, limit: 1 };

  const slashPrefix = text.startsWith('/') ? text.split(/\s/)[0].toLowerCase() : '';
  const matchingSlash =
    slashPrefix && !text.includes(' ')
      ? slashCommands.filter((c) => c.command.toLowerCase().startsWith(slashPrefix))
      : [];

  const handleSubmit = (interrupt = false) => {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;
    if (!concurrencyCheck.allowed && !isCurrentScopeStreaming) return;
    onSend({
      text: trimmed,
      noContext,
      tempContext,
      attachments,
      interrupt,
    });
    setText('');
    setAttachments([]);
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files) return;
    const next: AttachmentItem[] = Array.from(files).map((file, idx) => ({
      id: `att-${Date.now()}-${idx}`,
      name: file.name,
      sizeBytes: file.size,
      kind: file.type.startsWith('image/')
        ? 'image'
        : /\.(ts|tsx|rs|py|json|toml|md|yml|yaml|js|css|html)$/i.test(file.name)
          ? 'code'
          : 'document',
    }));
    setAttachments((prev) => [...prev, ...next]);
  };

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950 sm:px-6">
      <div className="mx-auto max-w-4xl">
        {/* Provider busy lock banner */}
        {!concurrencyCheck.allowed && (
          <div
            role="alert"
            className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="break-words">{concurrencyCheck.reason}</span>
            </div>
          </div>
        )}

        {/* Slash command autocomplete popup */}
        {matchingSlash.length > 0 && (
          <div className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-md dark:border-slate-800 dark:bg-slate-900">
            {matchingSlash.map((cmd) => (
              <button
                key={cmd.command}
                type="button"
                onClick={() => setText(`${cmd.command} `)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                  {cmd.command}
                </span>
                <span className="truncate text-slate-500 dark:text-slate-400">
                  {cmd.description}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Controls row: provider/model selector, reasoning effort, context flags */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <label className="sr-only" htmlFor="composer-provider-select">
              Выбор провайдера
            </label>
            <select
              id="composer-provider-select"
              value={selectedProviderId}
              onChange={(e) => {
                const nextProv = providers.find((p) => p.id === e.target.value);
                if (nextProv) {
                  onSelectProviderModel(nextProv.id, nextProv.models[0] || '');
                }
              }}
              className="max-w-[200px] truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            >
              {providers.map((p) => {
                const busy = countActiveForProvider(p.id, activeSlots);
                const limit = getEffectiveConcurrencyLimit(p);
                const statusTag =
                  busy >= limit
                    ? ` [Занят ${busy}/${limit}]`
                    : busy > 0
                      ? ` [${busy}/${limit}]`
                      : '';
                return (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {statusTag}
                  </option>
                );
              })}
            </select>

            <label className="sr-only" htmlFor="composer-model-select">
              Выбор модели
            </label>
            <select
              id="composer-model-select"
              value={selectedModel}
              onChange={(e) => onSelectProviderModel(selectedProviderId, e.target.value)}
              className="max-w-[220px] truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            >
              {(activeProvider?.models || []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="composer-effort-select">
              Уровень размышлений
            </label>
            <select
              id="composer-effort-select"
              value={reasoningEffort}
              onChange={(e) => onSelectEffort(e.target.value as ReasoningEffort)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {(activeProvider?.reasoningEfforts || ['none', 'medium', 'high']).map((eff) => (
                <option key={eff} value={eff}>
                  Think: {eff}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                webSearchEnabled
                  ? 'border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Веб-поиск
            </button>
            <button
              type="button"
              onClick={() => {
                setNoContext((v) => !v);
                if (!noContext) setTempContext(false);
              }}
              aria-pressed={noContext}
              className={`rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                noContext
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              Без контекста
            </button>
            <button
              type="button"
              onClick={() => {
                setTempContext((v) => !v);
                if (!tempContext) setNoContext(false);
              }}
              aria-pressed={tempContext}
              className={`rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                tempContext
                  ? 'border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              Временный
            </button>
          </div>
        </div>

        {/* Attachments strip */}
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              >
                <span className="max-w-[160px] truncate font-mono">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  aria-label={`Удалить вложение ${att.name}`}
                  className="text-slate-400 hover:text-rose-500"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Input box */}
        <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-slate-50/70 p-2 focus-within:border-sky-500 dark:border-slate-700 dark:bg-slate-900">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Прикрепить файлы"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(false);
              }
            }}
            placeholder={getComposerPlaceholder(modeLabel, platform)}
            aria-label={`Поле ввода для режима ${modeLabel}`}
            className="max-h-40 min-h-[42px] flex-1 resize-none bg-transparent py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            {isCurrentScopeStreaming ? (
              <>
                <button
                  type="button"
                  onClick={() => handleSubmit(true)}
                  disabled={!text.trim()}
                  title="Прервать текущий шаг и вклиниться с уточнением"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-300 whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Вклиниться
                </button>
                <button
                  type="button"
                  onClick={onStopCurrentScope}
                  aria-label="Остановить генерацию"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Стоп
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={!concurrencyCheck.allowed || (!text.trim() && attachments.length === 0)}
                aria-label="Отправить сообщение"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                Отправить
              </button>
            )}
          </div>
        </div>

        {queuedCount > 0 && (
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            В очереди сообщений: {queuedCount}
          </p>
        )}
      </div>
    </div>
  );
}
