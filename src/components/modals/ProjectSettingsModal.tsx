import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
  Layers,
  Lock,
  Play,
  Plus,
  PlusCircle,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  createDefaultCrossAccessConfig,
  normalizeCrossAccessConfig,
  normalizeRemoteRepoKey,
  normalizeRemoteRepoSlug,
} from '../../core/crossAccess';
import {
  buildRemoteRepoPlaceholder,
  buildRemoteRepoWebUrlForConnection,
  ensureGitConnections,
  formatGitConnectionDisplayName,
  getDefaultGitConnection,
  getGitServiceMeta,
  normalizeProjectExtraRemoteTargets,
  resolveGitConnectionById,
} from '../../core/gitConnections';
import { flattenProjectFilePaths } from '../../core/gitignore';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import type { RustGitSyncStatus } from '../../core/persistence';
import {
  applyProjectPermissionPreset,
  detectProjectPermissionPreset,
  normalizeProjectPermissions,
  PERMISSION_CAPABILITY_HINTS,
  PERMISSION_CAPABILITY_LABELS,
  type ProjectPermissionCapability,
} from '../../core/projectPermissions';
import { partitionRemoteWatchDevices } from '../../core/settingsSync';
import {
  normalizeProjectSandboxConfig,
  SANDBOX_IMAGE_PRESETS,
  validateSandboxImageName,
} from '../../core/sandbox';
import { normalizeRemoteRepoInput } from '../../core/watchKnowledge';
import type {
  AgentPolicy,
  CrossAccessMode,
  CrossProjectAccessConfig,
  CrossProjectScope,
  GitServiceConnection,
  PermissionDecisionLevel,
  ProjectAccessPermissions,
  ProjectPermissionPreset,
  ProjectRemoteTarget,
  ProjectSandboxConfig,
  ProjectSession,
  ProjectWatchConfig,
  RemoteGitRepoSummary,
  SandboxMountMode,
  SandboxProbeResult,
  SandboxRuntimeKind,
  SandboxSessionStatus,
} from '../../types/mwai';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { PathPickerInput } from '../ui/PathPickerInput';
import { pickSystemDirectory } from '../../api/dialogs';
import { isTauriRuntime } from '../../api/transport';

export interface GitHubRepoSummaryResult {
  full_name: string;
  name: string;
  owner: string;
  html_url: string;
  clone_url: string;
  ssh_url: string;
  private: boolean;
  default_branch: string;
  description: string;
  open_issues_count: number;
  stargazers_count: number;
  forks_count: number;
}

interface ProjectSettingsModalProps {
  project: ProjectSession | null;
  initialSection?: 'general' | 'watch' | 'sandbox';
  allProjects?: ProjectSession[];
  gitConnections?: GitServiceConnection[];
  sandboxProbe?: SandboxProbeResult | null;
  sandboxStatus?: SandboxSessionStatus | null;
  sandboxBusy?: boolean;
  onProbeSandbox?: () => void;
  onStartSandbox?: (projectId: string, config: ProjectSandboxConfig) => Promise<void> | void;
  onStopSandbox?: (projectId: string) => Promise<void> | void;
  onClose: () => void;
  onSave: (
    projectId: string,
    patch: {
      name: string;
      description?: string;
      rootPath: string;
      gitDirOverride?: string;
      remoteRepo?: string;
      gitConnectionId?: string;
      extraRemoteTargets?: ProjectRemoteTarget[];
      policy: AgentPolicy;
      trustedAutoRelease: boolean;
      permissions: ProjectAccessPermissions;
      crossAccess: CrossProjectAccessConfig;
      referenceFolders?: string[];
      watchConfig: ProjectWatchConfig;
      sandboxConfig: ProjectSandboxConfig;
    },
  ) => Promise<void> | void;
  onListRemoteUserRepos?: (opts?: {
    query?: string;
    limit?: number;
    connectionId?: string;
  }) => Promise<RemoteGitRepoSummary[]>;
  onOpenFolderInExplorer?: (project: ProjectSession) => void;
  onOpenExternalUrl?: (url: string) => void;
  onOpenWatchDigest?: (project: ProjectSession) => void;
  onInspectGitSync?: (params: {
    projectId: string;
    rootPath: string;
    gitDirOverride?: string;
    fetchRemote?: boolean;
  }) => Promise<RustGitSyncStatus | null>;
  onSyncGitPull?: (params: {
    projectId: string;
    rootPath: string;
    gitDirOverride?: string;
    mode?: 'ff_only' | 'rebase_autostash';
  }) => Promise<RustGitSyncStatus | null>;
  onFindGitHubRepo?: (params: {
    repoName: string;
    owner?: string;
    connectionId?: string;
  }) => Promise<GitHubRepoSummaryResult | null>;
  onCreateGitHubRepo?: (params: {
    repoName: string;
    description?: string;
    isPrivate: boolean;
    rootPath?: string;
    gitDirOverride?: string;
    connectionId?: string;
  }) => Promise<GitHubRepoSummaryResult>;
}

const CAPABILITY_ORDER: ProjectPermissionCapability[] = [
  'githubRead',
  'githubWrite',
  'gitLocalWrite',
  'localBuildAndTest',
  'shellCommands',
  'installDependencies',
];

const DECISION_OPTIONS: Array<{
  value: PermissionDecisionLevel;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'deny',
    label: 'Запрет',
    activeClass:
      'border-rose-500/60 bg-rose-500/15 text-rose-700 dark:border-rose-500/50 dark:bg-rose-500/20 dark:text-rose-200',
  },
  {
    value: 'ask',
    label: 'Запрос',
    activeClass:
      'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200',
  },
  {
    value: 'allow',
    label: 'Авто',
    activeClass:
      'border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-200',
  },
];

const PRESET_CARDS: Array<{
  id: Exclude<ProjectPermissionPreset, 'custom'>;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'restricted',
    title: 'Только чтение / запрет',
    subtitle: 'Агент не запускает команды и не меняет Git/GitHub — готовит скрипты для вас',
  },
  {
    id: 'ask_default',
    title: 'С подтверждением',
    subtitle: 'По умолчанию: спрашивает разрешение на все важные действия',
  },
  {
    id: 'full_control',
    title: 'Полный контроль',
    subtitle: 'Свободные сборки, тесты, терминал, зависимости и GitHub (без удаления репо)',
  },
];

function buildRemoteRepoUrl(raw?: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
    return `https://github.com/${trimmed}`;
  }
  return null;
}

