import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  autoGenerateChatTitle,
  canAcquireProviderSlot,
  isAgentToolAllowed,
  shouldKeepAwake,
} from './core/concurrency';
import { resolveBackAction, type BackNavigationSource } from './core/backStack';
import { matchGlobalHotkey } from './core/hotkeys';
import { parseMwaiGodotMigration } from './core/migration';
import {
  SEED_CHATS,
  SEED_LOGS,
  SEED_MCP_SERVERS,
  SEED_PROJECTS,
  SEED_PROVIDERS,
  SEED_SETTINGS,
  SEED_SLASH_COMMANDS,
} from './data/seedData';
import type {
  ActiveRequestSlot,
  AgentPolicy,
  AppMode,
  AttachmentItem,
  ChatSession,
  GodotImportReport,
  McpServerConfig,
  MessageItem,
  ProjectSession,
  ProviderConfig,
  ReasoningEffort,
  SettingsState,
  SlashCommandConfig,
  SystemLogEntry,
} from './types/mwai';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { MessageFeed } from './components/chat/MessageFeed';
import { Composer } from './components/chat/Composer';
import {
  AgentSidePanel,
  AgentWorkspaceBar,
  type AgentSidePanelTab,
} from './components/agent/AgentWorkspaceBar';
import { formatError, invokeBackend, isTauriRuntime } from './api/transport';
import {
  buildAgentSystemPrompt,
  extractAgentToolCalls,
  formatToolResultMessage,
  hasMutatingFileTool,
  MAX_AGENT_LOOP_STEPS,
  MAX_TRUNCATED_RETRIES,
  type AgentToolExecutionResult,
} from './core/agentLoop';
import {
  buildOpenAiMessages,
  fetchProviderModelsWeb,
  mapRustProviderToUi,
  mapUiProviderToRust,
  maskApiKey,
  type RustProviderConfig,
  type StartStreamResponse,
  type StreamSnapshot,
} from './core/llmClient';
import {
  buildProjectFileTree,
  mapRustChatToUi,
  mapRustProjectToUi,
  mapUiChatToRust,
  type RustChatSession,
  type RustGitStatusSummary,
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
import { ChatMetaModal } from './components/modals/ChatMetaModal';
import { MigrationModal } from './components/modals/MigrationModal';
import { SettingsDrawer, type SettingsSection } from './components/modals/SettingsDrawer';
import { ProjectPickerModal } from './components/modals/ProjectPickerModal';
import { ReleaseNotesModal, type ReleaseNotesModalMode } from './components/modals/ReleaseNotesModal';

const STORAGE_KEY = 'mwai_workspace_v1';
const LAST_SEEN_VERSION_KEY = 'mwai_last_seen_version';

interface PersistedWorkspace {
  mode: AppMode;
  chats: ChatSession[];
  activeChatId: string;
  projects: ProjectSession[];
  activeProjectId: string;
  providers: ProviderConfig[];
  selectedProviderId: string;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  settings: SettingsState;
}

function loadWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
      if (Array.isArray(parsed.chats) && parsed.chats.length > 0 && Array.isArray(parsed.providers)) {
        return {
          mode: parsed.mode === 'agent' ? 'agent' : 'chat',
          chats: parsed.chats,
          activeChatId: parsed.activeChatId || parsed.chats[0].id,
          projects: Array.isArray(parsed.projects) && parsed.projects.length > 0 ? parsed.projects : SEED_PROJECTS,
          activeProjectId: parsed.activeProjectId || (parsed.projects?.[0]?.id ?? SEED_PROJECTS[0].id),
          providers: parsed.providers.length > 0 ? parsed.providers : SEED_PROVIDERS,
          selectedProviderId: parsed.selectedProviderId || SEED_PROVIDERS[0].id,
          selectedModel: parsed.selectedModel || SEED_PROVIDERS[0].models[0],
          reasoningEffort: parsed.reasoningEffort || 'medium',
          mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : SEED_MCP_SERVERS,
          slashCommands: Array.isArray(parsed.slashCommands) ? parsed.slashCommands : SEED_SLASH_COMMANDS,
          settings: { ...SEED_SETTINGS, ...(parsed.settings || {}) },
        };
      }
    }
  } catch {
    // Fallback to clean seed workspace
  }
  return {
    mode: 'chat',
    chats: SEED_CHATS,
    activeChatId: SEED_CHATS[0].id,
    projects: SEED_PROJECTS,
    activeProjectId: SEED_PROJECTS[0].id,
    providers: SEED_PROVIDERS,
    selectedProviderId: SEED_PROVIDERS[0].id,
    selectedModel: SEED_PROVIDERS[0].models[0],
    reasoningEffort: 'medium',
    mcpServers: SEED_MCP_SERVERS,
    slashCommands: SEED_SLASH_COMMANDS,
    settings: SEED_SETTINGS,
  };
}

function formatTime(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
}

function formatFullTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

