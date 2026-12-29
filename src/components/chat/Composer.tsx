import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  Brain,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Film,
  FolderGit2,
  Globe,
  Loader2,
  MessageSquareOff,
  Mic,
  Paperclip,
  Pencil,
  ScanText,
  Send,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { invokeBackend, isTauriRuntime, listenBackendEvent } from '../../api/transport';
import { canAcquireProviderSlot } from '../../core/concurrency';
import {
  encodePcm16MonoWav,
  formatAttachmentSize,
  formatRecordingDuration,
  readBrowserFileAsAttachment,
  readPickedPayloadAsAttachment,
  type PickedAttachmentFilePayload,
} from '../../core/attachmentsSearch';
import { isAttachmentEligibleForOriginalEdit } from '../../core/textFileEditor';
import { base64ToBytes, extractDocumentContent } from '../../core/officeDocuments';
import {
  attachmentKindToModality,
  MODEL_MODALITY_LABELS,
  REASONING_EFFORT_LABELS,
  resolveModelCapability,
  resolveModelModalities,
} from '../../core/modelCapabilities';
import {
  DEFAULT_LOCAL_WHISPER_CONFIG,
  mergeVoiceTranscriptIntoDraft,
  resolveAudioInputStrategy,
  type DefaultSttModelRef,
  type LocalWhisperConfig,
} from '../../core/stt';
import {
  DEFAULT_LOCAL_OCR_CONFIG,
  resolveImageInputStrategy,
  type DefaultOcrModelRef,
  type LocalOcrConfig,
} from '../../core/ocr';
import { getComposerPlaceholder } from '../../core/platformCopy';
import {
  getSendShortcutLabel,
  normalizeComposerSendShortcut,
  shouldSubmitComposerKey,
} from '../../core/hotkeys';
import { resolveComposerToolbarLayout } from '../../core/composerLayout';
import { partitionRemoteWatchDevices } from '../../core/settingsSync';
import { AnimatedSelect, type AnimatedSelectOption } from '../ui/AnimatedSelect';
import { ModelProviderPicker } from './ModelProviderPicker';
import type {
  ActiveRequestSlot,
  AgentPolicy,
  AppMode,
  AttachmentItem,
  ComposerSendShortcut,
  ModelCapabilityRecord,
  ModelModality,
  ModelModalityOverrides,
  PlatformKind,
  ProjectSession,
  ProviderConfig,
  ReasoningEffort,
  RecentModelEntry,
  RemoteWatchDeviceInfo,
  SlashCommandConfig,
} from '../../types/mwai';

interface ComposerProps {
  mode?: AppMode;
  modeLabel: string;
  agentPolicy?: AgentPolicy;
  onChangeAgentPolicy?: (policy: AgentPolicy) => void;
  remoteWatchDevices?: RemoteWatchDeviceInfo[];
  watchIntervalSec?: number;
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  activeSlots: ActiveRequestSlot[];
  isCurrentScopeStreaming: boolean;
  busyLabel?: string;
  interruptNotice?: string;
  queuedCount: number;
  queuePosition?: number;
  webSearchEnabled: boolean;
  chatProjectContextEnabled?: boolean;
  chatLinkedProjectId?: string;
  projects?: ProjectSession[];
  onToggleChatProjectContext?: () => void;
  onSelectChatLinkedProject?: (projectId: string) => void;
  slashCommands: SlashCommandConfig[];
  capabilityCache?: Record<string, ModelCapabilityRecord>;
  modelModalityOverrides?: Record<string, ModelModalityOverrides>;
  defaultSttModel?: DefaultSttModelRef | null;
  localWhisperConfig?: LocalWhisperConfig;
  onTranscribeAudio?: (att: AttachmentItem) => Promise<string>;
  defaultOcrModel?: DefaultOcrModelRef | null;
  localOcrConfig?: LocalOcrConfig;
  onOcrImage?: (att: AttachmentItem) => Promise<string>;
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
  sendShortcut?: ComposerSendShortcut;
  insertMention?: { text: string; seq: number } | null;
}