export function ProjectSettingsModal({
  project,
  initialSection = 'general',
  allProjects = [],
  gitConnections: gitConnectionsProp,
  sandboxProbe = null,
  sandboxStatus = null,
  sandboxBusy = false,
  onProbeSandbox,
  onStartSandbox,
  onStopSandbox,
  onClose,
  onSave,
  onListRemoteUserRepos,
  onOpenFolderInExplorer,
  onOpenExternalUrl,
  onOpenWatchDigest,
  onInspectGitSync,
  onSyncGitPull,
  onFindGitHubRepo,
  onCreateGitHubRepo,
}: ProjectSettingsModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [gitDirOverride, setGitDirOverride] = useState('');
  const [remoteRepo, setRemoteRepo] = useState('');
  const [gitConnectionId, setGitConnectionId] = useState('');
  const [extraRemoteTargets, setExtraRemoteTargets] = useState<ProjectRemoteTarget[]>([]);
  const [policy, setPolicy] = useState<AgentPolicy>('auto');
  const [trustedAutoRelease, setTrustedAutoRelease] = useState(false);
  const [permissions, setPermissions] = useState<ProjectAccessPermissions>(() =>
    normalizeProjectPermissions(undefined, false),
  );
  const [crossAccess, setCrossAccess] = useState<CrossProjectAccessConfig>(() =>
    createDefaultCrossAccessConfig(),
  );
  const [referenceFolders, setReferenceFolders] = useState<string[]>([]);
  const [newReferenceFolderInput, setNewReferenceFolderInput] = useState('');
  const [availableRemoteRepos, setAvailableRemoteRepos] = useState<RemoteGitRepoSummary[]>([]);
  const [remoteReposBusy, setRemoteReposBusy] = useState(false);
  const [remoteReposError, setRemoteReposError] = useState<string | null>(null);
  const [remoteRepoFilter, setRemoteRepoFilter] = useState('');
  const [manualRemoteRepoInput, setManualRemoteRepoInput] = useState('');
  const [watchIntervalSec, setWatchIntervalSec] = useState(60);
  const [watchCi, setWatchCi] = useState(true);
  const [watchGit, setWatchGit] = useState(true);
  const [watchFiles, setWatchFiles] = useState(true);
  const [watchReleases, setWatchReleases] = useState(true);
  const [showReleaseNotesInFeed, setShowReleaseNotesInFeed] = useState(true);
  const [mergeReleaseWithCi, setMergeReleaseWithCi] = useState(true);
  const [watchAutoRerunTransientCi, setWatchAutoRerunTransientCi] = useState(false);
  const [watchAutoDigest, setWatchAutoDigest] = useState(true);
  const [watchCustomFocus, setWatchCustomFocus] = useState('');
  const [sandboxRuntime, setSandboxRuntime] = useState<SandboxRuntimeKind>('auto');
  const [sandboxImage, setSandboxImage] = useState('node:22-bookworm-slim');
  const [sandboxMountMode, setSandboxMountMode] = useState<SandboxMountMode>('overlay_ephemeral');
  const [sandboxSetupCmd, setSandboxSetupCmd] = useState('');
  const [sandboxNetworkDisabled, setSandboxNetworkDisabled] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [gitSyncStatus, setGitSyncStatus] = useState<RustGitSyncStatus | null>(null);
  const [gitSyncBusy, setGitSyncBusy] = useState(false);
  const [gitSyncError, setGitSyncError] = useState<string | null>(null);
  const [githubBusy, setGithubBusy] = useState<'find' | 'create' | null>(null);
  const [githubPrivate, setGithubPrivate] = useState(true);
  const [githubFeedback, setGithubFeedback] = useState<{
    kind: 'ok' | 'info' | 'error';
    text: string;
  } | null>(null);
  const backdropClose = useSafeBackdropClose(onClose);
  const inspectGitSyncRef = useRef(onInspectGitSync);
  inspectGitSyncRef.current = onInspectGitSync;
  const watchSectionRef = useRef<HTMLDivElement | null>(null);
  const sandboxSectionRef = useRef<HTMLDivElement | null>(null);
  const [highlightWatchSection, setHighlightWatchSection] = useState(false);
  const [highlightSandboxSection, setHighlightSandboxSection] = useState(false);

  useEffect(() => {
    if (!project) return;
    setName(project.name);
    setDescription(project.description ?? '');
    setRootPath(project.rootPath ?? '');
    setGitDirOverride(project.gitDirOverride ?? '');
    setRemoteRepo(project.remoteRepo ?? '');
    setGitConnectionId(project.gitConnectionId ?? '');
    setExtraRemoteTargets(
      Array.isArray(project.extraRemoteTargets)
        ? project.extraRemoteTargets.map((t) => ({ ...t }))
        : [],
    );
    setPolicy(project.policy);
    const normalizedPerms = normalizeProjectPermissions(
      project.permissions,
      project.trustedAutoRelease,
    );
    setPermissions(normalizedPerms);
    setTrustedAutoRelease(
      Boolean(project.trustedAutoRelease) ||
        (normalizedPerms.githubWrite === 'allow' && normalizedPerms.gitLocalWrite === 'allow'),
    );
    setCrossAccess(normalizeCrossAccessConfig(project.crossAccess));
    setReferenceFolders(
      Array.isArray(project.referenceFolders)
        ? project.referenceFolders.map((f) => f.trim()).filter(Boolean)
        : [],
    );
    setNewReferenceFolderInput('');
    setRemoteReposError(null);
    setRemoteRepoFilter('');
    setManualRemoteRepoInput('');
    setWatchIntervalSec(project.watchConfig?.intervalSec ?? 60);
    setWatchCi(project.watchConfig?.watchCi ?? true);
    setWatchGit(project.watchConfig?.watchGit ?? true);
    setWatchFiles(project.watchConfig?.watchFiles ?? true);
    setWatchReleases(project.watchConfig?.watchReleases ?? true);
    setShowReleaseNotesInFeed(project.watchConfig?.showReleaseNotesInFeed ?? true);
    setMergeReleaseWithCi(project.watchConfig?.mergeReleaseWithCi ?? true);
    setWatchAutoRerunTransientCi(Boolean(project.watchConfig?.autoRerunTransientCiFailures));
    setWatchAutoDigest(project.watchConfig?.autoUpdateDigest ?? true);
    setWatchCustomFocus(project.watchConfig?.customFocus ?? '');
    const normSandbox = normalizeProjectSandboxConfig(
      project.sandboxConfig,
      flattenProjectFilePaths(project.files),
    );
    setSandboxRuntime(normSandbox.runtime);
    setSandboxImage(normSandbox.image);
    setSandboxMountMode(normSandbox.mountMode);
    setSandboxSetupCmd(normSandbox.setupCommand ?? '');
    setSandboxNetworkDisabled(Boolean(normSandbox.networkDisabled));
    setSandboxError(null);
    setCopiedKey(null);
    setGitSyncStatus(null);
    setGitSyncError(null);
    setGithubFeedback(null);

    const inspectFn = inspectGitSyncRef.current;
    if (inspectFn && project.rootPath.trim()) {
      let cancelled = false;
      void inspectFn({
        projectId: project.id,
        rootPath: project.rootPath.trim(),
        gitDirOverride: project.gitDirOverride?.trim() || undefined,
        fetchRemote: false,
      })
        .then((res) => {
          if (!cancelled && res) setGitSyncStatus(res);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
    return undefined;
  }, [project?.id]);

  useEffect(() => {
    if (!project) {
      setHighlightWatchSection(false);
      setHighlightSandboxSection(false);
      return undefined;
    }
    if (initialSection === 'watch') {
      const scrollTimer = window.setTimeout(() => {
        watchSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightWatchSection(true);
      }, 60);
      const clearTimer = window.setTimeout(() => setHighlightWatchSection(false), 1800);
      return () => {
        window.clearTimeout(scrollTimer);
        window.clearTimeout(clearTimer);
      };
    }
    if (initialSection === 'sandbox') {
      const scrollTimer = window.setTimeout(() => {
        sandboxSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightSandboxSection(true);
      }, 60);
      const clearTimer = window.setTimeout(() => setHighlightSandboxSection(false), 1800);
      return () => {
        window.clearTimeout(scrollTimer);
        window.clearTimeout(clearTimer);
      };
    }
    setHighlightWatchSection(false);
    setHighlightSandboxSection(false);
    return undefined;
  }, [project?.id, initialSection]);

  if (!project) return null;

  const otherProjects = allProjects.filter((p) => p.id !== project.id);
  const selectedProjectIds = new Set(crossAccess.allowedProjectIds ?? []);
  const selectedRemoteRepoKeys = new Set(
    (crossAccess.allowedRemoteRepos ?? []).map((r) => normalizeRemoteRepoKey(r)).filter(Boolean),
  );
  const filteredAvailableRepos = availableRemoteRepos.filter((r) => {
    const q = remoteRepoFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      (r.description ?? '').toLowerCase().includes(q)
    );
  });

  const handleToggleAllowedProject = (targetId: string) => {
    setCrossAccess((prev) => {
      const current = new Set(prev.allowedProjectIds ?? []);
      if (current.has(targetId)) current.delete(targetId);
      else current.add(targetId);
      return {
        ...prev,
        projectsScope: 'selected',
        allowedProjectIds: Array.from(current),
      };
    });
  };

  const handleToggleAllowedRemoteRepo = (slugRaw: string) => {
    const slug = normalizeRemoteRepoSlug(slugRaw);
    const key = normalizeRemoteRepoKey(slug);
    if (!slug || !key) return;
    setCrossAccess((prev) => {
      const list = prev.allowedRemoteRepos ?? [];
      const exists = list.some((item) => normalizeRemoteRepoKey(item) === key);
      return {
        ...prev,
        remoteReposEnabled: true,
        remoteReposScope: 'selected',
        allowedRemoteRepos: exists
          ? list.filter((item) => normalizeRemoteRepoKey(item) !== key)
          : [...list, slug],
      };
    });
  };

  const handleAddManualRemoteRepo = () => {
    const slug = normalizeRemoteRepoSlug(manualRemoteRepoInput);
    if (!slug || !slug.includes('/')) {
      setRemoteReposError('Укажите репозиторий в формате owner/repo или URL.');
      return;
    }
    setRemoteReposError(null);
    const key = normalizeRemoteRepoKey(slug);
    setCrossAccess((prev) => {
      const list = prev.allowedRemoteRepos ?? [];
      if (list.some((item) => normalizeRemoteRepoKey(item) === key)) return prev;
      return {
        ...prev,
        remoteReposEnabled: true,
        remoteReposScope: 'selected',
        allowedRemoteRepos: [...list, slug],
      };
    });
    setManualRemoteRepoInput('');
  };

  const normalizedConnections = ensureGitConnections({ gitConnections: gitConnectionsProp });
  const defaultConnection = getDefaultGitConnection({ gitConnections: normalizedConnections });
  const selectedConnection = resolveGitConnectionById(gitConnectionId, {
    gitConnections: normalizedConnections,
  });
  const selectedServiceMeta = getGitServiceMeta(selectedConnection.service);
  const remoteRepoPlaceholder = buildRemoteRepoPlaceholder({
    connection: selectedConnection,
    projectName: name,
    includeLocalHint: true,
  });
  const manualRemotePlaceholder = `${selectedConnection.owner || 'owner'}/repo или URL`;

  const handleLoadUserRemoteRepos = async () => {
    if (!onListRemoteUserRepos) return;
    setRemoteReposBusy(true);
    setRemoteReposError(null);
    try {
      const list = await onListRemoteUserRepos({
        limit: 80,
        connectionId: selectedConnection.id,
      });
      setAvailableRemoteRepos(list);
      if (list.length === 0) {
        setRemoteReposError('Репозитории по токену не найдены или список пуст.');
      }
    } catch (err) {
      setRemoteReposError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoteReposBusy(false);
    }
  };

  const remoteUrl =
    buildRemoteRepoWebUrlForConnection(remoteRepo, selectedConnection) ??
    buildRemoteRepoUrl(remoteRepo);
  const activePreset = detectProjectPermissionPreset(permissions);

  const handleApplyPreset = (preset: Exclude<ProjectPermissionPreset, 'custom'>) => {
    const next = applyProjectPermissionPreset(preset);
    setPermissions(next);
    setTrustedAutoRelease(preset === 'full_control');
  };

  const handleChangeCapability = (
    cap: ProjectPermissionCapability,
    level: PermissionDecisionLevel,
  ) => {
    setPermissions((prev) => {
      const next: ProjectAccessPermissions = {
        ...prev,
        [cap]: level,
      };
      if (cap === 'githubWrite' || cap === 'gitLocalWrite') {
        setTrustedAutoRelease(next.githubWrite === 'allow' && next.gitLocalWrite === 'allow');
      }
      return next;
    });
  };

  const handleToggleTrustedAutoRelease = (checked: boolean) => {
    setTrustedAutoRelease(checked);
    setPermissions((prev) => ({
      ...prev,
      githubWrite: checked ? 'allow' : prev.githubWrite === 'allow' ? 'ask' : prev.githubWrite,
      gitLocalWrite: checked
        ? 'allow'
        : prev.gitLocalWrite === 'allow'
          ? 'ask'
          : prev.gitLocalWrite,
    }));
  };

  const handleCopy = (key: string, value: string) => {
    if (!value.trim()) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  };

  const handleFindGitHub = async () => {
    if (!onFindGitHubRepo) return;
    const query = remoteRepo.trim() || name.trim();
    if (!query) {
      setGithubFeedback({
        kind: 'error',
        text: 'Укажите название проекта или owner/repo для поиска на GitHub.',
      });
      return;
    }
    setGithubBusy('find');
    setGithubFeedback(null);
    try {
      const found = await onFindGitHubRepo({
        repoName: query,
        owner: selectedConnection.owner || undefined,
        connectionId: selectedConnection.id,
      });
      if (found) {
        setRemoteRepo(found.full_name);
        setGithubFeedback({
          kind: 'ok',
          text: `Найден репозиторий ${found.full_name} (${found.private ? 'приватный' : 'публичный'}, ветка ${found.default_branch}). Нажмите «Сохранить», чтобы закрепить связь.`,
        });
      } else {
        setGithubFeedback({
          kind: 'info',
          text: `Точного совпадения «${query}» на ${selectedServiceMeta.shortLabel} не найдено. Можно создать новый репозиторий кнопкой «Создать на ${selectedServiceMeta.shortLabel}».`,
        });
      }
    } catch (err) {
      setGithubFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setGithubBusy(null);
    }
  };

  const handleCreateGitHub = async () => {
    if (!onCreateGitHubRepo) return;
    const repoName = remoteRepo.trim() || name.trim();
    if (!repoName) {
      setGithubFeedback({
        kind: 'error',
        text: `Укажите название проекта для создания репозитория на ${selectedServiceMeta.shortLabel}.`,
      });
      return;
    }
    setGithubBusy('create');
    setGithubFeedback(null);
    try {
      const created = await onCreateGitHubRepo({
        repoName,
        description: description.trim() || undefined,
        isPrivate: githubPrivate,
        rootPath: rootPath.trim() || undefined,
        gitDirOverride: gitDirOverride.trim() || undefined,
        connectionId: selectedConnection.id,
      });
      setRemoteRepo(created.full_name);
      setGithubFeedback({
        kind: 'ok',
        text: `Репозиторий ${created.full_name} готов (${created.private ? 'приватный' : 'публичный'}) и привязан к проекту.`,
      });
    } catch (err) {
      setGithubFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setGithubBusy(null);
    }
  };

  const handleInspectGit = async (fetchRemote: boolean) => {
    if (!onInspectGitSync || !rootPath.trim()) return;
    setGitSyncBusy(true);
    setGitSyncError(null);
    try {
      const res = await onInspectGitSync({
        projectId: project.id,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        fetchRemote,
      });
      if (res) setGitSyncStatus(res);
    } catch (err) {
      setGitSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setGitSyncBusy(false);
    }
  };

  const handlePullGit = async (mode: 'ff_only' | 'rebase_autostash' = 'ff_only') => {
    if (!onSyncGitPull || !rootPath.trim()) return;
    setGitSyncBusy(true);
    setGitSyncError(null);
    try {
      const res = await onSyncGitPull({
        projectId: project.id,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        mode,
      });
      if (res) setGitSyncStatus(res);
    } catch (err) {
      setGitSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setGitSyncBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const switchedToWatch = project.policy !== 'watch' && policy === 'watch';
      const watchEnabled =
        policy === 'watch'
          ? switchedToWatch
            ? true
            : Boolean(project.watchConfig?.enabled)
          : false;
      await onSave(project.id, {
        name: name.trim(),
        description: description.trim() || undefined,
        rootPath: rootPath.trim(),
        gitDirOverride: gitDirOverride.trim() || undefined,
        remoteRepo: remoteRepo.trim()
          ? normalizeRemoteRepoInput(remoteRepo) || remoteRepo.trim()
          : undefined,
        gitConnectionId: gitConnectionId.trim() || undefined,
        extraRemoteTargets: normalizeProjectExtraRemoteTargets(
          extraRemoteTargets.map((t) => ({
            ...t,
            remoteRepo: t.remoteRepo.trim()
              ? normalizeRemoteRepoInput(t.remoteRepo) || t.remoteRepo.trim()
              : '',
          })),
          selectedConnection.id,
        ),
        policy,
        trustedAutoRelease,
        permissions: { ...permissions },
        crossAccess: normalizeCrossAccessConfig(crossAccess),
        referenceFolders: referenceFolders.map((f) => f.trim()).filter(Boolean),
        watchConfig: {
          enabled: watchEnabled,
          intervalSec: Math.max(15, Math.min(3600, Number(watchIntervalSec) || 60)),
          watchCi,
          watchGit,
          watchFiles,
          watchReleases,
          showReleaseNotesInFeed,
          mergeReleaseWithCi,
          autoRerunTransientCiFailures: watchAutoRerunTransientCi,
          autoUpdateDigest: watchAutoDigest,
          customFocus: watchCustomFocus.trim() || undefined,
        },
        sandboxConfig: normalizeProjectSandboxConfig(
          {
            runtime: sandboxRuntime,
            image: sandboxImage,
            mountMode: sandboxMountMode,
            ephemeralDirs: project.sandboxConfig?.ephemeralDirs,
            setupCommand: sandboxSetupCmd.trim(),
            networkDisabled: sandboxNetworkDisabled,
          },
          project.files.map((f) => f.path),
        ),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Настройки проекта ${project.name}`}
      data-testid="project-settings-modal"
      {...backdropClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs mwai-anim-backdrop-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex mwai-modal-max-h w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 mwai-anim-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <FolderGit2 className="h-4 w-4 shrink-0 mwai-accent-text" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Настройки проекта «{project.name}»
              </h3>
              <p className="truncate font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {crossAccess.isManagerMode ? 'Менеджер проектов · ' : ''}
                {gitSyncStatus?.has_git ? gitSyncStatus.branch : project.gitBranch} ·{' '}
                {project.hasAgentsMd ? 'AGENTS.md найден' : 'без AGENTS.md'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки проекта"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Basic info */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="proj-settings-name"
                className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Название проекта
              </label>
              <input
                id="proj-settings-name"
                data-testid="project-settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="proj-settings-desc"
                className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Описание и заметки для агента (добавляется в системный контекст проекта)
              </label>
              <textarea
                id="proj-settings-desc"
                data-testid="project-settings-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Например: Flutter/Tauri-приложение, релизы через GitHub Actions, не трогать ветку prod…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Paths & Git */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <GitBranch className="h-3.5 w-3.5 mwai-accent-text" />
                Пути, Git и удалённый репозиторий
              </div>
              <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                ветка: {project.gitBranch}
              </span>
            </div>

            <div className="space-y-1.5">
              <PathPickerInput
                id="proj-settings-root"
                mode="directory"
                label="Локальная папка проекта"
                value={rootPath}
                onChange={setRootPath}
                placeholder="C:\Dev\my-app или /storage/emulated/0/Documents/my-app"
                dialogTitle="Выберите папку проекта"
                testId="project-settings-root-path"
              />
              {rootPath.trim() && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('root', rootPath)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedKey === 'root' ? 'Скопировано' : 'Скопировать путь'}
                  </button>
                  {onOpenFolderInExplorer && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenFolderInExplorer({
                          ...project,
                          rootPath: rootPath.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Открыть папку
                    </button>
                  )}
                </div>
              )}
            </div>

            <PathPickerInput
              id="proj-settings-gitdir"
              mode="directory"
              label="Внешний --git-dir (если .git вынесен за пределы рабочей папки)"
              value={gitDirOverride}
              onChange={setGitDirOverride}
              placeholder="Оставьте пустым для стандартного .git"
              dialogTitle="Выберите каталог .git"
              testId="project-settings-git-dir"
            />

            {/* Read-only Reference Folders */}
            <div
              data-testid="project-reference-folders"
              className="space-y-2 rounded-lg border border-slate-200/80 bg-white/75 p-2.5 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[0.71875rem] font-medium text-slate-800 dark:text-slate-100">
                    Справочные папки (только чтение) ({referenceFolders.length})
                  </div>
                  <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Агент сможет искать и читать файлы (включая PDF/DOCX/XLSX) из этих папок, но не сможет их изменять или удалять.
                  </div>
                </div>
                {isTauriRuntime() && (
                  <button
                    type="button"
                    data-testid="project-add-reference-folder-browse"
                    onClick={() => {
                      void pickSystemDirectory({
                        title: 'Выберите справочную папку (только чтение)',
                      }).then((picked) => {
                        const clean = (picked ?? '').trim();
                        if (!clean) return;
                        setReferenceFolders((prev) =>
                          prev.some((f) => f.toLowerCase() === clean.toLowerCase())
                            ? prev
                            : [...prev, clean],
                        );
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <FolderOpen className="h-3 w-3" />
                    <span>Выбрать папку…</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="project-reference-folder-input"
                  value={newReferenceFolderInput}
                  onChange={(e) => setNewReferenceFolderInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newReferenceFolderInput.trim();
                      if (!clean) return;
                      setReferenceFolders((prev) =>
                        prev.some((f) => f.toLowerCase() === clean.toLowerCase())
                          ? prev
                          : [...prev, clean],
                      );
                      setNewReferenceFolderInput('');
                    }
                  }}
                  placeholder="C:\Docs\Specs или /path/to/reference-docs"
                  aria-label="Путь к справочной папке (только чтение)"
                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  data-testid="project-add-reference-folder-btn"
                  onClick={() => {
                    const clean = newReferenceFolderInput.trim();
                    if (!clean) return;
                    setReferenceFolders((prev) =>
                      prev.some((f) => f.toLowerCase() === clean.toLowerCase())
                        ? prev
                        : [...prev, clean],
                    );
                    setNewReferenceFolderInput('');
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-500/45 bg-sky-500/10 px-2.5 py-1.5 text-[0.6875rem] font-medium text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                >
                  <Plus className="h-3 w-3" />
                  <span>Добавить</span>
                </button>
              </div>

              {referenceFolders.length > 0 && (
                <div className="space-y-1">
                  {referenceFolders.map((folder, idx) => (
                    <div
                      key={`${folder}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200/90 bg-slate-50/80 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/70"
                    >
                      <span
                        className="min-w-0 flex-1 truncate font-mono text-[0.6875rem] text-slate-700 dark:text-slate-200"
                        title={folder}
                      >
                        {idx + 1}. {folder}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setReferenceFolders((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Удалить справочную папку ${folder}`}
                        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="sm:col-span-5 space-y-1">
                  <span className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                    Git-сервис проекта
                  </span>
                  <div data-testid="project-git-connection-select">
                    <AnimatedSelect<string>
                      value={gitConnectionId || ''}
                      onChange={(next) => setGitConnectionId(next)}
                      ariaLabel="Выбор Git-сервиса для проекта"
                      size="sm"
                      options={[
                        {
                          value: '',
                          label: `По умолчанию · ${formatGitConnectionDisplayName(defaultConnection)}`,
                        },
                        ...normalizedConnections.map((c) => ({
                          value: c.id,
                          label: `${formatGitConnectionDisplayName(c)}${c.isDefault ? ' ★' : ''}`,
                        })),
                      ]}
                    />
                  </div>
                </div>
                <div className="sm:col-span-7 space-y-1">
                  <label
                    htmlFor="proj-settings-remote"
                    className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Удалённый репозиторий ({selectedServiceMeta.shortLabel})
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <div className="relative flex-1">
                      <Globe className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        id="proj-settings-remote"
                        data-testid="project-settings-remote-repo"
                        type="text"
                        value={remoteRepo}
                        onChange={(e) => setRemoteRepo(e.target.value)}
                        placeholder={remoteRepoPlaceholder}
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                    {remoteRepo.trim() && (
                      <button
                        type="button"
                        onClick={() => handleCopy('remote', remoteRepo)}
                        title="Скопировать адрес репозитория"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {remoteUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        onClick={() => onOpenExternalUrl(remoteUrl)}
                        title={`Открыть ${remoteUrl}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(onFindGitHubRepo || onCreateGitHubRepo) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {onFindGitHubRepo && (
                    <button
                      type="button"
                      data-testid="project-github-find-btn"
                      disabled={githubBusy !== null}
                      onClick={() => void handleFindGitHub()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Search className="h-3 w-3" />
                      {githubBusy === 'find' ? 'Поиск…' : `Найти на ${selectedServiceMeta.shortLabel}`}
                    </button>
                  )}
                  {onCreateGitHubRepo && (
                    <>
                      <button
                        type="button"
                        data-testid="project-github-create-btn"
                        disabled={githubBusy !== null}
                        onClick={() => void handleCreateGitHub()}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/45 bg-sky-500/10 px-2.5 py-1 text-[0.6875rem] font-medium text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                      >
                        <PlusCircle className="h-3 w-3" />
                        {githubBusy === 'create' ? 'Создание…' : `Создать на ${selectedServiceMeta.shortLabel}`}
                      </button>
                      <button
                        type="button"
                        data-testid="project-github-visibility-toggle"
                        onClick={() => setGithubPrivate((v) => !v)}
                        title="Видимость при создании нового репозитория"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {githubPrivate ? (
                          <>
                            <Lock className="h-3 w-3" /> Приватный
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3 w-3" /> Публичный
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              )}

              {githubFeedback && (
                <div
                  data-testid="project-github-feedback"
                  className={`rounded-md border px-2.5 py-1.5 text-[0.6875rem] ${
                    githubFeedback.kind === 'ok'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      : githubFeedback.kind === 'error'
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                        : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {githubFeedback.text}
                </div>
              )}

              {/* Optional extra Git services / mirrors for multi-platform publishing */}
              <div
                data-testid="project-extra-remotes"
                className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[0.6875rem] font-medium text-slate-700 dark:text-slate-200">
                      Дополнительные Git-сервисы / зеркала ({extraRemoteTargets.length})
                    </div>
                    <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                      {normalizedConnections.length > 1
                        ? 'Можно привязать несколько подключённых сервисов к одному проекту (например, GitHub + GitLab).'
                        : 'Подключите ещё один Git-сервис в настройках приложения, чтобы публиковать проект сразу на несколько платформ.'}
                    </div>
                  </div>
                  {normalizedConnections.length > 1 && (
                    <button
                      type="button"
                      data-testid="project-add-extra-remote-btn"
                      onClick={() => {
                        const used = new Set([
                          selectedConnection.id,
                          ...extraRemoteTargets.map((t) => t.connectionId),
                        ]);
                        const nextConn =
                          normalizedConnections.find((c) => !used.has(c.id)) ??
                          normalizedConnections.find((c) => c.id !== selectedConnection.id) ??
                          normalizedConnections[0];
                        const meta = getGitServiceMeta(nextConn.service);
                        setExtraRemoteTargets((prev) => [
                          ...prev,
                          {
                            connectionId: nextConn.id,
                            remoteRepo: '',
                            remoteName: meta.defaultRemoteName,
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-3 w-3" />
                      Добавить сервис
                    </button>
                  )}
                </div>

                {extraRemoteTargets.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {extraRemoteTargets.map((target, idx) => {
                      const targetConn = resolveGitConnectionById(target.connectionId, {
                        gitConnections: normalizedConnections,
                      });
                      const targetPlaceholder = buildRemoteRepoPlaceholder({
                        connection: targetConn,
                        projectName: name,
                      });
                      const targetWebUrl = buildRemoteRepoWebUrlForConnection(
                        target.remoteRepo,
                        targetConn,
                      );
                      return (
                        <div
                          key={`${target.connectionId}-${idx}`}
                          data-testid={`project-extra-remote-row-${idx}`}
                          className="grid grid-cols-1 gap-1.5 rounded-md border border-slate-200 bg-slate-50/70 p-2 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900/50"
                        >
                          <div className="sm:col-span-4">
                            <AnimatedSelect<string>
                              value={target.connectionId}
                              onChange={(nextId) => {
                                const nextConn = resolveGitConnectionById(nextId, {
                                  gitConnections: normalizedConnections,
                                });
                                setExtraRemoteTargets((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          connectionId: nextId,
                                          remoteName:
                                            row.remoteName ||
                                            getGitServiceMeta(nextConn.service).defaultRemoteName,
                                        }
                                      : row,
                                  ),
                                );
                              }}
                              ariaLabel="Дополнительный Git-сервис"
                              size="sm"
                              options={normalizedConnections.map((c) => ({
                                value: c.id,
                                label: formatGitConnectionDisplayName(c),
                              }))}
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <input
                              type="text"
                              value={target.remoteRepo}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExtraRemoteTargets((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, remoteRepo: val } : row,
                                  ),
                                );
                              }}
                              placeholder={targetPlaceholder}
                              data-testid={`project-extra-remote-repo-${idx}`}
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </div>
                          <div className="sm:col-span-3 flex items-center gap-1">
                            <input
                              type="text"
                              value={target.remoteName ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExtraRemoteTargets((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, remoteName: val } : row,
                                  ),
                                );
                              }}
                              placeholder="remote (gitlab)"
                              title="Имя git remote (например: gitlab, gitea, mirror)"
                              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            {targetWebUrl && onOpenExternalUrl && (
                              <button
                                type="button"
                                onClick={() => onOpenExternalUrl(targetWebUrl)}
                                title={`Открыть ${targetWebUrl}`}
                                className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`project-extra-remote-remove-${idx}`}
                              onClick={() =>
                                setExtraRemoteTargets((prev) => prev.filter((_, i) => i !== idx))
                              }
                              title="Удалить дополнительный сервис"
                              className="rounded-md border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {rootPath.trim() && (onInspectGitSync || onSyncGitPull) && (
              <div
                data-testid="project-git-sync-box"
                className="space-y-2 rounded-lg border border-slate-200 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-[0.6875rem]">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      Состояние локального Git
                    </div>
                    <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                      {gitSyncStatus ? (
                        <>
                          <span>{gitSyncStatus.message}</span>
                          {gitSyncStatus.has_git && (
                            <span className="mt-0.5 block font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                              {gitSyncStatus.branch}
                              {gitSyncStatus.upstream ? ` → ${gitSyncStatus.upstream}` : ''}
                              {` · отстаёт: ${gitSyncStatus.behind} · впереди: ${gitSyncStatus.ahead}`}
                              {!gitSyncStatus.clean
                                ? ` · изм. файлов: ${gitSyncStatus.dirty_count}`
                                : ' · дерево чистое'}
                            </span>
                          )}
                          {gitSyncStatus.last_commit && (
                            <span className="mt-0.5 block truncate font-mono text-[0.625rem] text-slate-400 dark:text-slate-500">
                              {gitSyncStatus.last_commit}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Нажмите «Проверить (fetch)», чтобы сверить локальную ветку с удалённой.
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onInspectGitSync && (
                      <button
                        type="button"
                        data-testid="project-git-fetch-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handleInspectGit(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RefreshCw className={`h-3 w-3 ${gitSyncBusy ? 'animate-spin' : ''}`} />
                        Проверить (fetch)
                      </button>
                    )}
                    {onSyncGitPull && (
                      <button
                        type="button"
                        data-testid="project-git-pull-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handlePullGit('ff_only')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.6875rem] font-semibold disabled:opacity-50 whitespace-nowrap ${
                          (gitSyncStatus?.behind ?? 0) > 0
                            ? 'mwai-accent-btn'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <ArrowDownToLine className="h-3 w-3" />
                        {(gitSyncStatus?.behind ?? 0) > 0
                          ? `Актуализировать (-${gitSyncStatus?.behind})`
                          : 'Актуализировать (pull)'}
                      </button>
                    )}
                  </div>
                </div>

                {gitSyncStatus?.output && (
                  <pre className="max-h-20 overflow-auto rounded bg-slate-100 px-2 py-1 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {gitSyncStatus.output}
                  </pre>
                )}

                {gitSyncError && (
                  <div className="space-y-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[0.6875rem] text-amber-800 dark:text-amber-200">
                    <div>{gitSyncError}</div>
                    {onSyncGitPull && (
                      <button
                        type="button"
                        data-testid="project-git-rebase-btn"
                        disabled={gitSyncBusy}
                        onClick={() => void handlePullGit('rebase_autostash')}
                        className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-white/80 px-2 py-0.5 text-[0.65625rem] font-medium text-amber-900 hover:bg-white dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-slate-800"
                      >
                        Повторить с rebase --autostash
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Policy & granular per-project permissions */}
          <div
            data-testid="project-permissions-section"
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 mwai-accent-text" />
                Права доступа и автономность проекта
              </div>
              <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                Удаление репозиториев всегда запрещено
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(['auto', 'plan', 'build', 'watch'] as AgentPolicy[]).map((pol) => (
                <button
                  key={pol}
                  type="button"
                  onClick={() => setPolicy(pol)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                    policy === pol
                      ? 'mwai-accent-soft'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {pol === 'watch' ? 'Watch' : pol}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                Режим <strong>Watch</strong> включается локально на каждом устройстве и не запускает
                автоматическое слежение на остальных синхронизированных ПК или телефонах.
              </p>
              {(project.remoteWatchDevices ?? []).some((d) => d.active) && (() => {
                const { allActive, live, stale } = partitionRemoteWatchDevices(
                  project.remoteWatchDevices,
                  { projectIntervalSec: project.watchConfig?.intervalSec },
                );
                if (allActive.length === 0) return null;
                const allStale = live.length === 0;
                const formatList = (list: typeof allActive) =>
                  list
                    .map((d) =>
                      d.deviceName.toLowerCase().includes(d.platform.toLowerCase())
                        ? d.deviceName
                        : `${d.deviceName} (${d.platform})`,
                    )
                    .join(', ');
                return (
                  <div
                    data-testid="project-settings-remote-watch-notice"
                    data-watch-stale={allStale ? 'true' : 'false'}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[0.6875rem] ${
                      allStale
                        ? 'border-slate-300/70 bg-slate-100/80 text-slate-500 dark:border-slate-700/60 dark:bg-slate-900/50 dark:text-slate-400'
                        : 'border-sky-400/45 bg-sky-50/90 text-sky-900 dark:border-sky-500/35 dark:bg-sky-950/35 dark:text-sky-200'
                    }`}
                  >
                    <Eye
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        allStale
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-sky-600 dark:text-sky-400'
                      }`}
                    />
                    <div className="min-w-0 leading-relaxed">
                      {allStale ? (
                        <>
                          Watch на другом устройстве не отвечает (пропущено несколько проверок,
                          вероятно устройство выключено): <strong>{formatList(stale)}</strong>.
                        </>
                      ) : (
                        <>
                          Watch уже активен на другом устройстве:{' '}
                          <strong>{formatList(live)}</strong>
                          {stale.length > 0 && (
                            <span className="text-slate-500 dark:text-slate-400">
                              {' '}
                              · нет пинга от: {formatList(stale)}
                            </span>
                          )}
                          . Если не нужны дублирующие проверки и повторные пуши, на этом устройстве
                          Watch можно не включать.
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 3 Quick Permission Presets */}
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {PRESET_CARDS.map((card) => {
                const isActive = activePreset === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-testid={`project-perm-preset-${card.id}`}
                    onClick={() => handleApplyPreset(card.id)}
                    className={`rounded-lg border p-2 text-left transition-colors ${
                      isActive
                        ? 'mwai-accent-soft'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-[0.71875rem] font-semibold">{card.title}</div>
                    <div className="mt-0.5 text-[0.625rem] leading-snug text-slate-500 dark:text-slate-400">
                      {card.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 6 Granular Capability Rows */}
            <div className="divide-y divide-slate-200/80 rounded-lg border border-slate-200 bg-white/85 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
              {CAPABILITY_ORDER.map((cap) => {
                const current = permissions[cap];
                return (
                  <div
                    key={cap}
                    data-testid={`project-perm-row-${cap}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[0.71875rem] font-medium text-slate-800 dark:text-slate-200">
                        {PERMISSION_CAPABILITY_LABELS[cap]}
                      </div>
                      <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                        {PERMISSION_CAPABILITY_HINTS[cap]}
                      </div>
                    </div>
                    <div className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {DECISION_OPTIONS.map((opt) => {
                        const selected = current === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`project-perm-${cap}-${opt.value}`}
                            aria-pressed={selected}
                            onClick={() => handleChangeCapability(cap, opt.value)}
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium border transition-colors ${
                              selected
                                ? opt.activeClass
                                : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={trustedAutoRelease}
                onChange={(e) => handleToggleTrustedAutoRelease(e.target.checked)}
                className="mt-0.5 h-4 w-4 mwai-accent-checkbox"
              />
              <span>
                <span className="font-medium">Доверенный авто-релиз Git</span>
                <span className="block text-[0.65625rem] text-slate-500 dark:text-slate-400">
                  Быстрый переключатель: переводит локальную запись Git и запись в GitHub в режим «Авто».
                </span>
              </span>
            </label>
          </div>

          {/* Cross-project & token-backed remote repo access */}
          <div
            data-testid="project-cross-access-section"
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Layers className="h-3.5 w-3.5 mwai-accent-text" />
                Межпроектный доступ и репозитории по токену
              </div>
              <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                По умолчанию другие проекты и репо — только чтение
              </span>
            </div>

            <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white/85 px-2.5 py-2 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
              <input
                type="checkbox"
                data-testid="project-cross-manager-toggle"
                checked={Boolean(crossAccess.isManagerMode)}
                onChange={(e) =>
                  setCrossAccess((prev) => ({
                    ...prev,
                    isManagerMode: e.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4 shrink-0 mwai-accent-checkbox"
              />
              <span>
                <span className="font-semibold">Режим «Менеджер проектов»</span>
                <span className="block text-[0.65625rem] text-slate-500 dark:text-slate-400">
                  Позволяет этому проекту координировать несколько проектов и репозиториев (даже без собственной локальной папки).
                </span>
              </span>
            </label>

            {/* Local mwai projects access */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white/85 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  Другие локальные проекты mwai
                </span>
                <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                  {(
                    [
                      { value: 'all', label: 'Все' },
                      { value: 'selected', label: 'Выбранные' },
                      { value: 'none', label: 'Только этот' },
                    ] as Array<{ value: CrossProjectScope; label: string }>
                  ).map((opt) => {
                    const active = crossAccess.projectsScope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`project-cross-projects-scope-${opt.value}`}
                        aria-pressed={active}
                        onClick={() =>
                          setCrossAccess((prev) => ({ ...prev, projectsScope: opt.value }))
                        }
                        className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium border transition-colors ${
                          active
                            ? 'mwai-accent-soft'
                            : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {crossAccess.projectsScope !== 'none' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Права для других проектов (не зависят от Auto/Build):
                    </span>
                    <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {(
                        [
                          { value: 'read', label: 'Только чтение' },
                          { value: 'read_write', label: 'Чтение и редактирование' },
                        ] as Array<{ value: CrossAccessMode; label: string }>
                      ).map((opt) => {
                        const active = crossAccess.projectsMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`project-cross-projects-mode-${opt.value}`}
                            aria-pressed={active}
                            onClick={() =>
                              setCrossAccess((prev) => ({ ...prev, projectsMode: opt.value }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium border transition-colors ${
                              active
                                ? opt.value === 'read_write'
                                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                                  : 'mwai-accent-soft'
                                : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(policy === 'plan' || policy === 'watch') &&
                    crossAccess.projectsMode === 'read_write' && (
                      <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[0.65625rem] text-amber-800 dark:text-amber-200">
                        Пока активен режим {policy}, редактирование всё равно заблокировано (разблокируется в Auto/Build).
                      </div>
                    )}

                  {crossAccess.projectsScope === 'selected' && (
                    <div
                      data-testid="project-cross-selected-projects-list"
                      className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      {otherProjects.length === 0 ? (
                        <div className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                          Других проектов в списке mwai пока нет.
                        </div>
                      ) : (
                        otherProjects.map((other) => {
                          const checked = selectedProjectIds.has(other.id);
                          return (
                            <label
                              key={other.id}
                              className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-white/80 dark:hover:bg-slate-800/70"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <input
                                  type="checkbox"
                                  data-testid={`project-cross-project-pick-${other.id}`}
                                  checked={checked}
                                  onChange={() => handleToggleAllowedProject(other.id)}
                                  className="h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                                />
                                <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                  {other.name}
                                </span>
                              </span>
                              <span className="truncate font-mono text-[0.625rem] text-slate-400">
                                {other.remoteRepo || other.rootPath || other.policy}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Remote repositories via Git token */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white/85 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <label className="flex items-start gap-2 text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  data-testid="project-cross-remote-enabled"
                  checked={crossAccess.remoteReposEnabled}
                  onChange={(e) =>
                    setCrossAccess((prev) => ({
                      ...prev,
                      remoteReposEnabled: e.target.checked,
                    }))
                  }
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                />
                <span>
                  <span className="font-medium">
                    Доступ к репозиториям аккаунта через Git-токен
                  </span>
                  <span className="block text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Агент может читать код и файлы любых или выбранных репозиториев аккаунта (даже если их нет в списке проектов mwai).
                  </span>
                </span>
              </label>

              {crossAccess.remoteReposEnabled && (
                <div className="space-y-2 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Охват репозиториев по токену:
                    </span>
                    <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {(
                        [
                          { value: 'all', label: 'Все доступные' },
                          { value: 'selected', label: 'Выбранные' },
                        ] as Array<{ value: 'all' | 'selected'; label: string }>
                      ).map((opt) => {
                        const active = crossAccess.remoteReposScope === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`project-cross-remote-scope-${opt.value}`}
                            aria-pressed={active}
                            onClick={() =>
                              setCrossAccess((prev) => ({
                                ...prev,
                                remoteReposScope: opt.value,
                              }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium border transition-colors ${
                              active
                                ? 'mwai-accent-soft'
                                : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[0.65625rem] text-slate-500 dark:text-slate-400">
                      Права для сторонних репозиториев:
                    </span>
                    <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {(
                        [
                          { value: 'read', label: 'Только чтение' },
                          { value: 'read_write', label: 'Чтение и управление' },
                        ] as Array<{ value: CrossAccessMode; label: string }>
                      ).map((opt) => {
                        const active = crossAccess.remoteReposMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`project-cross-remote-mode-${opt.value}`}
                            aria-pressed={active}
                            onClick={() =>
                              setCrossAccess((prev) => ({
                                ...prev,
                                remoteReposMode: opt.value,
                              }))
                            }
                            className={`rounded px-2 py-0.5 text-[0.65625rem] font-medium border transition-colors ${
                              active
                                ? opt.value === 'read_write'
                                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                                  : 'mwai-accent-soft'
                                : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {crossAccess.remoteReposScope === 'selected' && (
                    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-900/60">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          data-testid="project-cross-remote-add-input"
                          value={manualRemoteRepoInput}
                          onChange={(e) => setManualRemoteRepoInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddManualRemoteRepo();
                            }
                          }}
                          placeholder={manualRemotePlaceholder}
                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          data-testid="project-cross-remote-add-btn"
                          onClick={handleAddManualRemoteRepo}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Добавить
                        </button>
                        {onListRemoteUserRepos && (
                          <button
                            type="button"
                            data-testid="project-cross-remote-load-btn"
                            disabled={remoteReposBusy}
                            onClick={() => void handleLoadUserRemoteRepos()}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/45 bg-sky-500/10 px-2.5 py-1 text-[0.6875rem] font-medium text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${remoteReposBusy ? 'animate-spin' : ''}`}
                            />
                            {remoteReposBusy ? 'Загрузка…' : 'Загрузить репозитории'}
                          </button>
                        )}
                      </div>

                      {remoteReposError && (
                        <div className="rounded border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[0.65625rem] text-rose-700 dark:text-rose-200">
                          {remoteReposError}
                        </div>
                      )}

                      {(crossAccess.allowedRemoteRepos ?? []).length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {(crossAccess.allowedRemoteRepos ?? []).map((slug) => (
                            <span
                              key={slug}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[0.65625rem] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                            >
                              {slug}
                              <button
                                type="button"
                                aria-label={`Удалить ${slug}`}
                                onClick={() => handleToggleAllowedRemoteRepo(slug)}
                                className="text-slate-400 hover:text-rose-500"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {availableRemoteRepos.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <input
                            type="text"
                            value={remoteRepoFilter}
                            onChange={(e) => setRemoteRepoFilter(e.target.value)}
                            placeholder="Фильтр загруженных репозиториев…"
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white/80 p-1.5 dark:border-slate-800 dark:bg-slate-950/60">
                            {filteredAvailableRepos.map((repo) => {
                              const checked = selectedRemoteRepoKeys.has(
                                normalizeRemoteRepoKey(repo.fullName),
                              );
                              return (
                                <label
                                  key={repo.fullName}
                                  className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-slate-100/80 dark:hover:bg-slate-800/70"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        handleToggleAllowedRemoteRepo(repo.fullName)
                                      }
                                      className="h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                                    />
                                    <span className="truncate font-mono text-[0.6875rem] text-slate-800 dark:text-slate-200">
                                      {repo.fullName}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[0.625rem] text-slate-400">
                                    {repo.isPrivate ? 'private' : 'public'} · {repo.defaultBranch}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Watch configuration */}
          <div
            ref={watchSectionRef}
            data-testid="project-settings-watch-section"
            className={`space-y-2.5 rounded-xl border p-3 transition-shadow duration-300 ${
              highlightWatchSection
                ? 'border-teal-500/70 bg-teal-50/70 ring-2 ring-teal-500/35 dark:border-teal-400/60 dark:bg-teal-950/35 dark:ring-teal-400/30'
                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <Eye className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Параметры наблюдения (Watch)
                </div>
                <div className="mt-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                  Интервал и фильтры синхронизируются, а само включение Watch остаётся локальным.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[0.65625rem] text-slate-500">Интервал:</span>
                <AnimatedSelect
                  size="xs"
                  align="right"
                  ariaLabel="Интервал проверки Watch"
                  searchPlaceholder="Интервал…"
                  className="w-[104px]"
                  value={String(watchIntervalSec)}
                  onChange={(val) => setWatchIntervalSec(Number(val))}
                  options={[
                    { value: '30', label: '30 сек' },
                    { value: '60', label: '1 мин' },
                    { value: '180', label: '3 мин' },
                    { value: '300', label: '5 мин' },
                    { value: '600', label: '10 мин' },
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-[0.6875rem] text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchCi}
                  onChange={(e) => setWatchCi(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                CI / Actions
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchGit}
                  onChange={(e) => setWatchGit(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Git-статус
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchFiles}
                  onChange={(e) => setWatchFiles(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Изменения файлов
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  data-testid="project-watch-releases-toggle"
                  checked={watchReleases}
                  onChange={(e) => setWatchReleases(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Новые релизы
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={watchAutoDigest}
                  onChange={(e) => setWatchAutoDigest(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Авто-сводка (.md)
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200/80 bg-white/70 p-2.5 text-[0.6875rem] text-slate-700 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/45 dark:text-slate-300">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  data-testid="project-watch-release-notes-feed-toggle"
                  checked={showReleaseNotesInFeed}
                  onChange={(e) => setShowReleaseNotesInFeed(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                />
                <span>
                  <span className="block font-medium text-slate-800 dark:text-slate-200">
                    Описание обновления в ленте
                  </span>
                  <span className="block text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Показывать release notes при новых релизах в Watch и после сборки Build.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  data-testid="project-watch-merge-release-ci-toggle"
                  checked={mergeReleaseWithCi}
                  onChange={(e) => setMergeReleaseWithCi(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                />
                <span>
                  <span className="block font-medium text-slate-800 dark:text-slate-200">
                    Объединять CI и релиз
                  </span>
                  <span className="block text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Склеивать успех CI с описанием релиза, если этот CI выпустил сборку.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 sm:col-span-2 border-t border-slate-200/70 pt-2 dark:border-slate-800/80">
                <input
                  type="checkbox"
                  data-testid="project-watch-auto-rerun-transient-ci-toggle"
                  checked={watchAutoRerunTransientCi}
                  onChange={(e) => setWatchAutoRerunTransientCi(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 mwai-accent-checkbox"
                />
                <span>
                  <span className="block font-medium text-slate-800 dark:text-slate-200">
                    Автоперезапуск упавших джоб CI при сбое раннера (только в режиме Watch)
                  </span>
                  <span className="block text-[0.625rem] text-slate-500 dark:text-slate-400">
                    Отдельное исключение только для Watch: никак не влияет на Build и не меняет код. Если GitHub Actions упал или отменился из-за нехватки hosted-раннера (не ошибка кода), Watch перезапускает упавшие джобы по кругу до зелёной сборки/релиза или реальной ошибки.
                  </span>
                </span>
              </label>
            </div>

            <input
              type="text"
              value={watchCustomFocus}
              onChange={(e) => setWatchCustomFocus(e.target.value)}
              placeholder="Фокус Watch (например: следи за падениями Android-сборки и тегами)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />

            <div
              data-testid="project-settings-watch-status-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-500/25 bg-white/80 px-2.5 py-2 dark:border-teal-500/20 dark:bg-slate-950/60"
            >
              <div className="min-w-0 flex-1 text-[0.6875rem] text-slate-700 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Статус на этом устройстве:
                  </span>
                  <span>
                    {project.policy === 'watch'
                      ? project.watchState?.running
                        ? 'активен'
                        : 'на паузе'
                      : 'выключен'}
                  </span>
                  <span className="font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    · проверок: {project.watchState?.checkCount ?? 0}
                  </span>
                </div>
                {project.watchState?.lastSummary ? (
                  <div className="mt-0.5 truncate text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    {project.watchState.lastSummary}
                  </div>
                ) : (
                  <div className="mt-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    Сводка формируется по данным Watch (локальный кэш и файл сводки .md).
                  </div>
                )}
              </div>
              {onOpenWatchDigest && (
                <button
                  type="button"
                  data-testid="project-settings-open-watch-digest"
                  onClick={() => onOpenWatchDigest(project)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-teal-500/45 bg-teal-500/10 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-teal-800 hover:bg-teal-500/20 dark:border-teal-400/40 dark:bg-teal-500/15 dark:text-teal-200 dark:hover:bg-teal-500/25 whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Открыть сводку</span>
                </button>
              )}
            </div>
          </div>

          {/* Ephemeral Docker / Podman Sandbox */}
          <div
            ref={sandboxSectionRef}
            data-testid="project-sandbox-section"
            className={`space-y-3 rounded-xl border p-3 transition-shadow ${
              highlightSandboxSection
                ? 'border-sky-500 bg-sky-50/75 ring-2 ring-sky-400/50 dark:border-sky-400 dark:bg-sky-950/35'
                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Box className="h-3.5 w-3.5 mwai-accent-text" />
                Песочница проекта (Docker / Podman)
              </div>
              <div className="flex items-center gap-1.5">
                {sandboxStatus?.running ? (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[0.65625rem] font-semibold text-emerald-700 dark:text-emerald-300">
                    Активна · {sandboxStatus.image}
                  </span>
                ) : (
                  <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[0.65625rem] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Выключена
                  </span>
                )}
                {onProbeSandbox && (
                  <button
                    type="button"
                    data-testid="project-sandbox-probe-btn"
                    onClick={onProbeSandbox}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Проверить
                  </button>
                )}
              </div>
            </div>

            <p className="text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-400">
              Запускает одноразовый контейнер для Linux и Windows: и агент, и ваш ручной терминал выполняют сборку, установку зависимостей и тесты внутри <code className="font-mono">/workspace</code>. При остановке или закрытии mwai контейнер и временные кэши полностью удаляются.
            </p>

            {sandboxProbe && (
              <div
                className={`rounded-lg border px-2.5 py-1.5 text-[0.6875rem] ${
                  sandboxProbe.available
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                }`}
              >
                {sandboxProbe.message}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                Быстрый выбор образа
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {SANDBOX_IMAGE_PRESETS.map((preset) => {
                  const selected = sandboxImage.trim() === preset.image;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`sandbox-preset-${preset.id}`}
                      onClick={() => {
                        setSandboxImage(preset.image);
                        if (!sandboxSetupCmd.trim() && preset.defaultSetupCommand) {
                          setSandboxSetupCmd(preset.defaultSetupCommand);
                        }
                        setSandboxError(null);
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-left text-[0.6875rem] transition-colors ${
                        selected
                          ? 'border-sky-500 bg-sky-500/10 font-semibold text-sky-800 dark:border-sky-400 dark:text-sky-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="truncate">{preset.label.split(' ')[0]}</div>
                      <div className="truncate font-mono text-[0.625rem] opacity-75">{preset.image}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="proj-sandbox-image"
                  className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
                >
                  Образ контейнера
                </label>
                <input
                  id="proj-sandbox-image"
                  data-testid="project-sandbox-image-input"
                  type="text"
                  value={sandboxImage}
                  onChange={(e) => {
                    setSandboxImage(e.target.value);
                    setSandboxError(null);
                  }}
                  placeholder="node:22-bookworm-slim"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                  Движок и режим монтирования
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <AnimatedSelect
                    value={sandboxRuntime}
                    onChange={(v) => setSandboxRuntime(v as SandboxRuntimeKind)}
                    ariaLabel="Движок песочницы"
                    options={[
                      { value: 'auto', label: 'Авто (Docker/Podman)' },
                      { value: 'docker', label: 'Docker' },
                      { value: 'podman', label: 'Podman' },
                    ]}
                  />
                  <AnimatedSelect
                    value={sandboxMountMode}
                    onChange={(v) => setSandboxMountMode(v as SandboxMountMode)}
                    ariaLabel="Режим файлов песочницы"
                    options={[
                      { value: 'overlay_ephemeral', label: 'Изолир. кэши' },
                      { value: 'isolated_copy', label: 'Полная копия' },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="proj-sandbox-setup"
                className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
              >
                Команда подготовки при старте (необязательно)
              </label>
              <input
                id="proj-sandbox-setup"
                data-testid="project-sandbox-setup-input"
                type="text"
                value={sandboxSetupCmd}
                onChange={(e) => setSandboxSetupCmd(e.target.value)}
                placeholder="Например: npm ci || pip install -r requirements.txt"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-[0.6875rem] text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  data-testid="project-sandbox-network-off-toggle"
                  checked={sandboxNetworkDisabled}
                  onChange={(e) => setSandboxNetworkDisabled(e.target.checked)}
                  className="h-3.5 w-3.5 mwai-accent-checkbox"
                />
                Отключить сеть внутри контейнера (--network none)
              </label>

              <div className="flex items-center gap-1.5">
                {sandboxStatus?.running ? (
                  onStopSandbox && (
                    <button
                      type="button"
                      data-testid="project-sandbox-stop-btn"
                      disabled={sandboxBusy}
                      onClick={() => void onStopSandbox(project.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:border-rose-400/40 dark:text-rose-200"
                    >
                      <Square className="h-3 w-3" />
                      {sandboxBusy ? 'Остановка…' : 'Остановить и очистить'}
                    </button>
                  )
                ) : (
                  onStartSandbox && (
                    <button
                      type="button"
                      data-testid="project-sandbox-start-btn"
                      disabled={sandboxBusy}
                      onClick={() => {
                        const check = validateSandboxImageName(sandboxImage);
                        if (!check.valid) {
                          setSandboxError(check.error ?? 'Укажите корректный образ контейнера.');
                          return;
                        }
                        setSandboxError(null);
                        const cfg = normalizeProjectSandboxConfig(
                          {
                            runtime: sandboxRuntime,
                            image: check.value,
                            mountMode: sandboxMountMode,
                            ephemeralDirs: project.sandboxConfig?.ephemeralDirs,
                            setupCommand: sandboxSetupCmd.trim(),
                            networkDisabled: sandboxNetworkDisabled,
                          },
                          project.files.map((f) => f.path),
                        );
                        void onStartSandbox(project.id, cfg);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {sandboxBusy ? 'Запуск…' : 'Запустить песочницу'}
                    </button>
                  )
                )}
              </div>
            </div>

            {sandboxError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[0.6875rem] text-rose-700 dark:text-rose-200">
                {sandboxError}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            data-testid="project-settings-save"
            className="mwai-accent-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </div>
  );
}
