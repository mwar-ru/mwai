import type { LayoutPresetsByTier } from '../core/splitLayout';
import type { PaneDisplayPrefsMap } from '../core/paneDisplayPrefs';

export type AppMode = 'chat' | 'agent';
export type AgentPolicy = 'auto' | 'plan' | 'build' | 'watch';
export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
export type ProviderStatus = 'ok' | 'limit' | 'unavailable';
export type ProviderProtocolId =
  | 'auto'
  | 'openai_compat'
  | 'f5ai_v2'
  | 'gemini_openai'
  | 'gemini_native'
  | 'anthropic'
  | 'ollama';
export type ProviderAuthHeader =
  | 'auto'
  | 'bearer'
  | 'x-auth-token'
  | 'x-api-key'
  | 'x-goog-api-key'
  | 'none';
export type ThemeMode = 'dark' | 'light' | 'system';
export type WallpaperStyle =
  | 'none'
  | 'doodles'
  | 'space'
  | 'nature'
  | 'dev'
  | 'cozy'
  | 'geometry'
  | 'grid'
  | 'dots'
  | 'topo'
  | 'circuit'
  | 'aurora';
export type PlatformKind = 'windows' | 'linux' | 'macos' | 'android' | 'web';
export type BubbleSurfaceMode = 'translucent' | 'blur';
export type KeepAwakeMode = 'off' | 'model' | 'model_and_watch' | 'always';
export type ComposerSendShortcut = 'enter' | 'ctrl_enter';

export type ModelModality = 'vision' | 'audio' | 'video' | 'pdf';

export type ModelModalityOverrides = Partial<Record<ModelModality, boolean>>;

export interface ModelCapabilityRecord {
  key: string;
  providerId: string;
  modelId: string;
  supportsThinking: boolean | null;
  supportedLevels: ReasoningEffort[];
  supportsVision?: boolean | null;
  supportsAudio?: boolean | null;
  supportsVideo?: boolean | null;
  supportsPdf?: boolean | null;
  supportsText?: boolean | null;
  source: 'api_metadata' | 'heuristic' | 'observed';
  contextLength?: number;
  /** Optional server-advertised idle unload TTL in seconds (e.g. llama-swap model TTL). */
  ttlSec?: number;
  updatedAt: string;
}

export interface RecentModelEntry {
  providerId: string;
  modelId: string;
  usedAt: string;
}

export interface ProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  isOnline: boolean;
  allowParallel: boolean;
  maxConcurrent: number;
  apiKeyMasked?: string;
  models: string[];
  favoriteModels: string[];
  contextLength: number;
  reasoningEfforts: ReasoningEffort[];
  status: ProviderStatus;
  timeoutSec: number;
  /** Optional explicit API protocol override (defaults to URL auto-detection). */
  protocol?: ProviderProtocolId;
  /** Optional explicit HTTP auth header override (defaults to protocol default). */
  authHeader?: ProviderAuthHeader;
}

export interface ToolCallTrace {
  id: string;
  toolName: string;
  timestamp: string;
  status: 'running' | 'ok' | 'blocked' | 'error';
  summary: string;
  argsPreview: string;
  argsText?: string;
  outputText?: string;
  durationMs?: number;
}

export interface MessageUsageDetails {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  totalTokens?: number;
  prefillMs?: number;
  prefillTokPerSec?: number;
  generationMs?: number;
  tokPerSec?: number;
  totalDurationMs?: number;
  finishReason?: string;
  providerName?: string;
  modelId?: string;
}

export interface ShellCommandMessageResult {
  command: string;
  output: string;
  status: 'running' | 'ok' | 'error';
  exitCode?: number;
}

export type SystemEventTone = 'success' | 'error' | 'running' | 'warning' | 'info';

export type SystemEventKind =
  | 'watch_ci'
  | 'watch_release'
  | 'watch_ai'
  | 'ci_build'
  | 'agent_system'
  | 'plan_inject'
  | 'file_ops'
  | 'approval'
  | 'info';

export interface SystemEventEntry {
  id: string;
  timestamp: string;
  summary: string;
  content: string;
  tone?: SystemEventTone;
  kind?: SystemEventKind;
  runId?: string;
  versionTag?: string;
  checkedCount?: number;
  lastCheckedAt?: string;
}

export interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  rawContent?: string;
  thinking?: string;
  createdAt: string;
  model?: string;
  providerId?: string;
  tokensUsed?: number;
  tokPerSec?: number;
  usage?: MessageUsageDetails;
  inContext: boolean;
  temporaryContext: boolean;
  isSystemTrigger?: boolean;
  systemTriggerSummary?: string;
  systemEvents?: SystemEventEntry[];
  systemEventGroupKey?: string;
  systemEventTone?: SystemEventTone;
  stepNumber?: number;
  stepIssueLabel?: string;
  toolCalls?: ToolCallTrace[];
  shellResult?: ShellCommandMessageResult;
  attachments?: AttachmentItem[];
  sourceDevice?: string;
  interrupted?: boolean;
  updatedPulseAt?: string;
  activityHint?: string;
  planQuestionnaireCard?: {
    questionnaireId: string;
    title: string;
    questionCount: number;
    status: 'pending' | 'submitted';
    summaryMarkdown?: string;
  };
}

export interface AttachmentItem {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'image' | 'audio' | 'video' | 'pdf' | 'code' | 'document';
  mimeType?: string;
  dataUrl?: string;
  dataBase64?: string;
  textContent?: string;
  previewText?: string;
  durationSec?: number;
  /** Stable cache filename (`<id>.<ext>`) stored in device local cache and/or history folder. */
  mediaCacheKey?: string;
  /** Optional real absolute path on local disk (project file or materialized mwai files folder). */
  diskPath?: string;
  /** Original OS disk path captured via native picker / Tauri drag-and-drop (outside project/media cache). */
  sourceDiskPath?: string;
  /** Explicit user opt-in allowing the model to edit `sourceDiskPath` directly in-place. */
  allowOriginalEdit?: boolean;
  /** True when this attachment reflects an in-place edit applied directly to `sourceDiskPath`. */
  editedInPlace?: boolean;
  /** Media cache key storing the pre-edit backup bytes of `sourceDiskPath` for 1-click rollback. */
  originalBackupMediaId?: string;
  /** Optional in-memory pre-edit backup base64 (used before persistence / in browser mode). */
  originalBackupBase64?: string;
  /** Short human-readable summary of edits applied to produce this file. */
  changeSummary?: string;
  /** Detailed unified diff (text/code) or structured list of office changes for the "Что изменилось" modal. */
  diffText?: string;
  /** When true (e.g. already transcribed via STT or extracted via OCR), do not send raw binary to LLM. */
  skipBinaryForLlm?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  autoTitled: boolean;
  systemPrompt: string;
  storageFile: string;
  createdAt?: string;
  updatedAt: string;
  lastReplyAt?: string;
  messages: MessageItem[];
}

export interface ProjectFileNode {
  path: string;
  name: string;
  kind: 'file' | 'dir';
  language?: string;
  sizeBytes?: number;
  content?: string;
  children?: ProjectFileNode[];
}

export interface ApprovalRequest {
  id: string;
  severity: 'amber' | 'danger';
  title: string;
  command: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  /** Optional structured agent tool call to execute directly upon user approval (e.g. git_push, github_repo_create). */
  toolCall?: {
    name: string;
    args: Record<string, unknown>;
  };
}

export type PermissionDecisionLevel = 'deny' | 'ask' | 'allow';

export type LocalShellToolMode = 'off' | 'ask' | 'auto';

export type ProjectPermissionPreset = 'restricted' | 'ask_default' | 'full_control' | 'custom';

export interface ProjectAccessPermissions {
  /** Read GitHub/Git-service repo info, commits, issues, PRs, CI, exact repo lookup. */
  githubRead: PermissionDecisionLevel;
  /** Create repo on GitHub (never delete!), push, create issues/PRs/releases, edit metadata. */
  githubWrite: PermissionDecisionLevel;
  /** Local git mutations: git init, commit, tag, branch, checkout, remote. */
  gitLocalWrite: PermissionDecisionLevel;
  /** Local test suites, linters, builds, and local release scripts. */
  localBuildAndTest: PermissionDecisionLevel;
  /** Arbitrary terminal/shell commands inside project workspace. */
  shellCommands: PermissionDecisionLevel;
  /** Installing packages/tools/dependencies on the device (npm/cargo/pip/apt/winget/etc.). */
  installDependencies: PermissionDecisionLevel;
}

