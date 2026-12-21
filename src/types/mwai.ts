export type AppMode = 'chat' | 'agent';
export type AgentPolicy = 'auto' | 'plan' | 'build';
export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
export type ProviderStatus = 'ok' | 'limit' | 'unavailable';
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

export interface ModelCapabilityRecord {
  key: string;
  providerId: string;
  modelId: string;
  supportsThinking: boolean | null;
  supportedLevels: ReasoningEffort[];
  source: 'api_metadata' | 'heuristic' | 'observed';
  contextLength?: number;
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
  stepNumber?: number;
  stepIssueLabel?: string;
  toolCalls?: ToolCallTrace[];
  shellResult?: ShellCommandMessageResult;
  attachments?: AttachmentItem[];
  sourceDevice?: string;
  interrupted?: boolean;
}

export interface AttachmentItem {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'image' | 'code' | 'document';
  mimeType?: string;
  dataUrl?: string;
  dataBase64?: string;
  textContent?: string;
  previewText?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  autoTitled: boolean;
  systemPrompt: string;
  storageFile: string;
  updatedAt: string;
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
}

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'blocked' | 'skipped';

export interface PlanComment {
  id: string;
  author: 'ai' | 'user';
  stepId?: string;
  text: string;
  createdAt: string;
  acknowledged?: boolean;
}

export interface PlanStep {
  id: string;
  title: string;
  status: PlanStepStatus;
  aiNote?: string;
  verificationHint?: string;
  linkedStepNumbers?: number[];
}

export interface ProjectTaskPlan {
  id: string;
  title: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
  steps: PlanStep[];
  comments: PlanComment[];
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

export interface PromptTemplatesConfig {
  agentBaseTemplate: string;
  chatBaseTemplate: string;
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

export interface ProjectSession {
  id: string;
  name: string;
  rootPath: string;
  gitBranch: string;
  gitDirOverride?: string;
  policy: AgentPolicy;
  trustedAutoRelease?: boolean;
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
  ciWatch?: import('../core/ciWatcher').ProjectCiWatch | null;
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

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'http_sse' | 'stdio';
  target: string;
  enabled: boolean;
  learnedNotes?: string;
  authToken?: string;
}

export type SlashCommandExecutionMode = 'background' | 'terminal';

export interface SlashCommandConfig {
  command: string;
  description: string;
  category: 'builtin' | 'custom';
  runOnStartup?: boolean;
  agentAvailable?: boolean;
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
  gitAuthorName?: string;
  gitAuthorEmail?: string;
  gitService?: GitServiceKind;
  gitServiceUrl?: string;
  gitServiceToken?: string;
  settingsSyncEnabled?: boolean;
  settingsSyncFilePath?: string;
  settingsSyncLastSyncedAt?: string;
  keepAwakeDesktop: boolean;
  minimizeToTray: boolean;
  autostartEnabled: boolean;
  allowLocalShellTool: boolean;
  maxAgentSteps: number;
  unlimitedAgentSteps?: boolean;
  autoSelfLearn?: boolean;
  autoCompactThresholdPct?: number;
  generationParams?: GenerationParams;
  promptTemplates?: PromptTemplatesConfig;
  webSearchEnabled: boolean;
  soundsEnabled: boolean;
  notificationsEnabled: boolean;
  remoteHostEnabled: boolean;
  remoteHostPort: number;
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
