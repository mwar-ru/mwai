import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  Film,
  FolderGit2,
  FolderOpen,
  FolderSync,
  Globe,
  History,
  Image as ImageIcon,
  Keyboard,
  KeyRound,
  Loader2,
  Maximize2,
  Mic,
  Monitor,
  Palette,
  Pencil,
  Pin,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ScanText,
  Search,
  ShieldCheck,
  Shuffle,
  Smartphone,
  Star,
  Sun,
  Timer,
  Trash2,
  Upload,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AUTONOMOUS_PLAN_DELAY_PRESETS,
  clampAutonomousPlanDelaySec,
  formatCountdownDuration,
} from '../../core/agentPlan';
import {
  buildBuiltinToolsCatalog,
  countBuiltinTools,
} from '../../core/builtinToolsCatalog';
import {
  getMcpExampleInfo,
  normalizeSlashCommandName,
  pickCustomCommandExampleForPlatform,
  resolveCustomSlashCommand,
  resolveSlashCommandAgentAccess,
  validateMcpServerDraft,
  validateSlashCommandDraft,
  type McpProbeResult,
} from '../../core/mcpSlash';
import { clampAgentMaxSteps } from '../../core/agentLoop';
import {
  KEEP_AWAKE_MODES,
  describeKeepAwakeState,
  evaluateKeepAwake,
  getActiveWatchProjectIds,
  normalizeKeepAwakeMode,
} from '../../core/concurrency';
import {
  getNewlineShortcutLabel,
  getSendShortcutLabel,
  normalizeComposerSendShortcut,
} from '../../core/hotkeys';
import { formatError, invokeBackend, isTauriRuntime } from '../../api/transport';
import { pickSystemFile, pickSystemSaveFile, type SyncBackupMeta } from '../../api/dialogs';
import type { ReleaseHistoryItem } from '../../core/patchNotes';
import {
  getPlatformDisplayLabel,
  getSettingsPowerCopy,
  getUpdateUiCopy,
  isDesktopPlatform,
} from '../../core/platformCopy';
import {
  compareSemver,
  formatBytes,
  type InstallOutcome,
  type UpdateCheckResult,
  type UpdateProgress,
} from '../../core/updater';
import {
  buildProviderPatchFromPreset,
  detectMatchingPresetId,
  findPresetsForProvider,
  PROVIDER_AUTH_HEADER_OPTIONS,
  PROVIDER_PRESETS,
  PROVIDER_PROTOCOL_OPTIONS,
  summarizeProviderTransport,
  type ProviderPreset,
} from '../../core/providerPresets';
import { GIT_SERVICE_PRESETS } from '../../core/settingsSync';
import { resolveLocalShellToolMode } from '../../core/shellGuard';
import {
  DEFAULT_WATCH_KNOWLEDGE_FOLDER,
  type RecentLocalTextUsage,
} from '../../core/watchKnowledge';
import {
  isDefaultModel,
  isOcrCapableModel,
  isOcrOnlyModel,
  isSttCapableModel,
  isSttOnlyModel,
  MODEL_MODALITY_LABELS,
  resolveDefaultModel,
  resolveModelCapability,
  resolveModelModalities,
  type DefaultModelRef,
} from '../../core/modelCapabilities';
import {
  DEFAULT_LOCAL_WHISPER_CONFIG,
  isDefaultSttModel,
  isLocalWhisperConfigured,
  LLAMA_SWAP_CONFIG_EXAMPLE_YAML,
  resolveDefaultSttModel,
  type DefaultSttModelRef,
  type LocalWhisperConfig,
} from '../../core/stt';
import {
  applyBrowserOcrUninstall,
  DEFAULT_LOCAL_OCR_CONFIG,
  DEFAULT_OCR_PROMPT,
  installRecommendedBrowserOcr,
  isBrowserTesseractReady,
  isDefaultOcrModel,
  isLocalTesseractCliConfigured,
  RECOMMENDED_TESSERACT_INSTALL_COMMANDS,
  resolveDefaultOcrModel,
  uninstallRecommendedBrowserOcr,
  type DefaultOcrModelRef,
  type LocalOcrConfig,
} from '../../core/ocr';
import {
  detectClientDeviceLabel,
  formatRemoteSyncSummary,
  isRemoteFakeIpWarningUrl,
  normalizeRemoteEndpoint,
  type RemoteSyncState,
  type SavedRemoteHostEntry,
} from '../../core/remoteSync';
import { CONTEXT_WINDOW_PRESETS } from '../../core/telemetryAnalytics';
import {
  ACCENT_PRESETS,
  WALLPAPER_OPTIONS,
  buildWallpaperCss,
  computeGradientColor,
  generateWallpaperSeed,
  isRandomizedWallpaper,
  normalizeHexColor,
} from '../../core/themeEngine';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';
import { AnimatedSelect, type AnimatedSelectOption } from '../ui/AnimatedSelect';
import { AutoGrowTextarea } from '../ui/AutoGrowTextarea';
import { DeferredNumberInput } from '../ui/DeferredNumberInput';
import { PathPickerInput } from '../ui/PathPickerInput';
import { GitConnectionsManager } from './GitConnectionsManager';
import { McpRulesEditor } from './McpRulesEditor';
import { McpToolsInspector } from './McpToolsInspector';
import { PromptMemoryPanel } from './PromptMemoryPanel';
import { WatchTelegramSettingsPanel } from './WatchTelegramSettingsPanel';
import {
  ensureGitConnections,
  extractOwnerFromGitVerifySummary,
  getDefaultGitConnection,
  syncLegacyGitFieldsFromConnections,
} from '../../core/gitConnections';
import type { TelegramHookLogEntry, TelegramUserContact } from '../../core/triggersTelegram';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import type {
  BubbleSurfaceMode,
  GitServiceKind,
  McpRuleItem,
  McpRuleKind,
  McpServerConfig,
  ModelCapabilityRecord,
  ModelModality,
  ModelModalityOverrides,
  NotificationChannelConfig,
  PlatformKind,
  ProjectSession,
  ProviderAuthHeader,
  ProviderConfig,
  ProviderProtocolId,
  ReasoningEffort,
  SelfLearningCategory,
  SelfLearningRule,
  SelfLearningScope,
  SettingsState,
  SlashCommandConfig,
  SlashCommandAgentAccess,
  SlashCommandExecutionMode,
  SystemLogEntry,
  ThemeMode,
} from '../../types/mwai';

export type SettingsSection =
  | 'hub'
  | 'system'
  | 'providers'
  | 'prompts_memory'
  | 'search_mcp'
  | 'agent_git'
  | 'watch_telegram'
  | 'data_sync'
  | 'appearance'
  | 'remote'
  | 'updates_logs';

export interface RemoteHostStatusUi {
  running: boolean;
  bind_addr: string;
  port: number;
  require_password: boolean;
  allow_remember_token?: boolean;
  access_token: string | null;
  connected_clients: number;
  lan_urls: string[];
  last_error: string | null;
}

export interface RemoteProbeResultUi {
  ok: boolean;
  endpoint: string;
  app_version: string | null;
  require_password: boolean;
  allow_remember_token?: boolean;
  chats_count: number | null;
  projects_count?: number | null;
  providers_count: number | null;
  models_count?: number | null;
  error: string | null;
}

interface SettingsDrawerProps {
  open: boolean;
  initialSection?: SettingsSection;
  activeSection?: SettingsSection;
  onSectionChange?: (section: SettingsSection) => void;
  currentVersion: string;
  settings: SettingsState;
  providers: ProviderConfig[];
  selectedProviderId?: string;
  selectedModel?: string;
  mcpServers: McpServerConfig[];
  mcpProbes: Record<string, McpProbeResult>;
  slashCommands: SlashCommandConfig[];
  logs: SystemLogEntry[];
  updateResult: UpdateCheckResult | null;
  updateChecking: boolean;
  updateError: string | null;
  updateInstalling: boolean;
  updateProgress: UpdateProgress | null;
  updateOutcome: InstallOutcome | null;
  releaseHistory: ReleaseHistoryItem[];
  previousInstalledVersion?: string | null;
  manualUpdateMode: boolean;
  onTestTelegramTrigger?: () => Promise<string>;
  onSyncTelegramCommands?: (tokenOverride?: string) => Promise<string>;
  telegramHookLogs?: TelegramHookLogEntry[];
  onClearTelegramHookLogs?: () => void;
  onSyncTelegramHookLogsNow?: () => Promise<void> | void;
  projects?: ProjectSession[];
  activeRequestCount?: number;
  telegramUsers?: TelegramUserContact[];
  onToggleSaveTelegramUser?: (key: string, alias?: string) => void;
  onUpdateTelegramUserAlias?: (key: string, alias: string) => void;
  onForgetTelegramUser?: (key: string) => void;
  onTestNotificationChannel?: (channel: NotificationChannelConfig) => Promise<string>;
  pendingAndroidApkPath: string | null;
  remoteHostStatus: RemoteHostStatusUi | null;
  remoteProbeStatus: RemoteProbeResultUi | null;
  remoteSyncState?: RemoteSyncState | null;
  savedRemoteHosts?: SavedRemoteHostEntry[];
  modelContextOverrides?: Record<string, number>;
  modelReasoningOverrides?: Record<string, ReasoningEffort>;
  modelModalityOverrides?: Record<string, ModelModalityOverrides>;
  capabilityCache?: Record<string, ModelCapabilityRecord>;
  favoriteModelKeys?: string[];
  defaultModel?: DefaultModelRef | null;
  recentLocalTextUsages?: Record<string, RecentLocalTextUsage>;
  defaultSttModel?: DefaultSttModelRef | null;
  localWhisperConfig?: LocalWhisperConfig;
  defaultOcrModel?: DefaultOcrModelRef | null;
  localOcrConfig?: LocalOcrConfig;
  syncBackups?: SyncBackupMeta[];
  detectedDeviceLabel?: string;
  systemLogFocusSeq?: number;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<SettingsState>) => void | Promise<void>;
  onUpdateProvider: (providerId: string, patch: Partial<ProviderConfig>) => void;
  onToggleFavoriteModel?: (providerId: string, modelId: string) => void;
  onSetDefaultModel?: (ref: DefaultModelRef | null) => void;
  onToggleDefaultModel?: (providerId: string, modelId: string) => void;
  onSetDefaultSttModel?: (ref: DefaultSttModelRef | null) => void;
  onToggleDefaultSttModel?: (providerId: string, modelId: string) => void;
  onUpdateLocalWhisperConfig?: (patch: Partial<LocalWhisperConfig>) => void;
  onSetDefaultOcrModel?: (ref: DefaultOcrModelRef | null) => void;
  onToggleDefaultOcrModel?: (providerId: string, modelId: string) => void;
  onUpdateLocalOcrConfig?: (patch: Partial<LocalOcrConfig>) => void;
  onUpdateModelContextOverride?: (
    providerId: string,
    modelId: string,
    limit: number | null,
  ) => void;
  onUpdateModelReasoningOverride?: (
    providerId: string,
    modelId: string,
    effort: ReasoningEffort | null,
  ) => void;
  onUpdateModelModalityOverride?: (
    providerId: string,
    modelId: string,
    modality: ModelModality,
    value: boolean | null,
  ) => void;
  onAddCustomProvider: (provider: ProviderConfig, apiKey?: string) => void;
  onSaveProviderApiKey: (providerId: string, apiKey: string) => Promise<void>;
  onRefreshProviderModels: (
    providerId: string,
    baseUrlOverride?: string,
    apiKeyOverride?: string,
    options?: {
      hard?: boolean;
      protocolOverride?: ProviderProtocolId;
      authHeaderOverride?: ProviderAuthHeader;
    },
  ) => Promise<string>;
  onDeleteProvider: (providerId: string) => void;
  onToggleMcp: (mcpId: string) => void;
  onAddMcp: (server: McpServerConfig) => void;
  onUpdateMcp: (mcpId: string, patch: Partial<McpServerConfig>) => void;
  onDeleteMcp: (mcpId: string) => void;
  onProbeMcp: (mcpId: string) => Promise<McpProbeResult>;
  onToggleMcpAutoLearn: (mcpId: string, enabled: boolean) => void;
  onAddMcpRule: (
    mcpId: string,
    input: {
      title: string;
      content: string;
      kind: McpRuleKind;
      toolName?: string;
      pinned?: boolean;
      source?: 'auto' | 'manual';
    },
  ) => void;
  onUpdateMcpRule: (
    mcpId: string,
    ruleId: string,
    patch: Partial<Pick<McpRuleItem, 'title' | 'content' | 'kind' | 'enabled' | 'pinned' | 'toolName'>>,
  ) => void;
  onDeleteMcpRule: (mcpId: string, ruleId: string) => void;
  onAddSlashCommand: (cmd: SlashCommandConfig) => void;
  onUpdateSlashCommand: (originalCommand: string, next: SlashCommandConfig) => void;
  onDeleteSlashCommand: (commandName: string) => void;
  onRunSlashCommand: (commandName: string) => void;
  onToggleRemoteHost: (
    enabled: boolean,
    port: number,
    requirePassword: boolean,
    allowRememberTokenOverride?: boolean,
    explicitTokenOverride?: string,
  ) => Promise<void>;
  onRegenerateRemoteHostToken?: () => Promise<void>;
  onForgetSavedRemoteHost?: (endpoint: string) => void;
  onConnectRemoteHost: (target: string, token?: string) => Promise<void>;
  onSyncRemoteHost?: () => Promise<void>;
  onDisconnectRemoteHost?: () => void;
  onTestSound: () => void;
  onCheckUpdates: () => void;
  onToggleManualUpdateMode: (manual: boolean) => void;
  onInstallUpdate: (forceManual?: boolean) => void;
  onRetryAndroidInstall: () => void;
  onOpenFullReleaseNotes: () => void;
  onOpenExternalUrl: (url: string) => void;
  onQuitApp: () => void;
  isTauri: boolean;
  selfLearningRules: SelfLearningRule[];
  activeProject?: ProjectSession;
  onApplyChatsFolder?: (
    nextPath: string,
  ) =>
    | Promise<{ ok: boolean; summary: string; appliedPath?: string }>
    | { ok: boolean; summary: string; appliedPath?: string };
  onAddSelfLearningRule: (rule: {
    scope: SelfLearningScope;
    projectId?: string;
    category: SelfLearningCategory;
    ruleText: string;
  }) => void;
  onUpdateSelfLearningRule: (ruleId: string, patch: Partial<SelfLearningRule>) => void;
  onDeleteSelfLearningRule: (ruleId: string) => void;
  onExportActiveMarkdown: () => void;
  onExportWorkspaceBackup: () => void;
  onImportWorkspaceBackup: (rawJson: string) => { ok: boolean; summary: string };
  onExportPortableSettings: () => void;
  onImportPortableSettings: (rawJson: string) => { ok: boolean; summary: string };
  onSyncSettingsWrite: (filePath: string) => Promise<{ ok: boolean; summary: string }>;
  onSyncSettingsRead: (filePath: string) => Promise<{ ok: boolean; summary: string }>;
  onRefreshSyncBackups?: () => Promise<void> | void;
  onRestoreSyncBackup?: (backupPath: string) => Promise<{ ok: boolean; summary: string }>;
  onOpenPathAliasSetup?: () => void;
  missingPathAliasCount?: number;
  onApplyGitIdentity: (
    authorName: string,
    authorEmail: string,
    service?: string,
    serviceUrl?: string,
    serviceToken?: string,
  ) => Promise<{ ok: boolean; summary: string; owner?: string }>;
  onVerifyGitConnection?: (conn: {
    id?: string;
    service: GitServiceKind;
    url: string;
    token: string;
  }) => Promise<{ ok: boolean; owner?: string; summary: string }>;
}

const SETTINGS_PATCH_LABELS: Partial<Record<keyof SettingsState, string>> = {
  chatsFolder: 'Папка хранения чатов',
  projectsContextFolder: 'Папка контекстов проектов',
  gitAuthorName: 'Имя автора Git',
  gitAuthorEmail: 'Email автора Git',
  gitService: 'Git-сервис',
  gitServiceUrl: 'URL Git-сервиса',
  gitServiceToken: 'Токен доступа Git',
  gitConnections: 'Подключения Git',
  unlimitedAgentSteps: 'Лимит шагов агента',
  maxAgentSteps: 'Лимит шагов агента',
  allowLocalShellTool: 'Локальная команда агента',
  localShellToolMode: 'Режим команд shell агента',
  allowRecursiveDirDelete: 'Рекурсивное удаление папок',
  officeDocumentToolsEnabled: 'Инструменты PDF и офисных документов',
  showGitignoredFiles: 'Файлы .gitignore в дереве',
  watchPostToChat: 'Уведомления Watch в чат',
  showReleaseNotesInFeed: 'Описание релиза в ленте проекта',
  generationParams: 'Параметры генерации LLM',
  autoCompactThresholdPct: 'Порог авто-компактификации',
  promptTemplates: 'Базовые инструкции',
  autoSelfLearn: 'Авто-самообучение',
  webSearchEnabled: 'Веб-поиск',
  settingsSyncFilePath: 'Файл синхронизации',
  settingsSyncEnabled: 'Автосинхронизация настроек',
  telegramHookLogSyncMode: 'Хранение событий Telegram/хуков',
  telegramHookLogFilePath: 'Файл журнала событий Telegram',
  watchKnowledgeFolder: 'Папка базы знаний Watch',
  watchAiAnalysis: 'ИИ-анализ событий Watch',
  telegramConfig: 'Настройки Telegram',
  theme: 'Тема оформления',
  accentColor: 'Акцентный цвет',
  gradientEnabled: 'Градиент фона',
  accentIntensity: 'Насыщенность акцента',
  wallpaperIntensity: 'Интенсивность узора',
  bubbleSurfaceMode: 'Стиль пузырей',
  bubbleOpacity: 'Прозрачность пузырей',
  wallpaper: 'Обои',
  wallpaperSeed: 'Вариант узора',
  uiScaleLandscape: 'Масштаб интерфейса (ПК)',
  uiScalePortrait: 'Масштаб интерфейса (моб.)',
  keepAwakeDesktop: 'Блокировка сна ОС',
  keepAwakeMode: 'Режим блокировки сна экрана',
  sendShortcut: 'Отправка сообщений',
  soundsEnabled: 'Звуковые сигналы',
  notificationsEnabled: 'Уведомления ОС',
  autostartEnabled: 'Автозапуск при старте ОС',
  minimizeToTray: 'Сворачивание в трей',
  platform: 'Профиль платформы',
  remoteHostPort: 'Порт Remote Host',
  remoteHostAutoStart: 'Автозапуск Remote Host',
  remoteHostAllowRememberToken: 'Запоминание токена клиентами',
  remoteClientDeviceName: 'Имя устройства',
  autoCheckUpdates: 'Автопроверка обновлений',
};

function describeSettingsPatch(patch: Partial<SettingsState>): string {
  const keys = Object.keys(patch) as Array<keyof SettingsState>;
  if (keys.length === 0) return 'Настройки';
  const labels = Array.from(
    new Set(keys.map((k) => SETTINGS_PATCH_LABELS[k] || 'Настройки')),
  );
  return labels.slice(0, 2).join(' · ');
}