export type PlanStepStatus =
  | 'pending'
  | 'in_progress'
  | 'done'
  | 'blocked'
  | 'manual_review'
  | 'skipped';

export interface PlanComment {
  id: string;
  author: 'ai' | 'user';
  stepId?: string;
  text: string;
  createdAt: string;
  acknowledged?: boolean;
}

export interface PlanReportSummary {
  summary: string;
  completedItems: string[];
  generatedAt: string;
}

export interface PlanSubStep {
  id: string;
  title: string;
  status: PlanStepStatus;
  aiNote?: string;
}

export interface PlanStep {
  id: string;
  title: string;
  goal?: string;
  status: PlanStepStatus;
  aiNote?: string;
  verificationHint?: string;
  linkedStepNumbers?: number[];
  substeps?: PlanSubStep[];
  /** Recursive nested child steps / sub-plans (arbitrary depth). */
  children?: PlanStep[];
  /** Auto-generated or AI-supplied report when a nested sub-plan completes. */
  report?: PlanReportSummary;
}

export interface PlanQuestionOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface PlanQuestionItem {
  id: string;
  question: string;
  hint?: string;
  multiSelect?: boolean;
  options: PlanQuestionOption[];
}

export interface PlanQuestionAnswer {
  questionId: string;
  selectedOptionIds: string[];
  customText?: string;
}

export interface PlanQuestionnaire {
  id: string;
  title: string;
  intro?: string;
  status: 'pending' | 'submitted';
  createdAt: string;
  submittedAt?: string;
  questions: PlanQuestionItem[];
  answers: PlanQuestionAnswer[];
}

export interface ProjectTaskPlan {
  id: string;
  title: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
  steps: PlanStep[];
  comments: PlanComment[];
  questionnaire?: PlanQuestionnaire;
  createdAfterMessageId?: string;
  executionStartedAt?: string;
  /** Marks a multi-level global/master plan tree. */
  isGlobal?: boolean;
  /** Summary report generated for the plan (essence + completed items). */
  report?: PlanReportSummary;
  /** Set when this plan is archived into project planHistory. */
  archivedAt?: string;
  archiveReason?: 'completed' | 'replaced' | 'manual';
}

export interface AutonomousPlanCountdown {
  projectId: string;
  planId: string;
  planTitle: string;
  nextStepId: string;
  nextStepTitle: string;
  nextStepPath: string;
  completedStageTitle?: string;
  remainingSec: number;
  totalSec: number;
  startedAt: number;
}

export type SelfLearningScope = 'global' | 'project';
export type SelfLearningCategory = 'workflow' | 'build' | 'git' | 'tools' | 'style';

export interface SelfLearningRule {
  id: string;
  scope: SelfLearningScope;
  projectId?: string;
  category: SelfLearningCategory;
  ruleText: string;
  source: 'auto' | 'manual';
  enabled: boolean;
  pinned?: boolean;
  hitCount?: number;
  updatedAt: string;
}

export type PromptTemplateKey =
  | 'agentBaseTemplate'
  | 'chatBaseTemplate'
  | 'toolFormatHeader'
  | 'truncatedToolRetryPrompt'
  | 'streamContinuationPrompt'
  | 'intentNudgePrompt'
  | 'planGuardPrompt'
  | 'selfCheckGuardPrompt'
  | 'hallucinationGuardPrompt'
  | 'reasoningLoopPrompt';

export interface PromptTemplatesConfig {
  agentBaseTemplate: string;
  chatBaseTemplate: string;
  toolFormatHeader?: string;
  truncatedToolRetryPrompt?: string;
  streamContinuationPrompt?: string;
  intentNudgePrompt?: string;
  planGuardPrompt?: string;
  selfCheckGuardPrompt?: string;
  hallucinationGuardPrompt?: string;
  reasoningLoopPrompt?: string;
  /** Baseline hashes of built-in defaults captured when a user first overrides each prompt. */
  baseDefaultHashes?: Partial<Record<PromptTemplateKey, string>>;
}

export interface GenerationParams {
  temperature?: number | null;
  topP?: number | null;
  maxTokens?: number | null;
}

