import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Brain,
  FolderGit2,
  Globe,
  Paperclip,
  Send,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { canAcquireProviderSlot } from '../../core/concurrency';
import { formatAttachmentSize, readBrowserFileAsAttachment } from '../../core/attachmentsSearch';
import {
  REASONING_EFFORT_LABELS,
  resolveModelCapability,
} from '../../core/modelCapabilities';
import { getComposerPlaceholder } from '../../core/platformCopy';
import { AnimatedSelect, type AnimatedSelectOption } from '../ui/AnimatedSelect';
import { ModelProviderPicker } from './ModelProviderPicker';
import type {
  ActiveRequestSlot,
  AppMode,
  AttachmentItem,
  ModelCapabilityRecord,
  PlatformKind,
  ProjectSession,
  ProviderConfig,
  ReasoningEffort,
  RecentModelEntry,
  SlashCommandConfig,
} from '../../types/mwai';

interface ComposerProps {
  mode?: AppMode;
  modeLabel: string;
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  activeSlots: ActiveRequestSlot[];
  isCurrentScopeStreaming: boolean;
  busyLabel?: string;
  interruptNotice?: string;
  queuedCount: number;
  webSearchEnabled: boolean;
  chatProjectContextEnabled?: boolean;
  chatLinkedProjectId?: string;
  projects?: ProjectSession[];
  onToggleChatProjectContext?: () => void;
  onSelectChatLinkedProject?: (projectId: string) => void;
  slashCommands: SlashCommandConfig[];
  capabilityCache?: Record<string, ModelCapabilityRecord>;
  favoriteModelKeys?: string[];
  recentModels?: RecentModelEntry[];
  onSelectProviderModel: (providerId: string, model: string) => void;
  onToggleFavoriteModel?: (providerId: string, model: string) => void;
  onRefreshProviderModels?: (
    providerId: string,
    options?: { hard?: boolean },
  ) => Promise<void> | void;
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
  insertMention?: { text: string; seq: number } | null;
}