export function SettingsDrawer({
  open,
  initialSection = 'hub',
  activeSection,
  onSectionChange,
  currentVersion,
  settings,
  providers,
  selectedProviderId,
  selectedModel,
  mcpServers,
  mcpProbes,
  slashCommands,
  logs,
  updateResult,
  updateChecking,
  updateError,
  updateInstalling,
  updateProgress,
  updateOutcome,
  releaseHistory,
  previousInstalledVersion,
  manualUpdateMode,
  onTestTelegramTrigger,
  onSyncTelegramCommands,
  telegramHookLogs = [],
  onClearTelegramHookLogs,
  onSyncTelegramHookLogsNow,
  projects = [],
  activeRequestCount = 0,
  telegramUsers = [],
  onToggleSaveTelegramUser,
  onUpdateTelegramUserAlias,
  onForgetTelegramUser,
  onTestNotificationChannel,
  pendingAndroidApkPath,
  remoteHostStatus,
  remoteProbeStatus,
  remoteSyncState,
  savedRemoteHosts = [],
  modelContextOverrides,
  modelReasoningOverrides,
  modelModalityOverrides,
  capabilityCache = {},
  favoriteModelKeys = [],
  defaultModel = null,
  recentLocalTextUsages = {},
  defaultSttModel = null,
  localWhisperConfig = DEFAULT_LOCAL_WHISPER_CONFIG,
  defaultOcrModel = null,
  localOcrConfig = DEFAULT_LOCAL_OCR_CONFIG,
  syncBackups = [],
  detectedDeviceLabel,
  systemLogFocusSeq = 0,
  onClose,
  onUpdateSettings: onUpdateSettingsProp,
  onUpdateProvider: onUpdateProviderProp,
  onToggleFavoriteModel: onToggleFavoriteModelProp,
  onSetDefaultModel,
  onToggleDefaultModel,
  onSetDefaultSttModel,
  onToggleDefaultSttModel,
  onUpdateLocalWhisperConfig,
  onSetDefaultOcrModel,
  onToggleDefaultOcrModel,
  onUpdateLocalOcrConfig,
  onUpdateModelContextOverride: onUpdateModelContextOverrideProp,
  onUpdateModelReasoningOverride: onUpdateModelReasoningOverrideProp,
  onUpdateModelModalityOverride,
  onAddCustomProvider,
  onSaveProviderApiKey: onSaveProviderApiKeyProp,
  onRefreshProviderModels,
  onDeleteProvider,
  onToggleMcp: onToggleMcpProp,
  onAddMcp: onAddMcpProp,
  onUpdateMcp: onUpdateMcpProp,
  onDeleteMcp: onDeleteMcpProp,
  onProbeMcp,
  onToggleMcpAutoLearn,
  onAddMcpRule,
  onUpdateMcpRule,
  onDeleteMcpRule,
  onAddSlashCommand: onAddSlashCommandProp,
  onUpdateSlashCommand: onUpdateSlashCommandProp,
  onDeleteSlashCommand: onDeleteSlashCommandProp,
  onRunSlashCommand,
  onToggleRemoteHost: onToggleRemoteHostProp,
  onRegenerateRemoteHostToken,
  onForgetSavedRemoteHost,
  onConnectRemoteHost,
  onSyncRemoteHost,
  onDisconnectRemoteHost,
  onTestSound,
  onCheckUpdates,
  onToggleManualUpdateMode,
  onInstallUpdate,
  onRetryAndroidInstall,
  onOpenFullReleaseNotes,
  onOpenExternalUrl,
  onQuitApp,
  isTauri,
  selfLearningRules,
  activeProject,
  onApplyChatsFolder,
  onAddSelfLearningRule: onAddSelfLearningRuleProp,
  onUpdateSelfLearningRule: onUpdateSelfLearningRuleProp,
  onDeleteSelfLearningRule: onDeleteSelfLearningRuleProp,
  onExportActiveMarkdown,
  onExportWorkspaceBackup,
  onImportWorkspaceBackup,
  onExportPortableSettings,
  onImportPortableSettings,
  onSyncSettingsWrite,
  onSyncSettingsRead,
  onRefreshSyncBackups,
  onRestoreSyncBackup,
  onOpenPathAliasSetup,
  missingPathAliasCount = 0,
  onApplyGitIdentity,
  onVerifyGitConnection,
}: SettingsDrawerProps) {
  const [internalSection, setInternalSection] = useState<SettingsSection>(initialSection);
  const section = activeSection ?? internalSection;
  const setSection = (next: SettingsSection) => {
    if (onSectionChange) onSectionChange(next);
    else setInternalSection(next);
  };

  type SaveFeedbackState = {
    seq: number;
    status: 'saving' | 'saved' | 'error';
    label: string;
    detail?: string;
  };
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedbackState | null>(null);
  const saveFeedbackSeqRef = useRef(0);
  const saveFeedbackTimerRef = useRef<number | null>(null);
  const [appliedChatsFolder, setAppliedChatsFolder] = useState(settings.chatsFolder);
  const chatsFolderDebounceRef = useRef<number | null>(null);
  const [chatsFolderNotice, setChatsFolderNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [showLlamaSwapExampleModal, setShowLlamaSwapExampleModal] = useState(false);
  const [llamaSwapYamlCopied, setLlamaSwapYamlCopied] = useState(false);
  const [showLocalWhisperFields, setShowLocalWhisperFields] = useState(() =>
    Boolean(localWhisperConfig.enabled || localWhisperConfig.enginePath || localWhisperConfig.modelPath),
  );
  const [showLocalOcrFields, setShowLocalOcrFields] = useState(() =>
    Boolean(localOcrConfig.engine === 'tesseract_cli' && localOcrConfig.enginePath),
  );
  const [ocrInstallBusy, setOcrInstallBusy] = useState(false);
  const [ocrUninstallBusy, setOcrUninstallBusy] = useState(false);
  const [ocrInstallProgress, setOcrInstallProgress] = useState<{ status: string; pct: number } | null>(null);
  const [ocrInstallError, setOcrInstallError] = useState<string | null>(null);
  const [ocrUninstallNote, setOcrUninstallNote] = useState<string | null>(null);
  const [ocrCliCheckNote, setOcrCliCheckNote] = useState<string | null>(null);
  const [copiedOcrCmdOs, setCopiedOcrCmdOs] = useState<string | null>(null);

  const pushSaveFeedback = (
    status: SaveFeedbackState['status'],
    label: string,
    detail?: string,
  ) => {
    if (saveFeedbackTimerRef.current !== null) {
      window.clearTimeout(saveFeedbackTimerRef.current);
      saveFeedbackTimerRef.current = null;
    }
    const seq = ++saveFeedbackSeqRef.current;
    setSaveFeedback({ seq, status, label, detail });
    if (status !== 'saving') {
      saveFeedbackTimerRef.current = window.setTimeout(
        () => {
          setSaveFeedback((prev) => (prev?.seq === seq ? null : prev));
        },
        status === 'error' ? 6000 : 3400,
      );
    }
  };

  useEffect(() => {
    return () => {
      if (saveFeedbackTimerRef.current !== null) {
        window.clearTimeout(saveFeedbackTimerRef.current);
      }
      if (chatsFolderDebounceRef.current !== null) {
        window.clearTimeout(chatsFolderDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setAppliedChatsFolder(settings.chatsFolder);
      setChatsFolderNotice(null);
      setSaveFeedback(null);
      if (chatsFolderDebounceRef.current !== null) {
        window.clearTimeout(chatsFolderDebounceRef.current);
        chatsFolderDebounceRef.current = null;
      }
    }
  }, [open, settings.chatsFolder]);

  const onUpdateSettings = (patch: Partial<SettingsState>) => {
    const keys = Object.keys(patch) as Array<keyof SettingsState>;
    const isChatsDraftOnly = keys.length === 1 && keys[0] === 'chatsFolder';
    if (isChatsDraftOnly) {
      return onUpdateSettingsProp(patch);
    }
    const label = describeSettingsPatch(patch);
    const res = onUpdateSettingsProp(patch);
    if (res && typeof (res as Promise<unknown>).then === 'function') {
      pushSaveFeedback('saving', label);
      void (res as Promise<void>)
        .then(() => pushSaveFeedback('saved', label))
        .catch((err) =>
          pushSaveFeedback('error', label, formatError(err, 'Не удалось применить')),
        );
    } else {
      pushSaveFeedback('saved', label);
    }
    return res;
  };

  const onUpdateProvider = (providerId: string, patch: Partial<ProviderConfig>) => {
    onUpdateProviderProp(providerId, patch);
    const provName = patch.name ?? providers.find((p) => p.id === providerId)?.name;
    pushSaveFeedback('saved', provName ? `Провайдер «${provName}»` : 'Настройки провайдера');
  };

  const onToggleFavoriteModel = onToggleFavoriteModelProp
    ? (providerId: string, modelId: string) => {
        onToggleFavoriteModelProp(providerId, modelId);
        pushSaveFeedback('saved', 'Избранная модель');
      }
    : undefined;

  const onUpdateModelContextOverride = onUpdateModelContextOverrideProp
    ? (providerId: string, modelId: string, limit: number | null) => {
        onUpdateModelContextOverrideProp(providerId, modelId, limit);
        pushSaveFeedback('saved', 'Лимит контекста модели');
      }
    : undefined;

  const onUpdateModelReasoningOverride = onUpdateModelReasoningOverrideProp
    ? (providerId: string, modelId: string, effort: ReasoningEffort | null) => {
        onUpdateModelReasoningOverrideProp(providerId, modelId, effort);
        pushSaveFeedback('saved', 'Уровень размышлений модели');
      }
    : undefined;

  const onSaveProviderApiKey = async (providerId: string, apiKey: string) => {
    pushSaveFeedback('saving', 'API-ключ провайдера');
    try {
      await onSaveProviderApiKeyProp(providerId, apiKey);
      const provName = providers.find((p) => p.id === providerId)?.name;
      pushSaveFeedback('saved', provName ? `Ключ «${provName}»` : 'API-ключ провайдера');
    } catch (err) {
      pushSaveFeedback('error', 'API-ключ провайдера', formatError(err, 'Ошибка сохранения'));
      throw err;
    }
  };

  const onToggleMcp = (mcpId: string) => {
    onToggleMcpProp(mcpId);
    pushSaveFeedback('saved', 'Статус MCP-сервера');
  };
  const onAddMcp = (server: McpServerConfig) => {
    onAddMcpProp(server);
    pushSaveFeedback('saved', `MCP «${server.name}» добавлен`);
  };
  const onUpdateMcp = (mcpId: string, patch: Partial<McpServerConfig>) => {
    onUpdateMcpProp(mcpId, patch);
    pushSaveFeedback('saved', 'MCP-сервер обновлён');
  };
  const onDeleteMcp = (mcpId: string) => {
    onDeleteMcpProp(mcpId);
    pushSaveFeedback('saved', 'MCP-сервер удалён');
  };

  const onAddSlashCommand = (cmd: SlashCommandConfig) => {
    onAddSlashCommandProp(cmd);
    pushSaveFeedback('saved', `Команда ${cmd.command} добавлена`);
  };
  const onUpdateSlashCommand = (originalCommand: string, next: SlashCommandConfig) => {
    onUpdateSlashCommandProp(originalCommand, next);
    pushSaveFeedback('saved', `Команда ${next.command} обновлена`);
  };
  const onDeleteSlashCommand = (commandName: string) => {
    onDeleteSlashCommandProp(commandName);
    pushSaveFeedback('saved', `Команда ${commandName} удалена`);
  };

  const onAddSelfLearningRule = (rule: {
    scope: SelfLearningScope;
    projectId?: string;
    category: SelfLearningCategory;
    ruleText: string;
  }) => {
    onAddSelfLearningRuleProp(rule);
    pushSaveFeedback('saved', 'Правило памяти добавлено');
  };
  const onUpdateSelfLearningRule = (ruleId: string, patch: Partial<SelfLearningRule>) => {
    onUpdateSelfLearningRuleProp(ruleId, patch);
    pushSaveFeedback('saved', 'Правило памяти обновлено');
  };
  const onDeleteSelfLearningRule = (ruleId: string) => {
    onDeleteSelfLearningRuleProp(ruleId);
    pushSaveFeedback('saved', 'Правило памяти удалено');
  };

  const onToggleRemoteHost = async (
    enabled: boolean,
    port: number,
    requirePassword: boolean,
    allowRememberTokenOverride?: boolean,
    explicitTokenOverride?: string,
  ) => {
    pushSaveFeedback('saving', enabled ? 'Запуск Remote Host' : 'Остановка Remote Host');
    try {
      await onToggleRemoteHostProp(
        enabled,
        port,
        requirePassword,
        allowRememberTokenOverride,
        explicitTokenOverride,
      );
      pushSaveFeedback('saved', enabled ? 'Remote Host запущен' : 'Remote Host остановлен');
    } catch (err) {
      pushSaveFeedback('error', 'Remote Host', formatError(err, 'Ошибка изменения'));
      throw err;
    }
  };

  const handleCommitChatsFolder = async (rawPath: string) => {
    if (chatsFolderDebounceRef.current !== null) {
      window.clearTimeout(chatsFolderDebounceRef.current);
      chatsFolderDebounceRef.current = null;
    }
    const trimmed = rawPath.trim();
    if (!trimmed) {
      const errMsg = 'Укажите непустой путь к папке чатов.';
      setChatsFolderNotice({ ok: false, text: errMsg });
      pushSaveFeedback('error', 'Папка хранения чатов', errMsg);
      return;
    }
    if (trimmed === appliedChatsFolder.trim()) {
      return;
    }
    if (!onApplyChatsFolder) {
      onUpdateSettingsProp({ chatsFolder: trimmed });
      setAppliedChatsFolder(trimmed);
      setChatsFolderNotice({ ok: true, text: `Папка чатов сохранена: ${trimmed}` });
      pushSaveFeedback('saved', 'Папка хранения чатов');
      return;
    }
    pushSaveFeedback('saving', 'Папка хранения чатов');
    try {
      const res = await onApplyChatsFolder(trimmed);
      setChatsFolderNotice({ ok: res.ok, text: res.summary });
      if (res.ok) {
        setAppliedChatsFolder(res.appliedPath ?? trimmed);
        pushSaveFeedback('saved', 'Папка хранения чатов');
      } else {
        pushSaveFeedback('error', 'Папка хранения чатов', res.summary);
      }
    } catch (err) {
      const msg = formatError(err, 'Не удалось применить папку чатов');
      setChatsFolderNotice({ ok: false, text: msg });
      pushSaveFeedback('error', 'Папка хранения чатов', msg);
    }
  };
  const [newProvName, setNewProvName] = useState('');
  const [newProvUrl, setNewProvUrl] = useState('http://127.0.0.1:8081/v1');
  const [newProvModel, setNewProvModel] = useState('qwen3-coder');
  const [newProvKey, setNewProvKey] = useState('');
  const [newProvCtx, setNewProvCtx] = useState(32768);
  const [newProvModelsList, setNewProvModelsList] = useState<string[]>([]);
  const [newProvEfforts, setNewProvEfforts] = useState<ProviderConfig['reasoningEfforts']>([
    'none',
    'medium',
    'high',
  ]);
  const [newProvKeyHint, setNewProvKeyHint] = useState('API-ключ (необязательно для локальных серверов)');
  const [newProvProtocol, setNewProvProtocol] = useState<ProviderProtocolId>('auto');
  const [newProvAuthHeader, setNewProvAuthHeader] = useState<ProviderAuthHeader>('auto');
  const [newProvNote, setNewProvNote] = useState('');
  const [selectedPresetGroup, setSelectedPresetGroup] = useState<'online' | 'local'>('online');
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  const [expandedProvConfigIds, setExpandedProvConfigIds] = useState<Record<string, boolean>>({});
  const [refreshingProvId, setRefreshingProvId] = useState<string | null>(null);
  const [provStatus, setProvStatus] = useState<Record<string, { ok: boolean; text: string }>>({});

  // MCP form state
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpTransport, setNewMcpTransport] = useState<'http_sse' | 'stdio'>('http_sse');
  const [newMcpTarget, setNewMcpTarget] = useState('http://127.0.0.1:8090/mcp');
  const [newMcpToken, setNewMcpToken] = useState('');
  const [showNewMcpToken, setShowNewMcpToken] = useState(false);
  const [newMcpNotes, setNewMcpNotes] = useState('');
  const [newMcpError, setNewMcpError] = useState<string | null>(null);
  const [probingMcpId, setProbingMcpId] = useState<string | null>(null);

  // MCP inline edit state
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [expandedMcpRulesId, setExpandedMcpRulesId] = useState<string | null>(null);
  const [editMcpName, setEditMcpName] = useState('');
  const [editMcpTransport, setEditMcpTransport] = useState<'http_sse' | 'stdio'>('http_sse');
  const [editMcpTarget, setEditMcpTarget] = useState('');
  const [editMcpToken, setEditMcpToken] = useState('');
  const [showEditMcpToken, setShowEditMcpToken] = useState(false);
  const [editMcpNotes, setEditMcpNotes] = useState('');
  const [editMcpError, setEditMcpError] = useState<string | null>(null);

  // Custom slash command form state
  const [newSlashKind, setNewSlashKind] = useState<'shell' | 'prompt'>('shell');
  const [newSlashName, setNewSlashName] = useState('');
  const [newSlashDesc, setNewSlashDesc] = useState('');
  const [newSlashScript, setNewSlashScript] = useState('');
  const [newSlashStartup, setNewSlashStartup] = useState(false);
  const [newSlashAgentAccess, setNewSlashAgentAccess] =
    useState<SlashCommandAgentAccess>('always');
  const [newSlashExecutionMode, setNewSlashExecutionMode] =
    useState<SlashCommandExecutionMode>('background');
  const [newSlashError, setNewSlashError] = useState<string | null>(null);
  const [newSlashExampleHint, setNewSlashExampleHint] = useState<string | null>(null);

  // Inline edit state for custom slash / shell commands
  const [editingCmdKey, setEditingCmdKey] = useState<string | null>(null);
  const [editCmdKind, setEditCmdKind] = useState<'shell' | 'prompt'>('shell');
  const [editCmdName, setEditCmdName] = useState('');
  const [editCmdDesc, setEditCmdDesc] = useState('');
  const [editCmdScript, setEditCmdScript] = useState('');
  const [editCmdStartup, setEditCmdStartup] = useState(false);
  const [editCmdAgentAccess, setEditCmdAgentAccess] =
    useState<SlashCommandAgentAccess>('off');
  const [editCmdExecutionMode, setEditCmdExecutionMode] =
    useState<SlashCommandExecutionMode>('background');
  const [editCmdError, setEditCmdError] = useState<string | null>(null);

  // Collapsible built-in tools catalog in search_mcp (collapsed by default)
  const [builtinToolsOpen, setBuiltinToolsOpen] = useState(false);

  const systemLogRef = React.useRef<HTMLDivElement | null>(null);
  const [systemLogHighlight, setSystemLogHighlight] = useState(false);

  const startEditMcp = (mcp: McpServerConfig) => {
    setEditingMcpId(mcp.id);
    setEditMcpName(mcp.name);
    setEditMcpTransport(mcp.transport);
    setEditMcpTarget(mcp.target);
    setEditMcpToken(mcp.authToken || '');
    setShowEditMcpToken(false);
    setEditMcpNotes(mcp.learnedNotes || '');
    setEditMcpError(null);
  };

  const startEditCommand = (cmd: SlashCommandConfig) => {
    const resolved = resolveCustomSlashCommand(cmd.command, slashCommands);
    const isShell = resolved?.kind === 'shell';
    setEditingCmdKey(cmd.command);
    setEditCmdKind(isShell ? 'shell' : 'prompt');
    setEditCmdName(cmd.command);
    setEditCmdDesc(cmd.description);
    setEditCmdScript(
      isShell
        ? (cmd.script || '').replace(/^(?:sh|shell|cmd):/i, '').trim()
        : cmd.script || '',
    );
    setEditCmdStartup(Boolean(cmd.runOnStartup));
    setEditCmdAgentAccess(resolveSlashCommandAgentAccess(cmd));
    setEditCmdExecutionMode(cmd.executionMode === 'terminal' ? 'terminal' : 'background');
    setEditCmdError(null);
  };

  // Remote host / client state
  const [remoteTarget, setRemoteTarget] = useState(settings.remoteConnectedHost || '192.168.1.42:18480');
  const [remoteTokenInput, setRemoteTokenInput] = useState('');
  const [remoteRequirePass, setRemoteRequirePass] = useState(true);
  const [remoteAllowRemember, setRemoteAllowRemember] = useState(
    settings.remoteHostAllowRememberToken ?? true,
  );
  const [remotePortInput, setRemotePortInput] = useState(settings.remoteHostPort || 18480);
  const [remoteHostBusy, setRemoteHostBusy] = useState(false);
  const [remoteRegeneratingToken, setRemoteRegeneratingToken] = useState(false);
  const [remoteConnecting, setRemoteConnecting] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [provCtxDrafts, setProvCtxDrafts] = useState<Record<string, string>>({});
  const [ctxOverrideModelByProv, setCtxOverrideModelByProv] = useState<Record<string, string>>({});
  const [ctxOverrideDraftByKey, setCtxOverrideDraftByKey] = useState<Record<string, string>>({});
  const [provModelSearch, setProvModelSearch] = useState<Record<string, string>>({});
  const [provModelFavOnly, setProvModelFavOnly] = useState<Record<string, boolean>>({});
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [portableNotice, setPortableNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [restoringBackupPath, setRestoringBackupPath] = useState<string | null>(null);
  const [showGitToken, setShowGitToken] = useState(false);
  const [gitIdentityBusy, setGitIdentityBusy] = useState(false);
  const [gitIdentityNotice, setGitIdentityNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const applyPresetToNewForm = (preset: ProviderPreset) => {
    setNewProvName(preset.name);
    setNewProvUrl(preset.baseUrl);
    setNewProvModel(preset.models[0] || 'default-model');
    setNewProvModelsList(preset.models);
    setNewProvCtx(preset.contextLength);
    setNewProvEfforts(preset.reasoningEfforts);
    setNewProvKeyHint(preset.keyPlaceholder);
    setNewProvProtocol(preset.protocol ?? 'auto');
    setNewProvAuthHeader(preset.authHeader ?? 'auto');
    setNewProvNote(preset.note ?? '');
  };

  const [rendered, setRendered] = useState(open);

  useEffect(() => {
    if (open) {
      setRendered(true);
      if (!activeSection) {
        setInternalSection(initialSection);
      }
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 160);
    return () => window.clearTimeout(timer);
  }, [open, initialSection, activeSection]);

  useEffect(() => {
    if (!open || !systemLogFocusSeq || section !== 'updates_logs') return;
    const t1 = window.setTimeout(() => {
      systemLogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setSystemLogHighlight(true);
    }, 120);
    const t2 = window.setTimeout(() => setSystemLogHighlight(false), 1800);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, systemLogFocusSeq, section]);

  const backdropClose = useSafeBackdropClose(onClose);

  if (!rendered) return null;

  const isDesktop = isDesktopPlatform(settings.platform);
  const powerCopy = getSettingsPowerCopy(settings.platform, {
    minimizeToTray: settings.minimizeToTray,
    autostartEnabled: settings.autostartEnabled,
  });
  const updateCopy = getUpdateUiCopy(settings.platform);

  const builtinToolsGroups = buildBuiltinToolsCatalog(settings);
  const builtinToolsSummary = countBuiltinTools(builtinToolsGroups);

  const hubItems: Array<{
    id: Exclude<SettingsSection, 'hub'>;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'system',
      title: powerCopy.hubTitle,
      subtitle: powerCopy.hubSubtitle,
      icon: <Monitor className="h-4 w-4 text-rose-600 dark:text-rose-400" />,
    },
    {
      id: 'appearance',
      title: 'Оформление и масштаб',
      subtitle: `Тема: ${settings.theme === 'dark' ? 'Тёмная' : settings.theme === 'light' ? 'Светлая' : 'Системная'} · Акцент: ${normalizeHexColor(settings.accentColor)} · Узор: ${settings.wallpaperIntensity}%`,
      icon: <Palette className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />,
    },
    {
      id: 'providers',
      title: 'Провайдеры и модели',
      subtitle: `${providers.length} провайдеров · лимиты параллельных запросов`,
      icon: <Cpu className="h-4 w-4 text-sky-600 dark:text-sky-400" />,
    },
    {
      id: 'agent_git',
      title: 'Агент, генерация и Git',
      subtitle: settings.unlimitedAgentSteps
        ? 'Без лимита шагов · параметры LLM · Git'
        : `До ${clampAgentMaxSteps(settings.maxAgentSteps)} шагов · параметры LLM · Git`,
      icon: <FolderGit2 className="h-4 w-4 text-amber-600 dark:text-amber-400" />,
    },
    {
      id: 'search_mcp',
      title: 'Инструменты, MCP и команды',
      subtitle: `${builtinToolsSummary.active}/${builtinToolsSummary.total} встроенных · ${mcpServers.length} MCP · ${slashCommands.length} команд`,
      icon: <Wrench className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
    },
    {
      id: 'prompts_memory',
      title: 'Промпты и память',
      subtitle: `Системные инструкции · ${selfLearningRules.filter((r) => r.enabled).length} правил`,
      icon: <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-400" />,
    },
    {
      id: 'watch_telegram',
      title: 'Watch и уведомления',
      subtitle: settings.telegramConfig?.enabled
        ? `Наблюдение CI · Telegram активен${settings.telegramConfig.botUsername ? ` (@${settings.telegramConfig.botUsername.replace(/^@/, '')})` : ''}`
        : 'Наблюдение CI · Telegram-бот и HTTP Webhook',
      icon: <Eye className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
    },
    {
      id: 'remote',
      title: 'Удалённый доступ',
      subtitle: `Remote Host · порт ${settings.remoteHostPort} · клиент и PWA`,
      icon: <Globe className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />,
    },
    {
      id: 'data_sync',
      title: 'Синхронизация и бэкапы',
      subtitle: settings.settingsSyncEnabled && settings.settingsSyncFilePath
        ? 'Общий файл синхронизации активен (без токенов)'
        : 'Синхронизация между устройствами · экспорт · бэкапы',
      icon: <Database className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
    },
    {
      id: 'updates_logs',
      title: 'Обновления и журнал',
      subtitle: updateResult?.has_update
        ? `Доступна v${updateResult.latest_version} (текущая v${currentVersion})`
        : `v${currentVersion} · ${logs.length} записей в журнале`,
      icon: <History className="h-4 w-4 text-slate-600 dark:text-slate-400" />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройки mwai"
      {...backdropClose}
      className={`fixed inset-0 z-50 flex items-start justify-end sm:p-3 lg:items-center lg:justify-center lg:p-6 bg-slate-950/60 backdrop-blur-[2px] ${
        open ? 'mwai-anim-backdrop-in' : 'mwai-anim-backdrop-out pointer-events-none'
      }`}
    >
      <div
        data-testid="settings-drawer-panel"
        className={`flex max-h-[calc(var(--mwai-vvh,100dvh)-0.5rem)] sm:max-h-[calc(var(--mwai-vvh,100dvh)-1.5rem)] lg:h-[min(calc(var(--mwai-vvh,100dvh)-3rem),1040px)] lg:max-h-[min(calc(var(--mwai-vvh,100dvh)-3rem),1040px)] w-full max-w-xl lg:max-w-[min(96vw,1520px)] flex-col rounded-b-2xl sm:rounded-2xl border border-slate-400/35 bg-[#e6edf5]/92 shadow-2xl backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-950/90 safe-area-shell overflow-hidden ${
          open ? 'mwai-anim-sheet-down-in' : 'mwai-anim-sheet-down-out pointer-events-none'
        }`}
      >
        {/* Drawer header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-400/25 px-3 py-2 dark:border-slate-800/80 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            {section !== 'hub' && (
              <button
                type="button"
                onClick={() => setSection('hub')}
                aria-label="Назад к разделам настроек"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-900/70 lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                Назад
              </button>
            )}
            <h2 className="truncate text-[0.9375rem] font-semibold text-slate-900 dark:text-slate-100">
              {section === 'hub'
                ? 'Настройки mwai'
                : hubItems.find((i) => i.id === section)?.title}
            </h2>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            {saveFeedback && (
              <div
                key={saveFeedback.seq}
                role="status"
                aria-live="polite"
                data-testid="settings-save-status"
                title={saveFeedback.detail || saveFeedback.label}
                className={`inline-flex max-w-[16rem] sm:max-w-[24rem] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-medium transition-opacity mwai-anim-pop-up-in ${
                  saveFeedback.status === 'saved'
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : saveFeedback.status === 'error'
                      ? 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                      : 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                }`}
              >
                {saveFeedback.status === 'saving' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : saveFeedback.status === 'error' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {saveFeedback.status === 'saving'
                    ? `Применение: ${saveFeedback.label}`
                    : saveFeedback.status === 'error'
                      ? `${saveFeedback.label}: ${saveFeedback.detail || 'ошибка'}`
                      : `Сохранено: ${saveFeedback.label}`}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть настройки"
              className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Drawer body: vertical mobile Hub/Back vs persistent multi-column desktop rail */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <nav
            aria-label="Разделы настроек"
            data-testid="settings-desktop-nav"
            className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 flex-col border-r border-slate-400/20 bg-white/30 p-3 space-y-1 overflow-y-auto dark:border-slate-800/80 dark:bg-slate-950/35"
          >
            <button
              type="button"
              onClick={() => setSection('hub')}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                section === 'hub'
                  ? 'mwai-accent-soft'
                  : 'border-transparent text-slate-700 hover:bg-white/65 dark:text-slate-300 dark:hover:bg-slate-900/65'
              }`}
            >
              <span>Обзор разделов</span>
              <span className="font-mono text-[0.625rem] opacity-70">{hubItems.length}</span>
            </button>
            <div className="my-1 border-t border-slate-300/40 dark:border-slate-800/70" />
            {hubItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'mwai-accent-soft'
                      : 'border-transparent text-slate-700 hover:bg-white/65 dark:text-slate-300 dark:hover:bg-slate-900/65'
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/85 ring-1 ring-slate-300/60 dark:bg-slate-950/80 dark:ring-slate-800">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.75rem] font-semibold leading-tight">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[0.65625rem] opacity-75">
                      {item.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div
            className={`flex-1 min-w-0 overflow-x-hidden p-3 sm:p-5 ${
              section === 'prompts_memory' || section === 'updates_logs'
                ? 'flex flex-col min-h-0 overflow-y-auto xl:overflow-hidden'
                : 'overflow-y-auto space-y-4'
            }`}
          >
            {section === 'hub' && (
              <div className="space-y-3">
                <div
                  data-testid="settings-hub-grid"
                  className="grid grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-3 lg:gap-3"
                >
                  {hubItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className="flex w-full items-center gap-3 rounded-xl border border-slate-400/25 bg-white/55 p-3 text-left transition-colors hover:bg-white/80 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-900/55 dark:hover:bg-slate-900/80"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/85 ring-1 ring-slate-300/60 dark:bg-slate-950/75 dark:ring-slate-800">
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {item.title}
                        </div>
                        <div className="mt-0.5 truncate text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          {item.subtitle}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {section === 'providers' && (
              <div className="space-y-4">
                {(() => {
                  const resolvedDef = resolveDefaultModel(defaultModel, providers);
                  const currentSelectValue = resolvedDef
                    ? `${resolvedDef.provider.id}::${resolvedDef.modelId}`
                    : '';
                  return (
                    <div
                      data-testid="default-model-banner"
                      className="rounded-xl border border-sky-500/35 bg-sky-500/[0.06] p-3.5 space-y-2.5 dark:border-sky-500/30 dark:bg-sky-500/[0.08]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300">
                            <Pin className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
                                Модель по умолчанию на этом устройстве
                              </h3>
                              {resolvedDef ? (
                                <span
                                  data-testid="default-model-active-badge"
                                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-sky-800 dark:text-sky-200"
                                >
                                  {resolvedDef.modelId} · {resolvedDef.provider.name}
                                </span>
                              ) : (
                                <span
                                  data-testid="default-model-empty-badge"
                                  className="rounded-md border border-slate-300/80 bg-white/70 px-2 py-0.5 text-[0.6875rem] text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
                                >
                                  Не выбрана
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                              Сохраняется локально для каждого устройства (только 1 модель). Автоматически
                              подставляется при старте, в Watch-анализе и фоновых ИИ-задачах, пока в
                              конкретном месте не выбрана своя модель. Выбрать можно ниже или кнопкой
                              <Pin className="mx-1 inline h-3 w-3 align-[-2px]" />
                              рядом с любой моделью.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <AnimatedSelect
                          ariaLabel="Модель по умолчанию на этом устройстве"
                          testId="default-model-select"
                          value={currentSelectValue}
                          mono
                          placeholder="— Не задана (автоподбор) —"
                          searchPlaceholder="Поиск модели или провайдера…"
                          className="min-w-[220px] flex-1"
                          options={[
                            {
                              value: '',
                              label: '— Не задана (автоподбор) —',
                              hint: 'Подставлять первую доступную модель устройства',
                            },
                            ...providers.flatMap((p) =>
                              p.models
                                .filter((m) => {
                                  const cap = resolveModelCapability(capabilityCache, p, m);
                                  return !isSttOnlyModel(m, cap) && !isOcrOnlyModel(m, cap);
                                })
                                .map((m) => ({
                                  value: `${p.id}::${m}`,
                                  label: m,
                                  hint: p.name,
                                  group: `${p.name} (${p.isOnline ? 'Онлайн' : 'Локальный'})`,
                                })),
                            ),
                          ]}
                          onChange={(val) => {
                            if (!val) {
                              onSetDefaultModel?.(null);
                              return;
                            }
                            const sepIdx = val.indexOf('::');
                            if (sepIdx !== -1) {
                              const pId = val.slice(0, sepIdx);
                              const mId = val.slice(sepIdx + 2);
                              onSetDefaultModel?.({ providerId: pId, modelId: mId });
                            }
                          }}
                        />
                        {resolvedDef && (
                          <button
                            type="button"
                            data-testid="default-model-clear"
                            onClick={() => onSetDefaultModel?.(null)}
                            className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Сбросить
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {(onSetDefaultSttModel || onUpdateLocalWhisperConfig) &&
                  (() => {
                    const resolvedStt = resolveDefaultSttModel(defaultSttModel, providers);
                    const sttSelectValue = resolvedStt
                      ? `${resolvedStt.provider.id}::${resolvedStt.modelId}`
                      : '';
                    const localReady = isLocalWhisperConfigured(localWhisperConfig);
                    return (
                      <div
                        data-testid="default-stt-card"
                        className="rounded-xl border border-teal-500/25 bg-teal-500/[0.04] p-3.5 dark:border-teal-400/20 dark:bg-teal-500/[0.06] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AudioLines className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                            <div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                Распознавание речи (STT / Whisper) на этом устройстве
                              </div>
                              <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
                                Автоматически подключается для моделей без встроенной поддержки аудио
                                (голос и аудиофайлы). Хранится локально.
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {resolvedStt ? (
                              <span
                                data-testid="default-stt-badge"
                                className="inline-flex items-center gap-1 rounded-full border border-teal-500/40 bg-teal-500/15 px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-teal-800 dark:text-teal-200"
                              >
                                <AudioLines className="h-3 w-3" />
                                {resolvedStt.modelId} · {resolvedStt.provider.name}
                              </span>
                            ) : localReady ? (
                              <span
                                data-testid="default-stt-badge"
                                className="inline-flex items-center gap-1 rounded-full border border-teal-500/40 bg-teal-500/15 px-2.5 py-0.5 text-[0.6875rem] font-medium text-teal-800 dark:text-teal-200"
                              >
                                Локальный Whisper
                              </span>
                            ) : null}
                            <button
                              type="button"
                              data-testid="open-llama-swap-example-btn"
                              onClick={() => setShowLlamaSwapExampleModal(true)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                              title="Открыть рабочий пример конфига llama-swap с группой persistent whisper"
                            >
                              <Code2 className="h-3.5 w-3.5" />
                              Пример llama-swap
                            </button>
                          </div>
                        </div>

                        {onSetDefaultSttModel && (
                          <div className="flex flex-wrap items-center gap-2">
                            <AnimatedSelect
                              ariaLabel="Модель распознавания речи по умолчанию на этом устройстве"
                              testId="default-stt-model-select"
                              value={sttSelectValue}
                              mono
                              placeholder="— Не выбрана (только нативное аудио) —"
                              searchPlaceholder="Поиск STT-модели (например whisper)…"
                              className="min-w-[220px] flex-1"
                              options={(() => {
                                const sttItems = providers.flatMap((p) =>
                                  p.models
                                    .filter((m) => {
                                      const cap = resolveModelCapability(capabilityCache, p, m);
                                      const modOvr = modelModalityOverrides?.[`${p.id}::${m}`];
                                      return isSttCapableModel(m, cap, modOvr);
                                    })
                                    .map((m) => ({
                                      value: `${p.id}::${m}`,
                                      label: m,
                                      hint: isSttOnlyModel(
                                        m,
                                        resolveModelCapability(capabilityCache, p, m),
                                      )
                                        ? `${p.name} · STT (/v1/audio/transcriptions)`
                                        : `${p.name} · аудио + чат`,
                                      group: `${p.name} (${p.isOnline ? 'Онлайн' : 'Локальный'})`,
                                    })),
                                );
                                return [
                                  {
                                    value: '',
                                    label: '— Не выбрана —',
                                    hint:
                                      sttItems.length === 0
                                        ? 'Нет моделей с поддержкой аудио — включите микрофон у модели ниже или обновите список'
                                        : 'Использовать только локальный бинарник Whisper или нативное аудио',
                                  },
                                  ...sttItems,
                                ];
                              })()}
                              onChange={(val) => {
                                if (!val) {
                                  onSetDefaultSttModel(null);
                                  return;
                                }
                                const sepIdx = val.indexOf('::');
                                if (sepIdx !== -1) {
                                  onSetDefaultSttModel({
                                    providerId: val.slice(0, sepIdx),
                                    modelId: val.slice(sepIdx + 2),
                                  });
                                }
                              }}
                            />
                            {resolvedStt && (
                              <button
                                type="button"
                                data-testid="default-stt-model-clear"
                                onClick={() => onSetDefaultSttModel(null)}
                                className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                Сбросить
                              </button>
                            )}
                          </div>
                        )}

                        {onUpdateLocalWhisperConfig && (
                          <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800/80 space-y-2">
                            <button
                              type="button"
                              data-testid="toggle-local-whisper-section"
                              onClick={() => setShowLocalWhisperFields((prev) => !prev)}
                              className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                            >
                              <span>
                                {showLocalWhisperFields ? '▾' : '▸'} Прямой запуск локального движка
                                Whisper (без сервера)
                              </span>
                            </button>

                            {showLocalWhisperFields && (
                              <div className="space-y-2 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={localWhisperConfig.enabled}
                                    data-testid="local-whisper-enabled"
                                    onChange={(e) =>
                                      onUpdateLocalWhisperConfig({ enabled: e.target.checked })
                                    }
                                    className="rounded border-slate-300 dark:border-slate-700"
                                  />
                                  <span>
                                    Включить резервный запуск whisper-cli по пути (если HTTP
                                    STT-модель не задана)
                                  </span>
                                </label>

                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div className="space-y-1">
                                    <label className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                      Путь к движку (whisper-cli / whisper.exe)
                                    </label>
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        data-testid="local-whisper-engine-path"
                                        value={localWhisperConfig.enginePath}
                                        onChange={(e) =>
                                          onUpdateLocalWhisperConfig({ enginePath: e.target.value })
                                        }
                                        placeholder="C:\\Other\\AI\\Engines\\whisper\\whisper-cli.exe"
                                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-950"
                                      />
                                      <button
                                        type="button"
                                        title="Выбрать исполняемый файл"
                                        onClick={async () => {
                                          const p = await pickSystemFile({
                                            title: 'Выберите исполняемый файл Whisper',
                                          }).catch(() => null);
                                          if (p) {
                                            onUpdateLocalWhisperConfig({
                                              enginePath: p,
                                              enabled: true,
                                            });
                                          }
                                        }}
                                        className="shrink-0 rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                      >
                                        <FolderOpen className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="space-y-1">
                                    <label className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                      Путь к файлу модели (.bin)
                                    </label>
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        data-testid="local-whisper-model-path"
                                        value={localWhisperConfig.modelPath}
                                        onChange={(e) =>
                                          onUpdateLocalWhisperConfig({ modelPath: e.target.value })
                                        }
                                        placeholder="C:\\Other\\AI\\Models\\whisper\\ggml-large-v3-turbo-q5_0.bin"
                                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-950"
                                      />
                                      <button
                                        type="button"
                                        title="Выбрать файл модели Whisper"
                                        onClick={async () => {
                                          const p = await pickSystemFile({
                                            title: 'Выберите модель Whisper (.bin)',
                                            extensions: ['bin', 'ggml', 'gguf'],
                                          }).catch(() => null);
                                          if (p) {
                                            onUpdateLocalWhisperConfig({
                                              modelPath: p,
                                              enabled: true,
                                            });
                                          }
                                        }}
                                        className="shrink-0 rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                      >
                                        <FolderOpen className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2">
                                  <label className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                    Язык (auto / ru / en):
                                  </label>
                                  <input
                                    type="text"
                                    data-testid="local-whisper-language"
                                    value={localWhisperConfig.language}
                                    onChange={(e) =>
                                      onUpdateLocalWhisperConfig({ language: e.target.value })
                                    }
                                    placeholder="auto"
                                    className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-950"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                {(onSetDefaultOcrModel || onUpdateLocalOcrConfig) &&
                  (() => {
                    const resolvedOcr = resolveDefaultOcrModel(defaultOcrModel, providers);
                    const cliReady = isLocalTesseractCliConfigured(localOcrConfig);
                    const browserReady = isBrowserTesseractReady(localOcrConfig);
                    const ocrSelectValue = resolvedOcr
                      ? `${resolvedOcr.provider.id}::${resolvedOcr.modelId}`
                      : cliReady
                        ? '__local_tesseract_cli__'
                        : browserReady
                          ? '__builtin_tesseract__'
                          : '';
                    return (
                      <div
                        data-testid="default-ocr-card"
                        className="rounded-xl border border-violet-500/25 bg-violet-500/[0.04] p-3.5 dark:border-violet-400/20 dark:bg-violet-500/[0.06] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ScanText className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0" />
                            <div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                Распознавание текста с картинок (OCR) на этом устройстве
                              </div>
                              <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
                                Автоматически извлекает текст со скриншотов и фото для текстовых
                                моделей. Можно подключить свою OCR/Vision-модель (например{' '}
                                <span className="font-mono">glm-ocr</span>) или доустановить
                                встроенный лёгкий OCR (работает в том числе на Android).
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {resolvedOcr ? (
                              <span
                                data-testid="default-ocr-badge"
                                className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-violet-800 dark:text-violet-200"
                              >
                                <ScanText className="h-3 w-3" />
                                {resolvedOcr.modelId} · {resolvedOcr.provider.name}
                              </span>
                            ) : cliReady ? (
                              <span
                                data-testid="default-ocr-badge"
                                className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[0.6875rem] font-medium text-violet-800 dark:text-violet-200"
                              >
                                Локальный Tesseract
                              </span>
                            ) : browserReady ? (
                              <span
                                data-testid="default-ocr-badge"
                                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[0.6875rem] font-medium text-emerald-800 dark:text-emerald-200"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Встроенный OCR ({localOcrConfig.language || 'rus+eng'})
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {onSetDefaultOcrModel && (
                          <div className="flex flex-wrap items-center gap-2">
                            <AnimatedSelect
                              ariaLabel="OCR-модель по умолчанию на этом устройстве"
                              testId="default-ocr-model-select"
                              value={ocrSelectValue}
                              mono
                              placeholder="— Не выбран (только нативное зрение модели) —"
                              searchPlaceholder="Поиск OCR / Vision-модели (Tesseract, glm-ocr…)"
                              className="min-w-[220px] flex-1"
                              options={(() => {
                                const builtinOptions: AnimatedSelectOption[] = [];
                                if (localOcrConfig.browserPackInstalled) {
                                  builtinOptions.push({
                                    value: '__builtin_tesseract__',
                                    label: `Встроенный OCR · Tesseract.js (${localOcrConfig.language || 'rus+eng'})`,
                                    hint: 'Локальный оффлайн-пакет на этом устройстве (ПК и Android)',
                                    group: 'Встроенный и локальный OCR',
                                  });
                                }
                                if (localOcrConfig.enginePath.trim()) {
                                  builtinOptions.push({
                                    value: '__local_tesseract_cli__',
                                    label: `Локальный Tesseract CLI (${localOcrConfig.language || 'rus+eng'})`,
                                    hint: localOcrConfig.enginePath.trim(),
                                    group: 'Встроенный и локальный OCR',
                                  });
                                }
                                const ocrItems = providers.flatMap((p) =>
                                  p.models
                                    .filter((m) => {
                                      const cap = resolveModelCapability(capabilityCache, p, m);
                                      const modOvr = modelModalityOverrides?.[`${p.id}::${m}`];
                                      return isOcrCapableModel(m, cap, modOvr);
                                    })
                                    .map((m) => ({
                                      value: `${p.id}::${m}`,
                                      label: m,
                                      hint: isOcrOnlyModel(
                                        m,
                                        resolveModelCapability(capabilityCache, p, m),
                                      )
                                        ? `${p.name} · специализированный OCR`
                                        : `${p.name} · зрение + чат`,
                                      group: `${p.name} (${p.isOnline ? 'Онлайн' : 'Локальный'})`,
                                    })),
                                );
                                return [
                                  {
                                    value: '',
                                    label: '— Не выбран (отключить OCR) —',
                                    hint:
                                      builtinOptions.length === 0 && ocrItems.length === 0
                                        ? 'Установите встроенный Tesseract ниже или подключите Vision/OCR-модель'
                                        : 'Отключить авто-OCR и использовать только нативное зрение модели',
                                  },
                                  ...builtinOptions,
                                  ...ocrItems,
                                ];
                              })()}
                              onChange={(val) => {
                                if (!val) {
                                  onSetDefaultOcrModel(null);
                                  onUpdateLocalOcrConfig?.({ enabled: false });
                                  return;
                                }
                                if (val === '__builtin_tesseract__') {
                                  onSetDefaultOcrModel(null);
                                  onUpdateLocalOcrConfig?.({
                                    enabled: true,
                                    engine: 'browser_tesseract',
                                  });
                                  return;
                                }
                                if (val === '__local_tesseract_cli__') {
                                  onSetDefaultOcrModel(null);
                                  onUpdateLocalOcrConfig?.({
                                    enabled: true,
                                    engine: 'tesseract_cli',
                                  });
                                  return;
                                }
                                const sepIdx = val.indexOf('::');
                                if (sepIdx !== -1) {
                                  onSetDefaultOcrModel({
                                    providerId: val.slice(0, sepIdx),
                                    modelId: val.slice(sepIdx + 2),
                                  });
                                }
                              }}
                            />
                            {ocrSelectValue && (
                              <button
                                type="button"
                                data-testid="default-ocr-model-clear"
                                onClick={() => {
                                  onSetDefaultOcrModel(null);
                                  onUpdateLocalOcrConfig?.({ enabled: false });
                                }}
                                className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                Сбросить
                              </button>
                            )}
                          </div>
                        )}

                        {onUpdateLocalOcrConfig && (
                          <div className="space-y-2 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[0.71875rem] font-medium text-slate-800 dark:text-slate-200">
                                  Рекомендуемый лёгкий OCR (Tesseract.js · ~15 МБ по запросу)
                                </div>
                                <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                  Не раздувает установщик (~10 МБ): языковой пакет скачивается один
                                  раз в кэш устройства и сразу появляется в списке OCR выше (ПК и
                                  Android).
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <select
                                  aria-label="Языки OCR"
                                  data-testid="local-ocr-language-select"
                                  value={localOcrConfig.language}
                                  onChange={(e) =>
                                    onUpdateLocalOcrConfig({
                                      language: e.target.value,
                                      browserPackInstalled:
                                        e.target.value === localOcrConfig.language
                                          ? localOcrConfig.browserPackInstalled
                                          : false,
                                    })
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                >
                                  <option value="rus+eng">rus+eng</option>
                                  <option value="rus">rus</option>
                                  <option value="eng">eng</option>
                                </select>
                                <button
                                  type="button"
                                  data-testid="install-recommended-ocr-btn"
                                  disabled={ocrInstallBusy}
                                  onClick={async () => {
                                    setOcrInstallError(null);
                                    setOcrUninstallNote(null);
                                    setOcrInstallBusy(true);
                                    setOcrInstallProgress({ status: 'Подготовка…', pct: 5 });
                                    try {
                                      await installRecommendedBrowserOcr({
                                        language: localOcrConfig.language || 'rus+eng',
                                        onProgress: (p) => {
                                          setOcrInstallProgress({
                                            status:
                                              p.status === 'ready'
                                                ? 'Готово'
                                                : p.status.includes('language')
                                                  ? 'Загрузка словаря'
                                                  : p.status.includes('core')
                                                    ? 'Загрузка WASM-ядра'
                                                    : p.status,
                                            pct: Math.round((p.progress || 0) * 100),
                                          });
                                        },
                                      });
                                      onSetDefaultOcrModel?.(null);
                                      onUpdateLocalOcrConfig({
                                        enabled: true,
                                        engine: 'browser_tesseract',
                                        browserPackInstalled: true,
                                      });
                                    } catch (err) {
                                      setOcrInstallError(
                                        formatError(err, 'Ошибка загрузки пакета Tesseract.js'),
                                      );
                                    } finally {
                                      setOcrInstallBusy(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/45 bg-violet-500/15 px-2.5 py-1 text-[0.6875rem] font-semibold text-violet-800 hover:bg-violet-500/25 disabled:opacity-60 dark:border-violet-400/40 dark:text-violet-200"
                                >
                                  {ocrInstallBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : localOcrConfig.browserPackInstalled ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <Download className="h-3.5 w-3.5" />
                                  )}
                                  {ocrInstallBusy
                                    ? `${ocrInstallProgress?.pct ?? 0}%`
                                    : localOcrConfig.browserPackInstalled
                                      ? 'Переустановить OCR'
                                      : 'Установить OCR'}
                                </button>
                                {localOcrConfig.browserPackInstalled && (
                                  <>
                                    <button
                                      type="button"
                                      data-testid="toggle-browser-ocr-enabled"
                                      disabled={ocrInstallBusy || ocrUninstallBusy}
                                      onClick={() => {
                                        const currentlyActive = !resolvedOcr && browserReady;
                                        if (currentlyActive) {
                                          onUpdateLocalOcrConfig({
                                            enabled: false,
                                            engine: 'browser_tesseract',
                                          });
                                        } else {
                                          onSetDefaultOcrModel?.(null);
                                          onUpdateLocalOcrConfig({
                                            enabled: true,
                                            engine: 'browser_tesseract',
                                          });
                                        }
                                      }}
                                      className={`rounded-lg border px-2 py-1 text-[0.6875rem] font-medium transition-colors disabled:opacity-60 ${
                                        !resolvedOcr && browserReady
                                          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25 dark:border-emerald-400/40 dark:text-emerald-200'
                                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                                      }`}
                                    >
                                      {!resolvedOcr && browserReady
                                        ? 'Активен (отключить)'
                                        : 'Выбрать Tesseract'}
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="uninstall-recommended-ocr-btn"
                                      disabled={ocrInstallBusy || ocrUninstallBusy}
                                      title="Удалить загруженный языковой пакет и кэш Tesseract.js с устройства"
                                      onClick={async () => {
                                        setOcrInstallError(null);
                                        setOcrUninstallNote(null);
                                        setOcrUninstallBusy(true);
                                        try {
                                          await uninstallRecommendedBrowserOcr();
                                          const nextCfg = applyBrowserOcrUninstall(localOcrConfig);
                                          onUpdateLocalOcrConfig({
                                            enabled: nextCfg.enabled,
                                            browserPackInstalled: nextCfg.browserPackInstalled,
                                          });
                                          setOcrUninstallNote(
                                            'Пакет Tesseract.js удалён из кэша устройства.',
                                          );
                                        } catch (err) {
                                          setOcrInstallError(
                                            formatError(err, 'Не удалось удалить кэш Tesseract.js'),
                                          );
                                        } finally {
                                          setOcrUninstallBusy(false);
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[0.6875rem] font-medium text-rose-700 hover:bg-rose-500/20 disabled:opacity-60 dark:border-rose-400/30 dark:text-rose-300"
                                    >
                                      {ocrUninstallBusy ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Trash2 className="h-3 w-3" />
                                      )}
                                      Удалить
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {ocrInstallBusy && ocrInstallProgress && (
                              <div className="space-y-1">
                                <div className="flex justify-between text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                  <span>{ocrInstallProgress.status}</span>
                                  <span>{ocrInstallProgress.pct}%</span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <div
                                    className="h-full bg-violet-500 transition-all duration-200"
                                    style={{ width: `${Math.max(4, ocrInstallProgress.pct)}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {ocrUninstallNote && (
                              <div
                                data-testid="ocr-uninstall-note"
                                className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[0.65625rem] text-emerald-700 dark:text-emerald-300"
                              >
                                {ocrUninstallNote}
                              </div>
                            )}

                            {ocrInstallError && (
                              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[0.65625rem] text-rose-700 dark:text-rose-300">
                                Не удалось скачать пакет OCR: {ocrInstallError}
                              </div>
                            )}

                            <div className="border-t border-slate-200/70 pt-1.5 dark:border-slate-800/80">
                              <button
                                type="button"
                                data-testid="toggle-local-ocr-section"
                                onClick={() => setShowLocalOcrFields((prev) => !prev)}
                                className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                <span>
                                  {showLocalOcrFields ? '▾' : '▸'} Дополнительно: локальный
                                  бинарник Tesseract (ПК) и промпт для VLM-OCR
                                </span>
                              </button>

                              {showLocalOcrFields && (
                                <div className="mt-2 space-y-2.5">
                                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={
                                        localOcrConfig.enabled &&
                                        localOcrConfig.engine === 'tesseract_cli'
                                      }
                                      data-testid="local-ocr-cli-enabled"
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          onSetDefaultOcrModel?.(null);
                                        }
                                        onUpdateLocalOcrConfig({
                                          enabled: e.target.checked,
                                          engine: e.target.checked
                                            ? 'tesseract_cli'
                                            : localOcrConfig.browserPackInstalled
                                              ? 'browser_tesseract'
                                              : 'off',
                                        });
                                      }}
                                      className="rounded border-slate-300 dark:border-slate-700"
                                    />
                                    <span>
                                      Использовать системный Tesseract CLI (если не выбрана
                                      HTTP OCR-модель)
                                    </span>
                                  </label>

                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      data-testid="local-ocr-engine-path"
                                      value={localOcrConfig.enginePath}
                                      onChange={(e) =>
                                        onUpdateLocalOcrConfig({ enginePath: e.target.value })
                                      }
                                      placeholder="tesseract (или C:\\Program Files\\Tesseract-OCR\\tesseract.exe)"
                                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-950"
                                    />
                                    <button
                                      type="button"
                                      title="Выбрать бинарник Tesseract"
                                      onClick={async () => {
                                        const p = await pickSystemFile({
                                          title: 'Выберите исполняемый файл Tesseract',
                                        }).catch(() => null);
                                        if (p) {
                                          onUpdateLocalOcrConfig({
                                            enginePath: p,
                                            engine: 'tesseract_cli',
                                            enabled: true,
                                          });
                                        }
                                      }}
                                      className="shrink-0 rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                    >
                                      <FolderOpen className="h-3.5 w-3.5" />
                                    </button>
                                    {isTauriRuntime() && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const ver = await invokeBackend<string | null>(
                                            'check_tesseract_available',
                                            {
                                              enginePath: localOcrConfig.enginePath.trim() || null,
                                            },
                                          ).catch(() => null);
                                          setOcrCliCheckNote(
                                            ver ? `Найден: ${ver}` : 'Не найден в системе',
                                          );
                                        }}
                                        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                      >
                                        Проверить
                                      </button>
                                    )}
                                  </div>
                                  {ocrCliCheckNote && (
                                    <div className="text-[0.65625rem] text-slate-600 dark:text-slate-400">
                                      {ocrCliCheckNote}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                                    {RECOMMENDED_TESSERACT_INSTALL_COMMANDS.map((item) => (
                                      <div
                                        key={item.os}
                                        className="flex flex-col justify-between gap-1 rounded-lg border border-slate-200/80 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-950/60"
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-[0.65625rem] font-semibold text-slate-700 dark:text-slate-300">
                                            {item.os}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              void navigator.clipboard
                                                ?.writeText(item.command)
                                                .then(() => {
                                                  setCopiedOcrCmdOs(item.os);
                                                  window.setTimeout(
                                                    () => setCopiedOcrCmdOs(null),
                                                    1800,
                                                  );
                                                });
                                            }}
                                            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                          >
                                            <Copy className="h-3 w-3" />
                                            {copiedOcrCmdOs === item.os ? 'OK' : 'Копировать'}
                                          </button>
                                        </div>
                                        <code className="truncate font-mono text-[0.625rem] text-slate-600 dark:text-slate-400" title={item.command}>
                                          {item.command}
                                        </code>
                                      </div>
                                    ))}
                                  </div>

                                  <div className="space-y-1">
                                    <label className="block text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                      Промпт для VLM OCR-моделей (например <span className="font-mono">glm-ocr</span>):
                                    </label>
                                    <input
                                      type="text"
                                      data-testid="local-ocr-prompt-input"
                                      value={localOcrConfig.prompt}
                                      onChange={(e) =>
                                        onUpdateLocalOcrConfig({ prompt: e.target.value })
                                      }
                                      placeholder={DEFAULT_OCR_PROMPT}
                                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.65625rem] dark:border-slate-700 dark:bg-slate-950"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  По умолчанию локальным провайдерам разрешены параллельные запросы между чатами и
                  проектами. Если снять опцию параллельности (1 слот), на время ответа блокируются
                  только модели этого провайдера.
                </p>

                <div className="@container">
                  <div
                    data-testid="providers-cards-grid"
                    className="grid grid-cols-1 gap-2.5 @[1140px]:grid-cols-2"
                  >
                  {providers.map((prov) => {
                  const urlValue = urlDrafts[prov.id] ?? prov.baseUrl;
                  const nameValue = nameDrafts[prov.id] ?? prov.name;
                  const keyValue = keyDrafts[prov.id] ?? '';
                  const isRefreshing = refreshingProvId === prov.id;
                  const statusNote = provStatus[prov.id];
                  const isConfigExpanded = Boolean(expandedProvConfigIds[prov.id]);
                  const matchedPresetId = detectMatchingPresetId({
                    baseUrl: urlValue,
                    protocol: prov.protocol,
                    authHeader: prov.authHeader,
                  });
                  const transportSummary = summarizeProviderTransport({
                    baseUrl: urlValue,
                    protocol: prov.protocol,
                    authHeader: prov.authHeader,
                  });
                  const templateOptions: AnimatedSelectOption<string>[] = [
                    { value: '', label: 'Пользовательский (вручную)' },
                    ...PROVIDER_PRESETS.map((preset) => ({
                      value: preset.id,
                      label: preset.label,
                      hint: preset.baseUrl,
                      group: preset.isOnline ? 'Онлайн API' : 'Локальные серверы',
                    })),
                  ];

                  return (
                    <div
                      key={prov.id}
                      data-testid={`provider-card-${prov.id}`}
                      className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
                            {prov.name}
                          </span>
                          <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                            {prov.isOnline ? 'Онлайн' : 'Локальный'} · {prov.models.length} мод. · n_ctx{' '}
                            {prov.contextLength.toLocaleString('ru-RU')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {/llama-?swap/i.test(`${prov.id} ${prov.name}`) && (
                            <button
                              type="button"
                              data-testid={`llama-swap-example-${prov.id}`}
                              onClick={() => setShowLlamaSwapExampleModal(true)}
                              title="Показать рабочий пример конфига llama-swap (qwen4, glimmer, persistent whisper)"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900 whitespace-nowrap"
                            >
                              <Code2 className="h-3 w-3" />
                              YAML
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isRefreshing}
                            title="Обычный клик — обновить список (сохранив кэш существующих моделей); Ctrl+ЛКМ — полный сброс кэша провайдера (hard reload)"
                            onClick={async (e) => {
                              const hard = e.ctrlKey || e.metaKey;
                              setRefreshingProvId(prov.id);
                              setProvStatus((prev) => {
                                const next = { ...prev };
                                delete next[prov.id];
                                return next;
                              });
                              try {
                                const msg = await onRefreshProviderModels(
                                  prov.id,
                                  urlValue,
                                  keyValue.trim() || undefined,
                                  {
                                    hard,
                                    protocolOverride: prov.protocol,
                                    authHeaderOverride: prov.authHeader,
                                  },
                                );
                                setProvStatus((prev) => ({
                                  ...prev,
                                  [prov.id]: { ok: true, text: msg },
                                }));
                              } catch (err) {
                                setExpandedProvConfigIds((prev) => ({
                                  ...prev,
                                  [prov.id]: true,
                                }));
                                setProvStatus((prev) => ({
                                  ...prev,
                                  [prov.id]: {
                                    ok: false,
                                    text: formatError(err, 'Ошибка запроса /models'),
                                  },
                                }));
                              } finally {
                                setRefreshingProvId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
                          >
                            <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                            Модели
                          </button>
                          {providers.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Удалить провайдера ${prov.name}`}
                              onClick={() => onDeleteProvider(prov.id)}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={urlValue}
                          aria-label={`Base URL для ${prov.name}`}
                          onChange={(e) =>
                            setUrlDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                          }
                          onBlur={() => {
                            const cleaned = urlValue.trim();
                            if (cleaned && cleaned !== prov.baseUrl) {
                              onUpdateProvider(prov.id, { baseUrl: cleaned });
                            }
                          }}
                          placeholder="http://127.0.0.1:8080/v1"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-900"
                        />

                        <div className="flex items-center gap-1.5">
                          <div className="relative min-w-0 flex-1">
                            <KeyRound className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                            <input
                              type="password"
                              value={keyValue}
                              aria-label={`API ключ для ${prov.name}`}
                              onChange={(e) =>
                                setKeyDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                              }
                              placeholder={
                                prov.apiKeyMasked
                                  ? `Ключ: ${prov.apiKeyMasked}`
                                  : 'API-ключ (опционально)'
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white py-1 pl-7 pr-2 font-mono text-[0.6875rem] dark:border-slate-700 dark:bg-slate-900"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={!keyValue.trim() && !prov.apiKeyMasked}
                            onClick={async () => {
                              await onSaveProviderApiKey(prov.id, keyValue);
                              setKeyDrafts((prev) => ({ ...prev, [prov.id]: '' }));
                              setProvStatus((prev) => ({
                                ...prev,
                                [prov.id]: {
                                  ok: true,
                                  text: keyValue.trim()
                                    ? isTauri
                                      ? 'Ключ сохранён в защищённом файле приложения'
                                      : 'Ключ применён для текущей сессии превью'
                                    : 'Ключ очищен',
                                },
                              }));
                            }}
                            className="rounded-lg border border-slate-300 px-2 py-1 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
                          >
                            {keyValue.trim() ? 'Сохранить' : prov.apiKeyMasked ? 'Очистить' : 'Сохранить'}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <button
                          type="button"
                          aria-expanded={isConfigExpanded}
                          data-testid={`provider-config-toggle-${prov.id}`}
                          onClick={() =>
                            setExpandedProvConfigIds((prev) => ({
                              ...prev,
                              [prov.id]: !prev[prov.id],
                            }))
                          }
                          className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left text-[0.65625rem] text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/70 dark:hover:text-slate-200"
                        >
                          <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0">
                            {isConfigExpanded ? (
                              <ChevronDown className="h-3 w-3 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3 w-3 shrink-0" />
                            )}
                            Шаблон и протокол
                          </span>
                          <span className="min-w-0 truncate text-[0.625rem] text-slate-500 dark:text-slate-400">
                            {transportSummary}
                          </span>
                        </button>

                        {isConfigExpanded && (
                          <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/40">
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                                Название
                              </span>
                              <input
                                type="text"
                                value={nameValue}
                                aria-label={`Название провайдера ${prov.name}`}
                                data-testid={`provider-name-input-${prov.id}`}
                                onChange={(e) =>
                                  setNameDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                                }
                                onBlur={() => {
                                  const cleaned = nameValue.trim();
                                  if (cleaned && cleaned !== prov.name) {
                                    onUpdateProvider(prov.id, { name: cleaned });
                                  } else if (!cleaned) {
                                    setNameDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[prov.id];
                                      return next;
                                    });
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                placeholder="Название провайдера"
                                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] dark:border-slate-700 dark:bg-slate-900"
                              />
                            </div>

                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                                Шаблон
                              </span>
                              <AnimatedSelect<string>
                                value={matchedPresetId}
                                testId={`provider-preset-select-${prov.id}`}
                                ariaLabel={`Шаблон для ${prov.name}`}
                                title="Переключить шаблон провайдера без удаления API-ключа"
                                searchable={true}
                                searchPlaceholder="Найти шаблон..."
                                size="xs"
                                className="w-full"
                                options={templateOptions}
                                onChange={(presetId) => {
                                  const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
                                  if (!preset) {
                                    onUpdateProvider(prov.id, {
                                      protocol: 'auto',
                                      authHeader: 'auto',
                                    });
                                    return;
                                  }
                                  const patch = buildProviderPatchFromPreset(
                                    { ...prov, baseUrl: urlValue, name: nameValue },
                                    preset,
                                  );
                                  if (patch.baseUrl !== undefined) {
                                    setUrlDrafts((prev) => ({ ...prev, [prov.id]: patch.baseUrl! }));
                                  }
                                  if (patch.name !== undefined) {
                                    setNameDrafts((prev) => ({ ...prev, [prov.id]: patch.name! }));
                                  }
                                  setProvStatus((prev) => {
                                    if (!prev[prov.id]) return prev;
                                    const next = { ...prev };
                                    delete next[prov.id];
                                    return next;
                                  });
                                  onUpdateProvider(prov.id, patch);
                                }}
                              />
                            </div>

                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                                Протокол API
                              </span>
                              <AnimatedSelect<ProviderProtocolId>
                                value={prov.protocol ?? 'auto'}
                                testId={`provider-protocol-select-${prov.id}`}
                                ariaLabel={`Протокол API для ${prov.name}`}
                                searchable={false}
                                size="xs"
                                className="w-full"
                                options={PROVIDER_PROTOCOL_OPTIONS}
                                onChange={(protocol) => {
                                  setProvStatus((prev) => {
                                    if (!prev[prov.id]) return prev;
                                    const next = { ...prev };
                                    delete next[prov.id];
                                    return next;
                                  });
                                  onUpdateProvider(prov.id, { protocol });
                                }}
                              />
                            </div>

                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                                Заголовок ключа
                              </span>
                              <AnimatedSelect<ProviderAuthHeader>
                                value={prov.authHeader ?? 'auto'}
                                testId={`provider-auth-select-${prov.id}`}
                                ariaLabel={`Заголовок авторизации для ${prov.name}`}
                                searchable={false}
                                size="xs"
                                className="w-full"
                                options={PROVIDER_AUTH_HEADER_OPTIONS}
                                onChange={(authHeader) => {
                                  setProvStatus((prev) => {
                                    if (!prev[prov.id]) return prev;
                                    const next = { ...prev };
                                    delete next[prov.id];
                                    return next;
                                  });
                                  onUpdateProvider(prov.id, { authHeader });
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {(() => {
                        const quickAlts = findPresetsForProvider(prov.id, urlValue);
                        if (quickAlts.length < 2) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                              Адрес:
                            </span>
                            {quickAlts.map((alt) => (
                              <button
                                key={alt.id}
                                type="button"
                                onClick={() => {
                                  setUrlDrafts((prev) => ({ ...prev, [prov.id]: alt.baseUrl }));
                                  onUpdateProvider(prov.id, {
                                    baseUrl: alt.baseUrl,
                                    ...(alt.protocol ? { protocol: alt.protocol } : {}),
                                    ...(alt.authHeader ? { authHeader: alt.authHeader } : {}),
                                  });
                                }}
                                className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-medium transition-colors ${
                                  urlValue.replace(/\/+$/, '') === alt.baseUrl
                                    ? 'mwai-accent-soft'
                                    : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900'
                                }`}
                              >
                                {alt.label}
                              </button>
                            ))}
                          </div>
                        );
                      })()}

                      {statusNote && (
                        <div
                          className={`rounded-md px-2 py-1 text-[0.6875rem] ${
                            statusNote.ok
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {statusNote.text}
                        </div>
                      )}

                      <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-[0.6875rem] dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            Контекст (n_ctx)
                            {!prov.isOnline && (
                              <span
                                className="ml-1 font-normal text-[0.625rem] text-slate-500 dark:text-slate-400"
                                title="Окно контекста, лимиты и уровни рассуждения локальных моделей хранятся отдельно на каждом устройстве и не перебиваются при синхронизации"
                              >
                                (лок.)
                              </span>
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            {CONTEXT_WINDOW_PRESETS.map((preset) => (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() => {
                                  setProvCtxDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[prov.id];
                                    return next;
                                  });
                                  onUpdateProvider(prov.id, { contextLength: preset.value });
                                }}
                                className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-mono font-medium transition-colors ${
                                  prov.contextLength === preset.value
                                    ? 'mwai-accent-soft'
                                    : 'border-slate-300 bg-white/80 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                            <input
                              type="number"
                              min={1024}
                              max={2097152}
                              step={1024}
                              aria-label={`n_ctx для ${prov.name}`}
                              value={provCtxDrafts[prov.id] ?? String(prov.contextLength)}
                              onChange={(e) =>
                                setProvCtxDrafts((prev) => ({
                                  ...prev,
                                  [prov.id]: e.target.value,
                                }))
                              }
                              onBlur={() => {
                                const raw = Number(provCtxDrafts[prov.id] ?? prov.contextLength);
                                if (Number.isFinite(raw) && raw >= 1024) {
                                  const clamped = Math.max(1024, Math.min(2097152, Math.round(raw)));
                                  if (clamped !== prov.contextLength) {
                                    onUpdateProvider(prov.id, { contextLength: clamped });
                                  }
                                }
                                setProvCtxDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[prov.id];
                                  return next;
                                });
                              }}
                              className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono text-[0.65625rem] tabular-nums dark:border-slate-700 dark:bg-slate-900"
                            />
                            <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                              tok
                            </span>
                          </div>
                        </div>

                        {prov.models.length > 0 && onUpdateModelContextOverride && (() => {
                          const selectedModel =
                            ctxOverrideModelByProv[prov.id] &&
                            prov.models.includes(ctxOverrideModelByProv[prov.id])
                              ? ctxOverrideModelByProv[prov.id]
                              : prov.models[0];
                          const overrideKey = `${prov.id}::${selectedModel}`;
                          const savedOverride = modelContextOverrides?.[overrideKey];
                          const draftVal =
                            ctxOverrideDraftByKey[overrideKey] ??
                            (typeof savedOverride === 'number' ? String(savedOverride) : '');
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-1.5 dark:border-slate-800">
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                Лимит модели:
                              </span>
                              <div className="min-w-[120px] flex-1">
                                <AnimatedSelect
                                  value={selectedModel}
                                  onChange={(val) =>
                                    setCtxOverrideModelByProv((prev) => ({
                                      ...prev,
                                      [prov.id]: val,
                                    }))
                                  }
                                  options={prov.models.map((m) => ({
                                    value: m,
                                    label:
                                      typeof modelContextOverrides?.[`${prov.id}::${m}`] === 'number'
                                        ? `${m} (${Math.round(modelContextOverrides[`${prov.id}::${m}`] / 1000)}k)`
                                        : m,
                                  }))}
                                  size="xs"
                                />
                              </div>
                              <input
                                type="number"
                                min={1024}
                                max={2097152}
                                step={1024}
                                value={draftVal}
                                onChange={(e) =>
                                  setCtxOverrideDraftByKey((prev) => ({
                                    ...prev,
                                    [overrideKey]: e.target.value,
                                  }))
                                }
                                placeholder={`авто (${prov.contextLength})`}
                                aria-label={`Лимит контекста модели ${selectedModel}`}
                                className="w-28 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[0.65625rem] tabular-nums dark:border-slate-700 dark:bg-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const num = Number(draftVal);
                                  if (Number.isFinite(num) && num >= 1024) {
                                    onUpdateModelContextOverride(
                                      prov.id,
                                      selectedModel,
                                      Math.max(1024, Math.min(2097152, Math.round(num))),
                                    );
                                  }
                                }}
                                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.625rem] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                Задать
                              </button>
                              {typeof savedOverride === 'number' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateModelContextOverride(prov.id, selectedModel, null);
                                    setCtxOverrideDraftByKey((prev) => {
                                      const next = { ...prev };
                                      delete next[overrideKey];
                                      return next;
                                    });
                                  }}
                                  className="rounded border border-slate-300 px-1.5 py-0.5 text-[0.625rem] text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                                >
                                  Сброс
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Provider models catalog: compact 1-line toolbar + <=2-line rows */}
                      {prov.models.length > 0 && (() => {
                        const query = (provModelSearch[prov.id] ?? '').trim().toLowerCase();
                        const favOnly = Boolean(provModelFavOnly[prov.id]);
                        const favSet = new Set(favoriteModelKeys);
                        const isModelFav = (m: string) =>
                          favSet.has(`${prov.id}::${m}`) || prov.favoriteModels.includes(m);
                        const isModelDefault = (m: string) =>
                          isDefaultModel(defaultModel, prov.id, m);
                        const filteredModels = prov.models
                          .filter((m) => {
                            if (favOnly && !isModelFav(m)) return false;
                            if (query && !m.toLowerCase().includes(query)) return false;
                            return true;
                          })
                          .sort((a, b) => {
                            const da = isModelDefault(a) ? 0 : 1;
                            const db = isModelDefault(b) ? 0 : 1;
                            if (da !== db) return da - db;
                            const fa = isModelFav(a) ? 0 : 1;
                            const fb = isModelFav(b) ? 0 : 1;
                            if (fa !== fb) return fa - fb;
                            return a.localeCompare(b);
                          });

                        return (
                          <div
                            data-testid={`provider-models-panel-${prov.id}`}
                            className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-[0.6875rem] dark:border-slate-800 dark:bg-slate-950/40"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                Модели ({filteredModels.length}/{prov.models.length})
                              </span>
                              <div className="relative min-w-[140px] flex-1">
                                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                                <input
                                  type="text"
                                  value={provModelSearch[prov.id] ?? ''}
                                  onChange={(e) =>
                                    setProvModelSearch((prev) => ({
                                      ...prev,
                                      [prov.id]: e.target.value,
                                    }))
                                  }
                                  data-testid={`provider-model-search-${prov.id}`}
                                  placeholder="Фильтр моделей…"
                                  aria-label={`Поиск моделей провайдера ${prov.name}`}
                                  className="w-full rounded-md border border-slate-300 bg-white py-0.5 pl-6 pr-2 font-mono text-[0.65625rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setProvModelFavOnly((prev) => ({
                                    ...prev,
                                    [prov.id]: !prev[prov.id],
                                  }))
                                }
                                className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[0.625rem] font-medium transition-colors ${
                                  favOnly
                                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Star className={`h-3 w-3 ${favOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
                                Избранные
                              </button>
                            </div>

                            <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
                              {filteredModels.length === 0 ? (
                                <div className="py-2.5 text-center text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                  Подходящих моделей не найдено.
                                </div>
                              ) : (
                                filteredModels.map((modelId) => {
                                  const key = `${prov.id}::${modelId}`;
                                  const fav = isModelFav(modelId);
                                  const isDef = isModelDefault(modelId);
                                  const isStt = isDefaultSttModel(defaultSttModel, prov.id, modelId);
                                  const isOcr = isDefaultOcrModel(defaultOcrModel, prov.id, modelId);
                                  const forcedEffort = modelReasoningOverrides?.[key] ?? '';
                                  const ctxOvr = modelContextOverrides?.[key];
                                  const modOvr = modelModalityOverrides?.[key];
                                  const capRec = resolveModelCapability(capabilityCache, prov, modelId);
                                  const resolvedMod = resolveModelModalities(capRec, modOvr);
                                  const sttOnly = isSttOnlyModel(modelId, capRec);
                                  const ocrOnly = isOcrOnlyModel(modelId, capRec);
                                  const specializedOnly = sttOnly || ocrOnly;
                                  return (
                                    <div
                                      key={modelId}
                                      data-testid={`provider-model-row-${prov.id}-${modelId}`}
                                      className={`flex flex-col gap-1 rounded-lg border px-2 py-1.5 transition-colors ${
                                        isDef
                                          ? 'border-sky-500/50 bg-sky-500/[0.08] dark:border-sky-400/40 dark:bg-sky-500/15'
                                          : 'border-slate-200/80 bg-white/90 dark:border-slate-800/80 dark:bg-slate-900/75'
                                      }`}
                                    >
                                      {/* Line 1: Model ID + status badges */}
                                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCtxOverrideModelByProv((prev) => ({
                                              ...prev,
                                              [prov.id]: modelId,
                                            }))
                                          }
                                          title={`${modelId} (нажмите чтобы настроить лимит контекста)`}
                                          className="min-w-0 flex-1 truncate text-left font-mono text-[0.6875rem] font-medium leading-tight text-slate-900 hover:underline dark:text-slate-100"
                                        >
                                          {modelId}
                                        </button>
                                        <div className="flex shrink-0 items-center gap-1">
                                          {isDef && (
                                            <span className="rounded bg-sky-500/15 px-1 py-0.5 text-[0.5625rem] font-semibold leading-none text-sky-700 dark:text-sky-300">
                                              По умолч.
                                            </span>
                                          )}
                                          {isStt ? (
                                            <span className="rounded bg-teal-500/15 px-1 py-0.5 text-[0.5625rem] font-semibold leading-none text-teal-700 dark:text-teal-300">
                                              STT
                                            </span>
                                          ) : sttOnly ? (
                                            <span className="rounded bg-slate-200/75 px-1 py-0.5 text-[0.5625rem] font-medium leading-none text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                              STT-only
                                            </span>
                                          ) : null}
                                          {isOcr ? (
                                            <span className="rounded bg-violet-500/15 px-1 py-0.5 text-[0.5625rem] font-semibold leading-none text-violet-700 dark:text-violet-300">
                                              OCR
                                            </span>
                                          ) : ocrOnly ? (
                                            <span className="rounded bg-slate-200/75 px-1 py-0.5 text-[0.5625rem] font-medium leading-none text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                              OCR-only
                                            </span>
                                          ) : null}
                                          {typeof ctxOvr === 'number' && (
                                            <span className="rounded bg-sky-500/15 px-1 py-0.5 font-mono text-[0.5625rem] leading-none text-sky-700 dark:text-sky-300">
                                              {Math.round(ctxOvr / 1000)}k
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      {/* Line 2: All role & modality quick actions + reasoning effort on a single compact row */}
                                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                                        <div className="flex min-w-0 items-center gap-0.5">
                                          <button
                                            type="button"
                                            onClick={() => onToggleFavoriteModel?.(prov.id, modelId)}
                                            data-testid={`provider-model-fav-${prov.id}-${modelId}`}
                                            aria-label={
                                              fav
                                                ? `Убрать ${modelId} из избранного`
                                                : `Добавить ${modelId} в избранное`
                                            }
                                            title={fav ? 'Убрать из избранного' : 'Добавить в избранное'}
                                            className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-slate-800"
                                          >
                                            <Star
                                              className={`h-3 w-3 ${
                                                fav ? 'fill-amber-400 text-amber-400' : ''
                                              }`}
                                            />
                                          </button>
                                          {!specializedOnly && (
                                            <button
                                              type="button"
                                              onClick={() => onToggleDefaultModel?.(prov.id, modelId)}
                                              data-testid={`provider-model-default-${prov.id}-${modelId}`}
                                              aria-label={
                                                isDef
                                                  ? `Снять ${modelId} с модели по умолчанию`
                                                  : `Сделать ${modelId} моделью по умолчанию`
                                              }
                                              title={
                                                isDef
                                                  ? 'Модель по умолчанию на этом устройстве (нажмите чтобы сбросить)'
                                                  : 'Сделать моделью по умолчанию на этом устройстве'
                                              }
                                              className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded transition-colors ${
                                                isDef
                                                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                                  : 'text-slate-400 hover:bg-slate-100 hover:text-sky-500 dark:hover:bg-slate-800'
                                              }`}
                                            >
                                              <Pin
                                                className={`h-3 w-3 ${
                                                  isDef ? 'fill-sky-500/30 text-sky-600 dark:text-sky-400' : ''
                                                }`}
                                              />
                                            </button>
                                          )}
                                          {onToggleDefaultSttModel && (
                                            <button
                                              type="button"
                                              onClick={() => onToggleDefaultSttModel(prov.id, modelId)}
                                              data-testid={`provider-model-stt-${prov.id}-${modelId}`}
                                              aria-pressed={isStt}
                                              aria-label={
                                                isStt
                                                  ? `Снять ${modelId} как модель распознавания речи (STT)`
                                                  : `Сделать ${modelId} моделью распознавания речи (STT) по умолчанию`
                                              }
                                              title={
                                                isStt
                                                  ? 'Модель распознавания речи (STT) по умолчанию на этом устройстве (нажмите чтобы сбросить)'
                                                  : 'Сделать моделью распознавания речи (STT / Whisper) по умолчанию на этом устройстве'
                                              }
                                              className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded transition-colors ${
                                                isStt
                                                  ? 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
                                                  : 'text-slate-400 hover:bg-slate-100 hover:text-teal-500 dark:hover:bg-slate-800'
                                              }`}
                                            >
                                              <AudioLines className="h-3 w-3" />
                                            </button>
                                          )}
                                          {onToggleDefaultOcrModel && (
                                            <button
                                              type="button"
                                              onClick={() => onToggleDefaultOcrModel(prov.id, modelId)}
                                              data-testid={`provider-model-ocr-${prov.id}-${modelId}`}
                                              aria-pressed={isOcr}
                                              aria-label={
                                                isOcr
                                                  ? `Снять ${modelId} как OCR-модель`
                                                  : `Сделать ${modelId} OCR-моделью по умолчанию`
                                              }
                                              title={
                                                isOcr
                                                  ? 'OCR-модель по умолчанию на этом устройстве (нажмите чтобы сбросить)'
                                                  : 'Сделать OCR-моделью по умолчанию на этом устройстве'
                                              }
                                              className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded transition-colors ${
                                                isOcr
                                                  ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400'
                                                  : 'text-slate-400 hover:bg-slate-100 hover:text-violet-500 dark:hover:bg-slate-800'
                                              }`}
                                            >
                                              <ScanText className="h-3 w-3" />
                                            </button>
                                          )}
                                          {onUpdateModelModalityOverride && (
                                            <>
                                              <span
                                                aria-hidden="true"
                                                className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-200 dark:bg-slate-700/80"
                                              />
                                              <div
                                                role="group"
                                                aria-label={`Модальности модели ${modelId}`}
                                                className="flex shrink-0 items-center gap-0.5"
                                              >
                                                {(
                                                  [
                                                    { mod: 'vision', icon: ImageIcon },
                                                    { mod: 'audio', icon: Mic },
                                                    { mod: 'video', icon: Film },
                                                    { mod: 'pdf', icon: FileText },
                                                  ] as Array<{ mod: ModelModality; icon: typeof Mic }>
                                                ).map(({ mod, icon: Icon }) => {
                                                  const manualVal = modOvr?.[mod];
                                                  const enabled = resolvedMod[mod];
                                                  const src = resolvedMod.sources[mod];
                                                  const nextVal: boolean | null =
                                                    manualVal === undefined
                                                      ? true
                                                      : manualVal === true
                                                        ? false
                                                        : null;
                                                  const stateText =
                                                    manualVal === true
                                                      ? 'вручную: ВКЛ'
                                                      : manualVal === false
                                                        ? 'вручную: ВЫКЛ'
                                                        : src === 'auto'
                                                          ? enabled
                                                            ? 'авто: ВКЛ'
                                                            : 'авто: ВЫКЛ'
                                                          : 'авто: неизвестно';
                                                  return (
                                                    <button
                                                      key={mod}
                                                      type="button"
                                                      data-testid={`provider-model-modality-${prov.id}-${modelId}-${mod}`}
                                                      aria-pressed={enabled}
                                                      aria-label={`${MODEL_MODALITY_LABELS[mod]} для ${modelId}: ${stateText}`}
                                                      title={`${MODEL_MODALITY_LABELS[mod]} (${stateText}) — клик: авто → вкл → выкл`}
                                                      onClick={() =>
                                                        onUpdateModelModalityOverride(
                                                          prov.id,
                                                          modelId,
                                                          mod,
                                                          nextVal,
                                                        )
                                                      }
                                                      className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded border transition-colors ${
                                                        manualVal === true
                                                          ? 'border-teal-500/70 bg-teal-500/20 text-teal-800 dark:border-teal-400/60 dark:text-teal-200'
                                                          : manualVal === false
                                                            ? 'border-rose-400/50 bg-rose-500/10 text-rose-500/80 line-through dark:border-rose-500/40 dark:text-rose-300/70'
                                                            : enabled
                                                              ? 'border-sky-400/45 bg-sky-500/10 text-sky-700 dark:border-sky-500/40 dark:text-sky-300'
                                                              : 'border-slate-200/80 bg-transparent text-slate-400/70 hover:text-slate-600 dark:border-slate-800 dark:text-slate-500/70 dark:hover:text-slate-300'
                                                      }`}
                                                    >
                                                      <Icon className="h-3 w-3" />
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            </>
                                          )}
                                        </div>

                                        {onUpdateModelReasoningOverride && !specializedOnly && (
                                          <AnimatedSelect
                                            size="xs"
                                            align="right"
                                            value={forcedEffort}
                                            testId={`provider-model-reasoning-${prov.id}-${modelId}`}
                                            ariaLabel={`Форсированный уровень рассуждения для ${modelId}`}
                                            title="Форсированный уровень рассуждения (reasoning_effort) для этой модели"
                                            searchPlaceholder="Уровень рассуждения…"
                                            className="shrink-0 w-[118px]"
                                            options={[
                                              { value: '', label: 'Рассужд.: авто' },
                                              { value: 'none', label: 'Выкл (none)' },
                                              { value: 'minimal', label: 'Мин (minimal)' },
                                              { value: 'low', label: 'Низкий (low)' },
                                              { value: 'medium', label: 'Средний (med)' },
                                              { value: 'high', label: 'Высокий (high)' },
                                              { value: 'xhigh', label: 'Макс (xhigh)' },
                                            ]}
                                            onChange={(val) => {
                                              onUpdateModelReasoningOverride(
                                                prov.id,
                                                modelId,
                                                val ? (val as ReasoningEffort) : null,
                                              );
                                            }}
                                          />
                                        )}
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[0.6875rem] dark:border-slate-800/80">
                        <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={prov.allowParallel}
                            onChange={(e) =>
                              onUpdateProvider(prov.id, {
                                allowParallel: e.target.checked,
                                maxConcurrent: e.target.checked
                                  ? Math.max(2, prov.maxConcurrent)
                                  : 1,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 accent-sky-600"
                          />
                          Параллельные запросы
                        </label>

                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-500 dark:text-slate-400">Слоты:</span>
                          <input
                            type="number"
                            min={1}
                            max={16}
                            disabled={!prov.allowParallel}
                            value={prov.allowParallel ? prov.maxConcurrent : 1}
                            onChange={(e) =>
                              onUpdateProvider(prov.id, {
                                maxConcurrent: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                              })
                            }
                            className="w-12 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-[0.6875rem] tabular-nums disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                  </div>
                </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newProvName.trim() || !newProvUrl.trim()) return;
                  const cleanUrl = newProvUrl.trim().replace(/\/+$/, '');
                  const isOnline = !/127\.0\.0\.1|localhost|192\.168\.|10\.|\.local/i.test(cleanUrl);
                  const primaryModel = newProvModel.trim() || 'default-model';
                  const models = Array.from(new Set([primaryModel, ...newProvModelsList]));
                  onAddCustomProvider(
                    {
                      id: `custom-${Date.now()}`,
                      name: newProvName.trim(),
                      baseUrl: cleanUrl,
                      isOnline,
                      allowParallel: true,
                      maxConcurrent: isOnline ? 3 : 4,
                      models,
                      favoriteModels: [],
                      contextLength: newProvCtx || 32768,
                      reasoningEfforts: newProvEfforts,
                      status: 'ok',
                      timeoutSec: 300,
                      protocol: newProvProtocol,
                      authHeader: newProvAuthHeader,
                    },
                    newProvKey.trim() || undefined,
                  );
                  setNewProvName('');
                  setNewProvKey('');
                  setNewProvModelsList([]);
                  setNewProvProtocol('auto');
                  setNewProvAuthHeader('auto');
                  setNewProvNote('');
                }}
                className="space-y-3 rounded-xl border border-dashed border-slate-300 p-3.5 dark:border-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Добавить провайдера (быстрые адреса)
                  </div>
                  <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setSelectedPresetGroup('online')}
                      className={`rounded px-2 py-0.5 text-[0.6875rem] font-medium ${
                        selectedPresetGroup === 'online'
                          ? 'mwai-accent-soft border'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Онлайн
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPresetGroup('local')}
                      className={`rounded px-2 py-0.5 text-[0.6875rem] font-medium ${
                        selectedPresetGroup === 'local'
                          ? 'mwai-accent-soft border'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Локальные
                    </button>
                  </div>
                </div>

                <div
                  data-testid="provider-presets-grid"
                  className="flex flex-wrap gap-1.5"
                >
                  {PROVIDER_PRESETS.filter((p) =>
                    selectedPresetGroup === 'online' ? p.isOnline : !p.isOnline,
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`provider-preset-btn-${preset.id}`}
                      onClick={() => applyPresetToNewForm(preset)}
                      title={preset.baseUrl}
                      className={`rounded-md border px-2 py-1 text-[0.6875rem] font-medium transition-colors ${
                        newProvUrl === preset.baseUrl && newProvName === preset.name
                          ? 'mwai-accent-soft'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {newProvNote && (
                  <p className="text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                    {newProvNote}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newProvName}
                    onChange={(e) => setNewProvName(e.target.value)}
                    placeholder="Название (напр. Google Gemini)"
                    aria-label="Название нового провайдера"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={newProvModel}
                    onChange={(e) => setNewProvModel(e.target.value)}
                    placeholder="ID модели"
                    aria-label="ID модели нового провайдера"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newProvUrl}
                    onChange={(e) => setNewProvUrl(e.target.value)}
                    placeholder="https://generativelanguage.googleapis.com/v1beta/openai"
                    aria-label="Base URL нового провайдера"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="password"
                    value={newProvKey}
                    onChange={(e) => setNewProvKey(e.target.value)}
                    placeholder={newProvKeyHint}
                    aria-label="API-ключ нового провайдера"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                      Протокол API
                    </span>
                    <AnimatedSelect<ProviderProtocolId>
                      value={newProvProtocol}
                      testId="new-provider-protocol-select"
                      ariaLabel="Протокол API нового провайдера"
                      searchable={false}
                      size="xs"
                      className="w-full"
                      options={PROVIDER_PROTOCOL_OPTIONS}
                      onChange={setNewProvProtocol}
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                      Заголовок ключа
                    </span>
                    <AnimatedSelect<ProviderAuthHeader>
                      value={newProvAuthHeader}
                      testId="new-provider-auth-select"
                      ariaLabel="Заголовок авторизации нового провайдера"
                      searchable={false}
                      size="xs"
                      className="w-full"
                      options={PROVIDER_AUTH_HEADER_OPTIONS}
                      onChange={setNewProvAuthHeader}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem]">
                  <span className="text-slate-600 dark:text-slate-400">
                    Окно контекста (n_ctx):
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CONTEXT_WINDOW_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setNewProvCtx(preset.value)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[0.625rem] font-medium ${
                          newProvCtx === preset.value
                            ? 'mwai-accent-soft'
                            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1024}
                      max={2097152}
                      step={1024}
                      value={newProvCtx}
                      onChange={(e) =>
                        setNewProvCtx(Math.max(1024, Math.min(2097152, Number(e.target.value) || 32768)))
                      }
                      aria-label="Окно контекста нового провайдера"
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Добавить провайдера
                </button>
              </form>
            </div>
          )}

          {section === 'prompts_memory' && (
            <PromptMemoryPanel
              promptTemplates={settings.promptTemplates}
              autoSelfLearn={settings.autoSelfLearn ?? true}
              selfLearningRules={selfLearningRules}
              activeProjectId={activeProject?.id}
              activeProjectName={activeProject?.name}
              onUpdatePromptTemplates={(promptTemplates) =>
                onUpdateSettings({ promptTemplates })
              }
              onToggleAutoSelfLearn={(autoSelfLearn) =>
                onUpdateSettings({ autoSelfLearn })
              }
              onAddRule={onAddSelfLearningRule}
              onUpdateRule={onUpdateSelfLearningRule}
              onDeleteRule={onDeleteSelfLearningRule}
              mcpServers={mcpServers}
              mcpProbes={mcpProbes}
              onToggleMcpAutoLearn={onToggleMcpAutoLearn}
              onAddMcpRule={onAddMcpRule}
              onUpdateMcpRule={onUpdateMcpRule}
              onDeleteMcpRule={onDeleteMcpRule}
              resetKey={section}
            />
          )}

          {section === 'search_mcp' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
              {/* Built-in Tools & Skills + MCP Servers */}
              <div className="space-y-4">
                <div
                  data-testid="builtin-tools-settings-card"
                  className="space-y-2.5 rounded-xl border border-slate-200 bg-white/75 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                        Встроенные инструменты и навыки агента
                      </h3>
                      <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                        Управляют тем, какие встроенные возможности передаются моделям в системный промпт.
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[0.65625rem] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {builtinToolsSummary.active}/{builtinToolsSummary.total} акт.
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                      <input
                        type="checkbox"
                        data-testid="settings-web-search-toggle"
                        checked={Boolean(settings.webSearchEnabled)}
                        onChange={(e) => onUpdateSettings({ webSearchEnabled: e.target.checked })}
                        className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
                      />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Веб-поиск (web_search)
                        </div>
                        <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          Позволяет чату и агенту искать актуальную документацию и факты в интернете (также переключается в строке ввода).
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                      <input
                        type="checkbox"
                        data-testid="office-document-tools-toggle"
                        checked={settings.officeDocumentToolsEnabled !== false}
                        onChange={(e) =>
                          onUpdateSettings({ officeDocumentToolsEnabled: e.target.checked })
                        }
                        className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
                      />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          PDF и офисные документы (DOCX, XLSX, PPTX, PDF, ODT/ODS/ODP, RTF, EPUB)
                        </div>
                        <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          Чтение и генерация офисных файлов даже на локальных текстовых моделях. Парсеры подгружаются лениво; выключение убирает инструменты из промпта.
                        </div>
                      </div>
                    </label>

                    {(() => {
                      const activeShellMode = resolveLocalShellToolMode(settings);
                      const shellModeOptions: Array<{
                        value: 'off' | 'ask' | 'auto';
                        label: string;
                      }> = [
                        { value: 'off', label: 'Отключено' },
                        { value: 'ask', label: 'С подтверждением' },
                        { value: 'auto', label: 'Автоматически' },
                      ];
                      const shellModeDesc =
                        activeShellMode === 'off'
                          ? 'Агент не запускает команды (даже если нет GitHub Actions): максимально пишет код и идёт по плану, а все нужные тесты, сборки и команды с пояснениями выносит в итоговый отчёт.'
                          : activeShellMode === 'ask'
                            ? 'Каждая shell-команда предлагается вам на подтверждение перед запуском (запреты проекта сохраняются).'
                            : 'Безопасные команды внутри проекта выполняются автоматически (опасные операции и запреты проекта всегда защищены).';
                      return (
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                          <div className="flex flex-col gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Команды shell агента (project_run_command)
                              </div>
                              <div className="mt-0.5 text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
                                {shellModeDesc} Ручной PTY-терминал, ваши /-команды и команды-инструменты («Всегда») доступны всегда.
                              </div>
                            </div>
                            <div
                              data-testid="local-shell-mode-group"
                              role="radiogroup"
                              aria-label="Режим команд shell агента"
                              className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-slate-300/80 bg-white/80 p-0.5 dark:border-slate-700/80 dark:bg-slate-900/70"
                            >
                              {shellModeOptions.map((opt) => {
                                const selected = activeShellMode === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    data-testid={`local-shell-mode-${opt.value}`}
                                    onClick={() =>
                                      onUpdateSettings({
                                        localShellToolMode: opt.value,
                                        allowLocalShellTool: opt.value !== 'off',
                                      })
                                    }
                                    className={`rounded-md px-2 py-1 text-[0.6875rem] font-medium whitespace-nowrap transition-colors ${
                                      selected
                                        ? opt.value === 'off'
                                          ? 'bg-slate-800 text-white shadow-sm dark:bg-slate-200 dark:text-slate-900'
                                          : opt.value === 'ask'
                                            ? 'bg-amber-600 text-white shadow-sm dark:bg-amber-500 dark:text-slate-950'
                                            : 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                                        : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                      <input
                        type="checkbox"
                        data-testid="allow-recursive-dir-delete-toggle"
                        checked={Boolean(settings.allowRecursiveDirDelete)}
                        onChange={(e) => onUpdateSettings({ allowRecursiveDirDelete: e.target.checked })}
                        className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
                      />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Рекурсивное удаление непустых папок (project_delete_directory)
                        </div>
                        <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          По умолчанию агент может удалять только пустые каталоги внутри проекта. Включите, если нужно разрешить удаление непустых папок (корень проекта и .git всегда защищены).
                        </div>
                      </div>
                    </label>
                  </div>

                  {/* Collapsible catalog of all built-in tools (collapsed by default) */}
                  <div className="rounded-lg border border-slate-200/90 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/35">
                    <button
                      type="button"
                      data-testid="builtin-tools-catalog-toggle"
                      aria-expanded={builtinToolsOpen}
                      onClick={() => setBuiltinToolsOpen((v) => !v)}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/50 rounded-lg"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {builtinToolsOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Список встроенных инструментов mwai
                        </span>
                      </div>
                      <span className="shrink-0 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        {builtinToolsOpen ? 'Свернуть' : `Показать (${builtinToolsGroups.length} групп)`}
                      </span>
                    </button>

                    {builtinToolsOpen && (
                      <div
                        data-testid="builtin-tools-catalog-body"
                        className="space-y-2.5 border-t border-slate-200/80 p-2.5 dark:border-slate-800"
                      >
                        {builtinToolsGroups.map((group) => (
                          <div key={group.id} className="space-y-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-1">
                              <span className="text-[0.6875rem] font-semibold text-slate-800 dark:text-slate-200">
                                {group.title}
                              </span>
                              <span className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                                {group.summary}
                              </span>
                            </div>
                            <div className="divide-y divide-slate-200/60 rounded-md border border-slate-200/80 bg-white/80 dark:divide-slate-800/80 dark:border-slate-800 dark:bg-slate-900/70">
                              {group.tools.map((tool) => (
                                <div key={tool.name} className="px-2 py-1.5 space-y-0.5">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <code className="break-all font-mono text-[0.65625rem] font-semibold text-sky-700 dark:text-sky-300">
                                      {tool.name}
                                    </code>
                                    <span
                                      className={`shrink-0 rounded px-1.5 py-0.5 text-[0.59375rem] font-medium ${
                                        tool.availability === 'enabled'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : tool.availability === 'policy'
                                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                            : 'bg-slate-200/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                      }`}
                                    >
                                      {tool.availability === 'enabled'
                                        ? 'активен'
                                        : tool.availability === 'policy'
                                          ? tool.availabilityHint || 'по политике'
                                          : tool.availabilityHint || 'выкл'}
                                    </span>
                                  </div>
                                  <div className="text-[0.65625rem] leading-snug text-slate-600 dark:text-slate-400">
                                    {tool.description}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                      MCP-серверы (HTTP/SSE и локальный stdio в Rust)
                    </h3>
                    <span className="font-mono text-[0.65625rem] text-slate-500">
                      {mcpServers.filter((m) => m.enabled).length}/{mcpServers.length} вкл.
                    </span>
                  </div>

                {mcpServers.map((mcp) => {
                  const probe = mcpProbes[mcp.id];
                  const isProbing = probingMcpId === mcp.id;
                  const exampleInfo = getMcpExampleInfo(mcp);
                  const isEditing = editingMcpId === mcp.id;
                  return (
                    <div
                      key={mcp.id}
                      data-testid={`mcp-card-${mcp.id}`}
                      className="space-y-2 rounded-xl border border-slate-200 bg-white/75 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      {isEditing ? (
                        <form
                          data-testid={`mcp-edit-form-${mcp.id}`}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const err = validateMcpServerDraft({
                              name: editMcpName,
                              transport: editMcpTransport,
                              target: editMcpTarget,
                            });
                            if (err) {
                              setEditMcpError(err);
                              return;
                            }
                            onUpdateMcp(mcp.id, {
                              name: editMcpName.trim(),
                              transport: editMcpTransport,
                              target: editMcpTarget.trim(),
                              authToken: editMcpToken.trim() || undefined,
                              learnedNotes: editMcpNotes.trim() || undefined,
                            });
                            setEditingMcpId(null);
                            setEditMcpError(null);
                          }}
                          className="space-y-2"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              value={editMcpName}
                              onChange={(e) => setEditMcpName(e.target.value)}
                              placeholder="Название MCP-сервера"
                              aria-label="Редактировать название MCP"
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-950"
                            />
                            <AnimatedSelect<'http_sse' | 'stdio'>
                              value={editMcpTransport}
                              onChange={setEditMcpTransport}
                              ariaLabel="Редактировать транспорт MCP"
                              size="sm"
                              options={[
                                { value: 'http_sse', label: 'HTTP / SSE' },
                                ...(isDesktop ? [{ value: 'stdio' as const, label: 'stdio (ПК)' }] : []),
                              ]}
                            />
                          </div>
                          <AutoGrowTextarea
                            minRows={1}
                            maxHeightPx={140}
                            value={editMcpTarget}
                            onChange={(e) => setEditMcpTarget(e.target.value)}
                            placeholder={
                              editMcpTransport === 'http_sse'
                                ? 'http://127.0.0.1:8090/mcp'
                                : 'npx -y @modelcontextprotocol/server-filesystem .'
                            }
                            aria-label="Редактировать адрес или команду MCP"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                          {editMcpTransport === 'http_sse' && (
                            <div className="relative">
                              <input
                                type={showEditMcpToken ? 'text' : 'password'}
                                value={editMcpToken}
                                onChange={(e) => setEditMcpToken(e.target.value)}
                                placeholder="Bearer-токен авторизации (опционально)"
                                aria-label="Токен авторизации MCP"
                                autoComplete="off"
                                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-2.5 pr-9 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => setShowEditMcpToken((v) => !v)}
                                aria-label={showEditMcpToken ? 'Скрыть токен' : 'Показать токен'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              >
                                {showEditMcpToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          )}
                          <AutoGrowTextarea
                            minRows={1}
                            maxHeightPx={160}
                            value={editMcpNotes}
                            onChange={(e) => setEditMcpNotes(e.target.value)}
                            placeholder="Краткое базовое описание (опционально — подробные правила настраиваются в «Правила и дообучение»)"
                            aria-label="Редактировать базовое описание MCP"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                          {editMcpError && (
                            <div className="text-[0.6875rem] text-rose-600 dark:text-rose-400">{editMcpError}</div>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              data-testid={`mcp-edit-save-${mcp.id}`}
                              className="rounded-lg mwai-accent-btn px-3 py-1 text-xs font-semibold"
                            >
                              Сохранить
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMcpId(null);
                                setEditMcpError(null);
                              }}
                              className="rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Отмена
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {mcp.name}
                                  </span>
                                  <span className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[0.625rem] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                                    {mcp.transport === 'http_sse' ? 'HTTP/SSE' : 'stdio'}
                                  </span>
                                  {mcp.authToken?.trim() && (
                                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-sky-700 dark:text-sky-300">
                                      Bearer
                                    </span>
                                  )}
                                  {exampleInfo && (
                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-800 dark:text-amber-300">
                                      пример (не встроен)
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  data-testid={`mcp-rules-toggle-${mcp.id}`}
                                  onClick={() =>
                                    setExpandedMcpRulesId((prev) => (prev === mcp.id ? null : mcp.id))
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[0.6875rem] font-medium whitespace-nowrap transition-colors ${
                                    expandedMcpRulesId === mcp.id
                                      ? 'mwai-accent-soft'
                                      : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  Правила ({(mcp.rules ?? []).length})
                                </button>
                                <button
                                  type="button"
                                  disabled={isProbing}
                                  onClick={async () => {
                                    setProbingMcpId(mcp.id);
                                    try {
                                      await onProbeMcp(mcp.id);
                                    } finally {
                                      setProbingMcpId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  <RefreshCw className={`h-3 w-3 ${isProbing ? 'animate-spin' : ''}`} />
                                  Проверить
                                </button>
                                <button
                                  type="button"
                                  data-testid={`mcp-edit-btn-${mcp.id}`}
                                  aria-label={`Редактировать MCP ${mcp.name}`}
                                  title="Редактировать"
                                  onClick={() => startEditMcp(mcp)}
                                  className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <input
                                  type="checkbox"
                                  checked={mcp.enabled}
                                  onChange={() => onToggleMcp(mcp.id)}
                                  aria-label={`Включить MCP ${mcp.name}`}
                                  className="h-4 w-4 mwai-accent-checkbox"
                                />
                                <button
                                  type="button"
                                  aria-label={`Удалить MCP ${mcp.name}`}
                                  onClick={() => onDeleteMcp(mcp.id)}
                                  className="rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400" title={mcp.target}>
                              {mcp.target}
                            </div>
                            {mcp.learnedNotes && (!exampleInfo || !mcp.learnedNotes.trim().startsWith('Пример ')) && (
                              <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
                                {mcp.learnedNotes}
                              </div>
                            )}
                            {exampleInfo && (
                              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[0.65625rem] leading-relaxed text-amber-900 dark:text-amber-200">
                                <div className="font-medium">{exampleInfo.purpose}</div>
                                <div className="opacity-90">{exampleInfo.requirement}</div>
                              </div>
                            )}
                          </div>

                          {expandedMcpRulesId === mcp.id && (
                            <McpRulesEditor
                              server={mcp}
                              tools={probe?.tools ?? []}
                              onToggleAutoLearn={onToggleMcpAutoLearn}
                              onAddRule={onAddMcpRule}
                              onUpdateRule={onUpdateMcpRule}
                              onDeleteRule={onDeleteMcpRule}
                              compact
                            />
                          )}

                          {probe && (
                            <div
                              className={`rounded-lg px-2.5 py-2 text-[0.6875rem] ${
                                probe.ok
                                  ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {probe.ok ? (
                                <div className="space-y-1">
                                  <div className="font-semibold">
                                    Подключено ({probe.server_name || mcp.name}
                                    {probe.protocol_version ? ` · v${probe.protocol_version}` : ''}) — инструментов: {probe.tools.length}
                                  </div>
                                  <McpToolsInspector
                                    serverId={mcp.id}
                                    serverName={probe.server_name || mcp.name}
                                    tools={probe.tools}
                                  />
                                </div>
                              ) : (
                                <div>Ошибка проверки: {probe.error || 'сервер недоступен'}</div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}

                {/* Add MCP Server Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const err = validateMcpServerDraft({
                      name: newMcpName,
                      transport: newMcpTransport,
                      target: newMcpTarget,
                    });
                    if (err) {
                      setNewMcpError(err);
                      return;
                    }
                    setNewMcpError(null);
                    onAddMcp({
                      id: `mcp-${Date.now()}`,
                      name: newMcpName.trim(),
                      transport: newMcpTransport,
                      target: newMcpTarget.trim(),
                      enabled: true,
                      authToken: newMcpToken.trim() || undefined,
                      learnedNotes: newMcpNotes.trim() || undefined,
                    });
                    setNewMcpName('');
                    setNewMcpToken('');
                    setShowNewMcpToken(false);
                    setNewMcpNotes('');
                  }}
                  className="space-y-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700"
                >
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Добавить MCP-сервер
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newMcpName}
                      onChange={(e) => setNewMcpName(e.target.value)}
                      placeholder="Название (напр. Docs MCP)"
                      aria-label="Название MCP-сервера"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <AnimatedSelect<'http_sse' | 'stdio'>
                      value={newMcpTransport}
                      onChange={(next) => {
                        setNewMcpTransport(next);
                        setNewMcpTarget(
                          next === 'http_sse'
                            ? 'http://127.0.0.1:8090/mcp'
                            : 'npx -y @modelcontextprotocol/server-filesystem .',
                        );
                      }}
                      ariaLabel="Транспорт MCP"
                      size="sm"
                      options={[
                        { value: 'http_sse', label: 'HTTP / SSE' },
                        ...(isDesktop ? [{ value: 'stdio' as const, label: 'stdio (ПК)' }] : []),
                      ]}
                    />
                  </div>
                  <AutoGrowTextarea
                    minRows={1}
                    maxHeightPx={140}
                    value={newMcpTarget}
                    onChange={(e) => setNewMcpTarget(e.target.value)}
                    placeholder={
                      newMcpTransport === 'http_sse'
                        ? 'http://127.0.0.1:8090/mcp'
                        : 'npx -y @modelcontextprotocol/server-filesystem .'
                    }
                    aria-label="Адрес или команда MCP"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  {newMcpTransport === 'http_sse' && (
                    <div className="relative">
                      <input
                        type={showNewMcpToken ? 'text' : 'password'}
                        value={newMcpToken}
                        onChange={(e) => setNewMcpToken(e.target.value)}
                        placeholder="Bearer-токен авторизации (опционально)"
                        aria-label="Bearer-токен нового MCP"
                        data-testid="new-mcp-token-input"
                        autoComplete="off"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-2.5 pr-9 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewMcpToken((v) => !v)}
                        aria-label={showNewMcpToken ? 'Скрыть токен' : 'Показать токен'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showNewMcpToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  )}
                  <AutoGrowTextarea
                    minRows={1}
                    maxHeightPx={160}
                    value={newMcpNotes}
                    onChange={(e) => setNewMcpNotes(e.target.value)}
                    placeholder="Подсказка агенту (опционально)"
                    aria-label="Заметка для MCP"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  {newMcpError && (
                    <div className="text-[0.6875rem] text-rose-600 dark:text-rose-400">{newMcpError}</div>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Добавить MCP
                  </button>
                </form>
                </div>
              </div>

              {/* Slash Commands & Shell Scripts */}
              <div className="space-y-2.5">
                <div>
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                    Слэш-команды и shell-скрипты ({slashCommands.length})
                  </h3>
                  <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Быстрые /команды для ленты, PTY-панели проекта и запуска агентом.
                  </p>
                </div>
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white/75 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
                  {slashCommands.map((cmd) => {
                    const isEditingCmd = editingCmdKey === cmd.command;
                    return (
                      <div key={cmd.command} className="px-3 py-2 text-xs">
                        {isEditingCmd ? (
                          <form
                            data-testid={`cmd-edit-form-${cmd.command.replace('/', '')}`}
                            onSubmit={(e) => {
                              e.preventDefault();
                              const rawScript = editCmdScript.trim();
                              const resolvedScript =
                                editCmdKind === 'shell'
                                  ? rawScript
                                    ? `sh:${rawScript.replace(/^(?:sh|shell|cmd):/i, '').trim()}`
                                    : ''
                                  : rawScript;
                              const err = validateSlashCommandDraft(
                                {
                                  command: editCmdName,
                                  description: editCmdDesc,
                                  script: resolvedScript,
                                },
                                slashCommands,
                                cmd.command,
                              );
                              if (err) {
                                setEditCmdError(err);
                                return;
                              }
                              const normalized = normalizeSlashCommandName(editCmdName);
                              onUpdateSlashCommand(cmd.command, {
                                command: normalized,
                                description:
                                  editCmdDesc.trim() ||
                                  (editCmdKind === 'shell' ? 'Shell-команда' : 'Пользовательская команда'),
                                category: 'custom',
                                runOnStartup: editCmdStartup,
                                agentAvailable: editCmdAgentAccess !== 'off',
                                agentAccessMode: editCmdAgentAccess,
                                executionMode:
                                  editCmdKind === 'shell' ? editCmdExecutionMode : 'background',
                                script: resolvedScript,
                              });
                              setEditingCmdKey(null);
                              setEditCmdError(null);
                            }}
                            className="space-y-2"
                          >
                            <div className="flex items-center gap-0.5 self-start rounded-lg bg-slate-200/80 p-0.5 w-fit dark:bg-slate-900">
                              <button
                                type="button"
                                onClick={() => setEditCmdKind('shell')}
                                className={`rounded-md px-2 py-0.5 text-[0.65625rem] font-medium ${
                                  editCmdKind === 'shell'
                                    ? 'mwai-accent-soft shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                Shell
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditCmdKind('prompt')}
                                className={`rounded-md px-2 py-0.5 text-[0.65625rem] font-medium ${
                                  editCmdKind === 'prompt'
                                    ? 'mwai-accent-soft shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                Промпт
                              </button>
                            </div>
                            <div className="flex flex-col gap-2">
                              <input
                                type="text"
                                value={editCmdName}
                                onChange={(e) => setEditCmdName(e.target.value)}
                                aria-label="Редактировать имя команды"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                              <AutoGrowTextarea
                                minRows={1}
                                maxHeightPx={120}
                                value={editCmdDesc}
                                onChange={(e) => setEditCmdDesc(e.target.value)}
                                aria-label="Редактировать описание команды"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </div>
                            <AutoGrowTextarea
                              minRows={2}
                              maxHeightPx={240}
                              value={editCmdScript}
                              onChange={(e) => setEditCmdScript(e.target.value)}
                              aria-label="Редактировать скрипт или шаблон"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                            <div className="flex flex-wrap items-center gap-3 text-[0.6875rem] text-slate-700 dark:text-slate-300">
                              <label className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={editCmdStartup}
                                  onChange={(e) => setEditCmdStartup(e.target.checked)}
                                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                                />
                                Автозапуск
                              </label>
                              <div className="w-56">
                                <AnimatedSelect<SlashCommandAgentAccess>
                                  value={editCmdAgentAccess}
                                  onChange={setEditCmdAgentAccess}
                                  ariaLabel="Доступ агента к команде"
                                  size="sm"
                                  options={[
                                    { value: 'always', label: 'Агент: всегда (как инструмент)' },
                                    { value: 'ask', label: 'Агент: с разрешения (как shell)' },
                                    { value: 'off', label: 'Агент: только вручную' },
                                  ]}
                                />
                              </div>
                              {editCmdKind === 'shell' && (
                                <div className="w-48">
                                  <AnimatedSelect<SlashCommandExecutionMode>
                                    value={editCmdExecutionMode}
                                    onChange={setEditCmdExecutionMode}
                                    ariaLabel="Режим выполнения команды"
                                    size="sm"
                                    options={[
                                      { value: 'background', label: 'В фоне (PTY + ответ в чате)' },
                                      { value: 'terminal', label: 'В терминале (отдельное окно + PTY)' },
                                    ]}
                                  />
                                </div>
                              )}
                            </div>
                            {editCmdError && (
                              <div className="text-[0.6875rem] text-rose-600 dark:text-rose-400">
                                {editCmdError}
                              </div>
                            )}
                            <div className="flex items-center gap-2">
                              <button
                                type="submit"
                                className="rounded-lg mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold"
                              >
                                Сохранить
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCmdKey(null);
                                  setEditCmdError(null);
                                }}
                                className="rounded-lg border border-slate-300 px-2.5 py-1 text-[0.6875rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                Отмена
                              </button>
                            </div>
                          </form>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                                  {cmd.command}
                                </span>
                                {cmd.category === 'custom' && (
                                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-emerald-700 dark:text-emerald-300">
                                    пользовательская
                                  </span>
                                )}
                                {cmd.category === 'custom' &&
                                  (() => {
                                    const access = resolveSlashCommandAgentAccess(cmd);
                                    if (access === 'always') {
                                      return (
                                        <span
                                          title="Доступна агенту всегда как инструмент (даже если команды shell отключены)"
                                          className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-sky-700 dark:text-sky-300"
                                        >
                                          инструмент
                                        </span>
                                      );
                                    }
                                    if (access === 'ask') {
                                      return (
                                        <span
                                          title="Доступна агенту с разрешения (подчиняется настройке команд shell и правам проекта)"
                                          className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-700 dark:text-amber-300"
                                        >
                                          с разрешения
                                        </span>
                                      );
                                    }
                                    return null;
                                  })()}
                                {cmd.category === 'custom' && cmd.executionMode === 'terminal' && (
                                  <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-violet-700 dark:text-violet-300">
                                    PTY
                                  </span>
                                )}
                                {cmd.runOnStartup && (
                                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-700 dark:text-amber-300">
                                    автостарт
                                  </span>
                                )}
                              </div>
                              <div className="line-clamp-2 whitespace-pre-wrap break-words text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                {cmd.description}
                                {cmd.script ? ` · ${cmd.script}` : ''}
                              </div>
                            </div>
                            {cmd.category === 'custom' && (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onRunSlashCommand(cmd.command)}
                                  title={`Выполнить ${cmd.command}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                  <Play className="h-3 w-3" />
                                  Запуск
                                </button>
                                <button
                                  type="button"
                                  data-testid={`cmd-edit-btn-${cmd.command.replace('/', '')}`}
                                  aria-label={`Редактировать команду ${cmd.command}`}
                                  title="Редактировать"
                                  onClick={() => startEditCommand(cmd)}
                                  className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Удалить команду ${cmd.command}`}
                                  onClick={() => onDeleteSlashCommand(cmd.command)}
                                  className="rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add Custom Slash Command Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const rawScript = newSlashScript.trim();
                    const resolvedScript =
                      newSlashKind === 'shell'
                        ? rawScript
                          ? `sh:${rawScript.replace(/^(?:sh|shell|cmd):/i, '').trim()}`
                          : ''
                        : rawScript;
                    const err = validateSlashCommandDraft(
                      {
                        command: newSlashName,
                        description: newSlashDesc,
                        script: resolvedScript,
                      },
                      slashCommands,
                    );
                    if (err) {
                      setNewSlashError(err);
                      return;
                    }
                    setNewSlashError(null);
                    const normalized = normalizeSlashCommandName(newSlashName);
                    onAddSlashCommand({
                      command: normalized,
                      description:
                        newSlashDesc.trim() ||
                        (newSlashKind === 'shell' ? 'Shell-команда' : 'Пользовательская команда'),
                      category: 'custom',
                      runOnStartup: newSlashStartup,
                      agentAvailable: newSlashAgentAccess !== 'off',
                      agentAccessMode: newSlashAgentAccess,
                      executionMode:
                        newSlashKind === 'shell' ? newSlashExecutionMode : 'background',
                      script: resolvedScript,
                    });
                    setNewSlashName('');
                    setNewSlashDesc('');
                    setNewSlashScript('');
                    setNewSlashStartup(false);
                    setNewSlashAgentAccess('always');
                    setNewSlashExecutionMode('background');
                    setNewSlashExampleHint(null);
                  }}
                  className="space-y-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Новая пользовательская /-команда
                    </div>
                    <div className="flex items-center gap-0.5 rounded-lg bg-slate-200/80 p-0.5 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setNewSlashKind('shell')}
                        className={`rounded-md px-2 py-0.5 text-[0.6875rem] font-medium ${
                          newSlashKind === 'shell'
                            ? 'mwai-accent-soft shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Shell-команда
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewSlashKind('prompt');
                          setNewSlashExampleHint(null);
                        }}
                        className={`rounded-md px-2 py-0.5 text-[0.6875rem] font-medium ${
                          newSlashKind === 'prompt'
                            ? 'mwai-accent-soft shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Шаблон промпта
                      </button>
                    </div>
                  </div>
                  {newSlashKind === 'shell' &&
                    (() => {
                      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
                      const ex = pickCustomCommandExampleForPlatform(settings.platform, ua);
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 text-[0.65625rem]">
                          <span className="text-slate-500 dark:text-slate-400">
                            Готовый пример:
                          </span>
                          <button
                            type="button"
                            data-testid={`slash-example-${ex.id}`}
                            onClick={() => {
                              const existingLower = new Set(
                                slashCommands.map((c) => c.command.trim().toLowerCase()),
                              );
                              let candidate = ex.command;
                              let idx = 2;
                              while (existingLower.has(candidate.toLowerCase())) {
                                candidate = `${ex.command}-${idx}`;
                                idx += 1;
                              }
                              setNewSlashKind(ex.kind);
                              setNewSlashName(candidate);
                              setNewSlashDesc(ex.description);
                              setNewSlashScript(ex.scriptBody);
                              setNewSlashStartup(false);
                              setNewSlashAgentAccess(ex.agentAccessMode);
                              setNewSlashExecutionMode('background');
                              setNewSlashError(null);
                              setNewSlashExampleHint(ex.usageHint);
                            }}
                            className="rounded-md border border-slate-300/80 bg-white/70 px-2 py-0.5 font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-sky-500/70 dark:hover:text-sky-300"
                          >
                            {ex.label}
                          </button>
                        </div>
                      );
                    })()}
                  <div className="flex flex-col gap-2">
                    <input
                      type="text"
                      value={newSlashName}
                      onChange={(e) => setNewSlashName(e.target.value)}
                      placeholder={newSlashKind === 'shell' ? '/tests' : '/review'}
                      aria-label="Имя новой слэш-команды"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <AutoGrowTextarea
                      minRows={1}
                      maxHeightPx={120}
                      value={newSlashDesc}
                      onChange={(e) => setNewSlashDesc(e.target.value)}
                      placeholder="Краткое описание"
                      aria-label="Описание слэш-команды"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <AutoGrowTextarea
                    minRows={2}
                    maxHeightPx={240}
                    value={newSlashScript}
                    onChange={(e) => setNewSlashScript(e.target.value)}
                    placeholder={
                      newSlashKind === 'shell'
                        ? 'cargo test\nnpm run build'
                        : 'Проверь код по теме: {{args}}'
                    }
                    aria-label="Действие или шаблон слэш-команды"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  {newSlashKind === 'shell' ? (
                    (() => {
                      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
                      const isPs =
                        pickCustomCommandExampleForPlatform(settings.platform, ua).id ===
                        'ext-read-ps';
                      const safeToken = isPs ? '{{args_ps}}' : '{{args_sh}}';
                      const safeLabel = isPs ? 'PowerShell' : 'Bash/sh';
                      return (
                        <div className="text-[0.65625rem] leading-relaxed text-slate-500 dark:text-slate-400">
                          Аргументы:{' '}
                          <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono dark:bg-slate-800">
                            {safeToken}
                          </code>{' '}
                          (безопасная строка {safeLabel}),{' '}
                          <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono dark:bg-slate-800">
                            {'{{args}}'}
                          </code>{' '}
                          (как есть). Вручную: <code className="font-mono">/имя аргумент</code>; для агента — поле{' '}
                          <code className="font-mono">&quot;args&quot;</code>.
                        </div>
                      );
                    })()
                  ) : (
                    <div className="text-[0.65625rem] leading-relaxed text-slate-500 dark:text-slate-400">
                      Аргументы:{' '}
                      <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono dark:bg-slate-800">
                        {'{{args}}'}
                      </code>{' '}
                      или{' '}
                      <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono dark:bg-slate-800">
                        {'{{input}}'}
                      </code>
                      . Вручную: <code className="font-mono">/имя текст</code>; для агента — поле{' '}
                      <code className="font-mono">&quot;args&quot;</code>.
                    </div>
                  )}
                  {newSlashKind === 'shell' && newSlashExampleHint && (
                    <div
                      data-testid="slash-example-hint"
                      className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[0.6875rem] text-sky-800 dark:text-sky-200"
                    >
                      {newSlashExampleHint}
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    <label className="flex w-fit items-center gap-2 text-[0.71875rem] text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={newSlashStartup}
                        onChange={(e) => setNewSlashStartup(e.target.checked)}
                        className="h-4 w-4 mwai-accent-checkbox"
                      />
                      Автозапуск при старте
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-[205px] flex-1">
                        <AnimatedSelect<SlashCommandAgentAccess>
                          value={newSlashAgentAccess}
                          onChange={setNewSlashAgentAccess}
                          ariaLabel="Доступ агента к новой команде"
                          size="sm"
                          options={[
                            { value: 'always', label: 'Агент: всегда (как инструмент)' },
                            { value: 'ask', label: 'Агент: с разрешения (как shell)' },
                            { value: 'off', label: 'Агент: только вручную' },
                          ]}
                        />
                      </div>
                      {newSlashKind === 'shell' && (
                        <div className="min-w-[190px] flex-1">
                          <AnimatedSelect<SlashCommandExecutionMode>
                            value={newSlashExecutionMode}
                            onChange={setNewSlashExecutionMode}
                            ariaLabel="Режим выполнения новой команды"
                            size="sm"
                            options={[
                              { value: 'background', label: 'В фоне (PTY + ответ в чате)' },
                              { value: 'terminal', label: 'В терминале (отдельное окно + PTY)' },
                            ]}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  {newSlashError && (
                    <div className="text-[0.6875rem] text-rose-600 dark:text-rose-400">
                      {newSlashError}
                    </div>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Добавить команду
                  </button>
                </form>
              </div>
            </div>
          )}

          {section === 'agent_git' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
              {/* Left column: Agent steps, LLM generation parameters, explorer filter & quick links */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white/60 p-3 dark:border-slate-800 dark:bg-slate-900/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Лимит шагов автономного агента
                      </div>
                      <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                        В режиме «Без лимита» агент доводит сложные задачи и релизы до финала (защищён от циклов).
                      </div>
                    </div>
                    <AnimatedSelect<string>
                      value={
                        settings.unlimitedAgentSteps
                          ? 'unlimited'
                          : String(clampAgentMaxSteps(settings.maxAgentSteps))
                      }
                      onChange={(val) => {
                        if (val === 'unlimited') {
                          onUpdateSettings({ unlimitedAgentSteps: true });
                        } else {
                          onUpdateSettings({
                            unlimitedAgentSteps: false,
                            maxAgentSteps: clampAgentMaxSteps(Number(val)),
                          });
                        }
                      }}
                      ariaLabel="Лимит шагов агента"
                      size="sm"
                      className="w-36 shrink-0"
                      options={[
                        { value: 'unlimited', label: 'Без лимита' },
                        { value: '15', label: '15 шагов' },
                        { value: '25', label: '25 шагов' },
                        { value: '40', label: '40 шагов' },
                        { value: '60', label: '60 шагов' },
                        { value: '80', label: '80 шагов' },
                        { value: '120', label: '120 шагов' },
                      ]}
                    />
                  </div>
                </div>

                {/* Autonomous multi-stage plan execution */}
                <div
                  data-testid="settings-autonomous-plan-card"
                  className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <Timer className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        Автопереход между этапами плана
                      </div>
                      <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                        Текущий локальный подплан (например, 1.1.1–1.1.3) агент всегда доводит до
                        конца сам, а затем останавливается. Когда включён автопереход, после
                        завершения этапа запускается следующий этап глобального плана через заданную
                        паузу (в ленте чата появится таймер с кнопками «Остановить» и «Продолжить»).
                        По умолчанию выключено.
                      </div>
                    </div>
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      <input
                        type="checkbox"
                        data-testid="settings-autonomous-plan-toggle"
                        checked={Boolean(settings.autonomousPlanExecution)}
                        onChange={(e) =>
                          onUpdateSettings({
                            autonomousPlanExecution: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 accent-emerald-600"
                      />
                      <span>{settings.autonomousPlanExecution ? 'Включено' : 'Выключено'}</span>
                    </label>
                  </div>

                  <div className="space-y-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                        Пауза перед следующим этапом (0 — без отсрочки, до 3600 с):
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={3600}
                          step={5}
                          data-testid="settings-autonomous-plan-delay-input"
                          aria-label="Пауза перед следующим этапом плана в секундах"
                          value={settings.autonomousPlanDelaySec ?? 60}
                          onChange={(e) => {
                            const nextDelay = clampAutonomousPlanDelaySec(e.target.value);
                            onUpdateSettings({ autonomousPlanDelaySec: nextDelay });
                          }}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                        />
                        <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          сек (
                          {(settings.autonomousPlanDelaySec ?? 60) === 0
                            ? 'без отсрочки'
                            : formatCountdownDuration(settings.autonomousPlanDelaySec ?? 60)}
                          )
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {AUTONOMOUS_PLAN_DELAY_PRESETS.map((preset) => {
                        const isActive = (settings.autonomousPlanDelaySec ?? 60) === preset.seconds;
                        return (
                          <button
                            key={preset.seconds}
                            type="button"
                            data-testid={`settings-autonomous-delay-preset-${preset.seconds}`}
                            onClick={() =>
                              onUpdateSettings({ autonomousPlanDelaySec: preset.seconds })
                            }
                            className={`rounded-lg border px-2 py-1 text-[0.6875rem] font-medium transition-colors ${
                              isActive
                                ? 'mwai-accent-soft font-semibold'
                                : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-900'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* LLM Generation parameters + Auto-compaction */}
                <div className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Параметры генерации LLM и авто-компактификация
                    </div>
                    <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      Пустые поля используют стандартные настройки модели/сервера.
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Temperature
                      </span>
                      <input
                        type="number"
                        step="0.05"
                        min={0}
                        max={2}
                        placeholder="авто"
                        value={settings.generationParams?.temperature ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          onUpdateSettings({
                            generationParams: {
                              ...settings.generationParams,
                              temperature: raw === '' ? undefined : Math.max(0, Math.min(2, Number(raw))),
                            },
                          });
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Top-P
                      </span>
                      <input
                        type="number"
                        step="0.05"
                        min={0.05}
                        max={1}
                        placeholder="авто"
                        value={settings.generationParams?.topP ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          onUpdateSettings({
                            generationParams: {
                              ...settings.generationParams,
                              topP: raw === '' ? undefined : Math.max(0.05, Math.min(1, Number(raw))),
                            },
                          });
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Max tokens
                      </span>
                      <DeferredNumberInput
                        step={256}
                        min={256}
                        max={131072}
                        fallback={4096}
                        allowEmpty
                        placeholder="авто"
                        value={settings.generationParams?.maxTokens ?? undefined}
                        testId="settings-max-tokens-input"
                        onCommit={(next) =>
                          onUpdateSettings({
                            generationParams: {
                              ...settings.generationParams,
                              maxTokens: next,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Авто-сжатие %
                      </span>
                      <DeferredNumberInput
                        min={55}
                        max={95}
                        fallback={78}
                        value={settings.autoCompactThresholdPct ?? 78}
                        testId="settings-auto-compact-input"
                        onCommit={(next) =>
                          onUpdateSettings({
                            autoCompactThresholdPct: next ?? 78,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white/60 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                  <input
                    type="checkbox"
                    data-testid="show-gitignored-files-toggle"
                    checked={Boolean(settings.showGitignoredFiles)}
                    onChange={(e) => onUpdateSettings({ showGitignoredFiles: e.target.checked })}
                    className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
                  />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Показывать файлы из .gitignore в дереве проекта
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      По умолчанию скрыты, чтобы не засорять дерево файлов и контекст агента
                      временными папками, сборками и кэшами.
                    </div>
                  </div>
                </label>

                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-[0.6875rem] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
                  <div>
                    Инструменты агента (веб-поиск, PDF/офисные документы, локальный shell, MCP и{' '}
                    <code className="font-mono">/-команды</code>) собраны в разделе{' '}
                    <strong className="text-slate-800 dark:text-slate-200">«Инструменты, MCP и команды»</strong>, а пути к папкам — в{' '}
                    <strong className="text-slate-800 dark:text-slate-200">«Система»</strong>. Индивидуальные параметры проекта открываются кнопкой «Настройки» в его шапке.
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSection('search_mcp')}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Инструменты, MCP и команды
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('system')}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Открыть «Система»
                    </button>
                  </div>
                </div>
              </div>

              {/* Right column: Git identity & Forge service settings */}
              <div className="space-y-4">
                <div
                  data-testid="git-forge-settings-card"
                  className="space-y-3 rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Git и хостинг-сервис (GitHub / GitLab / Gitea / Bitbucket)
                    </div>
                    <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      Используется для подписи коммитов, проверки CI и релизов. Токен хранится только
                      локально и никогда не попадает в экспорт, файл синхронизации или промпты.
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Имя автора (user.name)
                      </span>
                      <input
                        type="text"
                        value={settings.gitAuthorName}
                        onChange={(e) => onUpdateSettings({ gitAuthorName: e.target.value })}
                        placeholder="mwar_ru"
                        aria-label="Имя автора Git"
                        data-testid="input-git-author-name"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
                        Email автора (user.email)
                      </span>
                      <input
                        type="email"
                        value={settings.gitAuthorEmail}
                        onChange={(e) => onUpdateSettings({ gitAuthorEmail: e.target.value })}
                        placeholder="you@example.com"
                        aria-label="Email автора Git"
                        data-testid="input-git-author-email"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={gitIdentityBusy}
                      data-testid="btn-apply-git-identity"
                      onClick={async () => {
                        setGitIdentityBusy(true);
                        setGitIdentityNotice(null);
                        try {
                          const defaultConn = getDefaultGitConnection(settings);
                          const res = await onApplyGitIdentity(
                            settings.gitAuthorName ?? '',
                            settings.gitAuthorEmail ?? '',
                            defaultConn.service,
                            defaultConn.url,
                            defaultConn.token ?? '',
                          );
                          const detectedOwner =
                            res.owner || extractOwnerFromGitVerifySummary(res.summary);
                          if (res.ok && detectedOwner) {
                            const updatedList = ensureGitConnections(settings).map((c) =>
                              c.id === defaultConn.id
                                ? {
                                    ...c,
                                    owner: detectedOwner,
                                    verifiedAt: new Date().toISOString(),
                                  }
                                : c,
                            );
                            onUpdateSettings(syncLegacyGitFieldsFromConnections(updatedList));
                          }
                          setGitIdentityNotice({ ok: res.ok, text: res.summary });
                          pushSaveFeedback(
                            res.ok ? 'saved' : 'error',
                            'Параметры Git и сервиса',
                            res.ok ? undefined : res.summary,
                          );
                        } finally {
                          setGitIdentityBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {gitIdentityBusy ? 'Применяю…' : 'Применить git config и проверить основной'}
                    </button>
                  </div>
                  {gitIdentityNotice && (
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-[0.6875rem] ${
                        gitIdentityNotice.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {gitIdentityNotice.text}
                    </div>
                  )}

                  <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                    <GitConnectionsManager
                      settings={settings}
                      onUpdateSettings={onUpdateSettings}
                      onVerifyConnection={async (conn) => {
                        if (onVerifyGitConnection) {
                          return onVerifyGitConnection(conn);
                        }
                        const res = await onApplyGitIdentity(
                          settings.gitAuthorName ?? '',
                          settings.gitAuthorEmail ?? '',
                          conn.service,
                          conn.url,
                          conn.token,
                        );
                        return {
                          ok: res.ok,
                          owner: res.owner || extractOwnerFromGitVerifySummary(res.summary) || undefined,
                          summary: res.summary,
                        };
                      }}
                      onNotify={pushSaveFeedback}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'data_sync' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
              <div className="space-y-4">
                {/* Portable settings export/import (secret-free) */}
                <div className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-2.5">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Экспорт и импорт настроек (JSON, без токенов)
                    </div>
                    <div className="mt-0.5 text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
                      Универсальный формат <span className="font-mono">mwai-settings-v2</span>:
                      переносит тему, обои, параметры генерации, провайдеров, MCP-серверы,
                      команды, шаблоны и правила памяти. Локальные API-ключи и токены при импорте
                      сохраняются и не перезаписываются.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onExportPortableSettings}
                      data-testid="btn-export-portable-settings"
                      className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Экспорт настроек
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                      <Upload className="h-3.5 w-3.5" />
                      Импорт настроек
                      <input
                        type="file"
                        accept="application/json,.json"
                        data-testid="input-import-portable-settings"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            const raw = typeof reader.result === 'string' ? reader.result : '';
                            const res = onImportPortableSettings(raw);
                            setPortableNotice({ ok: res.ok, text: res.summary });
                          };
                          reader.readAsText(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {portableNotice && (
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-[0.6875rem] ${
                        portableNotice.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {portableNotice.text}
                    </div>
                  )}
                </div>

                {/* Full workspace backup + Markdown export */}
                <div className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-2.5">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Экспорт диалогов и полный бэкап рабочего пространства
                    </div>
                    <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      Выгрузите активный чат/проект в Markdown или сохраните полную копию всех
                      диалогов, проектов, планов и правил памяти (без API-ключей и токенов).
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onExportActiveMarkdown}
                      data-testid="btn-export-markdown"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Экспорт в Markdown
                    </button>
                    <button
                      type="button"
                      onClick={onExportWorkspaceBackup}
                      data-testid="btn-export-backup"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Скачать бэкап JSON
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                      <Upload className="h-3.5 w-3.5" />
                      Восстановить бэкап
                      <input
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            const raw = typeof reader.result === 'string' ? reader.result : '';
                            const res = onImportWorkspaceBackup(raw);
                            setBackupNotice({ ok: res.ok, text: res.summary });
                          };
                          reader.readAsText(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {backupNotice && (
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-[0.6875rem] ${
                        backupNotice.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {backupNotice.text}
                    </div>
                  )}
                </div>
              </div>

              {/* Live local sync file (OneDrive / Dropbox / Syncthing) */}
              <div
                data-testid="settings-sync-file-card"
                className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <FolderSync className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Живой файл синхронизации настроек
                    </div>
                    <div className="mt-0.5 text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
                      Укажите файл в общей папке (OneDrive, Dropbox, Syncthing, Google Drive) —
                      все настройки, провайдеры, MCP, команды и правила памяти будут автоматически
                      синхронизироваться между устройствами.
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[0.6875rem] leading-relaxed text-emerald-800 dark:text-emerald-200">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Без секретов и настроек конкретного устройства:
                  </span>{' '}
                  API-ключи провайдеров, токены MCP/Git/Telegram, списки и параметры локальных моделей
                  (<code className="font-mono">n_ctx</code>), режим запрета сна экрана, трей/автозапуск и
                  локальное включение <strong>Watch</strong> по проектам <strong>никогда</strong> не
                  перезаписываются между устройствами.
                </div>

                <PathPickerInput
                  mode="file"
                  label="Путь к файлу синхронизации (.json)"
                  value={settings.settingsSyncFilePath ?? ''}
                  onChange={(val) => onUpdateSettings({ settingsSyncFilePath: val })}
                  placeholder="C:\Users\...\OneDrive\mwai-settings.json"
                  dialogTitle="Выберите файл синхронизации настроек"
                  filterName="JSON Settings"
                  extensions={['json']}
                  testId="input-settings-sync-path"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-create-sync-file"
                    onClick={async () => {
                      if (!isTauri) {
                        setSyncNotice({
                          ok: false,
                          text: 'В веб-превью системный диалог сохранения недоступен — в приложении mwai (ПК/Android) он создаёт файл в выбранной папке.',
                        });
                        return;
                      }
                      try {
                        const picked = await pickSystemSaveFile({
                          title: 'Создать файл синхронизации настроек mwai',
                          defaultPath: settings.settingsSyncFilePath || undefined,
                          defaultName: 'mwai-settings.json',
                          filterName: 'JSON Settings',
                          extensions: ['json'],
                        });
                        if (picked) {
                          onUpdateSettings({
                            settingsSyncFilePath: picked,
                            settingsSyncEnabled: true,
                          });
                          const written = await onSyncSettingsWrite(picked);
                          setSyncNotice({ ok: written.ok, text: written.summary });
                        }
                      } catch (err) {
                        setSyncNotice({
                          ok: false,
                          text: `Не удалось открыть системный диалог сохранения: ${formatError(err, 'Неизвестная ошибка')}`,
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[0.71875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Создать новый файл…
                  </button>
                </div>

                <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-white/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.settingsSyncEnabled)}
                    onChange={(e) =>
                      onUpdateSettings({ settingsSyncEnabled: e.target.checked })
                    }
                    data-testid="toggle-settings-sync-enabled"
                    className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
                  />
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Автоматически обновлять файл при изменении настроек
                    </div>
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      {settings.settingsSyncLastSyncedAt
                        ? `Последняя синхронизация: ${new Date(settings.settingsSyncLastSyncedAt).toLocaleString('ru-RU')}`
                        : 'Синхронизация ещё не выполнялась'}
                    </div>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncBusy || !(settings.settingsSyncFilePath ?? '').trim()}
                    data-testid="btn-sync-write"
                    onClick={async () => {
                      setSyncBusy(true);
                      setSyncNotice(null);
                      try {
                        const res = await onSyncSettingsWrite(settings.settingsSyncFilePath ?? '');
                        setSyncNotice({ ok: res.ok, text: res.summary });
                      } finally {
                        setSyncBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Записать сейчас
                  </button>
                    <button
                      type="button"
                      disabled={syncBusy || !(settings.settingsSyncFilePath ?? '').trim()}
                      data-testid="btn-sync-read"
                      onClick={async () => {
                        setSyncBusy(true);
                        setSyncNotice(null);
                        try {
                          const res = await onSyncSettingsRead(settings.settingsSyncFilePath ?? '');
                          setSyncNotice({ ok: res.ok, text: res.summary });
                        } finally {
                          setSyncBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Загрузить из файла
                    </button>
                    {onOpenPathAliasSetup && (
                      <button
                        type="button"
                        data-testid="btn-open-os-path-aliases"
                        onClick={onOpenPathAliasSetup}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-500/20 dark:border-teal-500/35 dark:text-teal-200"
                      >
                        <FolderSync className="h-3.5 w-3.5" />
                        Алиасы путей для этой ОС
                        {missingPathAliasCount > 0 ? ` (${missingPathAliasCount})` : ''}
                      </button>
                    )}
                  </div>

                  {syncNotice && (
                  <div
                    className={`rounded-lg px-2.5 py-1.5 text-[0.6875rem] ${
                      syncNotice.ok
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {syncNotice.text}
                  </div>
                )}

                {/* Change history (last 20) */}
                <div
                  data-testid="settings-sync-history"
                  className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <History className="h-3.5 w-3.5 mwai-accent-text" />
                      История изменений конфига (последние 20)
                    </div>
                    <span className="font-mono text-[0.625rem] text-slate-500">
                      {(settings.settingsSyncHistory ?? []).length}/20
                    </span>
                  </div>
                  {(settings.settingsSyncHistory ?? []).length === 0 ? (
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      После первой записи или загрузки файла синхронизации здесь появится журнал изменений с именем устройства и временем.
                    </div>
                  ) : (
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                      {(settings.settingsSyncHistory ?? []).slice(0, 20).map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-md border border-slate-200/70 bg-white/80 px-2 py-1.5 text-[0.65625rem] dark:border-slate-800/80 dark:bg-slate-900/70"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-medium text-slate-800 dark:text-slate-100">
                              {entry.deviceName}{' '}
                              <span className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[0.59375rem] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {entry.platform}
                              </span>
                            </span>
                            <span className="font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                              {new Date(entry.timestamp).toLocaleString('ru-RU')}
                            </span>
                          </div>
                          <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                            {Array.isArray(entry.changes) ? entry.changes.join(' · ') : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Auto-versioned backups folder & 1-click rollback */}
                <div
                  data-testid="settings-sync-backups"
                  className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <RotateCcw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      Резервные версии (.backups) для отката
                    </div>
                    {onRefreshSyncBackups && (
                      <button
                        type="button"
                        onClick={() => void onRefreshSyncBackups()}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[0.625rem] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        Обновить
                      </button>
                    )}
                  </div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    При каждом изменении предыдущая версия сохраняется в соседнюю папку <code className="font-mono">.backups</code>. Всегда сохраняется минимум 1 копия с каждого уникального устройства.
                  </div>
                  {syncBackups.length === 0 ? (
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Резервных версий пока нет — они создаются автоматически при записи файла синхронизации.
                    </div>
                  ) : (
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                      {syncBackups.map((bk) => (
                        <div
                          key={bk.path}
                          className="flex items-center justify-between gap-2 rounded-md border border-slate-200/70 bg-white/80 px-2 py-1.5 text-[0.65625rem] dark:border-slate-800/80 dark:bg-slate-900/70"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-800 dark:text-slate-100">
                                {bk.device_name}
                              </span>
                              <span className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[0.59375rem] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {bk.platform}
                              </span>
                              <span className="font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                                {bk.saved_at ? new Date(bk.saved_at).toLocaleString('ru-RU') : bk.file_name}
                              </span>
                            </div>
                            <div className="truncate text-slate-600 dark:text-slate-300" title={bk.summary}>
                              {bk.summary}
                            </div>
                          </div>
                          {onRestoreSyncBackup && (
                            <button
                              type="button"
                              disabled={restoringBackupPath === bk.path}
                              data-testid={`btn-restore-sync-backup-${bk.file_name}`}
                              onClick={async () => {
                                setRestoringBackupPath(bk.path);
                                setSyncNotice(null);
                                try {
                                  const res = await onRestoreSyncBackup(bk.path);
                                  setSyncNotice({ ok: res.ok, text: res.summary });
                                } finally {
                                  setRestoringBackupPath(null);
                                }
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-2 py-1 text-[0.625rem] font-semibold text-teal-800 hover:bg-teal-500/20 disabled:opacity-50 dark:text-teal-200"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {restoringBackupPath === bk.path ? '…' : 'Откатить'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'appearance' && (() => {
            const safeAccent = normalizeHexColor(settings.accentColor);
            const autoGradientEnd = computeGradientColor(safeAccent);
            const isDarkActive =
              typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

            return (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
                <div className="space-y-4">
                  <div>
                    <div className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                      Тема интерфейса
                    </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['dark', 'light', 'system'] as ThemeMode[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            theme: t,
                            wallpaperSeed: isRandomizedWallpaper(settings.wallpaper)
                              ? generateWallpaperSeed()
                              : settings.wallpaperSeed,
                          })
                        }
                        aria-pressed={settings.theme === t}
                        className={`rounded-lg border px-3 py-2 font-medium transition-colors ${
                          settings.theme === t
                            ? 'mwai-accent-soft'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
                        }`}
                      >
                        {t === 'dark' ? 'Тёмная' : t === 'light' ? 'Светлая' : 'Системная'}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Светлая тема использует мягкий дневной серо-голубой фон без ослепляющего белого.
                  </p>
                </div>

                {/* Accent color + auto gradient */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Акцентный цвет и авто-градиент
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      <span>{safeAccent}</span>
                      <span>→</span>
                      <span data-testid="auto-gradient-hex">{autoGradientEnd}</span>
                    </div>
                  </div>

                  {/* Gradient live preview bar */}
                  <div
                    className="h-6 w-full rounded-lg border border-black/10 dark:border-white/10"
                    style={{
                      background: settings.gradientEnabled
                        ? `linear-gradient(135deg, ${safeAccent} 0%, ${autoGradientEnd} 100%)`
                        : safeAccent,
                    }}
                    aria-label="Предпросмотр градиента"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((preset) => {
                      const active = safeAccent === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onUpdateSettings({ accentColor: preset.hex })}
                          aria-label={`Акцент: ${preset.label}`}
                          aria-pressed={active}
                          title={preset.label}
                          className={`h-7 w-7 rounded-full border-2 transition-transform ${
                            active
                              ? 'scale-110 border-slate-900 dark:border-white'
                              : 'border-transparent hover:scale-105'
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        />
                      );
                    })}

                    <label className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                      <input
                        type="color"
                        value={safeAccent}
                        onChange={(e) => onUpdateSettings({ accentColor: e.target.value })}
                        aria-label="Свой акцентный цвет"
                        className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                      />
                      Свой
                    </label>
                  </div>

                  <label className="flex items-center justify-between gap-2 pt-1 text-[0.71875rem] text-slate-700 dark:text-slate-300">
                    <span>Эффекты градиента (второй цвет подбирается автоматически)</span>
                    <input
                      type="checkbox"
                      checked={settings.gradientEnabled}
                      onChange={(e) => onUpdateSettings({ gradientEnabled: e.target.checked })}
                      className="h-4 w-4 mwai-accent-checkbox"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 flex justify-between font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        <span>Интенсивность акцента</span>
                        <span>{settings.accentIntensity}%</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={settings.accentIntensity}
                        onChange={(e) =>
                          onUpdateSettings({ accentIntensity: Number(e.target.value) })
                        }
                        aria-label="Интенсивность акцента"
                        className="w-full mwai-accent-range"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex justify-between font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        <span>Интенсивность узора фона</span>
                        <span>{settings.wallpaperIntensity}%</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={settings.wallpaperIntensity}
                        onChange={(e) =>
                          onUpdateSettings({ wallpaperIntensity: Number(e.target.value) })
                        }
                        aria-label="Интенсивность узора фона"
                        className="w-full mwai-accent-range"
                      />
                    </div>
                  </div>
                </div>

                {/* Message bubble surface mode: Translucent vs Blur + 0..100% intensity */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Фон сообщений в ленте
                    </div>
                    <span className="font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums">
                      {settings.bubbleOpacity}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'translucent', label: 'Полупрозрачный' },
                        { id: 'blur', label: 'Размытие (Blur)' },
                      ] as Array<{ id: BubbleSurfaceMode; label: string }>
                    ).map((modeOpt) => {
                      const active = settings.bubbleSurfaceMode === modeOpt.id;
                      return (
                        <button
                          key={modeOpt.id}
                          type="button"
                          data-testid={`bubble-mode-${modeOpt.id}`}
                          aria-pressed={active}
                          onClick={() => onUpdateSettings({ bubbleSurfaceMode: modeOpt.id })}
                          className={`rounded-lg border px-3 py-2 font-medium transition-colors ${
                            active
                              ? 'mwai-accent-soft'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-100/70 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
                          }`}
                        >
                          {modeOpt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <label className="mb-1 flex justify-between font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      <span>
                        {settings.bubbleSurfaceMode === 'blur'
                          ? 'Интенсивность размытия и плотности'
                          : 'Плотность полупрозрачного фона'}
                      </span>
                      <span>{settings.bubbleOpacity}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.bubbleOpacity}
                      onChange={(e) =>
                        onUpdateSettings({ bubbleOpacity: Number(e.target.value) })
                      }
                      aria-label="Плотность фона сообщений"
                      data-testid="bubble-opacity-slider"
                      className="w-full mwai-accent-range"
                    />
                    <div className="mt-1 flex justify-between text-[0.625rem] text-slate-500 dark:text-slate-400">
                      <span>0% — без фона</span>
                      <span>
                        {settings.bubbleSurfaceMode === 'blur'
                          ? '1–99% — размытие с акцентом'
                          : '1–99% — просвечивает с акцентом'}
                      </span>
                      <span>100% — сплошной</span>
                    </div>
                  </div>

                  {/* Live mini preview of AI and User bubbles over the current wallpaper */}
                  <div
                    className="rounded-lg border border-black/10 dark:border-white/10 p-2.5 space-y-1.5 relative overflow-hidden"
                    style={{
                      backgroundColor: 'var(--mwai-canvas-bg)',
                      backgroundImage: 'var(--mwai-wp-image)',
                      backgroundSize: 'var(--mwai-wp-size)',
                      backgroundRepeat: 'var(--mwai-wp-repeat)',
                      backgroundPosition: 'center',
                    }}
                  >
                    <div className="rounded-lg border px-2.5 py-1.5 text-[0.6875rem] text-slate-900 dark:text-slate-100 mwai-msg-user">
                      <span className="font-semibold mwai-accent-text">Вы:</span>{' '}
                      Сообщение пользователя с оттенком акцента
                    </div>
                    <div className="rounded-lg border px-2.5 py-1.5 text-[0.6875rem] text-slate-800 dark:text-slate-100 mwai-msg-ai">
                      <span className="font-semibold">Модель:</span>{' '}
                      Ответ ИИ на фоне активных обоев
                    </div>
                  </div>
                </div>
                </div>

                {/* Live wallpaper selector & UI scales */}
                <div className="space-y-4">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Фон рабочей области
                    </span>
                    <div className="flex items-center gap-2">
                      {isRandomizedWallpaper(settings.wallpaper) && (
                        <button
                          type="button"
                          data-testid="btn-shuffle-wallpaper"
                          onClick={() =>
                            onUpdateSettings({ wallpaperSeed: generateWallpaperSeed() })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300/80 bg-white/70 px-2 py-0.5 text-[0.65625rem] font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Shuffle className="h-3 w-3" />
                          Перемешать узор
                        </button>
                      )}
                      <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        {WALLPAPER_OPTIONS.length} вариантов
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {WALLPAPER_OPTIONS.map((w) => {
                      const active = settings.wallpaper === w.id;
                      const preview = buildWallpaperCss(
                        w.id,
                        Math.max(65, settings.wallpaperIntensity),
                        safeAccent,
                        autoGradientEnd,
                        isDarkActive,
                        settings.wallpaperSeed,
                      );
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              wallpaper: w.id,
                              ...(isRandomizedWallpaper(w.id)
                                ? { wallpaperSeed: generateWallpaperSeed() }
                                : {}),
                            })
                          }
                          aria-pressed={active}
                          className={`flex flex-col gap-1 rounded-lg border p-1 text-center transition-colors ${
                            active
                              ? 'mwai-accent-soft'
                              : 'border-slate-300/60 bg-white/35 text-slate-700 hover:bg-white/60 dark:border-slate-800 dark:bg-slate-900/45 dark:text-slate-300 dark:hover:bg-slate-900/75'
                          }`}
                        >
                          <div
                            className="h-10 w-full mwai-swatch-preview border border-black/10 dark:border-white/10"
                            style={{
                              backgroundImage: preview.backgroundImage,
                              backgroundSize: preview.backgroundSize,
                              backgroundRepeat: preview.backgroundRepeat,
                              backgroundPosition: 'center',
                            }}
                          />
                          <span className="text-[0.65625rem] font-medium leading-tight">{w.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-300/60 bg-white/45 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 flex justify-between font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        <span>Масштаб (Ландшафт)</span>
                        <span>{settings.uiScaleLandscape}%</span>
                      </label>
                      <input
                        type="range"
                        min={75}
                        max={135}
                        step={5}
                        value={settings.uiScaleLandscape}
                        onChange={(e) =>
                          onUpdateSettings({ uiScaleLandscape: Number(e.target.value) })
                        }
                        aria-label="Масштаб (Ландшафт)"
                        className="w-full mwai-accent-range"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex justify-between font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        <span>Масштаб (Портрет)</span>
                        <span>{settings.uiScalePortrait}%</span>
                      </label>
                      <input
                        type="range"
                        min={75}
                        max={135}
                        step={5}
                        value={settings.uiScalePortrait}
                        onChange={(e) =>
                          onUpdateSettings({ uiScalePortrait: Number(e.target.value) })
                        }
                        aria-label="Масштаб (Портрет)"
                        className="w-full mwai-accent-range"
                      />
                    </div>
                  </div>
                  <p className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Масштаб применяется мгновенно ко всему интерфейсу через базовый размер шрифта (rem) для текущей ориентации экрана.
                  </p>
                </div>
                </div>
              </div>
            );
          })()}

          {section === 'system' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
              <div className="space-y-4">
                <div
                  data-testid="system-paths-card"
                  className="space-y-3 rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      <FolderOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      Основные пути и папки хранения
                    </div>
                    {onOpenPathAliasSetup && (
                      <button
                        type="button"
                        onClick={onOpenPathAliasSetup}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2 py-1 text-[0.6875rem] font-medium text-teal-800 hover:bg-teal-500/20 dark:text-teal-200"
                      >
                        <FolderSync className="h-3 w-3" />
                        Алиасы ОС{missingPathAliasCount > 0 ? ` (${missingPathAliasCount})` : ''}
                      </button>
                    )}
                  </div>
                  <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Все ключевые директории приложения на этом устройстве. Для кросс-платформенной работы в облаке пути каждой ОС запоминаются отдельно.
                  </div>

                  <PathPickerInput
                    mode="directory"
                    label="Фиксированная папка хранения отдельных чатов"
                    value={settings.chatsFolder}
                    onChange={(val) => {
                      setChatsFolderNotice(null);
                      onUpdateSettings({ chatsFolder: val });
                      if (chatsFolderDebounceRef.current !== null) {
                        window.clearTimeout(chatsFolderDebounceRef.current);
                      }
                      if (val.trim()) {
                        chatsFolderDebounceRef.current = window.setTimeout(() => {
                          void handleCommitChatsFolder(val);
                        }, 800);
                      }
                    }}
                    onCommit={(val) => {
                      void handleCommitChatsFolder(val);
                    }}
                    commitOnBlur
                    helperText="Общая папка приложения: в ней сохраняются и загружаются отдельные JSON-файлы чатов. Изменения сохраняются автоматически."
                    placeholder="C:\Users\...\Documents\mwai\chats"
                    dialogTitle="Выберите папку хранения чатов"
                    testId="input-chats-folder"
                  />
                  {chatsFolderNotice && (
                    <div
                      data-testid="chats-folder-notice"
                      className={`rounded-lg px-2.5 py-1.5 text-[0.6875rem] ${
                        chatsFolderNotice.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {chatsFolderNotice.text}
                    </div>
                  )}

                  <PathPickerInput
                    mode="directory"
                    label="Общая папка контекстов проектов"
                    value={settings.projectsContextFolder}
                    onChange={(val) => onUpdateSettings({ projectsContextFolder: val })}
                    placeholder="C:\Users\...\Documents\mwai\projects"
                    dialogTitle="Выберите общую папку контекстов проектов"
                    testId="input-projects-context-folder"
                  />

                  <div
                    data-testid="media-cache-settings-card"
                    className="space-y-2 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                      <ImageIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      Кэш медиафайлов (картинки, голосовые, вложения)
                    </div>
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Вложения всегда сохраняются в локальный кэш этого устройства (чтобы не
                      пропадали после перезапуска) и автоматически удаляются при компактизации или
                      удалении чата/проекта. Включите переключатели ниже, чтобы дублировать кэш в
                      папки истории (например, для синхронизации через OneDrive):
                    </div>
                    <label className="flex cursor-pointer items-start gap-2 pt-0.5 text-[0.6875rem] text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        data-testid="toggle-chat-media-history-folder"
                        checked={Boolean(settings.saveChatMediaToHistoryFolder)}
                        onChange={(e) =>
                          onUpdateSettings({ saveChatMediaToHistoryFolder: e.target.checked })
                        }
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-600"
                      />
                      <span>
                        <span className="font-medium">
                          Сохранять медиа чатов в папку истории чатов
                        </span>
                        <span className="block font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                          &lt;папка чатов&gt;/_media/chat_&lt;id&gt;/
                        </span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 text-[0.6875rem] text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        data-testid="toggle-project-media-history-folder"
                        checked={Boolean(settings.saveProjectMediaToHistoryFolder)}
                        onChange={(e) =>
                          onUpdateSettings({ saveProjectMediaToHistoryFolder: e.target.checked })
                        }
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-600"
                      />
                      <span>
                        <span className="font-medium">
                          Сохранять медиа проектов в папку контекстов проектов
                        </span>
                        <span className="block font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                          &lt;папка контекстов проектов&gt;/_media/agent_&lt;id&gt;/
                        </span>
                      </span>
                    </label>
                  </div>

                  <PathPickerInput
                    id="watch-knowledge-folder-input"
                    mode="directory"
                    label="Папка базы знаний Watch и планов проектов"
                    value={settings.watchKnowledgeFolder ?? DEFAULT_WATCH_KNOWLEDGE_FOLDER}
                    onChange={(next) =>
                      onUpdateSettings({
                        watchKnowledgeFolder: next || DEFAULT_WATCH_KNOWLEDGE_FOLDER,
                      })
                    }
                    helperText="Хранит OVERVIEW.md, EVENTS.md, PLAN.json и PLAN.md по каждому проекту."
                    dialogTitle="Выберите папку для сводок Watch и локальных планов"
                    placeholder={DEFAULT_WATCH_KNOWLEDGE_FOLDER}
                    ariaLabel="Папка базы знаний и планов проектов"
                    testId="watch-knowledge-folder-input"
                  />

                  <PathPickerInput
                    id="default-projects-dir-input"
                    mode="directory"
                    label="Папка проектов по умолчанию (исходный код)"
                    value={settings.defaultProjectsDir ?? ''}
                    onChange={(val) => onUpdateSettings({ defaultProjectsDir: val })}
                    helperText="Где по умолчанию создаются и открываются папки с кодом проектов (отдельно от истории агента)."
                    placeholder="C:\Projects или /home/user/projects"
                    dialogTitle="Выберите папку проектов по умолчанию"
                    testId="input-default-projects-dir"
                  />

                  <PathPickerInput
                    id="default-separate-git-dir-input"
                    mode="directory"
                    label="Папка внешних Git-репозиториев (--separate-git-dir)"
                    value={settings.defaultSeparateGitDir ?? ''}
                    onChange={(val) => onUpdateSettings({ defaultSeparateGitDir: val })}
                    helperText="При инициализации Git агент сможет создать внешний каталог <путь>/<проект>.git вне папки исходников."
                    placeholder="C:\Other\AI\Builds\GitRepos"
                    dialogTitle="Выберите папку для внешних Git-репозиториев"
                    testId="input-default-separate-git-dir"
                  />

                  <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="font-medium text-slate-800 dark:text-slate-100">
                      Поведение Git по умолчанию при инициализации
                    </div>
                    <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Куда сохранять служебный каталог .git, если агент создаёт репозиторий в проекте без Git.
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        data-testid="git-storage-mode-in-project"
                        aria-pressed={(settings.defaultGitStorageMode ?? 'in_project') === 'in_project'}
                        onClick={() => onUpdateSettings({ defaultGitStorageMode: 'in_project' })}
                        className={`rounded-md border px-2.5 py-1 text-[0.6875rem] font-medium transition-colors ${
                          (settings.defaultGitStorageMode ?? 'in_project') === 'in_project'
                            ? 'mwai-accent-soft'
                            : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        В папке проекта (.git)
                      </button>
                      <button
                        type="button"
                        data-testid="git-storage-mode-separate-dir"
                        aria-pressed={settings.defaultGitStorageMode === 'separate_dir'}
                        onClick={() => onUpdateSettings({ defaultGitStorageMode: 'separate_dir' })}
                        className={`rounded-md border px-2.5 py-1 text-[0.6875rem] font-medium transition-colors ${
                          settings.defaultGitStorageMode === 'separate_dir'
                            ? 'mwai-accent-soft'
                            : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        Внешний Git по указанному пути
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-100">
                        Дублировать планы проектов в папку знаний (PLAN.json + PLAN.md)
                      </div>
                      <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        Каждый созданный или обновлённый план автоматически сохраняется в Markdown.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="sync-plans-knowledge-toggle"
                      checked={settings.syncPlansToKnowledgeFolder ?? true}
                      onChange={(e) => onUpdateSettings({ syncPlansToKnowledgeFolder: e.target.checked })}
                      className="h-4 w-4 accent-teal-600 shrink-0"
                    />
                  </label>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <Bell className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                    Звуки и уведомления ОС
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <label className="flex flex-1 items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.soundsEnabled}
                        onChange={(e) => onUpdateSettings({ soundsEnabled: e.target.checked })}
                        className="h-4 w-4 mwai-accent-checkbox"
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Звуковые сигналы завершения ответа и одобрений
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={onTestSound}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Проверить звук
                    </button>
                  </div>

                  <label className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Нативные системные уведомления ОС
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.notificationsEnabled}
                      onChange={(e) => onUpdateSettings({ notificationsEnabled: e.target.checked })}
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-4">
                {isDesktop ? (
                  <div
                    data-testid="system-desktop-behavior-card"
                    className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3"
                  >
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Автозапуск, трей и питание (ПК)
                    </div>
                    <label className="flex items-start justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {powerCopy.autostartTitle}
                        </div>
                        <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          {powerCopy.autostartDescription}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        data-testid="toggle-autostart-enabled"
                        checked={settings.autostartEnabled}
                        onChange={(e) => onUpdateSettings({ autostartEnabled: e.target.checked })}
                        aria-label={powerCopy.autostartTitle}
                        className="mt-0.5 h-4 w-4 accent-sky-600 shrink-0"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-3 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Сворачивать в системный трей при закрытии окна
                        </div>
                        <div className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                          Кнопка закрытия скрывает окно в трей вместо остановки активных запросов.
                          Вернуть окно можно кликом по иконке в трее, полностью выйти — через меню трея
                          или <code className="font-mono">Ctrl+Q</code>.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.minimizeToTray}
                        onChange={(e) => onUpdateSettings({ minimizeToTray: e.target.checked })}
                        className="mt-0.5 h-4 w-4 accent-sky-600 shrink-0"
                      />
                    </label>

                    {(() => {
                      const currentKeepAwakeMode = normalizeKeepAwakeMode(
                        settings.keepAwakeMode,
                        settings.keepAwakeDesktop,
                      );
                      const activeWatchIds = getActiveWatchProjectIds(projects);
                      const fakeActiveSlots = Array.from(
                        { length: Math.max(0, activeRequestCount) },
                        (_, idx) => ({
                          requestId: `req-${idx}`,
                          providerId: '',
                          model: '',
                          scopeType: 'chat' as const,
                          scopeId: '',
                          scopeTitle: '',
                          startedAt: 0,
                        }),
                      );
                      const evaluation = evaluateKeepAwake({
                        mode: currentKeepAwakeMode,
                        legacyEnabled: settings.keepAwakeDesktop,
                        platform: settings.platform,
                        activeSlots: fakeActiveSlots,
                        activeWatchProjectIds: activeWatchIds,
                      });
                      const stateSummary = describeKeepAwakeState(evaluation);
                      const activeOpt =
                        KEEP_AWAKE_MODES.find((opt) => opt.value === currentKeepAwakeMode) ??
                        KEEP_AWAKE_MODES[1];
                      return (
                        <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-2.5 dark:border-amber-500/35 dark:bg-amber-950/25">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                              <Sun className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                              {powerCopy.keepAwakeTitle}
                            </div>
                            <span
                              data-testid="keep-awake-status-label"
                              className={`text-[0.6875rem] font-medium ${
                                evaluation.active
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {stateSummary.statusLabel}
                            </span>
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Режим запрета выключения экрана"
                            className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                          >
                            {KEEP_AWAKE_MODES.map((opt) => {
                              const selected = currentKeepAwakeMode === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  data-testid={`keep-awake-mode-${opt.value}`}
                                  onClick={() =>
                                    onUpdateSettings({
                                      keepAwakeMode: opt.value,
                                      keepAwakeDesktop: opt.value !== 'off',
                                    })
                                  }
                                  className={`rounded-md border px-2 py-1.5 text-center text-[0.71875rem] transition-colors ${
                                    selected
                                      ? 'border-amber-500/75 bg-amber-500/20 font-semibold text-amber-950 shadow-xs dark:border-amber-400/70 dark:bg-amber-400/20 dark:text-amber-100'
                                      : 'border-slate-300/75 bg-white/75 text-slate-700 hover:bg-white dark:border-slate-700/75 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="mt-1.5 text-[0.6875rem] text-slate-700 dark:text-slate-300">
                            {activeOpt.hint}
                          </div>
                          <div className="mt-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                            {powerCopy.keepAwakeDescription}
                          </div>
                        </div>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={onQuitApp}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
                    >
                      <Power className="h-3.5 w-3.5" />
                      {powerCopy.quitButtonLabel}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-white/60 p-3.5 text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    Системный жест «Назад» закрывает открытые окна и подразделы по одному уровню.
                    Выход из приложения выполняется только с корневого экрана «Чат».
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-white/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3">
                  {(() => {
                    const currentSendShortcut = normalizeComposerSendShortcut(settings.sendShortcut);
                    const ctrlEnterLabel = settings.platform === 'macos' ? 'Cmd+Enter' : 'Ctrl+Enter';
                    const activeSendLabel = getSendShortcutLabel(
                      currentSendShortcut,
                      settings.platform,
                    );
                    const activeNewlineLabel = getNewlineShortcutLabel(currentSendShortcut);
                    return (
                      <>
                        <div data-testid="setting-send-shortcut-section" className="space-y-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <Keyboard className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                            Отправка сообщений
                          </div>
                          <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                            Выберите сочетание клавиш для отправки в чате и агенте.
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Клавиша отправки сообщения"
                            className="grid grid-cols-2 gap-2"
                          >
                            {(
                              [
                                {
                                  value: 'enter' as const,
                                  title: 'Enter',
                                  hint: 'Shift+Enter — перенос строки',
                                },
                                {
                                  value: 'ctrl_enter' as const,
                                  title: ctrlEnterLabel,
                                  hint: 'Enter — перенос строки',
                                },
                              ] as const
                            ).map((opt) => {
                              const selected = currentSendShortcut === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  data-testid={`setting-send-shortcut-${opt.value}`}
                                  onClick={() => onUpdateSettings({ sendShortcut: opt.value })}
                                  className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
                                    selected
                                      ? 'mwai-accent-soft font-semibold'
                                      : 'border-slate-300/80 bg-white/75 text-slate-700 hover:bg-white dark:border-slate-700/80 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-900'
                                  }`}
                                >
                                  <span className="font-mono text-xs font-semibold">
                                    {opt.title}
                                  </span>
                                  <span className="mt-0.5 text-[0.65625rem] font-normal opacity-80">
                                    {opt.hint}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {isDesktop && (
                          <div className="border-t border-slate-200/80 pt-3 dark:border-slate-800">
                            <div className="mb-1 font-semibold text-slate-900 dark:text-slate-100">
                              Горячие клавиши
                            </div>
                            <div className="mb-2 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                              Работают в любой раскладке (например, <code className="font-mono">Ctrl+Й</code> = <code className="font-mono">Ctrl+Q</code>).
                            </div>
                            <div className="grid grid-cols-1 gap-1.5 text-[0.6875rem]">
                              {[
                                [activeSendLabel, 'Отправить сообщение'],
                                [activeNewlineLabel, 'Перенос строки в сообщении'],
                                ['Ctrl+Q / Й', 'Полностью закрыть приложение'],
                                ['Ctrl+N / Т', 'Создать новый чат'],
                                ['Ctrl+, / Б', 'Открыть / закрыть настройки'],
                                ['Ctrl+Shift+M / Ь', 'Переключить Чат / Агент'],
                                ['Ctrl+F / А', 'Поиск по текущей ленте'],
                                ['Esc', 'Назад на уровень выше'],
                              ].map(([combo, desc]) => (
                                <div
                                  key={`${combo}-${desc}`}
                                  className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950"
                                >
                                  <span className="min-w-0 text-slate-600 dark:text-slate-400">{desc}</span>
                                  <kbd className="max-w-full shrink-0 whitespace-nowrap rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                                    {combo}
                                  </kbd>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  <div className="space-y-2 border-t border-slate-200/80 pt-2.5 first:border-t-0 first:pt-0 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        {isTauri ? 'Платформа устройства:' : 'Предпросмотр платформы:'}
                      </span>
                      {isTauri ? (
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {getPlatformDisplayLabel(settings.platform)}
                        </span>
                      ) : (
                        <AnimatedSelect<PlatformKind>
                          value={settings.platform}
                          onChange={(next) => onUpdateSettings({ platform: next })}
                          ariaLabel="Платформа устройства"
                          placement="top"
                          align="right"
                          size="sm"
                          className="w-36"
                          options={[
                            { value: 'windows', label: 'Windows' },
                            { value: 'linux', label: 'Linux' },
                            { value: 'macos', label: 'macOS' },
                            { value: 'android', label: 'Android' },
                          ]}
                        />
                      )}
                    </div>
                    {detectedDeviceLabel && (
                      <div className="flex items-center justify-between text-[0.6875rem]">
                        <span className="text-slate-500 dark:text-slate-400">Имя устройства:</span>
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {detectedDeviceLabel}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'remote' && (() => {
            const effectiveAllowRemember = settings.remoteHostAllowRememberToken ?? remoteAllowRemember;
            const hostPersistentToken =
              remoteHostStatus?.access_token || settings.remoteHostToken || null;
            const normalizedInputEndpoint = normalizeRemoteEndpoint(remoteTarget);
            const matchedSavedHost = normalizedInputEndpoint
              ? savedRemoteHosts.find(
                  (h) => normalizeRemoteEndpoint(h.endpoint) === normalizedInputEndpoint,
                )
              : undefined;

            return (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start text-xs">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white/75 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                <label className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Включить Remote Host (Axum HTTP + WebSocket)
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      Позволяет подключаться с телефона (Tauri Android или браузер PWA) по LAN /
                      Tailscale — все запросы к LLM, терминал и файлы выполняются на этом хосте.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={remoteHostBusy}
                    checked={Boolean(remoteHostStatus?.running ?? settings.remoteHostEnabled)}
                    onChange={async (e) => {
                      const nextEnabled = e.target.checked;
                      setRemoteHostBusy(true);
                      try {
                        await onToggleRemoteHost(
                          nextEnabled,
                          remotePortInput,
                          remoteRequirePass,
                          effectiveAllowRemember,
                        );
                      } finally {
                        setRemoteHostBusy(false);
                      }
                    }}
                    aria-label="Включить Remote Host"
                    className="mt-1 h-4 w-4 mwai-accent-checkbox"
                  />
                </label>

                <div className="space-y-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Порт сервера:</span>
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={remotePortInput}
                        onChange={(e) => {
                          const p = Math.max(1024, Math.min(65535, Number(e.target.value) || 18480));
                          setRemotePortInput(p);
                          onUpdateSettings({ remoteHostPort: p });
                        }}
                        aria-label="Порт Remote Host"
                        className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Защита токеном:</span>
                      <input
                        type="checkbox"
                        checked={remoteRequirePass}
                        onChange={(e) => setRemoteRequirePass(e.target.checked)}
                        className="h-4 w-4 mwai-accent-checkbox"
                      />
                    </label>
                  </div>

                  <label className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Запускать автоматически при старте программы
                      </div>
                      <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        Поднимает Remote Host при запуске mwai с тем же постоянным токеном (локально для этого устройства, не синхронизируется).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="remote-host-autostart-checkbox"
                      checked={Boolean(settings.remoteHostAutoStart)}
                      onChange={(e) =>
                        onUpdateSettings({ remoteHostAutoStart: e.target.checked })
                      }
                      aria-label="Автозапуск Remote Host при старте"
                      className="h-4 w-4 mwai-accent-checkbox"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Разрешать клиентам запоминать токен хоста
                      </div>
                      <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                        Если выключить, подключённые клиенты обязаны вводить токен заново и удаляют кэш.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="remote-host-allow-remember-checkbox"
                      checked={effectiveAllowRemember}
                      onChange={async (e) => {
                        const nextAllow = e.target.checked;
                        setRemoteAllowRemember(nextAllow);
                        onUpdateSettings({ remoteHostAllowRememberToken: nextAllow });
                        if (remoteHostStatus?.running) {
                          setRemoteHostBusy(true);
                          try {
                            await onToggleRemoteHost(
                              true,
                              remotePortInput,
                              remoteRequirePass,
                              nextAllow,
                            );
                          } finally {
                            setRemoteHostBusy(false);
                          }
                        }
                      }}
                      aria-label="Разрешать клиентам запоминать токен"
                      className="h-4 w-4 mwai-accent-checkbox"
                    />
                  </label>
                </div>

                {hostPersistentToken && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[0.6875rem] font-semibold text-slate-600 dark:text-slate-400">
                        Постоянный токен
                      </span>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(hostPersistentToken);
                            setTokenCopied(true);
                            setTimeout(() => setTokenCopied(false), 1600);
                          }}
                          data-testid="remote-host-copy-token-btn"
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-sans text-[0.625rem] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Copy className="h-3 w-3" />
                          {tokenCopied ? 'Скопировано' : 'Копировать'}
                        </button>
                        {onRegenerateRemoteHostToken && (
                          <button
                            type="button"
                            disabled={remoteRegeneratingToken || remoteHostBusy}
                            onClick={async () => {
                              setRemoteRegeneratingToken(true);
                              try {
                                await onRegenerateRemoteHostToken();
                              } finally {
                                setRemoteRegeneratingToken(false);
                              }
                            }}
                            className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-sans text-[0.625rem] font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-200"
                          >
                            {remoteRegeneratingToken ? 'Смена…' : 'Сменить токен'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      data-testid="remote-host-token-value"
                      className="select-all break-all rounded-md border border-slate-200/80 bg-white/80 px-2.5 py-1.5 font-mono text-[0.6875rem] font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-100"
                    >
                      {hostPersistentToken}
                    </div>
                  </div>
                )}

                {remoteHostStatus?.running && (
                  <div
                    data-testid="remote-host-running-card"
                    className="space-y-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-[0.6875rem] text-emerald-950 dark:text-emerald-100"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Сервер активен · {remoteHostStatus.bind_addr}:{remoteHostStatus.port}
                      </span>
                      <span className="font-mono text-[0.65625rem] tabular-nums">
                        Клиентов WS: {remoteHostStatus.connected_clients}
                      </span>
                    </div>

                    {remoteHostStatus.lan_urls.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[0.65625rem] opacity-80">Адреса для браузера / телефона (LAN / PWA):</div>
                        <div className="flex flex-wrap gap-1.5">
                          {remoteHostStatus.lan_urls.map((u) => (
                            <span
                              key={u}
                              className="rounded bg-white/80 px-2 py-0.5 font-mono text-[0.65625rem] text-slate-800 dark:bg-slate-950/70 dark:text-slate-200"
                            >
                              {u}
                            </span>
                          ))}
                        </div>
                        <div className="text-[0.625rem] leading-relaxed opacity-75">
                          Виртуальные TUN / fake-ip адреса (например, <span className="font-mono">198.18.0.0/15</span> от Mihomo / Clash) отфильтровываются автоматически — первыми показываются реальные <span className="font-mono">192.168.x.x</span> / <span className="font-mono">10.x.x.x</span> / Tailscale.
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {remoteHostStatus?.last_error && (
                  <div className="rounded-lg bg-rose-500/10 px-3 py-2 text-[0.6875rem] text-rose-700 dark:text-rose-300">
                    {remoteHostStatus.last_error}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white/75 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Подключиться к удалённому хосту (LAN / Tailscale)
                </div>

                <label className="block space-y-1">
                  <span className="text-[0.65625rem] text-slate-600 dark:text-slate-400">
                    Имя этого устройства (отображается в сообщениях и истории синхронизации):
                  </span>
                  <input
                    type="text"
                    value={settings.remoteClientDeviceName ?? ''}
                    onChange={(e) => onUpdateSettings({ remoteClientDeviceName: e.target.value })}
                    placeholder={
                      detectedDeviceLabel?.trim() ||
                      detectClientDeviceLabel({ platform: settings.platform })
                    }
                    aria-label="Имя этого устройства"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  {!(settings.remoteClientDeviceName ?? '').trim() && (
                    <span className="block text-[0.625rem] text-slate-500 dark:text-slate-400">
                      Определено автоматически:{' '}
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {detectedDeviceLabel?.trim() ||
                          detectClientDeviceLabel({ platform: settings.platform })}
                      </span>
                    </span>
                  )}
                </label>

                <input
                  type="text"
                  value={remoteTarget}
                  onChange={(e) => setRemoteTarget(e.target.value)}
                  placeholder="192.168.1.42:18480 или http://100.x.y.z:18480"
                  aria-label="Адрес удалённого хоста"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={remoteTokenInput}
                    onChange={(e) => setRemoteTokenInput(e.target.value)}
                    placeholder={
                      matchedSavedHost?.token && matchedSavedHost.allowRememberToken
                        ? 'Используется запомненный токен (или введите новый)'
                        : 'Токен доступа (X-Mwai-Token, опционально)'
                    }
                    aria-label="Токен удалённого хоста"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={remoteConnecting || !remoteTarget.trim()}
                    onClick={async () => {
                      setRemoteConnecting(true);
                      try {
                        await onConnectRemoteHost(
                          remoteTarget.trim(),
                          remoteTokenInput.trim() || undefined,
                        );
                      } finally {
                        setRemoteConnecting(false);
                      }
                    }}
                    className="rounded-lg mwai-accent-btn px-3 py-1.5 font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {remoteConnecting ? 'Проверка…' : 'Подключить'}
                  </button>
                </div>

                {savedRemoteHosts.length > 0 && (
                  <div
                    data-testid="saved-remote-hosts-list"
                    className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="text-[0.65625rem] font-semibold text-slate-600 dark:text-slate-400">
                      Сохранённые хосты ({savedRemoteHosts.length})
                    </div>
                    <div className="space-y-1">
                      {savedRemoteHosts.map((entry) => (
                        <div
                          key={entry.endpoint}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200/70 bg-white/80 px-2 py-1.5 text-[0.65625rem] dark:border-slate-800 dark:bg-slate-900/70"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono font-medium text-slate-800 dark:text-slate-100">
                              {entry.endpoint}
                            </div>
                            <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                              {entry.allowRememberToken
                                ? entry.token
                                  ? 'Токен запомнен'
                                  : 'Без сохранённого токена'
                                : 'Хост запретил запоминание токена'}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={remoteConnecting}
                              onClick={async () => {
                                setRemoteTarget(entry.endpoint);
                                setRemoteTokenInput('');
                                setRemoteConnecting(true);
                                try {
                                  await onConnectRemoteHost(entry.endpoint, entry.token);
                                } finally {
                                  setRemoteConnecting(false);
                                }
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Подключить
                            </button>
                            {onForgetSavedRemoteHost && (
                              <button
                                type="button"
                                onClick={() => onForgetSavedRemoteHost(entry.endpoint)}
                                className="rounded px-1.5 py-0.5 font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                              >
                                Забыть
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isRemoteFakeIpWarningUrl(remoteTarget) && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[0.6875rem] text-amber-800 dark:text-amber-200">
                    Адрес из диапазона <span className="font-mono">198.18.0.0/15</span> — это виртуальный шлюз Mihomo / Clash TUN, недоступный с телефона. Укажите реальный локальный IP ПК (например, <span className="font-mono">192.168.x.x:18480</span>) или адрес Tailscale.
                  </div>
                )}

                {remoteSyncState ? (
                  <div
                    data-testid="remote-sync-card"
                    className="space-y-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-[0.6875rem] text-emerald-950 dark:text-emerald-100"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Синхронизировано с {remoteSyncState.endpoint}
                        {remoteSyncState.appVersion ? ` (v${remoteSyncState.appVersion})` : ''}
                      </span>
                      <span className="text-[0.65625rem] opacity-80">
                        {remoteSyncState.wsConnected ? 'WebSocket · онлайн' : 'HTTP-снимок'}
                      </span>
                    </div>
                    <div className="font-mono text-[0.65625rem] opacity-90">
                      {formatRemoteSyncSummary(remoteSyncState)}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[0.65625rem] opacity-80">
                      <span>Обновлено: {remoteSyncState.lastSyncedAt}</span>
                      <div className="flex items-center gap-2">
                        {onSyncRemoteHost && (
                          <button
                            type="button"
                            disabled={remoteSyncState.syncing}
                            onClick={() => {
                              void onSyncRemoteHost();
                            }}
                            className="inline-flex items-center gap-1 rounded bg-white/80 px-2 py-0.5 font-semibold text-emerald-800 hover:bg-white disabled:opacity-50 dark:bg-slate-950/70 dark:text-emerald-200 dark:hover:bg-slate-900"
                          >
                            <RefreshCw className={`h-3 w-3 ${remoteSyncState.syncing ? 'animate-spin' : ''}`} />
                            {remoteSyncState.syncing ? 'Обновление…' : 'Синхронизировать'}
                          </button>
                        )}
                        {onDisconnectRemoteHost && (
                          <button
                            type="button"
                            onClick={onDisconnectRemoteHost}
                            className="rounded px-2 py-0.5 font-semibold text-rose-700 hover:bg-rose-500/15 dark:text-rose-300"
                          >
                            Отключиться
                          </button>
                        )}
                      </div>
                    </div>
                    {remoteSyncState.error && (
                      <div className="rounded bg-rose-500/15 px-2 py-1 text-[0.65625rem] text-rose-700 dark:text-rose-200">
                        {remoteSyncState.error}
                      </div>
                    )}
                  </div>
                ) : remoteProbeStatus ? (
                  <div
                    className={`rounded-lg px-3 py-2 text-[0.6875rem] ${
                      remoteProbeStatus.ok
                        ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {remoteProbeStatus.ok ? (
                      <span>
                        Подключено к <strong>{remoteProbeStatus.endpoint}</strong>
                        {remoteProbeStatus.app_version ? ` (v${remoteProbeStatus.app_version})` : ''}
                        {typeof remoteProbeStatus.chats_count === 'number'
                          ? ` · чатов: ${remoteProbeStatus.chats_count}, проектов: ${remoteProbeStatus.projects_count ?? 0}, провайдеров: ${remoteProbeStatus.providers_count ?? 0}`
                          : ''}
                        {typeof remoteProbeStatus.models_count === 'number'
                          ? ` (моделей: ${remoteProbeStatus.models_count})`
                          : ''}
                      </span>
                    ) : (
                      <span>{remoteProbeStatus.error || 'Не удалось подключиться к хосту'}</span>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
            );
          })()}

          {section === 'updates_logs' && (
            <div className="flex flex-1 min-h-0 flex-col gap-4 xl:grid xl:grid-cols-2 xl:items-stretch text-xs">
              <div className="min-w-0 space-y-4 xl:overflow-y-auto xl:pr-1">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Автообновление mwai · v{currentVersion}
                    </div>
                    <div className="mt-0.5 font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      GitHub Releases: {settings.updateRepo}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onCheckUpdates}
                    disabled={updateChecking || updateInstalling}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
                    {updateChecking ? 'Проверка…' : 'Проверить обновления'}
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Проверять обновления автоматически при запуске
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.autoCheckUpdates}
                    onChange={(e) => onUpdateSettings({ autoCheckUpdates: e.target.checked })}
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>

                {updateError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                    Ошибка проверки: {updateError}
                  </div>
                )}

                {updateResult && !updateResult.has_update && !updateError && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Установлена актуальная версия <strong>v{currentVersion}</strong> (последний релиз: {updateResult.tag}).
                    </span>
                  </div>
                )}

                {updateResult?.has_update && (
                  <div className="space-y-3 rounded-lg border border-sky-500/40 bg-white p-3.5 dark:bg-slate-950">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Доступно обновление {updateResult.tag}
                        </div>
                        {updateResult.published_at && (
                          <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                            Опубликовано: {updateResult.published_at.slice(0, 10)} · цель: {updateResult.platform_key}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenExternalUrl(updateResult.release_url)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3 w-3" />
                        GitHub
                      </button>
                    </div>

                    {updateResult.matched_asset ? (
                      <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-900/70">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem]">
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                            {updateResult.matched_asset.name}
                          </span>
                          <span className="shrink-0 text-slate-500 tabular-nums">
                            {formatBytes(updateResult.matched_asset.size)}
                          </span>
                        </div>
                        {updateResult.matched_asset.sha256 && (
                          <div className="flex items-center gap-1.5 font-mono text-[0.65625rem] text-emerald-700 dark:text-emerald-400">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              SHA-256: {updateResult.matched_asset.sha256}
                            </span>
                          </div>
                        )}
                        {updateCopy.showManualModeToggle ? (
                          <label className="flex items-start gap-2 pt-1 text-[0.6875rem] text-slate-600 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={manualUpdateMode}
                              onChange={(e) => onToggleManualUpdateMode(e.target.checked)}
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-600"
                            />
                            <span>
                              {updateCopy.manualModeTitle}{' '}
                              <span className="text-slate-500 dark:text-slate-400">
                                {updateCopy.manualModeHint}
                              </span>
                            </span>
                          </label>
                        ) : updateCopy.platformHint ? (
                          <p className="pt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                            {updateCopy.platformHint}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) =>
                            onInstallUpdate(
                              updateCopy.supportsShiftManual && (e.shiftKey || manualUpdateMode),
                            )
                          }
                          disabled={updateInstalling}
                          title={updateCopy.installButtonTitle}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {updateInstalling
                            ? updateProgress?.stage === 'verifying'
                              ? 'Проверка SHA-256…'
                              : updateProgress?.stage === 'installing'
                                ? 'Подготовка установки…'
                                : `Скачивание ${Math.round(updateProgress?.percent ?? 0)}%`
                            : updateCopy.showManualModeToggle && manualUpdateMode
                              ? updateCopy.manualInstallButtonLabel
                              : updateCopy.installButtonLabel}
                        </button>
                      </div>
                    ) : (
                      <div className="text-[0.6875rem] text-amber-700 dark:text-amber-300">
                        Подходящий файл для платформы «{updateResult.platform_key}» не найден в релизе. Откройте страницу GitHub.
                      </div>
                    )}

                    {pendingAndroidApkPath && (
                      <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[0.6875rem] text-amber-900 dark:text-amber-200">
                        <div className="flex items-start gap-2">
                          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
                          <div className="min-w-0 break-words">
                            Разрешите установку из неизвестных источников для <strong>mwai</strong> в открывшемся системном окне Android, затем нажмите кнопку ниже.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onRetryAndroidInstall}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                        >
                          Повторить установку APK
                        </button>
                      </div>
                    )}

                    {updateInstalling && updateProgress && (
                      <div className="space-y-1">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className="h-full bg-sky-500 transition-all duration-200"
                            style={{ width: `${Math.max(4, Math.min(100, updateProgress.percent))}%` }}
                          />
                        </div>
                        <div className="flex justify-between font-mono text-[0.65625rem] text-slate-500 tabular-nums">
                          <span>{updateProgress.stage}</span>
                          <span>
                            {formatBytes(updateProgress.downloaded_bytes)}
                            {updateProgress.total_bytes > 0 ? ` / ${formatBytes(updateProgress.total_bytes)}` : ''}
                          </span>
                        </div>
                      </div>
                    )}

                    {updateOutcome && (
                      <div className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[0.6875rem] text-emerald-800 dark:text-emerald-200 min-w-0">
                        <div className="font-semibold break-words">{updateOutcome.message}</div>
                        <div className="mt-0.5 truncate font-mono text-[0.625rem] opacity-80">
                          {updateOutcome.file_path}
                        </div>
                      </div>
                    )}

                  </div>
                )}
              </div>

              {(() => {
                const newerCount = releaseHistory.filter(
                  (r) => compareSemver(r.version, currentVersion) === 1,
                ).length;
                const previewCount = Math.max(3, newerCount + 1);
                const visibleReleases = releaseHistory.slice(0, previewCount);

                return (
                  <div className="min-w-0">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          История изменений (Patch Notes)
                        </div>
                        {newerCount > 0 ? (
                          <div className="text-[0.6875rem] font-medium text-sky-600 dark:text-sky-400">
                            Доступно новых версий после v{currentVersion}: {newerCount}
                          </div>
                        ) : previousInstalledVersion &&
                          compareSemver(currentVersion, previousInstalledVersion) === 1 ? (
                          <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                            Отмечены версии после v{previousInstalledVersion}
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={onOpenFullReleaseNotes}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[0.6875rem] font-semibold text-sky-700 hover:bg-sky-500/15 dark:text-sky-300 whitespace-nowrap"
                      >
                        <Maximize2 className="h-3 w-3" />
                        На весь экран
                      </button>
                    </div>
                    <div className="space-y-2">
                      {visibleReleases.map((rel) => {
                        const isNewUpdate = compareSemver(rel.version, currentVersion) === 1;
                        const isCurrent = rel.version === currentVersion;
                        const isSincePrev =
                          !isNewUpdate &&
                          Boolean(previousInstalledVersion) &&
                          compareSemver(currentVersion, previousInstalledVersion!) === 1 &&
                          compareSemver(rel.version, previousInstalledVersion!) === 1 &&
                          compareSemver(rel.version, currentVersion) <= 0;
                        const isHighlighted = isNewUpdate || isSincePrev;
                        const dateLabel = rel.published_at ? rel.published_at.slice(0, 10) : '';

                        return (
                          <div
                            key={rel.tag || rel.version}
                            className={`rounded-xl border p-3 min-w-0 overflow-hidden ${
                              isHighlighted
                                ? 'border-sky-500/50 bg-sky-50/70 dark:border-sky-500/40 dark:bg-sky-950/25'
                                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
                            }`}
                          >
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  v{rel.version}
                                </span>
                                {isNewUpdate && (
                                  <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[0.625rem] font-semibold text-white">
                                    Новое
                                  </span>
                                )}
                                {isSincePrev && (
                                  <span className="rounded bg-emerald-600/15 px-1.5 py-0.5 text-[0.625rem] font-semibold text-emerald-700 dark:text-emerald-300">
                                    Новое после v{previousInstalledVersion}
                                  </span>
                                )}
                                {isCurrent && (
                                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[0.625rem] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    Текущая
                                  </span>
                                )}
                              </div>
                              {dateLabel && (
                                <span className="font-mono text-[0.65625rem] text-slate-500 tabular-nums">
                                  {dateLabel}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 break-words text-[0.75rem]">
                              {rel.body.trim() ? (
                                <MarkdownRenderer content={rel.body} />
                              ) : (
                                <p className="text-[0.71875rem] text-slate-500 dark:text-slate-400">
                                  Описание для этой версии не указано.
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              </div>

              <div
                ref={systemLogRef}
                data-testid="system-log-section"
                className={`flex min-h-[280px] min-w-0 flex-1 flex-col rounded-xl transition-shadow duration-300 xl:min-h-0 ${
                  systemLogHighlight ? 'ring-2 ring-sky-500/80 ring-offset-2 ring-offset-transparent' : ''
                }`}
              >
                <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-200">
                  <span>Системный журнал (SystemLogView)</span>
                  <span className="font-mono text-[0.65625rem] font-normal text-slate-500 dark:text-slate-400">
                    F11 — полный экран · F12 — журнал · Ctrl++/-/0 — масштаб
                  </span>
                </div>
                <div className="w-full max-w-full flex-1 min-h-0 overflow-y-auto space-y-2 overflow-x-hidden rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-[0.6875rem] text-slate-200 dark:border-slate-800">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="flex min-w-0 flex-col gap-0.5 border-b border-slate-800/70 pb-1.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-start sm:gap-2"
                    >
                      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-500 tabular-nums">{log.timestamp}</span>
                        <span
                          className={`uppercase font-semibold ${
                            log.level === 'error'
                              ? 'text-rose-400'
                              : log.level === 'warn'
                                ? 'text-amber-400'
                                : 'text-sky-400'
                          }`}
                        >
                          {log.level}
                        </span>
                        <span className="text-slate-400 [overflow-wrap:anywhere] sm:break-normal">{log.module}</span>
                      </div>
                      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-slate-200">
                        {log.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {section === 'watch_telegram' && (
            <WatchTelegramSettingsPanel
              settings={settings}
              providers={providers}
              selectedProviderId={selectedProviderId}
              selectedModel={selectedModel}
              favoriteModelKeys={favoriteModelKeys}
              defaultModel={defaultModel}
              capabilityCache={capabilityCache}
              recentLocalTextUsages={recentLocalTextUsages}
              onUpdateSettings={onUpdateSettings}
              onTestTelegramTrigger={onTestTelegramTrigger}
              onSyncTelegramCommands={onSyncTelegramCommands}
              deviceLabel={detectedDeviceLabel}
              hookLogs={telegramHookLogs}
              onClearHookLogs={onClearTelegramHookLogs}
              onSyncHookLogsNow={onSyncTelegramHookLogsNow}
              projects={projects}
              telegramUsers={telegramUsers}
              onToggleSaveTelegramUser={onToggleSaveTelegramUser}
              onUpdateTelegramUserAlias={onUpdateTelegramUserAlias}
              onForgetTelegramUser={onForgetTelegramUser}
              onTestNotificationChannel={onTestNotificationChannel}
              onOpenSystemSettings={() => setSection('system')}
              onOpenProvidersSettings={() => setSection('providers')}
              resetKey={section}
            />
          )}
          </div>
        </div>
      </div>

      {showLlamaSwapExampleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Пример конфигурации llama-swap"
          data-testid="llama-swap-example-modal"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setShowLlamaSwapExampleModal(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Пример конфигурации llama-swap (LLM + persistent Whisper + GLM-OCR)
                </h3>
                <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  Группы <span className="font-mono">audio</span> и{' '}
                  <span className="font-mono">ocr</span> с{' '}
                  <span className="font-mono">persistent: true</span> и{' '}
                  <span className="font-mono">exclusive: false</span> не выгружают LLM при
                  транскрибации и распознавании текста с картинок. Замените пути на свои.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  data-testid="copy-llama-swap-example-btn"
                  onClick={() => {
                    void navigator.clipboard?.writeText(LLAMA_SWAP_CONFIG_EXAMPLE_YAML).then(() => {
                      setLlamaSwapYamlCopied(true);
                      window.setTimeout(() => setLlamaSwapYamlCopied(false), 2000);
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                >
                  {llamaSwapYamlCopied ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Скопировать
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Закрыть пример конфига"
                  onClick={() => setShowLlamaSwapExampleModal(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-900 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <pre className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[0.6875rem] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                <code>{LLAMA_SWAP_CONFIG_EXAMPLE_YAML}</code>
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
