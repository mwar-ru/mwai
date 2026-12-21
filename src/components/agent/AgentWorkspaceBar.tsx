import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  Globe,
  ListChecks,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentPolicy,
  PlanStepStatus,
  ProjectFileNode,
  ProjectSession,
  SettingsState,
  SlashCommandConfig,
} from '../../types/mwai';
import { summarizePlanProgress } from '../../core/agentPlan';
import { AgentPlanPanel } from './AgentPlanPanel';
import {
  normalizeSlashCommandName,
  resolveCustomSlashCommand,
  validateSlashCommandDraft,
} from '../../core/mcpSlash';
import { isDesktopPlatform } from '../../core/platformCopy';
import { tokenizeCodeLines } from '../../core/syntaxHighlight';
import { HighlightedTokenList } from '../chat/MarkdownRenderer';

import {
  DEFAULT_AGENT_PANEL_ORDER,
  type AgentDesktopPanels,
  type AgentPanelKey,
  type AgentSidePanelTab,
} from '../../core/uiLayout';
export type { AgentSidePanelTab };

interface AgentWorkspaceBarProps {
  project: ProjectSession;
  sideTab: AgentSidePanelTab;
  isWideMultiColumn?: boolean;
  desktopPanels?: AgentDesktopPanels;
  panelOrder?: AgentPanelKey[];
  pinnedFiles: boolean;
  onChangePolicy: (policy: AgentPolicy) => void;
  onChangeSideTab: (tab: AgentSidePanelTab) => void;
  onToggleDesktopPanel?: (panel: keyof AgentDesktopPanels) => void;
  onReorderPanel?: (from: AgentPanelKey, to: AgentPanelKey) => void;
  onTogglePinFiles: () => void;
  onResolveApproval: (approvalId: string, decision: 'approved' | 'rejected') => void;
  onSwitchProjectPrompt: () => void;
}