export default function App() {
  const initial = useMemo(() => loadWorkspace(), []);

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

  const [activeSlots, setActiveSlots] = useState<ActiveRequestSlot[]>([]);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [agentSideTab, setAgentSideTab] = useState<AgentSidePanelTab>('files');
  const [pinnedFiles, setPinnedFiles] = useState(true);
  const [editingChat, setEditingChat] = useState<ChatSession | null>(null);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('hub');
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [currentVersion, setCurrentVersion] = useState<string>(FALLBACK_APP_VERSION);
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
  const previewKeysRef = useRef<Map<string, string>>(new Map());
  const autoCheckRanRef = useRef(false);

  // Persist workspace to localStorage
  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        mode,
        chats,
        activeChatId,
        projects,
        activeProjectId,
        providers,
        selectedProviderId,
        selectedModel,
        reasoningEffort,
        mcpServers,
        slashCommands,
        settings,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [
    mode,
    chats,
    activeChatId,
    projects,
    activeProjectId,
    providers,
    selectedProviderId,
    selectedModel,
    reasoningEffort,
    mcpServers,
    slashCommands,
    settings,
  ]);

  // Apply Dark/Light/System theme to <html> and Android native system bars
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark =
      settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
    setNativeSystemBarTheme(isDark);
  }, [settings.theme]);

  // Cleanup active timers on unmount
  useEffect(() => {
    const timers = streamTimersRef.current;
    return () => {
      timers.forEach((t) => clearInterval(t));
      timers.clear();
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

  const hydrateProjectDetails = async (projectId: string) => {
    if (!isTauriRuntime()) return;
    try {
      const [entries, gitSummary] = await Promise.all([
        invokeBackend<RustProjectFileEntry[]>('list_project_files', { projectId }).catch(() => null),
        invokeBackend<RustGitStatusSummary>('get_project_git_status', { projectId }).catch(() => null),
      ]);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          return {
            ...p,
            files: entries ? buildProjectFileTree(entries) : p.files,
            gitBranch: gitSummary?.branch || p.gitBranch,
          };
        }),
      );
    } catch (err) {
      appendLog('warn', 'project::fs', formatError(err, 'Не удалось прочитать проект'));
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
      if (!silent) {
        setUpdateError(msg);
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
          const snap = await invokeBackend<{
            chats_dir?: string;
            providers?: RustProviderConfig[];
            chats?: RustChatSession[];
            projects?: RustProjectEntry[];
            minimize_to_tray?: boolean;
            autostart_enabled?: boolean;
            is_desktop?: boolean;
          }>('get_workspace_snapshot');
          if (
            !cancelled &&
            (detectedPlatform ||
              snap?.chats_dir ||
              typeof snap?.minimize_to_tray === 'boolean' ||
              typeof snap?.autostart_enabled === 'boolean')
          ) {
            setSettings((prev) => ({
              ...prev,
              platform:
                detectedPlatform ?? (snap?.is_desktop === false ? 'android' : prev.platform),
              chatsFolder: snap?.chats_dir || prev.chatsFolder,
              minimizeToTray:
                typeof snap?.minimize_to_tray === 'boolean'
                  ? snap.minimize_to_tray
                  : prev.minimizeToTray,
              autostartEnabled:
                typeof snap?.autostart_enabled === 'boolean'
                  ? snap.autostart_enabled
                  : prev.autostartEnabled,
            }));
          }
          if (!cancelled && Array.isArray(snap?.providers) && snap.providers.length > 0) {
            const mapped = snap.providers.map(mapRustProviderToUi);
            setProviders(mapped);
            setSelectedProviderId((prev) =>
              mapped.some((p) => p.id === prev) ? prev : mapped[0].id,
            );
            setSelectedModel((prev) => {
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
            const mappedProjects = snap.projects.map(mapRustProjectToUi);
            setProjects(mappedProjects);
            setActiveProjectId((prev) =>
              mappedProjects.some((p) => p.id === prev) ? prev : mappedProjects[0].id,
            );
            void hydrateProjectDetails(mappedProjects[0].id);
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
          const result = isTauriRuntime()
            ? await invokeBackend<UpdateCheckResult>('check_for_updates', { repo })
            : await checkForUpdatesWeb(repo, resolvedVersion, settings.platform);
          if (!cancelled && result) {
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
            const msg = formatError(err, 'offline');
            appendLog('warn', 'updater', `Автопроверка обновлений пропущена: ${msg}`);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.autoCheckUpdates, settings.platform, settings.updateRepo]);

  const handleOpenExternalUrl = async (url: string) => {
    if (!url.startsWith('https://')) return;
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
  const currentScopeId = mode === 'chat' ? activeChat.id : activeProject.id;
  const currentScopeSlot = activeSlots.find(
    (s) => s.scopeType === mode && s.scopeId === currentScopeId,
  );
  const keepAwakeActive = shouldKeepAwake(
    settings.keepAwakeDesktop,
    settings.platform,
    activeSlots,
  );

  const wallpaperClass =
    settings.wallpaper === 'grid'
      ? 'wallpaper-grid'
      : settings.wallpaper === 'dots'
        ? 'wallpaper-dots'
        : settings.wallpaper === 'topo'
          ? 'wallpaper-topo'
          : '';

  const updateMessagesForScope = (
    scopeType: AppMode,
    scopeId: string,
    updater: (prev: MessageItem[]) => MessageItem[],
  ) => {
    if (scopeType === 'chat') {
      setChats((prev) =>
        prev.map((c) =>
          c.id === scopeId
            ? { ...c, updatedAt: formatTime(), messages: updater(c.messages) }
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
    if (isTauriRuntime()) {
      void invokeBackend('stop_llm_request', { requestId }).catch(() => {});
    }
    const slot = activeSlots.find((s) => s.requestId === requestId);
    setActiveSlots((prev) => prev.filter((s) => s.requestId !== requestId));
    if (slot) {
      updateMessagesForScope(slot.scopeType, slot.scopeId, (msgs) =>
        msgs.map((m, idx) =>
          idx === msgs.length - 1 && m.role === 'assistant'
            ? { ...m, interrupted: true }
            : m,
        ),
      );
      appendLog('warn', 'llm::stream', `Генерация остановлена вручную (${slot.scopeTitle})`);
    }
  };

  const handleUpdateProvider = (provId: string, patch: Partial<ProviderConfig>) => {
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

  const handleRefreshProviderModels = async (
    providerId: string,
    baseUrlOverride?: string,
  ): Promise<string> => {
    const target = providers.find((p) => p.id === providerId);
    if (!target) throw new Error('Провайдер не найден');
    const urlToUse = baseUrlOverride?.trim() || target.baseUrl;

    if (isTauriRuntime()) {
      const updatedRust = await invokeBackend<RustProviderConfig>('refresh_provider_models', {
        providerId,
        baseUrlOverride: urlToUse,
      });
      if (!updatedRust) throw new Error('Backend не вернул список моделей');
      const mapped = mapRustProviderToUi(updatedRust);
      setProviders((prev) => prev.map((p) => (p.id === providerId ? mapped : p)));
      if (selectedProviderId === providerId && !mapped.models.includes(selectedModel)) {
        setSelectedModel(mapped.models[0]);
      }
      appendLog(
        'info',
        'llm::models',
        `Обновлён список моделей ${mapped.name}: ${mapped.models.length} шт. (n_ctx ${mapped.contextLength})`,
      );
      return `Загружено моделей: ${mapped.models.length} (n_ctx ${mapped.contextLength.toLocaleString('ru-RU')})`;
    }

    const sessionKey = previewKeysRef.current.get(providerId);
    const result = await fetchProviderModelsWeb(urlToUse, sessionKey);
    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId
          ? {
              ...p,
              baseUrl: urlToUse,
              models: result.models,
              contextLength: result.contextLength ?? p.contextLength,
            }
          : p,
      ),
    );
    if (selectedProviderId === providerId && !result.models.includes(selectedModel)) {
      setSelectedModel(result.models[0]);
    }
    return `Загружено моделей: ${result.models.length}`;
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
    previewKeysRef.current.delete(providerId);
    if (isTauriRuntime()) {
      void invokeBackend('delete_provider', { providerId }).catch(() => {});
    }
    showToast('Провайдер удалён');
  };

  const handleCreateChat = () => {
    const id = `chat-${Date.now()}`;
    const nextChat: ChatSession = {
      id,
      title: 'Новый чат',
      autoTitled: true,
      systemPrompt: '',
      storageFile: `${settings.chatsFolder}/${id}.json`,
      updatedAt: formatTime(),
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

  const handleUpdateSettings = (patch: Partial<SettingsState>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (isTauriRuntime() && typeof patch.minimizeToTray === 'boolean') {
      void invokeBackend('set_minimize_to_tray', { enabled: patch.minimizeToTray }).catch((err) => {
        showToast(`Не удалось сохранить настройку трея: ${formatError(err, 'ошибка записи')}`);
      });
    }
    if (isTauriRuntime() && typeof patch.autostartEnabled === 'boolean') {
      const requested = patch.autostartEnabled;
      void invokeBackend<boolean>('set_autostart_enabled', { enabled: requested })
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
        });
    }
    if (isTauriRuntime() && typeof patch.keepAwakeDesktop === 'boolean') {
      void invokeBackend('set_keep_awake_enabled', { enabled: patch.keepAwakeDesktop }).catch(() => {
        // Non-fatal on Android or headless builds
      });
    }
  };

  const handleBackNavigation = (source: BackNavigationSource): boolean => {
    const action = resolveBackAction(
      {
        releaseNotesOpen,
        migrationOpen,
        projectPickerOpen,
        editingChatOpen: editingChat !== null,
        settingsOpen,
        settingsSection,
        sidebarMobileOpen,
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

  // Global desktop hotkeys (layout-independent: Ctrl+Q/Й, Ctrl+N/Т, Ctrl+,/Б, Ctrl+Shift+M/Ь, plus Escape back stack)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (handleBackNavigation('escape')) {
          e.preventDefault();
        }
        return;
      }
      if (!isDesktopPlatform(settings.platform)) return;
      const action = matchGlobalHotkey(e);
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
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      if (next.length === 0) return prev;
      if (activeChatId === chatId) {
        setActiveChatId(next[0].id);
      }
      return next;
    });
    if (isTauriRuntime()) {
      void invokeBackend('delete_chat_session', { chatId }).catch((err) => {
        appendLog('warn', 'chats::disk', formatError(err, 'Не удалось удалить чат с диска'));
      });
    }
    showToast('Чат удалён из локальной папки');
  };

  const handleSlashCommand = (rawText: string): boolean => {
    const [cmd] = rawText.trim().split(/\s+/);
    const lower = cmd.toLowerCase();

    if (lower === '/clear') {
      updateMessagesForScope(mode, currentScopeId, () => []);
      showToast('Лента очищена');
      return true;
    }
    if (lower === '/compact') {
      updateMessagesForScope(mode, currentScopeId, (msgs) =>
        msgs.map((m, i) => ({ ...m, inContext: i >= msgs.length - 4 })),
      );
      showToast('Контекст сжат до последних 4 сообщений');
      return true;
    }
    if (lower === '/auto' || lower === '/plan' || lower === '/build') {
      const nextPol = lower.slice(1) as AgentPolicy;
      setProjects((prev) =>
        prev.map((p) => (p.id === activeProject.id ? { ...p, policy: nextPol } : p)),
      );
      setMode('agent');
      showToast(`Политика агента переключена на ${nextPol.toUpperCase()}`);
      return true;
    }
    if (lower === '/remote') {
      setSettingsOpen(true);
      return true;
    }
    if (lower === '/project') {
      setProjectPickerOpen(true);
      return true;
    }
    if (lower === '/status' || lower === '/help') {
      const helpContent =
        lower === '/help'
          ? `### Встроенные слэш-команды\n\n${slashCommands
              .map((c) => `- \`${c.command}\` — ${c.description}`)
              .join('\n')}`
          : `### Статус рабочей станции mwai\n\n- **Активных параллельных запросов:** ${activeSlots.length}\n- **Desktop Keep-Awake:** ${keepAwakeActive ? 'Активен (экран не погаснет)' : settings.keepAwakeDesktop ? 'Ожидание (включится при запросе)' : 'Отключён'}\n- **Платформа:** ${settings.platform}\n- **Папка чатов:** \`${settings.chatsFolder}\``;
      updateMessagesForScope(mode, currentScopeId, (prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          model: 'mwai-system',
          createdAt: formatTime(),
          inContext: false,
          temporaryContext: false,
          content: helpContent,
        },
      ]);
      return true;
    }
    return false;
  };

  const handleSendMessage = (payload: {
    text: string;
    noContext: boolean;
    tempContext: boolean;
    attachments: AttachmentItem[];
    interrupt?: boolean;
  }) => {
    if (payload.text.startsWith('/') && handleSlashCommand(payload.text)) {
      return;
    }

    if (payload.interrupt && currentScopeSlot) {
      stopRequest(currentScopeSlot.requestId);
    }

    const provider = providers.find((p) => p.id === selectedProviderId) || providers[0];
    const check = canAcquireProviderSlot(provider, activeSlots);
    if (!check.allowed) {
      showToast(check.reason || 'Провайдер занят');
      return;
    }

    const scopeType = mode;
    const scopeId = currentScopeId;
    const scopeTitle = scopeType === 'chat' ? activeChat.title : activeProject.name;
    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    // Auto-title new chat on first prompt
    if (scopeType === 'chat' && activeChat.autoTitled && activeChat.messages.length === 0) {
      const nextTitle = autoGenerateChatTitle(payload.text);
      setChats((prev) =>
        prev.map((c) => (c.id === scopeId ? { ...c, title: nextTitle, autoTitled: false } : c)),
      );
    }

    const userMsg: MessageItem = {
      id: userMsgId,
      role: 'user',
      content: payload.text,
      createdAt: formatTime(),
      inContext: !payload.noContext && !payload.tempContext,
      temporaryContext: payload.tempContext,
      attachments: payload.attachments.length > 0 ? payload.attachments : undefined,
    };

    const isAgentPlanBlocked =
      scopeType === 'agent' &&
      activeProject.policy === 'plan' &&
      /(исправ|запиш|удал|edit|write|commit|push|создай файл)/i.test(payload.text);

    const plannedTool = isAgentPlanBlocked ? 'project_edit_file' : 'project_read_file';
    const toolAllowed = isAgentToolAllowed(activeProject.policy, plannedTool);

    const fullResponseText =
      scopeType === 'chat'
        ? `Ответ сформирован моделью **${selectedModel}** (${provider.name}, reasoning: \`${reasoningEffort}\`).\n\nВы запросили: *«${payload.text}»*.\n\n${
            activeChat.systemPrompt
              ? `Учтён внутренний системный промпт этого чата.\n\n`
              : ''
          }Этот поток выполняется независимо: вы можете прямо сейчас переключиться в другой чат или в режим **Агент** и запустить параллельную задачу.`
        : !toolAllowed
          ? `Режим **Plan** активно заблокировал мутирующий вызов \`${plannedTool}\`.\n\n### Предложенный план действий\n1. Проанализировать затронутые модули проекта \`${activeProject.name}\`.\n2. После переключения политики в **Auto** или **Build** применить правки с последующей проверкой \`cargo check\`.`
          : `Шаг выполнен в проекте **${activeProject.name}** (политика \`${activeProject.policy}\`).\n\n\`\`\`diff src-tauri/src/app_state.rs\n@@ -42,3 +42,4 @@\n     pub concurrency: ConcurrencyManager,\n     pub keep_awake: KeepAwakeCoordinator,\n+    // Verified parallel slot isolation for ${activeProject.name}\n }\n\`\`\`\n\nИзменения проверены без конфликтов.`;

    const isNativeChatStream = isTauriRuntime() && scopeType === 'chat';
    const isNativeAgentLoop = isTauriRuntime() && scopeType === 'agent';

    if (isNativeAgentLoop) {
      const targetProject = activeProject;
      const baseStep = targetProject.messages.length;
      const filesSummary = targetProject.files.map((f) => f.path);
      const agentSystemPrompt = buildAgentSystemPrompt({
        projectName: targetProject.name,
        rootPath: targetProject.rootPath,
        policy: targetProject.policy,
        filesSummary,
      });
      const conversation = buildOpenAiMessages(
        targetProject.messages,
        payload.text,
        agentSystemPrompt,
        { noContext: payload.noContext, tempContext: payload.tempContext },
      );

      updateMessagesForScope(scopeType, scopeId, (prev) => [...prev, userMsg]);

      void (async () => {
        let truncatedRetries = 0;
        let stoppedByUser = false;

        for (let stepIdx = 0; stepIdx < MAX_AGENT_LOOP_STEPS; stepIdx++) {
          if (stoppedByUser) break;
          const stepMsgId = `a-${Date.now()}-${stepIdx}`;
          const stepNumber = baseStep + stepIdx + 1;

          const stepMsg: MessageItem = {
            id: stepMsgId,
            role: 'assistant',
            model: selectedModel,
            providerId: provider.id,
            createdAt: formatTime(),
            inContext: !payload.noContext,
            temporaryContext: payload.tempContext,
            stepNumber,
            content: '',
          };
          updateMessagesForScope(scopeType, scopeId, (prev) => [...prev, stepMsg]);

          let snap: StreamSnapshot | null = null;
          let nativeReqId = '';
          try {
            const started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
              providerId: provider.id,
              model: selectedModel,
              messages: conversation,
              reasoningEffort,
              scopeId,
            });
            if (!started) throw new Error('Не удалось запустить поток LLM для агента');

            nativeReqId = started.request_id;
            setActiveSlots((prev) => [
              ...prev,
              {
                requestId: nativeReqId,
                providerId: provider.id,
                model: selectedModel,
                scopeType,
                scopeId,
                scopeTitle,
                startedAt: Date.now(),
              },
            ]);
            appendLog(
              'info',
              'agent::loop',
              `Шаг ${stepNumber}: ${selectedModel} (${targetProject.name}, policy=${targetProject.policy})`,
            );

            snap = await new Promise<StreamSnapshot | null>((resolve) => {
              const pollTimer = setInterval(async () => {
                try {
                  const cur = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
                    requestId: nativeReqId,
                  });
                  if (!cur) return;
                  updateMessagesForScope(scopeType, scopeId, (prev) =>
                    prev.map((m) =>
                      m.id === stepMsgId
                        ? {
                            ...m,
                            content:
                              cur.status === 'error'
                                ? `${cur.content}\n\n**Ошибка LLM:** ${cur.error || 'неизвестный сбой'}`.trim()
                                : cur.content,
                            thinking: cur.reasoning || m.thinking,
                            interrupted: cur.status === 'stopped',
                            tokensUsed: cur.tokens_used > 0 ? cur.tokens_used : undefined,
                            tokPerSec: cur.tok_per_sec > 0 ? cur.tok_per_sec : undefined,
                          }
                        : m,
                    ),
                  );
                  if (cur.status !== 'streaming') {
                    clearInterval(pollTimer);
                    streamTimersRef.current.delete(nativeReqId);
                    setActiveSlots((prev) => prev.filter((s) => s.requestId !== nativeReqId));
                    resolve(cur);
                  }
                } catch {
                  // Ignore transient poll error
                }
              }, 120);
              streamTimersRef.current.set(nativeReqId, pollTimer);
            });
          } catch (err) {
            const msg = formatError(err, 'Ошибка запуска шага агента');
            if (nativeReqId) {
              setActiveSlots((prev) => prev.filter((s) => s.requestId !== nativeReqId));
            }
            updateMessagesForScope(scopeType, scopeId, (prev) =>
              prev.map((m) =>
                m.id === stepMsgId
                  ? { ...m, content: `**Ошибка запуска агента:** ${msg}` }
                  : m,
              ),
            );
            appendLog('error', 'agent::loop', msg);
            showToast(msg);
            break;
          }

          if (!snap || snap.status === 'stopped') {
            stoppedByUser = true;
            break;
          }
          if (snap.status === 'error') {
            appendLog('error', 'agent::loop', snap.error || 'Ошибка LLM');
            break;
          }

          const parsed = extractAgentToolCalls(snap.content);
          const cleanVisible = parsed.visibleText.trim() || (parsed.toolCalls.length > 0 ? '' : snap.content);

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
                      thinking: parsed.thinking || m.thinking,
                      content: cleanVisible || 'Вызов инструмента оборвался до закрытия тега </tool_call>.',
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
              const triggerText = `Системный триггер #${truncatedRetries} (truncated tool call): предыдущий вызов инструмента был оборван. Повтори корректный <tool_call>{"name": "...", "args": {...}}</tool_call> полностью.`;
              updateMessagesForScope(scopeType, scopeId, (prev) => [
                ...prev,
                {
                  id: `sys-tr-${Date.now()}-${stepIdx}`,
                  role: 'user',
                  isSystemTrigger: true,
                  systemTriggerSummary: '⚙️ Система: Обнаружен оборванный вызов инструмента — запрошен повторный валидный вызов',
                  content: triggerText,
                  createdAt: formatTime(),
                  inContext: false,
                  temporaryContext: false,
                },
              ]);
              conversation.push({ role: 'user', content: triggerText });
              continue;
            }
            break;
          }

          truncatedRetries = 0;

          if (parsed.toolCalls.length === 0) {
            updateMessagesForScope(scopeType, scopeId, (prev) =>
              prev.map((m) =>
                m.id === stepMsgId
                  ? { ...m, thinking: parsed.thinking || m.thinking, content: cleanVisible }
                  : m,
              ),
            );
            break;
          }

          // Display pending tool cards immediately
          const toolCards = parsed.toolCalls.map((tc, tIdx) => ({
            id: `tc-${Date.now()}-${stepIdx}-${tIdx}`,
            toolName: tc.name,
            timestamp: formatFullTime(),
            status: 'running' as const,
            summary: `Выполняется ${tc.name}…`,
            argsPreview: JSON.stringify(tc.args).slice(0, 260),
          }));

          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === stepMsgId
                ? {
                    ...m,
                    thinking: parsed.thinking || m.thinking,
                    content: cleanVisible,
                    toolCalls: toolCards,
                  }
                : m,
            ),
          );

          const observations: string[] = [];
          const completedCards: Array<{ toolName: string; status: string }> = [];

          for (let tIdx = 0; tIdx < parsed.toolCalls.length; tIdx++) {
            const tc = parsed.toolCalls[tIdx];
            const cardId = toolCards[tIdx].id;
            let execResult: AgentToolExecutionResult;
            try {
              const res = await invokeBackend<AgentToolExecutionResult>('execute_agent_tool', {
                projectId: targetProject.id,
                policy: targetProject.policy,
                toolName: tc.name,
                args: tc.args,
              });
              execResult = res || {
                status: 'error',
                tool_name: tc.name,
                summary: 'Пустой ответ от диспетчера инструментов',
                output: '',
              };
            } catch (err) {
              execResult = {
                status: 'error',
                tool_name: tc.name,
                summary: `Ошибка выполнения ${tc.name}`,
                output: formatError(err, 'unknown error'),
              };
            }

            completedCards.push({ toolName: tc.name, status: execResult.status });
            observations.push(formatToolResultMessage(execResult));
            appendLog(
              execResult.status === 'ok' ? 'info' : 'warn',
              'agent::tool',
              `${tc.name} → ${execResult.status}: ${execResult.summary}`,
            );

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
                            }
                          : c,
                      ),
                    }
                  : m,
              ),
            );
          }

          if (hasMutatingFileTool(completedCards)) {
            void hydrateProjectDetails(targetProject.id);
          }

          conversation.push({ role: 'assistant', content: snap.content });
          conversation.push({ role: 'user', content: observations.join('\n\n') });
        }
      })();
      return;
    }

    const thinkingText = isNativeChatStream || reasoningEffort === 'none'
      ? undefined
      : scopeType === 'chat'
        ? `Режим Чат (${provider.name}): агентные инструменты не подключаются, формирую прямой структурированный ответ.`
        : `Режим Агент (${activeProject.name}, политика ${activeProject.policy}): проверяю разрешённые инструменты и формирую пошаговую карточку.`;

    const assistantMsg: MessageItem = {
      id: assistantMsgId,
      role: 'assistant',
      model: selectedModel,
      providerId: provider.id,
      createdAt: formatTime(),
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
                  ? `Чтение контекста проекта ${activeProject.name}`
                  : 'Отклонено политикой Plan (только чтение)',
                argsPreview: `{"project": "${activeProject.name}"}`,
              },
            ]
          : undefined,
      content: '',
    };

    updateMessagesForScope(scopeType, scopeId, (prev) => [...prev, userMsg, assistantMsg]);

    // Real OpenAI-compatible SSE streaming in native Tauri runtime (Chat mode)
    if (isTauriRuntime() && scopeType === 'chat') {
      const openAiMessages = buildOpenAiMessages(
        activeChat.messages,
        payload.text,
        activeChat.systemPrompt,
        { noContext: payload.noContext, tempContext: payload.tempContext },
      );

      void (async () => {
        try {
          const started = await invokeBackend<StartStreamResponse>('start_llm_stream', {
            providerId: provider.id,
            model: selectedModel,
            messages: openAiMessages,
            reasoningEffort,
            scopeId,
          });
          if (!started) throw new Error('Не удалось запустить поток LLM');

          const nativeReqId = started.request_id;
          setActiveSlots((prev) => [
            ...prev,
            {
              requestId: nativeReqId,
              providerId: provider.id,
              model: selectedModel,
              scopeType,
              scopeId,
              scopeTitle,
              startedAt: Date.now(),
            },
          ]);
          appendLog(
            'info',
            'llm::stream',
            `Запущен реальный поток ${selectedModel} (${provider.name}) в «${scopeTitle}»`,
          );

          const pollTimer = setInterval(async () => {
            try {
              const snap = await invokeBackend<StreamSnapshot | null>('poll_llm_stream', {
                requestId: nativeReqId,
              });
              if (!snap) return;

              updateMessagesForScope(scopeType, scopeId, (prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content:
                          snap.status === 'error'
                            ? `${snap.content}\n\n**Ошибка LLM:** ${snap.error || 'неизвестный сбой'}`.trim()
                            : snap.content,
                        thinking: snap.reasoning || m.thinking,
                        interrupted: snap.status === 'stopped',
                        tokensUsed: snap.tokens_used > 0 ? snap.tokens_used : undefined,
                        tokPerSec: snap.tok_per_sec > 0 ? snap.tok_per_sec : undefined,
                      }
                    : m,
                ),
              );

              if (snap.status !== 'streaming') {
                clearInterval(pollTimer);
                streamTimersRef.current.delete(nativeReqId);
                setActiveSlots((prev) => prev.filter((s) => s.requestId !== nativeReqId));
                setChats((prev) => {
                  const finished = prev.find((c) => c.id === scopeId);
                  if (finished) persistChatToDisk(finished);
                  return prev;
                });
                if (snap.status === 'error' && snap.error) {
                  appendLog('error', 'llm::stream', snap.error);
                  showToast(`Ошибка LLM: ${snap.error}`);
                }
              }
            } catch {
              // Ignore transient poll error
            }
          }, 120);

          streamTimersRef.current.set(nativeReqId, pollTimer);
        } catch (err) {
          const msg = formatError(err, 'Ошибка запуска LLM');
          updateMessagesForScope(scopeType, scopeId, (prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: `**Ошибка подключения к модели:** ${msg}` }
                : m,
            ),
          );
          appendLog('error', 'llm::stream', msg);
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
    setActiveSlots((prev) => [...prev, slot]);
    appendLog(
      'info',
      'llm::stream',
      `Запущен запрос ${selectedModel} (${provider.name}) в «${scopeTitle}»`,
    );

    const chunks = fullResponseText.match(/.{1,18}/gs) || [fullResponseText];
    let cursor = 0;

    const timer = setInterval(() => {
      cursor += 1;
      const partial = chunks.slice(0, cursor).join('');
      const done = cursor >= chunks.length;

      updateMessagesForScope(scopeType, scopeId, (prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: partial,
                tokensUsed: done ? Math.max(84, Math.round(fullResponseText.length / 3.2)) : undefined,
                tokPerSec: done ? (provider.isOnline ? 86.5 : 64.2) : undefined,
                toolCalls:
                  done && m.toolCalls
                    ? m.toolCalls.map((tc) =>
                        tc.status === 'running' ? { ...tc, status: 'ok' } : tc,
                      )
                    : m.toolCalls,
              }
            : m,
        ),
      );

      if (done) {
        clearInterval(timer);
        streamTimersRef.current.delete(requestId);
        setActiveSlots((prev) => prev.filter((s) => s.requestId !== requestId));
      }
    }, 90);

    streamTimersRef.current.set(requestId, timer);
  };

  const handleToggleContext = (msgId: string, kind: 'permanent' | 'temporary') => {
    updateMessagesForScope(mode, currentScopeId, (prev) => {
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
    updateMessagesForScope(mode, currentScopeId, (prev) => {
      const next = prev.filter((m) => m.id !== msgId);
      if (mode === 'chat') {
        persistChatToDisk({ ...activeChat, messages: next });
      }
      return next;
    });
  };

  const handleContinueFromInterrupt = (msgId: string) => {
    updateMessagesForScope(mode, currentScopeId, (prev) => {
      const next = prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              interrupted: false,
              content: `${m.content}\n\n*(Продолжение с места обрыва завершено корректно.)*`,
            }
          : m,
      );
      if (mode === 'chat') {
        persistChatToDisk({ ...activeChat, messages: next });
      }
      return next;
    });
    showToast('Ответ догенерирован с места обрыва');
  };

  const handleResolveApproval = (approvalId: string, decision: 'approved' | 'rejected') => {
    const target = activeProject.approvals.find((a) => a.id === approvalId);
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProject.id
          ? {
              ...p,
              approvals: p.approvals.map((a) =>
                a.id === approvalId ? { ...a, status: decision } : a,
              ),
              messages: [
                ...p.messages,
                {
                  id: `appr-log-${Date.now()}`,
                  role: 'user',
                  isSystemTrigger: true,
                  systemTriggerSummary: `⚙️ Система: Решение пользователя по «${target?.command || 'Git'}» — ${decision === 'approved' ? 'Одобрено' : 'Отклонено'}`,
                  content: `RepoBoundaryLock: команда \`${target?.command}\` ${decision === 'approved' ? 'разрешена пользователем' : 'отклонена пользователем'}.`,
                  createdAt: formatTime(),
                  inContext: false,
                  temporaryContext: false,
                },
              ],
            }
          : p,
      ),
    );
    appendLog(
      'info',
      'git::boundary',
      `Approval ${decision}: ${target?.command || approvalId}`,
    );
  };

  const handleRunPtyCommand = (command: string) => {
    if (isTauriRuntime() && command.startsWith('git status')) {
      const projId = activeProject.id;
      void (async () => {
        try {
          const summary = await invokeBackend<RustGitStatusSummary>('get_project_git_status', {
            projectId: projId,
          });
          const out = summary?.raw || `## ${summary?.branch || 'main'}`;
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projId
                ? {
                    ...p,
                    gitBranch: summary?.branch || p.gitBranch,
                    ptyLines: [...p.ptyLines, `$ ${command}`, out],
                  }
                : p,
            ),
          );
        } catch (err) {
          const msg = formatError(err, 'Ошибка git status');
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projId ? { ...p, ptyLines: [...p.ptyLines, `$ ${command}`, msg] } : p,
            ),
          );
        }
      })();
      return;
    }

    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id) return p;
        if (command === 'clear') {
          return { ...p, ptyLines: [] };
        }
        let output = `Выполнено в ${p.rootPath}`;
        if (command.startsWith('git status')) {
          output = `## ${p.gitBranch}...origin/${p.gitBranch} (working tree clean)`;
        } else if (command.startsWith('cargo check')) {
          output = '    Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.84s (0 warnings)';
        } else if (command === 'ls' || command === 'dir') {
          output = p.files.map((f) => f.name).join('   ');
        }
        return {
          ...p,
          ptyLines: [...p.ptyLines, `$ ${command}`, output],
        };
      }),
    );
  };

  const handleReadProjectFile = async (relativePath: string): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    return invokeBackend<string>('read_project_file', {
      projectId: activeProject.id,
      relativePath,
    });
  };

  const handleGodotImport = (
    rawJson: string,
  ): { ok: true; report: GodotImportReport } | { ok: false; error: string } => {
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

  const handleCreateProject = (data: {
    name: string;
    rootPath: string;
    gitDirOverride?: string;
  }) => {
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const created = await invokeBackend<RustProjectEntry>('add_project', {
            name: data.name,
            rootPath: data.rootPath,
            gitDirOverride: data.gitDirOverride || null,
          });
          if (!created) throw new Error('Backend не вернул проект');
          const nextProj = mapRustProjectToUi(created);
          setProjects((prev) => [nextProj, ...prev.filter((p) => p.id !== nextProj.id)]);
          setActiveProjectId(nextProj.id);
          setMode('agent');
          showToast(`Проект «${nextProj.name}» сохранён`);
          void hydrateProjectDetails(nextProj.id);
        } catch (err) {
          const msg = formatError(err, 'Не удалось добавить проект');
          appendLog('error', 'project::add', msg);
          showToast(msg);
        }
      })();
      return;
    }

    const nextProj: ProjectSession = {
      id: `proj-${Date.now()}`,
      name: data.name,
      rootPath: data.rootPath,
      gitBranch: 'main',
      gitDirOverride: data.gitDirOverride,
      policy: 'auto',
      hasAgentsMd: false,
      agentsFilesCount: 0,
      previewRunning: false,
      previewHtml: `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0;"><h2>${data.name}</h2><p>HTML-демо (.mwai_preview/) готово к запуску.</p></body></html>`,
      files: [
        {
          path: 'README.md',
          name: 'README.md',
          kind: 'file',
          language: 'markdown',
          sizeBytes: 120,
          content: `# ${data.name}\n\nПуть: ${data.rootPath}`,
        },
      ],
      messages: [],
      approvals: [],
      ptyLines: [`$ cd "${data.rootPath}"`, 'Готово к работе в режиме Агент'],
    };
    setProjects((prev) => [nextProj, ...prev]);
    setActiveProjectId(nextProj.id);
    setMode('agent');
    showToast(`Проект «${data.name}» добавлен`);
  };

  const currentMessages = mode === 'chat' ? activeChat.messages : activeProject.messages;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 safe-area-shell">
      <TopBar
        mode={mode}
        activeRequestCount={activeSlots.length}
        keepAwakeActive={keepAwakeActive}
        remoteConnectedHost={settings.remoteConnectedHost}
        availableUpdateVersion={updateResult?.has_update ? updateResult.latest_version : null}
        onChangeMode={setMode}
        onToggleSidebar={() => setSidebarMobileOpen((v) => !v)}
        onOpenMigration={() => setMigrationOpen(true)}
        onOpenSettings={() => {
          setSettingsSection('hub');
          setSettingsOpen(true);
        }}
        onOpenUpdates={() => {
          setSettingsSection('updates_logs');
          setSettingsOpen(true);
        }}
        onDisconnectRemote={() =>
          setSettings((prev) => ({ ...prev, remoteConnectedHost: null }))
        }
      />

      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <Sidebar
          openMobile={sidebarMobileOpen}
          mode={mode}
          chatsFolder={settings.chatsFolder}
          chats={chats}
          activeChatId={activeChat.id}
          projects={projects}
          activeProjectId={activeProject.id}
          activeSlots={activeSlots}
          keepAwakeActive={keepAwakeActive}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          onSelectChat={setActiveChatId}
          onCreateChat={handleCreateChat}
          onEditChat={setEditingChat}
          onDeleteChat={handleDeleteChat}
          onSelectProject={setActiveProjectId}
          onCreateProject={() => setProjectPickerOpen(true)}
          onStopRequest={stopRequest}
        />

        <main className={`flex flex-1 flex-col min-w-0 min-h-0 ${wallpaperClass}`}>
          {mode === 'chat' ? (
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/90 sm:px-6">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {activeChat.title}
                </h1>
                {activeChat.systemPrompt && (
                  <>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="hidden sm:inline truncate max-w-[260px] text-slate-500 dark:text-slate-400">
                      Промпт задан
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditingChat(activeChat)}
                className="rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 whitespace-nowrap shrink-0"
              >
                Название и промпт
              </button>
            </div>
          ) : (
            <AgentWorkspaceBar
              project={activeProject}
              sideTab={agentSideTab}
              pinnedFiles={pinnedFiles}
              onChangePolicy={(pol) =>
                setProjects((prev) =>
                  prev.map((p) => (p.id === activeProject.id ? { ...p, policy: pol } : p)),
                )
              }
              onChangeSideTab={setAgentSideTab}
              onTogglePinFiles={() => setPinnedFiles((v) => !v)}
              onResolveApproval={handleResolveApproval}
              onSwitchProjectPrompt={() => setProjectPickerOpen(true)}
            />
          )}

          <div className="flex flex-1 flex-col xl:flex-row min-h-0 min-w-0 overflow-hidden">
            <div
              className={`flex-1 flex-col min-h-0 min-w-0 ${
                mode === 'agent' && agentSideTab !== 'none' ? 'hidden xl:flex' : 'flex'
              }`}
            >
              <MessageFeed
                messages={currentMessages}
                isChatMode={mode === 'chat'}
                isStreaming={Boolean(currentScopeSlot)}
                emptyTitle={
                  mode === 'chat'
                    ? 'Новый чистый диалог'
                    : `Проект «${activeProject.name}» готов к задачам`
                }
                emptyDescription={
                  mode === 'chat'
                    ? 'Общайтесь напрямую с LLM без агентных промптов. История чата сохраняется отдельно в фиксированной папке.'
                    : 'Выберите политику Auto / Plan / Build и поставьте задачу. Вы можете переключаться в чаты или другие проекты прямо во время работы агента.'
                }
                onToggleContext={handleToggleContext}
                onDeleteMessage={handleDeleteMessage}
                onContinueFromInterrupt={handleContinueFromInterrupt}
                findOpen={findOpen}
                onFindOpenChange={setFindOpen}
                platform={settings.platform}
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
                        appendLog('info', 'chat::replace', `Записан файл ${filename} в проекте ${activeProject.name}`);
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
                modeLabel={mode === 'chat' ? 'Чат' : 'Агент'}
                platform={settings.platform}
                providers={providers}
                selectedProviderId={selectedProviderId}
                selectedModel={selectedModel}
                reasoningEffort={reasoningEffort}
                activeSlots={activeSlots}
                isCurrentScopeStreaming={Boolean(currentScopeSlot)}
                queuedCount={0}
                webSearchEnabled={settings.webSearchEnabled}
                slashCommands={slashCommands}
                onSelectProviderModel={(provId, model) => {
                  setSelectedProviderId(provId);
                  setSelectedModel(model);
                }}
                onSelectEffort={setReasoningEffort}
                onToggleWebSearch={() =>
                  setSettings((prev) => ({
                    ...prev,
                    webSearchEnabled: !prev.webSearchEnabled,
                  }))
                }
                onSend={handleSendMessage}
                onStopCurrentScope={() => {
                  if (currentScopeSlot) stopRequest(currentScopeSlot.requestId);
                }}
              />
            </div>

            {mode === 'agent' && agentSideTab !== 'none' && (
              <AgentSidePanel
                key={activeProject.id}
                project={activeProject}
                tab={agentSideTab}
                onClose={() => setAgentSideTab('none')}
                onRunPtyCommand={handleRunPtyCommand}
                onReadProjectFile={isTauriRuntime() ? handleReadProjectFile : undefined}
              />
            )}
          </div>
        </main>
      </div>

      {/* Modals & Drawers */}
      <ChatMetaModal
        key={editingChat?.id || 'none'}
        chat={editingChat}
        onClose={() => setEditingChat(null)}
        onSave={handleSaveChatMeta}
      />

      <MigrationModal
        open={migrationOpen}
        onClose={() => setMigrationOpen(false)}
        onImportJson={handleGodotImport}
      />

      <ProjectPickerModal
        open={projectPickerOpen}
        onClose={() => setProjectPickerOpen(false)}
        onCreateProject={handleCreateProject}
      />

      <SettingsDrawer
        open={settingsOpen}
        initialSection={settingsSection}
        activeSection={settingsSection}
        onSectionChange={setSettingsSection}
        currentVersion={currentVersion}
        settings={settings}
        providers={providers}
        mcpServers={mcpServers}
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
        onClose={() => setSettingsOpen(false)}
        onOpenMigration={() => setMigrationOpen(true)}
        onUpdateSettings={handleUpdateSettings}
        onQuitApp={handleQuitApp}
        onUpdateProvider={handleUpdateProvider}
        onAddCustomProvider={(prov, apiKey) => {
          void handleAddCustomProvider(prov, apiKey);
        }}
        onSaveProviderApiKey={handleSaveProviderApiKey}
        onRefreshProviderModels={handleRefreshProviderModels}
        onDeleteProvider={handleDeleteProvider}
        onToggleMcp={(mcpId) =>
          setMcpServers((prev) =>
            prev.map((m) => (m.id === mcpId ? { ...m, enabled: !m.enabled } : m)),
          )
        }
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

      {/* Non-intrusive toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 max-w-[calc(100vw-2rem)] break-words rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-center text-xs font-medium text-slate-100 shadow-lg dark:border-slate-700 dark:bg-slate-800"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
