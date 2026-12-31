import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  AtSign,
  Box,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Code2,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitCommitHorizontal,
  Globe,
  GripVertical,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  ListChecks,
  Loader2,
  LocateFixed,
  Maximize2,
  MessageSquare,
  Minus,
  MoreHorizontal,
  MoveLeft,
  MoveRight,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Rows2,
  Scissors,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Timer,
  Trash2,
  Volume2,
  WrapText,
  X,
} from 'lucide-react';
import type {
  AgentPolicy,
  PlanQuestionAnswer,
  PlanStepStatus,
  ProjectFileNode,
  ProjectSession,
  SandboxProbeResult,
  SandboxSessionStatus,
  SettingsState,
  SlashCommandConfig,
} from '../../types/mwai';
import {
  formatCountdownDuration,
  summarizePlanProgress,
  summarizePlanProgressByDepth,
} from '../../core/agentPlan';
import {
  buildSafeSvgDataUrl,
  classifyProjectAsset,
  formatBytesCompact,
  normalizeAssetPreviewFromRaw,
  type ProjectFilePreviewData,
} from '../../core/assetPreview';
import {
  findExternalHtmlDemoCandidate,
  isPlaceholderPreviewHtml,
  resolvePreviewDemoActionMode,
  type ExternalHtmlDemoCandidate,
} from '../../core/htmlDemo';
import { AgentPlanPanel, type PlanHeaderState } from './AgentPlanPanel';
import { AssetImageViewport } from './AssetImageViewport';
import { GitHistoryPanel } from './GitHistoryPanel';
import { FileGitPreviewPane } from './FileGitPreviewPane';
import { WatchProgressFillBg } from '../WatchProgressFillBg';
import { computeWatchCountdown } from '../../core/watchKnowledge';
import {
  filterSearchableListItems,
  stepDropdownActiveIndex,
  type GitExternalPreviewRequest,
  type GitHistoryCommit,
} from '../../core/gitHistory';
import {
  normalizeSlashCommandName,
  resolveCustomSlashCommand,
  validateSlashCommandDraft,
} from '../../core/mcpSlash';
import { isDesktopPlatform } from '../../core/platformCopy';
import { parsePtyDisplayLine } from '../../core/ptyFormat';
import { tokenizeCodeLines } from '../../core/syntaxHighlight';
import { HighlightedTokenList } from '../chat/MarkdownRenderer';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { useContextMenuBinder, type ContextMenuItem } from '../ui/ContextMenu';
import { PortalPopover } from '../ui/PortalPopover';
import { PaneSearchBar } from '../ui/PaneSearchBar';
import { extractSearchZoneFromElement, filterProjectFileTree } from '../../core/contextualSearch';
import { splitTextBySearchQuery, stepFeedSearchIndex } from '../../core/feedSearch';
import {
  buildLineMatchStartMap,
  findLineSearchMatches,
  injectPreviewSearchScript,
} from '../../core/textSearch';
import {
  FILES_AUTO_SINGLE_HEIGHT_PX,
  FILES_AUTO_SINGLE_WIDTH_PX,
  type WorkspacePaneKind,
} from '../../core/splitLayout';
import { partitionRemoteWatchDevices } from '../../core/settingsSync';
import { SplitAddBottomIcon, SplitAddRightIcon } from '../ui/SplitPaneIcons';
import {
  collectAllDirPaths,
  findFileNodeByPath,
  loadProjectFileTreeState,
  normalizeTreePath,
  saveProjectFileTreeState,
  toggleExpandedDirPath,
} from '../../core/fileTreeState';
import {
  findTreeNode,
  flattenVisibleTreePaths,
  getBaseName,
  getParentDirPath,
  joinRelPath,
  validateEntryName,
  validateRelativeCreationPath,
  type FileTreeClipboardItem,
} from '../../core/manualFileOps';
import {
  DEFAULT_PANE_DISPLAY_PREFS,
  DEFAULT_PANE_FONT_SIZE_PX,
  MAX_PANE_FONT_SIZE_PX,
  MIN_PANE_FONT_SIZE_PX,
  stepPaneFontSizeFromWheel,
  type AdjustablePaneKey,
  type PaneDisplayPrefs,
} from '../../core/paneDisplayPrefs';

import {
  clampFilesSplitRatio,
  DEFAULT_AGENT_PANEL_ORDER,
  DEFAULT_FILES_SPLIT_RATIO,
  type AgentDesktopPanels,
  type AgentPanelKey,
  type AgentSidePanelTab,
  type FilesPanelLayoutMode,
} from '../../core/uiLayout';
export type { AgentSidePanelTab };

function joinDisplayPath(rootPath: string, relativePath: string): string {
  const sep = rootPath.includes('\\') ? '\\' : '/';
  const cleanRoot = rootPath.replace(/[\\/]+$/, '');
  const cleanRel = relativePath.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep);
  return cleanRoot ? `${cleanRoot}${sep}${cleanRel}` : cleanRel;
}

interface AgentWorkspaceBarProps {
  project: ProjectSession;
  sideTab: AgentSidePanelTab;
  isWideMultiColumn?: boolean;
  desktopPanels?: AgentDesktopPanels;
  panelOrder?: AgentPanelKey[];
  pinnedFiles: boolean;
  onResetWorkspaceLayout?: () => void;
  onChangePolicy: (policy: AgentPolicy) => void;
  onChangeSideTab: (tab: AgentSidePanelTab) => void;
  onToggleDesktopPanel?: (panel: keyof AgentDesktopPanels) => void;
  onReorderPanel?: (from: AgentPanelKey, to: AgentPanelKey) => void;
  onTogglePinFiles: () => void;
  onResolveApproval: (approvalId: string, decision: 'approved' | 'rejected') => void;
  onSwitchProjectPrompt?: () => void;
  onOpenSearch?: () => void;
  onToggleWatchRunning?: (running: boolean) => void;
  onRunWatchCheckNow?: () => void;
  onUpdateWatchInterval?: (intervalSec: number) => void;
  onOpenWatchDigest?: () => void;
  onOpenWatchSettings?: () => void;
  onCheckCiWatchNow?: () => void;
  onCancelCiWatch?: () => void;
  onOpenExternalUrl?: (url: string) => void;
  onOpenProjectSettings?: () => void;
  bannersOnly?: boolean;
  hideWatchBannerWhenInTopBar?: boolean;
  hidePlanBannerWhenInTopBar?: boolean;
}