export interface PreviewServerStatus {
  running: boolean;
  port: number;
  url: string;
  rootPath: string;
  previewDir: string;
  hasIndexHtml: boolean;
  gitignoreUpdated?: boolean;
  reloadVersion?: number;
  error?: string | null;
}

export interface ProjectWatchConfig {
  enabled: boolean;
  intervalSec: number;
  watchCi: boolean;
  watchGit: boolean;
  watchFiles: boolean;
  watchReleases?: boolean;
  showReleaseNotesInFeed?: boolean;
  mergeReleaseWithCi?: boolean;
  /** Watch-only exception: automatically rerun failed GitHub Actions jobs ONLY on transient Actions/runner errors (never code errors, never affects Build). */
  autoRerunTransientCiFailures?: boolean;
  autoUpdateDigest: boolean;
  customFocus?: string;
}

export interface ProjectWatchState {
  running: boolean;
  lastCheckAt?: string;
  lastDigestAt?: string;
  lastDigestPath?: string;
  lastSummary?: string;
  checkCount: number;
  lastError?: string | null;
  lastCiFingerprint?: string;
  lastGitFingerprint?: string;
  lastReleaseTag?: string;
  lastReleaseFingerprint?: string;
  lastReleasePublishedAt?: string;
  lastReleaseHadRichNotes?: boolean;
}

export interface ProjectPlatformPathsConfig {
  rootPath?: string;
  gitDirOverride?: string;
}

export type CrossProjectScope = 'none' | 'selected' | 'all';
export type CrossAccessMode = 'read' | 'read_write';

export interface CrossProjectAccessConfig {
  /** Dedicated Project Manager workspace flag (can manage selected/all projects & repos). */
  isManagerMode?: boolean;
  /** Which other local mwai projects are visible: all (default read), selected, or none. */
  projectsScope: CrossProjectScope;
  /** Specific mwai project IDs allowed when projectsScope === 'selected'. */
  allowedProjectIds?: string[];
  /** Access level for other local mwai projects: strictly 'read' by default. */
  projectsMode: CrossAccessMode;
  /** Token-backed access to user's remote repositories (even if not added as mwai projects). */
  remoteReposEnabled: boolean;
  /** Which remote repositories are accessible via Git token: all account repos or selected list. */
  remoteReposScope: Exclude<CrossProjectScope, 'none'>;
  /** Normalized `owner/repo` list allowed when remoteReposScope === 'selected'. */
  allowedRemoteRepos?: string[];
  /** Access level for other remote repositories: strictly 'read' by default. */
  remoteReposMode: CrossAccessMode;
}

export interface RemoteGitRepoSummary {
  fullName: string;
  name: string;
  owner: string;
  htmlUrl: string;
  description?: string;
  isPrivate: boolean;
  defaultBranch: string;
  updatedAt?: string;
  language?: string;
}

export interface RemoteWatchDeviceInfo {
  deviceName: string;
  platform: PlatformKind;
  active: boolean;
  updatedAt: string;
  /** Check interval (seconds) configured on that device so peers can detect missed heartbeats. */
  intervalSec?: number;
}

export type SandboxRuntimeKind = 'auto' | 'docker' | 'podman';

export type SandboxMountMode = 'overlay_ephemeral' | 'isolated_copy';

export interface ProjectSandboxConfig {
  enabled?: boolean;
  runtime: SandboxRuntimeKind;
  image: string;
  mountMode: SandboxMountMode;
  ephemeralDirs?: string[];
  ephemeralVolumeDirs?: string[];
  setupCommand?: string;
  networkDisabled?: boolean;
  autoStartOnRun?: boolean;
}

export interface SandboxProbeResult {
  available: boolean;
  dockerAvailable: boolean;
  dockerVersion?: string | null;
  podmanAvailable: boolean;
  podmanVersion?: string | null;
  preferredRuntime?: 'docker' | 'podman' | null;
  message?: string;
  error?: string;
}

export interface SandboxSessionStatus {
  projectId: string;
  running: boolean;
  runtime?: 'docker' | 'podman' | string | null;
  image?: string | null;
  containerName?: string | null;
  mountMode?: SandboxMountMode | string | null;
  networkDisabled?: boolean;
  startedAt?: string | null;
  setupOutput?: string | null;
  lastError?: string | null;
}