export function AgentWorkspaceBar({
  project,
  sideTab,
  isWideMultiColumn = false,
  desktopPanels,
  panelOrder = DEFAULT_AGENT_PANEL_ORDER,
  pinnedFiles,
  onChangePolicy,
  onChangeSideTab,
  onToggleDesktopPanel,
  onReorderPanel,
  onTogglePinFiles,
  onResolveApproval,
  onSwitchProjectPrompt,
}: AgentWorkspaceBarProps) {
  const [draggedTab, setDraggedTab] = useState<AgentPanelKey | null>(null);
  const [dragOverTab, setDragOverTab] = useState<AgentPanelKey | null>(null);
  const pendingApprovals = project.approvals.filter((a) => a.status === 'pending');
  const planSummary = useMemo(() => summarizePlanProgress(project.plan), [project.plan]);
  const filesActive = isWideMultiColumn ? Boolean(desktopPanels?.files) : sideTab === 'files';
  const activeByKey: Record<AgentPanelKey, boolean> = {
    plan: isWideMultiColumn ? Boolean(desktopPanels?.plan) : sideTab === 'plan',
    files: filesActive,
    terminal: isWideMultiColumn ? Boolean(desktopPanels?.terminal) : sideTab === 'terminal',
    preview: isWideMultiColumn ? Boolean(desktopPanels?.preview) : sideTab === 'preview',
  };

  return (
    <div className="mwai-chrome shrink-0 border-b">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
            {project.name}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            ·
          </span>
          <span className="font-mono text-slate-600 dark:text-slate-400">{project.gitBranch}</span>
          {project.hasAgentsMd && (
            <>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="font-mono text-emerald-700 dark:text-emerald-400">
                AGENTS.md{project.agentsFilesCount > 1 ? ` (+${project.agentsFilesCount - 1})` : ''}
              </span>
            </>
          )}
          {project.trustedAutoRelease && (
            <>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span
                className="font-mono text-sky-700 dark:text-sky-400"
                title="Включён доверенный авто-релиз Git для этого проекта"
              >
                Авто-релиз
              </span>
            </>
          )}
          {project.gitDirOverride && (
            <>
              <span aria-hidden="true" className="hidden xl:inline text-slate-400">
                ·
              </span>
              <span
                className="hidden xl:inline font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]"
                title={project.gitDirOverride}
              >
                --git-dir внешний
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented Agent Policy [Auto | Plan | Build] */}
          <div
            role="group"
            aria-label="Политика режима Агент"
            className="flex items-center gap-0.5 rounded-lg bg-slate-200/80 p-0.5 dark:bg-slate-900"
          >
            {(['auto', 'plan', 'build'] as AgentPolicy[]).map((pol) => (
              <button
                key={pol}
                type="button"
                onClick={() => onChangePolicy(pol)}
                aria-pressed={project.policy === pol}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  project.policy === pol
                    ? pol === 'plan'
                      ? 'bg-amber-500 text-slate-950'
                      : 'mwai-accent-soft shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {pol}
              </button>
            ))}
          </div>

          {panelOrder.map((panelKey) => {
            const isActive = activeByKey[panelKey];
            const isDropTarget = draggedTab !== null && draggedTab !== panelKey && dragOverTab === panelKey;
            const meta =
              panelKey === 'plan'
                ? { icon: <ListChecks className="h-3.5 w-3.5" />, label: 'План' }
                : panelKey === 'files'
                  ? { icon: <FolderOpen className="h-3.5 w-3.5" />, label: 'Файлы' }
                  : panelKey === 'terminal'
                    ? { icon: <Terminal className="h-3.5 w-3.5" />, label: 'PTY' }
                    : { icon: <Globe className="h-3.5 w-3.5" />, label: 'Демо' };
            return (
              <button
                key={panelKey}
                type="button"
                draggable={Boolean(onReorderPanel)}
                onDragStart={(e) => {
                  setDraggedTab(panelKey);
                  e.dataTransfer.effectAllowed = 'move';
                  try {
                    e.dataTransfer.setData('text/plain', panelKey);
                  } catch {
                    // ignore restricted dataTransfer
                  }
                }}
                onDragOver={(e) => {
                  if (!draggedTab && !onReorderPanel) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverTab !== panelKey) setDragOverTab(panelKey);
                }}
                onDragLeave={() => {
                  if (dragOverTab === panelKey) setDragOverTab(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  let fromKey = draggedTab;
                  if (!fromKey) {
                    const raw = e.dataTransfer.getData('text/plain');
                    if (
                      raw === 'plan' ||
                      raw === 'files' ||
                      raw === 'terminal' ||
                      raw === 'preview'
                    ) {
                      fromKey = raw;
                    }
                  }
                  if (fromKey && fromKey !== panelKey && onReorderPanel) {
                    onReorderPanel(fromKey, panelKey);
                  }
                  setDraggedTab(null);
                  setDragOverTab(null);
                }}
                onDragEnd={() => {
                  setDraggedTab(null);
                  setDragOverTab(null);
                }}
                onClick={() => {
                  if (isWideMultiColumn && onToggleDesktopPanel) {
                    onToggleDesktopPanel(panelKey);
                  } else {
                    onChangeSideTab(sideTab === panelKey ? 'none' : panelKey);
                  }
                }}
                aria-pressed={isActive}
                data-testid={`agent-toggle-${panelKey}`}
                title={
                  onReorderPanel
                    ? `${meta.label}: нажмите чтобы открыть/скрыть, перетащите чтобы поменять порядок столбцов`
                    : meta.label
                }
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-all whitespace-nowrap tabular-nums ${
                  onReorderPanel ? 'cursor-grab active:cursor-grabbing' : ''
                } ${
                  isDropTarget ? 'ring-2 ring-sky-500/80 ring-offset-1 ring-offset-transparent scale-[1.03]' : ''
                } ${draggedTab === panelKey ? 'opacity-50' : ''} ${
                  isActive
                    ? 'mwai-accent-soft'
                    : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
              >
                {meta.icon}
                <span>{meta.label}</span>
                {panelKey === 'plan' && planSummary.total > 0 && (
                  <span className="font-mono text-[0.65625rem] opacity-80">
                    {planSummary.done}/{planSummary.total}
                  </span>
                )}
              </button>
            );
          })}

          {filesActive && (
            <button
              type="button"
              onClick={onTogglePinFiles}
              aria-pressed={pinnedFiles}
              title="Закрепить дерево файлов"
              aria-label="Закрепить дерево файлов"
              className={`rounded-md border p-1.5 transition-colors ${
                pinnedFiles
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onSwitchProjectPrompt}
            className="rounded-md border border-slate-300/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 whitespace-nowrap"
          >
            Папка
          </button>
        </div>
      </div>

      {/* Plan policy read-only reminder */}
      {project.policy === 'plan' && (
        <div className="border-t border-amber-300/70 bg-amber-50/90 px-4 py-1.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200 sm:px-6">
          Режим <strong>Plan</strong>: мутирующие операции с файлами, Git-запись и локальный shell
          строго заблокированы.
        </div>
      )}

      {/* Pending RepoBoundaryLock / dangerous action banners */}
      {pendingApprovals.map((appr) => {
        const isDanger = appr.severity === 'danger';
        return (
          <div
            key={appr.id}
            data-approval-banner="true"
            className={`flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs sm:px-6 ${
              isDanger
                ? 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100'
                : 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-100'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {isDanger ? (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <div className="min-w-0">
                <div className="font-semibold">{appr.title}</div>
                <div className="mt-0.5 text-[0.71875rem] opacity-90">
                  <code className="font-mono">{appr.command}</code> — {appr.reason}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onResolveApproval(appr.id, 'approved')}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Одобрить
              </button>
              <button
                type="button"
                onClick={() => onResolveApproval(appr.id, 'rejected')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Отклонить
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface AgentSidePanelProps {
  project: ProjectSession;
  tab: AgentSidePanelTab;
  isOverlay?: boolean;
  widthPx?: number;
  platform: SettingsState['platform'];
  isTauri: boolean;
  isAgentRunning?: boolean;
  ptyRunning: boolean;
  ptyShellName: string;
  slashCommands?: SlashCommandConfig[];
  onAddSlashCommand?: (cmd: SlashCommandConfig) => void;
  onDeleteSlashCommand?: (commandName: string) => void;
  onClose: () => void;
  onRunPtyCommand: (command: string) => void;
  onStartPty: () => void;
  onStopPty: () => void;
  onSendCtrlC: () => void;
  onClearPty: () => void;
  onReadProjectFile?: (relativePath: string) => Promise<string | null>;
  onAddPlanComment?: (text: string, stepId?: string) => void;
  onUpdatePlanStepStatus?: (stepId: string, status: PlanStepStatus) => void;
  onCreateManualPlan?: (goal: string, steps: string[]) => void;
  onClearPlan?: () => void;
  onTogglePreviewServer?: (start: boolean) => void;
  onOpenExternalUrl?: (url: string) => void;
}

function FileTreeItem({
  node,
  depth,
  selectedPath,
  onSelect,
}: {
  node: ProjectFileNode;
  depth: number;
  selectedPath: string | null;
  onSelect: (node: ProjectFileNode) => void;
}) {
  const [open, setOpen] = useState(true);
  if (node.kind === 'dir') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/60"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Folder className="h-3.5 w-3.5 text-amber-500" />
          <span className="truncate font-medium">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
            />
          ))}
      </div>
    );
  }
  const active = selectedPath === node.path;
  return (
    <button
      type="button"
      onClick={() => onSelect(node)}
      style={{ paddingLeft: `${depth * 12 + 22}px` }}
      className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs ${
        active
          ? 'mwai-accent-soft font-medium'
          : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800/60'
      }`}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate font-mono">{node.name}</span>
    </button>
  );
}

export function AgentSidePanel({
  project,
  tab,
  isOverlay = false,
  widthPx,
  platform,
  isTauri,
  isAgentRunning = false,
  ptyRunning,
  ptyShellName,
  slashCommands = [],
  onAddSlashCommand,
  onDeleteSlashCommand,
  onClose,
  onRunPtyCommand,
  onStartPty,
  onStopPty,
  onSendCtrlC,
  onClearPty,
  onReadProjectFile,
  onAddPlanComment,
  onUpdatePlanStepStatus,
  onCreateManualPlan,
  onClearPlan,
  onTogglePreviewServer,
  onOpenExternalUrl,
}: AgentSidePanelProps) {
  const [renderedTab, setRenderedTab] = useState<AgentSidePanelTab>(tab);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [liveReload, setLiveReload] = useState(true);
  const [lastReloadAt, setLastReloadAt] = useState<string | null>(null);
  const previewFingerprintRef = useRef<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<ProjectFileNode | null>(null);
  const [loadedContent, setLoadedContent] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauri || !project.previewRunning || !project.previewUrl || !liveReload || tab !== 'preview') {
      previewFingerprintRef.current = null;
      return;
    }
    let versionUrl = '';
    try {
      versionUrl = new URL('/__mwai_version', project.previewUrl).toString();
    } catch {
      return;
    }
    let cancelled = false;
    const pollVersion = async () => {
      try {
        const res = await fetch(versionUrl, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const nextVer = (await res.text()).trim();
        if (!nextVer) return;
        if (previewFingerprintRef.current !== null && previewFingerprintRef.current !== nextVer) {
          setPreviewNonce((n) => n + 1);
          setLastReloadAt(new Date().toTimeString().slice(0, 8));
        }
        previewFingerprintRef.current = nextVer;
      } catch {
        // Ignore transient network errors while preview server restarts
      }
    };
    void pollVersion();
    const timer = window.setInterval(() => {
      void pollVersion();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isTauri, project.previewRunning, project.previewUrl, liveReload, tab]);

  useEffect(() => {
    if (tab !== 'none') {
      setRenderedTab(tab);
      return;
    }
    if (!isOverlay) {
      setRenderedTab('none');
      return;
    }
    const timer = window.setTimeout(() => setRenderedTab('none'), 160);
    return () => window.clearTimeout(timer);
  }, [tab, isOverlay]);
  const fileText = loadedContent ?? selectedFile?.content ?? '// Пустой файл';
  const highlightedFileLines = useMemo(() => {
    if (!selectedFile) return [];
    return tokenizeCodeLines(fileText, selectedFile.language, selectedFile.path).lines;
  }, [fileText, selectedFile]);
  const [ptyInput, setPtyInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [showAddShellCmd, setShowAddShellCmd] = useState(false);
  const [newCmdAlias, setNewCmdAlias] = useState('');
  const [newCmdShell, setNewCmdShell] = useState('');
  const [newCmdDesc, setNewCmdDesc] = useState('');
  const [newCmdStartup, setNewCmdStartup] = useState(false);
  const [newCmdError, setNewCmdError] = useState<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const customShellCommands = useMemo(() => {
    return slashCommands
      .map((cmd) => {
        if (cmd.category !== 'custom' || !cmd.script) return null;
        const resolved = resolveCustomSlashCommand(cmd.command, slashCommands);
        if (resolved?.kind !== 'shell') return null;
        return {
          command: cmd.command,
          description: cmd.description,
          runOnStartup: Boolean(cmd.runOnStartup),
          shellScript: resolved.script,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [slashCommands]);

  const desktop = isDesktopPlatform(platform);

  useEffect(() => {
    if (tab === 'terminal') {
      terminalEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [tab, project.ptyLines.length]);

  const handleSelectFile = async (node: ProjectFileNode) => {
    setSelectedFile(node);
    setFileError(null);
    if (node.content !== undefined) {
      setLoadedContent(node.content);
      return;
    }
    if (!onReadProjectFile) {
      setLoadedContent(null);
      return;
    }
    setLoadingFile(true);
    try {
      const content = await onReadProjectFile(node.path);
      setLoadedContent(content);
    } catch (err) {
      setLoadedContent(null);
      setFileError(
        typeof err === 'string'
          ? err
          : err instanceof Error
            ? err.message
            : 'Не удалось прочитать файл',
      );
    } finally {
      setLoadingFile(false);
    }
  };

  const handlePtyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      const nextIdx = historyIdx === -1 ? cmdHistory.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setPtyInput(cmdHistory[nextIdx]);
    } else if (e.key === 'ArrowDown' && historyIdx !== -1) {
      e.preventDefault();
      const nextIdx = historyIdx + 1;
      if (nextIdx >= cmdHistory.length) {
        setHistoryIdx(-1);
        setPtyInput('');
      } else {
        setHistoryIdx(nextIdx);
        setPtyInput(cmdHistory[nextIdx]);
      }
    }
  };

  const activeTab = isOverlay ? (tab !== 'none' ? tab : renderedTab) : tab;
  if (activeTab === 'none') return null;

  const isClosingOverlay = isOverlay && tab === 'none';

  const panelContent = (
    <section
      aria-label="Инструментальная панель агента"
      data-testid={isOverlay ? 'agent-side-panel-overlay' : `agent-side-panel-${activeTab}`}
      data-overlay={isOverlay ? 'true' : 'false'}
      style={!isOverlay && widthPx ? { width: `${widthPx}px` } : undefined}
      className={
        isOverlay
          ? `relative z-10 flex max-h-[calc(100%-56px)] w-full flex-col rounded-b-2xl border-b border-slate-300/90 bg-white/97 backdrop-blur-xl shadow-2xl overflow-hidden dark:border-slate-700/90 dark:bg-slate-950/97 ${
              isClosingOverlay ? 'mwai-anim-sheet-down-out pointer-events-none' : 'mwai-anim-sheet-down-in'
            }`
          : `mwai-sidebar flex h-full shrink-0 flex-col border-l ${widthPx ? '' : 'w-[390px]'}`
      }
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-300/70 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
        <span>
          {activeTab === 'plan'
            ? 'План задачи и комментарии'
            : activeTab === 'files'
              ? 'Дерево файлов проекта'
              : activeTab === 'terminal'
                ? 'Интерактивный терминал (PTY)'
                : 'HTML-демо (.mwai_preview/)'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Скрыть панель агента"
          className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeTab === 'plan' && (
        <AgentPlanPanel
          plan={project.plan ?? undefined}
          isAgentRunning={isAgentRunning}
          onAddUserComment={(text, stepId) => onAddPlanComment?.(text, stepId)}
          onUpdateStepStatus={(stepId, status) => onUpdatePlanStepStatus?.(stepId, status)}
          onCreateManualPlan={(goal, steps) => onCreateManualPlan?.(goal, steps)}
          onClearPlan={() => onClearPlan?.()}
        />
      )}

      {activeTab === 'files' && (
        <div className="flex flex-1 flex-col min-h-0">
          <div className="max-h-56 overflow-y-auto border-b border-slate-300/70 p-2 dark:border-slate-800">
            {project.files.length === 0 ? (
              <p className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                Файлы пока не загружены или папка пуста.
              </p>
            ) : (
              project.files.map((node) => (
                <FileTreeItem
                  key={node.path}
                  node={node}
                  depth={0}
                  selectedPath={selectedFile?.path || null}
                  onSelect={(n) => {
                    void handleSelectFile(n);
                  }}
                />
              ))
            )}
          </div>
          <div className="flex-1 overflow-auto p-3">
            {selectedFile ? (
              <div>
                <div className="mb-2 font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  {selectedFile.path}
                </div>
                {loadingFile ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Чтение файла…</p>
                ) : fileError ? (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{fileError}</p>
                ) : (
                  <pre className="rounded-lg border border-slate-300/80 bg-[#edf2f7] py-2 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 overflow-x-auto">
                    {highlightedFileLines.map((rowTokens, idx) => (
                      <div key={idx} className="flex px-3">
                        <span className="mr-3 w-7 shrink-0 select-none text-right text-slate-400 dark:text-slate-600 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="whitespace-pre-wrap break-words flex-1 min-w-0">
                          <HighlightedTokenList tokens={rowTokens} />
                        </span>
                      </div>
                    ))}
                  </pre>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Выберите файл в дереве выше для быстрого просмотра содержимого.
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'terminal' && (
        <div className="flex flex-1 flex-col min-h-0 bg-slate-950 font-mono text-xs text-slate-200">
          {/* PTY controls toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 font-sans text-[0.6875rem]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  ptyRunning ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span className="truncate text-slate-200 font-medium">
                {!desktop
                  ? 'Только на ПК'
                  : ptyRunning
                    ? `PTY: ${ptyShellName || (isTauri ? 'shell' : 'превью')}`
                    : isTauri
                      ? 'PTY остановлен'
                      : 'Превью PTY'}
              </span>
            </div>

            {desktop && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onStartPty}
                  title={ptyRunning ? 'Перезапустить PTY-сессию' : 'Запустить PTY-сессию'}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[0.6875rem] font-medium text-slate-100 hover:bg-slate-700"
                >
                  {ptyRunning ? (
                    <>
                      <RotateCcw className="h-3 w-3" />
                      Рестарт
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 text-emerald-400" />
                      Старт
                    </>
                  )}
                </button>
                {ptyRunning && (
                  <>
                    <button
                      type="button"
                      onClick={onSendCtrlC}
                      title="Отправить сигнал прерывания (Ctrl+C)"
                      className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[0.65625rem] text-amber-300 hover:bg-slate-700"
                    >
                      ^C
                    </button>
                    <button
                      type="button"
                      onClick={onStopPty}
                      title="Остановить PTY"
                      aria-label="Остановить PTY"
                      className="rounded border border-slate-700 bg-slate-800 p-1 text-rose-400 hover:bg-slate-700"
                    >
                      <Square className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClearPty}
                  title="Очистить буфер вывода"
                  aria-label="Очистить буфер вывода"
                  className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {/* Custom quick shell commands bar ("как в Godot версии") */}
          {desktop && (customShellCommands.length > 0 || onAddSlashCommand) && (
            <div className="border-b border-slate-800 bg-slate-900/60 px-3 py-2 font-sans">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.65625rem] font-semibold uppercase tracking-wide text-slate-400">
                  Мои shell-команды ({customShellCommands.length})
                </span>
                {onAddSlashCommand && (
                  <button
                    type="button"
                    data-testid="pty-toggle-add-command"
                    onClick={() => {
                      setShowAddShellCmd((v) => !v);
                      setNewCmdError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[0.65625rem] font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Plus className="h-3 w-3" />
                    {showAddShellCmd ? 'Скрыть' : 'Команда'}
                  </button>
                )}
              </div>

              {customShellCommands.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {customShellCommands.map((cmd) => (
                    <div
                      key={cmd.command}
                      className="inline-flex items-center overflow-hidden rounded-md border border-slate-700 bg-slate-800/90 text-[0.6875rem]"
                    >
                      <button
                        type="button"
                        onClick={() => onRunPtyCommand(cmd.shellScript)}
                        title={`${cmd.description} ($ ${cmd.shellScript})`}
                        className="inline-flex items-center gap-1 px-2 py-1 text-slate-100 hover:bg-slate-700"
                      >
                        <Play className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                        <span className="font-mono font-semibold text-sky-300">{cmd.command}</span>
                      </button>
                      {onDeleteSlashCommand && (
                        <button
                          type="button"
                          onClick={() => onDeleteSlashCommand(cmd.command)}
                          aria-label={`Удалить команду ${cmd.command}`}
                          title={`Удалить ${cmd.command}`}
                          className="border-l border-slate-700 px-1.5 py-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {showAddShellCmd && onAddSlashCommand && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleanShell = newCmdShell.trim().replace(/^(?:sh|shell|cmd):/i, '').trim();
                    const draftAlias =
                      newCmdAlias.trim() ||
                      `/${cleanShell
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '')
                        .slice(0, 20)}`;
                    const scriptValue = cleanShell ? `sh:${cleanShell}` : '';
                    const err = validateSlashCommandDraft(
                      {
                        command: draftAlias,
                        description: newCmdDesc.trim() || cleanShell,
                        script: scriptValue,
                      },
                      slashCommands,
                    );
                    if (err) {
                      setNewCmdError(err);
                      return;
                    }
                    const normalized = normalizeSlashCommandName(draftAlias);
                    onAddSlashCommand({
                      command: normalized,
                      description: newCmdDesc.trim() || cleanShell,
                      category: 'custom',
                      runOnStartup: newCmdStartup,
                      script: scriptValue,
                    });
                    setNewCmdAlias('');
                    setNewCmdShell('');
                    setNewCmdDesc('');
                    setNewCmdStartup(false);
                    setNewCmdError(null);
                    setShowAddShellCmd(false);
                  }}
                  className="mt-2 space-y-1.5 rounded-lg border border-slate-700/80 bg-slate-950/80 p-2 text-[0.6875rem]"
                >
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={newCmdAlias}
                      onChange={(e) => setNewCmdAlias(e.target.value)}
                      placeholder="/test (алиас команды)"
                      aria-label="Алиас новой shell-команды"
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100 outline-none focus:border-sky-500"
                    />
                    <input
                      type="text"
                      value={newCmdDesc}
                      onChange={(e) => setNewCmdDesc(e.target.value)}
                      placeholder="Описание (опционально)"
                      aria-label="Описание новой shell-команды"
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 outline-none focus:border-sky-500"
                    />
                  </div>
                  <input
                    type="text"
                    value={newCmdShell}
                    onChange={(e) => setNewCmdShell(e.target.value)}
                    placeholder="cargo test  или  npm run build"
                    aria-label="Shell-команда для выполнения"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100 outline-none focus:border-sky-500"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[0.65625rem] text-slate-300">
                      <input
                        type="checkbox"
                        checked={newCmdStartup}
                        onChange={(e) => setNewCmdStartup(e.target.checked)}
                        className="h-3.5 w-3.5 mwai-accent-checkbox"
                      />
                      Автозапуск при старте
                    </label>
                    <button
                      type="submit"
                      className="rounded mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold"
                    >
                      Сохранить команду
                    </button>
                  </div>
                  {newCmdError && (
                    <div className="text-[0.65625rem] text-rose-400">{newCmdError}</div>
                  )}
                </form>
              )}
            </div>
          )}

          {!desktop ? (
            <div className="flex flex-1 flex-col items-center justify-center p-5 text-center font-sans text-xs text-slate-400">
              <Terminal className="mb-2 h-6 w-6 text-slate-500" />
              <p className="font-medium text-slate-200">
                Интерактивный PTY-терминал доступен на ПК
              </p>
              <p className="mt-1 max-w-[260px] text-[0.71875rem] leading-relaxed text-slate-400">
                На Android локальный shell отключён ограничениями ОС. Вы можете управлять файлами
                проекта или подключаться к ПК через Remote Host.
              </p>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {project.ptyLines.length === 0 ? (
                  <div className="text-slate-500">
                    Буфер пуст. Введите команду ниже (например, <span className="text-slate-300">git status</span> или <span className="text-slate-300">help</span>).
                  </div>
                ) : (
                  project.ptyLines.map((line, i) => (
                    <div
                      key={i}
                      className={`whitespace-pre-wrap break-words ${
                        line.startsWith('$')
                          ? 'mwai-accent-text font-medium'
                          : line.startsWith('✓') || line.includes('Finished')
                            ? 'text-emerald-400'
                            : line.startsWith('⚠') || line.startsWith('[PTY]')
                              ? 'text-amber-300'
                              : line.startsWith('Ошибка') || line.startsWith('✗')
                                ? 'text-rose-400'
                                : 'text-slate-300'
                      }`}
                    >
                      {line}
                    </div>
                  ))
                )}
                <div ref={terminalEndRef} />
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cmd = ptyInput.trim();
                  if (!cmd) return;
                  setCmdHistory((prev) => [...prev.slice(-39), cmd]);
                  setHistoryIdx(-1);
                  onRunPtyCommand(cmd);
                  setPtyInput('');
                }}
                className="flex items-center gap-2 border-t border-slate-800 bg-slate-900/60 px-3 py-2"
              >
                <span className="mwai-accent-text font-semibold">$</span>
                <input
                  type="text"
                  value={ptyInput}
                  onChange={(e) => setPtyInput(e.target.value)}
                  onKeyDown={handlePtyKeyDown}
                  placeholder="git status, cargo check, ls, help, clear…"
                  aria-label="Команда PTY терминала"
                  className="flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-500"
                />
              </form>
            </>
          )}
        </div>
      )}

      {activeTab === 'preview' && (
        <div className="flex flex-1 flex-col min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 px-3 py-2 text-[0.6875rem] dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-1.5 font-mono text-slate-600 dark:text-slate-400">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  project.previewRunning ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              <span className="truncate">
                {project.previewUrl ||
                  (isTauri
                    ? '.mwai_preview/index.html (сервер остановлен)'
                    : 'http://127.0.0.1/.mwai_preview/index.html')}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="preview-live-reload-toggle"
                aria-pressed={liveReload}
                onClick={() => setLiveReload((v) => !v)}
                title={
                  lastReloadAt
                    ? `Автообновление при изменении файлов (последнее: ${lastReloadAt})`
                    : 'Автообновление превью при изменении файлов'
                }
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
                  liveReload
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    liveReload && project.previewRunning
                      ? 'bg-emerald-500'
                      : liveReload
                        ? 'bg-emerald-500/60'
                        : 'bg-slate-400'
                  }`}
                />
                Авто
              </button>
              {onTogglePreviewServer && (
                <button
                  type="button"
                  onClick={() => onTogglePreviewServer(!project.previewRunning)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {project.previewRunning ? (
                    <>
                      <Square className="h-2.5 w-2.5 text-rose-500" />
                      Стоп
                    </>
                  ) : (
                    <>
                      <Play className="h-2.5 w-2.5 text-emerald-500" />
                      Старт
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewNonce((n) => n + 1)}
                title="Обновить превью"
                aria-label="Обновить превью"
                className="rounded border border-slate-300 p-1 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
              {project.previewUrl && onOpenExternalUrl && (
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl(project.previewUrl!)}
                  title="Открыть в браузере"
                  aria-label="Открыть в браузере"
                  className="rounded border border-slate-300 p-1 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
          {project.previewRunning && project.previewUrl && isTauri ? (
            <iframe
              key={`${project.previewUrl}-${previewNonce}`}
              title="Live HTML Preview"
              src={`${project.previewUrl}${project.previewUrl.includes('?') ? '&' : '?'}v=${previewNonce}`}
              className={`w-full bg-slate-950 ${
                isOverlay ? 'h-[48vh] min-h-[280px] max-h-[460px]' : 'flex-1'
              }`}
            />
          ) : (
            <iframe
              key={`srcdoc-${previewNonce}`}
              title="Live HTML Preview"
              sandbox=""
              srcDoc={project.previewHtml}
              className={`w-full bg-slate-950 ${
                isOverlay ? 'h-[48vh] min-h-[280px] max-h-[460px]' : 'flex-1'
              }`}
            />
          )}
        </div>
      )}
    </section>
  );

  if (!isOverlay) return panelContent;

  return (
    <div
      data-testid="agent-overlay-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`absolute inset-0 z-30 flex flex-col justify-start bg-slate-950/45 backdrop-blur-[1.5px] ${
        isClosingOverlay ? 'mwai-anim-backdrop-out pointer-events-none' : 'mwai-anim-backdrop-in'
      }`}
    >
      {panelContent}
    </div>
  );
}