function CollapsibleNoticeStrip({
  testId,
  role,
  tone,
  icon,
  summary,
  details,
}: {
  testId?: string;
  role?: string;
  tone: 'amber' | 'sky' | 'teal' | 'violet';
  icon: React.ReactNode;
  summary: string;
  details?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasExtraDetails = Boolean(details && details.trim() && details.trim() !== summary.trim());
  const toneClasses: Record<'amber' | 'sky' | 'teal' | 'violet', string> = {
    amber:
      'border-amber-500/35 bg-amber-50/90 text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200',
    sky: 'border-sky-500/35 bg-sky-500/10 text-sky-900 dark:border-sky-400/35 dark:bg-sky-950/35 dark:text-sky-200',
    teal: 'border-teal-500/35 bg-teal-500/10 text-teal-900 dark:border-teal-400/35 dark:bg-teal-950/35 dark:text-teal-200',
    violet:
      'border-violet-500/35 bg-violet-500/10 text-violet-900 dark:border-violet-400/35 dark:bg-violet-950/35 dark:text-violet-200',
  };

  if (!hasExtraDetails) {
    return (
      <div
        role={role}
        data-testid={testId}
        title={summary}
        className={`mb-1.5 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[0.6875rem] ${toneClasses[tone]}`}
      >
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 flex-1 truncate">{summary}</span>
      </div>
    );
  }

  return (
    <div
      role={role}
      data-testid={testId}
      className={`mb-1.5 rounded-lg border text-[0.6875rem] ${toneClasses[tone]}`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        title={expanded ? 'Свернуть подробности' : `${summary} — нажмите, чтобы раскрыть подробнее`}
        className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left transition-opacity hover:opacity-90"
      >
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{summary}</span>
        <span className="shrink-0 opacity-75">
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </span>
      </button>
      {expanded && (
        <div className="border-t border-current/15 px-2.5 py-1.5 text-[0.6875rem] leading-relaxed opacity-90 whitespace-pre-wrap break-words">
          {details}
        </div>
      )}
    </div>
  );
}

export function Composer({
  mode = 'chat',
  modeLabel,
  agentPolicy,
  onChangeAgentPolicy,
  remoteWatchDevices,
  watchIntervalSec,
  providers,
  selectedProviderId,
  selectedModel,
  reasoningEffort,
  activeSlots,
  isCurrentScopeStreaming,
  busyLabel,
  interruptNotice,
  queuedCount,
  queuePosition = 0,
  webSearchEnabled,
  chatProjectContextEnabled = false,
  chatLinkedProjectId,
  projects = [],
  onToggleChatProjectContext,
  onSelectChatLinkedProject,
  slashCommands,
  capabilityCache = {},
  modelModalityOverrides,
  defaultSttModel = null,
  localWhisperConfig = DEFAULT_LOCAL_WHISPER_CONFIG,
  onTranscribeAudio,
  defaultOcrModel = null,
  localOcrConfig = DEFAULT_LOCAL_OCR_CONFIG,
  onOcrImage,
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
  sendShortcut = 'enter',
  insertMention = null,
}: ComposerProps) {
  const effectiveSendShortcut = normalizeComposerSendShortcut(sendShortcut);
  const sendShortcutLabel = getSendShortcutLabel(effectiveSendShortcut, platform);
  const sendShortcutRef = useRef<ComposerSendShortcut>(effectiveSendShortcut);
  sendShortcutRef.current = effectiveSendShortcut;
  const [text, setText] = useState('');
  const [noContext, setNoContext] = useState(false);
  const [tempContext, setTempContext] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const noContextRef = useRef(noContext);
  noContextRef.current = noContext;
  const tempContextRef = useRef(tempContext);
  tempContextRef.current = tempContext;
  const composerInnerRef = useRef<HTMLDivElement>(null);
  const [composerWidth, setComposerWidth] = useState<number>(760);
  const [textareaWidthPx, setTextareaWidthPx] = useState<number>(640);

  useEffect(() => {
    const el = composerInnerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setComposerWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  const hasProjectContextToggle = Boolean(
    mode === 'chat' && onToggleChatProjectContext && projects.length > 0,
  );
  const toolbarLayout = useMemo(
    () =>
      resolveComposerToolbarLayout({
        containerWidth: composerWidth,
        mode,
        hasAgentPolicy: Boolean(agentPolicy && onChangeAgentPolicy),
        hasProjectContextToggle,
        chatProjectContextEnabled,
      }),
    [
      composerWidth,
      mode,
      agentPolicy,
      onChangeAgentPolicy,
      hasProjectContextToggle,
      chatProjectContextEnabled,
    ],
  );

  const partitionedRemoteWatch = useMemo(
    () =>
      partitionRemoteWatchDevices(remoteWatchDevices, {
        projectIntervalSec: watchIntervalSec,
      }),
    [remoteWatchDevices, watchIntervalSec],
  );

  const policySelectOptions: AnimatedSelectOption<AgentPolicy>[] = useMemo(
    () => [
      { value: 'auto', label: 'Auto', hint: 'Автономно с подтверждением опасных действий' },
      { value: 'plan', label: 'Plan', hint: 'Только чтение, вопросы и составление плана' },
      { value: 'build', label: 'Build', hint: 'Полный автономный режим правок и команд' },
      { value: 'watch', label: 'Watch', hint: 'Фоновый мониторинг Git, CI и уведомления' },
    ],
    [],
  );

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

  const activeModalities = useMemo(() => {
    if (!activeProvider || !selectedModel) {
      return resolveModelModalities(null, null);
    }
    const key = `${activeProvider.id}::${selectedModel}`;
    return resolveModelModalities(activeCapability, modelModalityOverrides?.[key]);
  }, [activeCapability, activeProvider, selectedModel, modelModalityOverrides]);

  const audioStrategy = useMemo(
    () =>
      resolveAudioInputStrategy({
        activeModelSupportsAudio: activeModalities.audio,
        defaultSttModel,
        localWhisperConfig,
        providers,
      }),
    [activeModalities.audio, defaultSttModel, localWhisperConfig, providers],
  );

  const hasAudioAttachmentForStt = useMemo(
    () =>
      (audioStrategy.mode === 'stt_api' || audioStrategy.mode === 'stt_local') &&
      attachments.some((a) => a.kind === 'audio'),
    [attachments, audioStrategy.mode],
  );

  const imageStrategy = useMemo(
    () =>
      resolveImageInputStrategy({
        activeModelSupportsVision: activeModalities.vision,
        defaultOcrModel,
        localOcrConfig,
        providers,
      }),
    [activeModalities.vision, defaultOcrModel, localOcrConfig, providers],
  );

  const isOcrFallbackActive =
    imageStrategy.mode === 'ocr_api' ||
    imageStrategy.mode === 'ocr_local_cli' ||
    imageStrategy.mode === 'ocr_browser';

  const hasImageAttachmentForOcr = useMemo(
    () =>
      isOcrFallbackActive &&
      attachments.some((a) => a.kind === 'image' && Boolean(a.dataBase64)),
    [attachments, isOcrFallbackActive],
  );

  const hasPdfAttachmentForTextExtract = useMemo(
    () =>
      !activeModalities.pdf &&
      attachments.some((a) => a.kind === 'pdf' && Boolean(a.dataBase64) && !a.textContent),
    [attachments, activeModalities.pdf],
  );

  const unsupportedAttachmentModalities = useMemo(() => {
    const missing = new Set<ModelModality>();
    for (const att of attachments) {
      const mod = attachmentKindToModality(att.kind);
      if (mod === 'audio' && (audioStrategy.mode === 'stt_api' || audioStrategy.mode === 'stt_local')) {
        continue;
      }
      if (mod === 'vision' && isOcrFallbackActive) {
        continue;
      }
      if (mod === 'pdf') {
        // Built-in PDF text extractor handles PDF attachments for models without native PDF support.
        continue;
      }
      if (mod && !activeModalities[mod]) {
        missing.add(mod);
      }
    }
    return Array.from(missing);
  }, [attachments, activeModalities, audioStrategy.mode, isOcrFallbackActive]);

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

  interface BackgroundVoiceJob {
    id: string;
    promise: Promise<string>;
    claimedBySend: boolean;
  }

  const [bgVoiceCount, setBgVoiceCount] = useState(0);
  const bgVoiceJobsRef = useRef<BackgroundVoiceJob[]>([]);

  const claimAndAwaitPendingVoiceJobs = async (): Promise<string[]> => {
    const pending = bgVoiceJobsRef.current.filter((job) => !job.claimedBySend);
    if (pending.length === 0) return [];
    for (const job of pending) {
      job.claimedBySend = true;
    }
    const results = await Promise.all(pending.map((job) => job.promise));
    return results.map((r) => r.trim()).filter(Boolean);
  };

  const transcribeAndSend = async (
    baseText: string,
    items: AttachmentItem[],
    opts: { interrupt?: boolean; fallbackAttachOnError?: AttachmentItem; requireTranscriptForItemId?: string },
  ): Promise<boolean> => {
    setVoiceError(null);
    setIsTranscribing(true);
    try {
      const pendingBgTranscripts = await claimAndAwaitPendingVoiceJobs();
      const transcripts: string[] = [...pendingBgTranscripts];
      const prepared: AttachmentItem[] = [];
      let requiredItemHadText = !opts.requireTranscriptForItemId;

      for (const att of items) {
        if (
          att.kind === 'audio' &&
          att.dataBase64 &&
          onTranscribeAudio &&
          (audioStrategy.mode === 'stt_api' || audioStrategy.mode === 'stt_local')
        ) {
          const recognized = (await onTranscribeAudio(att)).trim();
          if (att.id === opts.requireTranscriptForItemId && recognized) {
            requiredItemHadText = true;
          }
          if (recognized) {
            transcripts.push(
              att.id === opts.requireTranscriptForItemId
                ? recognized
                : `[Расшифровка аудио «${att.name}»]:\n${recognized}`,
            );
          }
          prepared.push({
            ...att,
            skipBinaryForLlm: true,
            previewText: recognized ? 'Расшифровано (STT)' : att.previewText,
          });
        } else if (
          att.kind === 'image' &&
          att.dataBase64 &&
          onOcrImage &&
          isOcrFallbackActive
        ) {
          const extracted = (await onOcrImage(att)).trim();
          if (extracted) {
            transcripts.push(`[Текст с изображения «${att.name}» (OCR)]:\n${extracted}`);
          } else {
            transcripts.push(
              `[Изображение «${att.name}»: OCR не обнаружил читаемого текста]`,
            );
          }
          prepared.push({
            ...att,
            skipBinaryForLlm: true,
            previewText: extracted ? 'Текст извлечён (OCR)' : 'OCR: текст не найден',
          });
        } else if (
          att.kind === 'pdf' &&
          att.dataBase64 &&
          !activeModalities.pdf &&
          !att.textContent
        ) {
          try {
            const extracted = await extractDocumentContent(
              base64ToBytes(att.dataBase64),
              att.name,
              { maxChars: 48_000 },
              att.mimeType,
            );
            prepared.push({
              ...att,
              textContent: extracted.text,
              skipBinaryForLlm: true,
              previewText: `${extracted.summary} · текст извлечён`,
            });
          } catch (pdfErr) {
            const errMsg = pdfErr instanceof Error ? pdfErr.message : 'ошибка разбора PDF';
            prepared.push({
              ...att,
              textContent: `[PDF «${att.name}»: не удалось извлечь текст (${errMsg})]`,
              skipBinaryForLlm: true,
              previewText: `PDF (${errMsg})`,
            });
          }
        } else {
          // Preserve all other files (video, native PDF, code, documents, native media) for the main model
          prepared.push(att);
        }
      }

      if (!requiredItemHadText && pendingBgTranscripts.length === 0 && !baseText.trim()) {
        setVoiceError(`STT (${audioStrategy.label}): речь не распознана.`);
        if (opts.fallbackAttachOnError) {
          setAttachments((prev) =>
            prev.some((a) => a.id === opts.fallbackAttachOnError!.id)
              ? prev
              : [...prev, opts.fallbackAttachOnError!],
          );
        }
        return false;
      }

      const combinedText = [baseText.trim(), ...transcripts].filter(Boolean).join('\n\n');
      if (!combinedText && prepared.length === 0) return false;

      onSend({
        text: combinedText,
        noContext: noContextRef.current,
        tempContext: tempContextRef.current,
        attachments: prepared,
        interrupt: Boolean(opts.interrupt),
      });
      setText('');
      setAttachments([]);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка обработки вложения (STT/OCR).';
      setVoiceError(`STT/OCR: ${msg}`);
      if (opts.fallbackAttachOnError) {
        setAttachments((prev) =>
          prev.some((a) => a.id === opts.fallbackAttachOnError!.id)
            ? prev
            : [...prev, opts.fallbackAttachOnError!],
        );
      }
      return false;
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSubmit = (interrupt = false) => {
    const trimmed = text.trim();
    const hasPendingBgVoice = bgVoiceJobsRef.current.some((j) => !j.claimedBySend);
    if (!trimmed && attachments.length === 0 && !hasPendingBgVoice) return;
    if (isTranscribing) return;

    const needsAudioStt =
      Boolean(onTranscribeAudio) &&
      (audioStrategy.mode === 'stt_api' || audioStrategy.mode === 'stt_local') &&
      attachments.some((a) => a.kind === 'audio' && Boolean(a.dataBase64));

    const needsImageOcr =
      Boolean(onOcrImage) &&
      isOcrFallbackActive &&
      attachments.some((a) => a.kind === 'image' && Boolean(a.dataBase64));

    const needsPdfExtract =
      !activeModalities.pdf &&
      attachments.some((a) => a.kind === 'pdf' && Boolean(a.dataBase64) && !a.textContent);

    if (!needsAudioStt && !needsImageOcr && !needsPdfExtract && !hasPendingBgVoice) {
      onSend({
        text: trimmed,
        noContext,
        tempContext,
        attachments,
        interrupt,
      });
      setText('');
      setAttachments([]);
      return;
    }

    void transcribeAndSend(trimmed, [...attachments], { interrupt });
  };

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef<number>(0);
  const cancelRecordingRef = useRef<boolean>(false);
  const stopActionRef = useRef<'draft' | 'send'>('draft');
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const isTranscribingRef = useRef(isTranscribing);
  isTranscribingRef.current = isTranscribing;
  const audioStrategyRef = useRef(audioStrategy);
  audioStrategyRef.current = audioStrategy;
  const isCurrentScopeStreamingRef = useRef(isCurrentScopeStreaming);
  isCurrentScopeStreamingRef.current = isCurrentScopeStreaming;

  const cleanupRecordingResources = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  const handleCancelVoiceRecording = () => {
    cancelRecordingRef.current = true;
    stopActionRef.current = 'draft';
    audioChunksRef.current = [];
    setVoiceError(null);
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecordingResources();
      setIsRecording(false);
      setRecordingSec(0);
      cancelRecordingRef.current = false;
    }
  };

  const handleStopVoiceRecording = (action: 'draft' | 'send') => {
    setVoiceError(null);
    stopActionRef.current = action;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecordingResources();
      setIsRecording(false);
      setRecordingSec(0);
    }
  };

  const startBackgroundVoiceTranscription = (
    rawBlob: Blob,
    stem: string,
    durationSec: number,
  ) => {
    const jobId = `bg-voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const job: BackgroundVoiceJob = {
      id: jobId,
      claimedBySend: false,
      promise: Promise.resolve(''),
    };
    setBgVoiceCount((c) => c + 1);
    job.promise = (async () => {
      try {
        const audioFile = await convertBlobToWavFile(rawBlob, stem);
        const att = await readBrowserFileAsAttachment(audioFile, Date.now() % 1000);
        att.durationSec = durationSec;
        att.previewText = `${formatRecordingDuration(durationSec)} · ${formatAttachmentSize(att.sizeBytes)}`;
        if (!onTranscribeAudio) return '';
        const recognized = (await onTranscribeAudio(att)).trim();
        if (!job.claimedBySend) {
          if (recognized) {
            setText((prev) => mergeVoiceTranscriptIntoDraft(prev, recognized));
          } else {
            setVoiceError(`STT (${audioStrategyRef.current.label}): речь не распознана.`);
          }
        }
        return recognized;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка распознавания речи (STT).';
        setVoiceError(`STT: ${msg}`);
        return '';
      } finally {
        bgVoiceJobsRef.current = bgVoiceJobsRef.current.filter((j) => j.id !== jobId);
        setBgVoiceCount((c) => Math.max(0, c - 1));
      }
    })();
    bgVoiceJobsRef.current = [...bgVoiceJobsRef.current, job];
  };

  const handleStartVoiceRecording = async () => {
    setVoiceError(null);
    if (isRecordingRef.current || isTranscribingRef.current) return;
    if (audioStrategyRef.current.mode === 'none') return;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Запись с микрофона недоступна в этом окружении.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;
      stopActionRef.current = 'draft';
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m),
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && !cancelRecordingRef.current) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelRecordingRef.current;
        const stopAction = stopActionRef.current;
        cancelRecordingRef.current = false;
        stopActionRef.current = 'draft';
        const durationSec = Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000));
        const blobType = recorder.mimeType || preferredMime || 'audio/webm';
        const rawBlob = new Blob(audioChunksRef.current, { type: blobType });
        audioChunksRef.current = [];
        cleanupRecordingResources();
        setIsRecording(false);
        setRecordingSec(0);
        if (wasCancelled || rawBlob.size === 0) return;

        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const stem = `voice-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const strategyMode = audioStrategyRef.current.mode;
        const isSttMode =
          Boolean(onTranscribeAudio) && (strategyMode === 'stt_api' || strategyMode === 'stt_local');

        if (stopAction === 'draft') {
          if (isSttMode) {
            // Non-blocking background transcription: mic is free immediately for more clips / typing / files
            startBackgroundVoiceTranscription(rawBlob, stem, durationSec);
            return;
          }
          void (async () => {
            const audioFile = await convertBlobToWavFile(rawBlob, stem);
            const att = await readBrowserFileAsAttachment(audioFile, Date.now() % 1000);
            att.durationSec = durationSec;
            att.previewText = `${formatRecordingDuration(durationSec)} · ${formatAttachmentSize(att.sizeBytes)}`;
            setAttachments((prev) => [...prev, att]);
          })();
          return;
        }

        // Instant send mode ('send'): stop recording and immediately dispatch to chat
        void (async () => {
          const audioFile = await convertBlobToWavFile(rawBlob, stem);
          const att = await readBrowserFileAsAttachment(audioFile, Date.now() % 1000);
          att.durationSec = durationSec;
          att.previewText = `${formatRecordingDuration(durationSec)} · ${formatAttachmentSize(att.sizeBytes)}`;
          if (isSttMode) {
            await transcribeAndSend(textRef.current, [...attachmentsRef.current, att], {
              interrupt: isCurrentScopeStreamingRef.current,
              fallbackAttachOnError: att,
              requireTranscriptForItemId: att.id,
            });
            return;
          }
          const pendingBg = await claimAndAwaitPendingVoiceJobs();
          const mergedText = [textRef.current.trim(), ...pendingBg].filter(Boolean).join('\n\n');
          onSend({
            text: mergedText,
            noContext: noContextRef.current,
            tempContext: tempContextRef.current,
            attachments: [...attachmentsRef.current, att],
            interrupt: isCurrentScopeStreamingRef.current,
          });
          setText('');
          setAttachments([]);
        })();
      };

      recorder.start(250);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
      }, 250);
    } catch (err) {
      cleanupRecordingResources();
      setIsRecording(false);
      setRecordingSec(0);
      const msg = err instanceof Error ? err.message : 'Нет доступа к микрофону.';
      setVoiceError(`Не удалось начать запись: ${msg}`);
    }
  };

  const handleToggleVoiceRecording = async () => {
    if (isRecordingRef.current) {
      handleStopVoiceRecording('draft');
      return;
    }
    await handleStartVoiceRecording();
  };

  const voiceHotkeysRef = useRef({
    start: handleStartVoiceRecording,
    stop: handleStopVoiceRecording,
    cancel: handleCancelVoiceRecording,
  });
  voiceHotkeysRef.current = {
    start: handleStartVoiceRecording,
    stop: handleStopVoiceRecording,
    cancel: handleCancelVoiceRecording,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      // Ctrl+R (EN or RU layout): toggle voice recording (prevents browser/WebView reload)
      if (
        e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.code === 'KeyR' || e.key.toLowerCase() === 'r' || e.key.toLowerCase() === 'к')
      ) {
        if (audioStrategyRef.current.mode === 'none') return;
        e.preventDefault();
        if (isRecordingRef.current) {
          voiceHotkeysRef.current.stop('draft');
        } else if (!isTranscribingRef.current) {
          void voiceHotkeysRef.current.start();
        }
        return;
      }

      if (!isRecordingRef.current) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        voiceHotkeysRef.current.cancel();
        return;
      }

      if (
        shouldSubmitComposerKey(e, sendShortcutRef.current) ||
        (e.key === 'Enter' &&
          !e.shiftKey &&
          !e.altKey &&
          document.activeElement !== textareaRef.current)
      ) {
        e.preventDefault();
        voiceHotkeysRef.current.stop('send');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      cleanupRecordingResources();
    };
  }, []);

  const convertBlobToWavFile = async (rawBlob: Blob, fileStem: string): Promise<File> => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      const ext = rawBlob.type.includes('ogg') ? 'ogg' : rawBlob.type.includes('mp4') ? 'm4a' : 'webm';
      return new File([rawBlob], `${fileStem}.${ext}`, { type: rawBlob.type || 'audio/webm' });
    }
    const ctx = new AudioCtx();
    try {
      const ab = await rawBlob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab);
      const targetRate = 16000;
      const outLength = Math.max(1, Math.round(decoded.duration * targetRate));
      const mono = new Float32Array(outLength);
      const chCount = decoded.numberOfChannels || 1;
      for (let i = 0; i < outLength; i += 1) {
        const srcPos = (i / targetRate) * decoded.sampleRate;
        const idx0 = Math.min(decoded.length - 1, Math.floor(srcPos));
        const idx1 = Math.min(decoded.length - 1, idx0 + 1);
        const frac = srcPos - idx0;
        let sum = 0;
        for (let ch = 0; ch < chCount; ch += 1) {
          const channelData = decoded.getChannelData(ch);
          sum += channelData[idx0] * (1 - frac) + channelData[idx1] * frac;
        }
        mono[i] = sum / chCount;
      }
      const wavBytes = encodePcm16MonoWav(mono, targetRate);
      const wavBuffer = new ArrayBuffer(wavBytes.byteLength);
      new Uint8Array(wavBuffer).set(wavBytes);
      return new File([wavBuffer], `${fileStem}.wav`, { type: 'audio/wav' });
    } catch {
      const ext = rawBlob.type.includes('ogg') ? 'ogg' : rawBlob.type.includes('mp4') ? 'm4a' : 'webm';
      return new File([rawBlob], `${fileStem}.${ext}`, { type: rawBlob.type || 'audio/webm' });
    } finally {
      void ctx.close().catch(() => {});
    }
  };

  const lastNativeDropAtRef = useRef<number>(0);

  useEffect(() => {
    if (!isTauriRuntime() || platform === 'android') return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenBackendEvent<string[]>('mwai://native-file-drop', (paths) => {
      if (!active || !Array.isArray(paths) || paths.length === 0) return;
      lastNativeDropAtRef.current = Date.now();
      setIsDraggingFiles(false);
      void (async () => {
        try {
          const payloads = await invokeBackend<PickedAttachmentFilePayload[]>(
            'read_picked_attachment_files',
            { paths },
          );
          if (!active || !payloads || payloads.length === 0) return;
          const loaded = await Promise.all(
            payloads.map((p, idx) => readPickedPayloadAsAttachment(p, idx)),
          );
          if (active && loaded.length > 0) {
            setAttachments((prev) => [...prev, ...loaded]);
          }
        } catch {
          // Ignore unreadable dropped directories/system items
        }
      })();
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [platform]);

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

  const handleAttachButtonClick = async () => {
    if (isTauriRuntime() && platform !== 'android') {
      try {
        const payloads = await invokeBackend<PickedAttachmentFilePayload[]>(
          'pick_attachment_files',
          { title: 'Выберите файлы для прикрепления' },
        );
        if (payloads && payloads.length > 0) {
          const loaded = await Promise.all(
            payloads.map((p, idx) => readPickedPayloadAsAttachment(p, idx)),
          );
          setAttachments((prev) => [...prev, ...loaded]);
        }
        return;
      } catch {
        // Fallback to standard HTML file input
      }
    }
    fileInputRef.current?.click();
  };

  const handleToggleAttachmentOriginalEdit = async (att: AttachmentItem) => {
    if (!att.sourceDiskPath) return;
    const nextAllowed = !Boolean(att.allowOriginalEdit);
    if (isTauriRuntime()) {
      try {
        await invokeBackend('set_attachment_edit_permission', {
          path: att.sourceDiskPath,
          allowed: nextAllowed,
        });
      } catch {
        return;
      }
    }
    setAttachments((prev) =>
      prev.map((a) => (a.id === att.id ? { ...a, allowOriginalEdit: nextAllowed } : a)),
    );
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
      <div ref={composerInnerRef} className="@container mx-auto max-w-4xl">
        {/* Compact 1-line collapsible status notices */}
        {queuePosition > 0 ? (
          <CollapsibleNoticeStrip
            testId="composer-queue-notice"
            tone="sky"
            icon={<Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
            summary={`Очередь провайдера (#${queuePosition}) — запрос стартует автоматически`}
            details="Провайдер сейчас обрабатывает другой запрос. Ваш запрос находится в общей очереди FIFO и начнёт выполняться сразу после освобождения слота."
          />
        ) : !concurrencyCheck.allowed && !isCurrentScopeStreaming ? (
          <CollapsibleNoticeStrip
            testId="composer-provider-busy-notice"
            role="status"
            tone="amber"
            icon={<AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />}
            summary={`Провайдер «${activeProvider?.name || 'выбранный'}» занят — сообщение встанет в очередь`}
            details={concurrencyCheck.reason}
          />
        ) : null}

        {/* Active task / CI-wait interrupt hint (1-line collapsible) */}
        {isCurrentScopeStreaming && interruptNotice && queuePosition === 0 && (
          <CollapsibleNoticeStrip
            testId="composer-interrupt-notice"
            tone="amber"
            icon={<Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />}
            summary="Задача выполняется — новое сообщение вклинится в текущий шаг"
            details={interruptNotice}
          />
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

        {/* Strictly single-row container-adapted controls bar above the input */}
        <div
          data-testid="composer-controls-row"
          className="mb-1.5 flex flex-nowrap items-center justify-between gap-1.5 text-[0.71875rem]"
        >
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5">
            {toolbarLayout.policyVariant === 'tabs' && agentPolicy && onChangeAgentPolicy && (
              <div
                role="group"
                aria-label="Политика режима Агент"
                data-testid="composer-policy-tabs"
                className="flex shrink-0 items-center gap-0.5 rounded-md bg-slate-200/80 p-0.5 dark:bg-slate-900"
              >
                {(['auto', 'plan', 'build', 'watch'] as AgentPolicy[]).map((pol) => {
                  const hasLiveRemote = pol === 'watch' && partitionedRemoteWatch.live.length > 0;
                  const hasStaleRemote =
                    pol === 'watch' &&
                    partitionedRemoteWatch.live.length === 0 &&
                    partitionedRemoteWatch.stale.length > 0;
                  const titleText =
                    pol === 'watch'
                      ? hasLiveRemote
                        ? `Локальный Watch (уже активен на: ${partitionedRemoteWatch.live.map((d) => d.deviceName).join(', ')})`
                        : hasStaleRemote
                          ? `Локальный Watch (ранее на ${partitionedRemoteWatch.stale.map((d) => d.deviceName).join(', ')}, сейчас нет пинга)`
                          : 'Режим фонового наблюдения Watch'
                      : `Режим агента: ${pol.toUpperCase()}`;
                  return (
                    <button
                      key={pol}
                      type="button"
                      data-testid={`composer-policy-${pol}`}
                      onClick={() => onChangeAgentPolicy(pol)}
                      aria-pressed={agentPolicy === pol}
                      title={titleText}
                      className={`rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold capitalize transition-colors whitespace-nowrap ${
                        agentPolicy === pol
                          ? pol === 'plan'
                            ? 'bg-amber-500 text-slate-950 shadow-xs'
                            : pol === 'watch'
                              ? 'bg-teal-600 text-white shadow-xs'
                              : 'mwai-accent-soft shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {pol === 'watch' ? 'Watch' : pol}
                      {(hasLiveRemote || hasStaleRemote) && agentPolicy !== 'watch' && (
                        <span
                          aria-hidden="true"
                          className={`ml-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                            hasLiveRemote ? 'bg-sky-500' : 'bg-slate-400 dark:bg-slate-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {toolbarLayout.policyVariant === 'compact' && agentPolicy && onChangeAgentPolicy && (
              <AnimatedSelect<AgentPolicy>
                value={agentPolicy}
                options={policySelectOptions}
                onChange={onChangeAgentPolicy}
                searchable={false}
                placement="top"
                size="xs"
                testId="composer-policy-select"
                ariaLabel="Политика режима Агент"
                title={`Текущий режим агента: ${agentPolicy === 'watch' ? 'Watch' : agentPolicy.toUpperCase()}`}
                className="shrink-0 min-w-[54px]"
                triggerClassName={
                  agentPolicy === 'plan'
                    ? 'border-amber-500/70 bg-amber-500 text-slate-950 font-semibold'
                    : agentPolicy === 'watch'
                      ? 'border-teal-500/70 bg-teal-600 text-white font-semibold'
                      : 'mwai-accent-soft font-semibold'
                }
              />
            )}

            <ModelProviderPicker
              providers={providers}
              selectedProviderId={selectedProviderId}
              selectedModel={selectedModel}
              activeRequests={activeSlots}
              capabilityCache={capabilityCache}
              favoriteModelKeys={favoriteModelKeys}
              recentModels={recentModels}
              showProviderInline={toolbarLayout.showProviderInline}
              onSelectProviderAndModel={onSelectProviderModel}
              onToggleFavoriteModel={(pid, mid) => onToggleFavoriteModel?.(pid, mid)}
              onRefreshProviderModels={onRefreshProviderModels}
            />

            {thinkingUnsupported ? (
              <div
                data-testid="thinking-unsupported-indicator"
                title="Модель не поддерживает режим размышлений (определено автоматически; при появлении размышлений в ответе статус обновится)"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300/60 bg-slate-200/35 px-1.5 py-1 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-500 select-none"
              >
                <Brain className="h-3.5 w-3.5 opacity-50 shrink-0" />
                {toolbarLayout.showThinkingUnsupportedLabel && (
                  <span className="whitespace-nowrap">Без размышлений</span>
                )}
              </div>
            ) : (
              <AnimatedSelect<ReasoningEffort>
                value={reasoningEffort}
                options={effortOptions}
                onChange={onSelectEffort}
                placement="top"
                size="sm"
                searchable={false}
                compactIconOnly={toolbarLayout.compactEffortIconOnly}
                testId="composer-effort-select"
                ariaLabel={`Уровень размышлений: ${REASONING_EFFORT_LABELS[reasoningEffort]}`}
                title={
                  activeCapability?.supportsThinking === null
                    ? `Уровень размышлений: ${REASONING_EFFORT_LABELS[reasoningEffort]} (уточнится автоматически после первого ответа)`
                    : `Уровень размышлений: ${REASONING_EFFORT_LABELS[reasoningEffort]}`
                }
                prefix={
                  <Brain
                    className={`h-3.5 w-3.5 shrink-0 ${
                      reasoningEffort !== 'none' ? 'mwai-accent-text' : 'text-slate-400'
                    }`}
                  />
                }
                className={
                  toolbarLayout.compactEffortIconOnly
                    ? 'shrink-0 min-w-[46px]'
                    : 'shrink-0 min-w-[78px]'
                }
              />
            )}
          </div>

          <div
            className="flex shrink-0 flex-nowrap items-center gap-1"
            data-testid="composer-flags-group"
          >
            {hasProjectContextToggle && (
              <div className="inline-flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-testid="composer-chat-project-toggle"
                  onClick={onToggleChatProjectContext}
                  aria-pressed={chatProjectContextEnabled}
                  aria-label="Контекст проекта"
                  title={
                    chatProjectContextEnabled
                      ? 'Чат сейчас работает с контекстом выбранного проекта (нажмите, чтобы отключить)'
                      : 'Подключить контекст проекта как инструмент для этого чата (по умолчанию выключено)'
                  }
                  className={`inline-flex items-center gap-1 rounded-md border py-1 text-xs transition-colors whitespace-nowrap ${
                    toolbarLayout.showFlagLabels ? 'px-2' : 'px-1.5'
                  } ${
                    chatProjectContextEnabled
                      ? 'mwai-accent-soft font-medium'
                      : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
                  }`}
                >
                  <FolderGit2 className="h-3.5 w-3.5 shrink-0" />
                  {toolbarLayout.showFlagLabels && <span>Контекст проекта</span>}
                </button>
                {chatProjectContextEnabled && onSelectChatLinkedProject && (
                  <AnimatedSelect
                    testId="composer-chat-project-select"
                    size="xs"
                    placement="top"
                    ariaLabel="Проект для контекста чата"
                    searchPlaceholder="Поиск проекта…"
                    className="max-w-[115px] @[640px]:max-w-[145px]"
                    value={chatLinkedProjectId || projects[0]?.id || ''}
                    onChange={(val) => onSelectChatLinkedProject(val)}
                    options={projects.map((p) => ({
                      value: p.id,
                      label: p.name,
                      hint: p.gitBranch || undefined,
                    }))}
                  />
                )}
              </div>
            )}
            <button
              type="button"
              data-testid="composer-web-search-btn"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              aria-label="Веб-поиск"
              title={webSearchEnabled ? 'Веб-поиск включён' : 'Включить веб-поиск'}
              className={`inline-flex items-center gap-1 rounded-md border py-1 text-xs transition-colors whitespace-nowrap ${
                toolbarLayout.showFlagLabels ? 'px-2' : 'px-1.5'
              } ${
                webSearchEnabled
                  ? 'mwai-accent-soft font-medium'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              {toolbarLayout.showFlagLabels && <span>Веб-поиск</span>}
            </button>
            <button
              type="button"
              data-testid="composer-no-context-btn"
              onClick={() => {
                setNoContext((v) => !v);
                if (!noContext) setTempContext(false);
              }}
              aria-pressed={noContext}
              aria-label="Без контекста"
              title={
                noContext
                  ? 'Без контекста (история диалога не передаётся)'
                  : 'Отправить сообщение без истории диалога'
              }
              className={`inline-flex items-center gap-1 rounded-md border py-1 text-xs transition-colors whitespace-nowrap ${
                toolbarLayout.showFlagLabels ? 'px-2' : 'px-1.5'
              } ${
                noContext
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <MessageSquareOff className="h-3.5 w-3.5 shrink-0" />
              {toolbarLayout.showFlagLabels && <span>Без контекста</span>}
            </button>
            <button
              type="button"
              data-testid="composer-temp-context-btn"
              onClick={() => {
                setTempContext((v) => !v);
                if (!tempContext) setNoContext(false);
              }}
              aria-pressed={tempContext}
              aria-label="Временный"
              title={
                tempContext
                  ? 'Временный контекст включён'
                  : 'Временный запрос (не сохранять в постоянный контекст)'
              }
              className={`inline-flex items-center gap-1 rounded-md border py-1 text-xs transition-colors whitespace-nowrap ${
                toolbarLayout.showFlagLabels ? 'px-2' : 'px-1.5'
              } ${
                tempContext
                  ? 'mwai-accent-soft font-medium'
                  : 'border-slate-400/35 text-slate-600 hover:bg-slate-300/40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {toolbarLayout.showFlagLabels && <span>Временный</span>}
            </button>
          </div>
        </div>

        {/* Attachments strip */}
        {attachments.length > 0 && (
          <div data-testid="composer-attachments" className="mb-2 flex flex-wrap items-center gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                data-testid={`composer-attachment-${att.kind}`}
                className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-slate-300/80 bg-white/85 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {att.kind === 'image' && att.dataUrl && (
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="h-7 w-7 shrink-0 rounded object-cover border border-black/10 dark:border-white/10"
                  />
                )}
                {att.kind === 'video' && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-violet-500/15 text-violet-700 dark:text-violet-300">
                    <Film className="h-3.5 w-3.5" />
                  </span>
                )}
                {att.kind === 'pdf' && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-rose-500/15 text-rose-700 dark:text-rose-300">
                    <FileText className="h-3.5 w-3.5" />
                  </span>
                )}
                {att.kind === 'document' && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-sky-500/15 text-sky-700 dark:text-sky-300">
                    <FileText className="h-3.5 w-3.5" />
                  </span>
                )}
                <div className="min-w-0">
                  <div
                    className="max-w-[160px] truncate font-mono text-[0.6875rem] font-medium"
                    title={att.sourceDiskPath || att.name}
                  >
                    {att.name}
                  </div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    {att.previewText || formatAttachmentSize(att.sizeBytes)}
                  </div>
                </div>
                {att.sourceDiskPath && isAttachmentEligibleForOriginalEdit(att) && (
                  <button
                    type="button"
                    data-testid="composer-attachment-original-toggle"
                    aria-pressed={Boolean(att.allowOriginalEdit)}
                    aria-label={
                      att.allowOriginalEdit
                        ? `Запретить правку оригинала ${att.name}`
                        : `Разрешить правку оригинала ${att.name}`
                    }
                    title={
                      att.allowOriginalEdit
                        ? `Разрешено прямое редактирование оригинала на диске (${att.sourceDiskPath}). Перед записью сохраняется резервная копия.`
                        : 'По умолчанию модель создаёт копию. Включите, чтобы разрешить точечное редактирование исходного файла на диске.'
                    }
                    onClick={() => void handleToggleAttachmentOriginalEdit(att)}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.625rem] font-medium transition-colors ${
                      att.allowOriginalEdit
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:border-amber-400/45 dark:bg-amber-500/20 dark:text-amber-200'
                        : 'border-slate-300/80 bg-slate-100/70 text-slate-600 hover:border-slate-400 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:text-slate-100'
                    }`}
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    <span>{att.allowOriginalEdit ? 'Оригинал ✓' : 'Оригинал'}</span>
                  </button>
                )}
                {att.kind === 'audio' && att.dataUrl && (
                  <audio
                    controls
                    preload="metadata"
                    src={att.dataUrl}
                    className="h-7 max-w-[200px]"
                    aria-label={`Предпрослушивание ${att.name}`}
                  />
                )}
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

        {/* Non-blocking 1-line collapsible attachment/STT/OCR hints */}
        {hasAudioAttachmentForStt && (
          <CollapsibleNoticeStrip
            testId="composer-stt-hint"
            tone="teal"
            icon={<AudioLines className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />}
            summary={`Аудио будет расшифровано перед отправкой (${audioStrategy.label})`}
            details={`Модель без нативного аудио — файл будет автоматически расшифрован перед отправкой (${audioStrategy.label}).`}
          />
        )}

        {hasPdfAttachmentForTextExtract && (
          <CollapsibleNoticeStrip
            testId="composer-pdf-extract-hint"
            tone="sky"
            icon={<FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
            summary="Текст из PDF будет извлечён перед отправкой"
            details="Модель без нативного PDF — текст из документа будет автоматически извлечён перед отправкой."
          />
        )}

        {hasImageAttachmentForOcr && (
          <CollapsibleNoticeStrip
            testId="composer-ocr-hint"
            tone="violet"
            icon={<ScanText className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />}
            summary={`Текст с изображений будет извлечён через OCR (${imageStrategy.label})`}
            details={`Модель без нативного зрения — текст с изображений будет извлечён перед отправкой (${imageStrategy.label}).`}
          />
        )}

        {isTranscribing && (
          <CollapsibleNoticeStrip
            testId="composer-stt-progress"
            tone="teal"
            icon={<Loader2 className="h-3.5 w-3.5 animate-spin" />}
            summary={
              hasImageAttachmentForOcr && hasAudioAttachmentForStt
                ? `Обработка вложений (${audioStrategy.label} · ${imageStrategy.label})…`
                : hasImageAttachmentForOcr
                  ? `Распознавание текста с изображений (${imageStrategy.label})…`
                  : `Распознавание речи и отправка (${audioStrategy.label})…`
            }
          />
        )}

        {!isTranscribing && bgVoiceCount > 0 && (
          <CollapsibleNoticeStrip
            testId="composer-bg-stt-status"
            tone="teal"
            icon={<Loader2 className="h-3.5 w-3.5 animate-spin" />}
            summary={`Фоновая расшифровка голоса (${bgVoiceCount})…`}
            details={`Фоновая расшифровка голоса (${bgVoiceCount}) — текст добавится в поле автоматически. Можно печатать, прикреплять файлы или записать ещё (Ctrl+R).`}
          />
        )}

        {unsupportedAttachmentModalities.length > 0 && (
          <CollapsibleNoticeStrip
            testId="composer-modality-warning"
            tone="amber"
            icon={<AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />}
            summary={`Формат может не поддерживаться: ${unsupportedAttachmentModalities
              .map((m) => MODEL_MODALITY_LABELS[m])
              .join(', ')}`}
            details={`Модель может не поддерживать: ${unsupportedAttachmentModalities
              .map((m) => MODEL_MODALITY_LABELS[m])
              .join(', ')}. Если локальная модель поддерживает этот формат — включите переключатель в Настройки → Провайдеры.`}
          />
        )}

        {voiceError && (
          <div
            data-testid="composer-voice-error"
            className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[0.6875rem] text-rose-800 dark:text-rose-200"
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label="Скрыть ошибку записи"
              className="text-rose-500 hover:text-rose-700"
            >
              <X className="h-3 w-3" />
            </button>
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
            if (isTauriRuntime() && platform !== 'android' && Date.now() - lastNativeDropAtRef.current < 500) {
              return;
            }
            void handleFilesSelected(e.dataTransfer.files);
          }}
          className={`flex flex-col rounded-xl border mwai-focus-ring transition-colors backdrop-blur-sm ${
            isDraggingFiles
              ? 'border-sky-500 bg-sky-50/85 dark:border-sky-400 dark:bg-sky-950/50'
              : 'border-slate-400/40 bg-[#eef3f9]/68 dark:border-slate-700/75 dark:bg-slate-900/62'
          }`}
        >
          {isCurrentScopeStreaming && busyLabel && (
            <div
              data-testid="composer-busy-label"
              title={busyLabel}
              className="flex items-center gap-1.5 border-b border-slate-300/45 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-600 dark:border-slate-700/65 dark:text-slate-300"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500 animate-pulse" />
              <span className="min-w-0 truncate">{busyLabel}</span>
            </div>
          )}

          <div className="flex items-end gap-1.5 p-1.5">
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
              onClick={() => void handleAttachButtonClick()}
              aria-label="Прикрепить файлы"
              title="Прикрепить изображения, аудио, видео, PDF, код или документы (Ctrl+V для скриншотов или перетаскивание)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-300/50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            {audioStrategy.mode !== 'none' && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-testid="composer-voice-input-btn"
                  disabled={isTranscribing}
                  onClick={() => void handleToggleVoiceRecording()}
                  aria-pressed={isRecording}
                  aria-label={
                    isRecording
                      ? 'Остановить запись и расшифровать в черновик'
                      : 'Записать голосовое сообщение (Ctrl+R)'
                  }
                  title={
                    isRecording
                      ? audioStrategy.mode === 'native'
                        ? `Остановить и прикрепить к черновику (${formatRecordingDuration(recordingSec)} · Ctrl+R)`
                        : `Остановить и расшифровать в поле ввода в фоне (${formatRecordingDuration(recordingSec)} · Ctrl+R)`
                      : audioStrategy.mode === 'native'
                        ? 'Голосовой ввод (Ctrl+R · запись WAV 16 кГц для аудио-модели)'
                        : `Голосовой ввод (Ctrl+R · ${audioStrategy.label} — можно в черновик или сразу отправить)`
                  }
                  className={`flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-xs transition-colors disabled:opacity-50 ${
                    isRecording
                      ? 'bg-rose-600 text-white hover:bg-rose-500 animate-pulse'
                      : audioStrategy.mode !== 'native'
                        ? 'relative w-8 px-0 text-teal-600 hover:bg-teal-500/15 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300'
                        : 'w-8 px-0 text-slate-500 hover:bg-slate-300/50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                  }`}
                >
                  {isTranscribing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : isRecording ? (
                    <>
                      <Square className="h-3 w-3 fill-current" />
                      <span className="font-mono text-[0.6875rem] tabular-nums">
                        {formatRecordingDuration(recordingSec)}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      {bgVoiceCount > 0 && (
                        <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-teal-600 px-0.5 text-[0.5625rem] font-bold text-white">
                          {bgVoiceCount}
                        </span>
                      )}
                    </>
                  )}
                </button>
                {isRecording && (
                  <>
                    <button
                      type="button"
                      data-testid="composer-voice-send-btn"
                      onClick={() => handleStopVoiceRecording('send')}
                      aria-label="Остановить запись и сразу отправить в чат"
                      title="Остановить запись и сразу отправить в чат (Enter / Ctrl+Enter)"
                      className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span className="hidden @[440px]:inline">Отправить</span>
                    </button>
                    <button
                      type="button"
                      data-testid="composer-voice-cancel-btn"
                      onClick={handleCancelVoiceRecording}
                      aria-label="Отменить запись голоса"
                      title="Отменить запись голоса (Esc)"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-300/80 bg-white/90 text-slate-600 transition-colors hover:border-rose-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-500/60 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            )}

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
                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    const chosen = matchingSlash[safeIdx];
                    if (chosen && text.trim().toLowerCase() !== chosen.command.toLowerCase()) {
                      e.preventDefault();
                      applySlashCommand(chosen);
                      return;
                    }
                  }
                }
                if (
                  shouldSubmitComposerKey(
                    {
                      key: e.key,
                      code: e.code,
                      ctrlKey: e.ctrlKey,
                      metaKey: e.metaKey,
                      altKey: e.altKey,
                      shiftKey: e.shiftKey,
                      isComposing: e.nativeEvent?.isComposing,
                      keyCode: e.keyCode,
                    },
                    effectiveSendShortcut,
                  )
                ) {
                  e.preventDefault();
                  handleSubmit(isCurrentScopeStreaming);
                }
              }}
              placeholder={getComposerPlaceholder(
                modeLabel,
                platform,
                textareaWidthPx,
                isCurrentScopeStreaming,
                effectiveSendShortcut,
              )}
              aria-label={`Поле ввода для режима ${modeLabel}`}
              className="min-h-[38px] max-h-[240px] min-w-[96px] flex-1 resize-none bg-transparent py-1.5 text-[0.84375rem] leading-snug text-slate-900 outline-none placeholder:truncate placeholder:text-slate-400 dark:text-slate-100"
            />

            <div className="flex items-center gap-1.5 shrink-0">
              {isCurrentScopeStreaming ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleSubmit(true)}
                    disabled={!text.trim() && attachments.length === 0 && bgVoiceCount === 0}
                    aria-label="Вклиниться"
                    aria-keyshortcuts={
                      effectiveSendShortcut === 'ctrl_enter' ? 'Control+Enter Meta+Enter' : 'Enter'
                    }
                    title={
                      platform === 'android'
                        ? 'Прервать текущий шаг или ожидание и вклиниться с новым сообщением'
                        : `Прервать текущий шаг или ожидание и вклиниться (${sendShortcutLabel})`
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 @[420px]:px-3 text-xs font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-300 whitespace-nowrap"
                  >
                    <Zap className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden @[420px]:inline">Вклиниться</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStopCurrentScope}
                    aria-label="Остановить генерацию"
                    title={busyLabel || 'Остановить генерацию, инструменты или ожидание CI'}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 @[360px]:px-3 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                  >
                    <Square className="h-3.5 w-3.5 fill-current shrink-0" />
                    <span className="hidden @[360px]:inline">Стоп</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSubmit(false)}
                  disabled={!text.trim() && attachments.length === 0 && bgVoiceCount === 0}
                  aria-label={!concurrencyCheck.allowed ? 'Поставить сообщение в очередь' : 'Отправить сообщение'}
                  aria-keyshortcuts={
                    effectiveSendShortcut === 'ctrl_enter' ? 'Control+Enter Meta+Enter' : 'Enter'
                  }
                  title={
                    !concurrencyCheck.allowed
                      ? `Провайдер занят — сообщение встанет в очередь FIFO${platform === 'android' ? '' : ` (${sendShortcutLabel})`}`
                      : platform === 'android'
                        ? 'Отправить сообщение'
                        : `Отправить сообщение (${sendShortcutLabel})`
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg mwai-accent-btn px-3 @[360px]:px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden @[360px]:inline">
                    {!concurrencyCheck.allowed ? 'В очередь' : 'Отправить'}
                  </span>
                </button>
              )}
            </div>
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