export interface PlanModeSwitchPrompt {
  projectId: string;
  planId: string;
  planTitle: string;
  openCount: number;
  blockedCount: number;
  reason?: string;
}

export interface GitServiceConnection {
  id: string;
  service: GitServiceKind;
  url: string;
  /** Authenticated username / owner (auto-detected on verify or manually specified). */
  owner?: string;
  /** Optional custom label (defaults to Service/Owner). */
  label?: string;
  /** Device-local Personal Access Token — never exported or synced. */
  token?: string;
  isDefault?: boolean;
  verifiedAt?: string;
}

export interface ProjectRemoteTarget {
  connectionId: string;
  remoteRepo: string;
  remoteName?: string;
}

export interface PortableProjectSyncEntry {
  id: string;
  name: string;
  description?: string;
  remoteRepo?: string;
  gitConnectionId?: string;
  extraRemoteTargets?: ProjectRemoteTarget[];
  policy: AgentPolicy;
  trustedAutoRelease?: boolean;
  permissions?: ProjectAccessPermissions;
  crossAccess?: CrossProjectAccessConfig;
  sandboxConfig?: ProjectSandboxConfig;
  watchConfig?: Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean };
  platformPaths?: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>>;
  /** Optional read-only external reference folders (templates, docs) accessible to the agent on this device. */
  referenceFolders?: string[];
  /** Informational presence of which devices currently have Watch active for this project (never forces Watch on other devices). */
  watchDevices?: RemoteWatchDeviceInfo[];
}

export interface ProjectSession {
  id: string;
  name: string;
  description?: string;
  rootPath: string;
  remoteRepo?: string;
  /** Primary Git service connection ID (defaults to the active/migrated default connection in settings). */
  gitConnectionId?: string;
  /** Optional additional Git service targets / mirrors for multi-platform publishing. */
  extraRemoteTargets?: ProjectRemoteTarget[];
  gitBranch: string;
  gitDirOverride?: string;
  platformPaths?: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>>;
  policy: AgentPolicy;
  /** Last non-watch policy remembered on this device so switching locally to Watch does not overwrite portable policy. */
  portablePolicy?: Exclude<AgentPolicy, 'watch'>;
  trustedAutoRelease?: boolean;
  permissions?: ProjectAccessPermissions;
  crossAccess?: CrossProjectAccessConfig;
  hasAgentsMd: boolean;
  agentsFilesCount: number;
  agentsMdContent?: string;
  previewRunning: boolean;
  previewUrl?: string | null;
  previewHtml: string;
  files: ProjectFileNode[];
  messages: MessageItem[];
  approvals: ApprovalRequest[];
  ptyLines: string[];
  plan?: ProjectTaskPlan | null;
  planHistory?: ProjectTaskPlan[];
  sandboxConfig?: ProjectSandboxConfig;
  ciWatch?: import('../core/ciWatcher').ProjectCiWatch | null;
  watchConfig?: ProjectWatchConfig;
  watchState?: ProjectWatchState;
  /** Optional read-only external reference folders (templates, docs) accessible to the agent on this device. */
  referenceFolders?: string[];
  /** Other devices where Watch is currently active for this project (excluding this device). */
  remoteWatchDevices?: RemoteWatchDeviceInfo[];
  lastReplyAt?: string;
}

export interface ActiveRequestSlot {
  requestId: string;
  providerId: string;
  model: string;
  scopeType: AppMode;
  scopeId: string;
  scopeTitle: string;
  startedAt: number;
}

export type McpRuleKind = 'truth' | 'practice' | 'avoid' | 'workflow';

export interface McpRuleItem {
  id: string;
  title: string;
  content: string;
  kind: McpRuleKind;
  source: 'auto' | 'manual';
  enabled: boolean;
  pinned?: boolean;
  toolName?: string;
  hitCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'http_sse' | 'stdio';
  target: string;
  enabled: boolean;
  learnedNotes?: string;
  authToken?: string;
  autoLearn?: boolean;
  rules?: McpRuleItem[];
}

export type SlashCommandExecutionMode = 'background' | 'terminal';
export type SlashCommandAgentAccess = 'off' | 'ask' | 'always';