export function Composer({
  mode = 'chat',
  modeLabel,
  providers,
  selectedProviderId,
  selectedModel,
  reasoningEffort,
  activeSlots,
  isCurrentScopeStreaming,
  busyLabel,
  interruptNotice,
  queuedCount,
  webSearchEnabled,
  chatProjectContextEnabled = false,
  chatLinkedProjectId,
  projects = [],
  onToggleChatProjectContext,
  onSelectChatLinkedProject,
  slashCommands,
  capabilityCache = {},
  favoriteModelKeys = [],
  recentModels = [],
  onSelectProviderModel,
  onToggleFavoriteModel,
  onRefreshProviderModels,
  onSelectEffort,
  onToggleWebSearch,
  onSend,
  onStopCurrentScope,
  platform = 'windows',
  insertMention = null,
}: ComposerProps) {
  const [text, setText] = useState('');
  const [noContext, setNoContext] = useState(false);
  const [tempContext, setTempContext] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [textareaWidthPx, setTextareaWidthPx] = useState<number>(640);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setTextareaWidthPx(next);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const minH = 38;
    const maxH = 240;
    el.style.height = 'auto';
    const nextH = text.length === 0 ? minH : Math.min(maxH, Math.max(minH, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
  }, [text, textareaWidthPx]);

  useEffect(() => {
    if (!insertMention?.text) return;
    setText((prev) => {
      const sep = prev.length > 0 && !/\s$/.test(prev) ? ' ' : '';
      return `${prev}${sep}${insertMention.text} `;
    });
    textareaRef.current?.focus();
  }, [insertMention?.seq]);

  const activeProvider =
    providers.find((p) => p.id === selectedProviderId) || providers[0];
  const concurrencyCheck = activeProvider
    ? canAcquireProviderSlot(activeProvider, activeSlots)
    : { allowed: true, activeCount: 0, limit: 1 };

  const activeCapability = useMemo(() => {
    if (!activeProvider || !selectedModel) return null;
    return resolveModelCapability(capabilityCache, activeProvider, selectedModel);
  }, [capabilityCache, activeProvider, selectedModel]);

  const effortOptions: AnimatedSelectOption<ReasoningEffort>[] = useMemo(() => {
    const levels = activeCapability?.supportedLevels?.length
      ? activeCapability.supportedLevels
      : activeProvider?.reasoningEfforts || (['none', 'medium', 'high'] as ReasoningEffort[]);
    return levels.map((eff) => ({
      value: eff,
      label: REASONING_EFFORT_LABELS[eff] ?? eff,
      hint: eff === 'none' ? 'Без цепочки рассуждений' : `reasoning_effort: ${eff}`,
    }));
  }, [activeCapability, activeProvider]);

  const thinkingUnsupported = activeCapability?.supportsThinking === false;

  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const slashPopupRef = useRef<HTMLDivElement>(null);
  const slashItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const slashPrefix = text.startsWith('/') ? text.split(/\s/)[0].toLowerCase() : '';
  const matchingSlash = useMemo(
    () =>
      !slashDismissed && slashPrefix && !text.includes(' ')
        ? slashCommands.filter((c) => c.command.toLowerCase().startsWith(slashPrefix))
        : [],
    [slashCommands, slashDismissed, slashPrefix, text],
  );

  useEffect(() => {
    setSlashActiveIndex(0);
  }, [slashPrefix, matchingSlash.length]);

  useEffect(() => {
    if (matchingSlash.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(slashActiveIndex, matchingSlash.length - 1));
    slashItemRefs.current[clampedIdx]?.scrollIntoView({ block: 'nearest' });
  }, [slashActiveIndex, matchingSlash.length]);

  const applySlashCommand = (cmd: SlashCommandConfig) => {
    setText(`${cmd.command} `);
    setSlashDismissed(false);
    textareaRef.current?.focus();
  };

  useEffect(() => {
    if (matchingSlash.length === 0) return;
    const onOutside = (e: PointerEvent) => {
      if (slashPopupRef.current && !slashPopupRef.current.contains(e.target as Node)) {
        setSlashDismissed(true);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissed(true);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [matchingSlash.length]);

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

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const handleFilesSelected = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const loaded = await Promise.all(
      list.map((file, idx) => readBrowserFileAsAttachment(file, idx)),
    );
    setAttachments((prev) => [...prev, ...loaded]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleFilesSelected(pastedFiles);
    }
  };

  return (
    <div className="border-t mwai-chrome px-3 py-2 sm:px-5">
      <div className="mx-auto max-w-4xl">
        {/* Provider busy lock banner */}
        {!concurrencyCheck.allowed && (
          <div
            role="alert"
            className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200 mwai-anim-pop-up-in"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="break-words">{concurrencyCheck.reason}</span>
            </div>
          </div>
        )}

        {/* Active task / CI-wait interrupt hint */}
        {isCurrentScopeStreaming && interruptNotice && (
          <div
            data-testid="composer-interrupt-notice"
            className="mb-2 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[0.71875rem] text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200"
          >
            <Zap className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="min-w-0 break-words">{interruptNotice}</span>
          </div>
        )}

        {/* Slash command autocomplete popup */}
        {matchingSlash.length > 0 && (
          <div
            ref={slashPopupRef}
            role="listbox"
            aria-label="Доступные команды"
            data-testid="composer-slash-popup"
            className="mb-2 max-h-52 overflow-y-auto rounded-xl border border-slate-300/80 bg-white/95 shadow-lg backdrop-blur-xl dark:border-slate-700/80 dark:bg-[#0d1424]/95 mwai-anim-pop-up-in"
          >
            {matchingSlash.map((cmd, idx) => {
              const isSelected = idx === Math.min(slashActiveIndex, matchingSlash.length - 1);
              return (
                <button
                  key={cmd.command}
                  ref={(el) => {
                    slashItemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={`composer-slash-item-${cmd.command.slice(1)}`}
                  data-active={isSelected ? 'true' : 'false'}
                  onMouseEnter={() => setSlashActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySlashCommand(cmd);
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'mwai-accent-soft font-medium'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="font-mono font-semibold mwai-accent-text shrink-0">
                    {cmd.command}
                  </span>
                  <span className="truncate text-slate-500 dark:text-slate-400">
                    {cmd.description}
                  </span>
                </button>
              );
            })}
            <div className="border-t border-slate-200/70 px-3 py-1 text-[0.625rem] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
              ↑/↓ выбор · Tab / Enter вставить · Esc закрыть
            </div>
          </div>
        )}

        {/* Controls row: searchable provider/model picker, capability-aware thinking select, context flags */}
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[0.71875rem]">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <ModelProviderPicker
              providers={providers}
              selectedProviderId={selectedProviderId}
              selectedModel={selectedModel}
              activeRequests={activeSlots}
              capabilityCache={capabilityCache}
              favoriteModelKeys={favoriteModelKeys}
              recentModels={recentModels}
              onSelectProviderAndModel={onSelectProviderModel}
              onToggleFavoriteModel={(pid, mid) => onToggleFavoriteModel?.(pid, mid)}
              onRefreshProviderModels={onRefreshProviderModels}
            />

            {thinkingUnsupported ? (
              <div
                data-testid="thinking-unsupported-indicator"
                title="Модель не поддерживает режим размышлений (определено автоматически; при появлении размышлений в ответе статус обновится)"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300/60 bg-slate-200/35 px-2.5 py-1 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-500 select-none"
              >
                <Brain className="h-3.5 w-3.5 opacity-50" />
                <span>Без размышлений</span>
              </div>
            ) : (
              <AnimatedSelect<ReasoningEffort>
                value={reasoningEffort}
                options={effortOptions}
                onChange={onSelectEffort}
                placement="top"
                size="sm"
                testId="composer-effort-select"
                ariaLabel="Уровень размышлений"
                title={
                  activeCapability?.supportsThinking === null
                    ? 'Способность к размышлениям уточнится автоматически после первого ответа модели'
                    : 'Уровень размышлений модели (reasoning_effort)'
                }
                prefix={
                  <Brain
                    className={`h-3.5 w-3.5 shrink-0 ${
                      reasoningEffort !== 'none' ? 'mwai-accent-text' : 'text-slate-400'
                    }`}
                  />
                }
                className="min-w-[116px]"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {mode === 'chat' && onToggleChatProjectContext && projects.length > 0 && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid="composer-chat-project-toggle"
                  onClick={onToggleChatProjectContext}
                  aria-pressed={chatProjectContextEnabled}
                  title={
                    chatProjectContextEnabled
                      ? 'Чат сейчас работает с контекстом выбранного проекта (нажмите, чтобы отключить)'
                      : 'Подключить контекст проекта как инструмент для этого чата (по умолчанию выключено)'
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                    chatProjectContextEnabled
                      ? 'mwai-accent-soft font-medium'
                      : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
                  }`}
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  Контекст проекта
                </button>
                {chatProjectContextEnabled && onSelectChatLinkedProject && (
                  <select
                    data-testid="composer-chat-project-select"
                    value={chatLinkedProjectId || projects[0]?.id || ''}
                    onChange={(e) => onSelectChatLinkedProject(e.target.value)}
                    aria-label="Проект для контекста чата"
                    className="max-w-[140px] truncate rounded-md border border-sky-500/40 bg-sky-500/10 px-1.5 py-1 text-xs font-medium text-sky-900 dark:text-sky-200"
                  >
                    {projects.map((p) => (
                      <option
                        key={p.id}
                        value={p.id}
                        className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                webSearchEnabled
                  ? 'mwai-accent-soft font-medium'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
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
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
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
                  ? 'mwai-accent-soft font-medium'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              Временный
            </button>
          </div>
        </div>

        {/* Attachments strip */}
        {attachments.length > 0 && (
          <div data-testid="composer-attachments" className="mb-2 flex flex-wrap items-center gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300/80 bg-white/85 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {att.kind === 'image' && att.dataUrl && (
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="h-7 w-7 rounded object-cover border border-black/10 dark:border-white/10"
                  />
                )}
                <div className="min-w-0">
                  <div className="max-w-[160px] truncate font-mono text-[0.6875rem] font-medium">
                    {att.name}
                  </div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    {att.previewText || formatAttachmentSize(att.sizeBytes)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  aria-label={`Удалить вложение ${att.name}`}
                  className="text-slate-400 hover:text-rose-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Input box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFiles(true);
          }}
          onDragLeave={() => setIsDraggingFiles(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            void handleFilesSelected(e.dataTransfer.files);
          }}
          className={`flex items-end gap-1.5 rounded-xl border p-1.5 mwai-focus-ring transition-colors backdrop-blur-sm ${
            isDraggingFiles
              ? 'border-sky-500 bg-sky-50/85 dark:border-sky-400 dark:bg-sky-950/50'
              : 'border-slate-400/40 bg-[#eef3f9]/68 dark:border-slate-700/75 dark:bg-slate-900/62'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Прикрепить файлы"
            title="Прикрепить изображения, код или документы (можно также вставить скриншот Ctrl+V или перетащить файл)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-300/50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <textarea
            ref={textareaRef}
            data-testid="composer-textarea"
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSlashDismissed(false);
            }}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (matchingSlash.length > 0) {
                const safeIdx = Math.max(
                  0,
                  Math.min(slashActiveIndex, matchingSlash.length - 1),
                );
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashActiveIndex((prev) => (prev + 1) % matchingSlash.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashActiveIndex(
                    (prev) => (prev - 1 + matchingSlash.length) % matchingSlash.length,
                  );
                  return;
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  applySlashCommand(matchingSlash[safeIdx]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSlashDismissed(true);
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  const chosen = matchingSlash[safeIdx];
                  if (chosen && text.trim().toLowerCase() !== chosen.command.toLowerCase()) {
                    e.preventDefault();
                    applySlashCommand(chosen);
                    return;
                  }
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(isCurrentScopeStreaming);
              }
            }}
            placeholder={getComposerPlaceholder(
              modeLabel,
              platform,
              textareaWidthPx,
              isCurrentScopeStreaming,
            )}
            aria-label={`Поле ввода для режима ${modeLabel}`}
            className="min-h-[38px] max-h-[240px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[0.84375rem] leading-snug text-slate-900 outline-none placeholder:truncate placeholder:text-slate-400 dark:text-slate-100"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            {isCurrentScopeStreaming ? (
              <>
                {busyLabel && (
                  <span
                    data-testid="composer-busy-label"
                    title={busyLabel}
                    className="hidden sm:inline-flex max-w-[180px] items-center gap-1.5 rounded-lg bg-slate-200/70 px-2 py-1 text-[0.6875rem] font-medium text-slate-600 dark:bg-slate-800/80 dark:text-slate-300 truncate"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500 animate-pulse" />
                    <span className="truncate">{busyLabel}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleSubmit(true)}
                  disabled={!text.trim() && attachments.length === 0}
                  title="Прервать текущий шаг или ожидание и вклиниться с новым сообщением"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-300 whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Вклиниться
                </button>
                <button
                  type="button"
                  onClick={onStopCurrentScope}
                  aria-label="Остановить генерацию"
                  title={busyLabel || 'Остановить генерацию, инструменты или ожидание CI'}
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
                className="inline-flex h-9 items-center gap-1.5 rounded-lg mwai-accent-btn px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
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