export function AgentWorkspaceBar({
  project,
  sideTab,
  isWideMultiColumn = false,
  desktopPanels,
  panelOrder = DEFAULT_AGENT_PANEL_ORDER,
  pinnedFiles,
  onResetWorkspaceLayout,
  onChangePolicy,
  onChangeSideTab,
  onToggleDesktopPanel,
  onReorderPanel,
  onTogglePinFiles,
  onResolveApproval,
  onSwitchProjectPrompt,
  onOpenSearch,
  onToggleWatchRunning,
  onRunWatchCheckNow,
  onUpdateWatchInterval,
  onOpenWatchDigest,
  onOpenWatchSettings,
  onCheckCiWatchNow,
  onCancelCiWatch,
  onOpenExternalUrl,
  onOpenProjectSettings,
  bannersOnly = false,
  hideWatchBannerWhenInTopBar = false,
  hidePlanBannerWhenInTopBar = false,
}: AgentWorkspaceBarProps) {
  const [draggedTab, setDraggedTab] = useState<AgentPanelKey | null>(null);
  const [dragOverTab, setDragOverTab] = useState<AgentPanelKey | null>(null);
  const dragBtnRefs = useRef<Partial<Record<AgentPanelKey, HTMLButtonElement | null>>>({});
  const justDraggedRef = useRef(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(1280);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowBtnRef = useRef<HTMLButtonElement | null>(null);
  const bindContextMenu = useContextMenuBinder();
  const pendingApprovals = project.approvals.filter((a) => a.status === 'pending');
  const planSummary = useMemo(() => summarizePlanProgress(project.plan), [project.plan]);
  const filesActive = isWideMultiColumn ? Boolean(desktopPanels?.files) : sideTab === 'files';
  const activeByKey: Record<AgentPanelKey, boolean> = {
    plan: isWideMultiColumn ? Boolean(desktopPanels?.plan) : sideTab === 'plan',
    files: filesActive,
    terminal: isWideMultiColumn ? Boolean(desktopPanels?.terminal) : sideTab === 'terminal',
    preview: isWideMultiColumn ? Boolean(desktopPanels?.preview) : sideTab === 'preview',
    git: isWideMultiColumn ? Boolean(desktopPanels?.git) : sideTab === 'git',
  };

  const hasRemoteWatch = useMemo(
    () => (project.remoteWatchDevices ?? []).some((d) => d.active),
    [project.remoteWatchDevices],
  );
  const watchBannerRunning =
    project.policy === 'watch' && !hideWatchBannerWhenInTopBar && Boolean(project.watchState?.running);
  const [watchNowMs, setWatchNowMs] = useState(() => Date.now());
  useEffect(() => {
    setWatchNowMs(Date.now());
    if (!hasRemoteWatch && !watchBannerRunning) return;
    const tickMs = watchBannerRunning ? 1000 : 30_000;
    const timer = window.setInterval(() => setWatchNowMs(Date.now()), tickMs);
    return () => window.clearInterval(timer);
  }, [hasRemoteWatch, watchBannerRunning, project.watchState?.lastCheckAt]);

  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) setBarWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showProjectMetaInline = barWidth >= 1020;
  const showPanelLabelsInline = barWidth >= 760;
  const showUtilityInline = barWidth >= 680;
  const hasBarOverflow =
    Boolean(onResetWorkspaceLayout) ||
    (!showUtilityInline && (filesActive || Boolean(onOpenSearch) || Boolean(onOpenProjectSettings))) ||
    (!showProjectMetaInline && Boolean(project.gitBranch || project.hasAgentsMd || project.trustedAutoRelease));
  void onSwitchProjectPrompt;

  const handlePanelPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    panelKey: AgentPanelKey,
  ) => {
    if (!onReorderPanel || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let currentOver: AgentPanelKey | null = null;

    const findHoverTarget = (clientX: number, clientY: number): AgentPanelKey | null => {
      for (const candidate of panelOrder) {
        if (candidate === panelKey) continue;
        const el = dragBtnRefs.current[candidate];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left - 6 &&
          clientX <= rect.right + 6 &&
          clientY >= rect.top - 14 &&
          clientY <= rect.bottom + 14
        ) {
          return candidate;
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) >= 6) {
        dragging = true;
        setDraggedTab(panelKey);
      }
      if (!dragging) return;
      ev.preventDefault();
      const target = findHoverTarget(ev.clientX, ev.clientY);
      if (target !== currentOver) {
        currentOver = target;
        setDragOverTab(target);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onUp = () => {
      cleanup();
      if (dragging) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);
        if (currentOver && currentOver !== panelKey) {
          onReorderPanel(panelKey, currentOver);
        }
      }
      setDraggedTab(null);
      setDragOverTab(null);
    };

    const onCancel = () => {
      cleanup();
      setDraggedTab(null);
      setDragOverTab(null);
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  void onOpenProjectSettings;
  void onOpenSearch;
  const hasAnyBanner =
    project.policy === 'plan' ||
    project.policy === 'watch' ||
    Boolean(project.ciWatch) ||
    pendingApprovals.length > 0 ||
    (project.remoteWatchDevices ?? []).some((d) => d.active);

  if (bannersOnly && !hasAnyBanner) return null;

  return (
    <div ref={barRef} className={bannersOnly ? 'mwai-chrome shrink-0' : 'mwai-chrome shrink-0 border-b'}>
      {!bannersOnly && (
      <div className="flex h-9 min-h-9 flex-nowrap items-center justify-between gap-1.5 px-2 sm:px-2.5">
        <div className="flex flex-nowrap items-center gap-1.5 min-w-0 text-xs overflow-hidden">
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[170px]">
            {project.name}
          </span>
          {showProjectMetaInline && (
            <>
              <span aria-hidden="true" className="shrink-0 text-slate-400">
                ·
              </span>
              <span className="shrink-0 font-mono text-[0.71875rem] text-slate-600 dark:text-slate-400">
                {project.gitBranch}
              </span>
              {project.hasAgentsMd && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-slate-400">
                    ·
                  </span>
                  <span className="shrink-0 font-mono text-[0.71875rem] text-emerald-700 dark:text-emerald-400">
                    AGENTS.md{project.agentsFilesCount > 1 ? ` (+${project.agentsFilesCount - 1})` : ''}
                  </span>
                </>
              )}
              {project.trustedAutoRelease && barWidth >= 1180 && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-slate-400">
                    ·
                  </span>
                  <span
                    className="shrink-0 font-mono text-[0.71875rem] text-sky-700 dark:text-sky-400"
                    title="Включён доверенный авто-релиз Git для этого проекта"
                  >
                    Авто-релиз
                  </span>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1">
          {/* Segmented Agent Policy [Auto | Plan | Build | Watch] */}
          <div
            role="group"
            aria-label="Политика режима Агент"
            className="flex shrink-0 items-center gap-0.5 rounded-md bg-slate-200/80 p-0.5 dark:bg-slate-900"
          >
            {(['auto', 'plan', 'build', 'watch'] as AgentPolicy[]).map((pol) => (
              <button
                key={pol}
                type="button"
                data-testid={`agent-policy-${pol}`}
                onClick={() => onChangePolicy(pol)}
                aria-pressed={project.policy === pol}
                className={`rounded px-1.5 py-0.5 text-[0.6875rem] font-medium capitalize transition-colors whitespace-nowrap ${
                  project.policy === pol
                    ? pol === 'plan'
                      ? 'bg-amber-500 text-slate-950'
                      : pol === 'watch'
                        ? 'bg-teal-600 text-white'
                        : 'mwai-accent-soft shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {pol === 'watch' ? 'Watch' : pol}
              </button>
            ))}
          </div>

          {panelOrder.map((panelKey, idx) => {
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
            const panelMenu = onReorderPanel
              ? bindContextMenu(() => {
                  const items: ContextMenuItem[] = [];
                  if (idx > 0) {
                    items.push({
                      id: `panel-move-left-${panelKey}`,
                      label: 'Сдвинуть столбец влево',
                      icon: <MoveLeft className="h-3.5 w-3.5" />,
                      onSelect: () => onReorderPanel(panelKey, panelOrder[idx - 1]),
                    });
                  }
                  if (idx < panelOrder.length - 1) {
                    items.push({
                      id: `panel-move-right-${panelKey}`,
                      label: 'Сдвинуть столбец вправо',
                      icon: <MoveRight className="h-3.5 w-3.5" />,
                      onSelect: () => onReorderPanel(panelKey, panelOrder[idx + 1]),
                    });
                  }
                  return { title: `Столбец «${meta.label}»`, items };
                })
              : {};
            return (
              <button
                key={panelKey}
                ref={(el) => {
                  dragBtnRefs.current[panelKey] = el;
                }}
                type="button"
                onPointerDown={(e) => handlePanelPointerDown(e, panelKey)}
                {...panelMenu}
                onClick={() => {
                  if (justDraggedRef.current) return;
                  if (isWideMultiColumn && onToggleDesktopPanel) {
                    onToggleDesktopPanel(panelKey);
                  } else {
                    onChangeSideTab(sideTab === panelKey ? 'none' : panelKey);
                  }
                }}
                aria-pressed={isActive}
                data-testid={`agent-toggle-${panelKey}`}
                data-panel-index={idx}
                title={
                  onReorderPanel
                    ? `${meta.label}: открыть/скрыть, зажмите и потяните (или ПКМ) для порядка`
                    : meta.label
                }
                className={`inline-flex shrink-0 select-none items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.71875rem] font-medium transition-all whitespace-nowrap tabular-nums ${
                  onReorderPanel ? 'cursor-grab active:cursor-grabbing' : ''
                } ${
                  isDropTarget ? 'ring-2 ring-sky-500/80 ring-offset-1 ring-offset-transparent scale-[1.04]' : ''
                } ${draggedTab === panelKey ? 'opacity-50 scale-95' : ''} ${
                  isActive
                    ? 'mwai-accent-soft'
                    : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
              >
                {onReorderPanel && showPanelLabelsInline && (
                  <GripVertical className="h-3 w-3 shrink-0 opacity-40" aria-hidden="true" />
                )}
                {meta.icon}
                {showPanelLabelsInline && <span>{meta.label}</span>}
                {panelKey === 'plan' && planSummary.total > 0 && showPanelLabelsInline && (
                  <span className="font-mono text-[0.65625rem] opacity-80">
                    {planSummary.done}/{planSummary.total}
                  </span>
                )}
              </button>
            );
          })}

          {showUtilityInline && filesActive && (
            <button
              type="button"
              onClick={onTogglePinFiles}
              aria-pressed={pinnedFiles}
              title="Закрепить дерево файлов"
              aria-label="Закрепить дерево файлов"
              className={`shrink-0 rounded-md border p-1 transition-colors ${
                pinnedFiles
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}

          {hasBarOverflow && (
            <div className="relative shrink-0">
              <button
                ref={overflowBtnRef}
                type="button"
                data-testid="agent-bar-overflow-btn"
                aria-haspopup="menu"
                aria-expanded={overflowOpen}
                aria-label="Ещё действия проекта"
                title="Дополнительные действия и параметры макета"
                onClick={() => setOverflowOpen((v) => !v)}
                className={`rounded-md border p-1 transition-colors ${
                  overflowOpen
                    ? 'mwai-accent-soft'
                    : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              <PortalPopover
                open={overflowOpen}
                anchorEl={overflowBtnRef.current}
                onClose={() => setOverflowOpen(false)}
                align="right"
                role="menu"
                testId="agent-bar-overflow-menu"
                minWidth={210}
                maxWidth={260}
                className="mwai-popover w-56 rounded-lg border border-slate-300/90 bg-white/98 p-1.5 text-xs shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
              >
                {!showProjectMetaInline && (
                  <div className="mb-1 border-b border-slate-200/80 px-2 py-1 text-[0.6875rem] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <div className="font-mono text-slate-700 dark:text-slate-200">
                      {project.gitBranch}
                    </div>
                    {project.hasAgentsMd && (
                      <div className="font-mono text-emerald-700 dark:text-emerald-400">
                        AGENTS.md{project.agentsFilesCount > 1 ? ` (+${project.agentsFilesCount - 1})` : ''}
                      </div>
                    )}
                    {project.trustedAutoRelease && (
                      <div className="text-sky-700 dark:text-sky-400">Авто-релиз Git</div>
                    )}
                  </div>
                )}
                {onResetWorkspaceLayout && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onResetWorkspaceLayout();
                      setOverflowOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Сбросить макет блоков</span>
                  </button>
                )}
                {!showUtilityInline && filesActive && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onTogglePinFiles();
                      setOverflowOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Pin className="h-3.5 w-3.5" />
                    <span>{pinnedFiles ? 'Открепить дерево файлов' : 'Закрепить дерево файлов'}</span>
                  </button>
                )}
                {!showUtilityInline && onOpenSearch && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpenSearch();
                      setOverflowOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Поиск по сообщениям</span>
                  </button>
                )}
              </PortalPopover>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Plan policy read-only reminder (hidden when already rendered inline in wide TopBar) */}
      {project.policy === 'plan' && !hidePlanBannerWhenInTopBar && (
        <div
          data-testid="agent-plan-banner"
          className="border-t border-amber-300/70 bg-amber-50/90 px-3 py-1 text-[0.71875rem] text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
        >
          Режим <strong>Plan</strong>: мутирующие операции с файлами, Git-запись и локальный shell
          заблокированы.
        </div>
      )}

      {/* Watch / Слежение persistent read-only monitoring banner (hidden when already rendered inline in wide TopBar) */}
      {project.policy === 'watch' && !hideWatchBannerWhenInTopBar && (() => {
        const watchRunning = Boolean(project.watchState?.running);
        const intervalSec = project.watchConfig?.intervalSec;
        const countdown = computeWatchCountdown({
          intervalSec,
          lastCheckAt: project.watchState?.lastCheckAt,
          running: watchRunning,
          nowMs: watchNowMs,
        });
        const partitionedRemote = partitionRemoteWatchDevices(project.remoteWatchDevices, {
          projectIntervalSec: intervalSec,
          nowMs: watchNowMs,
        });
        const bannerTimingBadge = (
          <span
            data-testid="agent-watch-banner-timing"
            title={
              watchRunning
                ? countdown.isDueNow
                  ? `Интервал: ${countdown.intervalLabel} · проверка сейчас`
                  : `Интервал: ${countdown.intervalLabel} · следующая проверка в ${countdown.nextCheckTimeLabel} (через ${countdown.remainingLabel})`
                : `Интервал: ${countdown.intervalLabel}`
            }
            className="inline-flex shrink-0 items-center gap-1 rounded bg-cyan-500/12 px-1.5 py-0.5 font-mono tabular-nums text-[0.65625rem] font-medium text-cyan-900 dark:bg-cyan-400/15 dark:text-cyan-200"
          >
            <span>{countdown.intervalLabel}</span>
            {watchRunning && countdown.remainingLabel && (
              <>
                <span className="opacity-55">·</span>
                <span className="font-semibold">
                  {countdown.isDueNow ? 'сейчас' : `через ${countdown.remainingLabel}`}
                </span>
              </>
            )}
          </span>
        );
        return (
        <div
          data-testid="agent-watch-banner"
          className="relative overflow-hidden flex flex-wrap items-center justify-between gap-1.5 border-t border-teal-300/80 bg-teal-50/90 px-2.5 py-1 text-[0.71875rem] text-teal-950 dark:border-teal-500/35 dark:bg-teal-950/35 dark:text-teal-100"
        >
          <WatchProgressFillBg
            intervalSec={intervalSec}
            lastCheckAt={project.watchState?.lastCheckAt}
            running={watchRunning}
            testId="agent-watch-progress-bg"
          />
          {onOpenWatchSettings || onOpenProjectSettings ? (
            <button
              type="button"
              data-testid="agent-watch-settings-trigger"
              onClick={onOpenWatchSettings ?? onOpenProjectSettings}
              title="Нажмите, чтобы открыть настройки Watch (интервал, фильтры, фокус)"
              className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-teal-500/15 transition-colors"
            >
              <Eye
                className={`h-3.5 w-3.5 shrink-0 ${
                  watchRunning
                    ? 'text-teal-600 dark:text-teal-400 animate-pulse'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <span className="truncate font-semibold">
                Watch ({watchRunning ? 'активен' : 'пауза'})
                {project.remoteRepo ? ` · ${project.remoteRepo}` : ''}
                {partitionedRemote.live.length > 0
                  ? ` · также на ${partitionedRemote.live.map((d) => d.deviceName).join(', ')}`
                  : partitionedRemote.stale.length > 0
                    ? ` · нет пинга от ${partitionedRemote.stale.map((d) => d.deviceName).join(', ')}`
                    : ''}
              </span>
              {bannerTimingBadge}
              <span className="hidden md:inline truncate opacity-80">
                {project.watchState?.lastSummary
                  ? `· ${project.watchState.lastSummary} · проверок: ${project.watchState.checkCount}`
                  : `· проверок: ${project.watchState?.checkCount ?? 0}`}
              </span>
            </button>
          ) : (
            <div className="relative z-10 flex items-center gap-1.5 min-w-0 flex-1">
              <Eye
                className={`h-3.5 w-3.5 shrink-0 ${
                  watchRunning
                    ? 'text-teal-600 dark:text-teal-400 animate-pulse'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <span className="truncate font-semibold">
                Watch ({watchRunning ? 'активен' : 'пауза'})
                {project.remoteRepo ? ` · ${project.remoteRepo}` : ''}
                {partitionedRemote.live.length > 0
                  ? ` · также на ${partitionedRemote.live.map((d) => d.deviceName).join(', ')}`
                  : partitionedRemote.stale.length > 0
                    ? ` · нет пинга от ${partitionedRemote.stale.map((d) => d.deviceName).join(', ')}`
                    : ''}
              </span>
              {bannerTimingBadge}
              <span className="hidden md:inline truncate opacity-80">
                {project.watchState?.lastSummary
                  ? `· ${project.watchState.lastSummary} · проверок: ${project.watchState.checkCount}`
                  : `· проверок: ${project.watchState?.checkCount ?? 0}`}
              </span>
            </div>
          )}

          <div className="relative z-10 flex shrink-0 items-center gap-1">
            {onUpdateWatchInterval && (
              <AnimatedSelect
                size="xs"
                align="right"
                testId="watch-interval-select"
                ariaLabel="Интервал проверки Watch"
                searchPlaceholder="Интервал…"
                className="w-[82px]"
                value={String(project.watchConfig?.intervalSec ?? 60)}
                onChange={(val) => onUpdateWatchInterval(Number(val))}
                options={[
                  { value: '30', label: '30с' },
                  { value: '60', label: '1м' },
                  { value: '180', label: '3м' },
                  { value: '300', label: '5м' },
                ]}
              />
            )}
            {onOpenWatchDigest && (
              <button
                type="button"
                data-testid="watch-open-digest-btn"
                onClick={onOpenWatchDigest}
                className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white/90 px-2 py-0.5 text-[0.6875rem] font-medium text-teal-900 hover:bg-teal-100 dark:border-teal-700/70 dark:bg-slate-900 dark:text-teal-200 dark:hover:bg-teal-950/60 whitespace-nowrap"
              >
                Сводка
              </button>
            )}
            {onRunWatchCheckNow && (
              <button
                type="button"
                data-testid="watch-check-now-btn"
                onClick={onRunWatchCheckNow}
                title="Проверить сейчас"
                aria-label="Проверить сейчас"
                className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white/90 px-2 py-0.5 text-[0.6875rem] font-medium text-teal-900 hover:bg-teal-100 dark:border-teal-700/70 dark:bg-slate-900 dark:text-teal-200 dark:hover:bg-teal-950/60 whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                <span className="hidden sm:inline">Проверить</span>
              </button>
            )}
            {onToggleWatchRunning && (
              <button
                type="button"
                data-testid="watch-toggle-running-btn"
                onClick={() => onToggleWatchRunning(!project.watchState?.running)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap ${
                  project.watchState?.running
                    ? 'bg-rose-600 text-white hover:bg-rose-500'
                    : 'bg-teal-600 text-white hover:bg-teal-500'
                }`}
              >
                {project.watchState?.running ? (
                  <>
                    <Square className="h-2.5 w-2.5" />
                    Стоп
                  </>
                ) : (
                  <>
                    <Play className="h-2.5 w-2.5" />
                    Старт
                  </>
                )}
              </button>
            )}
          </div>
        </div>
        );
      })()}

      {/* Remote-device Watch notice (shown when Watch is already active on another synced device) */}
      {(project.remoteWatchDevices ?? []).some((d) => d.active) &&
        (project.policy !== 'watch' || hideWatchBannerWhenInTopBar) && (() => {
          const { allActive, live, stale } = partitionRemoteWatchDevices(
            project.remoteWatchDevices,
            { projectIntervalSec: project.watchConfig?.intervalSec, nowMs: watchNowMs },
          );
          if (allActive.length === 0) return null;
          const allStale = live.length === 0;
          const localWatchActive = project.policy === 'watch' && Boolean(project.watchState?.running);
          return (
            <div
              data-testid="remote-watch-indicator"
              data-watch-stale={allStale ? 'true' : 'false'}
              className={`flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1 text-[0.71875rem] ${
                allStale
                  ? 'border-slate-300/60 bg-slate-100/80 text-slate-500 dark:border-slate-700/60 dark:bg-slate-900/50 dark:text-slate-400'
                  : 'border-sky-300/60 bg-sky-50/75 text-sky-900 dark:border-sky-500/25 dark:bg-sky-950/25 dark:text-sky-200'
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <Eye
                  className={`h-3.5 w-3.5 shrink-0 ${
                    allStale
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-sky-600 dark:text-sky-400'
                  }`}
                />
                <span className="truncate">
                  {allStale ? (
                    <>
                      Watch на другом устройстве не отвечает (вероятно выключено):{' '}
                      <strong>{stale.map((d) => d.deviceName).join(', ')}</strong>
                    </>
                  ) : (
                    <>
                      Watch уже включён на другом устройстве:{' '}
                      <strong>{live.map((d) => d.deviceName).join(', ')}</strong>
                      {stale.length > 0 && (
                        <span className="text-slate-500 dark:text-slate-400">
                          {' '}
                          (нет пинга: {stale.map((d) => d.deviceName).join(', ')})
                        </span>
                      )}
                    </>
                  )}
                </span>
              </div>
              <span className="shrink-0 text-[0.65625rem] opacity-80">
                {localWatchActive
                  ? 'На этом устройстве Watch тоже активен'
                  : allStale
                    ? 'Пропущено несколько проверок подряд'
                    : 'На этом устройстве настраивается локально'}
              </span>
            </div>
          );
        })()}

      {/* Suspended background CI watcher banner */}
      {project.ciWatch && (
        <div
          data-testid="agent-ci-watch-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-300/80 bg-sky-50/90 px-4 py-2 text-xs text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/35 dark:text-sky-100 sm:px-6"
        >
          <div className="flex items-start gap-2 min-w-0">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
            <div className="min-w-0">
              <div className="font-semibold">
                Ожидание сборки CI
                {project.ciWatch.runId ? ` #${project.ciWatch.runId}` : ''}
                {project.ciWatch.branch ? ` (${project.ciWatch.branch})` : ''}
                {project.ciWatch.statusText ? ` · ${project.ciWatch.statusText}` : ''}
              </div>
              <div className="mt-0.5 text-[0.71875rem] opacity-85">
                Агент приостановлен и не занимает слот ИИ · проверка каждые{' '}
                {project.ciWatch.pollIntervalSec}с (проверок: {project.ciWatch.pollCount}) ·
                продолжит автоматически после завершения.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {project.ciWatch.webUrl && onOpenExternalUrl && (
              <button
                type="button"
                onClick={() => onOpenExternalUrl(project.ciWatch!.webUrl!)}
                className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white/90 px-2.5 py-1 font-medium text-sky-900 hover:bg-sky-100 dark:border-sky-700/70 dark:bg-slate-900 dark:text-sky-200 dark:hover:bg-sky-950/60 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                CI
              </button>
            )}
            {onCheckCiWatchNow && (
              <button
                type="button"
                data-testid="ci-watch-check-now"
                onClick={onCheckCiWatchNow}
                className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-500 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Проверить сейчас
              </button>
            )}
            {onCancelCiWatch && (
              <button
                type="button"
                data-testid="ci-watch-cancel"
                onClick={onCancelCiWatch}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white/90 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Отменить
              </button>
            )}
          </div>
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
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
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
  fillContainer?: boolean;
  gridCellStyle?: React.CSSProperties;
  gridExpandable?: boolean;
  gridExpanded?: boolean;
  gridExpandDirection?: 'vertical' | 'horizontal';
  onToggleGridExpand?: () => void;
  onMovePanelOrder?: (dir: 'prev' | 'next') => void;
  canMovePrev?: boolean;
  canMoveNext?: boolean;
  movePrevTitle?: string;
  moveNextTitle?: string;
  onMovePanelRow?: (dir: 'up' | 'down') => void;
  canMoveRowUp?: boolean;
  canMoveRowDown?: boolean;
  moveRowUpTitle?: string;
  moveRowDownTitle?: string;
  onSplitPane?: (direction: 'horizontal' | 'vertical') => void;
  canSplitHorizontal?: boolean;
  canSplitVertical?: boolean;
  onChangePanePanel?: (panel: WorkspacePaneKind) => void;
  filesLayoutMode?: FilesPanelLayoutMode;
  onChangeFilesLayoutMode?: (mode: FilesPanelLayoutMode) => void;
  filesSplitRatio?: number;
  onChangeFilesSplitRatio?: (ratio: number) => void;
  filesDisplayPrefs?: PaneDisplayPrefs;
  terminalDisplayPrefs?: PaneDisplayPrefs;
  onUpdatePaneDisplayPrefs?: (key: AdjustablePaneKey, patch: Partial<PaneDisplayPrefs>) => void;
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
  onReadProjectFilePreview?: (relativePath: string) => Promise<ProjectFilePreviewData | null>;
  onOpenProjectPathInSystem?: (relativePath: string) => void;
  onRevealProjectPathInExplorer?: (relativePath: string) => void;
  onMentionProjectPath?: (relativePath: string) => void;
  onRefreshProjectFiles?: () => void;
  fileTreeClipboard?: FileTreeClipboardItem | null;
  onChangeFileTreeClipboard?: (item: FileTreeClipboardItem | null) => void;
  pendingManualFileOpsCount?: number;
  pendingManualFileOpsSummary?: string;
  onClearPendingManualFileOps?: () => void;
  onCreateProjectFile?: (relativePath: string, content?: string) => Promise<boolean | string | void>;
  onCreateProjectDir?: (relativePath: string) => Promise<boolean | string | void>;
  onRenameProjectEntry?: (fromPath: string, toPath: string) => Promise<boolean | string | void>;
  onDeleteProjectEntry?: (relativePath: string, kind: 'file' | 'dir') => Promise<boolean | string | void>;
  onPasteProjectEntry?: (
    targetDir: string,
    clipboard: FileTreeClipboardItem,
  ) => Promise<{ ok: boolean; newPath?: string } | void>;
  onAddPlanComment?: (text: string, stepId?: string) => void;
  onUpdatePlanStepStatus?: (stepId: string, status: PlanStepStatus) => void;
  onUpdatePlanSubStepStatus?: (stepId: string, subStepId: string, status: PlanStepStatus) => void;
  onSplitPlanStep?: (stepId: string, substeps: string[]) => void;
  onRemovePlanStep?: (stepId: string, subStepId?: string) => void;
  onSubmitPlanQuestionnaire?: (answers: PlanQuestionAnswer[]) => void;
  focusPlanQuestionnaireNonce?: number;
  onCreateManualPlan?: (goal: string, steps: string[]) => void;
  onClearPlan?: (options?: { archive?: boolean }) => void;
  onRestoreHistoryPlan?: (planId: string) => void;
  onDeleteHistoryPlan?: (planId: string) => void;
  onClearPlanHistory?: () => void;
  autonomousPlanExecution?: boolean;
  autonomousPlanDelaySec?: number;
  onToggleAutonomousPlanExecution?: (enabled: boolean) => void;
  onTogglePreviewServer?: (start: boolean) => void;
  onGenerateHtmlDemo?: (options?: {
    hasExistingDemo?: boolean;
    externalDemo?: ExternalHtmlDemoCandidate | null;
    forceFresh?: boolean;
  }) => void;
  onMigrateExternalHtmlDemo?: (candidate: ExternalHtmlDemoCandidate) => void | Promise<void>;
  onOpenExternalUrl?: (url: string) => void;
  fileTreeSearchOpen?: boolean;
  onFileTreeSearchOpenChange?: (open: boolean) => void;
  fileTreeSearchFocusNonce?: number;
  terminalSearchOpen?: boolean;
  onTerminalSearchOpenChange?: (open: boolean) => void;
  terminalSearchFocusNonce?: number;
  previewSearchOpen?: boolean;
  onPreviewSearchOpenChange?: (open: boolean) => void;
  previewSearchFocusNonce?: number;
  showGitignoredFiles?: boolean;
  onToggleShowGitignoredFiles?: () => void;
  gitFileFilter?: string | null;
  onChangeGitFileFilter?: (path: string | null) => void;
  onOpenFileGitHistory?: (path: string) => void;
  onLoadGitHistory?: (projectId: string, filePath: string | null) => Promise<GitHistoryCommit[]>;
  onLoadGitCommitDiff?: (projectId: string, hash: string, filePath: string | null) => Promise<string>;
  gitSearchOpen?: boolean;
  onGitSearchOpenChange?: (open: boolean) => void;
  gitSearchFocusNonce?: number;
  filesPaneVisible?: boolean;
  externalFilePreviewRequest?: GitExternalPreviewRequest | null;
  activePreviewFile?: string | null;
  activePreviewCommitHash?: string | null;
  onActivePreviewChange?: (filePath: string | null, commitHash: string | null) => void;
  onOpenDiffInFilesPreview?: (relPath: string, commitHash: string | null) => void;
  sandboxStatus?: SandboxSessionStatus | null;
  sandboxProbe?: SandboxProbeResult | null;
  sandboxBusy?: boolean;
  onStartSandbox?: () => void;
  onStopSandbox?: () => void;
  onOpenSandboxSettings?: () => void;
}

function FileTreeItem({
  node,
  depth,
  selectedPath,
  focusedPath,
  clipboard,
  expandedDirs,
  onToggleDir,
  onFocusNode,
  projectRootPath,
  desktop,
  bindContextMenu,
  onSelect,
  onDoubleClickFile,
  onOpenGitPreview,
  onOpenInSystem,
  onRevealInExplorer,
  onMentionPath,
  onRefreshTree,
  onRequestCreate,
  onRequestRename,
  onRequestDelete,
  onCopyEntry,
  onCutEntry,
  onPasteIntoDir,
  forceOpen = false,
}: {
  node: ProjectFileNode;
  depth: number;
  selectedPath: string | null;
  focusedPath: string | null;
  clipboard: FileTreeClipboardItem | null;
  expandedDirs: ReadonlySet<string>;
  onToggleDir: (dirPath: string) => void;
  onFocusNode: (node: ProjectFileNode) => void;
  projectRootPath: string;
  desktop: boolean;
  bindContextMenu: ReturnType<typeof useContextMenuBinder>;
  onSelect: (node: ProjectFileNode) => void;
  onDoubleClickFile?: (node: ProjectFileNode) => void;
  onOpenGitPreview?: (node: ProjectFileNode) => void;
  onOpenInSystem?: (relativePath: string) => void;
  onRevealInExplorer?: (relativePath: string) => void;
  onMentionPath?: (relativePath: string) => void;
  onRefreshTree?: () => void;
  onRequestCreate?: (kind: 'file' | 'dir', targetDir: string) => void;
  onRequestRename?: (node: ProjectFileNode) => void;
  onRequestDelete?: (node: ProjectFileNode) => void;
  onCopyEntry?: (node: ProjectFileNode) => void;
  onCutEntry?: (node: ProjectFileNode) => void;
  onPasteIntoDir?: (targetDir: string) => void;
  forceOpen?: boolean;
}) {
  const normalizedPath = normalizeTreePath(node.path);
  const isExpanded = forceOpen || expandedDirs.has(normalizedPath);
  const fullPath = joinDisplayPath(projectRootPath, node.path);
  const isCut =
    Boolean(clipboard && clipboard.mode === 'cut' && normalizeTreePath(clipboard.path) === normalizedPath);
  const isFocused = focusedPath !== null && normalizeTreePath(focusedPath) === normalizedPath;

  if (node.kind === 'dir') {
    const folderMenu = bindContextMenu(() => {
      const items: ContextMenuItem[] = [
        {
          id: 'dir-toggle',
          label: isExpanded ? 'Свернуть папку' : 'Развернуть папку',
          icon: isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />,
          onSelect: () => onToggleDir(node.path),
        },
      ];
      if (onRequestCreate) {
        items.push(
          {
            id: 'dir-new-file',
            label: 'Новый файл здесь…',
            icon: <FilePlus className="h-3.5 w-3.5" />,
            dividerBefore: true,
            onSelect: () => onRequestCreate('file', node.path),
          },
          {
            id: 'dir-new-folder',
            label: 'Новая подпапка…',
            icon: <FolderPlus className="h-3.5 w-3.5" />,
            onSelect: () => onRequestCreate('dir', node.path),
          },
        );
      }
      if (clipboard && onPasteIntoDir) {
        items.push({
          id: 'dir-paste',
          label: `Вставить сюда «${clipboard.name}»`,
          icon: <ClipboardPaste className="h-3.5 w-3.5" />,
          onSelect: () => onPasteIntoDir(node.path),
        });
      }
      if (onCutEntry || onCopyEntry || onRequestRename || onRequestDelete) {
        if (onCutEntry) {
          items.push({
            id: 'dir-cut',
            label: 'Вырезать (Ctrl+X)',
            icon: <Scissors className="h-3.5 w-3.5" />,
            dividerBefore: true,
            onSelect: () => onCutEntry(node),
          });
        }
        if (onCopyEntry) {
          items.push({
            id: 'dir-copy',
            label: 'Копировать (Ctrl+C)',
            icon: <Copy className="h-3.5 w-3.5" />,
            dividerBefore: !onCutEntry,
            onSelect: () => onCopyEntry(node),
          });
        }
        if (onRequestRename) {
          items.push({
            id: 'dir-rename',
            label: 'Переименовать (F2)',
            icon: <Pencil className="h-3.5 w-3.5" />,
            onSelect: () => onRequestRename(node),
          });
        }
        if (onRequestDelete) {
          items.push({
            id: 'dir-delete',
            label: 'Удалить папку… (Del)',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () => onRequestDelete(node),
          });
        }
      }
      if (desktop && onOpenInSystem) {
        items.push({
          id: 'dir-open-os',
          label: 'Открыть папку в проводнике',
          icon: <FolderOpen className="h-3.5 w-3.5" />,
          dividerBefore: true,
          onSelect: () => onOpenInSystem(node.path),
        });
      }
      items.push(
        {
          id: 'dir-copy-rel',
          label: 'Скопировать относительный путь',
          icon: <Copy className="h-3.5 w-3.5" />,
          dividerBefore: !(desktop && onOpenInSystem),
          onSelect: () => {
            navigator.clipboard?.writeText(node.path).catch(() => {});
          },
        },
        {
          id: 'dir-copy-abs',
          label: 'Скопировать полный путь',
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => {
            navigator.clipboard?.writeText(fullPath).catch(() => {});
          },
        },
      );
      if (onMentionPath) {
        items.push({
          id: 'dir-mention',
          label: 'Упомянуть в запросе (@путь)',
          icon: <AtSign className="h-3.5 w-3.5" />,
          onSelect: () => onMentionPath(node.path),
        });
      }
      if (onRefreshTree) {
        items.push({
          id: 'dir-refresh',
          label: 'Обновить дерево файлов',
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          dividerBefore: true,
          onSelect: () => onRefreshTree(),
        });
      }
      return { title: node.name, items };
    });

    return (
      <div>
        <button
          type="button"
          data-testid={`file-tree-node-${node.path}`}
          data-tree-path={normalizedPath}
          data-expanded={isExpanded ? 'true' : 'false'}
          aria-expanded={isExpanded}
          onClick={() => {
            onFocusNode(node);
            onToggleDir(node.path);
          }}
          onFocus={() => onFocusNode(node)}
          {...folderMenu}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs transition-opacity ${
            isCut ? 'opacity-55 italic' : ''
          } ${
            isFocused
              ? 'bg-slate-200/90 text-slate-900 ring-1 ring-inset ring-sky-500/45 dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/60'
          }`}
        >
          {isExpanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
          <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span className="truncate font-medium">{node.name}</span>
        </button>
        {isExpanded &&
          node.children?.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              focusedPath={focusedPath}
              clipboard={clipboard}
              expandedDirs={expandedDirs}
              onToggleDir={onToggleDir}
              onFocusNode={onFocusNode}
              projectRootPath={projectRootPath}
              desktop={desktop}
              bindContextMenu={bindContextMenu}
              onSelect={onSelect}
              onDoubleClickFile={onDoubleClickFile}
              onOpenGitPreview={onOpenGitPreview}
              onOpenInSystem={onOpenInSystem}
              onRevealInExplorer={onRevealInExplorer}
              onMentionPath={onMentionPath}
              onRefreshTree={onRefreshTree}
              onRequestCreate={onRequestCreate}
              onRequestRename={onRequestRename}
              onRequestDelete={onRequestDelete}
              onCopyEntry={onCopyEntry}
              onCutEntry={onCutEntry}
              onPasteIntoDir={onPasteIntoDir}
              forceOpen={forceOpen}
            />
          ))}
      </div>
    );
  }

  const active = selectedPath === node.path;
  const assetKind = classifyProjectAsset(node.name).kind;
  const parentDir = getParentDirPath(node.path);
  const fileMenu = bindContextMenu(() => {
    const items: ContextMenuItem[] = [
      {
        id: 'file-preview',
        label: 'Просмотреть в mwai',
        icon: <Eye className="h-3.5 w-3.5" />,
        onSelect: () => (onDoubleClickFile ?? onSelect)(node),
      },
    ];
    if (onRequestCreate) {
      items.push(
        {
          id: 'file-new-sibling',
          label: 'Новый файл рядом…',
          icon: <FilePlus className="h-3.5 w-3.5" />,
          dividerBefore: true,
          onSelect: () => onRequestCreate('file', parentDir),
        },
        {
          id: 'file-new-folder-sibling',
          label: 'Новая папка рядом…',
          icon: <FolderPlus className="h-3.5 w-3.5" />,
          onSelect: () => onRequestCreate('dir', parentDir),
        },
      );
    }
    if (clipboard && onPasteIntoDir) {
      items.push({
        id: 'file-paste-sibling',
        label: `Вставить рядом «${clipboard.name}»`,
        icon: <ClipboardPaste className="h-3.5 w-3.5" />,
        onSelect: () => onPasteIntoDir(parentDir),
      });
    }
    if (onCutEntry || onCopyEntry || onRequestRename || onRequestDelete) {
      if (onCutEntry) {
        items.push({
          id: 'file-cut',
          label: 'Вырезать (Ctrl+X)',
          icon: <Scissors className="h-3.5 w-3.5" />,
          dividerBefore: true,
          onSelect: () => onCutEntry(node),
        });
      }
      if (onCopyEntry) {
        items.push({
          id: 'file-copy',
          label: 'Копировать (Ctrl+C)',
          icon: <Copy className="h-3.5 w-3.5" />,
          dividerBefore: !onCutEntry,
          onSelect: () => onCopyEntry(node),
        });
      }
      if (onRequestRename) {
        items.push({
          id: 'file-rename',
          label: 'Переименовать (F2)',
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => onRequestRename(node),
        });
      }
      if (onRequestDelete) {
        items.push({
          id: 'file-delete',
          label: 'Удалить файл… (Del)',
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => onRequestDelete(node),
        });
      }
    }
    if (onOpenGitPreview) {
      items.push({
        id: 'file-preview-git',
        label: 'История Git файла (в превью)',
        icon: <GitCommitHorizontal className="h-3.5 w-3.5" />,
        dividerBefore: true,
        onSelect: () => onOpenGitPreview(node),
      });
    }
    if (desktop && onOpenInSystem) {
      items.push({
        id: 'file-open-os',
        label: 'Открыть в системной программе',
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () => onOpenInSystem(node.path),
      });
    }
    if (desktop && onRevealInExplorer) {
      items.push({
        id: 'file-reveal',
        label: 'Показать в проводнике',
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => onRevealInExplorer(node.path),
      });
    }
    items.push(
      {
        id: 'file-copy-rel',
        label: 'Скопировать относительный путь',
        icon: <Copy className="h-3.5 w-3.5" />,
        dividerBefore: true,
        onSelect: () => {
          navigator.clipboard?.writeText(node.path).catch(() => {});
        },
      },
      {
        id: 'file-copy-abs',
        label: 'Скопировать полный путь',
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          navigator.clipboard?.writeText(fullPath).catch(() => {});
        },
      },
    );
    if (onMentionPath) {
      items.push({
        id: 'file-mention',
        label: 'Упомянуть в запросе (@путь)',
        icon: <AtSign className="h-3.5 w-3.5" />,
        onSelect: () => onMentionPath(node.path),
      });
    }
    return { title: node.name, items };
  });

  return (
    <button
      type="button"
      data-testid={`file-tree-node-${node.path}`}
      data-tree-path={normalizedPath}
      onClick={() => {
        onFocusNode(node);
        onSelect(node);
      }}
      onFocus={() => onFocusNode(node)}
      onDoubleClick={onDoubleClickFile ? () => onDoubleClickFile(node) : undefined}
      {...fileMenu}
      style={{ paddingLeft: `${depth * 12 + 22}px` }}
      className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs transition-opacity ${
        isCut ? 'opacity-55 italic' : ''
      } ${
        active
          ? 'mwai-accent-soft font-medium'
          : isFocused
            ? 'bg-slate-200/80 text-slate-900 ring-1 ring-inset ring-sky-500/45 dark:bg-slate-800/80 dark:text-slate-100'
            : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800/60'
      }`}
    >
      {assetKind === 'image' || assetKind === 'svg' ? (
        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
      ) : assetKind === 'audio' ? (
        <Volume2 className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-violet-400" />
      ) : (
        <FileCode2 className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="truncate font-mono">{node.name}</span>
    </button>
  );
}

export function AgentSidePanel({
  project,
  tab,
  isOverlay = false,
  fillContainer = false,
  gridCellStyle,
  gridExpandable = false,
  gridExpanded = false,
  gridExpandDirection,
  onToggleGridExpand,
  onMovePanelOrder,
  canMovePrev = false,
  canMoveNext = false,
  movePrevTitle,
  moveNextTitle,
  onMovePanelRow,
  canMoveRowUp = false,
  canMoveRowDown = false,
  moveRowUpTitle,
  moveRowDownTitle,
  onSplitPane,
  canSplitHorizontal = true,
  canSplitVertical = true,
  onChangePanePanel,
  filesLayoutMode = 'auto',
  onChangeFilesLayoutMode,
  filesSplitRatio,
  onChangeFilesSplitRatio,
  filesDisplayPrefs,
  terminalDisplayPrefs,
  onUpdatePaneDisplayPrefs,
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
  onReadProjectFilePreview,
  onOpenProjectPathInSystem,
  onRevealProjectPathInExplorer,
  onMentionProjectPath,
  onRefreshProjectFiles,
  fileTreeClipboard = null,
  onChangeFileTreeClipboard,
  pendingManualFileOpsCount = 0,
  pendingManualFileOpsSummary,
  onClearPendingManualFileOps,
  onCreateProjectFile,
  onCreateProjectDir,
  onRenameProjectEntry,
  onDeleteProjectEntry,
  onPasteProjectEntry,
  onAddPlanComment,
  onUpdatePlanStepStatus,
  onUpdatePlanSubStepStatus,
  onSplitPlanStep,
  onRemovePlanStep,
  onSubmitPlanQuestionnaire,
  focusPlanQuestionnaireNonce = 0,
  onCreateManualPlan,
  onClearPlan,
  onRestoreHistoryPlan,
  onDeleteHistoryPlan,
  onClearPlanHistory,
  autonomousPlanExecution = false,
  autonomousPlanDelaySec = 60,
  onToggleAutonomousPlanExecution,
  onTogglePreviewServer,
  onGenerateHtmlDemo,
  onMigrateExternalHtmlDemo,
  onOpenExternalUrl,
  fileTreeSearchOpen,
  onFileTreeSearchOpenChange,
  fileTreeSearchFocusNonce = 0,
  terminalSearchOpen,
  onTerminalSearchOpenChange,
  terminalSearchFocusNonce = 0,
  previewSearchOpen,
  onPreviewSearchOpenChange,
  previewSearchFocusNonce = 0,
  showGitignoredFiles = false,
  onToggleShowGitignoredFiles,
  gitFileFilter = null,
  onChangeGitFileFilter,
  onOpenFileGitHistory,
  onLoadGitHistory,
  onLoadGitCommitDiff,
  gitSearchOpen,
  onGitSearchOpenChange,
  gitSearchFocusNonce = 0,
  filesPaneVisible = false,
  externalFilePreviewRequest = null,
  activePreviewFile = null,
  activePreviewCommitHash = null,
  onActivePreviewChange,
  onOpenDiffInFilesPreview,
  sandboxStatus = null,
  sandboxProbe = null,
  sandboxBusy = false,
  onStartSandbox,
  onStopSandbox,
  onOpenSandboxSettings,
}: AgentSidePanelProps) {
  const bindContextMenu = useContextMenuBinder();
  const [renderedTab, setRenderedTab] = useState<AgentSidePanelTab>(tab);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [liveReload, setLiveReload] = useState(true);
  const [lastReloadAt, setLastReloadAt] = useState<string | null>(null);
  const previewFingerprintRef = useRef<string | null>(null);
  const fileTreeProjectKey = project.id || project.rootPath || 'default';
  const [expandedDirs, setExpandedDirs] = useState<string[]>(
    () => loadProjectFileTreeState(fileTreeProjectKey).expandedDirs,
  );
  const expandedDirsSet = useMemo(() => new Set(expandedDirs), [expandedDirs]);
  const [selectedFile, setSelectedFile] = useState<ProjectFileNode | null>(() => {
    const saved = loadProjectFileTreeState(fileTreeProjectKey);
    return findFileNodeByPath(project.files, saved.selectedFilePath);
  });
  const [previewMode, setPreviewMode] = useState<'file' | 'git'>('file');
  const [previewGitCommitHash, setPreviewGitCommitHash] = useState<string | null>(null);
  const lastHandledPreviewReqRef = useRef<number>(0);
  const [loadedPreview, setLoadedPreview] = useState<ProjectFilePreviewData | null>(null);
  const [svgViewMode, setSvgViewMode] = useState<'visual' | 'code'>('visual');
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);
  const [svgImgError, setSvgImgError] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [focusedTreePath, setFocusedTreePath] = useState<string | null>(null);
  const [localTreeClipboard, setLocalTreeClipboard] = useState<FileTreeClipboardItem | null>(null);
  const activeTreeClipboard = onChangeFileTreeClipboard ? fileTreeClipboard : localTreeClipboard;
  const setActiveTreeClipboard = (next: FileTreeClipboardItem | null) => {
    if (onChangeFileTreeClipboard) onChangeFileTreeClipboard(next);
    else setLocalTreeClipboard(next);
  };
  const [treeDialog, setTreeDialog] = useState<
    | { kind: 'create_file'; targetDir: string; value: string; error: string | null; busy: boolean }
    | { kind: 'create_dir'; targetDir: string; value: string; error: string | null; busy: boolean }
    | { kind: 'rename'; node: ProjectFileNode; value: string; error: string | null; busy: boolean }
    | { kind: 'delete'; node: ProjectFileNode; error: string | null; busy: boolean }
    | null
  >(null);
  const treeDialogInputRef = useRef<HTMLInputElement | null>(null);
  const treePaneRef = useRef<HTMLDivElement | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [localFilesLayoutMode, setLocalFilesLayoutMode] = useState<FilesPanelLayoutMode>(filesLayoutMode);
  const activeFilesLayoutMode = onChangeFilesLayoutMode ? filesLayoutMode : localFilesLayoutMode;
  const handleSetFilesLayoutMode = (m: FilesPanelLayoutMode) => {
    if (onChangeFilesLayoutMode) onChangeFilesLayoutMode(m);
    else setLocalFilesLayoutMode(m);
  };
  const [localFilesSplitRatio, setLocalFilesSplitRatio] = useState<number>(DEFAULT_FILES_SPLIT_RATIO);
  const activeFilesSplitRatio = clampFilesSplitRatio(
    filesSplitRatio !== undefined ? filesSplitRatio : localFilesSplitRatio,
  );
  const handleSetFilesSplitRatio = (ratio: number) => {
    const clamped = clampFilesSplitRatio(ratio);
    if (onChangeFilesSplitRatio) onChangeFilesSplitRatio(clamped);
    else setLocalFilesSplitRatio(clamped);
  };
  const effectiveFilesDisplayPrefs = filesDisplayPrefs ?? DEFAULT_PANE_DISPLAY_PREFS.files;
  const effectiveTerminalDisplayPrefs = terminalDisplayPrefs ?? DEFAULT_PANE_DISPLAY_PREFS.terminal;
  const filesFontSize = effectiveFilesDisplayPrefs.fontSizePx;
  const filesWordWrap = effectiveFilesDisplayPrefs.wordWrap;
  const terminalFontSize = effectiveTerminalDisplayPrefs.fontSizePx;
  const terminalWordWrap = effectiveTerminalDisplayPrefs.wordWrap;
  const [codePreviewScrollEl, setCodePreviewScrollEl] = useState<HTMLDivElement | null>(null);
  const [ptyOutputEl, setPtyOutputEl] = useState<HTMLDivElement | null>(null);
  const filesFontSizeRef = useRef(filesFontSize);
  const terminalFontSizeRef = useRef(terminalFontSize);
  const onUpdatePaneDisplayPrefsRef = useRef(onUpdatePaneDisplayPrefs);
  filesFontSizeRef.current = filesFontSize;
  terminalFontSizeRef.current = terminalFontSize;
  onUpdatePaneDisplayPrefsRef.current = onUpdatePaneDisplayPrefs;

  useEffect(() => {
    if (!codePreviewScrollEl) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const update = onUpdatePaneDisplayPrefsRef.current;
      if (!update) return;
      e.preventDefault();
      e.stopPropagation();
      const next = stepPaneFontSizeFromWheel(filesFontSizeRef.current, e.deltaY);
      if (next !== filesFontSizeRef.current) {
        update('files', { fontSizePx: next });
      }
    };
    codePreviewScrollEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => codePreviewScrollEl.removeEventListener('wheel', handleWheel);
  }, [codePreviewScrollEl]);

  useEffect(() => {
    if (!ptyOutputEl) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const update = onUpdatePaneDisplayPrefsRef.current;
      if (!update) return;
      e.preventDefault();
      e.stopPropagation();
      const next = stepPaneFontSizeFromWheel(terminalFontSizeRef.current, e.deltaY);
      if (next !== terminalFontSizeRef.current) {
        update('terminal', { fontSizePx: next });
      }
    };
    ptyOutputEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => ptyOutputEl.removeEventListener('wheel', handleWheel);
  }, [ptyOutputEl]);

  const panelSectionRef = useRef<HTMLElement | null>(null);
  const [panelWidth, setPanelWidth] = useState<number>(widthPx ?? 420);
  const [panelMenuOpen, setPanelMenuOpen] = useState(false);
  const panelMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [panelSwitcherOpen, setPanelSwitcherOpen] = useState(false);
  const panelSwitcherBtnRef = useRef<HTMLButtonElement | null>(null);
  const [filesLayoutMenuOpen, setFilesLayoutMenuOpen] = useState(false);
  const filesLayoutBtnRef = useRef<HTMLButtonElement | null>(null);
  const [planViewMode, setPlanViewMode] = useState<'current' | 'history'>('current');
  const [planScrollNonce, setPlanScrollNonce] = useState(0);
  const [planExpandAllNonce, setPlanExpandAllNonce] = useState(0);
  const [planHeaderState, setPlanHeaderState] = useState<PlanHeaderState>(() => ({
    hasPlan: Boolean(project.plan),
    hasActiveNode: false,
    followActiveStep: true,
    expandableCount: 0,
    allExpanded: false,
    historyCount: project.planHistory?.length ?? 0,
    isTreePlan: false,
    progressLevels: summarizePlanProgressByDepth(project.plan, 3),
    overallPercent: summarizePlanProgress(project.plan).percent,
  }));
  const filesContainerRef = useRef<HTMLDivElement | null>(null);
  const filesPreviewPaneRef = useRef<HTMLDivElement | null>(null);
  const [filesContainerSize, setFilesContainerSize] = useState<{ w: number; h: number }>({
    w: 420,
    h: 600,
  });
  const [tightPaneStage, setTightPaneStage] = useState<'tree' | 'preview'>('tree');
  const [internalFileSearchOpen, setInternalFileSearchOpen] = useState(false);
  const [fileTreeQuery, setFileTreeQuery] = useState('');
  const [fileTreeLocalSearchNonce, setFileTreeLocalSearchNonce] = useState(0);
  const fileTreeSearchInputRef = useRef<HTMLInputElement | null>(null);
  const isFileTreeSearchOpen =
    fileTreeSearchOpen !== undefined ? fileTreeSearchOpen : internalFileSearchOpen;
  const setFileTreeSearchOpenSafe = (next: boolean) => {
    if (onFileTreeSearchOpenChange) onFileTreeSearchOpenChange(next);
    else setInternalFileSearchOpen(next);
  };
  const filteredFileTree = useMemo(
    () => filterProjectFileTree(project.files, fileTreeQuery),
    [project.files, fileTreeQuery],
  );
  const hasFileTreeQuery = Boolean(fileTreeQuery.trim());

  const isTightSpace =
    filesContainerSize.h > 0 &&
    (filesContainerSize.h < FILES_AUTO_SINGLE_HEIGHT_PX ||
      filesContainerSize.w < FILES_AUTO_SINGLE_WIDTH_PX);
  const resolvedFilesLayout: 'horizontal' | 'vertical' | 'tree' | 'preview' =
    activeFilesLayoutMode === 'auto'
      ? isTightSpace
        ? tightPaneStage === 'preview' && selectedFile
          ? 'preview'
          : 'tree'
        : filesContainerSize.w >= 540
          ? 'horizontal'
          : 'vertical'
      : activeFilesLayoutMode;
  const isSinglePaneFilesMode =
    resolvedFilesLayout === 'tree' || resolvedFilesLayout === 'preview';

  useEffect(() => {
    if (!isFileTreeSearchOpen || tab !== 'files') return;
    const raf = window.requestAnimationFrame(() => {
      fileTreeSearchInputRef.current?.focus();
      fileTreeSearchInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isFileTreeSearchOpen, fileTreeSearchFocusNonce, fileTreeLocalSearchNonce, tab]);

  useEffect(() => {
    const el = panelSectionRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) setPanelWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab]);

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
  const fileText = loadedPreview?.text ?? selectedFile?.content ?? '// Пустой файл';
  const effectiveVisualDataUrl = useMemo(() => {
    if (!loadedPreview) return undefined;
    if (loadedPreview.kind === 'svg') {
      return (
        loadedPreview.dataUrl ||
        (loadedPreview.text ? buildSafeSvgDataUrl(loadedPreview.text) ?? undefined : undefined)
      );
    }
    return loadedPreview.dataUrl;
  }, [loadedPreview]);
  const highlightedFileLines = useMemo(() => {
    if (!selectedFile) return [];
    if (loadedPreview && loadedPreview.kind !== 'text' && loadedPreview.kind !== 'svg') return [];
    const lang = loadedPreview?.kind === 'svg' ? 'xml' : selectedFile.language;
    return tokenizeCodeLines(fileText, lang, selectedFile.path).lines;
  }, [fileText, selectedFile, loadedPreview]);
  const [ptyInput, setPtyInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [showAddShellCmd, setShowAddShellCmd] = useState(false);
  const [ptyCommandsOpen, setPtyCommandsOpen] = useState(false);
  const [ptyCmdSearchQuery, setPtyCmdSearchQuery] = useState('');
  const [ptyCmdActiveIdx, setPtyCmdActiveIdx] = useState(0);
  const ptyCommandsBtnRef = useRef<HTMLButtonElement | null>(null);
  const ptyCmdSearchInputRef = useRef<HTMLInputElement | null>(null);
  const ptyCmdListRef = useRef<HTMLDivElement | null>(null);
  const ptyInputRef = useRef<HTMLInputElement | null>(null);
  const [newCmdAlias, setNewCmdAlias] = useState('');
  const [newCmdShell, setNewCmdShell] = useState('');
  const [newCmdDesc, setNewCmdDesc] = useState('');
  const [newCmdStartup, setNewCmdStartup] = useState(false);
  const [newCmdError, setNewCmdError] = useState<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  // In-place search state for PTY terminal
  const [internalPtySearchOpen, setInternalPtySearchOpen] = useState(false);
  const [ptySearchQuery, setPtySearchQuery] = useState('');
  const [ptyActiveMatchIdx, setPtyActiveMatchIdx] = useState(-1);
  const [ptyLocalSearchNonce, setPtyLocalSearchNonce] = useState(0);
  const ptyActiveMarkRef = useRef<HTMLElement | null>(null);
  const isPtySearchOpen =
    terminalSearchOpen !== undefined ? terminalSearchOpen : internalPtySearchOpen;
  const setPtySearchOpenSafe = (next: boolean) => {
    if (onTerminalSearchOpenChange) onTerminalSearchOpenChange(next);
    else setInternalPtySearchOpen(next);
    if (!next) {
      setPtySearchQuery('');
      setPtyActiveMatchIdx(-1);
    }
  };
  const ptyDisplayBodies = useMemo(
    () => project.ptyLines.map((line) => parsePtyDisplayLine(line).body),
    [project.ptyLines],
  );
  const ptySearchMatches = useMemo(
    () => findLineSearchMatches(ptyDisplayBodies, ptySearchQuery),
    [ptyDisplayBodies, ptySearchQuery],
  );
  const ptyLineMatchStartMap = useMemo(
    () => buildLineMatchStartMap(ptySearchMatches),
    [ptySearchMatches],
  );
  useEffect(() => {
    if (!ptySearchQuery.trim() || ptySearchMatches.length === 0) {
      setPtyActiveMatchIdx(-1);
      return;
    }
    setPtyActiveMatchIdx((prev) =>
      prev >= 0 && prev < ptySearchMatches.length ? prev : 0,
    );
  }, [ptySearchQuery, ptySearchMatches.length]);
  useEffect(() => {
    if (!isPtySearchOpen || ptyActiveMatchIdx < 0) return;
    ptyActiveMarkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [isPtySearchOpen, ptyActiveMatchIdx, ptySearchQuery]);

  // In-place search state for HTML Demo preview
  const [internalPreviewSearchOpen, setInternalPreviewSearchOpen] = useState(false);
  const [previewSearchQuery, setPreviewSearchQuery] = useState('');
  const [previewTotalMatches, setPreviewTotalMatches] = useState(0);
  const [previewActiveMatchIdx, setPreviewActiveMatchIdx] = useState(-1);
  const [previewLocalSearchNonce, setPreviewLocalSearchNonce] = useState(0);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isPreviewSearchOpen =
    previewSearchOpen !== undefined ? previewSearchOpen : internalPreviewSearchOpen;
  const setPreviewSearchOpenSafe = (next: boolean) => {
    if (onPreviewSearchOpenChange) onPreviewSearchOpenChange(next);
    else setInternalPreviewSearchOpen(next);
    if (!next) {
      setPreviewSearchQuery('');
      setPreviewTotalMatches(0);
      setPreviewActiveMatchIdx(-1);
    }
  };
  const [diskPreviewHtml, setDiskPreviewHtml] = useState<string | null | undefined>(undefined);
  const onReadProjectFileRef = useRef(onReadProjectFile);
  onReadProjectFileRef.current = onReadProjectFile;

  useEffect(() => {
    if (tab !== 'preview' || !isTauri || !onReadProjectFileRef.current) {
      setDiskPreviewHtml(undefined);
      return;
    }
    let cancelled = false;
    onReadProjectFileRef
      .current('.mwai_preview/index.html')
      .then((content) => {
        if (!cancelled) {
          setDiskPreviewHtml(content ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDiskPreviewHtml(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, isTauri, project.id, previewNonce, isAgentRunning]);

  const [isMigratingDemo, setIsMigratingDemo] = useState(false);
  const effectivePreviewHtml =
    isTauri && diskPreviewHtml !== undefined
      ? diskPreviewHtml || project.previewHtml
      : project.previewHtml;
  const previewSrcDoc = useMemo(
    () => injectPreviewSearchScript(effectivePreviewHtml),
    [effectivePreviewHtml],
  );
  const isLiveExternalPreview = Boolean(project.previewRunning && project.previewUrl && isTauri);
  const isDemoPlaceholder = isPlaceholderPreviewHtml(
    isTauri && diskPreviewHtml !== undefined ? diskPreviewHtml : project.previewHtml,
  );
  const hasExistingDemo = !isDemoPlaceholder;
  const externalDemo = useMemo(
    () => findExternalHtmlDemoCandidate(project.files),
    [project.files],
  );
  const demoActionMode = resolvePreviewDemoActionMode({
    isDemoPlaceholder,
    externalDemo,
  });
  const handleRunDirectDemoMigration = async () => {
    if (!externalDemo || !onMigrateExternalHtmlDemo || isMigratingDemo) return;
    setIsMigratingDemo(true);
    try {
      await onMigrateExternalHtmlDemo(externalDemo);
      setPreviewNonce((n) => n + 1);
    } finally {
      setIsMigratingDemo(false);
    }
  };

  useEffect(() => {
    if (tab !== 'preview' || isLiveExternalPreview) return;
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.type !== 'mwai-preview-search-result') return;
      if (typeof d.total === 'number') setPreviewTotalMatches(d.total);
      if (typeof d.active === 'number') setPreviewActiveMatchIdx(d.active);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [tab, isLiveExternalPreview]);

  useEffect(() => {
    if (tab !== 'preview' || isLiveExternalPreview) return;
    const frameWin = previewIframeRef.current?.contentWindow;
    if (!frameWin) return;
    frameWin.postMessage(
      {
        type: 'mwai-preview-search',
        query: isPreviewSearchOpen ? previewSearchQuery : '',
        activeIndex: previewActiveMatchIdx >= 0 ? previewActiveMatchIdx : 0,
      },
      '*',
    );
  }, [tab, isLiveExternalPreview, isPreviewSearchOpen, previewSearchQuery, previewActiveMatchIdx, previewNonce]);

  // In-place search state for Files text/code viewer
  const [codeSearchOpen, setCodeSearchOpen] = useState(false);
  const [codeSearchQuery, setCodeSearchQuery] = useState('');
  const [codeActiveMatchIdx, setCodeActiveMatchIdx] = useState(-1);
  const [codeSearchNonce, setCodeSearchNonce] = useState(0);
  const codeActiveMarkRef = useRef<HTMLElement | null>(null);
  const codeRawLines = useMemo(() => fileText.split('\n'), [fileText]);
  const codeSearchMatches = useMemo(
    () => (codeSearchOpen ? findLineSearchMatches(codeRawLines, codeSearchQuery) : []),
    [codeSearchOpen, codeRawLines, codeSearchQuery],
  );
  const codeLineMatchStartMap = useMemo(
    () => buildLineMatchStartMap(codeSearchMatches),
    [codeSearchMatches],
  );
  useEffect(() => {
    if (!codeSearchQuery.trim() || codeSearchMatches.length === 0) {
      setCodeActiveMatchIdx(-1);
      return;
    }
    setCodeActiveMatchIdx((prev) =>
      prev >= 0 && prev < codeSearchMatches.length ? prev : 0,
    );
  }, [codeSearchQuery, codeSearchMatches.length]);
  useEffect(() => {
    if (!codeSearchOpen || codeActiveMatchIdx < 0) return;
    codeActiveMarkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [codeSearchOpen, codeActiveMatchIdx, codeSearchQuery]);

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

  const filteredShellCommands = useMemo(
    () =>
      filterSearchableListItems(
        customShellCommands,
        ptyCmdSearchQuery,
        (c) => `${c.command} ${c.description} ${c.shellScript}`,
      ),
    [customShellCommands, ptyCmdSearchQuery],
  );

  useEffect(() => {
    if (!ptyCommandsOpen) {
      setPtyCmdSearchQuery('');
      setPtyCmdActiveIdx(0);
      return;
    }
    setPtyCmdActiveIdx(0);
    const raf = window.requestAnimationFrame(() => {
      ptyCmdSearchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [ptyCommandsOpen]);

  useEffect(() => {
    if (!ptyCommandsOpen) return;
    if (filteredShellCommands.length === 0) {
      setPtyCmdActiveIdx(-1);
    } else if (ptyCmdActiveIdx < 0 || ptyCmdActiveIdx >= filteredShellCommands.length) {
      setPtyCmdActiveIdx(0);
    }
  }, [ptyCommandsOpen, filteredShellCommands.length, ptyCmdActiveIdx]);

  useEffect(() => {
    if (!ptyCommandsOpen || ptyCmdActiveIdx < 0) return;
    const el = ptyCmdListRef.current?.querySelector(`[data-pty-cmd-idx="${ptyCmdActiveIdx}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [ptyCommandsOpen, ptyCmdActiveIdx]);

  const desktop = isDesktopPlatform(platform);

  useEffect(() => {
    const el = filesContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setFilesContainerSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab]);

  useEffect(() => {
    if (tab === 'terminal' && !isPtySearchOpen) {
      terminalEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [tab, project.ptyLines.length, isPtySearchOpen]);

  const handleToggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = toggleExpandedDirPath(prev, dirPath);
      saveProjectFileTreeState(fileTreeProjectKey, {
        expandedDirs: next,
        selectedFilePath: selectedFile?.path ?? null,
      });
      return next;
    });
  };

  const allDirPaths = useMemo(() => collectAllDirPaths(project.files), [project.files]);
  const allDirsExpanded =
    allDirPaths.length > 0 && allDirPaths.every((p) => expandedDirs.includes(p));

  const handleCollapseAllDirs = () => {
    setExpandedDirs([]);
    saveProjectFileTreeState(fileTreeProjectKey, {
      expandedDirs: [],
      selectedFilePath: selectedFile?.path ?? null,
    });
  };

  const handleExpandAllDirs = () => {
    setExpandedDirs(allDirPaths);
    saveProjectFileTreeState(fileTreeProjectKey, {
      expandedDirs: allDirPaths,
      selectedFilePath: selectedFile?.path ?? null,
    });
  };

  const canMutateTree = Boolean(
    onCreateProjectFile || onCreateProjectDir || onRenameProjectEntry || onDeleteProjectEntry || onPasteProjectEntry,
  );

  // Sync selectedFile if it was deleted/renamed outside AgentSidePanel
  useEffect(() => {
    if (!selectedFile) return;
    if (!findTreeNode(project.files, selectedFile.path)) {
      setSelectedFile(null);
      setLoadedPreview(null);
    }
  }, [project.files, selectedFile]);

  // Auto-focus input inside tree create/rename dialog (select filename stem on rename)
  useEffect(() => {
    if (!treeDialog || treeDialog.kind === 'delete') return;
    const id = window.setTimeout(() => {
      const el = treeDialogInputRef.current;
      if (!el) return;
      el.focus();
      if (treeDialog.kind === 'rename') {
        const val = el.value;
        const dotIdx = treeDialog.node.kind === 'file' ? val.lastIndexOf('.') : -1;
        el.setSelectionRange(0, dotIdx > 0 ? dotIdx : val.length);
      }
    }, 15);
    return () => window.clearTimeout(id);
  }, [treeDialog?.kind]);

  const ensureDirExpanded = (dirPath: string) => {
    const norm = normalizeTreePath(dirPath);
    if (!norm) return;
    const parts = norm.split('/');
    const ancestors: string[] = [];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      ancestors.push(acc);
    }
    setExpandedDirs((prev) => {
      const nextSet = new Set(prev);
      let changed = false;
      for (const a of ancestors) {
        if (!nextSet.has(a)) {
          nextSet.add(a);
          changed = true;
        }
      }
      if (!changed) return prev;
      const next = Array.from(nextSet);
      saveProjectFileTreeState(fileTreeProjectKey, {
        expandedDirs: next,
        selectedFilePath: selectedFile?.path ?? null,
      });
      return next;
    });
  };

  const resolveActiveTreeTargetDir = (): string => {
    const refPath = focusedTreePath || selectedFile?.path || '';
    if (!refPath) return '';
    const node = findTreeNode(project.files, refPath);
    if (!node) return '';
    return node.kind === 'dir' ? normalizeTreePath(node.path) : getParentDirPath(node.path);
  };

  const handleRequestTreeCreate = (kind: 'file' | 'dir', targetDir: string) => {
    setTreeDialog({
      kind: kind === 'file' ? 'create_file' : 'create_dir',
      targetDir: normalizeTreePath(targetDir),
      value: '',
      error: null,
      busy: false,
    });
  };

  const handleRequestTreeRename = (node: ProjectFileNode) => {
    setTreeDialog({
      kind: 'rename',
      node,
      value: node.name,
      error: null,
      busy: false,
    });
  };

  const handleRequestTreeDelete = (node: ProjectFileNode) => {
    setTreeDialog({
      kind: 'delete',
      node,
      error: null,
      busy: false,
    });
  };

  const handleCopyTreeEntry = (node: ProjectFileNode) => {
    setActiveTreeClipboard({
      mode: 'copy',
      path: normalizeTreePath(node.path),
      name: node.name,
      kind: node.kind,
      projectId: project.id,
    });
  };

  const handleCutTreeEntry = (node: ProjectFileNode) => {
    setActiveTreeClipboard({
      mode: 'cut',
      path: normalizeTreePath(node.path),
      name: node.name,
      kind: node.kind,
      projectId: project.id,
    });
  };

  const handlePasteTreeIntoDir = async (targetDir: string) => {
    if (!activeTreeClipboard || !onPasteProjectEntry) return;
    const normTarget = normalizeTreePath(targetDir);
    const res = await onPasteProjectEntry(normTarget, activeTreeClipboard);
    if (res && res.ok) {
      if (normTarget) ensureDirExpanded(normTarget);
      if (res.newPath) setFocusedTreePath(res.newPath);
      if (activeTreeClipboard.mode === 'cut') {
        setActiveTreeClipboard(null);
      }
    }
  };

  const handleSubmitTreeDialog = async () => {
    if (!treeDialog || treeDialog.busy) return;
    if (treeDialog.kind === 'create_file' || treeDialog.kind === 'create_dir') {
      const check = validateRelativeCreationPath(treeDialog.value);
      if (!check.ok) {
        setTreeDialog({ ...treeDialog, error: check.error });
        return;
      }
      const targetPath = joinRelPath(treeDialog.targetDir, check.path);
      if (findTreeNode(project.files, targetPath)) {
        setTreeDialog({ ...treeDialog, error: `«${targetPath}» уже существует.` });
        return;
      }
      setTreeDialog({ ...treeDialog, busy: true, error: null });
      const res =
        treeDialog.kind === 'create_file'
          ? await onCreateProjectFile?.(targetPath, '')
          : await onCreateProjectDir?.(targetPath);
      if (typeof res === 'string') {
        setTreeDialog({ ...treeDialog, busy: false, error: res });
        return;
      }
      if (res === false) {
        setTreeDialog({ ...treeDialog, busy: false, error: 'Не удалось выполнить операцию.' });
        return;
      }
      if (treeDialog.targetDir) ensureDirExpanded(treeDialog.targetDir);
      if (treeDialog.kind === 'create_dir') ensureDirExpanded(targetPath);
      setFocusedTreePath(targetPath);
      setTreeDialog(null);
      if (treeDialog.kind === 'create_file') {
        const createdNode: ProjectFileNode = {
          path: targetPath,
          name: getBaseName(targetPath),
          kind: 'file',
          content: '',
          sizeBytes: 0,
        };
        setPreviewMode('file');
        setPreviewGitCommitHash(null);
        setSelectedFile(createdNode);
        setLoadedPreview(normalizeAssetPreviewFromRaw(targetPath, '', 0));
      }
      return;
    }

    if (treeDialog.kind === 'rename') {
      const check = validateEntryName(treeDialog.value);
      if (!check.ok) {
        setTreeDialog({ ...treeDialog, error: check.error });
        return;
      }
      const fromPath = normalizeTreePath(treeDialog.node.path);
      const toPath = joinRelPath(getParentDirPath(fromPath), check.name);
      if (fromPath === toPath) {
        setTreeDialog(null);
        return;
      }
      if (fromPath.toLowerCase() !== toPath.toLowerCase() && findTreeNode(project.files, toPath)) {
        setTreeDialog({ ...treeDialog, error: `«${check.name}» уже существует в этой папке.` });
        return;
      }
      setTreeDialog({ ...treeDialog, busy: true, error: null });
      const res = await onRenameProjectEntry?.(fromPath, toPath);
      if (typeof res === 'string') {
        setTreeDialog({ ...treeDialog, busy: false, error: res });
        return;
      }
      if (res === false) {
        setTreeDialog({ ...treeDialog, busy: false, error: 'Не удалось переименовать.' });
        return;
      }
      setFocusedTreePath(toPath);
      if (selectedFile && normalizeTreePath(selectedFile.path) === fromPath) {
        setSelectedFile({
          ...selectedFile,
          path: toPath,
          name: check.name,
        });
      }
      setTreeDialog(null);
      return;
    }

    if (treeDialog.kind === 'delete') {
      setTreeDialog({ ...treeDialog, busy: true, error: null });
      const res = await onDeleteProjectEntry?.(treeDialog.node.path, treeDialog.node.kind);
      if (typeof res === 'string') {
        setTreeDialog({ ...treeDialog, busy: false, error: res });
        return;
      }
      if (res === false) {
        setTreeDialog({ ...treeDialog, busy: false, error: 'Не удалось удалить.' });
        return;
      }
      if (
        selectedFile &&
        (normalizeTreePath(selectedFile.path) === normalizeTreePath(treeDialog.node.path) ||
          (treeDialog.node.kind === 'dir' &&
            normalizeTreePath(selectedFile.path).startsWith(`${normalizeTreePath(treeDialog.node.path)}/`)))
      ) {
        setSelectedFile(null);
        setLoadedPreview(null);
      }
      setFocusedTreePath(null);
      setTreeDialog(null);
    }
  };

  const handleTreePaneKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    const visible = flattenVisibleTreePaths(
      filteredFileTree.nodes,
      expandedDirsSet,
      hasFileTreeQuery,
    );
    const currentIdx = focusedTreePath
      ? visible.findIndex((item) => item.path === normalizeTreePath(focusedTreePath))
      : -1;
    const focusPathInDom = (pathToFocus: string) => {
      setFocusedTreePath(pathToFocus);
      const btns = treePaneRef.current?.querySelectorAll<HTMLButtonElement>('[data-tree-path]');
      if (!btns) return;
      for (const btn of btns) {
        if (btn.dataset.treePath === pathToFocus) {
          btn.focus();
          break;
        }
      }
    };

    if (e.key === 'ArrowDown' && visible.length > 0) {
      e.preventDefault();
      const nextIdx = currentIdx < visible.length - 1 ? currentIdx + 1 : 0;
      focusPathInDom(visible[nextIdx].path);
      return;
    }
    if (e.key === 'ArrowUp' && visible.length > 0) {
      e.preventDefault();
      const nextIdx = currentIdx > 0 ? currentIdx - 1 : visible.length - 1;
      focusPathInDom(visible[nextIdx].path);
      return;
    }
    if (e.key === 'Escape' && activeTreeClipboard) {
      e.preventDefault();
      setActiveTreeClipboard(null);
      return;
    }

    const activeNode =
      focusedTreePath ? findTreeNode(project.files, focusedTreePath) : selectedFile;
    if (e.key === 'ArrowRight' && activeNode?.kind === 'dir') {
      e.preventDefault();
      const norm = normalizeTreePath(activeNode.path);
      if (!expandedDirsSet.has(norm)) {
        handleToggleDir(activeNode.path);
      } else if (activeNode.children?.length) {
        focusPathInDom(normalizeTreePath(activeNode.children[0].path));
      }
      return;
    }
    if (e.key === 'ArrowLeft' && activeNode) {
      e.preventDefault();
      const norm = normalizeTreePath(activeNode.path);
      if (activeNode.kind === 'dir' && expandedDirsSet.has(norm)) {
        handleToggleDir(activeNode.path);
      } else {
        const parent = getParentDirPath(norm);
        if (parent) focusPathInDom(parent);
      }
      return;
    }
    if (e.key === 'F2' && activeNode && onRenameProjectEntry) {
      e.preventDefault();
      handleRequestTreeRename(activeNode);
      return;
    }
    if (e.key === 'Delete' && activeNode && onDeleteProjectEntry) {
      e.preventDefault();
      handleRequestTreeDelete(activeNode);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'c' && activeNode && onPasteProjectEntry) {
        e.preventDefault();
        handleCopyTreeEntry(activeNode);
        return;
      }
      if (key === 'x' && activeNode && onPasteProjectEntry) {
        e.preventDefault();
        handleCutTreeEntry(activeNode);
        return;
      }
      if (key === 'v' && activeTreeClipboard && onPasteProjectEntry) {
        e.preventDefault();
        void handlePasteTreeIntoDir(resolveActiveTreeTargetDir());
        return;
      }
    }
  };

  const emptyTreeAreaMenu = bindContextMenu(() => {
    const items: ContextMenuItem[] = [];
    if (onCreateProjectFile) {
      items.push({
        id: 'tree-root-new-file',
        label: 'Новый файл в корне…',
        icon: <FilePlus className="h-3.5 w-3.5" />,
        onSelect: () => handleRequestTreeCreate('file', ''),
      });
    }
    if (onCreateProjectDir) {
      items.push({
        id: 'tree-root-new-folder',
        label: 'Новая папка в корне…',
        icon: <FolderPlus className="h-3.5 w-3.5" />,
        onSelect: () => handleRequestTreeCreate('dir', ''),
      });
    }
    if (activeTreeClipboard && onPasteProjectEntry) {
      items.push({
        id: 'tree-root-paste',
        label: `Вставить в корень «${activeTreeClipboard.name}»`,
        icon: <ClipboardPaste className="h-3.5 w-3.5" />,
        onSelect: () => void handlePasteTreeIntoDir(''),
      });
    }
    if (onRefreshProjectFiles) {
      items.push({
        id: 'tree-root-refresh',
        label: 'Обновить дерево файлов',
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        dividerBefore: items.length > 0,
        onSelect: () => onRefreshProjectFiles(),
      });
    }
    return { title: project.name || 'Файлы проекта', items };
  });

  // Restore per-project expanded folders & selected file whenever switching projects
  const lastTreeProjectKeyRef = useRef<string>(fileTreeProjectKey);
  useEffect(() => {
    if (lastTreeProjectKeyRef.current === fileTreeProjectKey) return;
    lastTreeProjectKeyRef.current = fileTreeProjectKey;
    const saved = loadProjectFileTreeState(fileTreeProjectKey);
    setExpandedDirs(saved.expandedDirs);
    const restoredFile = findFileNodeByPath(project.files, saved.selectedFilePath);
    setSelectedFile(restoredFile);
    setLoadedPreview(
      restoredFile && restoredFile.content !== undefined
        ? normalizeAssetPreviewFromRaw(restoredFile.path, restoredFile.content, restoredFile.sizeBytes)
        : null,
    );
    setFileError(null);
  }, [fileTreeProjectKey, project.files]);

  // Hydrate initial restored selectedFile preview once if restored on mount without inline content
  const hydratedInitialFileRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedFile) return;
    const key = `${fileTreeProjectKey}:${selectedFile.path}`;
    if (hydratedInitialFileRef.current === key) return;
    hydratedInitialFileRef.current = key;
    if (selectedFile.content !== undefined) {
      setLoadedPreview(
        normalizeAssetPreviewFromRaw(selectedFile.path, selectedFile.content, selectedFile.sizeBytes),
      );
      return;
    }
    if (!onReadProjectFilePreview && !onReadProjectFile) return;
    let cancelled = false;
    setLoadingFile(true);
    void (async () => {
      try {
        if (onReadProjectFilePreview) {
          const preview = await onReadProjectFilePreview(selectedFile.path);
          if (!cancelled) setLoadedPreview(preview);
        } else if (onReadProjectFile) {
          const content = await onReadProjectFile(selectedFile.path);
          if (!cancelled) {
            setLoadedPreview(
              content !== null
                ? normalizeAssetPreviewFromRaw(selectedFile.path, content, selectedFile.sizeBytes)
                : null,
            );
          }
        }
      } catch {
        // Ignore silent restore error
      } finally {
        if (!cancelled) setLoadingFile(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileTreeProjectKey, selectedFile, onReadProjectFilePreview, onReadProjectFile]);

  const handleSelectFile = async (
    node: ProjectFileNode,
    options: { openPreview?: boolean } = {},
  ) => {
    const openPreview = options.openPreview ?? true;
    setSelectedFile(node);
    saveProjectFileTreeState(fileTreeProjectKey, {
      expandedDirs,
      selectedFilePath: node.path,
    });
    if (openPreview) {
      setTightPaneStage('preview');
      if (activeFilesLayoutMode === 'tree') {
        handleSetFilesLayoutMode('preview');
      }
      if (isSinglePaneFilesMode) {
        window.requestAnimationFrame(() => {
          filesPreviewPaneRef.current?.focus({ preventScroll: true });
        });
      }
    }
    setFileError(null);
    setImageDims(null);
    setSvgImgError(false);
    setSvgViewMode('visual');
    if (node.content !== undefined) {
      setLoadedPreview(normalizeAssetPreviewFromRaw(node.path, node.content, node.sizeBytes));
      return;
    }
    if (!onReadProjectFilePreview && !onReadProjectFile) {
      setLoadedPreview(null);
      return;
    }
    setLoadingFile(true);
    try {
      if (onReadProjectFilePreview) {
        const preview = await onReadProjectFilePreview(node.path);
        setLoadedPreview(preview);
      } else if (onReadProjectFile) {
        const content = await onReadProjectFile(node.path);
        setLoadedPreview(
          content !== null
            ? normalizeAssetPreviewFromRaw(node.path, content, node.sizeBytes)
            : null,
        );
      }
    } catch (err) {
      setLoadedPreview(null);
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

  useEffect(() => {
    if (tab !== 'files' || !externalFilePreviewRequest) return;
    if (lastHandledPreviewReqRef.current === externalFilePreviewRequest.nonce) return;
    lastHandledPreviewReqRef.current = externalFilePreviewRequest.nonce;

    const existing = findFileNodeByPath(project.files, externalFilePreviewRequest.relPath);
    const parts = externalFilePreviewRequest.relPath.split(/[\\/]/);
    const fallbackNode: ProjectFileNode = {
      name: parts[parts.length - 1] || externalFilePreviewRequest.relPath,
      path: externalFilePreviewRequest.relPath,
      kind: 'file',
    };
    const node = existing ?? fallbackNode;
    setPreviewMode(externalFilePreviewRequest.mode);
    setPreviewGitCommitHash(externalFilePreviewRequest.commitHash ?? null);
    if (activeFilesLayoutMode === 'tree') {
      handleSetFilesLayoutMode('preview');
    }
    void handleSelectFile(node);
    onActivePreviewChange?.(node.path, externalFilePreviewRequest.commitHash ?? null);
  }, [tab, externalFilePreviewRequest, project.files, activeFilesLayoutMode]);

  const handleOpenFileGitPreviewFromTree = (node: ProjectFileNode) => {
    setPreviewMode('git');
    setPreviewGitCommitHash(null);
    void handleSelectFile(node, { openPreview: true });
    onActivePreviewChange?.(node.path, null);
  };

  // In single-pane Files mode ("preview" / tight auto preview), Esc returns back to the file tree
  useEffect(() => {
    if (tab !== 'files' || resolvedFilesLayout !== 'preview') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) {
        return;
      }
      if (panelMenuOpen || panelSwitcherOpen || codeSearchOpen || isFileTreeSearchOpen) {
        return;
      }
      const activeEl =
        typeof document !== 'undefined' && document.activeElement instanceof Element
          ? document.activeElement
          : null;
      if (activeEl?.closest('[role="dialog"], [role="menu"]')) return;
      if (document.querySelector('[role="dialog"], [data-testid="mobile-sidebar-drawer"]')) return;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        const zone = extractSearchZoneFromElement(activeEl);
        if (zone !== 'files') return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (activeFilesLayoutMode === 'preview') {
        handleSetFilesLayoutMode('tree');
      } else {
        setTightPaneStage('tree');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    tab,
    resolvedFilesLayout,
    activeFilesLayoutMode,
    panelMenuOpen,
    panelSwitcherOpen,
    codeSearchOpen,
    isFileTreeSearchOpen,
  ]);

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

  const hasMoveOrderActions = Boolean(onMovePanelOrder && (canMovePrev || canMoveNext));
  const hasMoveRowActions = Boolean(onMovePanelRow && (canMoveRowUp || canMoveRowDown));
  const hasAnyMoveControls = Boolean(onMovePanelOrder || onMovePanelRow || (gridExpandable && onToggleGridExpand));

  const planProgressSummary = summarizePlanProgress(project.plan);
  const planProgressLevels = summarizePlanProgressByDepth(project.plan, 3);
  const planHistoryCount = project.planHistory?.length ?? planHeaderState.historyCount;
  const planHasProgress = activeTab === 'plan' && planProgressLevels.length > 0;
  const planProgressTooltip = planProgressLevels
    .map(
      (tier) =>
        `${tier.label}: ${tier.done + tier.skipped}/${tier.total} (${tier.percent}%)` +
        (tier.inProgress > 0 ? `, в работе: ${tier.inProgress}` : '') +
        (tier.manualReview > 0 ? `, ручной контроль: ${tier.manualReview}` : '') +
        (tier.blocked > 0 ? `, блокеров: ${tier.blocked}` : ''),
    )
    .join('\n');
  const planLevel1Tier = planProgressLevels.find((t) => t.level === 1);

  const showInlineSplitButtons = Boolean(onSplitPane) && panelWidth >= 220;
  const showInlineFilesLayoutDropdown = activeTab === 'files' && panelWidth >= 330;
  const showInlineFilesDirActions = activeTab === 'files' && panelWidth >= 310;
  const showInlineFilesGitignore =
    activeTab === 'files' && Boolean(onToggleShowGitignoredFiles) && panelWidth >= 360;

  const showInlinePlanHistory = activeTab === 'plan' && panelWidth >= 290;
  const showInlinePlanJump =
    activeTab === 'plan' &&
    planViewMode === 'current' &&
    Boolean(project.plan) &&
    planHeaderState.hasActiveNode &&
    panelWidth >= 240;
  const showInlinePlanExpandAll =
    activeTab === 'plan' &&
    planViewMode === 'current' &&
    planHeaderState.expandableCount > 0 &&
    panelWidth >= 270;
  const showInlinePlanAutonomous =
    activeTab === 'plan' && Boolean(onToggleAutonomousPlanExecution) && panelWidth >= 410;
  const showInlinePlanPercent =
    activeTab === 'plan' && planHasProgress && planViewMode === 'current' && panelWidth >= 200;

  const showInlineArrows =
    activeTab === 'files'
      ? panelWidth >= 440
      : activeTab === 'plan'
        ? panelWidth >= 500
        : panelWidth >= 340;

  const hasPlanOverflowItems =
    activeTab === 'plan' &&
    (!showInlinePlanHistory ||
      (planViewMode === 'current' &&
        Boolean(project.plan) &&
        planHeaderState.hasActiveNode &&
        !showInlinePlanJump) ||
      (planViewMode === 'current' &&
        planHeaderState.expandableCount > 0 &&
        !showInlinePlanExpandAll) ||
      (Boolean(onToggleAutonomousPlanExecution) && !showInlinePlanAutonomous));

  const hasFilesOverflowItems =
    activeTab === 'files' &&
    (!showInlineFilesLayoutDropdown ||
      !showInlineFilesDirActions ||
      (Boolean(onToggleShowGitignoredFiles) && !showInlineFilesGitignore));

  const hasDisplayOverflowItems =
    (activeTab === 'files' || activeTab === 'terminal') && Boolean(onUpdatePaneDisplayPrefs);

  const hasSplitOverflowItems = Boolean(onSplitPane) && !showInlineSplitButtons;

  const showPanelOverflowMenu =
    hasPlanOverflowItems ||
    hasFilesOverflowItems ||
    hasDisplayOverflowItems ||
    hasSplitOverflowItems ||
    (!showInlineArrows && hasAnyMoveControls);

  const filesLayoutOptions = [
    { id: 'auto', label: 'Авто', title: 'Автоматически по размеру блока', icon: <LayoutGrid className="h-3 w-3 shrink-0" /> },
    { id: 'horizontal', label: 'Слева', title: 'Дерево слева, просмотр справа', icon: <Columns2 className="h-3 w-3 shrink-0" /> },
    { id: 'vertical', label: 'Сверху', title: 'Дерево сверху, просмотр снизу', icon: <Rows2 className="h-3 w-3 shrink-0" /> },
    { id: 'tree', label: 'Дерево', title: 'Только дерево файлов', icon: <FolderTree className="h-3 w-3 shrink-0" /> },
    { id: 'preview', label: 'Просмотр', title: 'Только просмотр файла', icon: <FileText className="h-3 w-3 shrink-0" /> },
  ] as const;
  const activeFilesLayoutOption =
    filesLayoutOptions.find((opt) => opt.id === activeFilesLayoutMode) ?? filesLayoutOptions[0];

  const startFilesSplitDrag = (
    axis: 'horizontal' | 'vertical',
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const host = e.currentTarget.parentElement;
    if (!host) return;
    e.preventDefault();
    e.stopPropagation();
    const targetEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      targetEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore unsupported capture
    }
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const treePane = host.querySelector<HTMLElement>('[data-search-zone="files"]');
    document.body.style.cursor = axis === 'horizontal' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
    let done = false;
    let rafId = 0;
    let pendingRatio: number | null = null;
    let committedRatio = activeFilesSplitRatio;

    const applyDomPreview = (ratio: number) => {
      if (treePane) {
        treePane.style.flex = `0 0 ${(ratio * 100).toFixed(2)}%`;
      }
    };

    const cleanup = () => {
      if (done) return;
      done = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (pendingRatio !== null) {
        committedRatio = clampFilesSplitRatio(pendingRatio);
        applyDomPreview(committedRatio);
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        targetEl.releasePointerCapture?.(pointerId);
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      if (Math.abs(committedRatio - activeFilesSplitRatio) > 0.001) {
        handleSetFilesSplitRatio(committedRatio);
      }
    };
    const onMove = (me: PointerEvent) => {
      if (me.pointerType === 'mouse' && me.buttons === 0) {
        cleanup();
        return;
      }
      const nextRatio =
        axis === 'horizontal'
          ? (me.clientX - rect.left) / rect.width
          : (me.clientY - rect.top) / rect.height;
      pendingRatio = clampFilesSplitRatio(nextRatio);
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (pendingRatio !== null) {
            committedRatio = pendingRatio;
            applyDomPreview(committedRatio);
          }
        });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  const panelContent = (
    <section
      ref={panelSectionRef}
      aria-label="Инструментальная панель агента"
      data-testid={isOverlay ? 'agent-side-panel-overlay' : `agent-side-panel-${activeTab}`}
      data-overlay={isOverlay ? 'true' : 'false'}
      data-search-zone={
        activeTab === 'files'
          ? 'files'
          : activeTab === 'terminal'
            ? 'terminal'
            : activeTab === 'preview'
              ? 'preview'
              : activeTab === 'git'
                ? 'git'
                : undefined
      }
      style={
        gridCellStyle
          ? gridCellStyle
          : !isOverlay && !fillContainer && widthPx
            ? { width: `${widthPx}px` }
            : undefined
      }
      className={
        isOverlay
          ? `relative z-10 flex max-h-[calc(100%-56px)] w-full flex-col rounded-b-2xl border-b border-slate-300/90 bg-white/97 backdrop-blur-xl shadow-2xl overflow-hidden dark:border-slate-700/90 dark:bg-slate-950/97 ${
              isClosingOverlay ? 'mwai-anim-sheet-down-out pointer-events-none' : 'mwai-anim-sheet-down-in'
            }`
          : fillContainer
            ? 'mwai-sidebar flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden border border-slate-300/50 dark:border-slate-800/80'
            : `mwai-sidebar flex h-full shrink-0 flex-col border-l ${widthPx ? '' : 'w-[390px]'}`
      }
    >
      {/* Single-line compact panel header */}
      <div
        className={`relative flex shrink-0 flex-col overflow-x-clip border-b border-slate-300/70 text-[0.71875rem] font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100`}
        title={planHasProgress ? planProgressTooltip : undefined}
      >
        <div className="relative flex h-8 min-h-8 flex-nowrap items-center justify-between gap-1 px-2">
          {planHasProgress && planLevel1Tier && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex overflow-hidden opacity-65"
            >
              {(planLevel1Tier.donePct + planLevel1Tier.skippedPct) > 0 && (
                <div
                  style={{ width: `${Math.min(100, planLevel1Tier.donePct + planLevel1Tier.skippedPct)}%` }}
                  className="h-full bg-gradient-to-t from-emerald-500/[0.11] to-transparent transition-[width] duration-300 dark:from-emerald-400/[0.13]"
                />
              )}
              {planLevel1Tier.inProgressPct > 0 && (
                <div
                  style={{ width: `${Math.min(100, planLevel1Tier.inProgressPct)}%` }}
                  className="h-full bg-gradient-to-t from-sky-500/[0.11] to-transparent transition-[width] duration-300 dark:from-sky-400/[0.13]"
                />
              )}
              {planLevel1Tier.manualReviewPct > 0 && (
                <div
                  style={{ width: `${Math.min(100, planLevel1Tier.manualReviewPct)}%` }}
                  className="h-full bg-gradient-to-t from-violet-500/[0.13] to-transparent transition-[width] duration-300 dark:from-violet-400/[0.16]"
                />
              )}
              {planLevel1Tier.blockedPct > 0 && (
                <div
                  style={{ width: `${Math.min(100, planLevel1Tier.blockedPct)}%` }}
                  className="h-full bg-gradient-to-t from-amber-500/[0.12] to-transparent transition-[width] duration-300 dark:from-amber-400/[0.14]"
                />
              )}
            </div>
          )}
          <div className="relative z-[1] flex min-w-0 items-center gap-1.5">
          {onChangePanePanel ? (
            <>
              <button
                ref={panelSwitcherBtnRef}
                type="button"
                data-testid={`pane-switcher-${activeTab}`}
                aria-haspopup="menu"
                aria-expanded={panelSwitcherOpen}
                onClick={() => setPanelSwitcherOpen((v) => !v)}
                title="Переключить тип панели в этом блоке"
                className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-slate-200/75 dark:hover:bg-slate-800"
              >
                <span className="truncate">
                  {activeTab === 'plan'
                    ? 'План'
                    : activeTab === 'files'
                      ? 'Файлы'
                      : activeTab === 'terminal'
                        ? 'PTY'
                        : activeTab === 'git'
                          ? 'История Git'
                          : 'HTML-демо'}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              </button>
              <PortalPopover
                open={panelSwitcherOpen}
                anchorEl={panelSwitcherBtnRef.current}
                onClose={() => setPanelSwitcherOpen(false)}
                align="left"
                role="menu"
                testId={`pane-switcher-menu-${activeTab}`}
                minWidth={172}
                maxWidth={228}
                className="mwai-popover w-44 rounded-lg border border-slate-300/90 bg-white/98 p-1 text-[0.71875rem] font-normal shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
              >
                {(
                  [
                    { id: 'feed', label: 'Диалог', icon: <MessageSquare className="h-3.5 w-3.5" /> },
                    { id: 'files', label: 'Файлы', icon: <FolderOpen className="h-3.5 w-3.5" /> },
                    { id: 'terminal', label: 'PTY (Терминал)', icon: <Terminal className="h-3.5 w-3.5" /> },
                    { id: 'git', label: 'История Git', icon: <GitCommitHorizontal className="h-3.5 w-3.5" /> },
                    { id: 'plan', label: 'План задач', icon: <ListChecks className="h-3.5 w-3.5" /> },
                    { id: 'preview', label: 'HTML-демо', icon: <Globe className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    data-testid={`pane-switch-to-${item.id}`}
                    onClick={() => {
                      onChangePanePanel(item.id);
                      setPanelSwitcherOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                      activeTab === item.id
                        ? 'mwai-accent-soft font-medium'
                        : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {item.icon}
                      {item.label}
                    </span>
                    {activeTab === item.id && <Check className="h-3 w-3" />}
                  </button>
                ))}
              </PortalPopover>
            </>
          ) : (
            <span className="truncate">
              {activeTab === 'plan'
                ? 'План'
                : activeTab === 'files'
                  ? 'Файлы'
                  : activeTab === 'terminal'
                    ? 'PTY'
                    : activeTab === 'git'
                      ? 'История Git'
                      : 'HTML-демо'}
            </span>
          )}
          {activeTab === 'plan' && showInlinePlanPercent && (
            <span
              data-testid="plan-header-percent"
              className="shrink-0 font-mono text-[0.625rem] font-semibold text-slate-600 tabular-nums dark:text-slate-300"
            >
              {planProgressSummary.percent}%
              {planProgressLevels.length > 1 && (
                <span className="ml-0.5 text-[0.5625rem] opacity-65">
                  ·{planProgressLevels.length}у
                </span>
              )}
            </span>
          )}
          {activeTab === 'plan' && showInlinePlanHistory && (
            <>
              <span
                aria-hidden="true"
                className="h-3.5 w-px shrink-0 bg-slate-300/80 dark:bg-slate-700/80"
              />
              {planViewMode === 'history' ? (
                <button
                  type="button"
                  data-testid="plan-tab-current"
                  aria-pressed={false}
                  onClick={() => setPlanViewMode('current')}
                  title="Вернуться к текущему плану"
                  className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded px-1.5 text-[0.625rem] font-medium mwai-accent-soft transition-colors hover:opacity-90 whitespace-nowrap"
                >
                  <Layers className="h-3 w-3 shrink-0" />
                  <span>К плану</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="plan-tab-history"
                  aria-pressed={false}
                  onClick={() => setPlanViewMode('history')}
                  title={`История планов (${planHistoryCount})`}
                  className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded px-1.5 text-[0.625rem] font-medium text-slate-600 transition-colors hover:bg-slate-200/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 whitespace-nowrap"
                >
                  <History className="h-3 w-3 shrink-0 opacity-80" />
                  {panelWidth >= 340 && <span>История</span>}
                  {planHistoryCount > 0 && (
                    <span className="rounded bg-slate-500/15 px-1 font-mono text-[0.5625rem] leading-[1.3] opacity-85 tabular-nums dark:bg-slate-400/15">
                      {planHistoryCount}
                    </span>
                  )}
                </button>
              )}
            </>
          )}
          {showInlineFilesLayoutDropdown && (
            <div className="relative shrink-0">
              <button
                ref={filesLayoutBtnRef}
                type="button"
                data-testid="files-layout-dropdown-btn"
                aria-haspopup="menu"
                aria-expanded={filesLayoutMenuOpen}
                onClick={() => setFilesLayoutMenuOpen((v) => !v)}
                title={`Вид панели файлов: ${activeFilesLayoutOption.title}`}
                className="inline-flex items-center gap-1 rounded border border-slate-300/80 bg-white/75 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 transition-colors hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/75 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {activeFilesLayoutOption.icon}
                <span>{activeFilesLayoutOption.label}</span>
                <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-60" />
              </button>
              <PortalPopover
                open={filesLayoutMenuOpen}
                anchorEl={filesLayoutBtnRef.current}
                onClose={() => setFilesLayoutMenuOpen(false)}
                align="left"
                role="menu"
                testId="files-layout-menu"
                minWidth={172}
                maxWidth={228}
                className="mwai-popover w-44 rounded-lg border border-slate-300/90 bg-white/98 p-1 text-[0.71875rem] font-normal shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
              >
                {filesLayoutOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    data-testid={`files-layout-${opt.id}`}
                    aria-pressed={activeFilesLayoutMode === opt.id}
                    onClick={() => {
                      handleSetFilesLayoutMode(opt.id);
                      if (opt.id === 'tree') setTightPaneStage('tree');
                      if (opt.id === 'preview') setTightPaneStage('preview');
                      setFilesLayoutMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                      activeFilesLayoutMode === opt.id
                        ? 'mwai-accent-soft font-medium'
                        : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {opt.icon}
                      {opt.label}
                    </span>
                    {activeFilesLayoutMode === opt.id && <Check className="h-3 w-3" />}
                  </button>
                ))}
              </PortalPopover>
            </div>
          )}
        </div>

        <div className="relative z-[1] flex shrink-0 flex-nowrap items-center gap-0.5">
          {showInlinePlanJump && (
            <button
              type="button"
              data-testid="plan-scroll-to-active-btn"
              onClick={() => setPlanScrollNonce((n) => n + 1)}
              aria-pressed={planHeaderState.followActiveStep}
              title={
                planHeaderState.followActiveStep
                  ? 'Автоподскролл к текущему шагу включён — нажмите, чтобы прокрутить к нему'
                  : 'Прокрутить к текущему шагу и включить автоподскролл'
              }
              aria-label="К текущему шагу"
              className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded transition-colors ${
                planHeaderState.followActiveStep
                  ? 'mwai-accent-soft'
                  : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <LocateFixed className="h-3 w-3" />
            </button>
          )}
          {showInlinePlanExpandAll && (
            <button
              type="button"
              data-testid="plan-toggle-expand-all"
              onClick={() => setPlanExpandAllNonce((n) => n + 1)}
              aria-pressed={planHeaderState.allExpanded}
              title={planHeaderState.allExpanded ? 'Свернуть все шаги' : 'Развернуть все шаги'}
              aria-label={planHeaderState.allExpanded ? 'Свернуть все' : 'Развернуть все'}
              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {planHeaderState.allExpanded ? (
                <ChevronsDownUp className="h-3 w-3" />
              ) : (
                <ChevronsUpDown className="h-3 w-3" />
              )}
            </button>
          )}
          {showInlinePlanAutonomous && onToggleAutonomousPlanExecution && (
            <button
              type="button"
              data-testid="plan-autonomous-toggle"
              aria-pressed={autonomousPlanExecution}
              onClick={() => onToggleAutonomousPlanExecution(!autonomousPlanExecution)}
              title={
                autonomousPlanExecution
                  ? `Автопереход между этапами включён: после завершения текущего локального плана агент перейдёт к следующему этапу через ${formatCountdownDuration(autonomousPlanDelaySec)}.`
                  : 'Автопереход между этапами выключен: агент доведёт текущий локальный план до конца и остановится. Включите, чтобы сам переходил к следующим этапам глобального плана.'
              }
              className={`inline-flex h-[22px] items-center gap-1 rounded border px-1.5 text-[0.625rem] font-medium transition-colors whitespace-nowrap ${
                autonomousPlanExecution
                  ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-400/40 dark:bg-emerald-500/18 dark:text-emerald-300 dark:hover:bg-emerald-500/28'
                  : 'border-slate-300/80 bg-white/70 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-900/55 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Timer className="h-2.5 w-2.5 shrink-0" />
              <span>{autonomousPlanExecution ? 'Автопереход: вкл' : 'Автопереход'}</span>
            </button>
          )}
          {activeTab === 'files' && (
            <button
              type="button"
              data-testid="files-search-button"
              onClick={() => {
                if (resolvedFilesLayout === 'preview') {
                  if (activeFilesLayoutMode === 'preview') {
                    handleSetFilesLayoutMode('tree');
                  }
                  setTightPaneStage('tree');
                  setFileTreeSearchOpenSafe(true);
                  setFileTreeLocalSearchNonce((n) => n + 1);
                  return;
                }
                const next = !isFileTreeSearchOpen;
                setFileTreeSearchOpenSafe(next);
                if (next) {
                  setTightPaneStage('tree');
                  setFileTreeLocalSearchNonce((n) => n + 1);
                }
              }}
              aria-pressed={isFileTreeSearchOpen}
              title="Поиск по файлам проекта (Ctrl+F)"
              aria-label="Поиск по файлам проекта"
              className={`inline-flex rounded p-1 transition-colors ${
                isFileTreeSearchOpen
                  ? 'mwai-accent-soft'
                  : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Search className="h-3 w-3" />
            </button>
          )}
          {showInlineFilesGitignore && onToggleShowGitignoredFiles && (
            <button
              type="button"
              data-testid="files-toggle-gitignore"
              onClick={onToggleShowGitignoredFiles}
              aria-pressed={showGitignoredFiles}
              title={
                showGitignoredFiles
                  ? 'Скрывать файлы из .gitignore в дереве проекта'
                  : 'Показывать скрытые файлы из .gitignore в дереве проекта'
              }
              aria-label="Показывать файлы из .gitignore"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors ${
                showGitignoredFiles
                  ? 'mwai-accent-soft'
                  : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              {showGitignoredFiles ? (
                <Eye className="h-3 w-3 shrink-0" />
              ) : (
                <EyeOff className="h-3 w-3 shrink-0" />
              )}
              {panelWidth >= 460 && <span className="font-mono">.gitignore</span>}
            </button>
          )}
          {showInlineFilesDirActions && allDirPaths.length > 0 && !allDirsExpanded && (
            <button
              type="button"
              data-testid="files-expand-all-dirs"
              onClick={handleExpandAllDirs}
              title="Развернуть все папки"
              aria-label="Развернуть все папки"
              className="rounded p-1 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ChevronsUpDown className="h-3 w-3" />
            </button>
          )}
          {showInlineFilesDirActions && expandedDirs.length > 0 && (
            <button
              type="button"
              data-testid="files-collapse-all-dirs"
              onClick={handleCollapseAllDirs}
              title="Свернуть все папки до корня"
              aria-label="Свернуть все папки"
              className="rounded p-1 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ChevronsDownUp className="h-3 w-3" />
            </button>
          )}
          {showInlineFilesDirActions && onRefreshProjectFiles && (
            <button
              type="button"
              onClick={onRefreshProjectFiles}
              title="Обновить дерево файлов"
              aria-label="Обновить дерево файлов"
              className="rounded p-1 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          )}
          {activeTab === 'terminal' && (
            <>
              <span
                title={
                  !desktop
                    ? 'Только на ПК'
                    : ptyRunning
                      ? `PTY запущен (${ptyShellName || (isTauri ? 'shell' : 'превью')})`
                      : isTauri
                        ? 'PTY остановлен'
                        : 'Превью PTY'
                }
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[0.65625rem] font-normal text-slate-600 dark:text-slate-400"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    ptyRunning ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                />
                {panelWidth >= 460 && (
                  <span className="truncate max-w-[90px]">
                    {!desktop
                      ? 'ПК'
                      : ptyRunning
                        ? ptyShellName || (isTauri ? 'shell' : 'превью')
                        : 'стоп'}
                  </span>
                )}
              </span>
              {desktop && (
                <>
                  {(customShellCommands.length > 0 || onAddSlashCommand) && (
                    <div className="relative">
                      <button
                        ref={ptyCommandsBtnRef}
                        type="button"
                        data-testid="pty-commands-dropdown-btn"
                        aria-haspopup="menu"
                        aria-expanded={ptyCommandsOpen}
                        onClick={() => setPtyCommandsOpen((v) => !v)}
                        title="Мои shell-команды (Ctrl+клик — вставить текст в ввод)"
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors ${
                          ptyCommandsOpen
                            ? 'mwai-accent-soft'
                            : 'border-slate-300/80 bg-white/70 text-slate-700 hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/75 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Terminal className="h-3 w-3 shrink-0" />
                        {panelWidth >= 340 && <span>Команды</span>}
                        {customShellCommands.length > 0 && (
                          <span className="font-mono text-[0.625rem] opacity-75 tabular-nums">
                            {customShellCommands.length}
                          </span>
                        )}
                        <ChevronDown className="h-2.5 w-2.5 opacity-60" />
                      </button>
                      <PortalPopover
                        open={ptyCommandsOpen}
                        anchorEl={ptyCommandsBtnRef.current}
                        onClose={() => {
                          setPtyCommandsOpen(false);
                          setShowAddShellCmd(false);
                        }}
                        align="right"
                        role="menu"
                        testId="pty-commands-dropdown-menu"
                        minWidth={264}
                        maxWidth={340}
                        className="mwai-popover w-72 rounded-xl border border-slate-300/90 bg-white/98 p-2 text-[0.6875rem] font-normal shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-200/80 pb-1.5 dark:border-slate-800">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              Мои shell-команды ({customShellCommands.length})
                            </div>
                            <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                              Клик — запуск · Ctrl+клик — вставить в ввод
                            </div>
                          </div>
                          {onAddSlashCommand && (
                            <button
                              type="button"
                              data-testid="pty-toggle-add-command"
                              onClick={() => {
                                setShowAddShellCmd((v) => !v);
                                setNewCmdError(null);
                              }}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-300/80 bg-white px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Plus className="h-3 w-3" />
                              {showAddShellCmd ? 'Скрыть' : 'Добавить'}
                            </button>
                          )}
                        </div>

                        {customShellCommands.length === 0 && !showAddShellCmd && (
                          <div className="px-1 py-2 text-center text-slate-500 dark:text-slate-400">
                            Сохранённых shell-команд пока нет.
                          </div>
                        )}

                        {customShellCommands.length > 0 && (
                          <div
                            onKeyDown={(e) => {
                              if (
                                e.key === 'ArrowDown' ||
                                e.key === 'ArrowUp' ||
                                e.key === 'Home' ||
                                e.key === 'End'
                              ) {
                                e.preventDefault();
                                e.stopPropagation();
                                setPtyCmdActiveIdx((prev) =>
                                  stepDropdownActiveIndex(
                                    prev,
                                    filteredShellCommands.length,
                                    e.key as 'ArrowDown' | 'ArrowUp' | 'Home' | 'End',
                                  ),
                                );
                                return;
                              }
                              if (
                                e.key === 'Enter' &&
                                ptyCmdActiveIdx >= 0 &&
                                ptyCmdActiveIdx < filteredShellCommands.length
                              ) {
                                e.preventDefault();
                                e.stopPropagation();
                                const picked = filteredShellCommands[ptyCmdActiveIdx];
                                if (e.ctrlKey || e.metaKey) {
                                  setPtyInput(picked.shellScript);
                                  setPtyCommandsOpen(false);
                                  setShowAddShellCmd(false);
                                  window.requestAnimationFrame(() => {
                                    ptyInputRef.current?.focus();
                                    const len = picked.shellScript.length;
                                    ptyInputRef.current?.setSelectionRange(len, len);
                                  });
                                  return;
                                }
                                onRunPtyCommand(picked.shellScript);
                                setPtyCommandsOpen(false);
                              }
                            }}
                            className="space-y-1.5"
                          >
                            <div className="relative flex items-center">
                              <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                              <input
                                ref={ptyCmdSearchInputRef}
                                type="text"
                                data-testid="pty-commands-search-input"
                                value={ptyCmdSearchQuery}
                                onChange={(e) => {
                                  setPtyCmdSearchQuery(e.target.value);
                                  setPtyCmdActiveIdx(0);
                                }}
                                placeholder="Поиск команды… (↑↓, Enter)"
                                aria-label="Поиск shell-команды"
                                className="w-full rounded-md border border-slate-300/80 bg-slate-50/90 py-1 pl-6 pr-6 text-[0.6875rem] text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500/70 dark:border-slate-700/80 dark:bg-slate-950/80 dark:text-slate-100"
                              />
                              {ptyCmdSearchQuery && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPtyCmdSearchQuery('');
                                    ptyCmdSearchInputRef.current?.focus();
                                  }}
                                  aria-label="Очистить поиск команд"
                                  className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            <div ref={ptyCmdListRef} className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
                              {filteredShellCommands.length === 0 ? (
                                <div className="px-1 py-2 text-center text-slate-500 dark:text-slate-400">
                                  Команды не найдены
                                </div>
                              ) : (
                                filteredShellCommands.map((cmd, idx) => {
                                  const isActiveCmd = idx === ptyCmdActiveIdx;
                                  return (
                                    <div
                                      key={cmd.command}
                                      data-pty-cmd-idx={idx}
                                      data-active-option={isActiveCmd ? 'true' : undefined}
                                      onMouseEnter={() => setPtyCmdActiveIdx(idx)}
                                      className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 transition-colors ${
                                        isActiveCmd
                                          ? 'border-sky-500/55 bg-sky-500/12 dark:border-sky-400/50 dark:bg-sky-500/15'
                                          : 'border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-950/60'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        data-testid={`pty-cmd-item-${cmd.command.replace(/[^a-z0-9_-]/gi, '')}`}
                                        onClick={(e) => {
                                          if (e.ctrlKey || e.metaKey) {
                                            setPtyInput(cmd.shellScript);
                                            setPtyCommandsOpen(false);
                                            setShowAddShellCmd(false);
                                            window.requestAnimationFrame(() => {
                                              ptyInputRef.current?.focus();
                                              const len = cmd.shellScript.length;
                                              ptyInputRef.current?.setSelectionRange(len, len);
                                            });
                                            return;
                                          }
                                          onRunPtyCommand(cmd.shellScript);
                                          setPtyCommandsOpen(false);
                                        }}
                                        title={`${cmd.description} ($ ${cmd.shellScript})\nCtrl+клик — вставить в поле ввода`}
                                        className="flex min-w-0 flex-1 flex-col items-start rounded px-1 py-0.5 text-left hover:bg-white/60 dark:hover:bg-slate-800/60"
                                      >
                                        <span className="flex w-full items-center gap-1">
                                          <Play className="h-2.5 w-2.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                          <span className="truncate font-mono font-semibold mwai-accent-text">
                                            {cmd.command}
                                          </span>
                                        </span>
                                        <span className="w-full truncate font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                                          $ {cmd.shellScript}
                                        </span>
                                      </button>
                                      {onDeleteSlashCommand && (
                                        <button
                                          type="button"
                                          onClick={() => onDeleteSlashCommand(cmd.command)}
                                          aria-label={`Удалить команду ${cmd.command}`}
                                          title={`Удалить ${cmd.command}`}
                                          className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>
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
                            className="mt-2 space-y-1.5 rounded-lg border border-slate-300/80 bg-white/90 p-2 dark:border-slate-700 dark:bg-slate-950/80"
                          >
                            <input
                              type="text"
                              value={newCmdAlias}
                              onChange={(e) => setNewCmdAlias(e.target.value)}
                              placeholder="/test (алиас команды)"
                              aria-label="Алиас новой shell-команды"
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-slate-900 outline-none placeholder:text-slate-400 mwai-focus-ring dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              value={newCmdShell}
                              onChange={(e) => setNewCmdShell(e.target.value)}
                              placeholder="cargo test  или  npm run build"
                              aria-label="Shell-команда для выполнения"
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-slate-900 outline-none placeholder:text-slate-400 mwai-focus-ring dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              value={newCmdDesc}
                              onChange={(e) => setNewCmdDesc(e.target.value)}
                              placeholder="Описание (опционально)"
                              aria-label="Описание новой shell-команды"
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900 outline-none placeholder:text-slate-400 mwai-focus-ring dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-1.5 text-[0.625rem] text-slate-700 dark:text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={newCmdStartup}
                                  onChange={(e) => setNewCmdStartup(e.target.checked)}
                                  className="h-3 w-3 mwai-accent-checkbox"
                                />
                                Автозапуск
                              </label>
                              <button
                                type="submit"
                                className="rounded mwai-accent-btn px-2 py-1 text-[0.65625rem] font-semibold"
                              >
                                Сохранить
                              </button>
                            </div>
                            {newCmdError && (
                              <div className="text-[0.625rem] text-rose-600 dark:text-rose-400">{newCmdError}</div>
                            )}
                          </form>
                        )}
                      </PortalPopover>
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid="pty-search-toggle-btn"
                    onClick={() => {
                      if (isPtySearchOpen) {
                        setPtyLocalSearchNonce((n) => n + 1);
                      } else {
                        setPtySearchOpenSafe(true);
                        setPtyLocalSearchNonce((n) => n + 1);
                      }
                    }}
                    aria-pressed={isPtySearchOpen}
                    title="Поиск по терминалу (Ctrl+F)"
                    aria-label="Поиск по терминалу"
                    className={`rounded p-1 transition-colors ${
                      isPtySearchOpen
                        ? 'mwai-accent-soft'
                        : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    <Search className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={onStartPty}
                    title={ptyRunning ? 'Перезапустить PTY-сессию' : 'Запустить PTY-сессию'}
                    aria-label={ptyRunning ? 'Перезапустить PTY' : 'Запустить PTY'}
                    className="rounded p-1 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    {ptyRunning ? (
                      <RotateCcw className="h-3 w-3" />
                    ) : (
                      <Play className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </button>
                  {ptyRunning && (
                    <>
                      <button
                        type="button"
                        onClick={onSendCtrlC}
                        title="Отправить сигнал прерывания (Ctrl+C)"
                        className="rounded px-1 py-0.5 font-mono text-[0.625rem] font-semibold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                      >
                        ^C
                      </button>
                      <button
                        type="button"
                        onClick={onStopPty}
                        title="Остановить PTY"
                        aria-label="Остановить PTY"
                        className="rounded p-1 text-rose-600 hover:bg-rose-500/15 dark:text-rose-400"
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
                    className="rounded p-1 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
            </>
          )}
          {activeTab === 'preview' && (
            <button
              type="button"
              data-testid="preview-search-toggle-btn"
              onClick={() => {
                if (isPreviewSearchOpen) {
                  setPreviewLocalSearchNonce((n) => n + 1);
                } else {
                  setPreviewSearchOpenSafe(true);
                  setPreviewLocalSearchNonce((n) => n + 1);
                }
              }}
              aria-pressed={isPreviewSearchOpen}
              title="Поиск по HTML-демо (Ctrl+F)"
              aria-label="Поиск по HTML-демо"
              className={`rounded p-1 transition-colors ${
                isPreviewSearchOpen
                  ? 'mwai-accent-soft'
                  : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Search className="h-3 w-3" />
            </button>
          )}
          {showInlineSplitButtons && onSplitPane && (
            <>
              <button
                type="button"
                data-testid={`split-pane-horizontal-${activeTab}`}
                disabled={!canSplitHorizontal}
                onClick={() => onSplitPane('horizontal')}
                title={
                  canSplitHorizontal
                    ? 'Добавить горизонтальный блок (новый столбец справа)'
                    : 'Достигнут минимальный порог ширины блока'
                }
                aria-label={`Разделить блок ${activeTab} по горизонтали`}
                className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <SplitAddRightIcon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid={`split-pane-vertical-${activeTab}`}
                disabled={!canSplitVertical}
                onClick={() => onSplitPane('vertical')}
                title={
                  canSplitVertical
                    ? 'Добавить вертикальный блок (новая строка снизу)'
                    : 'Достигнут минимальный порог высоты блока'
                }
                aria-label={`Разделить блок ${activeTab} по вертикали`}
                className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <SplitAddBottomIcon className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {showInlineArrows && onMovePanelOrder && hasMoveOrderActions && (
            <>
              {canMovePrev && (
                <button
                  type="button"
                  data-testid={`panel-move-prev-${activeTab}`}
                  onClick={() => onMovePanelOrder('prev')}
                  title={movePrevTitle || 'Переместить левее'}
                  aria-label={`Переместить панель ${activeTab} левее`}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
              )}
              {canMoveNext && (
                <button
                  type="button"
                  data-testid={`panel-move-next-${activeTab}`}
                  onClick={() => onMovePanelOrder('next')}
                  title={moveNextTitle || 'Переместить правее'}
                  aria-label={`Переместить панель ${activeTab} правее`}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </>
          )}
          {showInlineArrows && onMovePanelRow && hasMoveRowActions && (
            <>
              {canMoveRowUp && (
                <button
                  type="button"
                  data-testid={`panel-move-up-${activeTab}`}
                  onClick={() => onMovePanelRow('up')}
                  title={moveRowUpTitle || 'Переместить в строку выше'}
                  aria-label={`Переместить панель ${activeTab} в строку выше`}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
              )}
              {canMoveRowDown && (
                <button
                  type="button"
                  data-testid={`panel-move-down-${activeTab}`}
                  onClick={() => onMovePanelRow('down')}
                  title={moveRowDownTitle || 'Переместить в строку ниже'}
                  aria-label={`Переместить панель ${activeTab} в строку ниже`}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              )}
            </>
          )}
          {showInlineArrows && gridExpandable && onToggleGridExpand && (
            <button
              type="button"
              role="checkbox"
              aria-checked={gridExpanded}
              data-testid={`panel-grid-expand-${activeTab}`}
              onClick={onToggleGridExpand}
              title={
                gridExpanded
                  ? `Блок расширен на свободную ячейку (${gridExpandDirection === 'vertical' ? 'высота' : 'ширина'})`
                  : `Занять свободную ячейку (${gridExpandDirection === 'vertical' ? 'высота' : 'ширина'})`
              }
              aria-label={`Расширить панель ${activeTab} на свободную ячейку`}
              className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[0.65625rem] font-medium transition-colors ${
                gridExpanded
                  ? 'mwai-accent-soft'
                  : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              {gridExpanded ? (
                <CheckSquare className="h-3 w-3" />
              ) : (
                <Square className="h-3 w-3" />
              )}
              <Maximize2 className="h-2.5 w-2.5 opacity-80" />
            </button>
          )}
          {showPanelOverflowMenu && (
            <div className="relative">
              <button
                ref={panelMenuBtnRef}
                type="button"
                data-testid={`panel-overflow-menu-${activeTab}`}
                aria-haspopup="menu"
                aria-expanded={panelMenuOpen}
                aria-label="Параметры панели"
                title="Параметры блока"
                onClick={() => setPanelMenuOpen((v) => !v)}
                className={`rounded p-1 transition-colors ${
                  panelMenuOpen
                    ? 'mwai-accent-soft'
                    : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              <PortalPopover
                open={panelMenuOpen}
                anchorEl={panelMenuBtnRef.current}
                onClose={() => setPanelMenuOpen(false)}
                align="right"
                role="menu"
                testId={`panel-overflow-popover-${activeTab}`}
                minWidth={200}
                maxWidth={240}
                className="mwai-popover w-52 rounded-lg border border-slate-300/90 bg-white/98 p-1.5 text-[0.71875rem] font-normal shadow-2xl backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/98"
              >
                {hasPlanOverflowItems && (
                  <div className="mb-1 border-b border-slate-200/80 pb-1 dark:border-slate-800">
                    <div className="px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-slate-400">
                      План
                    </div>
                    {!showInlinePlanHistory && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="plan-menu-current"
                          onClick={() => {
                            setPlanViewMode('current');
                            setPanelMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                            planViewMode === 'current'
                              ? 'mwai-accent-soft font-medium'
                              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Layers className="h-3 w-3" />
                            Текущий план
                          </span>
                          {planViewMode === 'current' && <Check className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="plan-menu-history"
                          onClick={() => {
                            setPlanViewMode('history');
                            setPanelMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                            planViewMode === 'history'
                              ? 'mwai-accent-soft font-medium'
                              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <History className="h-3 w-3" />
                            История ({planHistoryCount})
                          </span>
                          {planViewMode === 'history' && <Check className="h-3 w-3" />}
                        </button>
                      </>
                    )}
                    {planViewMode === 'current' &&
                      Boolean(project.plan) &&
                      planHeaderState.hasActiveNode &&
                      !showInlinePlanJump && (
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="plan-menu-jump-active"
                          onClick={() => {
                            setPlanScrollNonce((n) => n + 1);
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <LocateFixed className="h-3 w-3" />
                          <span>К текущему шагу</span>
                        </button>
                      )}
                    {planViewMode === 'current' &&
                      planHeaderState.expandableCount > 0 &&
                      !showInlinePlanExpandAll && (
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="plan-menu-toggle-expand-all"
                          onClick={() => {
                            setPlanExpandAllNonce((n) => n + 1);
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {planHeaderState.allExpanded ? (
                            <ChevronsDownUp className="h-3 w-3" />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3" />
                          )}
                          <span>
                            {planHeaderState.allExpanded ? 'Свернуть все шаги' : 'Развернуть все шаги'}
                          </span>
                        </button>
                      )}
                    {onToggleAutonomousPlanExecution && !showInlinePlanAutonomous && (
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={autonomousPlanExecution}
                        data-testid="plan-menu-autonomous-toggle"
                        onClick={() => {
                          onToggleAutonomousPlanExecution(!autonomousPlanExecution);
                          setPanelMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                          autonomousPlanExecution
                            ? 'mwai-accent-soft font-medium'
                            : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Timer className="h-3 w-3" />
                          <span>Автопереход между этапами</span>
                        </span>
                        {autonomousPlanExecution && <Check className="h-3 w-3" />}
                      </button>
                    )}
                    {planHasProgress && (
                      <div className="mt-1 space-y-1 border-t border-slate-200/70 px-2 pt-1 text-[0.625rem] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        {planProgressLevels.map((tier) => (
                          <div key={tier.level} className="space-y-0.5">
                            <div className="flex items-center justify-between tabular-nums">
                              <span>{tier.label}</span>
                              <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                                {tier.done + tier.skipped}/{tier.total} ({tier.percent}%)
                              </span>
                            </div>
                            <div className="flex h-1 w-full overflow-hidden rounded-full bg-slate-300/40 dark:bg-slate-700/60">
                              {tier.donePct > 0 && (
                                <div style={{ width: `${tier.donePct}%` }} className="h-full bg-emerald-500 dark:bg-emerald-400" />
                              )}
                              {tier.inProgressPct > 0 && (
                                <div style={{ width: `${tier.inProgressPct}%` }} className="h-full bg-sky-500 dark:bg-sky-400" />
                              )}
                              {tier.manualReviewPct > 0 && (
                                <div style={{ width: `${tier.manualReviewPct}%` }} className="h-full bg-violet-500 dark:bg-violet-400" />
                              )}
                              {tier.blockedPct > 0 && (
                                <div style={{ width: `${tier.blockedPct}%` }} className="h-full bg-amber-500 dark:bg-amber-400" />
                              )}
                              {tier.skippedPct > 0 && (
                                <div style={{ width: `${tier.skippedPct}%` }} className="h-full bg-slate-400/75 dark:bg-slate-500/75" />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {hasFilesOverflowItems && (
                  <div className="mb-1 border-b border-slate-200/80 pb-1 dark:border-slate-800">
                    {!showInlineFilesLayoutDropdown && (
                      <>
                        <div className="px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-slate-400">
                          Расположение
                        </div>
                        {filesLayoutOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitem"
                            data-testid={`files-menu-layout-${opt.id}`}
                            aria-pressed={activeFilesLayoutMode === opt.id}
                            onClick={() => {
                              handleSetFilesLayoutMode(opt.id);
                              if (opt.id === 'tree') setTightPaneStage('tree');
                              if (opt.id === 'preview') setTightPaneStage('preview');
                              setPanelMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                              activeFilesLayoutMode === opt.id
                                ? 'mwai-accent-soft font-medium'
                                : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {opt.icon}
                              {opt.label}
                            </span>
                            {activeFilesLayoutMode === opt.id && <Check className="h-3 w-3" />}
                          </button>
                        ))}
                      </>
                    )}
                    {onToggleShowGitignoredFiles && !showInlineFilesGitignore && (
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={showGitignoredFiles}
                        onClick={() => {
                          onToggleShowGitignoredFiles();
                          setPanelMenuOpen(false);
                        }}
                        className={`mt-0.5 flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                          showGitignoredFiles
                            ? 'mwai-accent-soft font-medium'
                            : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {showGitignoredFiles ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3" />
                          )}
                          <span>Показывать .gitignore</span>
                        </span>
                        {showGitignoredFiles && <Check className="h-3 w-3" />}
                      </button>
                    )}
                    {!showInlineFilesDirActions && allDirPaths.length > 0 && !allDirsExpanded && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="files-menu-expand-all-dirs"
                        onClick={() => {
                          handleExpandAllDirs();
                          setPanelMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ChevronsUpDown className="h-3 w-3" />
                        <span>Развернуть все папки</span>
                      </button>
                    )}
                    {!showInlineFilesDirActions && expandedDirs.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="files-menu-collapse-all-dirs"
                        onClick={() => {
                          handleCollapseAllDirs();
                          setPanelMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ChevronsDownUp className="h-3 w-3" />
                        <span>Свернуть все папки</span>
                      </button>
                    )}
                    {!showInlineFilesDirActions && onRefreshProjectFiles && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onRefreshProjectFiles();
                          setPanelMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Обновить дерево</span>
                      </button>
                    )}
                  </div>
                )}

                {hasDisplayOverflowItems &&
                  onUpdatePaneDisplayPrefs &&
                  (() => {
                    const paneKey: AdjustablePaneKey =
                      activeTab === 'terminal' ? 'terminal' : 'files';
                    const prefs =
                      paneKey === 'terminal'
                        ? effectiveTerminalDisplayPrefs
                        : effectiveFilesDisplayPrefs;
                    return (
                      <div
                        data-testid={`${paneKey}-display-menu-section`}
                        className="mb-1 border-b border-slate-200/80 pb-1 dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between px-2 py-0.5">
                          <span className="text-[0.625rem] font-semibold uppercase tracking-wide text-slate-400">
                            Отображение
                          </span>
                          <span
                            className="text-[0.59375rem] text-slate-400"
                            title="Также работает через Ctrl + колёсико мыши над текстом"
                          >
                            Ctrl+колесо
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2 py-1">
                          <span className="text-slate-700 dark:text-slate-200">Шрифт</span>
                          <div className="inline-flex items-center rounded-md border border-slate-300/80 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                            <button
                              type="button"
                              data-testid={`${paneKey}-font-decrease`}
                              aria-label="Уменьшить шрифт"
                              title="Уменьшить размер шрифта (Ctrl+колёсико вниз)"
                              disabled={prefs.fontSizePx <= MIN_PANE_FONT_SIZE_PX}
                              onClick={() =>
                                onUpdatePaneDisplayPrefs(paneKey, {
                                  fontSizePx: prefs.fontSizePx - 1,
                                })
                              }
                              className="rounded p-0.5 text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              data-testid={`${paneKey}-font-reset`}
                              aria-label="Сбросить размер шрифта по умолчанию"
                              title={`Сбросить на ${DEFAULT_PANE_FONT_SIZE_PX}px`}
                              onClick={() =>
                                onUpdatePaneDisplayPrefs(paneKey, {
                                  fontSizePx: DEFAULT_PANE_FONT_SIZE_PX,
                                })
                              }
                              className="min-w-[2.5rem] rounded px-1 py-0.5 text-center font-mono text-[0.65625rem] font-semibold tabular-nums text-slate-700 transition-colors hover:bg-slate-200/80 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              {prefs.fontSizePx}px
                            </button>
                            <button
                              type="button"
                              data-testid={`${paneKey}-font-increase`}
                              aria-label="Увеличить шрифт"
                              title="Увеличить размер шрифта (Ctrl+колёсико вверх)"
                              disabled={prefs.fontSizePx >= MAX_PANE_FONT_SIZE_PX}
                              onClick={() =>
                                onUpdatePaneDisplayPrefs(paneKey, {
                                  fontSizePx: prefs.fontSizePx + 1,
                                })
                              }
                              className="rounded p-0.5 text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={prefs.wordWrap}
                          data-testid={`${paneKey}-word-wrap-toggle`}
                          onClick={() =>
                            onUpdatePaneDisplayPrefs(paneKey, { wordWrap: !prefs.wordWrap })
                          }
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
                            prefs.wordWrap
                              ? 'mwai-accent-soft font-medium'
                              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <WrapText className="h-3 w-3 shrink-0" />
                            <span>Перенос по словам</span>
                          </span>
                          {prefs.wordWrap && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                      </div>
                    );
                  })()}

                {hasSplitOverflowItems && onSplitPane && (
                  <div className="mb-1 border-b border-slate-200/80 pb-1 dark:border-slate-800">
                    <div className="px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-slate-400">
                      Разделить блок
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSplitHorizontal}
                      data-testid={`panel-menu-split-h-${activeTab}`}
                      onClick={() => {
                        onSplitPane('horizontal');
                        setPanelMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <SplitAddRightIcon className="h-3.5 w-3.5" />
                      <span>Добавить столбец справа</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSplitVertical}
                      data-testid={`panel-menu-split-v-${activeTab}`}
                      onClick={() => {
                        onSplitPane('vertical');
                        setPanelMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <SplitAddBottomIcon className="h-3.5 w-3.5" />
                      <span>Добавить строку снизу</span>
                    </button>
                  </div>
                )}

                {!showInlineArrows && (onMovePanelOrder || onMovePanelRow) && (
                  <div className="mb-0.5">
                    <div className="px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-slate-400">
                      Позиция в сетке
                    </div>
                    {onMovePanelOrder && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!canMovePrev}
                          data-testid={`panel-move-prev-${activeTab}`}
                          title={movePrevTitle}
                          onClick={() => {
                            onMovePanelOrder('prev');
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ArrowLeft className="h-3 w-3" />
                          <span>{movePrevTitle || 'Влево'}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!canMoveNext}
                          data-testid={`panel-move-next-${activeTab}`}
                          title={moveNextTitle}
                          onClick={() => {
                            onMovePanelOrder('next');
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ArrowRight className="h-3 w-3" />
                          <span>{moveNextTitle || 'Вправо'}</span>
                        </button>
                      </>
                    )}
                    {onMovePanelRow && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!canMoveRowUp}
                          data-testid={`panel-move-up-${activeTab}`}
                          title={moveRowUpTitle}
                          onClick={() => {
                            onMovePanelRow('up');
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3 w-3" />
                          <span>{moveRowUpTitle || 'В строку выше'}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!canMoveRowDown}
                          data-testid={`panel-move-down-${activeTab}`}
                          title={moveRowDownTitle}
                          onClick={() => {
                            onMovePanelRow('down');
                            setPanelMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:pointer-events-none dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3 w-3" />
                          <span>{moveRowDownTitle || 'В строку ниже'}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                {!showInlineArrows && gridExpandable && onToggleGridExpand && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={gridExpanded}
                    data-testid={`panel-grid-expand-${activeTab}`}
                    onClick={() => {
                      onToggleGridExpand();
                      setPanelMenuOpen(false);
                    }}
                    className="mt-0.5 flex w-full items-center gap-2 rounded border-t border-slate-200/80 px-2 py-1.5 text-left text-slate-700 hover:bg-slate-200/70 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {gridExpanded ? (
                      <CheckSquare className="h-3 w-3 mwai-accent-text" />
                    ) : (
                      <Square className="h-3 w-3" />
                    )}
                    <span>
                      На свободную ячейку (
                      {gridExpandDirection === 'vertical' ? 'высота' : 'ширина'})
                    </span>
                  </button>
                )}
              </PortalPopover>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть панель агента"
            title="Закрыть блок"
            className="inline-flex h-[22px] w-[22px] items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
        </div>
        {planHasProgress && planProgressLevels.length > 0 && (
          <div
            data-testid="plan-header-progress"
            data-levels={planProgressLevels.length}
            data-overall-percent={planProgressSummary.percent}
            aria-label={`Прогресс плана: ${planProgressTooltip.replace(/\n/g, '; ')}`}
            className="pointer-events-none flex w-full flex-col bg-slate-950/10 dark:bg-slate-950/35"
          >
            {planProgressLevels.map((tier) => {
              const heightClass = tier.level === 1 ? 'h-[2px]' : 'h-[1.5px]';
              const opacityClass =
                tier.level === 1
                  ? 'opacity-100'
                  : tier.level === 2
                    ? 'opacity-80'
                    : 'opacity-65';
              return (
                <div
                  key={tier.level}
                  data-testid={`plan-header-progress-level-${tier.level}`}
                  className={`flex w-full overflow-hidden bg-slate-400/15 dark:bg-slate-700/35 ${heightClass} ${opacityClass}`}
                >
                  {tier.donePct > 0 && (
                    <div
                      style={{ width: `${tier.donePct}%` }}
                      className="h-full bg-emerald-500 transition-[width] duration-300 dark:bg-emerald-400"
                    />
                  )}
                  {tier.inProgressPct > 0 && (
                    <div
                      style={{ width: `${tier.inProgressPct}%` }}
                      className="h-full bg-sky-500 transition-[width] duration-300 dark:bg-sky-400"
                    />
                  )}
                  {tier.manualReviewPct > 0 && (
                    <div
                      style={{ width: `${tier.manualReviewPct}%` }}
                      className="h-full bg-violet-500 transition-[width] duration-300 dark:bg-violet-400"
                    />
                  )}
                  {tier.blockedPct > 0 && (
                    <div
                      style={{ width: `${tier.blockedPct}%` }}
                      className="h-full bg-amber-500 transition-[width] duration-300 dark:bg-amber-400"
                    />
                  )}
                  {tier.skippedPct > 0 && (
                    <div
                      style={{ width: `${tier.skippedPct}%` }}
                      className="h-full bg-slate-400/75 transition-[width] duration-300 dark:bg-slate-500/75"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {activeTab === 'plan' && (
        <AgentPlanPanel
          plan={project.plan ?? undefined}
          planHistory={project.planHistory ?? []}
          isAgentRunning={isAgentRunning}
          autonomousEnabled={autonomousPlanExecution}
          autonomousDelaySec={autonomousPlanDelaySec}
          onToggleAutonomousEnabled={onToggleAutonomousPlanExecution}
          hideModeBar
          viewMode={planViewMode}
          onViewModeChange={setPlanViewMode}
          scrollToActiveNonce={planScrollNonce}
          toggleExpandAllNonce={planExpandAllNonce}
          onHeaderStateChange={setPlanHeaderState}
          onAddUserComment={(text, stepId) => onAddPlanComment?.(text, stepId)}
          onUpdateStepStatus={(stepId, status) => onUpdatePlanStepStatus?.(stepId, status)}
          onUpdateSubStepStatus={
            onUpdatePlanSubStepStatus
              ? (stepId, subStepId, status) => onUpdatePlanSubStepStatus(stepId, subStepId, status)
              : undefined
          }
          onSplitStep={
            onSplitPlanStep
              ? (stepId, substeps) => onSplitPlanStep(stepId, substeps)
              : undefined
          }
          onRemoveStep={
            onRemovePlanStep
              ? (stepId, subStepId) => onRemovePlanStep(stepId, subStepId)
              : undefined
          }
          onSubmitQuestionnaire={onSubmitPlanQuestionnaire}
          focusQuestionnaireNonce={focusPlanQuestionnaireNonce}
          onCreateManualPlan={(goal, steps) => onCreateManualPlan?.(goal, steps)}
          onClearPlan={(options) => onClearPlan?.(options)}
          onRestoreHistoryPlan={onRestoreHistoryPlan}
          onDeleteHistoryPlan={onDeleteHistoryPlan}
          onClearPlanHistory={onClearPlanHistory}
        />
      )}

      {activeTab === 'files' && (() => {
        const showTreePane = resolvedFilesLayout !== 'preview';
        const showPreviewPane = resolvedFilesLayout !== 'tree';
        const isHorizontalFiles = resolvedFilesLayout === 'horizontal';
        const splitPct = Math.round(activeFilesSplitRatio * 1000) / 10;

        return (
          <div
            ref={filesContainerRef}
            data-testid="files-panel-body"
            data-search-zone="files"
            data-files-layout={resolvedFilesLayout}
            className="flex flex-1 flex-col min-h-0 min-w-0"
          >
            <div
              className={`flex flex-1 min-h-0 min-w-0 ${
                isHorizontalFiles ? 'flex-row' : 'flex-col'
              }`}
            >
              {showTreePane && (
                <div
                  ref={treePaneRef}
                  data-testid="files-tree-pane"
                  data-search-zone="files"
                  tabIndex={0}
                  onKeyDown={handleTreePaneKeyDown}
                  onContextMenu={(e) => {
                    if ((e.target as HTMLElement | null)?.closest('[data-tree-path]')) return;
                    emptyTreeAreaMenu.onContextMenu?.(e);
                  }}
                  style={
                    isHorizontalFiles
                      ? { flex: `0 0 ${splitPct}%` }
                      : resolvedFilesLayout === 'vertical'
                        ? { flex: `0 0 ${splitPct}%` }
                        : undefined
                  }
                  className={
                    isHorizontalFiles
                      ? 'min-w-[96px] h-full overflow-y-auto p-1.5 outline-none'
                      : resolvedFilesLayout === 'tree'
                        ? 'flex-1 h-full overflow-y-auto p-1.5 outline-none'
                        : 'min-h-[68px] overflow-y-auto p-1.5 outline-none'
                  }
                >
                  {canMutateTree && (
                    <div
                      data-testid="file-tree-actions-bar"
                      className="sticky top-0 z-10 -mx-1.5 -mt-1.5 mb-1.5 flex flex-wrap items-center justify-between gap-1 border-b border-slate-200/80 bg-white/95 px-1.5 py-1 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-950/95"
                    >
                      <div className="flex items-center gap-0.5">
                        {onCreateProjectFile && (
                          <button
                            type="button"
                            data-testid="file-tree-new-file-btn"
                            onClick={() => handleRequestTreeCreate('file', resolveActiveTreeTargetDir())}
                            title={
                              resolveActiveTreeTargetDir()
                                ? `Новый файл в «${resolveActiveTreeTargetDir()}»`
                                : 'Новый файл в корне проекта'
                            }
                            aria-label="Создать новый файл"
                            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[0.6875rem] text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <FilePlus className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Файл</span>
                          </button>
                        )}
                        {onCreateProjectDir && (
                          <button
                            type="button"
                            data-testid="file-tree-new-folder-btn"
                            onClick={() => handleRequestTreeCreate('dir', resolveActiveTreeTargetDir())}
                            title={
                              resolveActiveTreeTargetDir()
                                ? `Новая папка в «${resolveActiveTreeTargetDir()}»`
                                : 'Новая папка в корне проекта'
                            }
                            aria-label="Создать новую папку"
                            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[0.6875rem] text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <FolderPlus className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Папка</span>
                          </button>
                        )}
                        {activeTreeClipboard && onPasteProjectEntry && (
                          <div
                            data-testid="file-tree-clipboard-chip"
                            className="ml-0.5 inline-flex h-6 max-w-[140px] items-center gap-0.5 rounded border border-sky-500/35 bg-sky-500/10 px-1 text-[0.65625rem] text-sky-800 dark:text-sky-200"
                          >
                            <button
                              type="button"
                              data-testid="file-tree-paste-btn"
                              onClick={() => void handlePasteTreeIntoDir(resolveActiveTreeTargetDir())}
                              title={`${activeTreeClipboard.mode === 'cut' ? 'Переместить' : 'Вставить копию'} «${activeTreeClipboard.name}» (Ctrl+V)`}
                              className="inline-flex min-w-0 items-center gap-1 hover:underline"
                            >
                              <ClipboardPaste className="h-3 w-3 shrink-0" />
                              <span className="truncate">{activeTreeClipboard.name}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTreeClipboard(null)}
                              aria-label="Отменить буфер обмена дерева файлов"
                              title="Отменить (Esc)"
                              className="shrink-0 rounded p-0.5 hover:bg-sky-500/20"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {pendingManualFileOpsCount > 0 && (
                          <button
                            type="button"
                            data-testid="file-tree-pending-ops-badge"
                            onClick={() => onClearPendingManualFileOps?.()}
                            title={`${pendingManualFileOpsSummary || 'Ручные изменения будут переданы модели в следующем запросе'}\nНажмите, чтобы очистить список.`}
                            className="inline-flex h-5 items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 text-[0.625rem] font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-200"
                          >
                            <span>+{pendingManualFileOpsCount} изм.</span>
                          </button>
                        )}
                        {onRefreshProjectFiles && (
                          <button
                            type="button"
                            onClick={onRefreshProjectFiles}
                            aria-label="Обновить дерево файлов"
                            title="Обновить дерево файлов"
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <RefreshCw className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {isFileTreeSearchOpen && (
                    <div
                      data-testid="file-tree-search-bar"
                      className="sticky top-0 z-10 -mx-1.5 -mt-1.5 mb-1.5 flex items-center gap-1 border-b border-slate-300/70 bg-white/95 px-1.5 py-1 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95"
                    >
                      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <input
                        ref={fileTreeSearchInputRef}
                        type="text"
                        data-testid="file-tree-search-input"
                        value={fileTreeQuery}
                        onChange={(e) => setFileTreeQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setFileTreeSearchOpenSafe(false);
                          }
                        }}
                        placeholder="Поиск по файлам…"
                        aria-label="Поиск по названиям файлов в проекте"
                        className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 outline-none dark:text-slate-100"
                      />
                      {hasFileTreeQuery && (
                        <span
                          data-testid="file-tree-search-count"
                          className="shrink-0 font-mono text-[0.65625rem] tabular-nums text-slate-500 dark:text-slate-400"
                        >
                          {filteredFileTree.matchCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (fileTreeQuery) {
                            setFileTreeQuery('');
                            fileTreeSearchInputRef.current?.focus();
                          } else {
                            setFileTreeSearchOpenSafe(false);
                          }
                        }}
                        aria-label={fileTreeQuery ? 'Очистить поиск по файлам' : 'Закрыть поиск по файлам'}
                        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                  {resolvedFilesLayout === 'tree' && selectedFile && (
                    <button
                      type="button"
                      data-testid="files-tight-open-preview"
                      onClick={() => {
                        if (activeFilesLayoutMode === 'tree') {
                          handleSetFilesLayoutMode('preview');
                        } else {
                          setTightPaneStage('preview');
                        }
                      }}
                      title="Открыть предпросмотр выбранного файла (или двойной клик по файлу)"
                      className="mb-1 flex w-full items-center justify-between gap-2 rounded border border-slate-300/80 bg-slate-100/70 px-2 py-1 text-[0.6875rem] font-medium mwai-accent-text hover:bg-slate-200/70 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:bg-slate-800"
                    >
                      <span className="truncate font-mono">{selectedFile.name}</span>
                      <span className="shrink-0">Просмотр →</span>
                    </button>
                  )}
                  {project.files.length === 0 ? (
                    <p className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                      Файлы пока не загружены или папка пуста.
                    </p>
                  ) : filteredFileTree.nodes.length === 0 ? (
                    <p
                      data-testid="file-tree-search-empty"
                      className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400"
                    >
                      Файлы не найдены.
                    </p>
                  ) : (
                    filteredFileTree.nodes.map((node) => (
                      <FileTreeItem
                        key={node.path}
                        node={node}
                        depth={0}
                        selectedPath={selectedFile?.path || null}
                        focusedPath={focusedTreePath}
                        clipboard={activeTreeClipboard}
                        expandedDirs={expandedDirsSet}
                        onToggleDir={handleToggleDir}
                        onFocusNode={(n) => setFocusedTreePath(n.path)}
                        projectRootPath={project.rootPath}
                        desktop={desktop}
                        bindContextMenu={bindContextMenu}
                        onSelect={(n) => {
                          setFocusedTreePath(n.path);
                          setPreviewMode('file');
                          setPreviewGitCommitHash(null);
                          void handleSelectFile(n, { openPreview: !isSinglePaneFilesMode });
                          onActivePreviewChange?.(n.path, null);
                        }}
                        onDoubleClickFile={(n) => {
                          setFocusedTreePath(n.path);
                          setPreviewMode('file');
                          setPreviewGitCommitHash(null);
                          void handleSelectFile(n, { openPreview: true });
                          onActivePreviewChange?.(n.path, null);
                        }}
                        onOpenGitPreview={handleOpenFileGitPreviewFromTree}
                        onOpenInSystem={onOpenProjectPathInSystem}
                        onRevealInExplorer={onRevealProjectPathInExplorer}
                        onMentionPath={onMentionProjectPath}
                        onRefreshTree={onRefreshProjectFiles}
                        onRequestCreate={onCreateProjectFile || onCreateProjectDir ? handleRequestTreeCreate : undefined}
                        onRequestRename={onRenameProjectEntry ? handleRequestTreeRename : undefined}
                        onRequestDelete={onDeleteProjectEntry ? handleRequestTreeDelete : undefined}
                        onCopyEntry={onPasteProjectEntry ? handleCopyTreeEntry : undefined}
                        onCutEntry={onPasteProjectEntry ? handleCutTreeEntry : undefined}
                        onPasteIntoDir={onPasteProjectEntry ? (dir) => void handlePasteTreeIntoDir(dir) : undefined}
                        forceOpen={hasFileTreeQuery}
                      />
                    ))
                  )}
                  {treeDialog && (
                    <div
                      role="dialog"
                      aria-modal="true"
                      data-testid="file-tree-dialog"
                      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
                      onClick={(e) => {
                        if (e.target === e.currentTarget && !treeDialog.busy) setTreeDialog(null);
                      }}
                    >
                      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {treeDialog.kind === 'create_file'
                            ? 'Новый файл'
                            : treeDialog.kind === 'create_dir'
                              ? 'Новая папка'
                              : treeDialog.kind === 'rename'
                                ? treeDialog.node.kind === 'dir'
                                  ? 'Переименовать папку'
                                  : 'Переименовать файл'
                                : treeDialog.node.kind === 'dir'
                                  ? 'Удалить папку?'
                                  : 'Удалить файл?'}
                        </h3>
                        {(treeDialog.kind === 'create_file' || treeDialog.kind === 'create_dir') && (
                          <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                            Папка назначения:{' '}
                            <span className="font-mono text-slate-700 dark:text-slate-300">
                              {treeDialog.targetDir || '/ (корень проекта)'}
                            </span>
                          </p>
                        )}
                        {treeDialog.kind === 'delete' ? (
                          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                            {treeDialog.node.kind === 'dir' ? (
                              <>
                                Папка <span className="font-mono font-medium">{treeDialog.node.path}</span> и всё её содержимое будут удалены с диска.
                              </>
                            ) : (
                              <>
                                Файл <span className="font-mono font-medium">{treeDialog.node.path}</span> будет удалён с диска.
                              </>
                            )}
                          </p>
                        ) : (
                          <div className="mt-3">
                            <input
                              ref={treeDialogInputRef}
                              type="text"
                              data-testid="file-tree-dialog-input"
                              value={treeDialog.value}
                              onChange={(e) =>
                                setTreeDialog({ ...treeDialog, value: e.target.value, error: null })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSubmitTreeDialog();
                                } else if (e.key === 'Escape' && !treeDialog.busy) {
                                  e.preventDefault();
                                  setTreeDialog(null);
                                }
                              }}
                              placeholder={
                                treeDialog.kind === 'create_file'
                                  ? 'Например: notes.txt или src/helper.ts'
                                  : treeDialog.kind === 'create_dir'
                                    ? 'Например: docs или src/utils'
                                    : 'Новое имя'
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            {treeDialog.kind === 'create_file' && (
                              <p className="mt-1 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                Укажите имя вместе с расширением (текстовый файл).
                              </p>
                            )}
                          </div>
                        )}
                        {treeDialog.error && (
                          <p
                            data-testid="file-tree-dialog-error"
                            className="mt-2 text-[0.6875rem] text-rose-600 dark:text-rose-400"
                          >
                            {treeDialog.error}
                          </p>
                        )}
                        <div className="mt-4 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={treeDialog.busy}
                            onClick={() => setTreeDialog(null)}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Отмена
                          </button>
                          <button
                            type="button"
                            data-testid="file-tree-dialog-submit"
                            disabled={treeDialog.busy}
                            onClick={() => void handleSubmitTreeDialog()}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60 ${
                              treeDialog.kind === 'delete'
                                ? 'bg-rose-600 hover:bg-rose-500'
                                : 'bg-sky-600 hover:bg-sky-500'
                            }`}
                          >
                            {treeDialog.kind === 'create_file' || treeDialog.kind === 'create_dir'
                              ? 'Создать'
                              : treeDialog.kind === 'rename'
                                ? 'Переименовать'
                                : 'Удалить'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {showTreePane && showPreviewPane && (
                <div
                  role="separator"
                  aria-orientation={isHorizontalFiles ? 'vertical' : 'horizontal'}
                  aria-label={
                    isHorizontalFiles
                      ? 'Изменить ширину дерева файлов и предпросмотра'
                      : 'Изменить высоту дерева файлов и предпросмотра'
                  }
                  data-testid="files-split-handle"
                  onPointerDown={(e) =>
                    startFilesSplitDrag(isHorizontalFiles ? 'horizontal' : 'vertical', e)
                  }
                  onDoubleClick={() => handleSetFilesSplitRatio(DEFAULT_FILES_SPLIT_RATIO)}
                  title={
                    isHorizontalFiles
                      ? 'Потяните для изменения ширины (двойной клик — сброс)'
                      : 'Потяните для изменения высоты (двойной клик — сброс)'
                  }
                  className={
                    isHorizontalFiles
                      ? 'group relative z-10 flex w-1.5 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-slate-300/60 transition-colors hover:bg-sky-500/35 active:bg-sky-500/55 dark:bg-slate-800/80'
                      : 'group relative z-10 flex h-1.5 w-full shrink-0 cursor-row-resize touch-none select-none items-center justify-center bg-slate-300/60 transition-colors hover:bg-sky-500/35 active:bg-sky-500/55 dark:bg-slate-800/80'
                  }
                >
                  <span
                    className={
                      isHorizontalFiles
                        ? 'h-8 w-0.5 rounded-full bg-slate-500/50 transition-colors group-hover:bg-sky-400'
                        : 'h-0.5 w-8 rounded-full bg-slate-500/50 transition-colors group-hover:bg-sky-400'
                    }
                  />
                </div>
              )}

              {showPreviewPane && (
                <div
                  ref={filesPreviewPaneRef}
                  tabIndex={-1}
                  data-testid="files-preview-pane"
                  className="flex flex-1 flex-col min-h-0 min-w-0 overflow-hidden p-1.5 outline-none"
                >
                  {selectedFile ? (
                    <div className="flex flex-1 flex-col min-h-0 min-w-0">
                      <div className="mb-1 flex shrink-0 flex-nowrap items-center justify-between gap-1 min-w-0">
                        <div className="flex flex-nowrap items-center gap-1 min-w-0 overflow-hidden">
                          {resolvedFilesLayout === 'preview' && (
                            <button
                              type="button"
                              data-testid="files-back-to-tree"
                              onClick={() => {
                                if (activeFilesLayoutMode === 'preview') {
                                  handleSetFilesLayoutMode('tree');
                                } else {
                                  setTightPaneStage('tree');
                                }
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300/80 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <ArrowLeft className="h-3 w-3" />
                              Дерево
                            </button>
                          )}
                          <span
                            title={selectedFile.path}
                            className="font-mono text-[0.65625rem] text-slate-600 dark:text-slate-300 truncate min-w-0"
                          >
                            {selectedFile.path}
                          </span>
                          {formatBytesCompact(loadedPreview?.sizeBytes ?? selectedFile.sizeBytes) && (
                            <span className="hidden sm:inline shrink-0 font-mono text-[0.625rem] text-slate-400 dark:text-slate-500">
                              {formatBytesCompact(loadedPreview?.sizeBytes ?? selectedFile.sizeBytes)}
                            </span>
                          )}
                          {imageDims &&
                            (loadedPreview?.kind === 'image' ||
                              (loadedPreview?.kind === 'svg' && svgViewMode === 'visual')) && (
                              <span className="hidden sm:inline shrink-0 font-mono text-[0.625rem] text-slate-400 dark:text-slate-500">
                                {imageDims.w}×{imageDims.h}
                              </span>
                            )}
                        </div>
                        <div className="flex flex-nowrap items-center gap-0.5 shrink-0">
                          {loadedPreview?.kind === 'svg' && (
                            <div
                              role="group"
                              aria-label="Режим просмотра SVG"
                              className="inline-flex items-center rounded border border-slate-300/80 bg-slate-100 p-0.5 text-[0.65625rem] dark:border-slate-700 dark:bg-slate-900"
                            >
                              <button
                                type="button"
                                data-testid="asset-svg-mode-visual"
                                aria-pressed={svgViewMode === 'visual'}
                                onClick={() => setSvgViewMode('visual')}
                                title="Визуально"
                                className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-medium transition-colors ${
                                  svgViewMode === 'visual'
                                    ? 'mwai-accent-soft'
                                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                                }`}
                              >
                                <Eye className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                data-testid="asset-svg-mode-code"
                                aria-pressed={svgViewMode === 'code'}
                                onClick={() => setSvgViewMode('code')}
                                title="Код SVG"
                                className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-medium transition-colors ${
                                  svgViewMode === 'code'
                                    ? 'mwai-accent-soft'
                                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                                }`}
                              >
                                <Code2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            data-testid="files-preview-git-mode-btn"
                            aria-pressed={previewMode === 'git'}
                            onClick={() => {
                              setPreviewMode((prev) => {
                                const next = prev === 'git' ? 'file' : 'git';
                                onActivePreviewChange?.(
                                  selectedFile.path,
                                  next === 'git' ? previewGitCommitHash : null,
                                );
                                return next;
                              });
                            }}
                            title={
                              previewMode === 'git'
                                ? 'Вернуться к обычному просмотру файла'
                                : 'Переключить превью в режим Git (версии и diff файла)'
                            }
                            className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[0.65625rem] font-medium transition-colors ${
                              previewMode === 'git'
                                ? 'border-teal-500/45 bg-teal-500/15 text-teal-800 dark:text-teal-200'
                                : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/80 hover:text-teal-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-teal-300'
                            }`}
                          >
                            <GitCommitHorizontal className="h-3 w-3" />
                            <span className="hidden sm:inline">Git</span>
                          </button>
                          {previewMode === 'file' &&
                            (!loadedPreview || loadedPreview.kind === 'text' || (loadedPreview.kind === 'svg' && svgViewMode === 'code')) && (
                            <button
                              type="button"
                              data-testid="files-code-search-toggle"
                              onClick={() => {
                                if (codeSearchOpen) {
                                  setCodeSearchNonce((n) => n + 1);
                                } else {
                                  setCodeSearchOpen(true);
                                  setCodeSearchNonce((n) => n + 1);
                                }
                              }}
                              aria-pressed={codeSearchOpen}
                              title="Поиск в открытом файле"
                              aria-label="Поиск в открытом файле"
                              className={`rounded border p-0.5 transition-colors ${
                                codeSearchOpen
                                  ? 'mwai-accent-soft border-transparent'
                                  : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                              }`}
                            >
                              <Search className="h-3 w-3" />
                            </button>
                          )}
                          {desktop && onOpenProjectPathInSystem && (
                            <button
                              type="button"
                              onClick={() => onOpenProjectPathInSystem(selectedFile.path)}
                              title="Открыть в системной программе"
                              aria-label="Открыть в системной программе"
                              className="rounded border border-slate-300/80 p-0.5 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                          {desktop && onRevealProjectPathInExplorer && (
                            <button
                              type="button"
                              onClick={() => onRevealProjectPathInExplorer(selectedFile.path)}
                              title="Показать в проводнике"
                              aria-label="Показать в проводнике"
                              className="rounded border border-slate-300/80 p-0.5 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <FolderOpen className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      {previewMode === 'file' &&
                        codeSearchOpen &&
                        (!loadedPreview ||
                          loadedPreview.kind === 'text' ||
                          (loadedPreview.kind === 'svg' && svgViewMode === 'code')) && (
                          <PaneSearchBar
                            testIdPrefix="files-code"
                            query={codeSearchQuery}
                            onQueryChange={setCodeSearchQuery}
                            totalMatches={codeSearchMatches.length}
                            activeMatchIndex={codeActiveMatchIdx}
                            onStep={(dir) =>
                              setCodeActiveMatchIdx((prev) =>
                                stepFeedSearchIndex(prev, codeSearchMatches.length, dir),
                              )
                            }
                            onClose={() => {
                              setCodeSearchOpen(false);
                              setCodeSearchQuery('');
                              setCodeActiveMatchIdx(-1);
                            }}
                            focusNonce={codeSearchNonce}
                            placeholder="Найти в файле…"
                            ariaLabel="Поиск в содержимом файла"
                            className="mb-1.5 rounded-lg border"
                          />
                        )}

                      {previewMode === 'git' ? (
                        <FileGitPreviewPane
                          project={project}
                          filePath={selectedFile.path}
                          selectedCommitHash={previewGitCommitHash}
                          onSelectCommitHash={(hash) => {
                            setPreviewGitCommitHash(hash);
                            onActivePreviewChange?.(selectedFile.path, hash);
                          }}
                          onLoadHistory={onLoadGitHistory}
                          onLoadCommitDiff={onLoadGitCommitDiff}
                          onOpenFullGitHistory={onOpenFileGitHistory}
                        />
                      ) : loadingFile ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Чтение файла…</p>
                      ) : fileError ? (
                        <p className="text-xs text-rose-600 dark:text-rose-400">{fileError}</p>
                      ) : (loadedPreview?.kind === 'image' ||
                          (loadedPreview?.kind === 'svg' && svgViewMode === 'visual')) &&
                        effectiveVisualDataUrl ? (
                        loadedPreview.kind === 'svg' && svgImgError ? (
                          <div
                            data-testid="asset-svg-decode-error"
                            className="flex flex-col items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
                          >
                            <div className="flex items-center gap-1.5 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>Не удалось отобразить SVG как изображение (возможно, повреждённая разметка).</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSvgViewMode('code')}
                              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[0.6875rem] font-medium hover:bg-amber-500/25"
                            >
                              <Code2 className="h-3 w-3" />
                              Открыть код SVG
                            </button>
                          </div>
                        ) : (
                          <AssetImageViewport
                            src={effectiveVisualDataUrl}
                            alt={selectedFile.name}
                            testId={
                              loadedPreview.kind === 'svg'
                                ? 'asset-svg-visual-preview'
                                : 'asset-image-preview'
                            }
                            onNaturalDimensions={(dims) => {
                              setSvgImgError(false);
                              setImageDims(dims);
                            }}
                            onImageError={() => {
                              if (loadedPreview.kind === 'svg') {
                                setSvgImgError(true);
                              }
                            }}
                          />
                        )
                      ) : loadedPreview?.kind === 'audio' && loadedPreview.dataUrl ? (
                        <div className="space-y-3 rounded-xl border border-slate-300/80 bg-slate-100/80 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                          <div className="flex items-center gap-2.5 text-xs">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                              <Volume2 className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                {selectedFile.name}
                              </div>
                              <div className="font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                {loadedPreview.mimeType}
                                {formatBytesCompact(loadedPreview.sizeBytes)
                                  ? ` · ${formatBytesCompact(loadedPreview.sizeBytes)}`
                                  : ''}
                              </div>
                            </div>
                          </div>
                          <audio
                            controls
                            preload="metadata"
                            src={loadedPreview.dataUrl}
                            data-testid="asset-audio-preview"
                            className="w-full"
                          />
                        </div>
                      ) : (
                        <div
                          ref={setCodePreviewScrollEl}
                          data-testid="files-code-preview-scroll"
                          className={
                            filesWordWrap
                              ? 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden'
                              : 'flex-1 min-h-0 overflow-auto'
                          }
                        >
                          <pre
                            data-testid="asset-code-preview"
                            data-font-size={filesFontSize}
                            data-word-wrap={filesWordWrap ? 'true' : 'false'}
                            style={{ fontSize: `${filesFontSize}px`, lineHeight: 1.55 }}
                            className={`rounded-lg border border-slate-300/80 bg-[#edf2f7] py-2 font-mono text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 ${
                              filesWordWrap ? 'overflow-x-hidden' : 'min-w-full w-max'
                            }`}
                          >
                            {highlightedFileLines.map((rowTokens, idx) => {
                              const rawLine = codeRawLines[idx] ?? '';
                              const lineStartOrdinal = codeLineMatchStartMap.get(idx);
                              const hasLineSearchHit =
                                codeSearchOpen &&
                                codeSearchQuery.trim().length > 0 &&
                                lineStartOrdinal !== undefined;
                              return (
                                <div
                                  key={idx}
                                  className={filesWordWrap ? 'flex px-3' : 'flex min-w-max px-3'}
                                >
                                  <span className="mr-3 w-7 shrink-0 select-none text-right text-slate-400 dark:text-slate-600 tabular-nums">
                                    {idx + 1}
                                  </span>
                                  <span
                                    className={
                                      filesWordWrap
                                        ? 'whitespace-pre-wrap break-words flex-1 min-w-0'
                                        : 'whitespace-pre flex-1'
                                    }
                                  >
                                    {hasLineSearchHit ? (
                                      splitTextBySearchQuery(
                                        rawLine,
                                        codeSearchQuery,
                                        lineStartOrdinal,
                                      ).segments.map((seg, si) =>
                                        seg.isMatch ? (
                                          <mark
                                            key={si}
                                            ref={
                                              seg.matchOrdinal === codeActiveMatchIdx
                                                ? (el) => {
                                                    codeActiveMarkRef.current = el;
                                                  }
                                                : undefined
                                            }
                                            data-search-match="true"
                                            data-search-match-active={
                                              seg.matchOrdinal === codeActiveMatchIdx
                                                ? 'true'
                                                : 'false'
                                            }
                                            className={
                                              seg.matchOrdinal === codeActiveMatchIdx
                                                ? 'rounded-xs bg-orange-500 text-white px-0.5 ring-1 ring-orange-300'
                                                : 'rounded-xs bg-amber-300/65 text-slate-950 px-0.5 dark:bg-amber-400/40 dark:text-amber-50'
                                            }
                                          >
                                            {seg.text}
                                          </mark>
                                        ) : (
                                          <React.Fragment key={si}>{seg.text}</React.Fragment>
                                        ),
                                      )
                                    ) : (
                                      <HighlightedTokenList tokens={rowTokens} />
                                    )}
                                  </span>
                                </div>
                              );
                            })}
                          </pre>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {resolvedFilesLayout === 'preview' && (
                        <button
                          type="button"
                          data-testid="files-back-to-tree"
                          onClick={() => {
                            if (activeFilesLayoutMode === 'preview') {
                              handleSetFilesLayoutMode('tree');
                            } else {
                              setTightPaneStage('tree');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-300/80 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ArrowLeft className="h-3 w-3" />
                          Вернуться к дереву
                        </button>
                      )}
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Выберите файл или ассет (PNG, ICO, SVG, WAV/MP3, код) в дереве для просмотра.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {activeTab === 'terminal' && (
        <div
          data-testid="pty-terminal-root"
          data-search-zone="terminal"
          className="flex flex-1 flex-col min-h-0 mwai-terminal-surface font-mono text-xs text-slate-800 dark:text-slate-200"
        >
          {desktop && isPtySearchOpen && (
            <PaneSearchBar
              testIdPrefix="pty"
              query={ptySearchQuery}
              onQueryChange={setPtySearchQuery}
              totalMatches={ptySearchMatches.length}
              activeMatchIndex={ptyActiveMatchIdx}
              onStep={(dir) =>
                setPtyActiveMatchIdx((prev) =>
                  stepFeedSearchIndex(prev, ptySearchMatches.length, dir),
                )
              }
              onClose={() => setPtySearchOpenSafe(false)}
              focusNonce={terminalSearchFocusNonce + ptyLocalSearchNonce}
              placeholder="Найти в выводе терминала…"
              ariaLabel="Поиск по выводу терминала"
            />
          )}

          {!desktop ? (
            <div className="flex flex-1 flex-col items-center justify-center p-5 text-center font-sans text-xs text-slate-600 dark:text-slate-400">
              <Terminal className="mb-2 h-6 w-6 text-slate-500 dark:text-slate-400" />
              <p className="font-medium text-slate-800 dark:text-slate-200">
                Интерактивный PTY-терминал доступен на ПК
              </p>
              <p className="mt-1 max-w-[260px] text-[0.71875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                На Android локальный shell отключён ограничениями ОС. Вы можете управлять файлами
                проекта или подключаться к ПК через Remote Host.
              </p>
            </div>
          ) : (
            <>
              {(onStartSandbox || onStopSandbox || onOpenSandboxSettings) && (
                <div
                  data-testid="terminal-sandbox-bar"
                  className={`flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 font-sans text-[0.6875rem] ${
                    sandboxStatus?.running
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200'
                      : 'border-slate-200/80 bg-slate-100/70 text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Box
                      className={`h-3.5 w-3.5 shrink-0 ${
                        sandboxStatus?.running
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span className="truncate font-medium">
                      {sandboxStatus?.running
                        ? `Песочница: ${sandboxStatus.image ?? 'контейнер'} · активна`
                        : sandboxProbe && !sandboxProbe.available
                          ? 'Песочница: Docker/Podman не запущен'
                          : 'Песочница: выкл (хост)'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {sandboxStatus?.running ? (
                      onStopSandbox && (
                        <button
                          type="button"
                          data-testid="terminal-sandbox-stop-btn"
                          disabled={sandboxBusy}
                          onClick={onStopSandbox}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/45 bg-rose-500/10 px-2 py-0.5 text-[0.65625rem] font-semibold text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:border-rose-400/40 dark:text-rose-200"
                        >
                          <Square className="h-2.5 w-2.5" />
                          {sandboxBusy ? 'Очистка…' : 'Остановить и очистить'}
                        </button>
                      )
                    ) : (
                      onStartSandbox && (
                        <button
                          type="button"
                          data-testid="terminal-sandbox-start-btn"
                          disabled={sandboxBusy}
                          onClick={onStartSandbox}
                          className="inline-flex items-center gap-1 rounded mwai-accent-btn px-2 py-0.5 text-[0.65625rem] font-semibold disabled:opacity-50"
                        >
                          <Play className="h-2.5 w-2.5" />
                          {sandboxBusy ? 'Запуск…' : 'Запустить песочницу'}
                        </button>
                      )
                    )}
                    {onOpenSandboxSettings && (
                      <button
                        type="button"
                        data-testid="terminal-sandbox-settings-btn"
                        onClick={onOpenSandboxSettings}
                        className="rounded border border-slate-300/80 bg-white/80 px-1.5 py-0.5 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Образ…
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div
                ref={setPtyOutputEl}
                data-testid="pty-output-area"
                data-font-size={terminalFontSize}
                data-word-wrap={terminalWordWrap ? 'true' : 'false'}
                style={{ fontSize: `${terminalFontSize}px`, lineHeight: 1.45 }}
                {...bindContextMenu(() => {
                  const sel = window.getSelection()?.toString() ?? '';
                  const items: ContextMenuItem[] = [];
                  if (sel.trim()) {
                    items.push({
                      id: 'pty-copy-sel',
                      label: 'Копировать выделенное',
                      icon: <Copy className="h-3.5 w-3.5" />,
                      shortcut: 'Ctrl+C',
                      onSelect: () => {
                        navigator.clipboard?.writeText(sel).catch(() => {});
                      },
                    });
                  }
                  if (project.ptyLines.length > 0) {
                    items.push({
                      id: 'pty-copy-all',
                      label: 'Копировать весь вывод',
                      icon: <Copy className="h-3.5 w-3.5" />,
                      onSelect: () => {
                        navigator.clipboard?.writeText(project.ptyLines.join('\n')).catch(() => {});
                      },
                    });
                  }
                  items.push({
                    id: 'pty-search',
                    label: sel.trim()
                      ? `Найти «${sel.trim().slice(0, 20)}»`
                      : 'Поиск по терминалу',
                    icon: <Search className="h-3.5 w-3.5" />,
                    shortcut: 'Ctrl+F',
                    dividerBefore: items.length > 0,
                    onSelect: () => {
                      if (sel.trim()) setPtySearchQuery(sel.trim());
                      setPtySearchOpenSafe(true);
                      setPtyLocalSearchNonce((n) => n + 1);
                    },
                  });
                  items.push({
                    id: 'pty-clear',
                    label: 'Очистить терминал',
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    dividerBefore: true,
                    onSelect: onClearPty,
                  });
                  items.push({
                    id: 'pty-start-restart',
                    label: ptyRunning ? 'Перезапустить PTY' : 'Запустить PTY',
                    icon: ptyRunning ? (
                      <RotateCcw className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    ),
                    dividerBefore: true,
                    onSelect: onStartPty,
                  });
                  if (ptyRunning) {
                    items.push(
                      {
                        id: 'pty-ctrl-c',
                        label: 'Отправить Ctrl+C',
                        icon: <Terminal className="h-3.5 w-3.5" />,
                        onSelect: onSendCtrlC,
                      },
                      {
                        id: 'pty-stop',
                        label: 'Остановить PTY',
                        icon: <Square className="h-3.5 w-3.5" />,
                        danger: true,
                        onSelect: onStopPty,
                      },
                    );
                  }
                  return { title: 'Терминал (PTY)', items };
                })}
                className={
                  terminalWordWrap
                    ? 'flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-1'
                    : 'flex-1 overflow-auto p-3 space-y-1'
                }
              >
                {project.ptyLines.length === 0 ? (
                  <div className="text-slate-600 dark:text-slate-400">
                    Буфер пуст. Введите команду ниже (например, <span className="font-semibold text-slate-800 dark:text-slate-200">git status</span> или <span className="font-semibold text-slate-800 dark:text-slate-200">help</span>).
                  </div>
                ) : (
                  project.ptyLines.map((line, i) => {
                    const parsed = parsePtyDisplayLine(line);
                    const body = parsed.body;
                    const lineStartOrdinal = ptyLineMatchStartMap.get(i);
                    const hasHit =
                      isPtySearchOpen &&
                      ptySearchQuery.trim().length > 0 &&
                      lineStartOrdinal !== undefined;
                    const toneClass = body.startsWith('$') || body.startsWith('sbx$')
                      ? 'mwai-accent-text font-semibold'
                      : body.startsWith('[sandbox]')
                        ? 'text-sky-700 dark:text-sky-300'
                        : body.startsWith('✓') || body.includes('Finished')
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : body.startsWith('⚠') || body.startsWith('[PTY]')
                            ? 'text-amber-700 dark:text-amber-300'
                            : body.startsWith('Ошибка') || body.startsWith('✗')
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-800 dark:text-slate-200';
                    return (
                      <div
                        key={i}
                        className={
                          terminalWordWrap
                            ? `whitespace-pre-wrap break-words ${toneClass}`
                            : `whitespace-pre w-max min-w-full ${toneClass}`
                        }
                      >
                        {parsed.timestamp && (
                          <span className="mr-2 select-none text-[0.85em] text-slate-500 dark:text-slate-400 tabular-nums">
                            [{parsed.timestamp}]
                          </span>
                        )}
                        <span>
                          {hasHit
                            ? splitTextBySearchQuery(
                                body,
                                ptySearchQuery,
                                lineStartOrdinal,
                              ).segments.map((seg, si) =>
                                seg.isMatch ? (
                                  <mark
                                    key={si}
                                    ref={
                                      seg.matchOrdinal === ptyActiveMatchIdx
                                        ? (el) => {
                                            ptyActiveMarkRef.current = el;
                                          }
                                        : undefined
                                    }
                                    data-search-match="true"
                                    data-search-match-active={
                                      seg.matchOrdinal === ptyActiveMatchIdx ? 'true' : 'false'
                                    }
                                    className={
                                      seg.matchOrdinal === ptyActiveMatchIdx
                                        ? 'rounded-xs bg-orange-500 text-white px-0.5 ring-1 ring-orange-300'
                                        : 'rounded-xs bg-amber-300/65 text-slate-950 px-0.5 dark:bg-amber-400/40 dark:text-amber-50'
                                    }
                                  >
                                    {seg.text}
                                  </mark>
                                ) : (
                                  <React.Fragment key={si}>{seg.text}</React.Fragment>
                                ),
                              )
                            : body}
                        </span>
                      </div>
                    );
                  })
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
                className="flex items-center gap-2 border-t mwai-terminal-bar px-3 py-2"
              >
                <span className="mwai-accent-text font-semibold">
                  {sandboxStatus?.running ? 'sbx$' : '$'}
                </span>
                <input
                  ref={ptyInputRef}
                  type="text"
                  data-testid="pty-command-input"
                  value={ptyInput}
                  onChange={(e) => setPtyInput(e.target.value)}
                  onKeyDown={handlePtyKeyDown}
                  placeholder={
                    sandboxStatus?.running
                      ? 'Команда внутри контейнера /workspace (pytest, npm test, cargo check)…'
                      : 'git status, cargo check, ls, help, clear…'
                  }
                  aria-label="Команда PTY терминала"
                  className="flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-500 dark:text-slate-100 dark:placeholder:text-slate-400"
                />
              </form>
            </>
          )}
        </div>
      )}

      {activeTab === 'preview' && (
        <div
          data-testid="preview-panel-root"
          data-search-zone="preview"
          className="flex flex-1 flex-col min-h-0"
        >
          {isPreviewSearchOpen && (
            <PaneSearchBar
              testIdPrefix="preview"
              query={previewSearchQuery}
              onQueryChange={(val) => {
                setPreviewSearchQuery(val);
                setPreviewActiveMatchIdx(0);
              }}
              totalMatches={isLiveExternalPreview ? 0 : previewTotalMatches}
              activeMatchIndex={isLiveExternalPreview ? -1 : previewActiveMatchIdx}
              onStep={(dir) =>
                setPreviewActiveMatchIdx((prev) =>
                  stepFeedSearchIndex(prev, previewTotalMatches, dir),
                )
              }
              onClose={() => setPreviewSearchOpenSafe(false)}
              focusNonce={previewSearchFocusNonce + previewLocalSearchNonce}
              placeholder="Найти в HTML-демо…"
              ariaLabel="Поиск по HTML-демо"
              noticeText={isLiveExternalPreview ? 'Внешний URL' : undefined}
            />
          )}
          <div
            {...bindContextMenu(() => {
              const items: ContextMenuItem[] = [
                {
                  id: 'preview-search',
                  label: 'Поиск по HTML-демо',
                  icon: <Search className="h-3.5 w-3.5" />,
                  shortcut: 'Ctrl+F',
                  onSelect: () => {
                    setPreviewSearchOpenSafe(true);
                    setPreviewLocalSearchNonce((n) => n + 1);
                  },
                },
                {
                  id: 'preview-refresh',
                  label: 'Обновить превью',
                  icon: <RefreshCw className="h-3.5 w-3.5" />,
                  onSelect: () => setPreviewNonce((n) => n + 1),
                },
              ];
              if (demoActionMode === 'migrate' && externalDemo && onMigrateExternalHtmlDemo) {
                if (onGenerateHtmlDemo) {
                  items.unshift({
                    id: 'preview-generate-fresh-demo',
                    label: 'Создать новое HTML-демо с нуля (Build)',
                    icon: <Sparkles className="h-3.5 w-3.5" />,
                    disabled: isAgentRunning,
                    onSelect: () =>
                      onGenerateHtmlDemo({ hasExistingDemo: false, forceFresh: true }),
                  });
                  items.unshift({
                    id: 'preview-migrate-agent-demo',
                    label: `Перенести и убрать ${externalDemo.sourceDir ? `${externalDemo.sourceDir}/` : externalDemo.entryPath} (Build)`,
                    icon: <Sparkles className="h-3.5 w-3.5" />,
                    disabled: isAgentRunning,
                    onSelect: () =>
                      onGenerateHtmlDemo({ hasExistingDemo: false, externalDemo }),
                  });
                }
                items.unshift({
                  id: 'preview-migrate-direct-demo',
                  label: `Перенести из ${externalDemo.entryPath} в .mwai_preview/`,
                  icon: <ArrowRight className="h-3.5 w-3.5" />,
                  disabled: isMigratingDemo,
                  onSelect: () => {
                    void handleRunDirectDemoMigration();
                  },
                });
              } else if (onGenerateHtmlDemo) {
                items.unshift({
                  id: 'preview-generate-demo',
                  label: hasExistingDemo
                    ? 'Обновить HTML-демо (Build)'
                    : 'Создать HTML-демо (Build)',
                  icon: <Sparkles className="h-3.5 w-3.5" />,
                  disabled: isAgentRunning,
                  onSelect: () => onGenerateHtmlDemo({ hasExistingDemo }),
                });
              }
              if (project.previewUrl && onOpenExternalUrl) {
                items.push({
                  id: 'preview-open-browser',
                  label: 'Открыть в браузере',
                  icon: <ExternalLink className="h-3.5 w-3.5" />,
                  onSelect: () => onOpenExternalUrl(project.previewUrl!),
                });
              }
              if (project.previewUrl) {
                items.push({
                  id: 'preview-copy-url',
                  label: 'Скопировать URL превью',
                  icon: <Copy className="h-3.5 w-3.5" />,
                  onSelect: () => {
                    navigator.clipboard?.writeText(project.previewUrl!).catch(() => {});
                  },
                });
              }
              if (onTogglePreviewServer) {
                items.push({
                  id: 'preview-toggle',
                  label: project.previewRunning
                    ? 'Остановить сервер превью'
                    : 'Запустить сервер превью',
                  icon: project.previewRunning ? (
                    <Square className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  ),
                  dividerBefore: true,
                  onSelect: () => onTogglePreviewServer(!project.previewRunning),
                });
              }
              return { title: 'HTML-демо', items };
            })}
            className="flex flex-nowrap items-center justify-between gap-1.5 border-b border-slate-300/70 px-2 py-1 text-[0.65625rem] dark:border-slate-800"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden font-mono text-slate-600 dark:text-slate-400">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  project.previewRunning ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              <span className="truncate">
                {project.previewUrl ||
                  (isTauri
                    ? '.mwai_preview/index.html (остановлен)'
                    : 'http://127.0.0.1/.mwai_preview/index.html')}
              </span>
            </div>
            <div className="flex shrink-0 flex-nowrap items-center gap-1">
              {(onGenerateHtmlDemo || (demoActionMode === 'migrate' && onMigrateExternalHtmlDemo)) && (
                <button
                  type="button"
                  data-testid="preview-generate-demo-btn"
                  disabled={
                    demoActionMode === 'migrate' && onMigrateExternalHtmlDemo
                      ? isMigratingDemo
                      : isAgentRunning
                  }
                  onClick={() => {
                    if (demoActionMode === 'migrate' && onMigrateExternalHtmlDemo) {
                      void handleRunDirectDemoMigration();
                    } else {
                      onGenerateHtmlDemo?.({ hasExistingDemo });
                    }
                  }}
                  title={
                    demoActionMode === 'migrate' && externalDemo && onMigrateExternalHtmlDemo
                      ? `Мгновенно перенести готовое демо из ${externalDemo.entryPath} в .mwai_preview/index.html`
                      : isAgentRunning
                        ? 'Агент сейчас выполняет задачу — дождитесь завершения'
                        : hasExistingDemo
                          ? 'Обновить интерактивное HTML-демо проекта в .mwai_preview/index.html (режим Build)'
                          : 'Создать интерактивное HTML-демо проекта в .mwai_preview/index.html (режим Build)'
                  }
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    hasExistingDemo
                      ? 'border-slate-300 text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                      : 'mwai-accent-btn border-transparent'
                  }`}
                >
                  {isAgentRunning || isMigratingDemo ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  ) : demoActionMode === 'migrate' ? (
                    <ArrowRight className="h-3 w-3 shrink-0" />
                  ) : (
                    <Sparkles className="h-3 w-3 shrink-0" />
                  )}
                  <span>
                    {panelWidth < 370
                      ? 'Демо'
                      : demoActionMode === 'migrate'
                        ? 'Перенести демо'
                        : hasExistingDemo
                          ? 'Обновить демо'
                          : 'Создать демо'}
                  </span>
                </button>
              )}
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
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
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
                {panelWidth >= 340 && <span>Авто</span>}
              </button>
              {onTogglePreviewServer && (
                <button
                  type="button"
                  onClick={() => onTogglePreviewServer(!project.previewRunning)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 px-2 py-0.5 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {project.previewRunning ? (
                    <>
                      <Square className="h-2.5 w-2.5 text-rose-500" />
                      {panelWidth >= 330 && <span>Стоп</span>}
                    </>
                  ) : (
                    <>
                      <Play className="h-2.5 w-2.5 text-emerald-500" />
                      {panelWidth >= 330 && <span>Старт</span>}
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewNonce((n) => n + 1)}
                title="Обновить превью"
                aria-label="Обновить превью"
                className="shrink-0 rounded border border-slate-300 p-1 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
              {project.previewUrl && onOpenExternalUrl && (
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl(project.previewUrl!)}
                  title="Открыть в браузере"
                  aria-label="Открыть в браузере"
                  className="shrink-0 rounded border border-slate-300 p-1 text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
          {isDemoPlaceholder && (onGenerateHtmlDemo || (externalDemo && onMigrateExternalHtmlDemo)) && (
            <div
              data-testid="preview-empty-guide"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 bg-slate-100/80 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/75"
            >
              {externalDemo ? (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-800 dark:text-slate-100">
                      Найдено готовое демо: <code className="font-mono">{externalDemo.entryPath}</code>
                    </div>
                    <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
                      Перенесите его напрямую в <code className="font-mono">.mwai_preview/</code> без пересоздания или поручите агенту перенос с очисткой <code className="font-mono">{externalDemo.sourceDir ? `${externalDemo.sourceDir}/` : externalDemo.entryPath}</code>.
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {onMigrateExternalHtmlDemo && (
                      <button
                        type="button"
                        data-testid="preview-migrate-direct-btn"
                        disabled={isMigratingDemo}
                        onClick={() => {
                          void handleRunDirectDemoMigration();
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isMigratingDemo ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3 w-3 shrink-0" />
                        )}
                        <span>Перенести в превью</span>
                      </button>
                    )}
                    {onGenerateHtmlDemo && (
                      <button
                        type="button"
                        data-testid="preview-migrate-agent-btn"
                        disabled={isAgentRunning}
                        onClick={() =>
                          onGenerateHtmlDemo({ hasExistingDemo: false, externalDemo })
                        }
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {isAgentRunning ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3 shrink-0" />
                        )}
                        <span>
                          Убрать {externalDemo.sourceDir ? `${externalDemo.sourceDir}/` : 'исходник'} (Build)
                        </span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-800 dark:text-slate-100">
                      HTML-демо ещё не создано
                    </div>
                    <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
                      Агент сгенерирует <code className="font-mono">.mwai_preview/index.html</code> в режиме Build — без лишних папок и коммитов.
                    </div>
                  </div>
                  {onGenerateHtmlDemo && (
                    <button
                      type="button"
                      data-testid="preview-empty-generate-btn"
                      disabled={isAgentRunning}
                      onClick={() => onGenerateHtmlDemo({ hasExistingDemo: false })}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isAgentRunning ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3 shrink-0" />
                      )}
                      <span>Создать HTML-демо</span>
                    </button>
                  )}
                </>
              )}
            </div>
          )}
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
              ref={previewIframeRef}
              key={`srcdoc-${previewNonce}`}
              title="Live HTML Preview"
              sandbox="allow-scripts"
              srcDoc={previewSrcDoc}
              onLoad={() => {
                if (!isPreviewSearchOpen || !previewSearchQuery.trim()) return;
                previewIframeRef.current?.contentWindow?.postMessage(
                  {
                    type: 'mwai-preview-search',
                    query: previewSearchQuery,
                    activeIndex: previewActiveMatchIdx >= 0 ? previewActiveMatchIdx : 0,
                  },
                  '*',
                );
              }}
              className={`w-full bg-slate-950 ${
                isOverlay ? 'h-[48vh] min-h-[280px] max-h-[460px]' : 'flex-1'
              }`}
            />
          )}
        </div>
      )}

      {activeTab === 'git' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <GitHistoryPanel
            project={project}
            fileFilter={gitFileFilter}
            onChangeFileFilter={onChangeGitFileFilter}
            onLoadHistory={onLoadGitHistory}
            onLoadCommitDiff={onLoadGitCommitDiff}
            searchOpen={gitSearchOpen}
            onToggleSearch={onGitSearchOpenChange}
            searchFocusNonce={gitSearchFocusNonce}
            filesPaneVisible={filesPaneVisible}
            activePreviewFile={activePreviewFile}
            activePreviewCommitHash={activePreviewCommitHash}
            onOpenDiffInFilesPreview={onOpenDiffInFilesPreview}
            onOpenFileInTree={(relPath) => {
              if (onOpenDiffInFilesPreview) {
                onOpenDiffInFilesPreview(relPath, null);
                return;
              }
              const targetNode = findFileNodeByPath(project.files, relPath);
              if (targetNode) {
                void handleSelectFile(targetNode);
              }
              if (onChangePanePanel) onChangePanePanel('files');
            }}
            isDesktop={desktop}
          />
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