export interface SlashCommandConfig {
  command: string;
  description: string;
  category: 'builtin' | 'custom';
  runOnStartup?: boolean;
  agentAvailable?: boolean;
  agentAccessMode?: SlashCommandAgentAccess;
  executionMode?: SlashCommandExecutionMode;
  script?: string;
}

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  module: string;
  message: string;
}

export type GitServiceKind = 'github' | 'gitlab' | 'gitea' | 'bitbucket' | 'custom';

export type TriggerEventKind =
  | 'ci_failed'
  | 'ci_passed'
  | 'release_published'
  | 'watch_alert'
  | 'agent_finished'
  | 'agent_approval_needed'
  | 'agent_error';

export interface TelegramBotProfileDraft {
  name: string;
  shortDescription: string;
  description: string;
}

export type TelegramUpdateTransport = 'direct' | 'relay';

export interface TelegramTriggerConfig {
  enabled: boolean;
  botToken?: string;
  botUsername?: string;
  targetChatId: string;
  attachMarkdownDigest: boolean;
  includeReleaseNotes?: boolean;
  interactivePollingEnabled: boolean;
  pollIntervalSec: number;
  updateTransport?: TelegramUpdateTransport;
  relayUrl?: string;
  relayAuthToken?: string;
  relayShowAllDevices?: boolean;
  notificationTemplate?: string;
  events: Record<TriggerEventKind, boolean>;
  profile?: TelegramBotProfileDraft;
}

export type NotificationChannelType = 'telegram' | 'webhook';

export interface NotificationChannelConfig {
  id: string;
  name: string;
  type: NotificationChannelType;
  enabled: boolean;
  /** 'all' or array of project IDs subscribed to this channel */
  projectScope: 'all' | string[];
  events: Record<TriggerEventKind, boolean>;
  includeDeviceSignature: boolean;
  attachMarkdownDigest: boolean;
  includeReleaseNotes?: boolean;
  // Telegram destination fields (uses global bot token by default)
  telegramChatId?: string;
  telegramLabel?: string;
  // Generic Webhook destination fields
  webhookUrl?: string;
  webhookMethod?: 'POST' | 'PUT';
  webhookAuthHeaderName?: string;
  webhookAuthHeaderValue?: string;
  webhookTimeoutSec?: number;
  webhookWaitForReply?: boolean;
  webhookReplyPollUrl?: string;
  webhookReplyPollIntervalSec?: number;
}

export interface PlatformPathsConfig {
  chatsFolder?: string;
  projectsContextFolder?: string;
  watchKnowledgeFolder?: string;
  defaultProjectsDir?: string;
  defaultSeparateGitDir?: string;
}

export interface SettingsSyncHistoryEntry {
  id: string;
  timestamp: string;
  deviceName: string;
  platform: PlatformKind;
  changes: string[];
}

export type WatchAiModelMode = 'auto_local' | 'manual';

export type WatchAiBusyBehavior = 'wait' | 'skip';

export interface WatchAiAnalysisConfig {
  enabled: boolean;
  events: Partial<Record<TriggerEventKind, boolean>>;
  modelMode: WatchAiModelMode;
  providerId?: string;
  model?: string;
  customInstructions?: string;
  /** What Watch AI analysis should do when the target provider is currently busy with another request. */
  onProviderBusy?: WatchAiBusyBehavior;
  /** Maximum seconds to wait for a busy provider slot when onProviderBusy === 'wait' (15..900). */
  busyWaitTimeoutSec?: number;
  /** When true (default) and Watch targets a local provider, reuse the recently active local text model on the same provider to avoid unnecessary unload/reload. */
  reuseRecentLocalModel?: boolean;
  /** Fallback time window in seconds (15..3600, default 300) when the local server does not report live loaded models or TTL. */
  recentLocalModelWindowSec?: number;
}

