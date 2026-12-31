import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KEEP_AWAKE_STORAGE_KEY,
  autoGenerateChatTitle,
  canAcquireProviderSlot,
  describeKeepAwakeState,
  evaluateKeepAwake,
  getActiveWatchProjectIds,
  getEffectiveConcurrencyLimit,
  isAgentToolAllowed,
  normalizeKeepAwakeMode,
  parseStoredKeepAwakeMode,
  resolveHydratedKeepAwakeMode,
} from './core/concurrency';
import { resolveBackAction, type BackNavigationSource } from './core/backStack';
import { appendOrCoalesceSystemEvent } from './core/feedEvents';
import { getVisualViewportBounds, isSoftKeyboardLikelyOpen } from './core/viewport';
import {
  clearScopeUnread,
  loadScopeLastReplyMap,
  loadScopeUnreadMap,
  makeScopeActivityKey,
  markScopeUnread,
  saveScopeLastReplyMap,
  saveScopeUnreadMap,
  summarizeAllUnreadScopes,
  type ScopeLastReplyMap,
  type ScopeUnreadMap,
} from './core/scopeActivity';
import { matchGlobalHotkey } from './core/hotkeys';
import {
  extractSearchZoneFromElement,
  getSearchZoneLabel,
  resolveContextualSearchZone,
  type SearchZone,
} from './core/contextualSearch';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  DEFAULT_COLUMN_WIDTHS_BY_TIER,
  DEFAULT_DESKTOP_COLUMN_WIDTHS,
  DEFAULT_FILES_SPLIT_RATIO,
  UI_COLUMNS_PROFILES_STORAGE_KEY,
  UI_COLUMNS_STORAGE_KEY,
  UI_NAV_STATE_STORAGE_KEY,
  clampDesktopColumnWidths,
  clampFilesSplitRatio,
  clampSidebarWidthForWorkspace,
  getActiveDesktopPanelTabs,
  getViewportLayoutTier,
  getWidthsForTier,
  isVerticalLayoutViewport,
  isWideMultiColumnViewport,
  parsePersistedColumnWidthProfiles,
  parsePersistedUiNavState,
  reorderAgentPanelOrder,
  resolveInitialAgentSideTab,
  resolveInitialDesktopPanels,
  sanitizeAgentPanelOrder,
  type AgentDesktopPanels,
  type AgentPanelKey,
  type ColumnWidthProfiles,
  type DesktopColumnWidths,
  type DesktopLayoutTier,
  type FilesPanelLayoutMode,
} from './core/uiLayout';
import {
  patchPaneDisplayPrefs,
  resetPaneDisplayPrefs,
  resolvePaneDisplayPrefs,
  sanitizePaneDisplayPrefsMap,
  type AdjustablePaneKey,
  type PaneDisplayPrefs,
  type PaneDisplayPrefsMap,
} from './core/paneDisplayPrefs';
import {
  MIN_FEED_WIDTH_PX,
  canEnableSplitWorkspace,
  closePaneNode,
  collectTreePanels,
  computeAvailableWorkspaceWidth,
  countTreeLeaves,
  createDefaultSplitTree,
  deriveDesktopPanelsFromTree,
  getDefaultSplitTreeForTier,
  getMinSubtreeSize,
  getWorkspaceWidthTier,
  getWorkspaceWidthTierLabel,
  sanitizeLayoutPresetsByTier,
  sanitizeSplitTree,
  setPanePanel,
  splitPaneNode,
  togglePanelInSplitTree,
  toggleWorkspacePaneInSplitTree,
  updateSplitRatio,
  type LayoutPresetsByTier,
  type SplitDirection,
  type SplitLayoutNode,
  type WorkspacePaneKind,
  type WorkspaceWidthTier,
} from './core/splitLayout';
import type { GitExternalPreviewRequest, GitHistoryCommit } from './core/gitHistory';
import {
  ensureGitConnections,
  extractOwnerFromGitVerifySummary,
  formatProjectGitTargetsForPrompt,
  getDefaultGitConnection,
  probeGitConnectionOwnerViaFetch,
  resolveGitConnectionById,
  resolveProjectGitConnection,
  sanitizeGitOwner,
  syncLegacyGitFieldsFromConnections,
} from './core/gitConnections';
import {
  buildHtmlDemoGenerationPrompt,
  buildSimulatedProjectPreviewHtml,
  collectSampleProjectPaths,
  findExternalHtmlDemoCandidate,
  isPlaceholderPreviewHtml,
  resolvePolicyForHtmlDemoGeneration,
  type ExternalHtmlDemoCandidate,
} from './core/htmlDemo';
import { parseMwaiGodotMigration } from './core/migration';
import {
  SEED_CHATS,
  SEED_LOGS,
  SEED_MCP_SERVERS,
  SEED_PROJECTS,
  SEED_PROVIDERS,
  SEED_SETTINGS,
  SEED_SLASH_COMMANDS,
  sanitizeSeedProjectsForPlatform,
} from './data/seedData';
import {
  PREVIEW_SYNC_DEMO_SEEDED_KEY,
  buildPreviewSyncDemoSeed,
} from './data/previewSyncSeed';
import type {
  ActiveRequestSlot,
  AgentPolicy,
  AppMode,
  AttachmentItem,
  AutonomousPlanCountdown,
  ChatSession,
  CrossProjectAccessConfig,
  GitServiceKind,
  GodotImportReport,
  KeepAwakeMode,
  McpRuleItem,
  McpRuleKind,
  McpServerConfig,
  MessageItem,
  ModelCapabilityRecord,
  NotificationChannelConfig,
  PlanModeSwitchPrompt,
  PlanQuestionAnswer,
  PlanStepStatus,
  PlatformKind,
  PortableProjectSyncEntry,
  PreviewServerStatus,
  ProjectFileNode,
  ProjectSandboxConfig,
  ProjectSession,
  ProjectTaskPlan,
  ProviderAuthHeader,
  ProviderConfig,
  ProviderProtocolId,
  ModelModality,
  ModelModalityOverrides,
  ReasoningEffort,
  RecentModelEntry,
  RemoteGitRepoSummary,
  SandboxProbeResult,
  SandboxSessionStatus,
  SelfLearningCategory,
  SelfLearningRule,
  TriggerEventKind,
  SelfLearningScope,
  SettingsState,
  SlashCommandConfig,
  SystemLogEntry,
} from './types/mwai';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { MessageFeed } from './components/chat/MessageFeed';
import { ScopeAnalyticsControl } from './components/chat/ScopeAnalyticsControl';
import { Composer } from './components/chat/Composer';
import { ContextMenuProvider } from './components/ui/ContextMenu';
import {
  AgentSidePanel,
  AgentWorkspaceBar,
  type AgentSidePanelTab,
} from './components/agent/AgentWorkspaceBar';
import {
  FeedPaneHeaderBar,
  WorkspaceSplitView,
} from './components/agent/WorkspaceSplitView';
import {
  buildSafeSvgDataUrl,
  normalizeAssetPreviewFromRaw,
  type ProjectFilePreviewData,
} from './core/assetPreview';
import { stripToolCallMarkup } from './core/parser';
import {
  buildCiResumePrompt,
  buildWatchCiNotificationMarkdown,
  CI_AUTO_RERUN_COOLDOWN_MS,
  CI_AUTO_RERUN_MAX_ATTEMPTS,
  CI_WAIT_STALE_RUN_GRACE_MS,
  detectTransientCiRunnerFailure,
  isNoFreshRunCiOutput,
  isPushShellCommand,
  normalizeGitWebUrl,
  parseCiToolOutcome,
  resolveCiMinCreatedAtMs,
  resolveCiWaitPreDelayMs,
  resolveProjectRepoWebUrl,
  type ProjectCiWatch,
} from './core/ciWatcher';
import {
  buildMergedCiReleaseFeedMarkdown,
  buildMergedCiReleaseTriggerPayload,
  buildReleaseFeedMarkdown,
  buildReleaseFingerprint,
  buildReleasePublishedTriggerPayload,
  doesCiRunCorrelateWithRelease,
  hasRichReleaseNotes,
  isNewUnseenRelease,
  isStubReleaseBody,
  shouldDeferStubReleaseWhileCiActive,
  shouldMergeReleaseWithCi,
  shouldShowReleaseNotesInFeed,
  shouldWatchReleases,
  type ProjectReleaseInfo,
} from './core/releaseWatch';
import {
  formatError,
  invokeBackend,
  isTauriRuntime,
  listenBackendEvent,
} from './api/transport';
import {
  buildAgentSystemPrompt,
  clampAgentMaxSteps,
  extractAgentToolCalls,
  formatCanonicalAssistantToolTurn,
  formatToolResultMessage,
  hasMutatingFileTool,
  isReadOnlyAgentTool,
  MAX_TRUNCATED_RETRIES,
  resolveAgentStepBudget,
  type AgentToolExecutionResult,
} from './core/agentLoop';
import {
  extractGitignoreContentFromNodes,
  filterProjectTreeByGitignore,
  flattenProjectFilePaths,
  parseGitignoreRules,
  prioritizeProjectFilesSummary,
} from './core/gitignore';
import {
  acknowledgeUserPlanComments,
  addPlanComment,
  applyPlanAgentToolCall,
  archivePlanIntoHistory,
  autoAdvancePlanOnWorkActivity,
  buildAutonomousPlanStepDirective,
  clampAutonomousPlanDelaySec,
  createProjectPlan,
  deserializeProjectPlanStorage,
  findNextAutonomousPlanStep,
  formatUserCommentDirective,
  getLocalPlanScopeProgress,
  getUnreadUserPlanComments,
  reconcileStaleLeadingInProgressSteps,
  removePlanFromHistory,
  removePlanStep,
  resolveLocalPlanScopeId,
  resolvePlanBranchIdFromRef,
  serializeProjectPlanStorage,
  splitPlanStep,
  submitPlanQuestionnaireAnswers,
  summarizePlanProgress,
  unblockPlanStepsForExecution,
  updatePlanStep,
  updatePlanSubStep,
} from './core/agentPlan';
import {
  buildSandboxContainerName,
  normalizeProjectSandboxConfig,
} from './core/sandbox';
import {
  buildRepetitionRecoveryPrompt,
  detectStreamingRepetitionLoop,
  trimRepeatedTail,
  type RepetitionDetectionResult,
} from './core/repetitionGuard';
import {
  globalProviderSlotQueue,
  isProviderBusyErrorText,
} from './core/providerQueue';
import {
  buildChatSystemPromptFromTemplate,
  buildSelfLearningReflectionPrompt,
  parseReflectionRules,
  renderPromptTemplate,
  resolvePromptTemplate,
  SEED_SELF_LEARNING_RULES,
  upsertSelfLearningRule,
} from './core/promptMemory';
import {
  buildToolCallSignature,
  computeRetryDelayMs,
  detectReasoningTextLoop,
  detectRepeatedToolLoop,
  evaluateChatNoToolResponse,
  evaluateNoToolResponse,
  evaluateStreamCompleteness,
  isRetryableStreamError,
  isVerificationToolCall,
  shouldPreserveChatStepBeforeContinuing,
  type SupervisorHistoryEntry,
} from './core/agentSupervisor';
import {
  appendManualFileOp,
  applyTreeCopy,
  applyTreeCreateDir,
  applyTreeCreateFile,
  applyTreeDelete,
  applyTreeRenameOrMove,
  collectAllTreePaths,
  computeUniqueCopyPath,
  formatManualFileOpsContext,
  getParentDirPath,
  isDescendantOrSamePath,
  joinRelPath,
  loadManualFileOpsMap,
  normalizeRelPath,
  saveManualFileOpsMap,
  type FileTreeClipboardItem,
  type ManualFileOperationEntry,
} from './core/manualFileOps';
import {
  buildCompactionSummaryPrompt,
  estimateConversationTokens,
  extractCompactionCandidates,
  mergeArchivedWithActiveMessages,
  mergeCompactedMessagesPreservingNewer,
  partitionCompactedMessagesForArchive,
  resolvePostCompactionTurn,
  runThreeStageCompaction,
  shouldTriggerAutoCompact,
} from './core/contextCompaction';
import {
  computeScopeContextUsage,
  computeTaskRunStats,
  resolveEffectiveContextLength,
} from './core/telemetryAnalytics';
import {
  buildInterruptedContinuationInstruction,
  clearInterruptedFlags,
  findLastResumableInterrupt,
} from './core/interruptedResume';
import {
  appendOrMergeSteeringUserTurn,
  beginScopeRunEntry,
  buildAgentSteeringPrompt,
  cancelScopeRunEntry,
  computeToolCallsStatusSignature,
  finishScopeRunEntry,
  isScopeRunStaleOrCancelled,
  reconcileOrphanedRunningToolCalls,
  settleRunningToolCallsOnMessage,
  shouldDiscardEmptyInterruptedStep,
  updateScopeRunLabel,
  type PendingAgentUserMessage,
  type ScopeRunMap,
} from './core/scopeRunControl';
import { stampPtyLine, stampPtyLines } from './core/ptyFormat';
import {
  buildWorkspaceBackupJson,
  exportChatToMarkdown,
  exportProjectToMarkdown,
  parseWorkspaceBackupJson,
  triggerTextFileDownload,
} from './core/workspaceExport';
import {
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_PROVIDER_ID,
  analyzeSyncConflict,
  analyzeSyncWriteGuard,
  buildActiveSyncConfigMeta,
  buildPortableSettingsJson,
  ensurePollinationsProvider,
  extractRemoteActiveWatchDevices,
  findMissingOsPathAliases,
  getWatchHeartbeatIntervalMs,
  haveSamePortableContent,
  isPathCompatibleWithPlatform,
  parseAndMergePortableSettings,
  resolveSyncConflictSelections,
  stripPortableWatchConfig,
  threeWayMergePortablePayloads,
  type ActiveSyncConfigMeta,
  type MissingOsPathAliasesResult,
  type PortableSettingsPayload,
  type SyncBaseSnapshot,
  type SyncConflictAnalysis,
  type SyncConflictResolutionChoices,
} from './core/settingsSync';
import {
  listSyncSettingsBackups,
  pickSystemSaveFile,
  readAbsTextFile,
  restoreSyncSettingsBackup,
  writeAbsTextFile,
  writeSyncSettingsWithBackup,
  type SyncBackupMeta,
} from './api/dialogs';
import {
  buildOpenAiMessages,
  fetchProviderModelsWeb,
  mapRustProviderToUi,
  mapRustUsageToUi,
  mapUiProviderToRust,
  maskApiKey,
  type DiscoveredModelMeta,
  type RustProviderConfig,
  type StartStreamResponse,
  type StreamSnapshot,
} from './core/llmClient';
import {
  clampReasoningEffortForModel,
  learnCapabilityFromResponse,
  learnSupportedReasoningLevelsFromError,
  loadCapabilityCache,
  loadDefaultModel,
  loadFavoriteModelKeys,
  loadRecentModels,
  mergeDiscoveredCapabilities,
  pruneProviderCapabilities,
  recordRecentModel,
  resolveDefaultModel,
  resolveModelCapability,
  saveCapabilityCache,
  saveDefaultModel,
  saveFavoriteModelKeys,
  saveRecentModels,
  toggleDefaultModel,
  toggleFavoriteModelKey,
  type DefaultModelRef,
} from './core/modelCapabilities';
import {
  loadDefaultSttModel,
  loadLocalWhisperConfig,
  resolveAudioInputStrategy,
  saveDefaultSttModel,
  saveLocalWhisperConfig,
  toggleDefaultSttModel,
  transcribeAudioWeb,
  type DefaultSttModelRef,
  type LocalWhisperConfig,
} from './core/stt';
import {
  extractTextViaBrowserTesseract,
  extractTextViaOcrApiWeb,
  loadDefaultOcrModel,
  loadLocalOcrConfig,
  resolveImageInputStrategy,
  saveDefaultOcrModel,
  saveLocalOcrConfig,
  toggleDefaultOcrModel,
  type DefaultOcrModelRef,
  type LocalOcrConfig,
} from './core/ocr';
import {
  buildProjectFileTree,
  mapRustChatToUi,
  mapRustMessagesToUi,
  mapRustProjectToUi,
  mapUiChatToRust,
  mapUiMessagesToRust,
  mergeProjectsOnHydration,
  type RustChatMessage,
  type RustChatSession,
  type RustGitStatusSummary,
  type RustGitSyncStatus,
  type RustProjectEntry,
  type RustProjectFileEntry,
} from './core/persistence';
import changelogRaw from '../CHANGELOG.md?raw';
import {
  checkForUpdatesWeb,
  compareSemver,
  DEFAULT_GITHUB_REPO,
  FALLBACK_APP_VERSION,
  fetchAllReleasesWeb,
  installAndroidApk,
  isTrustedDownloadUrl,
  runUpdaterCheckWithRetry,
  setNativeSystemBarTheme,
  type AppVersionInfo,
  type InstallOutcome,
  type UpdateCheckResult,
  type UpdateProgress,
} from './core/updater';
import {
  filterMissedReleases,
  mergeReleaseHistory,
  type ReleaseHistoryItem,
} from './core/patchNotes';
import {
  getQuitToastMessage,
  isDesktopPlatform,
  normalizeRuntimePlatform,
} from './core/platformCopy';
import {
  ChatMetaModal,
  type CreateProjectFromChatInput,
} from './components/modals/ChatMetaModal';
import {
  buildMediaCacheKey,
  buildProjectSeedFromChat,
  copyScopeMediaCache,
  deleteScopeMediaCache,
  hydrateMessagesMediaCache,
  isBinaryCacheableAttachment,
  isHistoryMediaMirrorEnabled,
  persistAttachmentsToMediaCache,
  pruneScopeMediaCache,
  resolveHistoryMediaBaseDir,
  stripBinaryFromChatsForLocalStorage,
  stripBinaryFromProjectsForLocalStorage,
} from './core/mediaCache';
import { MigrationModal } from './components/modals/MigrationModal';
import { OsPathSetupModal } from './components/modals/OsPathSetupModal';
import { SyncConfigHistoryModal } from './components/modals/SyncConfigHistoryModal';
import {
  SettingsDrawer,
  type RemoteHostStatusUi,
  type RemoteProbeResultUi,
  type SettingsSection,
} from './components/modals/SettingsDrawer';
import { ProjectPickerModal } from './components/modals/ProjectPickerModal';
import {
  ProjectSettingsModal,
  type GitHubRepoSummaryResult,
} from './components/modals/ProjectSettingsModal';
import {
  evaluateAgentToolPermission,
  normalizeProjectPermissions,
} from './core/projectPermissions';
import {
  evaluateCrossProjectToolAccess,
  evaluateRemoteRepoAccess,
  isCrossProjectManagerMode,
  normalizeCrossAccessConfig,
  resolveTargetProjectFromArgs,
} from './core/crossAccess';
import {
  executePreviewCrossProjectTool,
  executeRemoteRepoToolWeb,
  executeWorkspaceListProjectsTool,
  fetchUserRemoteReposApi,
} from './core/crossAccessRuntime';
import { ReleaseNotesModal, type ReleaseNotesModalMode } from './components/modals/ReleaseNotesModal';
import { SyncConflictModal } from './components/modals/SyncConflictModal';
import { WatchDigestModal } from './components/modals/WatchDigestModal';
import { AttachmentDiffModal } from './components/modals/AttachmentDiffModal';
import {
  buildChatOfficeToolPromptLine,
  executeOfficeEditDocumentTool,
  executeOfficeGenerateDocumentTool,
  executeOfficeReadDocumentTool,
  findChatEditableAttachment,
  findChatImageAttachment,
  findChatReadableAttachment,
  isOfficeEditToolName,
  isOfficeGenerateToolName,
  isOfficeReadToolCall,
} from './core/officeToolRunner';
import {
  base64ToUtf8,
  executeTextFileEditTool,
  executeTextFileGenerateTool,
  executeZipPackageTool,
  findChatEditableTextAttachment,
  isAttachmentEligibleForOriginalEdit,
  isTextFileEditToolName,
  isTextFileGenerateToolName,
  isZipPackageToolName,
  utf8ToBase64,
  type ZipArchiveEntry,
} from './core/textFileEditor';
import { buildFeedScopeKey } from './core/feedScrollMemory';
import {
  DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC,
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  DEFAULT_WATCH_KNOWLEDGE_FOLDER,
  buildWatchAiAnalysisPrompt,
  composeWatchAiReportMarkdown,
  createDefaultWatchConfig,
  createDefaultWatchState,
  extractShortAiSummaryForChat,
  formatPlanMarkdown,
  isLocalProviderConfig,
  isProviderBusyErrorMessage,
  isReadOnlyAgentPolicy,
  loadRecentLocalTextUsages,
  normalizeRemoteRepoInput,
  normalizeWatchAiAnalysisConfig,
  parseRunningLocalModelsPayload,
  readKnowledgeDocLocalMirror,
  recordRecentLocalTextUsage,
  renderWatchDigestMarkdown,
  resolveWatchAiTarget,
  sanitizeProjectSlug,
  saveKnowledgeDocLocalMirror,
  saveRecentLocalTextUsages,
  shouldRunWatchAiAnalysis,
  updateWatchMessageInPlace,
  waitForWatchAiProviderSlot,
  type LocalProviderRunningSnapshot,
  type RecentLocalTextUsage,
} from './core/watchKnowledge';
import {
  appendTelegramHookLog,
  buildCiFailureDigestMarkdown,
  buildTelegramDeviceCard,
  buildCiSuccessDigestMarkdown,
  buildTelegramDeviceTag,
  buildTelegramInteractiveMenu,
  buildTelegramManual,
  buildTelegramVoicePromptText,
  buildTriggerDigestAttachment,
  buildTriggerDigestAttachments,
  buildTriggerQuickActionsMarkup,
  classifyTelegramHookCategory,
  encodeTelegramCallbackData,
  evaluateTelegramUpdateTarget,
  forgetTelegramUser,
  formatTelegramTriggerMessage,
  formatTelegramTriggerMessageHtml,
  isAuthorizedTelegramChat,
  loadSavedRelayOffset,
  loadSavedTelegramOffset,
  loadTelegramHookLogs,
  loadTelegramUsers,
  mergeTelegramHookLogs,
  parseIncomingTelegramReply,
  parseRelayPollResponse,
  parseTelegramHookLogsSidecar,
  recordTelegramUserContact,
  resolveTelegramHookLogFilePath,
  saveSavedRelayOffset,
  saveSavedTelegramOffset,
  saveTelegramHookLogs,
  saveTelegramUsers,
  serializeTelegramHookLogsSidecar,
  summarizeForTelegramMessage,
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_HOOK_LOG_SHARED_PREVIEW_KEY,
  toggleSaveTelegramUser,
  updateTelegramUserAlias,
  withTelegramDeviceSignature,
  type NormalizedTelegramUpdateItem,
  type TelegramHookEventCategory,
  type TelegramHookLogEntry,
  type TelegramUserContact,
  type TriggerEventPayload,
} from './core/triggersTelegram';
import {
  buildUnifiedNotificationEnvelope,
  getMatchingNotificationChannels,
  parseWebhookReplyBody,
  resolveEffectiveNotificationChannels,
  validateWebhookUrl,
  type ParsedWebhookReply,
} from './core/notificationChannels';
import {
  buildThemeCssVars,
  clampUiScale,
  computeRootFontSizePx,
  resolveUiScale,
} from './core/themeEngine';
import {
  assessShellCommand,
  filterPsReadLineNoise,
  resolveLocalShellToolMode,
  simulatePreviewShellCommand,
} from './core/shellGuard';
import {
  buildRemoteWsUrl,
  clearLocalWorkspaceBeforeRemote,
  detectClientDeviceLabel,
  extractRemoteWorkspaceCounts,
  findSavedRemoteHost,
  formatRemoteSyncSummary,
  generateStableRemoteHostToken,
  loadLocalWorkspaceBeforeRemote,
  loadSavedRemoteHostsFromStorage,
  normalizeRemoteEndpoint,
  removeSavedRemoteHost,
  saveLocalWorkspaceBeforeRemote,
  saveSavedRemoteHostsToStorage,
  upsertSavedRemoteHost,
  type RemoteSyncState,
  type RemoteWorkspaceSnapshot,
  type SavedRemoteHostEntry,
} from './core/remoteSync';
import {
  buildCustomCommandsPromptSection,
  buildMcpPromptSection,
  evaluateAgentSlashCommand,
  parseMcpAgentToolName,
  parseReasoningEffortArg,
  queryLikelyTargetsMcp,
  resolveCustomSlashCommand,
  resolveSlashCommandAgentAccess,
  simulatePreviewMcpProbe,
  type McpCallResult,
  type McpProbeResult,
  type McpToolInfo,
} from './core/mcpSlash';
import { buildRuntimeContextSummary } from './core/runtimeContext';
import {
  extractBase64FromDataUrl,
  formatAttachmentSize,
  formatWebSearchContext,
  simulatePreviewWebSearch,
  type PickedAttachmentFilePayload,
  type WebSearchResponse,
} from './core/attachmentsSearch';
import {
  base64ToBytes,
  extractDocumentContent,
  isRichOfficeDocumentPath,
} from './core/officeDocuments';
import {
  ToolOutputBuffer,
  buildToolOutputQueryPromptLine,
  executeToolOutputQuery,
  splitMwaiExtractArg,
} from './core/toolOutputBuffer';
import {
  buildMcpReflectionPrompt,
  deleteMcpRule,
  isMcpAutoLearnEnabled,
  normalizeMcpRuleKind,
  normalizeMcpRules,
  parseMcpReflectionActions,
  resolveMcpServerByRef,
  updateMcpRule,
  upsertMcpRule,
} from './core/mcpRules';
import { dispatchDesktopNotification, playUiSound } from './core/soundEffects';

interface RustMcpServerConfig {
  id: string;
  name: string;
  transport: 'http_sse' | 'stdio';
  target: string;
  enabled: boolean;
  learned_notes?: string | null;
  auth_token?: string | null;
  auto_learn?: boolean | null;
  rules?: McpRuleItem[] | null;
}

interface RustSlashCommandDef {
  command: string;
  description: string;
  category: 'builtin' | 'custom';
  run_on_startup: boolean;
  agent_available?: boolean;
  agent_access_mode?: 'off' | 'ask' | 'always' | null;
  execution_mode?: 'background' | 'terminal';
  script?: string | null;
}

interface PtySessionSnapshot {
  project_id: string;
  running: boolean;
  shell_name: string;
  lines: string[];
  next_cursor: number;
  exit_note?: string | null;
}

interface RustShellCommandOutput {
  exit_code: number;
  stdout: string;
  stderr: string;
  combined: string;
  timed_out: boolean;
}

const STORAGE_KEY = 'mwai_workspace_v1';
const LAST_SEEN_VERSION_KEY = 'mwai_last_seen_version';
const PREVIEW_SYNC_FILE_KEY = 'mwai_preview_sync_file_v1';
const PREVIEW_SYNC_BACKUPS_KEY = 'mwai_preview_sync_backups_v1';
const SYNC_BASE_STORAGE_KEY = 'mwai_sync_base_v1';
const SYNC_KNOWN_BASES_STORAGE_KEY = 'mwai_sync_known_bases_v1';
const MAX_KNOWN_SYNC_BASES = 10;

function loadSyncBaseSnapshot(): SyncBaseSnapshot | null {
  try {
    const raw = localStorage.getItem(SYNC_BASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SyncBaseSnapshot>;
    if (!parsed?.payload || typeof parsed.syncedAt !== 'string') return null;
    return {
      syncedAt: parsed.syncedAt,
      localModifiedAt: parsed.localModifiedAt || parsed.syncedAt,
      payload: parsed.payload,
    };
  } catch {
    return null;
  }
}

function saveSyncBaseSnapshot(snap: SyncBaseSnapshot): void {
  try {
    localStorage.setItem(SYNC_BASE_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // Ignore storage quota failure
  }
}

function loadKnownSyncBases(): SyncBaseSnapshot[] {
  try {
    const raw = localStorage.getItem(SYNC_KNOWN_BASES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SyncBaseSnapshot =>
          Boolean(item && typeof item === 'object' && item.payload && typeof item.syncedAt === 'string'),
      )
      .slice(0, MAX_KNOWN_SYNC_BASES);
  } catch {
    return [];
  }
}

function saveKnownSyncBases(bases: SyncBaseSnapshot[]): void {
  try {
    localStorage.setItem(
      SYNC_KNOWN_BASES_STORAGE_KEY,
      JSON.stringify(bases.slice(0, MAX_KNOWN_SYNC_BASES)),
    );
  } catch {
    // Ignore storage quota failure
  }
}

interface PersistedWorkspace {
  mode: AppMode;
  chats: ChatSession[];
  activeChatId: string;
  projects: ProjectSession[];
  activeProjectId: string;
  agentSideTabDesktop?: AgentSidePanelTab;
  agentDesktopPanels?: AgentDesktopPanels;
  agentPanelOrder?: AgentPanelKey[];
  workspaceSplitTree?: SplitLayoutNode;
  layoutPresetsByTier?: LayoutPresetsByTier;
  filesPanelLayoutMode?: FilesPanelLayoutMode;
  filesPanelSplitRatio?: number;
  paneDisplayPrefs?: PaneDisplayPrefsMap;
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  settings: SettingsState;
}

function loadWorkspace(): PersistedWorkspace {
  let nav: ReturnType<typeof parsePersistedUiNavState> = {};
  try {
    nav = parsePersistedUiNavState(localStorage.getItem(UI_NAV_STATE_STORAGE_KEY));
  } catch {
    nav = {};
  }
  let dedicatedKeepAwakeMode: KeepAwakeMode | null = null;
  try {
    dedicatedKeepAwakeMode = parseStoredKeepAwakeMode(
      localStorage.getItem(KEEP_AWAKE_STORAGE_KEY),
    );
  } catch {
    dedicatedKeepAwakeMode = null;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
      const remoteBackup = loadLocalWorkspaceBeforeRemote();
      if (remoteBackup) {
        clearLocalWorkspaceBeforeRemote();
      }
      const effectiveChats =
        remoteBackup && remoteBackup.chats.length > 0 ? remoteBackup.chats : parsed.chats;
      const effectiveProjects =
        remoteBackup && remoteBackup.projects.length > 0 ? remoteBackup.projects : parsed.projects;
      const effectiveProviders =
        remoteBackup && remoteBackup.providers.length > 0
          ? remoteBackup.providers
          : parsed.providers;
      if (
        Array.isArray(effectiveChats) &&
        effectiveChats.length > 0 &&
        Array.isArray(effectiveProviders)
      ) {
        const chatsList = effectiveChats.map((c) => {
          const healed = reconcileOrphanedRunningToolCalls(c.messages, {
            reason: 'Не завершено (прошлая сессия)',
          });
          return healed === c.messages ? c : { ...c, messages: healed };
        });
        const projectsList = (
          Array.isArray(effectiveProjects) && effectiveProjects.length > 0
            ? effectiveProjects
            : SEED_PROJECTS
        ).map((p) => {
          const healed = reconcileOrphanedRunningToolCalls(p.messages, {
            reason: 'Не завершено (прошлая сессия)',
          });
          return healed === p.messages ? p : { ...p, messages: healed };
        });
        const resolvedChatId =
          remoteBackup?.activeChatId && chatsList.some((c) => c.id === remoteBackup.activeChatId)
            ? remoteBackup.activeChatId
            : nav.activeChatId && chatsList.some((c) => c.id === nav.activeChatId)
              ? nav.activeChatId
              : parsed.activeChatId && chatsList.some((c) => c.id === parsed.activeChatId)
                ? parsed.activeChatId
                : chatsList[0].id;
        const resolvedProjectId =
          remoteBackup?.activeProjectId &&
          projectsList.some((p) => p.id === remoteBackup.activeProjectId)
            ? remoteBackup.activeProjectId
            : nav.activeProjectId && projectsList.some((p) => p.id === nav.activeProjectId)
              ? nav.activeProjectId
              : parsed.activeProjectId && projectsList.some((p) => p.id === parsed.activeProjectId)
                ? parsed.activeProjectId
                : projectsList[0].id;
        const resolvedDesktopTab = nav.agentSideTabDesktop ?? parsed.agentSideTabDesktop;
        const rawProviders = effectiveProviders.length > 0 ? effectiveProviders : [];
        const ensured = ensurePollinationsProvider(rawProviders);
        const finalProviders = ensured.providers;
        const preferredProviderId = remoteBackup?.selectedProviderId ?? parsed.selectedProviderId;
        const preferredModel = remoteBackup?.selectedModel ?? parsed.selectedModel;
        const deviceDefault = resolveDefaultModel(loadDefaultModel(), finalProviders);
        const nextSelectedProviderId =
          rawProviders.length === 0
            ? POLLINATIONS_PROVIDER_ID
            : preferredProviderId && finalProviders.some((p) => p.id === preferredProviderId)
              ? preferredProviderId
              : deviceDefault
                ? deviceDefault.provider.id
                : finalProviders[0].id;
        const selectedOwner =
          finalProviders.find((p) => p.id === nextSelectedProviderId) || finalProviders[0];
        const nextSelectedModel =
          rawProviders.length === 0
            ? POLLINATIONS_DEFAULT_MODEL
            : preferredModel && selectedOwner.models.includes(preferredModel)
              ? preferredModel
              : deviceDefault && deviceDefault.provider.id === selectedOwner.id
                ? deviceDefault.modelId
                : selectedOwner.models[0];
        return {
          mode: remoteBackup?.mode ?? nav.mode ?? (parsed.mode === 'agent' ? 'agent' : 'chat'),
          chats: chatsList,
          activeChatId: resolvedChatId,
          projects: projectsList,
          activeProjectId: resolvedProjectId,
          agentSideTabDesktop: resolvedDesktopTab,
          agentDesktopPanels:
            nav.agentDesktopPanels ??
            parsed.agentDesktopPanels ??
            resolveInitialDesktopPanels(undefined, resolvedDesktopTab),
          agentPanelOrder: sanitizeAgentPanelOrder(
            nav.agentPanelOrder ?? parsed.agentPanelOrder ?? DEFAULT_AGENT_PANEL_ORDER,
          ),
          workspaceSplitTree: sanitizeSplitTree(
            nav.workspaceSplitTree ?? parsed.workspaceSplitTree,
            nav.agentDesktopPanels ??
              parsed.agentDesktopPanels ??
              resolveInitialDesktopPanels(undefined, resolvedDesktopTab),
          ),
          layoutPresetsByTier: sanitizeLayoutPresetsByTier(
            nav.layoutPresetsByTier ?? parsed.layoutPresetsByTier ?? parsed.settings?.layoutPresetsByTier,
          ),
          filesPanelLayoutMode: nav.filesPanelLayoutMode ?? parsed.filesPanelLayoutMode ?? 'auto',
          filesPanelSplitRatio: clampFilesSplitRatio(
            nav.filesPanelSplitRatio ?? parsed.filesPanelSplitRatio ?? DEFAULT_FILES_SPLIT_RATIO,
          ),
          paneDisplayPrefs: sanitizePaneDisplayPrefsMap(
            nav.paneDisplayPrefs ?? parsed.paneDisplayPrefs ?? parsed.settings?.paneDisplayPrefs,
          ),
          providers: finalProviders,
          selectedProviderId: nextSelectedProviderId,
          selectedModel: nextSelectedModel,
          reasoningEffort: remoteBackup?.selectedEffort || parsed.reasoningEffort || 'medium',
          mcpServers:
            remoteBackup && Array.isArray(remoteBackup.mcpServers)
              ? remoteBackup.mcpServers
              : Array.isArray(parsed.mcpServers)
                ? parsed.mcpServers
                : SEED_MCP_SERVERS,
          slashCommands:
            remoteBackup && Array.isArray(remoteBackup.slashCommands)
              ? remoteBackup.slashCommands
              : Array.isArray(parsed.slashCommands)
                ? parsed.slashCommands
                : SEED_SLASH_COMMANDS,
          settings: (() => {
            const merged = {
              ...SEED_SETTINGS,
              ...(parsed.settings || {}),
              remoteConnectedHost: null,
            };
            const resolvedKeep = resolveHydratedKeepAwakeMode({
              dedicatedLocalMode: dedicatedKeepAwakeMode,
              workspaceLocalMode: merged.keepAwakeMode,
              workspaceLegacyEnabled: merged.keepAwakeDesktop,
            });
            return {
              ...merged,
              keepAwakeMode: resolvedKeep,
              keepAwakeDesktop: resolvedKeep !== 'off',
            };
          })(),
        };
      }
    }
  } catch {
    // Fallback to clean seed workspace
  }
  const seeded = ensurePollinationsProvider(SEED_PROVIDERS);
  return {
    mode: nav.mode ?? 'chat',
    chats: SEED_CHATS,
    activeChatId:
      nav.activeChatId && SEED_CHATS.some((c) => c.id === nav.activeChatId)
        ? nav.activeChatId
        : SEED_CHATS[0].id,
    projects: SEED_PROJECTS,
    activeProjectId:
      nav.activeProjectId && SEED_PROJECTS.some((p) => p.id === nav.activeProjectId)
        ? nav.activeProjectId
        : SEED_PROJECTS[0].id,
    agentSideTabDesktop: nav.agentSideTabDesktop ?? 'files',
    agentDesktopPanels:
      nav.agentDesktopPanels ?? resolveInitialDesktopPanels(undefined, nav.agentSideTabDesktop),
    agentPanelOrder: sanitizeAgentPanelOrder(nav.agentPanelOrder ?? DEFAULT_AGENT_PANEL_ORDER),
    workspaceSplitTree: sanitizeSplitTree(
      nav.workspaceSplitTree,
      nav.agentDesktopPanels ?? resolveInitialDesktopPanels(undefined, nav.agentSideTabDesktop),
    ),
    layoutPresetsByTier: sanitizeLayoutPresetsByTier(nav.layoutPresetsByTier),
    filesPanelLayoutMode: nav.filesPanelLayoutMode ?? 'auto',
    filesPanelSplitRatio: clampFilesSplitRatio(nav.filesPanelSplitRatio ?? DEFAULT_FILES_SPLIT_RATIO),
    paneDisplayPrefs: sanitizePaneDisplayPrefsMap(nav.paneDisplayPrefs),
    providers: seeded.providers,
    selectedProviderId: POLLINATIONS_PROVIDER_ID,
    selectedModel: POLLINATIONS_DEFAULT_MODEL,
    reasoningEffort: 'medium',
    mcpServers: SEED_MCP_SERVERS,
    slashCommands: SEED_SLASH_COMMANDS,
    settings: (() => {
      const resolvedKeep = resolveHydratedKeepAwakeMode({
        dedicatedLocalMode: dedicatedKeepAwakeMode,
        workspaceLocalMode: SEED_SETTINGS.keepAwakeMode,
        workspaceLegacyEnabled: SEED_SETTINGS.keepAwakeDesktop,
      });
      return {
        ...SEED_SETTINGS,
        keepAwakeMode: resolvedKeep,
        keepAwakeDesktop: resolvedKeep !== 'off',
      };
    })(),
  };
}

function formatTime(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
}

function nowIsoTimestamp(): string {
  return new Date().toISOString();
}

function formatFullTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

const PREVIEW_ARCHIVE_STORAGE_KEY = 'mwai_preview_archive_v1';
const ARCHIVE_PAGE_SIZE = 40;

function archiveScopeKey(scopeType: AppMode, scopeId: string): string {
  return `${scopeType}:${scopeId}`;
}

function readPreviewArchiveMap(): Record<string, MessageItem[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREVIEW_ARCHIVE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, MessageItem[]>) : {};
  } catch {
    return {};
  }
}

function writePreviewArchiveMap(next: Record<string, MessageItem[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREVIEW_ARCHIVE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors in preview fallback
  }
}

export default function App() {
  const initial = useMemo(() => loadWorkspace(), []);
  const initialVertical = useMemo(
    () =>
      typeof window !== 'undefined'
        ? isVerticalLayoutViewport(window.innerWidth, window.innerHeight)
        : false,
    [],
  );
  const initialWideMultiCol = useMemo(
    () =>
      typeof window !== 'undefined'
        ? isWideMultiColumnViewport(window.innerWidth, window.innerHeight)
        : false,
    [],
  );

  const [isVerticalLayout, setIsVerticalLayout] = useState<boolean>(initialVertical);
  const [isWideMultiColumn, setIsWideMultiColumn] = useState<boolean>(initialWideMultiCol);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [chats, setChats] = useState<ChatSession[]>(initial.chats);
  const [activeChatId, setActiveChatId] = useState<string>(initial.activeChatId);
  const [projects, setProjects] = useState<ProjectSession[]>(initial.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(initial.activeProjectId);
  const [providers, setProviders] = useState<ProviderConfig[]>(initial.providers);
  const [selectedProviderId, setSelectedProviderId] = useState<string>(initial.selectedProviderId);
  const [selectedModel, setSelectedModel] = useState<string>(initial.selectedModel);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(initial.reasoningEffort);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(initial.mcpServers);
  const [slashCommands, setSlashCommands] = useState<SlashCommandConfig[]>(initial.slashCommands);
  const [settings, setSettings] = useState<SettingsState>(initial.settings);
  const [logs, setLogs] = useState<SystemLogEntry[]>(SEED_LOGS);
  const [selfLearningRules, setSelfLearningRules] = useState<SelfLearningRule[]>(() => {
    try {
      const raw = localStorage.getItem('mwai_self_learning_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as SelfLearningRule[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage failure
    }
    return SEED_SELF_LEARNING_RULES;
  });

  const projectsRef = useRef<ProjectSession[]>(projects);
  projectsRef.current = projects;
  const activeProjectIdRef = useRef<string>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const chatsRef = useRef<ChatSession[]>(chats);
  chatsRef.current = chats;
  const activeChatIdRef = useRef<string>(activeChatId);
  activeChatIdRef.current = activeChatId;
  const modeRef = useRef<AppMode>(mode);
  modeRef.current = mode;
  const selectedProviderIdRef = useRef<string>(selectedProviderId);
  selectedProviderIdRef.current = selectedProviderId;
  const selectedModelRef = useRef<string>(selectedModel);
  selectedModelRef.current = selectedModel;
  const reasoningEffortRef = useRef<ReasoningEffort>(reasoningEffort);
  reasoningEffortRef.current = reasoningEffort;
  const slashCommandsRef = useRef<SlashCommandConfig[]>(slashCommands);
  slashCommandsRef.current = slashCommands;
  const selfLearningRulesRef = useRef<SelfLearningRule[]>(selfLearningRules);
  selfLearningRulesRef.current = selfLearningRules;
  const settingsRef = useRef<SettingsState>(settings);
  settingsRef.current = settings;
  const hydratedFromDiskRef = useRef(false);
  const userChangedKeepAwakeRef = useRef(false);
  const [hydratedReady, setHydratedReady] = useState(false);

  useEffect(() => {
    if (settingsRef.current.remoteConnectedHost?.trim()) return;
    try {
      localStorage.setItem('mwai_self_learning_v1', JSON.stringify(selfLearningRules));
    } catch {
      // ignore storage quota errors
    }
    if (!isTauriRuntime() || !hydratedFromDiskRef.current) return;
    const timer = window.setTimeout(() => {
      if (settingsRef.current.remoteConnectedHost?.trim()) return;
      void invokeBackend('save_self_learning_rules', { rules: selfLearningRules }).catch(() => {});
    }, 450);
    return () => window.clearTimeout(timer);
  }, [selfLearningRules]);

  const [activeSlots, setActiveSlots] = useState<ActiveRequestSlot[]>([]);
  const activeSlotsRef = useRef<ActiveRequestSlot[]>(activeSlots);
  activeSlotsRef.current = activeSlots;
  const [activeScopeRuns, setActiveScopeRuns] = useState<ScopeRunMap>({});
  const activeScopeRunsRef = useRef<ScopeRunMap>({});
  const nextScopeRunIdRef = useRef<number>(1);
  const activeAgentLoopRunIdRef = useRef<Map<string, number>>(new Map());
  const pendingAgentInjectionsRef = useRef<Map<string, PendingAgentUserMessage[]>>(new Map());
  const steeringStreamRequestIdsRef = useRef<Set<string>>(new Set());
  const getScopeRunKey = (st: AppMode, sid: string) => `${st}:${sid}`;
  const beginScopeRun = (st: AppMode, sid: string, label: string): number => {
    const key = getScopeRunKey(st, sid);
    const runId = nextScopeRunIdRef.current++;
    const next = beginScopeRunEntry(activeScopeRunsRef.current, key, runId, label);
    activeScopeRunsRef.current = next;
    setActiveScopeRuns(next);
    return runId;
  };
  const markScopeRun = (st: AppMode, sid: string, label: string, runId?: number) => {
    const key = getScopeRunKey(st, sid);
    const next = updateScopeRunLabel(activeScopeRunsRef.current, key, runId, label);
    if (next === activeScopeRunsRef.current) return;
    activeScopeRunsRef.current = next;
    setActiveScopeRuns(next);
  };
  const clearScopeRun = (st: AppMode, sid: string, runId?: number) => {
    const key = getScopeRunKey(st, sid);
    const next = finishScopeRunEntry(activeScopeRunsRef.current, key, runId);
    if (next === activeScopeRunsRef.current) return;
    activeScopeRunsRef.current = next;
    setActiveScopeRuns(next);
  };
  const [queuePositionByScope, setQueuePositionByScope] = useState<Record<string, number>>({});
  const scopeQueueAbortRef = useRef<Map<string, { runId?: number; ac: AbortController }>>(new Map());
  const [focusPlanQuestionnaireNonce, setFocusPlanQuestionnaireNonce] = useState(0);
  const [fileTreeClipboard, setFileTreeClipboard] = useState<FileTreeClipboardItem | null>(null);
  const [manualFileOpsByProject, setManualFileOpsByProject] = useState<
    Record<string, ManualFileOperationEntry[]>
  >(() => loadManualFileOpsMap());
  const manualFileOpsByProjectRef = useRef<Record<string, ManualFileOperationEntry[]>>(
    manualFileOpsByProject,
  );
  useEffect(() => {
    manualFileOpsByProjectRef.current = manualFileOpsByProject;
    saveManualFileOpsMap(manualFileOpsByProject);
  }, [manualFileOpsByProject]);

  const recordManualFileOp = (
    projectId: string,
    op: Omit<ManualFileOperationEntry, 'id' | 'timestamp'>,
  ) => {
    if (!projectId) return;
    setManualFileOpsByProject((prev) => {
      const next = {
        ...prev,
        [projectId]: appendManualFileOp(prev[projectId] ?? [], {
          ...op,
          timestamp: formatFullTime(),
        }),
      };
      manualFileOpsByProjectRef.current = next;
      return next;
    });
  };

  const consumeManualFileOps = (projectId: string): ManualFileOperationEntry[] => {
    const pending = manualFileOpsByProjectRef.current[projectId] ?? [];
    if (pending.length === 0) return [];
    setManualFileOpsByProject((prev) => {
      if (!(projectId in prev) || prev[projectId].length === 0) return prev;
      const next = { ...prev };
      delete next[projectId];
      manualFileOpsByProjectRef.current = next;
      return next;
    });
    return pending;
  };

  const clearManualFileOps = (projectId: string) => {
    setManualFileOpsByProject((prev) => {
      if (!(projectId in prev)) return prev;
      const next = { ...prev };
      delete next[projectId];
      manualFileOpsByProjectRef.current = next;
      return next;
    });
  };

  const setScopeQueuePosition = (st: AppMode, sid: string, pos: number) => {
    const key = getScopeRunKey(st, sid);
    setQueuePositionByScope((prev) => {
      const cur = prev[key] ?? 0;
      if (pos <= 0) {
        if (cur === 0) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      if (cur === pos) return prev;
      return { ...prev, [key]: pos };
    });
  };

  const acquireScopeProviderSlot = async (params: {
    provider: ProviderConfig;
    scopeType: AppMode;
    scopeId: string;
    label: string;
    runId?: number;
  }): Promise<() => void> => {
    const key = getScopeRunKey(params.scopeType, params.scopeId);
    const prevEntry = scopeQueueAbortRef.current.get(key);
    if (prevEntry) {
      prevEntry.ac.abort();
      scopeQueueAbortRef.current.delete(key);
    }
    const ac = new AbortController();
    scopeQueueAbortRef.current.set(key, { runId: params.runId, ac });
    try {
      const liveProvider =
        providersRef.current.find((p) => p.id === params.provider.id) ?? params.provider;
      const maxConcurrent = getEffectiveConcurrencyLimit(liveProvider);
      const release = await globalProviderSlotQueue.acquire({
        providerId: liveProvider.id,
        maxConcurrent,
        label: params.label,
        signal: ac.signal,
        onQueueChange: ({ position }) => {
          setScopeQueuePosition(params.scopeType, params.scopeId, position);
          if (position > 0) {
            markScopeRun(
              params.scopeType,
              params.scopeId,
              `Очередь провайдера (#${position})…`,
              params.runId,
            );
          }
        },
      });
      setScopeQueuePosition(params.scopeType, params.scopeId, 0);
      if (scopeQueueAbortRef.current.get(key)?.ac === ac) {
        scopeQueueAbortRef.current.delete(key);
      }
      return release;
    } catch (err) {
      setScopeQueuePosition(params.scopeType, params.scopeId, 0);
      if (scopeQueueAbortRef.current.get(key)?.ac === ac) {
        scopeQueueAbortRef.current.delete(key);
      }
      throw err;
    }
  };

  const cancelScopeRun = (st: AppMode, sid: string) => {
    const key = getScopeRunKey(st, sid);
    const queuedEntry = scopeQueueAbortRef.current.get(key);
    if (queuedEntry) {
      queuedEntry.ac.abort();
      scopeQueueAbortRef.current.delete(key);
    }
    setScopeQueuePosition(st, sid, 0);
    const next = cancelScopeRunEntry(activeScopeRunsRef.current, key);
    if (next === activeScopeRunsRef.current) return;
    activeScopeRunsRef.current = next;
    setActiveScopeRuns(next);
  };
  const isScopeRunCancelled = (st: AppMode, sid: string, runId?: number) =>
    isScopeRunStaleOrCancelled(activeScopeRunsRef.current, getScopeRunKey(st, sid), runId);
  const taskStartedAtRef = useRef<Record<string, number>>({});
  const [taskLiveNowMs, setTaskLiveNowMs] = useState<number>(() => Date.now());
  const providersRef = useRef<ProviderConfig[]>(providers);
  providersRef.current = providers;
  const ciPollingInFlightRef = useRef<Set<string>>(new Set());
  const recentGitPushByProjectRef = useRef<Map<string, { pushedAtMs: number; branch?: string }>>(new Map());
  const recordRecentGitPush = (projectId: string, branch?: string) => {
    if (!projectId) return;
    recentGitPushByProjectRef.current.set(projectId, {
      pushedAtMs: Date.now(),
      branch: branch?.trim() || undefined,
    });
  };
  const [composerMention, setComposerMention] = useState<{ text: string; seq: number } | null>(null);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [agentSideTabDesktop, setAgentSideTabDesktop] = useState<AgentSidePanelTab>(() =>
    resolveInitialAgentSideTab(initial.agentSideTabDesktop, false),
  );
  const [agentDesktopPanels, setAgentDesktopPanels] = useState<AgentDesktopPanels>(() =>
    resolveInitialDesktopPanels(initial.agentDesktopPanels, initial.agentSideTabDesktop),
  );
  const [agentPanelOrder, setAgentPanelOrder] = useState<AgentPanelKey[]>(() =>
    sanitizeAgentPanelOrder(initial.agentPanelOrder ?? DEFAULT_AGENT_PANEL_ORDER),
  );
  const [workspaceSplitTree, setWorkspaceSplitTree] = useState<SplitLayoutNode>(() =>
    sanitizeSplitTree(
      initial.workspaceSplitTree,
      resolveInitialDesktopPanels(initial.agentDesktopPanels, initial.agentSideTabDesktop),
    ),
  );
  const [layoutPresetsByTier, setLayoutPresetsByTier] = useState<LayoutPresetsByTier>(() =>
    sanitizeLayoutPresetsByTier(initial.layoutPresetsByTier ?? initial.settings.layoutPresetsByTier),
  );
  const layoutPresetsByTierRef = useRef<LayoutPresetsByTier>(layoutPresetsByTier);
  layoutPresetsByTierRef.current = layoutPresetsByTier;
  const lastWorkspaceTierRef = useRef<WorkspaceWidthTier | null>(null);
  const [filesPanelLayoutMode, setFilesPanelLayoutMode] = useState<FilesPanelLayoutMode>(
    () => initial.filesPanelLayoutMode ?? 'auto',
  );
  const [filesPanelSplitRatio, setFilesPanelSplitRatio] = useState<number>(() =>
    clampFilesSplitRatio(initial.filesPanelSplitRatio ?? DEFAULT_FILES_SPLIT_RATIO),
  );
  const [paneDisplayPrefs, setPaneDisplayPrefs] = useState<PaneDisplayPrefsMap>(() =>
    sanitizePaneDisplayPrefsMap(initial.paneDisplayPrefs ?? initial.settings.paneDisplayPrefs),
  );
  const paneDisplayPrefsRef = useRef<PaneDisplayPrefsMap>(paneDisplayPrefs);
  paneDisplayPrefsRef.current = paneDisplayPrefs;
  const [agentSideTab, setAgentSideTab] = useState<AgentSidePanelTab>(() =>
    resolveInitialAgentSideTab(initial.agentSideTabDesktop, initialVertical),
  );
  const [isResizingColumn, setIsResizingColumn] = useState(false);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [columnProfiles, setColumnProfiles] = useState<ColumnWidthProfiles>(() => {
    try {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
      const tier = getViewportLayoutTier(vw, vh);
      const initTier: DesktopLayoutTier = tier === 'compact' ? 'wide' : tier;
      return parsePersistedColumnWidthProfiles(
        localStorage.getItem(UI_COLUMNS_PROFILES_STORAGE_KEY),
        localStorage.getItem(UI_COLUMNS_STORAGE_KEY),
        initTier,
      );
    } catch {
      return {};
    }
  });
  const currentViewportTier = getViewportLayoutTier(viewportSize.width, viewportSize.height);
  const activeDesktopTier: DesktopLayoutTier =
    currentViewportTier === 'compact' ? 'desktop' : currentViewportTier;
  const columnWidths: DesktopColumnWidths = useMemo(
    () => getWidthsForTier(columnProfiles, activeDesktopTier, viewportSize.width),
    [columnProfiles, activeDesktopTier, viewportSize.width],
  );
  const setColumnWidths = (
    updater:
      | DesktopColumnWidths
      | ((prev: DesktopColumnWidths) => DesktopColumnWidths),
  ) => {
    setColumnProfiles((prev) => {
      const cur = prev[activeDesktopTier] ?? DEFAULT_COLUMN_WIDTHS_BY_TIER[activeDesktopTier];
      const next = typeof updater === 'function' ? updater(cur) : updater;
      return { ...prev, [activeDesktopTier]: next };
    });
  };
  const [agentLimitReachedByProject, setAgentLimitReachedByProject] = useState<
    Record<string, boolean>
  >({});
  const [agentPauseReasonByProject, setAgentPauseReasonByProject] = useState<
    Record<string, 'step_limit' | 'supervisor'>
  >({});
  const [autonomousCountdownByProject, setAutonomousCountdownByProject] = useState<
    Record<string, AutonomousPlanCountdown>
  >({});
  const autonomousCountdownRef = useRef<Record<string, AutonomousPlanCountdown>>({});
  autonomousCountdownRef.current = autonomousCountdownByProject;
  const launchAutonomousPlanContinuationRef = useRef<(projectId: string) => void>(() => {});
  const [pinnedFiles, setPinnedFiles] = useState(true);
  const [editingChat, setEditingChat] = useState<ChatSession | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectSession | null>(null);
  const [editingProjectSection, setEditingProjectSection] = useState<
    'general' | 'watch' | 'sandbox'
  >('general');
  const [planModeSwitchByProject, setPlanModeSwitchByProject] = useState<
    Record<string, PlanModeSwitchPrompt | null>
  >({});
  const [dismissedPlanSwitchKeys, setDismissedPlanSwitchKeys] = useState<Record<string, string>>(
    {},
  );
  const [sandboxProbe, setSandboxProbe] = useState<SandboxProbeResult | null>(null);
  const [sandboxStatusByProject, setSandboxStatusByProject] = useState<
    Record<string, SandboxSessionStatus>
  >({});
  const [sandboxBusyByProject, setSandboxBusyByProject] = useState<Record<string, boolean>>({});
  const sandboxStatusRef = useRef<Record<string, SandboxSessionStatus>>({});
  sandboxStatusRef.current = sandboxStatusByProject;
  const [chatProjectContextEnabled, setChatProjectContextEnabled] = useState<boolean>(false);
  const [chatLinkedProjectId, setChatLinkedProjectId] = useState<string>('');
  const chatProjectContextEnabledRef = useRef<boolean>(chatProjectContextEnabled);
  chatProjectContextEnabledRef.current = chatProjectContextEnabled;
  const chatLinkedProjectIdRef = useRef<string>(chatLinkedProjectId);
  chatLinkedProjectIdRef.current = chatLinkedProjectId;
  const [syncBackups, setSyncBackups] = useState<SyncBackupMeta[]>([]);
  const [syncHistoryOpen, setSyncHistoryOpen] = useState(false);
  const lastSyncPayloadRef = useRef<PortableSettingsPayload | null>(null);
  const initialSyncBase = useMemo(() => loadSyncBaseSnapshot(), []);
  const [activeSyncSnapshotMeta, setActiveSyncSnapshotMeta] = useState<{
    appVersion?: string;
    exportedAt?: string;
    deviceName?: string;
    platform?: PlatformKind;
  } | null>(() =>
    initialSyncBase?.payload
      ? {
          appVersion: initialSyncBase.payload.appVersion,
          exportedAt: initialSyncBase.payload.exportedAt,
          deviceName: initialSyncBase.payload.exportedByDevice,
          platform: initialSyncBase.payload.sourcePlatform,
        }
      : null,
  );
  const syncSnapshotMetaFromPayload = (p?: PortableSettingsPayload | null) => {
    if (!p) return;
    setActiveSyncSnapshotMeta({
      appVersion: p.appVersion,
      exportedAt: p.exportedAt,
      deviceName: p.exportedByDevice,
      platform: p.sourcePlatform,
    });
  };
  const initialKnownSyncBases = useMemo(() => loadKnownSyncBases(), []);
  const syncBaseSnapshotRef = useRef<SyncBaseSnapshot | null>(initialSyncBase);
  const knownSyncBasesRef = useRef<SyncBaseSnapshot[]>(
    initialKnownSyncBases.length > 0
      ? initialKnownSyncBases
      : initialSyncBase
        ? [initialSyncBase]
        : [],
  );
  const hydrationBaselinePayloadRef = useRef<PortableSettingsPayload | null>(null);
  const hydrationBaselinePathsSigRef = useRef<string>('');
  const lastObservedDiskRawRef = useRef<string | null>(null);
  const syncPullInFlightRef = useRef<boolean>(false);
  const syncOpChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const localPortableModifiedAtRef = useRef<string>(
    initialSyncBase?.localModifiedAt || initialSyncBase?.syncedAt || '',
  );
  const [syncConflictState, setSyncConflictState] = useState<{
    analysis: SyncConflictAnalysis;
    localPayload: PortableSettingsPayload;
    incomingPayload: PortableSettingsPayload;
    preMergedPayload?: PortableSettingsPayload;
    filePath: string;
    source: 'sync' | 'import';
  } | null>(null);
  const [osPathSetupState, setOsPathSetupState] = useState<{
    mode: 'batch' | 'single_project';
    missing: MissingOsPathAliasesResult;
  } | null>(null);
  const dismissedProjectPromptIdsRef = useRef<Set<string>>(new Set());
  const [desktopUnreadCount, setDesktopUnreadCount] = useState(0);
  const [desktopUnreadError, setDesktopUnreadError] = useState(false);
  const desktopAttentionFlashRef = useRef<'result' | 'error' | null>(null);
  const [unreadByScope, setUnreadByScope] = useState<ScopeUnreadMap>(() => loadScopeUnreadMap());
  const [lastReplyAtByScope, setLastReplyAtByScope] = useState<ScopeLastReplyMap>(() =>
    loadScopeLastReplyMap(),
  );
  const [archivedCountByScope, setArchivedCountByScope] = useState<Record<string, number>>({});
  const [archivedMessagesByScope, setArchivedMessagesByScope] = useState<
    Record<string, MessageItem[]>
  >({});
  const archivedMessagesByScopeRef = useRef<Record<string, MessageItem[]>>({});
  const [loadingArchiveScope, setLoadingArchiveScope] = useState<string | null>(null);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('hub');
  const [systemLogFocusSeq, setSystemLogFocusSeq] = useState(0);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [feedFindFocusNonce, setFeedFindFocusNonce] = useState(0);
  const [feedScrollToBottomNonce, setFeedScrollToBottomNonce] = useState(0);
  const [sidebarSearchOpen, setSidebarSearchOpen] = useState(false);
  const [sidebarSearchFocusNonce, setSidebarSearchFocusNonce] = useState(0);
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem('mwai_sidebar_pinned_v1');
      if (saved === '0' || saved === 'false') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [fileTreeSearchOpen, setFileTreeSearchOpen] = useState(false);
  const [fileTreeSearchFocusNonce, setFileTreeSearchFocusNonce] = useState(0);
  const [terminalSearchOpen, setTerminalSearchOpen] = useState(false);
  const [terminalSearchFocusNonce, setTerminalSearchFocusNonce] = useState(0);
  const [previewSearchOpen, setPreviewSearchOpen] = useState(false);
  const [previewSearchFocusNonce, setPreviewSearchFocusNonce] = useState(0);
  const [gitSearchOpen, setGitSearchOpen] = useState(false);
  const [gitSearchFocusNonce, setGitSearchFocusNonce] = useState(0);
  const [gitFileFilter, setGitFileFilter] = useState<string | null>(null);
  const [externalFilePreviewRequest, setExternalFilePreviewRequest] =
    useState<GitExternalPreviewRequest | null>(null);
  const [activePreviewFile, setActivePreviewFile] = useState<string | null>(null);
  const [activePreviewCommitHash, setActivePreviewCommitHash] = useState<string | null>(null);
  const previewReqNonceRef = useRef(0);
  const [watchInlineInTopBar, setWatchInlineInTopBar] = useState(false);
  const [planInlineInTopBar, setPlanInlineInTopBar] = useState(false);
  const mainWorkspaceRef = useRef<HTMLElement | null>(null);
  const [measuredWorkspaceWidth, setMeasuredWorkspaceWidth] = useState<number>(0);
  const fallbackWorkspaceWidth = computeAvailableWorkspaceWidth(
    viewportSize.width,
    sidebarPinned,
    columnWidths.sidebar,
  );
  const effectiveWorkspaceWidth =
    measuredWorkspaceWidth > 0 ? measuredWorkspaceWidth : fallbackWorkspaceWidth;
  const activeWorkspaceTier = getWorkspaceWidthTier(effectiveWorkspaceWidth);
  const activeWorkspaceTierRef = useRef<WorkspaceWidthTier>(activeWorkspaceTier);
  activeWorkspaceTierRef.current = activeWorkspaceTier;
  const canUseSplitWorkspace = true;
  void canEnableSplitWorkspace;
  const [topbarDrawerOpen, setTopbarDrawerOpen] = useState(false);
  const [activeSearchZone, setActiveSearchZone] = useState<SearchZone>('feed');
  const lastPointerZoneRef = useRef<SearchZone | null>(null);
  const zoneInteractionSeqRef = useRef(0);
  const lastPointerZoneSeqRef = useRef<{ zone: SearchZone | null; seq: number }>({
    zone: null,
    seq: 0,
  });
  const lastFocusZoneSeqRef = useRef<{ zone: SearchZone | null; seq: number }>({
    zone: null,
    seq: 0,
  });
  const [watchDigestModal, setWatchDigestModal] = useState<{
    open: boolean;
    projectId: string;
    projectName: string;
    filePath: string;
    markdown: string;
  } | null>(null);
  const [diffModalState, setDiffModalState] = useState<{
    attachment: AttachmentItem;
    scopeType: AppMode;
    scopeId: string;
  } | null>(null);
  const [revertingAttachmentId, setRevertingAttachmentId] = useState<string | null>(null);
  const referenceFoldersSyncKey = useMemo(
    () =>
      projects
        .flatMap((p) => p.referenceFolders ?? [])
        .map((f) => f.trim())
        .filter(Boolean)
        .sort()
        .join('\n'),
    [projects],
  );
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const folders = referenceFoldersSyncKey ? referenceFoldersSyncKey.split('\n') : [];
    void invokeBackend('sync_authorized_reference_folders', { folders }).catch(() => {});
  }, [referenceFoldersSyncKey]);
  const watchCheckInFlightRef = useRef<Set<string>>(new Set());
  const watchLastCiStateRef = useRef<
    Map<string, { runId?: number; phase: string; key: string }>
  >(
    (() => {
      try {
        if (typeof localStorage === 'undefined') return new Map();
        const raw = localStorage.getItem('mwai_watch_ci_state_v1');
        if (!raw) return new Map();
        const obj = JSON.parse(raw) as Record<
          string,
          { runId?: number; phase: string; key: string }
        >;
        return new Map(Object.entries(obj));
      } catch {
        return new Map();
      }
    })(),
  );
  const watchRateLimitUntilRef = useRef<Map<string, number>>(new Map());
  const ciAutoRerunStateRef = useRef<
    Map<string, { runKey: string; attempts: number; lastRerunAt: number }>
  >(new Map());
  const telegramPollOffsetRef = useRef<number | null>(null);
  const relayPollOffsetRef = useRef<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [currentVersion, setCurrentVersion] = useState<string>(FALLBACK_APP_VERSION);
  const [nativeDeviceLabel, setNativeDeviceLabel] = useState<string>('');
  const nativeDeviceLabelRef = useRef<string>(nativeDeviceLabel);
  nativeDeviceLabelRef.current = nativeDeviceLabel;
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateOutcome, setUpdateOutcome] = useState<InstallOutcome | null>(null);
  const [manualUpdateMode, setManualUpdateMode] = useState(false);
  const [pendingAndroidApkPath, setPendingAndroidApkPath] = useState<string | null>(null);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [releaseNotesMode, setReleaseNotesMode] = useState<ReleaseNotesModalMode>('full_history');
  const [releaseHistory, setReleaseHistory] = useState<ReleaseHistoryItem[]>(() =>
    mergeReleaseHistory([], changelogRaw),
  );
  const [releaseHistoryLoading, setReleaseHistoryLoading] = useState(false);
  const [releaseHistoryError, setReleaseHistoryError] = useState<string | null>(null);
  const [whatsNewFromVersion, setWhatsNewFromVersion] = useState<string | null>(null);

  const streamTimersRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const streamUnlistenRef = useRef<Map<string, () => void>>(new Map());
  const streamResolversRef = useRef<Map<string, (snap: StreamSnapshot | null) => void>>(new Map());
  const streamLatestSnapRef = useRef<Map<string, StreamSnapshot>>(new Map());
  const previewKeysRef = useRef<Map<string, string>>(new Map());
  const ptyCursorRef = useRef<Map<string, number>>(new Map());
  const autoCheckRanRef = useRef(false);
  const notifiedNewerSyncVersionRef = useRef<string | null>(null);
  const startupSlashRanRef = useRef(false);
  const [ptySessions, setPtySessions] = useState<
    Record<string, { running: boolean; shellName: string }>
  >({});
  const [mcpProbes, setMcpProbes] = useState<Record<string, McpProbeResult>>({});
  const mcpProbesRef = useRef<Record<string, McpProbeResult>>(mcpProbes);
  mcpProbesRef.current = mcpProbes;
  const mcpServersRef = useRef<McpServerConfig[]>(mcpServers);
  mcpServersRef.current = mcpServers;
  const [remoteHostStatus, setRemoteHostStatus] = useState<RemoteHostStatusUi | null>(null);
  const [remoteProbeStatus, setRemoteProbeStatus] = useState<RemoteProbeResultUi | null>(null);
  const [remoteSyncState, setRemoteSyncState] = useState<RemoteSyncState | null>(null);
  const [savedRemoteHosts, setSavedRemoteHosts] = useState<SavedRemoteHostEntry[]>(() =>
    loadSavedRemoteHostsFromStorage(),
  );
  const remoteTokenRef = useRef<string | null>(null);
  const remoteWsRef = useRef<WebSocket | null>(null);
  const remoteAutoStartedRef = useRef(false);
  const processedRemoteCmdIdsRef = useRef<Set<string>>(new Set());
  const lastRemoteBroadcastAtRef = useRef<number>(0);
  const lastRemoteBroadcastSigRef = useRef<string>('');
  const telegramSyncedCommandsTokenRef = useRef<string>('');
  const [capabilityCache, setCapabilityCache] = useState<Record<string, ModelCapabilityRecord>>(
    () => loadCapabilityCache(),
  );
  const capabilityCacheRef = useRef<Record<string, ModelCapabilityRecord>>(capabilityCache);
  capabilityCacheRef.current = capabilityCache;
  const [favoriteModelKeys, setFavoriteModelKeys] = useState<string[]>(() => {
    const loaded = loadFavoriteModelKeys(initial.providers);
    const pollinationsKey = `${POLLINATIONS_PROVIDER_ID}::${POLLINATIONS_DEFAULT_MODEL}`;
    return loaded.includes(pollinationsKey) ? loaded : [pollinationsKey, ...loaded];
  });
  const [defaultModel, setDefaultModel] = useState<DefaultModelRef | null>(() =>
    loadDefaultModel(),
  );
  const defaultModelRef = useRef<DefaultModelRef | null>(defaultModel);
  defaultModelRef.current = defaultModel;
  const [defaultSttModel, setDefaultSttModel] = useState<DefaultSttModelRef | null>(() =>
    loadDefaultSttModel(),
  );
  const defaultSttModelRef = useRef<DefaultSttModelRef | null>(defaultSttModel);
  defaultSttModelRef.current = defaultSttModel;
  const [localWhisperConfig, setLocalWhisperConfig] = useState<LocalWhisperConfig>(() =>
    loadLocalWhisperConfig(),
  );
  const localWhisperConfigRef = useRef<LocalWhisperConfig>(localWhisperConfig);
  localWhisperConfigRef.current = localWhisperConfig;
  const [defaultOcrModel, setDefaultOcrModel] = useState<DefaultOcrModelRef | null>(() =>
    loadDefaultOcrModel(),
  );
  const defaultOcrModelRef = useRef<DefaultOcrModelRef | null>(defaultOcrModel);
  defaultOcrModelRef.current = defaultOcrModel;
  const [localOcrConfig, setLocalOcrConfig] = useState<LocalOcrConfig>(() => loadLocalOcrConfig());
  const localOcrConfigRef = useRef<LocalOcrConfig>(localOcrConfig);
  localOcrConfigRef.current = localOcrConfig;
  const [recentModels, setRecentModels] = useState<RecentModelEntry[]>(() => loadRecentModels());
  const [recentLocalTextUsages, setRecentLocalTextUsages] = useState<
    Record<string, RecentLocalTextUsage>
  >(() => loadRecentLocalTextUsages());
  const recentLocalTextUsagesRef = useRef<Record<string, RecentLocalTextUsage>>(
    recentLocalTextUsages,
  );
  recentLocalTextUsagesRef.current = recentLocalTextUsages;

  const recordLocalTextModelActivity = (
    provider: Pick<ProviderConfig, 'id' | 'isOnline' | 'baseUrl'>,
    modelId: string,
    usedAtMs = Date.now(),
  ) => {
    const cap = capabilityCacheRef.current[`${provider.id}::${modelId}`];
    setRecentLocalTextUsages((prev) => {
      const next = recordRecentLocalTextUsage(prev, provider, modelId, cap, usedAtMs);
      if (next === prev) return prev;
      recentLocalTextUsagesRef.current = next;
      saveRecentLocalTextUsages(next);
      return next;
    });
  };

  const [telegramHookLogs, setTelegramHookLogs] = useState<TelegramHookLogEntry[]>(() =>
    loadTelegramHookLogs(),
  );
  const [telegramUsers, setTelegramUsers] = useState<TelegramUserContact[]>(() =>
    loadTelegramUsers(),
  );

  const telegramHookLogsRef = useRef<TelegramHookLogEntry[]>(telegramHookLogs);
  telegramHookLogsRef.current = telegramHookLogs;
  const telegramHookSyncTimerRef = useRef<number | null>(null);
  const telegramHookSyncInFlightRef = useRef<boolean>(false);

  const syncTelegramHookLogsWithSidecar = async (opts?: {
    forceWrite?: boolean;
    clearedAt?: string;
    overrideEntries?: TelegramHookLogEntry[];
  }) => {
    if (telegramHookSyncInFlightRef.current && !opts?.forceWrite) return;
    const curSettings = settingsRef.current;
    const syncPath = (curSettings.settingsSyncFilePath ?? '').trim();
    if (!syncPath || curSettings.telegramHookLogSyncMode !== 'shared_sidecar') return;

    const sidecarPath = resolveTelegramHookLogFilePath(
      syncPath,
      curSettings.telegramHookLogFilePath,
    );
    if (isTauriRuntime() && !sidecarPath) return;

    telegramHookSyncInFlightRef.current = true;
    try {
      let existingRaw: string | null = null;
      try {
        existingRaw = isTauriRuntime()
          ? await readAbsTextFile(sidecarPath!)
          : localStorage.getItem(TELEGRAM_HOOK_LOG_SHARED_PREVIEW_KEY);
      } catch {
        existingRaw = null;
      }

      const parsed = existingRaw ? parseTelegramHookLogsSidecar(existingRaw) : null;
      const effectiveClearedAt = opts?.clearedAt ?? parsed?.clearedAt;
      const baseEntries = opts?.overrideEntries ?? telegramHookLogsRef.current;
      const merged = opts?.clearedAt
        ? []
        : mergeTelegramHookLogs(baseEntries, parsed?.entries ?? [], {
            clearedAt: effectiveClearedAt,
          });

      const localJson = JSON.stringify(telegramHookLogsRef.current);
      const mergedJson = JSON.stringify(merged);
      if (mergedJson !== localJson) {
        setTelegramHookLogs(merged);
        saveTelegramHookLogs(merged);
      }

      const diskJson = JSON.stringify(parsed?.entries ?? []);
      if (opts?.forceWrite || !parsed || mergedJson !== diskJson || Boolean(opts?.clearedAt)) {
        const serialized = serializeTelegramHookLogsSidecar(merged, {
          deviceName: getClientDeviceLabel(),
          clearedAt: effectiveClearedAt,
        });
        if (isTauriRuntime()) {
          await writeAbsTextFile(sidecarPath!, serialized);
        } else {
          localStorage.setItem(TELEGRAM_HOOK_LOG_SHARED_PREVIEW_KEY, serialized);
        }
      }
    } catch {
      // Keep local logs intact if the shared folder is momentarily locked/offline
    } finally {
      telegramHookSyncInFlightRef.current = false;
    }
  };

  const scheduleTelegramHookLogSync = () => {
    const curSettings = settingsRef.current;
    if (
      curSettings.telegramHookLogSyncMode !== 'shared_sidecar' ||
      !(curSettings.settingsSyncFilePath ?? '').trim()
    ) {
      return;
    }
    if (telegramHookSyncTimerRef.current !== null) {
      window.clearTimeout(telegramHookSyncTimerRef.current);
    }
    telegramHookSyncTimerRef.current = window.setTimeout(() => {
      telegramHookSyncTimerRef.current = null;
      void syncTelegramHookLogsWithSidecar();
    }, 650);
  };

  const recordTelegramHookLog = (
    entry: Omit<TelegramHookLogEntry, 'id' | 'timestamp' | 'deviceName'> & {
      deviceName?: string;
    },
  ) => {
    const devName = entry.deviceName || getClientDeviceLabel();
    setTelegramHookLogs((prev) => {
      const next = appendTelegramHookLog(prev, {
        ...entry,
        deviceName: devName,
      });
      saveTelegramHookLogs(next);
      telegramHookLogsRef.current = next;
      return next;
    });
    scheduleTelegramHookLogSync();
  };

  const handleClearTelegramHookLogs = () => {
    const clearedAt = new Date().toISOString();
    setTelegramHookLogs([]);
    saveTelegramHookLogs([]);
    telegramHookLogsRef.current = [];
    void syncTelegramHookLogsWithSidecar({
      forceWrite: true,
      clearedAt,
      overrideEntries: [],
    });
  };

  // Track visualViewport height/width/offset for smooth resizing and Android soft keyboard adaptation
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const applyViewportVars = () => {
      const vp = getVisualViewportBounds();
      const root = document.documentElement;
      root.style.setProperty('--mwai-vvh', `${Math.round(vp.height)}px`);
      root.style.setProperty('--mwai-vvw', `${Math.round(vp.width)}px`);
      root.style.setProperty('--mwai-vv-top', `${Math.round(vp.offsetTop)}px`);
      const kbOpen = isSoftKeyboardLikelyOpen(window.innerHeight, vp.height);
      if (kbOpen) {
        root.dataset.keyboardOpen = 'true';
      } else {
        delete root.dataset.keyboardOpen;
      }
    };
    applyViewportVars();
    const vv = window.visualViewport;
    window.addEventListener('resize', applyViewportVars);
    vv?.addEventListener('resize', applyViewportVars);
    vv?.addEventListener('scroll', applyViewportVars);
    return () => {
      window.removeEventListener('resize', applyViewportVars);
      vv?.removeEventListener('resize', applyViewportVars);
      vv?.removeEventListener('scroll', applyViewportVars);
    };
  }, []);

  const recordTelegramUserInteraction = (input: {
    chatId: string;
    fromId?: string | null;
    fromName?: string | null;
    action?: string;
    category?: TelegramHookEventCategory;
    isAuthorized: boolean;
  }) => {
    if (!input.chatId.trim()) return;
    setTelegramUsers((prev) => {
      const next = recordTelegramUserContact(prev, input);
      saveTelegramUsers(next);
      return next;
    });
  };

  const handleToggleSaveTelegramUser = (key: string, alias?: string) => {
    setTelegramUsers((prev) => {
      const next = toggleSaveTelegramUser(prev, key, alias);
      saveTelegramUsers(next);
      return next;
    });
  };

  const handleUpdateTelegramUserAlias = (key: string, alias: string) => {
    setTelegramUsers((prev) => {
      const next = updateTelegramUserAlias(prev, key, alias);
      saveTelegramUsers(next);
      return next;
    });
  };

  const handleForgetTelegramUser = (key: string) => {
    setTelegramUsers((prev) => {
      const next = forgetTelegramUser(prev, key);
      saveTelegramUsers(next);
      return next;
    });
  };

  useEffect(() => {
    saveCapabilityCache(capabilityCache);
  }, [capabilityCache]);

  useEffect(() => {
    saveFavoriteModelKeys(favoriteModelKeys);
  }, [favoriteModelKeys]);

  useEffect(() => {
    saveRecentModels(recentModels);
  }, [recentModels]);

  // Track vertical vs desktop & wide multi-column layout reactively
  useEffect(() => {
    const handleResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewportSize({ width: vw, height: vh });
      const nextVertical = isVerticalLayoutViewport(vw, vh);
      const nextWide = isWideMultiColumnViewport(vw, vh);
      setIsWideMultiColumn(nextWide);
      setIsVerticalLayout((prevVertical) => {
        if (prevVertical !== nextVertical) {
          setAgentSideTab(nextVertical ? 'none' : agentSideTabDesktop);
        }
        return nextVertical;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [agentSideTabDesktop]);

  // Measure actual chat/workspace area width (automatically subtracting pinned sidebar width)
  useEffect(() => {
    const el = mainWorkspaceRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const applyWidth = (rawW: number) => {
      const next = Math.round(rawW);
      if (next <= 0) return;
      setMeasuredWorkspaceWidth((prev) => {
        if (
          prev > 0 &&
          Math.abs(prev - next) < 12 &&
          getWorkspaceWidthTier(prev) === getWorkspaceWidthTier(next)
        ) {
          return prev;
        }
        return next;
      });
    };
    applyWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (!w || w <= 0) return;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        applyWidth(w);
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [sidebarPinned]);

  const latestColumnPersistRef = useRef<{
    profiles: typeof columnProfiles;
    widths: typeof columnWidths;
  } | null>(null);
  const columnPersistDirtyRef = useRef(false);

  // Persist per-viewport-tier column width profiles + legacy key for current tier (debounced)
  useEffect(() => {
    latestColumnPersistRef.current = { profiles: columnProfiles, widths: columnWidths };
    columnPersistDirtyRef.current = true;
    const timer = window.setTimeout(() => {
      columnPersistDirtyRef.current = false;
      try {
        localStorage.setItem(UI_COLUMNS_PROFILES_STORAGE_KEY, JSON.stringify(columnProfiles));
        localStorage.setItem(UI_COLUMNS_STORAGE_KEY, JSON.stringify(columnWidths));
      } catch {
        // Ignore storage errors
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [columnProfiles, columnWidths]);

  const startColumnResize = (
    which: keyof DesktopColumnWidths,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const targetEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      targetEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore unsupported capture
    }
    const startX = e.clientX;
    const startWidth = columnWidths[which];
    const isRightSidePanel = which !== 'sidebar';
    const minWorkspaceWidthForSidebar =
      mode === 'agent' && canUseSplitWorkspace
        ? getMinSubtreeSize(workspaceSplitTree).width
        : MIN_FEED_WIDTH_PX;
    const openRightTabs =
      mode === 'agent' && !isVerticalLayout
        ? getActiveDesktopPanelTabs(desktopPanelsFromSplit, true, agentPanelOrder)
        : [];
    const sidebarEl =
      which === 'sidebar'
        ? document.querySelector<HTMLElement>('[data-testid="desktop-sidebar"]')
        : null;

    setIsResizingColumn(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    let finished = false;
    let rafId = 0;
    let pendingVal: number | null = null;
    let committedSidebarWidth: number | null = null;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (which === 'sidebar' && pendingVal !== null) {
        committedSidebarWidth = clampSidebarWidthForWorkspace(
          pendingVal,
          window.innerWidth,
          minWorkspaceWidthForSidebar,
        );
        if (sidebarEl) {
          sidebarEl.style.width = `${committedSidebarWidth}px`;
        }
      }
      setIsResizingColumn(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        targetEl.releasePointerCapture?.(pointerId);
      } catch {
        // ignore if already released
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
      document.removeEventListener('visibilitychange', onUp);
      if (which === 'sidebar' && committedSidebarWidth !== null) {
        const finalWidth = committedSidebarWidth;
        setColumnWidths((prev) => ({ ...prev, sidebar: finalWidth }));
      }
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerType === 'mouse' && moveEvent.buttons === 0) {
        cleanup();
        return;
      }
      const deltaX = moveEvent.clientX - startX;
      const safeStartWidth = startWidth ?? 320;
      pendingVal = isRightSidePanel ? safeStartWidth - deltaX : safeStartWidth + deltaX;
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (pendingVal === null) return;
          const nextVal = pendingVal;
          if (which === 'sidebar') {
            const clampedSidebar = clampSidebarWidthForWorkspace(
              nextVal,
              window.innerWidth,
              minWorkspaceWidthForSidebar,
            );
            committedSidebarWidth = clampedSidebar;
            if (sidebarEl) {
              sidebarEl.style.width = `${clampedSidebar}px`;
            } else {
              setColumnWidths((prev) => ({ ...prev, sidebar: clampedSidebar }));
            }
            return;
          }
          setColumnWidths((prev) =>
            clampDesktopColumnWidths(
              { ...prev, [which]: nextVal },
              window.innerWidth,
              which,
              openRightTabs,
            ),
          );
        });
      }
    };

    const onUp = () => cleanup();

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
    document.addEventListener('visibilitychange', onUp);
  };

  const latestWorkspaceSnapshotRef = useRef<PersistedWorkspace | null>(null);
  const workspaceDirtyRef = useRef(false);
  const latestUiNavSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const uiNavDirtyRef = useRef(false);

  // Persist compact UI navigation state in its own key (debounced + pagehide flush)
  useEffect(() => {
    if (settingsRef.current.remoteConnectedHost?.trim()) return;
    const navPayload = {
      mode,
      activeChatId,
      activeProjectId,
      agentSideTabDesktop,
      agentDesktopPanels,
      agentPanelOrder,
      workspaceSplitTree,
      layoutPresetsByTier,
      filesPanelLayoutMode,
      filesPanelSplitRatio,
      paneDisplayPrefs,
    };
    latestUiNavSnapshotRef.current = navPayload;
    uiNavDirtyRef.current = true;
    const timer = window.setTimeout(() => {
      uiNavDirtyRef.current = false;
      try {
        localStorage.setItem(UI_NAV_STATE_STORAGE_KEY, JSON.stringify(navPayload));
      } catch {
        // Ignore storage quota issues
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    mode,
    activeChatId,
    activeProjectId,
    agentSideTabDesktop,
    agentDesktopPanels,
    agentPanelOrder,
    workspaceSplitTree,
    layoutPresetsByTier,
    filesPanelLayoutMode,
    filesPanelSplitRatio,
    paneDisplayPrefs,
  ]);

  // Persist full workspace to localStorage (debounced so project edits/streaming/resizing never freeze UI + pagehide flush)
  useEffect(() => {
    // Do NOT overwrite local device workspace while viewing a Remote Host workspace!
    if (settings.remoteConnectedHost?.trim()) return;
    const payload: PersistedWorkspace = {
      mode,
      chats: stripBinaryFromChatsForLocalStorage(chats),
      activeChatId,
      projects: stripBinaryFromProjectsForLocalStorage(projects),
      activeProjectId,
      agentSideTabDesktop,
      agentDesktopPanels,
      agentPanelOrder,
      workspaceSplitTree,
      layoutPresetsByTier,
      filesPanelLayoutMode,
      filesPanelSplitRatio,
      paneDisplayPrefs,
      providers,
      selectedProviderId,
      selectedModel,
      reasoningEffort,
      mcpServers,
      slashCommands,
      settings,
    };
    latestWorkspaceSnapshotRef.current = payload;
    workspaceDirtyRef.current = true;
    const timer = window.setTimeout(() => {
      workspaceDirtyRef.current = false;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota issues
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    mode,
    chats,
    activeChatId,
    projects,
    activeProjectId,
    agentSideTabDesktop,
    agentDesktopPanels,
    agentPanelOrder,
    workspaceSplitTree,
    layoutPresetsByTier,
    filesPanelLayoutMode,
    filesPanelSplitRatio,
    paneDisplayPrefs,
    providers,
    selectedProviderId,
    selectedModel,
    reasoningEffort,
    mcpServers,
    slashCommands,
    settings,
  ]);

  useEffect(() => {
    const flushWorkspace = () => {
      try {
        if (columnPersistDirtyRef.current && latestColumnPersistRef.current) {
          columnPersistDirtyRef.current = false;
          localStorage.setItem(
            UI_COLUMNS_PROFILES_STORAGE_KEY,
            JSON.stringify(latestColumnPersistRef.current.profiles),
          );
          localStorage.setItem(
            UI_COLUMNS_STORAGE_KEY,
            JSON.stringify(latestColumnPersistRef.current.widths),
          );
        }
      } catch {
        // Ignore storage quota issues
      }
      if (settingsRef.current.remoteConnectedHost?.trim()) return;
      try {
        if (uiNavDirtyRef.current && latestUiNavSnapshotRef.current) {
          uiNavDirtyRef.current = false;
          localStorage.setItem(
            UI_NAV_STATE_STORAGE_KEY,
            JSON.stringify(latestUiNavSnapshotRef.current),
          );
        }
        if (workspaceDirtyRef.current && latestWorkspaceSnapshotRef.current) {
          workspaceDirtyRef.current = false;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(latestWorkspaceSnapshotRef.current));
        }
      } catch {
        // Ignore storage quota issues
      }
    };
    window.addEventListener('pagehide', flushWorkspace);
    window.addEventListener('beforeunload', flushWorkspace);
    return () => {
      window.removeEventListener('pagehide', flushWorkspace);
      window.removeEventListener('beforeunload', flushWorkspace);
    };
  }, []);

  // Per-scope lossless buffer for large MCP/tool outputs queried via `tool_output_query`
  const toolOutputBuffersRef = useRef<Map<string, ToolOutputBuffer>>(new Map());
  const getScopeToolOutputBuffer = (scopeType: AppMode, scopeId: string): ToolOutputBuffer => {
    const key = `${scopeType}:${scopeId}`;
    let buf = toolOutputBuffersRef.current.get(key);
    if (!buf) {
      buf = new ToolOutputBuffer();
      toolOutputBuffersRef.current.set(key, buf);
    }
    return buf;
  };

  // Hydrate binary attachments (images, voice notes, files) from device/history media cache on demand
  const mediaHydrateSettledRef = useRef<Set<string>>(new Set());
  const mediaHydrateInFlightRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const scopeType: AppMode = mode;
    const scopeId = scopeType === 'chat' ? activeChatId : activeProjectId;
    const scopeMessages =
      scopeType === 'chat'
        ? chats.find((c) => c.id === scopeId)?.messages
        : projects.find((p) => p.id === scopeId)?.messages;
    if (!scopeId || !scopeMessages || scopeMessages.length === 0) return;

    const toHydrate: string[] = [];
    for (const msg of scopeMessages) {
      for (const att of msg.attachments ?? []) {
        if (att.mediaCacheKey && !att.dataUrl) {
          const token = `${scopeType}:${scopeId}:${att.mediaCacheKey}`;
          if (
            !mediaHydrateSettledRef.current.has(token) &&
            !mediaHydrateInFlightRef.current.has(token)
          ) {
            toHydrate.push(token);
          }
        }
      }
    }
    if (toHydrate.length === 0) return;
    for (const token of toHydrate) {
      mediaHydrateInFlightRef.current.add(token);
    }

    void hydrateMessagesMediaCache({
      scopeType,
      scopeId,
      messages: scopeMessages,
      settings: settingsRef.current,
    })
      .then((hydrated) => {
        for (const token of toHydrate) {
          mediaHydrateInFlightRef.current.delete(token);
          mediaHydrateSettledRef.current.add(token);
        }
        if (!hydrated.changed) return;
        const hydratedByMsgId = new Map(hydrated.messages.map((m) => [m.id, m.attachments]));
        if (scopeType === 'chat') {
          setChats((prev) =>
            prev.map((c) =>
              c.id !== scopeId
                ? c
                : {
                    ...c,
                    messages: c.messages.map((m) => {
                      const nextAtts = hydratedByMsgId.get(m.id);
                      if (!nextAtts) return m;
                      return {
                        ...m,
                        attachments: (m.attachments ?? nextAtts).map((orig) => {
                          const found = nextAtts.find((x) => x.id === orig.id);
                          return found && found.dataUrl ? { ...orig, ...found } : orig;
                        }),
                      };
                    }),
                  },
            ),
          );
        } else {
          setProjects((prev) =>
            prev.map((p) =>
              p.id !== scopeId
                ? p
                : {
                    ...p,
                    messages: p.messages.map((m) => {
                      const nextAtts = hydratedByMsgId.get(m.id);
                      if (!nextAtts) return m;
                      return {
                        ...m,
                        attachments: (m.attachments ?? nextAtts).map((orig) => {
                          const found = nextAtts.find((x) => x.id === orig.id);
                          return found && found.dataUrl ? { ...orig, ...found } : orig;
                        }),
                      };
                    }),
                  },
            ),
          );
        }
      })
      .catch(() => {
        for (const token of toHydrate) {
          mediaHydrateInFlightRef.current.delete(token);
        }
      });
  }, [mode, activeChatId, activeProjectId, chats, projects]);

  // Apply Dark/Light/System theme, dynamic accent/gradient CSS variables, and Android native system bars
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const prefersDark = Boolean(media?.matches);
      const isDark =
        settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);
      setNativeSystemBarTheme(isDark);

      const vars = buildThemeCssVars({
        accentColor: settings.accentColor,
        accentIntensity: settings.accentIntensity,
        wallpaperIntensity: settings.wallpaperIntensity,
        wallpaper: settings.wallpaper,
        wallpaperSeed: settings.wallpaperSeed,
        bubbleSurfaceMode: settings.bubbleSurfaceMode,
        bubbleOpacity: settings.bubbleOpacity,
        gradientEnabled: settings.gradientEnabled,
        isDark,
      });
      for (const [key, value] of Object.entries(vars)) {
        root.style.setProperty(key, value);
      }
    };

    applyTheme();
    if (settings.theme === 'system' && media?.addEventListener) {
      media.addEventListener('change', applyTheme);
      return () => media.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [
    settings.theme,
    settings.accentColor,
    settings.accentIntensity,
    settings.wallpaperIntensity,
    settings.wallpaper,
    settings.wallpaperSeed,
    settings.bubbleSurfaceMode,
    settings.bubbleOpacity,
    settings.gradientEnabled,
  ]);

  // Apply real proportional UI scaling via root html font-size (rem) for Landscape & Portrait
  useEffect(() => {
    const root = document.documentElement;
    const orientationQuery = window.matchMedia?.('(orientation: portrait)');

    const applyScale = () => {
      const isPortrait = orientationQuery
        ? orientationQuery.matches
        : window.innerHeight > window.innerWidth;
      const scalePercent = resolveUiScale(
        settings.uiScaleLandscape,
        settings.uiScalePortrait,
        isPortrait,
      );
      root.style.fontSize = `${computeRootFontSizePx(scalePercent)}px`;
    };

    applyScale();
    window.addEventListener('resize', applyScale);
    orientationQuery?.addEventListener?.('change', applyScale);
    return () => {
      window.removeEventListener('resize', applyScale);
      orientationQuery?.removeEventListener?.('change', applyScale);
    };
  }, [settings.uiScaleLandscape, settings.uiScalePortrait]);

  // Cleanup active timers and stream event listeners on unmount
  useEffect(() => {
    const timers = streamTimersRef.current;
    const unlisteners = streamUnlistenRef.current;
    return () => {
      timers.forEach((t) => clearInterval(t));
      timers.clear();
      unlisteners.forEach((fn) => fn());
      unlisteners.clear();
    };
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  };

  const appendLog = (level: SystemLogEntry['level'], module: string, message: string) => {
    setLogs((prev) => [
      { id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, timestamp: formatFullTime(), level, module, message },
      ...prev.slice(0, 99),
    ]);
  };

  const persistChatToDisk = (chat: ChatSession) => {
    if (!isTauriRuntime()) return;
    void invokeBackend<RustChatSession>('save_chat_session', {
      chat: mapUiChatToRust(chat),
    }).catch((err) => {
      appendLog('warn', 'chats::disk', `Не удалось сохранить чат на диск: ${formatError(err, 'error')}`);
    });
  };

  const persistProjectMessagesToDisk = (projectId: string, messages: MessageItem[]) => {
    if (!isTauriRuntime()) return;
    void invokeBackend('save_project_messages', {
      projectId,
      messages: mapUiMessagesToRust(messages),
    }).catch((err) => {
      appendLog(
        'warn',
        'project::disk',
        `Не удалось сохранить историю проекта на диск: ${formatError(err, 'error')}`,
      );
    });
  };

  const refreshArchivedScopeCount = (scopeType: AppMode, scopeId: string) => {
    if (!scopeId) return;
    const key = archiveScopeKey(scopeType, scopeId);
    const loadedLen = archivedMessagesByScopeRef.current[key]?.length ?? 0;
    if (!isTauriRuntime()) {
      const total = readPreviewArchiveMap()[key]?.length ?? 0;
      setArchivedCountByScope((prev) => ({
        ...prev,
        [key]: Math.max(0, total - loadedLen),
      }));
      return;
    }
    void invokeBackend<number>('get_archived_scope_count', {
      scopeType,
      scopeId,
    })
      .then((total) => {
        if (typeof total === 'number' && Number.isFinite(total)) {
          setArchivedCountByScope((prev) => ({
            ...prev,
            [key]: Math.max(0, total - (archivedMessagesByScopeRef.current[key]?.length ?? 0)),
          }));
        }
      })
      .catch(() => {
        // archive is optional
      });
  };

  const archiveOldCompactedMessages = (
    scopeType: AppMode,
    scopeId: string,
    messages: MessageItem[],
  ): MessageItem[] => {
    const { archived, active } = partitionCompactedMessagesForArchive(messages);
    if (archived.length === 0) return messages;
    void pruneScopeMediaCache({
      scopeType,
      scopeId,
      keepMessages: active,
      settings: settingsRef.current,
    });
    const key = archiveScopeKey(scopeType, scopeId);
    if (!isTauriRuntime()) {
      const map = readPreviewArchiveMap();
      const existing = Array.isArray(map[key]) ? map[key] : [];
      const seen = new Set(existing.map((m) => m.id));
      const nextList = [...existing, ...archived.filter((m) => !seen.has(m.id))];
      map[key] = nextList;
      writePreviewArchiveMap(map);
      setArchivedCountByScope((prev) => ({
        ...prev,
        [key]: Math.max(0, nextList.length - (archivedMessagesByScopeRef.current[key]?.length ?? 0)),
      }));
      return active;
    }
    setArchivedCountByScope((prev) => ({
      ...prev,
      [key]: (prev[key] ?? 0) + archived.length,
    }));
    void invokeBackend<number>('archive_scope_messages', {
      scopeType,
      scopeId,
      messages: mapUiMessagesToRust(archived),
    })
      .then((total) => {
        if (typeof total === 'number' && Number.isFinite(total)) {
          setArchivedCountByScope((prev) => ({
            ...prev,
            [key]: Math.max(0, total - (archivedMessagesByScopeRef.current[key]?.length ?? 0)),
          }));
        }
      })
      .catch((err) => {
        appendLog(
          'warn',
          'archive::disk',
          `Не удалось записать архив компактификации: ${formatError(err, 'error')}`,
        );
      });
    return active;
  };

  const handleLoadOlderArchive = (scopeType: AppMode, scopeId: string) => {
    if (!scopeId) return;
    const key = archiveScopeKey(scopeType, scopeId);
    if (loadingArchiveScope === key) return;
    const alreadyLoaded = archivedMessagesByScopeRef.current[key]?.length ?? 0;
    setLoadingArchiveScope(key);

    if (!isTauriRuntime()) {
      const map = readPreviewArchiveMap();
      const all = Array.isArray(map[key]) ? map[key] : [];
      const end = Math.max(0, all.length - alreadyLoaded);
      const start = Math.max(0, end - ARCHIVE_PAGE_SIZE);
      const slice = all.slice(start, end);
      const prevLoaded = archivedMessagesByScopeRef.current[key] ?? [];
      const merged = mergeArchivedWithActiveMessages(slice, prevLoaded);
      archivedMessagesByScopeRef.current = {
        ...archivedMessagesByScopeRef.current,
        [key]: merged,
      };
      setArchivedMessagesByScope(archivedMessagesByScopeRef.current);
      setArchivedCountByScope((prev) => ({ ...prev, [key]: start }));
      setLoadingArchiveScope(null);
      return;
    }

    void invokeBackend<{
      messages: RustChatMessage[];
      total_archived: number;
      remaining: number;
    }>('load_archived_scope_messages', {
      scopeType,
      scopeId,
      beforeCount: alreadyLoaded,
      limit: ARCHIVE_PAGE_SIZE,
    })
      .then((page) => {
        const mapped = mapRustMessagesToUi(Array.isArray(page?.messages) ? page.messages : []);
        const prevLoaded = archivedMessagesByScopeRef.current[key] ?? [];
        const merged = mergeArchivedWithActiveMessages(mapped, prevLoaded);
        archivedMessagesByScopeRef.current = {
          ...archivedMessagesByScopeRef.current,
          [key]: merged,
        };
        setArchivedMessagesByScope(archivedMessagesByScopeRef.current);
        setArchivedCountByScope((prev) => ({
          ...prev,
          [key]: Math.max(0, Number(page?.remaining ?? 0)),
        }));
      })
      .catch((err) => {
        appendLog(
          'warn',
          'archive::load',
          `Не удалось догрузить архивные события: ${formatError(err, 'error')}`,
        );
        showToast('Не удалось догрузить старые события');
      })
      .finally(() => {
        setLoadingArchiveScope((prev) => (prev === key ? null : prev));
      });
  };

  const getDetectedDeviceDefaultLabel = () =>
    detectClientDeviceLabel({
      nativeDeviceName: nativeDeviceLabelRef.current,
      platform: settingsRef.current.platform,
    });

  const getClientDeviceLabel = () =>
    detectClientDeviceLabel({
      customName: settingsRef.current.remoteClientDeviceName,
      nativeDeviceName: nativeDeviceLabelRef.current,
      platform: settingsRef.current.platform,
    });

  const isRemoteClientConnected = () => Boolean(settingsRef.current.remoteConnectedHost?.trim());

  const persistProjectPolicyToDisk = (projectId: string, policy: AgentPolicy) => {
    if (!isTauriRuntime()) return;
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    if (remoteHost) {
      void invokeBackend('remote_set_project_policy', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        projectId,
        policy,
      }).catch((err) => {
        appendLog(
          'warn',
          'remote::client',
          `Не удалось обновить политику на хосте: ${formatError(err, 'error')}`,
        );
      });
      return;
    }
    void invokeBackend('set_project_policy', { projectId, policy }).catch((err) => {
      appendLog(
        'warn',
        'project::disk',
        `Не удалось сохранить политику проекта: ${formatError(err, 'error')}`,
      );
    });
  };

  const hydrateProjectDetails = async (
    projectId: string,
    opts?: { clearFilesOnError?: boolean; notifyOnError?: boolean },
  ) => {
    if (!isTauriRuntime()) return;
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    if (remoteHost) {
      try {
        const entries = await invokeBackend<RustProjectFileEntry[]>('remote_list_project_files', {
          targetUrl: remoteHost,
          token: remoteTokenRef.current || null,
          projectId,
        });
        if (entries) {
          setProjects((prev) =>
            prev.map((p) => (p.id === projectId ? { ...p, files: buildProjectFileTree(entries) } : p)),
          );
        }
      } catch (err) {
        appendLog('warn', 'remote::fs', formatError(err, 'Не удалось прочитать файлы проекта с хоста'));
      }
      return;
    }

    const loadFilesWithAutoUpsert = async (): Promise<{
      entries: RustProjectFileEntry[] | null;
      errorMsg: string | null;
    }> => {
      try {
        const entries = await invokeBackend<RustProjectFileEntry[]>('list_project_files', {
          projectId,
          includeGitignored: Boolean(settingsRef.current.showGitignoredFiles),
        });
        return { entries, errorMsg: null };
      } catch (err) {
        const firstErr = formatError(err, 'Не удалось прочитать файлы проекта');
        if (/Project not found/i.test(firstErr)) {
          const curProj = projectsRef.current.find((p) => p.id === projectId);
          if (curProj) {
            try {
              await invokeBackend('update_project', {
                projectId: curProj.id,
                name: curProj.name,
                description: curProj.description ?? null,
                rootPath: curProj.rootPath,
                gitDirOverride: curProj.gitDirOverride ?? null,
                remoteRepo: curProj.remoteRepo ?? null,
                policy: curProj.policy,
              });
              const retried = await invokeBackend<RustProjectFileEntry[]>('list_project_files', {
                projectId,
                includeGitignored: Boolean(settingsRef.current.showGitignoredFiles),
              });
              return { entries: retried, errorMsg: null };
            } catch (retryErr) {
              return {
                entries: null,
                errorMsg: formatError(retryErr, 'Не удалось прочитать файлы проекта'),
              };
            }
          }
        }
        return { entries: null, errorMsg: firstErr };
      }
    };

    try {
      const [filesOutcome, gitSummary, agentsMd, previewStatus] = await Promise.all([
        loadFilesWithAutoUpsert(),
        invokeBackend<RustGitStatusSummary>('get_project_git_status', { projectId }).catch(() => null),
        invokeBackend<string>('get_project_agents_md', { projectId }).catch(() => null),
        invokeBackend<PreviewServerStatus>('get_project_preview_status', { projectId }).catch(
          () => null,
        ),
      ]);

      if (filesOutcome.errorMsg) {
        appendLog('warn', 'project::fs', filesOutcome.errorMsg);
        if (opts?.notifyOnError) {
          showToast(filesOutcome.errorMsg);
        }
      }

      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const nextAgentsContent =
            typeof agentsMd === 'string' && agentsMd.trim() ? agentsMd : p.agentsMdContent;
          const nextFiles = filesOutcome.entries
            ? buildProjectFileTree(filesOutcome.entries)
            : opts?.clearFilesOnError
              ? []
              : p.files;
          return {
            ...p,
            files: nextFiles,
            gitBranch: gitSummary?.branch || p.gitBranch,
            agentsMdContent: nextAgentsContent,
            hasAgentsMd: Boolean(nextAgentsContent) || p.hasAgentsMd,
            previewRunning: previewStatus ? previewStatus.running : p.previewRunning,
            previewUrl: previewStatus?.running ? previewStatus.url : p.previewUrl,
          };
        }),
      );
    } catch (err) {
      appendLog('warn', 'project::fs', formatError(err, 'Не удалось прочитать проект'));
    }
  };

  const handleTogglePreviewServer = async (start: boolean) => {
    const projectId = activeProject.id;
    if (!isTauriRuntime()) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                previewRunning: start,
                previewUrl: start ? 'http://127.0.0.1:4173/.mwai_preview/index.html' : undefined,
              }
            : p,
        ),
      );
      showToast(start ? 'Локальный сервер .mwai_preview/ запущен (превью)' : 'Сервер превью остановлен');
      return;
    }
    try {
      const status = await invokeBackend<PreviewServerStatus>(
        start ? 'start_project_preview' : 'stop_project_preview',
        { projectId },
      );
      if (status) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  previewRunning: status.running,
                  previewUrl: status.running ? status.url : undefined,
                }
              : p,
          ),
        );
        appendLog(
          'info',
          'project::preview',
          status.running
            ? `Запущен локальный HTTP-сервер превью: ${status.url}${status.gitignoreUpdated ? ' (.mwai_preview/ добавлен в .gitignore)' : ''}`
            : 'Локальный HTTP-сервер превью остановлен',
        );
        showToast(status.running ? `Превью запущено: ${status.url}` : 'Сервер превью остановлен');
      }
    } catch (err) {
      const msg = formatError(err, 'Ошибка управления сервером превью');
      appendLog('error', 'project::preview', msg);
      showToast(msg);
    }
  };

  const handleMigrateExternalHtmlDemo = async (candidate: ExternalHtmlDemoCandidate) => {
    const projectId = activeProject.id;
    const curProj = projectsRef.current.find((p) => p.id === projectId) || activeProject;
    try {
      let transferredHtml: string | null = null;
      if (isTauriRuntime()) {
        for (const item of candidate.filesToTransfer) {
          if (item.isBinary) {
            const payload = await invokeBackend<{ data_base64: string }>('read_project_binary_file', {
              projectId,
              relativePath: item.from,
            });
            if (!payload?.data_base64) {
              throw new Error(`Не удалось прочитать бинарный ресурс ${item.from}`);
            }
            await invokeBackend('write_project_binary_file', {
              projectId,
              relativePath: item.to,
              dataBase64: payload.data_base64,
            });
          } else {
            const content = await invokeBackend<string>('read_project_file', {
              projectId,
              relativePath: item.from,
            });
            if (typeof content !== 'string') {
              throw new Error(`Не удалось прочитать файл ${item.from}`);
            }
            await invokeBackend('write_project_file', {
              projectId,
              relativePath: item.to,
              content,
            });
            if (item.to === '.mwai_preview/index.html') {
              transferredHtml = content;
            }
          }
        }
        if (!curProj.previewRunning) {
          await handleTogglePreviewServer(true);
        }
        void hydrateProjectDetails(projectId);
      } else {
        transferredHtml = buildSimulatedProjectPreviewHtml({
          projectName: curProj.name,
          branch: curProj.gitBranch,
          rootPath: curProj.rootPath,
          policy: curProj.policy,
          filePaths: collectSampleProjectPaths(curProj.files, 20),
          updatedAtLabel: formatFullTime(),
          migratedFrom: candidate.entryPath,
        });
      }

      if (transferredHtml !== null) {
        const nextPreviewHtml = transferredHtml;
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  previewHtml: nextPreviewHtml,
                  previewRunning: true,
                }
              : p,
          ),
        );
      }

      appendLog(
        'info',
        'project::preview',
        `HTML-демо перенесено в .mwai_preview/index.html из ${candidate.entryPath} (${candidate.filesToTransfer.length} файл.)`,
      );
      showToast(`Демо перенесено в .mwai_preview/ из ${candidate.entryPath}`);
    } catch (err) {
      const msg = formatError(err, `Не удалось перенести демо из ${candidate.entryPath}`);
      appendLog('error', 'project::preview', msg);
      showToast(msg);
    }
  };

  const handleGenerateHtmlDemo = (options?: {
    hasExistingDemo?: boolean;
    externalDemo?: ExternalHtmlDemoCandidate | null;
    forceFresh?: boolean;
  }) => {
    const projectId = activeProject.id;
    const curProj = projectsRef.current.find((p) => p.id === projectId) || activeProject;
    const alreadyRunning = activeSlotsRef.current.some(
      (s) => s.scopeType === 'agent' && s.scopeId === projectId,
    );
    if (alreadyRunning) {
      showToast('Агент уже выполняет задачу — дождитесь завершения');
      return;
    }

    const { nextPolicy, switched } = resolvePolicyForHtmlDemoGeneration(curProj.policy);
    if (switched) {
      const nextPortablePolicy = nextPolicy === 'watch' ? curProj.portablePolicy : nextPolicy;
      projectsRef.current = projectsRef.current.map((p) =>
        p.id === projectId
          ? {
              ...p,
              policy: nextPolicy,
              portablePolicy: nextPortablePolicy,
            }
          : p,
      );
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                policy: nextPolicy,
                portablePolicy: nextPortablePolicy,
              }
            : p,
        ),
      );
      persistProjectPolicyToDisk(projectId, nextPolicy);
    }

    if (isTauriRuntime() && !curProj.previewRunning) {
      void handleTogglePreviewServer(true);
    }

    const hasExistingDemo =
      options?.hasExistingDemo ?? !isPlaceholderPreviewHtml(curProj.previewHtml);
    const detectedExternalDemo =
      options?.forceFresh
        ? null
        : options?.externalDemo !== undefined
          ? options.externalDemo
          : !hasExistingDemo
            ? findExternalHtmlDemoCandidate(curProj.files)
            : null;
    const samplePaths = collectSampleProjectPaths(curProj.files, 16);
    const prompt = buildHtmlDemoGenerationPrompt({
      projectName: curProj.name,
      rootPath: curProj.rootPath,
      hasExistingDemo,
      samplePaths,
      externalDemo: detectedExternalDemo,
      forceFresh: options?.forceFresh,
    });

    const isMigrationAction = Boolean(detectedExternalDemo && !hasExistingDemo && !options?.forceFresh);
    appendLog(
      'info',
      'project::preview',
      `${
        isMigrationAction
          ? `Запущен перенос HTML-демо из ${detectedExternalDemo?.entryPath} в .mwai_preview/index.html`
          : hasExistingDemo
            ? 'Запущено обновление HTML-демо (.mwai_preview/index.html)'
            : 'Запущена генерация HTML-демо (.mwai_preview/index.html)'
      } для «${curProj.name}»${switched ? ` (политика → ${nextPolicy})` : ''}`,
    );
    showToast(
      switched
        ? `Режим Build: ${
            isMigrationAction
              ? `переношу ${detectedExternalDemo?.entryPath} в .mwai_preview/`
              : hasExistingDemo
                ? 'обновляю .mwai_preview/index.html'
                : 'создаю .mwai_preview/index.html'
          }`
        : isMigrationAction
          ? `Переношу ${detectedExternalDemo?.entryPath} в .mwai_preview/`
          : hasExistingDemo
            ? 'Обновляю .mwai_preview/index.html'
            : 'Создаю .mwai_preview/index.html',
    );

    handleSendMessage({
      text: prompt,
      noContext: false,
      tempContext: false,
      attachments: [],
      overrideScopeType: 'agent',
      overrideScopeId: projectId,
    });
  };

  const handleApplyChatsFolder = async (
    rawPath: string,
  ): Promise<{ ok: boolean; summary: string; appliedPath?: string }> => {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      return { ok: false, summary: 'Укажите непустой путь к папке чатов.' };
    }
    if (isRemoteClientConnected()) {
      return {
        ok: false,
        summary: 'Отключитесь от Remote Host, чтобы изменить локальную папку хранения чатов.',
      };
    }
    if (!isTauriRuntime()) {
      setSettings((prev) => ({
        ...prev,
        chatsFolder: trimmed,
        platformPaths: {
          ...prev.platformPaths,
          [prev.platform]: {
            ...prev.platformPaths?.[prev.platform],
            chatsFolder: trimmed,
          },
        },
      }));
      const summary = `Папка чатов сохранена: ${trimmed}`;
      showToast(summary);
      return { ok: true, summary, appliedPath: trimmed };
    }
    try {
      const res = await invokeBackend<{
        chats_dir: string;
        chats: RustChatSession[];
        projects?: RustProjectEntry[];
      }>('set_chats_dir', { chatsDir: trimmed });
      if (!res) {
        throw new Error('Не получен ответ от бэкенда для смены папки чатов.');
      }
      const nextChats = Array.isArray(res.chats) ? res.chats.map(mapRustChatToUi) : [];
      setSettings((prev) => ({
        ...prev,
        chatsFolder: res.chats_dir,
        platformPaths: {
          ...prev.platformPaths,
          [prev.platform]: {
            ...prev.platformPaths?.[prev.platform],
            chatsFolder: res.chats_dir,
          },
        },
      }));
      if (nextChats.length > 0) {
        setChats(nextChats);
        setActiveChatId((prevId) =>
          nextChats.some((c) => c.id === prevId) ? prevId : nextChats[0].id,
        );
      } else {
        const sep = res.chats_dir.includes('\\') ? '\\' : '/';
        const cleanDir = res.chats_dir.replace(/[\\/]+$/, '');
        setChats((prev) =>
          prev.map((c) => ({ ...c, storageFile: `${cleanDir}${sep}${c.id}.json` })),
        );
      }
      if (Array.isArray(res.projects) && res.projects.length > 0) {
        const byId = new Map(res.projects.map((rp) => [rp.id, mapRustMessagesToUi(rp.messages || [])]));
        setProjects((prev) =>
          prev.map((p) => {
            const loadedMsgs = byId.get(p.id);
            if (!loadedMsgs || loadedMsgs.length === 0) return p;
            return { ...p, messages: loadedMsgs };
          }),
        );
      }
      archivedMessagesByScopeRef.current = {};
      setArchivedMessagesByScope({});
      setArchivedCountByScope({});
      const summary = `Папка чатов сохранена и применена: ${res.chats_dir}`;
      appendLog('info', 'chats::dir', `${summary} (чатов: ${nextChats.length})`);
      showToast(summary);
      return { ok: true, summary, appliedPath: res.chats_dir };
    } catch (err) {
      const msg = formatError(err, 'Не удалось применить папку чатов');
      appendLog('error', 'chats::dir', msg);
      showToast(msg);
      return { ok: false, summary: msg };
    }
  };

  const handleAddSelfLearningRule = (rule: {
    scope: SelfLearningScope;
    projectId?: string;
    category: SelfLearningCategory;
    ruleText: string;
  }) => {
    setSelfLearningRules((prev) =>
      upsertSelfLearningRule(prev, {
        ...rule,
        source: 'manual',
      }).rules,
    );
    showToast('Правило самообучения сохранено');
  };

  const handleUpdateSelfLearningRule = (ruleId: string, patch: Partial<SelfLearningRule>) => {
    setSelfLearningRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
    );
  };

  const handleDeleteSelfLearningRule = (ruleId: string) => {
    setSelfLearningRules((prev) => prev.filter((r) => r.id !== ruleId));
    showToast('Правило удалено');
  };

  const handleExportActiveMarkdown = () => {
    const md =
      mode === 'chat'
        ? exportChatToMarkdown(activeChat)
        : exportProjectToMarkdown(activeProject);
    const rawName = (mode === 'chat' ? activeChat.title : activeProject.name)
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const filename = `mwai-${mode}-${rawName || 'export'}.md`;
    triggerTextFileDownload(filename, md, 'text/markdown;charset=utf-8');
    showToast(`Экспортирован файл ${filename}`);
  };

  const handleExportChatMarkdownById = (chatId: string) => {
    const target = chats.find((c) => c.id === chatId);
    if (!target) return;
    const md = exportChatToMarkdown(target);
    const rawName = target.title
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const filename = `mwai-chat-${rawName || 'export'}.md`;
    triggerTextFileDownload(filename, md, 'text/markdown;charset=utf-8');
    showToast(`Экспортирован файл ${filename}`);
  };

  const handleExportWorkspaceBackup = () => {
    const json = buildWorkspaceBackupJson({
      appVersion: currentVersion,
      chats,
      projects,
      providers,
      mcpServers,
      slashCommands,
      selfLearningRules,
      settings,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `mwai-backup-${stamp}.json`;
    triggerTextFileDownload(filename, json, 'application/json;charset=utf-8');
    showToast(`Резервная копия сохранена: ${filename}`);
  };

  const handleImportWorkspaceBackup = (rawJson: string): { ok: boolean; summary: string } => {
    try {
      const parsed = parseWorkspaceBackupJson(rawJson);
      if (parsed.chats?.length) setChats(parsed.chats);
      if (parsed.projects?.length) {
        setProjects((prev) => {
          const prevById = new Map(prev.map((p) => [p.id, p]));
          return parsed.projects.map((item) => {
            const existing = prevById.get(item.id);
            return {
              id: item.id,
              name: item.name,
              rootPath: item.rootPath,
              gitBranch: existing?.gitBranch ?? 'main',
              gitDirOverride: item.gitDirOverride,
              policy: item.policy,
              trustedAutoRelease: item.trustedAutoRelease,
              hasAgentsMd: existing?.hasAgentsMd ?? false,
              agentsFilesCount: existing?.agentsFilesCount ?? 0,
              agentsMdContent: existing?.agentsMdContent,
              previewRunning: false,
              previewUrl: null,
              previewHtml: existing?.previewHtml ?? '',
              files: existing?.files ?? [],
              messages: item.messages ?? [],
              approvals: existing?.approvals ?? [],
              ptyLines: existing?.ptyLines ?? [],
              plan: item.plan ?? null,
            };
          });
        });
      }
      if (parsed.slashCommands?.length) setSlashCommands(parsed.slashCommands);
      if (parsed.selfLearningRules?.length) setSelfLearningRules(parsed.selfLearningRules);
      if (parsed.settings) {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
      const summary = `Восстановлено: чатов ${parsed.chats?.length ?? 0}, проектов ${parsed.projects?.length ?? 0}, правил памяти ${parsed.selfLearningRules?.length ?? 0}.`;
      appendLog('info', 'backup::restore', summary);
      showToast(summary);
      return { ok: true, summary };
    } catch (err) {
      const msg = formatError(err, 'Некорректный файл резервной копии JSON');
      appendLog('error', 'backup::restore', msg);
      return { ok: false, summary: msg };
    }
  };

  const recordKnownSyncBase = (snap: SyncBaseSnapshot) => {
    const head = snap.payload.changeHistory?.[0]?.id ?? '';
    const dedupeKey = `${head}::${snap.syncedAt}`;
    const next = [
      snap,
      ...knownSyncBasesRef.current.filter((item) => {
        const itemHead = item.payload.changeHistory?.[0]?.id ?? '';
        return `${itemHead}::${item.syncedAt}` !== dedupeKey;
      }),
    ].slice(0, MAX_KNOWN_SYNC_BASES);
    knownSyncBasesRef.current = next;
    saveKnownSyncBases(next);
  };

  const enqueueSyncOperation = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = syncOpChainRef.current.then(task, task);
    syncOpChainRef.current = run.catch(() => undefined);
    return run;
  };

  const applyMergedProjects = (mergedProjects: ProjectSession[]) => {
    const prevProjects = projectsRef.current;
    setProjects(mergedProjects);
    projectsRef.current = mergedProjects;
    if (
      mergedProjects.length > 0 &&
      !mergedProjects.some((p) => p.id === activeProjectIdRef.current)
    ) {
      activeProjectIdRef.current = mergedProjects[0].id;
      setActiveProjectId(mergedProjects[0].id);
    }
    if (!isTauriRuntime() || isRemoteClientConnected()) return;
    const currentOs = settingsRef.current.platform;
    const nextIds = new Set(mergedProjects.map((p) => p.id));
    void (async () => {
      for (const prev of prevProjects) {
        if (!nextIds.has(prev.id)) {
          await invokeBackend('remove_project', { projectId: prev.id }).catch(() => {});
        }
      }
      // Persist in reverse order sequentially so Rust `insert(0, entry)` preserves list order without concurrent file races
      for (let i = mergedProjects.length - 1; i >= 0; i -= 1) {
        const proj = mergedProjects[i];
        try {
          await invokeBackend('update_project', {
            projectId: proj.id,
            name: proj.name,
            description: proj.description ?? null,
            rootPath: proj.rootPath,
            gitDirOverride: proj.gitDirOverride ?? null,
            remoteRepo: proj.remoteRepo ?? null,
            policy: proj.policy,
          });
          if (proj.rootPath.trim() && isPathCompatibleWithPlatform(proj.rootPath, currentOs)) {
            void hydrateProjectDetails(proj.id, { clearFilesOnError: false });
          }
        } catch {
          // Ignore backend error per project while keeping state intact
        }
      }
    })();
  };

  const getOwnPlatformPathsSig = (s: SettingsState = settingsRef.current): string =>
    JSON.stringify({
      platform: s.platform,
      chatsFolder: (s.chatsFolder || '').trim(),
      projectsContextFolder: (s.projectsContextFolder || '').trim(),
      watchKnowledgeFolder: (s.watchKnowledgeFolder || '').trim(),
    });

  const syncRemoteWatchDevicesFromPayload = (payloadProjects?: PortableProjectSyncEntry[]) => {
    if (!Array.isArray(payloadProjects) || payloadProjects.length === 0) return;
    const ownDevice = getClientDeviceLabel();
    const byId = new Map(payloadProjects.map((p) => [p.id, p]));
    let changed = false;
    const nextProjects = projectsRef.current.map((proj) => {
      const entry = byId.get(proj.id);
      if (!entry) return proj;
      const nextRemote = extractRemoteActiveWatchDevices(entry.watchDevices, ownDevice);
      if (JSON.stringify(proj.remoteWatchDevices ?? []) === JSON.stringify(nextRemote)) {
        return proj;
      }
      changed = true;
      return {
        ...proj,
        remoteWatchDevices: nextRemote.length > 0 ? nextRemote : undefined,
      };
    });
    if (changed) {
      projectsRef.current = nextProjects;
      setProjects(nextProjects);
    }
  };

  const applyPortablePayload = (
    rawJson: string,
    opts?: { skipPathAliasPrompt?: boolean; markAsBaseSync?: boolean; suppressToast?: boolean },
  ): { ok: boolean; summary: string; settings?: SettingsState; projects?: ProjectSession[] } => {
    const prevMcpServers = mcpServersRef.current;
    const merged = parseAndMergePortableSettings(rawJson, {
      settings: settingsRef.current,
      providers: providersRef.current,
      mcpServers: mcpServersRef.current,
      slashCommands: slashCommandsRef.current,
      selfLearningRules: selfLearningRulesRef.current,
      projects: projectsRef.current,
      deviceName: getClientDeviceLabel(),
    });
    const prevChatsFolder = settingsRef.current.chatsFolder;
    lastSyncPayloadRef.current = merged.rawPayload;
    syncSnapshotMetaFromPayload(merged.rawPayload);
    setSettings(merged.settings);
    settingsRef.current = merged.settings;
    setProviders(merged.providers);
    providersRef.current = merged.providers;
    setMcpServers(merged.mcpServers);
    mcpServersRef.current = merged.mcpServers;
    setSlashCommands(merged.slashCommands);
    slashCommandsRef.current = merged.slashCommands;
    setSelfLearningRules(merged.selfLearningRules);
    selfLearningRulesRef.current = merged.selfLearningRules;

    if (isTauriRuntime() && !isRemoteClientConnected()) {
      if (
        merged.settings.chatsFolder.trim() &&
        merged.settings.chatsFolder.trim() !== prevChatsFolder.trim()
      ) {
        void handleApplyChatsFolder(merged.settings.chatsFolder);
      }
      persistSlashCommandsToRust(merged.slashCommands);
      for (const prov of merged.providers) {
        void invokeBackend('upsert_provider', { provider: mapUiProviderToRust(prov) }).catch(
          () => {},
        );
      }
      const nextMcpIds = new Set(merged.mcpServers.map((m) => m.id));
      for (const oldMcp of prevMcpServers) {
        if (!nextMcpIds.has(oldMcp.id)) {
          void invokeBackend('delete_mcp_server', { mcpId: oldMcp.id }).catch(() => {});
        }
      }
      for (const srv of merged.mcpServers) {
        void invokeBackend('upsert_mcp_server', { server: mapUiMcpToRust(srv) }).catch(() => {});
      }
      void invokeBackend('save_self_learning_rules', {
        rules: merged.selfLearningRules,
      }).catch(() => {});
    }

    if (merged.projects) {
      applyMergedProjects(merged.projects);
    }

    const appliedLocalPayload = buildPortableSettingsJson({
      appVersion: currentVersion,
      settings: merged.settings,
      providers: merged.providers,
      mcpServers: merged.mcpServers,
      slashCommands: merged.slashCommands,
      selfLearningRules: merged.selfLearningRules,
      projects: merged.projects ?? projectsRef.current,
      deviceName: getClientDeviceLabel(),
      previousPayload: merged.rawPayload,
    });
    try {
      hydrationBaselinePayloadRef.current = JSON.parse(appliedLocalPayload) as PortableSettingsPayload;
    } catch {
      hydrationBaselinePayloadRef.current = merged.rawPayload;
    }
    hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig(merged.settings);

    const syncedAt = merged.rawPayload.exportedAt || new Date().toISOString();
    const appliedBase: SyncBaseSnapshot = {
      syncedAt,
      localModifiedAt: syncedAt,
      payload: merged.rawPayload,
    };
    recordKnownSyncBase(appliedBase);
    if (opts?.markAsBaseSync !== false) {
      syncBaseSnapshotRef.current = appliedBase;
      localPortableModifiedAtRef.current = syncedAt;
      saveSyncBaseSnapshot(appliedBase);
    }

    if (!opts?.skipPathAliasPrompt) {
      const missing = findMissingOsPathAliases({
        settings: merged.settings,
        projects: merged.projects ?? projectsRef.current,
      });
      if (missing.corePaths.length > 0 || missing.projectPaths.length > 0) {
        setOsPathSetupState({ mode: 'batch', missing });
      }
    }

    appendLog('info', 'settings::import', merged.summary);
    if (!opts?.suppressToast) {
      showToast(merged.summary);
    }
    return {
      ok: true,
      summary: merged.summary,
      settings: merged.settings,
      projects: merged.projects,
    };
  };

  const buildCurrentPortablePayload = (): PortableSettingsPayload => {
    const json = buildPortableSettingsJson({
      appVersion: currentVersion,
      settings: settingsRef.current,
      providers: providersRef.current,
      mcpServers: mcpServersRef.current,
      slashCommands: slashCommandsRef.current,
      selfLearningRules: selfLearningRulesRef.current,
      projects: projectsRef.current,
      deviceName: getClientDeviceLabel(),
      previousPayload: lastSyncPayloadRef.current,
    });
    const parsed = JSON.parse(json) as PortableSettingsPayload;
    if (localPortableModifiedAtRef.current) {
      parsed.exportedAt = localPortableModifiedAtRef.current;
    }
    return parsed;
  };

  const notifyNewerSyncAppVersion = (remoteVersion: string, message: string) => {
    const cleanVer = (remoteVersion || '').trim();
    if (!cleanVer || notifiedNewerSyncVersionRef.current === cleanVer) return;
    notifiedNewerSyncVersionRef.current = cleanVer;
    appendLog('warn', 'settings::sync', message);
    showToast(message);
    if (!updateChecking && !updateInstalling && !updateResult?.has_update) {
      window.setTimeout(() => {
        void runUpdateCheck(true);
      }, 400);
    }
  };

  const importOrCheckConflict = (
    rawJson: string,
    opts: { filePath: string; source: 'sync' | 'import'; silentIfUnchanged?: boolean },
  ): { ok: boolean; summary: string } => {
    try {
      const incomingParsed = JSON.parse(rawJson) as PortableSettingsPayload;
      if (!incomingParsed || typeof incomingParsed !== 'object') {
        return { ok: false, summary: 'Некорректный JSON-файл настроек.' };
      }
      const baseSnap = syncBaseSnapshotRef.current;
      const localPayload = buildCurrentPortablePayload();
      const mergeRes = threeWayMergePortablePayloads({
        basePayload: baseSnap?.payload ?? null,
        knownBases: knownSyncBasesRef.current,
        localPayload,
        incomingPayload: incomingParsed,
        localUpdatedAt: localPortableModifiedAtRef.current,
        targetPlatform: settingsRef.current.platform,
      });

      if (mergeRes.incomingIsNewerAppVersion) {
        const notice = `Общий конфиг создан более новой версией mwai v${incomingParsed.appVersion} (текущая v${currentVersion}). Перезапись заблокирована — совместимые настройки подтянуты локально; обновите приложение.`;
        if (mergeRes.status === 'identical') {
          syncRemoteWatchDevicesFromPayload(mergeRes.mergedPayload.projects);
          lastSyncPayloadRef.current = mergeRes.mergedPayload;
          syncSnapshotMetaFromPayload(incomingParsed);
          hydrationBaselinePayloadRef.current = localPayload;
          hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig();
          notifyNewerSyncAppVersion(incomingParsed.appVersion, notice);
          return { ok: true, summary: notice };
        }
        const applied = applyPortablePayload(rawJson, {
          markAsBaseSync: true,
          suppressToast: true,
        });
        notifyNewerSyncAppVersion(incomingParsed.appVersion, notice);
        return { ok: applied.ok, summary: notice };
      }

      if (mergeRes.status === 'identical') {
        syncRemoteWatchDevicesFromPayload(mergeRes.mergedPayload.projects);
        const syncedAt = incomingParsed.exportedAt || new Date().toISOString();
        const nextBase: SyncBaseSnapshot = {
          syncedAt,
          localModifiedAt: syncedAt,
          payload: incomingParsed,
        };
        lastSyncPayloadRef.current = mergeRes.mergedPayload;
        syncSnapshotMetaFromPayload(incomingParsed);
        syncBaseSnapshotRef.current = nextBase;
        hydrationBaselinePayloadRef.current = localPayload;
        hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig();
        localPortableModifiedAtRef.current = syncedAt;
        saveSyncBaseSnapshot(nextBase);
        recordKnownSyncBase(nextBase);
        return { ok: true, summary: 'Настройки уже актуальны.' };
      }

      if (mergeRes.status === 'stale_incoming' || mergeRes.status === 'keep_local') {
        if (opts.source === 'sync' && opts.filePath) {
          window.setTimeout(() => {
            void handleSyncSettingsWrite(opts.filePath);
          }, 120);
        }
        return {
          ok: true,
          summary: 'Локальная версия содержит более новые изменения — отправляем их в файл синхронизации.',
        };
      }

      if (mergeRes.status === 'conflict') {
        setSyncConflictState({
          analysis: mergeRes.analysis,
          localPayload,
          incomingPayload: incomingParsed,
          preMergedPayload: mergeRes.mergedPayload,
          filePath: opts.filePath,
          source: opts.source,
        });
        const msg = `Обнаружены расходящиеся изменения (${mergeRes.analysis.items.length}) — выберите нужные настройки в окне сверки.`;
        showToast(msg);
        return { ok: true, summary: msg };
      }

      if (mergeRes.status === 'merged') {
        const incomingAt = incomingParsed.exportedAt || new Date().toISOString();
        const diskBase: SyncBaseSnapshot = {
          syncedAt: incomingAt,
          localModifiedAt: incomingAt,
          payload: incomingParsed,
        };
        recordKnownSyncBase(diskBase);
        if (mergeRes.needsWriteBackToDisk) {
          // Record incoming disk state as the common base so subsequent write pushes the local union cleanly
          syncBaseSnapshotRef.current = diskBase;
          saveSyncBaseSnapshot(diskBase);
          localPortableModifiedAtRef.current = new Date().toISOString();
        }
        const autoMergedCount = mergeRes.autoMerged?.length ?? 0;
        const applied = applyPortablePayload(JSON.stringify(mergeRes.mergedPayload), {
          markAsBaseSync: !mergeRes.needsWriteBackToDisk,
          skipPathAliasPrompt: opts.silentIfUnchanged,
          suppressToast:
            autoMergedCount > 0 || (opts.silentIfUnchanged && !mergeRes.needsApplyLocally),
        });
        if (
          applied.ok &&
          autoMergedCount > 0 &&
          !(opts.silentIfUnchanged && !mergeRes.needsApplyLocally)
        ) {
          showToast(`Умное слияние: объединено изменений (${autoMergedCount}) без конфликтов`);
        }
        if (applied.ok && mergeRes.needsWriteBackToDisk && opts.source === 'sync' && opts.filePath) {
          window.setTimeout(() => {
            void handleSyncSettingsWrite(opts.filePath, ['Умное 3-стороннее объединение изменений']);
          }, 150);
        }
        return applied;
      }

      // mergeRes.status === 'pull_incoming'
      return applyPortablePayload(rawJson);
    } catch (err) {
      const msg = formatError(err, 'Не удалось импортировать настройки JSON');
      appendLog('error', 'settings::import', msg);
      return { ok: false, summary: msg };
    }
  };

  const handleExportPortableSettings = () => {
    const json = buildPortableSettingsJson({
      appVersion: currentVersion,
      settings,
      providers,
      mcpServers,
      slashCommands,
      selfLearningRules,
      projects,
      deviceName: getClientDeviceLabel(),
      previousPayload: lastSyncPayloadRef.current,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `mwai-settings-${stamp}.json`;
    triggerTextFileDownload(filename, json, 'application/json;charset=utf-8');
    showToast(`Настройки экспортированы (без токенов): ${filename}`);
  };

  const handleImportPortableSettings = (rawJson: string): { ok: boolean; summary: string } =>
    importOrCheckConflict(rawJson, {
      filePath: settingsRef.current.settingsSyncFilePath || '',
      source: 'import',
    });

  const loadPreviewSyncBackups = (): Array<{ meta: SyncBackupMeta; content: string }> => {
    try {
      const raw = localStorage.getItem(PREVIEW_SYNC_BACKUPS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const handleRefreshSyncBackups = async (pathOverride?: string) => {
    const target = (pathOverride ?? settingsRef.current.settingsSyncFilePath ?? '').trim();
    if (!target) {
      setSyncBackups([]);
      return;
    }
    if (!isTauriRuntime()) {
      setSyncBackups(loadPreviewSyncBackups().map((item) => item.meta));
      return;
    }
    try {
      const list = await listSyncSettingsBackups(target);
      setSyncBackups(list);
    } catch {
      // Ignore listing failure if backup dir doesn't exist yet
    }
  };

  const handleSyncSettingsWrite = async (
    filePath: string,
    changeSummaryOverride?: string[],
    opts?: { forceOverwrite?: boolean },
  ): Promise<{ ok: boolean; summary: string }> =>
    enqueueSyncOperation(async () => {
      const target = filePath.trim();
      if (!target) {
        return { ok: false, summary: 'Укажите путь к файлу синхронизации.' };
      }
      const deviceName = getClientDeviceLabel();
      const curSettings = settingsRef.current;

      let existingDiskRaw: string | null = null;
      let previousPayload: PortableSettingsPayload | null = lastSyncPayloadRef.current;
      let diskPayload: PortableSettingsPayload | null = null;
      let diskReadError: string | null = null;
      try {
        existingDiskRaw = isTauriRuntime()
          ? await readAbsTextFile(target)
          : localStorage.getItem(PREVIEW_SYNC_FILE_KEY);
        if (existingDiskRaw && existingDiskRaw.trim()) {
          diskPayload = JSON.parse(existingDiskRaw) as PortableSettingsPayload;
          // Always merge against the freshest disk snapshot (preserves watchDevices & unknown fields from other devices)
          if (!opts?.forceOverwrite || !previousPayload) {
            previousPayload = diskPayload;
          }
        }
      } catch (err) {
        const msg = formatError(err, 'Не удалось прочитать файл синхронизации');
        // Distinguish "file truly does not exist yet" from transient OneDrive/Syncthing sharing locks or partial JSON writes
        const isNotFound = /not found|no such file|os error 2\b|os error 3\b|не найден/i.test(msg);
        if (!isNotFound && (lastObservedDiskRawRef.current || syncBaseSnapshotRef.current)) {
          diskReadError = msg;
        }
        existingDiskRaw = null;
        diskPayload = null;
      }

      if (diskReadError && !opts?.forceOverwrite) {
        appendLog('warn', 'settings::sync', `Файл занят или обновляется облаком — запись отложена (${diskReadError})`);
        return { ok: false, summary: 'Файл синхронизации временно занят облачным клиентом — повтор автоматически.' };
      }

      const ownPathsChanged =
        hydrationBaselinePathsSigRef.current !== '' &&
        getOwnPlatformPathsSig(curSettings) !== hydrationBaselinePathsSigRef.current;

      let prebuiltWriteJson: string | null = null;
      let isPureWatchPresenceWrite = false;
      if (!opts?.forceOverwrite && existingDiskRaw && diskPayload) {
        try {
          const localPayload = buildCurrentPortablePayload();
          const guard = analyzeSyncWriteGuard({
            basePayload: syncBaseSnapshotRef.current?.payload ?? null,
            knownBases: knownSyncBasesRef.current,
            localPayload,
            diskPayload,
            localUpdatedAt: localPortableModifiedAtRef.current,
            currentDeviceName: deviceName,
            targetPlatform: curSettings.platform,
          });

          if (guard.action === 'noop' && !ownPathsChanged) {
            lastObservedDiskRawRef.current = existingDiskRaw;
            lastSyncPayloadRef.current = diskPayload;
            syncSnapshotMetaFromPayload(diskPayload);
            hydrationBaselinePayloadRef.current = localPayload;
            hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig(curSettings);
            const syncedAt = diskPayload.exportedAt || new Date().toISOString();
            const nextBase: SyncBaseSnapshot = {
              syncedAt,
              localModifiedAt: syncedAt,
              payload: diskPayload,
            };
            syncBaseSnapshotRef.current = nextBase;
            localPortableModifiedAtRef.current = syncedAt;
            saveSyncBaseSnapshot(nextBase);
            recordKnownSyncBase(nextBase);
            return { ok: true, summary: guard.reason };
          }

          if (guard.action === 'conflict') {
            setSyncConflictState({
              analysis: guard.analysis,
              localPayload,
              incomingPayload: diskPayload,
              preMergedPayload: guard.preMergedPayload,
              filePath: target,
              source: 'sync',
            });
            showToast(guard.reason);
            return { ok: false, summary: guard.reason };
          }

          if (guard.action === 'pull_only') {
            lastObservedDiskRawRef.current = existingDiskRaw;
            const pulled = applyPortablePayload(existingDiskRaw, {
              suppressToast: Boolean(guard.blockedByNewerAppVersion),
            });
            if (guard.blockedByNewerAppVersion) {
              notifyNewerSyncAppVersion(diskPayload.appVersion, guard.reason);
            } else {
              appendLog('info', 'settings::sync', `${guard.reason} (${pulled.summary})`);
            }
            return { ok: pulled.ok, summary: guard.reason };
          }

          if (guard.action === 'merge_and_write') {
            if (haveSamePortableContent(localPayload, diskPayload)) {
              syncRemoteWatchDevicesFromPayload(diskPayload.projects);
              if (!ownPathsChanged) {
                // Pure Watch presence update: write directly without touching unrelated settings or metadata
                prebuiltWriteJson = guard.mergedJson;
                isPureWatchPresenceWrite = Boolean(guard.isPureWatchPresenceUpdate);
              }
            } else {
              applyPortablePayload(guard.mergedJson, {
                markAsBaseSync: false,
                skipPathAliasPrompt: true,
                suppressToast: true,
              });
            }
            previousPayload = diskPayload;
          }
        } catch {
          // Ignore unparseable existing file and continue writing
        }
      }

      const latestSettings = settingsRef.current;
      const json =
        prebuiltWriteJson ??
        buildPortableSettingsJson({
          appVersion: currentVersion,
          settings: latestSettings,
          providers: providersRef.current,
          mcpServers: mcpServersRef.current,
          slashCommands: slashCommandsRef.current,
          selfLearningRules: selfLearningRulesRef.current,
          projects: projectsRef.current,
          deviceName,
          previousPayload,
          changeSummaryOverride,
        });
      const parsedWritten = JSON.parse(json) as PortableSettingsPayload;
      lastSyncPayloadRef.current = parsedWritten;

      if (!isTauriRuntime()) {
        try {
          if (!isPureWatchPresenceWrite) {
            const prevContent = localStorage.getItem(PREVIEW_SYNC_FILE_KEY);
            if (prevContent) {
              const prevParsed = JSON.parse(prevContent) as Partial<PortableSettingsPayload>;
              const prevDevice = prevParsed.exportedByDevice || deviceName;
              const prevPlatform = prevParsed.sourcePlatform || latestSettings.platform;
              const stamp = new Date().toISOString();
              const id = `preview-bak-${Date.now()}`;
              const existing = loadPreviewSyncBackups();
              const prevLatestChange = prevParsed.changeHistory?.[0]?.changes?.join(', ') || '';
              const nextEntries = [
                {
                  meta: {
                    file_name: `${stamp.slice(0, 19).replace(/[:T]/g, '-')}_${prevPlatform}_${prevDevice.slice(0, 18)}.json`,
                    path: id,
                    saved_at: prevParsed.exportedAt || stamp,
                    device_name: prevDevice,
                    platform: prevPlatform,
                    size_bytes: prevContent.length,
                    summary: prevLatestChange || 'Снимок настроек',
                  },
                  content: prevContent,
                },
                ...existing,
              ].slice(0, 12);
              localStorage.setItem(PREVIEW_SYNC_BACKUPS_KEY, JSON.stringify(nextEntries));
              setSyncBackups(nextEntries.map((e) => e.meta));
            }
          }
          localStorage.setItem(PREVIEW_SYNC_FILE_KEY, json);
          lastObservedDiskRawRef.current = json;
          hydrationBaselinePayloadRef.current = parsedWritten;
          hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig(latestSettings);
          const syncedAt = parsedWritten.exportedAt || new Date().toISOString();
          const nextBase: SyncBaseSnapshot = {
            syncedAt,
            localModifiedAt: syncedAt,
            payload: parsedWritten,
          };
          syncBaseSnapshotRef.current = nextBase;
          syncSnapshotMetaFromPayload(parsedWritten);
          localPortableModifiedAtRef.current = syncedAt;
          saveSyncBaseSnapshot(nextBase);
          recordKnownSyncBase(nextBase);
          setSettings((prev) => {
            const next = {
              ...prev,
              settingsSyncLastSyncedAt: syncedAt,
              settingsSyncHistory: parsedWritten.changeHistory ?? prev.settingsSyncHistory,
              platformPaths: parsedWritten.platformPaths ?? prev.platformPaths,
            };
            settingsRef.current = next;
            return next;
          });
          const summary = isPureWatchPresenceWrite
            ? 'Статус активности Watch обновлён'
            : `Синхронизировано без секретов (превью-зеркало ${target})`;
          if (!isPureWatchPresenceWrite) {
            appendLog('info', 'settings::sync', summary);
          }
          return { ok: true, summary };
        } catch (err) {
          return { ok: false, summary: formatError(err, 'Не удалось сохранить превью-конфиг.') };
        }
      }

      try {
        let backups: SyncBackupMeta[] | null = null;
        if (isPureWatchPresenceWrite) {
          await writeAbsTextFile(target, json);
        } else {
          backups = await writeSyncSettingsWithBackup({
            path: target,
            content: json,
            deviceName,
            platform: latestSettings.platform,
          });
          if (!backups) {
            return { ok: false, summary: 'Не удалось записать файл синхронизации.' };
          }
          setSyncBackups(backups);
        }
        lastObservedDiskRawRef.current = json;
        hydrationBaselinePayloadRef.current = parsedWritten;
        hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig(latestSettings);
        const syncedAt = parsedWritten.exportedAt || new Date().toISOString();
        const nextBase: SyncBaseSnapshot = {
          syncedAt,
          localModifiedAt: syncedAt,
          payload: parsedWritten,
        };
        syncBaseSnapshotRef.current = nextBase;
        syncSnapshotMetaFromPayload(parsedWritten);
        localPortableModifiedAtRef.current = syncedAt;
        saveSyncBaseSnapshot(nextBase);
        recordKnownSyncBase(nextBase);
        setSettings((prev) => {
          const next = {
            ...prev,
            settingsSyncLastSyncedAt: syncedAt,
            settingsSyncHistory: parsedWritten.changeHistory ?? prev.settingsSyncHistory,
            platformPaths: parsedWritten.platformPaths ?? prev.platformPaths,
          };
          settingsRef.current = next;
          return next;
        });
        const summary = isPureWatchPresenceWrite
          ? `Обновлён Watch-пульс устройства в ${target}`
          : `Синхронизировано без секретов в ${target} (резервных копий: ${backups?.length ?? 0})`;
        if (!isPureWatchPresenceWrite) {
          appendLog('info', 'settings::sync', summary);
        }
        return { ok: true, summary };
      } catch (err) {
        return { ok: false, summary: formatError(err, 'Не удалось записать файл синхронизации.') };
      }
    });

  const handleSyncSettingsRead = async (
    filePath: string,
    opts?: { silentIfUnchanged?: boolean; skipRawCache?: boolean },
  ): Promise<{ ok: boolean; summary: string }> =>
    enqueueSyncOperation(async () => {
      const target = filePath.trim();
      if (!target) {
        return { ok: false, summary: 'Укажите путь к файлу синхронизации.' };
      }
      if (!isTauriRuntime()) {
        const content = localStorage.getItem(PREVIEW_SYNC_FILE_KEY);
        if (!content) {
          return {
            ok: false,
            summary: 'Превью-файл синхронизации ещё не записан. Нажмите «Записать сейчас».',
          };
        }
        lastObservedDiskRawRef.current = content;
        await handleRefreshSyncBackups(target);
        return importOrCheckConflict(content, {
          filePath: target,
          source: 'sync',
          silentIfUnchanged: opts?.silentIfUnchanged,
        });
      }
      try {
        const content = await readAbsTextFile(target);
        if (content === null || !content.trim()) {
          return { ok: false, summary: 'Не удалось прочитать файл синхронизации.' };
        }
        if (!opts?.skipRawCache && opts?.silentIfUnchanged && content === lastObservedDiskRawRef.current) {
          return { ok: true, summary: 'Файл синхронизации не изменился.' };
        }
        const prevRaw = lastObservedDiskRawRef.current;
        const result = importOrCheckConflict(content, {
          filePath: target,
          source: 'sync',
          silentIfUnchanged: opts?.silentIfUnchanged,
        });
        if (result.ok) {
          lastObservedDiskRawRef.current = content;
          void handleRefreshSyncBackups(target);
        } else if (prevRaw) {
          lastObservedDiskRawRef.current = prevRaw;
        }
        return result;
      } catch (err) {
        return { ok: false, summary: formatError(err, 'Не удалось прочитать файл синхронизации.') };
      }
    });

  const handleRestoreSyncBackup = async (
    backupPath: string,
  ): Promise<{ ok: boolean; summary: string }> => {
    const target = (settingsRef.current.settingsSyncFilePath ?? '').trim();
    if (!backupPath.trim()) {
      return { ok: false, summary: 'Не указан путь к резервной копии.' };
    }
    try {
      let raw: string | null = null;
      if (!isTauriRuntime()) {
        const entry = loadPreviewSyncBackups().find((item) => item.meta.path === backupPath);
        raw = entry?.content ?? null;
      } else {
        raw = await restoreSyncSettingsBackup(backupPath);
      }
      if (!raw) {
        return { ok: false, summary: 'Не удалось прочитать выбранную резервную копию.' };
      }
      const imported = applyPortablePayload(raw, { skipPathAliasPrompt: true });
      if (!imported.ok) return imported;
      if (target) {
        window.setTimeout(() => {
          void handleSyncSettingsWrite(target, ['Откат из резервной копии'], { forceOverwrite: true });
        }, 120);
      }
      return {
        ok: true,
        summary: `Откат выполнен: ${imported.summary}`,
      };
    } catch (err) {
      return { ok: false, summary: formatError(err, 'Не удалось откатить настройки из копии.') };
    }
  };

  // Refresh available backup versions when sync file path changes or Settings/History opens
  useEffect(() => {
    const syncPath = (settings.settingsSyncFilePath ?? '').trim();
    if (!syncPath) {
      setSyncBackups([]);
      return;
    }
    if ((settingsOpen && settingsSection === 'data_sync') || syncHistoryOpen) {
      void handleRefreshSyncBackups(syncPath);
    }
  }, [settings.settingsSyncFilePath, settingsOpen, settingsSection, syncHistoryOpen]);

  // Seed realistic demo shared config metadata, multi-device history, and .backups in web preview only
  useEffect(() => {
    if (isTauriRuntime()) return;
    try {
      if (localStorage.getItem(PREVIEW_SYNC_DEMO_SEEDED_KEY) === '1') return;
      if ((settingsRef.current.settingsSyncFilePath ?? '').trim()) return;
      const seed = buildPreviewSyncDemoSeed(currentVersion, {
        providers: providersRef.current,
        mcpServers: mcpServersRef.current,
        slashCommands: slashCommandsRef.current,
        selfLearningRules: selfLearningRulesRef.current,
      });
      localStorage.setItem(PREVIEW_SYNC_DEMO_SEEDED_KEY, '1');
      localStorage.setItem(PREVIEW_SYNC_FILE_KEY, seed.activeJson);
      localStorage.setItem(PREVIEW_SYNC_BACKUPS_KEY, JSON.stringify(seed.backups));
      const nextBase: SyncBaseSnapshot = {
        syncedAt: seed.syncedAt,
        localModifiedAt: seed.syncedAt,
        payload: seed.activePayload,
      };
      saveSyncBaseSnapshot(nextBase);
      recordKnownSyncBase(nextBase);
      syncBaseSnapshotRef.current = nextBase;
      lastObservedDiskRawRef.current = seed.activeJson;
      lastSyncPayloadRef.current = seed.activePayload;
      localPortableModifiedAtRef.current = seed.syncedAt;
      syncSnapshotMetaFromPayload(seed.activePayload);
      setSyncBackups(seed.backups.map((b) => b.meta));
      setSettings((prev) => ({
        ...prev,
        settingsSyncEnabled: true,
        settingsSyncFilePath: seed.filePath,
        settingsSyncLastSyncedAt: seed.syncedAt,
        settingsSyncHistory: seed.history,
      }));
    } catch {
      // Ignore storage failure in restricted browser contexts
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeSyncConfigMeta: ActiveSyncConfigMeta | null = useMemo(
    () =>
      buildActiveSyncConfigMeta({
        filePath: settings.settingsSyncFilePath,
        enabled: settings.settingsSyncEnabled,
        currentAppVersion: currentVersion,
        snapshot: activeSyncSnapshotMeta,
        fallbackExportedAt: settings.settingsSyncLastSyncedAt,
        fallbackHistory: settings.settingsSyncHistory,
      }),
    [
      settings.settingsSyncFilePath,
      settings.settingsSyncEnabled,
      settings.settingsSyncLastSyncedAt,
      settings.settingsSyncHistory,
      currentVersion,
      activeSyncSnapshotMeta,
    ],
  );

  // Merge shared Telegram/webhook events sidecar when enabled or opening Watch/Telegram settings
  useEffect(() => {
    const syncPath = (settings.settingsSyncFilePath ?? '').trim();
    if (!syncPath || settings.telegramHookLogSyncMode !== 'shared_sidecar') return;
    void syncTelegramHookLogsWithSidecar();
    if (settingsOpen && settingsSection === 'watch_telegram') {
      const id = window.setInterval(() => {
        void syncTelegramHookLogsWithSidecar();
      }, 8000);
      return () => window.clearInterval(id);
    }
  }, [
    settings.settingsSyncFilePath,
    settings.telegramHookLogSyncMode,
    settings.telegramHookLogFilePath,
    settingsOpen,
    settingsSection,
  ]);

  const getProjectGitAuth = (
    proj?: Pick<ProjectSession, 'gitConnectionId' | 'remoteRepo'> | null,
    overrideConnectionId?: string,
  ) => {
    const conn = overrideConnectionId
      ? resolveGitConnectionById(overrideConnectionId, settingsRef.current)
      : resolveProjectGitConnection(proj, settingsRef.current);
    return {
      connection: conn,
      gitService: conn.service || 'github',
      gitServiceUrl: conn.url || null,
      gitServiceToken: conn.token || null,
    };
  };

  const handleVerifyGitConnection = async (conn: {
    id?: string;
    service: GitServiceKind;
    url: string;
    token: string;
  }): Promise<{ ok: boolean; owner?: string; summary: string }> => {
    const token = conn.token.trim();
    if (!token) {
      return { ok: false, summary: 'Укажите токен доступа для проверки подключения.' };
    }
    if (isTauriRuntime()) {
      try {
        const res = await invokeBackend<{
          ok: boolean;
          service: string;
          url: string;
          owner?: string | null;
          summary: string;
        }>('verify_git_connection', {
          gitService: conn.service,
          gitServiceUrl: conn.url || null,
          gitServiceToken: token,
        });
        if (res) {
          const cleanOwner = sanitizeGitOwner(res.owner) || extractOwnerFromGitVerifySummary(res.summary) || undefined;
          appendLog('info', 'git::identity', res.summary);
          return { ok: Boolean(res.ok), owner: cleanOwner, summary: res.summary };
        }
      } catch (err) {
        const msg = formatError(err, 'Ошибка проверки подключения к Git-сервису');
        appendLog('error', 'git::identity', msg);
        return { ok: false, summary: msg };
      }
    }
    return probeGitConnectionOwnerViaFetch({
      service: conn.service,
      url: conn.url,
      token,
    });
  };

  // Quietly resolve authenticated Owner login for any Git connection that has a token but no saved owner yet
  // (for example, right after upgrading from <= v0.8.12 with an existing PAT).
  const autoProbedGitConnKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (isTauriRuntime() && !hydratedFromDiskRef.current) return;
    const conns = ensureGitConnections(settings);
    const pending = conns.filter((c) => {
      if (!c.token?.trim() || sanitizeGitOwner(c.owner)) return false;
      const probeKey = `${c.id}:${c.service}:${c.url}:${c.token.slice(-6)}`;
      return !autoProbedGitConnKeysRef.current.has(probeKey);
    });
    if (pending.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const conn of pending) {
        if (cancelled) break;
        const probeKey = `${conn.id}:${conn.service}:${conn.url}:${conn.token!.slice(-6)}`;
        autoProbedGitConnKeysRef.current.add(probeKey);
        const res = await handleVerifyGitConnection({
          id: conn.id,
          service: conn.service,
          url: conn.url,
          token: conn.token!,
        });
        if (cancelled || !res.ok || !res.owner) continue;
        setSettings((prev) => {
          const currentList = ensureGitConnections(prev);
          const nextList = currentList.map((item) =>
            item.id === conn.id && !sanitizeGitOwner(item.owner)
              ? { ...item, owner: res.owner, verifiedAt: new Date().toISOString() }
              : item,
          );
          return {
            ...prev,
            ...syncLegacyGitFieldsFromConnections(nextList),
          };
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.gitConnections, settings.gitServiceToken, settings.gitService, settings.gitServiceUrl]);

  const handleApplyGitIdentity = async (
    authorName: string,
    authorEmail: string,
    service?: string,
    serviceUrl?: string,
    serviceToken?: string,
  ): Promise<{ ok: boolean; summary: string; owner?: string }> => {
    if (!authorName.trim() && !authorEmail.trim() && !(serviceToken || '').trim()) {
      return { ok: false, summary: 'Укажите имя, email автора Git или токен сервиса.' };
    }
    const defaultConn = getDefaultGitConnection(settings);
    if (!isTauriRuntime()) {
      if ((serviceToken || '').trim()) {
        const probe = await probeGitConnectionOwnerViaFetch({
          service: (service as GitServiceKind) || defaultConn.service,
          url: serviceUrl ?? defaultConn.url,
          token: serviceToken,
        });
        return probe;
      }
      return {
        ok: false,
        summary:
          'Сохранено в настройках. Применение git config и живая проверка подключения к Git-сервису выполняются в десктопной версии Tauri.',
      };
    }
    try {
      const msg =
        (await invokeBackend<string>('apply_git_identity', {
          rootPath: activeProject?.rootPath || null,
          gitDirOverride: activeProject?.gitDirOverride || null,
          authorName,
          authorEmail,
          gitService: service || defaultConn.service || 'github',
          gitServiceUrl: serviceUrl ?? defaultConn.url ?? null,
          gitServiceToken: serviceToken ?? defaultConn.token ?? null,
        })) ?? 'Параметры Git применены и проверены';
      const owner = extractOwnerFromGitVerifySummary(msg) || undefined;
      showToast(msg);
      appendLog('info', 'git::identity', msg);
      return { ok: true, summary: msg, owner };
    } catch (err) {
      const msg = formatError(err, 'Ошибка применения или проверки подключения Git');
      appendLog('error', 'git::identity', msg);
      return { ok: false, summary: msg };
    }
  };

  const portableProjectsSyncSig = useMemo(
    () =>
      JSON.stringify(
        projects.map((p) => ({
          id: p.id,
          name: p.name,
          rootPath: p.rootPath,
          gitDirOverride: p.gitDirOverride || '',
          remoteRepo: p.remoteRepo || '',
          gitConnectionId: p.gitConnectionId || '',
          extraRemoteTargets: p.extraRemoteTargets ?? [],
          description: p.description || '',
          policy: p.policy === 'watch' ? (p.portablePolicy ?? 'auto') : p.policy,
          trustedAutoRelease: Boolean(p.trustedAutoRelease),
          permissions: p.permissions,
          crossAccess: p.crossAccess,
          watchConfig: stripPortableWatchConfig(p.watchConfig),
          platformPaths: p.platformPaths,
        })),
      ),
    [projects],
  );

  const watchPresenceSyncSig = useMemo(
    () =>
      projects
        .map((p) => {
          const active = p.policy === 'watch' && Boolean(p.watchState?.running);
          if (!active) return `${p.id}:0`;
          const intervalSec = p.watchConfig?.intervalSec ?? 60;
          const beatMs = getWatchHeartbeatIntervalMs(intervalSec);
          const lastCheckMs = p.watchState?.lastCheckAt ? Date.parse(p.watchState.lastCheckAt) : 0;
          const beatBucket =
            Number.isFinite(lastCheckMs) && lastCheckMs > 0
              ? Math.floor(lastCheckMs / beatMs)
              : 0;
          return `${p.id}:1:${intervalSec}:${beatBucket}`;
        })
        .join('|'),
    [projects],
  );

  const prevWatchPresenceSigRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevWatchPresenceSigRef.current === null) {
      prevWatchPresenceSigRef.current = watchPresenceSyncSig;
      return;
    }
    if (prevWatchPresenceSigRef.current === watchPresenceSyncSig) return;
    prevWatchPresenceSigRef.current = watchPresenceSyncSig;
    if (!isTauriRuntime() || !hydratedFromDiskRef.current) return;
    if (settingsRef.current.remoteConnectedHost?.trim()) return;
    if (syncConflictState) return;
    const syncPath = (settingsRef.current.settingsSyncFilePath ?? '').trim();
    if (!settingsRef.current.settingsSyncEnabled || !syncPath) return;
    const timer = window.setTimeout(() => {
      if (settingsRef.current.remoteConnectedHost?.trim()) return;
      void handleSyncSettingsWrite(syncPath);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [watchPresenceSyncSig, syncConflictState]);

  const hasUnsyncedPortableChanges = (): boolean => {
    const currentLocal = buildCurrentPortablePayload();
    const baseline = hydrationBaselinePayloadRef.current ?? syncBaseSnapshotRef.current?.payload;
    const contentChanged = baseline ? !haveSamePortableContent(currentLocal, baseline) : false;
    const pathsChanged =
      hydrationBaselinePathsSigRef.current !== '' &&
      getOwnPlatformPathsSig() !== hydrationBaselinePathsSigRef.current;
    return contentChanged || pathsChanged;
  };

  // Track local modification timestamp for smart 3-way cloud sync conflict checks
  useEffect(() => {
    if (isTauriRuntime() && !hydratedFromDiskRef.current) return;
    if (settingsRef.current.remoteConnectedHost?.trim()) return;
    if (!hasUnsyncedPortableChanges()) return;
    localPortableModifiedAtRef.current = new Date().toISOString();
  }, [
    mcpServers,
    providers,
    selfLearningRules,
    portableProjectsSyncSig,
    settings.accentColor,
    settings.accentIntensity,
    settings.autoCompactThresholdPct,
    settings.allowLocalShellTool,
    settings.localShellToolMode,
    settings.bubbleOpacity,
    settings.bubbleSurfaceMode,
    settings.chatsFolder,
    settings.generationParams,
    settings.gitAuthorEmail,
    settings.gitAuthorName,
    settings.gitService,
    settings.gitServiceUrl,
    settings.gitConnections,
    settings.gradientEnabled,
    settings.maxAgentSteps,
    settings.modelContextOverrides,
    settings.modelReasoningOverrides,
    settings.modelModalityOverrides,
    settings.notificationChannels,
    settings.projectsContextFolder,
    settings.promptTemplates,
    settings.soundsEnabled,
    settings.telegramConfig,
    settings.theme,
    settings.uiScaleLandscape,
    settings.uiScalePortrait,
    settings.unlimitedAgentSteps,
    settings.wallpaper,
    settings.wallpaperIntensity,
    settings.wallpaperSeed,
    settings.watchAiAnalysis,
    settings.watchKnowledgeFolder,
    settings.webSearchEnabled,
    slashCommands,
  ]);

  // Auto-write secret-free settings to the configured local sync file (only when local portable state truly changed)
  useEffect(() => {
    if (!isTauriRuntime() || !hydratedFromDiskRef.current) return;
    if (settings.remoteConnectedHost?.trim()) return;
    if (syncConflictState) return;
    const syncPath = (settings.settingsSyncFilePath ?? '').trim();
    if (!settings.settingsSyncEnabled || !syncPath) return;
    if (!hasUnsyncedPortableChanges()) return;
    const timer = window.setTimeout(() => {
      if (settingsRef.current.remoteConnectedHost?.trim()) return;
      if (!hasUnsyncedPortableChanges()) return;
      void handleSyncSettingsWrite(syncPath);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [
    currentVersion,
    mcpServers,
    providers,
    selfLearningRules,
    portableProjectsSyncSig,
    syncConflictState,
    settings.accentColor,
    settings.accentIntensity,
    settings.autoCompactThresholdPct,
    settings.allowLocalShellTool,
    settings.localShellToolMode,
    settings.bubbleOpacity,
    settings.bubbleSurfaceMode,
    settings.chatsFolder,
    settings.generationParams,
    settings.gitAuthorEmail,
    settings.gitAuthorName,
    settings.gitService,
    settings.gitServiceUrl,
    settings.gitConnections,
    settings.gradientEnabled,
    settings.maxAgentSteps,
    settings.modelContextOverrides,
    settings.modelReasoningOverrides,
    settings.modelModalityOverrides,
    settings.notificationChannels,
    settings.projectsContextFolder,
    settings.promptTemplates,
    settings.remoteConnectedHost,
    settings.settingsSyncEnabled,
    settings.settingsSyncFilePath,
    settings.soundsEnabled,
    settings.telegramConfig,
    settings.theme,
    settings.uiScaleLandscape,
    settings.uiScalePortrait,
    settings.unlimitedAgentSteps,
    settings.wallpaper,
    settings.wallpaperIntensity,
    settings.wallpaperSeed,
    settings.watchAiAnalysis,
    settings.watchKnowledgeFolder,
    settings.webSearchEnabled,
    slashCommands,
  ]);

  // Auto-pull incoming changes from OneDrive/Syncthing sync file on window focus and fast 4s watcher
  useEffect(() => {
    if (!isTauriRuntime() || !hydratedFromDiskRef.current) return;
    if (settings.remoteConnectedHost?.trim()) return;
    if (syncConflictState) return;
    const syncPath = (settings.settingsSyncFilePath ?? '').trim();
    if (!settings.settingsSyncEnabled || !syncPath) return;

    const runBackgroundPull = async () => {
      if (syncPullInFlightRef.current || settingsRef.current.remoteConnectedHost?.trim()) return;
      syncPullInFlightRef.current = true;
      try {
        await handleSyncSettingsRead(syncPath, { silentIfUnchanged: true });
      } finally {
        syncPullInFlightRef.current = false;
      }
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void runBackgroundPull();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const startupFollowupId = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden') {
        void runBackgroundPull();
      }
    }, 1_500);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void runBackgroundPull();
    }, 4_000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearTimeout(startupFollowupId);
      window.clearInterval(intervalId);
    };
  }, [
    hydratedReady,
    settings.settingsSyncEnabled,
    settings.settingsSyncFilePath,
    settings.remoteConnectedHost,
    syncConflictState,
  ]);

  const handleCreateManualPlan = (goal: string, steps: string[]) => {
    const plan = createProjectPlan({
      title: goal.slice(0, 64),
      goal,
      steps: steps.map((title) => ({ title })),
    });
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, plan } : p)),
    );
    showToast(`Создан план (${plan.steps.length} шагов)`);
  };

  const handleUpdatePlanStepStatus = (stepId: string, status: PlanStepStatus) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id || !p.plan) return p;
        return { ...p, plan: updatePlanStep(p.plan, stepId, { status }) };
      }),
    );
  };

  const handleUpdatePlanSubStepStatus = (
    stepId: string,
    subStepId: string,
    status: PlanStepStatus,
  ) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id || !p.plan) return p;
        return { ...p, plan: updatePlanSubStep(p.plan, stepId, subStepId, { status }) };
      }),
    );
  };

  const clearAutonomousCountdown = (projectId: string) => {
    setAutonomousCountdownByProject((prev) => {
      if (!prev[projectId]) return prev;
      const next = { ...prev };
      delete next[projectId];
      return next;
    });
  };

  const scheduleAutonomousPlanContinuation = (
    projectId: string,
    explicitPlan?: ProjectTaskPlan | null,
    completedStageTitle?: string,
  ) => {
    if (!settingsRef.current.autonomousPlanExecution) return;
    const curProj = projectsRef.current.find((p) => p.id === projectId);
    if (!curProj) return;
    if (curProj.policy !== 'auto' && curProj.policy !== 'build') return;
    if (curProj.approvals.some((a) => a.status === 'pending')) return;
    const planToCheck = explicitPlan ?? curProj.plan;
    if (!planToCheck || planToCheck.questionnaire?.status === 'pending') return;
    const nextAutoStep = findNextAutonomousPlanStep(planToCheck);
    if (!nextAutoStep) return;

    const delaySec = clampAutonomousPlanDelaySec(
      settingsRef.current.autonomousPlanDelaySec ?? 60,
    );
    if (delaySec === 0) {
      appendLog(
        'info',
        'agent::plan',
        `Автопереход к следующему этапу ${nextAutoStep.pathLabel}: ${nextAutoStep.title} (без отсрочки)`,
      );
      window.setTimeout(() => {
        launchAutonomousPlanContinuationRef.current(projectId);
      }, 250);
      return;
    }

    const countdownEntry: AutonomousPlanCountdown = {
      projectId,
      planId: planToCheck.id,
      planTitle: planToCheck.title,
      nextStepId: nextAutoStep.stepId,
      nextStepTitle: nextAutoStep.title,
      nextStepPath: nextAutoStep.pathLabel,
      ...(completedStageTitle ? { completedStageTitle } : {}),
      totalSec: delaySec,
      remainingSec: delaySec,
      startedAt: Date.now(),
    };
    setAutonomousCountdownByProject((prev) => ({
      ...prev,
      [projectId]: countdownEntry,
    }));
    appendLog(
      'info',
      'agent::plan',
      `Запланирован автопереход к этапу ${nextAutoStep.pathLabel} («${nextAutoStep.title}») через ${delaySec} с`,
    );
  };

  const handleToggleAutonomousPlanExecution = (enabled: boolean) => {
    setSettings((prev) => ({
      ...prev,
      autonomousPlanExecution: enabled,
    }));
    if (!enabled) {
      setAutonomousCountdownByProject({});
    }
    showToast(
      enabled
        ? 'Автопереход между этапами плана включён'
        : 'Автопереход между этапами плана выключен',
    );
  };

  const handleSplitPlanStep = (stepId: string, substeps: string[]) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id || !p.plan) return p;
        return { ...p, plan: splitPlanStep(p.plan, stepId, substeps) };
      }),
    );
    showToast(`Этап разбит на подэтапы (${substeps.length})`);
  };

  const handleRemovePlanStep = (stepId: string, subStepId?: string) => {
    let removedLabel: string | undefined;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id || !p.plan) return p;
        const outcome = removePlanStep(p.plan, stepId, { subStepIdOrIndex: subStepId });
        if (!outcome.removedLabel) return p;
        removedLabel = outcome.removedLabel;
        if (outcome.plan.steps.length === 0) {
          clearAutonomousCountdown(p.id);
          return { ...p, plan: undefined };
        }
        return { ...p, plan: outcome.plan };
      }),
    );
    if (removedLabel) {
      showToast(`Удалено из плана: ${removedLabel}`);
    }
  };

  const handleClearPlan = (options?: { archive?: boolean }) => {
    const shouldArchive = Boolean(options?.archive);
    clearAutonomousCountdown(activeProject.id);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id) return p;
        const nextHistory =
          shouldArchive && p.plan
            ? archivePlanIntoHistory(p.planHistory, p.plan, 'manual')
            : p.planHistory;
        return { ...p, plan: undefined, planHistory: nextHistory };
      }),
    );
    showToast(shouldArchive ? 'План перенесён в историю' : 'План задачи удалён');
  };

  const handleRestoreHistoryPlan = (planId: string) => {
    clearAutonomousCountdown(activeProject.id);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id) return p;
        const target = (p.planHistory ?? []).find((item) => item.id === planId);
        if (!target) return p;
        let nextHistory = removePlanFromHistory(p.planHistory, planId);
        if (p.plan) {
          nextHistory = archivePlanIntoHistory(nextHistory, p.plan, 'manual');
        }
        const restored = { ...target, archivedAt: undefined, archiveReason: undefined };
        return { ...p, plan: restored, planHistory: nextHistory };
      }),
    );
    showToast('План восстановлен из истории');
  };

  const handleDeleteHistoryPlan = (planId: string) => {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProject.id
          ? { ...p, planHistory: removePlanFromHistory(p.planHistory, planId) }
          : p,
      ),
    );
    showToast('План удалён из истории');
  };

  const handleClearPlanHistory = () => {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, planHistory: [] } : p)),
    );
    showToast('История планов очищена');
  };

  const handleOpenPlanQuestionnaire = () => {
    if (canUseSplitWorkspace) {
      if (!collectTreePanels(workspaceSplitTree).includes('plan')) {
        handleToggleDesktopPanel('plan');
      }
    } else {
      handleChangeAgentSideTab('plan');
    }
    setFocusPlanQuestionnaireNonce((n) => n + 1);
  };

  const handleSubmitPlanQuestionnaire = (answers: PlanQuestionAnswer[]) => {
    const projectId = activeProject.id;
    const curProj = projectsRef.current.find((p) => p.id === projectId) || activeProject;
    if (!curProj.plan?.questionnaire) return;
    const qId = curProj.plan.questionnaire.id;
    const outcome = submitPlanQuestionnaireAnswers(curProj.plan, answers);
    projectsRef.current = projectsRef.current.map((p) =>
      p.id === projectId
        ? {
            ...p,
            plan: outcome.plan,
            messages: p.messages.map((m) =>
              m.planQuestionnaireCard?.questionnaireId === qId
                ? {
                    ...m,
                    planQuestionnaireCard: {
                      ...m.planQuestionnaireCard,
                      status: 'submitted',
                      summaryMarkdown: outcome.summaryMarkdown,
                    },
                  }
                : m,
            ),
          }
        : p,
    );
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              plan: outcome.plan,
              messages: p.messages.map((m) =>
                m.planQuestionnaireCard?.questionnaireId === qId
                  ? {
                      ...m,
                      planQuestionnaireCard: {
                        ...m.planQuestionnaireCard,
                        status: 'submitted',
                        summaryMarkdown: outcome.summaryMarkdown,
                      },
                    }
                  : m,
              ),
            }
          : p,
      ),
    );
    appendLog('info', 'agent::plan', 'Пользователь отправил ответы на уточняющие вопросы плана');
    showToast('Ответы отправлены агенту');
    handleSendMessage({
      text: outcome.promptDirective,
      noContext: false,
      tempContext: false,
      attachments: [],
    });
  };

  const handleStartPlanExecution = () => {
    const projectId = activeProject.id;
    const curProj = projectsRef.current.find((p) => p.id === projectId) || activeProject;
    if (!curProj.plan) return;
    const unblocked = unblockPlanStepsForExecution(curProj.plan, {
      activateFirstPending: true,
    });
    const startedPlan = {
      ...unblocked.plan,
      executionStartedAt: nowIsoTimestamp(),
      updatedAt: nowIsoTimestamp(),
    };
    const nextPolicy: AgentPolicy = curProj.policy === 'plan' ? 'auto' : curProj.policy;
    projectsRef.current = projectsRef.current.map((p) =>
      p.id === projectId
        ? {
            ...p,
            plan: startedPlan,
            policy: nextPolicy,
            portablePolicy: nextPolicy === 'watch' ? p.portablePolicy : nextPolicy,
          }
        : p,
    );
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              plan: startedPlan,
              policy: nextPolicy,
              portablePolicy: nextPolicy === 'watch' ? p.portablePolicy : nextPolicy,
            }
          : p,
      ),
    );
    setPlanModeSwitchByProject((prev) => ({ ...prev, [projectId]: null }));
    if (curProj.policy === 'plan') {
      persistProjectPolicyToDisk(projectId, nextPolicy);
    }
    appendLog(
      'info',
      'agent::plan',
      `Запущено выполнение утверждённого плана (${startedPlan.steps.length} шаг., policy=${nextPolicy}${unblocked.unblockedCount > 0 ? `, снято блокеров: ${unblocked.unblockedCount}` : ''})`,
    );
    showToast('Приступаю к выполнению плана');
    handleSendMessage({
      text: 'План утверждён. Приступай к выполнению шагов плана по порядку, обновляя статусы шагов и подшагов.',
      noContext: false,
      tempContext: false,
      attachments: [],
    });
  };

  const handleSwitchPlanModeAndExecute = (targetPolicy: 'build' | 'auto') => {
    const projectId = activeProject.id;
    const curProj = projectsRef.current.find((p) => p.id === projectId) || activeProject;
    const unblocked = curProj.plan
      ? unblockPlanStepsForExecution(curProj.plan, { activateFirstPending: true })
      : null;
    const nextPlan = unblocked
      ? {
          ...unblocked.plan,
          executionStartedAt: curProj.plan?.executionStartedAt ?? nowIsoTimestamp(),
          updatedAt: nowIsoTimestamp(),
        }
      : curProj.plan;
    projectsRef.current = projectsRef.current.map((p) =>
      p.id === projectId
        ? {
            ...p,
            policy: targetPolicy,
            portablePolicy: targetPolicy,
            plan: nextPlan,
          }
        : p,
    );
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              policy: targetPolicy,
              portablePolicy: targetPolicy,
              plan: nextPlan,
            }
          : p,
      ),
    );
    setPlanModeSwitchByProject((prev) => ({ ...prev, [projectId]: null }));
    setDismissedPlanSwitchKeys((prev) => {
      if (!(projectId in prev)) return prev;
      const next = { ...prev };
      delete next[projectId];
      return next;
    });
    persistProjectPolicyToDisk(projectId, targetPolicy);
    const modeLabel = targetPolicy === 'build' ? 'Build' : 'Auto';
    appendLog(
      'info',
      'agent::plan',
      `Переход Plan → ${modeLabel} по запросу пользователя${unblocked && unblocked.unblockedCount > 0 ? ` (снято блокеров: ${unblocked.unblockedCount})` : ''}`,
    );
    showToast(`Режим переключён на ${modeLabel} — запускаю выполнение плана`);
    handleSendMessage({
      text: `Режим переключён на ${modeLabel}. Блокеры режима Plan сняты — приступай к выполнению открытых шагов плана по порядку, обновляя статусы шагов и подшагов.`,
      noContext: false,
      tempContext: false,
      attachments: [],
    });
  };

  const handleProbeSandbox = async (): Promise<SandboxProbeResult> => {
    if (!isTauriRuntime()) {
      const previewProbe: SandboxProbeResult = {
        available: true,
        dockerAvailable: true,
        dockerVersion: 'Docker 27.x (веб-превью)',
        podmanAvailable: false,
        preferredRuntime: 'docker',
        message:
          'Веб-превью: эмуляция контейнерной песочницы (в десктопном Tauri используется локальный Docker или Podman).',
      };
      setSandboxProbe(previewProbe);
      return previewProbe;
    }
    try {
      const res = await invokeBackend<SandboxProbeResult>('sandbox_probe');
      if (res) {
        setSandboxProbe(res);
        return res;
      }
    } catch (err) {
      const fallback: SandboxProbeResult = {
        available: false,
        dockerAvailable: false,
        podmanAvailable: false,
        preferredRuntime: null,
        message: formatError(err, 'Не удалось проверить Docker/Podman'),
      };
      setSandboxProbe(fallback);
      return fallback;
    }
    const emptyRes: SandboxProbeResult = {
      available: false,
      dockerAvailable: false,
      podmanAvailable: false,
      preferredRuntime: null,
      message: 'Docker и Podman не обнаружены',
    };
    setSandboxProbe(emptyRes);
    return emptyRes;
  };

  const handleStartSandbox = async (projectId: string, configOverride?: ProjectSandboxConfig) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const cfg = normalizeProjectSandboxConfig(
      configOverride ?? proj.sandboxConfig,
      flattenProjectFilePaths(proj.files),
    );
    if (configOverride) {
      projectsRef.current = projectsRef.current.map((p) =>
        p.id === projectId ? { ...p, sandboxConfig: cfg } : p,
      );
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, sandboxConfig: cfg } : p)),
      );
    }
    setSandboxBusyByProject((prev) => ({ ...prev, [projectId]: true }));
    try {
      if (!isTauriRuntime()) {
        const runtime = cfg.runtime === 'podman' ? 'podman' : 'docker';
        const status: SandboxSessionStatus = {
          projectId,
          running: true,
          runtime,
          image: cfg.image,
          containerName: buildSandboxContainerName(projectId, 'preview'),
          mountMode: cfg.mountMode,
          networkDisabled: Boolean(cfg.networkDisabled),
          startedAt: nowIsoTimestamp(),
          setupOutput: cfg.setupCommand
            ? `[sandbox] Превью-инициализация выполнена: ${cfg.setupCommand}`
            : null,
        };
        setSandboxStatusByProject((prev) => ({ ...prev, [projectId]: status }));
        const stamp = formatFullTime();
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  ptyLines: [
                    ...p.ptyLines,
                    stampPtyLine(
                      `[sandbox] Контейнер ${status.containerName} запущен (${cfg.image}, режим: ${cfg.mountMode === 'isolated_copy' ? 'изолированная копия' : 'проект + временные кэши'}).`,
                      stamp,
                    ),
                  ].slice(-400),
                }
              : p,
          ),
        );
        showToast(`Песочница запущена (${cfg.image})`);
        return;
      }

      const status = await invokeBackend<SandboxSessionStatus>('sandbox_start', {
        projectId,
        runtime: cfg.runtime,
        image: cfg.image,
        mountMode: cfg.mountMode,
        ephemeralDirs: cfg.ephemeralDirs,
        setupCommand: cfg.setupCommand || null,
        networkDisabled: Boolean(cfg.networkDisabled),
      });
      if (status) {
        setSandboxStatusByProject((prev) => ({ ...prev, [projectId]: status }));
        const stamp = formatFullTime();
        const extraLines = [
          stampPtyLine(
            `[sandbox] Контейнер ${status.containerName ?? ''} запущен (${status.image ?? cfg.image}, ${status.runtime ?? 'docker'}).`,
            stamp,
          ),
        ];
        if (status.setupOutput?.trim()) {
          extraLines.push(
            ...stampPtyLines(
              status.setupOutput
                .trim()
                .split('\n')
                .slice(0, 20)
                .map((l) => `[sandbox] ${l}`),
              stamp,
            ),
          );
        }
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? { ...p, ptyLines: [...p.ptyLines, ...extraLines].slice(-400) }
              : p,
          ),
        );
        appendLog(
          'info',
          'sandbox',
          `Песочница запущена для ${proj.name}: ${status.image ?? cfg.image} (${status.containerName ?? ''})`,
        );
        showToast(`Песочница запущена (${status.image ?? cfg.image})`);
      }
    } catch (err) {
      const msg = formatError(err, 'Не удалось запустить песочницу');
      appendLog('error', 'sandbox', msg);
      showToast(msg);
      const stamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                ptyLines: [...p.ptyLines, stampPtyLine(`[sandbox] Ошибка запуска: ${msg}`, stamp)].slice(
                  -400,
                ),
              }
            : p,
        ),
      );
    } finally {
      setSandboxBusyByProject((prev) => ({ ...prev, [projectId]: false }));
    }
  };

  const handleStopSandbox = async (projectId: string) => {
    setSandboxBusyByProject((prev) => ({ ...prev, [projectId]: true }));
    try {
      if (isTauriRuntime()) {
        const res = await invokeBackend<SandboxSessionStatus>('sandbox_stop', { projectId });
        if (res) {
          setSandboxStatusByProject((prev) => ({ ...prev, [projectId]: res }));
        } else {
          setSandboxStatusByProject((prev) => ({
            ...prev,
            [projectId]: { projectId, running: false },
          }));
        }
      } else {
        setSandboxStatusByProject((prev) => ({
          ...prev,
          [projectId]: { projectId, running: false },
        }));
      }
      const stamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                ptyLines: [
                  ...p.ptyLines,
                  stampPtyLine(
                    '[sandbox] Контейнер остановлен и удалён вместе с временными томами.',
                    stamp,
                  ),
                ].slice(-400),
              }
            : p,
        ),
      );
      appendLog('info', 'sandbox', `Песочница остановлена и очищена (${projectId})`);
      showToast('Песочница остановлена и очищена');
    } catch (err) {
      const msg = formatError(err, 'Не удалось остановить песочницу');
      appendLog('error', 'sandbox', msg);
      showToast(msg);
    } finally {
      setSandboxBusyByProject((prev) => ({ ...prev, [projectId]: false }));
    }
  };

  launchAutonomousPlanContinuationRef.current = (projectId: string) => {
    clearAutonomousCountdown(projectId);
    const curProj = projectsRef.current.find((p) => p.id === projectId);
    if (!curProj?.plan) return;
    if (curProj.policy !== 'auto' && curProj.policy !== 'build') return;
    if (curProj.plan.questionnaire?.status === 'pending') return;
    if (curProj.approvals.some((a) => a.status === 'pending')) return;
    const scopeRunKey = getScopeRunKey('agent', projectId);
    if (activeScopeRunsRef.current[scopeRunKey]) return;
    const nextStep = findNextAutonomousPlanStep(curProj.plan);
    if (!nextStep) return;
    appendLog(
      'info',
      'agent::plan',
      `Запуск следующего этапа плана (${nextStep.pathLabel}: ${nextStep.title}) в автономном режиме`,
    );
    handleSendMessage({
      text: buildAutonomousPlanStepDirective(curProj.plan, nextStep),
      noContext: false,
      tempContext: false,
      attachments: [],
      overrideScopeType: 'agent',
      overrideScopeId: projectId,
    });
  };

  const hasActiveAutonomousCountdowns = Object.keys(autonomousCountdownByProject).length > 0;
  useEffect(() => {
    if (!hasActiveAutonomousCountdowns) return;
    const timer = window.setInterval(() => {
      if (!settingsRef.current.autonomousPlanExecution) {
        setAutonomousCountdownByProject({});
        return;
      }
      const dueProjects: string[] = [];
      setAutonomousCountdownByProject((prev) => {
        const entries = Object.entries(prev);
        if (entries.length === 0) return prev;
        let changed = false;
        const next: Record<string, AutonomousPlanCountdown> = {};
        for (const [pid, entry] of entries) {
          const nextSec = Math.max(0, entry.remainingSec - 1);
          changed = true;
          if (nextSec <= 0) {
            dueProjects.push(pid);
          } else {
            next[pid] = { ...entry, remainingSec: nextSec };
          }
        }
        return changed ? next : prev;
      });
      for (const pid of dueProjects) {
        window.setTimeout(() => {
          launchAutonomousPlanContinuationRef.current(pid);
        }, 0);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveAutonomousCountdowns]);

  const handleAddPlanComment = (text: string, stepId?: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const projectId = activeProject.id;
    const existingPlan = activeProject.plan;
    const basePlan =
      existingPlan ??
      createProjectPlan({
        title: `План для ${activeProject.name}`,
        goal: trimmed,
        steps: [{ title: trimmed }],
      });
    const nextPlan = addPlanComment(basePlan, {
      author: 'user',
      text: trimmed,
      stepId,
    });
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, plan: nextPlan } : p)),
    );

    const runningForProject = activeSlots.some(
      (s) => s.scopeType === 'agent' && s.scopeId === projectId,
    );
    if (runningForProject) {
      appendLog('info', 'agent::plan', `Пользователь добавил правку к плану (вклинится в следующий шаг): ${trimmed}`);
      showToast('Комментарий добавлен — агент учтёт его на следующем шаге');
      return;
    }

    // Idle agent: immediately trigger corrective pass using the new plan comment!
    const unread = getUnreadUserPlanComments(nextPlan);
    const directive = formatUserCommentDirective(nextPlan, unread);
    if (directive) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId && p.plan
            ? { ...p, plan: acknowledgeUserPlanComments(p.plan) }
            : p,
        ),
      );
      appendLog('info', 'agent::plan', `Запущена правка по комментарию к плану: ${trimmed}`);
      handleSendMessage({
        text: directive,
        noContext: false,
        tempContext: false,
        attachments: [],
      });
    }
  };

  const runUpdateCheck = async (silent: boolean) => {
    if (updateChecking || updateInstalling) return;
    setUpdateChecking(true);
    setUpdateError(null);
    const repo = settings.updateRepo || DEFAULT_GITHUB_REPO;
    try {
      let result: UpdateCheckResult;
      if (isTauriRuntime()) {
        const nativeRes = await invokeBackend<UpdateCheckResult>('check_for_updates', { repo });
        if (!nativeRes) throw new Error('Backend не вернул результат проверки');
        result = nativeRes;
      } else {
        result = await checkForUpdatesWeb(repo, currentVersion, settings.platform);
      }
      setUpdateResult(result);
      void loadReleaseHistory(repo);
      if (result.has_update) {
        appendLog('info', 'updater', `Доступно обновление ${result.tag} (текущая v${result.current_version})`);
        if (silent) {
          showToast(`Доступно обновление mwai ${result.tag}`);
        } else {
          showToast(`Найдено обновление ${result.tag}`);
        }
      } else if (!silent) {
        appendLog('info', 'updater', `Установлена актуальная версия v${result.current_version}`);
        showToast(`Установлена актуальная версия v${result.current_version}`);
      }
    } catch (err) {
      const msg = formatError(err, 'Не удалось проверить обновления');
      setUpdateError(msg);
      if (!silent) {
        showToast(`Ошибка проверки обновлений: ${msg}`);
      }
      appendLog('warn', 'updater', `Проверка обновлений: ${msg}`);
    } finally {
      setUpdateChecking(false);
    }
  };

  const loadReleaseHistory = async (repoOverride?: string) => {
    if (releaseHistoryLoading) return;
    setReleaseHistoryLoading(true);
    setReleaseHistoryError(null);
    const repo = repoOverride || settings.updateRepo || DEFAULT_GITHUB_REPO;
    try {
      const remoteList = isTauriRuntime()
        ? (await invokeBackend<ReleaseHistoryItem[]>('list_releases_history', { repo })) || []
        : await fetchAllReleasesWeb(repo);
      setReleaseHistory(mergeReleaseHistory(remoteList, changelogRaw));
    } catch (err) {
      const msg = formatError(err, 'Не удалось загрузить историю релизов');
      setReleaseHistoryError(msg);
      setReleaseHistory((prev) => (prev.length > 0 ? prev : mergeReleaseHistory([], changelogRaw)));
      appendLog('warn', 'updater', `История релизов: ${msg}`);
    } finally {
      setReleaseHistoryLoading(false);
    }
  };

  // Query compiled version in Tauri and perform optional startup auto-check
  useEffect(() => {
    if (autoCheckRanRef.current) return;
    autoCheckRanRef.current = true;

    let cancelled = false;
    (async () => {
      let resolvedVersion = FALLBACK_APP_VERSION;
      if (isTauriRuntime()) {
        try {
          const info = await invokeBackend<AppVersionInfo>('get_app_version');
          const detectedPlatform = normalizeRuntimePlatform(info?.os);
          if (!cancelled && info?.version) {
            resolvedVersion = info.version;
            setCurrentVersion(info.version);
          }
          if (!cancelled && info?.device_name?.trim()) {
            const devName = info.device_name.trim();
            setNativeDeviceLabel(devName);
            nativeDeviceLabelRef.current = devName;
          }
          const snap = await invokeBackend<{
            chats_dir?: string;
            providers?: RustProviderConfig[];
            chats?: RustChatSession[];
            projects?: RustProjectEntry[];
            mcp_servers?: RustMcpServerConfig[];
            slash_commands?: RustSlashCommandDef[];
            project_plans?: Record<string, ProjectSession['plan']>;
            self_learning_rules?: SelfLearningRule[];
            minimize_to_tray?: boolean;
            autostart_enabled?: boolean;
            keep_awake_mode_saved?: KeepAwakeMode | null;
            is_desktop?: boolean;
          }>('get_workspace_snapshot');
          const resolvedRuntimePlatform =
            detectedPlatform ??
            (snap?.is_desktop === false ? 'android' : settingsRef.current.platform);
          const backendKeepAwakeSaved =
            !userChangedKeepAwakeRef.current
              ? parseStoredKeepAwakeMode(snap?.keep_awake_mode_saved ?? null)
              : null;
          if (
            !cancelled &&
            (detectedPlatform ||
              snap?.chats_dir ||
              typeof snap?.minimize_to_tray === 'boolean' ||
              typeof snap?.autostart_enabled === 'boolean' ||
              backendKeepAwakeSaved !== null)
          ) {
            if (backendKeepAwakeSaved) {
              try {
                localStorage.setItem(KEEP_AWAKE_STORAGE_KEY, backendKeepAwakeSaved);
              } catch {
                // Ignore storage quota issues
              }
            }
            const hydratedSettings: SettingsState = {
              ...settingsRef.current,
              platform:
                detectedPlatform ??
                (snap?.is_desktop === false ? 'android' : settingsRef.current.platform),
              chatsFolder: snap?.chats_dir || settingsRef.current.chatsFolder,
              minimizeToTray:
                typeof snap?.minimize_to_tray === 'boolean'
                  ? snap.minimize_to_tray
                  : settingsRef.current.minimizeToTray,
              autostartEnabled:
                typeof snap?.autostart_enabled === 'boolean'
                  ? snap.autostart_enabled
                  : settingsRef.current.autostartEnabled,
              ...(backendKeepAwakeSaved
                ? {
                    keepAwakeMode: backendKeepAwakeSaved,
                    keepAwakeDesktop: backendKeepAwakeSaved !== 'off',
                  }
                : {}),
            };
            settingsRef.current = hydratedSettings;
            setSettings(hydratedSettings);
          }
          if (!cancelled && Array.isArray(snap?.providers)) {
            const rawMapped = snap.providers.map(mapRustProviderToUi);
            const ensured = ensurePollinationsProvider(rawMapped);
            const mapped = ensured.providers;
            if (ensured.added) {
              const pollinations = mapped.find((p) => p.id === POLLINATIONS_PROVIDER_ID);
              if (pollinations) {
                void invokeBackend('upsert_provider', {
                  provider: mapUiProviderToRust(pollinations),
                }).catch(() => {});
              }
            }
            providersRef.current = mapped;
            setProviders(mapped);
            setSelectedProviderId((prev) =>
              rawMapped.length === 0
                ? POLLINATIONS_PROVIDER_ID
                : mapped.some((p) => p.id === prev)
                  ? prev
                  : mapped[0].id,
            );
            setSelectedModel((prev) => {
              if (rawMapped.length === 0) return POLLINATIONS_DEFAULT_MODEL;
              const owner = mapped.find((p) => p.models.includes(prev));
              return owner ? prev : mapped[0].models[0];
            });
          }
          if (!cancelled && Array.isArray(snap?.chats) && snap.chats.length > 0) {
            const hasSavedData =
              snap.chats.length > 1 ||
              snap.chats.some((c) => c.id !== 'chat-default' || (c.messages?.length ?? 0) > 0);
            if (hasSavedData) {
              const mappedChats = snap.chats.map(mapRustChatToUi);
              setChats(mappedChats);
              setActiveChatId((prev) =>
                mappedChats.some((c) => c.id === prev) ? prev : mappedChats[0].id,
              );
            }
          }
          if (!cancelled && Array.isArray(snap?.projects) && snap.projects.length > 0) {
            const diskPlans = snap.project_plans && typeof snap.project_plans === 'object'
              ? snap.project_plans
              : {};
            const mappedProjects = snap.projects.map((rp) => {
              const uiProj = mapRustProjectToUi(rp);
              const rawPlan = diskPlans[rp.id];
              if (rawPlan === undefined) return uiProj;
              const parsed = deserializeProjectPlanStorage(rawPlan);
              return {
                ...uiProj,
                ...(parsed.plan ? { plan: parsed.plan } : {}),
                ...(parsed.planHistory.length > 0 ? { planHistory: parsed.planHistory } : {}),
              };
            });
            const mergedProjects = mergeProjectsOnHydration(mappedProjects, projectsRef.current);
            projectsRef.current = mergedProjects;
            setProjects(mergedProjects);
            const targetProjectId = mappedProjects.some((p) => p.id === initial.activeProjectId)
              ? initial.activeProjectId
              : mappedProjects[0].id;
            setActiveProjectId((prev) =>
              mappedProjects.some((p) => p.id === prev) ? prev : targetProjectId,
            );
            void hydrateProjectDetails(targetProjectId);
          } else if (!cancelled && resolvedRuntimePlatform !== 'windows') {
            const sanitizedProjects = sanitizeSeedProjectsForPlatform(
              projectsRef.current,
              resolvedRuntimePlatform,
            );
            projectsRef.current = sanitizedProjects;
            setProjects(sanitizedProjects);
          }
          if (
            !cancelled &&
            Array.isArray(snap?.self_learning_rules) &&
            snap.self_learning_rules.length > 0
          ) {
            selfLearningRulesRef.current = snap.self_learning_rules;
            setSelfLearningRules(snap.self_learning_rules);
          }
          let loadedMcpServers: McpServerConfig[] = [];
          if (!cancelled && Array.isArray(snap?.mcp_servers) && snap.mcp_servers.length > 0) {
            loadedMcpServers = snap.mcp_servers.map((m) => ({
              id: m.id,
              name: m.name,
              transport: m.transport,
              target: m.target,
              enabled: m.enabled,
              learnedNotes: m.learned_notes || undefined,
              authToken: m.auth_token || undefined,
              autoLearn: m.auto_learn !== false,
              rules: normalizeMcpRules(m.rules),
            }));
            setMcpServers(loadedMcpServers);
            mcpServersRef.current = loadedMcpServers;
          }
          if (!cancelled && Array.isArray(snap?.slash_commands) && snap.slash_commands.length > 0) {
            const loadedCommands: SlashCommandConfig[] = snap.slash_commands.map((c) => {
              const agentAccessMode =
                c.agent_access_mode === 'off' ||
                c.agent_access_mode === 'ask' ||
                c.agent_access_mode === 'always'
                  ? c.agent_access_mode
                  : c.agent_available
                    ? 'always'
                    : 'off';
              return {
                command: c.command,
                description: c.description,
                category: c.category,
                runOnStartup: c.run_on_startup,
                agentAvailable: agentAccessMode !== 'off',
                agentAccessMode,
                executionMode: c.execution_mode === 'terminal' ? 'terminal' : 'background',
                script: c.script || undefined,
              };
            });
            slashCommandsRef.current = loadedCommands;
            setSlashCommands(loadedCommands);
          }

          // Capture post-hydration baseline BEFORE enabling auto-write so hydration never triggers a false write!
          hydrationBaselinePayloadRef.current = buildCurrentPortablePayload();
          hydrationBaselinePathsSigRef.current = getOwnPlatformPathsSig(settingsRef.current);

          // Startup auto-pull from shared sync file before enabling auto-write
          const startupSyncPath = (settingsRef.current.settingsSyncFilePath ?? '').trim();
          if (
            !cancelled &&
            settingsRef.current.settingsSyncEnabled &&
            startupSyncPath &&
            !settingsRef.current.remoteConnectedHost?.trim()
          ) {
            await handleSyncSettingsRead(startupSyncPath, {
              silentIfUnchanged: true,
              skipRawCache: true,
            });
          }

          hydratedFromDiskRef.current = true;
          if (!cancelled) {
            setHydratedReady(true);
          }
          // Auto-probe enabled remote HTTP/SSE MCP servers in the background so Chat & Agent see their tools immediately.
          const autoProbeTargets = loadedMcpServers.filter(
            (m) => m.enabled && m.transport === 'http_sse' && /^https?:\/\//i.test(m.target.trim()),
          );
          if (!cancelled && autoProbeTargets.length > 0) {
            void (async () => {
              const probeEntries = await Promise.allSettled(
                autoProbeTargets.map(async (srv) => {
                  const res = await invokeBackend<McpProbeResult>('probe_mcp_server', {
                    server: mapUiMcpToRust(srv),
                  });
                  return { srv, res };
                }),
              );
              if (cancelled) return;
              const updates: Record<string, McpProbeResult> = {};
              for (const item of probeEntries) {
                if (item.status === 'fulfilled' && item.value.res) {
                  updates[item.value.srv.id] = item.value.res;
                  if (item.value.res.ok) {
                    appendLog(
                      'info',
                      'mcp::auto-probe',
                      `${item.value.srv.name}: загружено инструментов ${item.value.res.tools.length}`,
                    );
                  } else if (item.value.res.error) {
                    appendLog(
                      'warn',
                      'mcp::auto-probe',
                      `${item.value.srv.name}: ${item.value.res.error}`,
                    );
                  }
                }
              }
              if (Object.keys(updates).length > 0) {
                setMcpProbes((prev) => {
                  const next = { ...prev, ...updates };
                  mcpProbesRef.current = next;
                  return next;
                });
              }
            })();
          }
          const remoteStat = await invokeBackend<RemoteHostStatusUi>('get_remote_host_status').catch(
            () => null,
          );
          if (!cancelled && remoteStat) {
            if (remoteStat.running) {
              setRemoteHostStatus(remoteStat);
              setSettings((prev) => ({
                ...prev,
                remoteHostEnabled: true,
                remoteHostPort: remoteStat.port || prev.remoteHostPort,
                remoteHostToken: remoteStat.access_token || prev.remoteHostToken,
              }));
            } else if (settingsRef.current.remoteHostAutoStart && !remoteAutoStartedRef.current) {
              remoteAutoStartedRef.current = true;
              const stableTok =
                settingsRef.current.remoteHostToken?.trim() || generateStableRemoteHostToken();
              const port = settingsRef.current.remoteHostPort || 18480;
              const allowRemember = settingsRef.current.remoteHostAllowRememberToken ?? true;
              const started = await invokeBackend<RemoteHostStatusUi>('start_remote_host', {
                bindAddr: '0.0.0.0',
                port,
                requirePassword: true,
                customToken: stableTok,
                allowRememberToken: allowRemember,
              }).catch(() => null);
              if (!cancelled && started) {
                setRemoteHostStatus(started);
                setSettings((prev) => ({
                  ...prev,
                  remoteHostEnabled: started.running,
                  remoteHostPort: started.port || port,
                  remoteHostToken: started.access_token || stableTok,
                  remoteHostAllowRememberToken: allowRemember,
                }));
                if (started.running) {
                  appendLog(
                    'info',
                    'remote::host',
                    `Remote Host автозапущен при старте (${started.bind_addr}:${started.port})`,
                  );
                }
              }
            } else {
              setRemoteHostStatus(remoteStat);
              setSettings((prev) => ({
                ...prev,
                remoteHostEnabled: false,
                remoteHostPort: remoteStat.port || prev.remoteHostPort,
              }));
            }
          }
        } catch {
          // Keep fallback version / local state
        }
      }
      if (!cancelled) {
        try {
          const prevSeen = localStorage.getItem(LAST_SEEN_VERSION_KEY);
          if (!prevSeen) {
            localStorage.setItem(LAST_SEEN_VERSION_KEY, resolvedVersion);
          } else if (compareSemver(resolvedVersion, prevSeen) === 1) {
            setWhatsNewFromVersion(prevSeen);
            setReleaseNotesMode('whats_new');
            setReleaseNotesOpen(true);
            void loadReleaseHistory(settings.updateRepo || DEFAULT_GITHUB_REPO);
          }
        } catch {
          // Ignore localStorage unavailability
        }
      }
      if (!cancelled && settings.autoCheckUpdates) {
        const repo = settings.updateRepo || DEFAULT_GITHUB_REPO;
        try {
          const result = await runUpdaterCheckWithRetry(
            () =>
              isTauriRuntime()
                ? invokeBackend<UpdateCheckResult>('check_for_updates', { repo })
                : checkForUpdatesWeb(repo, resolvedVersion, settings.platform),
            { maxAttempts: 2, delayMs: 2200 },
          );
          if (!cancelled && result) {
            setUpdateError(null);
            setUpdateResult(result);
            if (result.has_update) {
              void loadReleaseHistory(repo);
              appendLog(
                'info',
                'updater',
                `Доступно обновление ${result.tag} (текущая v${result.current_version})`,
              );
              showToast(`Доступно обновление mwai ${result.tag}`);
            }
          }
        } catch (err) {
          if (!cancelled) {
            const msg = formatError(err, 'Не удалось связаться с GitHub');
            setUpdateError(msg);
            appendLog('warn', 'updater', `Автопроверка обновлений: ${msg}`);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.autoCheckUpdates, settings.platform, settings.updateRepo]);

  const handleOpenExternalUrl = async (url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    if (isTauriRuntime()) {
      try {
        await invokeBackend('open_external_url', { url });
        return;
      } catch (err) {
        const msg = formatError(err, 'Не удалось открыть ссылку');
        showToast(msg);
        return;
      }
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const handleInstallUpdate = async (forceManual = false) => {
    const asset = updateResult?.matched_asset;
    if (!asset || updateInstalling) return;
    if (!isTrustedDownloadUrl(asset.download_url)) {
      setUpdateError('Недоверенный URL загрузки обновления');
      return;
    }

    if (!isTauriRuntime()) {
      const anchor = document.createElement('a');
      anchor.href = asset.download_url;
      anchor.download = asset.name;
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      showToast(`Загрузка ${asset.name} начата в браузере`);
      return;
    }

    const useManual = Boolean(forceManual || manualUpdateMode);
    setUpdateInstalling(true);
    setUpdateError(null);
    setUpdateOutcome(null);
    setPendingAndroidApkPath(null);
    setUpdateProgress({
      active: true,
      asset_name: asset.name,
      downloaded_bytes: 0,
      total_bytes: asset.size,
      percent: 0,
      stage: 'downloading',
    });

    const pollTimer = setInterval(async () => {
      try {
        const snap = await invokeBackend<UpdateProgress>('get_update_progress');
        if (snap) setUpdateProgress(snap);
      } catch {
        // Ignore transient polling error
      }
    }, 250);

    try {
      const outcome = await invokeBackend<InstallOutcome>('download_and_install_update', {
        assetUrl: asset.download_url,
        assetName: asset.name,
        expectedSha256: asset.sha256 || null,
        manualMode: useManual,
      });
      if (outcome) {
        setUpdateOutcome(outcome);
        if (outcome.status === 'android_ready_to_install' && outcome.file_path) {
          const bridgeResult = installAndroidApk(outcome.file_path);
          if (bridgeResult === 'needs_permission') {
            setPendingAndroidApkPath(outcome.file_path);
            const msg = 'Разрешите установку APK для mwai и нажмите «Повторить установку APK»';
            appendLog('warn', 'updater::android', msg);
            showToast(msg);
          } else if (bridgeResult === 'launched') {
            appendLog('info', 'updater::android', 'Запущен системный установщик Android APK');
            showToast('Открыт системный установщик Android');
          } else {
            setPendingAndroidApkPath(outcome.file_path);
            const msg = `Не удалось автоматически запустить установщик (${bridgeResult}). Попробуйте повторить.`;
            appendLog('warn', 'updater::android', msg);
            showToast(msg);
          }
        } else {
          appendLog('info', 'updater', outcome.message);
          showToast(outcome.message);
        }
      }
    } catch (err) {
      const msg = formatError(err, 'Ошибка загрузки или установки обновления');
      setUpdateError(msg);
      appendLog('error', 'updater', msg);
      showToast(msg);
    } finally {
      clearInterval(pollTimer);
      setUpdateInstalling(false);
    }
  };

  const handleRetryAndroidInstall = () => {
    if (!pendingAndroidApkPath) return;
    const bridgeResult = installAndroidApk(pendingAndroidApkPath);
    if (bridgeResult === 'launched') {
      setPendingAndroidApkPath(null);
      appendLog('info', 'updater::android', 'Системный установщик Android APK открыт повторно');
      showToast('Открыт системный установщик Android');
    } else if (bridgeResult === 'needs_permission') {
      showToast('Разрешите установку из неизвестных источников для mwai');
    } else {
      showToast(`Ошибка запуска установщика: ${bridgeResult}`);
    }
  };

  const activeChat = chats.find((c) => c.id === activeChatId) || chats[0];
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const activeProjectForPanels = useMemo(() => {
    if (!activeProject || settings.showGitignoredFiles) return activeProject;
    const rules = parseGitignoreRules(extractGitignoreContentFromNodes(activeProject.files));
    const filteredFiles = filterProjectTreeByGitignore(activeProject.files, rules, false);
    if (filteredFiles === activeProject.files) return activeProject;
    return { ...activeProject, files: filteredFiles };
  }, [activeProject, settings.showGitignoredFiles]);

  useEffect(() => {
    if (!isTauriRuntime() || !activeProject?.id) return;
    void hydrateProjectDetails(activeProject.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.showGitignoredFiles]);
  const currentScopeId = mode === 'chat' ? activeChat.id : activeProject.id;
  const currentScopeSlot = activeSlots.find(
    (s) => s.scopeType === mode && s.scopeId === currentScopeId,
  );
  const currentScopeRun = activeScopeRuns[getScopeRunKey(mode, currentScopeId)];
  const currentProjectCiWatch =
    mode === 'agent' && activeProject.ciWatch?.phase === 'pending'
      ? activeProject.ciWatch
      : null;
  const isCurrentScopeBusy = Boolean(currentScopeSlot) || Boolean(currentScopeRun);
  const isCurrentScopeTaskActive = isCurrentScopeBusy || Boolean(currentProjectCiWatch);
  const currentScopeBusyLabel =
    currentScopeRun?.label ||
    (currentProjectCiWatch
      ? `Ожидание CI${currentProjectCiWatch.runId ? ` #${currentProjectCiWatch.runId}` : ''}…`
      : undefined);
  const currentScopeInterruptNotice = currentProjectCiWatch
    ? 'Идёт фоновое ожидание CI — новое сообщение вклинится в текущую задачу и отменит ожидание, либо нажмите «Стоп».'
    : isCurrentScopeBusy
      ? 'Задача выполняется — новое сообщение вклинится в текущий шаг, либо нажмите «Стоп».'
      : undefined;

  useEffect(() => {
    if (!isCurrentScopeBusy) return;
    setTaskLiveNowMs(Date.now());
    const timer = window.setInterval(() => {
      setTaskLiveNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [isCurrentScopeBusy, mode, currentScopeId]);

  const currentProviderForStats = useMemo(
    () => providers.find((p) => p.id === selectedProviderId) || providers[0],
    [providers, selectedProviderId],
  );
  const currentModelCap = useMemo(
    () =>
      currentProviderForStats && selectedModel
        ? resolveModelCapability(capabilityCache, currentProviderForStats, selectedModel)
        : undefined,
    [capabilityCache, currentProviderForStats, selectedModel],
  );
  const activeModelContextOverride =
    currentProviderForStats && selectedModel
      ? settings.modelContextOverrides?.[`${currentProviderForStats.id}::${selectedModel}`]
      : undefined;
  const effectiveContextLimit = resolveEffectiveContextLength({
    modelOverride: activeModelContextOverride,
    capabilityContextLength: currentModelCap?.contextLength,
    providerContextLength: currentProviderForStats?.contextLength,
  });
  const handleUpdateModelContextOverride = (
    providerId: string,
    modelId: string,
    limit: number | null,
  ) => {
    const key = `${providerId}::${modelId}`;
    setSettings((prev) => {
      const next = { ...(prev.modelContextOverrides ?? {}) };
      if (limit === null || !Number.isFinite(limit) || limit < 1024) {
        delete next[key];
      } else {
        next[key] = Math.round(limit);
      }
      return { ...prev, modelContextOverrides: next };
    });
  };
  const handleUpdateModelReasoningOverride = (
    providerId: string,
    modelId: string,
    effort: ReasoningEffort | null,
  ) => {
    const key = `${providerId}::${modelId}`;
    setSettings((prev) => {
      const next = { ...(prev.modelReasoningOverrides ?? {}) };
      if (effort === null) {
        delete next[key];
      } else {
        next[key] = effort;
      }
      return { ...prev, modelReasoningOverrides: next };
    });
    if (
      effort !== null &&
      selectedProviderIdRef.current === providerId &&
      selectedModelRef.current === modelId
    ) {
      setReasoningEffort(effort);
    }
  };
  const handleUpdateModelModalityOverride = (
    providerId: string,
    modelId: string,
    modality: ModelModality,
    value: boolean | null,
  ) => {
    const key = `${providerId}::${modelId}`;
    setSettings((prev) => {
      const next = { ...(prev.modelModalityOverrides ?? {}) };
      const currentEntry: ModelModalityOverrides = { ...(next[key] ?? {}) };
      if (value === null) {
        delete currentEntry[modality];
      } else {
        currentEntry[modality] = value;
      }
      if (Object.keys(currentEntry).length === 0) {
        delete next[key];
      } else {
        next[key] = currentEntry;
      }
      return { ...prev, modelModalityOverrides: next };
    });
  };
  const activeScopeMessages = mode === 'chat' ? activeChat.messages : activeProject.messages;
  const currentScopeContextUsage = useMemo(
    () =>
      computeScopeContextUsage({
        messages: activeScopeMessages,
        contextLength: effectiveContextLimit,
        autoCompactThresholdPct: settings.autoCompactThresholdPct ?? 78,
        extraSystemChars: mode === 'agent' ? 4500 : 1200,
      }),
    [
      activeScopeMessages,
      effectiveContextLimit,
      settings.autoCompactThresholdPct,
      mode,
    ],
  );
  const activeTaskStartForScope = isCurrentScopeBusy
    ? taskStartedAtRef.current[getScopeRunKey(mode, currentScopeId)] ??
      currentScopeSlot?.startedAt
    : undefined;
  const currentScopeTaskStats = useMemo(
    () =>
      computeTaskRunStats(activeScopeMessages, {
        activeTaskStartedAtMs: activeTaskStartForScope,
        nowMs: isCurrentScopeBusy ? taskLiveNowMs : undefined,
      }),
    [activeScopeMessages, activeTaskStartForScope, isCurrentScopeBusy, taskLiveNowMs],
  );

  const desktopPanelsFromSplit = useMemo(
    () => deriveDesktopPanelsFromTree(workspaceSplitTree),
    [workspaceSplitTree],
  );
  const isWindowFocusedNow = () =>
    typeof document === 'undefined'
      ? true
      : document.visibilityState === 'visible' && document.hasFocus();

  const clearScopeUnreadState = (scopeType: AppMode, scopeId: string) => {
    setUnreadByScope((prev) => {
      const next = clearScopeUnread(prev, scopeType, scopeId);
      if (next !== prev) saveScopeUnreadMap(next);
      return next;
    });
  };

  const notifyModelOutcome = (
    kind: 'result' | 'error',
    scope?: { scopeType: AppMode; scopeId: string },
  ) => {
    const nowIso = new Date().toISOString();
    const resolvedScope = scope ?? {
      scopeType: modeRef.current,
      scopeId:
        modeRef.current === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current,
    };

    if (resolvedScope.scopeId) {
      const activityKey = makeScopeActivityKey(resolvedScope.scopeType, resolvedScope.scopeId);
      setLastReplyAtByScope((prev) => {
        const next = { ...prev, [activityKey]: nowIso };
        saveScopeLastReplyMap(next);
        return next;
      });
    }

    const windowFocused = isWindowFocusedNow();
    const isCurrentlyVisibleScope =
      resolvedScope.scopeType === modeRef.current &&
      resolvedScope.scopeId ===
        (modeRef.current === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current);

    // Highlight in sidebar whenever the event is for a background scope OR window is unfocused
    if (resolvedScope.scopeId && (!windowFocused || !isCurrentlyVisibleScope)) {
      setUnreadByScope((prev) => {
        const next = markScopeUnread(
          prev,
          resolvedScope.scopeType,
          resolvedScope.scopeId,
          kind,
          nowIso,
        );
        saveScopeUnreadMap(next);
        return next;
      });
    }

    if (windowFocused) return;
    desktopAttentionFlashRef.current = kind;
    if (kind === 'error') {
      setDesktopUnreadError(true);
    } else {
      setDesktopUnreadCount((c) => c + 1);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearUnreadAttention = () => {
      if (document.visibilityState === 'hidden') return;
      desktopAttentionFlashRef.current = null;
      setDesktopUnreadCount(0);
      setDesktopUnreadError(false);
      // Clear only the currently active scope so background chats/projects stay highlighted
      const curMode = modeRef.current;
      const curId = curMode === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current;
      if (curId) clearScopeUnreadState(curMode, curId);
    };
    window.addEventListener('focus', clearUnreadAttention);
    document.addEventListener('visibilitychange', clearUnreadAttention);
    let unlistenFocus: (() => void) | null = null;
    if (isTauriRuntime()) {
      void listenBackendEvent<boolean>('mwai://window-focused', () => {
        clearUnreadAttention();
      }).then((fn) => {
        unlistenFocus = fn;
      });
    }
    return () => {
      window.removeEventListener('focus', clearUnreadAttention);
      document.removeEventListener('visibilitychange', clearUnreadAttention);
      if (unlistenFocus) unlistenFocus();
    };
  }, []);

  // Automatically clear unread highlight whenever user navigates to a chat or project while visible
  useEffect(() => {
    if (!isWindowFocusedNow()) return;
    const curId = mode === 'chat' ? activeChatId : activeProjectId;
    if (curId) clearScopeUnreadState(mode, curId);
  }, [mode, activeChatId, activeProjectId]);

  const activeScopeRunsCount = Object.keys(activeScopeRuns).length;

  useEffect(() => {
    if (!isTauriRuntime() || !isDesktopPlatform(settings.platform)) return;
    const activeWorkingCount = Math.max(activeSlots.length, activeScopeRunsCount);
    const status: 'idle' | 'working' | 'unread' | 'error' =
      activeWorkingCount > 0
        ? 'working'
        : desktopUnreadError
          ? 'error'
          : desktopUnreadCount > 0
            ? 'unread'
            : 'idle';
    const tooltip =
      status === 'working'
        ? `mwai — модель работает (${activeWorkingCount})`
        : status === 'error'
          ? 'mwai — есть ошибка (требует внимания)'
          : status === 'unread'
            ? `mwai — есть непрочитанный ответ (${desktopUnreadCount})`
            : 'mwai';
    const flashKind = desktopAttentionFlashRef.current;
    desktopAttentionFlashRef.current = null;
    void invokeBackend('set_desktop_attention_state', {
      status,
      tooltip,
      flashKind,
    }).catch(() => {});
  }, [
    activeSlots.length,
    activeScopeRunsCount,
    desktopUnreadCount,
    desktopUnreadError,
    settings.platform,
  ]);

  const activeWatchProjectIds = useMemo(
    () => getActiveWatchProjectIds(projects),
    [projects],
  );
  const keepAwakeMode = normalizeKeepAwakeMode(
    settings.keepAwakeMode,
    settings.keepAwakeDesktop,
  );
  const keepAwakeEvaluation = useMemo(
    () =>
      evaluateKeepAwake({
        mode: keepAwakeMode,
        legacyEnabled: settings.keepAwakeDesktop,
        platform: settings.platform,
        activeSlots,
        activeWatchProjectIds,
      }),
    [keepAwakeMode, settings.keepAwakeDesktop, settings.platform, activeSlots, activeWatchProjectIds],
  );
  const keepAwakeActive = keepAwakeEvaluation.active;
  const keepAwakeStatusInfo = useMemo(
    () => describeKeepAwakeState(keepAwakeEvaluation),
    [keepAwakeEvaluation],
  );
  const activeWatchProjectIdsKey = activeWatchProjectIds.join('\u0000');

  useEffect(() => {
    if (!isTauriRuntime() || !hydratedReady) return;
    const ids = activeWatchProjectIdsKey ? activeWatchProjectIdsKey.split('\u0000') : [];
    void invokeBackend('sync_keep_awake_state', {
      mode: keepAwakeMode,
      activeWatchProjectIds: ids,
    }).catch(() => {
      // Non-fatal on Android or headless builds
    });
  }, [keepAwakeMode, activeWatchProjectIdsKey, hydratedReady]);

  // Prompt once per project on first open when a project was configured on another OS and has no local path here
  useEffect(() => {
    if (isTauriRuntime() && !hydratedFromDiskRef.current) return;
    if (settings.remoteConnectedHost?.trim()) return;
    if (osPathSetupState || syncConflictState || settingsOpen || editingProject) return;
    const targetProjId =
      mode === 'agent'
        ? activeProjectId
        : chatProjectContextEnabled && chatLinkedProjectId
          ? chatLinkedProjectId
          : '';
    if (!targetProjId || dismissedProjectPromptIdsRef.current.has(targetProjId)) return;
    const targetProj = projects.find((p) => p.id === targetProjId);
    if (!targetProj) return;
    const missing = findMissingOsPathAliases({
      settings,
      projects: [targetProj],
    });
    if (missing.projectPaths.length > 0) {
      setOsPathSetupState({
        mode: 'single_project',
        missing: { corePaths: [], projectPaths: missing.projectPaths },
      });
    }
  }, [
    mode,
    activeProjectId,
    chatProjectContextEnabled,
    chatLinkedProjectId,
    projects,
    settings,
    osPathSetupState,
    syncConflictState,
    settingsOpen,
    editingProject,
  ]);

  // Sync active project task plan & planHistory to Rust disk storage and mirror to Knowledge Folder (PLAN.json + PLAN.md)
  useEffect(() => {
    if (!activeProject?.id) return;
    const projectId = activeProject.id;
    const projectName = activeProject.name;
    const planPayload = activeProject.plan ?? null;
    const planHistoryPayload = activeProject.planHistory ?? [];
    const serializedStorage = serializeProjectPlanStorage(planPayload, planHistoryPayload);
    const syncToKnowledge = settings.syncPlansToKnowledgeFolder ?? true;
    const knowledgeDir = settings.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER;
    const timer = window.setTimeout(() => {
      if (isTauriRuntime() && hydratedFromDiskRef.current) {
        void invokeBackend('save_project_plan', { projectId, plan: serializedStorage }).catch(() => {});
      }
      if (syncToKnowledge && planPayload) {
        const slug = sanitizeProjectSlug(projectName || projectId);
        const planJson = JSON.stringify(planPayload, null, 2);
        const planMd = formatPlanMarkdown(projectName, planPayload);
        saveKnowledgeDocLocalMirror(slug, 'PLAN.md', planMd);
        saveKnowledgeDocLocalMirror(slug, 'PLAN.json', planJson);
        if (isTauriRuntime() && hydratedFromDiskRef.current) {
          void invokeBackend('save_project_plan_files', {
            baseFolder: knowledgeDir,
            projectSlug: slug,
            planJson,
            planMarkdown: planMd,
          }).catch(() => {});
        }
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    activeProject?.id,
    activeProject?.name,
    activeProject?.plan,
    activeProject?.planHistory,
    settings.syncPlansToKnowledgeFolder,
    settings.watchKnowledgeFolder,
  ]);

  // Sync active project pending approvals and PTY output tail to Rust for bidirectional Remote Host
  useEffect(() => {
    if (!isTauriRuntime() || !hydratedFromDiskRef.current || !activeProject?.id) return;
    const projectId = activeProject.id;
    const approvalsPayload = activeProject.approvals;
    const ptyTailPayload = activeProject.ptyLines.slice(-120);
    const timer = window.setTimeout(() => {
      void invokeBackend('sync_project_runtime', {
        projectId,
        approvals: approvalsPayload,
        ptyLines: ptyTailPayload,
      }).catch(() => {});
    }, 550);
    return () => window.clearTimeout(timer);
  }, [activeProject?.id, activeProject?.approvals, activeProject?.ptyLines]);

  // Wallpaper is rendered dynamically on the root app shell via --mwai-wp-image CSS vars.

  // Poll live Tauri PTY output while terminal panel is visible and session is active
  const activePtyState = ptySessions[activeProject.id];
  const isTerminalVisibleInDesktop = canUseSplitWorkspace
    ? agentDesktopPanels.terminal
    : agentSideTab === 'terminal';
  useEffect(() => {
    if (
      !isTauriRuntime() ||
      !isDesktopPlatform(settings.platform) ||
      mode !== 'agent' ||
      !isTerminalVisibleInDesktop ||
      !activePtyState?.running
    ) {
      return;
    }

    const projId = activeProject.id;
    const timer = setInterval(async () => {
      try {
        const cursor = ptyCursorRef.current.get(projId) ?? 0;
        const snap = await invokeBackend<PtySessionSnapshot>('pty_poll_output', {
          projectId: projId,
          cursor,
        });
        if (!snap) return;
        ptyCursorRef.current.set(projId, snap.next_cursor);
        if (snap.lines.length > 0) {
          const stamped = stampPtyLines(snap.lines, formatFullTime());
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projId
                ? { ...p, ptyLines: [...p.ptyLines, ...stamped].slice(-400) }
                : p,
            ),
          );
        }
        if (!snap.running) {
          setPtySessions((prev) => ({
            ...prev,
            [projId]: { running: false, shellName: snap.shell_name || prev[projId]?.shellName || '' },
          }));
        }
      } catch {
        // Ignore transient poll failure
      }
    }, 200);

    return () => clearInterval(timer);
  }, [activeProject.id, activePtyState?.running, isTerminalVisibleInDesktop, mode, settings.platform]);

  const lastSavedProjectMessagesSigRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const hasStreamingAgent = activeSlots.some((s) => s.scopeType === 'agent');
    if (hasStreamingAgent) return;
    const timer = setTimeout(() => {
      for (const proj of projects) {
        const last = proj.messages[proj.messages.length - 1];
        const sig = `${proj.messages.length}:${last?.id || ''}:${last?.content.length || 0}:${computeToolCallsStatusSignature(proj.messages)}`;
        if (lastSavedProjectMessagesSigRef.current.get(proj.id) !== sig) {
          lastSavedProjectMessagesSigRef.current.set(proj.id, sig);
          persistProjectMessagesToDisk(proj.id, proj.messages);
        }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [projects, activeSlots]);

  useEffect(() => {
    refreshArchivedScopeCount(mode, currentScopeId);
  }, [mode, currentScopeId, settings.chatsFolder]);

  const updateMessagesForScope = (
    scopeType: AppMode,
    scopeId: string,
    updater: (prev: MessageItem[]) => MessageItem[],
  ) => {
    if (scopeType === 'chat') {
      setChats((prev) =>
        prev.map((c) =>
          c.id === scopeId
            ? { ...c, updatedAt: nowIsoTimestamp(), messages: updater(c.messages) }
            : c,
        ),
      );
    } else {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === scopeId ? { ...p, messages: updater(p.messages) } : p,
        ),
      );
    }
  };

  const stopRequest = (requestId: string) => {
    const timer = streamTimersRef.current.get(requestId);
    if (timer) {
      clearInterval(timer);
      streamTimersRef.current.delete(requestId);
    }
    const unlisten = streamUnlistenRef.current.get(requestId);
    if (unlisten) {
      unlisten();
      streamUnlistenRef.current.delete(requestId);
    }
    const lastSnap = streamLatestSnapRef.current.get(requestId);
    streamLatestSnapRef.current.delete(requestId);
    const pendingResolve = streamResolversRef.current.get(requestId);
    if (pendingResolve) {
      streamResolversRef.current.delete(requestId);
      pendingResolve({
        request_id: requestId,
        status: 'stopped',
        content: lastSnap?.content ?? '',
        reasoning: lastSnap?.reasoning ?? '',
        error: null,
        tokens_used: lastSnap?.tokens_used ?? 0,
        tok_per_sec: lastSnap?.tok_per_sec ?? 0,
        usage: lastSnap?.usage ?? { finish_reason: 'stopped' },
      });
    }
    if (isTauriRuntime()) {
      void invokeBackend('stop_llm_request', { requestId }).catch(() => {});
    }
    const slot = activeSlotsRef.current.find((s) => s.requestId === requestId);
    activeSlotsRef.current = activeSlotsRef.current.filter((s) => s.requestId !== requestId);
    setActiveSlots(activeSlotsRef.current);
    if (slot) {
      updateMessagesForScope(slot.scopeType, slot.scopeId, (msgs) => {
        const healed = reconcileOrphanedRunningToolCalls(msgs, {
          reason: 'Остановлено пользователем',
        });
        return healed.map((m, idx) =>
          idx === healed.length - 1 && m.role === 'assistant'
            ? { ...m, interrupted: true }
            : m,
        );
      });
      appendLog('warn', 'llm::stream', `Генерация остановлена вручную (${slot.scopeTitle})`);
    }
  };

  const interruptStreamForSteering = (requestId: string) => {
    steeringStreamRequestIdsRef.current.add(requestId);
    const timer = streamTimersRef.current.get(requestId);
    if (timer) {
      clearInterval(timer);
      streamTimersRef.current.delete(requestId);
    }
    const unlisten = streamUnlistenRef.current.get(requestId);
    if (unlisten) {
      unlisten();
      streamUnlistenRef.current.delete(requestId);
    }
    const lastSnap = streamLatestSnapRef.current.get(requestId);
    streamLatestSnapRef.current.delete(requestId);
    const pendingResolve = streamResolversRef.current.get(requestId);
    if (pendingResolve) {
      streamResolversRef.current.delete(requestId);
      pendingResolve({
        request_id: requestId,
        status: 'stopped',
        content: lastSnap?.content ?? '',
        reasoning: lastSnap?.reasoning ?? '',
        error: null,
        tokens_used: lastSnap?.tokens_used ?? 0,
        tok_per_sec: lastSnap?.tok_per_sec ?? 0,
        usage: lastSnap?.usage ?? { finish_reason: 'stopped' },
      });
    }
    if (isTauriRuntime()) {
      void invokeBackend('stop_llm_request', { requestId }).catch(() => {});
    }
    activeSlotsRef.current = activeSlotsRef.current.filter((s) => s.requestId !== requestId);
    setActiveSlots(activeSlotsRef.current);
  };

  const stopScopeExecution = (scopeType: AppMode, scopeId: string) => {
    if (scopeType === 'agent') {
      pendingAgentInjectionsRef.current.delete(scopeId);
      clearAutonomousCountdown(scopeId);
    }
    cancelScopeRun(scopeType, scopeId);
    const matching = activeSlotsRef.current.filter(
      (s) => s.scopeType === scopeType && s.scopeId === scopeId,
    );
    for (const slot of matching) {
      stopRequest(slot.requestId);
    }
    updateMessagesForScope(scopeType, scopeId, (msgs) =>
      reconcileOrphanedRunningToolCalls(msgs, {
        reason: 'Остановлено пользователем',
      }),
    );
    if (scopeType === 'agent') {
      const targetProj = projectsRef.current.find((p) => p.id === scopeId);
      if (targetProj?.ciWatch) {
        cancelCiWatchForProject(scopeId);
      }
    }
    // Always guarantee UI releases if no native loop resolver remained alive
    if (matching.length === 0) {
      const stillHasResolver = Array.from(streamResolversRef.current.keys()).length > 0;
      if (!stillHasResolver) {
        clearScopeRun(scopeType, scopeId);
      }
    }
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    if (remoteHost && isTauriRuntime()) {
      void invokeBackend('remote_execute_command', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        command: {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'stop_scope',
          scope_type: scopeType,
          scope_id: scopeId,
        },
      }).catch(() => {});
    }
  };

  const handleUpdateProvider = (provId: string, patch: Partial<ProviderConfig>) => {
    if (patch.contextLength !== undefined) {
      setCapabilityCache((prev) => {
        let changed = false;
        const next: Record<string, ModelCapabilityRecord> = {};
        for (const [k, rec] of Object.entries(prev)) {
          if (k.startsWith(`${provId}::`) && rec.contextLength !== undefined) {
            changed = true;
            next[k] = { ...rec, contextLength: undefined };
          } else {
            next[k] = rec;
          }
        }
        return changed ? next : prev;
      });
    }
    setProviders((prev) => {
      const next = prev.map((p) => (p.id === provId ? { ...p, ...patch } : p));
      const updated = next.find((p) => p.id === provId);
      if (updated && isTauriRuntime()) {
        void invokeBackend('upsert_provider', {
          provider: mapUiProviderToRust(updated),
        }).catch((err) => {
          appendLog('warn', 'providers', `Не удалось сохранить провайдера: ${String(err)}`);
        });
      }
      return next;
    });
  };

  const handleAddCustomProvider = async (prov: ProviderConfig, apiKey?: string) => {
    const nextProv: ProviderConfig = {
      ...prov,
      apiKeyMasked: apiKey ? maskApiKey(apiKey) : undefined,
    };
    setProviders((prev) => [...prev, nextProv]);
    if (isTauriRuntime()) {
      try {
        await invokeBackend('upsert_provider', { provider: mapUiProviderToRust(nextProv) });
        if (apiKey?.trim()) {
          const masked = await invokeBackend<string | null>('set_provider_api_key', {
            providerId: nextProv.id,
            apiKey: apiKey.trim(),
          });
          setProviders((prev) =>
            prev.map((p) =>
              p.id === nextProv.id ? { ...p, apiKeyMasked: masked ?? undefined } : p,
            ),
          );
        }
      } catch (err) {
        appendLog('warn', 'providers', `Ошибка сохранения провайдера: ${String(err)}`);
      }
    } else if (apiKey?.trim()) {
      previewKeysRef.current.set(nextProv.id, apiKey.trim());
    }
    showToast(`Провайдер «${prov.name}» добавлен`);
  };

  const handleSaveProviderApiKey = async (providerId: string, apiKey: string) => {
    const trimmed = apiKey.trim();
    if (isTauriRuntime()) {
      const masked = await invokeBackend<string | null>('set_provider_api_key', {
        providerId,
        apiKey: trimmed,
      });
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId ? { ...p, apiKeyMasked: masked ?? undefined } : p,
        ),
      );
      appendLog('info', 'secrets', trimmed ? `API-ключ обновлён (${providerId})` : `API-ключ удалён (${providerId})`);
      return;
    }
    if (trimmed) {
      previewKeysRef.current.set(providerId, trimmed);
    } else {
      previewKeysRef.current.delete(providerId);
    }
    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId ? { ...p, apiKeyMasked: trimmed ? maskApiKey(trimmed) : undefined } : p,
      ),
    );
  };

  const handleReasoningEffortError = (
    providerId: string,
    modelId: string,
    errorText?: string | null,
  ): { levels: ReasoningEffort[]; fallbackEffort: ReasoningEffort } | null => {
    const learned = learnSupportedReasoningLevelsFromError(capabilityCacheRef.current, {
      providerId,
      modelId,
      errorText,
    });
    if (!learned) return null;

    capabilityCacheRef.current = learned.nextCache;
    setCapabilityCache(learned.nextCache);
    saveCapabilityCache(learned.nextCache);

    const overrideKey = `${providerId}::${modelId}`;
    const existingOverride = settingsRef.current.modelReasoningOverrides?.[overrideKey];
    if (existingOverride && !learned.levels.includes(existingOverride)) {
      setSettings((prev) => {
        const nextOverrides = { ...(prev.modelReasoningOverrides ?? {}) };
        delete nextOverrides[overrideKey];
        return { ...prev, modelReasoningOverrides: nextOverrides };
      });
    }

    if (
      selectedProviderIdRef.current === providerId &&
      selectedModelRef.current === modelId
    ) {
      reasoningEffortRef.current = learned.fallbackEffort;
      setReasoningEffort(learned.fallbackEffort);
    }

    const levelsLabel = learned.levels.join(', ');
    appendLog(
      'warn',
      'llm::reasoning',
      `Модель ${modelId} не поддерживает выбранный уровень reasoning_effort. Запомнены уровни: [${levelsLabel}], переключено на «${learned.fallbackEffort}».`,
    );
    showToast(
      `Модель поддерживает уровни: ${levelsLabel} — переключено на «${learned.fallbackEffort}»`,
    );
    return { levels: learned.levels, fallbackEffort: learned.fallbackEffort };
  };

  const pruneProviderReasoningOverrides = (providerId: string, keepModelIds?: string[]) => {
    const prefix = `${providerId}::`;
    const keepSet = keepModelIds ? new Set(keepModelIds) : null;
    setSettings((prev) => {
      const overrides = prev.modelReasoningOverrides;
      if (!overrides) return prev;
      let changed = false;
      const next: Record<string, ReasoningEffort> = {};
      for (const [k, v] of Object.entries(overrides)) {
        if (!k.startsWith(prefix)) {
          next[k] = v;
          continue;
        }
        if (keepSet && keepSet.has(k.slice(prefix.length))) {
          next[k] = v;
        } else {
          changed = true;
        }
      }
      return changed ? { ...prev, modelReasoningOverrides: next } : prev;
    });
  };

  const pruneProviderModalityOverrides = (providerId: string, keepModelIds?: string[]) => {
    const prefix = `${providerId}::`;
    const keepSet = keepModelIds ? new Set(keepModelIds) : null;
    setSettings((prev) => {
      const overrides = prev.modelModalityOverrides;
      if (!overrides) return prev;
      let changed = false;
      const next: Record<string, ModelModalityOverrides> = {};
      for (const [k, v] of Object.entries(overrides)) {
        if (!k.startsWith(prefix)) {
          next[k] = v;
          continue;
        }
        if (keepSet && keepSet.has(k.slice(prefix.length))) {
          next[k] = v;
        } else {
          changed = true;
        }
      }
      return changed ? { ...prev, modelModalityOverrides: next } : prev;
    });
  };

  const handleRefreshProviderModels = async (
    providerId: string,
    baseUrlOverride?: string,
    apiKeyOverride?: string,
    options?: {
      hard?: boolean;
      protocolOverride?: ProviderProtocolId;
      authHeaderOverride?: ProviderAuthHeader;
    },
  ): Promise<string> => {
    const target = providers.find((p) => p.id === providerId);
    if (!target) throw new Error('Провайдер не найден');
    const isHard = Boolean(options?.hard);
    const urlToUse = baseUrlOverride?.trim() || target.baseUrl;
    const trimmedKey = apiKeyOverride?.trim() || '';
    const protocolToUse = options?.protocolOverride ?? target.protocol;
    const authHeaderToUse = options?.authHeaderOverride ?? target.authHeader;

    const applyCapabilityRefresh = (
      activeModels: string[],
      metaList: DiscoveredModelMeta[],
      providerInfo: ProviderConfig,
    ) => {
      const baseCache = isHard
        ? pruneProviderCapabilities(capabilityCacheRef.current, providerId)
        : capabilityCacheRef.current;
      const merged =
        metaList.length > 0
          ? mergeDiscoveredCapabilities(baseCache, providerId, metaList, providerInfo, {
              preserveExisting: !isHard,
            })
          : baseCache;
      const finalCache = isHard
        ? merged
        : pruneProviderCapabilities(merged, providerId, activeModels);

      capabilityCacheRef.current = finalCache;
      setCapabilityCache(finalCache);
      saveCapabilityCache(finalCache);
      pruneProviderReasoningOverrides(providerId, isHard ? undefined : activeModels);
      pruneProviderModalityOverrides(providerId, isHard ? undefined : activeModels);

      if (isHard && selectedProviderIdRef.current === providerId) {
        const activeModel = activeModels.includes(selectedModelRef.current)
          ? selectedModelRef.current
          : activeModels[0];
        if (activeModel) {
          const cap = resolveModelCapability(finalCache, providerInfo, activeModel);
          setReasoningEffort((prevEffort) => {
            const clamped = clampReasoningEffortForModel(prevEffort, cap);
            reasoningEffortRef.current = clamped;
            return clamped;
          });
        }
      }
    };

    if (isTauriRuntime()) {
      const updatedRust = await invokeBackend<RustProviderConfig>('refresh_provider_models', {
        providerId,
        baseUrlOverride: urlToUse,
        apiKeyOverride: trimmedKey || null,
        protocolOverride: protocolToUse ?? null,
        authHeaderOverride: authHeaderToUse ?? null,
      });
      if (!updatedRust) throw new Error('Backend не вернул список моделей');
      const mapped = mapRustProviderToUi(updatedRust);
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? {
                ...mapped,
                favoriteModels: mapped.favoriteModels?.length
                  ? mapped.favoriteModels
                  : p.favoriteModels,
              }
            : p,
        ),
      );
      const details = await invokeBackend<{
        model_meta?: DiscoveredModelMeta[];
      }>('discover_provider_details', {
        providerId,
        baseUrlOverride: urlToUse,
        apiKeyOverride: trimmedKey || null,
        protocolOverride: protocolToUse ?? null,
        authHeaderOverride: authHeaderToUse ?? null,
      }).catch(() => null);
      const metaList: DiscoveredModelMeta[] = (details?.model_meta ?? []).map((m) => ({
        id: m.id,
        supports_thinking: m.supports_thinking ?? null,
        supported_levels: m.supported_levels ?? [],
        context_length: m.context_length ?? undefined,
        supports_vision: m.supports_vision ?? null,
        supports_audio: m.supports_audio ?? null,
        supports_video: m.supports_video ?? null,
        supports_pdf: m.supports_pdf ?? null,
        supports_text: m.supports_text ?? null,
      }));
      applyCapabilityRefresh(mapped.models, metaList, mapped);

      if (selectedProviderId === providerId && !mapped.models.includes(selectedModel)) {
        setSelectedModel(mapped.models[0]);
      }
      appendLog(
        'info',
        'llm::models',
        `Обновлён список моделей ${mapped.name}${isHard ? ' (hard reload — кэш сброшен)' : ''}: ${mapped.models.length} шт. (n_ctx ${mapped.contextLength})`,
      );
      return `Загружено моделей: ${mapped.models.length} (n_ctx ${mapped.contextLength.toLocaleString('ru-RU')})${isHard ? ' · кэш сброшен' : ''}`;
    }

    const sessionKey = trimmedKey || previewKeysRef.current.get(providerId);
    const result = await fetchProviderModelsWeb(urlToUse, sessionKey, {
      protocol: protocolToUse,
      authHeader: authHeaderToUse,
    });
    const savedUrl = result.resolvedUrl || urlToUse;
    const updatedTarget: ProviderConfig = {
      ...target,
      baseUrl: savedUrl,
      models: result.models,
      contextLength: result.contextLength ?? target.contextLength,
      protocol: protocolToUse ?? target.protocol,
      authHeader: authHeaderToUse ?? target.authHeader,
    };
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? updatedTarget : p)),
    );
    applyCapabilityRefresh(result.models, result.modelDetails ?? [], updatedTarget);
    if (selectedProviderId === providerId && !result.models.includes(selectedModel)) {
      setSelectedModel(result.models[0]);
    }
    return `Загружено моделей: ${result.models.length}${isHard ? ' · кэш сброшен' : ''}`;
  };

  const handleSelectProviderModel = (providerId: string, modelId: string) => {
    setSelectedProviderId(providerId);
    setSelectedModel(modelId);
    setRecentModels((prev) => recordRecentModel(prev, providerId, modelId));
    const forcedEffort = settingsRef.current.modelReasoningOverrides?.[`${providerId}::${modelId}`];
    if (forcedEffort) {
      setReasoningEffort(forcedEffort);
      return;
    }
    const prov = providers.find((p) => p.id === providerId);
    if (prov && modelId) {
      const cap = resolveModelCapability(capabilityCache, prov, modelId);
      setReasoningEffort((prevEffort) => clampReasoningEffortForModel(prevEffort, cap));
    }
  };

  const handleToggleFavoriteModel = (providerId: string, modelId: string) => {
    setFavoriteModelKeys((prev) => {
      const next = toggleFavoriteModelKey(prev, providerId, modelId);
      const isNowFav = next.includes(`${providerId}::${modelId}`);
      setProviders((prevProvs) =>
        prevProvs.map((p) => {
          if (p.id !== providerId) return p;
          const existing = new Set(p.favoriteModels ?? []);
          if (isNowFav) {
            existing.add(modelId);
          } else {
            existing.delete(modelId);
          }
          return { ...p, favoriteModels: Array.from(existing) };
        }),
      );
      return next;
    });
  };

  const handleSetDefaultModel = (ref: DefaultModelRef | null) => {
    const clean =
      ref && ref.providerId.trim() && ref.modelId.trim()
        ? { providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }
        : null;
    defaultModelRef.current = clean;
    setDefaultModel(clean);
    saveDefaultModel(clean);
    if (clean) {
      const provName = providersRef.current.find((p) => p.id === clean.providerId)?.name ?? clean.providerId;
      showToast(`Модель по умолчанию: ${clean.modelId} (${provName})`);
    } else {
      showToast('Модель по умолчанию сброшена');
    }
  };

  const handleToggleDefaultModel = (providerId: string, modelId: string) => {
    const next = toggleDefaultModel(defaultModelRef.current, providerId, modelId);
    handleSetDefaultModel(next);
  };

  const handleSetDefaultSttModel = (ref: DefaultSttModelRef | null) => {
    const clean =
      ref && ref.providerId.trim() && ref.modelId.trim()
        ? { providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }
        : null;
    defaultSttModelRef.current = clean;
    setDefaultSttModel(clean);
    saveDefaultSttModel(clean);
    if (clean) {
      const prov = providersRef.current.find((p) => p.id === clean.providerId);
      showToast(`STT по умолчанию: ${clean.modelId}${prov ? ` (${prov.name})` : ''}`);
    } else {
      showToast('STT-модель по умолчанию сброшена');
    }
  };

  const handleToggleDefaultSttModel = (providerId: string, modelId: string) => {
    const next = toggleDefaultSttModel(defaultSttModelRef.current, providerId, modelId);
    handleSetDefaultSttModel(next);
  };

  const handleUpdateLocalWhisperConfig = (patch: Partial<LocalWhisperConfig>) => {
    setLocalWhisperConfig((prev) => {
      const next: LocalWhisperConfig = { ...prev, ...patch };
      localWhisperConfigRef.current = next;
      saveLocalWhisperConfig(next);
      return next;
    });
  };

  const handleTranscribeAudio = async (att: AttachmentItem): Promise<string> => {
    if (!att.dataBase64) {
      throw new Error('Отсутствуют аудиоданные для расшифровки.');
    }
    const strategy = resolveAudioInputStrategy({
      activeModelSupportsAudio: false,
      defaultSttModel: defaultSttModelRef.current,
      localWhisperConfig: localWhisperConfigRef.current,
      providers: providersRef.current,
    });
    if (strategy.mode === 'stt_api' && strategy.provider && strategy.modelId) {
      const lang = localWhisperConfigRef.current.language || 'auto';
      if (isTauriRuntime()) {
        const res = await invokeBackend<string>('transcribe_audio_api', {
          providerId: strategy.provider.id,
          model: strategy.modelId,
          fileName: att.name,
          mimeType: att.mimeType ?? null,
          audioBase64: att.dataBase64,
          language: lang,
        });
        return (res ?? '').trim();
      }
      const sessionKey = previewKeysRef.current.get(strategy.provider.id);
      return await transcribeAudioWeb({
        baseUrl: strategy.provider.baseUrl,
        apiKey: sessionKey,
        model: strategy.modelId,
        fileName: att.name,
        mimeType: att.mimeType,
        base64: att.dataBase64,
        language: lang,
      });
    }
    if (strategy.mode === 'stt_local') {
      if (!isTauriRuntime()) {
        throw new Error(
          'Локальный запуск бинарника Whisper доступен в десктопном приложении — выберите HTTP STT-модель.',
        );
      }
      const cfg = localWhisperConfigRef.current;
      const res = await invokeBackend<string>('transcribe_audio_local_whisper', {
        enginePath: cfg.enginePath,
        modelPath: cfg.modelPath,
        fileName: att.name,
        audioBase64: att.dataBase64,
        language: cfg.language || 'auto',
      });
      return (res ?? '').trim();
    }
    throw new Error('Не настроена STT-модель или локальный движок Whisper.');
  };

  const handleSetDefaultOcrModel = (ref: DefaultOcrModelRef | null) => {
    const clean =
      ref && ref.providerId.trim() && ref.modelId.trim()
        ? { providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }
        : null;
    defaultOcrModelRef.current = clean;
    setDefaultOcrModel(clean);
    saveDefaultOcrModel(clean);
    if (clean) {
      const prov = providersRef.current.find((p) => p.id === clean.providerId);
      showToast(`OCR по умолчанию: ${clean.modelId}${prov ? ` (${prov.name})` : ''}`);
    } else {
      showToast('OCR-модель по умолчанию сброшена');
    }
  };

  const handleToggleDefaultOcrModel = (providerId: string, modelId: string) => {
    const next = toggleDefaultOcrModel(defaultOcrModelRef.current, providerId, modelId);
    handleSetDefaultOcrModel(next);
  };

  const handleUpdateLocalOcrConfig = (patch: Partial<LocalOcrConfig>) => {
    setLocalOcrConfig((prev) => {
      const next: LocalOcrConfig = { ...prev, ...patch };
      localOcrConfigRef.current = next;
      saveLocalOcrConfig(next);
      return next;
    });
  };

  const handleOcrImage = async (att: AttachmentItem): Promise<string> => {
    if (!att.dataBase64) {
      throw new Error('Отсутствуют данные изображения для OCR.');
    }
    const cfg = localOcrConfigRef.current;
    const strategy = resolveImageInputStrategy({
      activeModelSupportsVision: false,
      defaultOcrModel: defaultOcrModelRef.current,
      localOcrConfig: cfg,
      providers: providersRef.current,
    });
    if (strategy.mode === 'ocr_api' && strategy.provider && strategy.modelId) {
      if (isTauriRuntime()) {
        const res = await invokeBackend<string>('ocr_image_api', {
          providerId: strategy.provider.id,
          model: strategy.modelId,
          mimeType: att.mimeType ?? null,
          imageBase64: att.dataBase64,
          prompt: cfg.prompt || null,
        });
        return (res ?? '').trim();
      }
      const sessionKey = previewKeysRef.current.get(strategy.provider.id);
      return await extractTextViaOcrApiWeb({
        baseUrl: strategy.provider.baseUrl,
        apiKey: sessionKey,
        model: strategy.modelId,
        mimeType: att.mimeType,
        base64: att.dataBase64,
        prompt: cfg.prompt,
      });
    }
    if (strategy.mode === 'ocr_local_cli') {
      if (!isTauriRuntime()) {
        throw new Error(
          'Локальный запуск Tesseract CLI доступен в десктопном приложении — установите встроенный OCR (Tesseract.js) или выберите HTTP OCR-модель.',
        );
      }
      const res = await invokeBackend<string>('ocr_image_local_tesseract', {
        enginePath: cfg.enginePath,
        fileName: att.name,
        imageBase64: att.dataBase64,
        language: cfg.language || 'rus+eng',
      });
      return (res ?? '').trim();
    }
    if (strategy.mode === 'ocr_browser') {
      return await extractTextViaBrowserTesseract({
        base64: att.dataBase64,
        mimeType: att.mimeType,
        language: cfg.language || 'rus+eng',
      });
    }
    throw new Error('Не настроена OCR-модель или встроенный пакет Tesseract.');
  };

  const handleDeleteProvider = (providerId: string) => {
    if (providers.length <= 1) return;
    setProviders((prev) => {
      const next = prev.filter((p) => p.id !== providerId);
      if (selectedProviderId === providerId && next[0]) {
        setSelectedProviderId(next[0].id);
        setSelectedModel(next[0].models[0]);
      }
      return next;
    });
    const pruned = pruneProviderCapabilities(capabilityCacheRef.current, providerId);
    capabilityCacheRef.current = pruned;
    setCapabilityCache(pruned);
    saveCapabilityCache(pruned);
    pruneProviderReasoningOverrides(providerId);
    pruneProviderModalityOverrides(providerId);
    previewKeysRef.current.delete(providerId);
    if (isTauriRuntime()) {
      void invokeBackend('delete_provider', { providerId }).catch(() => {});
    }
    showToast('Провайдер удалён');
  };

  const handleCreateChat = () => {
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    if (remoteHost && isTauriRuntime()) {
      void (async () => {
        try {
          const created = await invokeBackend<RustChatSession>('remote_create_chat', {
            targetUrl: remoteHost,
            token: remoteTokenRef.current || null,
            title: 'Новый чат',
          });
          if (created) {
            const uiChat = mapRustChatToUi(created);
            setChats((prev) => [uiChat, ...prev.filter((c) => c.id !== uiChat.id)]);
            setActiveChatId(uiChat.id);
            setMode('chat');
            showToast('Чат создан на хосте');
          }
        } catch (err) {
          showToast(formatError(err, 'Не удалось создать чат на хосте'));
        }
      })();
      return;
    }

    const id = `chat-${Date.now()}`;
    const nextChat: ChatSession = {
      id,
      title: 'Новый чат',
      autoTitled: true,
      systemPrompt: '',
      storageFile: `${settings.chatsFolder}/${id}.json`,
      updatedAt: nowIsoTimestamp(),
      messages: [],
    };
    setChats((prev) => [nextChat, ...prev]);
    setActiveChatId(id);
    setMode('chat');
    persistChatToDisk(nextChat);
    appendLog('info', 'chats::manager', `Создан новый чат (${nextChat.storageFile})`);
  };

  const handleQuitApp = () => {
    if (isTauriRuntime()) {
      void invokeBackend('quit_app').catch((err) => {
        showToast(`Не удалось закрыть приложение: ${formatError(err, 'ошибка выхода')}`);
      });
      return;
    }
    showToast(getQuitToastMessage(settings.platform));
  };

  const handleUpdateSettings = (patch: Partial<SettingsState>): void | Promise<void> => {
    const normalizedPatch: Partial<SettingsState> = { ...patch };
    if (patch.keepAwakeMode !== undefined || typeof patch.keepAwakeDesktop === 'boolean') {
      const explicitMode =
        patch.keepAwakeMode !== undefined
          ? patch.keepAwakeMode
          : patch.keepAwakeDesktop === false
            ? 'off'
            : settingsRef.current.keepAwakeMode === 'off'
              ? 'model'
              : settingsRef.current.keepAwakeMode;
      const resolvedKeepMode = normalizeKeepAwakeMode(
        explicitMode,
        typeof patch.keepAwakeDesktop === 'boolean'
          ? patch.keepAwakeDesktop
          : settingsRef.current.keepAwakeDesktop,
      );
      normalizedPatch.keepAwakeMode = resolvedKeepMode;
      normalizedPatch.keepAwakeDesktop = resolvedKeepMode !== 'off';
      userChangedKeepAwakeRef.current = true;
      try {
        localStorage.setItem(KEEP_AWAKE_STORAGE_KEY, resolvedKeepMode);
      } catch {
        // Ignore storage quota issues
      }
    }
    settingsRef.current = { ...settingsRef.current, ...normalizedPatch };
    setSettings((prev) => {
      const next = { ...prev, ...normalizedPatch };
      settingsRef.current = next;
      return next;
    });
    if (isTauriRuntime() && typeof normalizedPatch.minimizeToTray === 'boolean') {
      return invokeBackend('set_minimize_to_tray', { enabled: normalizedPatch.minimizeToTray })
        .then(() => undefined)
        .catch((err) => {
          showToast(`Не удалось сохранить настройку трея: ${formatError(err, 'ошибка записи')}`);
          throw err;
        });
    }
    if (isTauriRuntime() && typeof normalizedPatch.autostartEnabled === 'boolean') {
      const requested = normalizedPatch.autostartEnabled;
      return invokeBackend<boolean>('set_autostart_enabled', { enabled: requested })
        .then((applied) => {
          if (typeof applied === 'boolean') {
            setSettings((prev) => ({ ...prev, autostartEnabled: applied }));
          }
        })
        .catch((err) => {
          setSettings((prev) => ({ ...prev, autostartEnabled: !requested }));
          showToast(
            `Не удалось изменить автозапуск: ${formatError(err, 'ошибка регистрации в ОС')}`,
          );
          throw err;
        });
    }
    if (isTauriRuntime() && normalizedPatch.keepAwakeMode !== undefined) {
      return invokeBackend('sync_keep_awake_state', {
        mode: normalizedPatch.keepAwakeMode,
        activeWatchProjectIds: getActiveWatchProjectIds(projectsRef.current),
      })
        .then(() => undefined)
        .catch(() => {
          // Non-fatal on Android or headless builds
        });
    }
  };

  const handleChangeAgentSideTab = (nextTab: AgentSidePanelTab) => {
    setAgentSideTab(nextTab);
    if (!isVerticalLayout) {
      setAgentSideTabDesktop(nextTab);
      if (isWideMultiColumn) {
        if (nextTab === 'none') {
          setAgentDesktopPanels({ plan: false, files: false, terminal: false, preview: false });
        } else {
          setAgentDesktopPanels((prev) => ({ ...prev, [nextTab]: true }));
        }
      } else {
        setAgentDesktopPanels({
          plan: nextTab === 'plan',
          files: nextTab === 'files',
          terminal: nextTab === 'terminal',
          preview: nextTab === 'preview',
        });
      }
    }
  };

  const syncDerivedPanelsFromSplitTree = (nextTree: SplitLayoutNode) => {
    const panels = deriveDesktopPanelsFromTree(nextTree);
    setAgentDesktopPanels(panels);
    const activeList = getActiveDesktopPanelTabs(panels, true);
    const nextPrimary = activeList[0] ?? 'none';
    setAgentSideTab(nextPrimary);
    setAgentSideTabDesktop(nextPrimary);
  };

  const skipTierPersistRef = useRef<boolean>(false);

  useEffect(() => {
    if (lastWorkspaceTierRef.current === null) {
      lastWorkspaceTierRef.current = activeWorkspaceTier;
      if (!layoutPresetsByTierRef.current[activeWorkspaceTier]) {
        const nextPresets = { ...layoutPresetsByTierRef.current, [activeWorkspaceTier]: workspaceSplitTree };
        layoutPresetsByTierRef.current = nextPresets;
        setLayoutPresetsByTier(nextPresets);
      }
      return;
    }
    if (lastWorkspaceTierRef.current === activeWorkspaceTier) return;
    lastWorkspaceTierRef.current = activeWorkspaceTier;
    const saved = layoutPresetsByTierRef.current[activeWorkspaceTier];
    const nextTree = saved ? sanitizeSplitTree(saved) : getDefaultSplitTreeForTier(activeWorkspaceTier);
    skipTierPersistRef.current = true;
    setWorkspaceSplitTree(nextTree);
    syncDerivedPanelsFromSplitTree(nextTree);
  }, [activeWorkspaceTier]);

  useEffect(() => {
    if (lastWorkspaceTierRef.current === null) return;
    if (skipTierPersistRef.current) {
      skipTierPersistRef.current = false;
      return;
    }
    const tier = activeWorkspaceTierRef.current;
    const prevTree = layoutPresetsByTierRef.current[tier];
    if (prevTree === workspaceSplitTree) return;
    const nextPresets = { ...layoutPresetsByTierRef.current, [tier]: workspaceSplitTree };
    layoutPresetsByTierRef.current = nextPresets;
    setLayoutPresetsByTier(nextPresets);
    setSettings((prev) => ({
      ...prev,
      layoutPresetsByTier: {
        ...(prev.layoutPresetsByTier ?? {}),
        [tier]: workspaceSplitTree,
      },
    }));
  }, [workspaceSplitTree]);

  const commitPaneDisplayPrefs = (nextPrefs: PaneDisplayPrefsMap) => {
    paneDisplayPrefsRef.current = nextPrefs;
    setPaneDisplayPrefs(nextPrefs);
    setSettings((prev) => ({
      ...prev,
      paneDisplayPrefs: Object.keys(nextPrefs).length > 0 ? nextPrefs : undefined,
    }));
  };

  const handleUpdatePaneDisplayPrefs = (
    key: AdjustablePaneKey,
    patch: Partial<PaneDisplayPrefs>,
  ) => {
    const nextPrefs = patchPaneDisplayPrefs(paneDisplayPrefsRef.current, key, patch);
    commitPaneDisplayPrefs(nextPrefs);
  };

  const forgetClosedTabDisplayPrefs = (prevTree: SplitLayoutNode, nextTree: SplitLayoutNode) => {
    const prevPanels = new Set(collectTreePanels(prevTree));
    const nextPanels = new Set(collectTreePanels(nextTree));
    let nextPrefs = paneDisplayPrefsRef.current;
    let changed = false;
    for (const key of ['files', 'terminal'] as const) {
      if (prevPanels.has(key) && !nextPanels.has(key) && nextPrefs[key] !== undefined) {
        nextPrefs = resetPaneDisplayPrefs(nextPrefs, key);
        changed = true;
      }
    }
    if (changed) {
      commitPaneDisplayPrefs(nextPrefs);
    }
  };

  const handleToggleDesktopPanel = (panel: keyof AgentDesktopPanels) => {
    setWorkspaceSplitTree((prev) => {
      const next = togglePanelInSplitTree(
        prev,
        panel,
        activeWorkspaceTierRef.current === 'cols1' ? 'vertical' : undefined,
      );
      syncDerivedPanelsFromSplitTree(next);
      forgetClosedTabDisplayPrefs(prev, next);
      return next;
    });
  };

  const handleToggleFeedPane = () => {
    setWorkspaceSplitTree((prev) => {
      const next = toggleWorkspacePaneInSplitTree(
        prev,
        'feed',
        activeWorkspaceTierRef.current === 'cols1' ? 'vertical' : 'horizontal',
      );
      syncDerivedPanelsFromSplitTree(next);
      return next;
    });
  };

  const handleSplitWorkspacePane = (
    leafId: string,
    direction: SplitDirection,
    newPanel?: WorkspacePaneKind,
  ) => {
    setWorkspaceSplitTree((prev) => {
      const next = splitPaneNode(prev, leafId, direction, newPanel);
      syncDerivedPanelsFromSplitTree(next);
      return next;
    });
  };

  const handleCloseWorkspacePane = (leafId: string) => {
    setWorkspaceSplitTree((prev) => {
      const next = closePaneNode(prev, leafId);
      syncDerivedPanelsFromSplitTree(next);
      forgetClosedTabDisplayPrefs(prev, next);
      return next;
    });
  };

  const handleChangeWorkspacePanePanel = (leafId: string, panel: WorkspacePaneKind) => {
    setWorkspaceSplitTree((prev) => {
      const next = setPanePanel(prev, leafId, panel);
      syncDerivedPanelsFromSplitTree(next);
      forgetClosedTabDisplayPrefs(prev, next);
      return next;
    });
  };

  const handleUpdateWorkspaceSplitRatio = (splitId: string, nextRatio: number) => {
    setWorkspaceSplitTree((prev) => updateSplitRatio(prev, splitId, nextRatio));
  };

  const handleResetWorkspaceLayout = () => {
    const next = getDefaultSplitTreeForTier(activeWorkspaceTierRef.current);
    setWorkspaceSplitTree(next);
    syncDerivedPanelsFromSplitTree(next);
    showToast(`Макет блоков сброшен (${getWorkspaceWidthTierLabel(activeWorkspaceTierRef.current)})`);
  };

  const handleOpenFileGitHistory = (relPath: string) => {
    setGitFileFilter(relPath);
    setWorkspaceSplitTree((prev) => {
      const hasGit = collectTreePanels(prev).includes('git');
      if (hasGit) return prev;
      const next = togglePanelInSplitTree(prev, 'git');
      syncDerivedPanelsFromSplitTree(next);
      return next;
    });
  };

  const handleOpenDiffInFilesPreview = (relPath: string, commitHash: string | null) => {
    previewReqNonceRef.current += 1;
    setActivePreviewFile(relPath);
    setActivePreviewCommitHash(commitHash);
    setExternalFilePreviewRequest({
      relPath,
      commitHash,
      mode: 'git',
      nonce: previewReqNonceRef.current,
    });
    if (!canUseSplitWorkspace) {
      handleChangeAgentSideTab('files');
    }
  };

  const handleLoadGitHistory = async (
    projectId: string,
    filePath: string | null,
  ): Promise<GitHistoryCommit[]> => {
    if (!isTauriRuntime()) {
      throw new Error('use_demo_fallback');
    }
    const res = await invokeBackend<GitHistoryCommit[]>('git_history_list', {
      projectId,
      filePath,
      limit: 80,
    });
    return Array.isArray(res) ? res : [];
  };

  const handleLoadGitCommitDiff = async (
    projectId: string,
    hash: string,
    filePath: string | null,
  ): Promise<string> => {
    if (!isTauriRuntime()) return '';
    const res = await invokeBackend<string>('git_commit_detail', {
      projectId,
      hash,
      filePath,
    });
    return typeof res === 'string' ? res : '';
  };

  const getCurrentContextualSearchZone = (): SearchZone => {
    const activeEl =
      typeof document !== 'undefined' && document.activeElement instanceof Element
        ? document.activeElement
        : null;
    const isFilesPanelVisible =
      mode === 'agent' &&
      (!canUseSplitWorkspace ? agentSideTab === 'files' : Boolean(desktopPanelsFromSplit.files));
    const isTerminalPanelVisible =
      mode === 'agent' &&
      (!canUseSplitWorkspace ? agentSideTab === 'terminal' : Boolean(desktopPanelsFromSplit.terminal));
    const isPreviewPanelVisible =
      mode === 'agent' &&
      (!canUseSplitWorkspace ? agentSideTab === 'preview' : Boolean(desktopPanelsFromSplit.preview));
    const isGitPanelVisible =
      mode === 'agent' &&
      (!canUseSplitWorkspace ? agentSideTab === 'git' : Boolean(desktopPanelsFromSplit.git));
    const isSidebarVisible = (viewportSize.width >= 1024 && sidebarPinned) || sidebarMobileOpen;
    const pointerNewerThanFocus =
      lastPointerZoneSeqRef.current.seq > lastFocusZoneSeqRef.current.seq;
    return resolveContextualSearchZone({
      sidebarMobileOpen,
      filesVisible: isFilesPanelVisible,
      terminalVisible: isTerminalPanelVisible,
      previewVisible: isPreviewPanelVisible,
      gitVisible: isGitPanelVisible,
      sidebarVisible: isSidebarVisible,
      activeElementZone: extractSearchZoneFromElement(activeEl),
      lastPointerZone: lastPointerZoneRef.current,
      pointerNewerThanFocus,
    });
  };

  const isSearchZoneAvailable = (zone: SearchZone): boolean => {
    if (zone === 'feed') return true;
    if (zone === 'sidebar') return (viewportSize.width >= 1024 && sidebarPinned) || sidebarMobileOpen;
    if (mode !== 'agent') return false;
    if (zone === 'files') {
      return !canUseSplitWorkspace ? agentSideTab === 'files' : Boolean(desktopPanelsFromSplit.files);
    }
    if (zone === 'terminal') {
      return !canUseSplitWorkspace ? agentSideTab === 'terminal' : Boolean(desktopPanelsFromSplit.terminal);
    }
    if (zone === 'preview') {
      return !canUseSplitWorkspace ? agentSideTab === 'preview' : Boolean(desktopPanelsFromSplit.preview);
    }
    if (zone === 'git') {
      return !canUseSplitWorkspace ? agentSideTab === 'git' : Boolean(desktopPanelsFromSplit.git);
    }
    return false;
  };

  const triggerContextualSearch = (explicitZone?: SearchZone) => {
    const zone = explicitZone ?? getCurrentContextualSearchZone();
    setActiveSearchZone(zone);
    if (zone === 'sidebar') {
      setSidebarSearchOpen(true);
      setSidebarSearchFocusNonce((n) => n + 1);
      return;
    }
    if (zone === 'files' && isSearchZoneAvailable('files')) {
      setFileTreeSearchOpen(true);
      setFileTreeSearchFocusNonce((n) => n + 1);
      return;
    }
    if (zone === 'terminal' && isSearchZoneAvailable('terminal')) {
      setTerminalSearchOpen(true);
      setTerminalSearchFocusNonce((n) => n + 1);
      return;
    }
    if (zone === 'preview' && isSearchZoneAvailable('preview')) {
      setPreviewSearchOpen(true);
      setPreviewSearchFocusNonce((n) => n + 1);
      return;
    }
    if (zone === 'git' && isSearchZoneAvailable('git')) {
      setGitSearchOpen(true);
      setGitSearchFocusNonce((n) => n + 1);
      return;
    }
    setFindOpen(true);
    setFeedFindFocusNonce((n) => n + 1);
  };

  useEffect(() => {
    const updateZoneFromEvent = (target: EventTarget | null, source: 'pointer' | 'focus') => {
      if (!(target instanceof Element)) return;
      if (target.closest('[data-testid="global-search-button"]')) return;
      const zone = extractSearchZoneFromElement(target);
      if (zone) {
        zoneInteractionSeqRef.current += 1;
        const seq = zoneInteractionSeqRef.current;
        if (source === 'pointer') {
          lastPointerZoneRef.current = zone;
          lastPointerZoneSeqRef.current = { zone, seq };
        } else {
          lastFocusZoneSeqRef.current = { zone, seq };
        }
        setActiveSearchZone(zone);
      }
    };
    const onPointerDown = (e: PointerEvent) => updateZoneFromEvent(e.target, 'pointer');
    const onFocusIn = (e: FocusEvent) => updateZoneFromEvent(e.target, 'focus');
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);

  const handleBackNavigation = (source: BackNavigationSource): boolean => {
    if (topbarDrawerOpen && source === 'escape') {
      setTopbarDrawerOpen(false);
      return true;
    }
    if (sidebarSearchOpen && sidebarMobileOpen) {
      setSidebarSearchOpen(false);
      return true;
    }
    if (fileTreeSearchOpen && mode === 'agent') {
      const activeEl =
        typeof document !== 'undefined' && document.activeElement instanceof Element
          ? document.activeElement
          : null;
      if (extractSearchZoneFromElement(activeEl) === 'files') {
        setFileTreeSearchOpen(false);
        return true;
      }
    }
    if (sidebarSearchOpen) {
      const activeEl =
        typeof document !== 'undefined' && document.activeElement instanceof Element
          ? document.activeElement
          : null;
      if (extractSearchZoneFromElement(activeEl) === 'sidebar') {
        setSidebarSearchOpen(false);
        return true;
      }
    }
    if (editingProject) {
      setEditingProject(null);
      return true;
    }
    const action = resolveBackAction(
      {
        releaseNotesOpen,
        migrationOpen,
        projectPickerOpen,
        editingChatOpen: editingChat !== null,
        settingsOpen,
        settingsSection,
        sidebarMobileOpen,
        agentOverlayOpen: mode === 'agent' && !canUseSplitWorkspace && agentSideTab !== 'none',
        findOpen,
        mode,
      },
      source,
    );
    switch (action) {
      case 'close_release_notes':
        setReleaseNotesOpen(false);
        return true;
      case 'close_migration':
        setMigrationOpen(false);
        return true;
      case 'close_project_picker':
        setProjectPickerOpen(false);
        return true;
      case 'close_chat_meta':
        setEditingChat(null);
        return true;
      case 'settings_to_hub':
        setSettingsSection('hub');
        return true;
      case 'close_settings':
        setSettingsOpen(false);
        return true;
      case 'close_mobile_sidebar':
        setSidebarMobileOpen(false);
        return true;
      case 'close_agent_panel':
        setAgentSideTab('none');
        return true;
      case 'close_find':
        setFindOpen(false);
        return true;
      case 'switch_to_chat':
        setMode('chat');
        return true;
      case 'none':
      default:
        return false;
    }
  };

  // Expose unified hierarchical Back handler for Android native OnBackPressedCallback
  useEffect(() => {
    const win = window as Window & { __mwaiHandleBack?: () => boolean };
    win.__mwaiHandleBack = () => handleBackNavigation('android_back');
    return () => {
      delete win.__mwaiHandleBack;
    };
  });

  const handleToggleFullscreen = async () => {
    if (isTauriRuntime() && isDesktopPlatform(settings.platform)) {
      try {
        const isFs = await invokeBackend<boolean>('toggle_fullscreen');
        appendLog('info', 'ui::window', isFs ? 'Включён полноэкранный режим (F11)' : 'Выход из полноэкранного режима (F11)');
        return;
      } catch (err) {
        appendLog('warn', 'ui::window', formatError(err, 'Не удалось переключить полный экран в Tauri'));
      }
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      showToast('Браузер заблокировал переключение полного экрана');
    }
  };

  // Global desktop hotkeys (layout-independent: Ctrl+Q/Й, Ctrl+N/Т, Ctrl+,/Б, Ctrl+Shift+M/Ь, F11, F12, plus Escape back stack)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (handleBackNavigation('escape')) {
          e.preventDefault();
        }
        return;
      }
      const action = matchGlobalHotkey(e);
      if (action === 'toggle_fullscreen') {
        e.preventDefault();
        void handleToggleFullscreen();
        return;
      }
      if (action === 'open_system_log') {
        e.preventDefault();
        setSettingsSection('updates_logs');
        setSettingsOpen(true);
        setSystemLogFocusSeq((n) => n + 1);
        return;
      }
      if (action === 'open_find') {
        e.preventDefault();
        triggerContextualSearch();
        return;
      }
      if (!isDesktopPlatform(settings.platform)) return;
      if (action === 'ui_scale_up' || action === 'ui_scale_down' || action === 'ui_scale_reset') {
        e.preventDefault();
        const isPortrait = window.innerHeight > window.innerWidth;
        const field = isPortrait ? 'uiScalePortrait' : 'uiScaleLandscape';
        setSettings((prev) => {
          const cur = clampUiScale(prev[field]);
          const next =
            action === 'ui_scale_reset'
              ? 100
              : clampUiScale(cur + (action === 'ui_scale_up' ? 5 : -5));
          showToast(`Масштаб интерфейса: ${next}%`);
          return { ...prev, [field]: next };
        });
        return;
      }
      if (action === 'quit_app') {
        e.preventDefault();
        handleQuitApp();
      } else if (action === 'new_chat') {
        e.preventDefault();
        handleCreateChat();
      } else if (action === 'toggle_settings') {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      } else if (action === 'toggle_mode') {
        e.preventDefault();
        setMode((prev) => (prev === 'chat' ? 'agent' : 'chat'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleSaveChatMeta = (chatId: string, title: string, systemPrompt: string) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== chatId) return c;
        const updated = { ...c, title, autoTitled: false, systemPrompt };
        persistChatToDisk(updated);
        return updated;
      }),
    );
    showToast(`Чат «${title}» обновлён`);
  };

  const handleDeleteChat = (chatId: string) => {
    if (chatsRef.current.length <= 1) return;
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      if (next.length === 0) return prev;
      if (activeChatId === chatId) {
        setActiveChatId(next[0].id);
      }
      return next;
    });
    void deleteScopeMediaCache({
      scopeType: 'chat',
      scopeId: chatId,
      settings: settingsRef.current,
    });
    if (isTauriRuntime()) {
      void invokeBackend('delete_chat_session', { chatId }).catch((err) => {
        appendLog('warn', 'chats::disk', formatError(err, 'Не удалось удалить чат с диска'));
      });
    }
    showToast('Чат удалён из локальной папки');
  };

  const mapUiMcpToRust = (srv: McpServerConfig): RustMcpServerConfig => ({
    id: srv.id,
    name: srv.name,
    transport: srv.transport,
    target: srv.target,
    enabled: srv.enabled,
    learned_notes: srv.learnedNotes || null,
    auth_token: srv.authToken || null,
    auto_learn: srv.autoLearn !== false,
    rules: normalizeMcpRules(srv.rules),
  });

  const mutateMcpServerRules = (
    serverId: string,
    updater: (srv: McpServerConfig) => McpServerConfig,
  ): McpServerConfig | undefined => {
    let updatedServer: McpServerConfig | undefined;
    setMcpServers((prev) => {
      const next = prev.map((srv) => {
        if (srv.id !== serverId) return srv;
        const mutated = updater(srv);
        updatedServer = mutated;
        return mutated;
      });
      mcpServersRef.current = next;
      return next;
    });
    if (updatedServer && isTauriRuntime()) {
      void invokeBackend('upsert_mcp_server', { server: mapUiMcpToRust(updatedServer) }).catch((err) => {
        appendLog('warn', 'mcp::rules', formatError(err, 'Не удалось сохранить правила MCP'));
      });
    }
    return updatedServer;
  };

  const handleToggleMcpAutoLearn = (mcpId: string, enabled: boolean) => {
    mutateMcpServerRules(mcpId, (srv) => ({ ...srv, autoLearn: enabled }));
    showToast(enabled ? 'Самообучение MCP включено' : 'Самообучение MCP приостановлено');
  };

  const handleAddMcpRule = (
    mcpId: string,
    input: {
      title: string;
      content: string;
      kind: McpRuleKind;
      toolName?: string;
      pinned?: boolean;
      source?: 'auto' | 'manual';
    },
  ) => {
    let addedTitle = '';
    mutateMcpServerRules(mcpId, (srv) => {
      const res = upsertMcpRule(srv.rules ?? [], {
        title: input.title,
        content: input.content,
        kind: input.kind,
        toolName: input.toolName,
        pinned: input.pinned,
        source: input.source ?? 'manual',
      });
      if (res.rule) addedTitle = res.rule.title;
      return { ...srv, rules: res.rules };
    });
    if (addedTitle) {
      showToast(`Правило MCP сохранено: ${addedTitle}`);
    }
  };

  const handleUpdateMcpRule = (
    mcpId: string,
    ruleId: string,
    patch: Partial<Pick<McpRuleItem, 'title' | 'content' | 'kind' | 'enabled' | 'pinned' | 'toolName'>>,
  ) => {
    mutateMcpServerRules(mcpId, (srv) => ({
      ...srv,
      rules: updateMcpRule(srv.rules ?? [], ruleId, patch).rules,
    }));
  };

  const handleDeleteMcpRule = (mcpId: string, ruleId: string) => {
    mutateMcpServerRules(mcpId, (srv) => ({
      ...srv,
      rules: deleteMcpRule(srv.rules ?? [], ruleId).rules,
    }));
    showToast('Правило MCP удалено');
  };

  const executeMcpRuleToolCall = (
    toolName: 'mcp_rule_upsert' | 'mcp_rule_delete',
    args: Record<string, unknown>,
  ): AgentToolExecutionResult => {
    if (!(settingsRef.current.autoSelfLearn ?? true)) {
      return {
        status: 'blocked',
        tool_name: toolName,
        summary: 'Самообучение отключено в настройках',
        output: 'Опция «Авто-самообучение» выключена в настройках mwai.',
      };
    }
    const serverRef = String(args.server ?? args.server_id ?? args.mcp ?? args.server_name ?? '').trim();
    const targetSrv = resolveMcpServerByRef(mcpServersRef.current, serverRef);
    if (!targetSrv) {
      const available = mcpServersRef.current
        .filter((s) => s.enabled)
        .map((s) => `${s.id} (${s.name})`)
        .join(', ');
      return {
        status: 'error',
        tool_name: toolName,
        summary: `MCP-сервер «${serverRef || 'не указан'}» не найден`,
        output: `Укажите server (ID или название). Активные серверы: ${available || 'нет'}.`,
      };
    }
    if (!isMcpAutoLearnEnabled(targetSrv)) {
      return {
        status: 'blocked',
        tool_name: toolName,
        summary: `Дообучение отключено для MCP «${targetSrv.name}»`,
        output: `В настройках MCP «${targetSrv.name}» выключено автоматическое дообучение.`,
      };
    }
    if (toolName === 'mcp_rule_delete') {
      const ruleId = String(args.rule_id ?? args.id ?? '').trim();
      const ruleTitle = String(args.title ?? '').trim().toLowerCase();
      const existingRules = normalizeMcpRules(targetSrv.rules);
      const targetRule = existingRules.find(
        (r) =>
          (ruleId && r.id === ruleId) ||
          (ruleTitle && r.title.trim().toLowerCase() === ruleTitle),
      );
      if (!targetRule) {
        return {
          status: 'error',
          tool_name: toolName,
          summary: `Правило MCP не найдено (${ruleId || ruleTitle || 'пусто'})`,
          output: 'Укажите точный rule_id из блока правил этого MCP-сервера.',
        };
      }
      mutateMcpServerRules(targetSrv.id, (srv) => ({
        ...srv,
        rules: deleteMcpRule(srv.rules ?? [], targetRule.id).rules,
      }));
      appendLog(
        'info',
        'mcp::rules',
        `Агент удалил правило MCP «${targetSrv.name}»: ${targetRule.title} (${targetRule.id})`,
      );
      return {
        status: 'ok',
        tool_name: toolName,
        summary: `Удалено правило MCP «${targetSrv.name}»: ${targetRule.title}`,
        output: `Правило [${targetRule.id}] «${targetRule.title}» удалено из MCP «${targetSrv.name}».`,
      };
    }

    const title = String(args.title ?? '').trim();
    const content = String(args.content ?? args.rule ?? args.text ?? '').trim();
    if (!content) {
      return {
        status: 'error',
        tool_name: toolName,
        summary: 'Пустой текст правила MCP',
        output: 'Передайте непустое поле content (и короткий title).',
      };
    }
    const kind = normalizeMcpRuleKind(args.kind ?? args.category);
    const ruleId = String(args.rule_id ?? args.id ?? '').trim() || undefined;
    const toolNameArg = String(args.tool_name ?? args.tool ?? '').trim() || undefined;
    let savedRule: McpRuleItem | null = null;
    let wasUpdated = false;
    mutateMcpServerRules(targetSrv.id, (srv) => {
      const res = upsertMcpRule(srv.rules ?? [], {
        id: ruleId,
        title: title || content.slice(0, 64),
        content,
        kind,
        toolName: toolNameArg,
        source: 'auto',
      });
      savedRule = res.rule;
      wasUpdated = res.action === 'updated';
      return { ...srv, rules: res.rules };
    });
    const finalRule = savedRule as McpRuleItem | null;
    if (!finalRule) {
      return {
        status: 'error',
        tool_name: toolName,
        summary: 'Не удалось сохранить правило MCP',
        output: 'Проверьте параметры title и content.',
      };
    }
    appendLog(
      'info',
      'mcp::rules',
      `MCP «${targetSrv.name}»: ${wasUpdated ? 'обновлено' : 'добавлено'} правило [${finalRule.kind}] «${finalRule.title}»`,
    );
    return {
      status: 'ok',
      tool_name: toolName,
      summary: `${wasUpdated ? 'Обновлено' : 'Добавлено'} правило MCP «${targetSrv.name}»: ${finalRule.title}`,
      output: `Сохранено правило [${finalRule.id}] (${finalRule.kind}) для MCP «${targetSrv.name}»: ${finalRule.title} — ${finalRule.content}`,
    };
  };

  const runMcpPostRunReflection = (params: {
    outcomesByServer: Map<string, string[]>;
    userQuery: string;
    finalAnswer: string;
    provider: ProviderConfig;
    modelId: string;
  }) => {
    if (!(settingsRef.current.autoSelfLearn ?? true)) return;
    if (params.outcomesByServer.size === 0) return;
    void (async () => {
      for (const [serverId, outcomes] of params.outcomesByServer.entries()) {
        if (outcomes.length === 0) continue;
        const srv = mcpServersRef.current.find((s) => s.id === serverId);
        if (!srv || !isMcpAutoLearnEnabled(srv)) continue;
        const prompt = buildMcpReflectionPrompt({
          servers: [srv],
          userRequest: params.userQuery,
          mcpCallOutcomes: outcomes,
          finalAnswer: params.finalAnswer,
        });
        const raw = await runQuickLlmTextCompletion(prompt, params.provider, params.modelId, 16000);
        if (!raw) continue;
        const actions = parseMcpReflectionActions(raw, [srv.id]);
        if (actions.length === 0) continue;
        let changedCount = 0;
        mutateMcpServerRules(srv.id, (cur) => {
          let nextRules = normalizeMcpRules(cur.rules);
          for (const act of actions) {
            if (act.action === 'delete' && act.ruleId) {
              const delRes = deleteMcpRule(nextRules, act.ruleId);
              nextRules = delRes.rules;
              if (delRes.deleted) changedCount += 1;
            } else if (act.action === 'upsert' && act.content) {
              const res = upsertMcpRule(nextRules, {
                id: act.ruleId,
                title: act.title || act.content.slice(0, 64),
                content: act.content,
                kind: act.kind ?? 'practice',
                toolName: act.toolName,
                source: 'auto',
              });
              nextRules = res.rules;
              if (res.rule) changedCount += 1;
            }
          }
          return { ...cur, rules: nextRules };
        });
        if (changedCount > 0) {
          appendLog(
            'info',
            'mcp::rules',
            `Авто-рефлексия MCP «${srv.name}»: обновлено правил (${changedCount})`,
          );
        }
      }
    })();
  };

  const persistSlashCommandsToRust = (nextCommands: SlashCommandConfig[]) => {
    if (!isTauriRuntime()) return;
    const payload: RustSlashCommandDef[] = nextCommands.map((c) => {
      const accessMode = resolveSlashCommandAgentAccess(c);
      return {
        command: c.command,
        description: c.description,
        category: c.category,
        run_on_startup: Boolean(c.runOnStartup),
        agent_available: accessMode !== 'off',
        agent_access_mode: accessMode,
        execution_mode: c.executionMode === 'terminal' ? 'terminal' : 'background',
        script: c.script || null,
      };
    });
    void invokeBackend('save_slash_commands', { commands: payload }).catch((err) => {
      appendLog('warn', 'slash', formatError(err, 'Не удалось сохранить слэш-команды'));
    });
  };

  const handleToggleMcp = (mcpId: string) => {
    setMcpServers((prev) => {
      const next = prev.map((m) => (m.id === mcpId ? { ...m, enabled: !m.enabled } : m));
      const updated = next.find((m) => m.id === mcpId);
      if (updated && isTauriRuntime()) {
        void invokeBackend('upsert_mcp_server', { server: mapUiMcpToRust(updated) }).catch(() => {});
      }
      return next;
    });
  };

  const handleAddMcp = (server: McpServerConfig) => {
    setMcpServers((prev) => {
      const next = [...prev, server];
      mcpServersRef.current = next;
      return next;
    });
    if (isTauriRuntime()) {
      void invokeBackend('upsert_mcp_server', { server: mapUiMcpToRust(server) }).catch((err) => {
        appendLog('warn', 'mcp', formatError(err, 'Не удалось сохранить MCP-сервер'));
      });
      if (server.enabled && server.transport === 'http_sse' && /^https?:\/\//i.test(server.target.trim())) {
        void invokeBackend<McpProbeResult>('probe_mcp_server', {
          server: mapUiMcpToRust(server),
        })
          .then((res) => {
            if (!res) return;
            setMcpProbes((prev) => {
              const next = { ...prev, [server.id]: res };
              mcpProbesRef.current = next;
              return next;
            });
            if (res.ok) {
              appendLog('info', 'mcp::auto-probe', `${server.name}: инструментов ${res.tools.length}`);
            }
          })
          .catch(() => {});
      }
    }
    appendLog('info', 'mcp', `Добавлен MCP-сервер «${server.name}» (${server.transport})`);
    showToast(`MCP-сервер «${server.name}» добавлен`);
  };

  const handleUpdateMcp = (mcpId: string, patch: Partial<McpServerConfig>) => {
    let updatedServer: McpServerConfig | undefined;
    setMcpServers((prev) => {
      const next = prev.map((m) => (m.id === mcpId ? { ...m, ...patch } : m));
      mcpServersRef.current = next;
      const updated = next.find((m) => m.id === mcpId);
      updatedServer = updated;
      if (updated && isTauriRuntime()) {
        void invokeBackend('upsert_mcp_server', { server: mapUiMcpToRust(updated) }).catch((err) => {
          appendLog('warn', 'mcp', formatError(err, 'Не удалось обновить MCP-сервер'));
        });
      }
      return next;
    });
    if (patch.target !== undefined || patch.transport !== undefined || patch.authToken !== undefined) {
      setMcpProbes((prev) => {
        const next = { ...prev };
        delete next[mcpId];
        mcpProbesRef.current = next;
        return next;
      });
      if (
        isTauriRuntime() &&
        updatedServer?.enabled &&
        updatedServer.transport === 'http_sse' &&
        /^https?:\/\//i.test(updatedServer.target.trim())
      ) {
        const srv = updatedServer;
        void invokeBackend<McpProbeResult>('probe_mcp_server', {
          server: mapUiMcpToRust(srv),
        })
          .then((res) => {
            if (!res) return;
            setMcpProbes((prev) => {
              const next = { ...prev, [srv.id]: res };
              mcpProbesRef.current = next;
              return next;
            });
          })
          .catch(() => {});
      }
    }
    showToast('Настройки MCP-сервера сохранены');
  };

  const handleDeleteMcp = (mcpId: string) => {
    setMcpServers((prev) => prev.filter((m) => m.id !== mcpId));
    setMcpProbes((prev) => {
      const next = { ...prev };
      delete next[mcpId];
      return next;
    });
    if (isTauriRuntime()) {
      void invokeBackend('delete_mcp_server', { mcpId }).catch(() => {});
    }
    showToast('MCP-сервер удалён');
  };

  const handleProbeMcp = async (mcpId: string): Promise<McpProbeResult> => {
    const server = mcpServers.find((m) => m.id === mcpId);
    if (!server) {
      return {
        server_id: mcpId,
        ok: false,
        server_name: null,
        protocol_version: null,
        tools: [],
        error: 'MCP-сервер не найден',
      };
    }
    try {
      const result = isTauriRuntime()
        ? (await invokeBackend<McpProbeResult>('probe_mcp_server', {
            server: mapUiMcpToRust(server),
          })) || {
            server_id: mcpId,
            ok: false,
            server_name: null,
            protocol_version: null,
            tools: [],
            error: 'Backend не вернул ответ MCP',
          }
        : simulatePreviewMcpProbe(server);
      setMcpProbes((prev) => ({ ...prev, [mcpId]: result }));
      appendLog(
        result.ok ? 'info' : 'warn',
        'mcp::probe',
        result.ok
          ? `${server.name}: найдено инструментов ${result.tools.length}`
          : `${server.name}: ${result.error || 'ошибка проверки'}`,
      );
      showToast(
        result.ok
          ? `MCP «${server.name}»: найдено ${result.tools.length} инструментов`
          : `MCP «${server.name}»: ${result.error || 'недоступен'}`,
      );
      return result;
    } catch (err) {
      const msg = formatError(err, 'Ошибка проверки MCP');
      const fallback: McpProbeResult = {
        server_id: mcpId,
        ok: false,
        server_name: null,
        protocol_version: null,
        tools: [],
        error: msg,
      };
      setMcpProbes((prev) => ({ ...prev, [mcpId]: fallback }));
      appendLog('warn', 'mcp::probe', `${server.name}: ${msg}`);
      return fallback;
    }
  };

  const handleAddSlashCommand = (cmd: SlashCommandConfig) => {
    setSlashCommands((prev) => {
      const next = [...prev, cmd];
      persistSlashCommandsToRust(next);
      return next;
    });
    appendLog('info', 'slash', `Добавлена пользовательская команда ${cmd.command}`);
    showToast(`Команда ${cmd.command} добавлена`);
  };

  const handleUpdateSlashCommand = (originalCommand: string, updated: SlashCommandConfig) => {
    setSlashCommands((prev) => {
      const next = prev.map((c) => (c.command === originalCommand ? updated : c));
      persistSlashCommandsToRust(next);
      return next;
    });
    appendLog('info', 'slash', `Обновлена пользовательская команда ${updated.command}`);
    showToast(`Команда ${updated.command} обновлена`);
  };

  const handleDeleteSlashCommand = (commandName: string) => {
    setSlashCommands((prev) => {
      const next = prev.filter((c) => c.command !== commandName);
      persistSlashCommandsToRust(next);
      return next;
    });
    showToast(`Команда ${commandName} удалена`);
  };

  const ensureStableRemoteHostToken = (): string => {
    const existing = settingsRef.current.remoteHostToken?.trim();
    if (existing) return existing;
    const created = generateStableRemoteHostToken();
    setSettings((prev) => ({ ...prev, remoteHostToken: created }));
    return created;
  };

  const handleToggleRemoteHost = async (
    enabled: boolean,
    port: number,
    requirePassword: boolean,
    allowRememberTokenOverride?: boolean,
    explicitTokenOverride?: string,
  ) => {
    const allowRemember =
      allowRememberTokenOverride ?? settingsRef.current.remoteHostAllowRememberToken ?? true;
    const stableToken = enabled
      ? (explicitTokenOverride?.trim() || ensureStableRemoteHostToken())
      : settingsRef.current.remoteHostToken?.trim() || '';

    if (isTauriRuntime()) {
      try {
        const status = enabled
          ? await invokeBackend<RemoteHostStatusUi>('start_remote_host', {
              bindAddr: '0.0.0.0',
              port,
              requirePassword,
              customToken: stableToken || null,
              allowRememberToken: allowRemember,
            })
          : await invokeBackend<RemoteHostStatusUi>('stop_remote_host');
        if (status) {
          setRemoteHostStatus(status);
          setSettings((prev) => ({
            ...prev,
            remoteHostEnabled: status.running,
            remoteHostPort: status.port || port,
            remoteHostAllowRememberToken: allowRemember,
            ...(enabled
              ? { remoteHostToken: status.access_token || stableToken }
              : {}),
          }));
          appendLog(
            'info',
            'remote::host',
            status.running
              ? `Remote Host запущен на ${status.bind_addr}:${status.port}`
              : 'Remote Host остановлен (токен сохранён)',
          );
          showToast(
            status.running
              ? `Remote Host запущен (порт ${status.port})`
              : 'Remote Host остановлен',
          );
        }
      } catch (err) {
        const msg = formatError(err, 'Ошибка запуска Remote Host');
        setRemoteHostStatus((prev) => ({
          running: false,
          bind_addr: prev?.bind_addr || '0.0.0.0',
          port,
          require_password: requirePassword,
          allow_remember_token: allowRemember,
          access_token: stableToken || null,
          connected_clients: 0,
          lan_urls: prev?.lan_urls || [`http://127.0.0.1:${port}`],
          last_error: msg,
        }));
        setSettings((prev) => ({ ...prev, remoteHostEnabled: false }));
        appendLog('error', 'remote::host', msg);
        showToast(msg);
      }
      return;
    }

    // Interactive browser preview simulation (keeps token stable!)
    if (enabled) {
      setRemoteHostStatus({
        running: true,
        bind_addr: '0.0.0.0',
        port,
        require_password: requirePassword,
        allow_remember_token: allowRemember,
        access_token: requirePassword ? stableToken : null,
        connected_clients: 0,
        lan_urls: [`http://192.168.1.42:${port}`, `http://127.0.0.1:${port}`],
        last_error: null,
      });
      setSettings((prev) => ({
        ...prev,
        remoteHostEnabled: true,
        remoteHostPort: port,
        remoteHostToken: stableToken,
        remoteHostAllowRememberToken: allowRemember,
      }));
      appendLog('info', 'remote::host', `Remote Host активирован (превью, порт ${port})`);
      showToast(`Remote Host запущен на порту ${port}`);
    } else {
      setRemoteHostStatus({
        running: false,
        bind_addr: '0.0.0.0',
        port,
        require_password: requirePassword,
        allow_remember_token: allowRemember,
        access_token: stableToken || null,
        connected_clients: 0,
        lan_urls: [`http://127.0.0.1:${port}`],
        last_error: null,
      });
      setSettings((prev) => ({ ...prev, remoteHostEnabled: false }));
      showToast('Remote Host остановлен');
    }
  };

  const handleRegenerateRemoteHostToken = async () => {
    const nextToken = generateStableRemoteHostToken();
    const port = remoteHostStatus?.port || settingsRef.current.remoteHostPort || 18480;
    const reqPass = remoteHostStatus?.require_password ?? true;
    const allowRem =
      remoteHostStatus?.allow_remember_token ??
      settingsRef.current.remoteHostAllowRememberToken ??
      true;
    setSettings((prev) => ({ ...prev, remoteHostToken: nextToken }));
    if (remoteHostStatus?.running) {
      await handleToggleRemoteHost(true, port, reqPass, allowRem, nextToken);
    } else {
      setRemoteHostStatus((prev) =>
        prev ? { ...prev, access_token: nextToken } : prev,
      );
      showToast('Сгенерирован новый постоянный токен Remote Host');
    }
  };

  const closeRemoteWebSocket = () => {
    if (remoteWsRef.current) {
      try {
        remoteWsRef.current.onopen = null;
        remoteWsRef.current.onmessage = null;
        remoteWsRef.current.onclose = null;
        remoteWsRef.current.onerror = null;
        remoteWsRef.current.close();
      } catch {
        // Ignore close errors
      }
      remoteWsRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      closeRemoteWebSocket();
    };
  }, []);

  const applyRemoteWorkspaceSnapshot = (
    snap: RemoteWorkspaceSnapshot,
    endpoint: string,
    appVersion: string | null,
    wsConnected: boolean,
  ) => {
    if (Array.isArray(snap.providers) && snap.providers.length > 0) {
      const mappedProviders = snap.providers.map(mapRustProviderToUi);
      setProviders(mappedProviders);
      setSelectedProviderId((prev) =>
        mappedProviders.some((p) => p.id === prev) ? prev : mappedProviders[0].id,
      );
      setSelectedModel((prev) => {
        const owner = mappedProviders.find((p) => p.models.includes(prev));
        return owner ? prev : mappedProviders[0]?.models[0] || prev;
      });
    }

    if (Array.isArray(snap.chats) && snap.chats.length > 0) {
      const mappedChats = snap.chats.map(mapRustChatToUi);
      setChats(mappedChats);
      setActiveChatId((prev) =>
        mappedChats.some((c) => c.id === prev) ? prev : mappedChats[0].id,
      );
    }

    if (Array.isArray(snap.projects) && snap.projects.length > 0) {
      const diskPlans =
        snap.project_plans && typeof snap.project_plans === 'object' ? snap.project_plans : {};
      const diskApprovals =
        snap.pending_approvals && typeof snap.pending_approvals === 'object'
          ? snap.pending_approvals
          : {};
      const diskPty = snap.pty_tails && typeof snap.pty_tails === 'object' ? snap.pty_tails : {};
      const mappedProjects = snap.projects.map((rp) => {
        const uiProj = mapRustProjectToUi(rp);
        const rawPlan = diskPlans[rp.id];
        const parsedPlan =
          rawPlan !== undefined ? deserializeProjectPlanStorage(rawPlan) : undefined;
        const savedApprovals = diskApprovals[rp.id];
        const savedPty = diskPty[rp.id];
        return {
          ...uiProj,
          ...(parsedPlan?.plan ? { plan: parsedPlan.plan } : {}),
          ...(parsedPlan && parsedPlan.planHistory.length > 0
            ? { planHistory: parsedPlan.planHistory }
            : {}),
          ...(Array.isArray(savedApprovals) ? { approvals: savedApprovals } : {}),
          ...(Array.isArray(savedPty) ? { ptyLines: savedPty } : {}),
        };
      });
      setProjects(mappedProjects);
      setActiveProjectId((prev) =>
        mappedProjects.some((p) => p.id === prev) ? prev : mappedProjects[0].id,
      );
    }

    if (Array.isArray(snap.self_learning_rules) && snap.self_learning_rules.length > 0) {
      setSelfLearningRules(snap.self_learning_rules);
    }

    if (Array.isArray(snap.mcp_servers) && snap.mcp_servers.length > 0) {
      setMcpServers((prev) => {
        const localTokens = new Map(prev.map((m) => [m.id, m.authToken]));
        return snap.mcp_servers!.map((m) => ({
          id: m.id,
          name: m.name,
          transport: m.transport,
          target: m.target,
          enabled: m.enabled,
          learnedNotes: m.learned_notes || undefined,
          authToken: m.auth_token || localTokens.get(m.id) || undefined,
          autoLearn: m.auto_learn !== false,
          rules: normalizeMcpRules(m.rules),
        }));
      });
    }

    if (Array.isArray(snap.slash_commands) && snap.slash_commands.length > 0) {
      setSlashCommands(
        snap.slash_commands.map((c) => {
          const agentAccessMode =
            c.agent_access_mode === 'off' ||
            c.agent_access_mode === 'ask' ||
            c.agent_access_mode === 'always'
              ? c.agent_access_mode
              : c.agent_available
                ? 'always'
                : 'off';
          return {
            command: c.command,
            description: c.description,
            category: c.category,
            runOnStartup: c.run_on_startup,
            agentAvailable: agentAccessMode !== 'off',
            agentAccessMode,
            executionMode: c.execution_mode === 'terminal' ? 'terminal' : 'background',
            script: c.script || undefined,
          };
        }),
      );
    }

    const counts = extractRemoteWorkspaceCounts(snap);
    setRemoteSyncState({
      endpoint,
      appVersion,
      ...counts,
      lastSyncedAt: formatTime(),
      syncing: false,
      wsConnected,
      error: null,
    });
    return counts;
  };

  const openRemoteLiveSocket = (endpoint: string, token: string | null, appVersion: string | null) => {
    closeRemoteWebSocket();
    const wsUrl = buildRemoteWsUrl(endpoint, token);
    if (!wsUrl) return;
    try {
      const ws = new WebSocket(wsUrl);
      remoteWsRef.current = ws;
      ws.onopen = () => {
        setRemoteSyncState((prev) => (prev ? { ...prev, wsConnected: true, error: null } : prev));
        try {
          ws.send(JSON.stringify({ type: 'get_snapshot' }));
        } catch {
          // Ignore send error
        }
      };
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            data?: RemoteWorkspaceSnapshot;
            project_id?: string;
            lines?: string[];
          };
          if (payload.type === 'snapshot' && payload.data) {
            applyRemoteWorkspaceSnapshot(payload.data, endpoint, appVersion, true);
          } else if (payload.type === 'pty_tail' && payload.project_id && Array.isArray(payload.lines)) {
            setProjects((prev) =>
              prev.map((p) =>
                p.id === payload.project_id ? { ...p, ptyLines: payload.lines! } : p,
              ),
            );
          }
        } catch {
          // Ignore malformed WS frame
        }
      };
      ws.onclose = () => {
        if (remoteWsRef.current === ws) {
          remoteWsRef.current = null;
        }
        setRemoteSyncState((prev) => (prev ? { ...prev, wsConnected: false } : prev));
      };
      ws.onerror = () => {
        setRemoteSyncState((prev) => (prev ? { ...prev, wsConnected: false } : prev));
      };
    } catch {
      // HTTP snapshot sync still remains active if WebSocket is unavailable
    }
  };

  const snapshotLocalWorkspaceBeforeRemote = () => {
    if (settingsRef.current.remoteConnectedHost?.trim()) return;
    saveLocalWorkspaceBeforeRemote({
      savedAt: new Date().toISOString(),
      mode: modeRef.current,
      chats: chatsRef.current,
      activeChatId: activeChatIdRef.current,
      projects: projectsRef.current,
      activeProjectId: activeProjectIdRef.current,
      providers: providersRef.current,
      selectedProviderId: selectedProviderIdRef.current,
      selectedModel: selectedModelRef.current,
      selectedEffort: reasoningEffortRef.current,
      mcpServers: mcpServersRef.current,
      slashCommands: slashCommandsRef.current,
      selfLearningRules: selfLearningRulesRef.current,
    });
  };

  const rehydrateLocalTauriWorkspace = async () => {
    if (!isTauriRuntime()) return;
    try {
      const snap = await invokeBackend<{
        providers?: RustProviderConfig[];
        chats?: RustChatSession[];
        projects?: RustProjectEntry[];
        mcp_servers?: RustMcpServerConfig[];
        slash_commands?: RustSlashCommandDef[];
        project_plans?: Record<string, ProjectSession['plan']>;
        self_learning_rules?: SelfLearningRule[];
      }>('get_workspace_snapshot');
      if (!snap) return;
      if (Array.isArray(snap.providers)) {
        const mapped = ensurePollinationsProvider(snap.providers.map(mapRustProviderToUi)).providers;
        setProviders(mapped);
        setSelectedProviderId((prev) => (mapped.some((p) => p.id === prev) ? prev : mapped[0].id));
        setSelectedModel((prev) => {
          const owner = mapped.find((p) => p.models.includes(prev));
          return owner ? prev : mapped[0]?.models[0] || prev;
        });
      }
      if (Array.isArray(snap.chats) && snap.chats.length > 0) {
        const mappedChats = snap.chats.map(mapRustChatToUi);
        setChats(mappedChats);
        setActiveChatId((prev) => (mappedChats.some((c) => c.id === prev) ? prev : mappedChats[0].id));
      }
      if (Array.isArray(snap.projects) && snap.projects.length > 0) {
        const diskPlans =
          snap.project_plans && typeof snap.project_plans === 'object' ? snap.project_plans : {};
        const mappedProjects = snap.projects.map((rp) => {
          const uiProj = mapRustProjectToUi(rp);
          const rawPlan = diskPlans[rp.id];
          if (rawPlan === undefined) return uiProj;
          const parsed = deserializeProjectPlanStorage(rawPlan);
          return {
            ...uiProj,
            ...(parsed.plan ? { plan: parsed.plan } : {}),
            ...(parsed.planHistory.length > 0 ? { planHistory: parsed.planHistory } : {}),
          };
        });
        setProjects((prev) => mergeProjectsOnHydration(mappedProjects, prev));
        setActiveProjectId((prev) =>
          mappedProjects.some((p) => p.id === prev) ? prev : mappedProjects[0].id,
        );
      }
      if (Array.isArray(snap.self_learning_rules) && snap.self_learning_rules.length > 0) {
        setSelfLearningRules(snap.self_learning_rules);
      }
      if (Array.isArray(snap.mcp_servers) && snap.mcp_servers.length > 0) {
        const loadedMcp = snap.mcp_servers.map((m) => ({
          id: m.id,
          name: m.name,
          transport: m.transport,
          target: m.target,
          enabled: m.enabled,
          learnedNotes: m.learned_notes || undefined,
          authToken: m.auth_token || undefined,
          autoLearn: m.auto_learn !== false,
          rules: normalizeMcpRules(m.rules),
        }));
        setMcpServers(loadedMcp);
        mcpServersRef.current = loadedMcp;
      }
      if (Array.isArray(snap.slash_commands) && snap.slash_commands.length > 0) {
        setSlashCommands(
          snap.slash_commands.map((c) => {
            const agentAccessMode =
              c.agent_access_mode === 'off' ||
              c.agent_access_mode === 'ask' ||
              c.agent_access_mode === 'always'
                ? c.agent_access_mode
                : c.agent_available
                  ? 'always'
                  : 'off';
            return {
              command: c.command,
              description: c.description,
              category: c.category,
              runOnStartup: c.run_on_startup,
              agentAvailable: agentAccessMode !== 'off',
              agentAccessMode,
              executionMode: c.execution_mode === 'terminal' ? 'terminal' : 'background',
              script: c.script || undefined,
            };
          }),
        );
      }
    } catch (err) {
      appendLog(
        'warn',
        'remote::client',
        `Не удалось повторно загрузить локальный снимок после отключения: ${formatError(err, 'error')}`,
      );
    }
  };

  const handleDisconnectRemoteHost = () => {
    closeRemoteWebSocket();
    remoteTokenRef.current = null;
    setRemoteProbeStatus(null);
    setRemoteSyncState(null);
    settingsRef.current = { ...settingsRef.current, remoteConnectedHost: null };
    setSettings((prev) => ({ ...prev, remoteConnectedHost: null }));

    const localBackup = loadLocalWorkspaceBeforeRemote();
    if (localBackup) {
      setMode(localBackup.mode);
      if (localBackup.chats.length > 0) {
        setChats(localBackup.chats);
        setActiveChatId(
          localBackup.chats.some((c) => c.id === localBackup.activeChatId)
            ? localBackup.activeChatId
            : localBackup.chats[0].id,
        );
      }
      if (localBackup.projects.length > 0) {
        setProjects(localBackup.projects);
        setActiveProjectId(
          localBackup.projects.some((p) => p.id === localBackup.activeProjectId)
            ? localBackup.activeProjectId
            : localBackup.projects[0].id,
        );
      }
      if (localBackup.providers.length > 0) {
        setProviders(localBackup.providers);
        setSelectedProviderId(localBackup.selectedProviderId);
        setSelectedModel(localBackup.selectedModel);
      }
      setReasoningEffort(localBackup.selectedEffort);
      setMcpServers(localBackup.mcpServers);
      setSlashCommands(localBackup.slashCommands);
      if (Array.isArray(localBackup.selfLearningRules)) {
        setSelfLearningRules(localBackup.selfLearningRules);
      }
      clearLocalWorkspaceBeforeRemote();
    }

    if (isTauriRuntime()) {
      void rehydrateLocalTauriWorkspace();
    }

    appendLog('info', 'remote::client', 'Отключено от удалённого хоста — восстановлено локальное окружение устройства');
    showToast('Отключено от удалённого хоста — локальное окружение восстановлено');
  };

  const handleSyncRemoteWorkspace = async (
    targetOverride?: string,
    tokenOverride?: string | null,
  ) => {
    const rawTarget = targetOverride || settings.remoteConnectedHost || remoteSyncState?.endpoint;
    const endpoint = normalizeRemoteEndpoint(rawTarget || '');
    if (!endpoint) return;
    const activeToken = tokenOverride !== undefined ? tokenOverride : remoteTokenRef.current;

    setRemoteSyncState((prev) =>
      prev ? { ...prev, syncing: true, error: null } : prev,
    );

    if (isTauriRuntime()) {
      try {
        const snap = await invokeBackend<RemoteWorkspaceSnapshot>('fetch_remote_workspace', {
          targetUrl: endpoint,
          token: activeToken || null,
        });
        if (!snap) {
          throw new Error('Пустой ответ снимка от удалённого хоста');
        }
        const counts = applyRemoteWorkspaceSnapshot(
          snap,
          endpoint,
          remoteProbeStatus?.app_version || remoteSyncState?.appVersion || null,
          Boolean(remoteWsRef.current && remoteWsRef.current.readyState === WebSocket.OPEN),
        );
        const summary = formatRemoteSyncSummary(counts);
        appendLog('info', 'remote::client', `Синхронизировано с ${endpoint}: ${summary}`);
        showToast(`Синхронизировано: ${summary}`);
      } catch (err) {
        const msg = formatError(err, 'Не удалось синхронизировать рабочее пространство');
        setRemoteSyncState((prev) =>
          prev ? { ...prev, syncing: false, error: msg } : prev,
        );
        appendLog('warn', 'remote::client', msg);
        showToast(msg);
      }
      return;
    }

    // Preview simulation
    const counts = {
      chatsCount: chats.length,
      projectsCount: projects.length,
      providersCount: providers.length,
      modelsCount: providers.reduce((sum, p) => sum + p.models.length, 0),
    };
    setRemoteSyncState({
      endpoint,
      appVersion: currentVersion,
      ...counts,
      lastSyncedAt: formatTime(),
      syncing: false,
      wsConnected: false,
      error: null,
    });
    const summary = formatRemoteSyncSummary(counts);
    appendLog('info', 'remote::client', `Синхронизация с ${endpoint} (превью): ${summary}`);
    showToast(`Синхронизировано: ${summary}`);
  };

  const persistSavedRemoteHostsList = (next: SavedRemoteHostEntry[]) => {
    setSavedRemoteHosts(next);
    saveSavedRemoteHostsToStorage(next);
  };

  const handleForgetSavedRemoteHost = (endpoint: string) => {
    const next = removeSavedRemoteHost(savedRemoteHosts, endpoint);
    persistSavedRemoteHostsList(next);
    showToast('Сохранённый хост и токен удалены');
  };

  const handleConnectRemoteHost = async (target: string, token?: string) => {
    const cleaned = target.trim();
    if (!cleaned) return;
    const savedEntry = findSavedRemoteHost(savedRemoteHosts, cleaned);
    const normalizedToken =
      token?.trim() || (savedEntry?.allowRememberToken ? savedEntry.token?.trim() : undefined) || null;

    if (isTauriRuntime()) {
      try {
        const res = await invokeBackend<RemoteProbeResultUi>('probe_remote_host', {
          targetUrl: cleaned,
          token: normalizedToken,
        });
        if (res) {
          setRemoteProbeStatus(res);
          const allowRemember = res.allow_remember_token !== false;
          if (!allowRemember) {
            // Host explicitly forbids caching its token -> wipe any stored token immediately
            persistSavedRemoteHostsList(
              upsertSavedRemoteHost(savedRemoteHosts, {
                endpoint: res.endpoint,
                token: null,
                allowRememberToken: false,
                requirePassword: res.require_password,
                appVersion: res.app_version,
              }),
            );
          }

          if (res.ok) {
            snapshotLocalWorkspaceBeforeRemote();
            remoteTokenRef.current = normalizedToken;
            settingsRef.current = { ...settingsRef.current, remoteConnectedHost: res.endpoint };
            setSettings((prev) => ({ ...prev, remoteConnectedHost: res.endpoint }));
            persistSavedRemoteHostsList(
              upsertSavedRemoteHost(savedRemoteHosts, {
                endpoint: res.endpoint,
                token: allowRemember ? normalizedToken : null,
                allowRememberToken: allowRemember,
                requirePassword: res.require_password,
                appVersion: res.app_version,
              }),
            );
            const snap = await invokeBackend<RemoteWorkspaceSnapshot>('fetch_remote_workspace', {
              targetUrl: res.endpoint,
              token: normalizedToken,
            });
            if (snap) {
              const counts = applyRemoteWorkspaceSnapshot(
                snap,
                res.endpoint,
                res.app_version,
                false,
              );
              const summary = formatRemoteSyncSummary(counts);
              appendLog('info', 'remote::client', `Подключено к ${res.endpoint} · ${summary}`);
              showToast(
                allowRemember
                  ? `Подключено к ${res.endpoint} (${summary})`
                  : `Подключено к ${res.endpoint} (хост запретил запоминание токена)`,
              );
            } else {
              appendLog('warn', 'remote::client', `Хост ${res.endpoint} вернул пустой снимок`);
              showToast(`Подключено к ${res.endpoint}, но снимок пуст`);
            }
            openRemoteLiveSocket(res.endpoint, normalizedToken, res.app_version);
          } else {
            if (res.error?.includes('X-Mwai-Token') && savedEntry?.token) {
              // Drop rejected stale cached token so user can enter a fresh one
              persistSavedRemoteHostsList(
                upsertSavedRemoteHost(savedRemoteHosts, {
                  endpoint: res.endpoint,
                  token: null,
                  allowRememberToken: allowRemember,
                  requirePassword: true,
                  appVersion: res.app_version,
                }),
              );
            }
            appendLog('warn', 'remote::client', res.error || 'Не удалось подключиться');
            showToast(res.error || 'Не удалось подключиться к хосту');
          }
        }
      } catch (err) {
        const msg = formatError(err, 'Сбой подключения к удалённому хосту');
        setRemoteProbeStatus({
          ok: false,
          endpoint: cleaned,
          app_version: null,
          require_password: false,
          allow_remember_token: true,
          chats_count: null,
          projects_count: null,
          providers_count: null,
          models_count: null,
          error: msg,
        });
        showToast(msg);
      }
      return;
    }

    const endpoint = normalizeRemoteEndpoint(cleaned);
    const previewAllowRemember =
      endpoint.includes(`:${settingsRef.current.remoteHostPort || 18480}`)
        ? (settingsRef.current.remoteHostAllowRememberToken ?? true)
        : true;
    remoteTokenRef.current = normalizedToken;
    persistSavedRemoteHostsList(
      upsertSavedRemoteHost(savedRemoteHosts, {
        endpoint,
        token: previewAllowRemember ? normalizedToken : null,
        allowRememberToken: previewAllowRemember,
        requirePassword: Boolean(normalizedToken),
        appVersion: currentVersion,
      }),
    );
    const counts = {
      chatsCount: chats.length,
      projectsCount: projects.length,
      providersCount: providers.length,
      modelsCount: providers.reduce((sum, p) => sum + p.models.length, 0),
    };
    setRemoteProbeStatus({
      ok: true,
      endpoint,
      app_version: currentVersion,
      require_password: Boolean(normalizedToken),
      allow_remember_token: previewAllowRemember,
      chats_count: counts.chatsCount,
      projects_count: counts.projectsCount,
      providers_count: counts.providersCount,
      models_count: counts.modelsCount,
      error: null,
    });
    setRemoteSyncState({
      endpoint,
      appVersion: currentVersion,
      ...counts,
      lastSyncedAt: formatTime(),
      syncing: false,
      wsConnected: false,
      error: null,
    });
    snapshotLocalWorkspaceBeforeRemote();
    settingsRef.current = { ...settingsRef.current, remoteConnectedHost: endpoint };
    setSettings((prev) => ({ ...prev, remoteConnectedHost: endpoint }));
    const summary = formatRemoteSyncSummary(counts);
    appendLog('info', 'remote::client', `Подключено к хосту ${endpoint} (превью) · ${summary}`);
    showToast(
      previewAllowRemember
        ? `Подключено к ${endpoint} (${summary})`
        : `Подключено к ${endpoint} (хост запретил запоминание токена)`,
    );
  };

  interface RemoteHostCommandUi {
    id: string;
    kind: string;
    scope_type?: string | null;
    scope_id?: string | null;
    content?: string | null;
    provider_id?: string | null;
    model?: string | null;
    reasoning_effort?: string | null;
    source_device?: string | null;
    action_id?: string | null;
    enabled?: boolean | null;
    force_watch?: boolean | null;
    use_llm?: boolean | null;
    command?: string | null;
  }

  const executeRemoteHostCommand = (cmd: RemoteHostCommandUi) => {
    if (!cmd || !cmd.id) return;
    if (processedRemoteCmdIdsRef.current.has(cmd.id)) return;
    processedRemoteCmdIdsRef.current.add(cmd.id);
    if (processedRemoteCmdIdsRef.current.size > 400) {
      const first = processedRemoteCmdIdsRef.current.values().next().value;
      if (first) processedRemoteCmdIdsRef.current.delete(first);
    }

    const scopeType: AppMode = cmd.scope_type === 'chat' ? 'chat' : 'agent';
    const scopeId =
      cmd.scope_id?.trim() ||
      (scopeType === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current);
    const deviceLabel = cmd.source_device?.trim() || 'Удалённый клиент';

    appendLog(
      'info',
      'remote::host_cmd',
      `Команда от клиента (${deviceLabel}): ${cmd.kind} [${scopeType}:${scopeId}]`,
    );

    if (cmd.kind === 'send_prompt') {
      const text = (cmd.content || '').trim();
      if (!text) return;
      if (scopeType === 'chat' && chatsRef.current.some((c) => c.id === scopeId)) {
        activeChatIdRef.current = scopeId;
        setActiveChatId(scopeId);
      } else if (scopeType === 'agent' && projectsRef.current.some((p) => p.id === scopeId)) {
        activeProjectIdRef.current = scopeId;
        setActiveProjectId(scopeId);
      }
      modeRef.current = scopeType;
      setMode(scopeType);
      handleSendMessage({
        text,
        noContext: false,
        tempContext: false,
        attachments: [],
        fromRemoteClient: true,
        sourceDevice: deviceLabel,
        overrideScopeType: scopeType,
        overrideScopeId: scopeId,
        overrideProviderId: cmd.provider_id || undefined,
        overrideModel: cmd.model || undefined,
        overrideReasoningEffort: (cmd.reasoning_effort as ReasoningEffort | null) || undefined,
      });
      return;
    }

    if (cmd.kind === 'stop_scope') {
      stopScopeExecution(scopeType, scopeId);
      return;
    }

    if (cmd.kind === 'watch_check') {
      void runWatchCheckForProject(scopeId, true, true);
      return;
    }

    if (cmd.kind === 'toggle_watch') {
      handleToggleWatchRunning(scopeId, true);
      return;
    }

    if (cmd.kind === 'run_compact') {
      runManualScopeCompaction({ scopeType, scopeId, fromRemoteHost: true });
      return;
    }

    if (cmd.kind === 'pty_command') {
      const shellCmd = (cmd.command || cmd.content || '').trim();
      if (shellCmd && projectsRef.current.some((p) => p.id === scopeId)) {
        executeShellCommandForProject(scopeId, shellCmd);
      }
      return;
    }

    if (cmd.kind === 'run_action') {
      const actionRaw = (cmd.action_id || cmd.command || cmd.content || '').trim();
      if (!actionRaw) return;
      const custom = resolveCustomSlashCommand(actionRaw, slashCommandsRef.current);
      if (custom?.kind === 'shell') {
        executeShellCommandForProject(scopeId, custom.script);
      } else if (custom?.kind === 'prompt') {
        handleSendMessage({
          text: custom.prompt,
          noContext: false,
          tempContext: false,
          attachments: [],
          fromRemoteClient: true,
          sourceDevice: deviceLabel,
          overrideScopeType: scopeType,
          overrideScopeId: scopeId,
        });
      }
    }
  };

  // Remote Host: execute incoming client commands pushed via Tauri events + fallback polling
  useEffect(() => {
    if (!isTauriRuntime() || !remoteHostStatus?.running) return;
    let disposed = false;
    let unlistenFn: (() => void) | null = null;

    const drainCommands = async () => {
      try {
        const list = await invokeBackend<RemoteHostCommandUi[]>('take_remote_host_commands');
        if (disposed || !Array.isArray(list)) return;
        for (const cmd of list) {
          executeRemoteHostCommand(cmd);
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    void listenBackendEvent<RemoteHostCommandUi>('mwai://remote-command', (cmd) => {
      if (!disposed) {
        executeRemoteHostCommand(cmd);
      }
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenFn = unlisten;
    });

    void drainCommands();
    const timer = window.setInterval(() => {
      void drainCommands();
    }, 380);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      if (unlistenFn) unlistenFn();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteHostStatus?.running]);

  // Remote Host: throttled live workspace snapshot broadcast (including streaming tokens)
  useEffect(() => {
    if (!isTauriRuntime() || !remoteHostStatus?.running || !hydratedFromDiskRef.current) return;
    const lastChat = chats.find((c) => c.id === activeChatId) ?? chats[0];
    const lastProj = projects.find((p) => p.id === activeProjectId) ?? projects[0];
    const lastChatMsg = lastChat?.messages[lastChat.messages.length - 1];
    const lastProjMsg = lastProj?.messages[lastProj.messages.length - 1];
    const sig = [
      mode,
      activeSlots.length,
      chats.length,
      lastChat?.messages.length ?? 0,
      lastChatMsg?.content.length ?? 0,
      lastChatMsg?.thinking?.length ?? 0,
      projects.length,
      lastProj?.messages.length ?? 0,
      lastProjMsg?.content.length ?? 0,
      lastProjMsg?.thinking?.length ?? 0,
      lastProjMsg?.toolCalls?.map((t) => `${t.id}:${t.status}`).join(',') ?? '',
      lastProj?.policy ?? '',
      lastProj?.approvals.length ?? 0,
    ].join('|');
    if (sig === lastRemoteBroadcastSigRef.current) return;

    const now = Date.now();
    const elapsed = now - lastRemoteBroadcastAtRef.current;
    const delayMs = activeSlots.length > 0 ? Math.max(0, 260 - elapsed) : 140;

    const timer = window.setTimeout(() => {
      lastRemoteBroadcastSigRef.current = sig;
      lastRemoteBroadcastAtRef.current = Date.now();
      void (async () => {
        try {
          if (mode === 'chat' && lastChat) {
            await invokeBackend('save_chat_session', { chat: mapUiChatToRust(lastChat) }).catch(() => {});
          } else if (lastProj) {
            await invokeBackend('save_project_messages', {
              projectId: lastProj.id,
              messages: mapUiMessagesToRust(lastProj.messages),
            }).catch(() => {});
          }
          await invokeBackend('remote_broadcast_snapshot', { reason: 'live_sync' });
        } catch {
          // Ignore transient broadcast error
        }
      })();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [remoteHostStatus?.running, mode, chats, projects, activeChatId, activeProjectId, activeSlots.length]);

  // Run custom slash commands marked with runOnStartup once on launch
  useEffect(() => {
    if (startupSlashRanRef.current) return;
    startupSlashRanRef.current = true;
    const startupCmds = slashCommands.filter(
      (c) => c.category === 'custom' && c.runOnStartup && c.script?.trim(),
    );
    if (startupCmds.length === 0) return;
    for (const cmd of startupCmds) {
      const action = resolveCustomSlashCommand(cmd.command, slashCommands);
      if (action?.kind === 'shell') {
        appendLog('info', 'slash::startup', `Автозапуск ${cmd.command} → ${action.script}`);
        const startupProjectId = modeRef.current === 'agent' && activeProject ? activeProject.id : '';
        if (action.executionMode === 'terminal') {
          void runShellCommandInTerminal(startupProjectId, action.script);
        } else {
          executeShellCommandForProject(startupProjectId, action.script);
        }
      } else if (action?.kind === 'prompt') {
        appendLog('info', 'slash::startup', `Готова стартовая команда ${cmd.command}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const postSystemAssistantMessage = (
    content: string,
    shellResult?: MessageItem['shellResult'],
  ): string => {
    const msgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    updateMessagesForScope(mode, currentScopeId, (prev) => [
      ...prev,
      {
        id: msgId,
        role: 'assistant',
        model: 'mwai-system',
        createdAt: nowIsoTimestamp(),
        inContext: false,
        temporaryContext: false,
        content,
        shellResult,
      },
    ]);
    return msgId;
  };

  const patchSystemMessage = (
    scopeMode: AppMode,
    scopeId: string,
    msgId: string,
    patch: Partial<MessageItem>,
  ) => {
    updateMessagesForScope(scopeMode, scopeId, (prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m)),
    );
  };

  const runLiveWebSearch = async (query: string): Promise<WebSearchResponse> => {
    if (isTauriRuntime()) {
      const res = await invokeBackend<WebSearchResponse>('web_search', {
        query,
        maxResults: 6,
      });
      if (res) return res;
    }
    return simulatePreviewWebSearch(query);
  };

  const runManualScopeCompaction = (opts?: {
    scopeType?: AppMode;
    scopeId?: string;
    fromRemoteHost?: boolean;
  }) => {
    const targetMode = opts?.scopeType ?? modeRef.current;
    const targetScopeId =
      opts?.scopeId ?? (targetMode === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current);

    if (isRemoteClientConnected() && !opts?.fromRemoteHost && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      const deviceLabel = getClientDeviceLabel();
      showToast('Запрос сжатия контекста отправлен на хост…');
      void invokeBackend('remote_execute_command', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        deviceLabel,
        command: {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'run_compact',
          scope_type: targetMode,
          scope_id: targetScopeId,
          use_llm: true,
          source_device: deviceLabel,
        },
      })
        .then(() => {
          window.setTimeout(() => void handleSyncRemoteWorkspace(), 900);
        })
        .catch((err) => {
          showToast(formatError(err, 'Не удалось выполнить сжатие на хосте'));
        });
      return;
    }

    const targetProjectObj =
      projectsRef.current.find((p) => p.id === targetScopeId) || activeProject;
    const targetChatObj = chatsRef.current.find((c) => c.id === targetScopeId) || activeChat;
    const targetPlan = targetMode === 'agent' ? targetProjectObj.plan : undefined;
    const sourceMsgs = targetMode === 'agent' ? targetProjectObj.messages : targetChatObj.messages;
    const activeCount = sourceMsgs.filter((m) => m.inContext || m.temporaryContext).length;
    const dynamicKeepRecent = Math.max(2, Math.min(6, activeCount - 2));

    const applyCompact = (llmSummaryText?: string | null) => {
      const preCompactIds = new Set(sourceMsgs.map((m) => m.id));
      const res = runThreeStageCompaction({
        messages: sourceMsgs,
        keepRecent: dynamicKeepRecent,
        plan: targetPlan,
        llmSummaryText: llmSummaryText || undefined,
        nowTime: nowIsoTimestamp(),
      });
      const summaryNote =
        res.stats.summarizedMessages > 0
          ? `${llmSummaryText ? 'ИИ-компактификация' : '3-этапное сжатие'}: ~${res.stats.estimatedTokensBefore} → ~${res.stats.estimatedTokensAfter} ток. (свёрнуто ${res.stats.summarizedMessages} сообщ.)`
          : 'Контекст уже компактен';
      if (res.stats.summarizedMessages > 0) {
        const slimActive = archiveOldCompactedMessages(targetMode, targetScopeId, res.messages);
        updateMessagesForScope(targetMode, targetScopeId, (prev) =>
          mergeCompactedMessagesPreservingNewer(prev, slimActive, preCompactIds),
        );
        if (targetMode === 'chat') {
          const baseChat = chatsRef.current.find((c) => c.id === targetScopeId);
          if (baseChat) {
            persistChatToDisk({
              ...baseChat,
              updatedAt: nowIsoTimestamp(),
              messages: mergeCompactedMessagesPreservingNewer(
                baseChat.messages,
                slimActive,
                preCompactIds,
              ),
            });
          }
        }
      }
      showToast(summaryNote);
    };

    if (isTauriRuntime()) {
      const { older } = extractCompactionCandidates(sourceMsgs, dynamicKeepRecent);
      if (older.length === 0) {
        showToast('Контекст уже компактен');
        return;
      }
      showToast('Сжатие контекста (этап 2: ИИ-сводка)…');
      void (async () => {
        const prompt = buildCompactionSummaryPrompt(older, targetPlan);
        const llmSummary = await runQuickLlmTextCompletion(prompt);
        applyCompact(llmSummary);
      })();
      return;
    }

    applyCompact();
  };

  const handleSlashCommand = (
    rawText: string,
  ): { handled: boolean; expandedPrompt?: string } => {
    const trimmed = rawText.trim();
    const firstSpace = trimmed.indexOf(' ');
    const cmd = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
    const arg = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();
    const lower = cmd.toLowerCase();

    if (lower === '/clear') {
      updateMessagesForScope(mode, currentScopeId, () => []);
      showToast('Лента очищена');
      return { handled: true };
    }
    if (lower === '/compact') {
      runManualScopeCompaction();
      return { handled: true };
    }
    if (lower === '/auto' || lower === '/plan' || lower === '/build' || lower === '/watch') {
      const nextPol = lower.slice(1) as AgentPolicy;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProject.id) return p;
          const nextPortablePolicy =
            nextPol === 'watch'
              ? (p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'))
              : nextPol;
          if (nextPol === 'watch') {
            return {
              ...p,
              policy: nextPol,
              portablePolicy: nextPortablePolicy,
              watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: true },
              watchState: { ...(p.watchState ?? createDefaultWatchState()), running: true },
            };
          }
          return {
            ...p,
            policy: nextPol,
            portablePolicy: nextPortablePolicy,
            ...(p.policy === 'watch'
              ? {
                  watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: false },
                  watchState: { ...(p.watchState ?? createDefaultWatchState()), running: false },
                }
              : {}),
          };
        }),
      );
      persistProjectPolicyToDisk(activeProject.id, nextPol);
      setMode('agent');
      showToast(`Политика агента переключена на ${nextPol.toUpperCase()}`);
      return { handled: true };
    }
    if (lower === '/model') {
      if (!arg) {
        const list = providers
          .map((p) => `- **${p.name}**: ${p.models.slice(0, 6).map((m) => `\`${m}\``).join(', ')}`)
          .join('\n');
        postSystemAssistantMessage(
          `### Текущая модель: \`${selectedModel}\`\n\nИспользуйте \`/model <имя>\` для быстрого переключения.\n\n${list}`,
        );
        return { handled: true };
      }
      const q = arg.toLowerCase();
      for (const p of providers) {
        const exact = p.models.find((m) => m.toLowerCase() === q);
        const partial = exact || p.models.find((m) => m.toLowerCase().includes(q));
        if (partial) {
          setSelectedProviderId(p.id);
          setSelectedModel(partial);
          showToast(`Выбрана модель ${partial} (${p.name})`);
          return { handled: true };
        }
      }
      showToast(`Модель «${arg}» не найдена среди настроенных провайдеров`);
      return { handled: true };
    }
    if (lower === '/think') {
      const parsedEffort = parseReasoningEffortArg(arg);
      if (parsedEffort) {
        setReasoningEffort(parsedEffort);
        showToast(`Уровень размышлений: ${parsedEffort}`);
      } else {
        postSystemAssistantMessage(
          `### Текущий уровень размышлений: \`${reasoningEffort}\`\n\nДоступно: \`/think none | minimal | low | medium | high | xhigh\`.`,
        );
      }
      return { handled: true };
    }
    if (lower === '/search') {
      if (!arg) {
        showToast('Укажите запрос после /search, например: /search Tauri v2');
        return { handled: true };
      }
      void (async () => {
        try {
          const result = await runLiveWebSearch(arg);
          postSystemAssistantMessage(formatWebSearchContext(result));
          appendLog('info', 'web::search', `Поиск «${arg}»: найдено ${result.hits.length}`);
        } catch (err) {
          const msg = formatError(err, 'Ошибка веб-поиска');
          postSystemAssistantMessage(`**Ошибка веб-поиска:** ${msg}`);
          appendLog('warn', 'web::search', msg);
        }
      })();
      return { handled: true };
    }
    if (lower === '/mcp') {
      const rows = mcpServers.map((s) => {
        const probe = mcpProbes[s.id];
        const statusText = probe
          ? probe.ok
            ? `подключён, инструментов: ${probe.tools.length}`
            : `ошибка: ${probe.error}`
          : s.enabled
            ? 'включён (нажмите «Проверить» в настройках)'
            : 'выключен';
        return `- **${s.name}** (\`${s.transport}\`, \`${s.target}\`) — ${statusText}`;
      });
      postSystemAssistantMessage(
        `### MCP-серверы (${mcpServers.length})\n\n${rows.length > 0 ? rows.join('\n') : 'Список пуст.'}`,
      );
      return { handled: true };
    }
    if (lower === '/remote') {
      setSettingsSection('remote');
      setSettingsOpen(true);
      return { handled: true };
    }
    if (lower === '/project') {
      setProjectPickerOpen(true);
      return { handled: true };
    }
    if (lower === '/status' || lower === '/help') {
      const helpContent =
        lower === '/help'
          ? `### Встроенные и пользовательские слэш-команды\n\n${slashCommands
              .map(
                (c) =>
                  `- \`${c.command}\` — ${c.description}${c.executionMode === 'terminal' ? ' *(PTY)*' : ''}${c.runOnStartup ? ' *(автостарт)*' : ''}`,
              )
              .join('\n')}\n\nГорячие клавиши: \`F11\` — полный экран, \`F12\` — системный журнал, \`Ctrl++ / Ctrl+- / Ctrl+0\` — масштаб интерфейса.`
          : `### Статус рабочей станции mwai\n\n- **Активных параллельных запросов:** ${activeSlots.length}\n- **Веб-поиск:** ${settings.webSearchEnabled ? 'Включён' : 'Выключен'}\n- **MCP-серверы:** ${mcpServers.filter((m) => m.enabled).length}/${mcpServers.length} активны\n- **Remote Host:** ${remoteHostStatus?.running ? `Активен (:${remoteHostStatus.port})` : 'Остановлен'}\n- **Desktop Keep-Awake:** ${keepAwakeStatusInfo.statusLabel}\n- **Платформа:** ${settings.platform}\n- **Папка чатов:** \`${settings.chatsFolder}\``;
      postSystemAssistantMessage(helpContent);
      return { handled: true };
    }

    // Custom slash commands (shell or prompt template)
    const customAction = resolveCustomSlashCommand(trimmed, slashCommands);
    if (customAction) {
      if (customAction.kind === 'shell') {
        const execInTerminal = customAction.executionMode === 'terminal';
        const boundProject =
          mode === 'agent'
            ? activeProject
            : chatProjectContextEnabled
              ? projects.find((p) => p.id === (chatLinkedProjectId || activeProject.id)) ||
                activeProject
              : null;
        const shellProjectId = boundProject ? boundProject.id : '';
        if (execInTerminal) {
          void runShellCommandInTerminal(shellProjectId, customAction.script);
          postSystemAssistantMessage(
            boundProject
              ? `Запущена пользовательская команда \`${customAction.command}\` → \`${customAction.script}\` в отдельном окне терминала и панели PTY (проект **${boundProject.name}**).`
              : `Запущена пользовательская команда \`${customAction.command}\` → \`${customAction.script}\` в отдельном окне терминала.`,
          );
        } else {
          const targetMode = mode;
          const targetScopeId = currentScopeId;
          const msgId = postSystemAssistantMessage(
            boundProject
              ? `Выполнена пользовательская команда \`${customAction.command}\` → \`${customAction.script}\` (проект **${boundProject.name}**, в фоне — вывод также в PTY).`
              : `Выполнена пользовательская команда \`${customAction.command}\` → \`${customAction.script}\` (в фоне).`,
            {
              command: customAction.script,
              output: '',
              status: 'running',
            },
          );
          executeShellCommandForProject(shellProjectId, customAction.script, {
            onComplete: (res) => {
              patchSystemMessage(targetMode, targetScopeId, msgId, {
                shellResult: {
                  command: customAction.script,
                  output: res.output,
                  status: res.status,
                  exitCode: res.exitCode,
                },
              });
            },
          });
        }
        return { handled: true };
      }
      return { handled: false, expandedPrompt: customAction.prompt };
    }

    return { handled: false };
  };

  const toRustGenerationParams = () => {
    const gp = settingsRef.current.generationParams;
    if (!gp) return undefined;
    if (gp.temperature === undefined && gp.topP === undefined && gp.maxTokens === undefined) {
      return undefined;
    }
    return {
      temperature: gp.temperature,
      top_p: gp.topP,
      max_tokens: gp.maxTokens,
    };
  };

  const runQuickLlmTextCompletion = async (
    prompt: string,
    providerOverride?: ProviderConfig,
    modelOverride?: string,
    timeoutMs = 18000,
    options?: {
      waitForBusySlot?: boolean;
      busyWaitTimeoutMs?: number;
      maxTokens?: number;
      onWaitingForSlot?: (providerName: string) => void;
      onFailureReason?: (reason: string) => void;
    },
  ): Promise<string | null> => {
    if (!isTauriRuntime()) {
      options?.onFailureReason?.('доступно только в настольном/мобильном приложении');
      return null;
    }
    const allProviders = providersRef.current;
    const resolvedDef =
      !providerOverride && !modelOverride
        ? resolveDefaultModel(defaultModelRef.current, allProviders)
        : null;
    const provider =
      providerOverride ||
      resolvedDef?.provider ||
      allProviders.find((p) => p.id === selectedProviderIdRef.current) ||
      allProviders[0];
    const model =
      modelOverride ||
      resolvedDef?.modelId ||
      selectedModelRef.current ||
      provider?.models?.[0];
    if (!provider || !model) {
      options?.onFailureReason?.('не выбран провайдер или модель');
      return null;
    }

    const waitForBusySlot = Boolean(options?.waitForBusySlot);
    const busyWaitTimeoutMs = Math.max(
      1000,
      options?.busyWaitTimeoutMs ?? DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC * 1000,
    );
    const waitDeadline = Date.now() + busyWaitTimeoutMs;
    let notifiedWaiting = false;

    const liveProv = providersRef.current.find((p) => p.id === provider.id) || provider;
    const maxConcurrent = getEffectiveConcurrencyLimit(liveProv);
    const isSlotBusyNow =
      !canAcquireProviderSlot(liveProv, activeSlotsRef.current).allowed ||
      globalProviderSlotQueue.getActiveCount(liveProv.id) >= maxConcurrent ||
      globalProviderSlotQueue.getWaitingCount(liveProv.id) > 0;

    if (isSlotBusyNow && !waitForBusySlot) {
      options?.onFailureReason?.(`провайдер «${provider.name}» занят`);
      return null;
    }

    const queueAc = new AbortController();
    const queueTimer = window.setTimeout(() => queueAc.abort(), busyWaitTimeoutMs);
    let releaseQueueSlot: (() => void) | null = null;
    try {
      releaseQueueSlot = await globalProviderSlotQueue.acquire({
        providerId: liveProv.id,
        maxConcurrent,
        label: 'Watch / фоновый ИИ-анализ',
        signal: queueAc.signal,
        onQueueChange: ({ position }) => {
          if (position > 0 && !notifiedWaiting) {
            notifiedWaiting = true;
            options?.onWaitingForSlot?.(provider.name);
          }
        },
      });
    } catch {
      options?.onFailureReason?.(`провайдер «${provider.name}» не освободился за время ожидания`);
      return null;
    } finally {
      window.clearTimeout(queueTimer);
    }

    const cap = resolveModelCapability(capabilityCacheRef.current, provider, model);
    let effort: ReasoningEffort = clampReasoningEffortForModel('none', cap);
    const maxTokens = Math.max(256, Math.min(8192, options?.maxTokens ?? 2048));

    try {
      let effortAttempts = 0;
      while (effortAttempts < 2) {
        try {
          const started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
            providerId: provider.id,
            model,
            messages: [{ role: 'user', content: prompt }],
            reasoningEffort: effort,
            generationParams: { temperature: 0.2, max_tokens: maxTokens },
            scopeId: `bg-helper-${Date.now()}`,
          });
          if (!started?.request_id) {
            options?.onFailureReason?.('бэкенд не вернул request_id стрима');
            return null;
          }
          const deadline = Date.now() + timeoutMs;
          let retryWithAdaptedEffort = false;
          while (Date.now() < deadline) {
            await new Promise((r) => window.setTimeout(r, 250));
            const snap = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
              requestId: started.request_id,
            }).catch(() => null);
            if (!snap) {
              options?.onFailureReason?.('потеряна связь со стримом ответа');
              return null;
            }
            if (snap.status === 'done') {
              recordLocalTextModelActivity(provider, model);
              const text = snap.content.trim();
              if (text) return text;
              const hasThinkingOnly = Boolean(snap.reasoning && snap.reasoning.trim());
              options?.onFailureReason?.(
                hasThinkingOnly
                  ? `модель израсходовала лимит (${maxTokens} токенов) на размышления и вернула пустой текст`
                  : 'модель вернула пустой ответ',
              );
              return null;
            }
            if (snap.status === 'error') {
              if (effortAttempts === 0 && snap.error) {
                const adapted = handleReasoningEffortError(provider.id, model, snap.error);
                if (adapted) {
                  effort = adapted.levels[0] ?? adapted.fallbackEffort;
                  retryWithAdaptedEffort = true;
                  break;
                }
              }
              options?.onFailureReason?.(snap.error || 'ошибка генерации у провайдера');
              return null;
            }
            if (snap.status === 'stopped') {
              options?.onFailureReason?.('запрос был остановлен');
              return null;
            }
          }
          if (retryWithAdaptedEffort) {
            effortAttempts += 1;
            continue;
          }
          if (Date.now() >= deadline) {
            void invokeBackend('stop_llm_request', { requestId: started.request_id }).catch(() => {});
            options?.onFailureReason?.(`таймаут ответа модели (${Math.round(timeoutMs / 1000)} с)`);
            return null;
          }
          return null;
        } catch (err) {
          const errMsg = formatError(err, '');
          if (
            waitForBusySlot &&
            (isProviderBusyErrorMessage(errMsg) || isProviderBusyErrorText(errMsg)) &&
            Date.now() < waitDeadline
          ) {
            if (!notifiedWaiting) {
              notifiedWaiting = true;
              options?.onWaitingForSlot?.(provider.name);
            }
            await new Promise((r) => window.setTimeout(r, 500));
            continue;
          }
          if (effortAttempts === 0) {
            const adapted = handleReasoningEffortError(provider.id, model, errMsg);
            if (adapted) {
              effort = adapted.levels[0] ?? adapted.fallbackEffort;
              effortAttempts += 1;
              continue;
            }
          }
          options?.onFailureReason?.(errMsg || 'сбой запуска запроса к провайдеру');
          return null;
        }
      }
      return null;
    } finally {
      releaseQueueSlot?.();
    }
  };

  type WatchAiReportResult = {
    reportMarkdown: string;
    rawMarkdown: string;
    chatSummary: string;
    modelLabel: string;
    savedPath: string;
    rawSavedPath: string;
    filename: string;
    rawFilename: string;
  };

  type RustLocalRunningProbe = {
    supported: boolean;
    source?: string | null;
    models?: Array<{
      model: string;
      state?: string | null;
      expires_at?: string | null;
      expires_at_ms?: number | null;
    }>;
  };

  const probeLocalProviderRunningModels = async (
    provider: ProviderConfig,
  ): Promise<LocalProviderRunningSnapshot> => {
    if (!isLocalProviderConfig(provider)) {
      return { supported: false, models: [] };
    }
    if (isTauriRuntime()) {
      try {
        const res = await invokeBackend<RustLocalRunningProbe>(
          'probe_local_provider_running_models',
          {
            providerId: provider.id,
            baseUrlOverride: provider.baseUrl || null,
          },
        );
        if (!res?.supported) {
          return { supported: false, models: [] };
        }
        const src =
          res.source === 'llama-swap' || res.source === 'ollama' ? res.source : 'unknown';
        return {
          supported: true,
          source: src,
          models: (res.models ?? [])
            .filter((m) => m && typeof m.model === 'string' && m.model.trim())
            .map((m) => {
              let expiresAtMs: number | undefined;
              if (typeof m.expires_at_ms === 'number' && Number.isFinite(m.expires_at_ms)) {
                expiresAtMs = m.expires_at_ms;
              } else if (typeof m.expires_at === 'string' && m.expires_at.trim()) {
                const parsedTs = Date.parse(m.expires_at);
                if (Number.isFinite(parsedTs)) expiresAtMs = parsedTs;
              }
              return {
                model: m.model.trim(),
                ...(m.state ? { state: m.state } : {}),
                ...(expiresAtMs !== undefined ? { expiresAtMs } : {}),
              };
            }),
        };
      } catch {
        return { supported: false, models: [] };
      }
    }

    const root = provider.baseUrl
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/openai\/v1$/i, '')
      .replace(/\/v1$/i, '');
    if (!root) return { supported: false, models: [] };
    const previewApiKey = previewKeysRef.current.get(provider.id)?.trim();
    for (const url of [`${root}/running`, `${root}/api/ps`]) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 1400);
      try {
        const resp = await fetch(url, {
          headers: previewApiKey ? { Authorization: `Bearer ${previewApiKey}` } : undefined,
          signal: controller.signal,
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const parsed = parseRunningLocalModelsPayload(data);
        if (parsed.supported) return parsed;
      } catch {
        // Ignore unreachable probe endpoint
      } finally {
        window.clearTimeout(timer);
      }
    }
    return { supported: false, models: [] };
  };

  const runWatchAiAnalysisForEvent = async (params: {
    project?: ProjectSession | null;
    projectName: string;
    eventKind: TriggerEventKind;
    eventTitle: string;
    summary: string;
    rawDetails: string;
    branch?: string | null;
    runId?: number | string | null;
    webUrl?: string | null;
    onDeferredScheduled?: (providerName: string) => void;
    onDeferredResult?: (result: WatchAiReportResult) => void;
    onFailureReason?: (reason: string) => void;
  }): Promise<WatchAiReportResult | null> => {
    const cfg = normalizeWatchAiAnalysisConfig(settingsRef.current.watchAiAnalysis);
    if (!shouldRunWatchAiAnalysis(cfg, params.eventKind)) return null;

    const target = resolveWatchAiTarget({
      config: cfg,
      providers: providersRef.current,
      selectedProviderId: selectedProviderIdRef.current,
      selectedModel: selectedModelRef.current,
      favoriteModelKeys,
      defaultModel: defaultModelRef.current,
    });

    if (!target.ok) {
      appendLog(
        'info',
        'watch::ai',
        `ИИ-разбор [${params.eventKind}] для «${params.projectName}» пропущен: ${target.reason}`,
      );
      params.onFailureReason?.(target.reason);
      return null;
    }

    if (!isTauriRuntime()) {
      return null;
    }

    const busyPolicy = cfg.onProviderBusy ?? 'wait';
    const busyWaitTimeoutSec = cfg.busyWaitTimeoutSec ?? DEFAULT_WATCH_AI_BUSY_WAIT_TIMEOUT_SEC;
    const slotCheck = canAcquireProviderSlot(target.provider, activeSlotsRef.current);

    if (!slotCheck.allowed && busyPolicy === 'skip') {
      const skipReason = `провайдер «${target.provider.name}» занят (настройка Watch: не ждать)`;
      appendLog(
        'info',
        'watch::ai',
        `ИИ-разбор [${params.eventKind}] для «${params.projectName}» пропущен: ${skipReason}.`,
      );
      params.onFailureReason?.(skipReason);
      return null;
    }

    const prompt = buildWatchAiAnalysisPrompt({
      projectName: params.projectName,
      remoteRepo: params.project?.remoteRepo,
      branch: params.branch ?? params.project?.gitBranch,
      eventKind: params.eventKind,
      eventTitle: params.eventTitle,
      summary: params.summary,
      rawDetails: params.rawDetails,
      customFocus: params.project?.watchConfig?.customFocus,
      customInstructions: cfg.customInstructions,
    });

    const executeAndSave = async (waitForSlot: boolean): Promise<WatchAiReportResult | null> => {
      const busyTimeoutMs = busyWaitTimeoutSec * 1000;
      const waitDeadline = Date.now() + busyTimeoutMs;
      const checkSlotFree = () =>
        canAcquireProviderSlot(target.provider, activeSlotsRef.current).allowed;
      if (waitForSlot && !checkSlotFree()) {
        appendLog(
          'info',
          'watch::ai',
          `Провайдер «${target.provider.name}» занят — Watch ждёт завершения текущего запроса (до ${busyWaitTimeoutSec} с) для ИИ-разбора [${params.eventKind}] проекта «${params.projectName}»…`,
        );
        const slotWait = await waitForWatchAiProviderSlot({
          isSlotAvailable: checkSlotFree,
          maxWaitMs: busyTimeoutMs,
          pollIntervalMs: 500,
        });
        if (!slotWait.acquired) {
          appendLog(
            'warn',
            'watch::ai',
            `Не удалось дождаться освобождения «${target.provider.name}» для ИИ-разбора [${params.eventKind}].`,
          );
          return null;
        }
      }

      let effectiveTarget = target;
      if (
        cfg.reuseRecentLocalModel !== false &&
        isLocalProviderConfig(target.provider) &&
        recentLocalTextUsagesRef.current[target.provider.id]
      ) {
        const liveSnapshot = await probeLocalProviderRunningModels(target.provider);
        const resolved = resolveWatchAiTarget({
          config: cfg,
          providers: providersRef.current,
          selectedProviderId: selectedProviderIdRef.current,
          selectedModel: selectedModelRef.current,
          favoriteModelKeys,
          defaultModel: defaultModelRef.current,
          recentLocalTextUsages: recentLocalTextUsagesRef.current,
          liveRunningModelsByProvider: liveSnapshot.supported
            ? { [target.provider.id]: liveSnapshot }
            : undefined,
          capabilityCache: capabilityCacheRef.current,
        });
        if (resolved.ok) {
          effectiveTarget = resolved;
        }
      }

      if (effectiveTarget.source === 'recent_local') {
        appendLog(
          'info',
          'watch::ai',
          `ИИ-разбор [${params.eventKind}] для «${params.projectName}»: остаюсь на загруженной локальной модели ${effectiveTarget.model} вместо ${effectiveTarget.replacedModel || target.model} (${effectiveTarget.recentReason || 'чтобы не выгружать из памяти'})…`,
        );
      } else if (!waitForSlot) {
        appendLog(
          'info',
          'watch::ai',
          `Запускаю первичный ИИ-разбор [${params.eventKind}] для «${params.projectName}» через ${effectiveTarget.label}…`,
        );
      }

      const configuredTimeoutMs =
        typeof effectiveTarget.provider.timeoutSec === 'number' &&
        Number.isFinite(effectiveTarget.provider.timeoutSec) &&
        effectiveTarget.provider.timeoutSec > 0
          ? effectiveTarget.provider.timeoutSec * 1000
          : 0;
      const watchTimeoutMs = isLocalProviderConfig(effectiveTarget.provider)
        ? Math.min(Math.max(configuredTimeoutMs || 240_000, 180_000), 300_000)
        : Math.min(Math.max(configuredTimeoutMs || 120_000, 90_000), 180_000);

      let failureReason = '';
      const aiText = await runQuickLlmTextCompletion(
        prompt,
        effectiveTarget.provider,
        effectiveTarget.model,
        watchTimeoutMs,
        {
          waitForBusySlot: waitForSlot,
          busyWaitTimeoutMs: Math.max(1000, waitDeadline - Date.now()),
          maxTokens: 4096,
          onWaitingForSlot: (provName) => {
            appendLog(
              'info',
              'watch::ai',
              `Провайдер «${provName}» занят — Watch ждёт завершения текущего запроса (до ${busyWaitTimeoutSec} с) для ИИ-разбора [${params.eventKind}] проекта «${params.projectName}»…`,
            );
          },
          onFailureReason: (reason) => {
            failureReason = reason;
          },
        },
      );

      if (!aiText) {
        const reasonSuffix = failureReason ? ` (${failureReason})` : '';
        appendLog(
          'warn',
          'watch::ai',
          waitForSlot
            ? `Не удалось дождаться или получить отложенный ИИ-разбор [${params.eventKind}] от ${effectiveTarget.label}${reasonSuffix}.`
            : `Не удалось получить ИИ-разбор [${params.eventKind}] от ${effectiveTarget.label}${reasonSuffix} — использую обычную техническую выжимку.`,
        );
        params.onFailureReason?.(failureReason || `нет ответа от ${effectiveTarget.label}`);
        return null;
      }

      const rawMarkdown = params.rawDetails?.trim() || '';
      const reportMarkdown = composeWatchAiReportMarkdown({
        projectName: params.projectName,
        eventKind: params.eventKind,
        eventTitle: params.eventTitle,
        modelLabel: effectiveTarget.label,
        branch: params.branch ?? params.project?.gitBranch,
        runId: params.runId,
        webUrl: params.webUrl,
        aiAnalysisMarkdown: aiText,
      });

      const chatSummary = extractShortAiSummaryForChat(aiText, 950);
      const slug = sanitizeProjectSlug(params.projectName || params.project?.id || 'project');
      const isCiEvent = params.eventKind === 'ci_failed' || params.eventKind === 'ci_passed';
      const relFile = isCiEvent ? 'LAST-CI-REPORT.md' : 'LAST-EVENT-REPORT.md';
      const rawRelFile = isCiEvent ? 'LAST-CI-RAW.md' : 'LAST-EVENT-RAW.md';
      const baseDir = settingsRef.current.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER;
      saveKnowledgeDocLocalMirror(slug, relFile, reportMarkdown);
      if (rawMarkdown) {
        saveKnowledgeDocLocalMirror(slug, rawRelFile, rawMarkdown);
      }
      let savedPath = `${baseDir}/${slug}/${relFile}`;
      let rawSavedPath = `${baseDir}/${slug}/${rawRelFile}`;
      try {
        const p = await invokeBackend<string>('save_project_knowledge_doc', {
          baseFolder: baseDir,
          projectSlug: slug,
          relativeFile: relFile,
          content: reportMarkdown,
        });
        if (p) savedPath = p;
      } catch (err) {
        appendLog('warn', 'watch::ai', formatError(err, `Не удалось сохранить ${relFile}`));
      }
      if (rawMarkdown) {
        try {
          const rp = await invokeBackend<string>('save_project_knowledge_doc', {
            baseFolder: baseDir,
            projectSlug: slug,
            relativeFile: rawRelFile,
            content: rawMarkdown,
          });
          if (rp) rawSavedPath = rp;
        } catch (err) {
          appendLog('warn', 'watch::ai', formatError(err, `Не удалось сохранить ${rawRelFile}`));
        }
      }

      appendLog(
        'info',
        'watch::ai',
        `Готов${waitForSlot ? ' отложенный' : ''} ИИ-отчёт [${params.eventKind}] для «${params.projectName}» (${effectiveTarget.label}) → ${savedPath}${rawMarkdown ? ` + сырой ${rawSavedPath}` : ''}`,
      );

      return {
        reportMarkdown,
        rawMarkdown,
        chatSummary,
        modelLabel: effectiveTarget.label,
        savedPath,
        rawSavedPath,
        filename: `${slug}-${params.eventKind}-ai.md`,
        rawFilename: `${slug}-${params.eventKind}-raw.md`,
      };
    };

    if (!slotCheck.allowed && busyPolicy === 'wait' && params.onDeferredResult) {
      params.onDeferredScheduled?.(target.provider.name);
      void executeAndSave(true).then((res) => {
        if (res) {
          params.onDeferredResult?.(res);
        }
      });
      return null;
    }

    return executeAndSave(busyPolicy === 'wait');
  };

  const buildFreshAgentSystemPrompt = (proj: ProjectSession) => {
    const gitignoreRules = parseGitignoreRules(extractGitignoreContentFromNodes(proj.files));
    const filesSummary = prioritizeProjectFilesSummary(
      flattenProjectFilePaths(proj.files),
      settingsRef.current.showGitignoredFiles ? [] : gitignoreRules,
      60,
    );
    const toolsByServer: Record<string, McpToolInfo[]> = {};
    for (const [sid, probe] of Object.entries(mcpProbesRef.current)) {
      if (probe.ok) toolsByServer[sid] = probe.tools;
    }
    const curSettings = settingsRef.current;
    const configuredShellMode = resolveLocalShellToolMode(curSettings);
    const activeSandboxForPrompt = sandboxStatusRef.current[proj.id];
    const effectiveShellMode =
      Boolean(activeSandboxForPrompt?.running) && configuredShellMode === 'off'
        ? 'auto'
        : configuredShellMode;
    const runtimeCtx = buildRuntimeContextSummary({
      platform: curSettings.platform,
      isTauri: isTauriRuntime(),
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : undefined,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : undefined,
      mode: 'agent',
      appVersion: currentVersion,
      webSearchEnabled: curSettings.webSearchEnabled,
      allowLocalShellTool: effectiveShellMode !== 'off',
      localShellToolMode: effectiveShellMode,
      mcpServers: mcpServersRef.current,
      toolsByServer,
      activeProjectName: proj.name,
    });
    const combinedAgentsMd =
      [
        proj.description?.trim()
          ? `## Описание и инструкции проекта\n${proj.description.trim()}`
          : '',
        proj.agentsMdContent?.trim() || '',
      ]
        .filter(Boolean)
        .join('\n\n') || undefined;
    const effectivePerms = normalizeProjectPermissions(
      proj.permissions,
      proj.trustedAutoRelease,
    );
    const authorizedOriginalFiles = Array.from(
      new Set(
        proj.messages
          .flatMap((m) => m.attachments ?? [])
          .filter((a) => Boolean(a.allowOriginalEdit && a.sourceDiskPath))
          .map((a) => a.name),
      ),
    );
    return buildAgentSystemPrompt({
      projectName: proj.name,
      rootPath: proj.rootPath,
      remoteRepo: proj.remoteRepo,
      policy: proj.policy,
      filesSummary,
      allowLocalShellTool: effectiveShellMode !== 'off',
      localShellToolMode: effectiveShellMode,
      allowRecursiveDirDelete: Boolean(curSettings.allowRecursiveDirDelete),
      sandboxActive: Boolean(activeSandboxForPrompt?.running),
      sandboxImage: activeSandboxForPrompt?.image ?? undefined,
      officeDocumentToolsEnabled: curSettings.officeDocumentToolsEnabled !== false,
      webSearchEnabled: curSettings.webSearchEnabled,
      mcpPromptSection: buildMcpPromptSection(mcpServersRef.current, toolsByServer, {
        allowRuleLearning: curSettings.autoSelfLearn ?? true,
      }),
      customCommandsPromptSection: buildCustomCommandsPromptSection(slashCommands),
      baseTemplate: curSettings.promptTemplates?.agentBaseTemplate,
      toolFormatHeader: curSettings.promptTemplates?.toolFormatHeader,
      agentsMdContent: combinedAgentsMd,
      plan: proj.plan,
      selfLearningRules: selfLearningRulesRef.current,
      projectId: proj.id,
      trustedAutoRelease: Boolean(proj.trustedAutoRelease),
      permissions: effectivePerms,
      watchAutoRerunTransientCi: Boolean(proj.watchConfig?.autoRerunTransientCiFailures),
      crossAccess: proj.crossAccess,
      allProjects: projectsRef.current,
      referenceFolders: proj.referenceFolders ?? [],
      authorizedOriginalFiles,
      gitTokenConfigured: Boolean(resolveProjectGitConnection(proj, curSettings).token?.trim()),
      projectGitTargetsSummary: formatProjectGitTargetsForPrompt(proj, curSettings),
      autoSelfLearn: curSettings.autoSelfLearn ?? true,
      currentDate: runtimeCtx.currentDate,
      currentDateTime: runtimeCtx.currentDateTime,
      deviceInfo: runtimeCtx.deviceInfo,
      envCapabilities: runtimeCtx.envCapabilities,
    });
  };

  const runNativeAgentLoop = async (opts: {
    targetProject: ProjectSession;
    baseStep: number;
    conversation: ReturnType<typeof buildOpenAiMessages>;
    provider: ProviderConfig;
    modelId: string;
    effort: ReasoningEffort;
    noContext: boolean;
    tempContext: boolean;
  }) => {
    const {
      targetProject,
      baseStep,
      conversation,
      noContext,
      tempContext,
    } = opts;
    let provider = opts.provider;
    let modelId = opts.modelId;
    let effort = opts.effort;
    const scopeType: AppMode = 'agent';
    const scopeId = targetProject.id;
    const scopeTitle = targetProject.name;
    const isUnlimited = Boolean(settingsRef.current.unlimitedAgentSteps);
    let maxSteps = resolveAgentStepBudget(settingsRef.current.maxAgentSteps, isUnlimited);

    setAgentLimitReachedByProject((prev) => ({ ...prev, [scopeId]: false }));
    setAgentPauseReasonByProject((prev) => {
      if (!(scopeId in prev)) return prev;
      const next = { ...prev };
      delete next[scopeId];
      return next;
    });

    let truncatedRetries = 0;
    let repetitionRecoveries = 0;
    let consecutiveNoToolNudges = 0;
    let totalNoToolNudges = 0;
    let streamContinuationRetries = 0;
    let lastObservedInputTokens = 0;
    let loopBreaksUsed = 0;
    let stoppedByUser = false;
    let hadFatalError = false;
    let completedCleanly = false;
    let lastVisibleAnswer = '';
    let anyMutatedInRun = false;
    let emittedTriggerInRun = false;
    const emittedCiOutcomeKeysInRun = new Set<string>();
    const supervisorHistory: SupervisorHistoryEntry[] = [];
    let lockedLocalPlanId: string | null = targetProject.plan?.id ?? null;
    let lockedLocalPlanScopeId: string | null = targetProject.plan
      ? resolveLocalPlanScopeId(targetProject.plan)
      : null;
    const runToolOutcomes: string[] = [];
    const runMcpOutcomesByServer = new Map<string, string[]>();
    const runErrorsAndGuardrails: string[] = [];
    const readOnlyCache = new Map<string, AgentToolExecutionResult>();
    const scopeOutputBuffer = getScopeToolOutputBuffer(scopeType, scopeId);
    const effectiveCtxLength = resolveEffectiveContextLength({
      modelOverride: settingsRef.current.modelContextOverrides?.[`${provider.id}::${modelId}`],
      capabilityContextLength: resolveModelCapability(capabilityCacheRef.current, provider, modelId).contextLength,
      providerContextLength: provider.contextLength,
    });
    const initialUsage = computeScopeContextUsage({
      messages: targetProject.messages,
      contextLength: effectiveCtxLength,
      autoCompactThresholdPct: settingsRef.current.autoCompactThresholdPct ?? 78,
      extraSystemChars: 4500,
    });
    if (initialUsage.source === 'api' && initialUsage.usedTokens > 0) {
      lastObservedInputTokens = initialUsage.usedTokens;
    }

    const maybeRunAutoCompact = async (
      proj: ProjectSession,
      sysPromptText: string,
      resumeInstruction: string,
    ): Promise<boolean> => {
      if (
        !shouldTriggerAutoCompact({
          messages: proj.messages,
          contextLength: effectiveCtxLength,
          thresholdPct: settingsRef.current.autoCompactThresholdPct ?? 78,
          extraSystemChars: sysPromptText.length,
          observedPromptTokens: lastObservedInputTokens,
          conversationTokensEstimate: estimateConversationTokens(conversation),
        })
      ) {
        return false;
      }
      const preCompactIds = new Set(proj.messages.map((m) => m.id));
      const activeCount = proj.messages.filter((m) => m.inContext || m.temporaryContext).length;
      const dynamicKeepRecent = Math.max(2, Math.min(6, activeCount - 2));
      const { older } = extractCompactionCandidates(proj.messages, dynamicKeepRecent);
      if (older.length === 0) return false;

      const llmSummary = await runQuickLlmTextCompletion(
        buildCompactionSummaryPrompt(older, proj.plan),
        provider,
        modelId,
        15000,
      );
      const compactRes = runThreeStageCompaction({
        messages: proj.messages,
        keepRecent: dynamicKeepRecent,
        plan: proj.plan,
        llmSummaryText: llmSummary || undefined,
        nowTime: nowIsoTimestamp(),
      });
      if (compactRes.stats.summarizedMessages > 0) {
        lastObservedInputTokens = 0;
        const liveProjAfterSummary = projectsRef.current.find((p) => p.id === scopeId) || proj;
        const mergedWithNewer = mergeCompactedMessagesPreservingNewer(
          liveProjAfterSummary.messages,
          compactRes.messages,
          preCompactIds,
        );
        const slimActive = archiveOldCompactedMessages(scopeType, scopeId, mergedWithNewer);
        updateMessagesForScope(scopeType, scopeId, (prev) =>
          partitionCompactedMessagesForArchive(
            mergeCompactedMessagesPreservingNewer(prev, compactRes.messages, preCompactIds),
          ).active,
        );
        projectsRef.current = projectsRef.current.map((p) =>
          p.id === scopeId
            ? {
                ...p,
                messages: slimActive,
              }
            : p,
        );
        const postTurn = resolvePostCompactionTurn(slimActive, resumeInstruction);
        const rebuilt = buildOpenAiMessages(
          postTurn.history,
          postTurn.userPrompt,
          sysPromptText,
          {
            noContext: false,
            tempContext: false,
            attachments: postTurn.attachments ?? [],
          },
        );
        conversation.splice(0, conversation.length, ...rebuilt);
        appendLog(
          'info',
          'agent::compact',
          `${llmSummary ? 'Авто-компактификация (ИИ)' : 'Авто-компактификация'}: ~${compactRes.stats.estimatedTokensBefore} → ~${compactRes.stats.estimatedTokensAfter} ток. (свёрнуто ${compactRes.stats.summarizedMessages} сообщ.)`,
        );
        return true;
      }
      return false;
    };

    const runKey = getScopeRunKey(scopeType, scopeId);
    if (!taskStartedAtRef.current[runKey]) {
      taskStartedAtRef.current[runKey] = Date.now();
    }
    const runId = beginScopeRun(scopeType, scopeId, 'Подготовка шага агента…');
    activeAgentLoopRunIdRef.current.set(scopeId, runId);
    const ownedRequestIds = new Set<string>();
    const hasPendingSteering = () =>
      (pendingAgentInjectionsRef.current.get(scopeId)?.length ?? 0) > 0;
    const consumePendingSteering = (
      currentStepIdx: number,
      injectOpts?: { partialAssistantContent?: string; skippedToolNames?: string[] },
    ): boolean => {
      const queued = pendingAgentInjectionsRef.current.get(scopeId);
      if (!queued || queued.length === 0) return false;
      pendingAgentInjectionsRef.current.delete(scopeId);
      const lastQueued = queued[queued.length - 1];
      if (lastQueued.providerId) {
        const nextProv = providersRef.current.find((p) => p.id === lastQueued.providerId);
        if (nextProv && nextProv.status !== 'unavailable') {
          provider = nextProv;
        }
      }
      if (lastQueued.modelId) {
        modelId = lastQueued.modelId;
      }
      if (lastQueued.effort) {
        effort = lastQueued.effort;
      }
      const steeringPrompt = buildAgentSteeringPrompt({
        messages: queued,
        partialAssistantContent: injectOpts?.partialAssistantContent,
        skippedToolNames: injectOpts?.skippedToolNames,
      });
      const allAttachments = queued.flatMap((q) => q.attachments);
      const builtTurns = buildOpenAiMessages([], steeringPrompt, undefined, {
        noContext: true,
        tempContext: false,
        attachments: allAttachments,
      });
      if (builtTurns.length > 0) {
        appendOrMergeSteeringUserTurn(conversation, builtTurns[builtTurns.length - 1]);
      } else {
        appendOrMergeSteeringUserTurn(conversation, { role: 'user', content: steeringPrompt });
      }
      if (!isUnlimited && maxSteps - currentStepIdx <= 4) {
        maxSteps = Math.max(maxSteps, currentStepIdx + Math.max(8, Math.min(maxSteps, 15)));
      }
      consecutiveNoToolNudges = 0;
      streamContinuationRetries = 0;
      appendLog(
        'info',
        'agent::steer',
        `Вклинено сообщение пользователя в активный цикл агента (${queued.length})`,
      );
      return true;
    };
    try {
    for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
      if (stoppedByUser || isScopeRunCancelled(scopeType, scopeId, runId)) {
        stoppedByUser = true;
        break;
      }
      const stepMsgId = `a-${Date.now()}-${stepIdx}`;
      const stepNumber = baseStep + stepIdx + 1;
      markScopeRun(scopeType, scopeId, `Шаг ${stepNumber}: ожидание ответа…`, runId);

      // Sync latest project state (plan, unread user comments, AGENTS.md, trustedAutoRelease)
      const latestProj =
        projectsRef.current.find((p) => p.id === scopeId) || targetProject;

      // Inject any unread user comments from the План panel directly before calling the LLM
      const unreadPlanComments = getUnreadUserPlanComments(latestProj.plan);
      if (latestProj.plan && unreadPlanComments.length > 0) {
        const directive = formatUserCommentDirective(latestProj.plan, unreadPlanComments);
        const ackedPlan = acknowledgeUserPlanComments(latestProj.plan);
        setProjects((prev) =>
          prev.map((p) => (p.id === scopeId ? { ...p, plan: ackedPlan } : p)),
        );
        updateMessagesForScope(scopeType, scopeId, (prev) =>
          appendOrCoalesceSystemEvent(prev, {
            id: `sys-plan-inj-${Date.now()}-${stepIdx}`,
            role: 'user',
            summary: `💬 Вклинена правка пользователя из панели «План» (${unreadPlanComments.length})`,
            content: directive,
            timestamp: nowIsoTimestamp(),
            kind: 'plan_inject',
            inContext: true,
            temporaryContext: false,
          }),
        );
        conversation.push({ role: 'user', content: directive });
      }

      // Inject any pending manual file/folder tree operations before calling the LLM
      const pendingManualOps = consumeManualFileOps(scopeId);
      if (pendingManualOps.length > 0) {
        const manualOpsDirective = formatManualFileOpsContext(pendingManualOps);
        if (manualOpsDirective) {
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            appendOrCoalesceSystemEvent(prev, {
              id: `sys-mfo-${Date.now()}-${stepIdx}`,
              role: 'user',
              summary: `📁 Ручные изменения в дереве файлов (${pendingManualOps.length})`,
              content: manualOpsDirective,
              timestamp: nowIsoTimestamp(),
              kind: 'file_ops',
              inContext: true,
              temporaryContext: false,
            }),
          );
          conversation.push({ role: 'user', content: manualOpsDirective });
        }
      }

      // Refresh system prompt message at index 0 with latest plan & learned rules
      const freshProj = projectsRef.current.find((p) => p.id === scopeId) || latestProj;
      const refreshedSysPrompt = buildFreshAgentSystemPrompt(freshProj);
      if (conversation.length > 0 && conversation[0].role === 'system') {
        conversation[0] = { role: 'system', content: refreshedSysPrompt };
      }

      // Auto-compaction safety check before overflowing context window
      await maybeRunAutoCompact(
        freshProj,
        refreshedSysPrompt,
        'Продолжай выполнение активного плана после автоматической компактификации контекста.',
      );

      // Incorporate any mid-run user messages queued before starting this LLM step
      if (consumePendingSteering(stepIdx)) {
        const latestAfterSteer = projectsRef.current.find((p) => p.id === scopeId) || freshProj;
        if (conversation.length > 0 && conversation[0].role === 'system') {
          conversation[0] = { role: 'system', content: buildFreshAgentSystemPrompt(latestAfterSteer) };
        }
      }

      const stepMsg: MessageItem = {
        id: stepMsgId,
        role: 'assistant',
        model: modelId,
        providerId: provider.id,
        createdAt: nowIsoTimestamp(),
        inContext: !noContext,
        temporaryContext: tempContext,
        stepNumber,
        content: '',
      };
      updateMessagesForScope(scopeType, scopeId, (prev) => [
        ...reconcileOrphanedRunningToolCalls(prev, {
          reason: 'Не завершено: шаг прерван или заменён новым',
        }),
        stepMsg,
      ]);

      let snap: StreamSnapshot | null = null;
      let streamAttempt = 0;
      let retriedReasoningEffort = false;
      let repetitionDetected: RepetitionDetectionResult | null = null;
      let steeredDuringStream = false;
      const maxStreamRetries = 3;

      while (streamAttempt <= maxStreamRetries) {
        let nativeReqId = '';
        let releaseProviderSlot: (() => void) | null = null;
        try {
          releaseProviderSlot = await acquireScopeProviderSlot({
            provider,
            scopeType,
            scopeId,
            label: `Агент: ${scopeTitle} (шаг ${stepNumber})`,
            runId,
          });
          if (isScopeRunCancelled(scopeType, scopeId, runId)) {
            stoppedByUser = true;
            break;
          }
          // If a user message arrived while waiting in the provider queue, include it right before calling the LLM
          if (consumePendingSteering(stepIdx)) {
            const latestAfterQueueSteer = projectsRef.current.find((p) => p.id === scopeId) || freshProj;
            if (conversation.length > 0 && conversation[0].role === 'system') {
              conversation[0] = {
                role: 'system',
                content: buildFreshAgentSystemPrompt(latestAfterQueueSteer),
              };
            }
          }
          const started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
            providerId: provider.id,
            model: modelId,
            messages: conversation,
            reasoningEffort: effort,
            generationParams: toRustGenerationParams(),
            scopeId,
          });
          if (!started) throw new Error('Не удалось запустить поток LLM для агента');

          nativeReqId = started.request_id;
          ownedRequestIds.add(nativeReqId);
          activeSlotsRef.current = [
            ...activeSlotsRef.current,
            {
              requestId: nativeReqId,
              providerId: provider.id,
              model: modelId,
              scopeType,
              scopeId,
              scopeTitle,
              startedAt: Date.now(),
            },
          ];
          setActiveSlots(activeSlotsRef.current);
          appendLog(
            'info',
            'agent::loop',
            `Шаг ${stepNumber}${isUnlimited ? ' (∞)' : `/${baseStep + maxSteps}`}: ${modelId} (${freshProj.name}, policy=${freshProj.policy})`,
          );

          snap = await new Promise<StreamSnapshot | null>((resolve) => {
            let settled = false;
            const settleResolve = (val: StreamSnapshot | null) => {
              if (settled) return;
              settled = true;
              streamResolversRef.current.delete(nativeReqId);
              streamLatestSnapRef.current.delete(nativeReqId);
              const timer = streamTimersRef.current.get(nativeReqId);
              if (timer) {
                clearInterval(timer);
                streamTimersRef.current.delete(nativeReqId);
              }
              const unlisten = streamUnlistenRef.current.get(nativeReqId);
              if (unlisten) {
                unlisten();
                streamUnlistenRef.current.delete(nativeReqId);
              }
              activeSlotsRef.current = activeSlotsRef.current.filter(
                (s) => s.requestId !== nativeReqId,
              );
              setActiveSlots(activeSlotsRef.current);
              resolve(val);
            };
            streamResolversRef.current.set(nativeReqId, settleResolve);

            let lastEventAt = Date.now();
            let pendingSnap: StreamSnapshot | null = null;
            let rafId: number | null = null;
            let lastRepetitionCheckLen = 0;
            let lastReasoningCheckLen = 0;

            const flushAgentSnap = (cur: StreamSnapshot) => {
              if (cur.request_id !== nativeReqId || settled) return;
              // Live intra-response repetition / degeneration guard
              if (cur.status === 'streaming') {
                const visibleNow = stripToolCallMarkup(cur.content);
                if (visibleNow.length >= 220 && visibleNow.length - lastRepetitionCheckLen >= 110) {
                  lastRepetitionCheckLen = visibleNow.length;
                  const rep = detectStreamingRepetitionLoop(visibleNow);
                  if (rep.detected) {
                    repetitionDetected = rep;
                    const cleanedTail = trimRepeatedTail(visibleNow, rep.repeatedPhrase);
                    void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(() => {});
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? {
                              ...m,
                              content: cleanedTail,
                              rawContent: cur.content || m.rawContent,
                              thinking: cur.reasoning || m.thinking,
                              stepIssueLabel: 'автостоп зацикливания текста',
                            }
                          : m,
                      ),
                    );
                    settleResolve({
                      ...cur,
                      status: 'done',
                      content: cleanedTail,
                    });
                    return;
                  }
                }
                const reasoningNow = cur.reasoning || '';
                if (
                  reasoningNow.length >= 420 &&
                  reasoningNow.length - lastReasoningCheckLen >= 180
                ) {
                  lastReasoningCheckLen = reasoningNow.length;
                  const repReason = detectStreamingRepetitionLoop(reasoningNow, {
                    minLength: 420,
                    minClauseRepeats: 6,
                  });
                  if (repReason.detected) {
                    repetitionDetected = repReason;
                    const cleanedTail = trimRepeatedTail(visibleNow, repReason.repeatedPhrase);
                    void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(() => {});
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? {
                              ...m,
                              content: cleanedTail,
                              rawContent: cur.content || m.rawContent,
                              thinking: trimRepeatedTail(reasoningNow, repReason.repeatedPhrase),
                              stepIssueLabel: 'автостоп зацикливания размышлений',
                            }
                          : m,
                      ),
                    );
                    settleResolve({
                      ...cur,
                      status: 'done',
                      content: cleanedTail,
                      reasoning: trimRepeatedTail(reasoningNow, repReason.repeatedPhrase),
                    });
                    return;
                  }
                }
              }

              const mappedUsage = mapRustUsageToUi(cur.usage, {
                tokensUsed: cur.tokens_used > 0 ? cur.tokens_used : undefined,
                tokPerSec: cur.tok_per_sec > 0 ? cur.tok_per_sec : undefined,
                providerName: provider.name,
                modelId,
              });
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId
                    ? {
                        ...m,
                        content:
                          cur.status === 'error'
                            ? `${stripToolCallMarkup(cur.content)}\n\n**Ошибка LLM:** ${cur.error || 'неизвестный сбой'}`.trim()
                            : stripToolCallMarkup(cur.content),
                        rawContent: cur.content || m.rawContent,
                        thinking: cur.reasoning || m.thinking,
                        interrupted: cur.status === 'stopped',
                        tokensUsed: cur.tokens_used > 0 ? cur.tokens_used : undefined,
                        tokPerSec: cur.tok_per_sec > 0 ? cur.tok_per_sec : undefined,
                        usage: mappedUsage ?? m.usage,
                      }
                    : m,
                ),
              );
              if (cur.status !== 'streaming') {
                const finalStatus = cur.status;
                if (finalStatus === 'done') {
                  recordLocalTextModelActivity(provider, modelId);
                }
                setCapabilityCache((prev) =>
                  learnCapabilityFromResponse(prev, {
                    providerId: provider.id,
                    modelId,
                    requestedEffort: effort,
                    observedThinkingText: cur.reasoning,
                    observedReasoningTokens: cur.usage?.reasoning_tokens ?? undefined,
                    status: finalStatus,
                  }),
                );
                settleResolve(cur);
              }
            };

            const applyAgentSnap = (cur: StreamSnapshot) => {
              if (cur.request_id !== nativeReqId || settled) return;
              lastEventAt = Date.now();
              streamLatestSnapRef.current.set(nativeReqId, cur);
              if (cur.status !== 'streaming') {
                if (rafId !== null && typeof cancelAnimationFrame === 'function') {
                  cancelAnimationFrame(rafId);
                  rafId = null;
                }
                pendingSnap = null;
                flushAgentSnap(cur);
                return;
              }
              pendingSnap = cur;
              if (rafId === null) {
                if (typeof requestAnimationFrame === 'function') {
                  rafId = requestAnimationFrame(() => {
                    rafId = null;
                    if (pendingSnap && !settled) {
                      const next = pendingSnap;
                      pendingSnap = null;
                      flushAgentSnap(next);
                    }
                  });
                } else {
                  pendingSnap = null;
                  flushAgentSnap(cur);
                }
              }
            };

            if (isScopeRunCancelled(scopeType, scopeId, runId)) {
              void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(() => {});
              settleResolve({
                request_id: nativeReqId,
                status: 'stopped',
                content: '',
                reasoning: '',
                error: null,
                tokens_used: 0,
                tok_per_sec: 0,
                usage: { finish_reason: 'stopped' },
              });
              return;
            }

            void listenBackendEvent<StreamSnapshot>('mwai://llm-stream', applyAgentSnap).then(
              (unlisten) => {
                if (settled) unlisten();
                else streamUnlistenRef.current.set(nativeReqId, unlisten);
              },
            );

            // Fallback poll only when push events have been quiet (>750ms)
            const pollTimer = setInterval(async () => {
              if (settled) return;
              if (Date.now() - lastEventAt < 750) return;
              try {
                const cur = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
                  requestId: nativeReqId,
                });
                if (cur) applyAgentSnap(cur);
              } catch {
                // Ignore transient poll error
              }
            }, 400);
            streamTimersRef.current.set(nativeReqId, pollTimer);
          });
          if (nativeReqId && steeringStreamRequestIdsRef.current.has(nativeReqId)) {
            steeringStreamRequestIdsRef.current.delete(nativeReqId);
            steeredDuringStream = true;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError' || isScopeRunCancelled(scopeType, scopeId, runId)) {
            stoppedByUser = true;
            break;
          }
          const msg = formatError(err, 'Ошибка запуска шага агента');
          if (nativeReqId) {
            activeSlotsRef.current = activeSlotsRef.current.filter((s) => s.requestId !== nativeReqId);
            setActiveSlots(activeSlotsRef.current);
          }
          // Transient Rust provider busy lock while previous stream finishes unwinding — wait & retry cleanly
          if (isProviderBusyErrorText(msg)) {
            markScopeRun(scopeType, scopeId, 'Ожидание освобождения слота провайдера…', runId);
            await new Promise((r) => setTimeout(r, 480));
            if (isScopeRunCancelled(scopeType, scopeId, runId)) {
              stoppedByUser = true;
              break;
            }
            continue;
          }
          if (!retriedReasoningEffort) {
            const learned = handleReasoningEffortError(provider.id, modelId, msg);
            if (learned) {
              retriedReasoningEffort = true;
              effort = learned.fallbackEffort;
              markScopeRun(scopeType, scopeId, `Уровень «${learned.fallbackEffort}» — повтор…`, runId);
              continue;
            }
          }
          if (streamAttempt < maxStreamRetries && isRetryableStreamError(msg)) {
            streamAttempt += 1;
            const delayMs = computeRetryDelayMs(streamAttempt);
            markScopeRun(scopeType, scopeId, `Повтор #${streamAttempt} через ${Math.ceil(delayMs / 1000)}с…`, runId);
            appendLog('warn', 'agent::retry', `Временный сбой потока (${msg}) — повтор #${streamAttempt} через ${delayMs} мс`);
            await new Promise((r) => setTimeout(r, delayMs));
            if (isScopeRunCancelled(scopeType, scopeId, runId)) {
              stoppedByUser = true;
              break;
            }
            continue;
          }
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? { ...m, content: `**Ошибка запуска агента:** ${msg}` }
                : m,
            ),
          );
          appendLog('error', 'agent::loop', msg);
          playUiSound('error', settingsRef.current.soundsEnabled);
          notifyModelOutcome('error', { scopeType: 'agent', scopeId: targetProject.id });
          void dispatchTriggerEvent({
            kind: 'agent_error',
            projectId: targetProject.id,
            projectName: targetProject.name,
            title: `Ошибка агента (${targetProject.policy.toUpperCase()})`,
            summary: msg,
          });
          showToast(msg);
          hadFatalError = true;
          break;
        } finally {
          releaseProviderSlot?.();
        }

        if (snap?.status === 'error' && snap.error && isProviderBusyErrorText(snap.error)) {
          markScopeRun(scopeType, scopeId, 'Ожидание освобождения слота провайдера…', runId);
          await new Promise((r) => setTimeout(r, 480));
          if (isScopeRunCancelled(scopeType, scopeId, runId)) {
            stoppedByUser = true;
            break;
          }
          continue;
        }
        if (snap?.status === 'error' && snap.error && !retriedReasoningEffort) {
          const learned = handleReasoningEffortError(provider.id, modelId, snap.error);
          if (learned) {
            retriedReasoningEffort = true;
            effort = learned.fallbackEffort;
            markScopeRun(scopeType, scopeId, `Уровень «${learned.fallbackEffort}» — повтор…`, runId);
            continue;
          }
        }
        if (
          snap?.status === 'error' &&
          streamAttempt < maxStreamRetries &&
          isRetryableStreamError(snap.error)
        ) {
          streamAttempt += 1;
          const delayMs = computeRetryDelayMs(streamAttempt);
          markScopeRun(scopeType, scopeId, `Повтор #${streamAttempt} через ${Math.ceil(delayMs / 1000)}с…`, runId);
          appendLog(
            'warn',
            'agent::retry',
            `Сетевая ошибка LLM (${snap.error}) — автоповтор #${streamAttempt} через ${delayMs} мс`,
          );
          await new Promise((r) => setTimeout(r, delayMs));
          if (isScopeRunCancelled(scopeType, scopeId, runId)) {
            stoppedByUser = true;
            break;
          }
          continue;
        }
        break;
      }

      if (hadFatalError) break;
      if (isScopeRunCancelled(scopeType, scopeId, runId)) {
        stoppedByUser = true;
        break;
      }
      if ((!snap || snap.status === 'stopped') && (steeredDuringStream || hasPendingSteering())) {
        const partialVisible = stripToolCallMarkup(snap?.content || '').trim();
        const partialThinking = (snap?.reasoning || '').trim();
        if (
          shouldDiscardEmptyInterruptedStep({
            content: partialVisible,
            thinking: partialThinking,
            toolCalls: undefined,
          })
        ) {
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.filter((m) => m.id !== stepMsgId),
          );
        } else {
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? {
                    ...m,
                    content: partialVisible,
                    thinking: partialThinking || m.thinking,
                    interrupted: false,
                    stepIssueLabel: 'вклинено уточнение пользователя',
                  }
                : m,
            ),
          );
          if (partialVisible) {
            conversation.push({ role: 'assistant', content: partialVisible });
          }
        }
        consumePendingSteering(stepIdx, {
          partialAssistantContent: partialVisible || undefined,
        });
        markScopeRun(scopeType, scopeId, 'Учтено новое сообщение — продолжаю…', runId);
        continue;
      }
      if (!snap || snap.status === 'stopped') {
        stoppedByUser = true;
        break;
      }
      if (snap.status === 'error') {
        const errText = snap.error || 'Ошибка LLM';
        appendLog('error', 'agent::loop', errText);
        playUiSound('error', settingsRef.current.soundsEnabled);
        notifyModelOutcome('error', { scopeType: 'agent', scopeId: targetProject.id });
        void dispatchTriggerEvent({
          kind: 'agent_error',
          projectId: targetProject.id,
          projectName: targetProject.name,
          title: `Ошибка агента (${targetProject.policy.toUpperCase()})`,
          summary: errText,
        });
        hadFatalError = true;
        break;
      }

      if (typeof snap.usage?.input_tokens === 'number' && snap.usage.input_tokens > 0) {
        lastObservedInputTokens = snap.usage.input_tokens;
      }

      // Guardrail #0: intra-response repetition / degeneration recovery
      if (repetitionDetected && repetitionRecoveries < 2) {
        repetitionRecoveries += 1;
        const repInfo: RepetitionDetectionResult = repetitionDetected;
        runErrorsAndGuardrails.push(`RepetitionGuard: ${repInfo.reason || 'зацикливание текста'}`);
        appendLog(
          'warn',
          'agent::guard',
          `Автостоп зацикливания текста #${repetitionRecoveries} на шаге ${stepNumber}: ${repInfo.reason || ''}`,
        );
        const recoveryPrompt = buildRepetitionRecoveryPrompt(repInfo.repeatedPhrase);
        if (snap.content.trim()) {
          conversation.push({ role: 'assistant', content: snap.content.trim() });
        }
        conversation.push({ role: 'user', content: recoveryPrompt });
        continue;
      }

      const parsed = extractAgentToolCalls(snap.content);
      const cleanVisible = stripToolCallMarkup(
        parsed.visibleText.trim() || (parsed.toolCalls.length > 0 ? '' : snap.content),
      );

      // Guardrail #1: truncated tool call detection & retry
      if (parsed.hasTruncatedToolCall && parsed.toolCalls.length === 0) {
        truncatedRetries += 1;
        updateMessagesForScope(scopeType, scopeId, (prev) =>
          prev.map((m) =>
            m.id === stepMsgId
              ? {
                  ...m,
                  inContext: false,
                  stepIssueLabel: 'truncated tool call — сохранено для прозрачности',
                  rawContent: snap.content || m.rawContent,
                  thinking: parsed.thinking || m.thinking,
                  content: cleanVisible || 'Вызов инструмента оборвался до закрытия тега `</tool_call>`.',
                }
              : m,
          ),
        );
        appendLog(
          'warn',
          'agent::guard',
          `Сработала защита #${truncatedRetries} (truncated tool call) на шаге ${stepNumber}`,
        );
        if (truncatedRetries <= MAX_TRUNCATED_RETRIES) {
          const triggerText = renderPromptTemplate(
            resolvePromptTemplate(settingsRef.current.promptTemplates, 'truncatedToolRetryPrompt'),
            { attempt: String(truncatedRetries) },
          );
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            appendOrCoalesceSystemEvent(prev, {
              id: `sys-tr-${Date.now()}-${stepIdx}`,
              role: 'user',
              summary: '⚙️ Система: Обнаружен оборванный вызов инструмента — запрошен повторный валидный вызов',
              content: triggerText,
              timestamp: nowIsoTimestamp(),
              kind: 'agent_system',
              tone: 'warning',
              inContext: false,
              temporaryContext: false,
            }),
          );
          conversation.push({ role: 'user', content: triggerText });
          continue;
        }
        break;
      }

      truncatedRetries = 0;

      // Guardrails #2-#6: evaluate stream completeness first, then no-tool responses
      if (parsed.toolCalls.length === 0) {
        const completeness = evaluateStreamCompleteness({
          content: cleanVisible,
          reasoning: parsed.thinking || snap.reasoning,
          finishReason: snap.usage?.finish_reason,
          hasToolCalls: false,
          promptTemplates: settingsRef.current.promptTemplates,
        });

        if (completeness.isIncomplete && streamContinuationRetries < 2 && completeness.nudgePrompt) {
          streamContinuationRetries += 1;
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? {
                    ...m,
                    thinking: parsed.thinking || m.thinking,
                    rawContent: snap.content || m.rawContent,
                    content: cleanVisible,
                    stepIssueLabel: completeness.reason || 'stream truncated',
                  }
                : m,
            ),
          );
          appendLog(
            'warn',
            'agent::stream_resume',
            `Обрыв вывода (${completeness.reason}) на шаге ${stepNumber} — запрашиваю продолжение #${streamContinuationRetries}`,
          );
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            appendOrCoalesceSystemEvent(prev, {
              id: `sys-stream-cont-${Date.now()}-${stepIdx}`,
              role: 'user',
              summary:
                completeness.summary || '⚙️ Система: Обрыв вывода — запрошено продолжение',
              content: completeness.nudgePrompt!,
              timestamp: nowIsoTimestamp(),
              kind: 'agent_system',
              tone: 'warning',
              inContext: false,
              temporaryContext: false,
            }),
          );
          const projAfterEof = projectsRef.current.find((p) => p.id === scopeId) || freshProj;
          const compactedOnEof = await maybeRunAutoCompact(
            projAfterEof,
            refreshedSysPrompt,
            completeness.nudgePrompt,
          );
          if (!compactedOnEof) {
            conversation.push({ role: 'assistant', content: snap.content });
            conversation.push({ role: 'user', content: completeness.nudgePrompt });
          }
          continue;
        }
        streamContinuationRetries = 0;

        const currentProjForGuard =
          projectsRef.current.find((p) => p.id === scopeId) || freshProj;
        if (currentProjForGuard.plan) {
          if (currentProjForGuard.plan.id !== lockedLocalPlanId) {
            lockedLocalPlanId = currentProjForGuard.plan.id;
            lockedLocalPlanScopeId = resolveLocalPlanScopeId(currentProjForGuard.plan);
          } else if (!lockedLocalPlanScopeId) {
            lockedLocalPlanScopeId = resolveLocalPlanScopeId(currentProjForGuard.plan);
          }
        }
        const nudge = evaluateNoToolResponse({
          visibleText: cleanVisible,
          rawContent: snap.content,
          reasoning: parsed.thinking || snap.reasoning,
          policy: currentProjForGuard.policy,
          plan: currentProjForGuard.plan,
          localPlanScopeId: lockedLocalPlanScopeId,
          history: supervisorHistory,
          allowLocalShellTool:
            resolveLocalShellToolMode(settingsRef.current) !== 'off' ||
            Boolean(sandboxStatusRef.current[scopeId]?.running),
          nudgesUsed: consecutiveNoToolNudges,
          maxNudges: 6,
          totalNudgesUsed: totalNoToolNudges,
          maxTotalNudges: isUnlimited ? Number.POSITIVE_INFINITY : 24,
          promptTemplates: settingsRef.current.promptTemplates,
        });

        updateMessagesForScope(scopeType, scopeId, (prev) =>
          prev.map((m) =>
            m.id === stepMsgId
              ? {
                  ...m,
                  thinking: parsed.thinking || m.thinking,
                  rawContent: snap.content || m.rawContent,
                  content: cleanVisible,
                  stepIssueLabel: nudge.shouldContinue
                    ? nudge.issueLabel
                    : nudge.escalatedStop
                      ? nudge.issueLabel || 'пауза супервизора: слишком много шагов без инструментов'
                      : m.stepIssueLabel,
                }
              : m,
          ),
        );

        if (nudge.shouldContinue && nudge.nudgePrompt) {
          consecutiveNoToolNudges += 1;
          totalNoToolNudges += 1;
          runErrorsAndGuardrails.push(`Guardrail(${nudge.guardrail}): ${nudge.issueLabel}`);
          appendLog(
            'warn',
            'agent::supervisor',
            `Супервизор (${nudge.guardrail}) подтолкнул агента на шаге ${stepNumber}`,
          );
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            appendOrCoalesceSystemEvent(prev, {
              id: `sys-nudge-${Date.now()}-${stepIdx}`,
              role: 'user',
              summary:
                nudge.summary || '⚙️ Супервизор: продолжение задачи до полного завершения',
              content: nudge.nudgePrompt!,
              timestamp: nowIsoTimestamp(),
              kind: 'agent_system',
              tone: 'warning',
              inContext: false,
              temporaryContext: false,
            }),
          );
          conversation.push({
            role: 'assistant',
            content:
              nudge.guardrail === 'unparsed_tool_markup'
                ? cleanVisible || '(попытка вызова инструмента в неверной разметке)'
                : snap.content,
          });
          conversation.push({ role: 'user', content: nudge.nudgePrompt });
          continue;
        }

        if (nudge.requestModeSwitch && currentProjForGuard.plan) {
          const progress = summarizePlanProgress(currentProjForGuard.plan);
          const openCount = Math.max(0, progress.total - progress.done - progress.skipped);
          setPlanModeSwitchByProject((prev) => ({
            ...prev,
            [scopeId]: {
              projectId: scopeId,
              planId: currentProjForGuard.plan!.id,
              planTitle: currentProjForGuard.plan!.title,
              openCount,
              blockedCount: progress.blocked,
              reason: nudge.summary,
            },
          }));
          setDismissedPlanSwitchKeys((prev) => {
            if (!(scopeId in prev)) return prev;
            const next = { ...prev };
            delete next[scopeId];
            return next;
          });
          appendLog(
            'info',
            'agent::plan',
            `Планирование остановлено без цикла — предложен переход в Build / Auto (открытых шагов: ${openCount}, блокеров: ${progress.blocked})`,
          );
        }

        if (nudge.escalatedStop) {
          if (!isScopeRunCancelled(scopeType, scopeId, runId) && hasPendingSteering()) {
            if (snap.content.trim()) {
              conversation.push({ role: 'assistant', content: snap.content });
            }
            consumePendingSteering(stepIdx);
            markScopeRun(scopeType, scopeId, 'Учтено новое сообщение — продолжаю…', runId);
            continue;
          }
          setAgentLimitReachedByProject((prev) => ({ ...prev, [scopeId]: true }));
          setAgentPauseReasonByProject((prev) => ({ ...prev, [scopeId]: 'supervisor' }));
          appendLog(
            'warn',
            'agent::supervisor',
            `Пауза супервизора на шаге ${stepNumber}: ${nudge.issueLabel || `подталкиваний без инструментов: ${consecutiveNoToolNudges}/${totalNoToolNudges}`}`,
          );
          showToast('Агент остановлен супервизором — нажмите «Продолжить выполнение» или отправьте уточнение');
          break;
        }

        if (!isScopeRunCancelled(scopeType, scopeId, runId) && hasPendingSteering()) {
          if (snap.content.trim()) {
            conversation.push({ role: 'assistant', content: snap.content });
          }
          consumePendingSteering(stepIdx);
          markScopeRun(scopeType, scopeId, 'Учтено новое сообщение — продолжаю…', runId);
          continue;
        }

        completedCleanly = true;
        lastVisibleAnswer = cleanVisible;
        let finalizedPlanForAutonomous = currentProjForGuard.plan ?? null;
        if (currentProjForGuard.plan) {
          const reconciled = reconcileStaleLeadingInProgressSteps(currentProjForGuard.plan);
          finalizedPlanForAutonomous = reconciled.plan;
          if (reconciled.reconciledIds.length > 0 || reconciled.plan !== currentProjForGuard.plan) {
            setProjects((prev) =>
              prev.map((p) => (p.id === scopeId ? { ...p, plan: reconciled.plan } : p)),
            );
            projectsRef.current = projectsRef.current.map((p) =>
              p.id === scopeId ? { ...p, plan: reconciled.plan } : p,
            );
            if (reconciled.reconciledIds.length > 0) {
              appendLog(
                'info',
                'agent::plan',
                `Автозакрыт зависший стартовый шаг плана (${reconciled.reconciledIds.join(', ')}) после завершения всех остальных шагов`,
              );
            }
          }
        }
        playUiSound('response_done', settingsRef.current.soundsEnabled);
        notifyModelOutcome('result', { scopeType: 'agent', scopeId: freshProj.id });
        dispatchDesktopNotification(
          `mwai · ${freshProj.name}`,
          'Агент завершил задачу',
          settingsRef.current.notificationsEnabled,
        );
        const hasPendingApprovals = currentProjForGuard.approvals.some(
          (a) => a.status === 'pending',
        );
        const endsWithQuestion = /[?？]\s*$/.test(cleanVisible);
        if (!emittedTriggerInRun) {
          void dispatchTriggerEvent({
            kind: 'agent_finished',
            projectId: freshProj.id,
            projectName: freshProj.name,
            title: 'Агент завершил задачу',
            summary: summarizeForTelegramMessage(
              cleanVisible || 'Работа агента завершена без ошибок.',
              380,
            ),
            actionRequired: hasPendingApprovals
              ? 'есть ожидающие подтверждения в mwai.'
              : endsWithQuestion
                ? 'агент задал вопрос — ответьте при необходимости.'
                : '',
            detailsMarkdown: cleanVisible || undefined,
          });
        }
        if (!hasPendingApprovals) {
          const completedScope = finalizedPlanForAutonomous
            ? getLocalPlanScopeProgress(finalizedPlanForAutonomous, lockedLocalPlanScopeId)
            : null;
          const completedStageTitle =
            completedScope &&
            completedScope.openCount === 0 &&
            completedScope.scopePath.length > 0
              ? `${completedScope.scopePath}: ${completedScope.scopeTitle}`
              : undefined;
          scheduleAutonomousPlanContinuation(
            scopeId,
            finalizedPlanForAutonomous,
            completedStageTitle,
          );
        }
        break;
      }

      consecutiveNoToolNudges = 0;
      streamContinuationRetries = 0;

      // Display pending tool cards immediately with full formatted parameters
      const toolCards = parsed.toolCalls.map((tc, tIdx) => ({
        id: `tc-${Date.now()}-${stepIdx}-${tIdx}`,
        toolName: tc.name,
        timestamp: formatFullTime(),
        status: 'running' as const,
        summary: `Выполняется ${tc.name}…`,
        argsPreview: JSON.stringify(tc.args).slice(0, 260),
        argsText: JSON.stringify(tc.args, null, 2),
      }));

      updateMessagesForScope(scopeType, scopeId, (prev) =>
        prev.map((m) =>
          m.id === stepMsgId
            ? {
                ...m,
                thinking: parsed.thinking || m.thinking,
                rawContent: snap.content || m.rawContent,
                content: cleanVisible,
                stepIssueLabel: parsed.hasTruncatedToolCall
                  ? 'последний вызов инструмента оборван — выполненные выше учтены'
                  : m.stepIssueLabel,
                toolCalls: toolCards,
              }
            : m,
        ),
      );

      const observations: string[] = [];
      const completedCards: Array<{ toolName: string; status: string }> = [];
      const stepToolSignatures: string[] = [];
      let stepHadVerification = false;
      let stepHadError = false;
      let stepErrorSig: string | undefined;

      // Parallel prefetch for multiple read-only native tool calls in the same step
      const prefetchedReadOnly = new Map<number, AgentToolExecutionResult>();
      const REMOTE_ONLY_TOOL_NAMES = new Set([
        'remote_repo_list_user_repos',
        'remote_repo_list_files',
        'remote_repo_read_file',
        'remote_repo_search_code',
      ]);
      const REMOTE_OR_GITHUB_TOOL_NAMES = new Set([
        'remote_repo_list_user_repos',
        'remote_repo_list_files',
        'remote_repo_read_file',
        'remote_repo_search_code',
        'github_repo_find',
        'github_repo_create',
        'github_repo_manage',
        'git_ci_status',
        'git_ci_wait',
        'git_ci_rerun_failed',
        'git_push',
      ]);
      if (isTauriRuntime()) {
        const readOnlyIndexes: number[] = [];
        const prefetchProj = projectsRef.current.find((p) => p.id === scopeId) || freshProj;
        const prefetchPerms = normalizeProjectPermissions(
          prefetchProj.permissions,
          prefetchProj.trustedAutoRelease,
        );
        for (let i = 0; i < parsed.toolCalls.length; i++) {
          const tcItem = parsed.toolCalls[i];
          if (isReadOnlyAgentTool(tcItem.name) && tcItem.name !== 'web_search') {
            readOnlyIndexes.push(i);
          }
        }
        if (readOnlyIndexes.length >= 2) {
          await Promise.all(
            readOnlyIndexes.map(async (idx) => {
              const tcItem = parsed.toolCalls[idx];
              if (tcItem.name === 'workspace_list_projects') {
                prefetchedReadOnly.set(
                  idx,
                  executeWorkspaceListProjectsTool({
                    currentProject: prefetchProj,
                    allProjects: projectsRef.current,
                  }),
                );
                return;
              }
              const isRemoteTool = REMOTE_OR_GITHUB_TOOL_NAMES.has(tcItem.name);
              const isRemoteOnlyTool = REMOTE_ONLY_TOOL_NAMES.has(tcItem.name);
              let execTargetProj = prefetchProj;
              let crossReadOnlyEnforced = false;

              if (!isRemoteOnlyTool) {
                const resolvedProj = resolveTargetProjectFromArgs({
                  args: tcItem.args,
                  currentProject: prefetchProj,
                  allProjects: projectsRef.current,
                });
                if (!resolvedProj.targetProject) {
                  prefetchedReadOnly.set(idx, {
                    status: 'error',
                    tool_name: tcItem.name,
                    summary: `Проект не найден`,
                    output: resolvedProj.error ?? 'Целевой проект не найден.',
                  });
                  return;
                }
                const crossEval = evaluateCrossProjectToolAccess({
                  currentProject: prefetchProj,
                  targetProject: resolvedProj.targetProject,
                  toolName: tcItem.name,
                  args: tcItem.args,
                });
                if (!crossEval.allowed) {
                  prefetchedReadOnly.set(idx, {
                    status: 'blocked',
                    tool_name: tcItem.name,
                    summary: 'Заблокировано настройками межпроектного доступа',
                    output: crossEval.reason ?? 'Доступ запрещён.',
                  });
                  return;
                }
                execTargetProj = resolvedProj.targetProject;
                crossReadOnlyEnforced = crossEval.readOnlyEnforced;
              }

              if (isRemoteTool) {
                const explicitRepo =
                  typeof tcItem.args?.repo === 'string' && tcItem.args.repo.trim()
                    ? tcItem.args.repo
                    : undefined;
                const remoteEval = evaluateRemoteRepoAccess({
                  currentProject: prefetchProj,
                  requestedRepo: explicitRepo,
                  toolName: tcItem.name,
                  args: tcItem.args,
                });
                if (!remoteEval.allowed) {
                  prefetchedReadOnly.set(idx, {
                    status: 'blocked',
                    tool_name: tcItem.name,
                    summary: 'Заблокировано настройками доступа к репозиториям',
                    output: remoteEval.reason ?? 'Доступ к репозиторию запрещён.',
                  });
                  return;
                }
                crossReadOnlyEnforced = crossReadOnlyEnforced || remoteEval.readOnlyEnforced;
              }

              const permEval = evaluateAgentToolPermission({
                toolName: tcItem.name,
                args: tcItem.args,
                permissions: prefetchPerms,
                trustedAutoRelease: prefetchProj.trustedAutoRelease,
                policy: prefetchProj.policy,
              });
              if (permEval.decision !== 'allow') {
                // Skip prefetch so main loop handles deny/ask cleanly
                return;
              }

              if (isOfficeReadToolCall(tcItem.name, tcItem.args)) {
                // Handled in main loop by the JS office/PDF document extractor.
                return;
              }
              const cacheKey = `${execTargetProj.id}::${buildToolCallSignature(tcItem.name, tcItem.args)}`;
              if (tcItem.name === 'project_read_file' && readOnlyCache.has(cacheKey)) {
                const cached = readOnlyCache.get(cacheKey)!;
                prefetchedReadOnly.set(idx, {
                  ...cached,
                  summary: `${cached.summary} (кэш текущего прогона)`,
                });
                return;
              }
              try {
                const rawPrefetchRepo =
                  typeof tcItem.args?.repo === 'string' && tcItem.args.repo.trim()
                    ? tcItem.args.repo
                    : execTargetProj.remoteRepo;
                const effectiveArgs =
                  tcItem.name === 'git_ci_status' && rawPrefetchRepo
                    ? { ...tcItem.args, repo: normalizeRemoteRepoInput(rawPrefetchRepo) }
                    : tcItem.args;
                const res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                  projectId: execTargetProj.id,
                  policy: prefetchProj.policy,
                  toolName: tcItem.name,
                  args: effectiveArgs,
                  allowLocalShell: resolveLocalShellToolMode(settingsRef.current) !== 'off',
                  allowRecursiveDirDelete: Boolean(settingsRef.current.allowRecursiveDirDelete),
                  shellApproved: false,
                  trustedAutoRelease: Boolean(execTargetProj.trustedAutoRelease),
                  crossProjectReadOnly: crossReadOnlyEnforced,
                  ...(() => {
                    const g = getProjectGitAuth(execTargetProj);
                    return {
                      gitService: g.gitService,
                      gitServiceUrl: g.gitServiceUrl,
                      gitServiceToken: g.gitServiceToken,
                    };
                  })(),
                });
                if (res) {
                  prefetchedReadOnly.set(idx, res);
                  if (tcItem.name === 'project_read_file' && res.status === 'ok') {
                    readOnlyCache.set(cacheKey, res);
                  }
                }
              } catch (err) {
                prefetchedReadOnly.set(idx, {
                  status: 'error',
                  tool_name: tcItem.name,
                  summary: `Ошибка выполнения ${tcItem.name}`,
                  output: formatError(err, 'unknown error'),
                });
              }
            }),
          );
        }
      }

      const skippedToolNamesForSteering: string[] = [];
      try {
      for (let tIdx = 0; tIdx < parsed.toolCalls.length; tIdx++) {
        if (isScopeRunCancelled(scopeType, scopeId, runId)) {
          stoppedByUser = true;
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? settleRunningToolCallsOnMessage(m, {
                    reason: 'Остановлено пользователем',
                  })
                : m,
            ),
          );
          break;
        }
        if (hasPendingSteering()) {
          const deferredIds = new Set<string>();
          for (let remIdx = tIdx; remIdx < parsed.toolCalls.length; remIdx++) {
            skippedToolNamesForSteering.push(parsed.toolCalls[remIdx].name);
            if (toolCards[remIdx]?.id) deferredIds.add(toolCards[remIdx].id);
          }
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? {
                    ...m,
                    toolCalls: (m.toolCalls || []).map((c) =>
                      deferredIds.has(c.id)
                        ? {
                            ...c,
                            status: 'blocked' as const,
                            summary: 'Отложено: вклинено новое сообщение пользователя',
                          }
                        : c,
                    ),
                  }
                : m,
            ),
          );
          break;
        }
        const tc = parsed.toolCalls[tIdx];
        markScopeRun(scopeType, scopeId, `Выполняется ${tc.name}…`, runId);
        const cardId = toolCards[tIdx].id;
        const tcStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
        stepToolSignatures.push(buildToolCallSignature(tc.name, tc.args));
        if (isVerificationToolCall(tc.name, tc.args)) {
          stepHadVerification = true;
        }

        let execResult: AgentToolExecutionResult;
        const curProj = projectsRef.current.find((p) => p.id === scopeId) || freshProj;

        // 1. Local Plan tools (plan_create, plan_add_step, plan_update_step, plan_split_step, plan_remove_step, plan_add_comment, plan_ask_questions)
        let pauseRunForQuestionnaire = false;
        if (
          tc.name === 'plan_create' ||
          tc.name === 'plan_add_step' ||
          tc.name === 'plan_update_step' ||
          tc.name === 'plan_split_step' ||
          tc.name === 'plan_remove_step' ||
          tc.name === 'plan_add_comment' ||
          tc.name === 'plan_ask_questions'
        ) {
          const lastUserMsgId = [...curProj.messages]
            .reverse()
            .find((m) => m.role === 'user' && !m.isSystemTrigger)?.id;
          const planOutcome = applyPlanAgentToolCall(
            curProj.plan,
            tc.name,
            tc.args,
            stepNumber,
            curProj.policy,
            lastUserMsgId,
          );
          if (planOutcome.nextPlan) {
            const nextPlan = planOutcome.nextPlan;
            const archivedPrev = planOutcome.archivedPlan;
            const applyPlanPatch = (p: ProjectSession): ProjectSession =>
              p.id === scopeId
                ? {
                    ...p,
                    plan: nextPlan,
                    ...(archivedPrev
                      ? {
                          planHistory: archivePlanIntoHistory(
                            p.planHistory,
                            archivedPrev,
                            archivedPrev.archiveReason ?? 'replaced',
                          ),
                        }
                      : {}),
                  }
                : p;
            projectsRef.current = projectsRef.current.map(applyPlanPatch);
            setProjects((prev) => prev.map(applyPlanPatch));
            if (archivedPrev || nextPlan.id !== lockedLocalPlanId) {
              lockedLocalPlanId = nextPlan.id;
              lockedLocalPlanScopeId = resolveLocalPlanScopeId(nextPlan);
            } else if (tc.name === 'plan_create' && typeof tc.args.parent_step_id === 'string') {
              const nestedBranchId = resolvePlanBranchIdFromRef(nextPlan, tc.args.parent_step_id);
              if (nestedBranchId) {
                lockedLocalPlanScopeId = nestedBranchId;
              }
            } else if (tc.name === 'plan_split_step' && typeof tc.args.step_id === 'string') {
              const splitBranchId = resolvePlanBranchIdFromRef(nextPlan, tc.args.step_id);
              if (splitBranchId) {
                lockedLocalPlanScopeId = splitBranchId;
              }
            } else if (!lockedLocalPlanScopeId) {
              lockedLocalPlanScopeId = resolveLocalPlanScopeId(nextPlan);
            }
            if (planOutcome.pauseForQuestionnaire && nextPlan.questionnaire) {
              const q = nextPlan.questionnaire;
              pauseRunForQuestionnaire = true;
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId
                    ? {
                        ...m,
                        planQuestionnaireCard: {
                          questionnaireId: q.id,
                          title: q.title,
                          questionCount: q.questions.length,
                          status: 'pending',
                        },
                      }
                    : m,
                ),
              );
              appendLog(
                'info',
                'agent::plan',
                `Агент подготовил пошаговый опросник (${q.questions.length} вопр.) — ожидание ответов пользователя`,
              );
              showToast(`Уточняющие вопросы открыты в панели «План» (${q.questions.length})`);
            }
          }
          execResult = {
            status: planOutcome.status,
            tool_name: tc.name,
            summary: planOutcome.summary,
            output: planOutcome.output,
          };
        }
        // 2. Local Self-Learning Memory tools (memory_learn_global, memory_learn_project)
        else if (tc.name === 'memory_learn_global' || tc.name === 'memory_learn_project') {
          if (!(settingsRef.current.autoSelfLearn ?? true)) {
            execResult = {
              status: 'blocked',
              tool_name: tc.name,
              summary: 'Авто-самообучение отключено пользователем',
              output: 'Опция «Авто-самообучение» выключена в настройках.',
            };
          } else {
            const ruleContent = String(tc.args.rule ?? tc.args.content ?? tc.args.text ?? '').trim();
            const rawCat = String(tc.args.category ?? 'workflow').trim() as SelfLearningCategory;
            const validCats: SelfLearningCategory[] = [
              'workflow',
              'build',
              'git',
              'tools',
              'style',
            ];
            const category = validCats.includes(rawCat) ? rawCat : 'workflow';
            const scope: SelfLearningScope =
              tc.name === 'memory_learn_global' ? 'global' : 'project';
            if (!ruleContent) {
              execResult = {
                status: 'error',
                tool_name: tc.name,
                summary: 'Пустое правило самообучения',
                output: 'Передайте непустое поле rule.',
              };
            } else {
              const res = upsertSelfLearningRule(selfLearningRulesRef.current, {
                scope,
                projectId: scope === 'project' ? scopeId : undefined,
                category,
                ruleText: ruleContent,
                source: 'auto',
              });
              selfLearningRulesRef.current = res.rules;
              setSelfLearningRules(res.rules);
              execResult = {
                status: 'ok',
                tool_name: tc.name,
                summary:
                  res.deduplicated
                    ? `Обновлено правило (${scope})`
                    : `Запомнено правило (${scope})`,
                output: `Правило сохранено в области ${scope} [${category}]: ${ruleContent}`,
              };
            }
          }
        }
        // 2.2 Per-MCP structured rules learning (mcp_rule_upsert, mcp_rule_delete)
        else if (tc.name === 'mcp_rule_upsert' || tc.name === 'mcp_rule_delete') {
          execResult = executeMcpRuleToolCall(tc.name, tc.args ?? {});
        }
        // 2.3 Lossless inspection & deterministic extraction over buffered large tool/MCP outputs
        else if (tc.name === 'tool_output_query') {
          execResult = executeToolOutputQuery(scopeOutputBuffer, tc.args ?? {});
        }
        // 2.5 Cross-project workspace listing
        else if (tc.name === 'workspace_list_projects') {
          execResult = executeWorkspaceListProjectsTool({
            currentProject: curProj,
            allProjects: projectsRef.current,
          });
        }
        // 3. Shell tool guarded by ShellGuard, cross-access & per-project permissions
        else if (tc.name === 'project_run_command') {
          const resolvedShellProj = resolveTargetProjectFromArgs({
            args: tc.args,
            currentProject: curProj,
            allProjects: projectsRef.current,
          });
          if (!resolvedShellProj.targetProject) {
            execResult = {
              status: 'error',
              tool_name: tc.name,
              summary: 'Целевой проект не найден',
              output: resolvedShellProj.error ?? 'Проект не найден.',
            };
          } else {
            const shellTargetProj = resolvedShellProj.targetProject;
            const crossShellEval = evaluateCrossProjectToolAccess({
              currentProject: curProj,
              targetProject: shellTargetProj,
              toolName: tc.name,
              args: tc.args,
            });
            if (!crossShellEval.allowed) {
              execResult = {
                status: 'blocked',
                tool_name: tc.name,
                summary: 'Команда в другом проекте заблокирована',
                output: crossShellEval.reason ?? 'Доступ к выполнению команд в другом проекте запрещён.',
              };
            } else {
              const rawCmd = String(tc.args.command ?? tc.args.cmd ?? tc.args.script ?? '');
              const targetPerms = normalizeProjectPermissions(
                shellTargetProj.permissions,
                shellTargetProj.trustedAutoRelease,
              );
              const configuredShellMode = resolveLocalShellToolMode(settingsRef.current);
              const sandboxRunning = Boolean(sandboxStatusRef.current[shellTargetProj.id]?.running);
              const effectiveShellMode =
                sandboxRunning && configuredShellMode === 'off' ? 'auto' : configuredShellMode;
              const assessment = assessShellCommand(rawCmd, {
                policy: curProj.policy,
                allowLocalShellTool: effectiveShellMode !== 'off',
                localShellToolMode: effectiveShellMode,
                source: 'agent',
                permissions: targetPerms,
              });
              if (assessment.decision === 'block') {
                execResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: assessment.title,
                  output: assessment.workaroundHint
                    ? `${assessment.reason}\n${assessment.workaroundHint}`
                    : assessment.reason,
                };
              } else if (assessment.decision === 'approval') {
                const apprId = `appr-${Date.now()}-${tIdx}`;
                const targetSuffix = resolvedShellProj.isCrossProject
                  ? ` [${shellTargetProj.name}]`
                  : '';
                setProjects((prev) =>
                  prev.map((p) =>
                    p.id === curProj.id
                      ? {
                          ...p,
                          approvals: [
                            ...p.approvals,
                            {
                              id: apprId,
                              title: `${assessment.title}${targetSuffix}`,
                              command: assessment.normalizedCommand,
                              reason: assessment.reason,
                              severity: assessment.severity,
                              status: 'pending',
                              toolCall: resolvedShellProj.isCrossProject
                                ? {
                                    name: tc.name,
                                    args: { ...tc.args, project_id: shellTargetProj.id },
                                  }
                                : undefined,
                            },
                          ],
                        }
                      : p,
                  ),
                );
                execResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: `Ожидается подтверждение пользователя (${assessment.title}${targetSuffix})`,
                  output: `Команда \`${assessment.normalizedCommand}\` отправлена в баннер подтверждения. Дождитесь одобрения пользователя или предложите ручной скрипт.`,
                };
                playUiSound('approval_needed', settingsRef.current.soundsEnabled);
                dispatchDesktopNotification(
                  `mwai · Требуется подтверждение`,
                  assessment.normalizedCommand,
                  settingsRef.current.notificationsEnabled,
                );
                void dispatchTriggerEvent({
                  kind: 'agent_approval_needed',
                  projectId: curProj.id,
                  projectName: curProj.name,
                  title: assessment.title,
                  summary: `Команда ожидает подтверждения: ${assessment.normalizedCommand}\n${assessment.reason}`,
                });
              } else {
                try {
                  const res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                    projectId: shellTargetProj.id,
                    policy: curProj.policy,
                    toolName: tc.name,
                    args: tc.args,
                    allowLocalShell: true,
                    allowRecursiveDirDelete: Boolean(settingsRef.current.allowRecursiveDirDelete),
                    shellApproved: true,
                    trustedAutoRelease:
                      Boolean(shellTargetProj.trustedAutoRelease) ||
                      targetPerms.githubWrite === 'allow',
                    crossProjectReadOnly: crossShellEval.readOnlyEnforced,
                    ...(() => {
                      const g = getProjectGitAuth(shellTargetProj);
                      return {
                        gitService: g.gitService,
                        gitServiceUrl: g.gitServiceUrl,
                        gitServiceToken: g.gitServiceToken,
                      };
                    })(),
                  });
                  execResult = res || {
                    status: 'error',
                    tool_name: tc.name,
                    summary: 'Пустой ответ от диспетчера инструментов',
                    output: '',
                  };
                  if (execResult.status === 'ok' && isPushShellCommand(rawCmd)) {
                    recordRecentGitPush(shellTargetProj.id);
                  }
                } catch (err) {
                  execResult = {
                    status: 'error',
                    tool_name: tc.name,
                    summary: `Ошибка выполнения ${tc.name}`,
                    output: formatError(err, 'unknown error'),
                  };
                }
              }
            }
          }
        }
        // 3a. User custom slash commands (either always-on tool or shell-equivalent with approval)
        else if (tc.name === 'project_run_slash_command') {
          const resolvedSlashProj = resolveTargetProjectFromArgs({
            args: tc.args,
            currentProject: curProj,
            allProjects: projectsRef.current,
          });
          if (!resolvedSlashProj.targetProject) {
            execResult = {
              status: 'error',
              tool_name: tc.name,
              summary: 'Целевой проект не найден',
              output: resolvedSlashProj.error ?? 'Проект не найден.',
            };
          } else {
            const slashTargetProj = resolvedSlashProj.targetProject;
            const crossSlashEval = evaluateCrossProjectToolAccess({
              currentProject: curProj,
              targetProject: slashTargetProj,
              toolName: 'project_run_command',
              args: tc.args,
            });
            const targetPerms = normalizeProjectPermissions(
              slashTargetProj.permissions,
              slashTargetProj.trustedAutoRelease,
            );
            const configuredShellMode = resolveLocalShellToolMode(settingsRef.current);
            const sandboxRunning = Boolean(sandboxStatusRef.current[slashTargetProj.id]?.running);
            const effectiveShellMode =
              sandboxRunning && configuredShellMode === 'off' ? 'auto' : configuredShellMode;
            const rawSlashCmd = String(tc.args.command ?? tc.args.name ?? '');
            const rawSlashArgs = String(tc.args.args ?? tc.args.arguments ?? '');
            const slashEval = evaluateAgentSlashCommand({
              rawCommand: rawSlashCmd,
              rawArgs: rawSlashArgs,
              commands: slashCommandsRef.current,
              policy: curProj.policy,
              localShellToolMode: effectiveShellMode,
              permissions: targetPerms,
              readOnlyCrossProject: !crossSlashEval.allowed || crossSlashEval.readOnlyEnforced,
            });

            if (slashEval.decision === 'allow_prompt') {
              execResult = {
                status: 'ok',
                tool_name: tc.name,
                summary: `Шаблон команды ${slashEval.command}`,
                output: slashEval.prompt,
              };
            } else if (slashEval.decision === 'block') {
              execResult = {
                status: 'blocked',
                tool_name: tc.name,
                summary: slashEval.title,
                output: slashEval.workaroundHint
                  ? `${slashEval.reason}\n${slashEval.workaroundHint}`
                  : slashEval.reason,
              };
            } else if (slashEval.decision === 'approval') {
              const apprId = `appr-${Date.now()}-${tIdx}`;
              const targetSuffix = resolvedSlashProj.isCrossProject
                ? ` [${slashTargetProj.name}]`
                : '';
              setProjects((prev) =>
                prev.map((p) =>
                  p.id === curProj.id
                    ? {
                        ...p,
                        approvals: [
                          ...p.approvals,
                          {
                            id: apprId,
                            title: `${slashEval.title}${targetSuffix}`,
                            command: slashEval.script,
                            reason: slashEval.reason,
                            severity: slashEval.severity,
                            status: 'pending',
                            toolCall: {
                              name: 'project_run_command',
                              args: resolvedSlashProj.isCrossProject
                                ? { command: slashEval.script, project_id: slashTargetProj.id }
                                : { command: slashEval.script },
                            },
                          },
                        ],
                      }
                    : p,
                ),
              );
              execResult = {
                status: 'blocked',
                tool_name: tc.name,
                summary: `Ожидается подтверждение пользователя (${slashEval.command}${targetSuffix})`,
                output: `Команда ${slashEval.command} (\`${slashEval.script}\`) отправлена в баннер подтверждения. Дождитесь одобрения пользователя.`,
              };
              playUiSound('approval_needed', settingsRef.current.soundsEnabled);
              dispatchDesktopNotification(
                'mwai · Требуется подтверждение',
                `${slashEval.command}: ${slashEval.script}`,
                settingsRef.current.notificationsEnabled,
              );
              void dispatchTriggerEvent({
                kind: 'agent_approval_needed',
                projectId: curProj.id,
                projectName: curProj.name,
                title: slashEval.title,
                summary: `Команда ожидает подтверждения: ${slashEval.command} → ${slashEval.script}\n${slashEval.reason}`,
              });
            } else {
              try {
                const res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                  projectId: slashTargetProj.id,
                  policy: curProj.policy,
                  toolName: 'project_run_command',
                  args: { command: slashEval.script },
                  allowLocalShell: true,
                  allowRecursiveDirDelete: Boolean(settingsRef.current.allowRecursiveDirDelete),
                  shellApproved: true,
                  trustedAutoRelease:
                    Boolean(slashTargetProj.trustedAutoRelease) ||
                    targetPerms.githubWrite === 'allow',
                  crossProjectReadOnly: crossSlashEval.readOnlyEnforced,
                  ...(() => {
                    const g = getProjectGitAuth(slashTargetProj);
                    return {
                      gitService: g.gitService,
                      gitServiceUrl: g.gitServiceUrl,
                      gitServiceToken: g.gitServiceToken,
                    };
                  })(),
                });
                execResult = res
                  ? {
                      ...res,
                      tool_name: tc.name,
                      summary: `${slashEval.command}: ${res.summary}`,
                    }
                  : {
                      status: 'error',
                      tool_name: tc.name,
                      summary: `Пустой ответ при выполнении ${slashEval.command}`,
                      output: '',
                    };
                if (execResult.status === 'ok' && isPushShellCommand(slashEval.script)) {
                  recordRecentGitPush(slashTargetProj.id);
                }
              } catch (err) {
                execResult = {
                  status: 'error',
                  tool_name: tc.name,
                  summary: `Ошибка выполнения ${slashEval.command}`,
                  output: formatError(err, 'unknown error'),
                };
              }
            }
          }
        }
        // 3b. Watch Knowledge Digest & Trigger tools
        else if (tc.name === 'watch_update_digest') {
          const slug = sanitizeProjectSlug(curProj.name || curProj.id);
          const relFile =
            typeof tc.args?.filename === 'string' && tc.args.filename.trim()
              ? tc.args.filename.trim()
              : 'OVERVIEW.md';
          const docContent =
            typeof tc.args?.content === 'string' && tc.args.content.trim()
              ? tc.args.content
              : renderWatchDigestMarkdown({
                  template: settingsRef.current.watchDigestTemplate,
                  project: curProj,
                  overview:
                    typeof tc.args?.summary === 'string' ? tc.args.summary : undefined,
                });
          saveKnowledgeDocLocalMirror(slug, relFile, docContent);
          let savedPath = `${settingsRef.current.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER}/${slug}/${relFile}`;
          if (isTauriRuntime()) {
            try {
              const resPath = await invokeBackend<string>('save_project_knowledge_doc', {
                baseFolder:
                  settingsRef.current.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER,
                projectSlug: slug,
                relativeFile: relFile,
                content: docContent,
              });
              if (resPath) savedPath = resPath;
            } catch {
              // Keep local mirror
            }
          }
          setProjects((prev) =>
            prev.map((p) =>
              p.id === curProj.id
                ? {
                    ...p,
                    watchState: {
                      ...(p.watchState ?? createDefaultWatchState()),
                      lastDigestPath: savedPath,
                      lastDigestAt: new Date().toISOString(),
                      lastSummary:
                        typeof tc.args?.summary === 'string' && tc.args.summary.trim()
                          ? tc.args.summary.trim()
                          : `Обновлён файл сводки ${relFile}`,
                    },
                  }
                : p,
            ),
          );
          execResult = {
            status: 'ok',
            tool_name: tc.name,
            summary: `Сводка Watch сохранена: ${relFile}`,
            output: `Файл сохранён: ${savedPath} (${docContent.length} символов).`,
          };
        } else if (tc.name === 'watch_emit_trigger') {
          const title =
            typeof tc.args?.title === 'string' && tc.args.title.trim()
              ? tc.args.title.trim()
              : 'Событие наблюдения Watch';
          const summary =
            typeof tc.args?.summary === 'string' && tc.args.summary.trim()
              ? tc.args.summary.trim()
              : 'Агент слежения зафиксировал важное событие.';
          const detailsMd =
            typeof tc.args?.details_md === 'string' ? tc.args.details_md : undefined;
          const kind =
            tc.args?.kind === 'ci_failed'
              ? 'ci_failed'
              : tc.args?.kind === 'ci_passed'
                ? 'ci_passed'
                : 'watch_alert';
          emittedTriggerInRun = true;
          await dispatchTriggerEvent({
            kind,
            projectId: curProj.id,
            projectName: curProj.name,
            title,
            summary,
            detailsMarkdown: detailsMd,
          });
          execResult = {
            status: 'ok',
            tool_name: tc.name,
            summary: `Триггер ${kind} отправлен: ${title}`,
            output: summary,
          };
        }
        // 4. MCP & Native Rust Project/Git/Remote-Repo tools
        else {
          const mcpParsed = parseMcpAgentToolName(
            tc.name,
            mcpServersRef.current.filter((s) => s.enabled).map((s) => s.id),
          );
          if (mcpParsed) {
            const { cleanArgs, extractSpec } = splitMwaiExtractArg(tc.args);
            try {
              const mcpRes = await invokeBackend<McpCallResult>('call_mcp_tool', {
                serverId: mcpParsed.serverId,
                toolName: mcpParsed.mcpToolName,
                arguments: cleanArgs,
              });
              if (mcpRes && mcpRes.ok && !mcpRes.is_error && extractSpec) {
                const rawEntry = scopeOutputBuffer.store({
                  toolName: tc.name,
                  summary: `MCP ${mcpParsed.mcpToolName} выполнен`,
                  rawOutput: mcpRes.output,
                });
                const extracted = executeToolOutputQuery(scopeOutputBuffer, {
                  ...extractSpec,
                  output_id: rawEntry.id,
                });
                execResult = {
                  status: extracted.status,
                  tool_name: tc.name,
                  summary: `MCP ${mcpParsed.mcpToolName} → ${extracted.summary} [полный ответ: ${rawEntry.id}]`,
                  output: `[Полный ответ MCP сохранён в буфере как ${rawEntry.id} (${rawEntry.charCount.toLocaleString('ru-RU')} симв., ${rawEntry.lineCount} строк); для доп. выборок используй tool_output_query]\n\n${extracted.output}`,
                };
              } else {
                execResult = mcpRes
                  ? {
                      status: mcpRes.ok && !mcpRes.is_error ? 'ok' : 'error',
                      tool_name: tc.name,
                      summary: mcpRes.ok
                        ? `MCP ${mcpParsed.mcpToolName} выполнен`
                        : `Ошибка MCP ${mcpParsed.mcpToolName}`,
                      output: mcpRes.output,
                    }
                  : {
                      status: 'error',
                      tool_name: tc.name,
                      summary: 'Пустой ответ MCP-сервера',
                      output: '',
                    };
              }
            } catch (err) {
              execResult = {
                status: 'error',
                tool_name: tc.name,
                summary: `Ошибка MCP ${mcpParsed.mcpToolName}`,
                output: formatError(err, 'unknown MCP error'),
              };
            }
            const mcpList = runMcpOutcomesByServer.get(mcpParsed.serverId) ?? [];
            mcpList.push(
              `${mcpParsed.mcpToolName}(${JSON.stringify(cleanArgs ?? {}).slice(0, 140)}) -> ${execResult.status}: ${execResult.summary} | ${execResult.output.slice(0, 220)}`,
            );
            runMcpOutcomesByServer.set(mcpParsed.serverId, mcpList);
          } else {
            const isRemoteOnlyTool = REMOTE_ONLY_TOOL_NAMES.has(tc.name);
            const isRemoteOrGithubTool = REMOTE_OR_GITHUB_TOOL_NAMES.has(tc.name);
            let execTargetProj = curProj;
            let resolvedIsCrossProject = false;
            let crossReadOnlyEnforced =
              curProj.policy === 'plan' || curProj.policy === 'watch';

            let earlyBlockedResult: AgentToolExecutionResult | null = null;
            if (!isRemoteOnlyTool) {
              const resolvedProj = resolveTargetProjectFromArgs({
                args: tc.args,
                currentProject: curProj,
                allProjects: projectsRef.current,
              });
              if (!resolvedProj.targetProject) {
                earlyBlockedResult = {
                  status: 'error',
                  tool_name: tc.name,
                  summary: 'Целевой проект не найден',
                  output: resolvedProj.error ?? 'Указанный проект не найден.',
                };
              } else {
                const crossEval = evaluateCrossProjectToolAccess({
                  currentProject: curProj,
                  targetProject: resolvedProj.targetProject,
                  toolName: tc.name,
                  args: tc.args,
                });
                if (!crossEval.allowed) {
                  earlyBlockedResult = {
                    status: 'blocked',
                    tool_name: tc.name,
                    summary: 'Заблокировано настройками межпроектного доступа',
                    output: crossEval.reason ?? 'Доступ к другому проекту запрещён.',
                  };
                } else {
                  execTargetProj = resolvedProj.targetProject;
                  resolvedIsCrossProject = resolvedProj.isCrossProject;
                  crossReadOnlyEnforced = crossEval.readOnlyEnforced;
                }
              }
            }

            if (!earlyBlockedResult && isRemoteOrGithubTool) {
              const explicitRepo =
                typeof tc.args?.repo === 'string' && tc.args.repo.trim()
                  ? tc.args.repo
                  : tc.name === 'github_repo_create' && typeof tc.args?.name === 'string' && tc.args.name.includes('/')
                    ? tc.args.name
                    : undefined;
              const remoteEval = evaluateRemoteRepoAccess({
                currentProject: curProj,
                requestedRepo: explicitRepo,
                toolName: tc.name,
                args: tc.args,
              });
              if (!remoteEval.allowed) {
                earlyBlockedResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: 'Заблокировано настройками доступа к репозиториям',
                  output: remoteEval.reason ?? 'Доступ к стороннему репозиторию запрещён.',
                };
              } else {
                crossReadOnlyEnforced = crossReadOnlyEnforced || remoteEval.readOnlyEnforced;
              }
            }

            if (earlyBlockedResult) {
              execResult = earlyBlockedResult;
            } else {
              const projectPerms = normalizeProjectPermissions(
                resolvedIsCrossProject ? execTargetProj.permissions : curProj.permissions,
                resolvedIsCrossProject ? execTargetProj.trustedAutoRelease : curProj.trustedAutoRelease,
              );
              const rawExecRepo =
                typeof tc.args?.repo === 'string' && tc.args.repo.trim()
                  ? tc.args.repo
                  : execTargetProj.remoteRepo;
              const defaultSepGitBase = settingsRef.current.defaultSeparateGitDir?.trim();
              const shouldUseDefaultSeparateGit =
                tc.name === 'git_init' &&
                settingsRef.current.defaultGitStorageMode === 'separate_dir' &&
                Boolean(defaultSepGitBase) &&
                !String(tc.args?.separate_git_dir ?? tc.args?.separateGitDir ?? '').trim();
              const autoSepGitDir = shouldUseDefaultSeparateGit && defaultSepGitBase
                ? joinProjectPath(
                    defaultSepGitBase,
                    `${execTargetProj.name.trim().replace(/[^a-zA-Z0-9._-]+/g, '-') || execTargetProj.id}.git`,
                  )
                : null;
              const effectiveArgs =
                (tc.name === 'git_ci_status' ||
                  tc.name === 'git_ci_wait' ||
                  tc.name === 'git_ci_rerun_failed' ||
                  tc.name === 'github_repo_manage') &&
                rawExecRepo
                  ? { ...tc.args, repo: normalizeRemoteRepoInput(rawExecRepo) }
                  : tc.name === 'github_repo_find' &&
                      !tc.args?.name &&
                      !tc.args?.repo &&
                      !tc.args?.project_name
                    ? { ...tc.args, name: execTargetProj.remoteRepo || execTargetProj.name }
                    : autoSepGitDir
                      ? { ...tc.args, separate_git_dir: autoSepGitDir }
                      : tc.args;

              const permEval = evaluateAgentToolPermission({
                toolName: tc.name,
                args: effectiveArgs,
                permissions: projectPerms,
                trustedAutoRelease: execTargetProj.trustedAutoRelease,
                watchAutoRerunTransientCi:
                  !resolvedIsCrossProject && Boolean(curProj.watchConfig?.autoRerunTransientCiFailures),
                policy: curProj.policy,
              });
              if (permEval.decision === 'deny') {
                execResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: permEval.title,
                  output: permEval.workaroundHint
                    ? `${permEval.reason}\n${permEval.workaroundHint}`
                    : permEval.reason,
                };
              } else if (permEval.decision === 'ask') {
                const apprId = `appr-tool-${Date.now()}-${tIdx}`;
                const displayCmd = `${tc.name} ${JSON.stringify(effectiveArgs).slice(0, 140)}`;
                const storedArgs =
                  resolvedIsCrossProject && !effectiveArgs?.project_id
                    ? { ...effectiveArgs, project_id: execTargetProj.id }
                    : effectiveArgs;
                setProjects((prev) =>
                  prev.map((p) =>
                    p.id === curProj.id
                      ? {
                          ...p,
                          approvals: [
                            ...p.approvals,
                            {
                              id: apprId,
                              title: resolvedIsCrossProject
                                ? `${permEval.title} [${execTargetProj.name}]`
                                : permEval.title,
                              command: displayCmd,
                              reason: permEval.reason,
                              severity: permEval.severity,
                              status: 'pending',
                              toolCall: {
                                name: tc.name,
                                args: storedArgs,
                              },
                            },
                          ],
                        }
                      : p,
                  ),
                );
                execResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: `Ожидается подтверждение пользователя (${permEval.title})`,
                  output: `Инструмент \`${tc.name}\` отправлен в баннер подтверждения. Дождитесь одобрения пользователя.`,
                };
                playUiSound('approval_needed', settingsRef.current.soundsEnabled);
                dispatchDesktopNotification(
                  `mwai · Требуется подтверждение`,
                  `${permEval.title}: ${tc.name}`,
                  settingsRef.current.notificationsEnabled,
                );
                void dispatchTriggerEvent({
                  kind: 'agent_approval_needed',
                  projectId: curProj.id,
                  projectName: curProj.name,
                  title: permEval.title,
                  summary: `Инструмент ${tc.name} ожидает подтверждения.\n${permEval.reason}`,
                });
              } else {
                const cacheKey = `${execTargetProj.id}::${buildToolCallSignature(tc.name, effectiveArgs)}`;
                const prefetched = prefetchedReadOnly.get(tIdx);
                const officeToolsOn = settingsRef.current.officeDocumentToolsEnabled !== false;
                if (prefetched) {
                  execResult = prefetched;
                } else if (
                  (tc.name === 'project_read_file' || tc.name === 'project_read_document') &&
                  readOnlyCache.has(cacheKey)
                ) {
                  const cached = readOnlyCache.get(cacheKey)!;
                  execResult = {
                    ...cached,
                    summary: `${cached.summary} (кэш текущего прогона)`,
                  };
                } else if (officeToolsOn && isOfficeReadToolCall(tc.name, effectiveArgs)) {
                  const rawHint = String(
                    effectiveArgs?.path ?? effectiveArgs?.file_name ?? effectiveArgs?.fileName ?? effectiveArgs?.file ?? '',
                  ).trim();
                  const latestProj = projectsRef.current.find((p) => p.id === curProj.id) ?? curProj;
                  const attachedReadable = findChatReadableAttachment(latestProj.messages, {
                    fileName: rawHint || undefined,
                  });
                  const resolvedReadPath = rawHint || attachedReadable?.name || '';
                  execResult = await executeOfficeReadDocumentTool({
                    toolName: tc.name,
                    args: {
                      ...effectiveArgs,
                      ...(resolvedReadPath ? { path: resolvedReadPath } : {}),
                    },
                    readBinaryBase64: async (relPath) => {
                      if (isTauriRuntime()) {
                        const bin = await invokeBackend<{ data_base64: string; size_bytes: number }>(
                          'read_project_binary_file',
                          {
                            projectId: execTargetProj.id,
                            relativePath: relPath,
                          },
                        ).catch(() => null);
                        if (bin?.data_base64) {
                          return { base64: bin.data_base64, sizeBytes: bin.size_bytes };
                        }
                      }
                      const attMatch =
                        findChatReadableAttachment(latestProj.messages, { fileName: relPath }) ||
                        attachedReadable;
                      if (attMatch) {
                        const b64 = await readAttachmentBase64Fresh(attMatch, scopeType, scopeId);
                        if (b64) {
                          return { base64: b64, sizeBytes: attMatch.sizeBytes };
                        }
                      }
                      return null;
                    },
                  });
                  if (execResult.status === 'ok') {
                    readOnlyCache.set(cacheKey, execResult);
                  }
                } else if (tc.name === 'reference_list_files' || tc.name === 'reference_read_file') {
                  const refFolders = curProj.referenceFolders ?? [];
                  if (refFolders.length === 0) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: 'Справочные папки не настроены',
                      output:
                        'У проекта не добавлены справочные папки (только чтение). Пользователь может добавить их в Настройках проекта → Справочные папки.',
                    };
                  } else if (!isTauriRuntime()) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: 'Чтение справочных папок доступно на ПК (Tauri)',
                      output: 'Справочные папки на диске доступны только в десктопном приложении mwai.',
                    };
                  } else {
                    const folderArg = effectiveArgs?.folder ?? effectiveArgs?.folder_index ?? effectiveArgs?.folder_path;
                    let resolvedFolder: string | undefined;
                    if (typeof folderArg === 'number' && Number.isFinite(folderArg)) {
                      resolvedFolder = refFolders[Math.trunc(folderArg) - 1];
                    } else if (typeof folderArg === 'string' && folderArg.trim()) {
                      const trimmed = folderArg.trim();
                      const asNum = Number(trimmed);
                      if (Number.isInteger(asNum) && asNum >= 1 && asNum <= refFolders.length) {
                        resolvedFolder = refFolders[asNum - 1];
                      } else {
                        resolvedFolder =
                          refFolders.find((f) => f.toLowerCase() === trimmed.toLowerCase()) ||
                          refFolders.find((f) => f.toLowerCase().endsWith(trimmed.toLowerCase()));
                      }
                    } else {
                      resolvedFolder = refFolders[0];
                    }
                    if (!resolvedFolder) {
                      execResult = {
                        status: 'error',
                        tool_name: tc.name,
                        summary: 'Справочная папка не найдена в списке разрешённых',
                        output: `Укажите параметр "folder" из подключённых справочных папок (1..${refFolders.length}):\n${refFolders.map((f, i) => `${i + 1}. ${f}`).join('\n')}`,
                      };
                    } else if (tc.name === 'reference_list_files') {
                      try {
                        const subpath =
                          typeof effectiveArgs?.subpath === 'string' && effectiveArgs.subpath.trim()
                            ? effectiveArgs.subpath.trim()
                            : null;
                        const entries = await invokeBackend<
                          Array<{ path: string; name: string; kind: string; size_bytes: number }>
                        >(
                          'list_reference_folder_files',
                          { folderPath: resolvedFolder, subpath },
                        );
                        const list = entries ?? [];
                        const lines = list
                          .slice(0, 200)
                          .map(
                            (e) =>
                              `${e.kind === 'dir' ? '[dir]' : '[file]'} ${e.path}${e.kind === 'dir' ? '' : ` (${formatAttachmentSize(e.size_bytes)})`}`,
                          );
                        execResult = {
                          status: 'ok',
                          tool_name: tc.name,
                          summary: `Справочная папка: ${list.length} элементов`,
                          output: `Справочная папка (только чтение): ${resolvedFolder}${subpath ? ` / ${subpath}` : ''}\nНайдено: ${list.length}\n\n${lines.join('\n') || '(пусто)'}`,
                        };
                        readOnlyCache.set(cacheKey, execResult);
                      } catch (err) {
                        execResult = {
                          status: 'error',
                          tool_name: tc.name,
                          summary: 'Ошибка чтения списка справочной папки',
                          output: formatError(err, 'Не удалось прочитать справочную папку'),
                        };
                      }
                    } else {
                      const relPath = String(effectiveArgs?.path ?? effectiveArgs?.relative_path ?? '').trim();
                      if (!relPath) {
                        execResult = {
                          status: 'error',
                          tool_name: tc.name,
                          summary: 'Не указан путь к файлу в справочной папке',
                          output: 'Передайте параметр "path" (относительный путь внутри справочной папки).',
                        };
                      } else {
                        try {
                          const payload = await invokeBackend<PickedAttachmentFilePayload>(
                            'read_reference_folder_file',
                            { folderPath: resolvedFolder, relativePath: relPath },
                          );
                          if (!payload?.data_base64) {
                            throw new Error('Пустой ответ при чтении файла');
                          }
                          if (isRichOfficeDocumentPath(relPath)) {
                            const bytes = base64ToBytes(payload.data_base64);
                            const extracted = await extractDocumentContent(bytes, payload.name || relPath, {
                              pages: typeof effectiveArgs?.pages === 'string' ? effectiveArgs.pages : undefined,
                              sheet: typeof effectiveArgs?.sheet === 'string' ? effectiveArgs.sheet : undefined,
                              maxChars:
                                typeof effectiveArgs?.max_chars === 'number' && Number.isFinite(effectiveArgs.max_chars)
                                  ? effectiveArgs.max_chars
                                  : 24_000,
                              includeStructure: Boolean(
                                effectiveArgs?.include_structure ?? effectiveArgs?.includeStructure,
                              ),
                            });
                            execResult = {
                              status: 'ok',
                              tool_name: tc.name,
                              summary: `Справочный файл ${relPath} (${extracted.summary})`,
                              output: `Справочный файл (только чтение): ${payload.path}\n${extracted.summary} · ${formatAttachmentSize(payload.size_bytes)}\n\n${extracted.text}`,
                            };
                          } else {
                            const text = base64ToUtf8(payload.data_base64);
                            const maxChars =
                              typeof effectiveArgs?.max_chars === 'number' && Number.isFinite(effectiveArgs.max_chars)
                                ? Math.max(2000, effectiveArgs.max_chars)
                                : 28_000;
                            execResult = {
                              status: 'ok',
                              tool_name: tc.name,
                              summary: `Справочный файл ${relPath} (${formatAttachmentSize(payload.size_bytes)})`,
                              output: `Справочный файл (только чтение): ${payload.path}\n\n${text.slice(0, maxChars)}${text.length > maxChars ? '\n…[обрезано]' : ''}`,
                            };
                          }
                          readOnlyCache.set(cacheKey, execResult);
                        } catch (err) {
                          execResult = {
                            status: 'error',
                            tool_name: tc.name,
                            summary: `Ошибка чтения справочного файла ${relPath}`,
                            output: formatError(err, 'Не удалось прочитать файл из справочной папки'),
                          };
                        }
                      }
                    }
                  }
                } else if (tc.name === 'project_attach_file') {
                  const rawRel = String(effectiveArgs?.path ?? effectiveArgs?.file ?? '')
                    .trim()
                    .replace(/^[/\\]+/, '');
                  const labelText = typeof effectiveArgs?.label === 'string' ? effectiveArgs.label.trim() : '';
                  if (!rawRel) {
                    execResult = {
                      status: 'error',
                      tool_name: tc.name,
                      summary: 'Не указан путь к файлу проекта',
                      output: 'Передайте параметр "path" с относительным путём к файлу внутри проекта.',
                    };
                  } else {
                    try {
                      let b64 = '';
                      let sizeBytes = 0;
                      let textFallback: string | undefined;
                      if (isTauriRuntime()) {
                        const bin = await invokeBackend<{ data_base64: string; size_bytes: number }>(
                          'read_project_binary_file',
                          {
                            projectId: execTargetProj.id,
                            relativePath: rawRel,
                          },
                        );
                        if (bin?.data_base64) {
                          b64 = bin.data_base64;
                          sizeBytes = bin.size_bytes;
                        }
                      } else {
                        const findInTree = (nodes: ProjectFileNode[]): ProjectFileNode | null => {
                          for (const n of nodes) {
                            if (n.kind === 'file' && (n.path === rawRel || n.name === rawRel)) return n;
                            if (n.children) {
                              const hit = findInTree(n.children);
                              if (hit) return hit;
                            }
                          }
                          return null;
                        };
                        const node = findInTree(execTargetProj.files);
                        if (node && typeof node.content === 'string') {
                          textFallback = node.content;
                          const encoded = new TextEncoder().encode(node.content);
                          sizeBytes = encoded.byteLength;
                          let binStr = '';
                          for (let i = 0; i < encoded.length; i += 1) binStr += String.fromCharCode(encoded[i]);
                          b64 = btoa(binStr);
                        }
                      }
                      if (!b64 && textFallback === undefined) {
                        execResult = {
                          status: 'error',
                          tool_name: tc.name,
                          summary: `Файл не найден: ${rawRel}`,
                          output: `Не удалось прочитать файл «${rawRel}» в проекте «${execTargetProj.name}». Проверьте путь через project_list_files.`,
                        };
                      } else {
                        const fileName = rawRel.split(/[/\\]/).pop() || rawRel;
                        const lower = fileName.toLowerCase();
                        const kind: AttachmentItem['kind'] = /\.(png|jpe?g|webp|gif|svg|bmp|ico)$/i.test(lower)
                          ? 'image'
                          : /\.pdf$/i.test(lower)
                            ? 'pdf'
                            : /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(lower)
                              ? 'audio'
                              : /\.(mp4|webm|mov|mkv)$/i.test(lower)
                                ? 'video'
                                : 'document';
                        const mimeByExt: Record<string, string> = {
                          docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                          xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                          pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                          pdf: 'application/pdf',
                          csv: 'text/csv',
                          json: 'application/json',
                          md: 'text/markdown',
                          txt: 'text/plain',
                          png: 'image/png',
                          jpg: 'image/jpeg',
                          jpeg: 'image/jpeg',
                          webp: 'image/webp',
                          gif: 'image/gif',
                          svg: 'image/svg+xml',
                          wav: 'audio/wav',
                          mp3: 'audio/mpeg',
                          mp4: 'video/mp4',
                          zip: 'application/zip',
                        };
                        const ext = lower.includes('.') ? lower.split('.').pop() || '' : '';
                        const mimeType = mimeByExt[ext] || 'application/octet-stream';
                        const fullDiskPath = execTargetProj.rootPath
                          ? joinProjectPath(execTargetProj.rootPath, rawRel)
                          : undefined;
                        const rawAtt: AttachmentItem = {
                          id: `proj-att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          name: fileName,
                          sizeBytes: sizeBytes || Math.round((b64.length * 3) / 4),
                          kind,
                          mimeType,
                          dataBase64: b64 || undefined,
                          dataUrl: b64 ? `data:${mimeType};base64,${b64}` : undefined,
                          textContent: textFallback,
                          diskPath: fullDiskPath,
                          skipBinaryForLlm: true,
                          previewText: labelText
                            ? `${labelText} · ${formatAttachmentSize(sizeBytes)}`
                            : `${rawRel} · ${formatAttachmentSize(sizeBytes)}`,
                        };
                        const [persistedAtt] = await persistAttachmentsToMediaCache({
                          scopeType,
                          scopeId,
                          attachments: [rawAtt],
                          settings: settingsRef.current,
                        });
                        const finalAtt: AttachmentItem = {
                          ...(persistedAtt || rawAtt),
                          diskPath: fullDiskPath || persistedAtt?.diskPath || rawAtt.diskPath,
                        };
                        updateMessagesForScope(scopeType, scopeId, (prev) =>
                          prev.map((m) =>
                            m.id === stepMsgId
                              ? {
                                  ...m,
                                  attachments: [...(m.attachments ?? []), finalAtt],
                                }
                              : m,
                          ),
                        );
                        execResult = {
                          status: 'ok',
                          tool_name: tc.name,
                          summary: `Прикреплён файл ${rawRel} (${formatAttachmentSize(finalAtt.sizeBytes)})`,
                          output: `Файл «${rawRel}» прикреплён к сообщению.${fullDiskPath ? `\nПуть на диске: ${fullDiskPath}` : ''}`,
                        };
                      }
                    } catch (err) {
                      execResult = {
                        status: 'error',
                        tool_name: tc.name,
                        summary: `Не удалось прикрепить ${rawRel}`,
                        output: formatError(err, 'Ошибка чтения файла проекта'),
                      };
                    }
                  }
                } else if (isOfficeGenerateToolName(tc.name)) {
                  if (!officeToolsOn) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: 'Инструменты PDF/Office отключены в настройках',
                      output:
                        'Включите «Инструменты PDF и офисных документов» в Настройках, чтобы генерировать файлы DOCX/XLSX/PPTX/PDF.',
                    };
                  } else {
                    const outcome = await executeOfficeGenerateDocumentTool({
                      toolName: tc.name,
                      args: effectiveArgs,
                      writeBinaryBase64: isTauriRuntime()
                        ? async (relPath, dataBase64) => {
                            await invokeBackend<number>('write_project_binary_file', {
                              projectId: execTargetProj.id,
                              relativePath: relPath,
                              dataBase64,
                            });
                          }
                        : undefined,
                    });
                    execResult = outcome.result;
                    if (outcome.result.status === 'ok') {
                      if (isTauriRuntime()) {
                        void hydrateProjectDetails(execTargetProj.id);
                      }
                      if (outcome.attachment) {
                        const projectDiskPath =
                          outcome.writtenPath && execTargetProj.rootPath
                            ? joinProjectPath(execTargetProj.rootPath, outcome.writtenPath)
                            : undefined;
                        const attWithPath: AttachmentItem = {
                          ...outcome.attachment,
                          ...(projectDiskPath ? { diskPath: projectDiskPath } : {}),
                        };
                        const [persistedAtt] = await persistAttachmentsToMediaCache({
                          scopeType,
                          scopeId,
                          attachments: [attWithPath],
                          settings: settingsRef.current,
                        });
                        const finalAtt: AttachmentItem = {
                          ...(persistedAtt || attWithPath),
                          diskPath: projectDiskPath || persistedAtt?.diskPath || attWithPath.diskPath,
                        };
                        if (projectDiskPath) {
                          execResult = {
                            ...execResult,
                            output: `${execResult.output}\nПуть на диске: ${projectDiskPath}`,
                          };
                        }
                        updateMessagesForScope(scopeType, scopeId, (prev) =>
                          prev.map((m) =>
                            m.id === stepMsgId
                              ? {
                                  ...m,
                                  attachments: [...(m.attachments ?? []), finalAtt],
                                }
                              : m,
                          ),
                        );
                      }
                    }
                  }
                } else if (isOfficeEditToolName(tc.name)) {
                  if (!officeToolsOn) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: 'Инструменты PDF/Office отключены в настройках',
                      output:
                        'Включите «Инструменты PDF и офисных документов» в Настройках, чтобы редактировать файлы DOCX/XLSX/PPTX/ODT/CSV.',
                    };
                  } else if (isReadOnlyAgentPolicy(curProj.policy) || crossReadOnlyEnforced) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: `Редактирование документов заблокировано режимом ${curProj.policy}`,
                      output: `Режим ${curProj.policy} (только чтение) запрещает изменять файлы проекта через ${tc.name}.`,
                    };
                  } else {
                    const latestProj = projectsRef.current.find((p) => p.id === curProj.id) ?? curProj;
                    const rawOutHint = String(
                      effectiveArgs?.output_path ??
                        effectiveArgs?.outputPath ??
                        effectiveArgs?.output_file_name ??
                        effectiveArgs?.outputFileName ??
                        '',
                    ).trim();
                    const matchedRef: { att: AttachmentItem | null; preEditBase64: string } = {
                      att: null,
                      preEditBase64: '',
                    };
                    const outcome = await executeOfficeEditDocumentTool({
                      toolName: tc.name,
                      args: effectiveArgs,
                      readBinaryBase64: async (relPath) => {
                        const cleanRel = relPath.replace(/^[/\\]+/, '');
                        if (cleanRel && isTauriRuntime()) {
                          const bin = await invokeBackend<{ data_base64: string; size_bytes: number }>(
                            'read_project_binary_file',
                            {
                              projectId: execTargetProj.id,
                              relativePath: cleanRel,
                            },
                          ).catch(() => null);
                          if (bin?.data_base64) {
                            matchedRef.preEditBase64 = bin.data_base64;
                            return {
                              base64: bin.data_base64,
                              fileName: cleanRel.split(/[/\\]/).pop() || cleanRel,
                              sizeBytes: bin.size_bytes,
                            };
                          }
                        }
                        const attCandidate = findChatEditableAttachment(latestProj.messages, {
                          fileName: relPath || undefined,
                        });
                        if (attCandidate) {
                          const b64 = await readAttachmentBase64Fresh(attCandidate, scopeType, scopeId);
                          if (b64) {
                            matchedRef.att = attCandidate;
                            matchedRef.preEditBase64 = b64;
                            return {
                              base64: b64,
                              fileName: attCandidate.name,
                              mimeType: attCandidate.mimeType,
                              sizeBytes: attCandidate.sizeBytes,
                            };
                          }
                        }
                        return null;
                      },
                      writeBinaryBase64: isTauriRuntime()
                        ? async (relPath, dataBase64) => {
                            if (matchedRef.att) return;
                            await invokeBackend<number>('write_project_binary_file', {
                              projectId: execTargetProj.id,
                              relativePath: relPath,
                              dataBase64,
                            });
                          }
                        : undefined,
                      resolveImage: async (hint) => {
                        const imgAtt = findChatImageAttachment(latestProj.messages, hint);
                        if (imgAtt) {
                          const b64 = await readAttachmentBase64Fresh(imgAtt, scopeType, scopeId);
                          if (b64) {
                            return {
                              base64: b64,
                              name: imgAtt.name,
                              mimeType: imgAtt.mimeType,
                            };
                          }
                        }
                        if (hint && isTauriRuntime()) {
                          const cleanImg = hint.replace(/^[/\\]+/, '');
                          const bin = await invokeBackend<{ data_base64: string }>(
                            'read_project_binary_file',
                            { projectId: execTargetProj.id, relativePath: cleanImg },
                          ).catch(() => null);
                          if (bin?.data_base64) {
                            return {
                              base64: bin.data_base64,
                              name: cleanImg.split(/[/\\]/).pop() || cleanImg,
                            };
                          }
                        }
                        return null;
                      },
                    });
                    execResult = outcome.result;
                    if (outcome.result.status === 'ok') {
                      const matchedExternalAtt = matchedRef.att;
                      if (isTauriRuntime() && !matchedExternalAtt) {
                        void hydrateProjectDetails(execTargetProj.id);
                      }
                      if (outcome.attachment) {
                        const newB64 =
                          outcome.attachment.dataBase64 ||
                          (outcome.attachment.dataUrl
                            ? extractBase64FromDataUrl(outcome.attachment.dataUrl)
                            : '');
                        const inPlaceRes = matchedExternalAtt
                          ? await applyInPlaceOriginalWriteIfAllowed({
                              sourceAtt: matchedExternalAtt,
                              newBase64: newB64,
                              preEditBase64: matchedRef.preEditBase64,
                              hasExplicitOutputName: Boolean(rawOutHint),
                              scopeType,
                              scopeId,
                              targetAttachmentId: outcome.attachment.id,
                            })
                          : { editedInPlace: false };
                        const projectDiskPath =
                          !matchedExternalAtt && outcome.writtenPath && execTargetProj.rootPath
                            ? joinProjectPath(execTargetProj.rootPath, outcome.writtenPath)
                            : undefined;
                        const attWithMeta: AttachmentItem = {
                          ...outcome.attachment,
                          ...(inPlaceRes.diskPath || projectDiskPath
                            ? { diskPath: inPlaceRes.diskPath || projectDiskPath }
                            : {}),
                          ...(inPlaceRes.editedInPlace && matchedExternalAtt?.sourceDiskPath
                            ? {
                                sourceDiskPath: matchedExternalAtt.sourceDiskPath,
                                allowOriginalEdit: true,
                                editedInPlace: true,
                                originalBackupMediaId: inPlaceRes.originalBackupMediaId,
                                originalBackupBase64: inPlaceRes.originalBackupBase64,
                              }
                            : {}),
                        };
                        const [persistedAtt] = await persistAttachmentsToMediaCache({
                          scopeType,
                          scopeId,
                          attachments: [attWithMeta],
                          settings: settingsRef.current,
                        });
                        const finalAtt: AttachmentItem = {
                          ...(persistedAtt || attWithMeta),
                          diskPath: inPlaceRes.diskPath || projectDiskPath || persistedAtt?.diskPath || attWithMeta.diskPath,
                        };
                        if (inPlaceRes.editedInPlace && inPlaceRes.diskPath) {
                          execResult = {
                            ...execResult,
                            summary: `${execResult.summary} · оригинал обновлён`,
                            output: `${execResult.output}\nОригинал обновлён на диске: ${inPlaceRes.diskPath} (резервная копия сохранена для отката).`,
                          };
                        } else if (inPlaceRes.warning) {
                          execResult = {
                            ...execResult,
                            output: `${execResult.output}\n⚠ ${inPlaceRes.warning}`,
                          };
                        } else if (projectDiskPath) {
                          execResult = {
                            ...execResult,
                            output: `${execResult.output}\nПуть на диске: ${projectDiskPath}`,
                          };
                        }
                        updateMessagesForScope(scopeType, scopeId, (prev) =>
                          prev.map((m) =>
                            m.id === stepMsgId
                              ? {
                                  ...m,
                                  attachments: [...(m.attachments ?? []), finalAtt],
                                }
                              : m,
                          ),
                        );
                      }
                    }
                  }
                } else if (isTextFileEditToolName(tc.name)) {
                  if (isReadOnlyAgentPolicy(curProj.policy) || crossReadOnlyEnforced) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: `Редактирование файлов заблокировано режимом ${curProj.policy}`,
                      output: `Режим ${curProj.policy} (только чтение) запрещает изменять файлы через ${tc.name}.`,
                    };
                  } else {
                    const latestProj = projectsRef.current.find((p) => p.id === curProj.id) ?? curProj;
                    const rawOutHint = String(
                      effectiveArgs?.output_path ??
                        effectiveArgs?.outputPath ??
                        effectiveArgs?.output_file_name ??
                        effectiveArgs?.outputFileName ??
                        '',
                    ).trim();
                    const matchedRef: { att: AttachmentItem | null; preEditBase64: string } = {
                      att: null,
                      preEditBase64: '',
                    };
                    const outcome = await executeTextFileEditTool({
                      toolName: tc.name,
                      args: effectiveArgs,
                      readSourceText: async (sourceHint) => {
                        const attCandidate = findChatEditableTextAttachment(latestProj.messages, {
                          fileName: sourceHint || undefined,
                        });
                        if (attCandidate) {
                          const b64 = await readAttachmentBase64Fresh(attCandidate, scopeType, scopeId);
                          if (b64) {
                            matchedRef.att = attCandidate;
                            matchedRef.preEditBase64 = b64;
                            return {
                              text: base64ToUtf8(b64),
                              fileName: attCandidate.name,
                              mimeType: attCandidate.mimeType,
                              sourceBase64: b64,
                              sourceDiskPath: attCandidate.sourceDiskPath,
                              allowOriginalEdit: attCandidate.allowOriginalEdit,
                            };
                          }
                        }
                        if (sourceHint && isTauriRuntime()) {
                          const cleanRel = sourceHint.replace(/^[/\\]+/, '');
                          const bin = await invokeBackend<{ data_base64: string }>(
                            'read_project_binary_file',
                            { projectId: execTargetProj.id, relativePath: cleanRel },
                          ).catch(() => null);
                          if (bin?.data_base64) {
                            matchedRef.preEditBase64 = bin.data_base64;
                            return {
                              text: base64ToUtf8(bin.data_base64),
                              fileName: cleanRel.split(/[/\\]/).pop() || cleanRel,
                              sourceBase64: bin.data_base64,
                            };
                          }
                        }
                        return null;
                      },
                      writeBinaryBase64: isTauriRuntime()
                        ? async (relPath, dataBase64) => {
                            if (matchedRef.att) return;
                            await invokeBackend<number>('write_project_binary_file', {
                              projectId: execTargetProj.id,
                              relativePath: relPath,
                              dataBase64,
                            });
                          }
                        : undefined,
                    });
                    execResult = outcome.result;
                    if (outcome.result.status === 'ok' && outcome.attachment) {
                      const matchedAtt = matchedRef.att;
                      const newB64 = outcome.attachment.dataBase64 || utf8ToBase64(outcome.attachment.textContent || '');
                      const inPlaceRes = matchedAtt
                        ? await applyInPlaceOriginalWriteIfAllowed({
                            sourceAtt: matchedAtt,
                            newBase64: newB64,
                            preEditBase64: matchedRef.preEditBase64,
                            hasExplicitOutputName: Boolean(rawOutHint),
                            scopeType,
                            scopeId,
                            targetAttachmentId: outcome.attachment.id,
                          })
                        : { editedInPlace: false };
                      const projectDiskPath =
                        !matchedAtt && outcome.writtenPath && execTargetProj.rootPath
                          ? joinProjectPath(execTargetProj.rootPath, outcome.writtenPath)
                          : undefined;
                      const attWithMeta: AttachmentItem = {
                        ...outcome.attachment,
                        ...(inPlaceRes.diskPath || projectDiskPath
                          ? { diskPath: inPlaceRes.diskPath || projectDiskPath }
                          : {}),
                        ...(inPlaceRes.editedInPlace && matchedAtt?.sourceDiskPath
                          ? {
                              sourceDiskPath: matchedAtt.sourceDiskPath,
                              allowOriginalEdit: true,
                              editedInPlace: true,
                              originalBackupMediaId: inPlaceRes.originalBackupMediaId,
                              originalBackupBase64: inPlaceRes.originalBackupBase64,
                            }
                          : {}),
                      };
                      const [persistedAtt] = await persistAttachmentsToMediaCache({
                        scopeType,
                        scopeId,
                        attachments: [attWithMeta],
                        settings: settingsRef.current,
                      });
                      const finalAtt: AttachmentItem = {
                        ...(persistedAtt || attWithMeta),
                        diskPath: inPlaceRes.diskPath || projectDiskPath || persistedAtt?.diskPath || attWithMeta.diskPath,
                      };
                      if (inPlaceRes.editedInPlace && inPlaceRes.diskPath) {
                        execResult = {
                          ...execResult,
                          summary: `${execResult.summary} · оригинал обновлён`,
                          output: `${execResult.output}\nОригинал обновлён на диске: ${inPlaceRes.diskPath}`,
                        };
                      } else if (inPlaceRes.warning) {
                        execResult = {
                          ...execResult,
                          output: `${execResult.output}\n⚠ ${inPlaceRes.warning}`,
                        };
                      }
                      updateMessagesForScope(scopeType, scopeId, (prev) =>
                        prev.map((m) =>
                          m.id === stepMsgId
                            ? { ...m, attachments: [...(m.attachments ?? []), finalAtt] }
                            : m,
                        ),
                      );
                    }
                  }
                } else if (isZipPackageToolName(tc.name)) {
                  const latestProj = projectsRef.current.find((p) => p.id === curProj.id) ?? curProj;
                  const outcome = await executeZipPackageTool({
                    toolName: tc.name,
                    args: effectiveArgs,
                    resolveFiles: async (requestedNames) => {
                      const entries: ZipArchiveEntry[] = [];
                      const allAtts = latestProj.messages.flatMap((m) => m.attachments ?? []);
                      const targets = requestedNames.length > 0 ? requestedNames : allAtts.slice(-6).map((a) => a.name);
                      for (const name of targets) {
                        const att = [...allAtts]
                          .reverse()
                          .find((a) => a.name.toLowerCase() === name.toLowerCase() || a.name.toLowerCase().includes(name.toLowerCase()));
                        if (att) {
                          const b64 = await readAttachmentBase64Fresh(att, scopeType, scopeId);
                          if (b64) {
                            entries.push({ name: att.name, bytes: base64ToBytes(b64) });
                            continue;
                          }
                        }
                        if (isTauriRuntime()) {
                          const cleanRel = name.replace(/^[/\\]+/, '');
                          const bin = await invokeBackend<{ data_base64: string }>('read_project_binary_file', {
                            projectId: execTargetProj.id,
                            relativePath: cleanRel,
                          }).catch(() => null);
                          if (bin?.data_base64) {
                            entries.push({ name: cleanRel, bytes: base64ToBytes(bin.data_base64) });
                          }
                        }
                      }
                      return entries;
                    },
                  });
                  execResult = outcome.result;
                  if (outcome.result.status === 'ok' && outcome.attachment) {
                    const [persistedAtt] = await persistAttachmentsToMediaCache({
                      scopeType,
                      scopeId,
                      attachments: [outcome.attachment],
                      settings: settingsRef.current,
                    });
                    const finalAtt: AttachmentItem = persistedAtt || outcome.attachment;
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? { ...m, attachments: [...(m.attachments ?? []), finalAtt] }
                          : m,
                      ),
                    );
                  }
                } else {
                  const isCiWaitCall =
                    tc.name === 'git_ci_wait' ||
                    (tc.name === 'git_ci_status' && Boolean(effectiveArgs?.wait));
                  const recentPush = recentGitPushByProjectRef.current.get(execTargetProj.id);
                  const hasExplicitRunId =
                    typeof effectiveArgs?.run_id === 'number' ||
                    (typeof effectiveArgs?.run_id === 'string' && effectiveArgs.run_id.trim().length > 0);
                  const skipInitialDelay = Boolean(effectiveArgs?.skip_initial_delay);
                  const overrideDelayMs =
                    typeof effectiveArgs?.initial_delay_ms === 'number'
                      ? effectiveArgs.initial_delay_ms
                      : typeof effectiveArgs?.delay_secs === 'number'
                        ? effectiveArgs.delay_secs * 1000
                        : undefined;
                  const ciPreDelayMs = isCiWaitCall
                    ? resolveCiWaitPreDelayMs({
                        hasExplicitRunId,
                        recentPushAtMs: recentPush?.pushedAtMs,
                        skipInitialDelay,
                        overrideDelayMs,
                      })
                    : 0;
                  let cancelledDuringCiGrace = false;
                  let steeredDuringCiGrace = false;
                  if (ciPreDelayMs > 0) {
                    const secLabel = Math.max(1, Math.round(ciPreDelayMs / 1000));
                    markScopeRun(scopeType, scopeId, `Пауза ${secLabel}с перед проверкой CI…`, runId);
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? {
                              ...m,
                              toolCalls: (m.toolCalls || []).map((c) =>
                                c.id === cardId
                                  ? {
                                      ...c,
                                      summary: `Ожидание регистрации нового запуска CI (${secLabel} с)…`,
                                    }
                                  : c,
                              ),
                            }
                          : m,
                      ),
                    );
                    const waitUntil = Date.now() + ciPreDelayMs;
                    while (Date.now() < waitUntil) {
                      if (isScopeRunCancelled(scopeType, scopeId, runId)) {
                        cancelledDuringCiGrace = true;
                        break;
                      }
                      if (hasPendingSteering()) {
                        steeredDuringCiGrace = true;
                        break;
                      }
                      await new Promise((resolve) =>
                        window.setTimeout(resolve, Math.min(250, Math.max(20, waitUntil - Date.now()))),
                      );
                    }
                  }

                  const minCreatedAtMs =
                    isCiWaitCall && !hasExplicitRunId
                      ? resolveCiMinCreatedAtMs({
                          recentPushAtMs: recentPush?.pushedAtMs,
                          explicitMinCreatedAtMs:
                            typeof effectiveArgs?.min_created_at_ms === 'number'
                              ? effectiveArgs.min_created_at_ms
                              : undefined,
                        })
                      : undefined;
                  const invocationArgs =
                    minCreatedAtMs !== undefined
                      ? { ...effectiveArgs, min_created_at_ms: minCreatedAtMs }
                      : effectiveArgs;

                  if (cancelledDuringCiGrace) {
                    stoppedByUser = true;
                    execResult = {
                      status: 'error',
                      tool_name: tc.name,
                      summary: 'Ожидание CI остановлено пользователем',
                      output: 'Пауза перед проверкой CI прервана пользователем.',
                    };
                  } else if (steeredDuringCiGrace) {
                    execResult = {
                      status: 'blocked',
                      tool_name: tc.name,
                      summary: 'Ожидание CI прервано новым сообщением пользователя',
                      output: 'Пауза перед проверкой CI прервана, чтобы сразу учесть новое сообщение пользователя.',
                    };
                  } else if (!isTauriRuntime()) {
                    if (isRemoteOnlyTool) {
                      execResult = await executeRemoteRepoToolWeb({
                        toolName: tc.name,
                        args: invocationArgs,
                        currentProject: curProj,
                        ...(() => {
                          const g = getProjectGitAuth(execTargetProj);
                          return {
                            gitService: g.gitService,
                            gitServiceUrl: g.gitServiceUrl || undefined,
                            gitServiceToken: g.gitServiceToken || undefined,
                          };
                        })(),
                      });
                    } else {
                      execResult = executePreviewCrossProjectTool({
                        targetProject: execTargetProj,
                        toolName: tc.name,
                        args: invocationArgs,
                      });
                      if (tc.name === 'project_read_file' && execResult.status === 'ok') {
                        readOnlyCache.set(cacheKey, execResult);
                      }
                      if (tc.name === 'git_push' && execResult.status === 'ok') {
                        recordRecentGitPush(
                          execTargetProj.id,
                          typeof invocationArgs?.branch === 'string' ? invocationArgs.branch : undefined,
                        );
                      }
                    }
                  } else {
                    try {
                      const isRerunFailedTool =
                        tc.name === 'git_ci_rerun_failed' ||
                        (tc.name === 'github_repo_manage' &&
                          String(invocationArgs?.action ?? '').trim().toLowerCase() ===
                            'rerun_failed_jobs');
                      const isWatchTransientRerun =
                        curProj.policy === 'watch' &&
                        !resolvedIsCrossProject &&
                        isRerunFailedTool &&
                        Boolean(curProj.watchConfig?.autoRerunTransientCiFailures);
                      let blockedByWatchGuard: AgentToolExecutionResult | null = null;
                      if (isWatchTransientRerun) {
                        const gAuth = getProjectGitAuth(execTargetProj);
                        const statusCheck = await invokeBackend<AgentToolExecutionResult>(
                          'execute_agent_tool',
                          {
                            projectId: execTargetProj.id,
                            policy: 'watch',
                            toolName: 'git_ci_status',
                            args: {
                              ...(typeof invocationArgs?.repo === 'string' && invocationArgs.repo.trim()
                                ? { repo: invocationArgs.repo }
                                : execTargetProj.remoteRepo
                                  ? { repo: normalizeRemoteRepoInput(execTargetProj.remoteRepo) }
                                  : {}),
                              ...(typeof invocationArgs?.run_id === 'number' && invocationArgs.run_id > 0
                                ? { run_id: invocationArgs.run_id }
                                : {}),
                              ...(typeof invocationArgs?.branch === 'string' && invocationArgs.branch.trim()
                                ? { branch: invocationArgs.branch }
                                : {}),
                            },
                            allowLocalShell: false,
                            shellApproved: false,
                            trustedAutoRelease: false,
                            crossProjectReadOnly: true,
                            gitService: gAuth.gitService,
                            gitServiceUrl: gAuth.gitServiceUrl,
                            gitServiceToken: gAuth.gitServiceToken,
                          },
                        );
                        const transientCheck = statusCheck
                          ? detectTransientCiRunnerFailure(statusCheck.output || '', statusCheck.summary || '')
                          : { isTransientRunnerFailure: false, reason: 'Не удалось проверить статус CI' };
                        if (!transientCheck.isTransientRunnerFailure) {
                          blockedByWatchGuard = {
                            status: 'blocked',
                            tool_name: tc.name,
                            summary: 'Watch: перезапуск отменён (не сбой раннера Actions)',
                            output:
                              'В режиме Watch разрешён перезапуск ТОЛЬКО упавших джоб с инфраструктурной ошибкой раннера GitHub Actions (например, не нашёлся hosted-раннер). Текущее падение не подтверждено как сбой раннера (возможна ошибка в коде или сборке) — перезапуск в Watch запрещён.',
                          };
                        }
                      }
                      const res = blockedByWatchGuard
                        ? blockedByWatchGuard
                        : await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                            projectId: execTargetProj.id,
                            policy: curProj.policy,
                            toolName: tc.name,
                            args: invocationArgs,
                            allowLocalShell: resolveLocalShellToolMode(settingsRef.current) !== 'off',
                            allowRecursiveDirDelete: Boolean(settingsRef.current.allowRecursiveDirDelete),
                            shellApproved: true,
                            trustedAutoRelease:
                              Boolean(execTargetProj.trustedAutoRelease) ||
                              projectPerms.githubWrite === 'allow' ||
                              projectPerms.gitLocalWrite === 'allow' ||
                              isWatchTransientRerun,
                            crossProjectReadOnly: isWatchTransientRerun ? false : crossReadOnlyEnforced,
                            ...(() => {
                              const g = getProjectGitAuth(execTargetProj);
                              return {
                                gitService: g.gitService,
                                gitServiceUrl: g.gitServiceUrl,
                                gitServiceToken: g.gitServiceToken,
                              };
                            })(),
                          });
                      execResult = res || {
                        status: 'error',
                        tool_name: tc.name,
                        summary: 'Пустой ответ от диспетчера инструментов',
                        output: '',
                      };
                      if (tc.name === 'project_read_file' && execResult.status === 'ok') {
                        readOnlyCache.set(cacheKey, execResult);
                      }
                      if (tc.name === 'git_push' && execResult.status === 'ok') {
                        recordRecentGitPush(
                          execTargetProj.id,
                          typeof invocationArgs?.branch === 'string' ? invocationArgs.branch : undefined,
                        );
                      }
                      // Auto-link project.remoteRepo when github_repo_create or github_repo_find(link_remote) succeeds
                      if (
                        execResult.status === 'ok' &&
                        !resolvedIsCrossProject &&
                        (tc.name === 'github_repo_create' ||
                          (tc.name === 'github_repo_find' && Boolean(effectiveArgs?.link_remote)))
                      ) {
                        const match = execResult.output.match(/REPO_FULL_NAME:\s*([^\s\r\n]+)/i);
                        const linkedSlug = match?.[1]?.trim();
                        if (linkedSlug) {
                          setProjects((prev) =>
                            prev.map((p) =>
                              p.id === curProj.id ? { ...p, remoteRepo: linkedSlug } : p,
                            ),
                          );
                        }
                      }
                    } catch (err) {
                      execResult = {
                        status: 'error',
                        tool_name: tc.name,
                        summary: `Ошибка выполнения ${tc.name}`,
                        output: formatError(err, 'unknown error'),
                      };
                    }
                  }
                }
              }
            }
          }
        }

        if (execResult.status !== 'ok') {
          stepHadError = true;
          stepErrorSig = `${tc.name}:${execResult.summary.slice(0, 80)}`;
          runErrorsAndGuardrails.push(`${tc.name}(${execResult.status}): ${execResult.summary.slice(0, 120)}`);
        } else if (
          (curProj.policy === 'build' || curProj.policy === 'auto') &&
          (hasMutatingFileTool([{ toolName: tc.name, status: execResult.status }]) ||
            tc.name === 'project_run_command' ||
            tc.name === 'project_run_slash_command')
        ) {
          const latestProjForPlan = projectsRef.current.find((p) => p.id === curProj.id);
          if (latestProjForPlan?.plan) {
            const advanced = autoAdvancePlanOnWorkActivity(latestProjForPlan.plan);
            if (advanced.changed) {
              projectsRef.current = projectsRef.current.map((p) =>
                p.id === curProj.id ? { ...p, plan: advanced.plan } : p,
              );
              setProjects((prev) =>
                prev.map((p) => (p.id === curProj.id ? { ...p, plan: advanced.plan } : p)),
              );
            }
          }
        }

        const tcElapsedMs = Math.max(
          1,
          Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tcStart),
        );
        completedCards.push({ toolName: tc.name, status: execResult.status });
        runToolOutcomes.push(`${tc.name}(${execResult.status}): ${execResult.summary.slice(0, 110)}`);
        observations.push(formatToolResultMessage(execResult, { buffer: scopeOutputBuffer }));
        appendLog(
          execResult.status === 'ok' ? 'info' : 'warn',
          'agent::tool',
          `${tc.name} → ${execResult.status} (${tcElapsedMs} мс): ${execResult.summary}`,
        );

        const formattedArgs = JSON.stringify(tc.args, null, 2);
        const fullOutput = execResult.output ? execResult.output.slice(0, 40000) : '';

        updateMessagesForScope(scopeType, scopeId, (prev) =>
          prev.map((m) =>
            m.id === stepMsgId
              ? {
                  ...m,
                  toolCalls: (m.toolCalls || []).map((c) =>
                    c.id === cardId
                      ? {
                          ...c,
                          status: execResult.status,
                          summary: execResult.summary,
                          argsPreview: `${JSON.stringify(tc.args).slice(0, 160)}\n→ ${execResult.output.slice(0, 220)}`,
                          argsText: formattedArgs,
                          outputText: fullOutput,
                          durationMs: tcElapsedMs,
                        }
                      : c,
                  ),
                }
              : m,
          ),
        );

        // Dispatch CI trigger events directly during active Build/Plan/Auto/Watch runs
        // (e.g. when Build pushes a release, hits a CI error, and starts fixing it itself).
        if (tc.name === 'git_ci_wait' || tc.name === 'git_ci_status') {
          const parsedCi = parseCiToolOutcome(
            execResult.summary,
            execResult.output,
            execResult.status,
          );
          if (parsedCi.phase === 'failure' || parsedCi.phase === 'success') {
            const ciDedupKey = `${parsedCi.phase}:${parsedCi.runId ?? execResult.summary}`;
            if (!emittedCiOutcomeKeysInRun.has(ciDedupKey)) {
              emittedCiOutcomeKeysInRun.add(ciDedupKey);
              const isSuccess = parsedCi.phase === 'success';
              const projSnap = projectsRef.current.find((p) => p.id === curProj.id) || curProj;
              const ciTitle = isSuccess
                ? `Сборка CI${parsedCi.runId ? ` #${parsedCi.runId}` : ''} прошла успешно (${projSnap.policy.toUpperCase()})`
                : `Сборка CI${parsedCi.runId ? ` #${parsedCi.runId}` : ''} упала (${projSnap.policy.toUpperCase()})`;
              const projGitConn = resolveProjectGitConnection(projSnap, settingsRef.current);
              const ciRepoUrl = resolveProjectRepoWebUrl({
                remoteRepo: projSnap.remoteRepo,
                gitService: projGitConn.service,
                gitServiceUrl: projGitConn.url,
                ciRunUrl: parsedCi.webUrl,
                ciSummaryText: `${ciTitle} ${execResult.summary}`,
              });
              void (async () => {
                let latestRelease: ProjectReleaseInfo | null = null;
                if (isSuccess && shouldWatchReleases(projSnap.watchConfig)) {
                  latestRelease = await fetchLatestReleaseForProject(projSnap);
                }
                const showFeedNotes = shouldShowReleaseNotesInFeed({
                  projectWatchConfig: projSnap.watchConfig,
                  globalShowReleaseNotesInFeed: settingsRef.current.showReleaseNotesInFeed,
                });
                const isUnseenRelease = Boolean(
                  latestRelease && isNewUnseenRelease(latestRelease, projSnap.watchState),
                );
                const correlatesWithCi = Boolean(
                  latestRelease &&
                    isSuccess &&
                    isUnseenRelease &&
                    doesCiRunCorrelateWithRelease(
                      {
                        runId: parsedCi.runId,
                        branch: parsedCi.branch ?? projSnap.gitBranch,
                        workflowName: parsedCi.workflowName,
                        runTitle: parsedCi.runTitle,
                        summary: execResult.summary,
                        output: execResult.output,
                      },
                      latestRelease,
                    ).correlates,
                );
                if (isSuccess && latestRelease && correlatesWithCi && shouldMergeReleaseWithCi(projSnap.watchConfig)) {
                  markProjectReleaseSeen(projSnap.id, latestRelease);
                  if (showFeedNotes && (projSnap.policy === 'build' || projSnap.policy === 'watch')) {
                    const feedMd = buildMergedCiReleaseFeedMarkdown({
                      prefixLabel: `CI (${projSnap.policy.toUpperCase()})`,
                      projectName: projSnap.name,
                      ciSummary: execResult.summary,
                      release: latestRelease,
                      runUrl: parsedCi.webUrl,
                      repoUrl: ciRepoUrl,
                      showReleaseNotes: showFeedNotes,
                    });
                    updateMessagesForScope('agent', projSnap.id, (prev) =>
                      appendOrCoalesceSystemEvent(prev, {
                        id: `ci-release-${Date.now()}`,
                        role: 'assistant',
                        summary: `CI + Релиз ${latestRelease!.tagName} (${projSnap.name})`,
                        content: feedMd,
                        timestamp: nowIsoTimestamp(),
                        kind: 'watch_release',
                        tone: 'success',
                        runId: parsedCi.runId != null ? String(parsedCi.runId) : undefined,
                        versionTag: latestRelease!.tagName,
                        inContext: false,
                        temporaryContext: false,
                      }),
                    );
                  }
                  void dispatchTriggerEvent(
                    buildMergedCiReleaseTriggerPayload({
                      projectId: projSnap.id,
                      projectName: projSnap.name,
                      ciTitle,
                      ciSummary: execResult.summary,
                      ciRunId: parsedCi.runId,
                      ciBranch: parsedCi.branch ?? projSnap.gitBranch,
                      ciWebUrl: parsedCi.webUrl,
                      repoUrl: ciRepoUrl,
                      release: latestRelease,
                    }),
                  );
                  return;
                }

                void dispatchTriggerEvent({
                  kind: isSuccess ? 'ci_passed' : 'ci_failed',
                  projectId: projSnap.id,
                  projectName: projSnap.name,
                  title: ciTitle,
                  summary: execResult.summary,
                  actionRequired: isSuccess
                    ? undefined
                    : 'агент получил ошибку CI — проверьте детали во вложении.',
                  detailsMarkdown: isSuccess
                    ? `# CI Passed · ${projSnap.name}\n\n- **Режим:** ${projSnap.policy.toUpperCase()}\n- **Ветка:** ${parsedCi.branch ?? projSnap.gitBranch}\n- **Run ID:** ${parsedCi.runId ?? '—'}\n${parsedCi.webUrl ? `- **Ссылка:** ${parsedCi.webUrl}\n` : ''}\n\`\`\`\n${execResult.output.slice(0, 12000)}\n\`\`\`\n`
                    : buildCiFailureDigestMarkdown({
                        projectName: projSnap.name,
                        summary: execResult.summary,
                        rawOutput: execResult.output,
                        runId: parsedCi.runId,
                        branch: parsedCi.branch ?? projSnap.gitBranch,
                        webUrl: parsedCi.webUrl,
                      }),
                  url: parsedCi.webUrl,
                  repoUrl: ciRepoUrl,
                });

                if (
                  isSuccess &&
                  latestRelease &&
                  isUnseenRelease &&
                  projSnap.policy === 'build'
                ) {
                  markProjectReleaseSeen(projSnap.id, latestRelease);
                  if (showFeedNotes) {
                    updateMessagesForScope('agent', projSnap.id, (prev) =>
                      appendOrCoalesceSystemEvent(prev, {
                        id: `build-release-${Date.now()}`,
                        role: 'assistant',
                        summary: `Build: опубликован релиз ${latestRelease!.tagName}`,
                        content: buildReleaseFeedMarkdown({
                          projectName: projSnap.name,
                          release: latestRelease!,
                          repoUrl: ciRepoUrl,
                          showReleaseNotes: showFeedNotes,
                          sourceModeLabel: 'Build',
                        }),
                        timestamp: nowIsoTimestamp(),
                        kind: 'watch_release',
                        tone: 'success',
                        versionTag: latestRelease!.tagName,
                        inContext: false,
                        temporaryContext: false,
                      }),
                    );
                  }
                  void dispatchTriggerEvent(
                    buildReleasePublishedTriggerPayload({
                      projectId: projSnap.id,
                      projectName: projSnap.name,
                      release: latestRelease,
                      repoUrl: ciRepoUrl,
                      sourceLabel: 'Build',
                    }),
                  );
                }
              })();
            }
          }

          // Non-blocking suspended CI wait: park agent and hand off to background CI watcher
          if (
            (tc.name === 'git_ci_wait' || Boolean(tc.args?.wait)) &&
            !Boolean(tc.args?.blocking) &&
            parsedCi.phase === 'pending'
          ) {
            const rawPoll = Number(
              tc.args?.poll_interval_sec ?? tc.args?.pollIntervalSec ?? 20,
            );
            const pollIntervalSec = Number.isFinite(rawPoll)
              ? Math.max(8, Math.min(120, Math.round(rawPoll)))
              : 20;
            const watchMinCreatedAtMs = resolveCiMinCreatedAtMs({
              recentPushAtMs: recentGitPushByProjectRef.current.get(curProj.id)?.pushedAtMs,
              explicitMinCreatedAtMs:
                typeof tc.args?.min_created_at_ms === 'number'
                  ? tc.args.min_created_at_ms
                  : undefined,
            });
            const watch: ProjectCiWatch = {
              id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              projectId: scopeId,
              repo:
                typeof tc.args?.repo === 'string' && tc.args.repo.trim()
                  ? tc.args.repo.trim()
                  : undefined,
              branch:
                (typeof tc.args?.branch === 'string' && tc.args.branch.trim()) ||
                parsedCi.branch ||
                curProj.gitBranch,
              runId:
                typeof tc.args?.run_id === 'number'
                  ? tc.args.run_id
                  : parsedCi.runId,
              service: settingsRef.current.gitService || 'github',
              statusText: parsedCi.statusLabel,
              phase: 'pending',
              pollIntervalSec,
              pollCount: 1,
              startedAt: Date.now(),
              lastCheckedAt: Date.now(),
              lastSummary: execResult.summary,
              lastOutput: execResult.output.slice(0, 4000),
              webUrl: parsedCi.webUrl,
              providerId: provider.id,
              model: modelId,
              minCreatedAtMs: watchMinCreatedAtMs,
              expectedHeadSha:
                typeof tc.args?.expected_head_sha === 'string' && tc.args.expected_head_sha.trim()
                  ? tc.args.expected_head_sha.trim()
                  : undefined,
            };
            setProjects((prev) =>
              prev.map((p) => (p.id === scopeId ? { ...p, ciWatch: watch } : p)),
            );
            updateMessagesForScope(scopeType, scopeId, (prev) =>
              appendOrCoalesceSystemEvent(prev, {
                id: `ci-watch-${Date.now()}`,
                role: 'user',
                summary: `⏳ Фоновое ожидание CI${watch.runId ? ` #${watch.runId}` : ''} (каждые ${watch.pollIntervalSec}с) — слот ИИ освобождён, продолжит автоматически`,
                content: `Сборка CI ещё выполняется (${watch.statusText}). Агент приостановлен и не занимает слот модели; фоновая задача проверяет статус каждые ${watch.pollIntervalSec} сек и автоматически возобновит работу сразу после завершения сборки.`,
                timestamp: nowIsoTimestamp(),
                kind: 'ci_build',
                tone: 'running',
                runId: watch.runId != null ? String(watch.runId) : undefined,
                inContext: false,
                temporaryContext: false,
              }),
            );
            void dispatchTriggerEvent({
              kind: 'watch_alert',
              projectId: curProj.id,
              projectName: curProj.name,
              title: `Агент (${curProj.policy.toUpperCase()}) ожидает CI${watch.runId ? ` #${watch.runId}` : ''}`,
              summary: execResult.summary,
              url: watch.webUrl,
            });
            appendLog(
              'info',
              'agent::ci_watch',
              `Запущено фоновое ожидание CI для ${curProj.name}${watch.runId ? ` #${watch.runId}` : ''} (интервал ${watch.pollIntervalSec}с)`,
            );
            showToast(
              `Ожидание CI переведено в фон (каждые ${watch.pollIntervalSec}с) — агент продолжит автоматически`,
            );
            completedCleanly = true;
            break;
          }
        }

        if (pauseRunForQuestionnaire) {
          completedCleanly = true;
          break;
        }
      }
      } finally {
        const leftoverReason =
          stoppedByUser || isScopeRunCancelled(scopeType, scopeId, runId)
            ? 'Остановлено пользователем'
            : hasPendingSteering()
              ? 'Отложено: вклинено новое сообщение пользователя'
              : 'Не завершено: шаг прерван до результата';
        updateMessagesForScope(scopeType, scopeId, (prev) =>
          prev.map((m) =>
            m.id === stepMsgId
              ? settleRunningToolCallsOnMessage(m, { reason: leftoverReason })
              : m,
          ),
        );
      }

      if (stoppedByUser || isScopeRunCancelled(scopeType, scopeId, runId)) {
        stoppedByUser = true;
        break;
      }
      if (completedCleanly && !hasPendingSteering()) {
        break;
      }
      if (completedCleanly && hasPendingSteering()) {
        completedCleanly = false;
      }

      const stepMutated = hasMutatingFileTool(completedCards);
      if (stepMutated) {
        anyMutatedInRun = true;
        readOnlyCache.clear();
        void hydrateProjectDetails(targetProject.id);
      }

      // Check for repeated tool/error loops BEFORE appending to history
      const loopCheck = detectRepeatedToolLoop(
        supervisorHistory,
        stepToolSignatures,
        stepErrorSig,
      );
      supervisorHistory.push({
        stepNumber,
        toolSignatures: stepToolSignatures,
        hadMutatingFileEdit: stepMutated,
        hadVerificationCommand: stepHadVerification,
        hadError: stepHadError,
        errorSignature: stepErrorSig,
      });

      if (parsed.hasTruncatedToolCall) {
        observations.push(
          '[СИСТЕМНОЕ ПРИМЕЧАНИЕ]: Последний вызов инструмента в твоём предыдущем ответе был оборван до закрытия тега и НЕ выполнился. Все завершённые вызовы выше выполнены. Если оборванный вызов всё ещё нужен — повтори его полностью.',
        );
      }

      conversation.push({
        role: 'assistant',
        content: formatCanonicalAssistantToolTurn(cleanVisible, snap.content, parsed.toolCalls),
      });

      if (observations.length > 0) {
        if (loopCheck.isLoop && loopBreaksUsed < 3 && skippedToolNamesForSteering.length === 0) {
          loopBreaksUsed += 1;
          runErrorsAndGuardrails.push(`LoopBreaker: ${loopCheck.reason}`);
          const loopDirective = `${observations.join('\n\n')}\n\n[СИСТЕМНЫЙ СУПЕРВИЗОР — СТОП-ЦИКЛ #${loopBreaksUsed}]: ${loopCheck.reason}. Немедленно смени подход: НЕ повторяй тот же вызов с теми же аргументами. Обнови план (plan_update_step / plan_add_comment), проверь первопричину другим инструментом или попроси уточнение у пользователя, если упёрся в внешний блокер.`;
          appendLog('warn', 'agent::supervisor', `Разорван цикл инструментов: ${loopCheck.reason}`);
          conversation.push({ role: 'user', content: loopDirective });
        } else {
          conversation.push({ role: 'user', content: observations.join('\n\n') });
        }
      }

      if (hasPendingSteering()) {
        consumePendingSteering(stepIdx, {
          skippedToolNames:
            skippedToolNamesForSteering.length > 0 ? skippedToolNamesForSteering : undefined,
        });
        markScopeRun(scopeType, scopeId, 'Учтено новое сообщение — продолжаю…', runId);
      }
    }
    } finally {
      if (ownedRequestIds.size > 0) {
        for (const reqId of ownedRequestIds) {
          streamResolversRef.current.delete(reqId);
          streamLatestSnapRef.current.delete(reqId);
          steeringStreamRequestIdsRef.current.delete(reqId);
        }
        activeSlotsRef.current = activeSlotsRef.current.filter(
          (s) => !ownedRequestIds.has(s.requestId),
        );
        setActiveSlots(activeSlotsRef.current);
      }
      if (activeAgentLoopRunIdRef.current.get(scopeId) === runId) {
        activeAgentLoopRunIdRef.current.delete(scopeId);
      }
      updateMessagesForScope(scopeType, scopeId, (prev) =>
        reconcileOrphanedRunningToolCalls(prev, {
          reason: stoppedByUser
            ? 'Остановлено пользователем'
            : 'Не завершено: выполнение шага завершилось без результата',
        }),
      );
      clearScopeRun(scopeType, scopeId, runId);
    }

    // Zero-race safety net: if a steering message arrived right as this loop exited, immediately resume!
    if (!stoppedByUser && !activeAgentLoopRunIdRef.current.has(scopeId)) {
      const leftover = pendingAgentInjectionsRef.current.get(scopeId);
      if (leftover && leftover.length > 0) {
        pendingAgentInjectionsRef.current.delete(scopeId);
        const latestProjForResume =
          projectsRef.current.find((p) => p.id === scopeId) || targetProject;
        const lastQueued = leftover[leftover.length - 1];
        const resumeProvider =
          (lastQueued.providerId
            ? providersRef.current.find((p) => p.id === lastQueued.providerId)
            : undefined) || provider;
        const resumeModel = lastQueued.modelId || modelId;
        const resumeEffort = lastQueued.effort || effort;
        const resumePrompt = buildAgentSteeringPrompt({ messages: leftover });
        const resumeSysPrompt = buildFreshAgentSystemPrompt(latestProjForResume);
        const resumeConversation = buildOpenAiMessages(
          clearInterruptedFlags(latestProjForResume.messages),
          resumePrompt,
          resumeSysPrompt,
          {
            noContext: lastQueued.noContext,
            tempContext: lastQueued.tempContext,
            attachments: leftover.flatMap((q) => q.attachments),
          },
        );
        void runNativeAgentLoop({
          targetProject: latestProjForResume,
          baseStep: latestProjForResume.messages.length,
          conversation: resumeConversation,
          provider: resumeProvider,
          modelId: resumeModel,
          effort: resumeEffort,
          noContext: lastQueued.noContext,
          tempContext: lastQueued.tempContext,
        });
        return;
      }
    }

    if (
      completedCleanly &&
      (settingsRef.current.autoSelfLearn ?? true) &&
      runToolOutcomes.length > 0 &&
      (anyMutatedInRun || runErrorsAndGuardrails.length > 0)
    ) {
      void (async () => {
        const finalProj = projectsRef.current.find((p) => p.id === scopeId) || targetProject;
        const prompt = buildSelfLearningReflectionPrompt({
          projectName: finalProj.name,
          taskGoal: finalProj.plan?.goal || finalProj.messages.slice(-10).find((m) => m.role === 'user' && !m.isSystemTrigger)?.content || 'Выполнение задачи',
          toolOutcomes: runToolOutcomes,
          errorsOrGuardrails: runErrorsAndGuardrails,
          finalAnswer: lastVisibleAnswer,
        });
        const rawReflection = await runQuickLlmTextCompletion(prompt, provider, modelId, 16000);
        if (!rawReflection) return;
        const learned = parseReflectionRules(rawReflection);
        if (learned.length === 0) return;
        let nextRules = selfLearningRulesRef.current;
        let addedCount = 0;
        for (const item of learned) {
          const res = upsertSelfLearningRule(nextRules, {
            scope: item.scope,
            projectId: item.scope === 'project' ? scopeId : undefined,
            category: item.category,
            ruleText: item.ruleText,
            source: 'auto',
          });
          nextRules = res.rules;
          if (res.rule) addedCount += 1;
        }
        if (addedCount > 0) {
          selfLearningRulesRef.current = nextRules;
          setSelfLearningRules(nextRules);
          appendLog(
            'info',
            'agent::memory',
            `Авто-рефлексия сохранила правил самообучения: ${addedCount}`,
          );
        }
      })();
    }

    if (completedCleanly && runMcpOutcomesByServer.size > 0) {
      const finalProj = projectsRef.current.find((p) => p.id === scopeId) || targetProject;
      const lastUserPrompt =
        finalProj.plan?.goal ||
        [...finalProj.messages].reverse().find((m) => m.role === 'user' && !m.isSystemTrigger)?.content ||
        'Работа с MCP';
      runMcpPostRunReflection({
        outcomesByServer: runMcpOutcomesByServer,
        userQuery: lastUserPrompt,
        finalAnswer: lastVisibleAnswer,
        provider,
        modelId,
      });
    }

    if (!stoppedByUser && !hadFatalError && !completedCleanly) {
      setAgentLimitReachedByProject((prev) => ({ ...prev, [scopeId]: true }));
      setAgentPauseReasonByProject((prev) => ({ ...prev, [scopeId]: 'step_limit' }));
      appendLog(
        'warn',
        'agent::loop',
        `Достигнут лимит шагов (${maxSteps}) в проекте ${targetProject.name} — можно продолжить вручную`,
      );
      showToast(`Достигнут лимит ${maxSteps} шагов — нажмите «Продолжить выполнение»`);
    }
  };

  const handleContinueAgentTask = () => {
    if (mode !== 'agent') return;
    if (currentScopeSlot || currentScopeRun) {
      showToast('Агент уже выполняет задачу');
      return;
    }
    const targetProject = activeProject;
    const provider = providers.find((p) => p.id === selectedProviderId) || providers[0];
    if (provider.status === 'unavailable') {
      showToast(`Провайдер «${provider.name}» недоступен.`);
      return;
    }

    const continuePrompt =
      'Продолжай выполнение поставленной задачи с места остановки. Учитывай уже прочитанные файлы, активный план и выполненные шаги из истории выше и доведи задачу до полного завершения.';

    setAgentLimitReachedByProject((prev) => ({ ...prev, [targetProject.id]: false }));
    setAgentPauseReasonByProject((prev) => {
      if (!(targetProject.id in prev)) return prev;
      const next = { ...prev };
      delete next[targetProject.id];
      return next;
    });

    if (isTauriRuntime()) {
      const agentSystemPrompt = buildFreshAgentSystemPrompt(targetProject);
      const conversation = buildOpenAiMessages(
        targetProject.messages,
        continuePrompt,
        agentSystemPrompt,
        { noContext: false, tempContext: false, attachments: [] },
      );

      updateMessagesForScope('agent', targetProject.id, (prev) =>
        appendOrCoalesceSystemEvent(prev, {
          id: `sys-cont-${Date.now()}`,
          role: 'user',
          summary: '▶ Продолжение выполнения задачи (новый пакет шагов агента)',
          content: continuePrompt,
          timestamp: nowIsoTimestamp(),
          kind: 'agent_system',
          tone: 'running',
          inContext: true,
          temporaryContext: false,
        }),
      );

      void runNativeAgentLoop({
        targetProject,
        baseStep: targetProject.messages.length,
        conversation,
        provider,
        modelId: selectedModel,
        effort: reasoningEffort,
        noContext: false,
        tempContext: false,
      });
      return;
    }

    handleSendMessage({
      text: continuePrompt,
      noContext: false,
      tempContext: false,
      attachments: [],
    });
  };

  const cancelCiWatchForProject = (projectId: string) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, ciWatch: null } : p)),
    );
    appendLog('info', 'agent::ci_watch', `Фоновое ожидание CI отменено пользователем`);
    showToast('Фоновое ожидание CI отменено');
  };

  const tryAutoRerunTransientCiFailure = async (params: {
    project: ProjectSession;
    runId?: number;
    branch?: string;
    ciSummary: string;
    ciOutput: string;
    source: 'watch';
  }): Promise<{ restarted: boolean; attempt: number; reason: string; summary: string }> => {
    // Strictly Watch-only exception: disabled by default, never affects Build/Auto/Plan.
    if (
      params.project.policy !== 'watch' ||
      !params.project.watchConfig?.autoRerunTransientCiFailures
    ) {
      return { restarted: false, attempt: 0, reason: '', summary: '' };
    }
    const transient = detectTransientCiRunnerFailure(params.ciOutput, params.ciSummary);
    if (!transient.isTransientRunnerFailure) {
      return { restarted: false, attempt: 0, reason: transient.reason || '', summary: '' };
    }
    const runKey = `${params.runId ?? 'latest'}::${params.branch ?? params.project.gitBranch ?? ''}`;
    const prev = ciAutoRerunStateRef.current.get(params.project.id);
    const sameRun = prev && prev.runKey === runKey;
    const prevAttempts = sameRun ? prev.attempts : 0;
    const now = Date.now();
    if (sameRun && now - prev.lastRerunAt < CI_AUTO_RERUN_COOLDOWN_MS) {
      return {
        restarted: true,
        attempt: prevAttempts,
        reason: transient.reason || 'Ожидание перезапущенного раннера',
        summary: `Ожидание перезапущенных джоб CI (${prevAttempts}/${CI_AUTO_RERUN_MAX_ATTEMPTS})`,
      };
    }
    if (prevAttempts >= CI_AUTO_RERUN_MAX_ATTEMPTS) {
      appendLog(
        'warn',
        params.source === 'watch' ? 'agent::watch' : 'agent::ci_watch',
        `Достигнут лимит авто-перезапусков CI (${CI_AUTO_RERUN_MAX_ATTEMPTS}) для ${params.project.name} — передаю ошибку пользователю`,
      );
      return {
        restarted: false,
        attempt: prevAttempts,
        reason: `Исчерпан лимит авто-перезапусков (${CI_AUTO_RERUN_MAX_ATTEMPTS})`,
        summary: '',
      };
    }
    if (!isTauriRuntime()) {
      return { restarted: false, attempt: prevAttempts, reason: '', summary: '' };
    }
    try {
      const rerunRes = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
        projectId: params.project.id,
        policy: params.project.policy,
        toolName: 'git_ci_rerun_failed',
        args: {
          ...(params.project.remoteRepo
            ? { repo: normalizeRemoteRepoInput(params.project.remoteRepo) }
            : {}),
          ...(typeof params.runId === 'number' && params.runId > 0 ? { run_id: params.runId } : {}),
          ...(params.branch ? { branch: params.branch } : {}),
        },
        allowLocalShell: false,
        shellApproved: true,
        trustedAutoRelease: true,
        crossProjectReadOnly: false,
        ...(() => {
          const g = getProjectGitAuth(params.project);
          return {
            gitService: g.gitService,
            gitServiceUrl: g.gitServiceUrl,
            gitServiceToken: g.gitServiceToken,
          };
        })(),
      });
      if (rerunRes && rerunRes.status === 'ok') {
        const nextAttempt = prevAttempts + 1;
        ciAutoRerunStateRef.current.set(params.project.id, {
          runKey,
          attempts: nextAttempt,
          lastRerunAt: now,
        });
        const jobsHint =
          transient.matchedJobs.length > 0 ? ` (${transient.matchedJobs.join(', ')})` : '';
        const reason = transient.reason || 'Сбой выделения hosted-раннера GitHub Actions';
        const infoSummary = `Авто-перезапуск упавших джоб${params.runId ? ` #${params.runId}` : ''}${jobsHint} · попытка ${nextAttempt}/${CI_AUTO_RERUN_MAX_ATTEMPTS}`;
        appendLog(
          'info',
          params.source === 'watch' ? 'agent::watch' : 'agent::ci_watch',
          `[${params.project.name}] ${infoSummary} (${reason})`,
        );
        if (settingsRef.current.watchPostToChat ?? true) {
          updateMessagesForScope('agent', params.project.id, (prevMsgs) =>
            appendOrCoalesceSystemEvent(prevMsgs, {
              id: `ci-auto-rerun-${Date.now()}`,
              role: 'assistant',
              summary: `🔄 ${infoSummary}`,
              content: `**Авто-перезапуск CI [${params.project.name}]**: ${reason}${jobsHint}.\n\n${rerunRes.output}\n\n_Продолжаю отслеживать запуск (${nextAttempt}/${CI_AUTO_RERUN_MAX_ATTEMPTS}) до зелёной сборки или реальной ошибки._`,
              timestamp: nowIsoTimestamp(),
              kind: 'watch_ci',
              tone: 'running',
              runId: params.runId != null ? String(params.runId) : undefined,
              inContext: false,
              temporaryContext: false,
            }),
          );
        }
        return {
          restarted: true,
          attempt: nextAttempt,
          reason,
          summary: infoSummary,
        };
      }
      appendLog(
        'warn',
        params.source === 'watch' ? 'agent::watch' : 'agent::ci_watch',
        `Не удалось автоматически перезапустить упавшие джобы CI для ${params.project.name}: ${rerunRes?.summary || 'пустой ответ'}`,
      );
    } catch (err) {
      appendLog(
        'warn',
        params.source === 'watch' ? 'agent::watch' : 'agent::ci_watch',
        formatError(err, 'Ошибка авто-перезапуска упавших джоб CI'),
      );
    }
    return { restarted: false, attempt: prevAttempts, reason: '', summary: '' };
  };

  const pollCiWatchForProject = async (projectId: string, manual = false) => {
    if (ciPollingInFlightRef.current.has(projectId)) return;
    const targetProject = projectsRef.current.find((p) => p.id === projectId);
    const watch = targetProject?.ciWatch;
    if (!targetProject || !watch) return;

    ciPollingInFlightRef.current.add(projectId);
    try {
      let res: AgentToolExecutionResult | null = null;
      if (isTauriRuntime()) {
        res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
          projectId: targetProject.id,
          policy: targetProject.policy,
          toolName: 'git_ci_status',
          args: {
            ...(watch.repo ? { repo: normalizeRemoteRepoInput(watch.repo) } : {}),
            ...(watch.branch ? { branch: watch.branch } : {}),
            ...(typeof watch.runId === 'number' ? { run_id: watch.runId } : {}),
            ...(typeof watch.runId !== 'number' && typeof watch.minCreatedAtMs === 'number'
              ? { min_created_at_ms: watch.minCreatedAtMs }
              : {}),
            ...(typeof watch.runId !== 'number' && watch.expectedHeadSha
              ? { expected_head_sha: watch.expectedHeadSha }
              : {}),
            wait: false,
          },
          allowLocalShell: false,
          shellApproved: false,
          trustedAutoRelease: Boolean(targetProject.trustedAutoRelease),
          ...(() => {
            const g = getProjectGitAuth(targetProject);
            return {
              gitService: g.gitService,
              gitServiceUrl: g.gitServiceUrl,
              gitServiceToken: g.gitServiceToken,
            };
          })(),
        });
      }

      if (!res) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId && p.ciWatch
              ? {
                  ...p,
                  ciWatch: {
                    ...p.ciWatch,
                    pollCount: p.ciWatch.pollCount + 1,
                    lastCheckedAt: Date.now(),
                  },
                }
              : p,
          ),
        );
        if (manual) showToast('Проверка CI доступна в нативном приложении');
        return;
      }

      const parsed = parseCiToolOutcome(res.summary, res.output, res.status);
      if (parsed.phase === 'pending' || parsed.phase === 'unknown') {
        if (
          isNoFreshRunCiOutput(res.output) &&
          typeof watch.runId !== 'number' &&
          !parsed.runId &&
          Date.now() - watch.startedAt >= CI_WAIT_STALE_RUN_GRACE_MS
        ) {
          setProjects((prev) =>
            prev.map((p) => (p.id === projectId ? { ...p, ciWatch: null } : p)),
          );
          updateMessagesForScope('agent', projectId, (prev) =>
            appendOrCoalesceSystemEvent(prev, {
              id: `ci-none-${Date.now()}`,
              role: 'user',
              summary: 'ℹ️ Новый запуск CI после push не появился — фоновое ожидание завершено',
              content:
                'В течение 90 секунд после push новый запуск CI не зарегистрировался (возможно, коммит содержит директиву skip-ci или сработал фильтр путей). Предыдущие старые запуски проигнорированы, фоновое ожидание остановлено.',
              timestamp: nowIsoTimestamp(),
              kind: 'ci_build',
              tone: 'warning',
              inContext: false,
              temporaryContext: false,
            }),
          );
          appendLog('info', 'agent::ci_watch', `Новый запуск CI после push для ${targetProject.name} не появился за 90 с — ожидание снято`);
          if (manual) showToast('Новый запуск CI после push не появился — ожидание снято');
          return;
        }
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId && p.ciWatch
              ? {
                  ...p,
                  ciWatch: {
                    ...p.ciWatch,
                    runId: parsed.runId ?? p.ciWatch.runId,
                    branch: parsed.branch ?? p.ciWatch.branch,
                    webUrl: parsed.webUrl ?? p.ciWatch.webUrl,
                    statusText: parsed.statusLabel,
                    pollCount: p.ciWatch.pollCount + 1,
                    lastCheckedAt: Date.now(),
                    lastSummary: res!.summary,
                    lastOutput: res!.output.slice(0, 4000),
                  },
                }
              : p,
          ),
        );
        if (manual) {
          showToast(`CI ещё выполняется (${parsed.statusLabel})`);
        }
        return;
      }

      if (parsed.phase === 'error') {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId && p.ciWatch
              ? {
                  ...p,
                  ciWatch: {
                    ...p.ciWatch,
                    statusText: parsed.statusLabel,
                    pollCount: p.ciWatch.pollCount + 1,
                    lastCheckedAt: Date.now() + (parsed.isRateLimited ? 60_000 : 0),
                    lastSummary: res.summary,
                    lastOutput: res.output.slice(0, 4000),
                  },
                }
              : p,
          ),
        );
        if (manual) showToast(res.summary);
        return;
      }

      // CI finished (success or failure)! Check if provider slot is free to resume agent.
      const provider =
        providersRef.current.find((p) => p.id === (watch.providerId || selectedProviderId)) ||
        providersRef.current[0];
      const slotCheck = provider
        ? canAcquireProviderSlot(provider, activeSlotsRef.current)
        : { allowed: false, activeCount: 1, limit: 1 };
      const projectBusy = activeSlotsRef.current.some(
        (s) => s.scopeType === 'agent' && s.scopeId === projectId,
      );

      if (!provider || !slotCheck.allowed || projectBusy) {
        // Retry shortly once slot is free
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId && p.ciWatch
              ? {
                  ...p,
                  ciWatch: {
                    ...p.ciWatch,
                    statusText:
                      parsed.phase === 'success'
                        ? 'CI зелёный · ждём свободный слот ИИ'
                        : 'CI упал · ждём свободный слот ИИ',
                    lastCheckedAt: Date.now(),
                  },
                }
              : p,
          ),
        );
        return;
      }

      // Clear watch and wake up agent!
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, ciWatch: null } : p)),
      );

      const isSuccess = parsed.phase === 'success';
      const ciTitle = isSuccess
        ? `Сборка CI${watch.runId ? ` #${watch.runId}` : ''} прошла успешно`
        : `Сборка CI${watch.runId ? ` #${watch.runId}` : ''} упала`;
      const ciWebUrl = parsed.webUrl ?? watch.webUrl;
      const targetGitConn = resolveProjectGitConnection(targetProject, settingsRef.current);
      const ciRepoUrl = resolveProjectRepoWebUrl({
        remoteRepo: targetProject.remoteRepo,
        gitService: targetGitConn.service,
        gitServiceUrl: targetGitConn.url,
        ciRunUrl: ciWebUrl,
        ciSummaryText: `${ciTitle} ${res.summary}`,
      });
      const latestRelease =
        isSuccess && shouldWatchReleases(targetProject.watchConfig)
          ? await fetchLatestReleaseForProject(targetProject)
          : null;
      const isUnseenRelease = Boolean(
        latestRelease && isNewUnseenRelease(latestRelease, targetProject.watchState),
      );
      const releaseCorrelatesWithCi = Boolean(
        isSuccess &&
          latestRelease &&
          isUnseenRelease &&
          doesCiRunCorrelateWithRelease(
            {
              runId: parsed.runId ?? watch.runId,
              branch: parsed.branch ?? watch.branch ?? targetProject.gitBranch,
              workflowName: parsed.workflowName,
              runTitle: parsed.runTitle,
              summary: res.summary,
              output: res.output,
              expectedHeadSha: watch.expectedHeadSha,
              ciStartedAtMs: watch.startedAt,
            },
            latestRelease,
          ).correlates,
      );
      const mergedCiRelease = Boolean(
        releaseCorrelatesWithCi && shouldMergeReleaseWithCi(targetProject.watchConfig),
      );
      const showFeedReleaseNotes = shouldShowReleaseNotesInFeed({
        projectWatchConfig: targetProject.watchConfig,
        globalShowReleaseNotesInFeed: settingsRef.current.showReleaseNotesInFeed,
      });

      playUiSound(
        isSuccess ? 'response_done' : 'approval_needed',
        settingsRef.current.soundsEnabled,
      );
      notifyModelOutcome(isSuccess ? 'result' : 'error', {
        scopeType: 'agent',
        scopeId: targetProject.id,
      });
      dispatchDesktopNotification(
        isSuccess
          ? mergedCiRelease && latestRelease
            ? `mwai · CI + Релиз ${latestRelease.tagName} (${targetProject.name})`
            : `mwai · CI зелёный (${targetProject.name})`
          : `mwai · CI упал (${targetProject.name})`,
        res.summary,
        settingsRef.current.notificationsEnabled,
      );

      if (mergedCiRelease && latestRelease) {
        markProjectReleaseSeen(targetProject.id, latestRelease);
        void dispatchTriggerEvent(
          buildMergedCiReleaseTriggerPayload({
            projectId: targetProject.id,
            projectName: targetProject.name,
            ciTitle,
            ciSummary: res.summary,
            ciRunId: parsed.runId ?? watch.runId,
            ciBranch: parsed.branch ?? watch.branch ?? targetProject.gitBranch,
            ciWebUrl,
            repoUrl: ciRepoUrl,
            release: latestRelease,
          }),
        );
      } else {
        void dispatchTriggerEvent({
          kind: isSuccess ? 'ci_passed' : 'ci_failed',
          projectId: targetProject.id,
          projectName: targetProject.name,
          title: ciTitle,
          summary: res.summary,
          detailsMarkdown: isSuccess
            ? `# CI Passed · ${targetProject.name}\n\n- **Ветка:** ${parsed.branch ?? watch.branch ?? targetProject.gitBranch}\n- **Run ID:** ${parsed.runId ?? watch.runId ?? '—'}\n${ciWebUrl ? `- **Ссылка:** ${ciWebUrl}\n` : ''}\n\`\`\`\n${res.output.slice(0, 12000)}\n\`\`\`\n`
            : buildCiFailureDigestMarkdown({
                projectName: targetProject.name,
                summary: res.summary,
                rawOutput: res.output,
                runId: parsed.runId ?? watch.runId,
                branch: parsed.branch ?? watch.branch ?? targetProject.gitBranch,
                webUrl: ciWebUrl,
              }),
          url: ciWebUrl,
          repoUrl: ciRepoUrl,
        });
        if (
          isSuccess &&
          latestRelease &&
          isUnseenRelease &&
          (targetProject.policy === 'build' || targetProject.policy === 'watch')
        ) {
          markProjectReleaseSeen(targetProject.id, latestRelease);
          void dispatchTriggerEvent(
            buildReleasePublishedTriggerPayload({
              projectId: targetProject.id,
              projectName: targetProject.name,
              release: latestRelease,
              repoUrl: ciRepoUrl,
              sourceLabel: targetProject.policy === 'build' ? 'Build' : 'Watch',
            }),
          );
        }
      }
      appendLog(
        isSuccess ? 'info' : 'warn',
        'agent::ci_watch',
        `CI завершён (${parsed.phase}) для ${targetProject.name} — автоматически возобновляю агента`,
      );

      const resumePrompt = buildCiResumePrompt({
        phase: parsed.phase,
        runId: parsed.runId ?? watch.runId,
        branch: parsed.branch ?? watch.branch,
        summary: res.summary,
        output: res.output,
      });

      const freshProject = projectsRef.current.find((p) => p.id === projectId) || targetProject;
      const agentSystemPrompt = buildFreshAgentSystemPrompt(freshProject);
      const conversation = buildOpenAiMessages(
        freshProject.messages,
        resumePrompt,
        agentSystemPrompt,
        { noContext: false, tempContext: false, attachments: [] },
      );

      updateMessagesForScope('agent', projectId, (prev) => {
        let next = appendOrCoalesceSystemEvent(prev, {
          id: `ci-done-${Date.now()}`,
          role: 'user',
          summary: isSuccess
            ? `✓ Фоновый CI: сборка${watch.runId ? ` #${watch.runId}` : ''} успешна — агент продолжает работу`
            : `✗ Фоновый CI: сборка${watch.runId ? ` #${watch.runId}` : ''} упала — агент анализирует и чинит ошибку`,
          content: resumePrompt,
          timestamp: nowIsoTimestamp(),
          kind: 'ci_build',
          tone: isSuccess ? 'success' : 'error',
          runId: (parsed.runId ?? watch.runId) != null ? String(parsed.runId ?? watch.runId) : undefined,
          inContext: true,
          temporaryContext: false,
        });
        if (isSuccess && latestRelease && isUnseenRelease && showFeedReleaseNotes) {
          next = appendOrCoalesceSystemEvent(next, {
            id: `ci-done-release-${Date.now()}`,
            role: 'assistant',
            summary: mergedCiRelease
              ? `CI + Релиз ${latestRelease.tagName}`
              : `Новый релиз ${latestRelease.tagName}`,
            content: mergedCiRelease
              ? buildMergedCiReleaseFeedMarkdown({
                  prefixLabel: 'CI + Релиз',
                  projectName: targetProject.name,
                  ciSummary: res.summary,
                  release: latestRelease,
                  runUrl: ciWebUrl,
                  repoUrl: ciRepoUrl,
                  showReleaseNotes: showFeedReleaseNotes,
                })
              : buildReleaseFeedMarkdown({
                  projectName: targetProject.name,
                  release: latestRelease,
                  repoUrl: ciRepoUrl,
                  showReleaseNotes: showFeedReleaseNotes,
                  sourceModeLabel: 'Build',
                }),
            timestamp: nowIsoTimestamp(),
            kind: 'watch_release',
            tone: 'success',
            versionTag: latestRelease.tagName,
            inContext: false,
            temporaryContext: false,
          });
        }
        return next;
      });

      const modelToUse =
        watch.model ||
        (provider.models.includes(selectedModel) ? selectedModel : provider.models[0]) ||
        selectedModel;

      void runNativeAgentLoop({
        targetProject: freshProject,
        baseStep: freshProject.messages.length + 1,
        conversation,
        provider,
        modelId: modelToUse,
        effort: reasoningEffort,
        noContext: false,
        tempContext: false,
      });
    } catch (err) {
      const msg = formatError(err, 'Ошибка проверки статуса CI');
      appendLog('warn', 'agent::ci_watch', msg);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId && p.ciWatch
            ? {
                ...p,
                ciWatch: {
                  ...p.ciWatch,
                  pollCount: p.ciWatch.pollCount + 1,
                  lastCheckedAt: Date.now(),
                },
              }
            : p,
        ),
      );
      if (manual) showToast(msg);
    } finally {
      ciPollingInFlightRef.current.delete(projectId);
    }
  };

  useEffect(() => {
    const hasWatch = projects.some((p) => Boolean(p.ciWatch));
    if (!hasWatch) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const proj of projectsRef.current) {
        if (!proj.ciWatch) continue;
        const intervalMs = Math.max(8, proj.ciWatch.pollIntervalSec) * 1000;
        if (now - proj.ciWatch.lastCheckedAt >= intervalMs) {
          void pollCiWatchForProject(proj.id, false);
        }
      }
    }, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  // --- Trigger Events + Unified Multi-Channel Push (Telegram / Webhook) + Watch Mode Monitoring ---
  const executeWebhookReplyAction = (reply: ParsedWebhookReply, sourceLabel: string) => {
    if (!reply.hasReply) return;
    const ownTag = buildTelegramDeviceTag(getClientDeviceLabel());
    if (reply.targetDeviceTag && ownTag && reply.targetDeviceTag !== ownTag) {
      return;
    }
    const curProj =
      projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ||
      projectsRef.current[0];

    switch (reply.action) {
      case 'stop':
        if (curProj?.watchState?.running) {
          handleToggleWatchRunning(curProj.id, true);
        }
        stopScopeExecution(modeRef.current, curProj?.id || activeProjectIdRef.current);
        break;
      case 'build':
      case 'plan':
      case 'watch':
      case 'auto':
        if (curProj) {
          const nextPolicy = reply.action as AgentPolicy;
          const nextProjects = projectsRef.current.map((p) => {
            if (p.id !== curProj.id) return p;
            const nextPortablePolicy =
              nextPolicy === 'watch'
                ? (p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'))
                : nextPolicy;
            if (nextPolicy === 'watch') {
              return {
                ...p,
                policy: nextPolicy,
                portablePolicy: nextPortablePolicy,
                watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: true },
                watchState: { ...(p.watchState ?? createDefaultWatchState()), running: true },
              };
            }
            return {
              ...p,
              policy: nextPolicy,
              portablePolicy: nextPortablePolicy,
              ...(p.policy === 'watch'
                ? {
                    watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: false },
                    watchState: { ...(p.watchState ?? createDefaultWatchState()), running: false },
                  }
                : {}),
            };
          });
          projectsRef.current = nextProjects;
          setProjects(nextProjects);
          persistProjectPolicyToDisk(curProj.id, nextPolicy);
          setMode('agent');
        }
        break;
      case 'check':
        if (curProj) void runWatchCheckForProject(curProj.id, false, true);
        break;
      case 'ci':
        if (curProj) void runWatchCheckForProject(curProj.id, true, true);
        break;
      case 'compact':
        runManualScopeCompaction({
          scopeType: modeRef.current,
          scopeId:
            modeRef.current === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current,
          fromRemoteHost: true,
        });
        break;
      case 'status':
        appendLog('info', 'webhook::reply', `Запрошен статус через ${sourceLabel}`);
        break;
      case 'prompt':
      default:
        if (reply.text.trim()) {
          handleSendMessage({
            text: reply.text.trim(),
            noContext: false,
            tempContext: false,
            attachments: [],
            sourceDevice: sourceLabel,
            fromRemoteClient: true,
          });
        }
        break;
    }
  };

  const fetchLatestReleaseForProject = async (
    proj: ProjectSession,
  ): Promise<ProjectReleaseInfo | null> => {
    if (!isTauriRuntime()) return null;
    if (!proj.remoteRepo?.trim() && !proj.rootPath?.trim()) return null;
    try {
      const res = await invokeBackend<ProjectReleaseInfo | null>(
        'fetch_project_latest_release',
        {
          rootPath: proj.rootPath?.trim() || null,
          gitDirOverride: proj.gitDirOverride?.trim() || null,
          remoteRepo: proj.remoteRepo?.trim()
            ? normalizeRemoteRepoInput(proj.remoteRepo)
            : null,
          ...(() => {
            const g = getProjectGitAuth(proj);
            return {
              gitService: g.gitService,
              gitServiceUrl: g.gitServiceUrl,
              gitServiceToken: g.gitServiceToken,
            };
          })(),
        },
      );
      if (!res || !res.tagName?.trim() || res.draft) return null;
      return res;
    } catch {
      return null;
    }
  };

  const markProjectReleaseSeen = (projectId: string, release: ProjectReleaseInfo) => {
    const fp = buildReleaseFingerprint(release);
    const richNotes = hasRichReleaseNotes(release);
    const nowIso = new Date().toISOString();
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const prevState = p.watchState ?? createDefaultWatchState();
        return {
          ...p,
          watchState: {
            ...prevState,
            lastReleaseTag: release.tagName,
            lastReleaseFingerprint: fp || prevState.lastReleaseFingerprint,
            lastReleasePublishedAt: release.publishedAt || nowIso,
            lastReleaseHadRichNotes: richNotes,
          },
        };
      }),
    );
  };

  const dispatchTriggerEvent = async (payload: TriggerEventPayload): Promise<boolean> => {
    const cfg = settingsRef.current.telegramConfig;
    const deviceName = payload.deviceName || getClientDeviceLabel();
    const targetProj = payload.projectId
      ? projectsRef.current.find((p) => p.id === payload.projectId) ?? null
      : null;
    const targetGitConn = resolveProjectGitConnection(targetProj, settingsRef.current);
    const normalizedPayloadUrl = normalizeGitWebUrl(payload.url) || payload.url;
    const normalizedPayloadRepoUrl = payload.repoUrl?.trim()
      ? resolveProjectRepoWebUrl({
          remoteRepo: payload.repoUrl,
          gitService: targetGitConn.service,
          gitServiceUrl: targetGitConn.url,
        }) || normalizeGitWebUrl(payload.repoUrl)
      : undefined;
    const resolvedRepoUrl =
      normalizedPayloadRepoUrl ||
      resolveProjectRepoWebUrl({
        remoteRepo: targetProj?.remoteRepo,
        gitService: targetGitConn.service,
        gitServiceUrl: targetGitConn.url,
        ciRunUrl: normalizedPayloadUrl,
        ciSummaryText: `${payload.title} ${payload.summary}`,
      });
    let effectivePayload: TriggerEventPayload = {
      ...payload,
      ...(normalizedPayloadUrl ? { url: normalizedPayloadUrl } : {}),
      deviceName,
      ...(resolvedRepoUrl ? { repoUrl: resolvedRepoUrl } : {}),
    };
    appendLog('info', 'trigger::event', `[${payload.kind}] ${payload.projectName}: ${payload.title}`);

    if (
      !payload.aiAnalyzed &&
      shouldRunWatchAiAnalysis(settingsRef.current.watchAiAnalysis, payload.kind)
    ) {
      let deferredProviderName: string | null = null;
      const aiRes = await runWatchAiAnalysisForEvent({
        project: targetProj,
        projectName: payload.projectName,
        eventKind: payload.kind,
        eventTitle: payload.title,
        summary: payload.summary,
        rawDetails: payload.detailsMarkdown || payload.summary,
        branch: targetProj?.gitBranch,
        webUrl: payload.url,
        onDeferredScheduled: (provName) => {
          deferredProviderName = provName;
        },
        onDeferredResult: (deferredAi) => {
          void dispatchTriggerEvent({
            ...effectivePayload,
            title: `${payload.title} · ИИ-выжимка`,
            summary: `ИИ-разбор (${deferredAi.modelLabel}):\n${deferredAi.chatSummary.slice(0, 750)}`,
            detailsMarkdown: deferredAi.reportMarkdown,
            attachmentFilename: payload.attachmentFilename || deferredAi.filename,
            rawDetailsMarkdown: deferredAi.rawMarkdown || payload.rawDetailsMarkdown,
            rawAttachmentFilename: payload.rawAttachmentFilename || deferredAi.rawFilename,
            aiAnalyzed: true,
          });
        },
      });
      if (aiRes) {
        effectivePayload = {
          ...effectivePayload,
          aiAnalyzed: true,
          summary: `${payload.summary}\n\nИИ-разбор (${aiRes.modelLabel}):\n${aiRes.chatSummary.slice(0, 650)}`,
          detailsMarkdown: aiRes.reportMarkdown,
          attachmentFilename: payload.attachmentFilename || aiRes.filename,
          rawDetailsMarkdown: aiRes.rawMarkdown || payload.rawDetailsMarkdown,
          rawAttachmentFilename: payload.rawAttachmentFilename || aiRes.rawFilename,
        };
      } else if (deferredProviderName) {
        effectivePayload = {
          ...effectivePayload,
          summary: `${payload.summary}\n\n⏳ Провайдер «${deferredProviderName}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса.`,
        };
      }
    }

    const signedPayload: TriggerEventPayload = effectivePayload;

    const channels = getMatchingNotificationChannels(
      resolveEffectiveNotificationChannels(settingsRef.current),
      effectivePayload.kind,
      effectivePayload.projectId,
    );
    if (channels.length === 0) {
      return false;
    }

    let deliveredAny = false;
    const token = cfg?.botToken?.trim() || '';

    for (const ch of channels) {
      if (ch.type === 'telegram') {
        const chatId = (ch.telegramChatId || '')
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)[0];
        if (!chatId) continue;
        const channelWantsReleaseNotes =
          ch.id === '__legacy_telegram_default__'
            ? (cfg?.includeReleaseNotes ?? true)
            : (ch.includeReleaseNotes ?? true);
        const msgPayload: TriggerEventPayload = {
          ...(ch.includeDeviceSignature
            ? signedPayload
            : { ...effectivePayload, deviceName: undefined }),
          includeReleaseNotes: channelWantsReleaseNotes,
        };
        const plainText = formatTelegramTriggerMessage(msgPayload, cfg?.notificationTemplate);
        const htmlText = formatTelegramTriggerMessageHtml(msgPayload, cfg?.notificationTemplate);

        if (!isTauriRuntime()) {
          const previewDocs = ch.attachMarkdownDigest
            ? buildTriggerDigestAttachments(msgPayload)
            : [];
          const docsHint =
            previewDocs.length > 0
              ? `\n\n[Вложения (${previewDocs.length}): ${previewDocs.map((d) => d.filename).join(', ')}]`
              : '';
          appendLog(
            'info',
            'telegram::preview',
            `Триггер [${payload.kind}] подготовлен для канала «${ch.name}» (chat ${chatId})${previewDocs.length > 0 ? ` · файлов: ${previewDocs.length}` : ''}`,
          );
          recordTelegramHookLog({
            category: 'outgoing',
            status: 'sent',
            direction: 'out',
            chatId,
            action: payload.kind,
            summary: `[Превью · ${ch.name}] ${payload.projectName}: ${payload.title}`,
            rawPreview: `${plainText}${docsHint}`,
          });
          deliveredAny = true;
          continue;
        }
        if (!token) continue;
        try {
          const markup = buildTriggerQuickActionsMarkup(
            ch.includeDeviceSignature ? deviceName : undefined,
          );
          try {
            await invokeBackend('telegram_send_message', {
              botToken: token,
              chatId,
              text: htmlText,
              parseMode: 'HTML',
              replyMarkup: markup,
            });
          } catch (htmlErr) {
            const msg = formatError(htmlErr, '');
            if (/can't parse entities/i.test(msg)) {
              await invokeBackend('telegram_send_message', {
                botToken: token,
                chatId,
                text: plainText,
                replyMarkup: markup,
              });
            } else {
              throw htmlErr;
            }
          }
          recordTelegramHookLog({
            category: 'outgoing',
            status: 'sent',
            direction: 'out',
            chatId,
            action: payload.kind,
            summary: `[${ch.name}] ${payload.projectName}: ${payload.title}`,
            rawPreview: plainText,
          });
          const shouldAttachMd =
            Boolean(ch.attachMarkdownDigest) &&
            (Boolean(effectivePayload.detailsMarkdown) ||
              effectivePayload.kind === 'ci_failed' ||
              effectivePayload.kind === 'ci_passed' ||
              effectivePayload.kind === 'watch_alert' ||
              effectivePayload.kind === 'release_published' ||
              effectivePayload.kind === 'agent_finished');
          if (shouldAttachMd) {
            const docs = buildTriggerDigestAttachments(msgPayload);
            const sigSuffix = ch.includeDeviceSignature ? ` · ${deviceName}` : '';
            if (docs.length >= 2) {
              const groupCaption = `Сводка: ${payload.projectName} (${payload.kind}) — сырой и ИИ-отчёт${sigSuffix}`;
              const payloadDocs = docs.map((d, idx) => ({
                filename: d.filename,
                content: d.content,
                caption: idx === docs.length - 1 ? groupCaption : null,
              }));
              try {
                await invokeBackend('telegram_send_documents_group', {
                  botToken: token,
                  chatId,
                  documents: payloadDocs,
                });
              } catch {
                // Fallback for older desktop binaries without sendMediaGroup command
                for (let idx = 0; idx < docs.length; idx += 1) {
                  const d = docs[idx];
                  const label = d.kind === 'raw' ? 'Сырая сводка' : 'ИИ-отчёт';
                  await invokeBackend('telegram_send_document', {
                    botToken: token,
                    chatId,
                    filename: d.filename,
                    content: d.content,
                    caption: `${label}: ${payload.projectName} (${payload.kind})${sigSuffix}`,
                  });
                }
              }
            } else {
              const doc = docs[0];
              await invokeBackend('telegram_send_document', {
                botToken: token,
                chatId,
                filename: doc.filename,
                content: doc.content,
                caption: `Полная сводка: ${payload.projectName} (${payload.kind})${sigSuffix}`,
              });
            }
          }
          deliveredAny = true;
        } catch (err) {
          const errMsg = formatError(err, `Ошибка отправки в канал «${ch.name}»`);
          appendLog('warn', 'telegram::send', errMsg);
          recordTelegramHookLog({
            category: 'error',
            status: 'error',
            direction: 'out',
            chatId,
            action: payload.kind,
            summary: errMsg,
          });
        }
      } else if (ch.type === 'webhook') {
        const url = (ch.webhookUrl || '').trim();
        const valid = validateWebhookUrl(url);
        if (!valid.ok) continue;
        const channelWantsReleaseNotes = ch.includeReleaseNotes ?? true;
        const webhookPayload: TriggerEventPayload = {
          ...(ch.includeDeviceSignature
            ? signedPayload
            : { ...effectivePayload, deviceName: undefined }),
          includeReleaseNotes: channelWantsReleaseNotes,
        };
        const envelope = buildUnifiedNotificationEnvelope(
          webhookPayload,
          ch.includeDeviceSignature ? deviceName : null,
          ch.includeDeviceSignature,
        );
        if (!ch.attachMarkdownDigest) {
          delete envelope.detailsMarkdown;
          delete envelope.rawDetailsMarkdown;
        }
        const bodyJson = JSON.stringify(envelope, null, 2);

        if (!isTauriRuntime()) {
          recordTelegramHookLog({
            category: 'webhook',
            status: 'sent',
            direction: 'out',
            action: payload.kind,
            summary: `[Превью · ${ch.name}] ${ch.webhookMethod || 'POST'} ${url}`,
            rawPreview: bodyJson.slice(0, 4000),
          });
          deliveredAny = true;
          continue;
        }

        try {
          const resp = await invokeBackend<{ status: number; ok: boolean; body: string }>(
            'http_webhook_request',
            {
              url,
              method: ch.webhookMethod || 'POST',
              body: JSON.stringify(envelope),
              authHeaderName: ch.webhookAuthHeaderName?.trim() || null,
              authHeaderValue: ch.webhookAuthHeaderValue?.trim() || null,
              timeoutSecs: Math.max(2, Math.min(60, Number(ch.webhookTimeoutSec) || 15)),
            },
          );
          if (!resp) {
            throw new Error('Пустой ответ от HTTP-модуля вебхука.');
          }
          recordTelegramHookLog({
            category: resp.ok ? 'webhook' : 'error',
            status: resp.ok ? 'sent' : 'error',
            direction: 'out',
            action: payload.kind,
            summary: `[${ch.name}] HTTP ${resp.status} · ${payload.projectName}: ${payload.title}`,
            rawPreview: `REQUEST:\n${bodyJson.slice(0, 1800)}\n\nRESPONSE (${resp.status}):\n${(resp.body || '').slice(0, 1800)}`,
          });
          if (resp.ok) {
            deliveredAny = true;
            if (ch.webhookWaitForReply && resp.body) {
              const parsedReply = parseWebhookReplyBody(resp.body);
              if (parsedReply.hasReply) {
                recordTelegramHookLog({
                  category: 'webhook',
                  status: 'handled',
                  direction: 'in',
                  action: parsedReply.action || 'prompt',
                  summary: `[${ch.name}] Ответ от вебхука: ${(parsedReply.text || parsedReply.action || '').slice(0, 120)}`,
                  rawPreview: resp.body.slice(0, 2000),
                });
                executeWebhookReplyAction(parsedReply, `Webhook:${ch.name}`);
              }
            }
          }
        } catch (err) {
          const errMsg = formatError(err, `Ошибка вебхука «${ch.name}»`);
          appendLog('warn', 'webhook::send', errMsg);
          recordTelegramHookLog({
            category: 'error',
            status: 'error',
            direction: 'out',
            action: payload.kind,
            summary: `[${ch.name}] ${errMsg}`,
          });
        }
      }
    }

    return deliveredAny;
  };

  const handleTestNotificationChannel = async (
    channel: NotificationChannelConfig,
  ): Promise<string> => {
    const deviceName = getClientDeviceLabel();
    const activeGitConn = resolveProjectGitConnection(activeProject, settingsRef.current);
    const sampleRepoUrl = resolveProjectRepoWebUrl({
      remoteRepo: activeProject.remoteRepo,
      gitService: activeGitConn.service,
      gitServiceUrl: activeGitConn.url,
      ciRunUrl: activeProject.ciWatch?.webUrl,
    });
    const samplePayload: TriggerEventPayload = {
      kind: 'watch_alert',
      projectId: activeProject.id,
      projectName: activeProject.name,
      deviceName,
      ...(sampleRepoUrl ? { repoUrl: sampleRepoUrl } : {}),
      title: `Тест канала «${channel.name}» · mwai v${currentVersion}`,
      summary: 'Проверка единого формата уведомлений (mwai-event-v1).',
      detailsMarkdown: renderWatchDigestMarkdown({
        template: settingsRef.current.watchDigestTemplate,
        project: activeProject,
        ciStatus: activeProject.ciWatch?.statusText || 'ожидает проверки',
        overview: `Тестовая выжимка с устройства «${deviceName}» для канала «${channel.name}».`,
      }),
    };

    if (channel.type === 'telegram') {
      const token = settingsRef.current.telegramConfig?.botToken?.trim() || '';
      const chatId = (channel.telegramChatId || '')
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)[0];
      if (!chatId) throw new Error('Укажите Chat ID получателя для этого Telegram-канала.');
      if (!isTauriRuntime()) {
        recordTelegramHookLog({
          category: 'outgoing',
          status: 'sent',
          direction: 'out',
          chatId,
          action: 'test_channel',
          summary: `[Превью · ${channel.name}] Тест Telegram-канала`,
          rawPreview: formatTelegramTriggerMessage(
            samplePayload,
            settingsRef.current.telegramConfig?.notificationTemplate,
          ),
        });
        return `В веб-превью сформировано тестовое уведомление для «${channel.name}» (chat ${chatId}).`;
      }
      if (!token) throw new Error('Укажите токен Telegram-бота (@BotFather).');
      const channelPayload = channel.includeDeviceSignature
        ? samplePayload
        : { ...samplePayload, deviceName: undefined };
      const text = formatTelegramTriggerMessage(
        channelPayload,
        settingsRef.current.telegramConfig?.notificationTemplate,
      );
      const htmlText = formatTelegramTriggerMessageHtml(
        channelPayload,
        settingsRef.current.telegramConfig?.notificationTemplate,
      );
      const markup = buildTriggerQuickActionsMarkup(
        channel.includeDeviceSignature ? deviceName : undefined,
      );
      try {
        await invokeBackend('telegram_send_message', {
          botToken: token,
          chatId,
          text: htmlText,
          parseMode: 'HTML',
          replyMarkup: markup,
        });
      } catch (htmlErr) {
        const msg = formatError(htmlErr, '');
        if (/can't parse entities/i.test(msg)) {
          await invokeBackend('telegram_send_message', {
            botToken: token,
            chatId,
            text,
            replyMarkup: markup,
          });
        } else {
          throw htmlErr;
        }
      }
      recordTelegramHookLog({
        category: 'outgoing',
        status: 'sent',
        direction: 'out',
        chatId,
        action: 'test_channel',
        summary: `[${channel.name}] Тест Telegram-канала отправлен`,
        rawPreview: text,
      });
      return `Тестовое сообщение отправлено в канал «${channel.name}» (${chatId}).`;
    }

    const url = (channel.webhookUrl || '').trim();
    const valid = validateWebhookUrl(url);
    if (!valid.ok) throw new Error(valid.error || 'Некорректный URL вебхука.');
    const envelope = buildUnifiedNotificationEnvelope(
      channel.includeDeviceSignature ? samplePayload : { ...samplePayload, deviceName: undefined },
      channel.includeDeviceSignature ? deviceName : null,
      channel.includeDeviceSignature,
    );
    if (!isTauriRuntime()) {
      recordTelegramHookLog({
        category: 'webhook',
        status: 'sent',
        direction: 'out',
        action: 'test_webhook',
        summary: `[Превью · ${channel.name}] ${channel.webhookMethod || 'POST'} ${url}`,
        rawPreview: JSON.stringify(envelope, null, 2).slice(0, 3500),
      });
      return `В веб-превью сформирован JSON (mwai-event-v1) для «${channel.name}». Реальная отправка выполняется в нативном приложении mwai.`;
    }
    const resp = await invokeBackend<{ status: number; ok: boolean; body: string }>(
      'http_webhook_request',
      {
        url,
        method: channel.webhookMethod || 'POST',
        body: JSON.stringify(envelope),
        authHeaderName: channel.webhookAuthHeaderName?.trim() || null,
        authHeaderValue: channel.webhookAuthHeaderValue?.trim() || null,
        timeoutSecs: Math.max(2, Math.min(60, Number(channel.webhookTimeoutSec) || 15)),
      },
    );
    if (!resp) {
      throw new Error('Пустой ответ от HTTP-модуля вебхука.');
    }
    recordTelegramHookLog({
      category: resp.ok ? 'webhook' : 'error',
      status: resp.ok ? 'sent' : 'error',
      direction: 'out',
      action: 'test_webhook',
      summary: `[${channel.name}] Тест HTTP ${resp.status}`,
      rawPreview: (resp.body || '').slice(0, 2000),
    });
    if (!resp.ok) {
      throw new Error(`Вебхук вернул HTTP ${resp.status}: ${(resp.body || '').slice(0, 200)}`);
    }
    return `Вебхук «${channel.name}» ответил HTTP ${resp.status}${resp.body ? ` (${resp.body.slice(0, 80)})` : ''}.`;
  };

  const handleSyncTelegramCommands = async (tokenOverride?: string): Promise<string> => {
    const token = (tokenOverride ?? settingsRef.current.telegramConfig?.botToken ?? '').trim();
    if (!token) {
      throw new Error('Укажите токен Telegram-бота (от @BotFather).');
    }
    if (!isTauriRuntime()) {
      return `Список команд (${TELEGRAM_BOT_COMMANDS.length}) готов к синхронизации в нативном mwai (/menu, /build, /plan, /watch, /projects, /actions и др.).`;
    }
    const msg = await invokeBackend<string>('telegram_set_my_commands', {
      botToken: token,
      commands: TELEGRAM_BOT_COMMANDS,
    });
    telegramSyncedCommandsTokenRef.current = token;
    appendLog('info', 'telegram::commands', msg || 'Команды меню Telegram обновлены');
    return msg || `Команды бота обновлены (${TELEGRAM_BOT_COMMANDS.length}).`;
  };

  const handleTestTelegramTrigger = async (): Promise<string> => {
    const cfg = settingsRef.current.telegramConfig;
    const token = cfg?.botToken?.trim() || '';
    const chatId = (cfg?.targetChatId || '')
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)[0];
    if (!token) throw new Error('Укажите токен Telegram-бота (от @BotFather).');
    if (!chatId) throw new Error('Укажите ID пользователя или чата Telegram.');

    const deviceName = getClientDeviceLabel();
    const activeGitConn = resolveProjectGitConnection(activeProject, settingsRef.current);
    const sampleRepoUrl = resolveProjectRepoWebUrl({
      remoteRepo: activeProject.remoteRepo,
      gitService: activeGitConn.service,
      gitServiceUrl: activeGitConn.url,
      ciRunUrl: activeProject.ciWatch?.webUrl,
    });
    const samplePayload: TriggerEventPayload = {
      kind: 'watch_alert',
      projectId: activeProject.id,
      projectName: activeProject.name,
      deviceName,
      ...(sampleRepoUrl ? { repoUrl: sampleRepoUrl } : {}),
      title: `Тестовое уведомление mwai v${currentVersion}`,
      summary:
        'Связь с Telegram-ботом работает. Используйте кнопки ниже, команду /menu или ответьте текстом для управления проектами, режимами и агентом.',
      detailsMarkdown: renderWatchDigestMarkdown({
        template: settingsRef.current.watchDigestTemplate,
        project: activeProject,
        ciStatus: activeProject.ciWatch?.statusText || 'ожидает проверки',
        overview: `Тестовая выжимка с устройства «${deviceName}», прикреплённая к уведомлению Telegram в формате Markdown (.md).`,
      }),
    };

    const sampleText = formatTelegramTriggerMessage(samplePayload, cfg?.notificationTemplate);
    const sampleHtmlText = formatTelegramTriggerMessageHtml(samplePayload, cfg?.notificationTemplate);
    if (!isTauriRuntime()) {
      appendLog('info', 'telegram::test', `Тестовое сообщение и .md-файл сформированы для чата ${chatId} (веб-превью).`);
      recordTelegramHookLog({
        category: 'outgoing',
        status: 'sent',
        direction: 'out',
        chatId,
        action: 'test_trigger',
        summary: `[Превью] Тестовое уведомление · ${activeProject.name}`,
        rawPreview: sampleText,
      });
      return `В веб-превью проверены формат сообщения (с подписью устройства «${deviceName}»), интерактивное меню и .md-вложение для чата ${chatId}. В приложении на ПК/Android отправка идёт напрямую в Telegram Bot API.`;
    }

    await handleSyncTelegramCommands(token).catch(() => {});
    const quickMarkup = buildTriggerQuickActionsMarkup(deviceName);
    try {
      await invokeBackend('telegram_send_message', {
        botToken: token,
        chatId,
        text: sampleHtmlText,
        parseMode: 'HTML',
        replyMarkup: quickMarkup,
      });
    } catch (htmlErr) {
      const msg = formatError(htmlErr, '');
      if (/can't parse entities/i.test(msg)) {
        await invokeBackend('telegram_send_message', {
          botToken: token,
          chatId,
          text: sampleText,
          replyMarkup: quickMarkup,
        });
      } else {
        throw htmlErr;
      }
    }
    recordTelegramHookLog({
      category: 'outgoing',
      status: 'sent',
      direction: 'out',
      chatId,
      action: 'test_trigger',
      summary: `Тестовое уведомление · ${activeProject.name}`,
      rawPreview: sampleText,
    });
    if (cfg?.attachMarkdownDigest) {
      const doc = buildTriggerDigestAttachment(samplePayload);
      await invokeBackend('telegram_send_document', {
        botToken: token,
        chatId,
        filename: doc.filename,
        content: doc.content,
        caption: `Тестовая сводка · ${activeProject.name} · ${deviceName}`,
      });
    }
    return cfg?.attachMarkdownDigest
      ? `Тестовое сообщение (подпись: ${deviceName}), меню команд и .md-файл отправлены в чат ${chatId}.`
      : `Тестовое сообщение (подпись: ${deviceName}) и меню команд отправлены в чат ${chatId}.`;
  };

  const runWatchCheckForProject = async (
    projectId: string,
    manual = false,
    fromRemoteHost = false,
  ) => {
    if (isRemoteClientConnected() && !fromRemoteHost && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      const deviceLabel = getClientDeviceLabel();
      if (manual) showToast('Запуск проверки Watch на хосте…');
      try {
        await invokeBackend('remote_execute_command', {
          targetUrl: remoteHost,
          token: remoteTokenRef.current || null,
          deviceLabel,
          command: {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'watch_check',
            scope_type: 'agent',
            scope_id: projectId,
            source_device: deviceLabel,
          },
        });
        window.setTimeout(() => void handleSyncRemoteWorkspace(), 900);
      } catch (err) {
        if (manual) showToast(formatError(err, 'Не удалось запустить Watch на хосте'));
      }
      return;
    }

    if (watchCheckInFlightRef.current.has(projectId)) return;
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    watchCheckInFlightRef.current.add(projectId);

    try {
      let gitSummary = proj.rootPath
        ? `Локальная папка подключена (${proj.rootPath}), ветка ${proj.gitBranch}.`
        : 'Удалённый Watch-проект без локальной папки.';
      let ciSummary = proj.ciWatch?.statusText || 'нет активного CI-запуска';
      let alertsText = 'Критических сбоев не обнаружено.';
      let hasAlert = false;

      let ciAlertKey = '';
      let ciAlertUrl: string | undefined;
      let ciErrorDigestMd = '';
      let ciRunId: number | undefined;
      let ciPhase: 'pending' | 'success' | 'failure' | 'error' | 'unknown' = 'unknown';
      let parsedCiBranch: string | undefined;
      let parsedCiWorkflowName: string | undefined;
      let parsedCiRunTitle: string | undefined;
      let ciRawOutput = '';
      let latestRelease: ProjectReleaseInfo | null = null;

      if (isTauriRuntime()) {
        if (proj.rootPath.trim()) {
          try {
            const gitRes = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
              projectId: proj.id,
              policy: 'watch',
              toolName: 'git_status',
              args: {},
              allowLocalShell: false,
              shellApproved: false,
              trustedAutoRelease: false,
              ...(() => {
                const g = getProjectGitAuth(proj);
                return {
                  gitService: g.gitService,
                  gitServiceUrl: g.gitServiceUrl,
                  gitServiceToken: g.gitServiceToken,
                };
              })(),
            });
            if (gitRes?.summary) {
              gitSummary = `${gitRes.summary}\n${gitRes.output.slice(0, 800)}`.trim();
            }
          } catch {
            // Local .git is optional in Watch mode
          }
        }

        if (proj.remoteRepo || proj.rootPath.trim()) {
          const backoffUntil = watchRateLimitUntilRef.current.get(proj.id) ?? 0;
          if (!manual && Date.now() < backoffUntil) {
            ciSummary = `Пауза опроса GitHub API (лимит запросов до ${new Date(backoffUntil).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })})`;
          } else {
            try {
              const ciRes = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                projectId: proj.id,
                policy: 'watch',
                toolName: 'git_ci_status',
                args: {
                  ...(proj.remoteRepo ? { repo: normalizeRemoteRepoInput(proj.remoteRepo) } : {}),
                  limit: 5,
                  wait: false,
                },
                allowLocalShell: false,
                shellApproved: false,
                trustedAutoRelease: false,
                ...(() => {
                  const g = getProjectGitAuth(proj);
                  return {
                    gitService: g.gitService,
                    gitServiceUrl: g.gitServiceUrl,
                    gitServiceToken: g.gitServiceToken,
                  };
                })(),
              });
              if (ciRes && ciRes.status !== 'blocked') {
                const parsed = parseCiToolOutcome(ciRes.summary, ciRes.output, ciRes.status);
                ciPhase = parsed.phase;
                ciRunId = parsed.runId;
                ciAlertUrl = parsed.webUrl;
                parsedCiBranch = parsed.branch;
                parsedCiWorkflowName = parsed.workflowName;
                parsedCiRunTitle = parsed.runTitle;
                ciRawOutput = ciRes.output;
                const refHint =
                  parsed.branch && !ciRes.summary.includes(parsed.branch)
                    ? ` (${parsed.branch})`
                    : '';
                ciSummary = `${parsed.statusLabel} — ${ciRes.summary}${refHint}`;
                if (parsed.phase === 'failure') {
                  const autoRerun = await tryAutoRerunTransientCiFailure({
                    project: proj,
                    runId: parsed.runId,
                    branch: parsed.branch ?? proj.gitBranch,
                    ciSummary: ciRes.summary,
                    ciOutput: ciRes.output,
                    source: 'watch',
                  });
                  if (autoRerun.restarted) {
                    ciPhase = 'pending';
                    hasAlert = false;
                    ciSummary = `Авто-перезапуск упавших джоб CI (${autoRerun.attempt}/${CI_AUTO_RERUN_MAX_ATTEMPTS}) — ${autoRerun.reason}`;
                    alertsText = `Временный сбой раннера GitHub Actions (${autoRerun.reason}) — упавшие джобы автоматически перезапущены (${autoRerun.attempt}/${CI_AUTO_RERUN_MAX_ATTEMPTS}). Продолжаю следить до результата.`;
                  } else {
                    hasAlert = true;
                    ciAlertKey = String(parsed.runId || ciRes.summary);
                    alertsText = `Обнаружен сбой CI: ${ciRes.summary}\n\n${ciRes.output.slice(0, 12000)}`;
                    ciErrorDigestMd = buildCiFailureDigestMarkdown({
                      projectName: proj.name,
                      summary: ciRes.summary,
                      rawOutput: ciRes.output,
                      runId: parsed.runId,
                      branch: parsed.branch ?? proj.gitBranch,
                      webUrl: parsed.webUrl,
                    });
                  }
                } else if (parsed.phase === 'error') {
                  alertsText = `Не удалось проверить CI (это НЕ падение сборки): ${ciRes.summary}\n\n${ciRes.output.slice(0, 2000)}`;
                  if (parsed.isRateLimited) {
                    watchRateLimitUntilRef.current.set(proj.id, Date.now() + 5 * 60_000);
                  }
                } else if (parsed.phase === 'success') {
                  watchRateLimitUntilRef.current.delete(proj.id);
                  ciAutoRerunStateRef.current.delete(proj.id);
                }
              }
            } catch (ciErr) {
              ciSummary = `Ошибка проверки CI — ${formatError(ciErr, 'недоступен API')}`;
              alertsText = ciSummary;
            }
          }

          if (shouldWatchReleases(proj.watchConfig)) {
            latestRelease = await fetchLatestReleaseForProject(proj);
          }
        }
      } else {
        const filesCount = proj.files.length;
        gitSummary = proj.remoteRepo
          ? `Удалённый репозиторий ${proj.remoteRepo}, ветка ${proj.gitBranch}, узлов в дереве: ${filesCount}.`
          : `Локальный проект ${proj.name}, ветка ${proj.gitBranch}, узлов в дереве: ${filesCount}.`;
      }

      const nowIso = new Date().toISOString();
      const digestMd = renderWatchDigestMarkdown({
        template: settingsRef.current.watchDigestTemplate || DEFAULT_WATCH_DIGEST_TEMPLATE,
        project: proj,
        updatedAt: nowIso,
        ciStatus: ciSummary,
        overview: proj.remoteRepo
          ? `Наблюдение в режиме «Только чтение» за ${proj.remoteRepo} (ветка ${proj.gitBranch}).`
          : `Наблюдение в режиме «Только чтение» за проектом ${proj.name} (ветка ${proj.gitBranch}).`,
        recentChanges: gitSummary,
        alerts: alertsText,
      });

      const slug = sanitizeProjectSlug(proj.name || proj.id);
      const baseDir = settingsRef.current.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER;
      saveKnowledgeDocLocalMirror(slug, 'OVERVIEW.md', digestMd);
      let savedPath = `${baseDir}/${slug}/OVERVIEW.md`;

      if (isTauriRuntime()) {
        try {
          const p = await invokeBackend<string>('save_project_knowledge_doc', {
            baseFolder: baseDir,
            projectSlug: slug,
            relativeFile: 'OVERVIEW.md',
            content: digestMd,
          });
          if (p) savedPath = p;
        } catch (err) {
          appendLog('warn', 'watch::knowledge', formatError(err, 'Не удалось сохранить OVERVIEW.md'));
        }
      }

      const ciAutoRerunTriggered = !hasAlert && ciSummary.startsWith('Авто-перезапуск упавших джоб CI');
      const ciCheckFailed =
        !hasAlert && !ciAutoRerunTriggered && alertsText !== 'Критических сбоев не обнаружено.';
      const summaryLine = hasAlert
        ? `Сбой CI: ${ciSummary.slice(0, 120)} (${formatTime()})`
        : ciAutoRerunTriggered
          ? `🔄 ${ciSummary.slice(0, 110)} (${formatTime()})`
          : ciCheckFailed
            ? `Ошибка проверки: ${ciSummary.slice(0, 120)} (${formatTime()})`
            : `OK · ${ciSummary.slice(0, 90)} (${formatTime()})`;

      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const prevState = p.watchState ?? createDefaultWatchState();
          return {
            ...p,
            watchState: {
              ...prevState,
              checkCount: prevState.checkCount + 1,
              lastCheckAt: nowIso,
              lastDigestAt: nowIso,
              lastDigestPath: savedPath,
              lastSummary: summaryLine,
              lastError: ciCheckFailed ? ciSummary : null,
            },
          };
        }),
      );

      setWatchDigestModal((prev) =>
        prev && prev.open && prev.projectId === projectId
          ? { ...prev, filePath: savedPath, markdown: digestMd }
          : prev,
      );

      appendLog(ciCheckFailed ? 'warn' : 'info', 'agent::watch', `Watch [${proj.name}]: ${summaryLine}`);

      const persistWatchCiStateMap = () => {
        try {
          if (typeof localStorage === 'undefined') return;
          const obj: Record<string, { runId?: number; phase: string; key: string }> = {};
          watchLastCiStateRef.current.forEach((val, k) => {
            obj[k] = val;
          });
          localStorage.setItem('mwai_watch_ci_state_v1', JSON.stringify(obj));
        } catch {
          // ignore storage errors
        }
      };

      const watchGitConn = resolveProjectGitConnection(proj, settingsRef.current);
      const ciRepoUrl = resolveProjectRepoWebUrl({
        remoteRepo: proj.remoteRepo,
        gitService: watchGitConn.service,
        gitServiceUrl: watchGitConn.url,
        ciRunUrl: ciAlertUrl,
        ciSummaryText: ciSummary,
      });

      const shouldPostToChat = settingsRef.current.watchPostToChat ?? true;
      const showFeedReleaseNotes = shouldShowReleaseNotesInFeed({
        projectWatchConfig: proj.watchConfig,
        globalShowReleaseNotesInFeed: settingsRef.current.showReleaseNotesInFeed,
      });
      const hadReleaseBaseline = Boolean(
        proj.watchState?.lastReleaseFingerprint || proj.watchState?.lastReleaseTag,
      );
      let hasUnseenRelease = Boolean(
        latestRelease && isNewUnseenRelease(latestRelease, proj.watchState),
      );
      let releaseHandledByCiMerge = false;
      const prevCi = watchLastCiStateRef.current.get(proj.id);
      const hadBaseline = Boolean(prevCi);
      const nextCiKey = ciAlertKey || (ciRunId ? String(ciRunId) : ciSummary);
      const hasNewRunId = Boolean(ciRunId && prevCi?.runId && prevCi.runId !== ciRunId);
      const phaseChanged = Boolean(prevCi && prevCi.phase !== ciPhase);

      if (hasAlert) {
        const isNewFailure =
          !prevCi || prevCi.phase !== 'failure' || hasNewRunId || prevCi.key !== nextCiKey;
        watchLastCiStateRef.current.set(proj.id, {
          runId: ciRunId,
          phase: 'failure',
          key: nextCiKey,
        });
        persistWatchCiStateMap();
        const isUnchangedManualFail = manual && hadBaseline && !isNewFailure;
        if (!manual && hadBaseline && isNewFailure) {
          notifyModelOutcome('error', { scopeType: 'agent', scopeId: proj.id });
        }
        if (isUnchangedManualFail) {
          const checkedLabel = formatTime();
          if (shouldPostToChat) {
            let wasUpdated = false;
            updateMessagesForScope('agent', proj.id, (prev) => {
              const res = updateWatchMessageInPlace({
                messages: prev,
                kindPrefix: 'watch-alert-',
                ciSummary,
                checkedTimeLabel: checkedLabel,
                updatedAtIso: nowIsoTimestamp(),
              });
              wasUpdated = res.updated;
              if (res.updated) return res.messages;
              return appendOrCoalesceSystemEvent(prev, {
                id: `watch-alert-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: сбой CI всё ещё актуален (${checkedLabel}) — ${ciSummary}`,
                content: buildWatchCiNotificationMarkdown({
                  prefixLabel: 'Watch',
                  projectName: proj.name,
                  summary: ciSummary,
                  runUrl: ciAlertUrl,
                  repoUrl: ciRepoUrl,
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_ci',
                tone: 'error',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                inContext: false,
                temporaryContext: false,
              });
            });
            showToast(
              wasUpdated
                ? `Watch [${proj.name}]: статус без изменений (${checkedLabel})`
                : `Watch [${proj.name}]: ${ciSummary}`,
            );
          } else {
            showToast(`Watch [${proj.name}]: статус без изменений (${checkedLabel})`);
          }
        } else if (manual || (hadBaseline && isNewFailure)) {
          const applyFailOverview = (aiReport: WatchAiReportResult) => {
            const enrichedOverview = renderWatchDigestMarkdown({
              template: settingsRef.current.watchDigestTemplate || DEFAULT_WATCH_DIGEST_TEMPLATE,
              project: proj,
              updatedAt: nowIso,
              ciStatus: ciSummary,
              overview: proj.remoteRepo
                ? `Наблюдение в режиме «Только чтение» за ${proj.remoteRepo} (ветка ${proj.gitBranch}).`
                : `Наблюдение в режиме «Только чтение» за проектом ${proj.name} (ветка ${proj.gitBranch}).`,
              recentChanges: gitSummary,
              alerts: `${aiReport.chatSummary}\n\n_Полный готовый отчёт (${aiReport.modelLabel}): \`${aiReport.savedPath}\`_`,
            });
            saveKnowledgeDocLocalMirror(slug, 'OVERVIEW.md', enrichedOverview);
            if (isTauriRuntime()) {
              void invokeBackend<string>('save_project_knowledge_doc', {
                baseFolder: baseDir,
                projectSlug: slug,
                relativeFile: 'OVERVIEW.md',
                content: enrichedOverview,
              }).catch(() => {});
            }
            setWatchDigestModal((prev) =>
              prev && prev.open && prev.projectId === projectId
                ? { ...prev, markdown: enrichedOverview }
                : prev,
            );
          };

          let deferredFailProvider: string | null = null;
          let failAiReason: string | null = null;
          const aiFailReport = await runWatchAiAnalysisForEvent({
            project: proj,
            projectName: proj.name,
            eventKind: 'ci_failed',
            eventTitle: 'Watch обнаружил падение CI',
            summary: ciSummary,
            rawDetails: ciErrorDigestMd || alertsText,
            branch: proj.gitBranch,
            runId: ciRunId,
            webUrl: ciAlertUrl,
            onFailureReason: (reason) => {
              failAiReason = reason;
            },
            onDeferredScheduled: (provName) => {
              deferredFailProvider = provName;
            },
            onDeferredResult: (deferredReport) => {
              applyFailOverview(deferredReport);
              if (shouldPostToChat) {
                const linkedProj = ciRepoUrl ? `[${proj.name}](${ciRepoUrl})` : proj.name;
                const aiLinks = [
                  ciAlertUrl ? `[Открыть запуск на GitHub](${ciAlertUrl})` : '',
                  ciRepoUrl && ciRepoUrl !== ciAlertUrl ? `[Открыть репозиторий](${ciRepoUrl})` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                updateMessagesForScope('agent', proj.id, (prev) =>
                  appendOrCoalesceSystemEvent(prev, {
                    id: `watch-alert-ai-${Date.now()}`,
                    role: 'assistant',
                    summary: `Watch: отложенная ИИ-выжимка по сбою CI (${deferredReport.modelLabel})`,
                    content: `**ИИ-выжимка Watch [${linkedProj}]** (\`${deferredReport.modelLabel}\`):\n\n${deferredReport.chatSummary}${aiLinks ? `\n\n${aiLinks}` : ''}\n\n_Отчёты .md сохранены: ИИ \`${deferredReport.savedPath}\`${deferredReport.rawMarkdown ? ` · сырой \`${deferredReport.rawSavedPath}\`` : ''}_`,
                    timestamp: nowIsoTimestamp(),
                    kind: 'watch_ai',
                    tone: 'error',
                    runId: ciRunId != null ? String(ciRunId) : undefined,
                    inContext: false,
                    temporaryContext: false,
                  }),
                );
              }
              void dispatchTriggerEvent({
                kind: 'ci_failed',
                projectId: proj.id,
                projectName: proj.name,
                title: 'Watch: ИИ-разбор падения CI',
                summary: `ИИ-разбор (${deferredReport.modelLabel}):\n${deferredReport.chatSummary.slice(0, 750)}`,
                actionRequired:
                  'перешлите готовые вложенные .md-файлы (сырой и ИИ-отчёт) агенту или отправьте команду на исправление.',
                detailsMarkdown: deferredReport.reportMarkdown,
                attachmentFilename: deferredReport.filename,
                rawDetailsMarkdown: deferredReport.rawMarkdown || undefined,
                rawAttachmentFilename: deferredReport.rawFilename,
                url: ciAlertUrl,
                repoUrl: ciRepoUrl,
                aiAnalyzed: true,
              });
            },
          });
          if (aiFailReport) {
            applyFailOverview(aiFailReport);
          }
          if (shouldPostToChat) {
            const aiChatBlock = aiFailReport
              ? `\n\n---\n**Первичный ИИ-разбор** (\`${aiFailReport.modelLabel}\`):\n\n${aiFailReport.chatSummary}\n\n_Отчёты .md сохранены: ИИ \`${aiFailReport.savedPath}\`${aiFailReport.rawMarkdown ? ` · сырой \`${aiFailReport.rawSavedPath}\`` : ''}_`
              : deferredFailProvider
                ? `\n\n_⏳ Провайдер «${deferredFailProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса._`
                : failAiReason
                  ? `\n\n_⚠️ Первичный ИИ-разбор не выполнен: ${failAiReason}._`
                  : '';
            updateMessagesForScope('agent', proj.id, (prev) =>
              appendOrCoalesceSystemEvent(prev, {
                id: `watch-alert-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: обнаружен сбой CI — ${ciSummary}`,
                content: buildWatchCiNotificationMarkdown({
                  prefixLabel: 'Watch',
                  projectName: proj.name,
                  summary: ciSummary,
                  runUrl: ciAlertUrl,
                  repoUrl: ciRepoUrl,
                  aiChatBlock,
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_ci',
                tone: 'error',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                inContext: false,
                temporaryContext: false,
              }),
            );
          }
          void dispatchTriggerEvent({
            kind: 'ci_failed',
            projectId: proj.id,
            projectName: proj.name,
            title: 'Watch обнаружил падение CI',
            summary: aiFailReport
              ? `${ciSummary}\n\nИИ-разбор (${aiFailReport.modelLabel}):\n${aiFailReport.chatSummary.slice(0, 650)}`
              : deferredFailProvider
                ? `${ciSummary}\n\n⏳ Провайдер «${deferredFailProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса.`
                : failAiReason
                  ? `${ciSummary}\n\n⚠️ ИИ-разбор не выполнен: ${failAiReason}.`
                  : ciSummary,
            actionRequired: 'перешлите готовые вложенные .md-файлы (сырой и ИИ-отчёт) агенту или отправьте команду на исправление.',
            detailsMarkdown: aiFailReport?.reportMarkdown || ciErrorDigestMd || digestMd,
            attachmentFilename: aiFailReport?.filename,
            rawDetailsMarkdown: aiFailReport?.rawMarkdown || undefined,
            rawAttachmentFilename: aiFailReport?.rawFilename,
            url: ciAlertUrl,
            repoUrl: ciRepoUrl,
            aiAnalyzed: true,
          });
        }
      } else if (!ciCheckFailed && ciPhase === 'pending') {
        watchLastCiStateRef.current.set(proj.id, {
          runId: ciRunId,
          phase: 'pending',
          key: nextCiKey,
        });
        persistWatchCiStateMap();
        const isUnchangedManualPending = manual && hadBaseline && !hasNewRunId && !phaseChanged;
        if (isUnchangedManualPending) {
          const checkedLabel = formatTime();
          if (shouldPostToChat) {
            let wasUpdated = false;
            updateMessagesForScope('agent', proj.id, (prev) => {
              const res = updateWatchMessageInPlace({
                messages: prev,
                kindPrefix: 'watch-pending-',
                ciSummary,
                checkedTimeLabel: checkedLabel,
                updatedAtIso: nowIsoTimestamp(),
              });
              wasUpdated = res.updated;
              if (res.updated) return res.messages;
              return appendOrCoalesceSystemEvent(prev, {
                id: `watch-pending-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: CI всё ещё выполняется (${checkedLabel}) — ${ciSummary}`,
                content: buildWatchCiNotificationMarkdown({
                  prefixLabel: 'Watch',
                  projectName: proj.name,
                  summary: `запущен новый Actions/CI — ${ciSummary}`,
                  runUrl: ciAlertUrl,
                  repoUrl: ciRepoUrl,
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_ci',
                tone: 'running',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                inContext: false,
                temporaryContext: false,
              });
            });
            showToast(
              wasUpdated
                ? `Watch [${proj.name}]: статус без изменений (${checkedLabel})`
                : `Watch [${proj.name}]: ${ciSummary}`,
            );
          } else {
            showToast(`Watch [${proj.name}]: статус без изменений (${checkedLabel})`);
          }
        } else if (manual || (hadBaseline && (hasNewRunId || phaseChanged))) {
          let deferredPendingProvider: string | null = null;
          const aiPendingReport = await runWatchAiAnalysisForEvent({
            project: proj,
            projectName: proj.name,
            eventKind: 'watch_alert',
            eventTitle: 'Watch: запущен новый CI',
            summary: ciSummary,
            rawDetails: `${ciSummary}\n\n${gitSummary}`,
            branch: proj.gitBranch,
            runId: ciRunId,
            webUrl: ciAlertUrl,
            onDeferredScheduled: (provName) => {
              deferredPendingProvider = provName;
            },
            onDeferredResult: (deferredReport) => {
              if (shouldPostToChat) {
                const linkedProj = ciRepoUrl ? `[${proj.name}](${ciRepoUrl})` : proj.name;
                const aiLinks = [
                  ciAlertUrl ? `[Открыть запуск на GitHub](${ciAlertUrl})` : '',
                  ciRepoUrl && ciRepoUrl !== ciAlertUrl ? `[Открыть репозиторий](${ciRepoUrl})` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                updateMessagesForScope('agent', proj.id, (prev) =>
                  appendOrCoalesceSystemEvent(prev, {
                    id: `watch-pending-ai-${Date.now()}`,
                    role: 'assistant',
                    summary: `Watch: отложенные замечания наблюдателя (${deferredReport.modelLabel})`,
                    content: `**Замечания наблюдателя [${linkedProj}]** (\`${deferredReport.modelLabel}\`):\n\n${deferredReport.chatSummary}${aiLinks ? `\n\n${aiLinks}` : ''}\n\n_Отчёты .md: ИИ \`${deferredReport.savedPath}\`${deferredReport.rawMarkdown ? ` · сырой \`${deferredReport.rawSavedPath}\`` : ''}_`,
                    timestamp: nowIsoTimestamp(),
                    kind: 'watch_ai',
                    tone: 'info',
                    runId: ciRunId != null ? String(ciRunId) : undefined,
                    inContext: false,
                    temporaryContext: false,
                  }),
                );
              }
              void dispatchTriggerEvent({
                kind: 'watch_alert',
                projectId: proj.id,
                projectName: proj.name,
                title: 'Watch: ИИ-выжимка по запуску CI',
                summary: `ИИ-разбор (${deferredReport.modelLabel}):\n${deferredReport.chatSummary.slice(0, 750)}`,
                detailsMarkdown: deferredReport.reportMarkdown,
                attachmentFilename: deferredReport.filename,
                rawDetailsMarkdown: deferredReport.rawMarkdown || undefined,
                rawAttachmentFilename: deferredReport.rawFilename,
                url: ciAlertUrl,
                repoUrl: ciRepoUrl,
                aiAnalyzed: true,
              });
            },
          });
          if (shouldPostToChat) {
            const aiChatBlock = aiPendingReport
              ? `\n\n---\n**Замечания наблюдателя** (\`${aiPendingReport.modelLabel}\`):\n\n${aiPendingReport.chatSummary}\n\n_Отчёты .md: ИИ \`${aiPendingReport.savedPath}\`${aiPendingReport.rawMarkdown ? ` · сырой \`${aiPendingReport.rawSavedPath}\`` : ''}_`
              : deferredPendingProvider
                ? `\n\n_⏳ Провайдер «${deferredPendingProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса._`
                : '';
            updateMessagesForScope('agent', proj.id, (prev) =>
              appendOrCoalesceSystemEvent(prev, {
                id: `watch-pending-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: выполняется CI — ${ciSummary}`,
                content: buildWatchCiNotificationMarkdown({
                  prefixLabel: 'Watch',
                  projectName: proj.name,
                  summary: `запущен новый Actions/CI — ${ciSummary}`,
                  runUrl: ciAlertUrl,
                  repoUrl: ciRepoUrl,
                  aiChatBlock,
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_ci',
                tone: 'running',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                inContext: false,
                temporaryContext: false,
              }),
            );
          }
          void dispatchTriggerEvent({
            kind: 'watch_alert',
            projectId: proj.id,
            projectName: proj.name,
            title: 'Watch: запущен новый CI',
            summary: aiPendingReport
              ? `${ciSummary}\n\nИИ-разбор (${aiPendingReport.modelLabel}):\n${aiPendingReport.chatSummary.slice(0, 650)}`
              : deferredPendingProvider
                ? `${ciSummary}\n\n⏳ Провайдер «${deferredPendingProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса.`
                : ciSummary,
            detailsMarkdown: aiPendingReport?.reportMarkdown,
            attachmentFilename: aiPendingReport?.filename,
            rawDetailsMarkdown: aiPendingReport?.rawMarkdown || undefined,
            rawAttachmentFilename: aiPendingReport?.rawFilename,
            url: ciAlertUrl,
            repoUrl: ciRepoUrl,
            aiAnalyzed: true,
          });
        }
        if (manual && !isUnchangedManualPending) {
          showToast(`Watch [${proj.name}]: ${ciSummary}`);
        }
      } else if (!ciCheckFailed && ciPhase === 'success') {
        const recoveredFromFailure = prevCi?.phase === 'failure';
        const isNotableSuccess =
          hadBaseline && (hasNewRunId || prevCi?.phase === 'pending' || recoveredFromFailure);
        watchLastCiStateRef.current.set(proj.id, {
          runId: ciRunId,
          phase: 'success',
          key: nextCiKey,
        });
        persistWatchCiStateMap();
        const isUnchangedManualSuccess =
          manual &&
          hadBaseline &&
          !hasNewRunId &&
          !phaseChanged &&
          !recoveredFromFailure &&
          !hasUnseenRelease;
        if (!manual && isNotableSuccess) {
          notifyModelOutcome('result', { scopeType: 'agent', scopeId: proj.id });
        }
        if (isUnchangedManualSuccess) {
          const checkedLabel = formatTime();
          if (shouldPostToChat) {
            let wasUpdated = false;
            updateMessagesForScope('agent', proj.id, (prev) => {
              const res = updateWatchMessageInPlace({
                messages: prev,
                kindPrefix: 'watch-ok-',
                ciSummary,
                checkedTimeLabel: checkedLabel,
                updatedAtIso: nowIsoTimestamp(),
              });
              wasUpdated = res.updated;
              if (res.updated) return res.messages;
              return appendOrCoalesceSystemEvent(prev, {
                id: `watch-ok-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: сборка всё ещё успешна (${checkedLabel}) — ${ciSummary}`,
                content: buildWatchCiNotificationMarkdown({
                  prefixLabel: 'Watch: сборка успешно завершена',
                  projectName: proj.name,
                  summary: ciSummary,
                  runUrl: ciAlertUrl,
                  repoUrl: ciRepoUrl,
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_ci',
                tone: 'success',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                inContext: false,
                temporaryContext: false,
              });
            });
            showToast(
              wasUpdated
                ? `Watch [${proj.name}]: статус без изменений (${checkedLabel})`
                : `Watch [${proj.name}]: ${ciSummary}`,
            );
          } else {
            showToast(`Watch [${proj.name}]: статус без изменений (${checkedLabel})`);
          }
        } else if (manual || isNotableSuccess) {
          const title = recoveredFromFailure
            ? 'Watch: сборка восстановлена'
            : 'Watch: сборка успешно завершена';
          // Right after a release workflow finishes, GitHub's releases/latest endpoint can lag 1-2s
          // behind `publish-release` completing. If this run looks like a tag/release build and we
          // haven't seen a rich new release yet, do one brief retry before correlating.
          const looksLikeTagOrReleaseRun =
            /^v?\d+\.\d+\.\d+/i.test((parsedCiBranch ?? '').trim()) ||
            /\b(release|publish|tag)\b|релиз|\bv\d+\.\d+\.\d+/i.test(
              `${parsedCiWorkflowName ?? ''} ${parsedCiRunTitle ?? ''} ${ciSummary}`,
            );
          if (
            shouldWatchReleases(proj.watchConfig) &&
            looksLikeTagOrReleaseRun &&
            (!latestRelease || !hasUnseenRelease || isStubReleaseBody(latestRelease.tagName, latestRelease.body))
          ) {
            await new Promise((resolve) => window.setTimeout(resolve, 1500));
            const refreshedRelease = await fetchLatestReleaseForProject(proj);
            if (refreshedRelease) {
              latestRelease = refreshedRelease;
              hasUnseenRelease = isNewUnseenRelease(latestRelease, proj.watchState);
            }
          }
          const canCorrelateRelease = Boolean(
            latestRelease &&
              shouldWatchReleases(proj.watchConfig) &&
              shouldMergeReleaseWithCi(proj.watchConfig) &&
              (hasUnseenRelease || manual) &&
              doesCiRunCorrelateWithRelease(
                {
                  runId: ciRunId,
                  branch: parsedCiBranch ?? proj.gitBranch,
                  workflowName: parsedCiWorkflowName,
                  runTitle: parsedCiRunTitle,
                  summary: ciSummary,
                  output: ciRawOutput,
                },
                latestRelease,
              ).correlates,
          );
          if (canCorrelateRelease && latestRelease) {
            releaseHandledByCiMerge = true;
            markProjectReleaseSeen(proj.id, latestRelease);
          }
          const mergedReleaseForSuccess = canCorrelateRelease ? latestRelease : null;
          let deferredSuccessProvider: string | null = null;
          const aiSuccessReport = await runWatchAiAnalysisForEvent({
            project: proj,
            projectName: proj.name,
            eventKind: 'ci_passed',
            eventTitle: mergedReleaseForSuccess
              ? `${title} + Релиз ${mergedReleaseForSuccess.tagName}`
              : title,
            summary: ciSummary,
            rawDetails: `${title}\n${ciSummary}\n\n${gitSummary}\n\n${digestMd}`,
            branch: proj.gitBranch,
            runId: ciRunId,
            webUrl: ciAlertUrl,
            onDeferredScheduled: (provName) => {
              deferredSuccessProvider = provName;
            },
            onDeferredResult: (deferredReport) => {
              if (shouldPostToChat) {
                const linkedProj = ciRepoUrl ? `[${proj.name}](${ciRepoUrl})` : proj.name;
                const aiLinks = [
                  ciAlertUrl ? `[Открыть запуск на GitHub](${ciAlertUrl})` : '',
                  ciRepoUrl && ciRepoUrl !== ciAlertUrl ? `[Открыть репозиторий](${ciRepoUrl})` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                updateMessagesForScope('agent', proj.id, (prev) =>
                  appendOrCoalesceSystemEvent(prev, {
                    id: `watch-ok-ai-${Date.now()}`,
                    role: 'assistant',
                    summary: `Watch: отложенный ИИ-отчёт по сборке (${deferredReport.modelLabel})`,
                    content: `**Отчёт наблюдателя [${linkedProj}]** (\`${deferredReport.modelLabel}\`):\n\n${deferredReport.chatSummary}${aiLinks ? `\n\n${aiLinks}` : ''}\n\n_Отчёты .md: ИИ \`${deferredReport.savedPath}\`${deferredReport.rawMarkdown ? ` · сырой \`${deferredReport.rawSavedPath}\`` : ''}_`,
                    timestamp: nowIsoTimestamp(),
                    kind: 'watch_ai',
                    tone: 'success',
                    runId: ciRunId != null ? String(ciRunId) : undefined,
                    inContext: false,
                    temporaryContext: false,
                  }),
                );
              }
              void dispatchTriggerEvent({
                kind: 'ci_passed',
                projectId: proj.id,
                projectName: proj.name,
                title: `${title} · ИИ-выжимка`,
                summary: `ИИ-разбор (${deferredReport.modelLabel}):\n${deferredReport.chatSummary.slice(0, 750)}`,
                detailsMarkdown: deferredReport.reportMarkdown,
                attachmentFilename: deferredReport.filename,
                rawDetailsMarkdown: deferredReport.rawMarkdown || undefined,
                rawAttachmentFilename: deferredReport.rawFilename,
                url: ciAlertUrl,
                repoUrl: ciRepoUrl,
                aiAnalyzed: true,
              });
            },
          });
          if (shouldPostToChat) {
            const aiChatBlock = aiSuccessReport
              ? `\n\n---\n**Отчёт наблюдателя** (\`${aiSuccessReport.modelLabel}\`):\n\n${aiSuccessReport.chatSummary}\n\n_Отчёты .md: ИИ \`${aiSuccessReport.savedPath}\`${aiSuccessReport.rawMarkdown ? ` · сырой \`${aiSuccessReport.rawSavedPath}\`` : ''}_`
              : deferredSuccessProvider
                ? `\n\n_⏳ Провайдер «${deferredSuccessProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса._`
                : '';
            updateMessagesForScope('agent', proj.id, (prev) =>
              appendOrCoalesceSystemEvent(prev, {
                id: `watch-ok-${Date.now()}`,
                role: 'assistant',
                summary: mergedReleaseForSuccess
                  ? `${title} + Релиз ${mergedReleaseForSuccess.tagName} — ${ciSummary}`
                  : `${title} — ${ciSummary}`,
                content: mergedReleaseForSuccess
                  ? buildMergedCiReleaseFeedMarkdown({
                      prefixLabel: title,
                      projectName: proj.name,
                      ciSummary,
                      release: mergedReleaseForSuccess,
                      runUrl: ciAlertUrl,
                      repoUrl: ciRepoUrl,
                      showReleaseNotes: showFeedReleaseNotes,
                      aiChatBlock,
                    })
                  : buildWatchCiNotificationMarkdown({
                      prefixLabel: title,
                      projectName: proj.name,
                      summary: ciSummary,
                      runUrl: ciAlertUrl,
                      repoUrl: ciRepoUrl,
                      aiChatBlock,
                    }),
                timestamp: nowIsoTimestamp(),
                kind: mergedReleaseForSuccess ? 'watch_release' : 'watch_ci',
                tone: 'success',
                runId: ciRunId != null ? String(ciRunId) : undefined,
                versionTag: mergedReleaseForSuccess?.tagName,
                inContext: false,
                temporaryContext: false,
              }),
            );
          }
          if (mergedReleaseForSuccess) {
            const baseMerged = buildMergedCiReleaseTriggerPayload({
              projectId: proj.id,
              projectName: proj.name,
              ciTitle: title,
              ciSummary: aiSuccessReport
                ? `${ciSummary}\n\nИИ-разбор (${aiSuccessReport.modelLabel}):\n${aiSuccessReport.chatSummary.slice(0, 650)}`
                : deferredSuccessProvider
                  ? `${ciSummary}\n\n⏳ Провайдер «${deferredSuccessProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса.`
                  : ciSummary,
              ciRunId,
              ciBranch: parsedCiBranch ?? proj.gitBranch,
              ciWebUrl: ciAlertUrl,
              repoUrl: ciRepoUrl,
              release: mergedReleaseForSuccess,
            });
            void dispatchTriggerEvent({
              ...baseMerged,
              ...(aiSuccessReport?.reportMarkdown
                ? { detailsMarkdown: aiSuccessReport.reportMarkdown }
                : {}),
              attachmentFilename: aiSuccessReport?.filename,
              rawDetailsMarkdown: aiSuccessReport?.rawMarkdown || baseMerged.detailsMarkdown,
              rawAttachmentFilename: aiSuccessReport?.rawFilename,
              aiAnalyzed: true,
            });
          } else {
            const ciSuccessDigestMd = buildCiSuccessDigestMarkdown({
              projectName: proj.name,
              title,
              summary: ciSummary,
              rawOutput: ciRawOutput,
              gitSummary,
              runId: ciRunId,
              branch: parsedCiBranch ?? proj.gitBranch,
              webUrl: ciAlertUrl,
              repoUrl: ciRepoUrl,
            });
            void dispatchTriggerEvent({
              kind: 'ci_passed',
              projectId: proj.id,
              projectName: proj.name,
              title,
              summary: aiSuccessReport
                ? `${ciSummary}\n\nИИ-разбор (${aiSuccessReport.modelLabel}):\n${aiSuccessReport.chatSummary.slice(0, 650)}`
                : deferredSuccessProvider
                  ? `${ciSummary}\n\n⏳ Провайдер «${deferredSuccessProvider}» сейчас занят — ИИ-выжимка придёт отдельным сообщением после завершения текущего запроса.`
                  : ciSummary,
              detailsMarkdown: aiSuccessReport?.reportMarkdown || ciSuccessDigestMd,
              attachmentFilename: aiSuccessReport?.filename,
              rawDetailsMarkdown:
                aiSuccessReport?.rawMarkdown || (aiSuccessReport ? ciSuccessDigestMd : undefined),
              rawAttachmentFilename: aiSuccessReport?.rawFilename,
              url: ciAlertUrl,
              repoUrl: ciRepoUrl,
              aiAnalyzed: true,
            });
          }
        }
        if (manual && !isUnchangedManualSuccess) {
          showToast(`Watch [${proj.name}]: ${ciSummary}`);
        }
      } else if (!ciCheckFailed) {
        if (manual) {
          showToast(`Watch [${proj.name}]: ${ciSummary}`);
        }
      } else if (manual) {
        showToast(summaryLine);
      }

      const deferStubRelease = shouldDeferStubReleaseWhileCiActive({
        release: latestRelease,
        ciPhase,
        mergeReleaseWithCi: shouldMergeReleaseWithCi(proj.watchConfig),
        manual,
      });

      if (
        shouldWatchReleases(proj.watchConfig) &&
        latestRelease &&
        !releaseHandledByCiMerge &&
        !deferStubRelease
      ) {
        if (!hadReleaseBaseline && !manual) {
          // Silently capture initial baseline release when starting Watch
          markProjectReleaseSeen(proj.id, latestRelease);
        } else if (hasUnseenRelease) {
          markProjectReleaseSeen(proj.id, latestRelease);
          if (!manual) {
            notifyModelOutcome('result', { scopeType: 'agent', scopeId: proj.id });
          }
          if (shouldPostToChat) {
            updateMessagesForScope('agent', proj.id, (prev) =>
              appendOrCoalesceSystemEvent(prev, {
                id: `watch-release-${Date.now()}`,
                role: 'assistant',
                summary: `Watch: новый релиз ${latestRelease!.tagName}`,
                content: buildReleaseFeedMarkdown({
                  projectName: proj.name,
                  release: latestRelease!,
                  repoUrl: ciRepoUrl,
                  showReleaseNotes: showFeedReleaseNotes,
                  sourceModeLabel: 'Watch',
                }),
                timestamp: nowIsoTimestamp(),
                kind: 'watch_release',
                tone: 'success',
                versionTag: latestRelease!.tagName,
                inContext: false,
                temporaryContext: false,
              }),
            );
          }
          void dispatchTriggerEvent(
            buildReleasePublishedTriggerPayload({
              projectId: proj.id,
              projectName: proj.name,
              release: latestRelease,
              repoUrl: ciRepoUrl,
              sourceLabel: 'Watch',
            }),
          );
        }
      }
    } catch (err) {
      const msg = formatError(err, 'Ошибка проверки Watch');
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                watchState: {
                  ...(p.watchState ?? createDefaultWatchState()),
                  lastCheckAt: new Date().toISOString(),
                  lastError: msg,
                },
              }
            : p,
        ),
      );
      appendLog('warn', 'agent::watch', msg);
      if (manual) showToast(msg);
    } finally {
      watchCheckInFlightRef.current.delete(projectId);
    }
  };

  const handleToggleWatchRunning = (projectId: string, fromRemoteHost = false) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    if (isRemoteClientConnected() && !fromRemoteHost && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      const deviceLabel = getClientDeviceLabel();
      void invokeBackend('remote_execute_command', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        deviceLabel,
        command: {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'toggle_watch',
          scope_type: 'agent',
          scope_id: projectId,
          source_device: deviceLabel,
        },
      })
        .then(() => {
          window.setTimeout(() => void handleSyncRemoteWorkspace(), 600);
        })
        .catch((err) => {
          showToast(formatError(err, 'Не удалось переключить Watch на хосте'));
        });
      return;
    }

    const nextRunning = !Boolean(target.watchState?.running);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const cfg = p.watchConfig ?? createDefaultWatchConfig();
        const st = p.watchState ?? createDefaultWatchState();
        return {
          ...p,
          watchConfig: { ...cfg, enabled: nextRunning },
          watchState: { ...st, running: nextRunning },
        };
      }),
    );
    if (nextRunning) {
      showToast(`Watch для «${target.name}» запущен (работает до остановки)`);
      void runWatchCheckForProject(projectId, false, fromRemoteHost);
    } else {
      showToast(`Watch для «${target.name}» остановлен`);
    }
  };

  const handleUpdateWatchInterval = (projectId: string, intervalSec: number) => {
    const clamped = Math.max(15, Math.min(3600, Math.round(intervalSec)));
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              watchConfig: {
                ...(p.watchConfig ?? createDefaultWatchConfig()),
                intervalSec: clamped,
              },
            }
          : p,
      ),
    );
  };

  const handleOpenWatchDigest = async (project: ProjectSession) => {
    const slug = sanitizeProjectSlug(project.name || project.id);
    const baseDir = settingsRef.current.watchKnowledgeFolder || DEFAULT_WATCH_KNOWLEDGE_FOLDER;
    let filePath = project.watchState?.lastDigestPath || `${baseDir}/${slug}/OVERVIEW.md`;
    let markdown = '';

    if (isTauriRuntime()) {
      try {
        const diskContent = await invokeBackend<string | null>('read_project_knowledge_doc', {
          baseFolder: baseDir,
          projectSlug: slug,
          relativeFile: 'OVERVIEW.md',
        });
        if (typeof diskContent === 'string' && diskContent.trim()) {
          markdown = diskContent;
        }
      } catch {
        // Fallback to local mirror / fresh render
      }
    }

    if (!markdown) {
      const localDoc = readKnowledgeDocLocalMirror(slug, 'OVERVIEW.md');
      if (localDoc?.content) {
        markdown = localDoc.content;
      } else {
        markdown = renderWatchDigestMarkdown({
          template: settingsRef.current.watchDigestTemplate || DEFAULT_WATCH_DIGEST_TEMPLATE,
          project,
          ciStatus: project.ciWatch?.statusText || 'ожидает проверки',
        });
        saveKnowledgeDocLocalMirror(slug, 'OVERVIEW.md', markdown);
      }
    }

    setWatchDigestModal({
      open: true,
      projectId: project.id,
      projectName: project.name,
      filePath,
      markdown,
    });
  };

  // Permanent background Watch loop for all projects with policy === 'watch' && watchState.running
  useEffect(() => {
    const hasRunningWatch = projects.some(
      (p) => p.policy === 'watch' && Boolean(p.watchState?.running),
    );
    if (!hasRunningWatch) return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const proj of projectsRef.current) {
        if (proj.policy !== 'watch' || !proj.watchState?.running) continue;
        const intervalMs = Math.max(15, proj.watchConfig?.intervalSec ?? 60) * 1000;
        const lastMs = proj.watchState.lastCheckAt ? Date.parse(proj.watchState.lastCheckAt) : 0;
        if (!lastMs || Number.isNaN(lastMs) || now - lastMs >= intervalMs) {
          void runWatchCheckForProject(proj.id, false);
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  // Serverless interactive Telegram Bot replies & inline menu via direct getUpdates OR tgcloud relay (desktop/Android Tauri)
  useEffect(() => {
    const tg = settings.telegramConfig;
    const transport = tg?.updateTransport || 'direct';
    const token = tg?.botToken?.trim() || '';
    const allowedTargets = tg?.targetChatId?.trim() || '';
    const relayUrl = tg?.relayUrl?.trim() || '';
    const relaySecret = tg?.relayAuthToken?.trim() || '';

    if (!isTauriRuntime() || !tg?.enabled || !tg.interactivePollingEnabled) {
      return;
    }
    if (transport === 'relay') {
      if (!relayUrl || !relaySecret) return;
    } else if (!token || !allowedTargets) {
      return;
    }

    let cancelled = false;
    const ownDeviceTagForRelay = buildTelegramDeviceTag(getClientDeviceLabel());

    if (token && telegramSyncedCommandsTokenRef.current !== token) {
      void handleSyncTelegramCommands(token).catch(() => {});
    }
    if (transport === 'relay') {
      if (relayPollOffsetRef.current === null) {
        const restored = loadSavedRelayOffset(relayUrl, ownDeviceTagForRelay);
        if (restored !== null) {
          relayPollOffsetRef.current = restored;
        }
      }
    } else if (telegramPollOffsetRef.current === null) {
      const restored = loadSavedTelegramOffset(token);
      if (restored !== null) {
        telegramPollOffsetRef.current = restored;
      }
    }

    const replyOrEditMenu = async (
      upd: {
        chat_id: string;
        message_id: number;
        is_callback?: boolean;
        callback_query_id?: string | null;
      },
      view: 'main' | 'projects' | 'actions' | 'models' | 'providers' | 'chats',
      notice?: string,
      callbackToast?: string,
      overrideProjectId?: string,
    ) => {
      const allProjects = projectsRef.current;
      const targetProj =
        allProjects.find((p) => p.id === (overrideProjectId ?? activeProjectIdRef.current)) ||
        allProjects[0];
      const allChats = chatsRef.current;
      const curChat =
        allChats.find((c) => c.id === activeChatIdRef.current) || allChats[0];
      const allProviders = providersRef.current;
      const curProv =
        allProviders.find((p) => p.id === selectedProviderIdRef.current) || allProviders[0];
      const customActions = slashCommandsRef.current
        .filter((c) => c.category === 'custom')
        .map((c) => ({ command: c.command, description: c.description }));

      const ownDeviceName = getClientDeviceLabel();
      const built = buildTelegramInteractiveMenu({
        view,
        deviceName: ownDeviceName,
        projectName: targetProj?.name || 'mwai',
        projectId: targetProj?.id || '',
        policy: targetProj?.policy || 'auto',
        watchRunning: Boolean(targetProj?.watchState?.running),
        activeRequestsCount: activeSlotsRef.current.length,
        projects: allProjects.map((p) => ({ id: p.id, name: p.name, policy: p.policy })),
        actions: customActions,
        appMode: modeRef.current,
        activeChatId: curChat?.id,
        activeChatTitle: curChat?.title,
        chats: allChats.map((c) => ({ id: c.id, title: c.title })),
        providers: allProviders.map((p) => ({
          id: p.id,
          name: p.name,
          modelsCount: p.models.length,
        })),
        selectedProviderId: curProv?.id,
        selectedProviderName: curProv?.name,
        models: curProv?.models || [],
        selectedModel: selectedModelRef.current,
        reasoningEffort: reasoningEffortRef.current,
        notice,
      });

      if (upd.is_callback && upd.callback_query_id) {
        void invokeBackend('telegram_answer_callback_query', {
          botToken: token,
          callbackQueryId: upd.callback_query_id,
          text: callbackToast || null,
        }).catch(() => {});
      }

      if (upd.is_callback && upd.message_id > 0) {
        try {
          await invokeBackend('telegram_edit_message_text', {
            botToken: token,
            chatId: upd.chat_id,
            messageId: upd.message_id,
            text: built.text,
            replyMarkup: built.replyMarkup,
          });
          return;
        } catch {
          // Fallback to send_message if message is too old / uneditable
        }
      }

      await invokeBackend('telegram_send_message', {
        botToken: token,
        chatId: upd.chat_id,
        text: built.text,
        replyMarkup: built.replyMarkup,
      }).catch(() => {});
    };

    const pollLoop = async () => {
      while (!cancelled) {
        try {
          let updates: NormalizedTelegramUpdateItem[] = [];
          if (transport === 'relay') {
            const sep = relayUrl.includes('?') ? '&' : '?';
            const offsetParam = relayPollOffsetRef.current ?? 0;
            const resp = await invokeBackend<{ status: number; ok: boolean; body: string }>(
              'http_webhook_request',
              {
                url: `${relayUrl}${sep}offset=${encodeURIComponent(String(offsetParam))}`,
                method: 'GET',
                body: null,
                authHeaderName: 'Authorization',
                authHeaderValue: `Bearer ${relaySecret}`,
                timeoutSecs: 15,
              },
            );
            if (!resp || !resp.ok) {
              throw new Error(`Relay вернул HTTP ${resp?.status ?? 'ERR'}`);
            }
            const parsedRelay = parseRelayPollResponse(resp.body || '{}');
            if (cancelled) break;
            if (parsedRelay.next_offset > 0) {
              relayPollOffsetRef.current = parsedRelay.next_offset;
              saveSavedRelayOffset(relayUrl, parsedRelay.next_offset, ownDeviceTagForRelay);
            }
            updates = parsedRelay.messages;
            if (updates.length === 0) {
              await new Promise((r) => window.setTimeout(r, 3500));
              continue;
            }
          } else {
            const pollRes = await invokeBackend<{
              next_offset: number;
              messages: NormalizedTelegramUpdateItem[];
            }>('telegram_poll_updates', {
              botToken: token,
              offset: telegramPollOffsetRef.current,
              timeoutSecs: 20,
            });
            if (cancelled) break;
            if (pollRes && typeof pollRes.next_offset === 'number' && pollRes.next_offset > 0) {
              telegramPollOffsetRef.current = pollRes.next_offset;
              saveSavedTelegramOffset(token, pollRes.next_offset);
            }
            updates = pollRes?.messages ?? [];
          }

          if (Array.isArray(updates) && updates.length > 0) {
            for (const upd of updates) {
              const ownDeviceName = getClientDeviceLabel();
              const ownDeviceTag = buildTelegramDeviceTag(ownDeviceName);
              const sendSigned = (chatId: string, text: string, withQuickActions = false) =>
                token
                  ? invokeBackend('telegram_send_message', {
                      botToken: token,
                      chatId,
                      text: withTelegramDeviceSignature(text, ownDeviceName),
                      ...(withQuickActions ? { replyMarkup: buildTriggerQuickActionsMarkup(ownDeviceName) } : {}),
                    }).catch(() => {})
                  : Promise.resolve();

              const isAuth = allowedTargets
                ? isAuthorizedTelegramChat(allowedTargets, upd.chat_id, upd.from_id)
                : false;

              if (!isAuth) {
                const unauthCategory = classifyTelegramHookCategory({
                  text: upd.text || '',
                  isCallback: Boolean(upd.is_callback),
                  authorized: false,
                });
                recordTelegramUserInteraction({
                  chatId: upd.chat_id,
                  fromId: upd.from_id,
                  fromName: upd.from_name,
                  action: (upd.text || '').slice(0, 64),
                  category: unauthCategory,
                  isAuthorized: false,
                });
                recordTelegramHookLog({
                  updateId: upd.update_id,
                  category: unauthCategory,
                  status: 'blocked',
                  direction: 'in',
                  chatId: upd.chat_id,
                  fromName: upd.from_name,
                  fromId: upd.from_id,
                  action: (upd.text || '').slice(0, 64),
                  summary:
                    unauthCategory === 'external_start'
                      ? `Внешний /start от неавторизованного пользователя (${upd.from_name || upd.chat_id})`
                      : `Отклонён запрос из неразрешённого чата ${upd.chat_id}`,
                  rawPreview: upd.raw_json || upd.text || undefined,
                });
                continue;
              }

              const routing = evaluateTelegramUpdateTarget({
                ownDeviceName,
                callbackData: upd.is_callback ? (upd.text || '') : undefined,
                messageText: !upd.is_callback ? (upd.text || '') : undefined,
                isCallback: Boolean(upd.is_callback),
                replyToText: upd.reply_to_text,
                callbackMessageText: upd.callback_message_text,
              });
              if (!routing.targetedToThisDevice) {
                recordTelegramUserInteraction({
                  chatId: upd.chat_id,
                  fromId: upd.from_id,
                  fromName: upd.from_name,
                  action: (upd.text || '').slice(0, 64),
                  category: 'other_device',
                  isAuthorized: true,
                });
                recordTelegramHookLog({
                  updateId: upd.update_id,
                  category: 'other_device',
                  status: 'skipped',
                  direction: 'in',
                  targetDevice: routing.targetLabel,
                  chatId: upd.chat_id,
                  fromName: upd.from_name,
                  fromId: upd.from_id,
                  action: (upd.text || '').slice(0, 64),
                  summary: `Пропущено: адресовано другому устройству (${routing.targetLabel || 'неизвестно'})`,
                  rawPreview: upd.raw_json || upd.text || undefined,
                });
                continue;
              }

              let effectiveIncomingText = routing.effectiveText ?? upd.text ?? '';
              let wasTelegramVoice = false;

              if (!upd.is_callback && upd.voice_file_id) {
                wasTelegramVoice = true;
                if (!token) {
                  continue;
                }
                const tgSttStrategy = resolveAudioInputStrategy({
                  activeModelSupportsAudio: false,
                  defaultSttModel: defaultSttModelRef.current,
                  localWhisperConfig: localWhisperConfigRef.current,
                  providers: providersRef.current,
                });
                if (tgSttStrategy.mode === 'none') {
                  recordTelegramHookLog({
                    updateId: upd.update_id,
                    category: 'message',
                    status: 'skipped',
                    direction: 'in',
                    targetDevice: routing.targetLabel || ownDeviceName,
                    chatId: upd.chat_id,
                    fromName: upd.from_name,
                    fromId: upd.from_id,
                    action: 'voice',
                    summary: 'Голосовое из Telegram пропущено: не настроена STT-модель',
                    rawPreview: upd.raw_json || undefined,
                  });
                  await sendSigned(
                    upd.chat_id,
                    '🎙 Получено голосовое сообщение, но на этом устройстве не настроена модель распознавания речи (STT). Выберите STT-модель или локальный Whisper в «Настройки → Провайдеры».',
                  );
                  continue;
                }

                try {
                  const downloaded = await invokeBackend<{
                    file_name: string;
                    mime_type: string;
                    base64: string;
                    size_bytes: number;
                  }>('telegram_download_file', {
                    botToken: token,
                    fileId: upd.voice_file_id,
                  });
                  if (!downloaded || !downloaded.base64) {
                    throw new Error('Не удалось скачать аудиофайл из Telegram.');
                  }
                  const voiceAttachment: AttachmentItem = {
                    id: `tg-voice-${upd.update_id}-${Date.now()}`,
                    name: upd.voice_file_name || downloaded.file_name || 'telegram-voice.ogg',
                    kind: 'audio',
                    mimeType: upd.voice_mime_type || downloaded.mime_type || 'audio/ogg',
                    sizeBytes: downloaded.size_bytes,
                    dataBase64: downloaded.base64,
                    durationSec: upd.voice_duration_secs ?? undefined,
                  };
                  const transcript = (await handleTranscribeAudio(voiceAttachment)).trim();
                  if (!transcript && !effectiveIncomingText.trim()) {
                    recordTelegramHookLog({
                      updateId: upd.update_id,
                      category: 'message',
                      status: 'skipped',
                      direction: 'in',
                      targetDevice: routing.targetLabel || ownDeviceName,
                      chatId: upd.chat_id,
                      fromName: upd.from_name,
                      fromId: upd.from_id,
                      action: 'voice',
                      summary: `Голосовое из Telegram не распознано (${tgSttStrategy.label})`,
                      rawPreview: upd.raw_json || undefined,
                    });
                    await sendSigned(
                      upd.chat_id,
                      `🎙 Речь не распознана (${tgSttStrategy.label}). Попробуйте записать ещё раз.`,
                    );
                    continue;
                  }
                  if (transcript) {
                    const preview =
                      transcript.length > 600 ? `${transcript.slice(0, 600)}…` : transcript;
                    await sendSigned(upd.chat_id, `🎙 «${preview}»`);
                  }
                  effectiveIncomingText = buildTelegramVoicePromptText(
                    effectiveIncomingText,
                    transcript,
                  );
                } catch (voiceErr) {
                  const errMsg = formatError(voiceErr, 'ошибка распознавания голоса');
                  recordTelegramHookLog({
                    updateId: upd.update_id,
                    category: 'error',
                    status: 'error',
                    direction: 'in',
                    targetDevice: routing.targetLabel || ownDeviceName,
                    chatId: upd.chat_id,
                    fromName: upd.from_name,
                    fromId: upd.from_id,
                    action: 'voice',
                    summary: `Ошибка STT для голосового из Telegram: ${errMsg}`,
                    rawPreview: upd.raw_json || undefined,
                  });
                  await sendSigned(
                    upd.chat_id,
                    `⚠️ Не удалось распознать голосовое (${tgSttStrategy.label}): ${errMsg}`,
                  );
                  continue;
                }
              }

              const parsed = parseIncomingTelegramReply(effectiveIncomingText);
              const hookCategory = classifyTelegramHookCategory({
                text: effectiveIncomingText,
                isCallback: Boolean(upd.is_callback),
                authorized: true,
                targetedToThisDevice: true,
              });
              recordTelegramUserInteraction({
                chatId: upd.chat_id,
                fromId: upd.from_id,
                fromName: upd.from_name,
                action: wasTelegramVoice
                  ? 'voice'
                  : parsed.type === 'prompt'
                    ? 'message'
                    : effectiveIncomingText.slice(0, 64),
                category: hookCategory,
                isAuthorized: true,
              });
              recordTelegramHookLog({
                updateId: upd.update_id,
                category: hookCategory,
                status: 'handled',
                direction: 'in',
                targetDevice: routing.targetLabel || ownDeviceName,
                chatId: upd.chat_id,
                fromName: upd.from_name,
                fromId: upd.from_id,
                action: wasTelegramVoice
                  ? 'voice'
                  : parsed.type === 'prompt'
                    ? 'message'
                    : effectiveIncomingText.slice(0, 64),
                summary: wasTelegramVoice
                  ? `Голосовое (STT): ${effectiveIncomingText.slice(0, 120)}`
                  : hookCategory === 'bot_start'
                    ? 'Запуск бота (/start) — открыто меню'
                    : hookCategory === 'button_click'
                      ? `Нажата кнопка: ${effectiveIncomingText || parsed.type}`
                      : hookCategory === 'command'
                        ? `Команда: ${effectiveIncomingText.slice(0, 100)}`
                        : `Сообщение: ${effectiveIncomingText.slice(0, 120)}`,
                rawPreview: upd.raw_json || upd.text || undefined,
              });
              if (!token) {
                continue;
              }

              const allProjects = projectsRef.current;
              const curProj =
                allProjects.find((p) => p.id === activeProjectIdRef.current) || allProjects[0];
              const allChats = chatsRef.current;
              const curChat =
                allChats.find((c) => c.id === activeChatIdRef.current) || allChats[0];
              const allProviders = providersRef.current;
              const curProv =
                allProviders.find((p) => p.id === selectedProviderIdRef.current) || allProviders[0];

              if (parsed.type === 'menu') {
                await replyOrEditMenu(upd, parsed.view ?? 'main');
              } else if (parsed.type === 'list_devices') {
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: ownDeviceName,
                  }).catch(() => {});
                }
                const card = buildTelegramDeviceCard({
                  deviceName: ownDeviceName,
                  appMode: modeRef.current,
                  activeProjectName: curProj?.name,
                  activePolicy: curProj?.policy,
                  activeChatTitle: curChat?.title,
                  watchRunning: Boolean(curProj?.watchState?.running),
                  activeWatchCount: allProjects.filter((p) => p.policy === 'watch' && p.watchState?.running).length,
                  activeRequestsCount: activeSlotsRef.current.length,
                  selectedModel: selectedModelRef.current,
                });
                await invokeBackend('telegram_send_message', {
                  botToken: token,
                  chatId: upd.chat_id,
                  text: card.text,
                  replyMarkup: card.replyMarkup,
                }).catch(() => {});
              } else if (parsed.type === 'help') {
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Отправляю справочник…',
                  }).catch(() => {});
                }
                const manual = buildTelegramManual({
                  deviceName: ownDeviceName,
                  appMode: modeRef.current,
                  activeProjectName: curProj?.name,
                  activePolicy: curProj?.policy,
                  activeChatTitle: curChat?.title,
                  selectedProviderName: curProv?.name,
                  selectedModel: selectedModelRef.current,
                  reasoningEffort: reasoningEffortRef.current,
                  projects: allProjects.map((p) => ({ name: p.name, policy: p.policy })),
                  chats: allChats.map((c) => ({ title: c.title })),
                  providers: allProviders.map((p) => ({ name: p.name })),
                  models: curProv?.models || [],
                  customActions: slashCommandsRef.current
                    .filter((c) => c.category === 'custom')
                    .map((c) => ({
                      command: c.command,
                      kind:
                        resolveCustomSlashCommand(c.command, slashCommandsRef.current)?.kind ??
                        'prompt',
                      description: c.description,
                    })),
                });
                await invokeBackend('telegram_send_message', {
                  botToken: token,
                  chatId: upd.chat_id,
                  text: manual.shortText,
                  replyMarkup: {
                    inline_keyboard: [[{ text: '🎛 Открыть меню', callback_data: encodeTelegramCallbackData('mw:menu', ownDeviceTag) }]],
                  },
                }).catch(() => {});
                void invokeBackend('telegram_send_document', {
                  botToken: token,
                  chatId: upd.chat_id,
                  filename: 'mwai-telegram-manual.md',
                  content: manual.markdown,
                  caption: `Полное руководство по командам mwai в Telegram · ${ownDeviceName}`,
                }).catch(() => {});
              } else if (parsed.type === 'status') {
                const statusText = [
                  `📊 Статус mwai v${currentVersion}`,
                  `Фокус: ${
                    modeRef.current === 'chat'
                      ? `Чат «${curChat?.title || '—'}»`
                      : `Проект «${curProj?.name || '—'}» (${(curProj?.policy || 'auto').toUpperCase()})`
                  }`,
                  `Модель: ${selectedModelRef.current || '—'}${curProv ? ` (${curProv.name})` : ''} · effort: ${reasoningEffortRef.current}`,
                  `Watch: ${curProj?.watchState?.running ? `активен (${curProj.watchState.checkCount} проверок)` : 'остановлен'}`,
                  `CI: ${curProj?.ciWatch?.statusText || 'не отслеживается'}`,
                  `Активных запросов: ${activeSlotsRef.current.length}`,
                  '💡 Напишите /help (или /manual), и я пришлю доступные команды с примерами.',
                ].join('\n');
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Статус обновлён',
                  }).catch(() => {});
                }
                void sendSigned(upd.chat_id, statusText, true);
              } else if (parsed.type === 'set_app_mode') {
                modeRef.current = parsed.mode;
                setMode(parsed.mode);
                await replyOrEditMenu(
                  upd,
                  'main',
                  `✓ Интерфейс переключён: ${parsed.mode === 'chat' ? 'Чат' : 'Проект/Агент'}.`,
                  parsed.mode === 'chat' ? 'Режим: Чат' : 'Режим: Проект',
                );
              } else if (parsed.type === 'set_effort') {
                const norm = parsed.effort.trim().toLowerCase();
                const validEfforts: ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
                if (validEfforts.includes(norm as ReasoningEffort)) {
                  const nextEff = norm as ReasoningEffort;
                  reasoningEffortRef.current = nextEff;
                  setReasoningEffort(nextEff);
                  appendLog('info', 'telegram::command', `Telegram установил effort=${nextEff}`);
                  void sendSigned(
                    upd.chat_id,
                    `🧠 Глубина размышлений установлена: ${nextEff}.`,
                    true,
                  );
                } else {
                  void sendSigned(
                    upd.chat_id,
                    `Укажите уровень размышлений: /effort none | low | medium | high | xhigh (сейчас: ${reasoningEffortRef.current}).`,
                  );
                }
              } else if (parsed.type === 'set_policy') {
                if (curProj) {
                  const nextPolicy = parsed.policy;
                  const nextProjects = projectsRef.current.map((p) => {
                    if (p.id !== curProj.id) return p;
                    const nextPortablePolicy =
                      nextPolicy === 'watch'
                        ? (p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'))
                        : nextPolicy;
                    if (nextPolicy === 'watch') {
                      return {
                        ...p,
                        policy: nextPolicy,
                        portablePolicy: nextPortablePolicy,
                        watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: true },
                        watchState: { ...(p.watchState ?? createDefaultWatchState()), running: true },
                      };
                    }
                    return {
                      ...p,
                      policy: nextPolicy,
                      portablePolicy: nextPortablePolicy,
                      ...(p.policy === 'watch'
                        ? {
                            watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: false },
                            watchState: { ...(p.watchState ?? createDefaultWatchState()), running: false },
                          }
                        : {}),
                    };
                  });
                  projectsRef.current = nextProjects;
                  setProjects(nextProjects);
                  persistProjectPolicyToDisk(curProj.id, nextPolicy);
                  modeRef.current = 'agent';
                  setMode('agent');
                  appendLog(
                    'info',
                    'telegram::command',
                    `Telegram переключил политику «${curProj.name}» → ${nextPolicy.toUpperCase()}`,
                  );
                  await replyOrEditMenu(
                    upd,
                    'main',
                    `✓ Режим проекта «${curProj.name}» переключён на ${nextPolicy.toUpperCase()}.`,
                    `Режим: ${nextPolicy.toUpperCase()}`,
                  );
                }
              } else if (parsed.type === 'watch_toggle' || parsed.type === 'watch_set') {
                if (curProj) {
                  const isCurRunning = Boolean(curProj.watchState?.running);
                  const wantRunning =
                    parsed.type === 'watch_set' ? parsed.running : !isCurRunning;
                  if (wantRunning !== isCurRunning) {
                    handleToggleWatchRunning(curProj.id);
                  }
                  if (wantRunning && curProj.policy !== 'watch') {
                    const nextProjects = projectsRef.current.map((p) =>
                      p.id === curProj.id
                        ? {
                            ...p,
                            policy: 'watch' as AgentPolicy,
                            portablePolicy: p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'),
                          }
                        : p,
                    );
                    projectsRef.current = nextProjects;
                    setProjects(nextProjects);
                    persistProjectPolicyToDisk(curProj.id, 'watch');
                  }
                  await replyOrEditMenu(
                    upd,
                    'main',
                    wantRunning
                      ? `▶ Авто-Watch для «${curProj.name}» запущен.`
                      : `⏹ Авто-Watch для «${curProj.name}» остановлен.`,
                    wantRunning ? 'Watch запущен' : 'Watch остановлен',
                  );
                }
              } else if (parsed.type === 'list_projects') {
                await replyOrEditMenu(upd, 'projects');
              } else if (parsed.type === 'select_project') {
                const q = parsed.query.trim();
                const idx = Number(q);
                const matched =
                  Number.isInteger(idx) && idx >= 1 && idx <= allProjects.length
                    ? allProjects[idx - 1]
                    : allProjects.find((p) => p.name.toLowerCase() === q.toLowerCase()) ||
                      allProjects.find((p) => p.name.toLowerCase().includes(q.toLowerCase()));
                if (matched) {
                  activeProjectIdRef.current = matched.id;
                  setActiveProjectId(matched.id);
                  modeRef.current = 'agent';
                  setMode('agent');
                  appendLog('info', 'telegram::command', `Telegram выбрал проект «${matched.name}»`);
                  await replyOrEditMenu(
                    upd,
                    'main',
                    `✓ Активный проект: ${matched.name} (${matched.policy.toUpperCase()})`,
                    `Проект: ${matched.name}`,
                    matched.id,
                  );
                } else {
                  if (upd.is_callback && upd.callback_query_id) {
                    void invokeBackend('telegram_answer_callback_query', {
                      botToken: token,
                      callbackQueryId: upd.callback_query_id,
                      text: 'Проект не найден',
                    }).catch(() => {});
                  }
                  void sendSigned(
                    upd.chat_id,
                    `Проект «${q}» не найден. Откройте /projects для выбора из списка.`,
                  );
                }
              } else if (parsed.type === 'list_chats') {
                await replyOrEditMenu(upd, 'chats');
              } else if (parsed.type === 'select_chat') {
                const q = parsed.query.trim();
                const idx = Number(q);
                const matched =
                  Number.isInteger(idx) && idx >= 1 && idx <= allChats.length
                    ? allChats[idx - 1]
                    : allChats.find((c) => c.title.toLowerCase() === q.toLowerCase()) ||
                      allChats.find((c) => c.title.toLowerCase().includes(q.toLowerCase()));
                if (matched) {
                  activeChatIdRef.current = matched.id;
                  setActiveChatId(matched.id);
                  modeRef.current = 'chat';
                  setMode('chat');
                  appendLog('info', 'telegram::command', `Telegram выбрал чат «${matched.title}»`);
                  await replyOrEditMenu(
                    upd,
                    'main',
                    `✓ Активный чат: ${matched.title}`,
                    `Чат: ${matched.title}`,
                  );
                } else {
                  void sendSigned(
                    upd.chat_id,
                    `Чат «${q}» не найден. Откройте /chats или создайте новый /newchat.`,
                  );
                }
              } else if (parsed.type === 'new_chat') {
                const newId = `chat-${Date.now()}`;
                const title = parsed.title?.trim() || 'Новый чат';
                const nextChat: ChatSession = {
                  id: newId,
                  title,
                  autoTitled: !parsed.title?.trim(),
                  systemPrompt: '',
                  storageFile: `${settingsRef.current.chatsFolder}/${newId}.json`,
                  updatedAt: nowIsoTimestamp(),
                  messages: [],
                };
                const nextChats = [nextChat, ...chatsRef.current];
                chatsRef.current = nextChats;
                setChats(nextChats);
                activeChatIdRef.current = newId;
                setActiveChatId(newId);
                modeRef.current = 'chat';
                setMode('chat');
                persistChatToDisk(nextChat);
                appendLog('info', 'telegram::command', `Telegram создал чат «${title}»`);
                await replyOrEditMenu(
                  upd,
                  'main',
                  `✓ Создан и выбран новый чат «${title}».`,
                  `Чат: ${title}`,
                );
              } else if (parsed.type === 'list_providers') {
                await replyOrEditMenu(upd, 'providers');
              } else if (parsed.type === 'select_provider') {
                const q = parsed.query.trim();
                const idx = Number(q);
                const matched =
                  Number.isInteger(idx) && idx >= 1 && idx <= allProviders.length
                    ? allProviders[idx - 1]
                    : allProviders.find((p) => p.id.toLowerCase() === q.toLowerCase()) ||
                      allProviders.find((p) => p.name.toLowerCase() === q.toLowerCase()) ||
                      allProviders.find((p) => p.name.toLowerCase().includes(q.toLowerCase()));
                if (matched) {
                  selectedProviderIdRef.current = matched.id;
                  setSelectedProviderId(matched.id);
                  if (matched.models.length > 0 && !matched.models.includes(selectedModelRef.current)) {
                    selectedModelRef.current = matched.models[0];
                    setSelectedModel(matched.models[0]);
                  }
                  appendLog('info', 'telegram::command', `Telegram выбрал провайдер «${matched.name}»`);
                  await replyOrEditMenu(
                    upd,
                    'models',
                    `✓ Провайдер: ${matched.name} · модель: ${selectedModelRef.current || '—'}`,
                    `Провайдер: ${matched.name}`,
                  );
                } else {
                  void sendSigned(
                    upd.chat_id,
                    `Провайдер «${q}» не найден. Откройте /providers для выбора.`,
                  );
                }
              } else if (parsed.type === 'list_models') {
                await replyOrEditMenu(upd, 'models');
              } else if (parsed.type === 'select_model') {
                const q = parsed.query.trim();
                const idx = Number(q);
                const curModels = curProv?.models || [];
                let targetProv = curProv;
                let matchedModel: string | undefined;

                if (Number.isInteger(idx) && idx >= 1 && idx <= curModels.length) {
                  matchedModel = curModels[idx - 1];
                } else {
                  const ql = q.toLowerCase();
                  matchedModel =
                    curModels.find((m) => m.toLowerCase() === ql) ||
                    curModels.find((m) => m.toLowerCase().includes(ql));
                  if (!matchedModel) {
                    for (const p of allProviders) {
                      const hit =
                        p.models.find((m) => m.toLowerCase() === ql) ||
                        p.models.find((m) => m.toLowerCase().includes(ql));
                      if (hit) {
                        targetProv = p;
                        matchedModel = hit;
                        break;
                      }
                    }
                  }
                }
                if (matchedModel && targetProv) {
                  selectedProviderIdRef.current = targetProv.id;
                  setSelectedProviderId(targetProv.id);
                  selectedModelRef.current = matchedModel;
                  setSelectedModel(matchedModel);
                  appendLog(
                    'info',
                    'telegram::command',
                    `Telegram выбрал модель «${matchedModel}» (${targetProv.name})`,
                  );
                  await replyOrEditMenu(
                    upd,
                    'main',
                    `✓ Выбрана модель: ${matchedModel} (${targetProv.name}).`,
                    `Модель: ${matchedModel}`.slice(0, 32),
                  );
                } else {
                  void sendSigned(
                    upd.chat_id,
                    `Модель «${q}» не найдена. Откройте /models или выберите провайдера /providers.`,
                  );
                }
              } else if (parsed.type === 'list_actions') {
                await replyOrEditMenu(upd, 'actions');
              } else if (parsed.type === 'sync_menu_commands') {
                const syncMsg = await handleSyncTelegramCommands(token).catch((e) =>
                  formatError(e, 'Ошибка синхронизации команд'),
                );
                await replyOrEditMenu(upd, 'actions', syncMsg, 'Команды обновлены');
              } else if (parsed.type === 'ci_check') {
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Проверяю CI…',
                  }).catch(() => {});
                }
                if (curProj) {
                  let ciShort = curProj.ciWatch?.statusText || 'Нет активного запуска CI.';
                  let ciFull = '';
                  let ciFailed = false;
                  try {
                    const ciRes = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                      projectId: curProj.id,
                      policy: 'watch',
                      toolName: 'git_ci_status',
                      args: {
                        ...(curProj.remoteRepo ? { repo: normalizeRemoteRepoInput(curProj.remoteRepo) } : {}),
                        wait: false,
                      },
                      allowLocalShell: false,
                      shellApproved: false,
                      trustedAutoRelease: false,
                      ...(() => {
                        const g = getProjectGitAuth(curProj);
                        return {
                          gitService: g.gitService,
                          gitServiceUrl: g.gitServiceUrl,
                          gitServiceToken: g.gitServiceToken,
                        };
                      })(),
                    });
                    if (ciRes?.summary) {
                      const parsedCi = parseCiToolOutcome(ciRes.summary, ciRes.output, ciRes.status);
                      ciFailed = parsedCi.phase === 'failure';
                      ciShort = summarizeForTelegramMessage(ciRes.summary, 240);
                      ciFull = ciRes.output || '';
                    }
                  } catch (err) {
                    ciShort = formatError(err, 'Ошибка проверки CI');
                  }
                  const ciMsgLines = [`🚀 CI · ${curProj.name}`, `Итог: ${ciShort}`];
                  if (ciFailed) {
                    ciMsgLines.push('Ожидается от вас: проверьте лог и отправьте команду на исправление.');
                  }
                  await sendSigned(upd.chat_id, ciMsgLines.join('\n'), true);
                  if (tg.attachMarkdownDigest && ciFull.trim()) {
                    const mdContent = ciFailed
                      ? buildCiFailureDigestMarkdown({
                          projectName: curProj.name,
                          summary: ciShort,
                          rawOutput: ciFull,
                          branch: curProj.gitBranch,
                        })
                      : `# CI · ${curProj.name}\n\n${ciShort}\n\n\`\`\`\n${ciFull.slice(0, 12000)}\n\`\`\`\n`;
                    await invokeBackend('telegram_send_document', {
                      botToken: token,
                      chatId: upd.chat_id,
                      filename: `${sanitizeProjectSlug(curProj.name)}-ci-status.md`,
                      content: mdContent,
                      caption: `${ciFailed ? `Ошибки CI (готово для ИИ): ${curProj.name}` : `Подробности CI: ${curProj.name}`} · ${ownDeviceName}`,
                    }).catch(() => {});
                  }
                }
              } else if (parsed.type === 'compact') {
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Сжимаю контекст…',
                  }).catch(() => {});
                }
                const compactScopeType = modeRef.current;
                const compactScopeId =
                  compactScopeType === 'chat' ? curChat?.id : curProj?.id;
                const compactScopeLabel =
                  compactScopeType === 'chat'
                    ? curChat?.title || 'чата'
                    : curProj?.name || 'проекта';
                runManualScopeCompaction({
                  scopeType: compactScopeType,
                  scopeId: compactScopeId,
                  fromRemoteHost: true,
                });
                void sendSigned(
                  upd.chat_id,
                  `🗜 Запущено сжатие контекста для «${compactScopeLabel}».`,
                  true,
                );
              } else if (parsed.type === 'run_action') {
                const rawCmd = parsed.command.trim();
                const normalizedCmd = rawCmd.startsWith('/') ? rawCmd : `/${rawCmd}`;
                const resolved = resolveCustomSlashCommand(
                  normalizedCmd,
                  slashCommandsRef.current,
                );
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: resolved ? `Запуск ${resolved.command}` : 'Команда не найдена',
                  }).catch(() => {});
                }
                if (!resolved) {
                  void sendSigned(
                    upd.chat_id,
                    `Команда «${normalizedCmd}» не найдена. Откройте /actions.`,
                  );
                } else if (resolved.kind === 'prompt') {
                  setMode('agent');
                  void sendSigned(
                    upd.chat_id,
                    `⚡ Запущено ${resolved.command} для «${curProj?.name || 'проекта'}».`,
                  );
                  handleSendMessage({
                    text: resolved.prompt,
                    noContext: false,
                    tempContext: false,
                    attachments: [],
                    sourceDevice: 'Telegram',
                    fromRemoteClient: true,
                  });
                } else if (curProj) {
                  if (isReadOnlyAgentPolicy(curProj.policy)) {
                    void sendSigned(
                      upd.chat_id,
                      `🔒 ${resolved.command} заблокирована (режим ${curProj.policy.toUpperCase()}).\nОжидается от вас: переключите в /build или /auto.`,
                      true,
                    );
                  } else {
                    const tgShellMode = resolveLocalShellToolMode(settingsRef.current);
                    const guard = assessShellCommand(resolved.script, {
                      policy: curProj.policy,
                      allowLocalShellTool: tgShellMode !== 'off',
                      localShellToolMode: tgShellMode,
                      source: 'agent',
                    });
                    if (guard.decision !== 'allow') {
                      void sendSigned(
                        upd.chat_id,
                        `⚠️ ${resolved.command} заблокирована: ${guard.reason}\nОжидается от вас: выполните команду в приложении mwai.`,
                      );
                    } else {
                      void sendSigned(
                        upd.chat_id,
                        `⚡ Выполняю ${resolved.command} (${curProj.name})…`,
                      );
                      executeShellCommandForProject(curProj.id, resolved.script, {
                        onComplete: (res) => {
                          const out = (res.output || '').trim() || '(без вывода)';
                          const shortOut = summarizeForTelegramMessage(out, 240);
                          const isErr = (res.exitCode ?? 0) !== 0;
                          const lines = [
                            `${isErr ? '❌' : '✅'} ${resolved.command} (код ${res.exitCode ?? 0})`,
                            `Итог: ${shortOut}`,
                          ];
                          if (isErr) {
                            lines.push('Ожидается от вас: проверьте ошибку.');
                          }
                          void sendSigned(upd.chat_id, lines.join('\n'), true);
                          if (tg.attachMarkdownDigest && out.length > 260) {
                            void invokeBackend('telegram_send_document', {
                              botToken: token,
                              chatId: upd.chat_id,
                              filename: `${sanitizeProjectSlug(curProj.name)}-${resolved.command.replace(/[^a-z0-9_-]/gi, '')}.md`,
                              content: `# ${resolved.command}\n\n\`\`\`\n${out.slice(0, 12000)}\n\`\`\`\n`,
                              caption: `Вывод ${resolved.command} · ${ownDeviceName}`,
                            }).catch(() => {});
                          }
                        },
                      });
                    }
                  }
                }
              } else if (parsed.type === 'stop') {
                if (curProj?.watchState?.running) {
                  handleToggleWatchRunning(curProj.id, true);
                }
                stopScopeExecution(modeRef.current, curProj?.id || activeProjectIdRef.current);
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Остановлено',
                  }).catch(() => {});
                }
                void sendSigned(
                  upd.chat_id,
                  '⏹ Активные задачи и режим Watch остановлены.',
                  true,
                );
              } else if (parsed.type === 'watch_check') {
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: 'Проверка Watch…',
                  }).catch(() => {});
                }
                if (curProj) {
                  await runWatchCheckForProject(curProj.id, false, true);
                  const fresh = projectsRef.current.find((p) => p.id === curProj.id);
                  const shortWatch = summarizeForTelegramMessage(
                    fresh?.watchState?.lastSummary || 'Сводка обновлена.',
                    240,
                  );
                  void sendSigned(
                    upd.chat_id,
                    `👁️ Watch · ${curProj.name}\nИтог: ${shortWatch}`,
                    true,
                  );
                }
              } else if (parsed.type === 'plan') {
                let noticeLine = '';
                if (parsed.switchPolicy && curProj && curProj.policy !== 'plan') {
                  const nextProjects = projectsRef.current.map((p) =>
                    p.id === curProj.id
                      ? {
                          ...p,
                          policy: 'plan' as AgentPolicy,
                          portablePolicy: 'plan' as const,
                          ...(p.policy === 'watch'
                            ? {
                                watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: false },
                                watchState: { ...(p.watchState ?? createDefaultWatchState()), running: false },
                              }
                            : {}),
                        }
                      : p,
                  );
                  projectsRef.current = nextProjects;
                  setProjects(nextProjects);
                  persistProjectPolicyToDisk(curProj.id, 'plan');
                  setMode('agent');
                  noticeLine = `🧭 Режим «${curProj.name}» → PLAN\n`;
                }
                if (upd.is_callback && upd.callback_query_id) {
                  void invokeBackend('telegram_answer_callback_query', {
                    botToken: token,
                    callbackQueryId: upd.callback_query_id,
                    text: null,
                  }).catch(() => {});
                }
                const planMd = curProj
                  ? formatPlanMarkdown(curProj.name, curProj.plan)
                  : 'Нет активного проекта.';
                const planShort = summarizeForTelegramMessage(planMd, 320);
                void sendSigned(
                  upd.chat_id,
                  `${noticeLine}📋 План · ${curProj?.name || '—'}\nИтог: ${planShort}`.slice(0, 1200),
                  true,
                );
                if (tg.attachMarkdownDigest && curProj?.plan) {
                  void invokeBackend('telegram_send_document', {
                    botToken: token,
                    chatId: upd.chat_id,
                    filename: `${sanitizeProjectSlug(curProj.name)}-plan.md`,
                    content: planMd,
                    caption: `План проекта ${curProj.name} · ${ownDeviceName}`,
                  }).catch(() => {});
                }
              } else if (parsed.type === 'prompt' && parsed.text) {
                const targetTitle =
                  modeRef.current === 'chat'
                    ? curChat?.title || 'чат'
                    : curProj?.name || 'проект';
                appendLog('info', 'telegram::reply', `Получен ответ из Telegram: ${parsed.text.slice(0, 120)}`);
                void sendSigned(
                  upd.chat_id,
                  `📨 Принято в «${targetTitle}» (${parsed.text.slice(0, 80)}${parsed.text.length > 80 ? '…' : ''}).\n💡 Напишите /help (или /manual), и я пришлю доступные команды с примерами.`,
                );
                handleSendMessage({
                  text: parsed.text,
                  noContext: false,
                  tempContext: false,
                  attachments: [],
                  sourceDevice: 'Telegram',
                  fromRemoteClient: true,
                });
              }
            }
          }
        } catch (err) {
          if (cancelled) break;
          recordTelegramHookLog({
            category: 'error',
            status: 'error',
            direction: 'sys',
            action: 'getUpdates',
            summary: formatError(err, 'Ошибка опроса Telegram getUpdates'),
          });
          await new Promise((r) => window.setTimeout(r, 4000));
        }
      }
    };

    void pollLoop();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings.telegramConfig?.enabled,
    settings.telegramConfig?.interactivePollingEnabled,
    settings.telegramConfig?.botToken,
    settings.telegramConfig?.targetChatId,
    settings.telegramConfig?.updateTransport,
    settings.telegramConfig?.relayUrl,
    settings.telegramConfig?.relayAuthToken,
    settings.remoteClientDeviceName,
  ]);

  // Optional reply-polling loop for webhook channels with webhookReplyPollUrl
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const pollChannels = (settings.notificationChannels ?? []).filter(
      (ch) =>
        ch.enabled &&
        ch.type === 'webhook' &&
        Boolean(ch.webhookReplyPollUrl?.trim()) &&
        validateWebhookUrl(ch.webhookReplyPollUrl || '').ok,
    );
    if (pollChannels.length === 0) return;

    const timers = pollChannels.map((ch) => {
      const intervalMs = Math.max(5, Number(ch.webhookReplyPollIntervalSec) || 10) * 1000;
      return window.setInterval(() => {
        void (async () => {
          try {
            const resp = await invokeBackend<{ status: number; ok: boolean; body: string }>(
              'http_webhook_request',
              {
                url: ch.webhookReplyPollUrl!.trim(),
                method: 'GET',
                body: null,
                authHeaderName: ch.webhookAuthHeaderName?.trim() || null,
                authHeaderValue: ch.webhookAuthHeaderValue?.trim() || null,
                timeoutSecs: Math.max(2, Math.min(30, Number(ch.webhookTimeoutSec) || 10)),
              },
            );
            if (!resp || !resp.ok || !resp.body) return;
            const parsed = parseWebhookReplyBody(resp.body);
            if (parsed.hasReply) {
              recordTelegramHookLog({
                category: 'webhook',
                status: 'handled',
                direction: 'in',
                action: parsed.action || 'prompt',
                summary: `[${ch.name}] Ответ из очереди вебхука: ${(parsed.text || parsed.action || '').slice(0, 120)}`,
                rawPreview: resp.body.slice(0, 2000),
              });
              executeWebhookReplyAction(parsed, `Webhook:${ch.name}`);
            }
          } catch {
            // Avoid spamming logs on transient poll errors
          }
        })();
      }, intervalMs);
    });

    return () => {
      timers.forEach((t) => window.clearInterval(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.notificationChannels]);

  const handleSendMessage = (payload: {
    text: string;
    noContext: boolean;
    tempContext: boolean;
    attachments: AttachmentItem[];
    interrupt?: boolean;
    sourceDevice?: string;
    fromRemoteClient?: boolean;
    overrideScopeType?: AppMode;
    overrideScopeId?: string;
    overrideProviderId?: string;
    overrideModel?: string;
    overrideReasoningEffort?: ReasoningEffort;
  }) => {
    const scopeType = payload.overrideScopeType ?? modeRef.current;
    const scopeId =
      payload.overrideScopeId ??
      (scopeType === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current);
    if (scopeType === 'agent') {
      clearAutonomousCountdown(scopeId);
    }
    const activeUiScopeId =
      modeRef.current === 'chat' ? activeChatIdRef.current : activeProjectIdRef.current;
    if (
      !payload.fromRemoteClient &&
      scopeType === modeRef.current &&
      scopeId === activeUiScopeId
    ) {
      setFeedScrollToBottomNonce((n) => n + 1);
    }
    const targetChat =
      chatsRef.current.find((c) => c.id === scopeId) || activeChat;
    const targetProject =
      projectsRef.current.find((p) => p.id === scopeId) || activeProject;
    const providerIdToUse = payload.overrideProviderId || selectedProviderIdRef.current;
    const provider =
      providersRef.current.find((p) => p.id === providerIdToUse) || providersRef.current[0] || providers[0];
    const effectiveModel = payload.overrideModel || selectedModelRef.current;
    const forcedModelEffort =
      settingsRef.current.modelReasoningOverrides?.[`${provider.id}::${effectiveModel}`];
    let effectiveEffort =
      payload.overrideReasoningEffort || forcedModelEffort || reasoningEffortRef.current;

    let effectiveText = payload.text;
    if (effectiveText.startsWith('/')) {
      const slashRes = handleSlashCommand(effectiveText);
      if (slashRes.handled) return;
      if (slashRes.expandedPrompt) {
        effectiveText = slashRes.expandedPrompt;
      }
    }

    const preparedAttachments: AttachmentItem[] = payload.attachments.map((att) =>
      isBinaryCacheableAttachment(att) && !att.mediaCacheKey
        ? { ...att, mediaCacheKey: buildMediaCacheKey(att) }
        : att,
    );
    const persistPreparedMedia = () => {
      if (preparedAttachments.some((a) => isBinaryCacheableAttachment(a))) {
        void persistAttachmentsToMediaCache({
          scopeType,
          scopeId,
          attachments: preparedAttachments,
          settings: settingsRef.current,
        });
      }
      if (isTauriRuntime()) {
        for (const att of preparedAttachments) {
          if (att.allowOriginalEdit && att.sourceDiskPath) {
            void invokeBackend('set_attachment_edit_permission', {
              path: att.sourceDiskPath,
              allowed: true,
            }).catch(() => {});
          }
        }
      }
    };

    // Remote client mode: ALWAYS execute on Host (no local LLM requests!) and tag with client device label.
    if (isRemoteClientConnected() && !payload.fromRemoteClient && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      const deviceLabel = payload.sourceDevice || getClientDeviceLabel();
      const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const remoteUserMsg: MessageItem = {
        id: userMsgId,
        role: 'user',
        content: effectiveText,
        createdAt: nowIsoTimestamp(),
        inContext: !payload.noContext && !payload.tempContext,
        temporaryContext: payload.tempContext,
        attachments: preparedAttachments.length > 0 ? preparedAttachments : undefined,
        sourceDevice: deviceLabel,
      };
      persistPreparedMedia();
      updateMessagesForScope(scopeType, scopeId, (prev) => [
        ...clearInterruptedFlags(prev),
        remoteUserMsg,
      ]);
      const remoteRunId = beginScopeRun(scopeType, scopeId, `Отправлено на хост (${deviceLabel})…`);

      void (async () => {
        try {
          await invokeBackend('remote_execute_command', {
            targetUrl: remoteHost,
            token: remoteTokenRef.current || null,
            deviceLabel,
            command: {
              id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'send_prompt',
              scope_type: scopeType,
              scope_id: scopeId,
              content: effectiveText,
              provider_id: provider.id,
              model: effectiveModel,
              reasoning_effort: effectiveEffort,
              source_device: deviceLabel,
            },
          });
          appendLog(
            'info',
            'remote::client',
            `Запрос делегирован хосту (${deviceLabel}) → ${scopeType}:${scopeId}`,
          );
          window.setTimeout(() => void handleSyncRemoteWorkspace(), 450);
        } catch (err) {
          const msg = formatError(err, 'Не удалось отправить команду на хост');
          appendLog('error', 'remote::client', msg);
          showToast(msg);
        } finally {
          clearScopeRun(scopeType, scopeId, remoteRunId);
        }
      })();
      return;
    }

    // Seamless mid-run steering for an active native agent loop:
    // keep the running agent loop alive, inject the user's message into context at the earliest
    // safe checkpoint (interrupting only an active LLM stream so the next step immediately sees it).
    const activeAgentRunId =
      isTauriRuntime() && scopeType === 'agent'
        ? activeAgentLoopRunIdRef.current.get(scopeId)
        : undefined;
    if (
      activeAgentRunId !== undefined &&
      !isScopeRunCancelled(scopeType, scopeId, activeAgentRunId)
    ) {
      if (provider.status === 'unavailable') {
        showToast(`Провайдер «${provider.name}» недоступен.`);
        return;
      }
      if (targetProject.ciWatch) {
        setProjects((prev) =>
          prev.map((p) => (p.id === targetProject.id ? { ...p, ciWatch: null } : p)),
        );
      }
      const steerMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const steerUserMsg: MessageItem = {
        id: steerMsgId,
        role: 'user',
        content: effectiveText,
        createdAt: nowIsoTimestamp(),
        inContext: !payload.noContext && !payload.tempContext,
        temporaryContext: payload.tempContext,
        attachments: preparedAttachments.length > 0 ? preparedAttachments : undefined,
        ...(payload.sourceDevice ? { sourceDevice: payload.sourceDevice } : {}),
      };
      persistPreparedMedia();
      projectsRef.current = projectsRef.current.map((p) =>
        p.id === scopeId
          ? { ...p, messages: [...clearInterruptedFlags(p.messages), steerUserMsg] }
          : p,
      );
      updateMessagesForScope(scopeType, scopeId, (prev) => [
        ...clearInterruptedFlags(prev),
        steerUserMsg,
      ]);

      const queue = pendingAgentInjectionsRef.current.get(scopeId) ?? [];
      queue.push({
        id: steerMsgId,
        text: effectiveText,
        attachments: preparedAttachments,
        noContext: payload.noContext,
        tempContext: payload.tempContext,
        providerId: provider.id,
        modelId: effectiveModel,
        effort: effectiveEffort,
      });
      pendingAgentInjectionsRef.current.set(scopeId, queue);
      markScopeRun(
        scopeType,
        scopeId,
        'Вклинено сообщение — учитываю в следующем шаге…',
        activeAgentRunId,
      );

      const matchingSlot = activeSlotsRef.current.find(
        (s) => s.scopeType === scopeType && s.scopeId === scopeId,
      );
      if (matchingSlot) {
        interruptStreamForSteering(matchingSlot.requestId);
      }
      appendLog(
        'info',
        'agent::steer',
        `Сообщение пользователя поставлено на немедленное вклинивание в проект «${targetProject.name}»`,
      );
      return;
    }

    if (payload.interrupt) {
      cancelScopeRun(scopeType, scopeId);
      const matchingSlot = activeSlotsRef.current.find(
        (s) => s.scopeType === scopeType && s.scopeId === scopeId,
      );
      if (matchingSlot) {
        stopRequest(matchingSlot.requestId);
      }
    }
    if (scopeType === 'agent' && targetProject.ciWatch) {
      setProjects((prev) =>
        prev.map((p) => (p.id === targetProject.id ? { ...p, ciWatch: null } : p)),
      );
      appendLog(
        'info',
        'agent::ci_watch',
        'Фоновое ожидание CI прервано — вклинено новое сообщение пользователя',
      );
    }

    if (provider.status === 'unavailable') {
      showToast(`Провайдер «${provider.name}» недоступен.`);
      return;
    }
    setRecentModels((prev) => recordRecentModel(prev, provider.id, effectiveModel));
    recordLocalTextModelActivity(provider, effectiveModel);

    const scopeTitle = scopeType === 'chat' ? targetChat.title : targetProject.name;
    taskStartedAtRef.current[getScopeRunKey(scopeType, scopeId)] = Date.now();
    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    // Auto-title new chat on first prompt
    if (scopeType === 'chat' && targetChat.autoTitled && targetChat.messages.length === 0) {
      const nextTitle = autoGenerateChatTitle(effectiveText || payload.attachments[0]?.name || 'Новый чат');
      setChats((prev) =>
        prev.map((c) => (c.id === scopeId ? { ...c, title: nextTitle, autoTitled: false } : c)),
      );
    }

    const prevScopeMsgs = scopeType === 'chat' ? targetChat.messages : targetProject.messages;
    const interruptedTail = findLastResumableInterrupt(prevScopeMsgs);
    const modelUserText = interruptedTail
      ? buildInterruptedContinuationInstruction({
          interruptedMessage: interruptedTail,
          newUserMessage: effectiveText,
        })
      : effectiveText;

    const userMsg: MessageItem = {
      id: userMsgId,
      role: 'user',
      content: effectiveText,
      createdAt: nowIsoTimestamp(),
      inContext: !payload.noContext && !payload.tempContext,
      temporaryContext: payload.tempContext,
      attachments: preparedAttachments.length > 0 ? preparedAttachments : undefined,
      ...(payload.sourceDevice ? { sourceDevice: payload.sourceDevice } : {}),
    };
    persistPreparedMedia();

    const isAgentPlanBlocked =
      scopeType === 'agent' &&
      (targetProject.policy === 'plan' || targetProject.policy === 'watch') &&
      /(исправ|запиш|удал|edit|write|commit|push|создай файл|\.mwai_preview)/i.test(effectiveText);
    const isHtmlDemoTask =
      scopeType === 'agent' &&
      /\.mwai_preview\/index\.html|интерактивное\s+html-демо|html[- ]?демо/i.test(effectiveText);

    const plannedTool = isAgentPlanBlocked
      ? 'project_edit_file'
      : isHtmlDemoTask
        ? 'project_write_file'
        : 'project_read_file';
    const toolAllowed = isAgentToolAllowed(targetProject.policy, plannedTool);

    const previewWebNote =
      settings.webSearchEnabled &&
      scopeType === 'chat' &&
      effectiveText.trim() &&
      !isHtmlDemoTask
        ? `\n\n${formatWebSearchContext(simulatePreviewWebSearch(effectiveText))}`
        : '';
    const previewAttNote =
      payload.attachments.length > 0
        ? `\n\nПолучены вложения (${payload.attachments.length}): ${payload.attachments
            .map((a) => `\`${a.name}\``)
            .join(', ')}.`
        : '';
    const previewResumePrefix = interruptedTail
      ? `*(Продолжено с места предыдущего обрыва с учётом нового уточнения.)*\n\n`
      : '';

    const fullResponseText =
      scopeType === 'chat'
        ? `${previewResumePrefix}Ответ сформирован моделью **${effectiveModel}** (${provider.name}, reasoning: \`${effectiveEffort}\`).\n\nВы запросили: *«${effectiveText || 'анализ вложений'}»*.${previewAttNote}${previewWebNote}\n\n${
            targetChat.systemPrompt
              ? `Учтён внутренний системный промпт этого чата.\n\n`
              : ''
          }Этот поток выполняется независимо: вы можете прямо сейчас переключиться в другой чат или в режим **Агент** и запустить параллельную задачу.`
        : !toolAllowed
          ? `${previewResumePrefix}Режим **Plan** активно заблокировал мутирующий вызов \`${plannedTool}\`.\n\n### Предложенный план действий\n1. Проанализировать затронутые модули проекта \`${targetProject.name}\`.\n2. После переключения политики в **Auto** или **Build** применить правки с последующей проверкой \`cargo check\`.`
          : isHtmlDemoTask
            ? `${previewResumePrefix}Интерактивное HTML-демо проекта **${targetProject.name}** сохранено в \`.mwai_preview/index.html\`.${previewAttNote}${previewWebNote}\n\n- Обновлена только папка \`.mwai_preview/\` (исключённая в \`.gitignore\`) без создания лишней директории \`demo/\` и без коммита.\n- Встроенный предпросмотр обновлён и запущен во вкладке **HTML-демо**.`
            : `${previewResumePrefix}Шаг выполнен в проекте **${targetProject.name}** (политика \`${targetProject.policy}\`).${previewAttNote}${previewWebNote}\n\n\`\`\`diff src-tauri/src/app_state.rs\n@@ -42,3 +42,4 @@\n     pub concurrency: ConcurrencyManager,\n     pub keep_awake: KeepAwakeCoordinator,\n+    // Verified parallel slot isolation for ${targetProject.name}\n }\n\`\`\`\n\nИзменения проверены без конфликтов.`;

    const isNativeChatStream = isTauriRuntime() && scopeType === 'chat';
    const isNativeAgentLoop = isTauriRuntime() && scopeType === 'agent';

    if (isNativeAgentLoop) {
      const baseStep = targetProject.messages.length;
      const agentSystemPrompt = buildFreshAgentSystemPrompt(targetProject);
      const conversation = buildOpenAiMessages(
        clearInterruptedFlags(targetProject.messages),
        modelUserText,
        agentSystemPrompt,
        {
          noContext: payload.noContext,
          tempContext: payload.tempContext,
          attachments: payload.attachments,
        },
      );

      const nextProjectMessages = [...clearInterruptedFlags(targetProject.messages), userMsg];
      const updatedTargetProject: ProjectSession = {
        ...targetProject,
        messages: nextProjectMessages,
      };
      projectsRef.current = projectsRef.current.map((p) =>
        p.id === scopeId ? updatedTargetProject : p,
      );
      updateMessagesForScope(scopeType, scopeId, (prev) => [...clearInterruptedFlags(prev), userMsg]);

      void runNativeAgentLoop({
        targetProject: updatedTargetProject,
        baseStep,
        conversation,
        provider,
        modelId: effectiveModel,
        effort: effectiveEffort,
        noContext: payload.noContext,
        tempContext: payload.tempContext,
      });
      return;
    }

    const thinkingText = isNativeChatStream || effectiveEffort === 'none'
      ? undefined
      : scopeType === 'chat'
        ? `Режим Чат (${provider.name}): агентные инструменты не подключаются, формирую прямой структурированный ответ.`
        : `Режим Агент (${targetProject.name}, политика ${targetProject.policy}): проверяю разрешённые инструменты и формирую пошаговую карточку.`;

    const assistantMsg: MessageItem = {
      id: assistantMsgId,
      role: 'assistant',
      model: effectiveModel,
      providerId: provider.id,
      createdAt: nowIsoTimestamp(),
      inContext: !payload.noContext,
      temporaryContext: payload.tempContext,
      thinking: thinkingText,
      stepNumber: scopeType === 'agent' ? activeProject.messages.length + 1 : undefined,
      toolCalls:
        scopeType === 'agent'
          ? [
              {
                id: `tc-${Date.now()}`,
                toolName: plannedTool,
                timestamp: formatFullTime(),
                status: toolAllowed ? 'running' : 'blocked',
                summary: toolAllowed
                  ? isHtmlDemoTask
                    ? `Запись интерактивного HTML-демо в .mwai_preview/index.html`
                    : `Чтение контекста проекта ${activeProject.name}`
                  : 'Отклонено политикой Plan (только чтение)',
                argsPreview: isHtmlDemoTask
                  ? `{"path": ".mwai_preview/index.html"}`
                  : `{"project": "${activeProject.name}"}`,
                argsText: JSON.stringify(
                  {
                    project: activeProject.name,
                    policy: targetProject.policy,
                    path: isHtmlDemoTask
                      ? '.mwai_preview/index.html'
                      : plannedTool === 'project_read_file'
                        ? 'src-tauri/src/app_state.rs'
                        : 'src/App.tsx',
                  },
                  null,
                  2,
                ),
              },
            ]
          : undefined,
      content: '',
    };

    updateMessagesForScope(scopeType, scopeId, (prev) => [
      ...clearInterruptedFlags(prev),
      userMsg,
      assistantMsg,
    ]);

    // Real OpenAI-compatible SSE streaming in native Tauri runtime (Chat mode with MCP + web_search tool loop)
    if (isTauriRuntime() && scopeType === 'chat') {
      const chatRunId = beginScopeRun(scopeType, scopeId, 'Подготовка ответа…');
      void (async () => {
        const MAX_CHAT_TOOL_STEPS = 10;
        const MAX_CHAT_TRUNCATED_RETRIES = 2;
        const MAX_CHAT_STREAM_CONTINUATIONS = 2;
        const MAX_CHAT_STREAM_ERROR_RETRIES = 2;
        const MAX_CHAT_NO_TOOL_NUDGES = 3;
        const MAX_CHAT_LOOP_BREAKS = 2;
        let activeAssistantMsgId = assistantMsgId;
        try {
          // Ensure enabled HTTP/SSE MCP servers are probed once before constructing the Chat prompt
          const enabledHttpMcp = mcpServersRef.current.filter(
            (m) =>
              m.enabled &&
              m.transport === 'http_sse' &&
              /^https?:\/\//i.test(m.target.trim()) &&
              !mcpProbesRef.current[m.id]?.ok,
          );
          if (enabledHttpMcp.length > 0) {
            const settled = await Promise.allSettled(
              enabledHttpMcp.map(async (srv) => {
                const res = await invokeBackend<McpProbeResult>('probe_mcp_server', {
                  server: mapUiMcpToRust(srv),
                });
                return { srv, res };
              }),
            );
            const probeUpdates: Record<string, McpProbeResult> = {};
            for (const entry of settled) {
              if (entry.status === 'fulfilled' && entry.value.res) {
                probeUpdates[entry.value.srv.id] = entry.value.res;
                if (entry.value.res.ok) {
                  appendLog(
                    'info',
                    'mcp::auto-probe',
                    `${entry.value.srv.name}: загружено инструментов ${entry.value.res.tools.length}`,
                  );
                } else if (entry.value.res.error) {
                  appendLog(
                    'warn',
                    'mcp::auto-probe',
                    `${entry.value.srv.name}: ${entry.value.res.error}`,
                  );
                }
              }
            }
            if (Object.keys(probeUpdates).length > 0) {
              setMcpProbes((prev) => {
                const next = { ...prev, ...probeUpdates };
                mcpProbesRef.current = next;
                return next;
              });
            }
          }

          const toolsByServer: Record<string, McpToolInfo[]> = {};
          for (const [sid, probe] of Object.entries(mcpProbesRef.current)) {
            if (probe.ok) toolsByServer[sid] = probe.tools;
          }

          const curSettings = settingsRef.current;
          const mcpSection = buildMcpPromptSection(mcpServersRef.current, toolsByServer, {
            includeCallFormat: true,
            allowRuleLearning: curSettings.autoSelfLearn ?? true,
          });
          const hasLinkedChatProject = Boolean(
            chatProjectContextEnabledRef.current &&
              (projectsRef.current.find(
                (p) => p.id === (chatLinkedProjectIdRef.current || activeProjectIdRef.current),
              ) ||
                activeProject),
          );
          const chatToolsParts: string[] = [];
          if (curSettings.webSearchEnabled) {
            chatToolsParts.push(
              'Доступен живой веб-поиск: <tool_call>{"name": "web_search", "args": {"query": "поисковый запрос"}}</tool_call> — используй только для актуальных новостей и публичных данных из интернета.',
            );
          }
          if (curSettings.officeDocumentToolsEnabled !== false) {
            const currentChatForPrompt = chatsRef.current.find((c) => c.id === scopeId);
            const authorizedAtts = [
              ...(currentChatForPrompt?.messages.flatMap((m) => m.attachments ?? []) ?? []),
              ...preparedAttachments,
            ].filter((a) => Boolean(a.allowOriginalEdit && a.sourceDiskPath));
            if (isTauriRuntime()) {
              for (const att of authorizedAtts) {
                if (att.sourceDiskPath) {
                  void invokeBackend('set_attachment_edit_permission', {
                    path: att.sourceDiskPath,
                    allowed: true,
                  }).catch(() => {});
                }
              }
            }
            const authorizedOriginalFiles = Array.from(new Set(authorizedAtts.map((a) => a.name)));
            chatToolsParts.push(
              buildChatOfficeToolPromptLine(hasLinkedChatProject, authorizedOriginalFiles),
            );
          }
          if (mcpSection) {
            chatToolsParts.push(mcpSection);
          }
          if (chatToolsParts.length > 0) {
            chatToolsParts.push(
              `Работа с длинными ответами инструментов без потерь:\n${buildToolOutputQueryPromptLine()}`,
            );
          }
          const chatToolsSpec = chatToolsParts.join('\n\n');

          // Do not inject irrelevant web search results when the query likely targets an active MCP server (e.g. Tasky).
          const targetsMcp = queryLikelyTargetsMcp(
            effectiveText,
            mcpServersRef.current,
            toolsByServer,
          );
          let webSearchContext: string | undefined;
          if (curSettings.webSearchEnabled && effectiveText.trim() && !targetsMcp) {
            try {
              const searchRes = await runLiveWebSearch(effectiveText);
              if (searchRes.hits.length > 0) {
                webSearchContext = formatWebSearchContext(searchRes);
                appendLog(
                  'info',
                  'web::search',
                  `Веб-поиск добавил ${searchRes.hits.length} источников (${searchRes.engine})`,
                );
              }
            } catch (searchErr) {
              appendLog(
                'warn',
                'web::search',
                `Поиск пропущен: ${formatError(searchErr, 'offline')}`,
              );
            }
          }

          const linkedChatProject = chatProjectContextEnabledRef.current
            ? projectsRef.current.find(
                (p) => p.id === (chatLinkedProjectIdRef.current || activeProjectIdRef.current),
              ) || activeProject
            : null;
          const linkedProjectContextBlock = linkedChatProject
            ? [
                `\n\n[ПОДКЛЮЧЁННЫЙ КОНТЕКСТ ПРОЕКТА (активен по запросу пользователя в чате)]`,
                `Проект: ${linkedChatProject.name}`,
                linkedChatProject.rootPath ? `Путь: ${linkedChatProject.rootPath}` : '',
                linkedChatProject.remoteRepo ? `Репозиторий: ${linkedChatProject.remoteRepo}` : '',
                linkedChatProject.gitBranch ? `Ветка Git: ${linkedChatProject.gitBranch}` : '',
                linkedChatProject.description?.trim()
                  ? `Описание и заметки проекта:\n${linkedChatProject.description.trim()}`
                  : '',
                linkedChatProject.agentsMdContent?.trim()
                  ? `AGENTS.md (фрагмент):\n${linkedChatProject.agentsMdContent.trim().slice(0, 3500)}`
                  : '',
                linkedChatProject.files.length > 0
                  ? `Файлы верхнего уровня: ${linkedChatProject.files
                      .slice(0, 40)
                      .map((f) => f.path || f.name)
                      .join(', ')}`
                  : '',
                (() => {
                  const ops = consumeManualFileOps(linkedChatProject.id);
                  return ops.length > 0 ? formatManualFileOpsContext(ops) : '';
                })(),
              ]
                .filter(Boolean)
                .join('\n')
            : '';

          const runtimeCtx = buildRuntimeContextSummary({
            platform: curSettings.platform,
            isTauri: isTauriRuntime(),
            viewportWidth: typeof window !== 'undefined' ? window.innerWidth : undefined,
            viewportHeight: typeof window !== 'undefined' ? window.innerHeight : undefined,
            mode: 'chat',
            appVersion: currentVersion,
            webSearchEnabled: curSettings.webSearchEnabled,
            allowLocalShellTool: resolveLocalShellToolMode(curSettings) !== 'off',
            localShellToolMode: resolveLocalShellToolMode(curSettings),
            mcpServers: mcpServersRef.current,
            toolsByServer,
            ...(linkedChatProject ? { activeProjectName: linkedChatProject.name } : {}),
          });

          const chatSystemPrompt = `${buildChatSystemPromptFromTemplate({
            baseTemplate: curSettings.promptTemplates?.chatBaseTemplate,
            chatSystemPrompt: targetChat.systemPrompt,
            chatToolsSpec,
            currentDate: runtimeCtx.currentDate,
            currentDateTime: runtimeCtx.currentDateTime,
            deviceInfo: runtimeCtx.deviceInfo,
            envCapabilities: runtimeCtx.envCapabilities,
          })}${linkedProjectContextBlock}`;

          const chatEffectiveCtxLength = resolveEffectiveContextLength({
            modelOverride: curSettings.modelContextOverrides?.[`${provider.id}::${effectiveModel}`],
            capabilityContextLength: resolveModelCapability(
              capabilityCacheRef.current,
              provider,
              effectiveModel,
            ).contextLength,
            providerContextLength: provider.contextLength,
          });

          let workingChatMessages = clearInterruptedFlags(targetChat.messages);
          let conversation = buildOpenAiMessages(
            workingChatMessages,
            modelUserText,
            chatSystemPrompt,
            {
              noContext: payload.noContext,
              tempContext: payload.tempContext,
              attachments: payload.attachments,
              webSearchContext,
            },
          );

          const chatThresholdPct = curSettings.autoCompactThresholdPct ?? 78;
          if (
            !payload.noContext &&
            shouldTriggerAutoCompact({
              messages: workingChatMessages,
              contextLength: chatEffectiveCtxLength,
              thresholdPct: chatThresholdPct,
              extraSystemChars: chatSystemPrompt.length,
              conversationTokensEstimate: estimateConversationTokens(conversation),
            })
          ) {
            const activeCount = workingChatMessages.filter((m) => m.inContext || m.temporaryContext).length;
            const dynamicKeepRecent = Math.max(2, Math.min(6, activeCount - 2));
            const { older } = extractCompactionCandidates(workingChatMessages, dynamicKeepRecent);
            if (older.length > 0) {
              markScopeRun(scopeType, scopeId, 'Сжатие контекста чата…', chatRunId);
              const llmSummary = await runQuickLlmTextCompletion(
                buildCompactionSummaryPrompt(older, undefined),
                provider,
                effectiveModel,
                15000,
              );
              const compactRes = runThreeStageCompaction({
                messages: workingChatMessages,
                keepRecent: dynamicKeepRecent,
                llmSummaryText: llmSummary || undefined,
                nowTime: nowIsoTimestamp(),
              });
              if (compactRes.stats.summarizedMessages > 0) {
                const slimActive = archiveOldCompactedMessages(
                  scopeType,
                  scopeId,
                  compactRes.messages,
                );
                workingChatMessages = slimActive;
                updateMessagesForScope(scopeType, scopeId, (prev) => [
                  ...slimActive,
                  ...prev.filter((m) => m.id === userMsgId || m.id === assistantMsgId),
                ]);
                conversation = buildOpenAiMessages(
                  slimActive,
                  modelUserText,
                  chatSystemPrompt,
                  {
                    noContext: payload.noContext,
                    tempContext: payload.tempContext,
                    attachments: payload.attachments,
                    webSearchContext,
                  },
                );
                appendLog(
                  'info',
                  'agent::compact',
                  `Авто-сжатие чата (${llmSummary ? 'ИИ' : 'экстрактивно'}): ~${compactRes.stats.estimatedTokensBefore} → ~${compactRes.stats.estimatedTokensAfter} ток.`,
                );
              }
            }
          }

          const hasAnyChatTool = chatToolsParts.length > 0;
          activeAssistantMsgId = assistantMsgId;
          let recordedToolCalls: NonNullable<MessageItem['toolCalls']> = [];
          let runGeneratedAttachments: AttachmentItem[] = [];
          const recordRunAttachment = (att: AttachmentItem, replacedSourceName?: string) => {
            const norm = (s: string) => s.trim().toLowerCase();
            const attName = norm(att.name);
            const srcNorm = replacedSourceName ? norm(replacedSourceName.split(/[/\\]/).pop() || replacedSourceName) : '';
            runGeneratedAttachments = [
              ...runGeneratedAttachments.filter((prev) => {
                const pn = norm(prev.name);
                if (prev.id === att.id || pn === attName) return false;
                if (srcNorm && pn === srcNorm) return false;
                return true;
              }),
              att,
            ];
          };
          const mergeFinalAttachments = (existing?: AttachmentItem[]): AttachmentItem[] | undefined => {
            if (runGeneratedAttachments.length === 0) return existing;
            const out = [...(existing ?? [])];
            for (const att of runGeneratedAttachments) {
              const lower = att.name.trim().toLowerCase();
              const already = out.some(
                (e) => e.id === att.id || e.name.trim().toLowerCase() === lower,
              );
              if (!already) out.push(att);
            }
            return out.length > 0 ? out : existing;
          };
          const spawnNextChatStepCard = (activityHint?: string) => {
            const nextId = `msg-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            activeAssistantMsgId = nextId;
            recordedToolCalls = [];
            updateMessagesForScope(scopeType, scopeId, (prev) => [
              ...prev,
              {
                id: nextId,
                role: 'assistant',
                model: effectiveModel,
                content: '',
                createdAt: nowIsoTimestamp(),
                inContext: true,
                temporaryContext: false,
                ...(activityHint ? { activityHint } : {}),
              },
            ]);
          };

          const stripCompleteToolCallTags = (text: string) => stripToolCallMarkup(text);

          markScopeRun(scopeType, scopeId, 'Генерация ответа…', chatRunId);
          let retriedChatReasoningEffort = false;
          let chatTruncatedRetries = 0;
          let chatStreamContinuationRetries = 0;
          let chatStreamErrorRetries = 0;
          let chatConsecutiveNoToolNudges = 0;
          let chatLoopBreaksUsed = 0;
          let chatStreamingReasoningLoopStopped = false;
          const chatSupervisorHistory: SupervisorHistoryEntry[] = [];
          const chatMcpOutcomesByServer = new Map<string, string[]>();
          const chatOutputBuffer = getScopeToolOutputBuffer(scopeType, scopeId);
          try {
          for (let step = 0; step < MAX_CHAT_TOOL_STEPS; step++) {
            chatStreamingReasoningLoopStopped = false;
            if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) break;
            markScopeRun(
              scopeType,
              scopeId,
              step === 0 ? 'Генерация ответа…' : `Обработка результата (шаг ${step + 1})…`,
              chatRunId,
            );
            let finalSnap!: StreamSnapshot;
            let chatBusyRetries = 0;
            let releaseChatSlot: (() => void) | null = null;
            try {
              releaseChatSlot = await acquireScopeProviderSlot({
                provider,
                scopeType,
                scopeId,
                label: `Чат: ${scopeTitle}`,
                runId: chatRunId,
              });
              if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) break;

              let started: StartStreamResponse | null = null;
              while (true) {
                try {
                  started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
                    providerId: provider.id,
                    model: effectiveModel,
                    messages: conversation,
                    reasoningEffort: effectiveEffort,
                    generationParams: toRustGenerationParams(),
                    scopeId,
                  });
                  break;
                } catch (startErr) {
                  const errText = formatError(startErr, '');
                  if (isProviderBusyErrorText(errText) && chatBusyRetries < 12) {
                    chatBusyRetries += 1;
                    markScopeRun(scopeType, scopeId, 'Ожидание освобождения слота провайдера…', chatRunId);
                    await new Promise((r) => setTimeout(r, 480));
                    if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) {
                      started = null;
                      break;
                    }
                    continue;
                  }
                  throw startErr;
                }
              }
              if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) break;
              if (!started) throw new Error('Не удалось запустить поток LLM');

              const nativeReqId = started.request_id;
              activeSlotsRef.current = [
                ...activeSlotsRef.current,
                {
                  requestId: nativeReqId,
                  providerId: provider.id,
                  model: effectiveModel,
                  scopeType,
                  scopeId,
                  scopeTitle,
                  startedAt: Date.now(),
                },
              ];
              setActiveSlots(activeSlotsRef.current);
              if (step === 0) {
                appendLog(
                  'info',
                  'llm::stream',
                  `Запущен реальный поток ${effectiveModel} (${provider.name}) в «${scopeTitle}»`,
                );
              }

              finalSnap = await new Promise<StreamSnapshot>((resolve) => {
                let settled = false;
                let lastChatRepetitionCheckLen = 0;
                let lastChatReasoningCheckLen = 0;
                const settleResolve = (val: StreamSnapshot) => {
                  if (settled) return;
                  settled = true;
                  streamResolversRef.current.delete(nativeReqId);
                  streamLatestSnapRef.current.delete(nativeReqId);
                  clearInterval(pollTimer);
                  streamTimersRef.current.delete(nativeReqId);
                  const unlisten = streamUnlistenRef.current.get(nativeReqId);
                  if (unlisten) {
                    unlisten();
                    streamUnlistenRef.current.delete(nativeReqId);
                  }
                  activeSlotsRef.current = activeSlotsRef.current.filter(
                    (s) => s.requestId !== nativeReqId,
                  );
                  setActiveSlots(activeSlotsRef.current);
                  resolve(val);
                };
                streamResolversRef.current.set(nativeReqId, (s) => {
                  settleResolve(
                    s ?? {
                      request_id: nativeReqId,
                      status: 'stopped',
                      content: '',
                      reasoning: '',
                      error: null,
                      tokens_used: 0,
                      tok_per_sec: 0,
                      usage: { finish_reason: 'stopped' },
                    },
                  );
                });

                const applySnap = (snap: StreamSnapshot) => {
                  if (snap.request_id !== nativeReqId || settled) return;
                  streamLatestSnapRef.current.set(nativeReqId, snap);
                  const liveVisible = hasAnyChatTool
                    ? stripCompleteToolCallTags(snap.content)
                    : snap.content;

                  if (
                    snap.status === 'streaming' &&
                    liveVisible.length >= 220 &&
                    liveVisible.length - lastChatRepetitionCheckLen >= 110
                  ) {
                    lastChatRepetitionCheckLen = liveVisible.length;
                    const rep = detectStreamingRepetitionLoop(liveVisible);
                    if (rep.detected) {
                      const cleaned = trimRepeatedTail(liveVisible, rep.repeatedPhrase);
                      void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(
                        () => {},
                      );
                      appendLog(
                        'warn',
                        'llm::guard',
                        `Автостоп зацикливания текста в чате: ${rep.reason || ''}`,
                      );
                      const targetMsgId = activeAssistantMsgId;
                      updateMessagesForScope(scopeType, scopeId, (prev) =>
                        prev.map((m) =>
                          m.id === targetMsgId
                            ? {
                                ...m,
                                content: cleaned,
                                rawContent: snap.content || m.rawContent,
                                thinking: snap.reasoning || m.thinking,
                                stepIssueLabel: 'автостоп зацикливания текста',
                              }
                            : m,
                        ),
                      );
                      settleResolve({ ...snap, status: 'done', content: cleaned });
                      return;
                    }
                  }

                  if (
                    snap.status === 'streaming' &&
                    snap.reasoning &&
                    snap.reasoning.length >= 600 &&
                    snap.reasoning.length - lastChatReasoningCheckLen >= 350
                  ) {
                    lastChatReasoningCheckLen = snap.reasoning.length;
                    if (detectReasoningTextLoop(snap.reasoning)) {
                      chatStreamingReasoningLoopStopped = true;
                      void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(
                        () => {},
                      );
                      appendLog(
                        'warn',
                        'chat::supervisor',
                        'Автостоп зацикливания рассуждений <think> в чате — запрос смены стратегии',
                      );
                      settleResolve({ ...snap, status: 'done' });
                      return;
                    }
                  }

                  const mappedUsage = mapRustUsageToUi(snap.usage, {
                    tokensUsed: snap.tokens_used > 0 ? snap.tokens_used : undefined,
                    tokPerSec: snap.tok_per_sec > 0 ? snap.tok_per_sec : undefined,
                    providerName: provider.name,
                    modelId: effectiveModel,
                  });

                  const streamMsgId = activeAssistantMsgId;
                  const streamToolCallsSnapshot =
                    recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === streamMsgId
                        ? {
                            ...m,
                            content:
                              snap.status === 'error'
                                ? `${liveVisible}\n\n**Ошибка LLM:** ${snap.error || 'неизвестный сбой'}`.trim()
                                : liveVisible,
                            rawContent: snap.content || m.rawContent,
                            thinking: snap.reasoning || m.thinking,
                            interrupted: snap.status === 'stopped',
                            tokensUsed: snap.tokens_used > 0 ? snap.tokens_used : undefined,
                            tokPerSec: snap.tok_per_sec > 0 ? snap.tok_per_sec : undefined,
                            usage: mappedUsage ?? m.usage,
                            toolCalls: streamToolCallsSnapshot ?? m.toolCalls,
                          }
                        : m,
                    ),
                  );

                  if (snap.status !== 'streaming') {
                    settleResolve(snap);
                  }
                };

                if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) {
                  void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(() => {});
                  settleResolve({
                    request_id: nativeReqId,
                    status: 'stopped',
                    content: '',
                    reasoning: '',
                    error: null,
                    tokens_used: 0,
                    tok_per_sec: 0,
                    usage: { finish_reason: 'stopped' },
                  });
                  return;
                }

                let lastChatEventAt = Date.now();
                const applySnapEvent = (snap: StreamSnapshot) => {
                  if (snap.request_id !== nativeReqId || settled) return;
                  lastChatEventAt = Date.now();
                  applySnap(snap);
                };

                void listenBackendEvent<StreamSnapshot>('mwai://llm-stream', applySnapEvent).then(
                  (unlisten) => {
                    if (settled) unlisten();
                    else streamUnlistenRef.current.set(nativeReqId, unlisten);
                  },
                );

                const pollTimer = setInterval(async () => {
                  if (settled) return;
                  if (Date.now() - lastChatEventAt < 750) return;
                  try {
                    const snap = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
                      requestId: nativeReqId,
                    });
                    if (snap) applySnapEvent(snap);
                  } catch {
                    // Ignore transient poll error
                  }
                }, 400);

                streamTimersRef.current.set(nativeReqId, pollTimer);
              });
            } finally {
              releaseChatSlot?.();
            }

            if (finalSnap.status !== 'done') {
              const capStatus: 'error' | 'stopped' =
                finalSnap.status === 'error' ? 'error' : 'stopped';
              setCapabilityCache((prev) =>
                learnCapabilityFromResponse(prev, {
                  providerId: provider.id,
                  modelId: effectiveModel,
                  requestedEffort: effectiveEffort,
                  observedThinkingText: finalSnap.reasoning,
                  observedReasoningTokens: finalSnap.usage?.reasoning_tokens ?? undefined,
                  status: capStatus,
                }),
              );
              setChats((prev) => {
                const finished = prev.find((c) => c.id === scopeId);
                if (finished) persistChatToDisk(finished);
                return prev;
              });
              if (finalSnap.status === 'error' && finalSnap.error) {
                if (!retriedChatReasoningEffort) {
                  const learned = handleReasoningEffortError(
                    provider.id,
                    effectiveModel,
                    finalSnap.error,
                  );
                  if (learned) {
                    retriedChatReasoningEffort = true;
                    effectiveEffort = learned.fallbackEffort;
                    step -= 1;
                    markScopeRun(
                      scopeType,
                      scopeId,
                      `Уровень «${learned.fallbackEffort}» — повтор…`,
                      chatRunId,
                    );
                    continue;
                  }
                }
                if (
                  chatStreamErrorRetries < MAX_CHAT_STREAM_ERROR_RETRIES &&
                  step < MAX_CHAT_TOOL_STEPS - 1 &&
                  isRetryableStreamError(finalSnap.error)
                ) {
                  chatStreamErrorRetries += 1;
                  const delayMs = computeRetryDelayMs(chatStreamErrorRetries);
                  appendLog(
                    'warn',
                    'chat::retry',
                    `Временный сбой потока LLM (${finalSnap.error}) — повтор #${chatStreamErrorRetries} через ${delayMs} мс`,
                  );
                  markScopeRun(
                    scopeType,
                    scopeId,
                    `Повтор после сбоя сети (#${chatStreamErrorRetries})…`,
                    chatRunId,
                  );
                  await new Promise((r) => setTimeout(r, delayMs));
                  if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) break;
                  continue;
                }
                appendLog('error', 'llm::stream', finalSnap.error);
                playUiSound('error', settingsRef.current.soundsEnabled);
                notifyModelOutcome('error', { scopeType, scopeId });
                showToast(`Ошибка LLM: ${finalSnap.error}`);
              }
              break;
            }
            chatStreamErrorRetries = 0;

            const parsedStep = hasAnyChatTool
              ? extractAgentToolCalls(finalSnap.content)
              : { toolCalls: [], visibleText: finalSnap.content, thinking: '', hasTruncatedToolCall: false };

            const cleanChatVisible = hasAnyChatTool
              ? stripToolCallMarkup(
                  parsedStep.visibleText.trim() ||
                    (parsedStep.toolCalls.length > 0 ? '' : finalSnap.content),
                )
              : parsedStep.visibleText || finalSnap.content;

            // Chat Guard #1: truncated tool call detection & retry
            if (hasAnyChatTool && parsedStep.hasTruncatedToolCall && parsedStep.toolCalls.length === 0) {
              chatTruncatedRetries += 1;
              appendLog(
                'warn',
                'chat::guard',
                `Сработала защита #${chatTruncatedRetries} (truncated tool call) в чате`,
              );
              if (chatTruncatedRetries <= MAX_CHAT_TRUNCATED_RETRIES && step < MAX_CHAT_TOOL_STEPS - 1) {
                const retryPrompt = renderPromptTemplate(
                  resolvePromptTemplate(
                    settingsRef.current.promptTemplates,
                    'truncatedToolRetryPrompt',
                  ),
                  { attempt: String(chatTruncatedRetries) },
                );
                const truncStepMsgId = activeAssistantMsgId;
                const truncToolCallsSnap =
                  recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
                updateMessagesForScope(scopeType, scopeId, (prev) =>
                  prev.map((m) =>
                    m.id === truncStepMsgId
                      ? {
                          ...m,
                          content: cleanChatVisible || 'Вызов инструмента оборвался — повторяю…',
                          rawContent: finalSnap.content || m.rawContent,
                          thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                          stepIssueLabel: 'truncated tool call — повтор',
                          toolCalls: truncToolCallsSnap ?? m.toolCalls,
                        }
                      : m,
                  ),
                );
                if (
                  shouldPreserveChatStepBeforeContinuing({
                    visibleText: cleanChatVisible,
                    toolCallCount: recordedToolCalls.length,
                    hasIssueLabel: true,
                  })
                ) {
                  spawnNextChatStepCard(`Повтор оборванного вызова (#${chatTruncatedRetries})…`);
                }
                conversation.push({ role: 'assistant', content: cleanChatVisible || '(вызов инструмента оборвался)' });
                conversation.push({ role: 'user', content: retryPrompt });
                markScopeRun(scopeType, scopeId, `Повтор оборванного вызова (#${chatTruncatedRetries})…`, chatRunId);
                continue;
              }
            } else {
              chatTruncatedRetries = 0;
            }

            if (parsedStep.toolCalls.length === 0) {
              // Chat Guard #2: stream completeness (length, stream_eof, unclosed <think>, mid-word cutoff)
              if (
                !chatStreamingReasoningLoopStopped &&
                chatStreamContinuationRetries < MAX_CHAT_STREAM_CONTINUATIONS &&
                step < MAX_CHAT_TOOL_STEPS - 1
              ) {
                const completeness = evaluateStreamCompleteness({
                  content: cleanChatVisible,
                  reasoning: parsedStep.thinking || finalSnap.reasoning,
                  finishReason: finalSnap.usage?.finish_reason,
                  hasToolCalls: false,
                  promptTemplates: settingsRef.current.promptTemplates,
                });
                if (completeness.isIncomplete && completeness.nudgePrompt) {
                  chatStreamContinuationRetries += 1;
                  appendLog(
                    'warn',
                    'chat::stream_resume',
                    `Обрыв вывода в чате (${completeness.reason}) — запрашиваю продолжение #${chatStreamContinuationRetries}`,
                  );
                  const resumeStepMsgId = activeAssistantMsgId;
                  const resumeToolCallsSnap =
                    recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === resumeStepMsgId
                        ? {
                            ...m,
                            content: cleanChatVisible,
                            rawContent: finalSnap.content || m.rawContent,
                            thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                            stepIssueLabel: completeness.reason || 'stream truncated',
                            toolCalls: resumeToolCallsSnap ?? m.toolCalls,
                          }
                        : m,
                    ),
                  );
                  if (
                    shouldPreserveChatStepBeforeContinuing({
                      visibleText: cleanChatVisible,
                      toolCallCount: recordedToolCalls.length,
                      hasIssueLabel: true,
                    })
                  ) {
                    spawnNextChatStepCard(`Продолжение ответа (#${chatStreamContinuationRetries})…`);
                  }
                  conversation.push({ role: 'assistant', content: finalSnap.content });
                  conversation.push({ role: 'user', content: completeness.nudgePrompt });
                  markScopeRun(
                    scopeType,
                    scopeId,
                    `Продолжение ответа (#${chatStreamContinuationRetries})…`,
                    chatRunId,
                  );
                  continue;
                }
              }
              chatStreamContinuationRetries = 0;

              // Chat Guard #3: reasoning loop, unparsed tool markup, empty answer after tools, intent nudge
              const chatNudge =
                step < MAX_CHAT_TOOL_STEPS - 1
                  ? evaluateChatNoToolResponse({
                      visibleText: cleanChatVisible,
                      rawContent: finalSnap.content,
                      reasoning: parsedStep.thinking || finalSnap.reasoning,
                      hasAnyChatTool,
                      history: chatSupervisorHistory,
                      nudgesUsed: chatConsecutiveNoToolNudges,
                      maxNudges: MAX_CHAT_NO_TOOL_NUDGES,
                      promptTemplates: settingsRef.current.promptTemplates,
                    })
                  : { shouldContinue: false };

              if (chatNudge.shouldContinue && chatNudge.nudgePrompt) {
                chatConsecutiveNoToolNudges += 1;
                appendLog(
                  'warn',
                  'chat::supervisor',
                  `Супервизор чата (${chatNudge.guardrail}) запросил продолжение #${chatConsecutiveNoToolNudges}`,
                );
                const nudgeStepMsgId = activeAssistantMsgId;
                const nudgeToolCallsSnap =
                  recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
                updateMessagesForScope(scopeType, scopeId, (prev) =>
                  prev.map((m) =>
                    m.id === nudgeStepMsgId
                      ? {
                          ...m,
                          content: cleanChatVisible,
                          rawContent: finalSnap.content || m.rawContent,
                          thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                          stepIssueLabel: chatNudge.issueLabel,
                          toolCalls: nudgeToolCallsSnap ?? m.toolCalls,
                        }
                      : m,
                  ),
                );
                // Preserve real intermediate replies instead of overwriting them on the next step
                if (
                  shouldPreserveChatStepBeforeContinuing({
                    visibleText: cleanChatVisible,
                    toolCallCount: recordedToolCalls.length,
                    hasIssueLabel: true,
                  })
                ) {
                  spawnNextChatStepCard(
                    chatNudge.guardrail === 'intent_nudge'
                      ? 'Переход к выполнению инструментов…'
                      : 'Продолжение ответа…',
                  );
                }
                conversation.push({
                  role: 'assistant',
                  content:
                    chatNudge.guardrail === 'unparsed_tool_markup'
                      ? cleanChatVisible || '(попытка вызова инструмента в неверной разметке)'
                      : chatNudge.guardrail === 'reasoning_loop_detector'
                        ? cleanChatVisible || '(рассуждения зациклились без вывода ответа или инструмента)'
                        : finalSnap.content,
                });
                conversation.push({ role: 'user', content: chatNudge.nudgePrompt });
                markScopeRun(
                  scopeType,
                  scopeId,
                  chatNudge.guardrail === 'intent_nudge'
                    ? 'Переход к вызову инструмента…'
                    : 'Корректировка ответа…',
                  chatRunId,
                );
                continue;
              }

              const finalText = cleanChatVisible;
              const finalStepMsgId = activeAssistantMsgId;
              const finalToolCallsSnap =
                recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === finalStepMsgId
                    ? {
                        ...m,
                        content: finalText,
                        rawContent: finalSnap.content || m.rawContent,
                        thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                        stepIssueLabel: chatNudge.escalatedStop
                          ? chatNudge.issueLabel
                          : m.stepIssueLabel,
                        toolCalls: finalToolCallsSnap ?? m.toolCalls,
                        attachments: mergeFinalAttachments(m.attachments),
                      }
                    : m,
                ),
              );
              setCapabilityCache((prev) =>
                learnCapabilityFromResponse(prev, {
                  providerId: provider.id,
                  modelId: effectiveModel,
                  requestedEffort: effectiveEffort,
                  observedThinkingText: finalSnap.reasoning,
                  observedReasoningTokens: finalSnap.usage?.reasoning_tokens ?? undefined,
                  status: 'done',
                }),
              );
              recordLocalTextModelActivity(provider, effectiveModel);
              setChats((prev) => {
                const finished = prev.find((c) => c.id === scopeId);
                if (finished) persistChatToDisk(finished);
                return prev;
              });
              playUiSound('response_done', settingsRef.current.soundsEnabled);
              notifyModelOutcome('result', { scopeType, scopeId });
              dispatchDesktopNotification(
                `mwai · ${scopeTitle}`,
                'Ответ модели готов',
                settingsRef.current.notificationsEnabled,
              );
              if (chatMcpOutcomesByServer.size > 0) {
                runMcpPostRunReflection({
                  outcomesByServer: chatMcpOutcomesByServer,
                  userQuery: effectiveText,
                  finalAnswer: finalText,
                  provider,
                  modelId: effectiveModel,
                });
              }
              break;
            }

            // Reset no-tool streak once the model actually invokes tools
            chatConsecutiveNoToolNudges = 0;
            chatStreamContinuationRetries = 0;

            const stepMsgId = activeAssistantMsgId;
            if (step === MAX_CHAT_TOOL_STEPS - 1) {
              const finalText = cleanChatVisible;
              const maxStepToolCallsSnap =
                recordedToolCalls.length > 0 ? [...recordedToolCalls] : null;
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId
                    ? {
                        ...m,
                        content: finalText,
                        rawContent: finalSnap.content || m.rawContent,
                        thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                        stepIssueLabel: 'лимит шагов инструментов в чате',
                        toolCalls: maxStepToolCallsSnap ?? m.toolCalls,
                        attachments: mergeFinalAttachments(m.attachments),
                      }
                    : m,
                ),
              );
              break;
            }

            // Preserve any intermediate visible commentary produced alongside tool calls on this step
            if (cleanChatVisible.trim()) {
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId
                    ? {
                        ...m,
                        content: cleanChatVisible,
                        rawContent: finalSnap.content || m.rawContent,
                        thinking: finalSnap.reasoning || parsedStep.thinking || m.thinking,
                      }
                    : m,
                ),
              );
            }

            // Execute requested MCP / web_search / generate_document / edit_document tool calls and feed results back to the model
            const resultBlocks: string[] = [];
            const stepToolSignatures: string[] = [];
            let stepHadError = false;
            let stepErrorSig: string | undefined;
            for (const tc of parsedStep.toolCalls) {
              stepToolSignatures.push(buildToolCallSignature(tc.name, tc.args ?? {}));
              if (isScopeRunCancelled(scopeType, scopeId, chatRunId)) break;
              markScopeRun(scopeType, scopeId, `Выполняется ${tc.name}…`, chatRunId);
              const callId = `chat-tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              const argsText = JSON.stringify(tc.args ?? {}, null, 2);
              const pendingEntry = {
                id: callId,
                toolName: tc.name,
                timestamp: formatFullTime(),
                status: 'running' as const,
                summary: `Вызов ${tc.name}…`,
                argsPreview: JSON.stringify(tc.args ?? {}).slice(0, 140),
                argsText,
              };
              recordedToolCalls.push(pendingEntry);
              const pendingToolCallsSnap = [...recordedToolCalls];
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId ? { ...m, toolCalls: pendingToolCallsSnap } : m,
                ),
              );

              let execResult: AgentToolExecutionResult;
              const mcpParsed = parseMcpAgentToolName(
                tc.name,
                mcpServersRef.current.filter((s) => s.enabled).map((s) => s.id),
              );
              if (mcpParsed) {
                const { cleanArgs, extractSpec } = splitMwaiExtractArg(tc.args);
                try {
                  const mcpRes = await invokeBackend<McpCallResult>('call_mcp_tool', {
                    serverId: mcpParsed.serverId,
                    toolName: mcpParsed.mcpToolName,
                    arguments: cleanArgs,
                  });
                  if (mcpRes && mcpRes.ok && !mcpRes.is_error && extractSpec) {
                    const rawEntry = chatOutputBuffer.store({
                      toolName: tc.name,
                      summary: `MCP ${mcpParsed.mcpToolName} выполнен`,
                      rawOutput: mcpRes.output,
                    });
                    const extracted = executeToolOutputQuery(chatOutputBuffer, {
                      ...extractSpec,
                      output_id: rawEntry.id,
                    });
                    execResult = {
                      status: extracted.status,
                      tool_name: tc.name,
                      summary: `MCP ${mcpParsed.mcpToolName} → ${extracted.summary} [полный ответ: ${rawEntry.id}]`,
                      output: `[Полный ответ MCP сохранён в буфере как ${rawEntry.id} (${rawEntry.charCount.toLocaleString('ru-RU')} симв., ${rawEntry.lineCount} строк); для доп. выборок используй tool_output_query]\n\n${extracted.output}`,
                    };
                  } else {
                    execResult = mcpRes
                      ? {
                          status: mcpRes.ok && !mcpRes.is_error ? 'ok' : 'error',
                          tool_name: tc.name,
                          summary: mcpRes.ok
                            ? `MCP ${mcpParsed.mcpToolName} выполнен`
                            : `Ошибка MCP ${mcpParsed.mcpToolName}`,
                          output: mcpRes.output,
                        }
                      : {
                          status: 'error',
                          tool_name: tc.name,
                          summary: 'Пустой ответ MCP-сервера',
                          output: '',
                        };
                  }
                } catch (err) {
                  execResult = {
                    status: 'error',
                    tool_name: tc.name,
                    summary: `Ошибка MCP ${mcpParsed.mcpToolName}`,
                    output: formatError(err, 'unknown MCP error'),
                  };
                }
                const mcpList = chatMcpOutcomesByServer.get(mcpParsed.serverId) ?? [];
                mcpList.push(
                  `${mcpParsed.mcpToolName}(${JSON.stringify(cleanArgs ?? {}).slice(0, 140)}) -> ${execResult.status}: ${execResult.summary} | ${execResult.output.slice(0, 220)}`,
                );
                chatMcpOutcomesByServer.set(mcpParsed.serverId, mcpList);
              } else if (tc.name === 'mcp_rule_upsert' || tc.name === 'mcp_rule_delete') {
                execResult = executeMcpRuleToolCall(tc.name, tc.args ?? {});
              } else if (tc.name === 'tool_output_query') {
                execResult = executeToolOutputQuery(chatOutputBuffer, tc.args ?? {});
              } else if (tc.name === 'web_search') {
                const query = String(tc.args?.query || effectiveText || '').trim();
                if (!query) {
                  execResult = {
                    status: 'error',
                    tool_name: tc.name,
                    summary: 'Пустой поисковый запрос',
                    output: 'Передайте параметр query.',
                  };
                } else {
                  try {
                    const searchRes = await runLiveWebSearch(query);
                    execResult = {
                      status: searchRes.hits.length > 0 ? 'ok' : 'error',
                      tool_name: tc.name,
                      summary: `Поиск «${query}»: найдено ${searchRes.hits.length} (${searchRes.engine})`,
                      output:
                        searchRes.hits.length > 0
                          ? formatWebSearchContext(searchRes)
                          : 'По запросу ничего не найдено.',
                    };
                  } catch (err) {
                    execResult = {
                      status: 'error',
                      tool_name: tc.name,
                      summary: `Ошибка поиска «${query}»`,
                      output: formatError(err, 'offline'),
                    };
                  }
                }
              } else if (isOfficeReadToolCall(tc.name, tc.args)) {
                if (settingsRef.current.officeDocumentToolsEnabled === false) {
                  execResult = {
                    status: 'blocked',
                    tool_name: tc.name,
                    summary: 'Инструменты PDF/Office отключены в настройках',
                    output:
                      'Включите «Инструменты PDF и офисных документов» в Настройках для чтения документов.',
                  };
                } else {
                  const currentChat = chatsRef.current.find((c) => c.id === scopeId);
                  const rawHint = String(
                    tc.args?.file_name ?? tc.args?.fileName ?? tc.args?.path ?? tc.args?.file ?? '',
                  ).trim();
                  const hintId =
                    typeof tc.args?.attachment_id === 'string'
                      ? tc.args.attachment_id
                      : typeof tc.args?.attachmentId === 'string'
                        ? tc.args.attachmentId
                        : undefined;
                  const foundAtt = findChatReadableAttachment(currentChat?.messages ?? [], {
                    attachmentId: hintId,
                    fileName: rawHint || undefined,
                  });
                  const targetName = rawHint || foundAtt?.name || '';
                  execResult = await executeOfficeReadDocumentTool({
                    toolName: tc.name,
                    args: {
                      ...(tc.args ?? {}),
                      ...(targetName ? { path: targetName } : {}),
                    },
                    readBinaryBase64: async (sourceHint) => {
                      const att =
                        foundAtt ||
                        findChatReadableAttachment(currentChat?.messages ?? [], {
                          fileName: sourceHint || undefined,
                        });
                      if (att) {
                        const b64 = await readAttachmentBase64Fresh(att, scopeType, scopeId);
                        if (b64) {
                          return { base64: b64, sizeBytes: att.sizeBytes };
                        }
                      }
                      if (linkedChatProject && sourceHint && isTauriRuntime()) {
                        const cleanRel = sourceHint.replace(/^[/\\]+/, '');
                        const bin = await invokeBackend<{ data_base64: string; size_bytes: number }>(
                          'read_project_binary_file',
                          {
                            projectId: linkedChatProject.id,
                            relativePath: cleanRel,
                          },
                        ).catch(() => null);
                        if (bin?.data_base64) {
                          return { base64: bin.data_base64, sizeBytes: bin.size_bytes };
                        }
                      }
                      return null;
                    },
                  });
                }
              } else if (isOfficeGenerateToolName(tc.name)) {
                if (settingsRef.current.officeDocumentToolsEnabled === false) {
                  execResult = {
                    status: 'blocked',
                    tool_name: tc.name,
                    summary: 'Инструменты PDF/Office отключены в настройках',
                    output:
                      'Включите «Инструменты PDF и офисных документов» в Настройках для генерации файлов.',
                  };
                } else {
                  const saveToProjectRequested =
                    Boolean(linkedChatProject) &&
                    Boolean(tc.args?.save_to_project ?? tc.args?.saveToProject);
                  const outcome = await executeOfficeGenerateDocumentTool({
                    toolName: tc.name,
                    args: tc.args ?? {},
                    writeBinaryBase64:
                      saveToProjectRequested && linkedChatProject && isTauriRuntime()
                        ? async (relPath, dataBase64) => {
                            await invokeBackend<number>('write_project_binary_file', {
                              projectId: linkedChatProject.id,
                              relativePath: relPath,
                              dataBase64,
                            });
                          }
                        : undefined,
                  });
                  execResult = outcome.result;
                  if (outcome.result.status === 'ok' && outcome.attachment) {
                    if (saveToProjectRequested && linkedChatProject && isTauriRuntime()) {
                      void hydrateProjectDetails(linkedChatProject.id);
                    }
                    const [persistedAtt] = await persistAttachmentsToMediaCache({
                      scopeType,
                      scopeId,
                      attachments: [outcome.attachment],
                      settings: settingsRef.current,
                    });
                    let diskPath: string | undefined =
                      saveToProjectRequested && outcome.writtenPath && linkedChatProject?.rootPath
                        ? joinProjectPath(linkedChatProject.rootPath, outcome.writtenPath)
                        : undefined;
                    const base64ForDisk =
                      outcome.attachment.dataBase64 ||
                      (outcome.attachment.dataUrl
                        ? extractBase64FromDataUrl(outcome.attachment.dataUrl)
                        : '');
                    if (!diskPath && isTauriRuntime() && base64ForDisk) {
                      const saved = await invokeBackend<string>('materialize_attachment_file', {
                        fileName: outcome.attachment.name,
                        dataBase64: base64ForDisk,
                        preferredPath: null,
                        scopeType,
                        scopeId,
                        saveToHistoryFolder: isHistoryMediaMirrorEnabled(
                          scopeType,
                          settingsRef.current,
                        ),
                        customHistoryDir:
                          resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
                      }).catch(() => null);
                      if (saved && saved.trim()) {
                        diskPath = saved.trim();
                      }
                    }
                    const finalAtt: AttachmentItem = {
                      ...(persistedAtt || outcome.attachment),
                      ...(diskPath ? { diskPath } : {}),
                    };
                    if (diskPath) {
                      execResult = {
                        ...execResult,
                        output: `${execResult.output}\nФайл сохранён на диск: ${diskPath}`,
                      };
                    }
                    recordRunAttachment(finalAtt);
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? {
                              ...m,
                              attachments: [...(m.attachments ?? []), finalAtt],
                            }
                          : m,
                      ),
                    );
                  }
                }
              } else if (isOfficeEditToolName(tc.name)) {
                if (settingsRef.current.officeDocumentToolsEnabled === false) {
                  execResult = {
                    status: 'blocked',
                    tool_name: tc.name,
                    summary: 'Инструменты PDF/Office отключены в настройках',
                    output:
                      'Включите «Инструменты PDF и офисных документов» в Настройках для редактирования файлов.',
                  };
                } else {
                  const saveToProjectRequested =
                    Boolean(linkedChatProject) &&
                    Boolean(tc.args?.save_to_project ?? tc.args?.saveToProject);
                  const rawOutHint = String(
                    tc.args?.output_path ??
                      tc.args?.outputPath ??
                      tc.args?.output_file_name ??
                      tc.args?.outputFileName ??
                      '',
                  ).trim();
                  const currentChatSnap = chatsRef.current.find((c) => c.id === scopeId);
                  const matchedRef: { att: AttachmentItem | null; preEditBase64: string } = {
                    att: null,
                    preEditBase64: '',
                  };
                  const outcome = await executeOfficeEditDocumentTool({
                    toolName: tc.name,
                    args: tc.args ?? {},
                    readBinaryBase64: async (sourceHint) => {
                      const currentChat = chatsRef.current.find((c) => c.id === scopeId);
                      const hintId =
                        typeof tc.args?.attachment_id === 'string'
                          ? tc.args.attachment_id
                          : typeof tc.args?.attachmentId === 'string'
                            ? tc.args.attachmentId
                            : undefined;
                      const foundAtt = findChatEditableAttachment(currentChat?.messages ?? [], {
                        attachmentId: hintId,
                        fileName: sourceHint || undefined,
                      });
                      if (foundAtt) {
                        const b64 = await readAttachmentBase64Fresh(foundAtt, scopeType, scopeId);
                        if (b64) {
                          matchedRef.att = foundAtt;
                          matchedRef.preEditBase64 = b64;
                          return {
                            base64: b64,
                            fileName: foundAtt.name,
                            mimeType: foundAtt.mimeType,
                            sizeBytes: foundAtt.sizeBytes,
                          };
                        }
                      }
                      if (linkedChatProject && sourceHint && isTauriRuntime()) {
                        const cleanRel = sourceHint.replace(/^[/\\]+/, '');
                        const bin = await invokeBackend<{ data_base64: string; size_bytes: number }>(
                          'read_project_binary_file',
                          {
                            projectId: linkedChatProject.id,
                            relativePath: cleanRel,
                          },
                        ).catch(() => null);
                        if (bin?.data_base64) {
                          matchedRef.preEditBase64 = bin.data_base64;
                          return {
                            base64: bin.data_base64,
                            fileName: cleanRel.split(/[/\\]/).pop() || cleanRel,
                            sizeBytes: bin.size_bytes,
                          };
                        }
                      }
                      return null;
                    },
                    writeBinaryBase64:
                      saveToProjectRequested && linkedChatProject && isTauriRuntime()
                        ? async (relPath, dataBase64) => {
                            await invokeBackend<number>('write_project_binary_file', {
                              projectId: linkedChatProject.id,
                              relativePath: relPath,
                              dataBase64,
                            });
                          }
                        : undefined,
                    resolveImage: async (hint) => {
                      const imgAtt = findChatImageAttachment(currentChatSnap?.messages ?? [], hint);
                      if (imgAtt) {
                        const b64 = await readAttachmentBase64Fresh(imgAtt, scopeType, scopeId);
                        if (b64) {
                          return {
                            base64: b64,
                            name: imgAtt.name,
                            mimeType: imgAtt.mimeType,
                          };
                        }
                      }
                      if (linkedChatProject && hint && isTauriRuntime()) {
                        const cleanImg = hint.replace(/^[/\\]+/, '');
                        const bin = await invokeBackend<{ data_base64: string }>(
                          'read_project_binary_file',
                          { projectId: linkedChatProject.id, relativePath: cleanImg },
                        ).catch(() => null);
                        if (bin?.data_base64) {
                          return {
                            base64: bin.data_base64,
                            name: cleanImg.split(/[/\\]/).pop() || cleanImg,
                          };
                        }
                      }
                      return null;
                    },
                  });
                  execResult = outcome.result;
                  if (outcome.result.status === 'ok' && outcome.attachment) {
                    const matchedSourceAtt = matchedRef.att;
                    if (saveToProjectRequested && linkedChatProject && isTauriRuntime()) {
                      void hydrateProjectDetails(linkedChatProject.id);
                    }
                    const base64ForDisk =
                      outcome.attachment.dataBase64 ||
                      (outcome.attachment.dataUrl
                        ? extractBase64FromDataUrl(outcome.attachment.dataUrl)
                        : '');
                    const inPlaceRes = matchedSourceAtt
                      ? await applyInPlaceOriginalWriteIfAllowed({
                          sourceAtt: matchedSourceAtt,
                          newBase64: base64ForDisk,
                          preEditBase64: matchedRef.preEditBase64,
                          hasExplicitOutputName: Boolean(rawOutHint),
                          scopeType,
                          scopeId,
                          targetAttachmentId: outcome.attachment.id,
                        })
                      : { editedInPlace: false };
                    let diskPath: string | undefined =
                      inPlaceRes.diskPath ||
                      (saveToProjectRequested && outcome.writtenPath && linkedChatProject?.rootPath
                        ? joinProjectPath(linkedChatProject.rootPath, outcome.writtenPath)
                        : undefined);
                    if (!diskPath && isTauriRuntime() && base64ForDisk) {
                      const saved = await invokeBackend<string>('materialize_attachment_file', {
                        fileName: outcome.attachment.name,
                        dataBase64: base64ForDisk,
                        preferredPath: null,
                        scopeType,
                        scopeId,
                        saveToHistoryFolder: isHistoryMediaMirrorEnabled(
                          scopeType,
                          settingsRef.current,
                        ),
                        customHistoryDir:
                          resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
                      }).catch(() => null);
                      if (saved && saved.trim()) {
                        diskPath = saved.trim();
                      }
                    }
                    const attWithMeta: AttachmentItem = {
                      ...outcome.attachment,
                      ...(diskPath ? { diskPath } : {}),
                      ...(inPlaceRes.editedInPlace && matchedSourceAtt?.sourceDiskPath
                        ? {
                            sourceDiskPath: matchedSourceAtt.sourceDiskPath,
                            allowOriginalEdit: true,
                            editedInPlace: true,
                            originalBackupMediaId: inPlaceRes.originalBackupMediaId,
                            originalBackupBase64: inPlaceRes.originalBackupBase64,
                          }
                        : {}),
                    };
                    const [persistedAtt] = await persistAttachmentsToMediaCache({
                      scopeType,
                      scopeId,
                      attachments: [attWithMeta],
                      settings: settingsRef.current,
                    });
                    const finalAtt: AttachmentItem = {
                      ...(persistedAtt || attWithMeta),
                      ...(diskPath ? { diskPath } : {}),
                    };
                    if (inPlaceRes.editedInPlace && diskPath) {
                      execResult = {
                        ...execResult,
                        summary: `${execResult.summary} · оригинал обновлён`,
                        output: `${execResult.output}\nОригинал обновлён на диске: ${diskPath} (резервная копия сохранена для отката).`,
                      };
                    } else if (inPlaceRes.warning) {
                      execResult = {
                        ...execResult,
                        output: `${execResult.output}\n⚠ ${inPlaceRes.warning}${diskPath ? `\nКопия сохранена: ${diskPath}` : ''}`,
                      };
                    } else if (diskPath) {
                      execResult = {
                        ...execResult,
                        output: `${execResult.output}\nФайл сохранён на диск: ${diskPath}`,
                      };
                    }
                    const editSourceHint = String(
                      tc.args?.path ?? tc.args?.file_name ?? tc.args?.fileName ?? tc.args?.file ?? '',
                    ).trim();
                    recordRunAttachment(finalAtt, editSourceHint || undefined);
                    updateMessagesForScope(scopeType, scopeId, (prev) =>
                      prev.map((m) =>
                        m.id === stepMsgId
                          ? {
                              ...m,
                              attachments: [...(m.attachments ?? []), finalAtt],
                            }
                          : m,
                      ),
                    );
                  }
                }
              } else if (isTextFileGenerateToolName(tc.name)) {
                const saveToProjectRequested =
                  Boolean(linkedChatProject) &&
                  Boolean(tc.args?.save_to_project ?? tc.args?.saveToProject);
                const outcome = await executeTextFileGenerateTool({
                  toolName: tc.name,
                  args: tc.args ?? {},
                  writeBinaryBase64:
                    saveToProjectRequested && linkedChatProject && isTauriRuntime()
                      ? async (relPath, dataBase64) => {
                          await invokeBackend<number>('write_project_binary_file', {
                            projectId: linkedChatProject.id,
                            relativePath: relPath,
                            dataBase64,
                          });
                        }
                      : undefined,
                });
                execResult = outcome.result;
                if (outcome.result.status === 'ok' && outcome.attachment) {
                  if (saveToProjectRequested && linkedChatProject && isTauriRuntime()) {
                    void hydrateProjectDetails(linkedChatProject.id);
                  }
                  const [persistedAtt] = await persistAttachmentsToMediaCache({
                    scopeType,
                    scopeId,
                    attachments: [outcome.attachment],
                    settings: settingsRef.current,
                  });
                  let diskPath: string | undefined =
                    saveToProjectRequested && outcome.writtenPath && linkedChatProject?.rootPath
                      ? joinProjectPath(linkedChatProject.rootPath, outcome.writtenPath)
                      : undefined;
                  const base64ForDisk =
                    outcome.attachment.dataBase64 ||
                    utf8ToBase64(outcome.attachment.textContent || '');
                  if (!diskPath && isTauriRuntime() && base64ForDisk) {
                    const saved = await invokeBackend<string>('materialize_attachment_file', {
                      fileName: outcome.attachment.name,
                      dataBase64: base64ForDisk,
                      preferredPath: null,
                      scopeType,
                      scopeId,
                      saveToHistoryFolder: isHistoryMediaMirrorEnabled(
                        scopeType,
                        settingsRef.current,
                      ),
                      customHistoryDir:
                        resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
                    }).catch(() => null);
                    if (saved && saved.trim()) diskPath = saved.trim();
                  }
                  const finalAtt: AttachmentItem = {
                    ...(persistedAtt || outcome.attachment),
                    ...(diskPath ? { diskPath } : {}),
                  };
                  if (diskPath) {
                    execResult = {
                      ...execResult,
                      output: `${execResult.output}\nФайл сохранён на диск: ${diskPath}`,
                    };
                  }
                  recordRunAttachment(finalAtt);
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === stepMsgId
                        ? { ...m, attachments: [...(m.attachments ?? []), finalAtt] }
                        : m,
                    ),
                  );
                }
              } else if (isTextFileEditToolName(tc.name)) {
                const saveToProjectRequested =
                  Boolean(linkedChatProject) &&
                  Boolean(tc.args?.save_to_project ?? tc.args?.saveToProject);
                const rawOutHint = String(
                  tc.args?.output_path ??
                    tc.args?.outputPath ??
                    tc.args?.output_file_name ??
                    tc.args?.outputFileName ??
                    '',
                ).trim();
                const matchedRef: { att: AttachmentItem | null; preEditBase64: string } = {
                  att: null,
                  preEditBase64: '',
                };
                const outcome = await executeTextFileEditTool({
                  toolName: tc.name,
                  args: tc.args ?? {},
                  readSourceText: async (sourceHint) => {
                    const currentChat = chatsRef.current.find((c) => c.id === scopeId);
                    const hintId =
                      typeof tc.args?.attachment_id === 'string'
                        ? tc.args.attachment_id
                        : typeof tc.args?.attachmentId === 'string'
                          ? tc.args.attachmentId
                          : undefined;
                    const foundAtt = findChatEditableTextAttachment(currentChat?.messages ?? [], {
                      attachmentId: hintId,
                      fileName: sourceHint || undefined,
                    });
                    if (foundAtt) {
                      const b64 = await readAttachmentBase64Fresh(foundAtt, scopeType, scopeId);
                      if (b64) {
                        matchedRef.att = foundAtt;
                        matchedRef.preEditBase64 = b64;
                        return {
                          text: base64ToUtf8(b64),
                          fileName: foundAtt.name,
                          mimeType: foundAtt.mimeType,
                          sourceBase64: b64,
                          sourceDiskPath: foundAtt.sourceDiskPath,
                          allowOriginalEdit: foundAtt.allowOriginalEdit,
                        };
                      }
                    }
                    if (linkedChatProject && sourceHint && isTauriRuntime()) {
                      const cleanRel = sourceHint.replace(/^[/\\]+/, '');
                      const bin = await invokeBackend<{ data_base64: string }>(
                        'read_project_binary_file',
                        { projectId: linkedChatProject.id, relativePath: cleanRel },
                      ).catch(() => null);
                      if (bin?.data_base64) {
                        matchedRef.preEditBase64 = bin.data_base64;
                        return {
                          text: base64ToUtf8(bin.data_base64),
                          fileName: cleanRel.split(/[/\\]/).pop() || cleanRel,
                          sourceBase64: bin.data_base64,
                        };
                      }
                    }
                    return null;
                  },
                  writeBinaryBase64:
                    saveToProjectRequested && linkedChatProject && isTauriRuntime()
                      ? async (relPath, dataBase64) => {
                          await invokeBackend<number>('write_project_binary_file', {
                            projectId: linkedChatProject.id,
                            relativePath: relPath,
                            dataBase64,
                          });
                        }
                      : undefined,
                });
                execResult = outcome.result;
                if (outcome.result.status === 'ok' && outcome.attachment) {
                  const matchedSourceAtt = matchedRef.att;
                  const base64ForDisk =
                    outcome.attachment.dataBase64 ||
                    utf8ToBase64(outcome.attachment.textContent || '');
                  const inPlaceRes = matchedSourceAtt
                    ? await applyInPlaceOriginalWriteIfAllowed({
                        sourceAtt: matchedSourceAtt,
                        newBase64: base64ForDisk,
                        preEditBase64: matchedRef.preEditBase64,
                        hasExplicitOutputName: Boolean(rawOutHint),
                        scopeType,
                        scopeId,
                        targetAttachmentId: outcome.attachment.id,
                      })
                    : { editedInPlace: false };
                  let diskPath: string | undefined =
                    inPlaceRes.diskPath ||
                    (saveToProjectRequested && outcome.writtenPath && linkedChatProject?.rootPath
                      ? joinProjectPath(linkedChatProject.rootPath, outcome.writtenPath)
                      : undefined);
                  if (!diskPath && isTauriRuntime() && base64ForDisk) {
                    const saved = await invokeBackend<string>('materialize_attachment_file', {
                      fileName: outcome.attachment.name,
                      dataBase64: base64ForDisk,
                      preferredPath: null,
                      scopeType,
                      scopeId,
                      saveToHistoryFolder: isHistoryMediaMirrorEnabled(
                        scopeType,
                        settingsRef.current,
                      ),
                      customHistoryDir:
                        resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
                    }).catch(() => null);
                    if (saved && saved.trim()) diskPath = saved.trim();
                  }
                  const attWithMeta: AttachmentItem = {
                    ...outcome.attachment,
                    ...(diskPath ? { diskPath } : {}),
                    ...(inPlaceRes.editedInPlace && matchedSourceAtt?.sourceDiskPath
                      ? {
                          sourceDiskPath: matchedSourceAtt.sourceDiskPath,
                          allowOriginalEdit: true,
                          editedInPlace: true,
                          originalBackupMediaId: inPlaceRes.originalBackupMediaId,
                          originalBackupBase64: inPlaceRes.originalBackupBase64,
                        }
                      : {}),
                  };
                  const [persistedAtt] = await persistAttachmentsToMediaCache({
                    scopeType,
                    scopeId,
                    attachments: [attWithMeta],
                    settings: settingsRef.current,
                  });
                  const finalAtt: AttachmentItem = {
                    ...(persistedAtt || attWithMeta),
                    ...(diskPath ? { diskPath } : {}),
                  };
                  if (inPlaceRes.editedInPlace && diskPath) {
                    execResult = {
                      ...execResult,
                      summary: `${execResult.summary} · оригинал обновлён`,
                      output: `${execResult.output}\nОригинал обновлён на диске: ${diskPath} (резервная копия сохранена для отката).`,
                    };
                  } else if (inPlaceRes.warning) {
                    execResult = {
                      ...execResult,
                      output: `${execResult.output}\n⚠ ${inPlaceRes.warning}${diskPath ? `\nКопия сохранена: ${diskPath}` : ''}`,
                    };
                  } else if (diskPath) {
                    execResult = {
                      ...execResult,
                      output: `${execResult.output}\nФайл сохранён на диск: ${diskPath}`,
                    };
                  }
                  const editSourceHint = String(
                    tc.args?.path ?? tc.args?.file_name ?? tc.args?.fileName ?? tc.args?.file ?? '',
                  ).trim();
                  recordRunAttachment(finalAtt, editSourceHint || undefined);
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === stepMsgId
                        ? { ...m, attachments: [...(m.attachments ?? []), finalAtt] }
                        : m,
                    ),
                  );
                }
              } else if (isZipPackageToolName(tc.name)) {
                const outcome = await executeZipPackageTool({
                  toolName: tc.name,
                  args: tc.args ?? {},
                  resolveFiles: async (requestedNames) => {
                    const currentChat = chatsRef.current.find((c) => c.id === scopeId);
                    const allAtts = currentChat?.messages.flatMap((m) => m.attachments ?? []) ?? [];
                    const targets =
                      requestedNames.length > 0
                        ? requestedNames
                        : allAtts
                            .filter((a) => !a.name.toLowerCase().endsWith('.zip'))
                            .slice(-6)
                            .map((a) => a.name);
                    const entries: ZipArchiveEntry[] = [];
                    for (const name of targets) {
                      const att = [...allAtts]
                        .reverse()
                        .find(
                          (a) =>
                            a.name.toLowerCase() === name.toLowerCase() ||
                            a.name.toLowerCase().includes(name.toLowerCase()),
                        );
                      if (att) {
                        const b64 = await readAttachmentBase64Fresh(att, scopeType, scopeId);
                        if (b64) {
                          entries.push({ name: att.name, bytes: base64ToBytes(b64) });
                          continue;
                        }
                      }
                      if (linkedChatProject && isTauriRuntime()) {
                        const cleanRel = name.replace(/^[/\\]+/, '');
                        const bin = await invokeBackend<{ data_base64: string }>(
                          'read_project_binary_file',
                          { projectId: linkedChatProject.id, relativePath: cleanRel },
                        ).catch(() => null);
                        if (bin?.data_base64) {
                          entries.push({ name: cleanRel, bytes: base64ToBytes(bin.data_base64) });
                        }
                      }
                    }
                    return entries;
                  },
                });
                execResult = outcome.result;
                if (outcome.result.status === 'ok' && outcome.attachment) {
                  const [persistedAtt] = await persistAttachmentsToMediaCache({
                    scopeType,
                    scopeId,
                    attachments: [outcome.attachment],
                    settings: settingsRef.current,
                  });
                  let diskPath: string | undefined;
                  if (isTauriRuntime() && outcome.attachment.dataBase64) {
                    const saved = await invokeBackend<string>('materialize_attachment_file', {
                      fileName: outcome.attachment.name,
                      dataBase64: outcome.attachment.dataBase64,
                      preferredPath: null,
                      scopeType,
                      scopeId,
                      saveToHistoryFolder: isHistoryMediaMirrorEnabled(
                        scopeType,
                        settingsRef.current,
                      ),
                      customHistoryDir:
                        resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
                    }).catch(() => null);
                    if (saved && saved.trim()) diskPath = saved.trim();
                  }
                  const finalAtt: AttachmentItem = {
                    ...(persistedAtt || outcome.attachment),
                    ...(diskPath ? { diskPath } : {}),
                  };
                  if (diskPath) {
                    execResult = {
                      ...execResult,
                      output: `${execResult.output}\nАрхив сохранён: ${diskPath}`,
                    };
                  }
                  recordRunAttachment(finalAtt);
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === stepMsgId
                        ? { ...m, attachments: [...(m.attachments ?? []), finalAtt] }
                        : m,
                    ),
                  );
                }
              } else {
                execResult = {
                  status: 'blocked',
                  tool_name: tc.name,
                  summary: 'Инструмент недоступен в режиме Чат',
                  output:
                    'В режиме Чат доступны подключённые MCP-инструменты, tool_output_query, web_search, read_document, generate_document, edit_document, generate_text_file, edit_file и create_zip.',
                };
              }

              const idx = recordedToolCalls.findIndex((c) => c.id === callId);
              if (idx >= 0) {
                recordedToolCalls[idx] = {
                  ...recordedToolCalls[idx],
                  status: execResult.status === 'ok' ? 'ok' : execResult.status === 'blocked' ? 'blocked' : 'error',
                  summary: execResult.summary,
                  outputText: execResult.output.slice(0, 24000),
                };
              }
              const completedToolCallsSnap = [...recordedToolCalls];
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId ? { ...m, toolCalls: completedToolCallsSnap } : m,
                ),
              );
              appendLog(
                execResult.status === 'ok' ? 'info' : 'warn',
                'chat::tool',
                `${tc.name}: ${execResult.summary}`,
              );
              if (execResult.status !== 'ok') {
                stepHadError = true;
                stepErrorSig = `${tc.name}:${execResult.summary.slice(0, 120)}`;
              }
              resultBlocks.push(formatToolResultMessage(execResult, { buffer: chatOutputBuffer }));
            }

            const loopCheck = detectRepeatedToolLoop(
              chatSupervisorHistory,
              stepToolSignatures,
              stepErrorSig,
            );
            chatSupervisorHistory.push({
              stepNumber: step + 1,
              toolSignatures: stepToolSignatures,
              hadMutatingFileEdit: false,
              hadVerificationCommand: false,
              hadError: stepHadError,
              errorSignature: stepErrorSig,
            });

            if (parsedStep.hasTruncatedToolCall) {
              resultBlocks.push(
                '[СИСТЕМНОЕ ПРИМЕЧАНИЕ]: Последний вызов инструмента в твоём предыдущем ответе оборвался до закрытия тега и НЕ выполнился. Все завершённые вызовы выше выполнены. Если оборванный вызов всё ещё нужен — повтори его полностью.',
              );
            }

            conversation.push({
              role: 'assistant',
              content: formatCanonicalAssistantToolTurn(
                parsedStep.visibleText,
                finalSnap.content,
                parsedStep.toolCalls,
              ),
            });
            let chatToolFollowUp = `${resultBlocks.join('\n\n')}\n\nИспользуй полученные результаты инструментов выше. Если данных ещё недостаточно для точного ответа — вызови следующий нужный инструмент через <tool_call>{"name": "...", "args": {...}}</tool_call>; если данных достаточно — дай точный, полный ответ пользователю на русском языке.`;
            if (loopCheck.isLoop && chatLoopBreaksUsed < MAX_CHAT_LOOP_BREAKS) {
              chatLoopBreaksUsed += 1;
              appendLog('warn', 'chat::supervisor', `Разорван цикл инструментов в чате: ${loopCheck.reason}`);
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === stepMsgId
                    ? { ...m, stepIssueLabel: `стоп-цикл #${chatLoopBreaksUsed}` }
                    : m,
                ),
              );
              chatToolFollowUp = `${resultBlocks.join('\n\n')}\n\n[СИСТЕМНЫЙ СУПЕРВИЗОР — СТОП-ЦИКЛ #${chatLoopBreaksUsed}]: ${loopCheck.reason}. Немедленно смени подход: НЕ повторяй тот же вызов с теми же аргументами. Попробуй другой инструмент/параметры или дай честный, полный ответ на основе уже полученных данных.`;
            }
            // If this tool-call step also emitted real visible commentary, seal it and start a fresh card for the next step
            if (
              shouldPreserveChatStepBeforeContinuing({
                visibleText: cleanChatVisible,
                toolCallCount: recordedToolCalls.length,
                hasIssueLabel: Boolean(loopCheck.isLoop),
              })
            ) {
              spawnNextChatStepCard();
            }
            conversation.push({
              role: 'user',
              content: chatToolFollowUp,
            });
          }
          } finally {
            const settleReason = isScopeRunCancelled(scopeType, scopeId, chatRunId)
              ? 'Остановлено пользователем'
              : 'Не завершено: вызов прерван';
            for (let rcIdx = 0; rcIdx < recordedToolCalls.length; rcIdx += 1) {
              if (recordedToolCalls[rcIdx].status === 'running') {
                recordedToolCalls[rcIdx] = {
                  ...recordedToolCalls[rcIdx],
                  status: 'blocked',
                  summary: settleReason,
                  outputText: recordedToolCalls[rcIdx].outputText?.trim()
                    ? recordedToolCalls[rcIdx].outputText
                    : settleReason,
                };
              }
            }
            const settleMsgId = activeAssistantMsgId;
            updateMessagesForScope(scopeType, scopeId, (prev) =>
              prev.map((m) =>
                m.id === settleMsgId
                  ? settleRunningToolCallsOnMessage(m, { reason: settleReason })
                  : m,
              ),
            );
            clearScopeRun(scopeType, scopeId, chatRunId);
          }
        } catch (err) {
          clearScopeRun(scopeType, scopeId, chatRunId);
          if ((err as Error)?.name === 'AbortError' || isScopeRunCancelled(scopeType, scopeId, chatRunId)) {
            updateMessagesForScope(scopeType, scopeId, (prev) =>
              prev.map((m) =>
                m.id === activeAssistantMsgId ? { ...m, interrupted: true } : m,
              ),
            );
            return;
          }
          const msg = formatError(err, 'Ошибка запуска LLM');
          handleReasoningEffortError(provider.id, effectiveModel, msg);
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === activeAssistantMsgId
                ? { ...m, content: `**Ошибка подключения к модели:** ${msg}` }
                : m,
            ),
          );
          appendLog('error', 'llm::stream', msg);
          playUiSound('error', settingsRef.current.soundsEnabled);
          notifyModelOutcome('error', { scopeType, scopeId });
          showToast(msg);
        }
      })();
      return;
    }

    const slot: ActiveRequestSlot = {
      requestId,
      providerId: provider.id,
      model: selectedModel,
      scopeType,
      scopeId,
      scopeTitle,
      startedAt: Date.now(),
    };
    activeSlotsRef.current = [...activeSlotsRef.current, slot];
    setActiveSlots(activeSlotsRef.current);
    appendLog(
      'info',
      'llm::stream',
      `Запущен запрос ${selectedModel} (${provider.name}) в «${scopeTitle}»`,
    );

    const startedAtMs = Date.now();
    const chunks = fullResponseText.match(/.{1,12}/gs) || [fullResponseText];
    const estInputTokens = Math.max(
      24,
      Math.round((effectiveText.length + (activeChat.systemPrompt?.length || 0)) / 3.4) +
        (payload.noContext ? 0 : 96),
    );
    const estReasoningTokens = thinkingText ? Math.max(18, Math.round(thinkingText.length / 3.2)) : 0;
    const prefillMs = provider.isOnline ? 260 : 185;
    let cursor = 0;

    const timer = setInterval(() => {
      cursor += 1;
      const partial = chunks.slice(0, cursor).join('');
      const done = cursor >= chunks.length;
      const elapsedMs = Math.max(1, Date.now() - startedAtMs);
      const outputTokens = Math.max(8, Math.round(partial.length / 3.2));
      const totalTokens = estInputTokens + outputTokens + estReasoningTokens;
      const genMs = Math.max(80, elapsedMs);
      const speed = Number(((outputTokens / genMs) * 1000).toFixed(1));

      updateMessagesForScope(scopeType, scopeId, (prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: partial,
                tokensUsed: totalTokens,
                tokPerSec: speed,
                usage: {
                  inputTokens: estInputTokens,
                  outputTokens,
                  reasoningTokens: estReasoningTokens > 0 ? estReasoningTokens : undefined,
                  cachedInputTokens: !payload.noContext ? 48 : undefined,
                  totalTokens,
                  prefillMs,
                  prefillTokPerSec: Number(((estInputTokens / prefillMs) * 1000).toFixed(1)),
                  generationMs: genMs,
                  tokPerSec: speed,
                  totalDurationMs: prefillMs + genMs,
                  finishReason: done ? 'stop' : undefined,
                  providerName: provider.name,
                  modelId: selectedModel,
                },
                toolCalls:
                  done && m.toolCalls
                    ? m.toolCalls.map((tc) =>
                        tc.status === 'running'
                          ? {
                              ...tc,
                              status: 'ok',
                              summary:
                                tc.toolName === 'project_write_file' && isHtmlDemoTask
                                  ? 'Сохранено HTML-демо в .mwai_preview/index.html'
                                  : `Прочитан файл контекста (${activeProject.name})`,
                              outputText:
                                tc.toolName === 'project_write_file' && isHtmlDemoTask
                                  ? `Файл .mwai_preview/index.html записан в политике ${activeProject.policy}.\nЛокальный сервер HTML-демо обновлён.`
                                  : `Файл проверен и проанализирован в рамках политики ${activeProject.policy}.\nСинтаксических и структурных конфликтов не выявлено.`,
                              durationMs: genMs,
                            }
                          : {
                              ...tc,
                              outputText:
                                tc.outputText || 'Мутирующий инструмент заблокирован политикой Plan.',
                              durationMs: tc.durationMs ?? genMs,
                            },
                      )
                    : m.toolCalls,
              }
            : m,
        ),
      );

      if (done) {
        clearInterval(timer);
        streamTimersRef.current.delete(requestId);
        activeSlotsRef.current = activeSlotsRef.current.filter((s) => s.requestId !== requestId);
        setActiveSlots(activeSlotsRef.current);
        if (isHtmlDemoTask && toolAllowed && scopeType === 'agent') {
          const generatedHtml = buildSimulatedProjectPreviewHtml({
            projectName: targetProject.name,
            branch: targetProject.gitBranch,
            rootPath: targetProject.rootPath,
            policy: targetProject.policy,
            filePaths: collectSampleProjectPaths(targetProject.files, 20),
            updatedAtLabel: formatFullTime(),
          });
          const previewUrl = 'http://127.0.0.1:4173/.mwai_preview/index.html';
          projectsRef.current = projectsRef.current.map((p) =>
            p.id === scopeId
              ? { ...p, previewHtml: generatedHtml, previewRunning: true, previewUrl }
              : p,
          );
          setProjects((prev) =>
            prev.map((p) =>
              p.id === scopeId
                ? { ...p, previewHtml: generatedHtml, previewRunning: true, previewUrl }
                : p,
            ),
          );
        }
        setCapabilityCache((prev) =>
          learnCapabilityFromResponse(prev, {
            providerId: provider.id,
            modelId: selectedModel,
            requestedEffort: reasoningEffort,
            observedThinkingText: thinkingText,
            observedReasoningTokens: estReasoningTokens,
            status: 'done',
          }),
        );
        recordLocalTextModelActivity(provider, selectedModel);
        playUiSound('response_done', settings.soundsEnabled);
        notifyModelOutcome('result', { scopeType, scopeId });
        if (scopeType === 'agent' && toolAllowed) {
          scheduleAutonomousPlanContinuation(scopeId);
        }
      }
    }, 36);

    streamTimersRef.current.set(requestId, timer);
  };

  const handleToggleContext = (msgId: string, kind: 'permanent' | 'temporary') => {
    updateMessagesForScope(mode, currentScopeId, (prev) => {
      if (!prev.some((m) => m.id === msgId)) return prev;
      const next = prev.map((m) => {
        if (m.id !== msgId) return m;
        if (kind === 'permanent') {
          return { ...m, inContext: !m.inContext, temporaryContext: false };
        }
        return { ...m, temporaryContext: !m.temporaryContext, inContext: false };
      });
      if (mode === 'chat') {
        persistChatToDisk({ ...activeChat, messages: next });
      }
      return next;
    });
  };

  const handleDeleteMessage = (msgId: string) => {
    const key = archiveScopeKey(mode, currentScopeId);
    const loadedArchive = archivedMessagesByScopeRef.current[key];
    if (loadedArchive?.some((m) => m.id === msgId)) {
      const nextArchive = loadedArchive.filter((m) => m.id !== msgId);
      archivedMessagesByScopeRef.current = {
        ...archivedMessagesByScopeRef.current,
        [key]: nextArchive,
      };
      setArchivedMessagesByScope(archivedMessagesByScopeRef.current);
      return;
    }
    updateMessagesForScope(mode, currentScopeId, (prev) => {
      const next = prev.filter((m) => m.id !== msgId);
      if (mode === 'chat') {
        persistChatToDisk({ ...activeChat, messages: next });
      }
      return next;
    });
  };

  const handleContinueFromInterrupt = (msgId: string) => {
    const scopeType = mode;
    const scopeId = currentScopeId;
    const scopeTitle = scopeType === 'chat' ? activeChat.title : activeProject.name;
    const scopeMessages = scopeType === 'chat' ? activeChat.messages : activeProject.messages;
    const targetMsg =
      scopeMessages.find((m) => m.id === msgId) || findLastResumableInterrupt(scopeMessages);
    if (!targetMsg) return;

    const provider = providers.find((p) => p.id === selectedProviderId) || providers[0];
    const check = canAcquireProviderSlot(provider, activeSlots);
    if (!check.allowed) {
      showToast(check.reason || 'Провайдер занят');
      return;
    }

    taskStartedAtRef.current[getScopeRunKey(scopeType, scopeId)] = Date.now();
    const resumeInstruction = buildInterruptedContinuationInstruction({
      interruptedMessage: targetMsg,
    });
    const baseText = targetMsg.content.trim();
    const clearedMsgs = clearInterruptedFlags(scopeMessages);

    updateMessagesForScope(scopeType, scopeId, (prev) => {
      const next = clearInterruptedFlags(prev);
      if (scopeType === 'chat') {
        persistChatToDisk({ ...activeChat, messages: next });
      }
      return next;
    });

    if (isTauriRuntime() && scopeType === 'agent') {
      const targetProject = { ...activeProject, messages: clearedMsgs };
      const agentSystemPrompt = buildFreshAgentSystemPrompt(targetProject);
      const conversation = buildOpenAiMessages(
        clearedMsgs,
        resumeInstruction,
        agentSystemPrompt,
        { noContext: false, tempContext: false, attachments: [] },
      );
      void runNativeAgentLoop({
        targetProject,
        baseStep: clearedMsgs.length,
        conversation,
        provider,
        modelId: selectedModel,
        effort: reasoningEffort,
        noContext: false,
        tempContext: false,
      });
      return;
    }

    if (isTauriRuntime() && scopeType === 'chat') {
      const toolsByServer: Record<string, McpToolInfo[]> = {};
      for (const [sid, probe] of Object.entries(mcpProbesRef.current)) {
        if (probe.ok) toolsByServer[sid] = probe.tools;
      }
      const runtimeCtx = buildRuntimeContextSummary({
        platform: settingsRef.current.platform,
        isTauri: true,
        viewportWidth: typeof window !== 'undefined' ? window.innerWidth : undefined,
        viewportHeight: typeof window !== 'undefined' ? window.innerHeight : undefined,
        mode: 'chat',
        appVersion: currentVersion,
        webSearchEnabled: settingsRef.current.webSearchEnabled,
        allowLocalShellTool: resolveLocalShellToolMode(settingsRef.current) !== 'off',
        localShellToolMode: resolveLocalShellToolMode(settingsRef.current),
        mcpServers: mcpServersRef.current,
        toolsByServer,
      });
      const chatSystemPrompt = buildChatSystemPromptFromTemplate({
        baseTemplate: settingsRef.current.promptTemplates?.chatBaseTemplate,
        chatSystemPrompt: activeChat.systemPrompt,
        chatToolsSpec: '',
        currentDate: runtimeCtx.currentDate,
        currentDateTime: runtimeCtx.currentDateTime,
        deviceInfo: runtimeCtx.deviceInfo,
        envCapabilities: runtimeCtx.envCapabilities,
      });
      const conversation = buildOpenAiMessages(clearedMsgs, resumeInstruction, chatSystemPrompt, {
        noContext: false,
        tempContext: false,
        attachments: [],
      });

      void (async () => {
        const resumeRunId = beginScopeRun(scopeType, scopeId, 'Продолжение ответа с места обрыва…');
        let nativeReqId = '';
        let releaseContSlot: (() => void) | null = null;
        try {
          releaseContSlot = await acquireScopeProviderSlot({
            provider,
            scopeType,
            scopeId,
            label: `Продолжение: ${scopeTitle}`,
            runId: resumeRunId,
          });
          if (isScopeRunCancelled(scopeType, scopeId, resumeRunId)) return;
          const started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
            providerId: provider.id,
            model: selectedModel,
            messages: conversation,
            reasoningEffort,
            generationParams: toRustGenerationParams(),
            scopeId,
          });
          if (!started) throw new Error('Не удалось продолжить поток LLM');
          nativeReqId = started.request_id;
          activeSlotsRef.current = [
            ...activeSlotsRef.current,
            {
              requestId: nativeReqId,
              providerId: provider.id,
              model: selectedModel,
              scopeType,
              scopeId,
              scopeTitle,
              startedAt: Date.now(),
            },
          ];
          setActiveSlots(activeSlotsRef.current);

          await new Promise<void>((resolve) => {
            let settled = false;
            const settleResolve = () => {
              if (settled) return;
              settled = true;
              streamResolversRef.current.delete(nativeReqId);
              streamLatestSnapRef.current.delete(nativeReqId);
              clearInterval(pollTimer);
              streamTimersRef.current.delete(nativeReqId);
              const unlisten = streamUnlistenRef.current.get(nativeReqId);
              if (unlisten) {
                unlisten();
                streamUnlistenRef.current.delete(nativeReqId);
              }
              activeSlotsRef.current = activeSlotsRef.current.filter(
                (s) => s.requestId !== nativeReqId,
              );
              setActiveSlots(activeSlotsRef.current);
              resolve();
            };
            streamResolversRef.current.set(nativeReqId, () => settleResolve());

            const applySnap = (snap: StreamSnapshot) => {
              if (snap.request_id !== nativeReqId || settled) return;
              streamLatestSnapRef.current.set(nativeReqId, snap);
              const joined = baseText
                ? `${baseText}${snap.content ? `\n\n${snap.content}` : ''}`
                : snap.content;
              const mappedUsage = mapRustUsageToUi(snap.usage, {
                tokensUsed: snap.tokens_used > 0 ? snap.tokens_used : undefined,
                tokPerSec: snap.tok_per_sec > 0 ? snap.tok_per_sec : undefined,
                providerName: provider.name,
                modelId: selectedModel,
              });
              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === targetMsg.id
                    ? {
                        ...m,
                        content:
                          snap.status === 'error'
                            ? `${joined}\n\n**Ошибка LLM:** ${snap.error || 'неизвестный сбой'}`.trim()
                            : joined,
                        interrupted: snap.status === 'stopped',
                        tokensUsed: snap.tokens_used > 0 ? snap.tokens_used : m.tokensUsed,
                        tokPerSec: snap.tok_per_sec > 0 ? snap.tok_per_sec : m.tokPerSec,
                        usage: mappedUsage ?? m.usage,
                      }
                    : m,
                ),
              );
              if (snap.status !== 'streaming') {
                if (snap.status === 'done') {
                  recordLocalTextModelActivity(provider, selectedModel);
                  playUiSound('response_done', settingsRef.current.soundsEnabled);
                  notifyModelOutcome('result', { scopeType, scopeId });
                } else if (snap.status === 'error') {
                  notifyModelOutcome('error', { scopeType, scopeId });
                }
                settleResolve();
              }
            };
            if (isScopeRunCancelled(scopeType, scopeId, resumeRunId)) {
              void invokeBackend('stop_llm_request', { requestId: nativeReqId }).catch(() => {});
              settleResolve();
              return;
            }
            let lastRegenEventAt = Date.now();
            const applyRegenSnap = (snap: StreamSnapshot) => {
              if (snap.request_id !== nativeReqId || settled) return;
              lastRegenEventAt = Date.now();
              applySnap(snap);
            };
            void listenBackendEvent<StreamSnapshot>('mwai://llm-stream', applyRegenSnap).then((unlisten) => {
              if (settled) unlisten();
              else streamUnlistenRef.current.set(nativeReqId, unlisten);
            });
            const pollTimer = setInterval(async () => {
              if (settled) return;
              if (Date.now() - lastRegenEventAt < 750) return;
              try {
                const snap = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
                  requestId: nativeReqId,
                });
                if (snap) applyRegenSnap(snap);
              } catch {
                // Ignore transient poll error
              }
            }, 400);
            streamTimersRef.current.set(nativeReqId, pollTimer);
          });
          setChats((prev) => {
            const finished = prev.find((c) => c.id === scopeId);
            if (finished) persistChatToDisk(finished);
            return prev;
          });
        } catch (err) {
          if (nativeReqId) {
            streamResolversRef.current.delete(nativeReqId);
            streamLatestSnapRef.current.delete(nativeReqId);
            activeSlotsRef.current = activeSlotsRef.current.filter(
              (s) => s.requestId !== nativeReqId,
            );
            setActiveSlots(activeSlotsRef.current);
          }
          if ((err as Error)?.name !== 'AbortError') {
            showToast(formatError(err, 'Не удалось продолжить ответ'));
          }
        } finally {
          releaseContSlot?.();
          clearScopeRun(scopeType, scopeId, resumeRunId);
        }
      })();
      return;
    }

    // Web preview continuation
    const reqId = `req-cont-${Date.now()}`;
    const resumeAddition =
      scopeType === 'agent'
        ? '\n\nПродолжаю с места обрыва: проверка и фиксация результата завершены корректно.'
        : '\n\nПродолжение с места обрыва: ответ успешно завершён с учётом предыдущего контекста.';
    const chunks = resumeAddition.match(/.{1,12}/gs) || [resumeAddition];
    const startedAtMs = Date.now();
    let cursor = 0;

    setActiveSlots((prev) => [
      ...prev,
      {
        requestId: reqId,
        providerId: provider.id,
        model: selectedModel,
        scopeType,
        scopeId,
        scopeTitle,
        startedAt: startedAtMs,
      },
    ]);

    const timer = setInterval(() => {
      cursor += 1;
      const appended = chunks.slice(0, cursor).join('');
      const done = cursor >= chunks.length;
      const genMs = Math.max(80, Date.now() - startedAtMs);
      const outputTokens = Math.max(6, Math.round(appended.length / 3.2));
      const speed = Number(((outputTokens / genMs) * 1000).toFixed(1));

      updateMessagesForScope(scopeType, scopeId, (prev) => {
        const next = prev.map((m) =>
          m.id === targetMsg.id
            ? {
                ...m,
                interrupted: false,
                content: `${baseText}${appended}`,
                tokensUsed: (targetMsg.tokensUsed ?? 0) + outputTokens,
                tokPerSec: speed,
                usage: {
                  ...(targetMsg.usage ?? { inputTokens: 64, outputTokens, totalTokens: 64 + outputTokens }),
                  outputTokens: (targetMsg.usage?.outputTokens ?? 0) + outputTokens,
                  totalTokens: (targetMsg.usage?.totalTokens ?? 64) + outputTokens,
                  generationMs: (targetMsg.usage?.generationMs ?? 0) + genMs,
                  totalDurationMs: (targetMsg.usage?.totalDurationMs ?? 0) + genMs,
                  tokPerSec: speed,
                  finishReason: done ? 'stop' : undefined,
                  providerName: provider.name,
                  modelId: selectedModel,
                },
              }
            : m,
        );
        if (done && scopeType === 'chat') {
          persistChatToDisk({ ...activeChat, messages: next });
        }
        return next;
      });

      if (done) {
        clearInterval(timer);
        streamTimersRef.current.delete(reqId);
        setActiveSlots((prev) => prev.filter((s) => s.requestId !== reqId));
        playUiSound('response_done', settings.soundsEnabled);
        notifyModelOutcome('result', { scopeType, scopeId });
        showToast('Ответ догенерирован с места обрыва');
      }
    }, 34);
    streamTimersRef.current.set(reqId, timer);
  };

  const executeShellCommandForProject = (
    projectId: string,
    command: string,
    options?: {
      onComplete?: (res: { output: string; status: 'ok' | 'error'; exitCode?: number }) => void;
    },
  ) => {
    const trimmed = command.trim();
    if (!trimmed) return;

    const hasProjectBinding = Boolean(projectId.trim());

    if (trimmed.toLowerCase() === 'clear' || trimmed.toLowerCase() === 'cls') {
      if (hasProjectBinding) {
        setProjects((prev) =>
          prev.map((p) => (p.id === projectId ? { ...p, ptyLines: [] } : p)),
        );
      }
      options?.onComplete?.({ output: 'Терминал очищен.', status: 'ok', exitCode: 0 });
      return;
    }

    const activeSandbox = hasProjectBinding ? sandboxStatusRef.current[projectId] : undefined;
    if (hasProjectBinding && activeSandbox?.running) {
      const sbxStamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                ptyLines: [...p.ptyLines, stampPtyLine(`sbx$ ${trimmed}`, sbxStamp)].slice(-400),
              }
            : p,
        ),
      );
      if (isTauriRuntime() && isDesktopPlatform(settings.platform)) {
        void (async () => {
          try {
            const out = await invokeBackend<RustShellCommandOutput>('sandbox_exec', {
              projectId,
              command: trimmed,
              timeoutSecs: 120,
            });
            const rawOutput = filterPsReadLineNoise(
              (out?.combined || [out?.stdout || '', out?.stderr || ''].filter(Boolean).join('\n')).trim(),
            );
            const exitCode = typeof out?.exit_code === 'number' ? out.exit_code : 0;
            const outStamp = formatFullTime();
            const lines = stampPtyLines(
              rawOutput
                ? rawOutput
                    .split('\n')
                    .slice(0, 140)
                    .map((l) => `[sandbox] ${l}`)
                : [`[sandbox] ✓ Команда завершена (код ${exitCode})`],
              outStamp,
            );
            setProjects((prev) =>
              prev.map((p) =>
                p.id === projectId
                  ? { ...p, ptyLines: [...p.ptyLines, ...lines].slice(-400) }
                  : p,
              ),
            );
            options?.onComplete?.({
              output: rawOutput,
              status: exitCode === 0 ? 'ok' : 'error',
              exitCode,
            });
          } catch (err) {
            const msg = formatError(err, 'Ошибка выполнения команды в песочнице');
            const errStamp = formatFullTime();
            setProjects((prev) =>
              prev.map((p) =>
                p.id === projectId
                  ? {
                      ...p,
                      ptyLines: [...p.ptyLines, stampPtyLine(`[sandbox] Ошибка: ${msg}`, errStamp)].slice(
                        -400,
                      ),
                    }
                  : p,
              ),
            );
            options?.onComplete?.({ output: msg, status: 'error' });
          }
        })();
        return;
      }

      // Web preview sandbox simulation
      const lowerCmd = trimmed.toLowerCase();
      const simSandboxLines =
        lowerCmd === 'pwd'
          ? ['[sandbox] /workspace']
          : lowerCmd.startsWith('pytest') || lowerCmd.includes('unittest')
            ? ['[sandbox] collected 6 items', '[sandbox] ...... [100%] — 6 passed in 0.14s']
            : lowerCmd.startsWith('npm test') || lowerCmd.startsWith('pnpm test')
              ? ['[sandbox] ✓ Все тесты пройдены в изолированном /workspace']
              : [
                  `[sandbox] Выполнено в контейнере ${activeSandbox.image ?? 'linux'} (/workspace): ${trimmed}`,
                ];
      const outStamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                ptyLines: [...p.ptyLines, ...stampPtyLines(simSandboxLines, outStamp)].slice(-400),
              }
            : p,
        ),
      );
      options?.onComplete?.({
        output: simSandboxLines.join('\n'),
        status: 'ok',
        exitCode: 0,
      });
      return;
    }

    if (isTauriRuntime() && isDesktopPlatform(settings.platform)) {
      const ptyLive = hasProjectBinding && Boolean(ptySessions[projectId]?.running);
      if (ptyLive && !options?.onComplete) {
        if (isPushShellCommand(trimmed)) {
          recordRecentGitPush(projectId);
        }
        void invokeBackend('pty_write_input', {
          projectId,
          data: `${trimmed}\r\n`,
        }).catch((err) => {
          const msg = formatError(err, 'Ошибка записи в PTY');
          const stamp = formatFullTime();
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projectId
                ? { ...p, ptyLines: [...p.ptyLines, stampPtyLine(`Ошибка: ${msg}`, stamp)] }
                : p,
            ),
          );
        });
        return;
      }

      const cmdStamp = formatFullTime();
      if (hasProjectBinding) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? { ...p, ptyLines: [...p.ptyLines, stampPtyLine(`$ ${trimmed}`, cmdStamp)] }
              : p,
          ),
        );
      }
      void (async () => {
        try {
          const out = await invokeBackend<RustShellCommandOutput>('run_project_shell_command', {
            projectId,
            command: trimmed,
            timeoutSecs: 60,
          });
          const rawOutput = filterPsReadLineNoise(
            (out?.combined || [out?.stdout || '', out?.stderr || ''].filter(Boolean).join('\n')).trim(),
          );
          const exitCode = typeof out?.exit_code === 'number' ? out.exit_code : 0;
          if (hasProjectBinding && exitCode === 0 && isPushShellCommand(trimmed)) {
            recordRecentGitPush(projectId);
          }
          if (hasProjectBinding) {
            const outStamp = formatFullTime();
            const lines = stampPtyLines(
              rawOutput
                ? rawOutput.split('\n').slice(0, 120)
                : [`✓ Команда завершена (код ${exitCode})`],
              outStamp,
            );
            setProjects((prev) =>
              prev.map((p) =>
                p.id === projectId
                  ? { ...p, ptyLines: [...p.ptyLines, ...lines].slice(-400) }
                  : p,
              ),
            );
            if (trimmed.startsWith('git ')) {
              void hydrateProjectDetails(projectId);
            }
          }
          options?.onComplete?.({
            output: rawOutput,
            status: exitCode === 0 ? 'ok' : 'error',
            exitCode,
          });
        } catch (err) {
          const msg = formatError(err, 'Ошибка выполнения команды');
          if (hasProjectBinding) {
            const errStamp = formatFullTime();
            setProjects((prev) =>
              prev.map((p) =>
                p.id === projectId
                  ? { ...p, ptyLines: [...p.ptyLines, stampPtyLine(`Ошибка: ${msg}`, errStamp)] }
                  : p,
              ),
            );
          }
          options?.onComplete?.({ output: msg, status: 'error' });
        }
      })();
      return;
    }

    // Web preview interactive shell simulation
    const targetProject = hasProjectBinding
      ? projectsRef.current.find((p) => p.id === projectId)
      : undefined;
    const simPreview = targetProject ? simulatePreviewShellCommand(trimmed, targetProject) : null;
    if (hasProjectBinding) {
      const simStamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const sim = simPreview ?? simulatePreviewShellCommand(trimmed, p);
          if (sim.clear) return { ...p, ptyLines: [] };
          return {
            ...p,
            ptyLines: [
              ...p.ptyLines,
              stampPtyLine(`$ ${trimmed}`, simStamp),
              ...stampPtyLines(sim.lines, simStamp),
            ].slice(-400),
          };
        }),
      );
    }
    if (options?.onComplete) {
      options.onComplete({
        output: simPreview
          ? simPreview.clear
            ? 'Терминал очищен.'
            : simPreview.lines.join('\n')
          : `Выполнено (превью): ${trimmed}`,
        status: 'ok',
        exitCode: 0,
      });
    }
  };

  const runShellCommandInTerminal = async (projectId: string, command: string) => {
    const trimmed = command.trim();
    if (!trimmed) return;
    const hasProjectBinding = Boolean(projectId.trim());

    if (hasProjectBinding) {
      setMode('agent');
      setAgentSideTab('terminal');
      if (!isVerticalLayout) {
        setAgentSideTabDesktop('terminal');
        setAgentDesktopPanels((prev) => ({ ...prev, terminal: true }));
      }
    }

    if (isTauriRuntime() && isDesktopPlatform(settings.platform)) {
      // Open a standalone OS terminal window for non-background commands
      void invokeBackend<string>('open_external_terminal', {
        projectId,
        command: trimmed,
      })
        .then((termLabel) => {
          appendLog('info', 'terminal::external', `Открыт терминал ${termLabel}: ${trimmed}`);
        })
        .catch((err) => {
          appendLog(
            'warn',
            'terminal::external',
            formatError(err, 'Не удалось открыть системное окно терминала'),
          );
        });

      let live = Boolean(ptySessions[projectId]?.running);
      if (!live) {
        try {
          const snap = await invokeBackend<PtySessionSnapshot>('pty_start_session', {
            projectId,
          });
          if (snap) {
            ptyCursorRef.current.set(projectId, snap.next_cursor);
            setPtySessions((prev) => ({
              ...prev,
              [projectId]: { running: snap.running, shellName: snap.shell_name },
            }));
            if (snap.lines.length > 0) {
              const ptyStamp = formatFullTime();
              setProjects((prev) =>
                prev.map((p) =>
                  p.id === projectId
                    ? {
                        ...p,
                        ptyLines: [...p.ptyLines, ...stampPtyLines(snap.lines, ptyStamp)].slice(-400),
                      }
                    : p,
                ),
              );
            }
            live = Boolean(snap.running);
          }
        } catch (err) {
          const msg = formatError(err, 'Не удалось запустить PTY для команды');
          const warnStamp = formatFullTime();
          appendLog('warn', 'pty', msg);
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projectId
                ? {
                    ...p,
                    ptyLines: [...p.ptyLines, stampPtyLine(`⚠ ${msg}`, warnStamp)].slice(-400),
                  }
                : p,
            ),
          );
        }
      }
      if (live) {
        try {
          await invokeBackend('pty_write_input', {
            projectId,
            data: `${trimmed}\r\n`,
          });
          return;
        } catch (err) {
          const msg = formatError(err, 'Ошибка отправки команды в PTY');
          appendLog('warn', 'pty', msg);
        }
      }
      executeShellCommandForProject(projectId, trimmed);
      return;
    }

    if (!ptySessions[projectId]?.running) {
      const startStamp = formatFullTime();
      setPtySessions((prev) => ({
        ...prev,
        [projectId]: { running: true, shellName: 'Превью PTY' },
      }));
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                ptyLines: [
                  ...p.ptyLines,
                  stampPtyLine(`✓ Запущена превью-сессия PTY в ${p.rootPath}`, startStamp),
                ].slice(-400),
              }
            : p,
        ),
      );
    }
    executeShellCommandForProject(projectId, trimmed);
  };

  const handleResolveApproval = (approvalId: string, decision: 'approved' | 'rejected') => {
    const target = activeProject.approvals.find((a) => a.id === approvalId);
    const projId = activeProject.id;
    const rejStamp = formatFullTime();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projId
          ? {
              ...p,
              approvals: p.approvals.map((a) =>
                a.id === approvalId ? { ...a, status: decision } : a,
              ),
              ptyLines:
                decision === 'rejected' && target?.command
                  ? [...p.ptyLines, stampPtyLine(`⚠ Отклонено пользователем: ${target.command}`, rejStamp)]
                  : p.ptyLines,
              messages: appendOrCoalesceSystemEvent(p.messages, {
                id: `appr-log-${Date.now()}`,
                role: 'user',
                summary: `⚙️ Система: Решение пользователя по «${target?.command || 'Git'}» — ${decision === 'approved' ? 'Одобрено' : 'Отклонено'}`,
                content: `RepoBoundaryLock: команда \`${target?.command}\` ${decision === 'approved' ? 'разрешена пользователем' : 'отклонена пользователем'}.`,
                timestamp: nowIsoTimestamp(),
                kind: 'approval',
                tone: decision === 'approved' ? 'success' : 'error',
                inContext: false,
                temporaryContext: false,
              }),
            }
          : p,
      ),
    );
    appendLog(
      'info',
      'git::boundary',
      `Approval ${decision}: ${target?.command || approvalId}`,
    );
    if (isRemoteClientConnected() && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      void invokeBackend('remote_resolve_approval', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        projectId: projId,
        approvalId,
        approved: decision === 'approved',
      })
        .then(() => {
          showToast(
            decision === 'approved'
              ? 'Одобрение передано на хост'
              : 'Отклонение передано на хост',
          );
          window.setTimeout(() => void handleSyncRemoteWorkspace(), 700);
        })
        .catch((err) => {
          showToast(formatError(err, 'Не удалось отправить решение на хост'));
        });
      return;
    }
    if (decision === 'approved' && target?.toolCall) {
      const approvedTool = target.toolCall;
      const curProj = projectsRef.current.find((p) => p.id === projId);
      const resolvedTarget = curProj
        ? resolveTargetProjectFromArgs({
            args: approvedTool.args,
            currentProject: curProj,
            allProjects: projectsRef.current,
          }).targetProject ?? curProj
        : null;
      const crossEval =
        curProj && resolvedTarget
          ? evaluateCrossProjectToolAccess({
              currentProject: curProj,
              targetProject: resolvedTarget,
              toolName: approvedTool.name,
              args: approvedTool.args,
            })
          : null;
      const remoteEval = curProj
        ? evaluateRemoteRepoAccess({
            currentProject: curProj,
            requestedRepo:
              typeof approvedTool.args?.repo === 'string' && approvedTool.args.repo.trim()
                ? approvedTool.args.repo
                : undefined,
            toolName: approvedTool.name,
            args: approvedTool.args,
          })
        : null;
      const targetId = resolvedTarget?.id ?? projId;
      const crossReadOnly = Boolean(crossEval?.readOnlyEnforced || remoteEval?.readOnlyEnforced);
      showToast(`Одобрено и запущено: ${approvedTool.name}`);
      void (async () => {
        try {
          const res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
            projectId: targetId,
            policy: curProj?.policy ?? 'auto',
            toolName: approvedTool.name,
            args: approvedTool.args,
            allowLocalShell: true,
            allowRecursiveDirDelete: Boolean(settingsRef.current.allowRecursiveDirDelete),
            shellApproved: true,
            trustedAutoRelease: true,
            crossProjectReadOnly: crossReadOnly,
            ...(() => {
              const g = getProjectGitAuth(curProj);
              return {
                gitService: g.gitService,
                gitServiceUrl: g.gitServiceUrl,
                gitServiceToken: g.gitServiceToken,
              };
            })(),
          });
          const summary = res?.summary || `Инструмент ${approvedTool.name} выполнен`;
          const output = res?.output || '';
          if (approvedTool.name === 'git_push' && res?.status === 'ok') {
            recordRecentGitPush(
              targetId,
              typeof approvedTool.args?.branch === 'string' ? approvedTool.args.branch : undefined,
            );
          }
          const match = output.match(/REPO_FULL_NAME:\s*([^\s\r\n]+)/i);
          const linkedSlug = match?.[1]?.trim();
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projId
                ? {
                    ...p,
                    ...(linkedSlug ? { remoteRepo: linkedSlug } : {}),
                    messages: appendOrCoalesceSystemEvent(p.messages, {
                      id: `appr-tool-res-${Date.now()}`,
                      role: 'user',
                      summary: `⚙️ Результат одобренного действия (${approvedTool.name}): ${summary}`,
                      content: output ? `${summary}\n\n\`\`\`\n${output.slice(0, 4000)}\n\`\`\`` : summary,
                      timestamp: nowIsoTimestamp(),
                      kind: 'approval',
                      tone: res?.status === 'ok' ? 'success' : 'error',
                      inContext: true,
                      temporaryContext: false,
                    }),
                  }
                : p,
            ),
          );
          showToast(summary);
        } catch (err) {
          showToast(formatError(err, `Ошибка выполнения ${approvedTool.name}`));
        }
      })();
    } else if (decision === 'approved' && target?.command) {
      executeShellCommandForProject(projId, target.command);
      showToast(`Одобрено и запущено: ${target.command}`);
    } else if (decision === 'rejected') {
      showToast('Действие отклонено');
    }
  };

  const handleStartPtySession = () => {
    const projId = activeProject.id;
    if (!isDesktopPlatform(settings.platform)) {
      showToast('Интерактивный PTY доступен только на ПК');
      return;
    }
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const snap = await invokeBackend<PtySessionSnapshot>('pty_start_session', {
            projectId: projId,
          });
          if (!snap) return;
          ptyCursorRef.current.set(projId, snap.next_cursor);
          setPtySessions((prev) => ({
            ...prev,
            [projId]: { running: snap.running, shellName: snap.shell_name },
          }));
          if (snap.lines.length > 0) {
            const ptyStamp = formatFullTime();
            setProjects((prev) =>
              prev.map((p) =>
                p.id === projId
                  ? {
                      ...p,
                      ptyLines: [...p.ptyLines, ...stampPtyLines(snap.lines, ptyStamp)].slice(-400),
                    }
                  : p,
              ),
            );
          }
          appendLog('info', 'pty', `Запущен PTY (${snap.shell_name}) для ${activeProject.name}`);
        } catch (err) {
          const msg = formatError(err, 'Не удалось запустить PTY');
          appendLog('error', 'pty', msg);
          showToast(msg);
        }
      })();
      return;
    }

    const previewStartStamp = formatFullTime();
    setPtySessions((prev) => ({
      ...prev,
      [projId]: { running: true, shellName: 'Превью PTY' },
    }));
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projId
          ? {
              ...p,
              ptyLines: [
                ...p.ptyLines,
                stampPtyLine(
                  `✓ Запущена превью-сессия PTY в ${p.rootPath} (введите help для списка команд)`,
                  previewStartStamp,
                ),
              ].slice(-400),
            }
          : p,
      ),
    );
  };

  const handleStopPtySession = () => {
    const projId = activeProject.id;
    if (isTauriRuntime()) {
      void invokeBackend('pty_stop_session', { projectId: projId }).catch(() => {});
    }
    const stopStamp = formatFullTime();
    setPtySessions((prev) => ({
      ...prev,
      [projId]: { running: false, shellName: prev[projId]?.shellName || '' },
    }));
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projId
          ? {
              ...p,
              ptyLines: [...p.ptyLines, stampPtyLine('[PTY] Сессия остановлена вручную.', stopStamp)].slice(-400),
            }
          : p,
      ),
    );
  };

  const handleSendPtyCtrlC = () => {
    const projId = activeProject.id;
    if (isTauriRuntime() && ptySessions[projId]?.running) {
      void invokeBackend('pty_write_input', { projectId: projId, data: '\x03' }).catch(() => {});
    }
    const ctrlStamp = formatFullTime();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projId
          ? { ...p, ptyLines: [...p.ptyLines, stampPtyLine('^C', ctrlStamp)].slice(-400) }
          : p,
      ),
    );
  };

  const handleClearPty = () => {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, ptyLines: [] } : p)),
    );
  };

  const handleRunPtyCommand = (command: string) => {
    const assessment = assessShellCommand(command, {
      policy: activeProject.policy,
      allowLocalShellTool:
        resolveLocalShellToolMode(settings) !== 'off' ||
        Boolean(sandboxStatusRef.current[activeProject.id]?.running),
      source: 'pty',
    });

    if (assessment.decision === 'block') {
      showToast(assessment.reason);
      return;
    }

    if (assessment.decision === 'approval') {
      const apprId = `appr-${Date.now()}`;
      const apprStamp = formatFullTime();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? {
                ...p,
                approvals: [
                  ...p.approvals,
                  {
                    id: apprId,
                    title: assessment.title,
                    command: assessment.normalizedCommand,
                    reason: assessment.reason,
                    severity: assessment.severity,
                    status: 'pending',
                  },
                ],
                ptyLines: [
                  ...p.ptyLines,
                  stampPtyLine(`$ ${assessment.normalizedCommand}`, apprStamp),
                  stampPtyLine(`⚠ ${assessment.title}: требуется подтверждение в верхней панели проекта.`, apprStamp),
                ].slice(-400),
              }
            : p,
        ),
      );
      appendLog(
        'warn',
        'git::boundary',
        `Ожидает подтверждения (${assessment.title}): ${assessment.normalizedCommand}`,
      );
      playUiSound('approval_needed', settings.soundsEnabled);
      showToast(`${assessment.title} — подтвердите в панели проекта`);
      return;
    }

    if (isRemoteClientConnected() && isTauriRuntime()) {
      const remoteHost = settingsRef.current.remoteConnectedHost!.trim();
      const deviceLabel = getClientDeviceLabel();
      void invokeBackend('remote_execute_command', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        deviceLabel,
        command: {
          id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'pty_command',
          scope_type: 'agent',
          scope_id: activeProject.id,
          command: assessment.normalizedCommand,
          source_device: deviceLabel,
        },
      })
        .then(() => {
          window.setTimeout(() => void handleSyncRemoteWorkspace(), 700);
        })
        .catch((err) => {
          showToast(formatError(err, 'Не удалось выполнить команду на хосте'));
        });
      return;
    }

    executeShellCommandForProject(activeProject.id, assessment.normalizedCommand);
  };

  const handleReadProjectFile = async (relativePath: string): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    if (remoteHost) {
      return invokeBackend<string>('remote_read_project_file', {
        targetUrl: remoteHost,
        token: remoteTokenRef.current || null,
        projectId: activeProject.id,
        relativePath,
      });
    }
    return invokeBackend<string>('read_project_file', {
      projectId: activeProject.id,
      relativePath,
    });
  };

  const handleReadProjectFilePreview = async (
    relativePath: string,
  ): Promise<ProjectFilePreviewData | null> => {
    if (!isTauriRuntime()) return null;
    const remoteHost = settingsRef.current.remoteConnectedHost?.trim();
    try {
      const raw = remoteHost
        ? await invokeBackend<{
            kind: 'text' | 'svg' | 'image' | 'audio';
            mime_type: string;
            size_bytes: number;
            text?: string | null;
            data_url?: string | null;
          }>('remote_read_project_file_preview', {
            targetUrl: remoteHost,
            token: remoteTokenRef.current || null,
            projectId: activeProject.id,
            relativePath,
          })
        : await invokeBackend<{
            kind: 'text' | 'svg' | 'image' | 'audio';
            mime_type: string;
            size_bytes: number;
            text?: string | null;
            data_url?: string | null;
          }>('read_project_file_preview', {
            projectId: activeProject.id,
            relativePath,
          });
      if (!raw) return null;
      const fallbackSvgDataUrl =
        raw.kind === 'svg' && !raw.data_url && raw.text
          ? buildSafeSvgDataUrl(raw.text) ?? undefined
          : undefined;
      return {
        kind: raw.kind,
        mimeType: raw.mime_type,
        sizeBytes: raw.size_bytes,
        text: raw.text ?? undefined,
        dataUrl: raw.data_url ?? fallbackSvgDataUrl,
      };
    } catch {
      const text = await handleReadProjectFile(relativePath);
      return text !== null ? normalizeAssetPreviewFromRaw(relativePath, text) : null;
    }
  };

  const joinProjectPath = (rootPath: string, relativePath: string): string => {
    const sep = rootPath.includes('\\') ? '\\' : '/';
    const cleanRoot = rootPath.replace(/[\\/]+$/, '');
    const cleanRel = relativePath.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep);
    return cleanRoot ? `${cleanRoot}${sep}${cleanRel}` : cleanRel;
  };

  const handleOpenPathInSystem = (fullPath: string) => {
    if (!isTauriRuntime()) {
      navigator.clipboard?.writeText(fullPath).catch(() => {});
      showToast(`Путь скопирован (системный запуск доступен на ПК): ${fullPath}`);
      return;
    }
    void invokeBackend('open_path_in_system', { path: fullPath }).catch((err) => {
      showToast(formatError(err, 'Не удалось открыть путь в системе'));
    });
  };

  const handleRevealPathInFileManager = (fullPath: string) => {
    if (!isTauriRuntime()) {
      navigator.clipboard?.writeText(fullPath).catch(() => {});
      showToast(`Путь скопирован (проводник доступен на ПК): ${fullPath}`);
      return;
    }
    void invokeBackend('reveal_in_file_manager', { path: fullPath }).catch((err) => {
      showToast(formatError(err, 'Не удалось открыть путь в проводнике'));
    });
  };

  const patchAttachmentFields = (
    scopeType: AppMode,
    scopeId: string,
    attachmentId: string,
    patch: Partial<AttachmentItem>,
  ) => {
    const patchMsgList = (msgs: MessageItem[]): MessageItem[] =>
      msgs.map((m) =>
        m.attachments?.some((a) => a.id === attachmentId)
          ? {
              ...m,
              attachments: m.attachments.map((a) =>
                a.id === attachmentId ? { ...a, ...patch } : a,
              ),
            }
          : m,
      );
    if (scopeType === 'chat') {
      setChats((prev) => {
        const next = prev.map((c) =>
          c.id === scopeId ? { ...c, messages: patchMsgList(c.messages) } : c,
        );
        const updated = next.find((c) => c.id === scopeId);
        if (updated) persistChatToDisk(updated);
        return next;
      });
    } else {
      setProjects((prev) => {
        const next = prev.map((p) =>
          p.id === scopeId ? { ...p, messages: patchMsgList(p.messages) } : p,
        );
        const updated = next.find((p) => p.id === scopeId);
        if (updated) persistProjectMessagesToDisk(updated.id, updated.messages);
        return next;
      });
    }
  };

  const patchAttachmentDiskPath = (
    scopeType: AppMode,
    scopeId: string,
    attachmentId: string,
    diskPath: string,
  ) => {
    if (!diskPath.trim()) return;
    patchAttachmentFields(scopeType, scopeId, attachmentId, { diskPath });
  };

  const readAttachmentBase64Fresh = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ): Promise<string | null> => {
    if (isTauriRuntime() && att.sourceDiskPath) {
      const fresh = await invokeBackend<PickedAttachmentFilePayload>(
        'read_external_attachment_fresh',
        { path: att.sourceDiskPath },
      ).catch(() => null);
      if (fresh?.data_base64) {
        return fresh.data_base64;
      }
    }
    return resolveAttachmentBase64(att, scopeType, scopeId);
  };

  const saveOriginalBackupSnapshot = async (
    scopeType: AppMode,
    scopeId: string,
    attachmentId: string,
    preEditBase64: string,
  ): Promise<{ originalBackupMediaId?: string; originalBackupBase64?: string }> => {
    if (!preEditBase64) return {};
    if (isTauriRuntime()) {
      const backupKey = `backup-${attachmentId.replace(/[^a-zA-Z0-9._-]+/g, '_')}.bin`;
      try {
        await invokeBackend('save_media_cache_item', {
          scopeType,
          scopeId,
          cacheKey: backupKey,
          dataBase64: preEditBase64,
          saveToHistoryFolder: isHistoryMediaMirrorEnabled(scopeType, settingsRef.current),
          customHistoryDir: resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
        });
        return { originalBackupMediaId: backupKey };
      } catch {
        // Fallback to inline backup below
      }
    }
    if (preEditBase64.length <= 2_500_000) {
      return { originalBackupBase64: preEditBase64 };
    }
    return {};
  };

  const applyInPlaceOriginalWriteIfAllowed = async (opts: {
    sourceAtt: AttachmentItem;
    newBase64: string;
    preEditBase64: string;
    hasExplicitOutputName: boolean;
    scopeType: AppMode;
    scopeId: string;
    targetAttachmentId: string;
  }): Promise<{
    editedInPlace: boolean;
    diskPath?: string;
    originalBackupMediaId?: string;
    originalBackupBase64?: string;
    warning?: string;
  }> => {
    const {
      sourceAtt,
      newBase64,
      preEditBase64,
      hasExplicitOutputName,
      scopeType,
      scopeId,
      targetAttachmentId,
    } = opts;
    if (
      !isTauriRuntime() ||
      !sourceAtt.allowOriginalEdit ||
      !sourceAtt.sourceDiskPath ||
      hasExplicitOutputName ||
      !newBase64
    ) {
      return { editedInPlace: false };
    }
    try {
      await invokeBackend('set_attachment_edit_permission', {
        path: sourceAtt.sourceDiskPath,
        allowed: true,
      });
      const backup = await saveOriginalBackupSnapshot(
        scopeType,
        scopeId,
        targetAttachmentId,
        preEditBase64,
      );
      const writtenPath = await invokeBackend<string>('write_authorized_external_file', {
        path: sourceAtt.sourceDiskPath,
        dataBase64: newBase64,
      });
      return {
        editedInPlace: true,
        diskPath: writtenPath?.trim() || sourceAtt.sourceDiskPath,
        originalBackupMediaId: backup.originalBackupMediaId,
        originalBackupBase64: backup.originalBackupBase64,
      };
    } catch (err) {
      const msg = formatError(err, 'Не удалось обновить оригинал на диске');
      const cleanWarning = msg.replace(/^FILE_LOCKED:\s*/i, '');
      showToast(`Оригинал не перезаписан — сохранена копия: ${cleanWarning}`);
      return {
        editedInPlace: false,
        warning: `${cleanWarning} (изменения сохранены как копия).`,
      };
    }
  };

  const handleToggleAttachmentOriginalEdit = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    if (!att.sourceDiskPath) {
      showToast('Прямое редактирование оригинала доступно для файлов, прикреплённых с ПК');
      return;
    }
    if (!isAttachmentEligibleForOriginalEdit(att)) {
      showToast(`Формат «${att.name}» не поддерживает прямое редактирование`);
      return;
    }
    const nextAllowed = !Boolean(att.allowOriginalEdit);
    if (isTauriRuntime()) {
      try {
        await invokeBackend('set_attachment_edit_permission', {
          path: att.sourceDiskPath,
          allowed: nextAllowed,
        });
      } catch (err) {
        showToast(formatError(err, 'Не удалось изменить разрешение на редактирование оригинала'));
        return;
      }
    }
    patchAttachmentFields(scopeType, scopeId, att.id, { allowOriginalEdit: nextAllowed });
    showToast(
      nextAllowed
        ? `Разрешено прямое редактирование оригинала «${att.name}»`
        : `Редактирование «${att.name}» переключено на безопасную копию`,
    );
  };

  const handleRevertAttachmentOriginal = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    if (!att.sourceDiskPath) {
      showToast('Нет пути к оригинальному файлу для отката');
      return;
    }
    if (!isTauriRuntime()) {
      showToast('Откат файла на диске доступен только в десктопном приложении mwai');
      return;
    }
    setRevertingAttachmentId(att.id);
    try {
      let backupB64 = att.originalBackupBase64?.trim() || '';
      if (!backupB64 && att.originalBackupMediaId) {
        const loaded = await invokeBackend<string | null>('load_media_cache_item', {
          scopeType,
          scopeId,
          cacheKey: att.originalBackupMediaId,
          customHistoryDir: resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
        }).catch(() => null);
        if (loaded && loaded.trim()) backupB64 = loaded.trim();
      }
      if (!backupB64) {
        showToast(`Резервная копия «${att.name}» не найдена`);
        return;
      }
      await invokeBackend('set_attachment_edit_permission', {
        path: att.sourceDiskPath,
        allowed: true,
      });
      await invokeBackend<string>('write_authorized_external_file', {
        path: att.sourceDiskPath,
        dataBase64: backupB64,
      });
      patchAttachmentFields(scopeType, scopeId, att.id, {
        editedInPlace: false,
        changeSummary: att.changeSummary
          ? `${att.changeSummary} · откачено к оригиналу`
          : 'Откачено к исходной версии',
      });
      setDiffModalState((prev) =>
        prev && prev.attachment.id === att.id
          ? {
              ...prev,
              attachment: { ...prev.attachment, editedInPlace: false },
            }
          : prev,
      );
      showToast(`Оригинал «${att.name}» восстановлен из резервной копии`);
    } catch (err) {
      const msg = formatError(err, `Не удалось откатить «${att.name}»`).replace(/^FILE_LOCKED:\s*/i, '');
      showToast(msg);
    } finally {
      setRevertingAttachmentId(null);
    }
  };

  const handleConvertAttachmentToPdf = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    if (!isTauriRuntime()) {
      showToast('Конвертация в PDF (через LibreOffice) доступна в десктопном приложении mwai');
      return;
    }
    try {
      const inputPath = await ensureAttachmentOnDisk(att, scopeType, scopeId);
      if (!inputPath) {
        showToast(`Файл «${att.name}» недоступен на диске`);
        return;
      }
      showToast(`Конвертирую «${att.name}» в PDF…`);
      const pdfPath = await invokeBackend<string>('convert_document_to_pdf', {
        inputPath,
        outputDir: null,
      });
      if (pdfPath && pdfPath.trim()) {
        showToast(`PDF создан: ${pdfPath.trim()}`);
        await invokeBackend('reveal_in_file_manager', { path: pdfPath.trim() }).catch(() => {});
      }
    } catch (err) {
      showToast(formatError(err, `Не удалось конвертировать «${att.name}» в PDF`));
    }
  };

  const resolveAttachmentBase64 = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ): Promise<string | null> => {
    if (att.dataBase64 && att.dataBase64.trim()) return att.dataBase64.trim();
    if (att.dataUrl) {
      const b64 = extractBase64FromDataUrl(att.dataUrl);
      if (b64) return b64;
    }
    if (att.mediaCacheKey && isTauriRuntime()) {
      const customHistoryDir = resolveHistoryMediaBaseDir(scopeType, settingsRef.current);
      const cached = await invokeBackend<string | null>('load_media_cache_item', {
        scopeType,
        scopeId,
        cacheKey: att.mediaCacheKey,
        customHistoryDir: customHistoryDir || null,
      }).catch(() => null);
      if (cached && cached.trim()) return cached.trim();
    }
    if (typeof att.textContent === 'string') {
      const bytes = new TextEncoder().encode(att.textContent);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    return null;
  };

  const ensureAttachmentOnDisk = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ): Promise<string | null> => {
    if (!isTauriRuntime()) return att.diskPath || null;
    const base64 = await resolveAttachmentBase64(att, scopeType, scopeId);
    if (!base64) {
      return att.diskPath || null;
    }
    const savedPath = await invokeBackend<string>('materialize_attachment_file', {
      fileName: att.name || 'document',
      dataBase64: base64,
      preferredPath: att.diskPath || null,
      scopeType,
      scopeId,
      saveToHistoryFolder: isHistoryMediaMirrorEnabled(scopeType, settingsRef.current),
      customHistoryDir: resolveHistoryMediaBaseDir(scopeType, settingsRef.current) || null,
    });
    if (savedPath && savedPath.trim()) {
      const clean = savedPath.trim();
      if (clean !== att.diskPath) {
        patchAttachmentDiskPath(scopeType, scopeId, att.id, clean);
      }
      return clean;
    }
    return att.diskPath || null;
  };

  const triggerWebAttachmentDownload = (att: AttachmentItem, base64: string) => {
    const bytes = base64ToBytes(base64);
    const safeCopy = new Uint8Array(bytes.byteLength);
    safeCopy.set(bytes);
    const blob = new Blob([safeCopy.buffer], {
      type: att.mimeType || 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.name || 'document';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleOpenAttachment = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    try {
      if (isTauriRuntime()) {
        const diskPath = await ensureAttachmentOnDisk(att, scopeType, scopeId);
        if (!diskPath) {
          showToast(`Данные файла «${att.name}» недоступны на диске`);
          return;
        }
        await invokeBackend('open_path_in_system', { path: diskPath });
        return;
      }
      const b64 = await resolveAttachmentBase64(att, scopeType, scopeId);
      if (!b64) {
        showToast(`Файл «${att.name}» недоступен в веб-превью`);
        return;
      }
      triggerWebAttachmentDownload(att, b64);
      showToast(`Файл «${att.name}» скачан (открытие в приложении доступно на ПК)`);
    } catch (err) {
      showToast(formatError(err, `Не удалось открыть «${att.name}»`));
    }
  };

  const handleRevealAttachment = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    try {
      if (!isTauriRuntime()) {
        const target = att.diskPath || att.name;
        navigator.clipboard?.writeText(target).catch(() => {});
        showToast(`Проводник доступен на ПК. Путь скопирован: ${target}`);
        return;
      }
      const diskPath = await ensureAttachmentOnDisk(att, scopeType, scopeId);
      if (!diskPath) {
        showToast(`Не удалось определить путь к файлу «${att.name}»`);
        return;
      }
      await invokeBackend('reveal_in_file_manager', { path: diskPath });
    } catch (err) {
      showToast(formatError(err, `Не удалось открыть папку с файлом «${att.name}»`));
    }
  };

  const handleSaveAttachmentAs = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    try {
      const b64 = await resolveAttachmentBase64(att, scopeType, scopeId);
      if (!b64) {
        showToast(`Содержимое файла «${att.name}» недоступно для сохранения`);
        return;
      }
      if (!isTauriRuntime()) {
        triggerWebAttachmentDownload(att, b64);
        showToast(`Файл «${att.name}» скачан`);
        return;
      }
      const extMatch = (att.name || '').match(/\.([a-z0-9]{1,8})$/i);
      const ext = extMatch?.[1]?.toLowerCase();
      const defaultDir = att.diskPath
        ? att.diskPath.replace(/[\\/][^\\/]+$/, '')
        : undefined;
      const pickedPath = await pickSystemSaveFile({
        title: `Сохранить ${att.name || 'файл'}`,
        defaultPath: defaultDir,
        defaultName: att.name || 'document',
        filterName: ext ? `${ext.toUpperCase()} файл` : 'Файл',
        extensions: ext ? [ext] : undefined,
      });
      if (!pickedPath) return;
      const writtenPath = await invokeBackend<string>('write_binary_file_abs', {
        path: pickedPath,
        dataBase64: b64,
      });
      const finalPath = writtenPath?.trim() || pickedPath;
      patchAttachmentDiskPath(scopeType, scopeId, att.id, finalPath);
      showToast(`Файл сохранён: ${finalPath}`);
    } catch (err) {
      showToast(formatError(err, `Не удалось сохранить «${att.name}»`));
    }
  };

  const handleCopyAttachmentPath = async (
    att: AttachmentItem,
    scopeType: AppMode,
    scopeId: string,
  ) => {
    try {
      const diskPath = isTauriRuntime()
        ? await ensureAttachmentOnDisk(att, scopeType, scopeId)
        : att.diskPath || null;
      const value = diskPath || att.name;
      await navigator.clipboard?.writeText(value);
      showToast(`Путь скопирован: ${value}`);
    } catch (err) {
      showToast(formatError(err, 'Не удалось скопировать путь к файлу'));
    }
  };

  const handleMentionProjectPath = (relativePath: string) => {
    setComposerMention((prev) => ({
      text: `@${relativePath}`,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };

  const handleCreateProjectFile = async (
    projectId: string,
    relativePath: string,
    content = '',
  ): Promise<boolean | string> => {
    const clean = normalizeRelPath(relativePath);
    try {
      if (isTauriRuntime()) {
        await invokeBackend('write_project_file', {
          projectId,
          relativePath: clean,
          content,
        });
        void hydrateProjectDetails(projectId);
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId ? { ...p, files: applyTreeCreateFile(p.files, clean, content) } : p,
          ),
        );
      }
      recordManualFileOp(projectId, {
        kind: 'create_file',
        path: clean,
        itemKind: 'file',
      });
      showToast(`Создан файл: ${clean}`);
      return true;
    } catch (err) {
      return formatError(err, 'Не удалось создать файл');
    }
  };

  const handleCreateProjectDir = async (
    projectId: string,
    relativePath: string,
  ): Promise<boolean | string> => {
    const clean = normalizeRelPath(relativePath);
    try {
      if (isTauriRuntime()) {
        await invokeBackend('create_project_directory', {
          projectId,
          relativePath: clean,
        });
        void hydrateProjectDetails(projectId);
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId ? { ...p, files: applyTreeCreateDir(p.files, clean) } : p,
          ),
        );
      }
      recordManualFileOp(projectId, {
        kind: 'create_dir',
        path: clean,
        itemKind: 'dir',
      });
      showToast(`Создана папка: ${clean}`);
      return true;
    } catch (err) {
      return formatError(err, 'Не удалось создать папку');
    }
  };

  const handleRenameProjectEntry = async (
    projectId: string,
    fromPath: string,
    toPath: string,
  ): Promise<boolean | string> => {
    const fromClean = normalizeRelPath(fromPath);
    const toClean = normalizeRelPath(toPath);
    const proj = projectsRef.current.find((p) => p.id === projectId);
    const isDir = (() => {
      if (!proj) return false;
      const walk = (nodes: ProjectFileNode[]): 'file' | 'dir' | null => {
        for (const n of nodes) {
          if (normalizeRelPath(n.path) === fromClean) return n.kind;
          if (n.kind === 'dir' && n.children) {
            const found = walk(n.children);
            if (found) return found;
          }
        }
        return null;
      };
      return walk(proj.files) === 'dir';
    })();
    try {
      if (isTauriRuntime()) {
        await invokeBackend('rename_project_entry', {
          projectId,
          fromRelativePath: fromClean,
          toRelativePath: toClean,
        });
        void hydrateProjectDetails(projectId);
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? { ...p, files: applyTreeRenameOrMove(p.files, fromClean, toClean) }
              : p,
          ),
        );
      }
      const sameParent = getParentDirPath(fromClean) === getParentDirPath(toClean);
      recordManualFileOp(projectId, {
        kind: sameParent ? 'rename' : 'move',
        path: fromClean,
        targetPath: toClean,
        itemKind: isDir ? 'dir' : 'file',
      });
      showToast(`${sameParent ? 'Переименовано' : 'Перемещено'}: ${toClean}`);
      return true;
    } catch (err) {
      return formatError(err, 'Не удалось переименовать или переместить');
    }
  };

  const handleDeleteProjectEntry = async (
    projectId: string,
    relativePath: string,
    kind: 'file' | 'dir',
  ): Promise<boolean | string> => {
    const clean = normalizeRelPath(relativePath);
    try {
      if (isTauriRuntime()) {
        if (kind === 'dir') {
          await invokeBackend('delete_project_directory', {
            projectId,
            relativePath: clean,
            allowRecursive: true,
          });
        } else {
          await invokeBackend('delete_project_file', {
            projectId,
            relativePath: clean,
          });
        }
        void hydrateProjectDetails(projectId);
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId ? { ...p, files: applyTreeDelete(p.files, clean) } : p,
          ),
        );
      }
      recordManualFileOp(projectId, {
        kind: kind === 'dir' ? 'delete_dir' : 'delete_file',
        path: clean,
        itemKind: kind,
      });
      showToast(`Удалено: ${clean}`);
      return true;
    } catch (err) {
      return formatError(err, 'Не удалось удалить');
    }
  };

  const handlePasteProjectEntry = async (
    projectId: string,
    targetDir: string,
    clipboard: FileTreeClipboardItem,
  ): Promise<{ ok: boolean; newPath?: string }> => {
    if (clipboard.projectId !== projectId) {
      showToast('Копирование и перенос пока работают внутри одного проекта');
      return { ok: false };
    }
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return { ok: false };
    const cleanTargetDir = normalizeRelPath(targetDir);
    const existing = collectAllTreePaths(proj.files);
    if (
      clipboard.kind === 'dir' &&
      cleanTargetDir &&
      isDescendantOrSamePath(clipboard.path, cleanTargetDir)
    ) {
      showToast('Нельзя вставить папку внутрь самой себя');
      return { ok: false };
    }
    const desiredPath = joinRelPath(cleanTargetDir, clipboard.name);
    if (clipboard.mode === 'cut') {
      if (normalizeRelPath(clipboard.path) === desiredPath) {
        return { ok: true, newPath: desiredPath };
      }
      if (existing.has(desiredPath)) {
        showToast(`«${desiredPath}» уже существует`);
        return { ok: false };
      }
      const res = await handleRenameProjectEntry(projectId, clipboard.path, desiredPath);
      if (res !== true) {
        showToast(typeof res === 'string' ? res : 'Не удалось переместить');
        return { ok: false };
      }
      return { ok: true, newPath: desiredPath };
    }

    const destPath = computeUniqueCopyPath(cleanTargetDir, clipboard.name, clipboard.kind, existing);
    try {
      if (isTauriRuntime()) {
        await invokeBackend('copy_project_entry', {
          projectId,
          fromRelativePath: clipboard.path,
          toRelativePath: destPath,
        });
        void hydrateProjectDetails(projectId);
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId ? { ...p, files: applyTreeCopy(p.files, clipboard.path, destPath) } : p,
          ),
        );
      }
      recordManualFileOp(projectId, {
        kind: 'copy',
        path: clipboard.path,
        targetPath: destPath,
        itemKind: clipboard.kind,
      });
      showToast(`Скопировано: ${destPath}`);
      return { ok: true, newPath: destPath };
    } catch (err) {
      showToast(formatError(err, 'Не удалось скопировать'));
      return { ok: false };
    }
  };

  const handleDeleteProject = (projectId: string) => {
    if (projects.length <= 1) {
      showToast('Нельзя удалить единственный проект');
      return;
    }
    const target = projects.find((p) => p.id === projectId);
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== projectId);
      if (next.length === 0) return prev;
      if (activeProjectId === projectId) {
        setActiveProjectId(next[0].id);
      }
      return next;
    });
    void deleteScopeMediaCache({
      scopeType: 'agent',
      scopeId: projectId,
      settings: settingsRef.current,
    });
    if (isTauriRuntime()) {
      void invokeBackend('remove_project', { projectId }).catch((err) => {
        appendLog('warn', 'project::remove', formatError(err, 'Не удалось удалить проект из списка'));
      });
    }
    showToast(`Проект «${target?.name || projectId}» удалён из списка`);
  };

  const handleGodotImport = async (
    rawJson: string,
  ): Promise<{ ok: true; report: GodotImportReport } | { ok: false; error: string }> => {
    try {
      const migrated = parseMwaiGodotMigration(rawJson, {
        providers,
        projects,
        mcpServers,
        slashCommands,
      });
      setProviders(migrated.providers);
      setProjects(migrated.projects);
      setMcpServers(migrated.mcpServers);
      setSlashCommands(migrated.slashCommands);
      if (isTauriRuntime()) {
        try {
          await invokeBackend('import_godot_config', { rawJson });
        } catch (nativeErr) {
          appendLog(
            'warn',
            'migration::godot',
            `Локальная запись в Rust пропущена: ${formatError(nativeErr, 'error')}`,
          );
        }
      }
      appendLog(
        'info',
        'migration::godot',
        `Импорт mwai_godot: +${migrated.report.providersImported} провайдеров, +${migrated.report.projectsImported} проектов`,
      );
      showToast(
        `Импортировано: ${migrated.report.providersImported} провайдеров, ${migrated.report.projectsImported} проектов`,
      );
      return { ok: true, report: migrated.report };
    } catch (err) {
      return {
        ok: false,
        error: formatError(err, 'Не удалось выполнить миграцию'),
      };
    }
  };

  const handleListRemoteUserRepos = async (opts?: {
    query?: string;
    limit?: number;
    connectionId?: string;
  }): Promise<RemoteGitRepoSummary[]> => {
    const conn = resolveGitConnectionById(opts?.connectionId, settingsRef.current);
    const svc = conn.service || 'github';
    const svcUrl = conn.url || undefined;
    const tok = conn.token || undefined;
    if (isTauriRuntime()) {
      const res = await invokeBackend<RemoteGitRepoSummary[]>('list_user_git_repos', {
        gitService: svc,
        gitServiceUrl: svcUrl ?? null,
        gitServiceToken: tok ?? null,
        query: opts?.query ?? null,
        limit: opts?.limit ?? 60,
      });
      if (res) return res;
    }
    return fetchUserRemoteReposApi({
      gitService: svc,
      gitServiceUrl: svcUrl,
      gitServiceToken: tok,
      query: opts?.query,
      limit: opts?.limit ?? 60,
    });
  };

  const handleCreateProject = (data: {
    name: string;
    rootPath: string;
    gitDirOverride?: string;
    remoteRepo?: string;
    gitConnectionId?: string;
    initialPolicy?: AgentPolicy;
    crossAccess?: CrossProjectAccessConfig;
  }) => {
    const normCross = data.crossAccess
      ? normalizeCrossAccessConfig(data.crossAccess)
      : undefined;
    const isManager = isCrossProjectManagerMode(normCross);
    const resolvedPolicy: AgentPolicy =
      data.initialPolicy || (data.rootPath.trim() || isManager ? 'auto' : 'watch');
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const created = await invokeBackend<RustProjectEntry>('add_project', {
            name: data.name,
            rootPath: data.rootPath,
            gitDirOverride: data.gitDirOverride || null,
            remoteRepo: data.remoteRepo || null,
            gitConnectionId: data.gitConnectionId || null,
            extraRemoteTargets: null,
            initialPolicy: resolvedPolicy,
            crossAccess: normCross ?? null,
          });
          if (!created) throw new Error('Backend не вернул проект');
          const nextProj: ProjectSession = {
            ...mapRustProjectToUi(created),
            remoteRepo: data.remoteRepo || created.remote_repo || undefined,
            gitConnectionId: data.gitConnectionId || created.git_connection_id || undefined,
            policy: resolvedPolicy,
            crossAccess: normCross ?? created.cross_access ?? undefined,
            watchConfig: createDefaultWatchConfig(),
            watchState: createDefaultWatchState(),
          };
          setProjects((prev) => [nextProj, ...prev.filter((p) => p.id !== nextProj.id)]);
          setActiveProjectId(nextProj.id);
          setMode('agent');
          showToast(
            isManager
              ? `Менеджер проектов «${nextProj.name}» добавлен`
              : resolvedPolicy === 'watch'
                ? `Watch-проект «${nextProj.name}» добавлен`
                : `Проект «${nextProj.name}» сохранён`,
          );
          if (nextProj.rootPath.trim()) {
            void hydrateProjectDetails(nextProj.id);
          }
        } catch (err) {
          const msg = formatError(err, 'Не удалось добавить проект');
          appendLog('error', 'project::add', msg);
          showToast(msg);
        }
      })();
      return;
    }

    const hasRoot = Boolean(data.rootPath.trim());
    const nextProj: ProjectSession = {
      id: `proj-${Date.now()}`,
      name: data.name,
      rootPath: data.rootPath,
      remoteRepo: data.remoteRepo,
      gitConnectionId: data.gitConnectionId,
      gitBranch: 'main',
      gitDirOverride: data.gitDirOverride,
      policy: resolvedPolicy,
      crossAccess: normCross,
      hasAgentsMd: false,
      agentsFilesCount: 0,
      previewRunning: false,
      previewHtml: `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0;"><h2>${data.name}</h2><p>HTML-демо (.mwai_preview/) готово к запуску.</p></body></html>`,
      files: hasRoot
        ? [
            {
              path: 'README.md',
              name: 'README.md',
              kind: 'file',
              language: 'markdown',
              sizeBytes: 120,
              content: `# ${data.name}\n\nПуть: ${data.rootPath}`,
            },
          ]
        : [],
      messages: [],
      approvals: [],
      ptyLines: hasRoot
        ? [`$ cd "${data.rootPath}"`, 'Готово к работе в режиме Агент']
        : isManager
          ? [
              `Менеджер проектов «${data.name}» (доступ: проекты=${normCross?.projectsScope}, репо=${normCross?.remoteReposEnabled ? normCross.remoteReposScope : 'откл.'})`,
              'Используйте workspace_list_projects и remote_repo_* / project_* с параметром "project".',
            ]
          : [
              `Watch-проект без локальной папки${data.remoteRepo ? ` (${data.remoteRepo})` : ''}`,
              'Режим «Только чтение»: локальные правки и shell отключены.',
            ],
      watchConfig: createDefaultWatchConfig(),
      watchState: createDefaultWatchState(),
    };
    setProjects((prev) => [nextProj, ...prev]);
    setActiveProjectId(nextProj.id);
    setMode('agent');
    showToast(
      isManager
        ? `Менеджер проектов «${data.name}» добавлен`
        : resolvedPolicy === 'watch'
          ? `Watch-проект «${data.name}» добавлен`
          : `Проект «${data.name}» добавлен`,
    );
  };

  const handleCreateProjectFromChat = (input: CreateProjectFromChatInput) => {
    const sourceChat = chatsRef.current.find((c) => c.id === input.chatId);
    if (!sourceChat) {
      showToast('Исходный чат не найден');
      return;
    }
    const projectName = input.projectName.trim() || sourceChat.title;
    const rootPath = input.rootPath.trim();
    const seed = buildProjectSeedFromChat(sourceChat, {
      projectName,
      includeMessages: input.includeMessages,
      includeSystemPrompt: input.includeSystemPrompt,
    });
    const resolvedPolicy: AgentPolicy = input.initialPolicy || 'plan';

    if (isTauriRuntime()) {
      void (async () => {
        try {
          const created = await invokeBackend<RustProjectEntry>('add_project', {
            name: projectName,
            rootPath,
            gitDirOverride: null,
            remoteRepo: null,
            initialPolicy: resolvedPolicy,
            crossAccess: null,
          });
          if (!created) throw new Error('Backend не вернул проект');
          if (seed.description) {
            await invokeBackend('update_project', {
              projectId: created.id,
              name: projectName,
              description: seed.description,
              rootPath,
              gitDirOverride: null,
              remoteRepo: null,
              policy: resolvedPolicy,
            }).catch(() => {});
          }
          if (seed.initialMessages.length > 0) {
            if (seed.referencedMediaKeys.length > 0) {
              await copyScopeMediaCache({
                fromScopeType: 'chat',
                fromScopeId: sourceChat.id,
                toScopeType: 'agent',
                toScopeId: created.id,
                cacheKeys: seed.referencedMediaKeys,
                settings: settingsRef.current,
              }).catch(() => {});
            }
            await invokeBackend('save_project_messages', {
              projectId: created.id,
              messages: mapUiMessagesToRust(seed.initialMessages),
            }).catch(() => {});
          }
          const nextProj: ProjectSession = {
            ...mapRustProjectToUi(created),
            description: seed.description || created.description || undefined,
            policy: resolvedPolicy,
            messages: seed.initialMessages,
            watchConfig: createDefaultWatchConfig(),
            watchState: createDefaultWatchState(),
          };
          setProjects((prev) => [nextProj, ...prev.filter((p) => p.id !== nextProj.id)]);
          setActiveProjectId(nextProj.id);
          setMode('agent');
          showToast(
            `Проект «${nextProj.name}» создан из чата${
              seed.initialMessages.length > 0 ? ` (${seed.initialMessages.length} сообщ.)` : ''
            }`,
          );
          if (nextProj.rootPath.trim()) {
            void hydrateProjectDetails(nextProj.id);
          }
        } catch (err) {
          const msg = formatError(err, 'Не удалось создать проект из чата');
          appendLog('error', 'project::from-chat', msg);
          showToast(msg);
        }
      })();
      return;
    }

    const newProjectId = `proj-${Date.now()}`;
    const hasRoot = Boolean(rootPath);
    const nextProj: ProjectSession = {
      id: newProjectId,
      name: projectName,
      description: seed.description || undefined,
      rootPath,
      gitBranch: 'main',
      policy: resolvedPolicy,
      hasAgentsMd: false,
      agentsFilesCount: 0,
      previewRunning: false,
      previewHtml: `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0;"><h2>${projectName}</h2><p>Проект создан на основе чата «${sourceChat.title}».</p></body></html>`,
      files: hasRoot
        ? [
            {
              path: 'README.md',
              name: 'README.md',
              kind: 'file',
              language: 'markdown',
              sizeBytes: 120,
              content: `# ${projectName}\n\nПуть: ${rootPath}`,
            },
          ]
        : [],
      messages: seed.initialMessages,
      approvals: [],
      ptyLines: [
        `Проект «${projectName}» создан из чата «${sourceChat.title}» (перенесено сообщений: ${seed.initialMessages.length})`,
      ],
      watchConfig: createDefaultWatchConfig(),
      watchState: createDefaultWatchState(),
    };
    if (seed.referencedMediaKeys.length > 0) {
      void copyScopeMediaCache({
        fromScopeType: 'chat',
        fromScopeId: sourceChat.id,
        toScopeType: 'agent',
        toScopeId: newProjectId,
        cacheKeys: seed.referencedMediaKeys,
        settings: settingsRef.current,
      });
    }
    setProjects((prev) => [nextProj, ...prev]);
    setActiveProjectId(newProjectId);
    setMode('agent');
    showToast(
      `Проект «${projectName}» создан из чата${
        seed.initialMessages.length > 0 ? ` (${seed.initialMessages.length} сообщ.)` : ''
      }`,
    );
  };

  const handleChangeActiveProjectPolicy = (pol: AgentPolicy) => {
    const projectId = activeProject.id;
    const applyPolicyUpdate = (list: ProjectSession[]) =>
      list.map((p) => {
        if (p.id !== projectId) return p;
        const nextPortablePolicy =
          pol === 'watch'
            ? (p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'))
            : pol;
        const leavingPlanForExecution =
          p.policy === 'plan' && (pol === 'build' || pol === 'auto');
        const nextPlan =
          leavingPlanForExecution && p.plan
            ? unblockPlanStepsForExecution(p.plan, { activateFirstPending: true }).plan
            : p.plan;
        if (pol === 'watch') {
          return {
            ...p,
            policy: pol,
            portablePolicy: nextPortablePolicy,
            watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: true },
            watchState: { ...(p.watchState ?? createDefaultWatchState()), running: true },
          };
        }
        return {
          ...p,
          policy: pol,
          portablePolicy: nextPortablePolicy,
          plan: nextPlan,
          ...(p.policy === 'watch'
            ? {
                watchConfig: { ...(p.watchConfig ?? createDefaultWatchConfig()), enabled: false },
                watchState: { ...(p.watchState ?? createDefaultWatchState()), running: false },
              }
            : {}),
        };
      });
    projectsRef.current = applyPolicyUpdate(projectsRef.current);
    setProjects((prev) => applyPolicyUpdate(prev));
    if (pol === 'build' || pol === 'auto') {
      setPlanModeSwitchByProject((prev) => ({ ...prev, [projectId]: null }));
    }
    persistProjectPolicyToDisk(projectId, pol);
    showToast(`Режим проекта «${activeProject.name}»: ${pol}`);
    if (pol === 'watch') {
      void runWatchCheckForProject(projectId, true);
    }
  };

  const effectivePlanModeSwitchPrompt = useMemo<PlanModeSwitchPrompt | null>(() => {
    if (mode !== 'agent' || activeProject.policy !== 'plan' || !activeProject.plan) return null;
    if (isCurrentScopeBusy) return null;
    const explicit = planModeSwitchByProject[activeProject.id];
    const progress = summarizePlanProgress(activeProject.plan);
    const openCount = Math.max(0, progress.total - progress.done - progress.skipped);
    if (openCount === 0) return null;
    const candidate: PlanModeSwitchPrompt | null =
      explicit ??
      (progress.blocked > 0
        ? {
            projectId: activeProject.id,
            planId: activeProject.plan.id,
            planTitle: activeProject.plan.title,
            openCount,
            blockedCount: progress.blocked,
            reason:
              'В плане есть шаги, требующие правок файлов или запуска команд (доступно в Build или Auto).',
          }
        : null);
    if (!candidate) return null;
    const dismissKey = `${candidate.planId}:${candidate.blockedCount}:${candidate.openCount}`;
    if (dismissedPlanSwitchKeys[activeProject.id] === dismissKey) return null;
    return candidate;
  }, [
    mode,
    activeProject.id,
    activeProject.policy,
    activeProject.plan,
    isCurrentScopeBusy,
    planModeSwitchByProject,
    dismissedPlanSwitchKeys,
  ]);

  const handleDismissPlanModeSwitchPrompt = () => {
    if (!effectivePlanModeSwitchPrompt) return;
    const dismissKey = `${effectivePlanModeSwitchPrompt.planId}:${effectivePlanModeSwitchPrompt.blockedCount}:${effectivePlanModeSwitchPrompt.openCount}`;
    setDismissedPlanSwitchKeys((prev) => ({ ...prev, [activeProject.id]: dismissKey }));
    setPlanModeSwitchByProject((prev) => ({ ...prev, [activeProject.id]: null }));
  };

  const currentMessages = mode === 'chat' ? activeChat.messages : activeProject.messages;
  const currentScopeQueuePosition =
    queuePositionByScope[getScopeRunKey(mode, currentScopeId)] ?? 0;

  const scopeAnalyticsControlNode = (
    <ScopeAnalyticsControl
      compact
      mode={mode}
      scopeTitle={mode === 'chat' ? activeChat.title : activeProject.name}
      contextUsage={currentScopeContextUsage}
      taskStats={currentScopeTaskStats}
      isStreaming={isCurrentScopeBusy}
      onRunCompact={() => runManualScopeCompaction()}
      compactDisabled={Boolean(currentProjectCiWatch)}
      contextLimitOverride={activeModelContextOverride ?? null}
      providerContextLength={currentProviderForStats?.contextLength ?? 32768}
      modelCapabilityContextLength={currentModelCap?.contextLength}
      activeModelLabel={selectedModel}
      onUpdateContextLimitOverride={
        currentProviderForStats && selectedModel
          ? (limit) =>
              handleUpdateModelContextOverride(
                currentProviderForStats.id,
                selectedModel,
                limit,
              )
          : undefined
      }
    />
  );

  return (
    <ContextMenuProvider
      isSearchZoneAvailable={isSearchZoneAvailable}
      onOpenSearchForZone={(zone) => triggerContextualSearch(zone)}
    >
    <>
    <div className="mwai-app-shell mwai-wallpaper-host flex mwai-vvh-shell w-full flex-col overflow-hidden text-slate-900 dark:text-slate-100 safe-area-shell">
      <TopBar
        mode={mode}
        appVersion={currentVersion}
        activeRequestCount={activeSlots.length}
        keepAwakeActive={keepAwakeActive}
        keepAwakeTitle={keepAwakeStatusInfo.tooltip}
        remoteConnectedHost={settings.remoteConnectedHost}
        remoteSyncSummary={remoteSyncState ? formatRemoteSyncSummary(remoteSyncState) : null}
        remoteSyncing={Boolean(remoteSyncState?.syncing)}
        availableUpdateVersion={updateResult?.has_update ? updateResult.latest_version : null}
        chatInfo={
          mode === 'chat'
            ? {
                title: activeChat.title,
                messageCount: activeChat.messages.length,
                hasSystemPrompt: Boolean(activeChat.systemPrompt),
              }
            : undefined
        }
        agentControls={
          mode === 'agent'
            ? {
                project: activeProject,
                sideTab: agentSideTab,
                isWideMultiColumn: canUseSplitWorkspace,
                desktopPanels: desktopPanelsFromSplit,
                panelOrder: agentPanelOrder,
                pinnedFiles,
                onResetWorkspaceLayout:
                  canUseSplitWorkspace && countTreeLeaves(workspaceSplitTree) > 1
                    ? handleResetWorkspaceLayout
                    : undefined,
                onChangePolicy: handleChangeActiveProjectPolicy,
                onChangeSideTab: handleChangeAgentSideTab,
                onToggleDesktopPanel: handleToggleDesktopPanel,
                onReorderPanel: (fromKey, toKey) => {
                  setAgentPanelOrder((prev) => reorderAgentPanelOrder(prev, fromKey, toKey));
                },
                onTogglePinFiles: () => setPinnedFiles((v) => !v),
                onToggleWatchRunning: () => handleToggleWatchRunning(activeProject.id),
                onRunWatchCheckNow: () => {
                  void runWatchCheckForProject(activeProject.id, true);
                },
                onOpenWatchDigest: () => {
                  void handleOpenWatchDigest(activeProject);
                },
                onOpenWatchSettings: () => {
                  setEditingProjectSection('watch');
                  setEditingProject(activeProject);
                },
                onCheckCiWatchNow: () => {
                  void pollCiWatchForProject(activeProject.id, true);
                },
                onWatchInlineChange: setWatchInlineInTopBar,
                onPlanInlineChange: setPlanInlineInTopBar,
                feedVisible: collectTreePanels(workspaceSplitTree).includes('feed'),
                onToggleFeedPane: handleToggleFeedPane,
              }
            : undefined
        }
        searchActive={
          activeSearchZone === 'sidebar'
            ? sidebarSearchOpen
            : activeSearchZone === 'files'
              ? fileTreeSearchOpen
              : activeSearchZone === 'terminal'
                ? terminalSearchOpen
                : activeSearchZone === 'preview'
                  ? previewSearchOpen
                  : findOpen
        }
        searchTitle={getSearchZoneLabel(activeSearchZone, isDesktopPlatform(settings.platform))}
        drawerOpen={topbarDrawerOpen}
        onDrawerOpenChange={setTopbarDrawerOpen}
        showSidebarToggleOnDesktop={!sidebarPinned}
        {...(() => {
          const summary = summarizeAllUnreadScopes(
            unreadByScope,
            chats.map((c) => c.id),
            projects.map((p) => p.id),
          );
          return {
            sidebarUnreadCount: summary.unreadScopes,
            sidebarUnreadHasError: summary.hasError,
          };
        })()}
        onTriggerSearch={() => triggerContextualSearch()}
        onChangeMode={setMode}
        onToggleSidebar={() => setSidebarMobileOpen((v) => !v)}
        onOpenSettings={() => {
          setSettingsSection('hub');
          setSettingsOpen(true);
        }}
        onOpenUpdates={() => {
          setSettingsSection('updates_logs');
          setSettingsOpen(true);
        }}
        syncConfigMeta={activeSyncConfigMeta}
        onOpenVersionHistory={() => {
          setReleaseNotesMode('full_history');
          setReleaseNotesOpen(true);
          if (releaseHistory.length <= 1) {
            void loadReleaseHistory();
          }
        }}
        onOpenSyncHistory={() => {
          setSyncHistoryOpen(true);
          const syncPath = (settings.settingsSyncFilePath ?? '').trim();
          if (syncPath) void handleRefreshSyncBackups(syncPath);
        }}
        onSyncRemote={() => {
          void handleSyncRemoteWorkspace();
        }}
        onDisconnectRemote={handleDisconnectRemoteHost}
      />

      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <Sidebar
          openMobile={sidebarMobileOpen}
          mode={mode}
          onChangeMode={setMode}
          chatsFolder={settings.chatsFolder}
          chats={chats}
          activeChatId={activeChat.id}
          projects={projects}
          activeProjectId={activeProject.id}
          activeSlots={activeSlots}
          unreadByScope={unreadByScope}
          lastReplyAtByScope={lastReplyAtByScope}
          keepAwakeActive={keepAwakeActive}
          widthPx={isVerticalLayout ? undefined : columnWidths.sidebar}
          searchOpen={sidebarSearchOpen}
          onSearchOpenChange={setSidebarSearchOpen}
          searchFocusNonce={sidebarSearchFocusNonce}
          pinned={sidebarPinned}
          onTogglePin={() => {
            setSidebarPinned((prev) => {
              const next = !prev;
              try {
                window.localStorage.setItem('mwai_sidebar_pinned_v1', next ? '1' : '0');
              } catch {
                // ignore storage errors
              }
              return next;
            });
            setSidebarMobileOpen(false);
          }}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          onSelectChat={(chatId) => {
            setActiveChatId(chatId);
            setMode('chat');
            clearScopeUnreadState('chat', chatId);
          }}
          onCreateChat={handleCreateChat}
          onEditChat={setEditingChat}
          onDeleteChat={handleDeleteChat}
          onExportChatMarkdown={handleExportChatMarkdownById}
          onSelectProject={(projectId) => {
            setActiveProjectId(projectId);
            setMode('agent');
            clearScopeUnreadState('agent', projectId);
          }}
          onCreateProject={() => setProjectPickerOpen(true)}
          onOpenProjectFolderInExplorer={(proj) => handleOpenPathInSystem(proj.rootPath)}
          onConfigureProject={(proj) => {
            setEditingProjectSection('general');
            setEditingProject(proj);
          }}
          onRefreshProject={(projectId) => {
            const target = projects.find((p) => p.id === projectId);
            void hydrateProjectDetails(projectId);
            showToast(`Обновлены файлы и Git для «${target?.name || projectId}»`);
          }}
          onDeleteProject={handleDeleteProject}
          onStopRequest={stopRequest}
        />

        {sidebarPinned && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Изменить ширину боковой панели"
          data-testid="resize-handle-sidebar"
          onPointerDown={(e) => startColumnResize('sidebar', e)}
          onDoubleClick={() =>
            setColumnWidths((prev) =>
              clampDesktopColumnWidths(
                { ...prev, sidebar: DEFAULT_DESKTOP_COLUMN_WIDTHS.sidebar },
                window.innerWidth,
              ),
            )
          }
          title="Потяните для изменения ширины (двойной клик — сброс)"
          className="group relative z-20 hidden lg:flex w-2.5 -mx-0.5 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-transparent transition-colors hover:bg-sky-500/20 active:bg-sky-500/35"
        >
          <span className="h-10 w-0.5 rounded-full bg-slate-400/0 transition-colors group-hover:bg-sky-500/80 group-active:bg-sky-400" />
        </div>
        )}

        <main ref={mainWorkspaceRef} className="flex flex-1 flex-col min-w-0 min-h-0">
          {mode === 'agent' && (
            <AgentWorkspaceBar
              bannersOnly
              hideWatchBannerWhenInTopBar={watchInlineInTopBar}
              hidePlanBannerWhenInTopBar={planInlineInTopBar}
              project={activeProject}
              sideTab={agentSideTab}
              isWideMultiColumn={canUseSplitWorkspace}
              desktopPanels={desktopPanelsFromSplit}
              panelOrder={agentPanelOrder}
              pinnedFiles={pinnedFiles}
              onResetWorkspaceLayout={
                canUseSplitWorkspace && countTreeLeaves(workspaceSplitTree) > 1
                  ? handleResetWorkspaceLayout
                  : undefined
              }
              onChangePolicy={handleChangeActiveProjectPolicy}
              onChangeSideTab={handleChangeAgentSideTab}
              onToggleDesktopPanel={handleToggleDesktopPanel}
              onReorderPanel={(fromKey, toKey) => {
                setAgentPanelOrder((prev) => reorderAgentPanelOrder(prev, fromKey, toKey));
              }}
              onTogglePinFiles={() => setPinnedFiles((v) => !v)}
              onResolveApproval={handleResolveApproval}
              onSwitchProjectPrompt={() => setProjectPickerOpen(true)}
              onOpenProjectSettings={() => {
                setEditingProjectSection('general');
                setEditingProject(activeProject);
              }}
              onOpenSearch={() => setFindOpen((v) => !v)}
              onToggleWatchRunning={() => handleToggleWatchRunning(activeProject.id)}
              onRunWatchCheckNow={() => {
                void runWatchCheckForProject(activeProject.id, true);
              }}
              onUpdateWatchInterval={(sec) => handleUpdateWatchInterval(activeProject.id, sec)}
              onOpenWatchDigest={() => {
                void handleOpenWatchDigest(activeProject);
              }}
              onOpenWatchSettings={() => {
                setEditingProjectSection('watch');
                setEditingProject(activeProject);
              }}
              onCheckCiWatchNow={() => {
                void pollCiWatchForProject(activeProject.id, true);
              }}
              onCancelCiWatch={() => cancelCiWatchForProject(activeProject.id)}
              onOpenExternalUrl={(url) => {
                void handleOpenExternalUrl(url);
              }}
            />
          )}

          <div className="relative flex flex-1 flex-col xl:flex-row min-h-0 min-w-0 overflow-hidden">
            {mode === 'agent' && canUseSplitWorkspace ? (
              <WorkspaceSplitView
                tree={workspaceSplitTree}
                onSplitPane={handleSplitWorkspacePane}
                onClosePane={handleCloseWorkspacePane}
                onChangePanePanel={handleChangeWorkspacePanePanel}
                onUpdateRatio={handleUpdateWorkspaceSplitRatio}
                onResizeStateChange={setIsResizingColumn}
                renderPane={({
                  leaf,
                  canSplitHorizontal,
                  canSplitVertical,
                  onSplit,
                  onClose,
                  onChangePanel,
                }) => {
                  if (leaf.panel === 'feed') {
                    return (
                      <div className="flex flex-1 flex-col min-h-0 min-w-0">
                        <FeedPaneHeaderBar
                          projectName={activeProject.name}
                          canSplitHorizontal={canSplitHorizontal}
                          canSplitVertical={canSplitVertical}
                          canClose={countTreeLeaves(workspaceSplitTree) > 1}
                          showReset={countTreeLeaves(workspaceSplitTree) > 1}
                          tierLabel={getWorkspaceWidthTierLabel(activeWorkspaceTier)}
                          analyticsSlot={scopeAnalyticsControlNode}
                          onSplitHorizontal={() => onSplit('horizontal')}
                          onSplitVertical={() => onSplit('vertical')}
                          onClose={onClose}
                          onChangePanel={onChangePanel}
                          onResetLayout={handleResetWorkspaceLayout}
                        />
                        <MessageFeed
                          scopeKey={buildFeedScopeKey(mode, activeProject.id)}
                          messages={mergeArchivedWithActiveMessages(
                            archivedMessagesByScope[archiveScopeKey(mode, activeProject.id)] ?? [],
                            currentMessages,
                          )}
                          archivedCount={
                            archivedCountByScope[archiveScopeKey(mode, activeProject.id)] ?? 0
                          }
                          loadingArchive={
                            loadingArchiveScope === archiveScopeKey(mode, activeProject.id)
                          }
                          onLoadOlderArchive={() => handleLoadOlderArchive(mode, activeProject.id)}
                          isChatMode={false}
                          isStreaming={isCurrentScopeBusy}
                          activePlan={activeProject.plan ?? null}
                          activeRequestStartedAt={
                            currentScopeSlot?.startedAt ??
                            taskStartedAtRef.current[getScopeRunKey(mode, currentScopeId)] ??
                            null
                          }
                          busyLabel={currentScopeBusyLabel}
                          queuePosition={currentScopeQueuePosition}
                          projectPolicy={activeProject.policy}
                          onOpenPlanQuestionnaire={handleOpenPlanQuestionnaire}
                          onStartPlanExecution={handleStartPlanExecution}
                          autonomousCountdown={autonomousCountdownByProject[activeProject.id] ?? null}
                          onCancelAutonomousCountdown={() =>
                            stopScopeExecution('agent', activeProject.id)
                          }
                          onContinueAutonomousNow={() =>
                            launchAutonomousPlanContinuationRef.current(activeProject.id)
                          }
                          planModeSwitchPrompt={effectivePlanModeSwitchPrompt}
                          onSwitchPlanModeAndExecute={handleSwitchPlanModeAndExecute}
                          onDismissPlanModeSwitchPrompt={handleDismissPlanModeSwitchPrompt}
                          emptyTitle={`Проект «${activeProject.name}» готов к задачам`}
                          emptyDescription="Выберите политику Auto / Plan / Build / Watch и поставьте задачу. Вы можете переключаться в чаты или другие проекты прямо во время работы агента."
                          onToggleContext={handleToggleContext}
                          onDeleteMessage={handleDeleteMessage}
                          onContinueFromInterrupt={handleContinueFromInterrupt}
                          canContinueAgentTask={Boolean(agentLimitReachedByProject[activeProject.id])}
                          agentPauseReason={agentPauseReasonByProject[activeProject.id]}
                          onContinueAgentTask={handleContinueAgentTask}
                          findOpen={findOpen}
                          findFocusNonce={feedFindFocusNonce}
                          scrollToBottomNonce={feedScrollToBottomNonce}
                          onFindOpenChange={setFindOpen}
                          platform={settings.platform}
                          onOpenExternalUrl={(url) => {
                            void handleOpenExternalUrl(url);
                          }}
                          onOpenAttachment={(att) => {
                            void handleOpenAttachment(att, 'agent', activeProject.id);
                          }}
                          onSaveAttachment={(att) => {
                            void handleSaveAttachmentAs(att, 'agent', activeProject.id);
                          }}
                          onRevealAttachment={(att) => {
                            void handleRevealAttachment(att, 'agent', activeProject.id);
                          }}
                          onCopyAttachmentPath={(att) => {
                            void handleCopyAttachmentPath(att, 'agent', activeProject.id);
                          }}
                          onToggleAttachmentOriginalEdit={(att) => {
                            void handleToggleAttachmentOriginalEdit(att, 'agent', activeProject.id);
                          }}
                          onInspectAttachmentDiff={(att) => {
                            setDiffModalState({
                              attachment: att,
                              scopeType: 'agent',
                              scopeId: activeProject.id,
                            });
                          }}
                          onRevertAttachmentOriginal={(att) => {
                            void handleRevertAttachmentOriginal(att, 'agent', activeProject.id);
                          }}
                          onConvertAttachmentToPdf={(att) => {
                            void handleConvertAttachmentToPdf(att, 'agent', activeProject.id);
                          }}
                          onReplaceSource={(filename, code) => {
                            if (isTauriRuntime()) {
                              void (async () => {
                                try {
                                  await invokeBackend('write_project_file', {
                                    projectId: activeProject.id,
                                    relativePath: filename,
                                    content: code,
                                  });
                                  void hydrateProjectDetails(activeProject.id);
                                  appendLog(
                                    'info',
                                    'chat::replace',
                                    `Записан файл ${filename} в проекте ${activeProject.name}`,
                                  );
                                  showToast(`Файл «${filename}» записан на диск`);
                                } catch (err) {
                                  const msg = formatError(err, `Не удалось записать ${filename}`);
                                  appendLog('error', 'chat::replace', msg);
                                  showToast(msg);
                                }
                              })();
                              return;
                            }
                            appendLog('info', 'chat::replace', `Применён код в файл ${filename}`);
                            showToast(`Файл «${filename}» обновлён из блока кода (превью)`);
                          }}
                        />
                        <Composer
                          mode={mode}
                          modeLabel="Агент"
                          agentPolicy={activeProject.policy}
                          onChangeAgentPolicy={handleChangeActiveProjectPolicy}
                          remoteWatchDevices={activeProject.remoteWatchDevices}
                          watchIntervalSec={activeProject.watchConfig?.intervalSec}
                          platform={settings.platform}
                          sendShortcut={settings.sendShortcut ?? 'enter'}
                          providers={providers}
                          selectedProviderId={selectedProviderId}
                          selectedModel={selectedModel}
                          reasoningEffort={reasoningEffort}
                          activeSlots={activeSlots}
                          isCurrentScopeStreaming={isCurrentScopeTaskActive}
                          busyLabel={currentScopeBusyLabel}
                          interruptNotice={currentScopeInterruptNotice}
                          queuedCount={0}
                          queuePosition={currentScopeQueuePosition}
                          webSearchEnabled={settings.webSearchEnabled}
                          chatProjectContextEnabled={chatProjectContextEnabled}
                          chatLinkedProjectId={chatLinkedProjectId || activeProject.id}
                          projects={projects}
                          onToggleChatProjectContext={() => {
                            setChatProjectContextEnabled((prev) => {
                              const next = !prev;
                              if (next && !chatLinkedProjectId) {
                                setChatLinkedProjectId(activeProject.id);
                              }
                              showToast(
                                next
                                  ? `Контекст проекта «${
                                      projects.find(
                                        (p) => p.id === (chatLinkedProjectId || activeProject.id),
                                      )?.name || activeProject.name
                                    }» подключён к чату`
                                  : 'Контекст проекта отключён — чат работает автономно',
                              );
                              return next;
                            });
                          }}
                          onSelectChatLinkedProject={(pid) => {
                            setChatLinkedProjectId(pid);
                            const target = projects.find((p) => p.id === pid);
                            if (target) {
                              showToast(`К чату подключён проект «${target.name}»`);
                            }
                          }}
                          slashCommands={slashCommands}
                          capabilityCache={capabilityCache}
                          modelModalityOverrides={settings.modelModalityOverrides}
                          defaultSttModel={defaultSttModel}
                          localWhisperConfig={localWhisperConfig}
                          onTranscribeAudio={handleTranscribeAudio}
                          defaultOcrModel={defaultOcrModel}
                          localOcrConfig={localOcrConfig}
                          onOcrImage={handleOcrImage}
                          favoriteModelKeys={favoriteModelKeys}
                          recentModels={recentModels}
                          onSelectProviderModel={handleSelectProviderModel}
                          onToggleFavoriteModel={handleToggleFavoriteModel}
                          onRefreshProviderModels={async (pid, options) => {
                            try {
                              const msg = await handleRefreshProviderModels(
                                pid,
                                undefined,
                                undefined,
                                options,
                              );
                              showToast(msg);
                            } catch (err) {
                              showToast(formatError(err, 'Не удалось обновить модели'));
                            }
                          }}
                          onSelectEffort={setReasoningEffort}
                          onToggleWebSearch={() =>
                            setSettings((prev) => ({
                              ...prev,
                              webSearchEnabled: !prev.webSearchEnabled,
                            }))
                          }
                          onSend={handleSendMessage}
                          onStopCurrentScope={() => stopScopeExecution(mode, currentScopeId)}
                          insertMention={composerMention}
                        />
                      </div>
                    );
                  }

                  return (
                    <AgentSidePanel
                      key={`${activeProject.id}-${leaf.id}`}
                      project={activeProjectForPanels}
                      tab={leaf.panel}
                      isOverlay={false}
                      fillContainer
                      onSplitPane={(dir) => onSplit(dir)}
                      canSplitHorizontal={canSplitHorizontal}
                      canSplitVertical={canSplitVertical}
                      onChangePanePanel={(nextPanel) => onChangePanel(nextPanel)}
                      filesLayoutMode={filesPanelLayoutMode}
                      onChangeFilesLayoutMode={setFilesPanelLayoutMode}
                      filesSplitRatio={filesPanelSplitRatio}
                      onChangeFilesSplitRatio={setFilesPanelSplitRatio}
                      filesDisplayPrefs={resolvePaneDisplayPrefs(paneDisplayPrefs, 'files')}
                      terminalDisplayPrefs={resolvePaneDisplayPrefs(paneDisplayPrefs, 'terminal')}
                      onUpdatePaneDisplayPrefs={handleUpdatePaneDisplayPrefs}
                      fileTreeSearchOpen={fileTreeSearchOpen}
                      onFileTreeSearchOpenChange={setFileTreeSearchOpen}
                      fileTreeSearchFocusNonce={fileTreeSearchFocusNonce}
                      terminalSearchOpen={terminalSearchOpen}
                      onTerminalSearchOpenChange={setTerminalSearchOpen}
                      terminalSearchFocusNonce={terminalSearchFocusNonce}
                      previewSearchOpen={previewSearchOpen}
                      onPreviewSearchOpenChange={setPreviewSearchOpen}
                      previewSearchFocusNonce={previewSearchFocusNonce}
                      showGitignoredFiles={Boolean(settings.showGitignoredFiles)}
                      onToggleShowGitignoredFiles={() =>
                        setSettings((prev) => ({
                          ...prev,
                          showGitignoredFiles: !prev.showGitignoredFiles,
                        }))
                      }
                      gitFileFilter={gitFileFilter}
                      onChangeGitFileFilter={setGitFileFilter}
                      onOpenFileGitHistory={handleOpenFileGitHistory}
                      onLoadGitHistory={isTauriRuntime() ? handleLoadGitHistory : undefined}
                      onLoadGitCommitDiff={isTauriRuntime() ? handleLoadGitCommitDiff : undefined}
                      gitSearchOpen={gitSearchOpen}
                      onGitSearchOpenChange={setGitSearchOpen}
                      gitSearchFocusNonce={gitSearchFocusNonce}
                      filesPaneVisible={collectTreePanels(workspaceSplitTree).includes('files')}
                      externalFilePreviewRequest={externalFilePreviewRequest}
                      activePreviewFile={activePreviewFile}
                      activePreviewCommitHash={activePreviewCommitHash}
                      onActivePreviewChange={(f, h) => {
                        setActivePreviewFile(f);
                        setActivePreviewCommitHash(h);
                      }}
                      onOpenDiffInFilesPreview={handleOpenDiffInFilesPreview}
                      platform={settings.platform}
                      isTauri={isTauriRuntime()}
                      isAgentRunning={isCurrentScopeBusy}
                      ptyRunning={Boolean(activePtyState?.running)}
                      ptyShellName={activePtyState?.shellName || ''}
                      slashCommands={slashCommands}
                      onAddSlashCommand={handleAddSlashCommand}
                      onDeleteSlashCommand={handleDeleteSlashCommand}
                      onClose={onClose}
                      onRunPtyCommand={handleRunPtyCommand}
                      onStartPty={handleStartPtySession}
                      onStopPty={handleStopPtySession}
                      onSendCtrlC={handleSendPtyCtrlC}
                      onClearPty={handleClearPty}
                      onReadProjectFile={isTauriRuntime() ? handleReadProjectFile : undefined}
                      onReadProjectFilePreview={
                        isTauriRuntime() ? handleReadProjectFilePreview : undefined
                      }
                      onOpenProjectPathInSystem={(rel) =>
                        handleOpenPathInSystem(joinProjectPath(activeProject.rootPath, rel))
                      }
                      onRevealProjectPathInExplorer={(rel) =>
                        handleRevealPathInFileManager(joinProjectPath(activeProject.rootPath, rel))
                      }
                      onMentionProjectPath={handleMentionProjectPath}
                      onRefreshProjectFiles={() => {
                        void hydrateProjectDetails(activeProject.id, { notifyOnError: true });
                        showToast('Дерево файлов обновлено');
                      }}
                      fileTreeClipboard={fileTreeClipboard}
                      onChangeFileTreeClipboard={setFileTreeClipboard}
                      pendingManualFileOpsCount={(manualFileOpsByProject[activeProject.id] ?? []).length}
                      pendingManualFileOpsSummary={formatManualFileOpsContext(
                        manualFileOpsByProject[activeProject.id] ?? [],
                      )}
                      onClearPendingManualFileOps={() => {
                        clearManualFileOps(activeProject.id);
                        showToast('Список ручных изменений очищен');
                      }}
                      onCreateProjectFile={(rel, content) =>
                        handleCreateProjectFile(activeProject.id, rel, content)
                      }
                      onCreateProjectDir={(rel) => handleCreateProjectDir(activeProject.id, rel)}
                      onRenameProjectEntry={(from, to) =>
                        handleRenameProjectEntry(activeProject.id, from, to)
                      }
                      onDeleteProjectEntry={(rel, kind) =>
                        handleDeleteProjectEntry(activeProject.id, rel, kind)
                      }
                      onPasteProjectEntry={(targetDir, clip) =>
                        handlePasteProjectEntry(activeProject.id, targetDir, clip)
                      }
                      onAddPlanComment={handleAddPlanComment}
                      onUpdatePlanStepStatus={handleUpdatePlanStepStatus}
                      onUpdatePlanSubStepStatus={handleUpdatePlanSubStepStatus}
                      onSplitPlanStep={handleSplitPlanStep}
                      onRemovePlanStep={handleRemovePlanStep}
                      onSubmitPlanQuestionnaire={handleSubmitPlanQuestionnaire}
                      focusPlanQuestionnaireNonce={focusPlanQuestionnaireNonce}
                      onCreateManualPlan={handleCreateManualPlan}
                      onClearPlan={handleClearPlan}
                      onRestoreHistoryPlan={handleRestoreHistoryPlan}
                      onDeleteHistoryPlan={handleDeleteHistoryPlan}
                      onClearPlanHistory={handleClearPlanHistory}
                      autonomousPlanExecution={Boolean(settings.autonomousPlanExecution)}
                      autonomousPlanDelaySec={settings.autonomousPlanDelaySec ?? 60}
                      onToggleAutonomousPlanExecution={handleToggleAutonomousPlanExecution}
                      onTogglePreviewServer={(start) => {
                        void handleTogglePreviewServer(start);
                      }}
                      onGenerateHtmlDemo={handleGenerateHtmlDemo}
                      onMigrateExternalHtmlDemo={handleMigrateExternalHtmlDemo}
                      onOpenExternalUrl={(url) => {
                        void handleOpenExternalUrl(url);
                      }}
                      sandboxStatus={sandboxStatusByProject[activeProject.id] ?? null}
                      sandboxProbe={sandboxProbe}
                      sandboxBusy={Boolean(sandboxBusyByProject[activeProject.id])}
                      onStartSandbox={() => {
                        void handleStartSandbox(activeProject.id);
                      }}
                      onStopSandbox={() => {
                        void handleStopSandbox(activeProject.id);
                      }}
                      onOpenSandboxSettings={() => {
                        setEditingProjectSection('sandbox');
                        setEditingProject(activeProject);
                        void handleProbeSandbox();
                      }}
                    />
                  );
                }}
              />
            ) : (
              <>
                <div className="flex flex-1 flex-col min-h-0 min-w-0">
                  <div
                    data-testid="active-feed-header"
                    className="@container flex h-8 min-h-8 shrink-0 items-center justify-between gap-2 border-b mwai-chrome px-3 text-[0.71875rem]"
                  >
                    <span className="min-w-0 truncate font-semibold text-slate-700 dark:text-slate-200">
                      {mode === 'chat'
                        ? `Диалог · ${activeChat.title}`
                        : `Диалог · ${activeProject.name}`}
                    </span>
                    <div data-testid="feed-header-analytics" className="shrink-0">
                      {scopeAnalyticsControlNode}
                    </div>
                  </div>
                  <MessageFeed
                    scopeKey={buildFeedScopeKey(
                      mode,
                      mode === 'chat' ? activeChat.id : activeProject.id,
                    )}
                    messages={mergeArchivedWithActiveMessages(
                      archivedMessagesByScope[archiveScopeKey(mode, currentScopeId)] ?? [],
                      currentMessages,
                    )}
                    archivedCount={archivedCountByScope[archiveScopeKey(mode, currentScopeId)] ?? 0}
                    loadingArchive={loadingArchiveScope === archiveScopeKey(mode, currentScopeId)}
                    onLoadOlderArchive={() => handleLoadOlderArchive(mode, currentScopeId)}
                    isChatMode={mode === 'chat'}
                    isStreaming={isCurrentScopeBusy}
                    activePlan={mode === 'agent' ? activeProject.plan ?? null : null}
                    activeRequestStartedAt={
                      currentScopeSlot?.startedAt ??
                      taskStartedAtRef.current[getScopeRunKey(mode, currentScopeId)] ??
                      null
                    }
                    busyLabel={currentScopeBusyLabel}
                    queuePosition={currentScopeQueuePosition}
                    projectPolicy={mode === 'agent' ? activeProject.policy : undefined}
                    onOpenPlanQuestionnaire={
                      mode === 'agent' ? handleOpenPlanQuestionnaire : undefined
                    }
                    onStartPlanExecution={mode === 'agent' ? handleStartPlanExecution : undefined}
                    autonomousCountdown={
                      mode === 'agent'
                        ? autonomousCountdownByProject[activeProject.id] ?? null
                        : null
                    }
                    onCancelAutonomousCountdown={
                      mode === 'agent'
                        ? () => stopScopeExecution('agent', activeProject.id)
                        : undefined
                    }
                    onContinueAutonomousNow={
                      mode === 'agent'
                        ? () => launchAutonomousPlanContinuationRef.current(activeProject.id)
                        : undefined
                    }
                    planModeSwitchPrompt={effectivePlanModeSwitchPrompt}
                    onSwitchPlanModeAndExecute={
                      mode === 'agent' ? handleSwitchPlanModeAndExecute : undefined
                    }
                    onDismissPlanModeSwitchPrompt={
                      mode === 'agent' ? handleDismissPlanModeSwitchPrompt : undefined
                    }
                    emptyTitle={
                      mode === 'chat'
                        ? 'Новый чистый диалог'
                        : `Проект «${activeProject.name}» готов к задачам`
                    }
                    emptyDescription={
                      mode === 'chat'
                        ? 'Общайтесь напрямую с LLM без агентных промптов. История чата сохраняется отдельно в фиксированной папке.'
                        : 'Выберите политику Auto / Plan / Build / Watch и поставьте задачу. Вы можете переключаться в чаты или другие проекты прямо во время работы агента.'
                    }
                    onToggleContext={handleToggleContext}
                    onDeleteMessage={handleDeleteMessage}
                    onContinueFromInterrupt={handleContinueFromInterrupt}
                    canContinueAgentTask={
                      mode === 'agent' && Boolean(agentLimitReachedByProject[activeProject.id])
                    }
                    agentPauseReason={agentPauseReasonByProject[activeProject.id]}
                    onContinueAgentTask={handleContinueAgentTask}
                    findOpen={findOpen}
                    findFocusNonce={feedFindFocusNonce}
                    scrollToBottomNonce={feedScrollToBottomNonce}
                    onFindOpenChange={setFindOpen}
                    platform={settings.platform}
                    onOpenExternalUrl={(url) => {
                      void handleOpenExternalUrl(url);
                    }}
                    onOpenAttachment={(att) => {
                      void handleOpenAttachment(att, mode, currentScopeId);
                    }}
                    onSaveAttachment={(att) => {
                      void handleSaveAttachmentAs(att, mode, currentScopeId);
                    }}
                    onRevealAttachment={(att) => {
                      void handleRevealAttachment(att, mode, currentScopeId);
                    }}
                    onCopyAttachmentPath={(att) => {
                      void handleCopyAttachmentPath(att, mode, currentScopeId);
                    }}
                    onToggleAttachmentOriginalEdit={(att) => {
                      void handleToggleAttachmentOriginalEdit(att, mode, currentScopeId);
                    }}
                    onInspectAttachmentDiff={(att) => {
                      setDiffModalState({
                        attachment: att,
                        scopeType: mode,
                        scopeId: currentScopeId,
                      });
                    }}
                    onRevertAttachmentOriginal={(att) => {
                      void handleRevertAttachmentOriginal(att, mode, currentScopeId);
                    }}
                    onConvertAttachmentToPdf={(att) => {
                      void handleConvertAttachmentToPdf(att, mode, currentScopeId);
                    }}
                    onReplaceSource={(filename, code) => {
                      if (isTauriRuntime()) {
                        void (async () => {
                          try {
                            await invokeBackend('write_project_file', {
                              projectId: activeProject.id,
                              relativePath: filename,
                              content: code,
                            });
                            void hydrateProjectDetails(activeProject.id);
                            appendLog(
                              'info',
                              'chat::replace',
                              `Записан файл ${filename} в проекте ${activeProject.name}`,
                            );
                            showToast(`Файл «${filename}» записан на диск`);
                          } catch (err) {
                            const msg = formatError(err, `Не удалось записать ${filename}`);
                            appendLog('error', 'chat::replace', msg);
                            showToast(msg);
                          }
                        })();
                        return;
                      }
                      appendLog('info', 'chat::replace', `Применён код в файл ${filename}`);
                      showToast(`Файл «${filename}» обновлён из блока кода (превью)`);
                    }}
                  />

                  <Composer
                    mode={mode}
                    modeLabel={mode === 'chat' ? 'Чат' : 'Агент'}
                    agentPolicy={mode === 'agent' ? activeProject.policy : undefined}
                    onChangeAgentPolicy={
                      mode === 'agent' ? handleChangeActiveProjectPolicy : undefined
                    }
                    remoteWatchDevices={
                      mode === 'agent' ? activeProject.remoteWatchDevices : undefined
                    }
                    watchIntervalSec={
                      mode === 'agent' ? activeProject.watchConfig?.intervalSec : undefined
                    }
                    platform={settings.platform}
                    sendShortcut={settings.sendShortcut ?? 'enter'}
                    providers={providers}
                    selectedProviderId={selectedProviderId}
                    selectedModel={selectedModel}
                    reasoningEffort={reasoningEffort}
                    activeSlots={activeSlots}
                    isCurrentScopeStreaming={isCurrentScopeTaskActive}
                    busyLabel={currentScopeBusyLabel}
                    interruptNotice={currentScopeInterruptNotice}
                    queuedCount={0}
                    queuePosition={currentScopeQueuePosition}
                    webSearchEnabled={settings.webSearchEnabled}
                    chatProjectContextEnabled={chatProjectContextEnabled}
                    chatLinkedProjectId={chatLinkedProjectId || activeProject.id}
                    projects={projects}
                    onToggleChatProjectContext={() => {
                      setChatProjectContextEnabled((prev) => {
                        const next = !prev;
                        if (next && !chatLinkedProjectId) {
                          setChatLinkedProjectId(activeProject.id);
                        }
                        showToast(
                          next
                            ? `Контекст проекта «${
                                projects.find(
                                  (p) => p.id === (chatLinkedProjectId || activeProject.id),
                                )?.name || activeProject.name
                              }» подключён к чату`
                            : 'Контекст проекта отключён — чат работает автономно',
                        );
                        return next;
                      });
                    }}
                    onSelectChatLinkedProject={(pid) => {
                      setChatLinkedProjectId(pid);
                      const target = projects.find((p) => p.id === pid);
                      if (target) {
                        showToast(`К чату подключён проект «${target.name}»`);
                      }
                    }}
                    slashCommands={slashCommands}
                    capabilityCache={capabilityCache}
                    modelModalityOverrides={settings.modelModalityOverrides}
                    defaultSttModel={defaultSttModel}
                    localWhisperConfig={localWhisperConfig}
                    onTranscribeAudio={handleTranscribeAudio}
                    defaultOcrModel={defaultOcrModel}
                    localOcrConfig={localOcrConfig}
                    onOcrImage={handleOcrImage}
                    favoriteModelKeys={favoriteModelKeys}
                    recentModels={recentModels}
                    onSelectProviderModel={handleSelectProviderModel}
                    onToggleFavoriteModel={handleToggleFavoriteModel}
                    onRefreshProviderModels={async (pid, options) => {
                      try {
                        const msg = await handleRefreshProviderModels(
                          pid,
                          undefined,
                          undefined,
                          options,
                        );
                        showToast(msg);
                      } catch (err) {
                        showToast(formatError(err, 'Не удалось обновить модели'));
                      }
                    }}
                    onSelectEffort={setReasoningEffort}
                    onToggleWebSearch={() =>
                      setSettings((prev) => ({
                        ...prev,
                        webSearchEnabled: !prev.webSearchEnabled,
                      }))
                    }
                    onSend={handleSendMessage}
                    onStopCurrentScope={() => stopScopeExecution(mode, currentScopeId)}
                    insertMention={composerMention}
                  />
                </div>

                {mode === 'agent' && !canUseSplitWorkspace && (
                  <AgentSidePanel
                    key={`${activeProject.id}-overlay`}
                    project={activeProjectForPanels}
                    tab={agentSideTab}
                    isOverlay
                    platform={settings.platform}
                    isTauri={isTauriRuntime()}
                    isAgentRunning={isCurrentScopeBusy}
                    ptyRunning={Boolean(activePtyState?.running)}
                    ptyShellName={activePtyState?.shellName || ''}
                    slashCommands={slashCommands}
                    filesLayoutMode={filesPanelLayoutMode}
                    onChangeFilesLayoutMode={setFilesPanelLayoutMode}
                    filesSplitRatio={filesPanelSplitRatio}
                    onChangeFilesSplitRatio={setFilesPanelSplitRatio}
                    filesDisplayPrefs={resolvePaneDisplayPrefs(paneDisplayPrefs, 'files')}
                    terminalDisplayPrefs={resolvePaneDisplayPrefs(paneDisplayPrefs, 'terminal')}
                    onUpdatePaneDisplayPrefs={handleUpdatePaneDisplayPrefs}
                    fileTreeSearchOpen={fileTreeSearchOpen}
                    onFileTreeSearchOpenChange={setFileTreeSearchOpen}
                    fileTreeSearchFocusNonce={fileTreeSearchFocusNonce}
                    terminalSearchOpen={terminalSearchOpen}
                    onTerminalSearchOpenChange={setTerminalSearchOpen}
                    terminalSearchFocusNonce={terminalSearchFocusNonce}
                    previewSearchOpen={previewSearchOpen}
                    onPreviewSearchOpenChange={setPreviewSearchOpen}
                    previewSearchFocusNonce={previewSearchFocusNonce}
                    showGitignoredFiles={Boolean(settings.showGitignoredFiles)}
                    onToggleShowGitignoredFiles={() =>
                      setSettings((prev) => ({
                        ...prev,
                        showGitignoredFiles: !prev.showGitignoredFiles,
                      }))
                    }
                    gitFileFilter={gitFileFilter}
                    onChangeGitFileFilter={setGitFileFilter}
                    onOpenFileGitHistory={handleOpenFileGitHistory}
                    onLoadGitHistory={isTauriRuntime() ? handleLoadGitHistory : undefined}
                    onLoadGitCommitDiff={isTauriRuntime() ? handleLoadGitCommitDiff : undefined}
                    gitSearchOpen={gitSearchOpen}
                    onGitSearchOpenChange={setGitSearchOpen}
                    gitSearchFocusNonce={gitSearchFocusNonce}
                    filesPaneVisible={false}
                    externalFilePreviewRequest={externalFilePreviewRequest}
                    activePreviewFile={activePreviewFile}
                    activePreviewCommitHash={activePreviewCommitHash}
                    onActivePreviewChange={(f, h) => {
                      setActivePreviewFile(f);
                      setActivePreviewCommitHash(h);
                    }}
                    onOpenDiffInFilesPreview={handleOpenDiffInFilesPreview}
                    onAddSlashCommand={handleAddSlashCommand}
                    onDeleteSlashCommand={handleDeleteSlashCommand}
                    onClose={() => {
                      if (agentSideTab === 'files' || agentSideTab === 'terminal') {
                        const nextPrefs = resetPaneDisplayPrefs(
                          paneDisplayPrefsRef.current,
                          agentSideTab,
                        );
                        commitPaneDisplayPrefs(nextPrefs);
                      }
                      handleChangeAgentSideTab('none');
                    }}
                    onRunPtyCommand={handleRunPtyCommand}
                    onStartPty={handleStartPtySession}
                    onStopPty={handleStopPtySession}
                    onSendCtrlC={handleSendPtyCtrlC}
                    onClearPty={handleClearPty}
                    onReadProjectFile={isTauriRuntime() ? handleReadProjectFile : undefined}
                    onReadProjectFilePreview={
                      isTauriRuntime() ? handleReadProjectFilePreview : undefined
                    }
                    onOpenProjectPathInSystem={(rel) =>
                      handleOpenPathInSystem(joinProjectPath(activeProject.rootPath, rel))
                    }
                    onRevealProjectPathInExplorer={(rel) =>
                      handleRevealPathInFileManager(joinProjectPath(activeProject.rootPath, rel))
                    }
                    onMentionProjectPath={handleMentionProjectPath}
                    onRefreshProjectFiles={() => {
                      void hydrateProjectDetails(activeProject.id, { notifyOnError: true });
                      showToast('Дерево файлов обновлено');
                    }}
                    fileTreeClipboard={fileTreeClipboard}
                    onChangeFileTreeClipboard={setFileTreeClipboard}
                    pendingManualFileOpsCount={(manualFileOpsByProject[activeProject.id] ?? []).length}
                    pendingManualFileOpsSummary={formatManualFileOpsContext(
                      manualFileOpsByProject[activeProject.id] ?? [],
                    )}
                    onClearPendingManualFileOps={() => {
                      clearManualFileOps(activeProject.id);
                      showToast('Список ручных изменений очищен');
                    }}
                    onCreateProjectFile={(rel, content) =>
                      handleCreateProjectFile(activeProject.id, rel, content)
                    }
                    onCreateProjectDir={(rel) => handleCreateProjectDir(activeProject.id, rel)}
                    onRenameProjectEntry={(from, to) =>
                      handleRenameProjectEntry(activeProject.id, from, to)
                    }
                    onDeleteProjectEntry={(rel, kind) =>
                      handleDeleteProjectEntry(activeProject.id, rel, kind)
                    }
                    onPasteProjectEntry={(targetDir, clip) =>
                      handlePasteProjectEntry(activeProject.id, targetDir, clip)
                    }
                    onAddPlanComment={handleAddPlanComment}
                    onUpdatePlanStepStatus={handleUpdatePlanStepStatus}
                    onUpdatePlanSubStepStatus={handleUpdatePlanSubStepStatus}
                    onSplitPlanStep={handleSplitPlanStep}
                    onRemovePlanStep={handleRemovePlanStep}
                    onSubmitPlanQuestionnaire={handleSubmitPlanQuestionnaire}
                    focusPlanQuestionnaireNonce={focusPlanQuestionnaireNonce}
                    onCreateManualPlan={handleCreateManualPlan}
                    onClearPlan={handleClearPlan}
                    onRestoreHistoryPlan={handleRestoreHistoryPlan}
                    onDeleteHistoryPlan={handleDeleteHistoryPlan}
                    onClearPlanHistory={handleClearPlanHistory}
                    autonomousPlanExecution={Boolean(settings.autonomousPlanExecution)}
                    autonomousPlanDelaySec={settings.autonomousPlanDelaySec ?? 60}
                    onToggleAutonomousPlanExecution={handleToggleAutonomousPlanExecution}
                    onTogglePreviewServer={(start) => {
                      void handleTogglePreviewServer(start);
                    }}
                    onGenerateHtmlDemo={handleGenerateHtmlDemo}
                    onMigrateExternalHtmlDemo={handleMigrateExternalHtmlDemo}
                    onOpenExternalUrl={(url) => {
                      void handleOpenExternalUrl(url);
                    }}
                    sandboxStatus={sandboxStatusByProject[activeProject.id] ?? null}
                    sandboxProbe={sandboxProbe}
                    sandboxBusy={Boolean(sandboxBusyByProject[activeProject.id])}
                    onStartSandbox={() => {
                      void handleStartSandbox(activeProject.id);
                    }}
                    onStopSandbox={() => {
                      void handleStopSandbox(activeProject.id);
                    }}
                    onOpenSandboxSettings={() => {
                      setEditingProjectSection('sandbox');
                      setEditingProject(activeProject);
                      void handleProbeSandbox();
                    }}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>

      {/* Modals & Drawers */}
      <ChatMetaModal
        key={editingChat?.id || 'none'}
        chat={editingChat}
        defaultProjectsDir={settings.defaultProjectsDir}
        onClose={() => setEditingChat(null)}
        onSave={handleSaveChatMeta}
        onCreateProjectFromChat={handleCreateProjectFromChat}
      />

      <MigrationModal
        open={migrationOpen}
        onClose={() => setMigrationOpen(false)}
        onImportJson={handleGodotImport}
      />

      <ProjectPickerModal
        open={projectPickerOpen}
        onClose={() => setProjectPickerOpen(false)}
        allProjects={projects}
        gitConnections={ensureGitConnections(settings)}
        onListRemoteUserRepos={handleListRemoteUserRepos}
        onCreateProject={handleCreateProject}
      />

      <ProjectSettingsModal
        project={editingProject}
        initialSection={editingProjectSection}
        allProjects={projects}
        gitConnections={ensureGitConnections(settings)}
        sandboxProbe={sandboxProbe}
        sandboxStatus={editingProject ? (sandboxStatusByProject[editingProject.id] ?? null) : null}
        sandboxBusy={editingProject ? Boolean(sandboxBusyByProject[editingProject.id]) : false}
        onProbeSandbox={() => {
          void handleProbeSandbox();
        }}
        onStartSandbox={handleStartSandbox}
        onStopSandbox={handleStopSandbox}
        onListRemoteUserRepos={handleListRemoteUserRepos}
        onClose={() => {
          setEditingProject(null);
          setEditingProjectSection('general');
        }}
        onOpenFolderInExplorer={(proj) => handleOpenPathInSystem(proj.rootPath)}
        onOpenExternalUrl={(url) => {
          void handleOpenExternalUrl(url);
        }}
        onOpenWatchDigest={(proj) => {
          void handleOpenWatchDigest(proj);
        }}
        onInspectGitSync={async ({ projectId, rootPath, gitDirOverride, fetchRemote }) => {
          if (!isTauriRuntime()) {
            const p = projectsRef.current.find((x) => x.id === projectId);
            return {
              has_git: true,
              branch: p?.gitBranch || 'main',
              upstream: 'origin/main',
              behind: 0,
              ahead: 0,
              dirty_count: 0,
              clean: true,
              last_commit: null,
              message: 'Веб-превью: проверка отставания удалённого Git выполняется в десктопном Tauri.',
              output: '',
            };
          }
          const res = await invokeBackend<RustGitSyncStatus>('inspect_project_git_sync', {
            projectId,
            rootPath: rootPath || null,
            gitDirOverride: gitDirOverride || null,
            fetchRemote: Boolean(fetchRemote),
          });
          if (!res) throw new Error('Не удалось проверить состояние Git');
          return res;
        }}
        onSyncGitPull={async ({ projectId, rootPath, gitDirOverride, mode: pullMode }) => {
          if (!isTauriRuntime()) {
            const p = projectsRef.current.find((x) => x.id === projectId);
            return {
              has_git: true,
              branch: p?.gitBranch || 'main',
              upstream: 'origin/main',
              behind: 0,
              ahead: 0,
              dirty_count: 0,
              clean: true,
              last_commit: null,
              message: 'Веб-превью: локальный git pull выполняется в десктопном приложении.',
              output: '',
            };
          }
          const res = await invokeBackend<RustGitSyncStatus>('sync_project_git_pull', {
            projectId,
            rootPath: rootPath || null,
            gitDirOverride: gitDirOverride || null,
            mode: pullMode,
          });
          if (!res) throw new Error('Не удалось обновить локальный Git');
          void hydrateProjectDetails(projectId, { notifyOnError: true });
          showToast(res.message);
          return res;
        }}
        onFindGitHubRepo={async ({ repoName, owner, connectionId }) => {
          const g = getProjectGitAuth(editingProject, connectionId);
          if (!isTauriRuntime()) {
            const defaultOwner = owner || g.connection.owner || 'owner';
            const clean = repoName.trim().replace(/^https?:\/\/[^/]+\//i, '').replace(/\.git$/i, '');
            const fullName = clean.includes('/') ? clean : `${defaultOwner}/${clean}`;
            const baseHost = (g.gitServiceUrl || 'https://github.com').replace(/\/+$/, '');
            return {
              full_name: fullName,
              name: fullName.split('/')[1] || clean,
              owner: fullName.split('/')[0] || defaultOwner,
              html_url: `${baseHost}/${fullName}`,
              clone_url: `${baseHost}/${fullName}.git`,
              ssh_url: `git@${baseHost.replace(/^https?:\/\//i, '')}:${fullName}.git`,
              private: true,
              default_branch: 'main',
              description: 'Предпросмотр API (в десктопе выполняется реальный запрос к Git-сервису)',
              open_issues_count: 0,
              stargazers_count: 0,
              forks_count: 0,
            } satisfies GitHubRepoSummaryResult;
          }
          const res = await invokeBackend<GitHubRepoSummaryResult | null>(
            'github_find_repo_for_project',
            {
              repoName,
              owner: owner ?? g.connection.owner ?? null,
              gitServiceUrl: g.gitServiceUrl,
              gitServiceToken: g.gitServiceToken,
            },
          );
          return res ?? null;
        }}
        onCreateGitHubRepo={async ({
          repoName,
          description,
          isPrivate,
          rootPath,
          gitDirOverride,
          connectionId,
        }) => {
          const g = getProjectGitAuth(editingProject, connectionId);
          if (!isTauriRuntime()) {
            const defaultOwner = g.connection.owner || 'owner';
            const clean = repoName.trim().replace(/^https?:\/\/[^/]+\//i, '').replace(/\.git$/i, '');
            const fullName = clean.includes('/') ? clean : `${defaultOwner}/${clean}`;
            const baseHost = (g.gitServiceUrl || 'https://github.com').replace(/\/+$/, '');
            return {
              full_name: fullName,
              name: fullName.split('/')[1] || clean,
              owner: fullName.split('/')[0] || defaultOwner,
              html_url: `${baseHost}/${fullName}`,
              clone_url: `${baseHost}/${fullName}.git`,
              ssh_url: `git@${baseHost.replace(/^https?:\/\//i, '')}:${fullName}.git`,
              private: isPrivate,
              default_branch: 'main',
              description: description ?? '',
              open_issues_count: 0,
              stargazers_count: 0,
              forks_count: 0,
            } satisfies GitHubRepoSummaryResult;
          }
          const res = await invokeBackend<GitHubRepoSummaryResult>(
            'github_create_repo_for_project',
            {
              repoName,
              owner: null,
              description: description ?? null,
              private: isPrivate,
              autoInit: false,
              rootPath: rootPath ?? null,
              gitDirOverride: gitDirOverride ?? null,
              linkLocalOrigin: true,
              gitServiceUrl: g.gitServiceUrl,
              gitServiceToken: g.gitServiceToken,
            },
          );
          if (!res) throw new Error('Не удалось создать репозиторий');
          showToast(`Репозиторий ${res.full_name} создан`);
          return res;
        }}
        onSave={async (projectId, rawPatch) => {
          const prevProject = projectsRef.current.find((p) => p.id === projectId);
          // Auto-clear legacy fake template gitDirOverride if rootPath changed to a real project folder
          const patch =
            prevProject &&
            prevProject.rootPath !== rawPatch.rootPath &&
            rawPatch.gitDirOverride?.trim().toLowerCase() === 'c:\\gitrepos\\mwai.git'
              ? { ...rawPatch, gitDirOverride: '' }
              : rawPatch;
          const pathChanged =
            Boolean(prevProject) &&
            (prevProject!.rootPath !== patch.rootPath ||
              (prevProject!.gitDirOverride ?? '') !== (patch.gitDirOverride ?? ''));
          const switchedToWatch = patch.policy === 'watch' && prevProject?.policy !== 'watch';

          setProjects((prev) =>
            prev.map((p) => {
              if (p.id !== projectId) return p;
              const nextPlatformPaths = {
                ...(p.platformPaths ?? {}),
                [settingsRef.current.platform]: {
                  rootPath: patch.rootPath,
                  gitDirOverride: patch.gitDirOverride || undefined,
                },
              };
              const nextPortablePolicy =
                patch.policy === 'watch'
                  ? (p.portablePolicy ?? (p.policy !== 'watch' ? p.policy : 'auto'))
                  : patch.policy;
              const nextWatchConfig =
                patch.policy === 'watch'
                  ? {
                      ...(patch.watchConfig ?? p.watchConfig ?? createDefaultWatchConfig()),
                      enabled: switchedToWatch
                        ? true
                        : Boolean(patch.watchConfig?.enabled ?? p.watchConfig?.enabled),
                    }
                  : { ...(patch.watchConfig ?? p.watchConfig ?? createDefaultWatchConfig()), enabled: false };
              const nextWatchState =
                patch.policy === 'watch'
                  ? {
                      ...(p.watchState ?? createDefaultWatchState()),
                      running: switchedToWatch ? true : Boolean(p.watchState?.running),
                    }
                  : p.watchState
                    ? { ...p.watchState, running: false }
                    : p.watchState;
              const leavingPlanForExecution =
                p.policy === 'plan' && (patch.policy === 'build' || patch.policy === 'auto');
              const nextPlan =
                leavingPlanForExecution && p.plan
                  ? unblockPlanStepsForExecution(p.plan, { activateFirstPending: true }).plan
                  : p.plan;
              return {
                ...p,
                name: patch.name,
                description: patch.description,
                rootPath: patch.rootPath,
                gitDirOverride: patch.gitDirOverride,
                remoteRepo: patch.remoteRepo,
                gitConnectionId: patch.gitConnectionId,
                extraRemoteTargets:
                  patch.extraRemoteTargets && patch.extraRemoteTargets.length > 0
                    ? patch.extraRemoteTargets
                    : undefined,
                policy: patch.policy,
                portablePolicy: nextPortablePolicy,
                plan: nextPlan,
                trustedAutoRelease: patch.trustedAutoRelease,
                permissions: patch.permissions,
                crossAccess: patch.crossAccess,
                referenceFolders:
                  patch.referenceFolders && patch.referenceFolders.length > 0
                    ? patch.referenceFolders
                    : undefined,
                watchConfig: nextWatchConfig,
                watchState: nextWatchState,
                sandboxConfig: patch.sandboxConfig,
                platformPaths: nextPlatformPaths,
              };
            }),
          );
          if (patch.policy === 'build' || patch.policy === 'auto') {
            setPlanModeSwitchByProject((prev) => ({ ...prev, [projectId]: null }));
          }

          if (isTauriRuntime() && !isRemoteClientConnected()) {
            try {
              await invokeBackend('update_project', {
                projectId,
                name: patch.name,
                description: patch.description ?? null,
                rootPath: patch.rootPath,
                gitDirOverride: patch.gitDirOverride ?? null,
                remoteRepo: patch.remoteRepo ?? null,
                gitConnectionId: patch.gitConnectionId ?? '',
                extraRemoteTargets: patch.extraRemoteTargets ?? [],
                policy: patch.policy,
                crossAccess: patch.crossAccess ?? null,
              });
            } catch (err) {
              appendLog(
                'warn',
                'project::update',
                `Не удалось сохранить проект на диск: ${formatError(err, 'error')}`,
              );
            }
          } else if (prevProject && prevProject.policy !== patch.policy) {
            persistProjectPolicyToDisk(projectId, patch.policy);
          }

          void hydrateProjectDetails(projectId, {
            clearFilesOnError: pathChanged,
            notifyOnError: pathChanged,
          });
          if (patch.policy === 'watch' && (switchedToWatch || pathChanged)) {
            void runWatchCheckForProject(projectId, true);
          }
          showToast(`Настройки проекта «${patch.name}» сохранены`);
        }}
      />

      <SettingsDrawer
        open={settingsOpen}
        initialSection={settingsSection}
        activeSection={settingsSection}
        onSectionChange={setSettingsSection}
        systemLogFocusSeq={systemLogFocusSeq}
        currentVersion={currentVersion}
        settings={settings}
        providers={providers}
        selectedProviderId={selectedProviderId}
        selectedModel={selectedModel}
        mcpServers={mcpServers}
        mcpProbes={mcpProbes}
        slashCommands={slashCommands}
        logs={logs}
        updateResult={updateResult}
        updateChecking={updateChecking}
        updateError={updateError}
        updateInstalling={updateInstalling}
        updateProgress={updateProgress}
        updateOutcome={updateOutcome}
        releaseHistory={releaseHistory}
        previousInstalledVersion={whatsNewFromVersion}
        manualUpdateMode={manualUpdateMode}
        pendingAndroidApkPath={pendingAndroidApkPath}
        remoteHostStatus={remoteHostStatus}
        remoteProbeStatus={remoteProbeStatus}
        remoteSyncState={remoteSyncState}
        savedRemoteHosts={savedRemoteHosts}
        onRegenerateRemoteHostToken={handleRegenerateRemoteHostToken}
        onForgetSavedRemoteHost={handleForgetSavedRemoteHost}
        onSyncTelegramCommands={handleSyncTelegramCommands}
        telegramHookLogs={telegramHookLogs}
        onClearTelegramHookLogs={handleClearTelegramHookLogs}
        onSyncTelegramHookLogsNow={() => syncTelegramHookLogsWithSidecar()}
        projects={projects}
        activeRequestCount={activeSlots.length}
        telegramUsers={telegramUsers}
        onToggleSaveTelegramUser={handleToggleSaveTelegramUser}
        onUpdateTelegramUserAlias={handleUpdateTelegramUserAlias}
        onForgetTelegramUser={handleForgetTelegramUser}
        onTestNotificationChannel={handleTestNotificationChannel}
        modelContextOverrides={settings.modelContextOverrides}
        modelReasoningOverrides={settings.modelReasoningOverrides}
        modelModalityOverrides={settings.modelModalityOverrides}
        capabilityCache={capabilityCache}
        favoriteModelKeys={favoriteModelKeys}
        defaultModel={defaultModel}
        recentLocalTextUsages={recentLocalTextUsages}
        defaultSttModel={defaultSttModel}
        localWhisperConfig={localWhisperConfig}
        defaultOcrModel={defaultOcrModel}
        localOcrConfig={localOcrConfig}
        syncBackups={syncBackups}
        detectedDeviceLabel={getClientDeviceLabel()}
        onUpdateModelContextOverride={handleUpdateModelContextOverride}
        onUpdateModelReasoningOverride={handleUpdateModelReasoningOverride}
        onUpdateModelModalityOverride={handleUpdateModelModalityOverride}
        onToggleFavoriteModel={handleToggleFavoriteModel}
        onSetDefaultModel={handleSetDefaultModel}
        onToggleDefaultModel={handleToggleDefaultModel}
        onSetDefaultSttModel={handleSetDefaultSttModel}
        onToggleDefaultSttModel={handleToggleDefaultSttModel}
        onUpdateLocalWhisperConfig={handleUpdateLocalWhisperConfig}
        onSetDefaultOcrModel={handleSetDefaultOcrModel}
        onToggleDefaultOcrModel={handleToggleDefaultOcrModel}
        onUpdateLocalOcrConfig={handleUpdateLocalOcrConfig}
        onRefreshSyncBackups={handleRefreshSyncBackups}
        onRestoreSyncBackup={handleRestoreSyncBackup}
        missingPathAliasCount={(() => {
          const m = findMissingOsPathAliases({ settings, projects });
          return m.corePaths.length + m.projectPaths.length;
        })()}
        onOpenPathAliasSetup={() => {
          const missing = findMissingOsPathAliases({ settings, projects });
          if (missing.corePaths.length > 0 || missing.projectPaths.length > 0) {
            setOsPathSetupState({ mode: 'batch', missing });
            return;
          }
          const curPlat = settings.platform;
          setOsPathSetupState({
            mode: 'batch',
            missing: {
              corePaths: [
                {
                  field: 'chatsFolder',
                  label: 'Фиксированная папка чатов',
                  description: 'Путь хранения отдельных чатов на этой ОС (или папка синхронизации).',
                  currentPath: settings.chatsFolder,
                  otherOsExamples: [{ platform: curPlat, path: settings.chatsFolder }],
                },
                {
                  field: 'projectsContextFolder',
                  label: 'Общая папка контекстов проектов',
                  description: 'Локальный алиас общих файлов контекста проектов.',
                  currentPath: settings.projectsContextFolder,
                  otherOsExamples: [{ platform: curPlat, path: settings.projectsContextFolder }],
                },
                {
                  field: 'watchKnowledgeFolder',
                  label: 'Папка базы знаний Watch',
                  description: 'Папка для сохранения сводок наблюдения (.md) и отчётов CI.',
                  currentPath: settings.watchKnowledgeFolder ?? '',
                  otherOsExamples: [{ platform: curPlat, path: settings.watchKnowledgeFolder ?? '' }],
                },
              ],
              projectPaths: projects.map((p) => ({
                projectId: p.id,
                projectName: p.name,
                remoteRepo: p.remoteRepo,
                otherOsExamples: [
                  {
                    platform: curPlat,
                    rootPath: p.rootPath,
                    gitDirOverride: p.gitDirOverride,
                  },
                ],
              })),
            },
          });
        }}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onQuitApp={handleQuitApp}
        onUpdateProvider={handleUpdateProvider}
        onAddCustomProvider={(prov, apiKey) => {
          void handleAddCustomProvider(prov, apiKey);
        }}
        onSaveProviderApiKey={handleSaveProviderApiKey}
        onRefreshProviderModels={handleRefreshProviderModels}
        onDeleteProvider={handleDeleteProvider}
        onToggleMcp={handleToggleMcp}
        onAddMcp={handleAddMcp}
        onUpdateMcp={handleUpdateMcp}
        onDeleteMcp={handleDeleteMcp}
        onProbeMcp={handleProbeMcp}
        onToggleMcpAutoLearn={handleToggleMcpAutoLearn}
        onAddMcpRule={handleAddMcpRule}
        onUpdateMcpRule={handleUpdateMcpRule}
        onDeleteMcpRule={handleDeleteMcpRule}
        onAddSlashCommand={handleAddSlashCommand}
        onUpdateSlashCommand={handleUpdateSlashCommand}
        onDeleteSlashCommand={handleDeleteSlashCommand}
        onRunSlashCommand={(cmdName) => {
          setSettingsOpen(false);
          handleSendMessage({
            text: cmdName,
            noContext: false,
            tempContext: false,
            attachments: [],
          });
        }}
        onToggleRemoteHost={handleToggleRemoteHost}
        onConnectRemoteHost={handleConnectRemoteHost}
        onSyncRemoteHost={handleSyncRemoteWorkspace}
        onDisconnectRemoteHost={handleDisconnectRemoteHost}
        onTestSound={() => {
          const played = playUiSound('response_done', true, true);
          showToast(played ? 'Звуковой сигнал воспроизведён' : 'Аудиоконтекст браузера недоступен');
        }}
        onCheckUpdates={() => {
          void runUpdateCheck(false);
        }}
        onToggleManualUpdateMode={setManualUpdateMode}
        onInstallUpdate={(forceManual) => {
          void handleInstallUpdate(forceManual);
        }}
        onRetryAndroidInstall={handleRetryAndroidInstall}
        onOpenFullReleaseNotes={() => {
          setReleaseNotesMode('full_history');
          setReleaseNotesOpen(true);
          void loadReleaseHistory();
        }}
        onOpenExternalUrl={(url) => {
          void handleOpenExternalUrl(url);
        }}
        isTauri={isTauriRuntime()}
        selfLearningRules={selfLearningRules}
        activeProject={activeProject}
        onApplyChatsFolder={handleApplyChatsFolder}
        onAddSelfLearningRule={handleAddSelfLearningRule}
        onUpdateSelfLearningRule={handleUpdateSelfLearningRule}
        onDeleteSelfLearningRule={handleDeleteSelfLearningRule}
        onExportActiveMarkdown={handleExportActiveMarkdown}
        onExportWorkspaceBackup={handleExportWorkspaceBackup}
        onImportWorkspaceBackup={handleImportWorkspaceBackup}
        onExportPortableSettings={handleExportPortableSettings}
        onImportPortableSettings={handleImportPortableSettings}
        onSyncSettingsWrite={handleSyncSettingsWrite}
        onSyncSettingsRead={handleSyncSettingsRead}
        onApplyGitIdentity={handleApplyGitIdentity}
        onVerifyGitConnection={handleVerifyGitConnection}
        onTestTelegramTrigger={handleTestTelegramTrigger}
      />

      <OsPathSetupModal
        open={Boolean(osPathSetupState)}
        mode={osPathSetupState?.mode ?? 'batch'}
        platform={settings.platform}
        missing={osPathSetupState?.missing ?? { corePaths: [], projectPaths: [] }}
        onClose={() => setOsPathSetupState(null)}
        onSkipProject={(pid) => {
          dismissedProjectPromptIdsRef.current.add(pid);
        }}
        onApply={async ({ corePaths, projectPaths }) => {
          const plat = settingsRef.current.platform;
          if (Object.keys(corePaths).length > 0) {
            const nextSettingsPatch: Partial<SettingsState> = {
              platformPaths: {
                ...(settingsRef.current.platformPaths ?? {}),
                [plat]: {
                  ...(settingsRef.current.platformPaths?.[plat] ?? {}),
                  ...corePaths,
                },
              },
            };
            if (corePaths.chatsFolder) nextSettingsPatch.chatsFolder = corePaths.chatsFolder;
            if (corePaths.projectsContextFolder) {
              nextSettingsPatch.projectsContextFolder = corePaths.projectsContextFolder;
            }
            if (corePaths.watchKnowledgeFolder) {
              nextSettingsPatch.watchKnowledgeFolder = corePaths.watchKnowledgeFolder;
            }
            if (corePaths.defaultProjectsDir) {
              nextSettingsPatch.defaultProjectsDir = corePaths.defaultProjectsDir;
            }
            if (corePaths.defaultSeparateGitDir) {
              nextSettingsPatch.defaultSeparateGitDir = corePaths.defaultSeparateGitDir;
            }
            setSettings((prev) => {
              const next = { ...prev, ...nextSettingsPatch };
              settingsRef.current = next;
              return next;
            });
            if (
              corePaths.chatsFolder &&
              isTauriRuntime() &&
              !isRemoteClientConnected()
            ) {
              await handleApplyChatsFolder(corePaths.chatsFolder);
            }
          }
          const projEntries = Object.entries(projectPaths);
          if (projEntries.length > 0) {
            const updatedProjIds: string[] = [];
            setProjects((prev) => {
              const next = prev.map((p) => {
                const match = projectPaths[p.id];
                if (!match || !match.rootPath.trim()) return p;
                updatedProjIds.push(p.id);
                return {
                  ...p,
                  rootPath: match.rootPath.trim(),
                  gitDirOverride: match.gitDirOverride?.trim() || p.gitDirOverride,
                  platformPaths: {
                    ...(p.platformPaths ?? {}),
                    [plat]: {
                      rootPath: match.rootPath.trim(),
                      gitDirOverride: match.gitDirOverride?.trim() || undefined,
                    },
                  },
                };
              });
              projectsRef.current = next;
              return next;
            });
            if (isTauriRuntime() && !isRemoteClientConnected()) {
              for (const [pid, paths] of projEntries) {
                const cur = projectsRef.current.find((x) => x.id === pid);
                if (!cur || !paths.rootPath.trim()) continue;
                try {
                  await invokeBackend('update_project', {
                    projectId: pid,
                    name: cur.name,
                    description: cur.description ?? null,
                    rootPath: paths.rootPath.trim(),
                    gitDirOverride: paths.gitDirOverride?.trim() || null,
                    remoteRepo: cur.remoteRepo ?? null,
                    policy: cur.policy,
                  });
                  void hydrateProjectDetails(pid, {
                    clearFilesOnError: true,
                    notifyOnError: true,
                  });
                } catch {
                  // Ignore non-fatal per-project upsert errors
                }
              }
            }
          }
          setOsPathSetupState(null);
          showToast('Пути текущей ОС сохранены и применены');
        }}
      />

      <SyncConflictModal
        conflict={syncConflictState?.analysis ?? null}
        onClose={() => setSyncConflictState(null)}
        onResolve={async (resolution: SyncConflictResolutionChoices) => {
          const cur = syncConflictState;
          if (!cur) return;
          const resolvedPayload = resolveSyncConflictSelections({
            localPayload: cur.localPayload,
            incomingPayload: cur.incomingPayload,
            choices: resolution.sectionChoices ?? {},
            itemChoices: resolution.itemChoices,
            preMergedPayload: cur.preMergedPayload,
            targetPlatform: settingsRef.current.platform,
          });
          const resolvedJson = JSON.stringify(resolvedPayload);
          const applied = applyPortablePayload(resolvedJson, { markAsBaseSync: true });
          setSyncConflictState(null);
          if (applied.ok && cur.source === 'sync' && cur.filePath) {
            window.setTimeout(() => {
              void handleSyncSettingsWrite(cur.filePath, ['Слияние конфликтующих изменений'], {
                forceOverwrite: true,
              });
            }, 140);
          }
        }}
      />

      <WatchDigestModal
        open={Boolean(watchDigestModal?.open)}
        projectName={watchDigestModal?.projectName || activeProject.name}
        filePath={watchDigestModal?.filePath || ''}
        markdown={watchDigestModal?.markdown || ''}
        onClose={() => setWatchDigestModal(null)}
        onRefresh={() => {
          if (watchDigestModal?.projectId) {
            void runWatchCheckForProject(watchDigestModal.projectId, true);
          }
        }}
        onDownload={() => {
          if (watchDigestModal) {
            const slug = sanitizeProjectSlug(watchDigestModal.projectName);
            triggerTextFileDownload(`${slug}-watch-overview.md`, watchDigestModal.markdown);
            showToast('Сводка Watch сохранена в .md');
          }
        }}
      />

      <AttachmentDiffModal
        attachment={diffModalState?.attachment ?? null}
        reverting={Boolean(
          diffModalState && revertingAttachmentId === diffModalState.attachment.id,
        )}
        onClose={() => setDiffModalState(null)}
        onRevertOriginal={
          diffModalState
            ? (att) => {
                void handleRevertAttachmentOriginal(
                  att,
                  diffModalState.scopeType,
                  diffModalState.scopeId,
                );
              }
            : undefined
        }
      />

      <ReleaseNotesModal
        open={releaseNotesOpen}
        mode={releaseNotesMode}
        currentVersion={currentVersion}
        fromVersion={whatsNewFromVersion}
        releases={
          releaseNotesMode === 'whats_new' && whatsNewFromVersion
            ? (() => {
                const missed = filterMissedReleases(
                  releaseHistory,
                  whatsNewFromVersion,
                  currentVersion,
                );
                return missed.length > 0 ? missed : releaseHistory.slice(0, 1);
              })()
            : releaseHistory
        }
        loading={releaseHistoryLoading}
        error={releaseHistoryError}
        onClose={() => {
          setReleaseNotesOpen(false);
          if (releaseNotesMode === 'whats_new') {
            try {
              localStorage.setItem(LAST_SEEN_VERSION_KEY, currentVersion);
            } catch {
              // Ignore storage errors
            }
          }
        }}
        onRefresh={() => {
          void loadReleaseHistory();
        }}
        onOpenExternalUrl={(url) => {
          void handleOpenExternalUrl(url);
        }}
        onSwitchMode={(nextMode) => {
          setReleaseNotesMode(nextMode);
          if (nextMode === 'full_history' && releaseHistory.length <= 1) {
            void loadReleaseHistory();
          }
        }}
      />

      <SyncConfigHistoryModal
        open={syncHistoryOpen}
        meta={activeSyncConfigMeta}
        currentAppVersion={currentVersion}
        backups={syncBackups}
        history={settings.settingsSyncHistory ?? []}
        onClose={() => setSyncHistoryOpen(false)}
        onRefreshBackups={async () => {
          const syncPath = (settingsRef.current.settingsSyncFilePath ?? '').trim();
          if (syncPath) await handleRefreshSyncBackups(syncPath);
        }}
        onRestoreBackup={handleRestoreSyncBackup}
        onOpenFullSyncSettings={() => {
          setSyncHistoryOpen(false);
          setSettingsSection('data_sync');
          setSettingsOpen(true);
        }}
        onOpenAppVersionHistory={() => {
          setSyncHistoryOpen(false);
          setReleaseNotesMode('full_history');
          setReleaseNotesOpen(true);
          if (releaseHistory.length <= 1) {
            void loadReleaseHistory();
          }
        }}
      />

      {/* Full-viewport transparent shield while dragging column splitters so iframes never swallow pointerup */}
      {isResizingColumn && (
        <div
          data-testid="column-resize-overlay"
          aria-hidden="true"
          className="fixed inset-0 z-[90] cursor-col-resize select-none"
        />
      )}

      {/* Non-intrusive toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 left-1/2 z-[80] -translate-x-1/2 max-w-[calc(100vw-2rem)] break-words rounded-lg border border-slate-700 bg-slate-900/95 backdrop-blur-md px-4 py-2 text-center text-xs font-medium text-slate-100 shadow-lg dark:border-slate-700 dark:bg-slate-800/95 mwai-anim-pop-up-in"
        >
          {toast}
        </div>
      )}
    </>
    </ContextMenuProvider>
  );
}