export interface SettingsState {
  theme: ThemeMode;
  wallpaper: WallpaperStyle;
  wallpaperSeed?: number;
  accentColor: string;
  accentIntensity: number;
  wallpaperIntensity: number;
  bubbleSurfaceMode: BubbleSurfaceMode;
  bubbleOpacity: number;
  gradientEnabled: boolean;
  uiScaleLandscape: number;
  uiScalePortrait: number;
  chatsFolder: string;
  projectsContextFolder: string;
  /** Mirror chat media cache (images, voice notes) into the chats history folder for cloud sync. */
  saveChatMediaToHistoryFolder?: boolean;
  /** Mirror project media cache (images, voice notes) into the project contexts folder for cloud sync. */
  saveProjectMediaToHistoryFolder?: boolean;
  watchKnowledgeFolder?: string;
  /** Default parent folder where project source code repositories are stored. */
  defaultProjectsDir?: string;
  /** Default parent folder for external Git directories (`git init --separate-git-dir`). */
  defaultSeparateGitDir?: string;
  /** Default Git storage strategy when initializing a new repository. */
  defaultGitStorageMode?: 'in_project' | 'separate_dir';
  /** Per-width-breakpoint saved split layouts synced in app config. */
  layoutPresetsByTier?: LayoutPresetsByTier;
  /** Per-tab font size and word-wrap preferences (files preview, terminal), reset when the tab is closed. */
  paneDisplayPrefs?: PaneDisplayPrefsMap;
  platformPaths?: Partial<Record<PlatformKind, PlatformPathsConfig>>;
  watchDigestTemplate?: string;
  watchAiAnalysis?: WatchAiAnalysisConfig;
  syncPlansToKnowledgeFolder?: boolean;
  telegramConfig?: TelegramTriggerConfig;
  notificationChannels?: NotificationChannelConfig[];
  gitAuthorName?: string;
  gitAuthorEmail?: string;
  gitService?: GitServiceKind;
  gitServiceUrl?: string;
  gitServiceToken?: string;
  /** Multiple configured Git hosting connections (Service / Owner + device-local token). */
  gitConnections?: GitServiceConnection[];
  settingsSyncEnabled?: boolean;
  settingsSyncFilePath?: string;
  settingsSyncLastSyncedAt?: string;
  settingsSyncHistory?: SettingsSyncHistoryEntry[];
  telegramHookLogSyncMode?: 'local_only' | 'shared_sidecar';
  telegramHookLogFilePath?: string;
  keepAwakeDesktop: boolean;
  keepAwakeMode?: KeepAwakeMode;
  minimizeToTray: boolean;
  autostartEnabled: boolean;
  allowLocalShellTool: boolean;
  /** Global agent shell mode: off (code-only + commands in final report), ask (confirm each command), auto (automatic inside project root). */
  localShellToolMode?: LocalShellToolMode;
  /** Allow project_delete_directory to recursively delete non-empty folders (default false: empty directories only). */
  allowRecursiveDirDelete?: boolean;
  officeDocumentToolsEnabled?: boolean;
  showGitignoredFiles?: boolean;
  watchPostToChat?: boolean;
  showReleaseNotesInFeed?: boolean;
  maxAgentSteps: number;
  unlimitedAgentSteps?: boolean;
  /** Automatically proceed through nested/global plan stages after each completed stage (default false). */
  autonomousPlanExecution?: boolean;
  /** Delay in seconds before automatically starting the next plan stage (0 = no delay, 0..3600, default 60). */
  autonomousPlanDelaySec?: number;
  autoSelfLearn?: boolean;
  autoCompactThresholdPct?: number;
  modelContextOverrides?: Record<string, number>;
  modelReasoningOverrides?: Record<string, ReasoningEffort>;
  modelModalityOverrides?: Record<string, ModelModalityOverrides>;
  generationParams?: GenerationParams;
  promptTemplates?: PromptTemplatesConfig;
  webSearchEnabled: boolean;
  sendShortcut?: ComposerSendShortcut;
  soundsEnabled: boolean;
  notificationsEnabled: boolean;
  remoteHostEnabled: boolean;
  remoteHostAutoStart?: boolean;
  remoteHostPort: number;
  remoteHostToken?: string;
  remoteHostAllowRememberToken?: boolean;
  remoteClientDeviceName?: string;
  remoteConnectedHost: string | null;
  platform: PlatformKind;
  autoCheckUpdates: boolean;
  updateRepo: string;
}

export interface GodotImportReport {
  providersImported: number;
  projectsImported: number;
  mcpImported: number;
  slashImported: number;
  warnings: string[];
}
